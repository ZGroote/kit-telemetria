-- Diagnóstico: o que faltava para entender onde e por que as visitas desistem.
--   campo          novo tipo de evento: nome do campo de formulário alcançado ou recusado pela validação (nunca o valor)
--   entradas       por qual página as visitas entram no site, com conversões
--   funil_por_entrada  o funil separado pela página de entrada
--   tempo_etapas   mediana do tempo entre um passo do funil e o anterior
--   campos         até onde chegaram no formulário, erros e onde pararam
--   por_aparelho   visitas, conversões e velocidade por aparelho e qualidade da rede
--   secoes         + viram/aberturas (o n por trás do alcance); cliques + destino (domínio do link)
--   visitantes     null (e não 0) em dia/fonte só com dados da v1; meio "direto" para a fonte direto da v1

alter table public.eventos drop constraint eventos_tipo_check;
alter table public.eventos add constraint eventos_tipo_check
  check (tipo in ('view','tempo','clique','erro','etapa','inventario','evento','goal','campo'));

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
         fonte_de(dados) fonte, coalesce(nullif(dados->>'meio', ''), case when fonte_de(dados) = 'direto' then 'direto' else '—' end) meio,
         coalesce(dados->>'campanha', '') campanha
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
cliques as (
  select caminho, dados->>'alvo' alvo, max(dados->>'destino') destino, count(*) n, count(distinct sessao) sessoes
  from e where tipo = 'clique' group by 1, 2
),
inventario as (
  select distinct caminho, a alvo from e cross join lateral jsonb_array_elements_text(
    case when jsonb_typeof(dados->'alvos') = 'array' then dados->'alvos' else '[]' end) a
  where tipo = 'inventario'
),
-- funil: 1ª vez de cada passo em cada visita; o tempo de um passo é desde o passo anterior que a visita fez
etapas as (
  select sessao, dados->>'nome' nome, min(coalesce((dados->>'ordem')::int, 0)) ordem, min(criado) quando
  from e where tipo = 'etapa' group by 1, 2
),
passos as (
  select nome, extract(epoch from quando - lag(quando) over (partition by sessao order by ordem, quando)) seg from etapas
),
-- campos de formulário: "foco" (chegou ao campo, 1x por página) e "erro" (validação do navegador)
campos as (select sessao, caminho, dados->>'campo' campo, dados->>'acao' acao, criado, id from e where tipo = 'campo'),
ultimo_campo as (
  select distinct on (sessao) sessao, caminho, campo from campos where acao = 'foco' order by sessao, criado desc, id desc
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
             nullif(count(distinct p.visitante), 0) visitantes   -- null = dia só com dados da v1 (sem código)
      from pvs p join sess s using (sessao) group by 1) x), '[]'),
  'fontes', coalesce((select jsonb_agg(x order by x.sessoes desc) from (
      select pr.fonte, pr.meio, count(*) sessoes, nullif(count(distinct pr.visitante), 0) visitantes, count(c.sessao) conversoes
      from primeira pr left join conv_sess c using (sessao) group by 1, 2) x), '[]'),
  'campanhas', coalesce((select jsonb_agg(x order by x.sessoes desc) from (
      select pr.campanha, pr.fonte, count(*) sessoes, count(c.sessao) conversoes
      from primeira pr left join conv_sess c using (sessao) where pr.campanha <> '' group by 1, 2) x), '[]'),
  'dispositivos', coalesce((select jsonb_agg(x order by x.sessoes desc) from (
      select dados->>'disp' dispositivo, dados->>'so' sistema, dados->>'nav' navegador, count(*) sessoes from primeira group by 1, 2, 3) x), '[]'),
  -- página por onde a visita entrou no site
  'entradas', coalesce((select jsonb_agg(x order by x.sessoes desc) from (
      select pr.caminho entrada, count(*) sessoes, count(c.sessao) conversoes
      from primeira pr left join conv_sess c using (sessao) group by 1) x), '[]'),
  -- aparelho e qualidade da rede: visitas, conversões e velocidade (p75) de cada combinação
  'por_aparelho', coalesce((select jsonb_agg(x order by x.sessoes desc) from (
      select coalesce(p.dados->>'disp', '—') dispositivo, coalesce(nullif(p.dados->>'rede', ''), '—') rede,
             count(distinct p.sessao) sessoes, count(distinct c.sessao) conversoes,
             round((percentile_cont(0.75) within group (order by p.lcp))::numeric) lcp_p75_ms,
             round((percentile_cont(0.75) within group (order by p.inp))::numeric) inp_p75_ms,
             round((percentile_cont(0.75) within group (order by p.cls))::numeric, 3) cls_p75,
             count(p.lcp) amostras
      from pvs p left join conv_sess c using (sessao) group by 1, 2) x), '[]'),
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
             count(*) filter (where s.seg >= 1) viram, (select count(*) from pvs where pvs.caminho = v.caminho) aberturas,
             round(100.0 * count(*) filter (where s.seg >= 1) / (select count(*) from pvs where pvs.caminho = v.caminho)) alcance,
             round(avg(s.seg) filter (where s.seg >= 1)) tempo_medio_s
      from secoes s join views v using (pv) group by v.caminho, s.secao) x), '[]'),
  'cliques', coalesce((select jsonb_agg(x order by x.cliques desc) from (
      select caminho, alvo, destino, n cliques, sessoes from cliques order by n desc limit 100) x), '[]'),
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
  -- o mesmo funil separado pela página de entrada (o painel monta a tabela entrada × passo)
  'funil_por_entrada', coalesce((select jsonb_agg(x order by x.entrada, x.ordem) from (
      select pr.caminho entrada, 'visitou o site' etapa, -1 ordem, count(*) sessoes from primeira pr group by 1
      union all
      select pr.caminho, et.nome, min(et.ordem), count(*) from etapas et join primeira pr using (sessao) group by 1, 2) x), '[]'),
  -- mediana do tempo desde o passo anterior (n = quantas visitas fizeram os dois passos)
  'tempo_etapas', coalesce((select jsonb_agg(x) from (
      select nome etapa, round((percentile_cont(0.5) within group (order by seg))::numeric) mediana_s, count(*) n
      from passos where seg >= 0 group by 1) x), '[]'),
  -- até onde as visitas chegaram no formulário: "pararam" = último campo alcançado por quem não converteu
  'campos', coalesce((select jsonb_agg(x order by x.caminho, x.chegaram desc) from (
      select c.caminho, c.campo,
             count(distinct c.sessao) filter (where c.acao = 'foco') chegaram,
             count(*) filter (where c.acao = 'erro') erros,
             (select count(*) from ultimo_campo u where u.caminho = c.caminho and u.campo = c.campo
                and u.sessao not in (select sessao from conv)) pararam
      from campos c group by 1, 2) x), '[]'),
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

revoke execute on function public.relatorio_periodo(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
