-- Religar um anúncio a outra campanha não pode deixar o gasto nas duas (auditoria de 20/12, G05/G06; G03).
--   * Dia de campanha que depende de uma plataforma só fica resolvido com a conferência dela (investimento_conferido).
--     Antes, o lançamento automático também resolvia o dia; a importação sempre lança e confere juntos, então nada muda
--     no uso normal. Os lançamentos automáticos anteriores à conferência (2.3) ganham a conferência aqui, uma vez.
--   * anuncio_vincular (manual, mudando o destino) tira a conferência da plataforma nas duas campanhas: a cobertura
--     mostra os dias pendentes na hora, e a próxima importação volta até 90 dias, lança na nova e zera a antiga
--     (anuncios.ts, planoAnuncios com a janela).

insert into public.investimento_conferido(projeto, campanha, dia, fonte, em)
select i.projeto, i.campanha, g::date, a.fonte, i.lancado_em
from public.investimentos i
join (values ('meta', 'Meta Ads (automático)'), ('google', 'Google Ads (automático)')) a(fonte, por) on a.por = i.lancado_por
cross join generate_series(i.inicio, i.fim, interval '1 day') g
where i.substituido_por is null
on conflict (projeto, campanha, dia, fonte) do nothing;

create or replace function public.investimento_cobertura(p_projeto text, p_desde date, p_ate date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with ontem as (select (now() at time zone fuso())::date - 1 d),
  auto as (select * from (values ('meta', 'Meta Ads (automático)'), ('google', 'Google Ads (automático)')) a(fonte, por)),
  -- plataformas de que a campanha depende: vínculo com uma campanha do anúncio, dia já conferido ou lançamento automático
  fontes as (
    select c.id campanha, f.fonte, f.por from campanhas c cross join auto f
    where c.projeto = p_projeto and (
      exists (select 1 from anuncio_vinculos l where l.projeto = p_projeto and l.campanha = c.id and l.plataforma = f.fonte)
      or exists (select 1 from investimento_conferido k where k.projeto = p_projeto and k.campanha = c.id and k.fonte = f.fonte)
      or exists (select 1 from investimentos i where i.projeto = p_projeto and i.campanha = c.id and i.lancado_por = f.por))),
  dias as (
    select c.id campanha, g::date dia
    from campanhas c cross join ontem o
    cross join generate_series(greatest(c.inicio, p_desde), least(coalesce(c.fim, o.d), p_ate, o.d), interval '1 day') g
    where c.projeto = p_projeto),
  -- por dia: há lançamento manual? qualquer lançamento? quais plataformas da campanha ainda não resolveram o dia?
  estado as (
    select d.campanha, d.dia,
      exists (select 1 from investimentos i where i.projeto = p_projeto and i.campanha = d.campanha and i.substituido_por is null
                and d.dia between i.inicio and i.fim and i.lancado_por not in (select por from auto)) manual,
      exists (select 1 from investimentos i where i.projeto = p_projeto and i.campanha = d.campanha and i.substituido_por is null
                and d.dia between i.inicio and i.fim) algum,
      exists (select 1 from fontes f where f.campanha = d.campanha) com_fontes,
      array(select f.fonte from fontes f where f.campanha = d.campanha
        and not exists (select 1 from investimento_conferido k where k.projeto = p_projeto and k.campanha = d.campanha and k.dia = d.dia and k.fonte = f.fonte)
        order by f.fonte) faltam
    from dias d),
  marcados as (
    select e.*, e.manual or (e.com_fontes and cardinality(e.faltam) = 0) or (not e.com_fontes and e.algum) ok from estado e)
  select coalesce(jsonb_agg(jsonb_build_object('campanha', c.id, 'previstos', x.previstos, 'verificados', x.verificados,
      'pendentes', coalesce(x.pendentes, '[]'::jsonb), 'anuncios', a.em is not null, 'conferido_em', a.em,
      'fontes', (select coalesce(jsonb_agg(f.fonte order by f.fonte), '[]') from fontes f where f.campanha = c.id),
      'fontes_pendentes', (select coalesce(jsonb_agg(distinct e order by e), '[]') from marcados m cross join unnest(m.faltam) e
                           where m.campanha = c.id and not m.ok)) order by c.id), '[]'::jsonb)
  from campanhas c
  cross join lateral (select count(*)::int previstos, (count(*) filter (where m.ok))::int verificados,
      to_jsonb((array_agg(m.dia order by m.dia) filter (where not m.ok))[1:31]) pendentes
    from marcados m where m.campanha = c.id) x
  cross join lateral (select max(k.em) em from investimento_conferido k where k.projeto = p_projeto and k.campanha = c.id) a
  where c.projeto = p_projeto
$$;

create or replace function public.anuncios_pendente(p_projeto text, p_fonte text, p_lancado_por text)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with ontem as (select (now() at time zone fuso())::date - 1 d),
  dela as (
    select c.id, c.inicio, c.fim from campanhas c
    where c.projeto = p_projeto
      and (exists (select 1 from investimento_conferido k where k.projeto = p_projeto and k.campanha = c.id and k.fonte = p_fonte)
        or exists (select 1 from investimentos i where i.projeto = p_projeto and i.campanha = c.id and i.lancado_por = p_lancado_por)))
  select jsonb_build_object(
    'ja', exists (select 1 from investimento_conferido k where k.projeto = p_projeto and k.fonte = p_fonte),
    'desde', (select min(g::date) from dela c cross join ontem o
      cross join generate_series(greatest(c.inicio, o.d - 89), least(coalesce(c.fim, o.d), o.d), interval '1 day') g
      where not exists (select 1 from investimento_conferido k where k.projeto = p_projeto and k.campanha = c.id and k.dia = g::date and k.fonte = p_fonte)
        and not exists (select 1 from investimentos i where i.projeto = p_projeto and i.campanha = c.id and i.substituido_por is null
                          and i.lancado_por <> p_lancado_por and g::date between i.inicio and i.fim)))
$$;

create or replace function public.anuncio_vincular(p_projeto text, p_plataforma text, p_conta text, p_externo text, p_nome text,
  p_campanha bigint, p_origem text, p_por text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare antes bigint;
begin
  if p_plataforma not in ('meta', 'google') or p_origem not in ('nome', 'manual') or coalesce(btrim(p_conta), '') = ''
     or coalesce(btrim(p_externo), '') = '' or coalesce(btrim(p_por), '') = '' or (p_campanha is null and p_origem = 'nome') then
    raise exception 'parametro invalido';
  end if;
  if p_campanha is not null and not exists (select 1 from campanhas where projeto = p_projeto and id = p_campanha) then
    raise exception 'campanha nao encontrada';
  end if;
  select campanha into antes from anuncio_vinculos where projeto = p_projeto and plataforma = p_plataforma and conta = p_conta and externo = p_externo for update;
  if p_origem = 'nome' then
    insert into anuncio_vinculos(projeto, plataforma, conta, externo, campanha, nome, origem, por)
    values (p_projeto, p_plataforma, p_conta, p_externo, p_campanha, left(p_nome, 200), 'nome', p_por)
    on conflict (projeto, plataforma, conta, externo) do update set nome = excluded.nome;
  elsif p_campanha is null then
    delete from anuncio_vinculos where projeto = p_projeto and plataforma = p_plataforma and conta = p_conta and externo = p_externo;
  else
    insert into anuncio_vinculos(projeto, plataforma, conta, externo, campanha, nome, origem, por)
    values (p_projeto, p_plataforma, p_conta, p_externo, p_campanha, left(p_nome, 200), 'manual', p_por)
    on conflict (projeto, plataforma, conta, externo) do update set campanha = excluded.campanha, origem = 'manual', por = excluded.por, em = now(),
      nome = coalesce(excluded.nome, anuncio_vinculos.nome);
  end if;
  if p_origem = 'manual' and antes is distinct from p_campanha then
    insert into campanha_decisoes(projeto, tipo, chave, de, para, por)
    values (p_projeto, 'vinculo', p_plataforma || ':' || p_conta || ':' || p_externo, antes, p_campanha, p_por);
    -- o gasto desta plataforma nas duas campanhas deixa de estar conferido: fica pendente até a próxima importação,
    -- que volta até 90 dias e corrige os dois lados (a antiga vai a zero onde só tinha esse anúncio)
    delete from investimento_conferido where projeto = p_projeto and fonte = p_plataforma and campanha in (antes, p_campanha);
  end if;
  return (select to_jsonb(l) from anuncio_vinculos l where projeto = p_projeto and plataforma = p_plataforma and conta = p_conta and externo = p_externo);
end $$;
