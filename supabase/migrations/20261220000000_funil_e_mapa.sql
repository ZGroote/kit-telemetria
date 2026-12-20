-- Funil em sequência e mapa de calor sob demanda.
--   FUN-02/03  relatorio_periodo ganha funil_transicoes (por par de passos seguidos: elegíveis, avanços, sem avanço,
--              ordem desconhecida, chegaram sem o anterior, mediana do tempo e recorte por origem, entrada e aparelho)
--              e funil_sequencia (fizeram todos os passos na ordem). "funil" (alcance) e "tempo_etapas" continuam.
--   PERF-01    relatorio_extra não calcula mais o mapa (mapa_calor, alturas): relatorio_mapa() faz isso só quando
--              alguém abre a aba Mapa. O relatório da função continua mandando o mapa para quem não pede &mapa=0
--              (painéis anteriores).
--   PERF-02    relatorio_mapa liga o clique ao aparelho da abertura com uma janela por pv (first_value), em vez do
--              join com uma lista das aberturas; mesmo resultado (teste-sql.mjs compara), ordem estável.


create or replace function public.relatorio_extra(
  p_projeto text, p_desde timestamptz, p_ate timestamptz,
  p_caminho text default null, p_fonte text default null, p_disp text default null)
returns jsonb language sql stable security definer set search_path = public as $$
with e as (
  select * from eventos_filtrados(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp)
),
primeira as (
  select distinct on (sessao) sessao, dados, fonte_de(dados) fonte from e where tipo = 'view' order by sessao, coalesce(dados->>'entrada' = '1', false) desc, criado, id
),
conv as (
  select sessao, sum((dados->'props'->>'valor')::numeric) filter (where jsonb_typeof(dados->'props'->'valor') = 'number') valor
  from e where tipo = 'goal' group by sessao
)
select jsonb_build_object(
  -- fuso e idioma do navegador: região aproximada sem IP (fuso do Brasil cobre vários estados)
  'localidade', coalesce((select jsonb_agg(x order by x.sessoes desc) from (
      select coalesce(nullif(p.dados->>'fuso', ''), '—') fuso, coalesce(nullif(p.dados->>'idioma', ''), '—') idioma,
             count(*) sessoes, count(c.sessao) conversoes
      from primeira p left join conv c using (sessao) group by 1, 2) x), '[]'),
  -- valor somado das metas (inclusive as que vieram do CRM) por fonte e meio, para somar na tabela Fontes
  'valor_por_fonte', coalesce((select jsonb_agg(x) from (
      select p.fonte, coalesce(nullif(p.dados->>'meio', ''), case when p.fonte = 'direto' then 'direto' else '—' end) meio, sum(c.valor) valor
      from primeira p join conv c using (sessao) where c.valor is not null group by 1, 2) x), '[]'),
  -- props de Telemetria.evento(nome, props), abertas: "viu-dia" com livres=1-2 em 8 visitas…
  'eventos_props', coalesce((select jsonb_agg(x order by x.nome, x.campo, x.sessoes desc) from (
      select v.dados->>'nome' nome, p.key campo, p.value valor, count(*) vezes, count(distinct v.sessao) sessoes
      from e v cross join lateral jsonb_each_text(case when jsonb_typeof(v.dados->'props') = 'object' then v.dados->'props' else '{}' end) p
      where v.tipo = 'evento' group by 1, 2, 3 order by 5 desc limit 300) x), '[]')
);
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
         fonte_de(dados) fonte, coalesce(nullif(dados->>'meio', ''), case when fonte_de(dados) = 'direto' then 'direto' else '—' end) meio,
         coalesce(dados->>'campanha', '') campanha
  from pvs order by sessao, coalesce(dados->>'entrada' = '1', false) desc, criado, id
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
-- funil: 1ª vez de cada passo em cada visita; o tempo de um passo é desde o passo anterior que a visita fez,
-- no relógio do navegador ("seg" = segundos desde o início da visita). Sem "seg" (script antigo) não há tempo:
-- o horário de chegada ao servidor não serve, porque os eventos chegam em lotes.
etapas as (
  select sessao, dados->>'nome' nome, min(coalesce((dados->>'ordem')::int, 0)) ordem, min(criado) quando,
         min((dados->>'seg')::numeric) seg
  from e where tipo = 'etapa' group by 1, 2
),
passos as (
  select nome, seg - lag(seg) over (partition by sessao order by ordem, quando) seg from etapas
),
-- funil em sequência (FUN-02/03). Ordem dos passos: a menor "ordem" de cada um, desempate pelo nome. Em cada visita,
-- vale a 1ª vez de cada passo (repetir não conta de novo; voltar ao anterior não desfaz). "Depois" = no relógio do
-- navegador (seg), com empate no mesmo segundo contando como depois; sem seg (script antigo), a ordem é desconhecida
-- e a visita fica fora de avanço e de sem avanço. Só os passos dentro do período: a visita cortada pelo início do
-- período entra com o que fez dentro dele.
ordem_passos as (
  select nome, row_number() over (order by min(ordem), nome) i from etapas group by nome
),
par_visitas as (
  select b.i, a.nome de, b.nome para, s.sessao, ea.seg sa, eb.seg sb, ea.sessao is not null tem_a, eb.sessao is not null tem_b
  from ordem_passos a join ordem_passos b on b.i = a.i + 1
  join lateral (select distinct sessao from etapas where nome in (a.nome, b.nome)) s on true
  left join etapas ea on ea.sessao = s.sessao and ea.nome = a.nome
  left join etapas eb on eb.sessao = s.sessao and eb.nome = b.nome
),
par_classe as (
  select pv.*, case
    when not tem_a then 'sem_anterior'
    when not tem_b then 'sem_avanco'
    when sa is null or sb is null then 'ordem_desconhecida'
    when sb >= sa then 'avanco'
    else 'antes' end classe
  from par_visitas pv
),
sequencia as (
  select sessao, count(*) n, bool_and(seg is not null) com_seg, bool_and(ant is null or seg >= ant) em_ordem
  from (select e.sessao, e.seg, lag(e.seg) over (partition by e.sessao order by o.i) ant
        from etapas e join ordem_passos o using (nome)) z
  group by sessao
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
             count(p.lcp) amostras, count(p.lcp) amostras_lcp, count(p.inp) amostras_inp, count(p.cls) amostras_cls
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
             round((percentile_cont(0.75) within group (order by p.carga))::numeric) carga_p75_ms,
             count(p.lcp) amostras_lcp, count(p.inp) amostras_inp, count(p.cls) amostras_cls
      from pvs p group by p.caminho) x), '[]'),
  'vitals', (select jsonb_build_object(
      'lcp_p75_ms', round((percentile_cont(0.75) within group (order by lcp))::numeric),
      'inp_p75_ms', round((percentile_cont(0.75) within group (order by inp))::numeric),
      'cls_p75', round((percentile_cont(0.75) within group (order by cls))::numeric, 3),
      'amostras', count(lcp), 'amostras_lcp', count(lcp), 'amostras_inp', count(inp), 'amostras_cls', count(cls)) from pvs),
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
  -- cada par de passos seguidos: elegíveis = chegaram ao primeiro; avanços = fizeram o segundo depois; sem avanço =
  -- não fizeram o segundo depois (inclui quem fez só antes); sem_anterior = chegaram ao segundo sem o primeiro antes
  'funil_transicoes', coalesce((select jsonb_agg(x order by x.i) from (
      select i, de, para,
        count(*) filter (where tem_a) elegiveis,
        count(*) filter (where classe = 'avanco') avancos,
        count(*) filter (where classe in ('sem_avanco', 'antes')) sem_avanco,
        count(*) filter (where classe = 'ordem_desconhecida') ordem_desconhecida,
        count(*) filter (where classe in ('sem_anterior', 'antes')) sem_anterior,
        round((percentile_cont(0.5) within group (order by sb - sa) filter (where classe = 'avanco'))::numeric) mediana_s,
        count(*) filter (where classe = 'avanco') n_tempo,
        -- recorte das elegíveis (FUN-04): as 5 maiores origens, páginas de entrada e aparelhos
        (select jsonb_build_object(
          'fonte', (select coalesce(jsonb_agg(y), '[]') from (select pr.fonte valor, count(*) elegiveis, count(*) filter (where c.classe = 'avanco') avancos
              from par_classe c join primeira pr using (sessao) where c.i = pc.i and c.tem_a group by 1 order by 2 desc, 1 limit 5) y),
          'entrada', (select coalesce(jsonb_agg(y), '[]') from (select pr.caminho valor, count(*) elegiveis, count(*) filter (where c.classe = 'avanco') avancos
              from par_classe c join primeira pr using (sessao) where c.i = pc.i and c.tem_a group by 1 order by 2 desc, 1 limit 5) y),
          'disp', (select coalesce(jsonb_agg(y), '[]') from (select coalesce(nullif(pr.dados->>'disp', ''), '—') valor, count(*) elegiveis, count(*) filter (where c.classe = 'avanco') avancos
              from par_classe c join primeira pr using (sessao) where c.i = pc.i and c.tem_a group by 1 order by 2 desc, 1 limit 5) y))) por
      from par_classe pc group by i, de, para) x), '[]'),
  -- quem fez todos os passos, na ordem; ordem_desconhecida = fez todos, mas algum sem o relógio do navegador
  'funil_sequencia', jsonb_build_object(
      'passos', (select count(*) from ordem_passos),
      'visitas', (select count(*) from sequencia where n = (select count(*) from ordem_passos) and com_seg and em_ordem),
      'ordem_desconhecida', (select count(*) from sequencia where n = (select count(*) from ordem_passos) and not com_seg)),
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

