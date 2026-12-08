-- Alertas por webhook: o kit avisa (Slack, Discord, Google Chat, n8n, Make, Zapier…) quando algo muda de verdade.
-- Só três gatilhos, cada um com guarda contra ruído:
--   conversao  a taxa de conversão do site caiu em relação ao período anterior de mesmo tamanho: 100 visitas ou mais
--              em cada período, queda de pelo menos 20% e clara o bastante para não ser acaso (teste de duas proporções, z ≥ 1,96)
--   lcp        uma página ficou lenta de forma sustentada: LCP p75 acima de 2,5 s nas duas metades do período,
--              com 30 medições ou mais em cada metade
--   erro       erro de JavaScript novo: nunca visto antes do período e já em 3 visitas ou mais
-- Período: 7 dias; com menos de 100 visitas, 14 e depois 28 ("100 visitas ou 7 dias, o que vier depois").
-- Silêncio: cada alerta dispara uma vez e só volta a disparar depois que a condição limpar.
--
--   projetos.alertas       { webhook, painel }: endereço que recebe os avisos (é um segredo: nunca vai para a coleta
--                          pública) e endereço do painel, para o link de cada aviso
--   alertas_verificar()    chamada pela coleta; no máximo 1x por intervalo e só com webhook. Devolve os alertas novos
--   alertas_confirmar()    chamada depois que o webhook recebeu: a partir daí o alerta fica em silêncio

alter table public.projetos add column alertas jsonb not null default '{}';
alter table public.projetos add column alertas_checado timestamptz;

create table public.alertas_estado (
  projeto text not null references public.projetos(id) on delete cascade,
  regra   text not null,
  chave   text not null,
  desde   timestamptz not null default now(),
  primary key (projeto, regra, chave)
);
alter table public.alertas_estado enable row level security;

create or replace function public.alertas_verificar(p_projeto text, p_intervalo interval default interval '1 hour')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_agora timestamptz := now();
  v_cfg   jsonb;
  v_dias  int;
  v_n     int;
  v_ativos jsonb;
