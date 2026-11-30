-- Telemetria: uma tabela de eventos e um relatório em SQL.
-- Ninguém de fora lê ou escreve direto: RLS ligado e sem políticas.
-- Só as funções (coletar/relatorio), com a chave de serviço, acessam.

create table public.projetos (
  id      text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  nome    text not null,
  origens text[] not null default '{}',  -- sites que podem enviar; 'http://localhost:*' aceita qualquer porta; vazio = qualquer origem
  criado  timestamptz not null default now()
);

create table public.eventos (
  id      bigint generated always as identity primary key,
  criado  timestamptz not null default now(),
  projeto text not null references public.projetos(id) on delete cascade,
  sessao  text not null,
  pv      text,                -- uma abertura de página
  tipo    text not null check (tipo in ('view','tempo','clique','erro','etapa','inventario','evento')),
  caminho text not null,
  dados   jsonb not null default '{}'
);
create index eventos_projeto_criado on public.eventos (projeto, criado);

alter table public.projetos enable row level security;
alter table public.eventos  enable row level security;

-- Cadastre aqui seus sites (troque pelos seus domínios, com e sem www).
-- "teste" só aceita https://teste.invalid (domínio reservado, nenhum site real tem): serve para o teste.mjs.
insert into public.projetos (id, nome, origens) values
  ('meu-site', 'Meu site', array['https://exemplo.com.br','https://www.exemplo.com.br','http://localhost:*']),
  ('teste',    'Testes',   array['https://teste.invalid']);

