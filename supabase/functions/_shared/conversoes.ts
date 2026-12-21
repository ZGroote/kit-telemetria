// Conversões repassadas à Meta (Conversions API) e ao Google Ads (Data Manager API). RM-02.
// Opcional e desligado por padrão: precisa de config.conversoes ligado no painel E das chaves nos segredos.
// E-mail e telefone viram hash SHA-256 (no navegador ou aqui) e seguem para a plataforma na mesma chamada: nem eles
// nem o hash ficam no banco, nos logs ou em fila. Fica só o recibo (conversoes_enviadas), que impede o segundo envio.
// Base legal (aviso e consentimento) é de quem instala: o site só passa o contato de quem aceitou (README, RM-02).
import { META_VERSAO, json, tokenGoogle } from './anuncios.ts';

type Env = (k: string) => string | undefined;
type Buscar = typeof fetch;
// deno-lint-ignore no-explicit-any
type Banco = any;
export type Ids = { em?: string; eg?: string; ph?: string; pg?: string };
export type Conversao = {
  chave: string; tipo: 'contato' | 'compra'; quando: number; valor?: number | null; moeda?: string; ids: Ids;
  site?: { url: string; ip: string; ua: string };   // conversão do site (Meta pede navegador e endereço); sem: do CRM
};
export type ContasConversao = {
  meta?: { pixel: string; token: string };
  google?: { cliente: string; contato: string | null; compra: string | null };
};

// META_CONVERSOES="projeto:PIXEL:TOKEN" (ou "projeto:PIXEL", com o token do META_ANUNCIOS do projeto);
// GOOGLE_CONVERSOES="projeto:CLIENTE:ACAO_CONTATO:ACAO_COMPRA" ("-" numa ação que não existe), com o login do Google
// dos anúncios (sem o token de desenvolvedor, que a Data Manager API não usa). Vários projetos separados por vírgula. Entrada malformada é ignorada (o painel mostra "não ligado").
export function contasConversao(projeto: string, env: Env): ContasConversao {
  const achar = (v: string | undefined) => (v ?? '').split(',').map((x) => x.trim()).find((x) => x.startsWith(projeto + ':'))?.slice(projeto.length + 1);
  const c: ContasConversao = {};
  const m = achar(env('META_CONVERSOES'))?.match(/^(\d{5,20})(?::(\S+))?$/);
  const tokenAnuncios = achar(env('META_ANUNCIOS'))?.match(/^act_\d+:(\S+)$/)?.[1];
  if (m && (m[2] || tokenAnuncios)) c.meta = { pixel: m[1], token: m[2] || tokenAnuncios! };
  const g = achar(env('GOOGLE_CONVERSOES'))?.match(/^([\d-]{6,14}):(\d+|-):(\d+|-)$/);
  if (g && (g[2] !== '-' || g[3] !== '-') &&
    ['GOOGLE_ADS_CLIENT_ID', 'GOOGLE_ADS_CLIENT_SECRET', 'GOOGLE_ADS_REFRESH_TOKEN'].every((k) => env(k))) {
    c.google = { cliente: g[1].replace(/-/g, ''), contato: g[2] === '-' ? null : g[2], compra: g[3] === '-' ? null : g[3] };
  }
  return c;
}

// Normalização pedida pelas plataformas. O telemetria.js faz a mesma conta (teste-sdk confere as duas).
// E-mail: sem espaço, minúsculo; no Google, Gmail sem os pontos nem o "+algo" antes do @. Telefone: só dígitos com o
// código do país, sem zero na frente; sem "+" e com 10 ou 11 dígitos, é do Brasil (55). Meta: os dígitos; Google: "+" e os dígitos.
// ponytail: país padrão fixo no Brasil; um site de outro país passa o telefone com "+".
export function normalizar(email: unknown, telefone: unknown) {
  const r: { em?: string; eg?: string; ph?: string; pg?: string } = {};
  const e = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
    r.em = e;
    const [u, d] = e.split('@');
    r.eg = d === 'gmail.com' || d === 'googlemail.com' ? u.replace(/\+.*|\./g, '') + '@' + d : e;
  }
  const t = typeof telefone === 'string' || typeof telefone === 'number' ? String(telefone).trim() : '';
  let n = t.replace(/\D/g, '');
  const doPais = !t.startsWith('+') && !n.startsWith('00');
  n = n.replace(/^0+/, '');
  if (doPais && (n.length === 10 || n.length === 11)) n = '55' + n;
  if (n.length >= 8 && n.length <= 15) { r.ph = n; r.pg = '+' + n; }
  return r;
}
const hex = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
  .map((b) => b.toString(16).padStart(2, '0')).join('');
export async function hashes(email: unknown, telefone: unknown): Promise<Ids> {
  const n = normalizar(email, telefone), r: Ids = {};
  for (const k of ['em', 'eg', 'ph', 'pg'] as const) if (n[k]) r[k] = await hex(n[k]!);
  return r;
}
// hashes que vieram do navegador: só as 4 chaves, só SHA-256 em hexadecimal (nada em claro passa por aqui)
export function idsValidos(v: unknown): Ids | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const r: Ids = {};
  for (const k of ['em', 'eg', 'ph', 'pg'] as const) {
    const x = (v as Record<string, unknown>)[k];
    if (typeof x === 'string' && /^[a-f0-9]{64}$/.test(x)) r[k] = x;
  }
  return Object.keys(r).length ? r : null;
}

