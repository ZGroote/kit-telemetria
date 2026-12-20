-- Entrada da visita e histórico da coleta de metas.
--   MED-01  eventos_filtrados, relatorio_extra e relatorio_periodo escolhem a página de entrada como visitas_origem:
--           a view marcada pelo script (entrada: 1) vence; sem marca (script antigo), a que chegou antes; desempate
--           pelo id. Antes, uma página interna cujo lote chegasse antes da entrada virava a "entrada" no relatório
--           geral e no filtro de fonte, e a atribuição dizia outra coisa.
--   MED-02  coleta_mudancas: cada vez que a coleta de metas liga/desliga, que as metas que contam como contato mudam
--           ou que a retenção da origem muda, uma linha com o estado novo e a hora. Sem dado pessoal; apagada com o
--           projeto. metas_desde(projeto) = primeiro dia inteiro com a medição de contatos igual à de hoje.
--   TEL-01  anuncios_salvar guarda, por plataforma, o último sucesso (ok_em) e as falhas seguidas (falhas): uma
--           falha não apaga quando foi a última importação boa.
--   MED-03  campanhas_periodo só conta contatos se o período começa nesse dia ou depois; antes disso, contatos (e
--           custo por contato, alerta de "sem contato") ficam desconhecidos, nunca zero. cobertura ganha
--           metas_desde e metas_completa.

create table public.coleta_mudancas (
  id bigint generated always as identity primary key,
  projeto text not null references public.projetos(id) on delete cascade,
  em timestamptz not null default now(),
  metas boolean not null,
  conversoes jsonb,
  guardar_atribuicao_dias int,
  contatos_mudou boolean not null   -- mudou o que conta como contato (metas ou conversões), não só a retenção
);
create index coleta_mudancas_projeto on public.coleta_mudancas (projeto, em);
alter table public.coleta_mudancas enable row level security;

create or replace function public.coleta_registrar() returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_metas boolean := coalesce(new.config->>'metas', 'true') <> 'false';
  v_conv jsonb := case when jsonb_typeof(new.atribuicao->'conversoes') = 'array' then new.atribuicao->'conversoes' end;
  v_mudou boolean;
begin
  if tg_op = 'UPDATE' then
    v_mudou := v_metas is distinct from (coalesce(old.config->>'metas', 'true') <> 'false')
      or v_conv is distinct from (case when jsonb_typeof(old.atribuicao->'conversoes') = 'array' then old.atribuicao->'conversoes' end);
    if not v_mudou and new.guardar_atribuicao_dias is not distinct from old.guardar_atribuicao_dias then return null; end if;
  else
    v_mudou := true;
  end if;
  insert into coleta_mudancas (projeto, metas, conversoes, guardar_atribuicao_dias, contatos_mudou)
  values (new.id, v_metas, v_conv, new.guardar_atribuicao_dias, v_mudou);
  return null;
end $$;
create trigger projetos_coleta after insert or update of config, atribuicao, guardar_atribuicao_dias on public.projetos
  for each row execute function public.coleta_registrar();

-- Projetos que já existiam: sem histórico, a evidência é a primeira meta de contato guardada (a medição valia desde
-- aquele dia). Sem nenhuma, conta a partir de hoje.
-- ponytail: supõe metas ligadas sem pausa desde a primeira meta guardada; quem desligou antes desta migração não tem como saber.
insert into public.coleta_mudancas (projeto, em, metas, conversoes, guardar_atribuicao_dias, contatos_mudou)
select p.id,
  coalesce((select (date_trunc('day', min(m.primeiro) at time zone fuso())) at time zone fuso() from visitas_metas m
            where m.projeto = p.id and jsonb_typeof(p.atribuicao->'conversoes') = 'array' and p.atribuicao->'conversoes' ? m.nome), now()),
  coalesce(p.config->>'metas', 'true') <> 'false',
  case when jsonb_typeof(p.atribuicao->'conversoes') = 'array' then p.atribuicao->'conversoes' end,
  p.guardar_atribuicao_dias, true
from public.projetos p;

-- primeiro dia (fuso do relatório) inteiro com a medição de contatos de hoje: o dia de uma mudança no meio do dia
-- não conta. null = metas desligadas agora.
create or replace function public.metas_desde(p_projeto text) returns date language sql stable security definer set search_path = public as $$
  select case when not c.metas then null
    when (c.em at time zone fuso())::time = '00:00' then (c.em at time zone fuso())::date
    else (c.em at time zone fuso())::date + 1 end
  from coleta_mudancas c where c.projeto = p_projeto and c.contatos_mudou order by c.em desc, c.id desc limit 1
