// Regras sem dependências: o que cada tipo de evento pode trazer, quem é robô
// e de onde veio a visita. Ficam aqui para poderem ser testadas fora do Supabase.

export type Campo = 'n' | 's' | 'mapa' | 'lista' | 'props';
export const TIPOS: Record<string, Record<string, Campo>> = {
  view: { titulo: 's', ref: 's', utm: 'props', clid: 's', disp: 's', nav: 's', so: 's', largura: 'n', rede: 's', fuso: 's', idioma: 's', entrada: 'n' },
  tempo: { ativo_s: 'n', rolagem: 'n', secoes: 'mapa', lcp: 'n', cls: 'n', inp: 'n', ttfb: 'n', carga: 'n' },
  // x = % da largura da página, y = px do topo, h = altura da página (mapa de calor)
  clique: { alvo: 's', tag: 's', destino: 's', x: 'n', y: 'n', h: 'n' },
  // campo de formulário: só o NOME do campo e o tipo do erro de validação, nunca o que foi digitado
  campo: { campo: 's', form: 's', acao: 's', erro: 's' },
  erro: { msg: 's', fonte: 's' },
  etapa: { nome: 's', ordem: 'n', seg: 'n' },   // seg = segundos desde o início da visita, no relógio do navegador
  inventario: { alvos: 'lista' },
  evento: { nome: 's', props: 'props' },
  goal: { nome: 's', props: 'props' },
};

// Dígito verificador do código da visita (Luhn mod 36): pega a troca de um caractere e a inversão de dois vizinhos
// (menos "0z" ↔ "z0", limite do Luhn),
// os erros de quem copia o código à mão (do WhatsApp para o CRM). O telemetria.js faz a mesma conta.
export function digito(s: string): string {
  let n = 0;
  for (let i = s.length - 1, f = 2; i >= 0; i--, f = 3 - f) { const a = f * parseInt(s[i], 36); n += Math.floor(a / 36) + a % 36; }
  return ((36 - n % 36) % 36).toString(36);
}
// Código da visita vindo do CRM: "abc123…-x" (com dígito) ou "abc123…" (código antigo, sem dígito).
// Devolve o código sem o dígito, "" se o formato é inválido e null se o dígito não confere (erro de cópia).
export function lerVisita(v: unknown): string | null {
  const m = typeof v === 'string' ? /^([a-z0-9]{8,40})(?:-([a-z0-9]))?$/.exec(v.trim().toLowerCase()) : null;
  if (!m) return '';
  return m[2] === undefined || digito(m[1]) === m[2] ? m[1] : null;
}

// Só chaves próprias: "constructor" ou "__proto__" não podem virar tipo, fonte ou meio.
export const de = <T>(mapa: Record<string, T>, k: string): T | undefined => (Object.hasOwn(mapa, k) ? mapa[k] : undefined);

// Todo texto gravado passa por aqui: corta o tamanho e mascara o que pode identificar alguém e
// escapa numa mensagem de erro, endereço ou propriedade: e-mail, UUID (/pedido/<id>), código longo
// (/redefinir-senha/<token>, JWT) e número longo (CPF, telefone, cartão).
export const texto = (v: unknown, max = 200) => String(v)
  .replace(/[^\s@/?#&=]+@[^\s@/?#&=]+\.[a-z]{2,}/gi, '[email]')
  .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]')
  .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token]')   // JWT
  .replace(/[A-Za-z0-9_-]{24,}/g, (m) => (/\d/.test(m) && /[a-z]/i.test(m) ? '[token]' : m))
  .replace(/\d[\d .()-]{7,}\d/g, '[numero]')
  .slice(0, max);
const numero = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(v, 1e7)) : undefined);

// props: até 10 campos curtos (texto, número ou sim/não). Nada aninhado.
function props(v: object) {
  return Object.fromEntries(Object.entries(v).slice(0, 10).flatMap(([c, x]): [string, string | number | boolean][] => {
    if (typeof x === 'string') return [[texto(c, 40), texto(x, 100)]];
    if (typeof x === 'boolean') return [[texto(c, 40), x]];
    if (typeof x === 'number' && Number.isFinite(x)) return [[texto(c, 40), Math.max(-1e9, Math.min(x, 1e9))]];
    return [];
  }));
}

