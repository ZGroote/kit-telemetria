-- Tabela de campanhas, parte orgânica: campanhas_periodo() passa a devolver também as visitas que não são de nenhuma
-- campanha cadastrada, por origem (fonte, meio e a utm_campaign não cadastrada, se houver). Assim um site só com
-- tráfego orgânico usa a mesma tabela, e quem tem anúncio compara com o orgânico. Mesma safra e mesma cobertura.
-- (Não é tudo orgânico: anúncio com utm_campaign não cadastrada também cai aqui; por isso "sem campanha cadastrada".)

create or replace function public.campanhas_periodo(p_projeto text, p_desde date, p_ate date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p projetos%rowtype; v_desde date; v_conv jsonb;
begin
 if p_desde is null or p_ate is null or p_desde > p_ate then raise exception 'periodo invalido'; end if;
 select * into p from projetos where id = p_projeto;
 if not found then raise exception 'projeto nao encontrado'; end if;
 if p.guardar_atribuicao_dias is null then
   return jsonb_build_object('cobertura', jsonb_build_object('estado', 'desligada', 'desde', null, 'metas', null), 'campanhas', null, 'sem_campanha', null);
 end if;
 v_desde := (greatest(p.atribuicao_desde, now() - make_interval(days => p.guardar_atribuicao_dias)) at time zone fuso())::date;
 v_conv := case when jsonb_typeof(p.atribuicao->'conversoes') = 'array' and jsonb_array_length(p.atribuicao->'conversoes') > 0
   and coalesce(p.config->>'metas', 'true') <> 'false' then p.atribuicao->'conversoes' end;
 return jsonb_build_object(
  'cobertura', jsonb_build_object('estado', case when p_desde <= v_desde then 'parcial' else 'completa' end, 'desde', v_desde,
     'metas', coalesce(p.config->>'metas', 'true') <> 'false'),
  'campanhas', (select coalesce(jsonb_agg(jsonb_build_object('campanha', id, 'visitas', visitas,
     'contatos', case when v_conv is not null then contatos end, 'contatos_pos_campanha', case when v_conv is not null then pos end) order by id), '[]')
   from (select c.id, count(v.sessao) visitas, count(ct.primeiro) contatos,
           count(ct.primeiro) filter (where (ct.primeiro at time zone fuso())::date > c.fim) pos
         from campanhas c
         left join visitas_origem v on v.projeto = c.projeto and lower(v.campanha) = lower(c.utm_campaign)
           and (v.entrada at time zone fuso())::date between p_desde and p_ate
         left join lateral (select min(m.primeiro) primeiro from visitas_metas m
           where m.projeto = v.projeto and m.sessao = v.sessao and v_conv ? m.nome) ct on true
         where c.projeto = p_projeto group by c.id) x),
  -- visitas sem campanha cadastrada (orgânico, direto, outros sites, utm_campaign que ninguém cadastrou), por origem
  -- as 50 maiores; o resto soma numa linha "outras" (origens = quantas), para o total não perder nada
  'sem_campanha', (with g as (
       select v.fonte, v.meio, v.campanha, count(*) visitas, count(ct.primeiro) contatos
       from visitas_origem v
       left join lateral (select min(m.primeiro) primeiro from visitas_metas m
         where m.projeto = v.projeto and m.sessao = v.sessao and v_conv ? m.nome) ct on true
       where v.projeto = p_projeto and (v.entrada at time zone fuso())::date between p_desde and p_ate
         and not exists (select 1 from campanhas c where c.projeto = v.projeto and lower(c.utm_campaign) = lower(v.campanha))
       group by 1, 2, 3),
     r as (select g.*, row_number() over (order by visitas desc, fonte, campanha) n from g),
     l as (select fonte, meio, campanha, visitas, contatos, n, null::bigint origens from r where n <= 50
           union all
           select 'outras', null, null, sum(visitas)::bigint, sum(contatos)::bigint, 51, count(*) from r where n > 50 having count(*) > 0)
   select coalesce(jsonb_agg(jsonb_build_object('fonte', fonte, 'meio', meio, 'campanha', campanha, 'visitas', visitas,
       'contatos', case when v_conv is not null then contatos end)
     || case when origens is not null then jsonb_build_object('origens', origens) else '{}'::jsonb end order by n), '[]') from l));
end $$;

-- A tabela inteira numa leitura só (uma função STABLE vê um único retrato do banco): cadastro, métricas, investimento
-- e se há conversões configuradas. Sem isso, uma campanha cadastrada entre duas consultas saía com zero.
create or replace function public.campanhas_tabela(p_projeto text, p_desde date, p_ate date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
 return jsonb_build_object(
   'metricas', campanhas_periodo(p_projeto, p_desde, p_ate),
   'investimentos', investimento_periodo(p_projeto, p_desde, p_ate),
   'campanhas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'canal', canal, 'utm_campaign', utm_campaign,
       'proxy', proxy, 'inicio', inicio, 'fim', fim) order by id), '[]') from campanhas where projeto = p_projeto),
   'conversoes', (select jsonb_typeof(atribuicao->'conversoes') = 'array' and jsonb_array_length(atribuicao->'conversoes') > 0
       from projetos where id = p_projeto));
end $$;

revoke execute on function public.campanhas_periodo(text, date, date) from public, anon, authenticated;
revoke execute on function public.campanhas_tabela(text, date, date) from public, anon, authenticated;
