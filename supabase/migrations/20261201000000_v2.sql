-- Telemetria v2: visitante do dia (sem cookie e sem guardar IP), limite de envios,
-- metas (goal), origem normalizada, INP, filtros, comparação com o período anterior
-- e limpeza automática de dados antigos. Roda por cima da v1 sem perder dados.

-- Fuso usado para "dia" (troca do sal e gráfico por dia). Mude aqui se precisar.
create or replace function public.fuso() returns text language sql immutable as $$ select 'America/Sao_Paulo' $$;

alter table public.projetos add column guardar_dias int not null default 400 check (guardar_dias between 1 and 3650);
alter table public.eventos add column visitante text;   -- código do visitante, muda todo dia
alter table public.eventos drop constraint eventos_tipo_check;
alter table public.eventos add constraint eventos_tipo_check
  check (tipo in ('view','tempo','clique','erro','etapa','inventario','evento','goal'));

-- Sal do dia: 32 bytes aleatórios, sorteados na primeira visita do dia; o de ontem é apagado.
-- Sem o sal antigo, ninguém (nem quem tem acesso ao banco) recalcula o código de um dia passado.
create table public.sais (dia date primary key, sal bytea not null);
-- Contador de envios por minuto. "unlogged": é descartável, não precisa sobreviver a uma queda.
create unlogged table public.limites (
  chave  text not null,
  minuto timestamptz not null,
  n      int not null,
  primary key (chave, minuto)
);
alter table public.sais    enable row level security;
alter table public.limites enable row level security;

-- Chamado pela função "coletar" a cada lote. Devolve o código do visitante do dia
-- e se o lote cabe no limite. Na primeira chamada do dia também faz a faxina.
create or replace function public.porteiro(
  p_projeto text, p_ip text, p_ua text, p_eventos int, p_max_visitante int, p_max_ip int)
returns table (visitante text, liberado boolean)
language plpgsql security definer set search_path = public as $$
declare
  v_hoje date := (now() at time zone fuso())::date;
  v_min  timestamptz := date_trunc('minute', now());
  v_sal  bytea;
  v_vis  text;
  v_nv   int;
  v_ni   int;
  v_novo int;
begin
  select s.sal into v_sal from sais s where s.dia = v_hoje;
  if v_sal is null then
    insert into sais values (v_hoje, uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()))
      on conflict (dia) do nothing;
    get diagnostics v_novo = row_count;
    select s.sal into v_sal from sais s where s.dia = v_hoje;
    if v_novo = 1 then   -- só quem sorteou o sal faz a faxina (duas coletas ao mesmo tempo não repetem)
      delete from sais s where s.dia < v_hoje;
      -- ponytail: faxina dentro de uma coleta, 1x por dia; mover para pg_cron se o volume crescer
      delete from eventos e using projetos p
        where e.projeto = p.id and e.criado < now() - make_interval(days => p.guardar_dias);
    end if;
  end if;

  v_vis := left(encode(sha256(v_sal || convert_to(p_projeto || '|' || coalesce(p_ip, '') || '|' || coalesce(p_ua, ''), 'UTF8')), 'hex'), 16);

  insert into limites as l values ('v' || v_vis, v_min, p_eventos)
    on conflict (chave, minuto) do update set n = l.n + excluded.n returning l.n into v_nv;
  insert into limites as l values ('i' || left(encode(sha256(v_sal || convert_to(coalesce(p_ip, ''), 'UTF8')), 'hex'), 16), v_min, p_eventos)
    on conflict (chave, minuto) do update set n = l.n + excluded.n returning l.n into v_ni;
  delete from limites l where l.minuto < v_min - interval '1 minute';

  return query select v_vis, v_nv <= p_max_visitante and v_ni <= p_max_ip;
end $$;

-- Fonte da visita. Eventos da v1 não têm "fonte": cai no utm antigo, depois no site anterior.
create or replace function public.fonte_de(d jsonb) returns text language sql immutable as $$
  select coalesce(
    nullif(d->>'fonte', ''),
    case when jsonb_typeof(d->'utm') = 'string' then nullif(d->>'utm', '') end,
    nullif(d->>'ref', ''),
    'direto')
$$;

-- Eventos de um período, já com os filtros. Todos filtram a visita inteira:
-- fonte e aparelho pela primeira página dela; caminho = visitas que passaram por aquela página
-- (assim origem, entrada, saída e metas continuam certas com o filtro de página).
create or replace function public.eventos_filtrados(
  p_projeto text, p_desde timestamptz, p_ate timestamptz, p_caminho text, p_fonte text, p_disp text)
