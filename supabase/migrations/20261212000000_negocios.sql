-- Negócios do CRM: só IDs opacos, estágios, valores e códigos de visita.
-- Moeda do projeto (uma só, sem conversão).
alter table public.projetos add column moeda text not null default 'BRL' check (moeda ~ '^[A-Z]{3}$');
create table public.negocios (
  projeto text not null references public.projetos(id) on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_.:/-]{1,100}$'), estagio text not null,
  data date, receita numeric(14,2) check (receita >= 0), referencia numeric(14,2) check (referencia >= 0),
  motivo_perda text, declarada_campanha bigint, declarada_canal text check (declarada_canal is null or declarada_canal in ('busca','social','video','offline','indicacao','direto','outro')),
  -- quando o CRM alterou o negócio (updated_at dele): um webhook atrasado, mais antigo, não sobrescreve o mais novo
  origem_em timestamptz,
  atualizado_em timestamptz not null default now(), primary key (projeto,id),
  foreign key (projeto,declarada_campanha) references public.campanhas(projeto,id)
);
create table public.negocios_codigos (
  projeto text not null, negocio text not null, sessao text not null, data date not null,
  -- origem da visita copiada ao gravar: a atribuição não muda só porque a visita expirou antes do negócio
  -- (o negócio segue o mesmo prazo de guarda e leva estas colunas junto quando é apagado)
  entrada timestamptz, fonte text, meio text, campanha text,
  primary key (projeto,negocio,sessao), foreign key (projeto,negocio) references public.negocios(projeto,id) on delete cascade
);
create table public.negocios_historico (
  id bigserial primary key, projeto text not null, negocio text not null, quando timestamptz not null default now(),
  via text not null check (via in ('api','planilha')), antes jsonb, depois jsonb,
  -- apagar o negócio (prazo de guarda, atribuição desligada, projeto removido) apaga o histórico dele
  foreign key (projeto,negocio) references public.negocios(projeto,id) on delete cascade
);
-- Estado da base comercial, fora de projetos: gravar negócio não disputa a linha do projeto com a coleta.
create table public.negocios_estado (
  projeto text primary key references public.projetos(id) on delete cascade,
  -- último negócio recebido: prova que o CRM falou, não que mandou todos
  recebido_em timestamptz,
  -- período em que o dono confirmou que o CRM mandou todos os negócios (ganhos, perdidos e abertos, no estágio atual).
  -- Sempre com data final: receber negócios não avança a confirmação (o webhook pode ter parado); a faxina só a encurta.
  completo_desde date, completo_ate date,
  check ((completo_desde is null) = (completo_ate is null)), check (completo_desde <= completo_ate)
);
alter table public.negocios_estado enable row level security;
create index negocios_data on public.negocios(projeto,data);
create index negocios_codigos_sessao on public.negocios_codigos(projeto,sessao);
create index negocios_historico_negocio on public.negocios_historico(projeto,negocio);
alter table public.negocios enable row level security;
alter table public.negocios_codigos enable row level security;
alter table public.negocios_historico enable row level security;

-- Trocar a moeda depois de lançar dinheiro mudaria o rótulo de todos os valores antigos: só sem investimento nem negócio.
create or replace function public.moeda_travada() returns trigger language plpgsql set search_path=public, pg_temp as $$
begin
 if exists(select 1 from investimentos where projeto=new.id) or exists(select 1 from negocios where projeto=new.id) then
  raise exception 'moeda travada';
 end if;
 return new;
end $$;
create trigger projetos_moeda before update of moeda on public.projetos
  for each row when (old.moeda is distinct from new.moeda) execute function public.moeda_travada();

-- Primeiro investimento e troca de moeda ao mesmo tempo: a trava compartilhada no projeto faz um esperar o outro,
-- e o gatilho da moeda (consulta nova depois da espera) vê o investimento já gravado.
create or replace function public.investimento_trava_projeto() returns trigger language plpgsql set search_path=public, pg_temp as $$
begin perform 1 from projetos where id=new.projeto for share; return new; end $$;
create trigger investimentos_trava_projeto before insert on public.investimentos for each row execute function public.investimento_trava_projeto();
-- O painel manda a moeda que o operador viu: se ela mudou antes de a trava ser pega, o lançamento é recusado em vez de
-- gravar reais como dólares.
create or replace function public.investimento_lancar_em(p_moeda text,p_projeto text,p_campanha bigint,p_inicio date,p_fim date,p_valor numeric,p_lancado_por text,p_substitui bigint default null,p_motivo text default null,p_chave text default null)
returns jsonb language plpgsql security definer set search_path=public, pg_temp as $$
declare v_moeda text;
begin
 select moeda into v_moeda from projetos where id=p_projeto for share;
 if p_moeda is not null and v_moeda is distinct from p_moeda then raise exception 'moeda mudou'; end if;
 return investimento_lancar(p_projeto,p_campanha,p_inicio,p_fim,p_valor,p_lancado_por,p_substitui,p_motivo,p_chave);
