// Investimento puxado do Meta Ads e do Google Ads: o kit só LÊ quanto cada campanha gastou por dia e lança como
// investimento (o mesmo das Configurações), sem digitar. Nada sai do kit para a Meta ou o Google.
// Chaves ficam em segredos das funções (nunca no banco nem no painel):
//   META_ANUNCIOS=projeto:act_123:TOKEN[,projeto2:act_456:TOKEN2]      (token de usuário do sistema com ads_read)
//   GOOGLE_ANUNCIOS=projeto:1234567890[,projeto2:...]                    (ID da conta, só números)
//   GOOGLE_ADS_DEV_TOKEN, GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET, GOOGLE_ADS_REFRESH_TOKEN e, com conta de
//   administrador (MCC), GOOGLE_ADS_LOGIN_CUSTOMER_ID.
// Par: a campanha do anúncio fica ligada à do kit pelo ID dela na plataforma e na conta (anuncio_vinculos). Sem
// vínculo, compara os nomes da janela com as UTMs (resolverCampanha), antes de lançar qualquer dia daquele ID.
// Destino em disputa fica para revisão; dá para ligar à mão no painel. Renomear um anúncio ligado não muda o destino.
import { resolverCampanha } from './regras.ts';

export type Plataforma = 'meta' | 'google';
export type Gasto = { plataforma: Plataforma; conta: string; id: string; nome: string; dia: string; valor: number; moeda: string };
export type Vinculo = { plataforma: Plataforma; conta: string; externo: string; campanha: number };
export type CampanhaKit = { id: number; utm_campaign: string | null; inicio?: string };
export type Lancamento = { id: number; campanha: number; inicio: string; fim: string; valor: number; lancado_por: string; conta?: string | null };
export type Contas = { meta?: { conta: string; token: string }; google?: { cliente: string } };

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
  const antes = [pendente?.desde, pendente && !pendente.ja ? inicioMaisAntigo : null]
    .filter((d): d is string => !!d).sort()[0];
  if (antes && antes < desde) desde = antes < limite ? limite : antes;
  return { desde, ate: dia(1) };
}

type Buscar = typeof fetch;
export async function json(r: Response, quem: string) {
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
    for (const x of d.data ?? []) saida.push({ plataforma: 'meta', conta, id: String(x.campaign_id ?? ''), nome: String(x.campaign_name ?? ''), dia: String(x.date_start), valor: Number(x.spend) || 0, moeda: String(x.account_currency ?? '') });
    url = d.paging?.next ?? null;
  }
  // parar antes da última página deixaria dias somados pela metade: sem todas, nada é lançado nem conferido
  if (url) throw new Error('Meta: resposta com mais de 50 páginas; a janela não foi conferida');
  return saida;
}

