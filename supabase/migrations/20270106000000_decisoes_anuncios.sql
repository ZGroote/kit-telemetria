-- Aplicar depois de 20270105000000_reconciliacao.sql, antes do importador e do painel da F6b.
alter table public.anuncio_gasto_pendente
  add column nome text,
  add column referencia uuid not null default gen_random_uuid();
create unique index anuncio_gasto_referencia on public.anuncio_gasto_pendente(referencia);

create table public.anuncio_decisoes (
  id bigint generated always as identity primary key,
  referencia uuid unique not null default gen_random_uuid(),
  projeto text not null references public.projetos(id) on delete cascade,
  plataforma text not null,
  conta text not null,
  externo text not null,
  nome text not null,
  acao text not null check (acao in ('atribuir', 'ignorar', 'desfazer')),
  campanha bigint,
  por text not null,
  em timestamptz not null default now()
);
alter table public.anuncio_decisoes enable row level security;
revoke all on public.anuncio_decisoes from public, anon, authenticated;
create index anuncio_decisoes_anuncio on public.anuncio_decisoes(projeto, plataforma, conta, externo, id desc);

create view public.anuncio_ignorados as
select * from (
  select distinct on (projeto, plataforma, conta, externo) *
  from public.anuncio_decisoes order by projeto, plataforma, conta, externo, id desc
) d where d.acao = 'ignorar';
revoke all on public.anuncio_ignorados from public, anon, authenticated;

