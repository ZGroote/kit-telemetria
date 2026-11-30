-- Configurações de cada projeto, editadas na aba Configurações do painel:
-- o que coletar (tempo, cliques, erros, velocidade, metas, visitante do dia) e se reconhece quem volta.
-- Vazio = tudo ligado e identificação desligada (os padrões ficam em _shared/regras.ts).
alter table public.projetos add column config jsonb not null default '{}';
