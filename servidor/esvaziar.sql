-- Esvazia um banco RECÉM-INSTALADO para receber os dados de outra instalação (README, "Mudar entre Supabase e VPS").
-- Tira os projetos de exemplo que a primeira migração cadastra, que bateriam com os que chegam.
-- Só mexe nas tabelas do kit (lista abaixo; o teste-sql.mjs confere que ela tem todas as das migrações), sem cascade:
-- tabela de outro sistema no mesmo banco fica intacta, e uma que aponte para o kit faz tudo falhar antes de apagar.
-- Recusa se alguma tabela do kit, fora projetos e o histórico de configuração deles, já tiver linha: com campanha,
-- gasto, visita ou negócio o banco não é novo e isto apagaria dados.
do $$
declare
  kit text[] := array['alertas_estado', 'anuncio_decisoes', 'anuncio_gasto_pendente', 'anuncio_vinculos', 'anuncios_estado', 'campanha_apelidos', 'campanha_decisoes',
    'campanhas', 'coleta_mudancas', 'conversoes_enviadas', 'eventos', 'investimento_conferido', 'investimentos', 'limites', 'negocios',
    'negocios_codigos', 'negocios_estado', 'negocios_historico', 'projetos', 'sais', 'visitas_metas', 'visitas_origem'];
  t text; tem boolean;
begin
  foreach t in array kit loop
    if to_regclass(format('public.%I', t)) is null then
      raise exception 'falta a tabela % no destino: aplique todas as migrações antes de esvaziar', t;
    end if;
    continue when t in ('projetos', 'coleta_mudancas');
    execute format('select exists (select from public.%I)', t) into tem;
    if tem then
      raise exception 'este banco já tem dados (tabela %): esvaziar.sql só roda numa instalação nova', t;
    end if;
  end loop;
  execute 'truncate ' || (select string_agg(format('public.%I', x), ', ') from unnest(kit) x);
end $$;