export function limpar(spec: Record<string, Campo>, d: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, tipo] of Object.entries(spec)) {
    const v = d?.[k];
    if (v == null) continue;
    const objeto = typeof v === 'object' && !Array.isArray(v);
    if (tipo === 's') out[k] = texto(v);
    else if (tipo === 'n') { const n = numero(v); if (n !== undefined) out[k] = n; }
    else if (tipo === 'props' && objeto) out[k] = props(v as object);
    else if (tipo === 'mapa' && objeto) {
      out[k] = Object.fromEntries(Object.entries(v as object).slice(0, 40)
        .map(([s, n]) => [texto(s, 60), numero(n)]).filter(([, n]) => n !== undefined));
    } else if (tipo === 'lista' && Array.isArray(v)) out[k] = v.slice(0, 150).map((s) => texto(s, 80));
  }
  return out;
}

// Robôs, pré-visualizações de link e ferramentas automáticas. O script já filtra no navegador;
// aqui pega quem chama a função direto.
// Cuidado com "bot" solto: existe celular da marca Cubot. Robô de verdade traz "bot/", "bot-"
// ou um endereço http no identificador; navegador de gente nunca traz.
export const ROBO = /bot\/|bot-|\bbot\b|telegrambot|https?:\/\/|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|whatsapp\/|python|curl\/|wget|go-http|java\/|axios|node-fetch|okhttp|scrapy|phantom|selenium|puppeteer|playwright/i;
export const eRobo = (ua: string) => !ua || ROBO.test(ua);

// ---- de onde veio a visita ----
// Ordem: utm_source > identificador de clique (fbclid, gclid…) > site anterior > navegador de app > direto.
type Origem = { fonte: string; meio: string; campanha: string };

const APELIDOS: Record<string, string> = {
  ig: 'instagram', insta: 'instagram', fb: 'facebook', yt: 'youtube', tw: 'twitter', x: 'twitter',
  wpp: 'whatsapp', zap: 'whatsapp', whats: 'whatsapp', wa: 'whatsapp', li: 'linkedin', tt: 'tiktok',
  adwords: 'google', 'google ads': 'google', googleads: 'google',
};
const MEIOS: Record<string, string> = {
  cpc: 'pago', ppc: 'pago', paid: 'pago', pago: 'pago', ads: 'pago', paidsocial: 'pago', paid_social: 'pago', 'paid-social': 'pago',
  email: 'email', 'e-mail': 'email', newsletter: 'email', social: 'social', organic_social: 'social', referral: 'indicacao',
};
// identificador de clique -> [fonte, meio]
const CLIQUES: Record<string, [string, string]> = {
  gclid: ['google', 'pago'], gbraid: ['google', 'pago'], wbraid: ['google', 'pago'], srsltid: ['google', 'busca'],
  msclkid: ['bing', 'pago'], ttclid: ['tiktok', 'pago'], li_fat_id: ['linkedin', 'pago'], twclid: ['twitter', 'pago'],
  yclid: ['yandex', 'pago'], fbclid: ['facebook', 'social'], igshid: ['instagram', 'social'], igsh: ['instagram', 'social'],
  epik: ['pinterest', 'social'],
};
// site anterior (sem "www.") -> [fonte, meio]. A primeira regra que bate vale.
const SITES: [RegExp, string, string][] = [
  [/(^|\.)gemini\.google\.com$/, 'gemini', 'ia'],
  [/(^|\.)mail\.google\.com$|^com\.google\.android\.gm$/, 'gmail', 'email'],
  // domínio do país no fim (google.com, google.com.br, google.de); "google.exemplo.com" não conta
  [/(^|\.)google\.(com|[a-z]{2})(\.[a-z]{2})?$|^com\.google\.android\.googlequicksearchbox$/, 'google', 'busca'],
  [/(^|\.)bing\.com$/, 'bing', 'busca'],
  [/(^|\.)duckduckgo\.com$/, 'duckduckgo', 'busca'],
  [/(^|\.)yahoo\.(com|[a-z]{2})(\.[a-z]{2})?$/, 'yahoo', 'busca'],
  [/(^|\.)ecosia\.org$/, 'ecosia', 'busca'],
  [/^search\.brave\.com$/, 'brave', 'busca'],
  [/(^|\.)yandex\.(com|ru)$/, 'yandex', 'busca'],
  [/(^|\.)instagram\.com$/, 'instagram', 'social'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, 'facebook', 'social'],
  [/(^|\.)(t\.co|x\.com|twitter\.com)$/, 'twitter', 'social'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin', 'social'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube', 'social'],
  [/(^|\.)tiktok\.com$/, 'tiktok', 'social'],
  [/(^|\.)pinterest\.(com|[a-z]{2})(\.[a-z]{2})?$/, 'pinterest', 'social'],
  [/(^|\.)reddit\.com$/, 'reddit', 'social'],
  [/(^|\.)threads\.(net|com)$/, 'threads', 'social'],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, 'whatsapp', 'social'],
  [/(^|\.)(t\.me|telegram\.org)$/, 'telegram', 'social'],
  [/(^|\.)linktr\.ee$/, 'linktree', 'social'],
  [/(^|\.)(chatgpt\.com|openai\.com)$/, 'chatgpt', 'ia'],
  [/(^|\.)perplexity\.ai$/, 'perplexity', 'ia'],
  [/(^|\.)claude\.ai$/, 'claude', 'ia'],
  [/(^|\.)copilot\.microsoft\.com$/, 'copilot', 'ia'],
  [/(^|\.)(outlook\.live\.com|outlook\.office\.com|outlook\.office365\.com)$/, 'outlook', 'email'],
];
// Navegador embutido em app: quem toca num link dentro do Instagram/Facebook/TikTok
// abre o site num navegador do próprio app, que quase nunca informa o site anterior.
const APPS: [RegExp, string][] = [
  [/Instagram/, 'instagram'], [/FBAN|FBAV|FB_IAB|FBIOS/, 'facebook'], [/musical_ly|BytedanceWebview|TikTok/i, 'tiktok'],
  [/LinkedInApp/, 'linkedin'], [/Snapchat/, 'snapchat'], [/Pinterest/, 'pinterest'], [/\bLine\//, 'line'], [/\bGSA\//, 'google'],
];
const MEIO_DA_FONTE: Record<string, string> = Object.fromEntries([
  ...SITES.map(([, f, m]) => [f, m]), ...APPS.map(([, f]) => [f, 'social']), ['google', 'busca'],
]);

const minusculo = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase().slice(0, 100) : '');

