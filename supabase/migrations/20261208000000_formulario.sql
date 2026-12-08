-- Formulário acionável: o painel passa a dizer o que corrigir, não só onde as pessoas pararam.
--   campos_erros()  por campo, quantas vezes a validação do navegador recusou e por qual motivo (valueMissing,
--                   typeMismatch…: o tipo da recusa, nunca o que foi digitado)
--   relatorio()     + campos_erros, + campos_anterior (o mesmo formulário no período anterior, para comparar).
--                   O período anterior já era calculado inteiro para o resumo: agora é calculado uma vez só e
--                   aproveitado para os dois.

create or replace function public.campos_erros(
  p_projeto text, p_desde timestamptz, p_ate timestamptz,
  p_caminho text default null, p_fonte text default null, p_disp text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x.caminho, x.campo, x.n desc), '[]') from (
    select caminho, dados->>'campo' campo, coalesce(nullif(dados->>'erro', ''), 'outro') erro, count(*) n
    from eventos_filtrados(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp)
    where tipo = 'campo' and dados->>'acao' = 'erro'
    group by 1, 2, 3) x
$$;

create or replace function public.relatorio(
  p_projeto text, p_desde timestamptz, p_ate timestamptz default now(),
  p_caminho text default null, p_fonte text default null, p_disp text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select relatorio_periodo(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp)
      || relatorio_extra(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp)
      || jsonb_build_object(
           'anterior', ant.r->'resumo',
           'campos_anterior', ant.r->'campos',
           'campos_erros', campos_erros(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp),
           'pessoas', pessoas_periodo(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp),
           'config', (select config from projetos where id = p_projeto),
           -- endereço do site para o fundo do mapa de calor: o primeiro domínio https sem curinga
           'site', (select o from projetos, unnest(origens) o where id = p_projeto and o like 'https://%' and o not like '%*' order by length(o) limit 1))
  from (select relatorio_periodo(p_projeto, p_desde - (p_ate - p_desde), p_desde, p_caminho, p_fonte, p_disp) r) ant
$$;

revoke execute on function public.campos_erros(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
revoke execute on function public.relatorio(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