begin
  -- a vez desta verificação (duas coletas ao mesmo tempo não repetem)
  update projetos set alertas_checado = v_agora
   where id = p_projeto and coalesce(alertas->>'webhook', '') <> ''
     and (alertas_checado is null or alertas_checado <= v_agora - p_intervalo)
  returning alertas into v_cfg;
  if v_cfg is null then return null; end if;

  foreach v_dias in array array[7, 14, 28] loop
    select count(distinct sessao) into v_n from eventos
     where projeto = p_projeto and tipo = 'view' and criado >= v_agora - make_interval(days => v_dias);
    exit when v_n >= 100;
  end loop;

  with j as (
    select v_agora - make_interval(days => v_dias) ini, make_interval(days => v_dias) d
  ),
  -- conversão: visita = sessão com página aberta, contada no período da sua 1ª página; converteu = tem meta
  sess as (
    select e.sessao, min(e.criado) >= j.ini atual,
           exists (select 1 from eventos g where g.projeto = p_projeto and g.sessao = e.sessao and g.tipo = 'goal'
                    and g.criado >= j.ini - j.d) converteu
    from eventos e, j
    where e.projeto = p_projeto and e.tipo = 'view' and e.criado >= j.ini - j.d
    group by e.sessao, j.ini, j.d
  ),
  conv as (
    select count(*) filter (where atual)::numeric n1, count(*) filter (where atual and converteu)::numeric c1,
           count(*) filter (where not atual)::numeric n0, count(*) filter (where not atual and converteu)::numeric c0
    from sess
  ),
  -- velocidade: maior LCP de cada página aberta (o "tempo" chega acumulado várias vezes)
  lcp_pv as (
    select e.pv, e.caminho, min(e.criado) quando, max((e.dados->>'lcp')::numeric) lcp
    from eventos e, j
    where e.projeto = p_projeto and e.tipo = 'tempo' and e.pv is not null and e.criado >= j.ini - j.d
      and jsonb_typeof(e.dados->'lcp') = 'number'
    group by 1, 2
  ),
  lcp as (
    select caminho,
           percentile_cont(0.75) within group (order by lcp) filter (where quando >= j.ini and quando < j.ini + j.d / 2) a,
           count(*) filter (where quando >= j.ini and quando < j.ini + j.d / 2) na,
           percentile_cont(0.75) within group (order by lcp) filter (where quando >= j.ini + j.d / 2) b,
           count(*) filter (where quando >= j.ini + j.d / 2) nb,
           percentile_cont(0.75) within group (order by lcp) filter (where quando >= j.ini) atual,
           percentile_cont(0.75) within group (order by lcp) filter (where quando < j.ini) antes
    from lcp_pv, j group by caminho
  ),
  -- erros: a 1ª vez que cada mensagem apareceu em todo o histórico guardado
  erros as (
    select e.dados->>'msg' msg, coalesce(e.dados->>'fonte', '') fonte, min(e.criado) primeira,
           count(distinct e.sessao) sessoes, mode() within group (order by e.caminho) caminho
    from eventos e
    where e.projeto = p_projeto and e.tipo = 'erro'
    group by 1, 2
  )
  select coalesce(jsonb_agg(x.a), '[]') into v_ativos from (
    select jsonb_build_object('regra', 'conversao', 'chave', 'site', 'dias', v_dias,
             'de', round(100 * c0 / n0, 1), 'para', round(100 * c1 / n1, 1), 'n', n1, 'n_anterior', n0) a
    from conv
    where n0 >= 100 and n1 >= 100 and c0 > 0
      and c1 / n1 <= 0.8 * c0 / n0
      and (c0 / n0 - c1 / n1) >= 1.96 * sqrt(((c0 + c1) / (n0 + n1)) * (1 - (c0 + c1) / (n0 + n1)) * (1 / n0 + 1 / n1))
    union all
    select jsonb_build_object('regra', 'lcp', 'chave', caminho, 'caminho', caminho, 'dias', v_dias,
             'de', round(antes::numeric), 'para', round(atual::numeric), 'n', na + nb)
    from lcp where na >= 30 and nb >= 30 and a > 2500 and b > 2500
    union all
    select jsonb_build_object('regra', 'erro', 'chave', md5(msg || '|' || fonte), 'dias', v_dias,
             'mensagem', msg, 'fonte', nullif(fonte, ''), 'caminho', caminho, 'n', sessoes, 'primeira', primeira)
    from erros, j where primeira >= j.ini and sessoes >= 3 and msg is not null
  ) x;

  -- condição que limpou: sai do silêncio (se voltar, avisa de novo)
  delete from alertas_estado s where s.projeto = p_projeto
    and not exists (select 1 from jsonb_array_elements(v_ativos) a where a->>'regra' = s.regra and a->>'chave' = s.chave);

  return jsonb_build_object('webhook', v_cfg->>'webhook', 'painel', v_cfg->>'painel', 'alertas', coalesce((
    select jsonb_agg(a) from jsonb_array_elements(v_ativos) a
    where not exists (select 1 from alertas_estado s where s.projeto = p_projeto and s.regra = a->>'regra' and s.chave = a->>'chave')
  ), '[]'));
end $$;

-- O webhook recebeu: estes alertas ficam em silêncio até a condição limpar. Se o envio falhar, nada é marcado
-- e a próxima verificação tenta de novo.
create or replace function public.alertas_confirmar(p_projeto text, p_alertas jsonb)
returns void language sql security definer set search_path = public as $$
  insert into alertas_estado (projeto, regra, chave)
  select p_projeto, a->>'regra', a->>'chave' from jsonb_array_elements(p_alertas) a
  on conflict do nothing
$$;

revoke execute on function public.alertas_verificar(text, interval) from public, anon, authenticated;
revoke execute on function public.alertas_confirmar(text, jsonb) from public, anon, authenticated;