returns setof public.eventos language sql stable set search_path = public as $$
  with base as (
    select * from eventos where projeto = p_projeto and criado >= p_desde and criado < p_ate
  ),
  aceitas as (
    select sessao from (
      select distinct on (sessao) sessao, dados from base where tipo = 'view' order by sessao, criado, id
    ) s
    where (p_fonte is null or fonte_de(dados) = p_fonte) and (p_disp is null or dados->>'disp' = p_disp)
      and (p_caminho is null or exists (
        select 1 from base v where v.sessao = s.sessao and v.tipo = 'view' and v.caminho = p_caminho))
  )
  select * from base b
  where p_fonte is null and p_disp is null and p_caminho is null or b.sessao in (select sessao from aceitas)
$$;

create or replace function public.relatorio_periodo(
  p_projeto text, p_desde timestamptz, p_ate timestamptz,
  p_caminho text default null, p_fonte text default null, p_disp text default null)
returns jsonb language sql stable security definer set search_path = public as $$
with e as (
  select * from eventos_filtrados(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp)
),
views as (
  select distinct on (pv) pv, id, sessao, visitante, caminho, criado, dados
  from e where tipo = 'view' and pv is not null order by pv, criado, id
),
-- "tempo" chega acumulado várias vezes por página: vale sempre o maior valor de cada pv
tempo as (
  select pv,
         max((dados->>'ativo_s')::numeric) ativo_s, max((dados->>'rolagem')::numeric) rolagem,
         max((dados->>'lcp')::numeric) lcp, max((dados->>'cls')::numeric) cls, max((dados->>'inp')::numeric) inp,
         max((dados->>'ttfb')::numeric) ttfb, max((dados->>'carga')::numeric) carga
  from e where tipo = 'tempo' group by pv
),
pvs as (
  select v.*, t.ativo_s, t.rolagem, t.lcp, t.cls, t.inp, t.ttfb, t.carga from views v left join tempo t using (pv)
),
sess as (select sessao, min(criado) inicio, count(*) paginas, sum(coalesce(ativo_s, 0)) ativo_s from pvs group by sessao),
primeira as (
  select distinct on (sessao) sessao, caminho, visitante, dados,
         fonte_de(dados) fonte, coalesce(nullif(dados->>'meio', ''), '—') meio, coalesce(dados->>'campanha', '') campanha
  from pvs order by sessao, criado, id
),
ultima as (select distinct on (sessao) sessao, caminho from pvs order by sessao, criado desc, id desc),
conv as (select distinct sessao from e where tipo = 'goal'),
-- só conta conversão de visita que tem página aberta no período
conv_sess as (select sessao from conv join sess using (sessao)),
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
),
total as (select count(*) n from sess)
select jsonb_build_object(
  'projeto', p_projeto, 'desde', p_desde, 'ate', p_ate,
  'filtros', jsonb_build_object('caminho', p_caminho, 'fonte', p_fonte, 'disp', p_disp),
  'resumo', jsonb_build_object(
      'sessoes', (select n from total),
      'visualizacoes', (select count(*) from pvs),
      -- o código muda todo dia, então isto é a soma das pessoas diferentes de cada dia.
      -- null = período só com dados da v1 (sem código de visitante)
      'visitantes', (select nullif(count(distinct visitante), 0) from pvs),
      'paginas_por_sessao', (select round(avg(paginas), 2) from sess),
      'tempo_medio_sessao_s', (select round(avg(ativo_s)) from sess),
      'tempo_medio_pagina_s', (select round(avg(ativo_s)) from pvs where ativo_s is not null),
      'sairam_na_primeira_pagina', (select count(*) from sess where paginas = 1),
      'conversoes', (select count(*) from conv_sess),
      'taxa_conversao', (select round(100.0 * (select count(*) from conv_sess) / nullif(n, 0), 1) from total)),
  'por_dia', coalesce((select jsonb_agg(x order by x.dia) from (
      select to_char(p.criado at time zone fuso(), 'YYYY-MM-DD') dia,
             count(distinct p.sessao) filter (where p.criado = s.inicio) sessoes,
             count(distinct p.visitante) visitantes
      from pvs p join sess s using (sessao) group by 1) x), '[]'),
  'fontes', coalesce((select jsonb_agg(x order by x.sessoes desc) from (
      select pr.fonte, pr.meio, count(*) sessoes, count(distinct pr.visitante) visitantes, count(c.sessao) conversoes
      from primeira pr left join conv_sess c using (sessao) group by 1, 2) x), '[]'),
  'campanhas', coalesce((select jsonb_agg(x order by x.sessoes desc) from (
      select pr.campanha, pr.fonte, count(*) sessoes, count(c.sessao) conversoes
      from primeira pr left join conv_sess c using (sessao) where pr.campanha <> '' group by 1, 2) x), '[]'),
  'dispositivos', coalesce((select jsonb_agg(x order by x.sessoes desc) from (
      select dados->>'disp' dispositivo, dados->>'so' sistema, dados->>'nav' navegador, count(*) sessoes from primeira group by 1, 2, 3) x), '[]'),
  'paginas', coalesce((select jsonb_agg(x order by x.visualizacoes desc) from (
      select p.caminho,
             count(*) visualizacoes,
             count(distinct p.sessao) sessoes,
             count(distinct p.visitante) visitantes,
             round(avg(p.ativo_s)) tempo_medio_s,
             round(avg(p.rolagem)) rolagem_media,
             (select count(*) from ultima u where u.caminho = p.caminho) saidas,
             round(100.0 * (select count(*) from ultima u where u.caminho = p.caminho) / count(*)) taxa_saida,
             round((percentile_cont(0.75) within group (order by p.lcp))::numeric) lcp_p75_ms,
             round((percentile_cont(0.75) within group (order by p.inp))::numeric) inp_p75_ms,
             round((percentile_cont(0.75) within group (order by p.cls))::numeric, 3) cls_p75,
             round((percentile_cont(0.75) within group (order by p.carga))::numeric) carga_p75_ms
      from pvs p group by p.caminho) x), '[]'),
  'vitals', (select jsonb_build_object(
      'lcp_p75_ms', round((percentile_cont(0.75) within group (order by lcp))::numeric),
      'inp_p75_ms', round((percentile_cont(0.75) within group (order by inp))::numeric),
      'cls_p75', round((percentile_cont(0.75) within group (order by cls))::numeric, 3),
      'amostras', count(lcp)) from pvs),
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
      select 'visitou o site' etapa, -1 ordem, (select n from total) sessoes
      union all
      select dados->>'nome', min(coalesce((dados->>'ordem')::int, 0)), count(distinct sessao)
      from e where tipo = 'etapa' group by 1) x), '[]'),
  -- por onde entraram e de onde vieram as visitas que chegaram ao funil
  'entradas_funil', coalesce((select jsonb_agg(x order by x.sessoes desc) from (
      select pr.caminho entrada, pr.fonte origem, count(*) sessoes,
             count(*) filter (where f.ultima = (select max((dados->>'ordem')::int) from e where tipo = 'etapa')) chegaram_ao_fim
      from (select sessao, max((dados->>'ordem')::int) ultima from e where tipo = 'etapa' group by sessao) f
      join primeira pr using (sessao)
      group by 1, 2) x), '[]'),
  'goals', coalesce((select jsonb_agg(x order by x.sessoes desc) from (
      select dados->>'nome' nome, count(*) vezes, count(distinct sessao) sessoes,
             round(100.0 * count(distinct sessao) / nullif((select n from total), 0), 1) taxa,
             sum((dados->'props'->>'valor')::numeric) filter (where jsonb_typeof(dados->'props'->'valor') = 'number') valor
      from e join sess using (sessao) where tipo = 'goal' group by 1) x), '[]'),
  'eventos', coalesce((select jsonb_agg(x order by x.vezes desc) from (
      select dados->>'nome' nome, count(*) vezes, count(distinct sessao) sessoes from e where tipo = 'evento' group by 1) x), '[]'),
  'erros', coalesce((select jsonb_agg(x order by x.vezes desc) from (
      select caminho, dados->>'msg' mensagem, dados->>'fonte' fonte, count(*) vezes, count(distinct sessao) sessoes, max(criado) ultimo
      from e where tipo = 'erro' group by 1, 2, 3 order by 4 desc limit 50) x), '[]')
);
$$;

-- Relatório + resumo do período anterior de mesma duração (para as setas ▲▼ do painel).
-- ponytail: calcula o relatório anterior inteiro só para usar o resumo; separar se ficar lento.
drop function if exists public.relatorio(text, timestamptz, timestamptz);
create function public.relatorio(
  p_projeto text, p_desde timestamptz, p_ate timestamptz default now(),
  p_caminho text default null, p_fonte text default null, p_disp text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select relatorio_periodo(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp)
      || jsonb_build_object('anterior',
           relatorio_periodo(p_projeto, p_desde - (p_ate - p_desde), p_desde, p_caminho, p_fonte, p_disp)->'resumo')
$$;

revoke execute on function public.porteiro(text, text, text, int, int, int) from public, anon, authenticated;
revoke execute on function public.eventos_filtrados(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
revoke execute on function public.relatorio_periodo(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
revoke execute on function public.relatorio(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
