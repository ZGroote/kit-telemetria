-- A conta fica no banco. Uma conferência legada comprova a plataforma, mesmo sem identificar a conta.
alter table public.investimentos add column conta text;
alter table public.investimento_conferido add column contas text[] not null default '{}';
create unique index investimentos_conta_dia_vigente on public.investimentos(projeto, lancado_por, conta, campanha, inicio)
  where conta is not null and substituido_por is null;

create or replace function public.anuncios_dados(p_projeto text, p_desde date, p_ate date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'moeda', coalesce((select moeda from projetos where id = p_projeto), 'BRL'),
    'campanhas', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'utm_campaign', utm_campaign, 'inicio', inicio))
      from campanhas where projeto = p_projeto), '[]'),
    'lancamentos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'campanha', campanha, 'inicio', inicio,
      'fim', fim, 'valor', valor, 'lancado_por', lancado_por, 'conta', conta))
      from investimentos where projeto = p_projeto and substituido_por is null and inicio <= p_ate and fim >= p_desde), '[]'),
    'vinculos', coalesce((select jsonb_agg(jsonb_build_object('plataforma', plataforma, 'conta', conta, 'externo', externo, 'campanha', campanha))
      from anuncio_vinculos where projeto = p_projeto), '[]'),
    'apelidos', coalesce((select jsonb_agg(jsonb_build_object('chave', chave, 'campanha', campanha))
      from campanha_apelidos where projeto = p_projeto), '[]'))
$$;

create function public.investimento_contas(p_projeto text)
returns table (plataforma text, conta text)
language sql stable security definer set search_path = public, pg_temp as $$
  select v.plataforma, v.conta from anuncio_vinculos v where v.projeto = p_projeto
  union
  select k.fonte, unnest(k.contas) from investimento_conferido k where k.projeto = p_projeto
  union
  select case i.lancado_por when 'Meta Ads (automático)' then 'meta' else 'google' end, i.conta
  from investimentos i where i.projeto = p_projeto and i.conta is not null
    and i.lancado_por in ('Meta Ads (automático)', 'Google Ads (automático)')
$$;

create function public.investimento_importar(p_projeto text, p_fonte text, p_conta text, p_moeda text,
  p_desde date, p_ate date, p_campanhas bigint[], p_lancamentos jsonb)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare
  por text := case p_fonte when 'meta' then 'Meta Ads (automático)' when 'google' then 'Google Ads (automático)' end;
  x record;
  gravado jsonb;
  ambigua boolean;
  lancados int := 0;
