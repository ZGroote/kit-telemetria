-- Resultados do CRM, mapa de calor, fuso/idioma, detalhes dos acontecimentos e modo do projeto no relatório.
--   registrar_resultado()  o CRM avisa o que a visita virou (proposta, contrato…): vira uma meta ("goal") da visita,
--                          na hora da visita (assim a conversão conta para a fonte e a campanha que trouxeram a pessoa)
--   relatorio_extra()      partes novas do relatório, calculadas só para o período pedido (não para o anterior)
--   relatorio()            + extra, + config e site do projeto (o painel mostra em que modo está)

-- Chamado pela função "relatorio" (POST ?resultado=1). Repetir com o mesmo nome troca o valor, não duplica.
create or replace function public.registrar_resultado(p_projeto text, p_sessao text, p_nome text, p_props jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare v record;
begin
  select max(criado) ultimo, (array_agg(caminho order by criado desc))[1] caminho,
         (array_agg(visitante order by criado) filter (where visitante is not null))[1] visitante
    into v from eventos where projeto = p_projeto and sessao = p_sessao and tipo <> 'goal';
  if v.ultimo is null then return false; end if;   -- visita não existe (ou já foi apagada pela retenção)
  delete from eventos where projeto = p_projeto and sessao = p_sessao and tipo = 'goal'
    and dados->>'nome' = p_nome and dados->'props'->>'origem' = 'crm';
  insert into eventos (projeto, sessao, tipo, caminho, dados, visitante, criado)
    values (p_projeto, p_sessao, 'goal', v.caminho,
            jsonb_build_object('nome', p_nome, 'props', coalesce(p_props, '{}') || '{"origem":"crm"}'), v.visitante, v.ultimo);
  return true;
end $$;

create or replace function public.relatorio_extra(
  p_projeto text, p_desde timestamptz, p_ate timestamptz,
  p_caminho text default null, p_fonte text default null, p_disp text default null)
returns jsonb language sql stable security definer set search_path = public as $$
with e as (
  select * from eventos_filtrados(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp)
),
primeira as (
  select distinct on (sessao) sessao, dados, fonte_de(dados) fonte from e where tipo = 'view' order by sessao, criado, id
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

create or replace function public.relatorio(
  p_projeto text, p_desde timestamptz, p_ate timestamptz default now(),
  p_caminho text default null, p_fonte text default null, p_disp text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select relatorio_periodo(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp)
      || relatorio_extra(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp)
      || jsonb_build_object(
           'anterior', relatorio_periodo(p_projeto, p_desde - (p_ate - p_desde), p_desde, p_caminho, p_fonte, p_disp)->'resumo',
           'pessoas', pessoas_periodo(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp),
           'config', (select config from projetos where id = p_projeto),
           -- endereço do site para o fundo do mapa de calor: o primeiro domínio https sem curinga
           'site', (select o from projetos, unnest(origens) o where id = p_projeto and o like 'https://%' and o not like '%*' order by length(o) limit 1))
$$;

revoke execute on function public.registrar_resultado(text, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.relatorio_extra(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
revoke execute on function public.relatorio(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
