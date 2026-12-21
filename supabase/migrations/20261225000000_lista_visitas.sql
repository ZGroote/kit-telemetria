-- Visitas da lista de projetos com a regra do relatório: sessão com página aberta (view com pv), não qualquer evento.
-- Uma sessão só com "tempo", meta ou erro aparecia como 1 visita na lista e 0 no relatório (auditoria de 20/12, O04).
create or replace function public.projetos_resumo(p_desde timestamptz)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'nome', p.nome,
    'sessoes', (select count(distinct sessao) from eventos e where e.projeto = p.id and e.criado >= p_desde and e.tipo = 'view' and e.pv is not null),
    'ultimo', (select max(criado) from eventos e where e.projeto = p.id))
    order by p.id), '[]')
  from projetos p;
$$;
revoke execute on function public.projetos_resumo(timestamptz) from public, anon, authenticated;
