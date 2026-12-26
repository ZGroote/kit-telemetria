-- A janela normal continua de sete dias. Uma pendência que já tem vínculo
-- reabre a janela da própria conta, dentro do teto que o importador já aplica.
create function public.anuncios_pendente(p_projeto text, p_fonte text, p_lancado_por text, p_conta text, p_limite date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select legado || jsonb_build_object('desde', least((legado->>'desde')::date, (
    select min(a.dia) from anuncio_gasto_pendente a
    join anuncio_vinculos v using (projeto, plataforma, conta, externo)
    where a.projeto = p_projeto and a.plataforma = p_fonte and a.conta = p_conta and a.dia >= p_limite
  )))
  from anuncios_pendente(p_projeto, p_fonte, p_lancado_por) legado
$$;
revoke execute on function public.anuncios_pendente(text, text, text, text, date) from public, anon, authenticated;

create or replace function public.relatorio_extra(
  p_projeto text, p_desde timestamptz, p_ate timestamptz,
  p_caminho text default null, p_fonte text default null, p_disp text default null)
returns jsonb language sql stable security definer set search_path = public as $$
with e as (
  select * from eventos_filtrados(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp)
), views as (
  select distinct on (pv) pv, id, sessao, criado, dados
  from e where tipo = 'view' and pv is not null order by pv, criado, id
), entrada as (
  select distinct on (sessao) sessao, dados, fonte_de(dados) fonte
  from views order by sessao, coalesce(dados->>'entrada' = '1', false) desc, criado, id
), primeira as (
  select p.*, coalesce(nullif(dados->>'meio', ''), case when fonte = 'direto' then 'direto' else '—' end) meio
  from entrada p
), metas as (
  select sessao, dados->>'nome' nome, count(*) vezes,
    sum((dados->'props'->>'valor')::numeric) filter (where jsonb_typeof(dados->'props'->'valor') = 'number') valor
  from e where tipo = 'goal' group by 1, 2
), por_meta as (
  select p.fonte, p.meio, m.nome, count(*) sessoes, sum(m.vezes) vezes, sum(m.valor) valor
  from primeira p join metas m using (sessao) group by 1, 2, 3
), conv as (select distinct sessao from metas)
select jsonb_build_object(
  'total_erros', (select count(*) from e where tipo = 'erro'),
  'localidade', coalesce((select jsonb_agg(x order by x.sessoes desc) from (
    select coalesce(nullif(p.dados->>'fuso', ''), '—') fuso, coalesce(nullif(p.dados->>'idioma', ''), '—') idioma,
      count(*) sessoes, count(c.sessao) conversoes
    from primeira p left join conv c using (sessao) group by 1, 2) x), '[]'),
  'sem_utm', (select jsonb_build_object('sessoes', count(*), 'conversoes', count(c.sessao))
    from primeira p left join conv c using (sessao) where coalesce(p.dados->>'campanha', '') = ''),
  'metas_por_origem', coalesce((select jsonb_agg(x order by x.nome, x.fonte, x.meio) from por_meta x), '[]'),
  'valor_por_fonte', coalesce((select jsonb_agg(x) from (
    select fonte, meio, sum(valor) valor from por_meta where valor is not null group by 1, 2) x), '[]'),
  'eventos_props', coalesce((select jsonb_agg(x order by x.nome, x.campo, x.sessoes desc) from (
    select v.dados->>'nome' nome, p.key campo, p.value valor, count(*) vezes, count(distinct v.sessao) sessoes
    from e v cross join lateral jsonb_each_text(case when jsonb_typeof(v.dados->'props') = 'object' then v.dados->'props' else '{}' end) p
    where v.tipo = 'evento' group by 1, 2, 3 order by 5 desc limit 300) x), '[]')
);
$$;

-- Acrescenta a prova por data e os centavos por origem à consulta de cobertura da F1.
create or replace function public.investimento_cobertura_periodo(p_projeto text, p_desde date, p_ate date, p_integral boolean)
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
  ), diario as (
    select * from investimento_dias(p_projeto, p_desde, p_ate)
  ), valores as (
    select i.campanha, sum(i.centavos) filter (where i.origem = 'digitado') digitado,
      sum(i.centavos) filter (where i.origem = 'importado') importado
    from diario i where i.campanha is not null group by i.campanha
  ), origens as (
    select i.campanha, i.dia, bool_or(i.origem = 'digitado' and i.lancado) manual,
      bool_or(i.origem = 'importado' and i.lancado) importado, bool_or(i.conta_nao_identificada) conta_nao_identificada
    from diario i group by i.campanha, i.dia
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
      'datas_verificadas', coalesce(x.datas_verificadas, '[]'),
      'centavos_por_origem', jsonb_build_object('digitado', coalesce(v.digitado, 0), 'importado', coalesce(v.importado, 0)),
      'pendentes', coalesce(x.pendentes, '[]'), 'anuncios', a.em is not null, 'conferido_em', a.em,
      'conflitos', coalesce(x.conflitos, '[]'), 'conta_nao_identificada', coalesce(x.conta_nao_identificada, '[]'),
      'fontes', (select coalesce(jsonb_agg(distinct f.plataforma order by f.plataforma), '[]') from fontes f where f.campanha = c.id),
      'fontes_pendentes', coalesce(x.fontes_pendentes, '[]')) order by c.id), '[]')
  from cadastro c left join valores v on v.campanha = c.id
  cross join lateral (select count(*)::int previstos, count(*) filter (where m.ok) verificados,
      jsonb_agg(m.dia order by m.dia) filter (where m.ok) datas_verificadas,
      jsonb_agg(m.dia order by m.dia) filter (where not m.ok and not m.conflito) pendentes,
      jsonb_agg(m.dia order by m.dia) filter (where m.conflito) conflitos,
      jsonb_agg(m.dia order by m.dia) filter (where m.conta_nao_identificada) conta_nao_identificada,
      (select jsonb_agg(distinct f order by f) from marcados e cross join unnest(e.faltam) f
        where e.campanha = c.id and not e.ok and not e.conflito) fontes_pendentes
    from marcados m where m.campanha = c.id) x
  cross join lateral (select max(k.em) em from investimento_conferido k where k.projeto = p_projeto and k.campanha = c.id) a
$$;

create or replace function public.campanhas_com_cobertura(p_projeto text, p_desde date, p_ate date, p_visao text, p_toque text)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with pendencias as (
    select a.dia, a.candidatos, a.centavos,
      case when a.dia < (now() at time zone fuso())::date - 90 then v.campanha end campanha_fora_janela
    from anuncio_gasto_pendente a left join anuncio_vinculos v using (projeto, plataforma, conta, externo)
    where a.projeto = p_projeto and a.dia between p_desde and p_ate
  )
  select jsonb_build_object('tabela', campanhas_tabela(p_projeto, p_desde, p_ate, p_visao, p_toque),
    'cobertura', investimento_cobertura_periodo(p_projeto, p_desde, p_ate, true),
    'pendencias_vinculo', coalesce((select jsonb_agg(to_jsonb(p) order by p.dia, p.candidatos, p.campanha_fora_janela) from (
      select dia, candidatos, campanha_fora_janela, sum(centavos) centavos
      from pendencias group by 1, 2, 3
    ) p), '[]'))
$$;
