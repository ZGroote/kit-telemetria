-- Painel: a série diária do período anterior (mesma duração), para o gráfico de visitas comparar as duas curvas.
-- O período anterior já era calculado inteiro (ant.r); só passa a devolver também o por_dia dele.
create or replace function public.relatorio(
  p_projeto text, p_desde timestamptz, p_ate timestamptz default now(),
  p_caminho text default null, p_fonte text default null, p_disp text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select relatorio_periodo(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp)
      || relatorio_extra(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp)
      || jsonb_build_object(
           'anterior', ant.r->'resumo',
           'por_dia_anterior', coalesce(ant.r->'por_dia', '[]'::jsonb),
           'campos_anterior', ant.r->'campos',
           'campos_erros', campos_erros(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp),
           'pessoas', pessoas_periodo(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp),
           'config', (select config from projetos where id = p_projeto),
           -- endereço do site para o fundo do mapa de calor: o primeiro domínio https sem curinga
           'site', (select o from projetos, unnest(origens) o where id = p_projeto and o like 'https://%' and o not like '%*' order by length(o) limit 1))
  from (select relatorio_periodo(p_projeto, p_desde - (p_ate - p_desde), p_desde, p_caminho, p_fonte, p_disp) r) ant
$$;
revoke execute on function public.relatorio(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
