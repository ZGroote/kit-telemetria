-- Tabela de campanhas e cobertura do gasto numa leitura só (auditoria de 20/12, R06). Eram duas chamadas: uma importação
-- gravada entre elas juntava o investimento antigo com a cobertura nova e dava um retorno que nunca existiu (1,71 em
-- vez de 0,86). Um comando só vê um retrato do banco: as duas funções (stable) leem o mesmo estado.
create or replace function public.campanhas_com_cobertura(p_projeto text, p_desde date, p_ate date, p_visao text, p_toque text)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('tabela', campanhas_tabela(p_projeto, p_desde, p_ate, p_visao, p_toque),
                            'cobertura', investimento_cobertura(p_projeto, p_desde, p_ate))
$$;
revoke execute on function public.campanhas_com_cobertura(text, date, date, text, text) from public, anon, authenticated;