$$;


-- MED-01: a mesma entrada em todos os relatórios (a marcada vence; sem marca, a que chegou antes)
create or replace function public.eventos_filtrados(
  p_projeto text, p_desde timestamptz, p_ate timestamptz, p_caminho text, p_fonte text, p_disp text)
returns setof public.eventos language sql stable set search_path = public as $$
  with base as (
    select * from eventos where projeto = p_projeto and criado >= p_desde and criado < p_ate
  ),
  aceitas as (
    select sessao from (
      select distinct on (sessao) sessao, dados from base where tipo = 'view' order by sessao, coalesce(dados->>'entrada' = '1', false) desc, criado, id
    ) s
    where (p_fonte is null or fonte_de(dados) = p_fonte) and (p_disp is null or dados->>'disp' = p_disp)
      and (p_caminho is null or exists (
        select 1 from base v where v.sessao = s.sessao and v.tipo = 'view' and v.caminho = p_caminho))
  )
  select * from base b
  where p_fonte is null and p_disp is null and p_caminho is null or b.sessao in (select sessao from aceitas)
$$;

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
disp as (
  select distinct on (pv) pv, coalesce(nullif(dados->>'disp', ''), '—') disp from e where tipo = 'view' and pv is not null order by pv, criado, id
),
conv as (
  select sessao, sum((dados->'props'->>'valor')::numeric) filter (where jsonb_typeof(dados->'props'->'valor') = 'number') valor
  from e where tipo = 'goal' group by sessao
),
cliques as (
  select c.caminho, d.disp, c.dados from e c join disp d using (pv)
  where c.tipo = 'clique' and jsonb_typeof(c.dados->'x') = 'number' and jsonb_typeof(c.dados->'y') = 'number'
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
  -- cliques agrupados em células: x de 2 em 2% da largura, y de 20 em 20 px do topo
  -- ponytail: até 5.000 células no período; agregar por dia numa tabela se o volume crescer
  'mapa_calor', coalesce((select jsonb_agg(t) from (
      select caminho, disp, round((dados->>'x')::numeric / 2) * 2 x, floor((dados->>'y')::numeric / 20) * 20 y, count(*) n
      from cliques group by 1, 2, 3, 4 order by n desc limit 5000) t), '[]'),   -- "t": a coluna x não pode ter o nome da linha
  'alturas', coalesce((select jsonb_agg(x) from (
      select caminho, disp, round((percentile_cont(0.5) within group (order by (dados->>'h')::numeric))::numeric) altura, count(*) cliques
      from cliques where jsonb_typeof(dados->'h') = 'number' group by 1, 2) x), '[]'),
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

-- MED-03: contatos só no período medido por inteiro
create or replace function public.campanhas_periodo(p_projeto text, p_desde date, p_ate date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p projetos%rowtype; v_desde date; v_conv jsonb; v_metas date;
begin
 if p_desde is null or p_ate is null or p_desde > p_ate then raise exception 'periodo invalido'; end if;
 select * into p from projetos where id = p_projeto;
 if not found then raise exception 'projeto nao encontrado'; end if;
 if p.guardar_atribuicao_dias is null then
   return jsonb_build_object('cobertura', jsonb_build_object('estado', 'desligada', 'desde', null, 'metas', null), 'campanhas', null, 'sem_campanha', null);
 end if;
 v_desde := (greatest(p.atribuicao_desde, now() - make_interval(days => p.guardar_atribuicao_dias)) at time zone fuso())::date;
 -- contatos só com a medição de metas igual em todo o período (coleta_mudancas): antes disso, desconhecido, não zero
 v_metas := metas_desde(p_projeto);
 v_conv := case when jsonb_typeof(p.atribuicao->'conversoes') = 'array' and jsonb_array_length(p.atribuicao->'conversoes') > 0
   and coalesce(p.config->>'metas', 'true') <> 'false' and v_metas is not null and p_desde >= v_metas then p.atribuicao->'conversoes' end;
 return jsonb_build_object(
  'cobertura', jsonb_build_object('estado', case when p_desde <= v_desde then 'parcial' else 'completa' end, 'desde', v_desde,
     'metas', coalesce(p.config->>'metas', 'true') <> 'false', 'metas_desde', v_metas,
     'metas_completa', coalesce(p_desde >= v_metas, false)),
  'campanhas', (select coalesce(jsonb_agg(jsonb_build_object('campanha', id, 'visitas', visitas,
     'contatos', case when v_conv is not null then contatos end, 'contatos_pos_campanha', case when v_conv is not null then pos end) order by id), '[]')
   from (with mapa as (select * from campanhas_mapa(p_projeto, p_desde, p_ate) where campanha is not null)
         select c.id, count(v.sessao) visitas, count(ct.primeiro) contatos,
           count(ct.primeiro) filter (where (ct.primeiro at time zone fuso())::date > c.fim) pos
         from campanhas c
         left join (select v.projeto, v.sessao, m.campanha cid from visitas_origem v join mapa m on m.valor = v.campanha
           where v.projeto = p_projeto and (v.entrada at time zone fuso())::date between p_desde and p_ate) v on v.cid = c.id
         left join lateral (select min(m.primeiro) primeiro from visitas_metas m
           where m.projeto = v.projeto and m.sessao = v.sessao and v_conv ? m.nome) ct on true
         where c.projeto = p_projeto group by c.id) x),
  -- visitas sem campanha cadastrada (orgânico, direto, outros sites, utm_campaign que ninguém cadastrou), por origem
  -- as 50 maiores; o resto soma numa linha "outras" (origens = quantas), para o total não perder nada
  'sem_campanha', (with mapa as (select * from campanhas_mapa(p_projeto, p_desde, p_ate)),
     g as (
       select v.fonte, v.meio, v.campanha, count(*) visitas, count(ct.primeiro) contatos
       from visitas_origem v
       left join mapa m on m.valor = v.campanha
       left join lateral (select min(m.primeiro) primeiro from visitas_metas m
         where m.projeto = v.projeto and m.sessao = v.sessao and v_conv ? m.nome) ct on true
       where v.projeto = p_projeto and (v.entrada at time zone fuso())::date between p_desde and p_ate
         and m.campanha is null
       group by 1, 2, 3),
     r as (select g.*, row_number() over (order by visitas desc, fonte, campanha) n from g),
     l as (select fonte, meio, campanha, visitas, contatos, n, null::bigint origens from r where n <= 50
           union all
           select 'outras', null, null, sum(visitas)::bigint, sum(contatos)::bigint, 51, count(*) from r where n > 50 having count(*) > 0)
   select coalesce(jsonb_agg(jsonb_build_object('fonte', fonte, 'meio', meio, 'campanha', campanha, 'visitas', visitas,
       'contatos', case when v_conv is not null then contatos end)
     || case when origens is not null then jsonb_build_object('origens', origens) else '{}'::jsonb end order by n), '[]') from l));
end $$;

-- TEL-01: último sucesso e falhas seguidas de cada plataforma
create or replace function public.anuncios_salvar(p_projeto text, p_resultado jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ant jsonb; v_res jsonb := p_resultado; k text; v_novo jsonb; v_velho jsonb;
begin
  select resultado into v_ant from anuncios_estado where projeto = p_projeto for update;
  foreach k in array array['meta', 'google'] loop
    v_novo := v_res->k; v_velho := v_ant->k;
    continue when v_novo is null;
    if v_novo ? 'erro' then
      v_res := jsonb_set(v_res, array[k], v_novo || jsonb_build_object(
        'ok_em', case when v_velho is not null and not v_velho ? 'erro' then coalesce(v_velho->'ok_em', v_ant->'em') else v_velho->'ok_em' end,
        'falhas', coalesce((v_velho->>'falhas')::int, 0) + 1));
    else
      v_res := jsonb_set(v_res, array[k], v_novo || jsonb_build_object('ok_em', p_resultado->'em', 'falhas', 0));
    end if;
  end loop;
  insert into anuncios_estado(projeto, tentativa, resultado) values (p_projeto, now(), v_res)
  on conflict (projeto) do update set tentativa = now(), resultado = excluded.resultado;
end $$;

revoke execute on function public.anuncios_salvar(text, jsonb) from public, anon, authenticated;
revoke execute on function public.eventos_filtrados(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
revoke execute on function public.relatorio_extra(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
revoke execute on function public.relatorio_periodo(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
revoke execute on function public.campanhas_periodo(text, date, date) from public, anon, authenticated;
revoke execute on function public.metas_desde(text) from public, anon, authenticated;
revoke execute on function public.coleta_registrar() from public, anon, authenticated;