begin
  if por is null or nullif(p_conta, '') is null or p_desde is null or p_ate is null or p_ate - p_desde not between 0 and 89 then
    raise exception 'parametro invalido';
  end if;
  perform 1 from projetos where id = p_projeto and moeda = p_moeda for share;
  if not found then raise exception 'moeda mudou'; end if;
  select exists (select 1 from investimento_contas(p_projeto) where plataforma = p_fonte and conta <> p_conta) into ambigua;
  for x in select * from jsonb_to_recordset(p_lancamentos) as l(campanha bigint, dia date, valor numeric, chave text, substitui bigint)
  loop
    if x.dia is null or x.dia not between p_desde and p_ate then raise exception 'dia fora da janela'; end if;
    -- Uma conta só não pode corrigir o total legado de uma plataforma com várias contas.
    if ambigua and exists (
      select 1 from investimentos i join investimento_conferido k
        on (k.projeto, k.campanha, k.dia, k.fonte) = (i.projeto, i.campanha, i.inicio, p_fonte)
      where i.id = x.substitui and i.projeto = p_projeto and i.campanha = x.campanha and i.inicio = x.dia
        and i.lancado_por = por and i.conta is null and cardinality(k.contas) = 0
    ) then continue; end if;
    if x.substitui is not null and not exists (
      select 1 from investimentos i where i.id = x.substitui and i.projeto = p_projeto and i.campanha = x.campanha
        and i.lancado_por = por and i.inicio = x.dia and i.fim = x.dia and (i.conta = p_conta or (i.conta is null
          and not exists (select 1 from anuncio_vinculos v where v.projeto = p_projeto and v.campanha = x.campanha
            and v.plataforma = p_fonte and v.conta <> p_conta)
          and not exists (select 1 from investimentos j where j.projeto = p_projeto and j.campanha = x.campanha
            and j.lancado_por = por and j.conta <> p_conta)))
    ) then raise exception 'investimento anterior sem conta inequívoca'; end if;
    gravado := investimento_lancar(p_projeto, x.campanha, x.dia, x.dia, x.valor, por, x.substitui,
      case when x.substitui is not null then 'valor atualizado pelo ' || replace(por, ' (automático)', '') end, x.chave);
    update investimentos set conta = p_conta where id = (gravado->>'id')::bigint and conta is null;
    lancados := lancados + 1;
  end loop;

  insert into investimento_conferido(projeto, campanha, dia, fonte, contas)
  select p_projeto, c.id, p_desde + d, p_fonte, array[p_conta]
  from campanhas c cross join generate_series(0, p_ate - p_desde) d
  where c.projeto = p_projeto and (
    c.id = any(p_campanhas)
    or exists (select 1 from anuncio_vinculos v where v.projeto = p_projeto and v.campanha = c.id
      and v.plataforma = p_fonte and v.conta = p_conta)
    or exists (select 1 from investimentos i where i.projeto = p_projeto and i.campanha = c.id
      and i.lancado_por = por and i.conta = p_conta)
    or exists (select 1 from investimento_conferido k where k.projeto = p_projeto and k.campanha = c.id
      and k.fonte = p_fonte and p_conta = any(k.contas)))
  on conflict (projeto, campanha, dia, fonte) do update
  set contas = case when p_conta = any(investimento_conferido.contas)
                         or (ambigua and cardinality(investimento_conferido.contas) = 0) then investimento_conferido.contas
                    else array_append(investimento_conferido.contas, p_conta) end, em = now();
  return lancados;
end $$;

-- A diferença de dois acumulados truncados distribui os centavos de cada lançamento, mesmo entre consultas
-- de períodos adjacentes. A mesma partição serve ao total do painel e à verificação da origem de cada dia.
create function public.investimento_dias(p_projeto text, p_desde date, p_ate date)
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
$$;

create or replace function public.investimento_periodo(p_projeto text, p_desde date, p_ate date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_desde is null or p_ate is null or p_desde > p_ate then raise exception 'periodo invalido'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('campanha', campanha, 'valor', valor, 'rateado', rateado) order by campanha), '[]')
    from (select campanha, sum(centavos) / 100 valor, bool_or(rateado) rateado
      from investimento_dias(p_projeto, p_desde, p_ate) group by campanha having bool_or(lancado)) x);
end $$;