-- Relatório de um projeto num período. "tempo" chega acumulado várias vezes
-- por página (ao trocar de aba, ao sair): vale sempre o maior valor de cada pv.
-- O funil começa em "visitou o site" e mostra por onde entraram as visitas que chegaram a ele.
-- Fuso dos dias em "por_dia": troque 'America/Sao_Paulo' se precisar.
create or replace function public.relatorio(p_projeto text, p_desde timestamptz, p_ate timestamptz default now())
returns jsonb language sql stable security definer set search_path = public as $$
with e as (
  select * from eventos where projeto = p_projeto and criado >= p_desde and criado < p_ate
),
views as (
  select distinct on (pv) pv, id, sessao, caminho, criado, dados from e where tipo = 'view' and pv is not null order by pv, criado, id
),
tempo as (
  select pv,
         max((dados->>'ativo_s')::numeric) ativo_s, max((dados->>'rolagem')::numeric) rolagem,
         max((dados->>'lcp')::numeric) lcp, max((dados->>'cls')::numeric) cls,
         max((dados->>'ttfb')::numeric) ttfb, max((dados->>'carga')::numeric) carga
  from e where tipo = 'tempo' group by pv
),
pvs as (select v.*, t.ativo_s, t.rolagem, t.lcp, t.cls, t.ttfb, t.carga from views v left join tempo t using (pv)),
sess as (select sessao, min(criado) inicio, count(*) paginas, sum(coalesce(ativo_s, 0)) ativo_s from pvs group by sessao),
primeira as (select distinct on (sessao) sessao, caminho, dados from pvs order by sessao, criado, id),
ultima as (select distinct on (sessao) sessao, caminho from pvs order by sessao, criado desc, id desc),
secoes as (
  select t.pv, s.key secao, max(s.value::numeric) seg
  from e t cross join lateral jsonb_each_text(case when jsonb_typeof(t.dados->'secoes') = 'object' then t.dados->'secoes' else '{}' end) s
  where t.tipo = 'tempo' group by t.pv, s.key
),
cliques as (select caminho, dados->>'alvo' alvo, count(*) n, count(distinct sessao) sessoes from e where tipo = 'clique' group by 1, 2),
inventario as (
  select distinct caminho, a alvo from e cross join lateral jsonb_array_elements_text(
    case when jsonb_typeof(dados->'alvos') = 'array' then dados->'alvos' else '[]' end) a
  where tipo = 'inventario'
)
select jsonb_build_object(
  'projeto', p_projeto, 'desde', p_desde, 'ate', p_ate,
  'resumo', (select jsonb_build_object(
      'sessoes', (select count(*) from sess),
      'visualizacoes', (select count(*) from pvs),
      'paginas_por_sessao', (select round(avg(paginas), 2) from sess),
      'tempo_medio_sessao_s', (select round(avg(ativo_s)) from sess),
      'tempo_medio_pagina_s', (select round(avg(ativo_s)) from pvs where ativo_s is not null),
      'sairam_na_primeira_pagina', (select count(*) from sess where paginas = 1))),
  'por_dia', coalesce((select jsonb_agg(x order by x.dia) from (
      select to_char(inicio at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') dia, count(*) sessoes from sess group by 1) x), '[]'),
  'origens', coalesce((select jsonb_agg(x order by x.sessoes desc) from (
      select coalesce(nullif(dados->>'utm', ''), nullif(dados->>'ref', ''), 'direto') origem, count(*) sessoes from primeira group by 1) x), '[]'),
  'dispositivos', coalesce((select jsonb_agg(x order by x.sessoes desc) from (
      select dados->>'disp' dispositivo, dados->>'so' sistema, dados->>'nav' navegador, count(*) sessoes from primeira group by 1, 2, 3) x), '[]'),
  'paginas', coalesce((select jsonb_agg(x order by x.visualizacoes desc) from (
      select p.caminho,
             count(*) visualizacoes,
             count(distinct p.sessao) sessoes,
             round(avg(p.ativo_s)) tempo_medio_s,
             round(avg(p.rolagem)) rolagem_media,
             (select count(*) from ultima u where u.caminho = p.caminho) saidas,
             round(100.0 * (select count(*) from ultima u where u.caminho = p.caminho) / count(*)) taxa_saida,
             round((percentile_cont(0.75) within group (order by p.lcp))::numeric) lcp_p75_ms,
             round((percentile_cont(0.75) within group (order by p.cls))::numeric, 3) cls_p75,
             round((percentile_cont(0.75) within group (order by p.carga))::numeric) carga_p75_ms
      from pvs p group by p.caminho) x), '[]'),
  'secoes', coalesce((select jsonb_agg(x order by x.caminho, x.alcance desc) from (
      select v.caminho, s.secao,
             round(100.0 * count(*) filter (where s.seg >= 1) / (select count(*) from pvs where pvs.caminho = v.caminho)) alcance,
             round(avg(s.seg) filter (where s.seg >= 1)) tempo_medio_s
      from secoes s join views v using (pv) group by v.caminho, s.secao) x), '[]'),
  'cliques', coalesce((select jsonb_agg(x order by x.cliques desc) from (
      select caminho, alvo, n cliques, sessoes from cliques order by n desc limit 100) x), '[]'),
  'nunca_clicados', coalesce((select jsonb_agg(x order by x.caminho, x.alvo) from (
      select i.caminho, i.alvo from inventario i
      where not exists (select 1 from cliques c where c.caminho = i.caminho and c.alvo = i.alvo)) x), '[]'),
  'funil', coalesce((select jsonb_agg(x order by x.ordem, x.sessoes desc) from (
      select 'visitou o site' etapa, -1 ordem, (select count(*) from sess) sessoes
      union all
      select dados->>'nome', min(coalesce((dados->>'ordem')::int, 0)), count(distinct sessao)
      from e where tipo = 'etapa' group by 1) x), '[]'),
  -- por onde entraram e de onde vieram as visitas que chegaram ao funil
  'entradas_funil', coalesce((select jsonb_agg(x order by x.sessoes desc) from (
      select pr.caminho entrada,
             coalesce(nullif(pr.dados->>'utm', ''), nullif(pr.dados->>'ref', ''), 'direto') origem,
             count(*) sessoes,
             count(*) filter (where f.ultima = (select max((dados->>'ordem')::int) from e where tipo = 'etapa')) chegaram_ao_fim
      from (select sessao, max((dados->>'ordem')::int) ultima from e where tipo = 'etapa' group by sessao) f
      join primeira pr using (sessao)
      group by 1, 2) x), '[]'),
  'eventos', coalesce((select jsonb_agg(x order by x.vezes desc) from (
      select dados->>'nome' nome, count(*) vezes, count(distinct sessao) sessoes from e where tipo = 'evento' group by 1) x), '[]'),
  'erros', coalesce((select jsonb_agg(x order by x.vezes desc) from (
      select caminho, dados->>'msg' mensagem, dados->>'fonte' fonte, count(*) vezes, count(distinct sessao) sessoes, max(criado) ultimo
      from e where tipo = 'erro' group by 1, 2, 3 order by 4 desc limit 50) x), '[]')
);
$$;

create or replace function public.projetos_resumo(p_desde timestamptz)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'nome', p.nome,
    'sessoes', (select count(distinct sessao) from eventos e where e.projeto = p.id and e.criado >= p_desde))
    order by p.id), '[]')
  from projetos p;
$$;

revoke execute on function public.relatorio(text, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.projetos_resumo(timestamptz) from public, anon, authenticated;
