-- Alcance independente e progressão acumulada sobre a mesma base de visitas do resumo.
-- Substitui a consulta de 20261230/20261231, preservando os ajustes de planejamento.
create or replace function public.relatorio_periodo(
  p_projeto text, p_desde timestamptz, p_ate timestamptz,
  p_caminho text default null, p_fonte text default null, p_disp text default null)
returns jsonb language sql stable security definer set search_path = public set enable_nestloop = off set jit = off as $$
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
-- passos declarados em Configurações (projetos.funil, em ordem). Com eles, o funil não depende do que aconteceu no
-- período: passo que ninguém fez aparece com 0 (antes sumia, e o funil "melhorava" quando ninguém concluía) e etapa
-- fora da lista não entra (antes virava passo obrigatório). Sem lista, os passos continuam deduzidos (auditoria F03/F04).
decl as (
  select t.nome, t.i::int i from projetos p cross join jsonb_array_elements_text(p.funil) with ordinality t(nome, i)
  where p.id = p_projeto
),
etapas as (
  select x.sessao, x.dados->>'nome' nome, coalesce(min(d.i), min(coalesce((x.dados->>'ordem')::int, 0))) ordem, min(x.criado) quando,
         min((x.dados->>'seg')::numeric) seg
  from e x join sess s using (sessao) left join decl d on d.nome = x.dados->>'nome'
  where x.tipo = 'etapa' and (d.nome is not null or not exists (select 1 from decl)) group by 1, 2
),
passos as (
  select nome, seg - lag(seg) over (partition by sessao order by ordem, quando) seg from etapas
),
-- funil em sequência (FUN-02/03). Ordem dos passos: a menor "ordem" de cada um, desempate pelo nome. Em cada visita,
-- vale a 1ª vez de cada passo (repetir não conta de novo; voltar ao anterior não desfaz). "Depois" = no relógio do
-- navegador (seg), com empate no mesmo segundo contando como depois; sem seg (script antigo), a ordem é desconhecida
-- e a visita fica sem avanço confirmado. Só os passos dentro do período: a visita cortada pelo início do
-- período entra com o que fez dentro dele.
ordem_passos as (
  select nome, i from decl
  union all
  select nome, row_number() over (order by min(ordem), nome) i from etapas where not exists (select 1 from decl) group by nome
),
etapas_ordenadas as (
  select e.sessao, o.i, e.seg, row_number() over w pos, lag(e.seg) over w anterior
  from etapas e join ordem_passos o using (nome)
  window w as (partition by e.sessao order by o.i)
),
-- A primeira lacuna, inversão ou comparação sem relógio encerra o prefixo da visita.
-- A abertura do site é o passo zero; o primeiro passo do SDK não precisa de outro relógio para ser confirmado.
progressos as (
  select sessao, coalesce(min(pos - 1) filter (
    where i <> pos or (pos > 1 and (seg is null or anterior is null or seg < anterior))), count(*)) ate,
    count(*) n, bool_and(seg is not null) com_seg
  from etapas_ordenadas group by sessao
),
n_passos as (select count(*) n from ordem_passos),
alcances as (
  select e.i, count(*) alcance, count(*) filter (where p.ate >= e.i) progressao
  from etapas_ordenadas e join progressos p using (sessao) group by e.i
),
par_visitas as (
  select b.i, a.nome de, b.nome para, ea.sessao, ea.seg sa, eb.seg sb, eb.sessao is not null tem_b,
         p.ate >= a.i elegivel, p.ate >= b.i avancou
  from ordem_passos a join ordem_passos b on b.i = a.i + 1
  join etapas ea on ea.nome = a.nome join progressos p on p.sessao = ea.sessao
  left join etapas eb on eb.sessao = ea.sessao and eb.nome = b.nome
),
par_classe as (
  select pv.*, tem_b and (sa is null or sb is null) ordem_desconhecida
  from par_visitas pv where elegivel
),
-- campos de formulário: "foco" (chegou ao campo, 1x por página) e "erro" (validação do navegador)
campos as (select sessao, caminho, dados->>'campo' campo, dados->>'acao' acao, criado, id from e where tipo = 'campo'),
ultimo_campo as (
  select distinct on (sessao) sessao, caminho, campo, criado from campos where acao = 'foco' order by sessao, criado desc, id desc
),
envios as (select sessao, caminho, max(criado) em from campos where acao = 'envio' group by 1, 2),
parou as (
  select caminho, u.campo, count(*) n from ultimo_campo u left join envios v using (sessao, caminho)
  where case when caminho in (select caminho from envios) then v.em is null or v.em < u.criado
             else sessao not in (select sessao from conv) end group by 1, 2
),
total as (select count(*) n from sess),
funil_contagens as (
  select 'visitou o site' etapa, -1 ordem, n alcance, n progressao from total
  union all
  select o.nome, o.i::int, coalesce(a.alcance, 0), coalesce(a.progressao, 0)
  from ordem_passos o left join alcances a using (i)
),
funil_medidas as (
  select etapa, ordem, alcance sessoes, alcance, progressao,
         progressao - lead(progressao, 1, progressao) over (order by ordem) pararam
  from funil_contagens
)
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
  'funil', (select jsonb_agg(x order by x.ordem) from funil_medidas x),
  'funil_base', (select n from total),
  -- Coortes de entrada e origem sobre todas as visitas da base, mesmo sem etapas do SDK.
  'entradas_funil', coalesce((select jsonb_agg(x order by x.sessoes desc, x.entrada, x.origem) from (
      select pr.caminho entrada, pr.fonte origem, count(*) sessoes,
             count(*) filter (where coalesce(p.ate, 0) = (select n from n_passos)) chegaram_ao_fim
      from primeira pr left join progressos p using (sessao)
      group by 1, 2) x), '[]'),
  -- o mesmo funil separado pela página de entrada (o painel monta a tabela entrada × passo)
  'funil_por_entrada', coalesce((select jsonb_agg(x order by x.entrada, x.ordem) from (
      select pr.caminho entrada, 'visitou o site' etapa, -1 ordem, count(*) sessoes from primeira pr group by 1
      union all
      select pr.caminho, et.nome, o.i::int, count(*)
      from etapas et join primeira pr using (sessao) join ordem_passos o using (nome) group by 1, 2, 3) x), '[]'),
  -- Transições entre passos do SDK. A base é quem confirmou todo o prefixo até o passo anterior.
  'funil_transicoes', coalesce((select jsonb_agg(x order by x.i) from (
      select b.i, a.nome de, b.nome para,
        count(pc.sessao) elegiveis,
        count(*) filter (where pc.avancou) avancos,
        count(pc.sessao) - count(*) filter (where pc.avancou) sem_avanco,
        count(*) filter (where pc.ordem_desconhecida) ordem_desconhecida,
        coalesce(alc.alcance, 0) - count(*) filter (where pc.avancou) sem_anterior,
        round((percentile_cont(0.5) within group (order by pc.sb - pc.sa) filter (where pc.avancou))::numeric) mediana_s,
        count(*) filter (where pc.avancou) n_tempo,
        (select jsonb_build_object(
          'fonte', (select coalesce(jsonb_agg(y), '[]') from (select pr.fonte valor, count(*) elegiveis, count(*) filter (where c.avancou) avancos
              from par_classe c join primeira pr using (sessao) where c.i = b.i group by 1 order by 2 desc, 1 limit 5) y),
          'entrada', (select coalesce(jsonb_agg(y), '[]') from (select pr.caminho valor, count(*) elegiveis, count(*) filter (where c.avancou) avancos
              from par_classe c join primeira pr using (sessao) where c.i = b.i group by 1 order by 2 desc, 1 limit 5) y),
          'disp', (select coalesce(jsonb_agg(y), '[]') from (select coalesce(nullif(pr.dados->>'disp', ''), '—') valor, count(*) elegiveis, count(*) filter (where c.avancou) avancos
              from par_classe c join primeira pr using (sessao) where c.i = b.i group by 1 order by 2 desc, 1 limit 5) y))) por
      from ordem_passos a join ordem_passos b on b.i = a.i + 1
      left join par_classe pc on pc.i = b.i left join alcances alc on alc.i = b.i
      group by b.i, a.nome, b.nome, alc.alcance) x), '[]'),
  'funil_sequencia', jsonb_build_object(
      'passos', (select n from n_passos),
      'visitas', (select progressao from funil_medidas order by ordem desc limit 1),
      'ordem_desconhecida', (select count(*) from progressos where n = (select n from n_passos) and n > 1 and not com_seg),
      'declarado', exists (select 1 from decl)),
  -- mediana do tempo desde o passo anterior (n = quantas visitas fizeram os dois passos)
  'tempo_etapas', coalesce((select jsonb_agg(x) from (
      select nome etapa, round((percentile_cont(0.5) within group (order by seg))::numeric) mediana_s, count(*) n
      from passos where seg >= 0 group by 1) x), '[]'),
  -- até onde as visitas chegaram no formulário: "pararam" = último campo alcançado por quem não converteu
  'campos', coalesce((select jsonb_agg(x order by x.caminho, x.chegaram desc) from (
      select c.caminho, c.campo,
             count(distinct c.sessao) filter (where c.acao = 'foco') chegaram,
             count(*) filter (where c.acao = 'erro') erros,
             coalesce((select p.n from parou p where p.caminho = c.caminho and p.campo = c.campo), 0) pararam
      from campos c where c.acao in ('foco', 'erro') group by 1, 2) x), '[]'),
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
