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
  goal: { nome: 's', props: 'props', eid: 's' },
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

// Identidade da campanha (a mesma regra da migração 20261218000000_identidade_campanha.sql; teste-sql.mjs compara):
// chave = sem maiúscula, acento, espaço, "-" ou "_" de sobra ("Black Friday", "black_friday" e "black-friday" iguais).
const ACENTOS = 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ', SEM_ACENTO = 'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn';
export function chaveCampanha(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = [...v.trim()].map((ch) => { const i = ACENTOS.indexOf(ch); return i < 0 ? ch : SEM_ACENTO[i]; }).join('')
    .toLowerCase().replace(/[\s_-]+/g, '-').replace(/^-+|-+$/g, '');
  return s || null;
}
// Para qual campanha vai um valor (utm da visita ou nome da campanha no anúncio): a utm idêntica (sem diferença de
// maiúscula); senão a decisão salva para a chave; senão a única campanha com a mesma chave. Duas com a mesma chave e
// nenhuma decisão: ambígua, não vai para nenhuma (nunca depende da ordem da lista).
export type CampanhaIdentidade = { id: number; utm_campaign: string | null };
export function resolverCampanha(valor: unknown, campanhas: CampanhaIdentidade[], apelidos: { chave: string; campanha: number }[] = []):
  { campanha: number; candidatos?: undefined } | { campanha: null; candidatos: number[] } {
  const k = chaveCampanha(valor);
  if (k == null) return { campanha: null, candidatos: [] };
  const exata = campanhas.find((c) => c.utm_campaign != null && c.utm_campaign.toLowerCase() === String(valor).trim().toLowerCase());
  if (exata) return { campanha: Number(exata.id) };
  const decidida = apelidos.find((a) => a.chave === k);
  if (decidida) return { campanha: Number(decidida.campanha) };
  const mesma = campanhas.filter((c) => chaveCampanha(c.utm_campaign) === k).map((c) => Number(c.id)).sort((a, b) => a - b);
  return mesma.length === 1 ? { campanha: mesma[0] } : { campanha: null, candidatos: mesma };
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
  // RM-02: repassar à Meta e ao Google as conversões com contato (hash) que o site ou o CRM mandarem (conversoes.ts)
  conversoes: boolean;
};
export const CONFIG_PADRAO: Config = {
  tempo: true, cliques: true, erros: true, velocidade: true, metas: true, visitante_dia: true, identificar: 'off', estrito: false,
  conversoes: false,
};
// Junta o que veio (banco ou painel) com o padrão, aceitando só chaves e valores conhecidos.
export function lerConfig(bruto: unknown): Config {
  const c = { ...CONFIG_PADRAO };
  const b = (bruto && typeof bruto === 'object' && !Array.isArray(bruto) ? bruto : {}) as Record<string, unknown>;
  for (const k of ['tempo', 'cliques', 'erros', 'velocidade', 'metas', 'visitante_dia', 'estrito', 'conversoes'] as const) {
    if (typeof b[k] === 'boolean') c[k] = b[k] as boolean;
  }
  if (b.identificar === 'off' || b.identificar === 'id' || b.identificar === 'impressao') c.identificar = b.identificar;
  if (c.estrito) { c.identificar = 'off'; c.conversoes = false; }   // privacidade máxima: nada sai para terceiros
  return c;
}

// Fechado e perdido em outras línguas (o CRM em inglês diz "won"/"closed won" e "lost"): viram os dois estágios fixos.
const chaveTexto = (s: string) => s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s_-]+/g, ' ');
const ESTAGIO_FIXO: Record<string, 'fechado' | 'perdido'> = {
  // "closed" e "cerrado" sozinhos ficam de fora: em vários CRMs também querem dizer perdido
  fechado: 'fechado', ganho: 'fechado', ganha: 'fechado', vendido: 'fechado', won: 'fechado', 'closed won': 'fechado',
  closedwon: 'fechado', ganado: 'fechado', 'cerrado ganado': 'fechado',
  perdido: 'perdido', perdida: 'perdido', lost: 'perdido', 'closed lost': 'perdido', closedlost: 'perdido', 'cerrado perdido': 'perdido'
};
export const estagioFixo = (s: string) => ESTAGIO_FIXO[chaveTexto(s)] ?? null;
export type Atribuicao = {
  conversoes: string[]; receita: { tipo: 'bruta' | 'liquida' | 'comissao'; unidade: 'venda' | 'contrato' | 'mensalidade' | 'ticket' | 'outro'; base: string; moeda?: string };
  estagios: string[]; motivos_perda: string[]; maturacao_percentil: 80 | 90;
};
export function validarAtribuicao(bruto: unknown): { atribuicao: Atribuicao | null; erro?: string } {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return { atribuicao: null, erro: 'envie um objeto de atribuição' };
  const b = bruto as Record<string, unknown>, r = b.receita as Record<string, unknown>;
  const lista = (v: unknown, max: number) => Array.isArray(v) && v.length <= max && v.every((x) => typeof x === 'string' && x.trim() && x.length <= 80)
    ? [...new Set((v as string[]).map((x) => texto(x.trim(), 80)))] : null;
  const conversoes = lista(b.conversoes, 50), motivos = lista(b.motivos_perda, 12);
  const estagios = lista(b.estagios, 20) && [...new Set(lista(b.estagios, 20)!.map((x) => estagioFixo(x) ?? x))];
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
  if (r.moeda !== undefined && (typeof r.moeda !== 'string' || !/^[A-Z]{3}$/.test(r.moeda) || !Intl.supportedValuesOf('currency').includes(r.moeda)))
    return { atribuicao: null, erro: 'moeda da receita deve ser um código ISO 4217 que existe (BRL, USD, EUR…)' };
  // o banco guarda 2 casas: moeda sem centavos (JPY, CLP) ou com 3 (KWD) seria arredondada ou ganharia casas que não tem
  if (r.moeda !== undefined && new Intl.NumberFormat('en', { style: 'currency', currency: r.moeda as string }).resolvedOptions().maximumFractionDigits !== 2)
    return { atribuicao: null, erro: 'moeda da receita deve ter 2 casas decimais (BRL, USD, EUR…)' };
  return { atribuicao: { conversoes, receita: { tipo: r.tipo as Atribuicao['receita']['tipo'], unidade: r.unidade as Atribuicao['receita']['unidade'], base: texto(r.base.trim(), 100),
    ...(r.moeda ? { moeda: r.moeda as string } : {}) }, estagios, motivos_perda: motivos, maturacao_percentil: b.maturacao_percentil === 90 ? 90 : 80 } };
}
export const lerAtribuicao = (bruto: unknown): Atribuicao | null => validarAtribuicao(bruto).atribuicao;