end $$;

-- Trocar o tipo, a unidade ou a base da receita (bruta → comissão) com negócios guardados mudaria o sentido dos valores
-- antigos; limpar a configuração e configurar outra também. Para recomeçar com outra definição, desligue a atribuição.
create or replace function public.receita_travada() returns trigger language plpgsql set search_path=public, pg_temp as $$
begin
 if (old.atribuicao->'receita'->>'tipo', old.atribuicao->'receita'->>'unidade', old.atribuicao->'receita'->>'base')
     is distinct from (new.atribuicao->'receita'->>'tipo', new.atribuicao->'receita'->>'unidade', new.atribuicao->'receita'->>'base')
   and exists(select 1 from negocios where projeto=new.id) then
  raise exception 'receita travada';
 end if;
 return new;
end $$;
create trigger projetos_receita before update of atribuicao on public.projetos for each row execute function public.receita_travada();

-- Desligar a atribuição apaga na hora os negócios (e, em cascata, códigos e histórico) e o estado da base comercial
-- (religar não pode achar "recebido" numa base vazia), como já faz com a origem das visitas.
create or replace function public.negocios_desligar() returns trigger language plpgsql security definer set search_path=public, pg_temp as $$
begin delete from negocios where projeto=new.id; delete from negocios_estado where projeto=new.id; return null; end $$;
create trigger projetos_negocios_desligar after update of guardar_atribuicao_dias on public.projetos
  for each row when (new.guardar_atribuicao_dias is null) execute function public.negocios_desligar();

-- Versões: o CRM manda atualizado_em (origem_em). Mais antiga que a gravada: ignorada. Igual com conteúdo diferente:
-- conflito. Sem versão (planilha) sobre negócio versionado pela API: só com p_sobrescrever, nunca em silêncio.
-- p_atribuicao e p_moeda: a configuração e a moeda com que o servidor validou o negócio; mudaram antes da trava, recusa
-- (o servidor manda de novo).
create or replace function public.negocio_salvar(p_projeto text,p_negocio jsonb,p_via text,p_sobrescrever boolean default false,p_atribuicao jsonb default null,p_moeda text default null) returns jsonb
language plpgsql security definer set search_path=public, pg_temp as $$
declare antigo jsonb; candidato jsonb; novo jsonb; mudou boolean; v_origem timestamptz; v_prazo int; v_cfg jsonb; v_moeda text; v_id text:=p_negocio->>'id';
  v_novo_em timestamptz:=nullif(p_negocio->>'origem_em','')::timestamptz; v_data date:=nullif(p_negocio->>'data','')::date;
  v_hoje date:=(now() at time zone fuso())::date;
