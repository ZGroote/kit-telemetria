-- Identidade da campanha: uma regra só para ligar visita, negócio e gasto do anúncio a uma campanha cadastrada.
-- 1. A UTM idêntica (sem diferença de maiúscula) à de uma campanha cadastrada vai para ela.
-- 2. Senão, a decisão salva para a chave dela (campanha_apelidos), quando duas campanhas dividem a chave.
-- 3. Senão, a campanha cuja chave é a mesma, se for só uma. Chave = sem maiúscula, acento, espaço, "-" ou "_" de sobra
--    ("Black Friday", "black_friday" e "black-friday" têm a mesma). Duas campanhas com a mesma chave e nenhuma decisão:
--    a variante não vai para nenhuma (nunca depende da ordem das linhas) e o retorno das duas fica suspenso.
-- A mesma regra está em regras.ts (chaveCampanha, resolverCampanha); teste-sql.mjs compara as duas.
-- O gasto dos anúncios fica ligado pelo ID da campanha na plataforma e da conta (anuncio_vinculos): renomear o anúncio
-- não muda o destino. Toda decisão manual fica no histórico (campanha_decisoes).

create or replace function public.campanha_chave(v text) returns text language sql immutable parallel safe as $$
  select nullif(btrim(regexp_replace(lower(translate(btrim(v),
    'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
    'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), '[[:space:]_-]+', '-', 'g'), '-'), '')
$$;

create table public.campanha_apelidos (
  projeto text not null references public.projetos(id) on delete cascade,
  chave text not null,
  campanha bigint not null,
  decidido_por text not null,
  decidido_em timestamptz not null default now(),
  primary key (projeto, chave),
  foreign key (projeto, campanha) references public.campanhas(projeto, id) on delete cascade
);
alter table public.campanha_apelidos enable row level security;

create table public.anuncio_vinculos (
  projeto text not null references public.projetos(id) on delete cascade,
  plataforma text not null check (plataforma in ('meta', 'google')),
  conta text not null,
  externo text not null,
  campanha bigint not null,
  nome text,
  origem text not null check (origem in ('nome', 'manual')),
  por text not null,
  em timestamptz not null default now(),
  primary key (projeto, plataforma, conta, externo),
  foreign key (projeto, campanha) references public.campanhas(projeto, id) on delete cascade
);
alter table public.anuncio_vinculos enable row level security;

create table public.campanha_decisoes (
  id bigint generated always as identity primary key,
  projeto text not null references public.projetos(id) on delete cascade,
  tipo text not null check (tipo in ('apelido', 'vinculo')),
  chave text not null,
  de bigint,
  para bigint,
  por text not null,
  em timestamptz not null default now()
);
alter table public.campanha_decisoes enable row level security;
create index campanha_decisoes_projeto on public.campanha_decisoes(projeto, em desc);

create or replace function public.campanha_da_utm(p_projeto text, p_valor text) returns bigint
language sql stable security definer set search_path = public, pg_temp as $$
  select case when nullif(btrim(p_valor), '') is null then null else coalesce(
    (select id from campanhas where projeto = p_projeto and lower(utm_campaign) = lower(btrim(p_valor))),
    (select campanha from campanha_apelidos where projeto = p_projeto and chave = campanha_chave(p_valor)),
    (select min(id) from campanhas where projeto = p_projeto and campanha_chave(utm_campaign) = campanha_chave(p_valor) having count(*) = 1)) end
$$;

-- utm_campaign das visitas do período e a campanha de cada uma (null = nenhuma): uma chamada por valor, não por visita
create or replace function public.campanhas_mapa(p_projeto text, p_desde date, p_ate date) returns table(valor text, campanha bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  select d.campanha, campanha_da_utm(p_projeto, d.campanha)
  from (select distinct campanha from visitas_origem where projeto = p_projeto and campanha is not null
          and (entrada at time zone fuso())::date between p_desde and p_ate) d
$$;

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

create or replace function public.campanhas_tabela(p_projeto text,p_desde date,p_ate date,p_visao text,p_toque text)
returns jsonb language plpgsql stable security definer set search_path=public, pg_temp as $$
declare base jsonb; p projetos%rowtype; est negocios_estado%rowtype; cfg boolean; v_neg jsonb; v_hoje date:=(now() at time zone fuso())::date;
begin
 if p_visao not in ('safra','calendario') or p_toque not in ('ultimo','primeiro') then raise exception 'parametro invalido'; end if;
 select * into p from projetos where id=p_projeto;
 if not found then raise exception 'projeto nao encontrado'; end if;
 select * into est from negocios_estado where projeto=p_projeto;
 base := jsonb_build_object('metricas',campanhas_periodo(p_projeto,p_desde,p_ate),'investimentos',investimento_periodo(p_projeto,p_desde,p_ate),
   'campanhas',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'nome',nome,'canal',canal,'utm_campaign',utm_campaign,'proxy',proxy,'inicio',inicio,'fim',fim) order by id),'[]') from campanhas where projeto=p_projeto),
   'conversoes',(jsonb_typeof(p.atribuicao->'conversoes')='array' and jsonb_array_length(p.atribuicao->'conversoes')>0),
   -- conflitos sem decisão: duas campanhas com a mesma chave e visitas do período com uma variante que não é de nenhuma
   -- das duas (iguala só pela chave). Essas visitas ficam sem campanha; o retorno das duas fica suspenso até decidir.
   'conflitos',(select coalesce(jsonb_agg(jsonb_build_object('chave',g.chave,'campanhas',g.ids,'visitas',g.visitas) order by g.chave),'[]')
     from (select x.chave,x.ids,(select count(*) from visitas_origem v where v.projeto=p_projeto and v.campanha is not null
             and (v.entrada at time zone fuso())::date between p_desde and p_ate
             and campanha_chave(v.campanha)=x.chave and campanha_da_utm(p_projeto,v.campanha) is null) visitas
           from (select campanha_chave(utm_campaign) chave,jsonb_agg(id order by id) ids from campanhas
                 where projeto=p_projeto and utm_campaign is not null group by 1 having count(*)>1) x
           where not exists (select 1 from campanha_apelidos a where a.projeto=p_projeto and a.chave=x.chave)) g));
 cfg := jsonb_typeof(p.atribuicao->'estagios')='array' and jsonb_array_length(p.atribuicao->'estagios')>0;
 with toques as (
   -- cada código com a origem da visita enquanto ela existe (a view marcada pode corrigi-la depois); expirada, a cópia
   select c.negocio, c.sessao, case when v.sessao is not null then v.entrada else c.entrada end entrada,
     case when v.sessao is not null then v.fonte else c.fonte end fonte, case when v.sessao is not null then v.meio else c.meio end meio,
     case when v.sessao is not null then v.campanha else c.campanha end campanha,
     coalesce(((case when v.sessao is not null then v.entrada else c.entrada end) at time zone fuso())::date, c.data) dia,
     -- aberto conta até hoje (a data dele é previsão, e previsão vencida não corta toque)
     case when n.estagio in ('fechado','perdido') then n.data end fechamento
   from negocios_codigos c join negocios n on n.projeto=c.projeto and n.id=c.negocio
   left join visitas_origem v on v.projeto=c.projeto and v.sessao=c.sessao
   where c.projeto=p_projeto
 ), seq as (
   -- uma sequência só por negócio, para o primeiro, o último e os intermediários: só toques até o fechamento
   -- (aberto: até hoje), na ordem da visita observada; a data do CRM só vale quando a visita não está guardada.
   -- z sai da mesma ordem (contagem − posição + 1): primeiro e último são as duas pontas da mesma fila
   select t.*, row_number() over w a, count(*) over(partition by negocio) - row_number() over w + 1 z
   from toques t where t.dia<=coalesce(t.fechamento,v_hoje)
   window w as (partition by negocio order by dia, entrada nulls last, sessao)
 ), atrib as (
   -- todo negócio tem um destino: medido (campanha ou sem campanha), declarado, código sem origem ou sem origem.
   -- O toque escolhido sem origem guardada, com origem declarada, vira declarado (mesmo que outro toque tenha origem).
   -- Fechado com data de amanhã (fuso do CRM) ainda não fechou aqui: conta como aberto até o dia chegar.
   select n.id, case when n.estagio in ('fechado','perdido') and n.data>v_hoje then 'aberto' else n.estagio end estagio, n.data, n.receita, n.declarada_campanha, n.declarada_canal, e.entrada, e.fonte, e.meio, e.campanha, k.id campanha_id,
     case when e.entrada is not null then case when k.id is not null then 'campanha' else 'sem_campanha' end
       when n.declarada_campanha is not null or n.declarada_canal is not null then 'declarado'
       when exists(select 1 from negocios_codigos c where c.projeto=n.projeto and c.negocio=n.id) then 'codigo_sem_origem'
       else 'sem_origem' end destino
   from negocios n
   left join seq e on e.negocio=n.id and case when p_toque='primeiro' then e.a=1 else e.z=1 end
   left join lateral (select campanha_da_utm(p_projeto,e.campanha) id) k on true
   where n.projeto=p_projeto
 ), elegiveis as (
   select * from atrib where destino in ('campanha','sem_campanha')
     and ((p_visao='safra' and (entrada at time zone fuso())::date between p_desde and p_ate) or (p_visao='calendario' and data between p_desde and p_ate))
 ), fech as (
   -- cobertura e negócios fora das campanhas: fechados no período pela data de fechamento, nas duas visões
   -- (negócio sem visita conhecida não tem safra; misturar os dois critérios daria um percentual sem sentido)
   select * from atrib where estagio='fechado' and data between p_desde and p_ate
 ), stats as (
   select destino,campanha_id, count(*) filter(where estagio='fechado') f,
    coalesce(sum(receita) filter(where estagio='fechado'),0) receita,count(*) filter(where estagio='perdido') perdidos,
    count(*) filter(where estagio not in ('fechado','perdido')) abertos from elegiveis group by 1,2
 ), assistidos as (
   select distinct e.id,e.receita,e.estagio,k.id campanha_id
   from elegiveis e join seq s on s.negocio=e.id and s.a>1 and s.z>1 and s.entrada is not null
   join lateral (select campanha_da_utm(p_projeto,s.campanha) id) k on k.id is not null
 ), decl as (
   select declarada_campanha campanha,declarada_canal canal,count(*) fechamentos,coalesce(sum(receita),0) receita from fech where destino='declarado' group by 1,2
 ), sem_stats as (
   select fonte,meio,campanha,count(*) filter(where estagio='fechado') f,coalesce(sum(receita) filter(where estagio='fechado'),0) receita,
     count(*) filter(where estagio='perdido') perdidos,count(*) filter(where estagio not in ('fechado','perdido')) abertos
   from elegiveis where destino='sem_campanha' group by 1,2,3
 ), mat as (
   -- um valor por negócio: do primeiro toque ao fechamento
   select n.data-min(s.dia) dias from negocios n join seq s on s.negocio=n.id where n.projeto=p_projeto and n.estagio='fechado' and n.data<=v_hoje group by n.id,n.data
 ), jan as (
   select case when count(*)>=5 then percentile_disc(coalesce((p.atribuicao->>'maturacao_percentil')::int,80)/100.0) within group(order by dias) end j, count(*) obs from mat
 )
 -- recebido_em: o CRM falou; completo: o dono declarou que o período inteiro chegou (safra: do início até hoje, porque
 -- os negócios dessas visitas fecham depois; calendário: o período)
 select jsonb_build_object('configurado',cfg,'recebido_em',est.recebido_em,
  'completo',coalesce(est.completo_desde<=p_desde and est.completo_ate>=case when p_visao='safra' then v_hoje else least(p_ate,v_hoje) end,false),
  'completo_desde',est.completo_desde,'completo_ate',est.completo_ate,
  'cobertura',(select jsonb_build_object('fechados',count(*),'medidos',count(*) filter(where destino in ('campanha','sem_campanha')),
     'declarados',count(*) filter(where destino='declarado'),'sem_origem',count(*) filter(where destino in ('sem_origem','codigo_sem_origem'))) from fech),
  -- campanha com negócio atribuído OU que só foi toque intermediário (isso não pode sumir por falta de fechamento próprio)
  'campanhas',coalesce((select jsonb_object_agg(k.cid::text,jsonb_build_object('fechamentos',coalesce(s.f,0),'receita',coalesce(s.receita,0),
      'perdidos',coalesce(s.perdidos,0),'abertos',coalesce(s.abertos,0),
      'assistidos',jsonb_build_object('negocios',coalesce(a.negocios,0),'receita',coalesce(a.receita,0))))
    from (select campanha_id cid from stats where destino='campanha' union select campanha_id from assistidos where estagio='fechado') k
      left join stats s on s.destino='campanha' and s.campanha_id=k.cid
      left join lateral (select count(distinct x.id) negocios,coalesce(sum(x.receita),0) receita from
        (select distinct on (id) id,receita from assistidos where campanha_id=k.cid and estagio='fechado') x) a on true),'{}'),
  'sem_campanha',coalesce((select jsonb_build_object('fechamentos',f,'receita',receita,'perdidos',perdidos,'abertos',abertos,'assistidos',jsonb_build_object('negocios',0,'receita',0)) from stats where destino='sem_campanha' limit 1),jsonb_build_object('fechamentos',0,'receita',0,'perdidos',0,'abertos',0,'assistidos',jsonb_build_object('negocios',0,'receita',0))),
  -- lista (não objeto com chave concatenada): fonte, meio e campanha podem conter qualquer caractere
  'sem_campanha_origens',coalesce((select jsonb_agg(jsonb_build_object('fonte',fonte,'meio',meio,'campanha',campanha,'fechamentos',f,'receita',receita,
      'perdidos',perdidos,'abertos',abertos,'assistidos',jsonb_build_object('negocios',0,'receita',0)) order by receita desc,fonte,meio,campanha) from sem_stats),'[]'),
  'declarados',coalesce((select jsonb_agg(jsonb_build_object('campanha',campanha,'canal',canal,'fechamentos',fechamentos,'receita',receita)) from decl),'[]'),
  'sem_origem',(select jsonb_build_object('fechamentos',count(*),'receita',coalesce(sum(receita),0)) from fech where destino='sem_origem'),
  'codigo_sem_origem',(select jsonb_build_object('fechamentos',count(*),'receita',coalesce(sum(receita),0)) from fech where destino='codigo_sem_origem'),
  -- janela null com menos de 5 fechamentos; aí a safra sem negócio aberto fica "não se sabe" (null), não madura
  'maturacao',jsonb_build_object('janela_dias',(select j from jan),'observacoes',(select obs from jan),
    'em_maturacao',case when p_visao='safra' then case when exists(select 1 from elegiveis where estagio not in ('fechado','perdido')) then true
       when (select j from jan) is null then null else v_hoje-p_ate<(select j from jan) end end,
    'abertos',(select count(*) from elegiveis where estagio not in ('fechado','perdido'))))
 into v_neg;
 return base || jsonb_build_object('negocios',v_neg,'visao',p_visao,'toque',p_toque,'moeda',p.moeda);
end $$;

create or replace function public.campanha_salvar(p_projeto text,p_id bigint,p_canal text,p_nome text,p_utm_campaign text,p_proxy text,p_inicio date,p_fim date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v campanhas%rowtype; outra text;
begin
 if p_id is null then
   -- uma chave, uma campanha: black-friday e black_friday juntas deixariam "Black Friday" sem destino certo
   perform pg_advisory_xact_lock(hashtext('campanha:'||p_projeto));
   select utm_campaign into outra from campanhas where projeto=p_projeto and p_utm_campaign is not null
     and campanha_chave(utm_campaign)=campanha_chave(p_utm_campaign) and lower(utm_campaign)<>lower(p_utm_campaign) limit 1;
   if outra is not null then raise exception 'utm_campaign ambigua: %', outra; end if;
   insert into campanhas(projeto,canal,nome,utm_campaign,proxy,inicio,fim) values(p_projeto,p_canal,p_nome,p_utm_campaign,p_proxy,p_inicio,p_fim) returning * into v;
 else
   select * into v from campanhas where id=p_id and projeto=p_projeto for update;
   if not found then raise exception 'campanha nao encontrada'; end if;
   if v.canal<>p_canal or v.utm_campaign is distinct from p_utm_campaign then raise exception 'canal e utm_campaign sao imutaveis'; end if;
   update campanhas set nome=p_nome,proxy=p_proxy,fim=p_fim where id=p_id and projeto=p_projeto returning * into v;
 end if;
 return to_jsonb(v);
end $$;

create or replace function public.investimento_conferir(p_projeto text, p_fonte text, p_lancado_por text, p_desde date, p_ate date, p_campanhas bigint[])
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if p_fonte not in ('meta', 'google') or p_desde is null or p_ate is null or p_desde > p_ate or p_ate - p_desde > 400 then
    raise exception 'parametro invalido';
  end if;
  insert into investimento_conferido(projeto, campanha, dia, fonte)
  select c.projeto, c.id, g::date, p_fonte
  from campanhas c
  cross join generate_series(greatest(c.inicio, p_desde), least(coalesce(c.fim, p_ate), p_ate), interval '1 day') g
  where c.projeto = p_projeto
    and (c.id = any(coalesce(p_campanhas, '{}'))
      or exists (select 1 from anuncio_vinculos l where l.projeto = p_projeto and l.campanha = c.id and l.plataforma = p_fonte)
      or exists (select 1 from investimentos i where i.projeto = p_projeto and i.campanha = c.id and i.lancado_por = p_lancado_por)
      or exists (select 1 from investimento_conferido k where k.projeto = p_projeto and k.campanha = c.id and k.fonte = p_fonte))
  on conflict (projeto, campanha, dia, fonte) do update set em = now();
  get diagnostics n = row_count;
  return n;
end $$;

-- Cobertura com várias fontes: dia de campanha que depende de anúncios só fica conferido com todas as plataformas dela
-- resolvidas (conferida ou lançada naquele dia). Lançamento manual vale o dia inteiro (a importação não lança por cima).
create or replace function public.investimento_cobertura(p_projeto text, p_desde date, p_ate date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with ontem as (select (now() at time zone fuso())::date - 1 d),
  auto as (select * from (values ('meta', 'Meta Ads (automático)'), ('google', 'Google Ads (automático)')) a(fonte, por)),
  -- plataformas de que a campanha depende: vínculo com uma campanha do anúncio, dia já conferido ou lançamento automático
  fontes as (
    select c.id campanha, f.fonte, f.por from campanhas c cross join auto f
    where c.projeto = p_projeto and (
      exists (select 1 from anuncio_vinculos l where l.projeto = p_projeto and l.campanha = c.id and l.plataforma = f.fonte)
      or exists (select 1 from investimento_conferido k where k.projeto = p_projeto and k.campanha = c.id and k.fonte = f.fonte)
      or exists (select 1 from investimentos i where i.projeto = p_projeto and i.campanha = c.id and i.lancado_por = f.por))),
  dias as (
    select c.id campanha, g::date dia
    from campanhas c cross join ontem o
    cross join generate_series(greatest(c.inicio, p_desde), least(coalesce(c.fim, o.d), p_ate, o.d), interval '1 day') g
    where c.projeto = p_projeto),
  -- por dia: há lançamento manual? qualquer lançamento? quais plataformas da campanha ainda não resolveram o dia?
  estado as (
    select d.campanha, d.dia,
      exists (select 1 from investimentos i where i.projeto = p_projeto and i.campanha = d.campanha and i.substituido_por is null
                and d.dia between i.inicio and i.fim and i.lancado_por not in (select por from auto)) manual,
      exists (select 1 from investimentos i where i.projeto = p_projeto and i.campanha = d.campanha and i.substituido_por is null
                and d.dia between i.inicio and i.fim) algum,
      exists (select 1 from fontes f where f.campanha = d.campanha) com_fontes,
      array(select f.fonte from fontes f where f.campanha = d.campanha
        and not exists (select 1 from investimento_conferido k where k.projeto = p_projeto and k.campanha = d.campanha and k.dia = d.dia and k.fonte = f.fonte)
        and not exists (select 1 from investimentos i where i.projeto = p_projeto and i.campanha = d.campanha and i.substituido_por is null
                          and d.dia between i.inicio and i.fim and i.lancado_por = f.por) order by f.fonte) faltam
    from dias d),
  marcados as (
    select e.*, e.manual or (e.com_fontes and cardinality(e.faltam) = 0) or (not e.com_fontes and e.algum) ok from estado e)
  select coalesce(jsonb_agg(jsonb_build_object('campanha', c.id, 'previstos', x.previstos, 'verificados', x.verificados,
      'pendentes', coalesce(x.pendentes, '[]'::jsonb), 'anuncios', a.em is not null, 'conferido_em', a.em,
      'fontes', (select coalesce(jsonb_agg(f.fonte order by f.fonte), '[]') from fontes f where f.campanha = c.id),
      'fontes_pendentes', (select coalesce(jsonb_agg(distinct e order by e), '[]') from marcados m cross join unnest(m.faltam) e
                           where m.campanha = c.id and not m.ok)) order by c.id), '[]'::jsonb)
  from campanhas c
  cross join lateral (select count(*)::int previstos, (count(*) filter (where m.ok))::int verificados,
      to_jsonb((array_agg(m.dia order by m.dia) filter (where not m.ok))[1:31]) pendentes
    from marcados m where m.campanha = c.id) x
  cross join lateral (select max(k.em) em from investimento_conferido k where k.projeto = p_projeto and k.campanha = c.id) a
  where c.projeto = p_projeto
$$;

create or replace function public.anuncios_dados(p_projeto text, p_desde date, p_ate date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'moeda', coalesce((select moeda from projetos where id = p_projeto), 'BRL'),
    'campanhas', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'utm_campaign', utm_campaign, 'inicio', inicio)) from campanhas where projeto = p_projeto), '[]'),
    'lancamentos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'campanha', campanha, 'inicio', inicio, 'fim', fim, 'valor', valor, 'lancado_por', lancado_por))
      from investimentos where projeto = p_projeto and substituido_por is null and inicio <= p_ate and fim >= p_desde), '[]'),
    'vinculos', coalesce((select jsonb_agg(jsonb_build_object('plataforma', plataforma, 'conta', conta, 'externo', externo, 'campanha', campanha))
      from anuncio_vinculos where projeto = p_projeto), '[]'),
    'apelidos', coalesce((select jsonb_agg(jsonb_build_object('chave', chave, 'campanha', campanha)) from campanha_apelidos where projeto = p_projeto), '[]'))