export function origemDaVisita(d: Record<string, unknown>, ua: string): Origem {
  const utm = (d.utm && typeof d.utm === 'object' ? d.utm : {}) as Record<string, unknown>;
  const campanha = minusculo(utm.campaign);
  const app = APPS.find(([re]) => re.test(ua))?.[1];

  const fonteUtm = minusculo(utm.source);
  if (fonteUtm) {
    const fonte = de(APELIDOS, fonteUtm) ?? fonteUtm;
    const meio = minusculo(utm.medium);
    return { fonte, meio: de(MEIOS, meio) ?? (meio || de(MEIO_DA_FONTE, fonte) || 'outro'), campanha };
  }
  const clique = de(CLIQUES, minusculo(d.clid));
  if (clique) return { fonte: clique[0] === 'facebook' && app === 'instagram' ? 'instagram' : clique[0], meio: clique[1], campanha };

  const ref = minusculo(d.ref).replace(/^www\./, '');
  if (ref && ref !== 'direto') {
    const site = SITES.find(([re]) => re.test(ref));
    return site ? { fonte: site[1], meio: site[2], campanha } : { fonte: ref, meio: 'indicacao', campanha };
  }
  if (app) return { fonte: app, meio: 'social', campanha };
  return { fonte: 'direto', meio: 'direto', campanha };
}

// utm_campaign de uma campanha cadastrada: normalizada como a coleta grava a da visita (minusculo) e recusada (null)
// se a máscara de texto() a mudaria (data longa, telefone, código): a visita chegaria mascarada e nunca casaria.
export function lerUtmCampanha(v: unknown): string | null {
  const u = minusculo(v);
  return /^[a-z0-9][a-z0-9 _.-]{0,99}$/.test(u) && texto(u, 100) === u ? u : null;
}

// ---- configurações de cada projeto (aba Configurações do painel; coluna projetos.config) ----
// O servidor obedece sempre; o script do site também lê e nem coleta o que estiver desligado.
export type Config = {
  tempo: boolean; cliques: boolean; erros: boolean; velocidade: boolean; metas: boolean;
  visitante_dia: boolean; identificar: 'off' | 'id' | 'impressao';
  // Privacidade máxima: sem fuso, sem qualidade da rede e só a língua do navegador (pt, não pt-BR); nunca reconhece quem volta.
  estrito: boolean;
};
export const CONFIG_PADRAO: Config = {
  tempo: true, cliques: true, erros: true, velocidade: true, metas: true, visitante_dia: true, identificar: 'off', estrito: false,
};
// Junta o que veio (banco ou painel) com o padrão, aceitando só chaves e valores conhecidos.
export function lerConfig(bruto: unknown): Config {
  const c = { ...CONFIG_PADRAO };
  const b = (bruto && typeof bruto === 'object' && !Array.isArray(bruto) ? bruto : {}) as Record<string, unknown>;
  for (const k of ['tempo', 'cliques', 'erros', 'velocidade', 'metas', 'visitante_dia', 'estrito'] as const) {
    if (typeof b[k] === 'boolean') c[k] = b[k] as boolean;
  }
  if (b.identificar === 'off' || b.identificar === 'id' || b.identificar === 'impressao') c.identificar = b.identificar;
  if (c.estrito) c.identificar = 'off';
  return c;
}