begin
 if p_via not in ('api','planilha') or v_id is null then raise exception 'negocio invalido'; end if;
 -- for share: a coleta (também for share) não espera; desligar, trocar a moeda e a faxina esperam este negócio terminar
 select guardar_atribuicao_dias,atribuicao,moeda into v_prazo,v_cfg,v_moeda from projetos where id=p_projeto for share;
 if not found then raise exception 'projeto nao encontrado'; end if;
 -- atribuição desligada: nada é guardado (a faxina apagaria, e o código não teria origem para casar)
 if v_prazo is null then raise exception 'atribuicao desligada'; end if;
 if (p_atribuicao is not null and v_cfg is distinct from p_atribuicao) or (p_moeda is not null and v_moeda is distinct from p_moeda) then raise exception 'configuracao mudou'; end if;
 -- ganho ou perdido com data mais velha que o prazo: a faxina apagaria na próxima volta (o aberto conta pela última vez
 -- que o CRM o mandou)
 if p_negocio->>'estagio' in ('fechado','perdido') and v_data<v_hoje-v_prazo then raise exception 'fora do prazo'; end if;
 -- último negócio recebido (clock_timestamp e greatest: quem esperou a trava não volta o relógio); a linha também
 -- enfileira as gravações simultâneas do mesmo projeto
 insert into negocios_estado(projeto,recebido_em) values(p_projeto,clock_timestamp())
 on conflict(projeto) do update set recebido_em=greatest(negocios_estado.recebido_em,excluded.recebido_em);
 select to_jsonb(x) into antigo from (select id,estagio,data,receita,referencia,motivo_perda,declarada_campanha,declarada_canal,
   coalesce((select jsonb_agg(jsonb_build_object('codigo',c.sessao,'data',c.data) order by c.sessao) from negocios_codigos c where c.projeto=n0.projeto and c.negocio=n0.id),'[]') codigos
   from negocios n0 where projeto=p_projeto and id=v_id) x;
 select origem_em into v_origem from negocios where projeto=p_projeto and id=v_id;
 -- resposta sem o negócio guardado: quem só tem a chave de gravação não lê o que já estava lá
 if v_origem is not null and v_novo_em is not null and v_novo_em<v_origem then
  return jsonb_build_object('id',v_id,'mudou',false,'ignorado','versao_antiga');
 end if;
 -- o mesmo formato de antigo, montado do que chegou, para decidir antes de gravar
 candidato := jsonb_build_object('id',v_id,'estagio',p_negocio->>'estagio','data',v_data,'receita',nullif(p_negocio->>'receita','')::numeric(14,2),
   'referencia',nullif(p_negocio->>'referencia','')::numeric(14,2),'motivo_perda',nullif(p_negocio->>'motivo_perda',''),
   'declarada_campanha',nullif(p_negocio->>'declarada_campanha','')::bigint,'declarada_canal',nullif(p_negocio->>'declarada_canal',''),
   'codigos',coalesce((select jsonb_agg(jsonb_build_object('codigo',j->>'codigo','data',(j->>'data')::date) order by j->>'codigo')
     from jsonb_array_elements(coalesce(p_negocio->'codigos','[]'::jsonb)) j),'[]'));
 if v_origem is not null and antigo is distinct from candidato then
  if v_novo_em is null and not p_sobrescrever then return jsonb_build_object('id',v_id,'mudou',false,'ignorado','versionado'); end if;
  if v_novo_em=v_origem then raise exception 'conflito de versao'; end if;
 end if;
 insert into negocios(projeto,id,estagio,data,receita,referencia,motivo_perda,declarada_campanha,declarada_canal,origem_em,atualizado_em)
 values(p_projeto,v_id,p_negocio->>'estagio',v_data,nullif(p_negocio->>'receita','')::numeric,
   nullif(p_negocio->>'referencia','')::numeric,nullif(p_negocio->>'motivo_perda',''),nullif(p_negocio->>'declarada_campanha','')::bigint,
   nullif(p_negocio->>'declarada_canal',''),v_novo_em,now())
 on conflict(projeto,id) do update set estagio=excluded.estagio,data=excluded.data,receita=excluded.receita,referencia=excluded.referencia,
   motivo_perda=excluded.motivo_perda,declarada_campanha=excluded.declarada_campanha,declarada_canal=excluded.declarada_canal,
   origem_em=coalesce(excluded.origem_em,negocios.origem_em),atualizado_em=now();
 -- a lista de códigos é substituída; o código que continua mantém a cópia da origem
 delete from negocios_codigos c where c.projeto=p_projeto and c.negocio=v_id
   and not exists(select 1 from jsonb_array_elements(coalesce(p_negocio->'codigos','[]'::jsonb)) j where j->>'codigo'=c.sessao);
 insert into negocios_codigos(projeto,negocio,sessao,data)
   select p_projeto,v_id,j->>'codigo',(j->>'data')::date from jsonb_array_elements(coalesce(p_negocio->'codigos','[]'::jsonb)) j
 on conflict(projeto,negocio,sessao) do update set data=excluded.data;
 -- cópia da origem: renovada a cada gravação e, de novo, pela faxina logo antes de a visita expirar (a leitura usa a
 -- visita enquanto ela existe; a cópia só vale depois, e então é a versão final da visita, não uma provisória)
 update negocios_codigos c set entrada=v.entrada,fonte=v.fonte,meio=v.meio,campanha=v.campanha from visitas_origem v
   where c.projeto=p_projeto and c.negocio=v_id and v.projeto=c.projeto and v.sessao=c.sessao;
 select jsonb_build_object('id',b.id,'estagio',b.estagio,'data',b.data,'receita',b.receita,'referencia',b.referencia,
   'motivo_perda',b.motivo_perda,'declarada_campanha',b.declarada_campanha,'declarada_canal',b.declarada_canal,
   'codigos',coalesce((select jsonb_agg(jsonb_build_object('codigo',c.sessao,'data',c.data) order by c.sessao) from negocios_codigos c where c.projeto=b.projeto and c.negocio=b.id),'[]'))
 into novo from negocios b where b.projeto=p_projeto and b.id=v_id;
 mudou := antigo is distinct from novo;
 if mudou then insert into negocios_historico(projeto,negocio,via,antes,depois) values(p_projeto,v_id,p_via,antigo,novo); end if;
 return jsonb_build_object('id',v_id,'negocio',novo,'mudou',mudou);