// A Meta recusa o lote inteiro se um evento tiver mais de 7 dias. O Google liga a conversão a cliques de até 90 dias.
const PRAZO = { meta: 7 * 864e5, google: 90 * 864e5 };

export function eventoMeta(c: Conversao) {
  const user_data: Record<string, unknown> = {};
  if (c.ids.em) user_data.em = [c.ids.em];
  if (c.ids.ph) user_data.ph = [c.ids.ph];
  if (c.site) { user_data.client_ip_address = c.site.ip || undefined; user_data.client_user_agent = c.site.ua; }
  return {
    event_name: c.tipo === 'compra' ? 'Purchase' : 'Lead', event_time: Math.floor(c.quando / 1000), event_id: c.chave,
    action_source: c.site ? 'website' : 'system_generated', ...(c.site ? { event_source_url: c.site.url } : {}), user_data,
    ...(c.valor != null ? { custom_data: { value: c.valor, currency: c.moeda ?? 'BRL' } } : {}),
  };
}
export function eventoGoogle(c: Conversao) {
  const ids = [];
  if (c.ids.eg) ids.push({ emailAddress: c.ids.eg });
  if (c.ids.pg) ids.push({ phoneNumber: c.ids.pg });
  return {
    transactionId: c.chave, eventTimestamp: new Date(c.quando).toISOString(), eventSource: c.site ? 'WEB' : 'OTHER',
    userData: { userIdentifiers: ids },
    ...(c.valor != null ? { conversionValue: c.valor, currency: c.moeda ?? 'BRL' } : {}),
  };
}

// Envia o que ainda não foi (o recibo reservado antes impede o segundo envio, também com duas coletas ao mesmo tempo).
// Falha não volta a tentar sozinha (o contato não fica guardado); o CRM que reenviar o negócio tenta de novo. O recibo guarda o erro (sem o token) para o painel.
export async function repassar(db: Banco, projeto: string, lista: Conversao[], contas: ContasConversao, env: Env, buscar: Buscar = fetch) {
  const agora = Date.now();
  const reservar = async (plataforma: 'meta' | 'google', cs: Conversao[]) => {
    const novas: Conversao[] = [];
    for (const c of cs) {
      const { data, error } = await db.rpc('conversao_reservar', { p_projeto: projeto, p_chave: c.chave, p_plataforma: plataforma });
      if (error) throw error;
      if (data) novas.push(c);
    }
    return novas;
  };
  const anotar = async (plataforma: 'meta' | 'google', cs: Conversao[], erro: string | null, segredo = '') => {
    const msg = erro && (segredo ? erro.split(segredo).join('***') : erro).slice(0, 300);
    for (const c of cs) {
      const { error } = await db.rpc('conversao_resultado', { p_projeto: projeto, p_chave: c.chave, p_plataforma: plataforma, p_erro: msg });
      if (error) throw error;
    }
  };
  const comId = (cs: Conversao[], ok: (i: Ids) => unknown) => cs.filter((c) => ok(c.ids));
  if (contas.meta) {
    const { pixel, token } = contas.meta;
    const cs = await reservar('meta', comId(lista, (i) => i.em || i.ph).filter((c) => agora - c.quando < PRAZO.meta));
    if (cs.length) {
      try {
        await json(await buscar(`https://graph.facebook.com/${META_VERSAO}/${pixel}/events`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ data: cs.map(eventoMeta), access_token: token }),
        }), 'Meta');
        await anotar('meta', cs, null);
      } catch (e) { await anotar('meta', cs, (e as Error).message, token); }
    }
  }
  if (contas.google) {
    const { cliente, contato, compra } = contas.google;
    const conta = (accountId: string) => ({ accountType: 'GOOGLE_ADS', accountId });
    const login = env('GOOGLE_ADS_LOGIN_CUSTOMER_ID')?.replace(/-/g, '') || cliente;
    // Data Manager API: desde 15/06/2026 a do Google Ads não aceita conversão de quem ainda não enviava. Uma chamada
    // por ação de conversão; ela aceita ou recusa o lote inteiro. 200 é "recebido": o Google ainda confere depois.
    for (const [tipo, acao] of [['contato', contato], ['compra', compra]] as const) {
      if (!acao) continue;
      const cs = await reservar('google', comId(lista, (i) => i.eg || i.pg).filter((c) => c.tipo === tipo && agora - c.quando < PRAZO.google));
      if (!cs.length) continue;
      try {
        await json(await buscar('https://datamanager.googleapis.com/v1/events:ingest', {
          method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await tokenGoogle(env, buscar)}` },
          body: JSON.stringify({ destinations: [{ operatingAccount: conta(cliente), loginAccount: conta(login), productDestinationId: acao }],
            encoding: 'HEX', consent: { adUserData: 'CONSENT_GRANTED' }, events: cs.map(eventoGoogle) }),
        }), 'Google');
        await anotar('google', cs, null);
      } catch (e) { await anotar('google', cs, (e as Error).message, env('GOOGLE_ADS_REFRESH_TOKEN') ?? ''); }
    }
  }
}
