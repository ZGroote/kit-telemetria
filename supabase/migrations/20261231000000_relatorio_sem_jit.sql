-- relatorio_periodo sem compilação JIT. No PostgreSQL 17 (Supabase e VPS), enable_nestloop = off (20261230) funciona
-- somando um custo fictício enorme a cada junção que não tem outro jeito; esse custo passa do limite do JIT, e o banco
-- podia compilar a consulta inteira a cada pedido, o que custa mais do que rodá-la. A saída é a mesma.
alter function public.relatorio_periodo(text, timestamptz, timestamptz, text, text, text) set jit = off;
