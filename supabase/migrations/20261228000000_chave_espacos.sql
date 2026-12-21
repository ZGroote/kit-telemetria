-- Chave da campanha igual no TypeScript e no banco também com espaços especiais (auditoria de 20/12, D02). O \s do
-- JavaScript inclui o espaço que não quebra (U+00A0), o fino (U+202F) e outros; o [[:space:]] do banco, não: "a b"
-- com um deles virava "a-b" num lado e "a b" no outro, e a utm não achava a campanha. A lista abaixo é a do \s.
create or replace function public.campanha_chave(v text) returns text language sql immutable parallel safe as $$
  select nullif(btrim(regexp_replace(lower(translate(v,
    'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
    'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')),
    '[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff_-]+', '-', 'g'), '-'), '')
$$;
revoke execute on function public.campanha_chave(text) from public, anon, authenticated;
