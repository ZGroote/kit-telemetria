// Recebe os lotes do telemetria.js e grava em "eventos".
// Pública (sem login): aceita só projetos cadastrados, das origens cadastradas,
// e só os campos conhecidos de cada tipo.
// ponytail: sem limite por IP; se aparecer lixo/spam, colocar um contador por minuto.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

type Campo = 'n' | 's' | 'b' | 'mapa' | 'lista';
const TIPOS: Record<string, Record<string, Campo>> = {
  view: { titulo: 's', ref: 's', utm: 's', disp: 's', nav: 's', so: 's', largura: 'n' },
  tempo: { ativo_s: 'n', rolagem: 'n', secoes: 'mapa', lcp: 'n', cls: 'n', ttfb: 'n', carga: 'n' },
  clique: { alvo: 's', tag: 's' },
  erro: { msg: 's', fonte: 's' },
  etapa: { nome: 's', ordem: 'n' },
  inventario: { alvos: 'lista' },
  evento: { nome: 's' },
};
const ID = /^[a-z0-9]{8,40}$/;
const texto = (v: unknown, max = 200) => String(v).slice(0, max);
const numero = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(v, 1e7)) : undefined);

export function limpar(spec: Record<string, Campo>, d: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, tipo] of Object.entries(spec)) {
    const v = d?.[k];
    if (v == null) continue;
    if (tipo === 's') out[k] = texto(v);
    else if (tipo === 'n') { const n = numero(v); if (n !== undefined) out[k] = n; }
    else if (tipo === 'b') out[k] = v === true;
    else if (tipo === 'mapa' && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = Object.fromEntries(Object.entries(v as object).slice(0, 40)
        .map(([s, n]) => [texto(s, 60), numero(n)]).filter(([, n]) => n !== undefined));
    } else if (tipo === 'lista' && Array.isArray(v)) out[k] = v.slice(0, 150).map((s) => texto(s, 80));
  }
  return out;
}

let cache = { t: 0, origens: new Map<string, string[]>() };
async function origensDo(projeto: string) {
  if (Date.now() - cache.t > 60_000) {
    const { data, error } = await db.from('projetos').select('id, origens');
    if (error) throw error;
    cache = { t: Date.now(), origens: new Map(data.map((p) => [p.id, p.origens])) };
  }
  return cache.origens.get(projeto);
}
const permitido = (lista: string[], origem: string) =>
  !lista.length || lista.some((p) => (p.endsWith('*') ? origem.startsWith(p.slice(0, -1)) : origem === p));

Deno.serve(async (req) => {
  const origem = req.headers.get('origin') ?? '';
  const cors = { 'Access-Control-Allow-Origin': origem || '*', 'Vary': 'Origin' };
  const resp = (status: number) => new Response(null, { status, headers: cors });
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type' } });
  }
  if (req.method !== 'POST') return resp(405);

  const corpo = await req.text();
  if (corpo.length > 64_000) return resp(413);
  let p: { projeto?: unknown; sessao?: unknown; eventos?: unknown };
  try { p = JSON.parse(corpo); } catch { return resp(400); }
  const { projeto, sessao, eventos } = p ?? {};
  if (typeof projeto !== 'string' || typeof sessao !== 'string' || !ID.test(sessao) || !Array.isArray(eventos) || eventos.length > 60) {
    return resp(400);
  }

  try {
    const lista = await origensDo(projeto);
    if (!lista) return resp(404);
    if (!permitido(lista, origem)) return resp(403);

    const linhas = eventos.flatMap((ev) => {
      const spec = TIPOS[ev?.tipo];
      if (!spec || typeof ev.caminho !== 'string') return [];
      return [{
        projeto, sessao,
        pv: typeof ev.pv === 'string' && ID.test(ev.pv) ? ev.pv : null,
        tipo: ev.tipo,
        caminho: texto(ev.caminho),
        dados: limpar(spec, ev.dados ?? {}),
      }];
    });
    if (linhas.length) {
      const { error } = await db.from('eventos').insert(linhas);
      if (error) throw error;
    }
    return resp(204);
  } catch (err) {
    console.error('coletar:', (err as Error).message);
    return resp(500);
  }
});
