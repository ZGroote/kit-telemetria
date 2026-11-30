// Devolve o relatório pronto. Exige o cabeçalho x-chave = segredo RELATORIO_CHAVE.
//   GET /relatorio                                   -> lista de projetos com nº de visitas
//   GET /relatorio?projeto=meu-site&dias=30
//   GET /relatorio?projeto=meu-site&desde=<ISO>&ate=<ISO>        (período livre, até 400 dias)
//   filtros opcionais: &caminho=/precos  &fonte=instagram  &disp=celular
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});
const SEGREDO = Deno.env.get('RELATORIO_CHAVE') ?? '';
const DIA = 864e5;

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
  const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (!iguais(req.headers.get('x-chave') ?? '', SEGREDO)) return json({ erro: 'chave inválida' }, 401);

  const u = new URL(req.url);
  const q = (k: string) => u.searchParams.get(k) || null;
  const dias = Math.min(Math.max(parseInt(q('dias') ?? '30', 10) || 30, 1), 400);
  const ate = q('ate') ? new Date(q('ate')!) : new Date();
  const desde = q('desde') ? new Date(q('desde')!) : new Date(ate.getTime() - dias * DIA);
  if (isNaN(+desde) || isNaN(+ate) || desde >= ate || +ate - +desde > 400 * DIA) {
    return json({ erro: 'período inválido (desde/ate ISO, no máximo 400 dias)' }, 400);
  }
  const projeto = q('projeto');

  const { data, error } = projeto
    ? await db.rpc('relatorio', {
      p_projeto: projeto, p_desde: desde.toISOString(), p_ate: ate.toISOString(),
      p_caminho: q('caminho'), p_fonte: q('fonte'), p_disp: q('disp'),
    })
    : await db.rpc('projetos_resumo', { p_desde: desde.toISOString() });
  if (error) {
    console.error('relatorio:', error.message);
    return json({ erro: 'falha ao consultar' }, 500);
  }
  return json(data);
});
