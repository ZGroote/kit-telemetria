-- Meta reenviada conta uma vez (auditoria de 20/12, D01). Duas cópias da mesma meta de R$ 200 somavam R$ 400, sem
-- como separar um reenvio de duas vendas. O script novo manda um código por meta (dados.eid); a cópia com o mesmo
-- código no mesmo projeto não é gravada. Meta sem código (script antigo, ou chamada da API) entra como antes.
-- ponytail: dois lotes com a mesma meta no mesmo instante podem passar os dois (sem trava); índice único se aparecer.
create index eventos_meta_eid on public.eventos (projeto, (dados->>'eid')) where tipo = 'goal' and dados ? 'eid';

create or replace function public.meta_repetida() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from eventos o where o.projeto = new.projeto and o.tipo = 'goal' and o.dados ? 'eid'
             and o.dados->>'eid' = new.dados->>'eid') then
    return null;
  end if;
  return new;
end $$;
revoke execute on function public.meta_repetida() from public, anon, authenticated;

create trigger eventos_meta_repetida before insert on public.eventos
  for each row when (new.tipo = 'goal' and new.dados ? 'eid') execute function public.meta_repetida();
