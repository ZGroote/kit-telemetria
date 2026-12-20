// Investimento puxado do Meta Ads e do Google Ads: o kit só LÊ quanto cada campanha gastou por dia e lança como
// investimento (o mesmo das Configurações), sem digitar. Nada sai do kit para a Meta ou o Google.
// Chaves ficam em segredos das funções (nunca no banco nem no painel):
//   META_ANUNCIOS=projeto:act_123:TOKEN[,projeto2:act_456:TOKEN2]      (token de usuário do sistema com ads_read)
//   GOOGLE_ANUNCIOS=projeto:1234567890[,projeto2:...]                    (ID da conta, só números)
//   GOOGLE_ADS_DEV_TOKEN, GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET, GOOGLE_ADS_REFRESH_TOKEN e, com conta de
//   administrador (MCC), GOOGLE_ADS_LOGIN_CUSTOMER_ID.
// Par: a campanha do anúncio casa com a do kit quando o nome dela é o utm_campaign da campanha do kit, sem diferença
// de maiúscula, acento nem entre espaço, "-" e "_" ("Black Friday" = black-friday). Use {{campaign.name}} no utm_campaign dos anúncios da Meta para casar sozinho.

export type Plataforma = 'meta' | 'google';
export type Gasto = { plataforma: Plataforma; id: string; nome: string; dia: string; valor: number; moeda: string };
export type CampanhaKit = { id: number; utm_campaign: string | null; inicio?: string };
export type Lancamento = { id: number; campanha: number; inicio: string; fim: string; valor: number; lancado_por: string };
export type Contas = { meta?: { conta: string; token: string }; google?: { cliente: string } };

export const nomeCampanha = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[\s_-]+/g, '-');
export const META_VERSAO = 'v27.0';
export const GOOGLE_VERSAO = 'v26';
export const LANCADO_POR: Record<Plataforma, string> = { meta: 'Meta Ads (automático)', google: 'Google Ads (automático)' };
const DIAS_PARA_TRAS = 7;   // a Meta e o Google ainda ajustam o gasto dos últimos dias; mais que isso não muda

// Lê os segredos de um projeto. Entrada malformada é ignorada (o painel mostra "não configurado").
export function contasDoProjeto(projeto: string, env: (k: string) => string | undefined): Contas {
  const achar = (v: string | undefined) => (v ?? '').split(',').map((x) => x.trim()).find((x) => x.startsWith(projeto + ':'))?.slice(projeto.length + 1);
  const c: Contas = {};
  const m = achar(env('META_ANUNCIOS'))?.match(/^(act_\d+):(\S+)$/);
  if (m) c.meta = { conta: m[1], token: m[2] };
  const g = achar(env('GOOGLE_ANUNCIOS'))?.replace(/-/g, '');
  if (g && /^\d{6,12}$/.test(g) && ['GOOGLE_ADS_DEV_TOKEN', 'GOOGLE_ADS_CLIENT_ID', 'GOOGLE_ADS_CLIENT_SECRET', 'GOOGLE_ADS_REFRESH_TOKEN'].every((k) => env(k))) c.google = { cliente: g };
  return c;
}