// login no Google pelo refresh token; também usado no envio de conversões (conversoes.ts)
export async function tokenGoogle(env: (k: string) => string | undefined, buscar: Buscar = fetch): Promise<string> {
  const tk = await json(await buscar('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: env('GOOGLE_ADS_CLIENT_ID')!, client_secret: env('GOOGLE_ADS_CLIENT_SECRET')!, refresh_token: env('GOOGLE_ADS_REFRESH_TOKEN')! }) }), 'Google (login)');
  return tk.access_token;
}
export async function gastoGoogle(cliente: string, env: (k: string) => string | undefined, desde: string, ate: string, buscar: Buscar = fetch): Promise<Gasto[]> {
  const headers: Record<string, string> = { 'content-type': 'application/json', authorization: `Bearer ${await tokenGoogle(env, buscar)}`, 'developer-token': env('GOOGLE_ADS_DEV_TOKEN')! };
  const mcc = env('GOOGLE_ADS_LOGIN_CUSTOMER_ID')?.replace(/-/g, '');
  if (mcc) headers['login-customer-id'] = mcc;
  // datas já validadas (AAAA-MM-DD), entram na consulta sem risco
  const query = `SELECT campaign.id, campaign.name, segments.date, metrics.cost_micros, customer.currency_code FROM campaign WHERE segments.date BETWEEN '${desde}' AND '${ate}' AND metrics.cost_micros > 0`;
  const saida: Gasto[] = [];
  let pagina: string | undefined;
  for (let n = 0; n < 50; n++) {
    const d = await json(await buscar(`https://googleads.googleapis.com/${GOOGLE_VERSAO}/customers/${cliente}/googleAds:search`,
      { method: 'POST', headers, body: JSON.stringify(pagina ? { query, pageToken: pagina } : { query }) }), 'Google Ads');
    for (const x of d.results ?? []) saida.push({ plataforma: 'google', conta: cliente, id: String(x.campaign?.id ?? ''), nome: String(x.campaign?.name ?? ''), dia: String(x.segments?.date),
      valor: Math.round(Number(x.metrics?.costMicros ?? 0) / 1e4) / 100, moeda: String(x.customer?.currencyCode ?? '') });
    pagina = d.nextPageToken;
    if (!pagina) return saida;
  }
  throw new Error('Google Ads: resposta com mais de 50 páginas; a janela não foi conferida');
}

type Pendente = { conta: string; id: string; nome: string; valor: number; candidatos?: number[] };
type GastoPendente = { externo: string; dia: string; centavos: number; candidatos: number[]; nome: string };
// A chave espelha a PK de anuncio_vinculos dentro do projeto. A tupla preserva os limites de cada campo.
const chaveAnuncio = (plataforma: Plataforma, conta: string, id: string) => JSON.stringify([plataforma, conta, id]);
const chaveDestino = (conta: string, campanha: number) => JSON.stringify([conta, campanha]);

// Um lançamento por campanha do kit e dia na conta consultada. Vínculos existentes prevalecem e podem compartilhar
// o destino. Para novos vínculos, cada destino aceita no máximo um ID externo por conta da plataforma.
export function planoAnuncios(plataforma: Plataforma, gastos: Gasto[], campanhas: CampanhaKit[], lancamentos: Lancamento[], moeda: string,
  vinculos: Vinculo[] = [], apelidos: { chave: string; campanha: number }[] = [], janela: { desde: string; ate: string } | null = null, conta?: string,
  ignorados: ReadonlySet<string> = new Set<string>()) {
  const linhas = gastos.filter((g) => g.plataforma === plataforma && (!conta || g.conta === conta));
  const outra = linhas.map((g) => g.moeda).filter((m) => m && m !== moeda).sort()[0];
  const erro = outra ? `a conta de anúncios está em ${outra} e o projeto em ${moeda}`
    : linhas.some((g) => !g.id.trim()) ? 'a plataforma retornou gasto sem ID de campanha' : null;
  const gastos_pendentes: GastoPendente[] = [];
  if (erro) return { lancar: [], sem_par: [], manuais: [], casadas: [], vincular: [], ambiguos: [], sem_vinculo: [], gastos_pendentes, erro };
  const ligados = vinculos.filter((v) => v.plataforma === plataforma);
  const ligado = new Map(ligados.map((v) => [chaveAnuncio(v.plataforma, v.conta, v.externo), Number(v.campanha)]));
  const destinos = new Map<string, number>();
  for (const v of ligados) destinos.set(chaveDestino(v.conta, Number(v.campanha)), 1);
  const grupos = new Map<string, Gasto[]>();
  for (const g of linhas) {
    const chave = chaveAnuncio(g.plataforma, g.conta, g.id);
    const grupo = grupos.get(chave) ?? [];
    grupo.push(g);
    grupos.set(chave, grupo);
  }
  const anuncios = [...grupos.keys()].sort().map((chave) => {
    const dias = grupos.get(chave)!;
    const { conta, id } = dias[0];
    const ignorado = ignorados.has(id);
    const nomes = [...new Set(dias.map((g) => g.nome).filter(Boolean))].sort();
    const salvo = ligado.get(chave);
    const candidatos = salvo == null && !ignorado ? [...new Set(nomes.flatMap((nome) => {
      const r = resolverCampanha(nome, campanhas, apelidos);
      return r.campanha == null ? r.candidatos : [r.campanha];
    }))].sort((a, b) => a - b) : [];
    const destino = candidatos.length === 1 ? chaveDestino(conta, candidatos[0]) : null;
    if (destino != null) destinos.set(destino, (destinos.get(destino) ?? 0) + 1);
    return { dias, conta, id, nome: nomes[0] ?? '', salvo, candidatos, destino, ignorado };
  });
  const somas = new Map<string, number>(), semPar = new Set<string>(), casadas = new Set<number>();
  const vincular: { conta: string; externo: string; nome: string; campanha: number }[] = [], pendentes: Pendente[] = [];
  for (const { dias, conta, id, nome, salvo, candidatos, destino, ignorado } of anuncios) {
    const c = ignorado ? null : salvo ?? (destino != null && destinos.get(destino) === 1 ? candidatos[0] : null);
    if (c == null) {
      const porDia = new Map<string, number>();
      for (const g of dias) porDia.set(g.dia, (porDia.get(g.dia) ?? 0) + Math.round(g.valor * 100));
      let totalCentavos = 0;
      for (const dia of [...porDia.keys()].sort()) {
        const centavos = porDia.get(dia)!;
        if (centavos !== 0) gastos_pendentes.push({ externo: id, dia, centavos, candidatos, nome });
        totalCentavos += centavos;
      }
      if (ignorado) continue;
      const valor = totalCentavos / 100;
      if (valor > 0) semPar.add(nome || id);
      if (valor > 0 || candidatos.length) pendentes.push({ conta, id, nome, valor, ...(candidatos.length ? { candidatos } : {}) });
      continue;
    }
    if (salvo == null) vincular.push({ conta, externo: id, nome, campanha: c });
    casadas.add(c);
    for (const g of dias) {
      const k = `${c}|${g.dia}`;
      somas.set(k, (somas.get(k) ?? 0) + Math.round(g.valor * 100));
    }
  }
  const meu = LANCADO_POR[plataforma];
  const destaConta = (l: Lancamento) => l.lancado_por === meu && (!conta || !l.conta || l.conta === conta);
  // lançamento automático desta plataforma, num dia buscado agora, que ela não informa mais (vínculo trocado, campanha
  // sem gasto): o valor certo é zero. Sem isto, religar levava o gasto para a nova e deixava a antiga com o mesmo valor
  // (dobrava o total, auditoria G05/G06); a plataforma só omite a linha, não manda zero (G03)
  if (janela) for (const l of lancamentos) {
    if (!destaConta(l) || l.inicio !== l.fim || l.inicio < janela.desde || l.inicio > janela.ate || (!Number(l.valor) && l.conta)) continue;
    const k = `${l.campanha}|${l.inicio}`;
    if (!somas.has(k)) somas.set(k, 0);
  }
  const lancar: { campanha: number; dia: string; valor: number; chave: string; substitui: number | null }[] = [];
  const manuais = new Set<string>();
  for (const [k, centavos] of somas) {
    const [cs, dia] = k.split('|'), campanha = Number(cs), valor = centavos / 100;
    const doDia = lancamentos.filter((l) => l.campanha === campanha && l.inicio <= dia && l.fim >= dia);
    if (doDia.some((l) => !Object.values(LANCADO_POR).includes(l.lancado_por))) { manuais.add(dia); continue; }
    const antes = doDia.find((l) => destaConta(l) && l.inicio === dia && l.fim === dia);
    if (antes && Number(antes.valor) === valor && (!conta || antes.conta === conta)) continue;
    if (!antes && valor === 0) continue;
    const fonte = conta ? `${plataforma}:${conta}` : plataforma;
    lancar.push({ campanha, dia, valor, chave: `${fonte}:${campanha}:${dia}:${valor.toFixed(2)}:${antes?.id ?? 0}`, substitui: antes?.id ?? null });
  }
  lancar.sort((a, b) => a.dia.localeCompare(b.dia) || a.campanha - b.campanha);
  pendentes.sort((a, b) => b.valor - a.valor || a.nome.localeCompare(b.nome));
  return { lancar, sem_par: [...semPar].sort(), manuais: [...manuais].sort(), casadas: [...casadas].sort((a, b) => a - b), vincular,
    ambiguos: pendentes.filter((p) => p.candidatos), sem_vinculo: pendentes.filter((p) => !p.candidatos), gastos_pendentes, erro };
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
  const limite = new Date(Date.parse(`${hoje}T00:00:00Z`) - MAX_DIAS * 864e5).toISOString().slice(0, 10);
  const { data: d, error: erro } = await db.rpc('anuncios_dados', { p_projeto: projeto, p_desde: limite, p_ate: ate });
  if (erro) throw erro;
  const moeda = d.moeda ?? 'BRL', campanhas: CampanhaKit[] = d.campanhas ?? [], lancamentos = (d.lancamentos ?? []).map((x: Lancamento) => ({ ...x, valor: Number(x.valor) }));
  const vinculos: Vinculo[] = d.vinculos ?? [], apelidos = d.apelidos ?? [];
  const inicios = campanhas.filter((c) => c.utm_campaign && c.inicio).map((c) => String(c.inicio)).sort();
  for (const plataforma of ['meta', 'google'] as const) {
    if (!contas[plataforma]) continue;
    try {
      const conta = plataforma === 'meta' ? contas.meta!.conta : contas.google!.cliente;
      const { data: pend, error: ep } = await db.rpc('anuncios_pendente', { p_projeto: projeto, p_fonte: plataforma,
        p_lancado_por: LANCADO_POR[plataforma], p_conta: conta, p_limite: limite });
      if (ep) throw ep;
      const { desde } = janelaAnuncios(hoje, pend, inicios[0] ?? null);
      const gastos = plataforma === 'meta' ? await gastoMeta(contas.meta!.conta, contas.meta!.token, desde, ate, buscar)
        : await gastoGoogle(contas.google!.cliente, env, desde, ate, buscar);
      const plano = planoAnuncios(plataforma, gastos, campanhas, lancamentos, moeda, vinculos, apelidos, { desde, ate }, conta,
        new Set<string>(pend?.ignorados ?? []));
      if (plano.erro) { resultado[plataforma] = { erro: plano.erro }; continue; }
      // vínculo antes do lançamento: a próxima vez acha pelo ID, mesmo que o anúncio mude de nome
      for (const v of plano.vincular) {
        const { data: salvo, error } = await db.rpc('anuncio_vincular', { p_projeto: projeto, p_plataforma: plataforma, p_conta: v.conta, p_externo: v.externo,
          p_nome: v.nome, p_campanha: v.campanha, p_origem: 'nome', p_por: LANCADO_POR[plataforma] });
        if (error) throw error;
        if (Number(salvo?.campanha) !== v.campanha) throw new Error('o vínculo da campanha mudou durante a importação; tente novamente');
      }
      // A janela só é conferida junto com os lançamentos da conta, na mesma transação.
      const { data: lancados, error: ec } = await db.rpc('investimento_importar', { p_projeto: projeto, p_fonte: plataforma, p_conta: conta, p_moeda: moeda,
        p_desde: desde, p_ate: ate, p_campanhas: plano.casadas, p_lancamentos: plano.lancar, p_pendencias: plano.gastos_pendentes });
      if (ec) throw ec;
      resultado[plataforma] = { desde, campanhas: new Set(gastos.map((g) => g.id)).size, lancados, sem_par: plano.sem_par.slice(0, 20), dias_com_manual: plano.manuais,
        // sem a conta: o ID dela não vai ao banco do resultado nem ao painel (ligar à mão usa a conta dos segredos)
        ambiguos: plano.ambiguos.slice(0, 20).map(({ conta: _, ...x }) => x), sem_vinculo: plano.sem_vinculo.slice(0, 20).map(({ conta: _, ...x }) => x),
        vinculados: plano.vincular.length };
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
