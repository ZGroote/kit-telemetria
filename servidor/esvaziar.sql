-- Esvazia um banco RECÉM-INSTALADO para receber os dados de outra instalação (README, "Mudar entre Supabase e VPS").
-- Tira os projetos de exemplo que a primeira migração cadastra, que bateriam com os que chegam.
-- Recusa se o banco já recebeu visitas ou negócios: aí ele não é novo e isto apagaria dados.
do $$
begin
  if exists (select from public.eventos) or exists (select from public.negocios) then
    raise exception 'este banco já tem visitas ou negócios: esvaziar.sql só roda numa instalação nova';
  end if;
  execute (select 'truncate ' || string_agg(format('public.%I', c.relname), ', ') || ' cascade'
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind = 'r' and c.relname <> '_migracoes');
end $$;