const MAX_DIAS = 90;   // até onde a importação volta para recuperar o que ficou sem conferir
// Janela: os últimos 7 dias completos (até ontem, no fuso do projeto que vem de quem chama). Com pendência de uma
// plataforma (pane, conta ligada agora), volta até o primeiro dia pendente, no máximo 90 dias; na primeira importação
// (nada conferido ainda), até o início da campanha mais antiga com utm_campaign, também no máximo 90 dias.
export function janelaAnuncios(hoje: string, pendente?: { ja: boolean; desde: string | null } | null, inicioMaisAntigo?: string | null) {
  const dia = (n: number) => new Date(Date.parse(`${hoje}T00:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
  const limite = dia(MAX_DIAS);
  let desde = dia(DIAS_PARA_TRAS);
  const antes = pendente?.ja ? pendente.desde : pendente ? inicioMaisAntigo : null;
  if (antes && antes < desde) desde = antes < limite ? limite : antes;
  return { desde, ate: dia(1) };
}

type Buscar = typeof fetch;
async function json(r: Response, quem: string) {
  const corpo = await r.json().catch(() => null);
  // a mensagem da plataforma ajuda a achar o erro (token vencido, conta errada); nunca ecoa o token
  if (!r.ok) {
    const e = corpo?.error;   // Meta e Google Ads: { error: { message } }; login do Google: { error: 'invalid_grant', error_description }
    const msg = typeof e === 'string' ? [e, corpo.error_description].filter(Boolean).join(': ') : e?.message ?? e?.status ?? '';
    throw new Error(`${quem}: ${r.status} ${String(msg).slice(0, 2000)}`.trim());   // corta em 300 depois de tirar segredos
  }
  return corpo;
}

export async function gastoMeta(conta: string, token: string, desde: string, ate: string, buscar: Buscar = fetch): Promise<Gasto[]> {
  const q = new URLSearchParams({ level: 'campaign', fields: 'campaign_id,campaign_name,spend,account_currency', time_increment: '1',
    time_range: JSON.stringify({ since: desde, until: ate }), limit: '500' });
  let url: string | null = `https://graph.facebook.com/${META_VERSAO}/${conta}/insights?${q}`;
  const saida: Gasto[] = [];
  for (let paginas = 0; url && paginas < 50; paginas++) {
    // token no cabeçalho, não na URL (não aparece em log de proxy)
    const d = await json(await buscar(url, { headers: { Authorization: `Bearer ${token}` } }), 'Meta');
    for (const x of d.data ?? []) saida.push({ plataforma: 'meta', id: String(x.campaign_id), nome: String(x.campaign_name ?? ''), dia: String(x.date_start), valor: Number(x.spend) || 0, moeda: String(x.account_currency ?? '') });
    url = d.paging?.next ?? null;
  }
  // parar antes da última página deixaria dias somados pela metade: sem todas, nada é lançado nem conferido
  if (url) throw new Error('Meta: resposta com mais de 50 páginas; a janela não foi conferida');
  return saida;
}

export async function gastoGoogle(cliente: string, env: (k: string) => string | undefined, desde: string, ate: string, buscar: Buscar = fetch): Promise<Gasto[]> {
  const tk = await json(await buscar('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: env('GOOGLE_ADS_CLIENT_ID')!, client_secret: env('GOOGLE_ADS_CLIENT_SECRET')!, refresh_token: env('GOOGLE_ADS_REFRESH_TOKEN')! }) }), 'Google (login)');
  const headers: Record<string, string> = { 'content-type': 'application/json', authorization: `Bearer ${tk.access_token}`, 'developer-token': env('GOOGLE_ADS_DEV_TOKEN')! };
  const mcc = env('GOOGLE_ADS_LOGIN_CUSTOMER_ID')?.replace(/-/g, '');
  if (mcc) headers['login-customer-id'] = mcc;
  // datas já validadas (AAAA-MM-DD), entram na consulta sem risco
  const query = `SELECT campaign.id, campaign.name, segments.date, metrics.cost_micros, customer.currency_code FROM campaign WHERE segments.date BETWEEN '${desde}' AND '${ate}' AND metrics.cost_micros > 0`;
  const saida: Gasto[] = [];
  let pagina: string | undefined;
  for (let n = 0; n < 50; n++) {
    const d = await json(await buscar(`https://googleads.googleapis.com/${GOOGLE_VERSAO}/customers/${cliente}/googleAds:search`,
      { method: 'POST', headers, body: JSON.stringify(pagina ? { query, pageToken: pagina } : { query }) }), 'Google Ads');
    for (const x of d.results ?? []) saida.push({ plataforma: 'google', id: String(x.campaign?.id), nome: String(x.campaign?.name ?? ''), dia: String(x.segments?.date),
      valor: Math.round(Number(x.metrics?.costMicros ?? 0) / 1e4) / 100, moeda: String(x.customer?.currencyCode ?? '') });
    pagina = d.nextPageToken;
    if (!pagina) return saida;
  }
  throw new Error('Google Ads: resposta com mais de 50 páginas; a janela não foi conferida');
}

// O que lançar: um lançamento por campanha do kit e dia, somando as campanhas do anúncio que casam com ela.
// Valor igual ao já lançado: nada. Diferente: corrige (substitui), com motivo. Dia com lançamento manual da mesma
// campanha: não lança (contaria duas vezes) e avisa.
export function planoAnuncios(plataforma: Plataforma, gastos: Gasto[], campanhas: CampanhaKit[], lancamentos: Lancamento[], moeda: string) {
  const outra = gastos.find((g) => g.moeda && g.moeda !== moeda);
  if (outra) return { lancar: [], sem_par: [], manuais: [], casadas: [], erro: `a conta de anúncios está em ${outra.moeda} e o projeto em ${moeda}` };
  const porUtm = new Map(campanhas.filter((c) => c.utm_campaign).map((c) => [nomeCampanha(c.utm_campaign!), c.id]));
  const somas = new Map<string, number>(), semPar = new Set<string>(), casadas = new Set<number>();
  for (const g of gastos) {
    const c = porUtm.get(nomeCampanha(g.nome));
    if (c == null) { if (g.valor > 0) semPar.add(g.nome || g.id); continue; }
    casadas.add(c);
    const k = `${c}|${g.dia}`;
    somas.set(k, Math.round(((somas.get(k) ?? 0) + g.valor) * 100) / 100);
  }
  const meu = LANCADO_POR[plataforma];
  const lancar: { campanha: number; dia: string; valor: number; chave: string; substitui: number | null }[] = [];
  const manuais = new Set<string>();
  for (const [k, valor] of somas) {
    const [cs, dia] = k.split('|'), campanha = Number(cs);
    const doDia = lancamentos.filter((l) => l.campanha === campanha && l.inicio <= dia && l.fim >= dia);
    if (doDia.some((l) => !Object.values(LANCADO_POR).includes(l.lancado_por))) { manuais.add(dia); continue; }
    const antes = doDia.find((l) => l.lancado_por === meu && l.inicio === dia && l.fim === dia);
    if (antes && Number(antes.valor) === valor) continue;
    if (!antes && valor === 0) continue;
    lancar.push({ campanha, dia, valor, chave: `${plataforma}:${campanha}:${dia}:${valor.toFixed(2)}:${antes?.id ?? 0}`, substitui: antes?.id ?? null });
  }
  lancar.sort((a, b) => a.dia.localeCompare(b.dia) || a.campanha - b.campanha);
  return { lancar, sem_par: [...semPar].sort(), manuais: [...manuais].sort(), casadas: [...casadas].sort((a, b) => a - b), erro: null as string | null };
}

// Erro de acesso (token vencido, revogado ou sem permissão): o painel diz para trocar o segredo, não para esperar
export const CREDENCIAL_RE = /\b(401|403)\b|OAuth|invalid_grant|invalid_token|expired|revoked|UNAUTHENTICATED|PERMISSION_DENIED|\(#?190\)|code 190/i;
// Puxa, lança e guarda o resultado (o painel mostra). Uma plataforma com erro não segura a outra.
// deno-lint-ignore no-explicit-any
type Banco = any;
export async function importarAnuncios(db: Banco, projeto: string, hoje: string, env: (k: string) => string | undefined, buscar: Buscar = fetch) {
  const contas = contasDoProjeto(projeto, env);
  const { desde, ate } = janelaAnuncios(hoje);
  const resultado: Record<string, unknown> = { em: new Date().toISOString(), desde, ate };
  if (!contas.meta && !contas.google) return resultado;
  // só rpc: o cliente do servidor da VPS (servidor/supabase-pg.ts) não tem os filtros do PostgREST
  const { data: d, error: erro } = await db.rpc('anuncios_dados', { p_projeto: projeto, p_desde: new Date(Date.parse(`${hoje}T00:00:00Z`) - MAX_DIAS * 864e5).toISOString().slice(0, 10), p_ate: ate });   // lançamentos até onde a janela pode voltar
  if (erro) throw erro;
  const moeda = d.moeda ?? 'BRL', campanhas: CampanhaKit[] = d.campanhas ?? [], lancamentos = (d.lancamentos ?? []).map((x: Lancamento) => ({ ...x, valor: Number(x.valor) }));
  const inicios = campanhas.filter((c) => c.utm_campaign && c.inicio).map((c) => String(c.inicio)).sort();
  for (const plataforma of ['meta', 'google'] as const) {
    if (!contas[plataforma]) continue;
    try {
      const { data: pend, error: ep } = await db.rpc('anuncios_pendente', { p_projeto: projeto, p_fonte: plataforma, p_lancado_por: LANCADO_POR[plataforma] });
      if (ep) throw ep;
      const { desde } = janelaAnuncios(hoje, pend, inicios[0] ?? null);
      const gastos = plataforma === 'meta' ? await gastoMeta(contas.meta!.conta, contas.meta!.token, desde, ate, buscar)
        : await gastoGoogle(contas.google!.cliente, env, desde, ate, buscar);
      const plano = planoAnuncios(plataforma, gastos, campanhas, lancamentos, moeda);
      if (plano.erro) { resultado[plataforma] = { erro: plano.erro }; continue; }
      let lancados = 0;
      for (const x of plano.lancar) {
        const { error } = await db.rpc('investimento_lancar_em', { p_moeda: moeda, p_projeto: projeto, p_campanha: x.campanha, p_inicio: x.dia, p_fim: x.dia,
          p_valor: x.valor, p_lancado_por: LANCADO_POR[plataforma], p_substitui: x.substitui,
          p_motivo: x.substitui ? `valor atualizado pelo ${plataforma === 'meta' ? 'Meta' : 'Google'} Ads` : null, p_chave: x.chave });
        if (error) throw error;
        lancados++;
      }
      // todas as páginas vieram e tudo foi lançado: a janela inteira fica conferida (dia sem gasto = zero comprovado)
      const { error: ec } = await db.rpc('investimento_conferir', { p_projeto: projeto, p_fonte: plataforma, p_lancado_por: LANCADO_POR[plataforma],
        p_desde: desde, p_ate: ate, p_campanhas: plano.casadas });
      if (ec) throw ec;
      resultado[plataforma] = { desde, campanhas: new Set(gastos.map((g) => g.id)).size, lancados, sem_par: plano.sem_par.slice(0, 20), dias_com_manual: plano.manuais };
    } catch (err) {
      // o texto vai para o banco e para o painel: tira qualquer segredo que a plataforma tenha ecoado
      const segredos = [contas.meta?.token, ...['GOOGLE_ADS_DEV_TOKEN', 'GOOGLE_ADS_CLIENT_SECRET', 'GOOGLE_ADS_REFRESH_TOKEN'].map(env)].filter((x): x is string => !!x && x.length >= 6);
      const msg = segredos.reduce((m, x) => m.replaceAll(x, '[segredo]'), String((err as Error).message ?? err)).slice(0, 300);
      resultado[plataforma] = { erro: msg, credencial: CREDENCIAL_RE.test(msg) };
    }
  }
  const { error } = await db.rpc('anuncios_salvar', { p_projeto: projeto, p_resultado: resultado });
  if (error) throw error;
  return resultado;
}