export type PeriodoCampanhas = { desde: string; ate: string };
const dataSaoPaulo = (d: Date) => {
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const p = Object.fromEntries(partes.map((x) => [x.type, x.value] as const));
  return `${p.year}-${p.month}-${p.day}`;
};
const dataIso = (v: unknown): boolean => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(v) || !Number.isFinite(Date.parse(v))) return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v)!;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toISOString().slice(0, 10) === `${m[1]}-${m[2]}-${m[3]}`;
};
const diaAnterior = (s: string) => new Date(Date.parse(`${s}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);

// Datas de calendário no fuso do projeto. `ate` é exclusivo (como o intervalo do painel). Horários no meio do dia
// viram o dia inteiro (a safra e o rateio contam por dia); `desde`/`ate` só com a data já são dias de São Paulo.
export function datasPeriodoCampanhas(desde: unknown, ate: unknown, dias: unknown, agora = new Date()): PeriodoCampanhas {
  const usaDatas = desde != null || ate != null;
  let inicio: Date, fim: Date, inicioDia: string, fimDia: string;
  if (usaDatas) {
    if (desde == null || ate == null || !dataIso(desde) || !dataIso(ate) || dias != null) throw new Error('periodo invalido');
    const inicioIso = desde as string, fimIso = ate as string;
    const soDataInicio = /^\d{4}-\d{2}-\d{2}$/.test(inicioIso), soDataFim = /^\d{4}-\d{2}-\d{2}$/.test(fimIso);
    inicio = new Date(soDataInicio ? `${inicioIso}T12:00:00-03:00` : inicioIso);
    fim = new Date(soDataFim ? `${fimIso}T12:00:00-03:00` : fimIso);
    if (+inicio >= +fim || +fim - +inicio > 400 * 864e5) throw new Error('periodo invalido');
    inicioDia = soDataInicio ? inicioIso : dataSaoPaulo(inicio);
    fimDia = soDataFim ? diaAnterior(fimIso) : dataSaoPaulo(new Date(+fim - 1));
  } else {
    const n = dias == null ? 30 : typeof dias === 'string' && /^\d+$/.test(dias) ? Number(dias) : NaN;
    if (!Number.isInteger(n) || n < 1 || n > 400 || !Number.isFinite(+agora)) throw new Error('periodo invalido');
    // n dias de calendário terminando hoje (30 = hoje e os 29 anteriores), não 30×24 h (que pegaria um 31º dia)
    fim = agora; fimDia = dataSaoPaulo(agora);   // hoje, mesmo à 0h00 em ponto
    inicioDia = new Date(Date.parse(`${fimDia}T00:00:00Z`) - (n - 1) * 864e5).toISOString().slice(0, 10);
  }
  if (inicioDia > fimDia) throw new Error('periodo invalido');
  return { desde: inicioDia, ate: fimDia };
}

// O gasto de hoje só chega amanhã (a importação e a cobertura fecham ontem). Visitas, receita e gasto da aba Campanhas
// param no mesmo último dia comparável; pedido_ate guarda o que foi pedido. Período só de hoje fica como está
// (auditoria R09).
export function cortarHoje(p: PeriodoCampanhas, agora = new Date()): PeriodoCampanhas & { pedido_ate?: string } {
  const ontem = diaAnterior(dataSaoPaulo(agora));
  return p.ate > ontem && p.desde <= ontem ? { desde: p.desde, ate: ontem, pedido_ate: p.ate } : p;
}

export type CodigoNegocio = { codigo: string; data: string };
export type Negocio = {
  id: string; estagio: string; data: string | null; receita: number | null; referencia: number | null; motivo_perda: string | null;
  declarada_campanha: number | null; declarada_canal: string | null; codigos: CodigoNegocio[]; origem_em?: string;
};
// Nomes de campo em inglês e espanhol, para o CRM (ou o n8n/Zapier) mandar como já tem (dois nomes com valores diferentes: recusado).
const CAMPOS_NEGOCIO: Record<string, string[]> = {
  codigos: ['codes', 'visit_codes', 'codigos_visita'], estagio: ['stage', 'deal_stage', 'etapa', 'status'],
  data: ['date', 'close_date', 'closed_date', 'fecha', 'fecha_cierre'], receita: ['revenue', 'amount', 'ingreso', 'ingresos'],
  referencia: ['reference', 'reference_value', 'deal_value', 'valor_referencia'], motivo_perda: ['loss_reason', 'lost_reason', 'motivo_perdida'],
  origem_declarada: ['declared_source', 'origen_declarado'], codigo: ['code'], campanha: ['campaign', 'campana'], canal: ['channel'],
  atualizado_em: ['updated_at', 'last_modified', 'modified_at', 'fecha_actualizacion']
};
// O mesmo campo em duas línguas com valores diferentes (receita: 1000 e amount: 10000) é recusado, não escolhido em silêncio.
const comApelidos = (o: Record<string, unknown>) => {
  const r = { ...o };
  for (const [campo, outros] of Object.entries(CAMPOS_NEGOCIO)) {
    const ks = [campo, ...outros].filter((x) => o[x] !== undefined);
    if (ks.some((k) => JSON.stringify(o[k]) !== JSON.stringify(o[ks[0]]))) throw new Error(`${campo}: valores diferentes em ${ks.join(' e ')}`);
    if (ks.length) r[campo] = o[ks[0]];
  }
  return r;
};
const CANAL_APELIDO: Record<string, string> = { search: 'busca', busqueda: 'busca', referral: 'indicacao', referido: 'indicacao',
  direct: 'direto', directo: 'direto', other: 'outro', otro: 'outro' };
export function lerNegocio(bruto: unknown, atribuicao: Atribuicao, agora = new Date()): { negocio: Negocio } | { erro: string } {
  try { return lerNegocioOuFalha(bruto, atribuicao, agora); } catch (e) { return { erro: (e as Error).message }; }
}
function lerNegocioOuFalha(bruto: unknown, atribuicao: Atribuicao, agora: Date): { negocio: Negocio } | { erro: string } {
  const erro = (campo: string, motivo: string) => ({ erro: `${campo}: ${motivo}` });
  // amanhã em São Paulo: tolera o fuso do CRM; depois disso é previsão, não fato
  const limite = new Date(Date.parse(`${dataSaoPaulo(agora)}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
  if (!atribuicao?.estagios?.length) return { erro: 'configure a atribuição (estágios) antes de receber negócios' };
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return erro('negocio', 'envie um objeto');
  const b = comApelidos(bruto as Record<string, unknown>);
  // estágio: won/lost etc. viram fechado/perdido; os outros casam sem diferença de maiúscula e acento
  if (typeof b.estagio === 'string') b.estagio = estagioFixo(b.estagio) ?? atribuicao.estagios.find((x) => chaveTexto(x) === chaveTexto(b.estagio as string)) ?? b.estagio;
  if (typeof b.motivo_perda === 'string') b.motivo_perda = atribuicao.motivos_perda.find((x) => chaveTexto(x) === chaveTexto(b.motivo_perda as string)) ?? b.motivo_perda;
  const id = typeof b.id === 'string' ? b.id.trim() : '';
  if (!/^[A-Za-z0-9_.:/-]{1,100}$/.test(id)) return erro('id', 'use 1 a 100 letras, números ou . _ : / - (sem e-mail ou nome)');
  if (typeof b.estagio !== 'string' || !atribuicao.estagios.includes(b.estagio)) return erro('estagio', 'não está configurado');
  let data: string | null = null;
  if (b.data != null) {
    if (!dataIso(b.data) || !/^\d{4}-\d{2}-\d{2}$/.test(b.data as string)) return erro('data', 'use AAAA-MM-DD');
    data = b.data as string;
  }
  if ((b.estagio === 'fechado' || b.estagio === 'perdido') && !data) return erro('data', 'é obrigatória para fechado e perdido');
  if ((b.estagio === 'fechado' || b.estagio === 'perdido') && data! > limite) return erro('data', 'fechamento no futuro: use a data em que fechou');
  let origem_em: string | undefined;
  if (b.atualizado_em != null) {
    if (!dataIso(b.atualizado_em)) return erro('atualizado_em', 'use data ISO (AAAA-MM-DDTHH:MM:SSZ)');
    origem_em = new Date(Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(b.atualizado_em as string) ? `${b.atualizado_em}T00:00:00Z` : b.atualizado_em as string)).toISOString();
    // versão no futuro travaria as atualizações legítimas até essa hora chegar (1 hora de folga para relógio adiantado)
    if (Date.parse(origem_em) > agora.getTime() + 36e5) return erro('atualizado_em', 'no futuro: confira o relógio ou o fuso do CRM');
  }
  let receita: number | null = null, motivo_perda: string | null = null;
  if (b.estagio === 'fechado') {
    if (typeof b.receita !== 'number' || !Number.isFinite(b.receita) || b.receita < 0 || dinheiro(b.receita) >= 1e12) return erro('receita', 'fechado exige número de 0 a menos de 1e12');
    receita = Math.round((b.receita + Number.EPSILON) * 100) / 100;
  } else if (b.estagio === 'perdido') {
    const m = typeof b.motivo_perda === 'string' ? texto(b.motivo_perda.trim(), 100) : '';
    if (!m || !atribuicao.motivos_perda.includes(m)) return erro('motivo_perda', 'não está configurado');
    motivo_perda = m;
  }
  let referencia: number | null = null;
  if (b.referencia != null) {
    if (typeof b.referencia !== 'number' || !Number.isFinite(b.referencia) || b.referencia < 0 || dinheiro(b.referencia) >= 1e12) return erro('referencia', 'use um número de 0 a menos de 1e12');
    referencia = Math.round((b.referencia + Number.EPSILON) * 100) / 100;
  }
  const canais = ['busca', 'social', 'video', 'offline', 'indicacao', 'direto', 'outro'];
  let declarada_campanha: number | null = null, declarada_canal: string | null = null;
  if (b.origem_declarada != null) {
    if (typeof b.origem_declarada !== 'object' || Array.isArray(b.origem_declarada)) return erro('origem_declarada', 'use campanha ou canal');
    const o = comApelidos(b.origem_declarada as Record<string, unknown>);
    for (const k of ['campaign', 'campana', 'channel']) delete o[k];
    if (typeof o.canal === 'string') o.canal = CANAL_APELIDO[chaveTexto(o.canal)] ?? chaveTexto(o.canal);
    if (Object.hasOwn(o, 'campanha') && !Object.hasOwn(o, 'canal') && typeof o.campanha === 'number' && Number.isSafeInteger(o.campanha) && o.campanha > 0)
      declarada_campanha = o.campanha;
    else if (Object.hasOwn(o, 'canal') && !Object.hasOwn(o, 'campanha') && typeof o.canal === 'string' && canais.includes(o.canal)) declarada_canal = o.canal;
    else return erro('origem_declarada', 'informe exatamente uma campanha ou um canal válido');
  }
  if (!Array.isArray(b.codigos) || b.codigos.length > 50) return erro('codigos', 'use uma lista de até 50 códigos');
  const codigos = new Map<string, string>();
  for (const x of b.codigos) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return erro('codigos', 'cada item deve ter codigo e data');
    const c = comApelidos(x as Record<string, unknown>), visita = lerVisita(c.codigo);
    if (visita === null) return erro('codigo', `dígito verificador incorreto: ${texto(c.codigo, 50)}`);
    if (!visita) return erro('codigo', `formato inválido: ${texto(c.codigo, 50)}`);
    if (!dataIso(c.data) || !/^\d{4}-\d{2}-\d{2}$/.test(c.data as string)) return erro('data do codigo', 'use AAAA-MM-DD');
    if ((c.data as string) > limite) return erro('data do codigo', `no futuro: ${c.data}`);
    const anterior = codigos.get(visita);
    if (anterior && anterior !== c.data) return erro('codigo', `repetido com datas diferentes: ${visita}`);
    codigos.set(visita, c.data as string);
  }
  return { negocio: { id, estagio: b.estagio, data, receita, referencia, motivo_perda, declarada_campanha, declarada_canal,
    codigos: [...codigos].map(([codigo, d]) => ({ codigo, data: d })).sort((a, b) => a.codigo.localeCompare(b.codigo)), ...(origem_em ? { origem_em } : {}) } };
}

