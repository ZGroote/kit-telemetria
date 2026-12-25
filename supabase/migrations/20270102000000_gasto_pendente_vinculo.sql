-- Gasto observado antes de decidir o vínculo. A janela é substituída por conta junto com os lançamentos.
create table public.anuncio_gasto_pendente (
  projeto text not null references public.projetos(id) on delete cascade,
  plataforma text not null check (plataforma in ('meta', 'google')),
  conta text not null,
  dia date not null,
  externo text not null check (externo <> ''),
  centavos bigint not null check (centavos <> 0),
  candidatos bigint[] not null,
  primary key (projeto, plataforma, conta, dia, externo)
);
alter table public.anuncio_gasto_pendente enable row level security;
create index anuncio_gasto_pendente_periodo on public.anuncio_gasto_pendente(projeto, dia);

create function public.investimento_importar(p_projeto text, p_fonte text, p_conta text, p_moeda text,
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
  where (a.projeto, a.plataforma, a.conta) = (p_projeto, p_fonte, p_conta) and a.dia between p_desde and p_ate;
  insert into anuncio_gasto_pendente (projeto, plataforma, conta, dia, externo, centavos, candidatos)
  select p_projeto, p_fonte, p_conta, p.dia, p.externo, p.centavos, p.candidatos
  from jsonb_to_recordset(p_pendencias) as p(dia date, externo text, centavos bigint, candidatos bigint[]);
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
  group by a.plataforma, a.conta, a.dia
$$;

create or replace function public.campanhas_com_cobertura(p_projeto text, p_desde date, p_ate date, p_visao text, p_toque text)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('tabela', campanhas_tabela(p_projeto, p_desde, p_ate, p_visao, p_toque),
    'cobertura', investimento_cobertura_periodo(p_projeto, p_desde, p_ate, true),
    'pendencias_vinculo', coalesce((select jsonb_agg(to_jsonb(p) order by p.dia, p.candidatos) from (
      select a.dia, a.candidatos, sum(a.centavos) centavos
      from anuncio_gasto_pendente a where a.projeto = p_projeto and a.dia between p_desde and p_ate
      group by a.dia, a.candidatos
    ) p), '[]'))
$$;
