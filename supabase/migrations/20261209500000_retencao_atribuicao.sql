-- Retenção própria da atribuição: o negócio fecha meses depois da visita, e a faxina de guardar_dias apaga os eventos
-- (e, com eles, de onde a visita veio). Duas tabelas mínimas guardam só o que a atribuição precisa, por um prazo
-- próprio e declarado na página de transparência:
--   visitas_origem  a entrada de cada visita (quando, fonte, meio, campanha, página de entrada): a view que o script
--                   marca com entrada: 1 (marcada), mesmo que os lotes cheguem fora de ordem; sem marca (script
--                   antigo), a 1ª recebida
--   visitas_metas   as metas que a visita atingiu (nome e a 1ª vez), sem as que vieram do CRM
-- Sem visitante, pessoa, IP ou texto digitado. Gravadas por gatilho na coleta, só com o prazo ligado.
--   projetos.guardar_atribuicao_dias  null = desligado: nada é guardado e o que existia é apagado na faxina
--   projetos.atribuicao_desde         desde quando a origem das visitas está guardada; o relatório diz "parcial"
--                                     antes disso, em vez de mostrar zero
--   projetos.eventos_desde            desde quando os eventos estão guardados (nunca volta: a faxina só o avança)
-- Os dois só andam para frente: aumentar um prazo depois da faxina não devolve o que já foi apagado.

alter table public.projetos add column guardar_atribuicao_dias int check (guardar_atribuicao_dias between 30 and 3650);
alter table public.projetos add column atribuicao_desde timestamptz;
alter table public.projetos add column eventos_desde timestamptz not null default now();
-- projeto que já existia: o evento mais antigo que restou (conservador; um dia sem visitas antes dele não é provado)
update public.projetos p set eventos_desde = coalesce((select min(criado) from public.eventos e where e.projeto = p.id), now());

create table public.visitas_origem (
  projeto text not null references public.projetos (id) on delete cascade,
  sessao text not null,
  entrada timestamptz not null,
  fonte text not null,
  meio text,
  campanha text,
  caminho text,
  marcada boolean not null default false,
  primary key (projeto, sessao)
);
create index visitas_origem_entrada on public.visitas_origem (projeto, entrada);

create table public.visitas_metas (
  projeto text not null references public.projetos (id) on delete cascade,
  sessao text not null,
  nome text not null,
  primeiro timestamptz not null,
  primary key (projeto, sessao, nome)
);

alter table public.visitas_origem enable row level security;
alter table public.visitas_metas enable row level security;

-- Uma linha por view/goal, com o prazo ligado. criado é a hora de chegada do lote, não a do clique: a view marcada
-- (entrada: 1) vence qualquer outra; entre as sem marca, a que chegou antes. A meta guarda a 1ª vez.
create or replace function public.atribuicao_guardar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_prazo int;
  v_marca boolean := coalesce(new.dados->>'entrada' = '1', false);
begin
  -- for share: quem está ligando o prazo espera esta coleta terminar (e o preenchimento a vê), ou esta espera e lê o
  -- prazo novo. Sem a trava, um evento gravado durante a troca não entrava nem pelo gatilho nem pelo preenchimento.
  select guardar_atribuicao_dias into v_prazo from projetos where id = new.projeto for share;
  if v_prazo is null then return null; end if;
  if new.tipo = 'view' then
    insert into visitas_origem as v values (new.projeto, new.sessao, new.criado, fonte_de(new.dados),
        nullif(new.dados->>'meio', ''), nullif(new.dados->>'campanha', ''), new.caminho, v_marca)
      on conflict (projeto, sessao) do update set
        -- a hora é sempre a menor; fonte, campanha e página são da view que vence (marcada, ou a que chegou antes)
        entrada = least(v.entrada, excluded.entrada),
        fonte   = case when not v.marcada and (excluded.marcada or excluded.entrada < v.entrada) then excluded.fonte else v.fonte end,
        meio    = case when not v.marcada and (excluded.marcada or excluded.entrada < v.entrada) then excluded.meio else v.meio end,
        campanha = case when not v.marcada and (excluded.marcada or excluded.entrada < v.entrada) then excluded.campanha else v.campanha end,
        caminho = case when not v.marcada and (excluded.marcada or excluded.entrada < v.entrada) then excluded.caminho else v.caminho end,
        marcada = v.marcada or excluded.marcada;
  elsif new.tipo = 'goal' and coalesce(new.dados->'props'->>'origem', '') <> 'crm' and coalesce(new.dados->>'nome', '') <> '' then
    insert into visitas_metas as m values (new.projeto, new.sessao, new.dados->>'nome', new.criado)
      on conflict (projeto, sessao, nome) do update set primeiro = least(m.primeiro, excluded.primeiro);
  end if;
  return null;