-- mapa de calor de um período, com os mesmos filtros do relatório. O aparelho do clique é o da abertura da página
-- (a primeira view do pv); clique sem abertura no período não entra. Ordem estável (n, página, aparelho, x, y).
-- ponytail: até 5.000 células no período; agregar por dia numa tabela se o volume crescer (RM-06)
create or replace function public.relatorio_mapa(
  p_projeto text, p_desde timestamptz, p_ate timestamptz,
  p_caminho text default null, p_fonte text default null, p_disp text default null)
returns jsonb language sql stable security definer set search_path = public as $$
with e as (
  select * from eventos_filtrados(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp)
  where tipo in ('view', 'clique') and pv is not null
),
marcados as (
  select tipo, caminho, dados,
    first_value(case when tipo = 'view' then coalesce(nullif(dados->>'disp', ''), '—') end)
      over (partition by pv order by (tipo = 'view') desc, criado, id) disp
  from e
),
cliques as (
  select caminho, disp, dados from marcados
  where tipo = 'clique' and disp is not null and jsonb_typeof(dados->'x') = 'number' and jsonb_typeof(dados->'y') = 'number'
)
select jsonb_build_object(
  -- cliques agrupados em células: x de 2 em 2% da largura, y de 20 em 20 px do topo
  'mapa_calor', coalesce((select jsonb_agg(t) from (
      select caminho, disp, round((dados->>'x')::numeric / 2) * 2 x, floor((dados->>'y')::numeric / 20) * 20 y, count(*) n
      from cliques group by 1, 2, 3, 4 order by n desc, 1, 2, 3, 4 limit 5000) t), '[]'),
  'alturas', coalesce((select jsonb_agg(x order by x.cliques desc, x.caminho, x.disp) from (
      select caminho, disp, round((percentile_cont(0.5) within group (order by (dados->>'h')::numeric))::numeric) altura, count(*) cliques
      from cliques where jsonb_typeof(dados->'h') = 'number' group by 1, 2) x), '[]'))
$$;

revoke execute on function public.relatorio_extra(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
revoke execute on function public.relatorio_periodo(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
revoke execute on function public.relatorio_mapa(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
