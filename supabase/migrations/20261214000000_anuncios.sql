-- Investimento puxado do Meta Ads e do Google Ads (supabase/functions/_shared/anuncios.ts).
-- O estado guarda só quando foi a última tentativa e o resumo dela (quantos lançou, campanhas sem par, erro):
-- nenhum token, nenhum dado de pessoa.
create table public.anuncios_estado (
  projeto text primary key references public.projetos(id) on delete cascade,
  tentativa timestamptz,
  resultado jsonb not null default '{}'
);
alter table public.anuncios_estado enable row level security;

-- É a vez? Marca a tentativa e responde true no máximo 1 vez por intervalo, mesmo com várias coletas ao mesmo tempo.
create or replace function public.anuncios_vez(p_projeto text, p_intervalo interval)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into anuncios_estado(projeto, tentativa) values (p_projeto, now())
  on conflict (projeto) do update set tentativa = now()
    where anuncios_estado.tentativa is null or anuncios_estado.tentativa < now() - p_intervalo;
  return found;
end $$;
revoke execute on function public.anuncios_vez(text, interval) from public, anon, authenticated;

-- O que a importação precisa saber (moeda, campanhas com utm_campaign e lançamentos ativos que tocam a janela), numa
-- chamada só: o servidor da VPS e o Supabase falam com o banco do mesmo jeito.
create or replace function public.anuncios_dados(p_projeto text, p_desde date, p_ate date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'moeda', coalesce((select moeda from projetos where id = p_projeto), 'BRL'),
    'campanhas', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'utm_campaign', utm_campaign)) from campanhas where projeto = p_projeto), '[]'),
    'lancamentos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'campanha', campanha, 'inicio', inicio, 'fim', fim, 'valor', valor, 'lancado_por', lancado_por))
      from investimentos where projeto = p_projeto and substituido_por is null and inicio <= p_ate and fim >= p_desde), '[]'))
$$;
create or replace function public.anuncios_salvar(p_projeto text, p_resultado jsonb)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into anuncios_estado(projeto, tentativa, resultado) values (p_projeto, now(), p_resultado)
  on conflict (projeto) do update set tentativa = now(), resultado = excluded.resultado
$$;
revoke execute on function public.anuncios_dados(text, date, date), public.anuncios_salvar(text, jsonb) from public, anon, authenticated;
