-- Impressão digital do banco, para conferir uma restauração (README, seção 3D, "Restaurar em outra máquina").
-- Rode no banco original e no restaurado: as linhas precisam sair iguais. Só lê; não mostra nenhum dado de visita,
-- só contagens, somas e resumos (md5) de projetos e campanhas.
--   docker compose exec -T banco psql -U postgres -tA < conferir.sql
select linha from (
  select 'linhas ' || c.relname || ' ' || (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', c.relname), false, true, '')))[1]::text linha
    from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r' and c.relpersistence = 'p' and c.relname <> '_migracoes'   -- sem as UNLOGGED (limites por minuto) e o controle de migrações da VPS
  -- conteúdo de cada tabela: soma dos resumos (md5) das linhas, sem ordem e sem juntar tudo na memória. Muda se
  -- qualquer valor mudar (50 caminhos trocados passavam só com a contagem: auditoria O03); não mostra nenhum valor
  union all select 'conteudo ' || c.relname || ' ' || (xpath('/row/h/text()', query_to_xml(format(
      'select coalesce(sum((''x'' || substr(md5(to_jsonb(t)::text), 1, 15))::bit(60)::bigint), 0) h from public.%I t', c.relname), false, true, '')))[1]::text
    from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r' and c.relpersistence = 'p' and c.relname <> '_migracoes'
  union all select 'receita dos negocios ' || coalesce(sum(receita), 0) from public.negocios
  union all select 'investimento ativo ' || coalesce(sum(valor), 0) from public.investimentos where substituido_por is null
  union all select 'projetos e configuracoes ' || md5(coalesce(string_agg(to_jsonb(p)::text, '|' order by id), '')) from public.projetos p
  union all select 'campanhas ' || md5(coalesce(string_agg(to_jsonb(c)::text, '|' order by projeto, id), '')) from public.campanhas c
  union all select 'vinculos de anuncio ' || md5(coalesce(string_agg(to_jsonb(v)::text, '|' order by to_jsonb(v)::text), '')) from public.anuncio_vinculos v
  union all select 'apelidos de campanha ' || md5(coalesce(string_agg(to_jsonb(a)::text, '|' order by to_jsonb(a)::text), '')) from public.campanha_apelidos a
  union all select 'funcoes abertas a anon/authenticated ' || coalesce(string_agg(p.proname, ',' order by p.proname), '-')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
  union all select 'tabelas sem RLS ' || coalesce(string_agg(c.relname, ',' order by c.relname), '-')
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity and c.relname <> '_migracoes'
) t order by 1;
