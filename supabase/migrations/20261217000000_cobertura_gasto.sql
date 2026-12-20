-- Cobertura do investimento: quais dias de cada campanha têm o gasto conferido.
-- Um dia está conferido quando um lançamento vigente o cobre (manual, inclusive de R$ 0, ou automático) ou quando a
-- importação dos anúncios consultou aquele dia até a última página e a campanha não gastou nada nele (conferido sem
-- lançamento = zero comprovado). Dia sem nenhum dos dois fica pendente: o servidor não calcula retorno, custo por
-- ganho nem custo por contato da campanha (nem do total) até ele ser resolvido. Hoje nunca é previsto (incompleto).
create table public.investimento_conferido (
  projeto text not null references public.projetos(id) on delete cascade,
  campanha bigint not null,
  dia date not null,
  fonte text not null check (fonte in ('meta', 'google')),
  em timestamptz not null default now(),
  primary key (projeto, campanha, dia, fonte),
  foreign key (projeto, campanha) references public.campanhas(projeto, id) on delete cascade
);
alter table public.investimento_conferido enable row level security;

-- Depois de uma importação completa (todas as páginas) de p_desde a p_ate: marca os dias das campanhas daquela
-- plataforma. São dela as campanhas que casaram agora (p_campanhas), as que já têm lançamento automático dela e as
-- que já foram conferidas por ela antes (uma campanha que parou de gastar continua sendo conferida como zero).
create or replace function public.investimento_conferir(p_projeto text, p_fonte text, p_lancado_por text, p_desde date, p_ate date, p_campanhas bigint[])
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if p_fonte not in ('meta', 'google') or p_desde is null or p_ate is null or p_desde > p_ate or p_ate - p_desde > 400 then
    raise exception 'parametro invalido';
  end if;
  insert into investimento_conferido(projeto, campanha, dia, fonte)
  select c.projeto, c.id, g::date, p_fonte
  from campanhas c
  cross join generate_series(greatest(c.inicio, p_desde), least(coalesce(c.fim, p_ate), p_ate), interval '1 day') g
  where c.projeto = p_projeto
    and (c.id = any(coalesce(p_campanhas, '{}'))
      or exists (select 1 from investimentos i where i.projeto = p_projeto and i.campanha = c.id and i.lancado_por = p_lancado_por)
      or exists (select 1 from investimento_conferido k where k.projeto = p_projeto and k.campanha = c.id and k.fonte = p_fonte))
  on conflict (projeto, campanha, dia, fonte) do update set em = now();
  get diagnostics n = row_count;
  return n;
end $$;

-- Por campanha, no período (datas inclusivas): dias previstos (vigência da campanha dentro do período, até ontem),
-- conferidos e os primeiros 31 pendentes; se a campanha é conferida pela importação dos anúncios e quando foi a última.
create or replace function public.investimento_cobertura(p_projeto text, p_desde date, p_ate date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with ontem as (select (now() at time zone fuso())::date - 1 d),
  dias as (
    select c.id campanha, g::date dia
    from campanhas c cross join ontem o
    cross join generate_series(greatest(c.inicio, p_desde), least(coalesce(c.fim, o.d), p_ate, o.d), interval '1 day') g
    where c.projeto = p_projeto),
  marcados as (
    select d.campanha, d.dia,
      exists (select 1 from investimentos i where i.projeto = p_projeto and i.campanha = d.campanha and i.substituido_por is null
                and d.dia between i.inicio and i.fim)
      or exists (select 1 from investimento_conferido k where k.projeto = p_projeto and k.campanha = d.campanha and k.dia = d.dia) ok
    from dias d)
  select coalesce(jsonb_agg(jsonb_build_object('campanha', c.id, 'previstos', x.previstos, 'verificados', x.verificados,
      'pendentes', coalesce(x.pendentes, '[]'::jsonb), 'anuncios', a.em is not null, 'conferido_em', a.em) order by c.id), '[]'::jsonb)
  from campanhas c
  cross join lateral (select count(*)::int previstos, (count(*) filter (where m.ok))::int verificados,
      to_jsonb((array_agg(m.dia order by m.dia) filter (where not m.ok))[1:31]) pendentes
    from marcados m where m.campanha = c.id) x
  cross join lateral (select max(k.em) em from investimento_conferido k where k.projeto = p_projeto and k.campanha = c.id) a
  where c.projeto = p_projeto
$$;

-- anuncios_dados passa a mandar o início de cada campanha (a primeira importação busca desde ele, até 90 dias)
create or replace function public.anuncios_dados(p_projeto text, p_desde date, p_ate date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'moeda', coalesce((select moeda from projetos where id = p_projeto), 'BRL'),
    'campanhas', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'utm_campaign', utm_campaign, 'inicio', inicio)) from campanhas where projeto = p_projeto), '[]'),
    'lancamentos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'campanha', campanha, 'inicio', inicio, 'fim', fim, 'valor', valor, 'lancado_por', lancado_por))
      from investimentos where projeto = p_projeto and substituido_por is null and inicio <= p_ate and fim >= p_desde), '[]'))
$$;

-- O que a importação de uma plataforma ainda deve: se ela já conferiu alguma vez e o primeiro dia (nos últimos 90, até
-- ontem) de uma campanha dela que não está conferido nem lançado. A importação recomeça dali, não só dos últimos 7 dias.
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
        and not exists (select 1 from investimentos i where i.projeto = p_projeto and i.campanha = c.id and i.substituido_por is null and g::date between i.inicio and i.fim)))
$$;

revoke execute on function public.investimento_conferir(text, text, text, date, date, bigint[]),
  public.investimento_cobertura(text, date, date), public.anuncios_dados(text, date, date),
  public.anuncios_pendente(text, text, text) from public, anon, authenticated;