export function lerPlanilhaCodigos(celula: unknown): CodigoNegocio[] {
  if (celula == null || celula === '') return [];
  if (typeof celula !== 'string') throw new Error('codigos: use codigo|AAAA-MM-DD');
  return celula.split(';').map((parte) => {
    const [codigo, data, ...extra] = parte.split('|');
    if (extra.length || !codigo?.trim() || !data?.trim() || !dataIso(data.trim()) || !/^\d{4}-\d{2}-\d{2}$/.test(data.trim()))
      throw new Error('codigos: use codigo|AAAA-MM-DD');
    const visita = lerVisita(codigo.trim());
    if (visita === null) throw new Error(`dígito verificador incorreto: ${texto(codigo.trim(), 50)}`);
    if (!visita) throw new Error(`codigo inválido: ${texto(codigo.trim(), 50)}`);
    return { codigo: visita, data: data.trim() };
  });
}

type CampanhaLinha = { id: number | string; nome: string; canal: string; utm_campaign: string | null; proxy: string | null; inicio: string; fim: string | null };
type MetricaCampanha = { campanha: number | string; visitas: number | null; contatos: number | null; contatos_pos_campanha: number | null };
// metas_completa: a medição de contatos (metas ligadas e a mesma definição de contato) cobre o período inteiro;
// false = mudou depois do início (metas_desde), os contatos são desconhecidos, não zero
type CoberturaCampanhas = { estado: 'desligada' | 'parcial' | 'completa'; desde: string | null; metas: boolean | null; metas_desde?: string | null; metas_completa?: boolean };
type SemCampanha = { fonte: string; meio: string | null; campanha: string | null; visitas: number; contatos: number | null; origens?: number };
type ResumoNegocio = { fechamentos: number; receita: number; perdidos: number; abertos: number; assistidos: { negocios: number; receita: number } };
type OrigemNegocios = ResumoNegocio & { fonte: string; meio: string | null; campanha: string | null };
type PeriodoNegocios = { configurado: boolean; recebido_em?: string | null; completo?: boolean; completo_desde?: string | null; completo_ate?: string | null; cobertura: { fechados: number; medidos: number; declarados: number; sem_origem: number };
  campanhas: Record<string, ResumoNegocio>; sem_campanha: ResumoNegocio; declarados: { campanha: number | null; canal: string | null; fechamentos: number; receita: number }[];
  sem_campanha_origens?: OrigemNegocios[];
  sem_origem: { fechamentos: number; receita: number }; codigo_sem_origem: { fechamentos: number; receita: number };
  maturacao: { janela_dias: number | null; em_maturacao: boolean | null; abertos: number; observacoes?: number } };
type PeriodoComCampanhas = { cobertura: CoberturaCampanhas; campanhas: MetricaCampanha[] | null; sem_campanha?: SemCampanha[] | null; contatos_configurados?: boolean; negocios?: PeriodoNegocios; visao?: 'safra' | 'calendario'; toque?: 'ultimo' | 'primeiro'; conflitos?: ConflitoCampanha[] | null };
type InvestimentoCampanha = { campanha: number | string | null; valor: number | string; rateado: boolean };
type GastoPendenteVinculo = { dia: string; centavos: number | string; candidatos: (number | string)[]; campanha_fora_janela?: number | null };
type GastoIgnorado = { referencia: string; plataforma: string; nome: string; centavos: number; datas: string[]; por: string; em: string };
const diasPendentesVinculo = (xs: GastoPendenteVinculo[]) => [...new Set(xs.map((x) => x.dia))].sort();
const valorPendenteVinculo = (xs: GastoPendenteVinculo[]) => xs.reduce((s, x) => s + Number(x.centavos), 0) / 100;
// duas campanhas com a mesma chave, sem decisão, e visitas do período que não foram para nenhuma (SQL campanhas_tabela)
export type ConflitoCampanha = { chave: string; campanhas: (number | string)[]; visitas: number };
// Dias de gasto conferidos por campanha (SQL investimento_cobertura): previstos = vigência no período até ontem
export type CoberturaGasto = { campanha: number | string; previstos: number; verificados: number; pendentes?: string[] | null; anuncios?: boolean; conferido_em?: string | null;
  fontes?: string[]; fontes_pendentes?: string[]; conflitos?: string[]; conta_nao_identificada?: string[];
  datas_verificadas?: string[]; centavos_por_origem?: { digitado: number; importado: number } };