export type Atribuicao = {
  conversoes: string[]; receita: { tipo: 'bruta' | 'liquida' | 'comissao'; unidade: 'venda' | 'contrato' | 'mensalidade' | 'ticket' | 'outro'; base: string };
  estagios: string[]; motivos_perda: string[]; maturacao_percentil: 80 | 90;
};
export function validarAtribuicao(bruto: unknown): { atribuicao: Atribuicao | null; erro?: string } {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return { atribuicao: null, erro: 'envie um objeto de atribuição' };
  const b = bruto as Record<string, unknown>, r = b.receita as Record<string, unknown>;
  const lista = (v: unknown, max: number) => Array.isArray(v) && v.length <= max && v.every((x) => typeof x === 'string' && x.trim() && x.length <= 80)
    ? [...new Set((v as string[]).map((x) => texto(x.trim(), 80)))] : null;
  const conversoes = lista(b.conversoes, 50), estagios = lista(b.estagios, 20), motivos = lista(b.motivos_perda, 12);
  if (!conversoes) return { atribuicao: null, erro: 'conversoes deve ser uma lista de até 50 nomes curtos' };
  // a meta casa pelo nome exato que a coleta grava (texto(), sem aparar): o nome que ela mudaria nunca casaria
  if ((b.conversoes as string[]).some((x) => x !== x.trim() || texto(x) !== x)) return { atribuicao: null, erro: 'conversoes: use o nome da meta como o site envia, sem espaço nas pontas e sem números longos ou e-mails (a coleta os mascara)' };
  if (!estagios || !estagios.includes('fechado') || !estagios.includes('perdido')) return { atribuicao: null, erro: 'estagios deve ter até 20 nomes e incluir fechado e perdido' };
  if (!motivos) return { atribuicao: null, erro: 'motivos_perda deve ter até 12 nomes curtos' };
  if (!r || typeof r !== 'object') return { atribuicao: null, erro: 'receita deve informar tipo, unidade e base' };
  if (typeof r.tipo !== 'string' || !['bruta', 'liquida', 'comissao'].includes(r.tipo)) return { atribuicao: null, erro: 'tipo da receita deve ser bruta, liquida ou comissao' };
  if (typeof r.unidade !== 'string' || !['venda', 'contrato', 'mensalidade', 'ticket', 'outro'].includes(r.unidade)) return { atribuicao: null, erro: 'unidade da receita invalida' };
  if (typeof r.base !== 'string' || !r.base.trim() || r.base.length > 100) return { atribuicao: null, erro: 'base da receita deve ter de 1 a 100 caracteres' };
  if (b.maturacao_percentil !== undefined && b.maturacao_percentil !== 80 && b.maturacao_percentil !== 90) return { atribuicao: null, erro: 'maturacao_percentil deve ser 80 ou 90' };
  return { atribuicao: { conversoes, receita: { tipo: r.tipo as Atribuicao['receita']['tipo'], unidade: r.unidade as Atribuicao['receita']['unidade'], base: texto(r.base.trim(), 100) }, estagios, motivos_perda: motivos, maturacao_percentil: b.maturacao_percentil === 90 ? 90 : 80 } };
}
export const lerAtribuicao = (bruto: unknown): Atribuicao | null => validarAtribuicao(bruto).atribuicao;
const CAMPOS_TEMPO = ['ativo_s', 'rolagem', 'secoes'], CAMPOS_VELOCIDADE = ['lcp', 'cls', 'inp', 'ttfb', 'carga'];
// Devolve os dados que podem ser gravados, ou null se o evento inteiro está desligado.
export function permitidoPelaConfig(c: Config, tipo: string, dados: Record<string, unknown>) {
  if ((tipo === 'clique' || tipo === 'inventario' || tipo === 'campo') && !c.cliques) return null;
  if (tipo === 'erro' && !c.erros) return null;
  if ((tipo === 'goal' || tipo === 'etapa' || tipo === 'evento') && !c.metas) return null;
  if (tipo === 'tempo') {
    if (!c.tempo && !c.velocidade) return null;
    const fora = [...(c.tempo ? [] : CAMPOS_TEMPO), ...(c.velocidade ? [] : CAMPOS_VELOCIDADE)];
    return Object.fromEntries(Object.entries(dados).filter(([k]) => !fora.includes(k)));
  }
  if (tipo === 'view' && c.estrito) {
    const { fuso: _f, rede: _r, ...resto } = dados;
    if (typeof resto.idioma === 'string') resto.idioma = resto.idioma.slice(0, 2).toLowerCase();
    return resto;
  }
  return dados;
}

