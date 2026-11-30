// Recebe os lotes do telemetria.js e grava em "eventos".
// Pública (sem login). Barreiras, nesta ordem: formato -> robô -> projeto/origem cadastrados
// -> limite de envios por minuto -> só os campos conhecidos de cada tipo.
// O IP nunca é gravado: entra só no código do visitante do dia, calculado no banco (função porteiro).
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import { TIPOS, de, eRobo, limpar, origemDaVisita, texto } from '../_shared/regras.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});
// Eventos por minuto. Visitante = mesmo IP + mesmo navegador; o limite por IP é folgado
// porque operadoras de celular põem muita gente atrás do mesmo IP.
const LIMITE_VISITANTE = Number(Deno.env.get('LIMITE_VISITANTE') ?? 200);
const LIMITE_IP = Number(Deno.env.get('LIMITE_IP') ?? 1000);

const ID = /^[a-z0-9]{8,40}$/;

let cache = { t: 0, origens: new Map<string, string[]>() };
async function origensDo(projeto: string) {
  if (Date.now() - cache.t > 60_000) {
    const { data, error } = await db.from('projetos').select('id, origens');
    if (error) throw error;
    cache = { t: Date.now(), origens: new Map(data.map((p) => [p.id, p.origens])) };
  }
  return cache.origens.get(projeto);
}
const aceita = (lista: string[], origem: string) =>
  !lista.length || lista.some((p) => (p.endsWith('*') ? origem.startsWith(p.slice(0, -1)) : origem === p));

Deno.serve(async (req) => {
  const origem = req.headers.get('origin') ?? '';
  const cors = { 'Access-Control-Allow-Origin': origem || '*', 'Vary': 'Origin' };
  const resp = (status: number) => new Response(null, { status, headers: cors });
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type' } });
  }
  if (req.method !== 'POST') return resp(405);

  if (Number(req.headers.get('content-length') ?? 0) > 64_000) return resp(413);   // antes de ler o corpo
  const corpo = await req.text();
  if (new TextEncoder().encode(corpo).length > 64_000) return resp(413);
  let p: { projeto?: unknown; sessao?: unknown; eventos?: unknown; pessoa?: unknown };
  try { p = JSON.parse(corpo); } catch { return resp(400); }
  const { projeto, sessao, eventos } = p ?? {};
  // código de quem consentiu ser reconhecido (opcional; data-identificar no script)
  const pessoa = typeof p?.pessoa === 'string' && ID.test(p.pessoa) ? p.pessoa : null;
  if (typeof projeto !== 'string' || typeof sessao !== 'string' || !ID.test(sessao) || !Array.isArray(eventos) || eventos.length > 60) {
    return resp(400);
  }
  const ua = req.headers.get('user-agent') ?? '';
  if (eRobo(ua)) return resp(204);   // robô: descarta sem avisar

  try {
    const lista = await origensDo(projeto);
    if (!lista) return resp(404);
    if (!aceita(lista, origem)) return resp(403);
    const validos = eventos.filter((ev) => typeof ev?.tipo === 'string' && de(TIPOS, ev.tipo) && typeof ev.caminho === 'string');
    if (!validos.length) return resp(204);

    // IP de quem chamou: o cf-connecting-ip é escrito pela Cloudflare na frente do Supabase
    // (o x-forwarded-for pode trazer um primeiro valor inventado pelo cliente).
    const ip = (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-real-ip') ??
      (req.headers.get('x-forwarded-for') ?? '').split(',')[0]).trim();
    const { data, error } = await db.rpc('porteiro', {
      p_projeto: projeto, p_ip: ip, p_ua: ua, p_eventos: validos.length,
      p_max_visitante: LIMITE_VISITANTE, p_max_ip: LIMITE_IP,
    });
    if (error) throw error;
    const { visitante, liberado } = data[0];
    if (!liberado) return resp(429);

    const linhas = validos.map((ev) => {
      const spec = de(TIPOS, ev.tipo)!;
      const bruto = { ...(ev.dados ?? {}) };
      if (typeof bruto.utm === 'string') bruto.utm = { source: bruto.utm };   // script da v1 ainda em cache
      const dados = limpar(spec, bruto);
      if (ev.tipo === 'view') Object.assign(dados, origemDaVisita(dados, ua));
      return {
        projeto, sessao, visitante, pessoa,
        pv: typeof ev.pv === 'string' && ID.test(ev.pv) ? ev.pv : null,
        tipo: ev.tipo,
        caminho: texto(ev.caminho),
        dados,
      };
    });
    const { error: erroInsert } = await db.from('eventos').insert(linhas);
    if (erroInsert) throw erroInsert;
    return resp(204);
  } catch (err) {
    console.error('coletar:', (err as Error).message);
    return resp(500);
  }
});
