-- Alertas de campanha (calculados na coleta, com a mesma conta do painel: regras.ts, alertasCampanhas).
-- O silêncio deles usa a mesma tabela alertas_estado; por isso alertas_verificar passa a limpar só as regras que ele
-- mesmo calcula (antes limpava tudo, e um alerta de campanha voltaria a cada verificação).
--
--   alertas_novos(projeto, avaliados, ativos)   avaliados = [{regra, chave}] que deu para julgar; quem foi julgado e
--       não está ativo sai do silêncio (se voltar, avisa de novo). Quem não deu para julgar (falta dado) fica como
--       está: dado faltando não é problema resolvido. Devolve os ativos que ainda não avisaram; alertas_confirmar
--       marca depois que o webhook recebeu.

create or replace function public.alertas_novos(p_projeto text, p_avaliados jsonb, p_ativos jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  delete from alertas_estado s where s.projeto = p_projeto
    and exists (select 1 from jsonb_array_elements(p_avaliados) v where v->>'regra' = s.regra and v->>'chave' = s.chave)
    and not exists (select 1 from jsonb_array_elements(p_ativos) a where a->>'regra' = s.regra and a->>'chave' = s.chave);
  return coalesce((select jsonb_agg(a) from jsonb_array_elements(p_ativos) a
    where not exists (select 1 from alertas_estado s where s.projeto = p_projeto and s.regra = a->>'regra' and s.chave = a->>'chave')), '[]');
end $$;
revoke execute on function public.alertas_novos(text, jsonb, jsonb) from public, anon, authenticated;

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
  delete from alertas_estado s where s.projeto = p_projeto and s.regra in ('conversao', 'lcp', 'erro')
    and not exists (select 1 from jsonb_array_elements(v_ativos) a where a->>'regra' = s.regra and a->>'chave' = s.chave);

  return jsonb_build_object('webhook', v_cfg->>'webhook', 'painel', v_cfg->>'painel', 'alertas', coalesce((
    select jsonb_agg(a) from jsonb_array_elements(v_ativos) a
    where not exists (select 1 from alertas_estado s where s.projeto = p_projeto and s.regra = a->>'regra' and s.chave = a->>'chave')
  ), '[]'));
end $$;
