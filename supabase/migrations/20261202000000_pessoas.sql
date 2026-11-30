-- Opcional: reconhecer quem volta, para quem ligar "Reconhecer quem volta" nas configurações E tiver
-- o consentimento da pessoa (Telemetria.consentir()). Sem isso a coluna fica vazia e o
-- relatório devolve "pessoas": null.

alter table public.eventos add column pessoa text;   -- código aleatório ou impressão do aparelho
create index eventos_projeto_pessoa on public.eventos (projeto, pessoa) where pessoa is not null;

-- Pessoas reconhecidas no período e quantas voltaram (vieram em mais de um dia,
-- ou já tinham vindo antes do período).
create or replace function public.pessoas_periodo(
  p_projeto text, p_desde timestamptz, p_ate timestamptz,
  p_caminho text default null, p_fonte text default null, p_disp text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with e as (
    select sessao, pessoa, (criado at time zone fuso())::date dia
    from eventos_filtrados(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp) where pessoa is not null
  ),
  p as (select pessoa, count(distinct dia) dias from e group by pessoa),
  antes as (
    select distinct pessoa from eventos
    where projeto = p_projeto and criado < p_desde and pessoa in (select pessoa from p)
  )
  select case when exists (select 1 from p) then jsonb_build_object(
    'pessoas', (select count(*) from p),
    'voltaram', (select count(*) from p where dias > 1 or pessoa in (select pessoa from antes)),
    'visitas_reconhecidas', (select count(distinct sessao) from e)) end
$$;

create or replace function public.relatorio(
  p_projeto text, p_desde timestamptz, p_ate timestamptz default now(),
  p_caminho text default null, p_fonte text default null, p_disp text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select relatorio_periodo(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp)
      || jsonb_build_object(
           'anterior', relatorio_periodo(p_projeto, p_desde - (p_ate - p_desde), p_desde, p_caminho, p_fonte, p_disp)->'resumo',
           'pessoas', pessoas_periodo(p_projeto, p_desde, p_ate, p_caminho, p_fonte, p_disp))
$$;

revoke execute on function public.pessoas_periodo(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
revoke execute on function public.relatorio(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