end $$;

create trigger eventos_atribuicao after insert on public.eventos
  for each row when (new.tipo in ('view', 'goal')) execute function public.atribuicao_guardar();

-- Ligar o prazo: a cobertura começa onde os eventos ainda chegam (o menor dos dois prazos); desligar a apaga.
create or replace function public.atribuicao_inicio() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.guardar_atribuicao_dias is null then new.atribuicao_desde := null;
  elsif tg_op = 'INSERT' or old.guardar_atribuicao_dias is null then
    new.atribuicao_desde := greatest(new.eventos_desde, now() - make_interval(days => new.guardar_atribuicao_dias));
  end if;
  return new;
end $$;

create trigger projetos_atribuicao_inicio before insert or update of guardar_atribuicao_dias on public.projetos
  for each row execute function public.atribuicao_inicio();

-- Ligar o prazo depois: o que ainda está em eventos, dentro do prazo escolhido, entra nas tabelas. Desligar apaga
-- na hora (sem esperar a faxina): religar não mistura origem antiga, e o relatório desligado não tem o que contar.
create or replace function public.atribuicao_preencher() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.guardar_atribuicao_dias is null then
    delete from visitas_origem where projeto = new.id;
    delete from visitas_metas where projeto = new.id;
    return null;
  end if;
  if old.guardar_atribuicao_dias is not null then return null; end if;
  insert into visitas_origem
    select distinct on (sessao) projeto, sessao, min(criado) over (partition by sessao), fonte_de(dados),
        nullif(dados->>'meio', ''), nullif(dados->>'campanha', ''), caminho, coalesce(dados->>'entrada' = '1', false)
    from eventos where projeto = new.id and tipo = 'view' and criado >= new.atribuicao_desde
    order by sessao, coalesce(dados->>'entrada' = '1', false) desc, criado, id
    on conflict do nothing;
  insert into visitas_metas
    select projeto, sessao, dados->>'nome', min(criado) from eventos
    where projeto = new.id and tipo = 'goal' and criado >= new.atribuicao_desde
      and coalesce(dados->'props'->>'origem', '') <> 'crm' and coalesce(dados->>'nome', '') <> ''
    group by 1, 2, 3
    on conflict do nothing;
  return null;
end $$;

create trigger projetos_atribuicao_ligada after update of guardar_atribuicao_dias on public.projetos
  for each row when ((old.guardar_atribuicao_dias is null) <> (new.guardar_atribuicao_dias is null))
  execute function public.atribuicao_preencher();

-- Faxina diária: a mesma do porteiro (v2), mais o prazo da atribuição. Desligado = apaga tudo daquele projeto.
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
      delete from visitas_origem v using projetos p
        where v.projeto = p.id and (p.guardar_atribuicao_dias is null or v.entrada < now() - make_interval(days => p.guardar_atribuicao_dias));
      -- a meta vai junto com a visita: sem a origem (vencida), não fica órfã. Um dia de folga para o lote fora de ordem.
      delete from visitas_metas m using projetos p
        where m.projeto = p.id and (p.guardar_atribuicao_dias is null
          or m.primeiro < now() - make_interval(days => p.guardar_atribuicao_dias)
          or m.primeiro < now() - interval '1 day'
             and not exists (select 1 from visitas_origem v where v.projeto = m.projeto and v.sessao = m.sessao));
      -- o que foi apagado não volta a contar como guardado, nem se o prazo aumentar depois
      update projetos set eventos_desde = greatest(eventos_desde, now() - make_interval(days => guardar_dias)),
          atribuicao_desde = greatest(atribuicao_desde, now() - make_interval(days => guardar_atribuicao_dias))
        where eventos_desde < now() - make_interval(days => guardar_dias)
           or atribuicao_desde < now() - make_interval(days => guardar_atribuicao_dias);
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

revoke execute on function public.atribuicao_guardar() from public, anon, authenticated;
revoke execute on function public.atribuicao_preencher() from public, anon, authenticated;
revoke execute on function public.atribuicao_inicio() from public, anon, authenticated;
revoke execute on function public.porteiro(text, text, text, int, int, int) from public, anon, authenticated;