-- A referência da tela pertence ao projeto e permite agir sem expor a conta da plataforma.
create function public.anuncio_decidir(p_projeto text, p_plataforma text, p_conta text, p_externo text,
  p_acao text, p_campanha bigint, p_por text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  alvo record;
  autor text := left(btrim(p_por), 80);
begin
  if p_acao is null or p_acao not in ('atribuir', 'ignorar', 'desfazer')
    or (p_acao = 'atribuir') <> (p_campanha is not null)
    or coalesce(autor, '') = '' then
    raise exception 'parametro invalido';
  end if;
  perform 1 from projetos where id = p_projeto for no key update;
  if p_acao = 'desfazer' then
    select i.plataforma, i.conta, i.externo, i.nome into alvo from anuncio_ignorados i
    where i.projeto = p_projeto and i.plataforma = p_plataforma and
      (case when p_conta is null then i.referencia::text = p_externo
        else i.conta = p_conta and i.externo = p_externo end);
    if not found then raise exception 'anuncio ignorado nao encontrado'; end if;
  else
    select a.plataforma, a.conta, a.externo, coalesce(nullif(a.nome, ''), a.externo) nome into alvo
    from anuncio_gasto_pendente a
    where a.projeto = p_projeto and a.plataforma = p_plataforma and
      (case when p_conta is null then a.referencia::text = p_externo
        else a.conta = p_conta and a.externo = p_externo end)
    order by a.dia desc limit 1;
    if not found then raise exception 'anuncio pendente nao encontrado'; end if;
    if exists (select 1 from anuncio_gasto_pendente a
        where (a.projeto, a.plataforma, a.conta, a.externo) = (p_projeto, alvo.plataforma, alvo.conta, alvo.externo)
          and cardinality(a.candidatos) > 0)
      or exists (select 1 from anuncio_vinculos v
        where (v.projeto, v.plataforma, v.conta, v.externo) = (p_projeto, alvo.plataforma, alvo.conta, alvo.externo))
      or exists (select 1 from anuncio_ignorados i
        where (i.projeto, i.plataforma, i.conta, i.externo) = (p_projeto, alvo.plataforma, alvo.conta, alvo.externo)) then
      raise exception 'anuncio nao esta pendente sem candidata';
    end if;
    if p_acao = 'atribuir' then
      perform anuncio_vincular(p_projeto, alvo.plataforma, alvo.conta, alvo.externo, alvo.nome, p_campanha, 'manual', autor);
    end if;
  end if;
  insert into anuncio_decisoes (projeto, plataforma, conta, externo, nome, acao, campanha, por)
  values (p_projeto, alvo.plataforma, alvo.conta, alvo.externo, alvo.nome, p_acao, p_campanha, autor);
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.anuncio_decidir(text, text, text, text, text, bigint, text)
  from public, anon, authenticated;

-- Serializa uma tentativa de vínculo com a decisão sobre o mesmo projeto, inclusive se o importador leu antes dela.
create function public.anuncio_respeitar_decisao()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform 1 from projetos where id = new.projeto for no key update;
  if exists (select 1 from anuncio_ignorados i
    where (i.projeto, i.plataforma, i.conta, i.externo) = (new.projeto, new.plataforma, new.conta, new.externo)) then
    raise exception 'anuncio ignorado pelo operador';
  end if;
  return new;
end $$;
revoke execute on function public.anuncio_respeitar_decisao() from public, anon, authenticated;
create trigger anuncio_respeitar_decisao before insert or update on public.anuncio_vinculos
for each row execute function public.anuncio_respeitar_decisao();

create or replace function public.investimento_importar(p_projeto text, p_fonte text, p_conta text, p_moeda text,
  p_desde date, p_ate date, p_campanhas bigint[], p_lancamentos jsonb, p_pendencias jsonb)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare lancados int;
begin
  -- Serializa a troca da janela para que lançamento e pendência sempre descrevam a mesma importação.
  perform 1 from projetos where id = p_projeto for no key update;
  if exists (select 1 from jsonb_to_recordset(p_pendencias) as p(dia date)
      where p.dia is null or p.dia not between p_desde and p_ate) then
    raise exception 'pendencia fora da janela';
  end if;
  lancados := investimento_importar(p_projeto, p_fonte, p_conta, p_moeda, p_desde, p_ate, p_campanhas, p_lancamentos);
  delete from anuncio_gasto_pendente a
  where (a.projeto, a.plataforma, a.conta) = (p_projeto, p_fonte, p_conta) and a.dia between p_desde and p_ate
    and not exists (select 1 from jsonb_to_recordset(p_pendencias) as p(dia date, externo text)
      where (p.dia, p.externo) = (a.dia, a.externo));
  insert into anuncio_gasto_pendente (projeto, plataforma, conta, dia, externo, centavos, candidatos, nome)
  select p_projeto, p_fonte, p_conta, p.dia, p.externo, p.centavos, p.candidatos, left(p.nome, 200)
  from jsonb_to_recordset(p_pendencias) as p(dia date, externo text, centavos bigint, candidatos bigint[], nome text)
  on conflict (projeto, plataforma, conta, dia, externo) do update
    set centavos = excluded.centavos, candidatos = excluded.candidatos,
      nome = coalesce(nullif(excluded.nome, ''), anuncio_gasto_pendente.nome);
  return lancados;
end $$;
revoke execute on function public.investimento_importar(text, text, text, text, date, date, bigint[], jsonb, jsonb)
  from public, anon, authenticated;

create or replace function public.investimento_dias(p_projeto text, p_desde date, p_ate date)
returns table (campanha bigint, plataforma text, conta text, dia date, origem text, centavos numeric, rateado boolean, lancado boolean,
  conta_nao_identificada boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  with conta_unica as (
    select c.plataforma, min(c.conta) conta from investimento_contas(p_projeto) c group by c.plataforma having count(*) = 1
  ), lancados as (
    select i.campanha, case i.lancado_por when 'Meta Ads (automático)' then 'meta' when 'Google Ads (automático)' then 'google' end plataforma,
      i.conta, i.inicio + d dia,
      trunc(i.valor * 100 * (d + 1) / (i.fim - i.inicio + 1)) - trunc(i.valor * 100 * d / (i.fim - i.inicio + 1)) centavos,
      i.inicio < p_desde or i.fim > p_ate rateado
    from investimentos i cross join lateral generate_series(greatest(i.inicio, p_desde) - i.inicio, least(i.fim, p_ate) - i.inicio) d
    where i.projeto = p_projeto and i.substituido_por is null and i.inicio <= p_ate and i.fim >= p_desde
  ), linhas as (
    select l.campanha, l.plataforma, l.conta, l.dia,
      case when l.plataforma is null then 'digitado' else 'importado' end origem, l.centavos, l.rateado, true lancado
    from lancados l
    union all
    select k.campanha, k.fonte, a.conta, k.dia, 'importado', 0, false, false
    from investimento_conferido k
    cross join lateral unnest(case when cardinality(k.contas) = 0 then array[null::text] else k.contas end) a(conta)
    where k.projeto = p_projeto and k.dia between p_desde and p_ate
  ), atribuidos as (
    select l.campanha, l.plataforma, coalesce(l.conta, u.conta) conta, l.dia, l.origem, l.centavos, l.rateado, l.lancado
    from linhas l left join conta_unica u on u.plataforma = l.plataforma
      and exists (select 1 from investimento_conferido k where k.projeto = p_projeto
        and (k.campanha, k.fonte, k.dia) = (l.campanha, l.plataforma, l.dia))
  )
  select l.campanha, l.plataforma, l.conta, l.dia, l.origem, sum(l.centavos), bool_or(l.rateado), bool_or(l.lancado),
    l.plataforma is not null and l.conta is null
  from atribuidos l group by l.campanha, l.plataforma, l.conta, l.dia, l.origem
  union all
  select null::bigint, a.plataforma, a.conta, a.dia, 'importado', sum(a.centavos), false, true, false
  from anuncio_gasto_pendente a where a.projeto = p_projeto and a.dia between p_desde and p_ate
  and not exists (select 1 from anuncio_ignorados i
    where (i.projeto, i.plataforma, i.conta, i.externo) = (a.projeto, a.plataforma, a.conta, a.externo))
  group by a.plataforma, a.conta, a.dia
$$;

create or replace function public.anuncios_pendente(p_projeto text, p_fonte text, p_lancado_por text, p_conta text, p_limite date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select legado || jsonb_build_object('desde', least((legado->>'desde')::date, (
    select min(a.dia) from anuncio_gasto_pendente a
    join anuncio_vinculos v using (projeto, plataforma, conta, externo)
    where a.projeto = p_projeto and a.plataforma = p_fonte and a.conta = p_conta and a.dia >= p_limite
  )), 'ignorados', coalesce((
    select jsonb_agg(i.externo order by i.externo) from anuncio_ignorados i
    where i.projeto = p_projeto and i.plataforma = p_fonte and i.conta = p_conta
  ), '[]'))
  from anuncios_pendente(p_projeto, p_fonte, p_lancado_por) legado
$$;

create or replace function public.campanhas_com_cobertura(p_projeto text, p_desde date, p_ate date, p_visao text, p_toque text)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with pendencias as (
    select a.*,
      i.referencia ignorado,
      v.campanha vinculo,
      case when a.dia < (now() at time zone fuso())::date - 90 then v.campanha end campanha_fora_janela
    from anuncio_gasto_pendente a
    left join anuncio_vinculos v using (projeto, plataforma, conta, externo)
    left join anuncio_ignorados i using (projeto, plataforma, conta, externo)
    where a.projeto = p_projeto and a.dia between p_desde and p_ate
  ), sem_candidata as (
    select (array_agg(p.referencia order by p.dia desc))[1] referencia, p.plataforma, p.externo,
      coalesce((array_agg(p.nome order by p.dia desc) filter (where p.nome <> ''))[1], p.externo) nome, sum(p.centavos) centavos
    from pendencias p
    where p.ignorado is null and p.vinculo is null
      and not exists (select 1 from anuncio_gasto_pendente a
        where (a.projeto, a.plataforma, a.conta, a.externo) = (p.projeto, p.plataforma, p.conta, p.externo)
          and cardinality(a.candidatos) > 0)
    group by p.plataforma, p.conta, p.externo
  ), ignorados as (
    select i.referencia, i.plataforma, i.nome, i.por, i.em,
      coalesce(sum(p.centavos), 0) centavos, coalesce(jsonb_agg(p.dia order by p.dia) filter (where p.dia is not null), '[]') datas
    from anuncio_ignorados i left join pendencias p on p.ignorado = i.referencia
    where i.projeto = p_projeto
    group by i.referencia, i.plataforma, i.nome, i.por, i.em
  )
  select jsonb_build_object('tabela', campanhas_tabela(p_projeto, p_desde, p_ate, p_visao, p_toque),
    'cobertura', investimento_cobertura_periodo(p_projeto, p_desde, p_ate, true),
    'anuncios_sem_candidata', coalesce((select jsonb_agg(to_jsonb(a) order by a.nome, a.referencia) from sem_candidata a), '[]'),
    'ignorados', coalesce((select jsonb_agg(to_jsonb(i) order by i.nome, i.referencia) from ignorados i), '[]'),
    'pendencias_vinculo', coalesce((select jsonb_agg(to_jsonb(p) order by p.dia, p.candidatos, p.campanha_fora_janela) from (
      select dia, candidatos, campanha_fora_janela, sum(centavos) centavos
      from pendencias where ignorado is null group by 1, 2, 3
    ) p), '[]'))
$$;
