// Devolve o relatório pronto. Exige o cabeçalho x-chave = segredo RELATORIO_CHAVE.
//   GET /relatorio                         -> lista de projetos com nº de sessões
//   GET /relatorio?projeto=meu-site&dias=30
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});
const SEGREDO = Deno.env.get('RELATORIO_CHAVE') ?? '';

function iguais(a: string, b: string) {
  if (!b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'x-chave',
    'Content-Type': 'application/json; charset=utf-8',
  };
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (!iguais(req.headers.get('x-chave') ?? '', SEGREDO)) {
    return new Response(JSON.stringify({ erro: 'chave inválida' }), { status: 401, headers });
  }

  const u = new URL(req.url);
  const dias = Math.min(Math.max(parseInt(u.searchParams.get('dias') ?? '30', 10) || 30, 1), 400);
  const desde = new Date(Date.now() - dias * 864e5).toISOString();
  const projeto = u.searchParams.get('projeto');

  const { data, error } = projeto
    ? await db.rpc('relatorio', { p_projeto: projeto, p_desde: desde })
    : await db.rpc('projetos_resumo', { p_desde: desde });
  if (error) {
    console.error('relatorio:', error.message);
    return new Response(JSON.stringify({ erro: 'falha ao consultar' }), { status: 500, headers });
  }
  return new Response(JSON.stringify(data), { headers });
});