type EstadoGasto = 'completa' | 'parcial' | 'pendente' | 'conflito' | 'pendente_vinculo' | 'sem_dias' | 'desconhecida';
export function coberturaDoGasto(x: CoberturaGasto | undefined, gastosPendentes: GastoPendenteVinculo[] = []) {
  if (!x) return { estado: 'desconhecida' as EstadoGasto, dias_previstos: null, dias_verificados: null, dias_campanha_verificados: null, dias_pendentes: null,
    pendentes: [] as string[], conflitos: [] as string[], conta_nao_identificada: [] as string[], origem: null };
  const previstos = Number(x.previstos) || 0, pendentes = x.pendentes ?? [], conflitos = x.conflitos ?? [];
  const vinculosPendentes = diasPendentesVinculo(gastosPendentes);
  const jaPendentes = new Set([...pendentes, ...conflitos]);
  const antesVerificados = Math.min(previstos, Number(x.verificados) || 0);
  const verificados = Math.max(0, antesVerificados - vinculosPendentes.filter((dia) => !jaPendentes.has(dia)).length);
  const estado: EstadoGasto = vinculosPendentes.length ? 'pendente_vinculo' : conflitos.length ? 'conflito'
    : previstos === 0 ? 'sem_dias' : verificados === previstos ? 'completa' : verificados ? 'parcial' : 'pendente';
  const datas = x.datas_verificadas?.filter((dia) => !vinculosPendentes.includes(dia));
  return { estado, dias_previstos: previstos, dias_verificados: verificados, dias_campanha_verificados: verificados, dias_pendentes: previstos - verificados, pendentes,
    conflitos, conta_nao_identificada: x.conta_nao_identificada ?? [],
    ...(datas ? { verificados: datas, datas_distintas_verificadas: datas } : {}),
    ...(vinculosPendentes.length ? { vinculos_pendentes: vinculosPendentes, valor_pendente_vinculo: valorPendenteVinculo(gastosPendentes) } : {}),
    origem: x.anuncios ? 'anuncios' : 'lancamentos', ...(x.conferido_em ? { conferido_em: x.conferido_em } : {}),
    ...(x.fontes?.length ? { fontes: x.fontes, fontes_pendentes: x.fontes_pendentes ?? [] } : {}) };
}
const gastoConferido = (c: { estado: EstadoGasto }) => c.estado === 'completa' || c.estado === 'sem_dias';
const somaNula = (xs: (number | null)[]) => xs.some((x) => x == null) ? null : xs.reduce<number>((s, x) => s + (x ?? 0), 0);
const dinheiro = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// Junta metadados, métricas de safra e custos. A função não acessa banco, relógio nem ambiente.
// Três distinções que o custo por negócio ganho e o retorno herdam:
// - investimento não lançado é null ("não lançado"), não zero; lançar R$ 0 é zero declarado;
// - com cobertura parcial os contatos são só os observados: custo por contato fica null;
// - sem campanha cadastrada não quer dizer de graça: essas linhas não têm investimento nem entram no custo;
// - gasto observado não é gasto completo: retorno, custo por ganho e custo por contato só com todos os dias previstos
//   da campanha conferidos (cobertura); sem a cobertura (null), nenhum deles. Um dia sem gasto só vale zero conferido.
export function montarCampanhas(campanhas: CampanhaLinha[], periodo: PeriodoComCampanhas, investimentos: InvestimentoCampanha[], cobertura: CoberturaGasto[] | null = null,
  gastosPendentes: GastoPendenteVinculo[] = [], ignorados: GastoIgnorado[] = []) {
  const coberturas = new Map((cobertura ?? []).map((x) => [String(x.campanha), x] as const));
  const pendentesPorCampanha = new Map<string, GastoPendenteVinculo[]>();
  for (const gasto of gastosPendentes) for (const id of gasto.candidatos) {
    const chave = String(id), pendentes = pendentesPorCampanha.get(chave) ?? [];
    pendentes.push(gasto);
    pendentesPorCampanha.set(chave, pendentes);
  }
  // campanha num conflito de identidade com visitas sem destino: a receita dela pode estar faltando, então sem retorno
  const conflitos = new Map<string, ConflitoCampanha>();
  for (const k of periodo.conflitos ?? []) if (Number(k.visitas) > 0) for (const id of k.campanhas) conflitos.set(String(id), k);
  const metricas = new Map<string, MetricaCampanha>((periodo.campanhas ?? []).map((x): [string, MetricaCampanha] => [String(x.campanha), x]));
  const custos = new Map<string, { valor: number; rateado: boolean }>();
  for (const x of investimentos) {
    const k = String(x.campanha), atual = custos.get(k) ?? { valor: 0, rateado: false };
    atual.valor = dinheiro(atual.valor + Number(x.valor || 0)); atual.rateado ||= !!x.rateado; custos.set(k, atual);
  }
  const desligada = periodo.campanhas === null, completa = periodo.cobertura?.estado === 'completa';
  const contatosConfigurados = periodo.contatos_configurados ?? (periodo.campanhas?.some((x) => x.contatos != null) ?? false);
  const contam = !desligada && contatosConfigurados && periodo.cobertura?.metas !== false && periodo.cobertura?.metas_completa !== false;

  const negocios = periodo.negocios;
  // contagens e receita só com o CRM configurado E algum negócio recebido: sem nenhum, não é "zero", é desconhecido
  const disponivel = !!negocios?.configurado && !!negocios?.recebido_em;
  // receber negócios não prova que chegaram todos: custo por negócio ganho, retorno e taxa de fechamento só com o
  // período declarado completo. No calendário, custo e retorno nunca: a receita do mês vem de verba de meses antes
  // (é fluxo do período, não eficiência da campanha); para isso existe a safra.
  const conclusivo = disponivel && !!negocios?.completo, eficiencia = conclusivo && periodo.visao !== 'calendario';
  const se = <V,>(v: V) => disponivel ? v : null;
  const indicador = (r: ResumoNegocio | undefined, investimento: number | null, financeiro = true) => {
    const fechamentos = r?.fechamentos ?? 0, receita = r?.receita ?? 0, perdidos = r?.perdidos ?? 0, decididos = fechamentos + perdidos;
    const inv = eficiencia && completa && financeiro ? investimento : null;   // investimento já vem null sem o gasto conferido
    return { fechamentos: se(fechamentos), receita: se(receita), perdidos: se(perdidos), abertos: se(r?.abertos ?? 0),
      assistidos: se(r?.assistidos ?? { negocios: 0, receita: 0 }),
      // ganhos ÷ decididos (fechados + perdidos): não passa de 100%, como passaria fechamentos ÷ contatos. Com a origem
      // das visitas parcial, os negócios cujo toque caiu fora do guardado somem da linha: a taxa também espera a completa
      taxa_fechamento: conclusivo && completa && decididos > 0 ? fechamentos / decididos : null,
      // custo por negócio ganho, não CAC: sem identificar clientes, dois negócios do mesmo cliente contam dois
      custo_por_ganho: inv != null && fechamentos > 0 ? dinheiro(inv / fechamentos) : null,
      // retorno por real investido (ROAS) = receita atribuída ÷ investimento; ROI pediria o custo do que foi vendido
      retorno: inv != null && inv > 0 ? dinheiro(receita / inv) : null,
      incerto: { taxa_fechamento: decididos < 30, custo_por_contato: false, custo_por_ganho: fechamentos < 30, retorno: fechamentos < 30 } };
  };
  const linhas = campanhas.map((c) => {
    const m = metricas.get(String(c.id)), custo = custos.get(String(c.id));
    const prova = coberturas.get(String(c.id));
    const cob = coberturaDoGasto(prova, pendentesPorCampanha.get(String(c.id))), conferido = gastoConferido(cob);
    // todos os dias previstos conferidos e nenhum lançamento: zero comprovado (a importação não achou gasto), não "não lançado"
    const investimento = custo ? dinheiro(custo.valor) : cob.estado === 'completa' ? 0 : null;
    const conflito = conflitos.get(String(c.id));
    const invConferido = conferido && !conflito ? investimento : null;
    const visitas = desligada ? null : m ? m.visitas : 0;
    const contatos = !contam ? null : m ? m.contatos : 0;
    const pos = !contam ? null : m ? m.contatos_pos_campanha : 0;
    const base = { id: c.id, nome: c.nome, canal: c.canal, utm_campaign: c.utm_campaign, proxy: c.proxy, inicio: c.inicio, fim: c.fim,
      visitas, contatos, contatos_pos_campanha: pos, investimento, rateado: custo?.rateado ?? false, cobertura_investimento: cob,
      ...(prova?.centavos_por_origem ? { investimento_por_origem: prova.centavos_por_origem } : {}),
      identidade: conflito ? { estado: 'conflito' as const, chave: conflito.chave, visitas_sem_destino: Number(conflito.visitas), campanhas: conflito.campanhas } : null,
      custo_por_contato: invConferido != null && completa && contatos != null && contatos > 0 ? dinheiro(invConferido / contatos) : null };
    if (!negocios) return base;
    const ind = indicador(negocios.campanhas[String(c.id)], invConferido);
    return { ...base, ...ind, incerto: { ...ind.incerto, custo_por_contato: contatos == null || contatos < 30 } };
  }).sort((a, b) => (b.investimento ?? -1) - (a.investimento ?? -1) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const totalVisitas = desligada ? null : somaNula(linhas.map((x) => x.visitas));
  const totalContatos = !contam ? null : somaNula(linhas.map((x) => x.contatos));
  const totalPos = !contam ? null : somaNula(linhas.map((x) => x.contatos_pos_campanha));
  const semInvestimento = linhas.filter((x) => x.investimento == null).length;
  const totalInvestimento = dinheiro(linhas.reduce((s, x) => s + (x.investimento ?? 0), custos.get('null')?.valor ?? 0));
  // sem campanha cadastrada (orgânico, direto, utm não cadastrada…): visitas e contatos por origem, sem custo
  // sem campanha: cada origem com os negócios dela; "outras" (além das 50 maiores) leva o total menos as listadas
  const ZERO_NEG: ResumoNegocio = { fechamentos: 0, receita: 0, perdidos: 0, abertos: 0, assistidos: { negocios: 0, receita: 0 } };
  const chaveSem = (x: { fonte: string; meio: string | null; campanha: string | null }) => JSON.stringify([x.fonte, x.meio ?? null, x.campanha ?? null]);
  const porOrigem = new Map((negocios?.sem_campanha_origens ?? []).map((x) => [chaveSem(x), x] as const));
  const visitasSem = periodo.sem_campanha ?? [], temOutras = visitasSem.some((x) => x.origens != null);
  const comVisita = new Set(visitasSem.filter((x) => x.origens == null).map(chaveSem));
  // origem com negócio e sem visita no período (no calendário, o contato veio antes) também vira linha, com 0 visitas;
  // com a linha "outras", ela já está lá dentro e recebe o resto
  const soNegocio: SemCampanha[] = temOutras ? [] : [...porOrigem.values()].filter((x) => !comVisita.has(chaveSem(x)))
    .map((x) => ({ fonte: x.fonte, meio: x.meio, campanha: x.campanha, visitas: 0, contatos: 0 }));
  const linhasSem = [...visitasSem, ...soNegocio];
  const listadas = linhasSem.filter((x) => x.origens == null).map((x) => porOrigem.get(chaveSem(x)) ?? ZERO_NEG);
  const tot = negocios?.sem_campanha ?? ZERO_NEG, soma = (k: 'fechamentos' | 'receita' | 'perdidos' | 'abertos') => listadas.reduce((s, x) => s + Number(x[k]), 0);
  const restoSem: ResumoNegocio = { fechamentos: tot.fechamentos - soma('fechamentos'), receita: dinheiro(Number(tot.receita) - soma('receita')),
    perdidos: tot.perdidos - soma('perdidos'), abertos: tot.abertos - soma('abertos'), assistidos: { negocios: 0, receita: 0 } };
  const semCampanha = desligada ? null : linhasSem.map((x) => {
    const base = { fonte: x.fonte, meio: x.meio, campanha: x.campanha,
      visitas: x.visitas, contatos: contam ? x.contatos : null, ...(x.origens != null ? { origens: x.origens } : {}) };
    const resumo = negocios ? (x.origens != null ? restoSem : porOrigem.get(chaveSem(x)) ?? ZERO_NEG) : undefined;
    return negocios ? { ...base, ...indicador(resumo, null, false) } : base;
  });
  type ComNegocio = typeof linhas[number] & { fechamentos?: number | null; receita?: number | null };
  const fechTotal = disponivel ? linhas.reduce((s, x) => s + ((x as ComNegocio).fechamentos ?? 0), 0) : null;
  const recTotal = disponivel ? dinheiro(linhas.reduce((s, x) => s + ((x as ComNegocio).receita ?? 0), 0)) : null;
  const particaoReceita = !disponivel || !negocios ? null : {
    campanhas: recTotal ?? 0,
    sem_campanha: Number(tot.receita),
    ...(periodo.visao === 'calendario' ? {
      declarada: dinheiro((negocios.declarados ?? []).reduce((s, x) => s + Number(x.receita), 0)),
      codigo_sem_origem: Number(negocios.codigo_sem_origem?.receita ?? 0),
      sem_origem: Number(negocios.sem_origem?.receita ?? 0),
    } : {}),
  };
  const reconciliacao_receita = particaoReceita && {
    base: periodo.visao === 'calendario' ? 'fechados_no_periodo' as const : 'safra_com_origem_medida' as const,
    ...particaoReceita, total: dinheiro(Object.values(particaoReceita).reduce((s, x) => s + x, 0)),
  };
  // cobertura do gasto somada: o total só tem retorno e custos com o gasto de todas as campanhas conferido
  const cobs = linhas.map((x) => x.cobertura_investimento), gastoTodo = !custos.has('null') && gastosPendentes.length === 0 && cobs.every(gastoConferido);
  const somaDias = (k: 'dias_previstos' | 'dias_verificados') => cobs.some((x) => x[k] == null) ? null : cobs.reduce((s, x) => s + (x[k] ?? 0), 0);
  const previstosTotal = somaDias('dias_previstos'), verificadosTotal = somaDias('dias_verificados');
  const datasTotal = cobs.every((x) => 'datas_distintas_verificadas' in x)
    ? [...new Set(cobs.flatMap((x) => 'datas_distintas_verificadas' in x ? x.datas_distintas_verificadas ?? [] : []))].sort() : null;
  const foraJanela = new Map<string, { dia: string; campanha: number; centavos: number }>();
  for (const p of gastosPendentes) {
    if (p.campanha_fora_janela == null) continue;
    const chave = `${p.dia}:${p.campanha_fora_janela}`;
    const anterior = foraJanela.get(chave);
    foraJanela.set(chave, { dia: p.dia, campanha: p.campanha_fora_janela, centavos: (anterior?.centavos ?? 0) + Number(p.centavos) });
  }
  const conflitosGasto = cobs.flatMap((x) => x.conflitos);
  const datasLegadas = [...new Set(cobs.flatMap((x) => x.conta_nao_identificada))].sort();
  const investimentoPorOrigem = cobertura && linhas.every((x) => x.investimento_por_origem) ? {
    digitado: linhas.reduce((s, x) => s + Number(x.investimento_por_origem?.digitado ?? 0), 0),
    importado: linhas.reduce((s, x) => s + Number(x.investimento_por_origem?.importado ?? 0),
      gastosPendentes.reduce((s, x) => s + Number(x.centavos), 0) + ignorados.reduce((s, x) => s + Number(x.centavos), 0)),
  } : null;
  const coberturaTotal = { estado: (gastosPendentes.length ? 'pendente_vinculo' : conflitosGasto.length ? 'conflito' : cobs.some((x) => x.estado === 'desconhecida') ? 'desconhecida' : gastoTodo ? (previstosTotal ? 'completa' : 'sem_dias')
      : verificadosTotal ? 'parcial' : 'pendente') as EstadoGasto,
    dias_previstos: previstosTotal, dias_verificados: verificadosTotal, dias_campanha_verificados: verificadosTotal,
    dias_pendentes: previstosTotal != null && verificadosTotal != null ? previstosTotal - verificadosTotal : null,
    dias_conflito: conflitosGasto.length, conflitos: [...new Set(conflitosGasto)].sort(),
    ...(datasLegadas.length ? { conta_nao_identificada: datasLegadas } : {}),
    ...(datasTotal ? { verificados: datasTotal, datas_distintas_verificadas: datasTotal } : {}),
    ...(foraJanela.size ? { fora_janela_importacao: [...foraJanela.values()],
      tem_pendencias_na_janela: gastosPendentes.some((p) => p.campanha_fora_janela == null) } : {}),
    ...(gastosPendentes.length ? { vinculos_pendentes: diasPendentesVinculo(gastosPendentes), valor_pendente_vinculo: valorPendenteVinculo(gastosPendentes) } : {}),
    ...(ignorados.length ? { ignorados } : {}),
    campanhas_pendentes: linhas.filter((x) => !gastoConferido(x.cobertura_investimento)).map((x) => x.id) };
  const emConflito = linhas.filter((x) => x.identidade).map((x) => x.id);
  const invTotal = eficiencia && completa && semInvestimento === 0 && gastoTodo && !emConflito.length ? totalInvestimento : null;
  // o bloco bruto segue a mesma regra das linhas: sem nenhum negócio recebido, os agregados são desconhecidos (null)
  // configurado sempre booleano: o banco devolve null quando a atribuição nunca foi salva, e null não é "configurado"
  const negSaida = negocios && (disponivel ? negocios : { configurado: !!negocios.configurado, recebido_em: negocios.recebido_em ?? null,
    completo: false, completo_desde: negocios.completo_desde ?? null, completo_ate: negocios.completo_ate ?? null,
    campanhas: null, sem_campanha: null, sem_campanha_origens: null, cobertura: null, declarados: null, sem_origem: null, codigo_sem_origem: null, maturacao: null });
  return { ...(negocios ? { visao: periodo.visao ?? 'safra', toque: periodo.toque ?? 'ultimo', negocios: negSaida, reconciliacao_receita } : {}), cobertura: periodo.cobertura, contatos_configurados: contatosConfigurados, campanhas: linhas, sem_campanha: semCampanha,
    total: { visitas: totalVisitas, contatos: totalContatos, contatos_pos_campanha: totalPos, investimento: totalInvestimento,
      ...(investimentoPorOrigem ? { investimento_por_origem: investimentoPorOrigem } : {}),
      campanhas_sem_investimento: semInvestimento, cobertura_investimento: coberturaTotal, campanhas_em_conflito: emConflito,
      custo_por_contato: completa && semInvestimento === 0 && gastoTodo && !emConflito.length && totalContatos != null && totalContatos > 0 ? dinheiro(totalInvestimento / totalContatos) : null,
      ...(negocios ? { fechamentos: fechTotal, receita: recTotal,
        custo_por_ganho: invTotal != null && fechTotal != null && fechTotal > 0 ? dinheiro(invTotal / fechTotal) : null,
        retorno: invTotal != null && invTotal > 0 && recTotal != null ? dinheiro(recTotal / invTotal) : null,
        // o total também marca base pequena (menos de 30), como as linhas
        incerto: { custo_por_contato: totalContatos == null || totalContatos < 30, custo_por_ganho: (fechTotal ?? 0) < 30, retorno: (fechTotal ?? 0) < 30, taxa_fechamento: false } } : {}) },
    total_sem_campanha: semCampanha && { visitas: semCampanha.reduce((s, x) => s + x.visitas, 0),
      contatos: contam ? somaNula(semCampanha.map((x) => x.contatos)) : null,
      ...(negocios ? { fechamentos: se(tot.fechamentos), receita: se(tot.receita) } : {}) } };
}
// Alertas de campanha, com a mesma conta do painel (montarCampanhas). Cada campanha em cada regra sai como ativa,
// normal (avaliada e sem problema: o silêncio limpa) ou indeterminada (falta dado: nem avisa nem limpa, para a
// confirmação do CRM que vence ou a origem que fica parcial não rearmarem o mesmo aviso).
//   campanha_sem_visita   investimento lançado de 7+ dias atrás e nenhuma visita com a campanha na janela
//   campanha_sem_contato  visitas e nenhum contato, quando pela taxa do resto do site (100+ visitas e 10+ contatos,
//                         sem a própria campanha) a chance de zero por acaso é de 5% ou menos: (1 − taxa)^visitas
//   retorno_baixo         receita atribuída menor que o investimento, na safra madura (sem negócio aberto), com o
//                         retorno calculado pelo painel (completo, safra, origem completa) e sem base pequena (30+ ganhos)
// atual = janela até ontem (visita de hoje ainda pode virar contato); investidoAntes = investimento até 7 dias antes
// do fim dela; madura = a janela que terminou há "janela de maturação" dias (null se desconhecida).
type Montado = ReturnType<typeof montarCampanhas>;
export function alertasCampanhas(atual: Montado, investidoAntes: InvestimentoCampanha[], madura: { m: Montado; desde: string; ate: string } | null, dias: number, moeda = 'BRL') {
  const ativos: Alerta[] = [], avaliados: { regra: string; chave: string }[] = [];
  const julgar = (regra: Alerta['regra'], chave: string, ativo: boolean | null, extra: Partial<Alerta>) => {
    if (ativo == null) return;
    avaliados.push({ regra, chave });
    if (ativo) ativos.push({ regra, chave, dias, n: 0, moeda, ...extra });
  };
  const completa = atual.cobertura?.estado === 'completa';
  const antes = new Set(investidoAntes.filter((x) => Number(x.valor) > 0).map((x) => String(x.campanha)));
  const V = (atual.total.visitas ?? 0) + (atual.total_sem_campanha?.visitas ?? 0);
  const C = atual.total.contatos == null || atual.total_sem_campanha?.contatos == null ? null : atual.total.contatos + atual.total_sem_campanha.contatos;
  for (const c of atual.campanhas) {
    const chave = String(c.id), base = { campanha: c.nome, investimento: c.investimento ?? 0 };
    // conflito de identidade: visitas dela podem ter ficado sem destino, então "zero visita" não é conclusão
    if (!c.investimento || !completa || c.visitas == null || (c as { identidade?: unknown }).identidade) continue;
    julgar('campanha_sem_visita', chave, antes.has(chave) ? c.visitas === 0 : null, base);
    if (c.contatos == null || C == null || !c.visitas) continue;
    const refV = V - c.visitas, refC = C - c.contatos, chance = refV >= 100 && refC >= 10 ? (1 - refC / refV) ** c.visitas : null;
    julgar('campanha_sem_contato', chave, c.contatos > 0 ? false : chance == null || chance > 0.05 ? null : true,
      { ...base, n: c.visitas, esperado: Math.round(c.visitas * refC / refV * 10) / 10 });
  }
  const mm = madura?.m, neg = mm?.negocios as PeriodoNegocios | null | undefined;
  if (madura && mm && neg?.maturacao?.em_maturacao === false) {
    // receita fechada sem origem (ou com código sem origem) pode ser de qualquer campanha: se ela sozinha leva a campanha
    // a empatar com o gasto, "retorno baixo" não é conclusão (auditoria R02/R03: 1 venda sem origem entre 71 invertia)
    const ns = neg as { sem_origem?: { receita?: number } | null; codigo_sem_origem?: { receita?: number } | null };
    const semOrigem = Math.round((Number(ns.sem_origem?.receita ?? 0) + Number(ns.codigo_sem_origem?.receita ?? 0)) * 100);
    for (const c of mm.campanhas as (Montado['campanhas'][number] & { retorno?: number | null; receita?: number | null; fechamentos?: number | null; incerto?: { retorno: boolean } })[]) {
      if (c.retorno == null || c.incerto?.retorno) continue;
      // compara em centavos, antes de arredondar: R$ 999 contra R$ 1.000 dá 0,999, que o retorno mostra como 1,00
      const rec = c.receita ?? 0, inv = c.investimento ?? 0;
      const baixo = Math.round(rec * 100) < Math.round(inv * 100);
      julgar('retorno_baixo', String(c.id), !baixo ? false : Math.round(rec * 100) + semOrigem >= Math.round(inv * 100) ? null : true, { campanha: c.nome, investimento: inv, receita: rec,
        retorno: inv > 0 ? rec / inv : c.retorno, n: c.fechamentos ?? 0, desde: madura.desde, ate: madura.ate });
    }
  }
  return { ativos, avaliados };
}
// ---- mensagens de erro em inglês (o painel em inglês manda x-idioma: en) ----
// A API continua em português por padrão; esta tabela traduz a mensagem inteira ou o motivo depois de "campo: ".
const ERROS_EN: Record<string, string> = {
  'chave inválida': 'invalid key', 'a chave de leitura só consulta o relatório e as campanhas': 'the read-only key can only view the report and campaigns', 'esta chave de leitura é de outro projeto': 'this read-only key belongs to another project', 'use POST': 'use POST', 'corpo maior que 1 MB': 'body larger than 1 MB', 'JSON inválido': 'invalid JSON',
  'código da visita inválido (dígito verificador não confere)': 'invalid visit code (check digit does not match)',
  'precisa de projeto, visita e nome': 'project, visit, and name are required', 'falha ao gravar': 'could not save', 'visita não encontrada': 'visit not found',
  'ligue "Guardar a origem das visitas" antes de receber negócios': 'turn on "Keep visit sources" before receiving deals',
  'ligue "Guardar a origem das visitas" antes': 'turn on "Keep visit sources" first',
  'campanha não existe': 'campaign does not exist',
  'atualizado_em igual ao já gravado, com conteúdo diferente: mande a versão nova com atualizado_em novo': 'same updated_at as the stored deal, with different content: send the new version with a new updated_at',
  'data mais antiga que o prazo de guarda da atribuição (a faxina apagaria)': 'date older than the attribution retention period (cleanup would delete it)',
  'a configuração da atribuição mudou durante o envio: mande de novo': 'the attribution setup changed during the upload: send again',
  'sobrescrever exige a chave do relatório': 'overwrite requires the dashboard key', 'falta projeto': 'missing project', 'parâmetro deve ser 1': 'parameter must be 1',
  'falha ao consultar negócios': 'could not load deals', 'use GET ou POST': 'use GET or POST', 'falha ao consultar projeto': 'could not load the project',
  'projeto não existe': 'project does not exist', 'configure a atribuição (estágios) antes de receber negócios': 'set up attribution (stages) before receiving deals',
  'falha ao gravar negócio': 'could not save the deal', 'envie negocios: lista de até 200 itens': 'send negocios: a list of up to 200 items',
  'completo não vai no lote: depois de gravar tudo sem recusa, use POST ?atribuicao=1 com { negocios_completo }': 'completo is not accepted in a batch: after everything is saved without rejections, use POST ?atribuicao=1 with { negocios_completo }',
  'a moeda ou a definição da receita mudou desde a prévia: recarregue o painel e importe de novo': 'the currency or the revenue definition changed after the preview: reload the dashboard and import again',
  'use GET': 'use GET', 'campanhas deve ser 1': 'campanhas must be 1', 'visao deve ser safra ou calendario': 'visao must be safra or calendario',
  'toque deve ser ultimo ou primeiro': 'toque must be ultimo or primeiro',
  'período inválido (use dias de 1 a 400 ou desde/ate ISO, com ate exclusivo)': 'invalid period (use dias from 1 to 400 or ISO desde/ate, with ate exclusive)',
  'período inválido': 'invalid period', 'período inválido (desde/ate ISO, no máximo 400 dias)': 'invalid period (ISO desde/ate, at most 400 days)',
  'falha ao consultar campanhas': 'could not load campaigns', 'use POST com projeto': 'use POST with a project', 'falha ao consultar': 'could not load',
  'salve um endereço de webhook primeiro': 'save a webhook URL first', 'destino do webhook inválido': 'invalid webhook destination', 'destino do webhook não resolveu': 'the webhook host did not resolve',
  'destino do webhook não permitido: a própria máquina ou a rede da nuvem': 'webhook destination not allowed: this machine or the cloud network',
  'destino do webhook na rede interna: ligue WEBHOOK_REDE_INTERNA=1 no servidor para permitir': 'webhook destination is on the internal network: set WEBHOOK_REDE_INTERNA=1 on the server to allow it',
  'o webhook não aceitou o envio (confira o endereço)': 'the webhook rejected the request (check the URL)',
  'falha ao consultar atribuição': 'could not load attribution',
  'envie exatamente um de: atribuicao, guardar_atribuicao_dias, campanha, investimento, negocios_completo, anuncios_puxar, apelido, vinculo, anuncio_decisao': 'send exactly one of: atribuicao, guardar_atribuicao_dias, campanha, investimento, negocios_completo, anuncios_puxar, apelido, vinculo, anuncio_decisao',
  'nenhuma conta de anúncios configurada para este projeto (segredos META_ANUNCIOS ou GOOGLE_ANUNCIOS)': 'no ad account is set up for this project (META_ANUNCIOS or GOOGLE_ANUNCIOS secrets)',
  'falha ao puxar os anúncios': 'could not pull ad spend',
  'use { desde: AAAA-MM-DD, ate: AAAA-MM-DD } ou null': 'use { desde: YYYY-MM-DD, ate: YYYY-MM-DD } or null',
  'período inválido (desde até ate, sem passar de hoje nem começar antes do prazo de guarda)': 'invalid period (desde through ate, not after today and not before the retention period)',
  'falha ao salvar o período completo': 'could not save the complete period',
  'guardar_atribuicao_dias deve ser null ou inteiro de 30 a 3650': 'guardar_atribuicao_dias must be null or an integer from 30 to 3650',
  'falha ao salvar prazo da atribuição': 'could not save the attribution retention period', 'atribuição inválida': 'invalid attribution setup',
  'não muda depois de lançar investimento ou receber negócio (os valores antigos passariam a valer em outra moeda)': 'cannot change after investment is entered or deals are received (old values would switch to another currency)',
  'tipo, unidade e base não mudam nem são apagados com negócios guardados (os valores antigos mudariam de sentido); para recomeçar, desligue a atribuição': 'type, unit, and basis cannot change or be cleared while deals are stored (old values would change meaning); to start over, turn attribution off',
  'falha ao salvar atribuição': 'could not save attribution', 'dados da campanha inválidos': 'invalid campaign data',
  'utm_campaign inválida: use letras, números, "-", "_" ou "." e evite datas e números longos (a coleta os mascara, ex.: natal-2026-12-24 → use natal26)': 'invalid utm_campaign: use letters, numbers, "-", "_" or "." and avoid dates and long numbers (collection masks them, e.g. xmas-2026-12-24 → use xmas26)',
  'canal e utm_campaign são imutáveis; crie outra campanha': 'channel and utm_campaign cannot change; create another campaign',
  'campanha não encontrada': 'campaign not found',
  'apelido: informe valor, campanha (ou null para desfazer) e por': 'alias: enter value, campaign (or null to undo), and by',
  'apelido: a campanha precisa ter a mesma chave do valor': 'alias: the campaign must have the same key as the value',
  'não foi possível salvar a decisão': 'could not save the decision', 'não foi possível salvar o vínculo': 'could not save the link',
  'decisão de anúncio inválida': 'invalid ad decision',
  'não foi possível salvar a decisão. Atualize Campanhas e tente novamente.': 'could not save the decision. Refresh Campaigns and try again.',
  'vinculo: informe plataforma (meta ou google), externo, campanha (ou null para desligar) e por': 'link: enter platform (meta or google), external id, campaign (or null to unlink), and by', 'não foi possível salvar a campanha (confira os dados e a utm_campaign)': 'could not save the campaign (check the data and the utm_campaign)',
  'informe campanha, inicio e fim (AAAA-MM-DD)': 'enter campaign, start, and end (YYYY-MM-DD)', 'moeda deve ser o código ISO (ex.: BRL)': 'currency must be the ISO code (e.g. BRL)',
  'valor deve ser um número de 0 a 999.999.999.999,99 (arredondado a centavos)': 'value must be a number from 0 to 999,999,999,999.99 (rounded to cents)',
  'chave obrigatória (até 100 caracteres), a mesma ao reenviar': 'key required (up to 100 characters), the same when resending',
  'informe lancado_por e, numa correção, substitui e motivo': 'enter lancado_por and, for a correction, substitui and motivo',
  'a moeda do projeto mudou: recarregue o painel e confira o valor': 'the project currency changed: reload the dashboard and check the value',
  'esta chave já foi usada num lançamento diferente; para um lançamento novo, gere outra chave': 'this key was already used for a different entry; generate another key for a new entry',
  'informe o motivo da correção': 'enter the reason for the correction', 'investimento já corrigido ou não encontrado': 'investment already corrected or not found',
  'não foi possível lançar o investimento (confira campanha e dados)': 'could not enter the investment (check the campaign and data)',
  'informe atribuição, campanha ou investimento': 'send attribution, campaign, or investment',
  'domínios inválidos: use https://site.com.br (sem caminho), até 20': 'invalid domains: use https://example.com (no path), up to 20',
  'guardar_dias deve ser de 1 a 3650': 'guardar_dias must be from 1 to 3650',
  'endereço do webhook inválido: use https://… (até 500 caracteres; nada de localhost nem 169.254…)': 'invalid webhook URL: use https://… (up to 500 characters; no localhost or 169.254…)',
  'nada para salvar': 'nothing to save', 'falha ao salvar': 'could not save',
  'passos do funil inválidos: até 20 nomes diferentes, de 1 a 100 caracteres': 'invalid funnel steps: up to 20 different names, 1 to 100 characters each',
  // regras: atribuição e negócio
  'envie um objeto de atribuição': 'send an attribution object', 'conversoes deve ser uma lista de até 50 nomes curtos': 'conversoes must be a list of up to 50 short names',
  'use o nome da meta como o site envia, sem espaço nas pontas e sem números longos ou e-mails (a coleta os mascara)': 'use the goal name as the site sends it, without surrounding spaces, long numbers, or emails (collection masks them)',
  'estagios deve ter até 20 nomes e incluir fechado e perdido': 'estagios must have up to 20 names and include fechado and perdido',
  'motivos_perda deve ter até 12 nomes curtos': 'motivos_perda must have up to 12 short names', 'receita deve informar tipo, unidade e base': 'receita must include tipo, unidade, and base',
  'tipo da receita deve ser bruta, liquida ou comissao': 'revenue tipo must be bruta, liquida, or comissao', 'unidade da receita invalida': 'invalid revenue unidade',
  'base da receita deve ter de 1 a 100 caracteres': 'revenue base must have 1 to 100 characters', 'maturacao_percentil deve ser 80 ou 90': 'maturacao_percentil must be 80 or 90',
  'moeda da receita deve ser um código ISO 4217 que existe (BRL, USD, EUR…)': 'revenue currency must be an existing ISO 4217 code (BRL, USD, EUR…)',
  'moeda da receita deve ter 2 casas decimais (BRL, USD, EUR…)': 'revenue currency must have 2 decimal places (BRL, USD, EUR…)',
  'envie um objeto': 'send an object', 'use 1 a 100 letras, números ou . _ : / - (sem e-mail ou nome)': 'use 1 to 100 letters, numbers, or . _ : / - (no email or name)',
  'não está configurado': 'is not configured', 'use AAAA-MM-DD': 'use YYYY-MM-DD', 'é obrigatória para fechado e perdido': 'is required for won and lost deals',
  'fechamento no futuro: use a data em que fechou': 'close date in the future: use the date it closed',
  'use data ISO (AAAA-MM-DDTHH:MM:SSZ)': 'use an ISO date (YYYY-MM-DDTHH:MM:SSZ)', 'no futuro: confira o relógio ou o fuso do CRM': 'in the future: check the CRM clock or time zone',
  'fechado exige número de 0 a menos de 1e12': 'won deals need a number from 0 to less than 1e12', 'use um número de 0 a menos de 1e12': 'use a number from 0 to less than 1e12',
  'use campanha ou canal': 'use campaign or channel', 'informe exatamente uma campanha ou um canal válido': 'enter exactly one valid campaign or channel',
  'use uma lista de até 50 códigos': 'use a list of up to 50 codes', 'cada item deve ter codigo e data': 'each item needs codigo and data',
  'use codigo|AAAA-MM-DD': 'use code|YYYY-MM-DD'
};
// motivos com valor no fim ("dígito verificador incorreto: abc"): traduz o começo e mantém o valor
const PREFIXOS_EN: [string, string][] = [['dígito verificador incorreto: ', 'incorrect check digit: '], ['formato inválido: ', 'invalid format: '],
  ['no futuro: ', 'in the future: '], ['repetido com datas diferentes: ', 'repeated with different dates: '], ['codigo inválido: ', 'invalid code: '],
  ['valores diferentes em ', 'different values in '],
  ['utm_campaign ambígua (igual a outra sem maiúscula, acento, espaço, "-" e "_"; use a que existe ou outro nome): ',
    'ambiguous utm_campaign (same as another ignoring case, accents, spaces, "-" and "_"; use the existing one or another name): ']];
export function erroEmIngles(msg: string): string {
  if (ERROS_EN[msg]) return ERROS_EN[msg];
  for (const [pt, en] of PREFIXOS_EN) if (msg.startsWith(pt)) return en + msg.slice(pt.length).replace(/ e /g, ' and ');
  const i = msg.indexOf(': ');
  if (i > 0) { const resto = erroEmIngles(msg.slice(i + 2)); if (resto !== msg.slice(i + 2)) return msg.slice(0, i).replace('data do codigo', 'code date') + ': ' + resto; }
  return msg;
}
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
  regra: 'conversao' | 'lcp' | 'erro' | 'campanha_sem_visita' | 'campanha_sem_contato' | 'retorno_baixo'; chave: string; dias: number; n: number;
  de?: number | null; para?: number | null; n_anterior?: number; caminho?: string; mensagem?: string; fonte?: string | null;
  campanha?: string; investimento?: number; receita?: number; retorno?: number; esperado?: number; moeda?: string; desde?: string; ate?: string;
};
// Contra SSRF, em duas camadas: ao salvar, o endereço escrito (nunca a própria máquina nem os metadados da nuvem);
// ao enviar (envio real e "Enviar teste"), o IP para onde o nome resolve (destinoWebhook, abaixo).
const INTERNO = /^(localhost|.+\.localhost|metadata\.google\.internal|0\.0\.0\.0|127(\.\d+){3}|169\.254(\.\d+){2}|\[(::1?|::ffff:.*|fe80:.*|fd00:ec2::254)\])\.?$/;
export const urlValida = (u: string) => {
  try { const x = new URL(u); return u.length <= 500 && /^https?:$/.test(x.protocol) && !INTERNO.test(x.hostname); } catch { return false; }
};
const ABA_ALERTA = { conversao: 'conversao', lcp: 'qualidade', erro: 'qualidade', campanha_sem_visita: 'campanhas', campanha_sem_contato: 'campanhas', retorno_baixo: 'campanhas' };
// Mensagem e página do erro vêm do navegador de quem visita (qualquer um pode inventar): no texto, sem menção
// (@everyone, <!channel>), sem link disfarçado ([texto](endereço), <endereço|texto>) e sem bloco de código.
const solto = (s: unknown) => String(s ?? '').replace(/[<>&@[\]`]/g, ' ').replace(/\s+/g, ' ').trim();
const virgula = (n: number, casas: number) => n.toFixed(casas).replace('.', ',');
const dinheiroTexto = (n: number | undefined, moeda = 'BRL') => { try { return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: moeda }).format(n ?? 0); } catch { return `${moeda} ${virgula(n ?? 0, 2)}`; } };
const diaBr = (d?: string) => d ? d.split('-').reverse().join('/') : '?';
export function mensagemAlertas(projeto: string, alertas: Alerta[], painel?: string | null) {
  const frase = (a: Alerta) => a.regra === 'conversao'
    ? `Conversão caiu de ${virgula(a.de!, 1)}% para ${virgula(a.para!, 1)}% (últimos ${a.dias} dias: ${a.n} visitas; ${a.dias} dias antes: ${a.n_anterior}).`
    : a.regra === 'lcp'
    ? `Página lenta: ${solto(a.caminho)} carrega em ${virgula(a.para! / 1000, 1)} s (LCP p75, bom até 2,5 s)` +
      `${a.de != null ? `; antes, ${virgula(a.de / 1000, 1)} s` : ''}. ${a.n} medições em ${a.dias} dias.`
    : a.regra === 'erro'
    ? `Erro novo de JavaScript em ${solto(a.caminho)}: "${solto(a.mensagem)}"${a.fonte ? ` (${solto(a.fonte)})` : ''}, em ${a.n} visitas.`
    : a.regra === 'campanha_sem_visita'
    ? `Campanha "${solto(a.campanha)}": ${dinheiroTexto(a.investimento, a.moeda)} investidos e nenhuma visita com ela em ${a.dias} dias. O link está etiquetado (utm_campaign)?`
    : a.regra === 'campanha_sem_contato'
    ? `Campanha "${solto(a.campanha)}": ${a.n} visitas e nenhum contato em ${a.dias} dias (pela taxa do resto do site, o esperado seria ${virgula(a.esperado ?? 0, 1)}). ${dinheiroTexto(a.investimento, a.moeda)} investidos.`
    : `Campanha "${solto(a.campanha)}": receita atribuída (${dinheiroTexto(a.receita, a.moeda)}) menor que o investimento registrado (${dinheiroTexto(a.investimento, a.moeda)}), ` +
      `${virgula(Math.floor((a.retorno ?? 0) * 100 + 1e-9) / 100, 2)} por 1 investido, ${a.n} negócios ganhos, visitas de ${diaBr(a.desde)} a ${diaBr(a.ate)} (safra madura).`;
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
// Classifica um IP: 'proibido' (a própria máquina, link-local e metadados da nuvem, multicast), 'interno' (rede
// privada: 10/8, 172.16/12, 192.168/16, 100.64/10, fc00::/7) ou 'publico'. IPv4 dentro de IPv6 (::ffff:…) vale o IPv4.
export function tipoIp(ip: string): 'proibido' | 'interno' | 'publico' {
  const x = ip.toLowerCase().replace(/^\[|\]$/g, '');
  const v4 = x.match(/^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 127 || (a === 169 && b === 254) || a >= 224) return 'proibido';
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return 'interno';
    return 'publico';
  }
  const m = x.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);   // ::ffff:7f00:1 = 127.0.0.1
  if (m) return tipoIp([parseInt(m[1], 16) >> 8, parseInt(m[1], 16) & 255, parseInt(m[2], 16) >> 8, parseInt(m[2], 16) & 255].join('.'));
  if (x === '::' || x === '::1' || /^fe[89ab]/.test(x) || /^ff/.test(x) || x === 'fd00:ec2::254') return 'proibido';
  if (/^f[cd]/.test(x)) return 'interno';
  return x.includes(':') ? 'publico' : 'proibido';   // o que não é IP reconhecível não passa
}
type Resolver = (host: string) => Promise<string[]>;
const resolverDns: Resolver | null = (globalThis as any).Deno?.resolveDns
  ? async (host) => (await Promise.all((['A', 'AAAA'] as const).map((t) => (globalThis as any).Deno.resolveDns(host, t)
    .catch((e: Error) => e?.name === 'NotFound' ? [] : Promise.reject(e))))).flat()
  : null;
// Destino do webhook no momento do envio: o nome é resolvido e TODOS os IPs precisam passar. Rede interna só com
// WEBHOOK_REDE_INTERNA=1 (o compose da VPS liga, para o n8n no mesmo Docker: http://n8n:5678/…); no Supabase, desligada.
// Devolve null se pode enviar, ou o motivo.
// ponytail: o fetch resolve o nome de novo (um DNS que muda entre as duas consultas passa); fechar isso pede fixar o IP
// na conexão. Só quem tem a chave do relatório salva o webhook.
export async function destinoWebhook(webhook: string, internaLiberada: boolean, resolver: Resolver | null = resolverDns): Promise<string | null> {
  if (!urlValida(webhook)) return 'destino do webhook inválido';
  const host = new URL(webhook).hostname.replace(/\.$/, '');
  const literal = /^\[.*\]$|^[\d.]+$/.test(host);
  if (!literal && !resolver) return null;   // sem como resolver (runtime sem DNS): fica a checagem do endereço escrito
  let ips: string[];
  try { ips = literal ? [host] : await resolver!(host); } catch { return 'destino do webhook não resolveu'; }
  if (!ips.length) return 'destino do webhook não resolveu';
  const tipos = ips.map(tipoIp);
  if (tipos.includes('proibido')) return 'destino do webhook não permitido: a própria máquina ou a rede da nuvem';
  if (tipos.includes('interno') && !internaLiberada) return 'destino do webhook na rede interna: ligue WEBHOOK_REDE_INTERNA=1 no servidor para permitir';
  return null;
}
const redeInternaLiberada = () => (globalThis as any).Deno?.env.get('WEBHOOK_REDE_INTERNA') === '1';
// Envia o alerta; destino recusado vira erro com o motivo (o "Enviar teste" mostra; a verificação automática registra)
export async function enviarAlertas(webhook: string, corpo: unknown, resolver: Resolver | null = resolverDns) {
  const motivo = await destinoWebhook(webhook, redeInternaLiberada(), resolver);   // vale também para o que já estava salvo
  if (motivo) throw new Error(motivo);
  const r = await fetch(webhook, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(10_000),
    redirect: 'error',   // um endereço público não pode redirecionar o envio para dentro da rede
  });
  await r.body?.cancel();
  return r.ok;
}
