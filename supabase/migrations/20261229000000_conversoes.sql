-- Conversões repassadas à Meta (Conversions API) e ao Google Ads (Data Manager API), RM-02.
-- Opcional e desligado por padrão (config.conversoes). E-mail e telefone chegam, viram hash e seguem para a
-- plataforma na mesma chamada: nem eles nem o hash são gravados. Aqui fica só o recibo de cada envio, para a mesma
-- conversão nunca ir duas vezes (reenvio do CRM, cópia da meta) e para o painel mostrar se a plataforma aceitou.
-- chave: 'meta:<eid da meta>' (site) ou 'negocio:<id>' (CRM). Sem dado pessoal.
create table public.conversoes_enviadas (
  projeto text not null references public.projetos(id) on delete cascade,
  chave text not null check (length(chave) between 1 and 200),
  plataforma text not null check (plataforma in ('meta', 'google')),
  em timestamptz not null default now(),
  erro text check (length(erro) <= 300),
  primary key (projeto, chave, plataforma)
);
alter table public.conversoes_enviadas enable row level security;

-- reserva antes de enviar: true = pode enviar (primeira vez, ou a plataforma recusou e o CRM mandou o contato de novo);
-- false = já foi. Recibo com mais de 100 dias sai: nenhuma plataforma recebe conversão tão antiga (conversoes.ts, PRAZO)
create or replace function public.conversao_reservar(p_projeto text, p_chave text, p_plataforma text)
returns boolean language sql security definer set search_path = public, pg_temp as $$
  delete from conversoes_enviadas where projeto = p_projeto and em < now() - interval '100 days';
  with r as (insert into conversoes_enviadas (projeto, chave, plataforma) values (p_projeto, p_chave, p_plataforma)
             on conflict (projeto, chave, plataforma) do update set em = now(), erro = null
               where conversoes_enviadas.erro is not null returning 1)
  select exists (select 1 from r)
$$;
-- resultado do envio (erro null = a plataforma aceitou). O kit não tenta de novo sozinho: o dado pessoal não fica para isso
create or replace function public.conversao_resultado(p_projeto text, p_chave text, p_plataforma text, p_erro text)
returns void language sql security definer set search_path = public, pg_temp as $$
  update conversoes_enviadas set erro = left(p_erro, 300), em = now()
  where projeto = p_projeto and chave = p_chave and plataforma = p_plataforma
$$;
-- para o painel: por plataforma, quantas foram nos últimos 30 dias, quantas a plataforma recusou e o último erro
create or replace function public.conversoes_estado(p_projeto text)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(plataforma, jsonb_build_object('enviadas', n, 'recusadas', r, 'ultimo_erro', e, 'ultimo_erro_em', ee)), '{}')
  from (select plataforma, count(*)::int n, (count(*) filter (where erro is not null))::int r,
               (array_agg(erro order by em desc) filter (where erro is not null))[1] e, max(em) filter (where erro is not null) ee
        from conversoes_enviadas where projeto = p_projeto and em > now() - interval '30 days' group by plataforma) x
$$;
revoke execute on function public.conversao_reservar(text, text, text), public.conversao_resultado(text, text, text, text),
  public.conversoes_estado(text) from public, anon, authenticated;