// Domínios permitidos editados no painel: https://site.com, http://localhost:* (qualquer porta)…
export const ORIGEM_VALIDA = /^https?:\/\/[a-z0-9.-]+(:(\d{1,5}|\*))?$/;

// ---- alertas por webhook (migração 20261209000000_alertas.sql escolhe o que avisar) ----
// Um POST com JSON: "text" (Slack, Google Chat, Mattermost), "content" (Discord) e "alertas" com os números,
// para n8n, Make ou Zapier montarem a mensagem do jeito que quiserem.
export type Alerta = {
  regra: 'conversao' | 'lcp' | 'erro'; chave: string; dias: number; n: number;
  de?: number | null; para?: number | null; n_anterior?: number; caminho?: string; mensagem?: string; fonte?: string | null;
};
// Contra SSRF: nunca a própria máquina nem o endereço de metadados da nuvem (credenciais da VPS).
// Rede interna continua valendo de propósito (n8n no mesmo docker: http://n8n:5678/...).
// ponytail: olha o endereço escrito, não o DNS; nome que resolve para 127.0.0.1 passa. Só quem tem a chave salva o webhook.
const INTERNO = /^(localhost|.+\.localhost|metadata\.google\.internal|0\.0\.0\.0|127(\.\d+){3}|169\.254(\.\d+){2}|\[(::1?|::ffff:.*|fe80:.*|fd00:ec2::254)\])\.?$/;
export const urlValida = (u: string) => {
  try { const x = new URL(u); return u.length <= 500 && /^https?:$/.test(x.protocol) && !INTERNO.test(x.hostname); } catch { return false; }
};
const ABA_ALERTA = { conversao: 'conversao', lcp: 'qualidade', erro: 'qualidade' };
// Mensagem e página do erro vêm do navegador de quem visita (qualquer um pode inventar): no texto, sem menção
// (@everyone, <!channel>), sem link disfarçado ([texto](endereço), <endereço|texto>) e sem bloco de código.
const solto = (s: unknown) => String(s ?? '').replace(/[<>&@[\]`]/g, ' ').replace(/\s+/g, ' ').trim();
const virgula = (n: number, casas: number) => n.toFixed(casas).replace('.', ',');
export function mensagemAlertas(projeto: string, alertas: Alerta[], painel?: string | null) {
  const frase = (a: Alerta) => a.regra === 'conversao'
    ? `Conversão caiu de ${virgula(a.de!, 1)}% para ${virgula(a.para!, 1)}% (últimos ${a.dias} dias: ${a.n} visitas; ${a.dias} dias antes: ${a.n_anterior}).`
    : a.regra === 'lcp'
    ? `Página lenta: ${solto(a.caminho)} carrega em ${virgula(a.para! / 1000, 1)} s (LCP p75, bom até 2,5 s)` +
      `${a.de != null ? `; antes, ${virgula(a.de / 1000, 1)} s` : ''}. ${a.n} medições em ${a.dias} dias.`
    : `Erro novo de JavaScript em ${solto(a.caminho)}: "${solto(a.mensagem)}"${a.fonte ? ` (${solto(a.fonte)})` : ''}, em ${a.n} visitas.`;
  const link = (a: Alerta) => {
    if (!painel || !urlValida(painel)) return null;
    const u = new URL(painel);
    u.searchParams.set('projeto', projeto);
    u.hash = ABA_ALERTA[a.regra];
    return u.href;
  };
  const itens = alertas.map((a) => ({ ...a, texto: frase(a), link: link(a) }));
  const text = [`Telemetria · ${solto(projeto)}`, ...itens.map((a) => `• ${a.texto}${a.link ? ' ' + a.link : ''}`)].join('\n').slice(0, 1900);
  return { text, content: text, allowed_mentions: { parse: [] }, projeto, alertas: itens };
}
export async function enviarAlertas(webhook: string, corpo: unknown) {
  if (!urlValida(webhook)) return false;   // vale também para o que já estava salvo antes desta regra
  const r = await fetch(webhook, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(10_000),
    redirect: 'error',   // um endereço público não pode redirecionar o envio para dentro da rede
  });
  await r.body?.cancel();
  return r.ok;
}