end $$;

-- Confirmação do dono: "o CRM mandou todos os negócios (ganhos, perdidos e abertos) de desde a ate". Sem ela, receita é
-- a observada e custo por negócio ganho, retorno e taxa de fechamento não aparecem como conclusão. p_desde null apaga.
-- Não começa antes do prazo de guarda: o que a faxina já apagou não pode estar completo.
create or replace function public.negocios_completo_salvar(p_projeto text,p_desde date,p_ate date) returns jsonb
language plpgsql security definer set search_path=public, pg_temp as $$
declare v_prazo int; v_hoje date:=(now() at time zone fuso())::date;
begin
 select guardar_atribuicao_dias into v_prazo from projetos where id=p_projeto for share;
 if not found then raise exception 'projeto nao encontrado'; end if;
 if v_prazo is null then raise exception 'atribuicao desligada'; end if;
 if p_desde is null then p_ate := null;
 elsif p_ate is null or p_desde>p_ate or p_ate>v_hoje or p_desde<v_hoje-v_prazo then raise exception 'periodo invalido'; end if;
 insert into negocios_estado(projeto,completo_desde,completo_ate) values(p_projeto,p_desde,p_ate)
 on conflict(projeto) do update set completo_desde=excluded.completo_desde,completo_ate=excluded.completo_ate;
 return jsonb_build_object('desde',p_desde,'ate',p_ate);
end $$;

-- A leitura permanece num único snapshot; legado de 3 argumentos continua disponível.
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
   'conversoes',(jsonb_typeof(p.atribuicao->'conversoes')='array' and jsonb_array_length(p.atribuicao->'conversoes')>0));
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
   left join lateral (select c.id from campanhas c where c.projeto=p_projeto and lower(c.utm_campaign)=lower(e.campanha) order by c.id limit 1) k on true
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
   join campanhas k on k.projeto=p_projeto and lower(k.utm_campaign)=lower(s.campanha)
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

-- Os 200 negócios mais recentes, com os códigos (painel: Configurações → Negócios do CRM).
create or replace function public.negocios_lista(p_projeto text) returns jsonb language sql stable security definer set search_path=public, pg_temp as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.atualizado_em desc),'[]') from (
  select n.id,n.estagio,n.data,n.receita,n.referencia,n.motivo_perda,n.declarada_campanha,n.declarada_canal,n.atualizado_em,
   coalesce((select jsonb_agg(jsonb_build_object('codigo',c.sessao,'data',c.data) order by c.data) from negocios_codigos c
     where c.projeto=n.projeto and c.negocio=n.id),'[]') codigos
  from negocios n where n.projeto=p_projeto order by n.atualizado_em desc limit 200) x
$$;