$$;

-- Ligar (ou religar) uma campanha do anúncio a uma campanha do kit. "nome": a importação achou pela regra e nunca troca
-- um vínculo que existe (só guarda o nome visto); "manual": decisão de alguém, com histórico (p_campanha null desliga).
create or replace function public.anuncio_vincular(p_projeto text, p_plataforma text, p_conta text, p_externo text, p_nome text,
  p_campanha bigint, p_origem text, p_por text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare antes bigint;
begin
  if p_plataforma not in ('meta', 'google') or p_origem not in ('nome', 'manual') or coalesce(btrim(p_conta), '') = ''
     or coalesce(btrim(p_externo), '') = '' or coalesce(btrim(p_por), '') = '' or (p_campanha is null and p_origem = 'nome') then
    raise exception 'parametro invalido';
  end if;
  if p_campanha is not null and not exists (select 1 from campanhas where projeto = p_projeto and id = p_campanha) then
    raise exception 'campanha nao encontrada';
  end if;
  select campanha into antes from anuncio_vinculos where projeto = p_projeto and plataforma = p_plataforma and conta = p_conta and externo = p_externo for update;
  if p_origem = 'nome' then
    insert into anuncio_vinculos(projeto, plataforma, conta, externo, campanha, nome, origem, por)
    values (p_projeto, p_plataforma, p_conta, p_externo, p_campanha, left(p_nome, 200), 'nome', p_por)
    on conflict (projeto, plataforma, conta, externo) do update set nome = excluded.nome;
  elsif p_campanha is null then
    delete from anuncio_vinculos where projeto = p_projeto and plataforma = p_plataforma and conta = p_conta and externo = p_externo;
  else
    insert into anuncio_vinculos(projeto, plataforma, conta, externo, campanha, nome, origem, por)
    values (p_projeto, p_plataforma, p_conta, p_externo, p_campanha, left(p_nome, 200), 'manual', p_por)
    on conflict (projeto, plataforma, conta, externo) do update set campanha = excluded.campanha, origem = 'manual', por = excluded.por, em = now(),
      nome = coalesce(excluded.nome, anuncio_vinculos.nome);
  end if;
  if p_origem = 'manual' and antes is distinct from p_campanha then
    insert into campanha_decisoes(projeto, tipo, chave, de, para, por)
    values (p_projeto, 'vinculo', p_plataforma || ':' || p_conta || ':' || p_externo, antes, p_campanha, p_por);
  end if;
  return (select to_jsonb(l) from anuncio_vinculos l where projeto = p_projeto and plataforma = p_plataforma and conta = p_conta and externo = p_externo);
end $$;

-- Decidir para qual campanha vai uma chave que duas campanhas dividem (só entre elas); p_campanha null desfaz.
create or replace function public.campanha_apelidar(p_projeto text, p_valor text, p_campanha bigint, p_por text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare k text := campanha_chave(p_valor); antes bigint;
begin
  if k is null or coalesce(btrim(p_por), '') = '' then raise exception 'parametro invalido'; end if;
  if p_campanha is not null and not exists (select 1 from campanhas where projeto = p_projeto and id = p_campanha and campanha_chave(utm_campaign) = k) then
    raise exception 'campanha nao encontrada';
  end if;
  select campanha into antes from campanha_apelidos where projeto = p_projeto and chave = k for update;
  if p_campanha is null then
    delete from campanha_apelidos where projeto = p_projeto and chave = k;
  else
    insert into campanha_apelidos(projeto, chave, campanha, decidido_por) values (p_projeto, k, p_campanha, p_por)
    on conflict (projeto, chave) do update set campanha = excluded.campanha, decidido_por = excluded.decidido_por, decidido_em = now();
  end if;
  if antes is distinct from p_campanha then
    insert into campanha_decisoes(projeto, tipo, chave, de, para, por) values (p_projeto, 'apelido', k, antes, p_campanha, p_por);
  end if;
  return jsonb_build_object('chave', k, 'campanha', p_campanha);
end $$;

-- Para revisar (Configurações → Atribuição): chaves que duas campanhas dividem, variantes de UTM que a chave liga a uma
-- campanha (com quantas visitas guardadas), vínculos dos anúncios e as últimas decisões.
create or replace function public.campanhas_identidade(p_projeto text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with vis as (select campanha valor, count(*) visitas from visitas_origem where projeto = p_projeto and campanha is not null group by 1),
  exatas as (select v.* from vis v where not exists (select 1 from campanhas c where c.projeto = p_projeto and lower(c.utm_campaign) = lower(v.valor))),
  grupos as (select campanha_chave(utm_campaign) chave, jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'utm_campaign', utm_campaign) order by id) campanhas
             from campanhas where projeto = p_projeto and utm_campaign is not null group by 1 having count(*) > 1)
  select jsonb_build_object(
    'conflitos', (select coalesce(jsonb_agg(jsonb_build_object('chave', g.chave, 'campanhas', g.campanhas,
        'decisao', (select jsonb_build_object('campanha', a.campanha, 'por', a.decidido_por, 'em', a.decidido_em)
                    from campanha_apelidos a where a.projeto = p_projeto and a.chave = g.chave),
        'variantes', (select coalesce(jsonb_agg(jsonb_build_object('valor', v.valor, 'visitas', v.visitas) order by v.visitas desc, v.valor), '[]')
                      from exatas v where campanha_chave(v.valor) = g.chave)) order by g.chave), '[]') from grupos g),
    'variantes', (select coalesce(jsonb_agg(jsonb_build_object('valor', v.valor, 'visitas', v.visitas, 'campanha', v.campanha) order by v.visitas desc, v.valor), '[]')
      from (select e.*, campanha_da_utm(p_projeto, e.valor) campanha from exatas e) v where v.campanha is not null),
    'vinculos', (select coalesce(jsonb_agg(jsonb_build_object('plataforma', plataforma, 'conta', conta, 'externo', externo, 'nome', nome,
        'campanha', campanha, 'origem', origem, 'por', por, 'em', em) order by plataforma, nome), '[]') from anuncio_vinculos where projeto = p_projeto),
    'decisoes', (select coalesce(jsonb_agg(jsonb_build_object('tipo', tipo, 'chave', chave, 'de', de, 'para', para, 'por', por, 'em', em) order by em desc, id desc), '[]')
      from (select * from campanha_decisoes where projeto = p_projeto order by em desc, id desc limit 20) d))
$$;

revoke execute on function public.campanha_chave(text), public.campanha_da_utm(text, text), public.campanhas_mapa(text, date, date),
  public.campanhas_periodo(text, date, date), public.campanhas_tabela(text, date, date, text, text),
  public.campanha_salvar(text, bigint, text, text, text, text, date, date), public.investimento_cobertura(text, date, date),
  public.investimento_conferir(text, text, text, date, date, bigint[]), public.anuncios_dados(text, date, date),
  public.anuncio_vincular(text, text, text, text, text, bigint, text, text), public.campanha_apelidar(text, text, bigint, text),
  public.campanhas_identidade(text) from public, anon, authenticated;