-- Para o ROAS, a safra inclui visitas fora da vigência cadastrada. A prova do gasto precisa usar todo o
-- intervalo do relatório. A consulta legada ainda aceita o recorte de vigência para seus demais consumidores.
create function public.investimento_cobertura_periodo(p_projeto text, p_desde date, p_ate date, p_integral boolean)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with ontem as (select (now() at time zone fuso())::date - 1 dia),
  cadastro as (select * from campanhas where projeto = p_projeto),
  fontes as (
    select v.campanha, v.plataforma, v.conta from anuncio_vinculos v where v.projeto = p_projeto
    union
    select k.campanha, k.fonte, unnest(k.contas) from investimento_conferido k where k.projeto = p_projeto
    union
    select i.campanha, i.plataforma, i.conta
    from (select campanha, conta, case lancado_por when 'Meta Ads (automático)' then 'meta'
      when 'Google Ads (automático)' then 'google' end plataforma
      from investimentos where projeto = p_projeto and substituido_por is null) i where i.plataforma is not null
    union
    select k.campanha, k.fonte, null from investimento_conferido k where k.projeto = p_projeto and cardinality(k.contas) = 0
  ), exigidas as (
    select f.* from fontes f
    where f.conta is not null or not exists (
      select 1 from fontes a where a.campanha = f.campanha and a.plataforma = f.plataforma and a.conta is not null)
  ), dias as (
    select c.id campanha, g::date dia
    from cadastro c cross join ontem o
    cross join lateral generate_series(case when p_integral then p_desde else greatest(c.inicio, p_desde) end,
      case when p_integral then p_ate else least(coalesce(c.fim, o.dia), p_ate, o.dia) end, interval '1 day') g
  ), origens as (
    select i.campanha, i.dia, bool_or(i.origem = 'digitado' and i.lancado) manual,
      bool_or(i.origem = 'importado' and i.lancado) importado, bool_or(i.conta_nao_identificada) conta_nao_identificada
    from investimento_dias(p_projeto, p_desde, p_ate) i group by i.campanha, i.dia
  ), estado as (
    select d.*, d.dia <= o.dia and coalesce(i.manual, false) manual,
      coalesce(i.manual and i.importado, false) conflito, coalesce(i.conta_nao_identificada, false) conta_nao_identificada,
      array(select distinct f.plataforma from exigidas f where f.campanha = d.campanha and not exists (
        select 1 from investimento_conferido k where k.projeto = p_projeto and k.campanha = d.campanha
          and k.dia = d.dia and k.fonte = f.plataforma and d.dia <= o.dia
          and (f.conta = any(k.contas) or cardinality(k.contas) = 0))
        order by f.plataforma) faltam
    from dias d cross join ontem o left join origens i on (i.campanha, i.dia) = (d.campanha, d.dia)
  ), marcados as (
    select e.*, not e.conflito and (e.manual or (cardinality(e.faltam) = 0 and exists (select 1 from exigidas f where f.campanha = e.campanha))) ok
    from estado e
  )
  select coalesce(jsonb_agg(jsonb_build_object('campanha', c.id, 'previstos', x.previstos, 'verificados', x.verificados,
      'pendentes', coalesce(x.pendentes, '[]'), 'anuncios', a.em is not null, 'conferido_em', a.em,
      'conflitos', coalesce(x.conflitos, '[]'), 'conta_nao_identificada', coalesce(x.conta_nao_identificada, '[]'),
      'fontes', (select coalesce(jsonb_agg(distinct f.plataforma order by f.plataforma), '[]') from fontes f where f.campanha = c.id),
      'fontes_pendentes', coalesce(x.fontes_pendentes, '[]')) order by c.id), '[]')
  from cadastro c
  cross join lateral (select count(*)::int previstos, count(*) filter (where m.ok) verificados,
      jsonb_agg(m.dia order by m.dia) filter (where not m.ok and not m.conflito) pendentes,
      jsonb_agg(m.dia order by m.dia) filter (where m.conflito) conflitos,
      jsonb_agg(m.dia order by m.dia) filter (where m.conta_nao_identificada) conta_nao_identificada,
      (select jsonb_agg(distinct f order by f) from marcados e cross join unnest(e.faltam) f
        where e.campanha = c.id and not e.ok and not e.conflito) fontes_pendentes
    from marcados m where m.campanha = c.id) x
  cross join lateral (select max(k.em) em from investimento_conferido k where k.projeto = p_projeto and k.campanha = c.id) a
$$;

create or replace function public.investimento_cobertura(p_projeto text, p_desde date, p_ate date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select investimento_cobertura_periodo(p_projeto, p_desde, p_ate, false)
$$;

create or replace function public.campanhas_com_cobertura(p_projeto text, p_desde date, p_ate date, p_visao text, p_toque text)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('tabela', campanhas_tabela(p_projeto, p_desde, p_ate, p_visao, p_toque),
    'cobertura', investimento_cobertura_periodo(p_projeto, p_desde, p_ate, true))
$$;

revoke execute on function public.investimento_importar(text, text, text, text, date, date, bigint[], jsonb),
  public.investimento_dias(text, date, date), public.investimento_cobertura_periodo(text, date, date, boolean), public.investimento_contas(text)
  from public, anon, authenticated;