-- Função porteiro atualizada: a faxina apaga negócios e histórico pelo prazo da atribuição, encurta a confirmação de base
-- completa ao que sobrou e, antes de a visita expirar, renova a cópia da origem nos códigos. Primeiro trava, em ordem de
-- id, todos os projetos (um que ligue a atribuição no meio também fica de fora até o fim): a coleta e a gravação de negócio (for share) esperam, então a view marcada não
-- muda a visita entre a cópia e a exclusão. Ordem das travas igual à de negocio_salvar (projeto, negócio, códigos); isso
-- reduz o risco de deadlock, não prova que não existe (o Postgres derruba um dos dois se houver).
create or replace function public.porteiro(p_projeto text,p_ip text,p_ua text,p_eventos int,p_max_visitante int,p_max_ip int)
returns table(visitante text,liberado boolean) language plpgsql security definer set search_path=public, pg_temp as $$
declare v_hoje date:=(now() at time zone fuso())::date; v_min timestamptz:=date_trunc('minute',now()); v_sal bytea; v_vis text; v_nv int; v_ni int; v_novo int;
begin
 select sal into v_sal from sais where dia=v_hoje;
 if v_sal is null then insert into sais values(v_hoje,uuid_send(gen_random_uuid())||uuid_send(gen_random_uuid())) on conflict(dia) do nothing;
  get diagnostics v_novo=row_count; select sal into v_sal from sais where dia=v_hoje;
  if v_novo=1 then
   delete from sais where dia<v_hoje;
   perform 1 from projetos order by id for no key update;
   update projetos set eventos_desde=greatest(eventos_desde,now()-make_interval(days=>guardar_dias)), atribuicao_desde=greatest(atribuicao_desde,now()-make_interval(days=>guardar_atribuicao_dias))
    where eventos_desde<now()-make_interval(days=>guardar_dias) or atribuicao_desde<now()-make_interval(days=>guardar_atribuicao_dias);
   delete from eventos e using projetos p where e.projeto=p.id and e.criado<now()-make_interval(days=>p.guardar_dias);
   -- ganho e perdido pela data de fechamento; o aberto pela última vez que o CRM o mandou (previsão vencida não apaga
   -- negócio vivo, e previsão distante não segura negócio abandonado)
   delete from negocios n using projetos p where n.projeto=p.id and (p.guardar_atribuicao_dias is null
     or case when n.estagio in ('fechado','perdido') then n.data else (n.atualizado_em at time zone fuso())::date end<v_hoje-p.guardar_atribuicao_dias);
   -- o que a faxina apagou não está mais completo: a confirmação começa, no mínimo, no limite do prazo (e não volta)
   update negocios_estado e set completo_desde=greatest(e.completo_desde,v_hoje-p.guardar_atribuicao_dias) from projetos p
    where p.id=e.projeto and e.completo_desde<v_hoje-p.guardar_atribuicao_dias and e.completo_ate>=v_hoje-p.guardar_atribuicao_dias;
   update negocios_estado e set completo_desde=null,completo_ate=null from projetos p
    where p.id=e.projeto and e.completo_ate<v_hoje-p.guardar_atribuicao_dias;
   delete from negocios_historico h using projetos p where h.projeto=p.id and h.quando<now()-make_interval(days=>p.guardar_atribuicao_dias);
   update negocios_codigos c set entrada=v.entrada,fonte=v.fonte,meio=v.meio,campanha=v.campanha from visitas_origem v, projetos p
    where v.projeto=c.projeto and v.sessao=c.sessao and p.id=v.projeto and v.entrada<now()-make_interval(days=>p.guardar_atribuicao_dias);
   delete from visitas_origem v using projetos p where v.projeto=p.id and (p.guardar_atribuicao_dias is null or v.entrada<now()-make_interval(days=>p.guardar_atribuicao_dias));
   delete from visitas_metas m using projetos p where m.projeto=p.id and (p.guardar_atribuicao_dias is null or m.primeiro<now()-make_interval(days=>p.guardar_atribuicao_dias)
    or m.primeiro<now()-interval '1 day' and not exists(select 1 from visitas_origem v where v.projeto=m.projeto and v.sessao=m.sessao));
  end if;
 end if;
 v_vis:=left(encode(sha256(v_sal||convert_to(p_projeto||'|'||coalesce(p_ip,'')||'|'||coalesce(p_ua,''),'UTF8')),'hex'),16);
 insert into limites as l values('v'||v_vis,v_min,p_eventos) on conflict(chave,minuto) do update set n=l.n+excluded.n returning l.n into v_nv;
 insert into limites as l values('i'||left(encode(sha256(v_sal||convert_to(coalesce(p_ip,''),'UTF8')),'hex'),16),v_min,p_eventos) on conflict(chave,minuto) do update set n=l.n+excluded.n returning l.n into v_ni;
 delete from limites where minuto<v_min-interval '1 minute'; return query select v_vis,v_nv<=p_max_visitante and v_ni<=p_max_ip;
end $$;

revoke execute on function public.negocio_salvar(text,jsonb,text,boolean,jsonb,text), public.negocios_completo_salvar(text,date,date),
 public.investimento_lancar_em(text,text,bigint,date,date,numeric,text,bigint,text,text), public.negocios_lista(text),
 public.campanhas_tabela(text,date,date,text,text), public.porteiro(text,text,text,int,int,int), public.moeda_travada(), public.receita_travada(),
 public.investimento_trava_projeto(), public.negocios_desligar() from public,anon,authenticated;
