alter table public.projetos add column atribuicao jsonb not null default '{}';

create table public.campanhas (
  id bigserial primary key, projeto text not null references public.projetos(id) on delete cascade,
  canal text not null check (canal in ('busca','social','video','offline','indicacao','direto','outro')),
  nome text not null, utm_campaign text, proxy text, inicio date not null, fim date,
  criada timestamptz not null default now(), check (fim is null or fim >= inicio), unique (projeto,id)
);
create unique index campanhas_utm_unica on public.campanhas(projeto, lower(utm_campaign)) where utm_campaign is not null;
create table public.investimentos (
  id bigserial primary key, projeto text not null references public.projetos(id) on delete cascade,
  campanha bigint not null, inicio date not null, fim date not null,
  valor numeric(14,2) not null check (valor >= 0), lancado_por text not null, lancado_em timestamptz not null default now(),
  substituido_por bigint references public.investimentos(id), motivo text, chave text not null check (btrim(chave) <> ''), check (fim >= inicio),
  foreign key (projeto,campanha) references public.campanhas(projeto,id), unique (projeto,chave)
);
alter table public.campanhas enable row level security;
alter table public.investimentos enable row level security;

-- Investimento no período: um lançamento que o período corta entra pela parte dos dias (rateio linear).
create or replace function public.investimento_periodo(p_projeto text, p_desde date, p_ate date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
 if p_desde is null or p_ate is null or p_desde > p_ate then raise exception 'periodo invalido'; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('campanha', campanha, 'valor', round(valor, 2), 'rateado', rateado) order by campanha), '[]') from (
  select i.campanha, sum(i.valor * dias / duracao) valor, bool_or(dias < duracao) rateado
  from (select i.campanha, i.valor, (i.fim - i.inicio + 1)::numeric duracao,
        (least(i.fim, p_ate) - greatest(i.inicio, p_desde) + 1)::numeric dias
        from investimentos i where i.projeto = p_projeto and i.substituido_por is null
          and i.inicio <= p_ate and i.fim >= p_desde) i group by i.campanha) x);
end $$;

-- Campanhas por safra: as visitas que ENTRARAM no período (dia no fuso do projeto) e os contatos dessas visitas até
-- agora, qualquer que seja o dia do contato. Contato = 1ª meta configurada da visita (min), e é pós-campanha se essa
-- 1ª meta veio depois do fim. Visitas de antes do início cadastrado contam (são da UTM); mudar o fim recalcula.
-- cobertura (do que ficou guardado; não prova que toda visita foi coletada): desligada (sem prazo: nenhum número),
-- parcial (o período começa antes do que está guardado) ou completa. Sem cobertura completa, zero não quer dizer
-- "sem visitas". Com a coleta de metas desligada (config.metas = false), contatos ficam null: não dá para saber.
create or replace function public.campanhas_periodo(p_projeto text, p_desde date, p_ate date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p projetos%rowtype; v_desde date; v_conv jsonb;
begin
 if p_desde is null or p_ate is null or p_desde > p_ate then raise exception 'periodo invalido'; end if;
 select * into p from projetos where id = p_projeto;
 if not found then raise exception 'projeto nao encontrado'; end if;
 if p.guardar_atribuicao_dias is null then
   return jsonb_build_object('cobertura', jsonb_build_object('estado', 'desligada', 'desde', null, 'metas', null), 'campanhas', null);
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
         left join visitas_origem v on v.projeto = c.projeto and v.campanha = lower(c.utm_campaign)
           and (v.entrada at time zone fuso())::date between p_desde and p_ate
         left join lateral (select min(m.primeiro) primeiro from visitas_metas m
           where m.projeto = v.projeto and m.sessao = v.sessao and v_conv ? m.nome) ct on true
         where c.projeto = p_projeto group by c.id) x));
end $$;

create or replace function public.investimento_lancar(p_projeto text,p_campanha bigint,p_inicio date,p_fim date,p_valor numeric,p_lancado_por text,p_substitui bigint default null,p_motivo text default null,p_chave text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v investimentos%rowtype; novo bigint;
begin
 -- chave obrigatória: o reenvio com o mesmo conteúdo devolve o lançamento; com outro conteúdo é conflito, nunca
 -- um "sucesso" que esconde o valor errado
 if nullif(btrim(p_chave), '') is null then raise exception 'chave obrigatoria'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_projeto || '|' || p_chave, 0));
 select * into v from investimentos i where projeto=p_projeto and chave=p_chave;
 if found then
   if v.campanha = p_campanha and v.inicio = p_inicio and v.fim = p_fim and v.valor = round(p_valor, 2)
      and v.motivo is not distinct from p_motivo and v.lancado_por = p_lancado_por
      and (p_substitui is null) = not exists (select 1 from investimentos where substituido_por = v.id)
      and (p_substitui is null or exists (select 1 from investimentos where id = p_substitui and substituido_por = v.id))
   then return to_jsonb(v); end if;
   raise exception 'chave ja usada com outro conteudo';
 end if;
 if p_substitui is not null then
   if nullif(btrim(p_motivo),'') is null then raise exception 'motivo obrigatorio'; end if;
   perform 1 from investimentos where id=p_substitui and projeto=p_projeto and campanha=p_campanha and substituido_por is null for update;
   if not found then raise exception 'investimento ja substituido ou inexistente'; end if;
 end if;
 insert into investimentos(projeto,campanha,inicio,fim,valor,lancado_por,motivo,chave)
 values(p_projeto,p_campanha,p_inicio,p_fim,p_valor,p_lancado_por,p_motivo,p_chave) returning id into novo;
 if p_substitui is not null then
   update investimentos set substituido_por=novo where id=p_substitui and projeto=p_projeto and campanha=p_campanha and substituido_por is null;
   if not found then raise exception 'investimento ja substituido ou inexistente'; end if;
 end if;
 select * into v from investimentos i where id=novo; return to_jsonb(v);
end $$;
create or replace function public.campanha_salvar(p_projeto text,p_id bigint,p_canal text,p_nome text,p_utm_campaign text,p_proxy text,p_inicio date,p_fim date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v campanhas%rowtype;
begin
 if p_id is null then
   insert into campanhas(projeto,canal,nome,utm_campaign,proxy,inicio,fim) values(p_projeto,p_canal,p_nome,p_utm_campaign,p_proxy,p_inicio,p_fim) returning * into v;
 else
   select * into v from campanhas where id=p_id and projeto=p_projeto for update;
   if not found then raise exception 'campanha nao encontrada'; end if;
   if v.canal<>p_canal or v.utm_campaign is distinct from p_utm_campaign then raise exception 'canal e utm_campaign sao imutaveis'; end if;
   update campanhas set nome=p_nome,proxy=p_proxy,fim=p_fim where id=p_id and projeto=p_projeto returning * into v;
 end if;
 return to_jsonb(v);
end $$;
revoke execute on function public.investimento_periodo(text,date,date), public.campanhas_periodo(text,date,date), public.investimento_lancar(text,bigint,date,date,numeric,text,bigint,text,text), public.campanha_salvar(text,bigint,text,text,text,text,date,date) from public, anon, authenticated;
