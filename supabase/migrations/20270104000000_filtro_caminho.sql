-- Ao escolher a entrada, verifica todas as aberturas da sessão na mesma janela.
-- O caminho pode ser o de uma página interna. Fonte e aparelho vêm da entrada.
create or replace function public.eventos_filtrados(
  p_projeto text, p_desde timestamptz, p_ate timestamptz, p_caminho text, p_fonte text, p_disp text)
returns setof public.eventos language sql stable set search_path = public as $$
  with base as (
    select * from eventos where projeto = p_projeto and criado >= p_desde and criado < p_ate
  ),
  entradas as (
    select distinct on (sessao) sessao, dados,
      bool_or(caminho = p_caminho) over (
        partition by sessao
        order by coalesce(dados->>'entrada' = '1', false) desc, criado, id
        rows between unbounded preceding and unbounded following
      ) viu_caminho
    from base where tipo = 'view'
    order by sessao, coalesce(dados->>'entrada' = '1', false) desc, criado, id
  ),
  aceitas as (
    select sessao from entradas
    where (p_fonte is null or fonte_de(dados) = p_fonte)
      and (p_disp is null or dados->>'disp' = p_disp)
      and (p_caminho is null or viu_caminho)
  )
  select * from base b
  where p_fonte is null and p_disp is null and p_caminho is null or b.sessao in (select sessao from aceitas)
$$;

revoke execute on function public.eventos_filtrados(text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
