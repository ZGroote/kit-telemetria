-- Último evento recebido de cada projeto, fora do período escolhido: o painel separa "a coleta está ligada e chegou
-- algo" de "não houve visita neste período" (OPS-01). Usa o índice eventos_projeto_criado: uma leitura por projeto.
create or replace function public.projetos_resumo(p_desde timestamptz)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'nome', p.nome,
    'sessoes', (select count(distinct sessao) from eventos e where e.projeto = p.id and e.criado >= p_desde),
    'ultimo', (select max(criado) from eventos e where e.projeto = p.id))
    order by p.id), '[]')
  from projetos p;
$$;
revoke execute on function public.projetos_resumo(timestamptz) from public, anon, authenticated;
