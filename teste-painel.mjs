// Teste do painel (painel/index.html) num navegador de verdade, com a função "relatorio" simulada.
// Uso: npm ci && npx playwright install chromium && node teste-painel.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import jsQR from 'jsqr';

const PAINEL = new URL('./painel/index.html', import.meta.url).href;
const API = 'https://abc123.supabase.co/functions/v1/relatorio';
const navegador = await chromium.launch();

// Relatório de exemplo = o do modo demonstração, com dois textos "maliciosos" vindos do site.
const demo = await navegador.newPage({ locale: 'pt-BR' });
await demo.goto(PAINEL + '?demo');
const REL = await demo.evaluate(() => REL);
await demo.close();
REL.paginas[0].caminho = '/<img src=x onerror="window.__xss=1">';
REL.fontes.push({ fonte: '=HYPERLINK("http://golpe.invalid")', meio: 'indicacao', sessoes: 1, visitantes: 1, conversoes: 0 });

// Abre o painel com a API simulada; devolve os pedidos feitos a ela.
const textoSim = (v, max = 200) => String(v)
  .replace(/[^\s@/?#&=]+@[^\s@/?#&=]+\.[a-z]{2,}/gi, '[email]')
  .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]')
  .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token]')
  .replace(/[A-Za-z0-9_-]{24,}/g, (m) => (/\d/.test(m) && /[a-z]/i.test(m) ? '[token]' : m))
  .replace(/\d[\d .()-]{7,}\d/g, '[numero]')
  .slice(0, max);
const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;
const UTM_RE = /^[a-z0-9][a-z0-9._-]{0,99}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CANAIS_VALIDOS = ['busca', 'social', 'video', 'offline', 'indicacao', 'direto', 'outro'];
const diaSP = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);

// leituraAntiga: chave de leitura num servidor anterior ao &mapa (recusa o parâmetro); chaveTipo: o x-chave-tipo do servidor
let ULTIMO_MOCK;   // OPS-01: undefined = servidor anterior (não manda "ultimo")
async function abrir({ chave = 'k1', erro401 = false, url = PAINEL, locale = 'pt-BR', leituraAntiga = false, chaveTipo = null, funil = undefined, conversoes = undefined } = {}) {
  const c = await navegador.newContext({ locale, acceptDownloads: true });
  const pedidos = [];
  let config = { origens: ['https://exemplo.com.br'], guardar_dias: 400, config: { tempo: true, cliques: true, erros: true, velocidade: true, metas: true, visitante_dia: true, identificar: 'off' }, ...(funil && { funil }), ...(conversoes && { conversoes }) };
  let atrib = { atribuicao: {}, guardar_atribuicao_dias: null, campanhas: [], investimentos: [], negocios: { recebido_em: null, completo_desde: null, completo_ate: null }, moedaTravada: false, anuncios: null, identidade: null };
  let campanhasRoi = {
    cobertura: { estado: 'completa', desde: '2026-01-01', metas: true },
    contatos_configurados: true,
    campanhas: [
      { id: 3, nome: 'Outdoor av. Brasil', canal: 'offline', utm_campaign: 'outdoor-a', proxy: 'QR',
        inicio: '2020-11-01', fim: '2020-11-30', visitas: 120, contatos: 9, contatos_pos_campanha: 2,
        investimento: 1500.00, rateado: true, custo_por_contato: 166.67 }
    ],
    total: { visitas: 120, contatos: 9, investimento: 1500.00, custo_por_contato: 166.67 }
  };
  let seqCamp = 1, seqInv = 1;
  // negócios do CRM (?negocios=1): GET lista; POST { negocios } grava os válidos e relata os rejeitados (linha 1 = primeiro item)
  let negociosLista = [];
  await c.route(API + '**', async (r) => {
    const q = r.request(), u = new URL(q.url()), corpo = q.postData() ? JSON.parse(q.postData()) : null;
    pedidos.push({ metodo: q.method(), params: Object.fromEntries(u.searchParams), chave: q.headers()['x-chave'], idioma: q.headers()['x-idioma'], corpo });
    const json = (b, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b),
      headers: { 'access-control-allow-origin': '*', ...(chaveTipo ? { 'x-chave-tipo': chaveTipo, 'access-control-expose-headers': 'x-chave-tipo' } : {}) } });
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'x-chave, content-type', 'access-control-allow-methods': 'GET, POST' } });
    if (erro401 || q.headers()['x-chave'] !== chave) return json({ erro: 'chave inválida' }, 401);
    if (leituraAntiga && u.searchParams.has('mapa')) return json({ erro: 'a chave de leitura só consulta o relatório e as campanhas' }, 403);

    if (u.searchParams.get('alertas')) return json({ ok: true });
    if (u.searchParams.get('campanhas')) {
      if (q.method() !== 'GET') return json({ erro: 'use GET' }, 405);
      const proj = u.searchParams.get('projeto');
      if (!proj) return json({ erro: 'falta projeto' }, 400);
      if (!['meu-site', 'outro'].includes(proj)) return json({ erro: 'projeto não existe' }, 404);
      const diasParam = u.searchParams.get('dias');
      const dias = diasParam == null ? 30 : Number(diasParam);
      if (diasParam != null && (!Number.isInteger(dias) || dias < 1 || dias > 400)) return json({ erro: 'período inválido' }, 400);
      const ate = u.searchParams.get('ate') ? new Date(u.searchParams.get('ate')) : new Date();
      const desde = u.searchParams.get('desde') ? new Date(u.searchParams.get('desde')) : new Date(+ate - dias * 864e5);
      if (isNaN(+desde) || isNaN(+ate) || desde >= ate || +ate - +desde > 400 * 864e5) return json({ erro: 'período inválido' }, 400);
      const periodo = { desde: diaSP(desde), ate: diaSP(new Date(+ate - 1)) };
      const base = typeof campanhasRoi === 'function' ? await campanhasRoi(periodo) : campanhasRoi;
      // servidor atual: sem cobertura_investimento na resposta de teste, o gasto está conferido; _antigo simula o anterior
      if (base?.total && !('cobertura_investimento' in base.total) && !base._antigo) {
        const ok = { estado: 'completa' };
        return json({ periodo, ...base, campanhas: (base.campanhas || []).map((c) => ({ cobertura_investimento: ok, ...c })), total: { ...base.total, cobertura_investimento: ok } });
      }
      return json({ periodo, ...base });

    }
    if (u.searchParams.get('negocios')) {
      if (q.method() === 'GET') return json({ negocios: negociosLista });
      if (!Array.isArray(corpo?.negocios) || corpo.negocios.length > 200) return json({ erro: 'envie { negocios: [...] } com até 200' }, 400);
      if (corpo.completo !== undefined) return json({ erro: 'completo não vai no lote' }, 400);
      // a moeda que a prévia mostrou: o servidor (aqui, atrib.moedaServidor) mudou depois dela, o lote é recusado
      if (corpo.esperado && corpo.esperado.moeda !== (atrib.moedaServidor ?? 'BRL')) return json({ erro: 'a moeda ou a definição da receita mudou desde a prévia: recarregue o painel e importe de novo' }, 409);
      if (u.searchParams.get('sobrescrever') === '1') atrib.sobrescreveu = (atrib.sobrescreveu ?? 0) + 1;
      if (atrib.falharNegocios != null && atrib.falharNegocios-- <= 0) { atrib.falharNegocios = null; return json({ erro: 'falha ao gravar negócio' }, 500); }
      const rejeitados = []; let versionados = 0;
      // "API-…": negócio que o CRM atualizou pela API; sem &sobrescrever=1, a planilha não sobrescreve
      corpo.negocios.forEach((x, i) => {
        const erro = !/^[A-Za-z0-9_.:\/-]{1,100}$/.test(String(x.id)) ? 'id inválido'
          : x.estagio === 'fechado' && typeof x.receita !== 'number' ? 'receita deve ser número' : null;
        if (erro) rejeitados.push({ linha: i + 1, id: x.id, erro });
        else if (String(x.id).startsWith('API-') && u.searchParams.get('sobrescrever') !== '1') versionados++;
        else negociosLista.unshift({ ...x });
      });
      return json({ gravados: corpo.negocios.length - rejeitados.length - versionados, sem_mudanca: 0, versao_antiga: 0, versionados, rejeitados });
    }
    if (u.searchParams.get('atribuicao')) {
      const proj = u.searchParams.get('projeto');
      if (!proj) return json({ erro: 'falta projeto' }, 400);
      const campComContatos = (cp) => {
        const conf = Array.isArray(atrib.atribuicao?.conversoes) && atrib.atribuicao.conversoes.length > 0;
        return { ...cp, contatos: conf ? (cp._contatos ?? 5) : null };
      };
      if (q.method() === 'GET') {
        return json({ atribuicao: atrib.atribuicao, guardar_atribuicao_dias: atrib.guardar_atribuicao_dias, campanhas: atrib.campanhas.map(campComContatos), investimentos: atrib.investimentos, negocios: atrib.negocios, identidade: atrib.identidade, anuncios: atrib.anuncios });
      }
      if (corpo?.anuncio_decisao && atrib.decidirAnuncio) return json(await atrib.decidirAnuncio(corpo.anuncio_decisao));
      if (q.method() !== 'POST' || !corpo || typeof corpo !== 'object') return json({ erro: 'pedido inválido' }, 400);
      if (corpo.apelido || corpo.vinculo) { (atrib.decisoes ??= []).push(corpo); return json(corpo); }
      if (corpo.anuncios_puxar) {
        atrib.anuncios = { ...atrib.anuncios, tentativa: '2026-12-12T15:00:00Z', resultado: { meta: { campanhas: 3, lancados: 1, sem_par: [], dias_com_manual: [] } } };
        return json({ anuncios: atrib.anuncios });
      }
      const chaves = ['atribuicao', 'guardar_atribuicao_dias', 'campanha', 'investimento', 'negocios_completo'].filter((k) => corpo[k] !== undefined);
      if (chaves.length !== 1) return json({ erro: 'envie apenas um de: atribuicao, guardar_atribuicao_dias, campanha, investimento, negocios_completo' }, 400);
      if (corpo.negocios_completo !== undefined) {
        const c = corpo.negocios_completo;
        atrib.negocios = { ...atrib.negocios, completo_desde: c?.desde ?? null, completo_ate: c?.ate ?? null };
        return json({ negocios_completo: { desde: c?.desde ?? null, ate: c?.ate ?? null } });
      }
      if (corpo.guardar_atribuicao_dias !== undefined) {
        const d = corpo.guardar_atribuicao_dias;
        if (d !== null && (!Number.isInteger(d) || d < 30 || d > 3650)) {
          return json({ erro: 'guardar_atribuicao_dias deve ser inteiro de 30 a 3650 ou vazio' }, 400);
        }
        atrib.guardar_atribuicao_dias = d;
        return json({ guardar_atribuicao_dias: d });
      }
      if (corpo.atribuicao) {
        const a = corpo.atribuicao;
        if (!Array.isArray(a.conversoes) || !Array.isArray(a.estagios) || !Array.isArray(a.motivos_perda)) return json({ erro: 'listas inválidas' }, 400);
        if (!['bruta', 'liquida', 'comissao'].includes(a.receita?.tipo)) return json({ erro: 'tipo de receita inválido' }, 400);
        if (!['venda', 'contrato', 'mensalidade', 'ticket', 'outro'].includes(a.receita?.unidade)) return json({ erro: 'unidade de receita inválida' }, 400);
        if (typeof a.receita?.base !== 'string' || !a.receita.base.trim() || a.receita.base.length > 100) return json({ erro: 'base da receita inválida' }, 400);
        const estagios = a.estagios.map((x) => textoSim(String(x).trim(), 60)).filter(Boolean);
        if (!estagios.includes('fechado') || !estagios.includes('perdido')) return json({ erro: 'estágios devem conter fechado e perdido' }, 400);
        const motivos_perda = a.motivos_perda.map((x) => textoSim(String(x).trim(), 80)).filter(Boolean);
        if (motivos_perda.length > 12) return json({ erro: 'motivos de perda: máximo de 12 itens' }, 400);
        if (a.maturacao_percentil !== 80 && a.maturacao_percentil !== 90) return json({ erro: 'percentil de maturação deve ser 80 ou 90' }, 400);
        if (atrib.moedaTravada && (a.receita.moeda || 'BRL') !== (atrib.atribuicao.receita?.moeda || 'BRL')) return json({ erro: 'moeda: não muda depois de lançar investimento ou receber negócio' }, 409);
        atrib.atribuicao = {
          conversoes: a.conversoes.map((x) => textoSim(String(x).trim(), 80)).filter(Boolean),
          receita: { tipo: a.receita.tipo, unidade: a.receita.unidade, base: textoSim(a.receita.base.trim(), 200), moeda: a.receita.moeda || 'BRL' },
          estagios, motivos_perda, maturacao_percentil: a.maturacao_percentil
        };
        return json({ atribuicao: atrib.atribuicao });
      }
      if (corpo.campanha) {
        const cp = corpo.campanha;
        const nome = typeof cp.nome === 'string' ? textoSim(cp.nome.trim(), 120) : '';
        if (!nome) return json({ erro: 'nome da campanha obrigatório' }, 400);
        const proxy = cp.proxy ? textoSim(String(cp.proxy).trim(), 100) : null;
        const fim = cp.fim ? String(cp.fim) : null;
        if (cp.id != null) {
          const alvo = atrib.campanhas.find((x) => x.projeto === proj && x.id === Number(cp.id));
          if (!alvo) return json({ erro: 'campanha não encontrada' }, 404);
          const utmEnviado = cp.utm_campaign === undefined ? alvo.utm_campaign : (cp.utm_campaign ? String(cp.utm_campaign).trim().toLowerCase() : null);
          if ((cp.canal !== undefined && cp.canal !== alvo.canal) || utmEnviado !== alvo.utm_campaign) {
            return json({ erro: 'canal e utm_campaign são imutáveis; para mudar, crie outra campanha' }, 400);
          }
          if (fim !== null && (!DATA_RE.test(fim) || fim < alvo.inicio)) return json({ erro: 'data de fim não pode ser anterior ao início' }, 400);
          Object.assign(alvo, { nome, proxy, fim });
          return json(campComContatos(alvo));
        }
        if (!CANAIS_VALIDOS.includes(cp.canal)) return json({ erro: 'canal inválido' }, 400);
        if (!DATA_RE.test(cp.inicio || '')) return json({ erro: 'data de início inválida' }, 400);
        if (fim !== null && (!DATA_RE.test(fim) || fim < cp.inicio)) return json({ erro: 'data de fim não pode ser anterior ao início' }, 400);
        // EMENDA 1 item 2: utm_campaign normalizado como origemDaVisita() e validado por regex própria (não texto())
        const utm = cp.utm_campaign != null && String(cp.utm_campaign).trim() !== '' ? String(cp.utm_campaign).trim().toLowerCase() : null;
        if (utm !== null && !UTM_RE.test(utm)) return json({ erro: 'utm_campaign inválido' }, 400);
        if (utm && atrib.campanhas.some((x) => x.projeto === proj && x.utm_campaign === utm)) {
          return json({ erro: 'já existe campanha com esse utm_campaign' }, 400);
        }
        const nova = { id: seqCamp++, projeto: proj, canal: cp.canal, nome, utm_campaign: utm, proxy, inicio: cp.inicio, fim, criada: new Date().toISOString() };
        atrib.campanhas.push(nova);
        return json(campComContatos(nova));
      }
      if (corpo.investimento) {
        const iv = corpo.investimento;
        const ch = typeof iv.chave === 'string' && iv.chave.trim() ? iv.chave.trim() : null;
        if (ch) {
          const existente = atrib.investimentos.find((x) => x.projeto === proj && x.chave === ch);
          if (existente) return json(existente);
        }
        if (!atrib.campanhas.some((x) => x.projeto === proj && x.id === Number(iv.campanha))) return json({ erro: 'campanha inválida' }, 400);
        if (!DATA_RE.test(iv.inicio || '') || !DATA_RE.test(iv.fim || '') || iv.fim < iv.inicio) return json({ erro: 'período do investimento inválido (fim deve ser >= início)' }, 400);
        if (typeof iv.valor !== 'number' || !Number.isFinite(iv.valor) || iv.valor < 0) return json({ erro: 'valor inválido' }, 400);
        const lancado_por = typeof iv.lancado_por === 'string' ? textoSim(iv.lancado_por.trim(), 80) : '';
        if (!lancado_por) return json({ erro: 'informe seu nome' }, 400);
        const motivo = typeof iv.motivo === 'string' && iv.motivo.trim() ? textoSim(iv.motivo.trim(), 200) : null;
        let antigo = null;
        if (iv.substitui != null) {
          if (!motivo) return json({ erro: 'informe o motivo da correção' }, 400);
          antigo = atrib.investimentos.find((x) => x.id === Number(iv.substitui) && x.projeto === proj && x.campanha === Number(iv.campanha) && x.substituido_por == null);
          if (!antigo) return json({ erro: 'lançamento a substituir inválido' }, 400);
        }
        const linha = { id: seqInv++, projeto: proj, campanha: Number(iv.campanha), inicio: iv.inicio, fim: iv.fim, valor: iv.valor, lancado_por, motivo, chave: ch, lancado_em: new Date().toISOString(), substituido_por: null };
        if (antigo) antigo.substituido_por = linha.id;
        atrib.investimentos.push(linha);
        return json(linha);
      }
    }
    if (q.method() === 'POST') { config = { ...config, ...corpo }; return json(config); }
    if (u.searchParams.get('config')) return json(config);
    if (!u.searchParams.get('projeto')) return json([{ id: 'meu-site', nome: 'Meu site', sessoes: 8840, ...(ULTIMO_MOCK !== undefined && { ultimo: ULTIMO_MOCK }) }, { id: 'outro', nome: 'Outro', sessoes: 3 }]);
    // como o servidor: &mapa=1 só o mapa, &mapa=0 sem ele, sem parâmetro tudo junto
    const { mapa_calor, alturas, ...semMapa } = REL;
    if (u.searchParams.get('mapa') === '1') return json({ mapa_calor, alturas });
    return json(u.searchParams.get('mapa') === '0' ? semMapa : REL);
  });
  const pg = await c.newPage();
  await pg.goto(url);
  return { c, pg, pedidos, ultimo: () => pedidos.filter((p) => !(p.metodo === 'GET' && p.params.campanhas === '1')).at(-1), definirCampanhas: (v) => { campanhasRoi = v; }, definirNegocios: (v) => { negociosLista = v; }, atrib: () => atrib };
}
const entrar = async (pg, servidor = 'abc123', chave = 'k1') => {
  await pg.fill('#servidor', servidor); await pg.fill('#chave', chave); await pg.click('#entrar button');
  await pg.waitForTimeout(400);
};

const aba = async (pg, nome) => { await pg.click(`#abas a:text-is("${nome}")`); await pg.waitForTimeout(100); };

// F6a Correção 1: os cortes de erros e entradas não escondem ocorrências.
{
  const t = await abrir();
  const salvo = { erros: REL.erros, total_erros: REL.total_erros, funil_por_entrada: REL.funil_por_entrada };
  REL.erros = Array.from({ length: 50 }, (_, i) => ({ mensagem: `Erro fictício ${i}`, caminho: '/ficticio-erros', vezes: 2 }));
  REL.total_erros = 120;
  REL.funil_por_entrada = Array.from({ length: 17 }, (_, i) => REL.funil.map(({ etapa, ordem }, j) => ({
    etapa, ordem, entrada: `/ficticio-${i}`, sessoes: j ? 5 : 10,
  }))).flat();
  try {
    await entrar(t.pg);
    const verTodos = t.pg.locator('button', { hasText: /^Ver todos/ });
    if (await verTodos.isVisible()) await verTodos.click();
    const atencao = await t.pg.locator('.atencao li').filter({ hasText: 'Erros no site: 120 no período' }).count();
    await t.pg.click('.resumo button:text-is("Personalizar")');
    await t.pg.check('.escolha-resumo input[value="erros"]');
    const cartao = await t.pg.locator('.resumo .card', { hasText: 'Erros no site' }).locator('b').allTextContents();
    await aba(t.pg, 'Conversão');
    const outras = await t.pg.getByRole('row').filter({ hasText: 'Outras entradas' }).locator('td').allTextContents();
    await aba(t.pg, 'Saúde do site');
    const total = await t.pg.getByText('120 ocorrências no período', { exact: false }).count();
    assert.deepEqual({ atencao, cartao, outras: outras.slice(0, 2), total },
      { atencao: 1, cartao: ['120'], outras: ['Outras entradas', '20'], total: 1 });
  } finally {
    Object.assign(REL, salvo);
    await t.c.close();
  }
}
// F3 R2 (fictício): 30 fizeram a→b→c, 30 só a, 40 só b, 20 só c e 20 só abriram a página.
{
  const salvo = { resumo: REL.resumo, funil_base: REL.funil_base, funil: REL.funil, funil_transicoes: REL.funil_transicoes, funil_sequencia: REL.funil_sequencia };
  Object.assign(REL, {
    resumo: { ...REL.resumo, sessoes: 140 },
    funil_base: 140,
    funil: [['visitou o site', -1, 140, 140, 80], ['a', 1, 60, 60, 30], ['b', 2, 70, 30, 0], ['c', 3, 50, 30, 0]]
      .map(([etapa, ordem, alcance, progressao, pararam]) => ({ etapa, ordem, sessoes: alcance, alcance, progressao, pararam })),
    funil_transicoes: [{ i: 2, de: 'a', para: 'b', elegiveis: 60, avancos: 30 }, { i: 3, de: 'b', para: 'c', elegiveis: 30, avancos: 30 }],
    funil_sequencia: { passos: 3, visitas: 30, declarado: true }
  });
  const t = await abrir();
  try {
    await entrar(t.pg);
    const atencao = t.pg.locator('section', { has: t.pg.getByRole('heading', { name: 'Pontos de atenção', exact: true }) });
    const verTodos = atencao.getByText(/^Ver todos/);
    if (await verTodos.isVisible()) await verTodos.click();
    const titulo = 'Maior queda na progressão do funil:';
    const alerta = (await atencao.locator('li strong').filter({ hasText: titulo }).textContent()).split(titulo)[1].trim();
    await aba(t.pg, 'Conversão');
    const secao = t.pg.locator('section', { has: t.pg.getByRole('heading', { name: 'Funil', exact: true }) });
    const cartao = await secao.locator('.card').filter({ hasText: 'Maior queda na progressão' }).textContent();
    assert.deepEqual([alerta, cartao], ['a → b', '50%Maior queda na progressãoa → b'],
      'F3 R2: a queda de 80 em 140 até o primeiro passo aparece na tabela e fica fora dos destaques');
    assert.match(await secao.locator('tbody tr').nth(1).textContent(), /42,9% \(60 de 140\)/);
    assert.match(await secao.locator('.cv-perda.cv-pior').textContent(), /30 de 60 avançaram \(50%\)/);
  } finally {
    Object.assign(REL, salvo);
    await t.c.close();
  }
}
const titulos = (pg) => pg.$$eval('main h2', (hs) => hs.map((x) => x.textContent));

// 1) entrada: chave errada volta para a entrada com aviso; certa mostra o relatório
{
  const t = await abrir();
  await entrar(t.pg, 'abc123', 'errada');
  assert.ok(await t.pg.isVisible('#entrar'));
  assert.match(await t.pg.textContent('#entrar-texto'), /Chave incorreta/);
  await entrar(t.pg);
  assert.ok(await t.pg.isHidden('#entrar'));
  assert.equal(t.ultimo().chave, 'k1');
  assert.deepEqual(t.ultimo().params, { projeto: 'meu-site', dias: '30', mapa: '0' });
  assert.ok((await t.pg.textContent('main')).includes(REL.resumo.sessoes.toLocaleString('pt-BR')), 'número de visitas na tela');
  await t.c.close();
}
// 2) texto vindo do site nunca vira HTML; CSV abre certo no Excel e não executa fórmula
{
  const t = await abrir();
  await entrar(t.pg);
  await aba(t.pg, 'Páginas');
  assert.equal(await t.pg.evaluate(() => window.__xss), undefined, 'caminho malicioso executou');
  assert.ok((await t.pg.textContent('main')).includes('<img src=x'), 'aparece como texto');
  await aba(t.pg, 'Audiência');
  const [baixado] = await Promise.all([t.pg.waitForEvent('download'),
    t.pg.locator('section, div').filter({ has: t.pg.locator('h2', { hasText: /^Fontes$/ }) }).last().getByText('Exportar CSV').click()]);
  const csv = readFileSync(await baixado.path(), 'utf8');
  assert.equal(baixado.suggestedFilename(), 'fontes.csv');
  assert.equal(csv.charCodeAt(0), 0xfeff, 'BOM para o Excel reconhecer UTF-8');
  assert.ok(csv.includes('google;busca;'), 'separador ;');
  assert.ok(csv.includes(`"'=HYPERLINK(""http://golpe.invalid"")"`), 'fórmula neutralizada');
  // TEL-07: a primeira linha diz de onde vêm os números (projeto, período, filtros reais)
  assert.match(csv.replace(/^\uFEFF/, '').split('\r\n')[0], /^Meu site · 30 dias · gerado em \d\d\/\d\d\/\d{4} às \d\d:\d\d$/);

  await t.c.close();
}
// 3) filtros: clicar numa fonte filtra; período personalizado manda desde/ate
{
  const t = await abrir();
  await entrar(t.pg);
  await aba(t.pg, 'Audiência');
  await t.pg.click('button.link:text-is("instagram")'); await t.pg.waitForTimeout(300);
  assert.equal(t.ultimo().params.fonte, 'instagram');
  await t.pg.selectOption('#dias', 'p'); await t.pg.waitForTimeout(300);
  assert.ok(t.ultimo().params.desde && t.ultimo().params.ate && !t.ultimo().params.dias, 'período livre');
  assert.equal(t.ultimo().params.fonte, 'instagram', 'filtro continua');
  await t.c.close();
}
// 4) configurações: carrega, salva o que foi marcado e mostra o resultado
{
  const t = await abrir();
  await entrar(t.pg);
  await t.pg.click('text=Configurações'); await t.pg.waitForTimeout(300);
  assert.equal(t.ultimo().params.config, '1');
  await t.pg.uncheck('input[name=cliques]');
  await t.pg.check('input[name=identificar][value=id]');
  assert.ok(await t.pg.isVisible('.config-aviso'), 'aviso de consentimento');
  assert.ok(!(await t.pg.isVisible('textarea[name=origens]')), 'opções técnicas recolhidas');
  await t.pg.click('.config-tecnico summary');
  await t.pg.fill('textarea[name=origens]', 'https://exemplo.com.br\n\nhttps://www.exemplo.com.br ');
  await t.pg.fill('input[name=guardar_dias]', '90');
  await t.pg.click('button:text-is("Salvar coleta e privacidade")'); await t.pg.waitForTimeout(300);

  const { metodo, corpo } = t.ultimo();
  assert.equal(metodo, 'POST');
  assert.deepEqual(corpo.origens, ['https://exemplo.com.br', 'https://www.exemplo.com.br']);
  assert.equal(corpo.guardar_dias, 90);
  assert.equal(corpo.config.cliques, false); assert.equal(corpo.config.tempo, true); assert.equal(corpo.config.identificar, 'id');
  assert.equal(corpo.funil, undefined, 'servidor que não guarda passos do funil: o campo nem aparece nem vai');
  assert.equal(await t.pg.locator('textarea[name=funil]').count(), 0);
  assert.equal(await t.pg.locator('input[name=conversoes]').count(), 0, 'servidor sem conversões: a opção não aparece');
  assert.ok(!('conversoes' in corpo.config), 'nem vai no salvar');
  assert.match(await t.pg.textContent('#configuracoes'), /Salvo/);
  await t.c.close();
}
// 4a) UX-08: atalhos por tarefa focam o destino (fora do topo fixo); rascunho fica ao fechar e abrir; volta onde estava
{
  const t = await abrir();
  await entrar(t.pg);
  await t.pg.evaluate(() => scrollTo(0, 400)); await t.pg.waitForTimeout(50);
  const y0 = await t.pg.evaluate(() => scrollY);
  await t.pg.click('header button:text-is("Configurações")'); await t.pg.waitForTimeout(300);
  assert.deepEqual(await t.pg.locator('.config-tarefas button').allTextContents(), ['Coletar dados', 'Divulgar', 'Trazer gastos', 'Trazer vendas', 'Voltar ao relatório']);
  await t.pg.click('.config-tarefas button:text-is("Trazer vendas")'); await t.pg.waitForTimeout(150);
  assert.equal(await t.pg.evaluate(() => document.activeElement.textContent), 'Negócios do CRM', 'foco no destino');
  const [topoLeg, fundoHeader] = await t.pg.evaluate(() => [document.activeElement.getBoundingClientRect().top, document.querySelector('header').getBoundingClientRect().bottom]);
  assert.ok(topoLeg >= fundoHeader - 1, `não fica sob o topo fixo (${topoLeg} < ${fundoHeader})`);
  await t.pg.uncheck('input[name=cliques]');
  const pedidosAntes = t.pedidos.length;
  await t.pg.click('.config-tarefas button:text-is("Voltar ao relatório")'); await t.pg.waitForTimeout(150);
  assert.ok(Math.abs(await t.pg.evaluate(() => scrollY) - y0) < 5, 'volta à rolagem de origem');
  await t.pg.click('header button:text-is("Configurações")'); await t.pg.waitForTimeout(200);
  assert.equal(await t.pg.isChecked('input[name=cliques]'), false, 'rascunho preservado');
  assert.equal(t.pedidos.length, pedidosAntes, 'sem buscar de novo');
  await t.c.close();
}

// 4b) privacidade máxima: trava "Reconhecer quem volta" em Desligado, salva e aparece no modo à vista
{
  const t = await abrir();
  await entrar(t.pg);
  await t.pg.click('text=Configurações'); await t.pg.waitForTimeout(300);
  await t.pg.check('input[name=identificar][value=id]');
  await t.pg.check('input[name=estrito]');
  assert.ok(await t.pg.isDisabled('input[name=identificar][value=id]'), 'reconhecer fica travado');
  assert.ok(await t.pg.isChecked('input[name=identificar][value=off]'));
  await t.pg.click('#configuracoes >> text=Salvar'); await t.pg.waitForTimeout(300);
  const { corpo } = t.ultimo();
  assert.equal(corpo.config.estrito, true); assert.equal(corpo.config.identificar, 'off');
  assert.ok(await t.pg.isDisabled('input[name=identificar][value=id]'), 'continua travado depois de salvar');
  await t.pg.uncheck('input[name=estrito]');
  assert.ok(!(await t.pg.isDisabled('input[name=identificar][value=id]')), 'destrava ao desmarcar');
  await t.c.close();
  const antes = REL.config; REL.config = { estrito: true, identificar: 'off' };
  const t2 = await abrir(); await entrar(t2.pg);
  assert.match(await t2.pg.textContent('.modo'), /privacidade máxima \(estrito\)/);
  await t2.c.close(); REL.config = antes;
}
// 4c) alertas: salva o webhook (com o endereço do painel, se for http/https), testa só o que está salvo;
//     o link do alerta (?projeto=…#aba) abre o projeto e a aba certos
{
  const t = await abrir();
  await entrar(t.pg);
  await t.pg.click('text=Configurações'); await t.pg.waitForTimeout(300);
  await t.pg.click('text=Enviar teste');
  assert.match(await t.pg.textContent('#configuracoes'), /Salve o endereço antes de testar/);
  await t.pg.click('.config-tecnico summary');
  await t.pg.fill('input[name=webhook]', 'https://hooks.exemplo/abc');
  await t.pg.click('#configuracoes >> text=Salvar'); await t.pg.waitForTimeout(300);
  assert.deepEqual(t.ultimo().corpo.alertas, { webhook: 'https://hooks.exemplo/abc', painel: '' }, 'aberto do computador (file://): sem link');
  await t.pg.click('text=Enviar teste'); await t.pg.waitForTimeout(300);
  assert.equal(t.ultimo().metodo, 'POST'); assert.equal(t.ultimo().params.alertas, 'teste');
  assert.match(await t.pg.textContent('#configuracoes'), /Teste enviado/);
  await t.pg.fill('input[name=webhook]', '');
  await t.pg.click('#configuracoes >> text=Salvar'); await t.pg.waitForTimeout(300);
  assert.equal(t.ultimo().corpo.alertas.webhook, '', 'vazio desliga');
  await t.c.close();
  const t2 = await abrir({ url: PAINEL + '?projeto=outro#qualidade' });
  await entrar(t2.pg);
  assert.equal(t2.ultimo().params.projeto, 'outro');
  assert.ok((await titulos(t2.pg)).includes('Velocidade (Web Vitals)'), 'aba Qualidade');
  await t2.c.close();
}
// 5) chave trocada no servidor: o painel volta para a entrada em vez de quebrar
{
  const t = await abrir({ erro401: true });
  await entrar(t.pg);
  assert.ok(await t.pg.isVisible('#entrar'));
  await t.c.close();
}
// 6) abas: Essencial abre primeiro; trocar de aba não busca de novo; link direto abre a aba certa
{
  const t = await abrir();
  await entrar(t.pg);
  const pedidos = t.pedidos.length;
  let h2 = await titulos(t.pg);
  assert.ok(h2.includes('Principais fontes') && h2.includes('Metas'), 'Essencial: fontes e metas');
  assert.ok(!h2.includes('Funil') && !h2.includes('Páginas'), 'Essencial sem o resto');
  assert.ok((await t.pg.textContent('main')).includes('Modo:'), 'modo à vista');
  const linhasFontes = t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Principais fontes$/ }) }).locator('tbody tr');
  const titulosFontes = await linhasFontes.locator('td:first-child').allTextContents();
  assert.equal(titulosFontes.length, Math.min(5, REL.fontes.length) + Number(REL.fontes.length > 5));
  if (REL.fontes.length > 5) assert.equal(titulosFontes.at(-1), 'Outras origens');
  await aba(t.pg, 'Conversão');
  h2 = await titulos(t.pg);
  assert.ok(h2.includes('Funil') && h2.includes('Formulário') && h2.includes('Metas'));
  assert.ok(t.pg.url().endsWith('#conversao'));
  assert.equal(await t.pg.getAttribute('#abas a:text-is("Conversão")', 'aria-current'), 'page');
  assert.ok((await t.pg.textContent('main')).includes('Modo:'), 'modo à vista em toda aba');
  await aba(t.pg, 'Saúde do site');
  assert.ok((await titulos(t.pg)).includes('Velocidade (Web Vitals)'));
  await aba(t.pg, 'Mapa de calor');
  assert.ok((await titulos(t.pg)).includes('Mapa de calor'));
  assert.equal(t.pedidos.filter((p) => p.params.mapa !== '1').length, pedidos, 'trocar de aba não busca o relatório de novo');
  assert.equal(t.pedidos.filter((p) => p.params.mapa === '1').length, 1, 'a aba Mapa pede só o mapa');

  // todas as seções de antes continuam em alguma aba
  const todas = new Set();
  for (const [, nome] of await t.pg.$$eval('#abas a', (as) => as.map((x) => [x.hash, x.textContent]))) {
    await aba(t.pg, nome); for (const x of await titulos(t.pg)) todas.add(x);
  }
  for (const x of ['Visitas por dia', 'Fontes', 'Campanhas', 'Páginas de entrada', 'Aparelho e rede', 'Páginas', 'Partes da página', 'Funil',
    'Funil por página de entrada', 'Formulário', 'Como chegaram ao funil', 'Mais clicados', 'Ninguém clicou', 'Mapa de calor', 'Acontecimentos',
    'Detalhes dos acontecimentos', 'Aparelhos', 'Fuso e idioma', 'Erros no site', 'Velocidade (Web Vitals)', 'Metas']) assert.ok(todas.has(x), 'sumiu: ' + x);
  // link direto
  await t.pg.goto(PAINEL + '#qualidade'); await t.pg.waitForTimeout(400);
  assert.ok((await titulos(t.pg)).includes('Velocidade (Web Vitals)'), 'link direto para a aba');
  await aba(t.pg, 'Visão geral');
  // Resumo: os 6 de sempre; Personalizar troca os números, salva por site e Voltar ao padrão desfaz
  const nomesResumo = () => t.pg.locator('.resumo .cards .card span').allTextContents();
  assert.deepEqual(await nomesResumo(), ['Visitas (sessões)', 'Visitantes por dia, somados', 'Páginas abertas', 'Tempo por visita', 'Saíram na 1ª página', 'Visitas com alguma meta']);
  await t.pg.click('.resumo button:text-is("Personalizar")');
  await t.pg.uncheck('.escolha-resumo input[value="paginas"]'); await t.pg.check('.escolha-resumo input[value="lcp"]');
  const metaResumo = await t.pg.locator('.escolha-resumo input[value^="meta:"]').first();
  await metaResumo.check();
  const escolhidos = await nomesResumo();
  assert.ok(!escolhidos.includes('Páginas abertas') && escolhidos.includes('LCP (conteúdo principal aparece)') && escolhidos.length === 7, 'escolha vale na hora');
  assert.equal(JSON.parse(await t.pg.evaluate(() => localStorage.getItem('tel-resumo:' + document.getElementById('projeto').value))).length, 7, 'salvo por site');
  await t.pg.reload(); await t.pg.waitForSelector('.resumo .card');
  assert.deepEqual(await nomesResumo(), escolhidos, 'volta igual depois de recarregar');
  await t.pg.click('.resumo button:text-is("Personalizar")'); await t.pg.click('.escolha-resumo button:text-is("Voltar ao padrão")');
  assert.equal((await nomesResumo()).length, 6);
  assert.equal(await t.pg.locator('.escolha-resumo input:checked').count(), 6, 'caixas acompanham o padrão');
  await t.c.close();
}
// 7) celular: a Essencial cabe sem rolagem infinita (números, 5 fontes e metas)
{
  const c = await navegador.newContext({ locale: 'pt-BR', viewport: { width: 390, height: 844 } });
  const pg = await c.newPage();
  // relógio fixo no caso mais longo (período terminando hoje: "hoje parcial, até HH:MM"); antes, o resultado dependia
  // da hora em que o teste rodava
  await pg.clock.setFixedTime(new Date('2026-12-21T00:20:00Z'));
  await pg.goto(PAINEL + '?demo'); await pg.waitForTimeout(300);
  assert.match(await pg.locator('.destaque-datas').textContent(), /hoje parcial, até/);
  const altura = await pg.evaluate(() => document.documentElement.scrollHeight);
  // destaque, números, gráfico, 3 pontos de atenção, 5 fontes e metas, com corpo de 16 px, mais "Quem volta" (~420 px,
  // a demonstração liga "reconhece quem volta"; sem isso o bloco não existe): menos de 4,8 telas. No Linux do CI a
  // mesma página fica ~170 px mais alta que no Windows (fontes).
  assert.ok(altura < 844 * 4.8, `Essencial no celular tem ${altura}px de altura`);
  // UX-07: o destaque (indicador e ação recomendada) aparece inteiro sem rolar
  const fundoDestaque = await pg.evaluate(() => document.querySelector('.acao-recomendada').getBoundingClientRect().bottom);
  assert.ok(fundoDestaque < 844 - 64, `ação recomendada sem rolar (termina em ${Math.round(fundoDestaque)}px)`);

  // UX-06: barra de baixo com Início, Campanhas, Conversão e Mais (44 px); Mais abre as outras; link antigo continua
  const visiveis = () => pg.$$eval('#abas a, #abas .mais-abas', (xs) => xs.filter((x) => x.offsetParent).map((x) => x.textContent));
  assert.deepEqual(await visiveis(), ['Início', 'Campanhas', 'Conversão', 'Mais']);
  const barra = await pg.locator('#abas').boundingBox();
  assert.ok(barra.y + barra.height >= 840 && Math.min(...await pg.$$eval('#abas a, #abas .mais-abas', (xs) => xs.filter((x) => x.offsetParent).map((x) => x.getBoundingClientRect().height))) >= 44, 'fixa embaixo, 44 px');
  assert.ok(await pg.$eval('#abas .mais-abas', (x) => x.getBoundingClientRect().width) >= 44, '"Mais" da largura dos vizinhos');
  await pg.click('#abas .mais-abas');
  assert.ok((await visiveis()).includes('Saúde do site'));
  await pg.click('#abas a:text-is("Audiência")'); await pg.waitForTimeout(150);
  assert.equal(await pg.evaluate(() => location.hash), '#origem', 'id antigo (#origem) preservado');
  assert.deepEqual(await visiveis(), ['Início', 'Campanhas', 'Conversão', 'Mais'], 'fecha ao escolher');
  // voltar devolve a rolagem da aba anterior
  await pg.click('#abas a:text-is("Início")'); await pg.waitForTimeout(150);
  await pg.evaluate(() => scrollTo(0, 600)); await pg.waitForTimeout(50);
  await pg.click('#abas a:text-is("Conversão")'); await pg.waitForTimeout(150);
  await pg.goBack(); await pg.waitForTimeout(250);
  assert.equal(await pg.evaluate(() => location.hash), '#essencial');
  assert.ok(Math.abs(await pg.evaluate(() => scrollY) - 600) < 5, 'rolagem de volta');

  assert.equal(await pg.evaluate(() => document.documentElement.scrollWidth), 390, 'sem rolagem para o lado');
  // topo em 2 linhas: site + ⋮, período + Filtros; o resto fica nas gavetas
  assert.ok((await pg.locator('header').boundingBox()).height < 120, 'topo do celular cabe em 2 linhas');
  assert.ok(!(await pg.locator('#atualizar').isVisible()) && !(await pg.locator('#f-fonte').isVisible()));
  await pg.click('#menu summary');
  assert.ok(await pg.locator('#atualizar').isVisible() && await pg.getByRole('button', { name: 'Como funciona' }).isVisible());
  await pg.mouse.click(20, 600);
  assert.ok(!(await pg.locator('#atualizar').isVisible()), 'tocar fora fecha a gaveta');
  await pg.click('#filtros summary');
  // TEL-06: nenhum controle fora do texto corrido com menos de 24 px, em todas as abas
  for (const id of ['essencial', 'campanhas', 'conversao', 'origem', 'conteudo', 'qualidade', 'mapa']) {
    await pg.evaluate((x) => { location.hash = x; }, id); await pg.waitForTimeout(400);
    const pequenos = await pg.evaluate(() => [...document.querySelectorAll('button, select, input, summary, a')].filter((e) => e.offsetParent && !e.closest('p, li, td, small'))
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width < 24 || r.height < 24; }).map((e) => e.textContent.trim().slice(0, 30)));
    assert.deepEqual(pequenos, [], `alvos pequenos em #${id}`);
  }
  await pg.evaluate(() => { location.hash = 'essencial'; }); await pg.waitForTimeout(300);
  // TEL-08: modo e "Quem volta" combinam; nenhuma meta passa do total de visitas com meta

  assert.match(await pg.locator('.modo').textContent(), /reconhece quem volta/);
  assert.ok((await titulos(pg)).includes('Quem volta'));
  const totalMeta = await pg.evaluate(() => Number(document.querySelector('.destaque-numero .card b').textContent.replace(/\D/g, '')));
  const metasDemo = await pg.evaluate(() => [...[...document.querySelectorAll('section')].find((x) => x.querySelector('h2')?.textContent === 'Metas').querySelectorAll('.card b')]
    .map((b) => Number(b.textContent.replace(/\D/g, ''))));
  assert.ok(metasDemo.length && Math.max(...metasDemo) <= totalMeta, `cada meta (${metasDemo}) cabe nas ${totalMeta} visitas com meta`);
  // TEL-08: a demonstração é um exemplo fixo de 30 dias; período e filtros sem efeito ficam desligados e dizem por quê

  assert.ok(await pg.locator('#f-disp').isDisabled() && await pg.locator('#dias').isDisabled());
  assert.match(await pg.locator('#f-disp').getAttribute('title'), /exemplo fixo de 30 dias/);
  await pg.keyboard.press('Escape');

  assert.ok(!(await pg.locator('#f-disp').isVisible()), 'Esc fecha');
  await c.close();
}
// 7b) Essencial redesenhada: gráfico das visitas contra o período anterior, pontos de atenção (com a campanha sem
//     contato vinda da mesma consulta da aba Campanhas, sem buscar de novo), taxas em p.p., tabela ordenável,
//     volume × conversão em Origem, filtros explicados na aba Campanhas e coleta desligada que não parece zero
{
  const t = await abrir(); await entrar(t.pg);
  assert.ok((await titulos(t.pg)).includes('Evolução das visitas') && (await titulos(t.pg)).includes('Pontos de atenção'));
  const graf = t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Evolução das visitas$/ }) });
  assert.match(await graf.locator('.legenda').textContent(), /Período atual.*Período anterior/);
  assert.equal(await graf.locator('svg path').count(), 3, 'área, linha atual e linha anterior');
  assert.match(await graf.locator('svg').getAttribute('aria-label'), /no total.*no período anterior/);
  await graf.locator('svg').scrollIntoViewIfNeeded();
  const caixaSvg = await graf.locator('svg').boundingBox();
  await t.pg.mouse.move(caixaSvg.x + caixaSvg.width / 2, caixaSvg.y + caixaSvg.height / 2);
  assert.match(await graf.locator('.dica-graf').textContent(), /\d+ visitas.*anterior/, 'dica no mouse com o dia e o anterior');
  const atencao = t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Pontos de atenção$/ }) });
  assert.equal(await atencao.locator('li').count(), 3, 'três de cara');
  assert.match(await atencao.locator('li').first().textContent(), /✕/, 'o mais grave primeiro, com ícone além da cor');
  if (await atencao.getByText(/^Ver todos/).isVisible()) await atencao.getByText(/^Ver todos/).click();
  const todos = await atencao.locator('li').allTextContents();
  assert.ok(todos.some((x) => /Maior queda na progressão do funil: iniciou o pagamento → comprou/.test(x)) && todos.some((x) => /LCP de/.test(x)) && todos.some((x) => /O mais comum:/.test(x)));

  const pedidosCamp = t.pedidos.filter((p) => p.params.campanhas === '1').length;
  assert.equal(pedidosCamp, 1, 'a Essencial consulta as campanhas uma vez');
  // UX-07: destaque no topo com o indicador escolhido, datas escritas e a ação recomendada (o ponto mais grave)
  const dest = t.pg.locator('section.destaque');
  assert.match(await dest.locator('.destaque-datas').textContent(), /\d\d\/\d\d.* contra \d\d\/\d\d.*(hoje parcial, até \d\d:\d\d|dias encerrados)/);
  assert.equal(await dest.locator('select').inputValue(), 'conversoes', 'com metas, o padrão é conversões');
  await dest.locator('select').selectOption('visitas');
  assert.match(await dest.locator('.destaque-numero').textContent(), /Visitas \(sessões\)/);
  assert.equal(await t.pg.evaluate(() => localStorage.getItem('tel-principal:meu-site')), 'visitas', 'a escolha fica por site');
  const primeiroPonto = (await atencao.locator('li strong').first().textContent()).replace(/^\S+ /, '');
  assert.ok((await dest.locator('.acao-recomendada').textContent()).includes(primeiroPonto), 'a ação é o ponto mais grave');
  // a mesma página lenta e com erro vira um ponto só
  assert.equal(todos.filter((x) => /Página lenta|Vários problemas em/.test(x)).length, new Set(todos.filter((x) => /Página lenta|Vários problemas em/.test(x)).map((x) => x.match(/(?:lenta|em): (\S+)/)?.[1])).size, 'uma linha por página');

  // a taxa de saída compara em pontos percentuais
  const saida = await t.pg.locator('.resumo .card', { hasText: 'Saíram na 1ª página' }).textContent();
  assert.match(saida, /[▲▼] [\d,]+ p\.p\./);
  // tabela ordenável: Visitas do maior para o menor, de novo inverte; o "—" fica no fim
  await aba(t.pg, 'Audiência');
  const fontes = t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Fontes$/ }) });
  const primeira = () => fontes.locator('tbody tr').first().locator('td').first().textContent();
  await fontes.locator('th button', { hasText: 'Visitas' }).first().click();
  assert.equal(await primeira(), 'google');
  assert.equal(await fontes.locator('th', { hasText: 'Visitas' }).first().getAttribute('aria-sort'), 'descending');
  await fontes.locator('th button', { hasText: 'Visitas' }).first().click();
  assert.match(await primeira(), /HYPERLINK/, 'a menor primeiro');
  await fontes.locator('th button', { hasText: 'Valor' }).click();
  assert.equal(await fontes.locator('tbody tr').last().locator('td').last().textContent(), '—', 'sem valor vai para o fim');
  const vc = t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Volume × conversão$/ }) });
  assert.equal(await vc.locator('svg g[role=img]').count(), 7, 'só fontes com 30 visitas ou mais');
  await vc.locator('svg g[role=img]', { hasText: 'newsletter' }).hover();
  assert.match(await vc.locator('.dica-graf').textContent(), /newsletter.*420 visitas.*24 conversões/);
  // nenhuma campanha nova pedida ao abrir a aba Campanhas: usa a resposta guardada
  await aba(t.pg, 'Campanhas');
  assert.equal(t.pedidos.filter((p) => p.params.campanhas === '1').length, pedidosCamp, 'aba Campanhas reaproveita a consulta');
  assert.match(await t.pg.getAttribute('#f-fonte', 'title'), /Não vale na aba Campanhas/);
  await t.c.close();
  const antes = REL.config; REL.config = { visitante_dia: false };
  const t2 = await abrir(); await entrar(t2.pg);
  assert.match(await t2.pg.locator('.resumo .card', { hasText: 'Visitantes por dia, somados' }).textContent(), /coleta desligada/);
  await t2.c.close(); REL.config = antes;
}
// 7c) Revisão do redesenho: sem dado não vira zero (gráfico e campanhas), "nada fora do normal" diz o que não deu
//     para avaliar, o link do ponto de atenção leva à linha certa, nomes da dispersão sem encavalar, retenção
//     ordenada por alcance e maturação em cada retorno
{
  const camp = (contatos, estado = 'completa') => ({ cobertura: { estado, desde: '2026-01-01', metas: true }, contatos_configurados: contatos !== null,
    campanhas: [{ id: 9, nome: 'Panfleto bairro', canal: 'offline', utm_campaign: 'panfleto', proxy: null, inicio: '2026-11-01', fim: null,
      visitas: 50, contatos, contatos_pos_campanha: contatos, investimento: 400, rateado: false, custo_por_contato: null }],
    total: { visitas: 50, contatos, investimento: 400, custo_por_contato: null } });
  const atencaoDe = (pg) => pg.locator('section', { has: pg.locator('h2', { hasText: /^Pontos de atenção$/ }) });
  // contatos null (sem meta de conversão): não é "sem contatos", entra no que não deu para avaliar
  let t = await abrir(); t.definirCampanhas(camp(null)); await entrar(t.pg); await t.pg.waitForTimeout(300);
  { const v = atencaoDe(t.pg).getByText(/^Ver todos/); if (await v.isVisible()) await v.click(); }
  assert.ok(!(await atencaoDe(t.pg).textContent()).includes('Campanha sem contatos'), 'null não é zero');
  assert.match(await atencaoDe(t.pg).locator('.dica').last().textContent(), /Sem dado ou base para avaliar: .*contatos das campanhas \(nenhuma meta de conversão\)/);
  await t.c.close();
  // zero com a origem guardada no período todo: ponto de atenção, e o link vai à linha da campanha na aba
  t = await abrir(); t.definirCampanhas(camp(0)); await entrar(t.pg); await t.pg.waitForTimeout(300);
  { const v = atencaoDe(t.pg).getByText(/^Ver todos/); if (await v.isVisible()) await v.click(); }
  const item = atencaoDe(t.pg).locator('li', { hasText: 'Campanha sem contatos: Panfleto bairro' });
  assert.equal(await item.locator('a').textContent(), 'Ver a campanha em Campanhas →');
  await item.locator('a').click(); await t.pg.waitForTimeout(600);
  assert.equal(await t.pg.evaluate(() => location.hash), '#campanhas');
  assert.match(await t.pg.locator('tr.alvo').textContent(), /Panfleto bairro/, 'destaca a linha da campanha');
  await t.c.close();
  // com filtro ligado, o alerta de campanha diz que é do projeto inteiro; consulta que falha não vira "nada fora do normal"
  t = await abrir(); t.definirCampanhas(camp(0)); await entrar(t.pg); await t.pg.waitForTimeout(300);
  await t.pg.selectOption('#f-disp', 'celular'); await t.pg.waitForTimeout(500);
  { const v = atencaoDe(t.pg).getByText(/^Ver todos/); if (await v.isVisible()) await v.click(); }
  assert.match(await atencaoDe(t.pg).locator('li', { hasText: 'Campanha sem contatos' }).textContent(), /projeto inteiro: os filtros .* não valem para campanhas/);
  await t.c.close();
  t = await abrir();
  await t.c.route((u) => u.searchParams.get('campanhas') === '1', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"erro":"falhou"}', headers: { 'access-control-allow-origin': '*' } }));
  await entrar(t.pg); await t.pg.waitForTimeout(400);
  assert.match(await atencaoDe(t.pg).locator('.dica').last().textContent(), /campanhas \(não consegui consultar\)/);
  await t.c.close();
  // zero com cobertura parcial: zero observado não é conclusão
  t = await abrir(); t.definirCampanhas(camp(0, 'parcial')); await entrar(t.pg); await t.pg.waitForTimeout(300);
  { const v = atencaoDe(t.pg).getByText(/^Ver todos/); if (await v.isVisible()) await v.click(); }
  assert.ok(!(await atencaoDe(t.pg).textContent()).includes('Campanha sem contatos'));
  assert.match(await atencaoDe(t.pg).locator('.dica').last().textContent(), /origem das visitas guardada só em parte do período/);
  // o link do formulário cai no cartão do campo, não só na aba
  await atencaoDe(t.pg).getByRole('link', { name: 'Ver o campo em Conversão →' }).click(); await t.pg.waitForTimeout(400);
  assert.equal(await t.pg.evaluate(() => location.hash), '#conversao');
  assert.match(await t.pg.locator('.cv-atritos .card.alvo').textContent(), /telefone/);
  await t.c.close();
  // sem funil e sem formulário: "nada fora do normal no que deu para avaliar" + a lista do que faltou;
  // com menos de 30 visitas: "ainda não dá para avaliar", nunca o verde de "tudo normal"
  const salvo = structuredClone(REL);
  Object.assign(REL, { funil: [], campos: [], campos_anterior: [], erros: [], paginas: REL.paginas.map((p) => ({ ...p, lcp_p75_ms: 1000, inp_p75_ms: 100 })) });
  REL.resumo = { ...REL.resumo, conversoes: 196 }; REL.anterior = { ...REL.anterior, conversoes: 171 };
  t = await abrir(); t.definirCampanhas(camp(9)); await entrar(t.pg); await t.pg.waitForTimeout(300);
  assert.equal(await atencaoDe(t.pg).locator('li').textContent(), 'Nada fora do normal no que deu para avaliar.');
  assert.match(await atencaoDe(t.pg).locator('.dica').last().textContent(), /funil, formulário/);
  await t.c.close();
  REL.resumo = { ...REL.resumo, sessoes: 12 };
  t = await abrir(); t.definirCampanhas(camp(9)); await entrar(t.pg); await t.pg.waitForTimeout(300);
  assert.match(await atencaoDe(t.pg).locator('li.sem-base').textContent(), /^Ainda não dá para avaliar: menos de 30 visitas/);
  await t.c.close();
  // gráfico: a coleta começou no meio do período e não há período anterior: sem zeros inventados
  Object.assign(REL, structuredClone(salvo));
  REL.por_dia = REL.por_dia.slice(-10); REL.por_dia_anterior = [];
  t = await abrir(); await entrar(t.pg);
  const graf = t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Evolução das visitas$/ }) });
  assert.equal(await graf.locator('svg path').count(), 2, 'área e linha atual, sem tracejada');
  assert.match(await graf.locator('.legenda').textContent(), /Período anterior: sem dado.*Sem linha = sem dado ainda, não zero/);
  const [x0] = (await graf.locator('svg path').last().getAttribute('d')).slice(1).split(',').map(Number);
  assert.ok(x0 > 200, 'a linha começa no 1º dia com dado, não no início do período');
  await t.c.close();
  Object.assign(REL, structuredClone(salvo));
}
// 7d) No modo demonstração (sem API): nomes da dispersão sem encavalar em nenhuma largura, retenção explica a ordem,
//     maturação junto do retorno de cada campanha
//     (os números da demonstração mudam com o dia: os rótulos são conferidos em 7 dias seguidos, auditoria P02)
for (const dia of [null, '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26']) for (const largura of [390, 1280]) {
  const c = await navegador.newContext({ locale: 'pt-BR', viewport: { width: largura, height: 900 } }), pg = await c.newPage();
  if (dia) await pg.clock.setFixedTime(new Date(`${dia}T15:00:00Z`));
  await pg.goto(PAINEL + '?demo#origem'); await pg.waitForTimeout(400);
  const caixas = await pg.locator('section', { has: pg.locator('h2', { hasText: /^Volume × conversão$/ }) }).locator('svg text').evaluateAll((ts) =>
    ts.filter((t) => !/^[\d.,]+%?$|visitas/.test(t.textContent)).map((t) => { const b = t.getBBox(); return [b.x, b.y, b.x + b.width, b.y + b.height, t.textContent]; }));
  for (const [i, a] of caixas.entries()) for (const b of caixas.slice(i + 1))
    assert.ok(!(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]), `${dia ?? 'hoje'}, ${largura}px: "${a[4]}" encavala "${b[4]}"`);
  if (largura === 1280 && !dia) {
    await pg.goto(PAINEL + '?demo#conteudo'); await pg.waitForTimeout(300);
    assert.match(await pg.locator('section', { has: pg.locator('h2', { hasText: /^Retenção de conteúdo$/ }) }).locator('.dica').textContent(), /ordem é por alcance.*não a posição na página/);
    await pg.goto(PAINEL + '?demo#campanhas'); await pg.waitForTimeout(400);
    assert.match(await pg.locator('.cp-ret li', { hasText: 'Black Friday Instagram' }).textContent(), /Base pequena.*Em maturação · 9 abertos/);
    assert.ok(!(await pg.locator('.cp-ret li', { hasText: 'Vitrine QR Code' }).textContent()).includes('maturação'), 'sem negócio aberto, sem selo');
    assert.match(await pg.locator('.camp-resumo').textContent(), /Maior retorno observado: Black Friday Instagram \(.*base pequena, em maturação: 9 negócios abertos, R\$\s3\.100,00 sem origem podem mudar a ordem: ainda não conclusivo\)/);
    // o 1º dia do período começa na hora da consulta (parcial): o gráfico começa no dia seguinte, a não ser à meia-noite
    await pg.goto(PAINEL + '?demo#essencial'); await pg.waitForTimeout(300);
    const [rotulo, desde] = await pg.evaluate(() => [document.querySelector('.grafico svg').closest('[aria-label]')?.getAttribute('aria-label') ?? document.querySelector('.grafico').getAttribute('aria-label'), REL.desde]);
    const meiaNoite = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(desde)) === '00:00';
    const d0 = new Date(Date.parse(desde) + (meiaNoite ? 0 : 864e5));
    assert.ok(rotulo.includes('de ' + new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(d0)), `começa no 1º dia completo: ${rotulo}`);
  }
  await c.close();
}
// 8) formulário acionável: sugestão e comparação só com base mínima; recusa em português; tipo estranho não quebra
{
  const form = (pg) => pg.locator('section', { has: pg.locator('h2', { hasText: /^Formulário$/ }) });
  const t = await abrir(); await entrar(t.pg); await aba(t.pg, 'Conversão');
  const sug = await form(t.pg).locator('.sugestoes li').allTextContents();
  assert.equal(sug.length, 3, 'as 3 piores');
  assert.match(sug[0], /"cartao".*fora do formato pedido \(60 vezes\)/);
  assert.ok((await form(t.pg).textContent()).includes('▲ 7,7 p.p.'), 'telefone piorou em relação ao período anterior');
  await t.c.close();
  const salvo = { campos: REL.campos, erros: REL.campos_erros };
  REL.campos = REL.campos.map((c) => ({ ...c, chegaram: 20, pararam: 10 }));
  REL.campos_erros = [...REL.campos_erros, { caminho: '/carrinho', campo: 'cep', erro: '__proto__', n: 999 }];
  const t2 = await abrir(); await entrar(t2.pg); await aba(t2.pg, 'Conversão');
  const txt = await form(t2.pg).textContent();
  assert.equal(await form(t2.pg).locator('.sugestoes li').count(), 0, 'base pequena: sem sugestão');
  assert.ok(txt.includes('Sem sugestão ainda') && !/[▲▼]/.test(txt), 'base pequena: sem comparação');
  Object.assign(REL, { campos: salvo.campos, campos_erros: salvo.erros });
  await t2.c.close();
}

// 8b) Conversão e Conteúdo: alcance e progressão do funil, atritos do formulário e retenção das páginas.
{
  const t = await abrir(); await entrar(t.pg); await aba(t.pg, 'Conversão');
  const funilSec = t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Funil$/ }) });
  assert.deepEqual(await funilSec.locator('.cards .card span').allTextContents(), ['Maior queda na progressão', 'Progressão · chegaram ao fim', 'Alcance do último passo']);
  assert.match(await funilSec.textContent(), /82,4%Maior queda na progressão.*104Progressão · chegaram ao fim.*118Alcance do último passo/);
  assert.match(await funilSec.textContent(), /Base: [\d.]+ visitas do resumo/);
  assert.equal(await funilSec.locator('.cv-passo').count(), 5);
  assert.doesNotMatch((await funilSec.locator('.cv-passo span').allTextContents()).join(' '), /−|perd|abandon/i, 'alcance sem perda inferida');
  const primeiraPassagem = funilSec.locator('.cv-perda').first();
  assert.match(await primeiraPassagem.textContent(), /Progressão: 3\.900 de [\d.]+ avançaram/);
  assert.doesNotMatch(await primeiraPassagem.getAttribute('class'), /cv-pior/, 'a abertura do site fica fora do destaque');
  const destaque = funilSec.locator('.cv-perda.cv-pior');
  assert.equal(await destaque.count(), 1);
  assert.match(await destaque.textContent(), /✕ maior queda na progressão · Progressão: 104 de 590 avançaram \(17,6%\) · 3 min 30 s desde o passo anterior \(mediana de 104 avanços\)/);
  await destaque.locator('summary').click();
  assert.match(await destaque.locator('details').textContent(), /Origem: google 52 de 266.*Aparelho: celular 57 de 413.*Denominador: visitas que fizeram a sequência até o passo anterior/);
  const linhasFunil = await funilSec.locator('tbody tr').evaluateAll(rows => rows.map(tr => Array.from(tr.cells, td => td.textContent)));
  assert.deepEqual(linhasFunil.at(-2), ['iniciou o pagamento', '620', '590', '50% (590 de 1.180)', '486']);
  assert.deepEqual(linhasFunil.at(-1), ['comprou', '118', '104', '17,6% (104 de 590)', '0']);
  const entradas = t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Como chegaram ao funil$/ }) });
  assert.match(await entradas.locator('thead').textContent(), /Base de visitas.*Progressão · chegaram ao fim/);

  const atr = t.pg.locator('.cv-atritos .card');
  assert.equal(await atr.count(), 4);
  assert.match(await atr.nth(0).textContent(), /53,3%.*cartao.*n = 300.*Maior abandono/, 'pior primeiro');
  assert.match(await atr.nth(1).textContent(), /29,8%.*telefone.*antes: 22,1%.*▲ 7,7 p\.p\..*Piorou/, 'piorou 5 p.p. ou mais');
  assert.ok(!(await atr.nth(2).textContent()).includes('Piorou'), 'subir 2,6 p.p. não é "piorou"');
  // outras ordens: mais pessoas perdidas e maior piora
  const ordemAtr = t.pg.locator('.cv-ordem select');
  await ordemAtr.selectOption('perda');
  const maisPerdas = [...REL.campos].filter((c) => +c.chegaram >= 30).sort((x, y) => y.pararam - x.pararam)[0].campo;
  assert.ok((await atr.nth(0).textContent()).includes(maisPerdas), 'mais pessoas perdidas primeiro');
  assert.equal(await atr.count(), 4, 'mesmos campos');
  await ordemAtr.selectOption('piora');
  assert.match(await atr.nth(0).textContent(), /telefone.*Piorou/, 'maior piora primeiro');
  await ordemAtr.selectOption('taxa');
  await aba(t.pg, 'Páginas');
  const ret = t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Retenção de conteúdo$/ }) });
  assert.equal(await ret.locator('.cv-ret').count(), 2);
  assert.deepEqual(await ret.locator('.cv-ret').first().locator('.cv-parte > span').allTextContents(), ['topo', 'destaques', 'depoimentos'], 'da mais vista para a menos vista');
  assert.match(await ret.locator('.cv-ret').first().textContent(), /depoimentos33%7 s de permanência/);
  await t.c.close();
  // Servidor com o formato antigo: pares já medidos, mas só o alcance tem a base adequada.
  const salvoFunil = REL.funil, salvoBase = REL.funil_base, salvoTrans = [REL.funil_transicoes, REL.funil_sequencia];
  REL.funil = [{ etapa: 'Produto', ordem: 1, sessoes: 10 }, { etapa: 'Carrinho', ordem: 2, sessoes: 20 }];
  delete REL.funil_base;
  const tf = await abrir(); await entrar(tf.pg); await aba(tf.pg, 'Conversão');
  const secF = tf.pg.locator('section', { has: tf.pg.locator('h2', { hasText: /^Funil$/ }) });
  assert.equal(await secF.locator('.cv-perda').count(), 0);
  assert.deepEqual(await secF.locator('.cards .card span').allTextContents(), ['Alcance do último passo']);
  assert.match(await secF.textContent(), /Este servidor ainda não informa a progressão/);
  assert.doesNotMatch(await secF.locator('table').textContent(), /Taxa de avanço|Progressão até aqui/);
  REL.funil = salvoFunil; REL.funil_base = salvoBase; await tf.c.close();

  // auditoria F03/F04: passos deduzidos (servidor novo sem a lista) avisam e levam às Configurações, onde a lista é salva
  REL.funil_sequencia = { ...salvoTrans[1], declarado: false };
  const td = await abrir({ funil: [] }); await entrar(td.pg); await aba(td.pg, 'Conversão');
  const secD = td.pg.locator('section', { has: td.pg.locator('h2', { hasText: /^Funil$/ }) });
  assert.match(await secD.locator('p[role=note]').textContent(), /Passos deduzidos do que aconteceu no período: um passo que ninguém fez some daqui/);
  await secD.locator('p[role=note] button:text-is("Configurações")').click(); await td.pg.waitForTimeout(400);
  assert.ok(await td.pg.isVisible('textarea[name=funil]'), 'abre já nas opções técnicas');
  await td.pg.fill('textarea[name=funil]', ' viu produto\ncarrinho\n\ncarrinho\ncomprou ');
  await td.pg.click('button:text-is("Salvar coleta e privacidade")'); await td.pg.waitForTimeout(300);
  assert.deepEqual(td.ultimo().corpo.funil, ['viu produto', 'carrinho', 'comprou'], 'em ordem, sem vazio nem repetido');
  await td.c.close();
  REL.funil_sequencia = { ...salvoTrans[1], declarado: true };
  const tdd = await abrir(); await entrar(tdd.pg); await aba(tdd.pg, 'Conversão');
  assert.equal(await tdd.pg.locator('section', { has: tdd.pg.locator('h2', { hasText: /^Funil$/ }) }).locator('p[role=note]').count(), 0, 'declarado: sem aviso');
  REL.funil_sequencia = salvoTrans[1]; await tdd.c.close();

  // RM-02: conversões para os anúncios: desligado por padrão, mostra a plataforma ligada, o envio recusado e trava no modo estrito
  const tc = await abrir({ conversoes: { meta: true, google: false, envios: { meta: { enviadas: 12, recusadas: 2, ultimo_erro: 'Meta: 400 <b>pixel</b> errado', ultimo_erro_em: '2026-12-20' } } } });
  await entrar(tc.pg); await tc.pg.click('text=Configurações'); await tc.pg.waitForTimeout(300);
  const conv = tc.pg.locator('input[name=conversoes]'), listaConv = tc.pg.locator('.config-conv');
  assert.equal(await conv.isChecked(), false);
  assert.match(await listaConv.textContent(), /Meta Ads: ligado nos segredos do servidor · 12 enviadas em 30 dias, 2 recusadas Último erro: Meta: 400 <b>pixel<\/b> errado/);
  assert.match(await listaConv.textContent(), /Google Ads: sem as chaves/);
  assert.equal(await listaConv.locator('b').count(), 0, 'o erro da plataforma entra como texto');
  await conv.check(); await tc.pg.click('button:text-is("Salvar coleta e privacidade")'); await tc.pg.waitForTimeout(300);
  assert.equal(tc.ultimo().corpo.config.conversoes, true);
  await tc.pg.check('input[name=estrito]');
  assert.equal(await conv.isDisabled(), true); assert.equal(await conv.isChecked(), false);
  await tc.c.close();

  // 8 campos de 1 visita e 100% não escondem o campo com base (achado 07)
  const salvoCampos = REL.campos;
  REL.campos = [...Array.from({ length: 8 }, (_, i) => ({ caminho: '/f', campo: 'raro' + i, chegaram: 1, pararam: 1, erros: 0 })),
    { caminho: '/f', campo: 'email', chegaram: 200, pararam: 40, erros: 0 }];
  const t2 = await abrir(); await entrar(t2.pg); await aba(t2.pg, 'Conversão');
  const atr2 = t2.pg.locator('.cv-atritos .card');
  assert.equal(await atr2.count(), 8);
  assert.match(await atr2.nth(0).textContent(), /20%.*email.*Maior abandono/, 'campo com base primeiro');
  assert.match(await atr2.nth(1).textContent(), /~100%.*raro/);
  await t2.c.close();
  REL.campos = salvoCampos;
}
// 9) aviso do "direto": só com mais de 70% direto e nenhuma campanha; some com campanha ou com o filtro de fonte ligado
{
  const salvo = { fontes: REL.fontes, campanhas: REL.campanhas, resumo: REL.resumo, filtros: REL.filtros };
  Object.assign(REL, { fontes: [{ fonte: 'direto', meio: 'direto', sessoes: 28, visitantes: 25, conversoes: 1 },
    { fonte: 'instagram', meio: 'social', sessoes: 5, visitantes: 5, conversoes: 0 }], campanhas: [], resumo: { ...REL.resumo, sessoes: 33 } });
  const aviso = async (pg) => (await pg.locator('main .aviso').allTextContents()).join(' | ');
  const t = await abrir(); await entrar(t.pg);
  const txt = await aviso(t.pg);
  assert.match(txt, /84,8% \(28 de 33\) das visitas chegaram como "direto"/, 'aviso na Essencial, com o n');
  assert.ok(txt.includes('Links de divulgação'), 'aponta para o gerador de links');
  await aba(t.pg, 'Audiência');
  assert.match(await aviso(t.pg), /chegaram como "direto"/, 'aviso também na aba Origem');
  await t.c.close();
  for (const [mudanca, motivo] of [[{ campanhas: [{ campanha: 'bf', fonte: 'instagram', sessoes: 5, conversoes: 0 }] }, 'com campanha'],
    [{ filtros: { ...REL.filtros, fonte: 'direto' } }, 'com filtro de fonte'],
    [{ fontes: [{ fonte: 'direto', meio: 'direto', sessoes: 20 }, { fonte: 'google', meio: 'busca', sessoes: 13 }] }, 'com 70% ou menos']]) {
    const antes = { ...REL }; Object.assign(REL, mudanca);
    const t2 = await abrir(); await entrar(t2.pg);
    assert.equal(await t2.pg.locator('main .aviso').count(), 0, 'sem aviso ' + motivo);
    await t2.c.close(); Object.assign(REL, antes);
  }
  Object.assign(REL, salvo);
}

// 10) links de divulgação: link completo com utm, curto baixado com a prévia da página de destino (escapada) e
//     o redirecionamento certo; sem site cadastrado pede o endereço completo; texto estranho não vira código
{
  const salvo = REL.site; REL.site = 'https://exemplo.com.br';
  const t = await abrir(); await entrar(t.pg);
  await t.c.route('https://exemplo.com.br/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' },
    body: '<html><head><title>Agenda</title><meta name="description" content="Marque &quot;já&quot;"><meta property="og:image" content="https://exemplo.com.br/a.png">' +
      '<meta property="og:title" content="x&quot;><script>window.__xss=1</script>"><meta name="viewport" content="w"><script>window.__xss=1</script></head></html>' }));
  await aba(t.pg, 'Audiência');
  const sec = t.pg.locator('section.links');
  assert.equal(await sec.locator('input[name=nome]').inputValue(), 'ig', 'Bio do Instagram vem primeiro');
  await sec.locator('input[name=destino]').fill('/agendar');
  await sec.getByText('Criar link').click();
  const txt = await sec.textContent();
  assert.ok(txt.includes('https://exemplo.com.br/agendar?utm_source=instagram&utm_medium=social&utm_campaign=bio'), 'link completo');
  assert.ok(txt.includes('exemplo.com.br/ig'), 'link curto');
  const [baixado] = await Promise.all([t.pg.waitForEvent('download'), sec.getByText('Baixar ig.html').click()]);
  assert.equal(baixado.suggestedFilename(), 'ig.html');
  const html = readFileSync(await baixado.path(), 'utf8');
  assert.ok(html.includes('location.replace("/agendar?utm_source=instagram&utm_medium=social&utm_campaign=bio")'), 'redireciona');
  assert.ok(html.includes('url=/agendar?utm_source=instagram&amp;utm_medium=social&amp;utm_campaign=bio"'), 'sem JS também');
  assert.ok(html.includes('<title>Agenda</title>') && html.includes('og:image') && html.includes('Marque &quot;já&quot;'), 'prévia copiada');
  assert.ok(!html.includes('viewport" content="w"') && (html.match(/<script>/g) || []).length === 1, 'só a prévia, nada de script da página');
  assert.ok(html.includes('content="x&quot;&gt;&lt;script&gt;'), 'conteúdo da prévia escapado');
  assert.match(await sec.textContent(), /mesma da página de destino/);
  // UX-09: destino e teste à vista; o curto fica "publicação pendente" até alguém conferir que está no ar
  assert.match(txt, /Destino: https:\/\/exemplo\.com\.br\/agendar/);
  assert.equal(await sec.getByRole('link', { name: /Testar o link/ }).getAttribute('href'), 'https://exemplo.com.br/agendar?utm_source=instagram&utm_medium=social&utm_campaign=bio');
  assert.match(await sec.locator('.curto-situacao').textContent(), /publicação pendente/);
  await sec.getByText('Conferir o link curto').click(); await t.pg.waitForTimeout(300);
  assert.match(await sec.locator('.curto-situacao').textContent(), /no ar/);
  // "Criar link ou QR" na aba Campanhas leva ao gerador, com o foco em "Onde você vai divulgar"
  await aba(t.pg, 'Campanhas'); await t.pg.waitForTimeout(250);
  await t.pg.locator('section.campanhas-roi .criar-link').click(); await t.pg.waitForTimeout(700);
  assert.equal(await t.pg.evaluate(() => location.hash), '#origem');
  assert.equal(await t.pg.evaluate(() => document.activeElement.name), 'onde');
  await aba(t.pg, 'Audiência');


  // QR code: o da tela, o PNG e o SVG baixados levam ao link completo (lidos por um leitor de QR, como a câmera do celular)
  const lerQR = ({ w, h, px }) => jsQR(Uint8ClampedArray.from(px), w, h)?.data;
  const tela = await sec.locator('.qr canvas').evaluate((c) => ({ w: c.width, h: c.height, px: [...c.getContext('2d').getImageData(0, 0, c.width, c.height).data] }));
  const completo = 'https://exemplo.com.br/agendar?utm_source=instagram&utm_medium=social&utm_campaign=bio';
  assert.equal(lerQR(tela), completo, 'QR da tela');
  const [png] = await Promise.all([t.pg.waitForEvent('download'), sec.getByText('Baixar PNG').click()]);
  assert.equal(png.suggestedFilename(), 'qrcode-ig.png');
  const [svg] = await Promise.all([t.pg.waitForEvent('download'), sec.getByText('Baixar SVG (gráfica)').click()]);
  assert.equal(svg.suggestedFilename(), 'qrcode-ig.svg');
  for (const [arquivo, tipo] of [[await png.path(), 'image/png'], [await svg.path(), 'image/svg+xml']]) {
    const lido = await t.pg.evaluate(async ([b64, tipo]) => {
      const img = new Image(); img.src = `data:${tipo};base64,${b64}`; await img.decode();
      const c = document.createElement('canvas'); c.width = c.height = 600;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, 600, 600);
      return { w: 600, h: 600, px: [...g.getImageData(0, 0, 600, 600).data] };
    }, [readFileSync(arquivo).toString('base64'), tipo]);
    assert.equal(lerQR(lido), completo, 'QR baixado em ' + tipo);
  }
  // o codificador em todos os tamanhos (versões 1 a 40), com acento e emoji (UTF-8)
  const textos = [1, 14, 15, 30, 60, 100, 150, 213, 300, 500, 800, 1200, 1800, 2326].map((n) => ('https://x.com.br/?a=ção😀' + 'abcdefghij'.repeat(240)).slice(0, n));
  const lidos = await t.pg.evaluate((ts) => ts.map((txt) => {
    const c = qrCanvas(qrMatriz(txt), 4 * (qrMatriz(txt).length + 8));
    return { w: c.width, h: c.height, px: [...c.getContext('2d').getImageData(0, 0, c.width, c.height).data], versao: (qrMatriz(txt).length - 17) / 4 };
  }), textos);
  lidos.forEach((l, i) => assert.equal(lerQR(l), textos[i], `QR versão ${l.versao} (${textos[i].length} caracteres)`));
  assert.deepEqual([lidos[0].versao, lidos.at(-1).versao], [1, 40]);

  // outro lugar: campanha com texto estranho; destino escolhido na lista também aceita endereço completo
  await sec.locator('select[name=onde]').selectOption({ label: 'Outro lugar' });
  assert.equal(await sec.locator('input[name=nome]').inputValue(), '');
  await sec.locator('input[name=nome]').fill('Promo_Natal!');
  assert.equal(await sec.locator('input[name=nome]').inputValue(), 'promonatal', 'nome vira só letras, números e hífen');
  await sec.locator('input[name=destino]').fill('https://exemplo.com.br/loja?x=1#topo');
  for (const [k, v] of [['fonte', 'panfleto'], ['meio', 'impresso'], ['campanha', '"</script><b>']]) await sec.locator(`input[name=${k}]`).fill(v);
  await sec.getByText('Criar link').click();
  await t.c.unroute('https://exemplo.com.br/**');
  await t.c.route('https://exemplo.com.br/**', (r) => r.abort());
  const [b2] = await Promise.all([t.pg.waitForEvent('download'), sec.getByText('Baixar promonatal.html').click()]);
  const h2 = readFileSync(await b2.path(), 'utf8');
  assert.ok(h2.includes('location.replace("/loja?x=1&utm_source=panfleto&utm_medium=impresso&utm_campaign=%22%3C%2Fscript%3E%3Cb%3E#topo")'));
  assert.ok(!h2.includes('<title>'), 'sem prévia quando não dá para ler a página');
  assert.match(await sec.textContent(), /sem prévia/);
  assert.equal(await t.pg.evaluate(() => window.__xss), undefined);
  await t.c.close();

  // sem site cadastrado: caminho sozinho não basta
  REL.site = null;
  const t2 = await abrir(); await entrar(t2.pg); await aba(t2.pg, 'Audiência');
  const s2 = t2.pg.locator('section.links');
  await s2.locator('input[name=destino]').fill('/agendar');
  await s2.getByText('Criar link').click();
  assert.match(await s2.textContent(), /endereço completo/);
  await s2.locator('input[name=destino]').fill('javascript:alert(1)');
  await s2.getByText('Criar link').click();
  assert.match(await s2.textContent(), /endereço completo/);
  await s2.locator('input[name=destino]').fill('https://meusite.com.br/');
  await s2.getByText('Criar link').click();
  assert.ok((await s2.textContent()).includes('meusite.com.br/ig'));
  await t2.c.close();
  REL.site = salvo;
}

// 11) mapa de calor: o site abre numa moldura do tamanho de uma tela (topo de tela cheia não estica), rola junto com o
//     mapa pelo telemetria.js de verdade (?mapa), não conta visita (?telemetria=off) e traz controles, contagem e nota
{
  const salvo = REL.site; REL.site = 'https://exemplo.com.br';
  const t = await abrir();
  const coletas = [];
  await t.c.route('https://exemplo.com.br/**', (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === '/telemetria.js') return r.fulfill({ contentType: 'text/javascript', body: readFileSync(new URL('./sdk/telemetria.js', import.meta.url)) });
    if (u.pathname.includes('coletar')) { coletas.push(u.href); return r.fulfill({ status: 204 }); }
    return r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body style="margin:0"><div id="topo" style="height:100vh">topo</div><div style="height:2000px"></div>' +
      '<script src="/telemetria.js" data-projeto="x" data-endpoint="https://exemplo.com.br/functions/v1/coletar"></script></body></html>' });
  });
  await entrar(t.pg);
  // PERF-01/03: abrir o painel (Essencial) não pede o mapa; a aba Mapa pede uma vez, com os mesmos filtros
  assert.ok(t.pedidos.some((p) => p.params.projeto && p.params.mapa === '0'), 'relatório sem mapa');
  assert.ok(!t.pedidos.some((p) => p.params.mapa === '1'), 'Essencial não calcula o mapa');
  await aba(t.pg, 'Mapa de calor'); await t.pg.waitForTimeout(200);
  assert.equal(t.pedidos.filter((p) => p.params.mapa === '1').length, 1);
  assert.equal(await t.pg.locator('.ql-contagem').textContent(), '5.200 cliques nesta página e aparelho');

  assert.match(await t.pg.locator('.ql-nota-mapa').textContent(), /não mostra para onde a pessoa olhou/);
  await t.pg.selectOption('main select', { label: REL.alturas.map((a, i) => [a, i]).filter(([a]) => a.disp === 'computador').map(([a]) => `${a.caminho} · ${a.disp} (${a.cliques.toLocaleString('pt-BR')} cliques)`)[0] });
  await t.pg.waitForTimeout(800);
  assert.equal(await t.pg.locator('.ql-contagem').textContent(), '2.300 cliques nesta página e aparelho');
  const quadro = () => t.pg.frames().find((f) => f.url().startsWith('https://exemplo.com.br/'));
  assert.ok(quadro()?.url().includes('telemetria=off') && quadro().url().includes('mapa'));
  assert.equal(await quadro().evaluate(() => [innerHeight, document.getElementById('topo').offsetHeight].join()), '800,800', 'tela do tamanho de um computador');
  await t.pg.locator('.mapa-rolagem').evaluate((e) => { e.scrollTop = 150; });   // 150 px no painel = 300 px na página (escala 0,5)
  await t.pg.waitForTimeout(300);
  assert.equal(await quadro().evaluate(() => scrollY), 300, 'o fundo rola junto');
  const somaAlfa = () => t.pg.locator('.mapa canvas').evaluate((c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let s = 0; for (let i = 3; i < d.length; i += 4) s += d[i]; return s;
  });
  const alfaAntes = await somaAlfa();
  await t.pg.locator('.ql-intensidade').fill('2');
  await t.pg.locator('.ql-intensidade').dispatchEvent('input');
  assert.ok((await somaAlfa()) > alfaAntes, 'intensidade multiplica a força dos pontos');
  await t.pg.locator('.ql-opacidade').fill('0.2');
  await t.pg.locator('.ql-opacidade').dispatchEvent('input');
  assert.equal(await t.pg.locator('.mapa iframe').evaluate((el) => el.style.opacity), '0.2', 'transparência ajusta opacidade do iframe');
  assert.equal(coletas.length, 0, 'o mapa não conta visita');
  // PERF-05: diz por que o fundo pode ficar em branco e lista em texto o que foi clicado na página
  assert.match(await t.pg.locator('.ql-nota-mapa').textContent(), /X-Frame-Options/);
  assert.deepEqual(await t.pg.locator('#relatorio h3', { hasText: 'Mais clicados nesta página' }).locator('xpath=following-sibling::*[1]').locator('tbody tr td:first-child').allTextContents(),
    REL.cliques.filter((c) => c.caminho === '/').map((c) => c.alvo));
  await t.c.close();
  REL.site = salvo;
}

// 11a) PERF-05: na demonstração o fundo é uma página fictícia desenhada (nenhum site aberto), com o botão onde caem os
//      pontos; a transparência do fundo vale para ela; o mapa rola pelo teclado
{
  const pg = await navegador.newPage({ locale: 'pt-BR' });
  await pg.goto(PAINEL + '?demo#mapa'); await pg.waitForTimeout(500);
  assert.equal(await pg.locator('.mapa iframe').count(), 0, 'nenhum site aberto');
  assert.match(await pg.locator('.ql-nota-mapa').textContent(), /página fictícia/);
  assert.equal(await pg.locator('.mapa .vazio').count(), 0, 'sem o aviso de "só os pontos"');
  const alfa = () => pg.locator('.mapa canvas').evaluate((c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 3; i < d.length; i += 4) s += d[i]; return s; });
  const comFundo = await alfa();
  await pg.locator('.ql-opacidade').fill('0'); await pg.locator('.ql-opacidade').dispatchEvent('input');
  assert.ok(await alfa() < comFundo, 'a transparência apaga a página fictícia');
  // o botão "Ver produtos" do celular está onde caem os pontos (50 %, 620 px)
  const botao = REL.pagina_demo.celular.find((b) => b[0] === 'b' && b[5] === 'Ver produtos');
  assert.ok(botao[1] < 50 && 50 < botao[1] + botao[3] && botao[2] < 620 && 620 < botao[2] + botao[4]);
  await pg.locator('.mapa-rolagem').focus(); await pg.keyboard.press('PageDown'); await pg.waitForTimeout(300);
  assert.ok(await pg.locator('.mapa-rolagem').evaluate((e) => e.scrollTop) > 0, 'rola pelo teclado');
  await pg.close();
}

// 11b) qualidade: régua dos Web Vitals (3 faixas, limites, marcador preso ao fim, coleta desligada, menos de 30 amostras e 150 px)
//      e bloco "Páginas que mais precisam de atenção" (só fora do bom, pior primeiro, com colorir)
{
  const t = await abrir();
  await entrar(t.pg); await aba(t.pg, 'Saúde do site');
  const hs = await t.pg.$$eval('#relatorio h2', (xs) => xs.map((x) => x.textContent));
  assert.deepEqual(hs.slice(0, 3), ['Resumo da saúde', 'Velocidade (Web Vitals)', 'Páginas que mais precisam de atenção'], 'logo depois dos indicadores');
  const vitSec = t.pg.locator('#relatorio section').nth(1);
  assert.equal(await vitSec.locator('.ql-faixas').count(), 3);
  assert.equal(await vitSec.locator('.ql-pino').count(), 3);
  assert.deepEqual(await vitSec.locator('.card').nth(0).locator('.ql-limites i').allTextContents(), ['2,5 s', '4 s']);
  assert.deepEqual(await vitSec.locator('.card').nth(1).locator('.ql-limites i').allTextContents(), ['200 ms', '500 ms']);
  assert.deepEqual(await vitSec.locator('.card').nth(2).locator('.ql-limites i').allTextContents(), ['0,1', '0,25']);
  assert.deepEqual(await vitSec.locator('.card > small').allTextContents(),
    ['◐ precisa melhorar', '5.120 medições', '◐ precisa melhorar', '1.840 medições', '✓ bom', '5.010 medições'], 'cada indicador com a sua base');
  // Páginas que mais precisam de atenção: só fora do bom, pior primeiro, com colorir() (ícone + classe)
  const atSec = t.pg.locator('#relatorio section').nth(2);
  const caminhos = await atSec.locator('tbody tr td:first-child').allTextContents();
  assert.deepEqual(caminhos, ['/produtos/camiseta-basica', '/produtos'], 'só fora do bom e a pior primeiro');
  assert.match(await atSec.locator('tbody tr').nth(0).textContent(), /✕ 4,3 s.*✕ 540 ms.*✕ 0,31/);
  assert.match(await atSec.locator('tbody tr').nth(1).textContent(), /◐ 3,3 s.*◐ 260 ms.*◐ 0,12/);
  // cabe em 150 px (cartões do Resumo) sem estourar nem sobrepor limites
  const cabe150 = await vitSec.evaluate((sec) => {
    const g = sec.querySelector('.cards'); g.style.gridTemplateColumns = 'repeat(3, 150px)';
    return [...g.querySelectorAll('.card')].every((c) => {
      const [a, b] = [...c.querySelectorAll('.ql-limites i')].map((x) => x.getBoundingClientRect());
      return c.scrollWidth <= 150 && a.right + 2 <= b.left;
    });
  });
  assert.ok(cabe150, 'régua e limites cabem em 150 px sem sobreposição');
  await t.c.close();

  // marcador preso ao fim da régua quando passa do limite + aviso de menos de 30 amostras
  const salvoV = REL.vitals, salvoC = REL.config, salvoP = REL.paginas;
  REL.vitals = { lcp_p75_ms: 9500, inp_p75_ms: 180, cls_p75: 0.05, amostras: 12 };
  REL.paginas = REL.paginas.map((p) => ({ ...p, lcp_p75_ms: 1800, inp_p75_ms: 100, cls_p75: 0.02 }));
  const t2 = await abrir(); await entrar(t2.pg); await aba(t2.pg, 'Saúde do site');
  const card0 = t2.pg.locator('#relatorio section').nth(1).locator('.card').first();
  assert.match(await card0.textContent(), /✕ ruim.*pista: menos de 30 amostras/);
  const preso = await card0.evaluate((c) => {
    const barra = c.querySelector('.ql-barra').getBoundingClientRect(), pino = c.querySelector('.ql-pino').getBoundingClientRect();
    return pino.right <= barra.right + 0.5 && pino.right >= barra.right - 2;
  });
  assert.ok(preso, 'marcador preso ao fim da régua quando o valor passa');
  assert.match(await t2.pg.locator('#relatorio section').nth(2).textContent(), /Todas as páginas medidas estão na faixa boa/);
  await t2.c.close();

  // coleta de velocidade desligada: "coleta desligada" em vez de "sem dados"
  REL.config = { velocidade: false };
  REL.vitals = { lcp_p75_ms: null, inp_p75_ms: null, cls_p75: null, amostras: 0 };
  const t3 = await abrir(); await entrar(t3.pg); await aba(t3.pg, 'Saúde do site');
  const txtsOff = await t3.pg.locator('#relatorio section').nth(1).locator('.card > small').allTextContents();
  assert.deepEqual(txtsOff, ['coleta desligada', 'coleta desligada', 'coleta desligada']);
  assert.ok(!(await t3.pg.locator('#relatorio section').nth(1).textContent()).includes('sem dados'));
  await t3.c.close();
  REL.config = salvoC;

  // base de cada indicador (achado 05 do conselheiro): 500 LCP e 4 INP não é "base boa" para o INP; página com INP
  // ruim de 3 medições vai para o fim, marcada "n=3", e não vira ponto de atenção; a de LCP com base vira
  REL.vitals = { lcp_p75_ms: 2000, inp_p75_ms: 600, cls_p75: 0.05, amostras: 500, amostras_lcp: 500, amostras_inp: 4, amostras_cls: 490 };
  REL.paginas = [
    { caminho: '/so-toque', visualizacoes: 500, sessoes: 400, lcp_p75_ms: 1500, inp_p75_ms: 900, cls_p75: 0.02, amostras_lcp: 450, amostras_inp: 3, amostras_cls: 440 },
    { caminho: '/lenta', visualizacoes: 300, sessoes: 250, lcp_p75_ms: 3000, inp_p75_ms: 150, cls_p75: 0.02, amostras_lcp: 200, amostras_inp: 90, amostras_cls: 200 }];
  const t4 = await abrir(); await entrar(t4.pg); await aba(t4.pg, 'Saúde do site');
  const cards4 = t4.pg.locator('#relatorio section').nth(1).locator('.card');
  assert.ok(!(await cards4.nth(0).textContent()).includes('pista'), 'LCP com 500 medições');
  assert.match(await cards4.nth(1).textContent(), /✕ ruim.*4 medições.*pista: menos de 30 amostras/, 'INP com 4 medições é pista');
  const at4 = t4.pg.locator('#relatorio section').nth(2);
  assert.deepEqual(await at4.locator('tbody tr td:first-child').allTextContents(), ['/lenta', '/so-toque'], 'pouca base vai para o fim');
  assert.match(await at4.locator('tbody tr').nth(1).textContent(), /✕ 900 ms · n=3/);
  assert.match(await at4.textContent(), /menos de 30 medições e vai para o fim/);
  await aba(t4.pg, 'Visão geral');
  const verTodos = t4.pg.locator('button', { hasText: /^Ver todos/ });
  if (await verTodos.isVisible()) await verTodos.click();
  const pontos4 = await t4.pg.locator('.atencao').textContent();
  assert.match(pontos4, /Página lenta: \/lenta/);
  assert.ok(!pontos4.includes('/so-toque'), 'INP de 3 medições não vira ponto de atenção');
  await t4.c.close();
  REL.vitals = salvoV; REL.paginas = salvoP;
}
// 11c) ordenação pelo valor original (achado 08): datas dd/mm/aaaa em ordem de calendário, % pela razão e não pelo texto
{
  const salvoD = REL.por_dia, salvoF = REL.fontes;
  REL.por_dia = [{ dia: '2026-11-30', sessoes: 5, visitantes: 4 }, { dia: '2026-12-01', sessoes: 3, visitantes: 3 }, { dia: '2026-11-14', sessoes: 9, visitantes: 8 }];
  REL.fontes = [{ fonte: 'a', meio: 'x', sessoes: 3000, conversoes: 1003 }, { fonte: 'b', meio: 'x', sessoes: 300, conversoes: 101 }, { fonte: 'c', meio: 'x', sessoes: 3, conversoes: 1 }];
  const t = await abrir(); await entrar(t.pg); await aba(t.pg, 'Audiência');
  const dias = t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Visitas por dia$/ }) });
  await dias.locator('th button', { hasText: 'Dia' }).click();
  assert.deepEqual(await dias.locator('tbody td:first-child').allTextContents(), ['14/11/2026', '30/11/2026', '01/12/2026'], 'crescente pelo calendário');
  await dias.locator('th button', { hasText: 'Dia' }).click();
  assert.deepEqual(await dias.locator('tbody td:first-child').allTextContents(), ['01/12/2026', '30/11/2026', '14/11/2026']);
  // 33,4% (1003/3000), 33,7% (101/300) e ~33,3% (1/3): as três têm texto parecido, a ordem vem da razão
  const fts = t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Fontes$/ }) }).last();
  await fts.locator('th button', { hasText: 'Taxa' }).click();
  assert.deepEqual(await fts.locator('tbody td:first-child').allTextContents(), ['b', 'a', 'c'], 'maior razão primeiro');
  await t.c.close();
  REL.por_dia = salvoD; REL.fontes = salvoF;
}

// 12) atribuição e investimento (Contrato + EMENDA 1 itens 9, 10 e 11): dados em ?demo, configuração vazia
//     ("Atribuição não configurada", sem contatos), campanhas (criar/editar com canal e utm_campaign só leitura),
//     investimentos (chave UUID reaproveitada em falha, correção com motivo obrigatório e histórico riscado), sem innerHTML
{
  // ?demo traz dados equivalentes em gerarDemo()
  const cDemo = await navegador.newContext({ locale: 'pt-BR' });
  const pgDemo = await cDemo.newPage();
  await pgDemo.goto(PAINEL + '?demo');
  await pgDemo.click('text=Configurações'); await pgDemo.waitForTimeout(200);
  const secDemo = pgDemo.locator('#atribuicao');
  assert.ok(await secDemo.isVisible(), 'bloco visível no modo demo');
  assert.equal(await secDemo.locator('.atrib-vazia').count(), 0, 'demo já vem configurado');
  assert.equal(await secDemo.locator('.atrib-sem-prazo').count(), 0, 'demo já traz guardar_atribuicao_dias ligado');
  assert.equal(await secDemo.locator('input[name=guardar_atribuicao_dias]').inputValue(), '730');
  assert.match(await secDemo.locator('.atrib-retencao').textContent(), /página de transparência/);
  assert.equal(await secDemo.locator('select[name=receita_tipo]').inputValue(), 'liquida');
  assert.match(await secDemo.locator('textarea[name=conversoes]').inputValue(), /Compra concluída/);
  assert.match(await secDemo.locator('.atrib-campanhas').textContent(), /encerrada/, 'campanha com fim < hoje no demo');
  assert.match(await secDemo.locator('.atrib-campanhas').textContent(), /ativa/, 'campanha em aberto no demo');
  assert.match(await secDemo.locator('.atrib-campanhas').textContent(), /Contatos/, 'demo configurado mostra contatos');
  assert.equal(await secDemo.locator('.atrib-investimentos tr.substituido').count(), 1, 'substituído visível no demo');
  assert.match(await secDemo.locator('.atrib-investimentos').textContent(), /Valor final da fatura/, 'motivo da correção no demo');
  const riscadoDemo = await secDemo.locator('.atrib-investimentos tr.substituido td').first()
    .evaluate((el) => getComputedStyle(el).textDecorationLine);
  assert.ok(riscadoDemo.includes('line-through'), 'substituído aparece riscado no demo');
  await secDemo.getByText('Salvar atribuição').click();
  assert.match(await secDemo.locator('.atrib-regras').textContent(), /Modo demonstração/);
  await cDemo.close();

  // API simulada seguindo o contrato + EMENDA 1 (?projeto=X&atribuicao=1)
  const t = await abrir();
  await entrar(t.pg);
  await t.pg.click('text=Configurações'); await t.pg.waitForTimeout(300);
  assert.ok(t.pedidos.some((p) => p.metodo === 'GET' && p.params.projeto === 'meu-site' && p.params.atribuicao === '1'), 'buscou atribuicao=1');
  const sec = t.pg.locator('#atribuicao');

  // 12a) EMENDA 1 item 11: configuração vazia mostra "Atribuição não configurada" e não mostra contatos
  assert.match(await sec.textContent(), /Atribuição não configurada/, 'aviso quando atribuicao vem vazia');
  assert.equal(await sec.locator('.atrib-sem-prazo').count(), 0, 'sem aviso de prazo enquanto atribuição não está configurada');
  assert.equal(await sec.locator('input[name=guardar_atribuicao_dias]').getAttribute('placeholder'), '730', 'sugestão 730');
  assert.ok(await sec.locator('button:text-is("Lançar investimento")').isDisabled(), 'sem campanha não lança investimento');
  assert.match(await sec.locator('.atrib-investimentos').textContent(), /configure as contas nos segredos das funções/, 'sem conta de anúncios: diz como ligar');

  // cria uma campanha enquanto ainda não configurado: contatos continuam ocultos
  await sec.locator('select[name=campanha_canal]').selectOption('social');
  await sec.locator('input[name=campanha_nome]').fill('Campanha Verão');
  await sec.locator('input[name=utm_campaign]').fill('verao-2020');
  await sec.locator('input[name=proxy]').fill('/verao');
  await sec.locator('input[name=campanha_inicio]').fill('2020-01-05');
  await sec.locator('input[name=campanha_fim]').fill('2020-02-05');
  await sec.getByText('Criar campanha').click(); await t.pg.waitForTimeout(200);
  assert.deepEqual(t.ultimo().corpo, {
    campanha: { canal: 'social', nome: 'Campanha Verão', utm_campaign: 'verao-2020', proxy: '/verao', inicio: '2020-01-05', fim: '2020-02-05' }
  });
  assert.match(await sec.locator('.atrib-campanhas tbody tr').nth(0).textContent(), /encerrada/, 'fim < hoje mostra encerrada');
  assert.match(await sec.textContent(), /Atribuição não configurada/, 'continua não configurada');
  assert.ok(!/contatos/i.test(await sec.textContent()), 'não mostra contatos com configuração vazia');

  // salvar com conversoes vazia mantém "Atribuição não configurada" e sem contatos
  await sec.locator('textarea[name=conversoes]').fill('');
  await sec.locator('input[name=receita_base]').fill('Pedido pago');
  await sec.getByText('Salvar atribuição').click(); await t.pg.waitForTimeout(200);
  assert.match(await sec.textContent(), /Atribuição não configurada/);
  assert.ok(!/contatos/i.test(await sec.textContent()));

  // erro 400 do servidor aparece em português; configuração válida salva, some o aviso e aparecem os contatos
  await sec.locator('textarea[name=estagios]').fill('contato\nproposta\nfechado');
  await sec.getByText('Salvar atribuição').click(); await t.pg.waitForTimeout(200);
  assert.match(await sec.locator('.atrib-regras').textContent(), /fechado e perdido/);

  await sec.locator('textarea[name=conversoes]').fill('Pediu orçamento\nClicou no WhatsApp\n');
  await sec.locator('select[name=receita_tipo]').selectOption('comissao');
  await sec.locator('select[name=receita_unidade]').selectOption('contrato');
  await sec.locator('input[name=receita_base]').fill('10% do contrato fechado');
  await sec.locator('textarea[name=estagios]').fill('novo\nqualificado\nproposta\nfechado\nperdido');
  await sec.locator('textarea[name=motivos_perda]').fill('Preço\nPrazo\nSem resposta');
  await sec.locator('select[name=maturacao_percentil]').selectOption('90');
  await sec.getByText('Salvar atribuição').click(); await t.pg.waitForTimeout(200);
  const postRegra = t.pedidos.filter((p) => p.metodo === 'POST').at(-1);
  assert.deepEqual(postRegra.params, { projeto: 'meu-site', atribuicao: '1' });
  assert.deepEqual(postRegra.corpo, {
    atribuicao: {
      conversoes: ['Pediu orçamento', 'Clicou no WhatsApp'],
      receita: { tipo: 'comissao', unidade: 'contrato', base: '10% do contrato fechado', moeda: 'BRL' },
      estagios: ['novo', 'qualificado', 'proposta', 'fechado', 'perdido'],
      motivos_perda: ['Preço', 'Prazo', 'Sem resposta'],
      maturacao_percentil: 90
    }
  });
  assert.match(await sec.locator('.atrib-regras').textContent(), /Atribuição salva/);
  assert.equal(await sec.locator('.atrib-vazia').count(), 0, 'aviso de não configurada some');
  assert.match(await sec.locator('.atrib-campanhas').textContent(), /Contatos/, 'configurada passa a mostrar contatos');

  // 12a.2) EMENDA 2 item 15: desligado com atribuição configurada mostra o aviso exato; salva 30..3650 ou null via POST { guardar_atribuicao_dias }
  assert.ok((await sec.locator('.atrib-retencao').textContent()).includes(
    'Sem esse prazo, a origem some junto com as medições e o retorno de ciclos longos fica incompleto.'), 'aviso com atribuição configurada e prazo desligado');
  assert.match(await sec.locator('.atrib-retencao').textContent(), /Guardar a origem das visitas por \(dias\)/);
  assert.match(await sec.locator('.atrib-retencao').textContent(), /página de transparência do site/);
  await sec.locator('input[name=guardar_atribuicao_dias]').fill('15');
  await sec.getByText('Salvar prazo').click(); await t.pg.waitForTimeout(200);
  assert.match(await sec.locator('.atrib-retencao').textContent(), /30 a 3650/, 'fora de 30..3650 mostra erro 400');
  await sec.locator('input[name=guardar_atribuicao_dias]').fill('730');
  await sec.getByText('Salvar prazo').click(); await t.pg.waitForTimeout(200);
  assert.deepEqual(t.ultimo().corpo, { guardar_atribuicao_dias: 730 });
  assert.equal(await sec.locator('.atrib-sem-prazo').count(), 0, 'aviso some depois de ligar o prazo');
  // desligar apaga origem e negócios na hora: pede confirmação dizendo isso; recusar não envia nada
  await sec.locator('input[name=guardar_atribuicao_dias]').fill('');
  let pergunta = '';
  t.pg.once('dialog', (d) => { pergunta = d.message(); d.dismiss(); });
  const antesDesligar = t.pedidos.length;
  await sec.getByText('Salvar prazo').click(); await t.pg.waitForTimeout(200);
  assert.match(pergunta, /apaga agora, sem volta, a origem das visitas guardada e todos os negócios do CRM/);
  assert.equal(t.pedidos.length, antesDesligar, 'recusou: nada enviado');
  assert.match(await sec.locator('.atrib-retencao').textContent(), /Vazio = desligado: apaga na hora a origem das visitas e os negócios do CRM guardados/);
  t.pg.once('dialog', (d) => d.accept());
  await sec.getByText('Salvar prazo').click(); await t.pg.waitForTimeout(200);
  assert.deepEqual(t.ultimo().corpo, { guardar_atribuicao_dias: null });
  assert.equal(await sec.locator('.atrib-sem-prazo').count(), 1, 'vazio desliga e volta o aviso');
  await sec.locator('input[name=guardar_atribuicao_dias]').fill('365');
  await sec.getByText('Salvar prazo').click(); await t.pg.waitForTimeout(200);
  assert.deepEqual(t.ultimo().corpo, { guardar_atribuicao_dias: 365 });

  // 12b) campanhas + EMENDA 1 item 9: utm duplicado, XSS sem innerHTML, e edição com canal/utm_campaign só leitura
  await sec.locator('input[name=campanha_nome]').fill('Duplicada');
  await sec.locator('input[name=utm_campaign]').fill('VERAO-2020');
  await sec.locator('input[name=campanha_inicio]').fill('2026-01-01');
  await sec.getByText('Criar campanha').click(); await t.pg.waitForTimeout(200);
  assert.match(await sec.locator('.atrib-campanhas').textContent(), /utm_campaign/);

  await sec.locator('select[name=campanha_canal]').selectOption('offline');
  await sec.locator('input[name=campanha_nome]').fill('Panfleto <img src=x onerror="window.__xss=1">');
  await sec.locator('input[name=utm_campaign]').fill('');
  await sec.locator('input[name=proxy]').fill('QR balcão <b>1</b>');
  await sec.locator('input[name=campanha_inicio]').fill('2026-06-01');
  await sec.locator('input[name=campanha_fim]').fill('');
  await sec.getByText('Criar campanha').click(); await t.pg.waitForTimeout(200);
  assert.equal(t.ultimo().corpo.campanha.utm_campaign, null);
  assert.equal(t.ultimo().corpo.campanha.fim, null);
  assert.match(await sec.locator('.atrib-campanhas tbody tr').nth(1).textContent(), /ativa/);
  assert.equal(await t.pg.evaluate(() => window.__xss), undefined, 'campanha maliciosa não executou HTML');

  // editar campanha existente: canal e utm_campaign ficam só leitura com explicação "para mudar, crie outra campanha"
  await sec.locator('.atrib-campanhas tbody tr').nth(0).getByText('Editar').click();
  assert.ok(await sec.locator('select[name=campanha_canal]').isDisabled(), 'canal só leitura ao editar');
  assert.notEqual(await sec.locator('input[name=utm_campaign]').getAttribute('readonly'), null, 'utm_campaign só leitura ao editar');
  assert.match(await sec.locator('.atrib-campanhas').textContent(), /para mudar, crie outra campanha/, 'texto explicativo visível');
  await sec.getByText('Cancelar edição').click();
  assert.ok(!(await sec.locator('select[name=campanha_canal]').isDisabled()), 'canal volta a ser editável ao cancelar');
  assert.equal(await sec.locator('input[name=utm_campaign]').getAttribute('readonly'), null, 'utm_campaign volta a ser editável ao cancelar');

  await sec.locator('.atrib-campanhas tbody tr').nth(0).getByText('Editar').click();
  await sec.locator('input[name=campanha_nome]').fill('Campanha Verão (ajustada)');
  await sec.locator('input[name=campanha_fim]').fill('2099-12-31');
  await sec.getByText('Salvar campanha').click(); await t.pg.waitForTimeout(200);
  assert.equal(t.ultimo().corpo.campanha.id, 1);
  assert.equal(t.ultimo().corpo.campanha.canal, 'social');
  assert.equal(t.ultimo().corpo.campanha.utm_campaign, 'verao-2020');
  assert.equal(t.ultimo().corpo.campanha.nome, 'Campanha Verão (ajustada)');
  assert.match(await sec.locator('.atrib-campanhas tbody tr').nth(0).textContent(), /Campanha Verão \(ajustada\).*ativa/);

  // 12c) investimentos + EMENDA 1 item 10: chave = crypto.randomUUID() reaproveitada em falha; correção exige motivo
  await sec.locator('select[name=investimento_campanha]').selectOption('1');
  await sec.locator('input[name=investimento_inicio]').fill('2026-06-10');
  await sec.locator('input[name=investimento_fim]').fill('2026-06-01');
  await sec.locator('input[name=investimento_valor]').fill('500');
  await sec.locator('input[name=lancado_por]').fill('Equipe');
  await sec.getByText('Lançar investimento').click(); await t.pg.waitForTimeout(200);
  assert.match(await sec.locator('.atrib-investimentos').textContent(), /período/);
  const chave1 = t.ultimo().corpo.investimento.chave;
  assert.match(chave1, UUID_RE, 'lançamento manda chave UUID');

  // repetir o envio após falha reaproveita a mesma chave
  await sec.locator('input[name=investimento_fim]').fill('2026-06-30');
  await sec.getByText('Lançar investimento').click(); await t.pg.waitForTimeout(200);
  assert.deepEqual(t.ultimo().corpo, {
    investimento: { campanha: 1, inicio: '2026-06-10', fim: '2026-06-30', valor: 500, lancado_por: 'Equipe', chave: chave1, moeda: 'BRL' }
  });
  assert.equal(await sec.locator('.atrib-investimentos tbody tr').count(), 1);
  assert.equal(await sec.locator('.atrib-investimentos tr.substituido').count(), 0);

  // corrigir o lançamento #1 -> campo motivo obrigatório, chave nova (e reaproveitada se falhar), antigo riscado
  await sec.locator('.atrib-investimentos tbody tr').nth(0).getByText('Corrigir').click();
  assert.ok(await sec.locator('.atrib-investimentos .config-aviso').isVisible(), 'aviso de correção visível');
  assert.ok(await sec.locator('input[name=investimento_motivo]').isVisible(), 'campo motivo aparece na correção');
  assert.notEqual(await sec.locator('input[name=investimento_motivo]').getAttribute('required'), null, 'motivo é obrigatório');
  assert.ok(await sec.locator('select[name=investimento_campanha]').isDisabled(), 'campanha travada na correção');

  // motivo só com espaços falha no servidor e reaproveita a chave da correção ao repetir
  await sec.locator('input[name=investimento_valor]').fill('750.50');
  await sec.locator('input[name=lancado_por]').fill('Coordenação');
  await sec.locator('input[name=investimento_motivo]').fill('   ');
  await sec.getByText('Salvar correção').click(); await t.pg.waitForTimeout(200);
  assert.match(await sec.locator('.atrib-investimentos').textContent(), /motivo/);
  const chaveCorr = t.ultimo().corpo.investimento.chave;
  assert.match(chaveCorr, UUID_RE);
  assert.notEqual(chaveCorr, chave1, 'novo formulário gera nova chave');

  await sec.locator('input[name=investimento_motivo]').fill('Nota fiscal ajustada');
  await sec.getByText('Salvar correção').click(); await t.pg.waitForTimeout(200);
  assert.deepEqual(t.ultimo().corpo, {
    investimento: { substitui: 1, campanha: 1, inicio: '2026-06-10', fim: '2026-06-30', valor: 750.5, lancado_por: 'Coordenação', motivo: 'Nota fiscal ajustada', chave: chaveCorr, moeda: 'BRL' }
  });
  assert.equal(await sec.locator('.atrib-investimentos tbody tr').count(), 2, 'histórico mantém o antigo e o novo');
  assert.equal(await sec.locator('.atrib-investimentos tr.substituido').count(), 1, 'antigo marcado como substituído');
  assert.equal(await sec.locator('.atrib-investimentos tr.substituido button').count(), 0, 'substituído não pode ser corrigido de novo');
  const decoracao = await sec.locator('.atrib-investimentos tr.substituido td').first()
    .evaluate((el) => getComputedStyle(el).textDecorationLine);
  assert.ok(decoracao.includes('line-through'), 'substituído fica riscado');
  assert.match(await sec.locator('.atrib-investimentos tbody tr').nth(1).textContent(), /750,50.*Coordenação.*Nota fiscal ajustada.*vigente/);
  await t.c.close();
}

// 13) aba Campanhas (ROI etapa "a", sem receita): posição depois de Conversão, ?demo, tabela + total, "—" para null,
//     rateado, encerrada, todos os avisos, estado vazio, XSS no nome da campanha e uso do período selecionado
{
  const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

  // ?demo#campanhas: 4 campanhas coerentes (rateada, encerrada, custo null -> "—", sem investimento)
  const cDemo = await navegador.newContext({ locale: 'pt-BR' });
  const pgDemo = await cDemo.newPage();
  await pgDemo.goto(PAINEL + '?demo#campanhas'); await pgDemo.waitForTimeout(200);
  const nomesAbas = await pgDemo.$$eval('#abas a', (as) => as.map((a) => a.textContent));
  assert.deepEqual(nomesAbas, ['Visão geral', 'Campanhas', 'Conversão', 'Audiência', 'Páginas', 'Saúde do site', 'Mapa de calor', 'Comparar', 'Meu painel'], 'ordem nova das abas');
  const secDemo = pgDemo.locator('section.campanhas-roi');
  assert.equal(await secDemo.locator('table.camp-tab tbody tr').count(), 4, '4 campanhas no demo');
  assert.equal(await secDemo.locator('table.sem-campanha tbody tr').count(), 4, 'demo mostra o orgânico');
  assert.match(await secDemo.locator('table.camp-tab tbody tr').nth(0).textContent(), /Black Friday Instagram.*encerrada.*proporcional/);
  assert.equal(await secDemo.locator('table.camp-tab tbody tr').nth(2).locator('td').nth(4).textContent(), '—', 'contatos 0 -> custo por contato null = —');
  assert.equal(await secDemo.locator('table.camp-tab tbody tr').nth(3).locator('td').nth(1).textContent(), brl.format(0), 'campanha sem investimento = R$ 0,00');
  assert.match(await secDemo.locator('table.camp-tab tfoot tr.total').textContent(), /Total das campanhas cadastradas.*1\.900,00.*1\.365.*78.*24,36/);
  assert.match(await secDemo.textContent(), /parte do investimento que cai nos dias do período/);
  assert.ok(!(await secDemo.textContent()).includes('false'), 'aviso que não se aplica não vira o texto "false"');
  // Resumo para ler em 10 segundos: indicadores em linha; o retorno leva base pequena e maturação no próprio cartão
  assert.deepEqual(await secDemo.locator('.camp-resumo .card b').allTextContents(), [brl.format(18200), brl.format(1900), `~${brl.format(9.58)} por ${brl.format(1)}`, '7', '78', brl.format(24.36), '38 dias']);
  assert.match(await secDemo.locator('.camp-resumo .card').nth(2).textContent(), /Retorno \(ROAS\).*7 negócios ganhos · \d+ em aberto · gasto conferido em 80 de 80 dias.*Base pequena.*Em maturação.*Estimativa provisória/, 'a incerteza aparece colada no retorno');
  assert.match(await secDemo.locator('.camp-resumo .card').nth(6).textContent(), /Maturação.*41 fechamentos.*14 negócios ainda abertos/);
  assert.match(await secDemo.locator('.camp-resumo').textContent(), /Maior retorno observado: Black Friday Instagram.*base pequena, em maturação: 9 negócios abertos, R\$\s3\.100,00 sem origem podem mudar a ordem: ainda não conclusivo.*Investimento sem nenhum contato: Vitrine QR Code/, 'base pequena não vira "a melhor"');
  // sincronização dos anúncios, gráficos e cobertura
  assert.match(await secDemo.locator('.cp-sinc').textContent(), /Meta Ads ✓ sincronizado em.*Google Ads ◐ 1 campanha sem correspondência: vitrine-natal.*Gerenciar integrações/);
  assert.equal(await secDemo.locator('.cp-ir .cp-linha').count(), 4);
  assert.match(await secDemo.locator('.cp-ir .cp-linha').first().textContent(), /Black Friday Instagram.*1\.000,00.*12\.000,00/);
  assert.match(await secDemo.locator('.cp-ret').textContent(), /Vitrine QR Code.*Sem receita atribuída.*Newsletter quinzenal.*Investimento zero/);
  assert.match(await secDemo.locator('.cp-cob').textContent(), /72,2%.*13 dos 18.*Origem medida 13.*Origem declarada 3.*Sem origem 2/);
  // TEL-06: o nome do gráfico de cobertura está no DOM (atributo), não numa propriedade solta
  assert.equal(await secDemo.locator('.cp-pilha').getAttribute('aria-label'), 'Origem medida: 13, Origem declarada: 3, Sem origem: 2');
  assert.equal(await secDemo.getByRole('img', { name: /Origem medida: 13/ }).count(), 1);

  // ordenar a tabela simples não tira o total do fim
  await secDemo.locator('table.camp-simples th button', { hasText: 'Contatos' }).click();
  assert.equal(await secDemo.locator('table.camp-simples tbody tr').first().locator('td').first().textContent(), 'Black Friday Instagram');
  assert.match(await secDemo.locator('table.camp-simples tbody tr').last().textContent(), /^Total/);
  assert.deepEqual(await secDemo.locator('table.camp-simples thead th').allTextContents(), ['Campanha', 'Investimento', 'Contatos', 'Negócios ganhos', 'Receita', 'Retorno por R$ 1', 'Custo por negócio']);
  assert.equal(await secDemo.locator('table.camp-simples tbody tr').count(), 5, '4 campanhas + total');
  assert.ok(!(await secDemo.locator('table.camp-tab').isVisible()), 'a tabela completa fica em "Ver todos os números"');
  await secDemo.locator('.camp-detalhes summary').click();
  assert.ok(await secDemo.locator('table.camp-tab').isVisible());
  // "Pra chefe": Imprimir / PDF usa a impressão do navegador; no papel some o que é de tela e aparece projeto + período
  assert.equal(await secDemo.getByRole('button', { name: 'Imprimir / PDF' }).count(), 1);
  assert.ok(!(await secDemo.locator('.so-papel').isVisible()), 'cabeçalho do papel não aparece na tela');
  await pgDemo.emulateMedia({ media: 'print' });
  assert.ok(await secDemo.locator('.so-papel').isVisible() && !(await pgDemo.locator('header').isVisible()) && !(await pgDemo.locator('#abas').isVisible()));
  assert.ok(await pgDemo.locator('#demo').isVisible(), 'no papel do demo continua escrito que os dados são fictícios');
  // TEL-07: a faixa da demonstração não fica sozinha na 1ª folha (A4): as campanhas podem quebrar de página
  assert.notEqual(await secDemo.evaluate((e) => getComputedStyle(e).breakInside), 'avoid', 'seção grande pode quebrar');
  assert.equal(await pgDemo.locator('#demo').evaluate((e) => getComputedStyle(e).breakAfter), 'avoid');

  assert.match(await secDemo.locator('.so-papel').textContent(), /^DADOS FICTÍCIOS \(demonstração\) · exemplo\.com\.br · de .* · visão safra .* · último toque · gerado em \d\d\/\d\d\/\d{4} às \d\d:\d\d$/);
  assert.ok(!(await secDemo.locator('.camp-detalhes').isVisible()) && await secDemo.locator('table.camp-simples').isVisible());
  await pgDemo.emulateMedia({ media: 'screen' });
  await cDemo.close();

  // API simulada: tabela, total, rateado, "—" para null, XSS e período selecionado
  const t = await abrir();
  t.definirCampanhas({
    periodo: { desde: '2026-11-21', ate: '2026-12-19', pedido_ate: '2026-12-20' },   // servidor cortou hoje (auditoria R09)
    cobertura: { estado: 'completa', desde: '2026-01-01', metas: true },
    contatos_configurados: true,
    campanhas: [
      { id: 3, nome: 'Outdoor av. Brasil', canal: 'offline', utm_campaign: 'outdoor-a', proxy: 'QR',
        inicio: '2020-11-01', fim: '2020-11-30', visitas: 120, contatos: 9, contatos_pos_campanha: 2,
        investimento: 1500.00, rateado: true, custo_por_contato: 166.67 },
      { id: 4, nome: 'Busca <img src=x onerror="window.__xss=1">', canal: 'busca', utm_campaign: 'busca-inst', proxy: null,
        inicio: '2026-11-15', fim: null, visitas: 80, contatos: 0, contatos_pos_campanha: 0,
        investimento: 300.00, rateado: false, custo_por_contato: null },
      { id: 5, nome: 'Indicação clientes', canal: 'indicacao', utm_campaign: 'indica', proxy: 'cupom AMIGO',
        inicio: '2026-11-20', fim: '2099-12-31', visitas: 40, contatos: 5, contatos_pos_campanha: 0,
        investimento: 0, rateado: false, custo_por_contato: 0 }
    ],
    total: { visitas: 240, contatos: 14, investimento: 1800.00, custo_por_contato: 128.57 }
  });
  await entrar(t.pg);
  await aba(t.pg, 'Campanhas'); await t.pg.waitForTimeout(200);
  const pedInicial = t.pedidos.filter((p) => p.params.campanhas === '1').at(-1);
  assert.deepEqual(pedInicial.params, { projeto: 'meu-site', campanhas: '1', dias: '30', visao: 'safra', toque: 'ultimo' });

  const sec = t.pg.locator('section.campanhas-roi');
  assert.equal(await sec.locator('.aviso').count(), 0, 'cobertura completa e configurada: nenhum aviso de pendência');
  assert.ok((await sec.textContent()).includes(
    'Visitas pela data em que entraram no site') && (await sec.textContent()).includes('Os filtros de página, fonte e aparelho não valem nesta aba'), 'nota discreta sempre visível');
  assert.match(await sec.textContent(), /De 21\/11\/2026 a 19\/12\/2026 \(dias de São Paulo\). Hoje fica de fora: o gasto de hoje só chega amanhã/);
  assert.equal(await sec.locator('table.camp-tab tbody tr').count(), 3);

  // Linha 1: nome, encerrada, canal + meio físico, investimento rateado com explicação, métricas
  const l0 = sec.locator('table.camp-tab tbody tr').nth(0);
  assert.match(await l0.locator('td').nth(0).textContent(), /Outdoor av\. Brasil.*encerrada.*Offline · QR/);
  assert.match(await l0.locator('td').nth(1).textContent(), /1\.500,00.*proporcional/);
  assert.equal(await l0.locator('td').nth(1).locator('.rateado').getAttribute('title'), 'parte proporcional aos dias do período');
  assert.ok((await sec.textContent()).includes('parte do investimento que cai nos dias do período'));
  assert.deepEqual(await l0.locator('td').evaluateAll((tds) => tds.slice(2).map((x) => x.textContent)), ['120', '9', brl.format(166.67), '2']);

  // Linha 2: XSS nunca vira HTML; fim null não mostra encerrada; rateado false não marca rateado; null vira "—" e 0 continua "0"
  const l1 = sec.locator('table.camp-tab tbody tr').nth(1);
  assert.equal(await t.pg.evaluate(() => window.__xss), undefined, 'XSS no nome da campanha não executou');
  assert.ok((await l1.locator('td').nth(0).textContent()).includes('<img src=x'), 'nome malicioso aparece como texto');
  assert.ok(!(await l1.locator('td').nth(0).textContent()).includes('encerrada'));
  assert.equal(await l1.locator('td').nth(1).textContent(), brl.format(300), 'sem marca de rateado');
  assert.deepEqual(await l1.locator('td').evaluateAll((tds) => tds.slice(2).map((x) => x.textContent)), ['80', '0', '—', '0']);

  // Linha 3 (fim futuro não é encerrada, investimento 0) e linha de Total no fim
  const l2 = sec.locator('table.camp-tab tbody tr').nth(2);
  assert.ok(!(await l2.locator('td').nth(0).textContent()).includes('encerrada'));
  assert.deepEqual(await sec.locator('table.camp-tab tfoot tr.total td').allTextContents(),
    ['Total das campanhas cadastradas', brl.format(1800), '240', '14', brl.format(128.57), '—']);

  // Período selecionado: trocar para 7 dias e para período personalizado busca campanhas=1 com o mesmo período
  await t.pg.selectOption('#dias', '7'); await t.pg.waitForTimeout(250);
  assert.deepEqual(t.pedidos.filter((p) => p.params.campanhas === '1').at(-1).params, { projeto: 'meu-site', campanhas: '1', dias: '7', visao: 'safra', toque: 'ultimo' });
  await t.pg.selectOption('#dias', 'p');
  await t.pg.fill('#desde', '2026-11-11');
  await t.pg.fill('#ate', '2026-12-10');
  await t.pg.dispatchEvent('#ate', 'change'); await t.pg.waitForTimeout(250);
  const pedCustom = t.pedidos.filter((p) => p.params.campanhas === '1').at(-1);
  assert.equal(pedCustom.params.projeto, 'meu-site');
  assert.equal(pedCustom.params.campanhas, '1');
  assert.ok(pedCustom.params.desde && pedCustom.params.ate && !pedCustom.params.dias, 'período personalizado envia desde/ate');
  assert.deepEqual([pedCustom.params.desde, pedCustom.params.ate], ['2026-11-11', '2026-12-11'], 'datas puras de São Paulo (ate exclusivo), sem o fuso do navegador');
  assert.equal(await t.pg.locator('#f-fonte').isDisabled(), true, 'filtros desativados na aba Campanhas');
  // datas inválidas (início depois do fim): trocar de aba não traz de volta o relatório anterior
  await t.pg.fill('#desde', '2026-12-29'); await t.pg.dispatchEvent('#desde', 'change'); await t.pg.waitForTimeout(150);
  await t.pg.evaluate(() => { location.hash = '#conteudo'; }); await t.pg.waitForTimeout(150);
  assert.equal(await t.pg.locator('#relatorio table').count(), 0, 'datas inválidas: nenhuma tabela antiga reaparece');
  assert.ok((await t.pg.locator('#relatorio').textContent()).includes('Escolha as duas datas'));
  await t.pg.fill('#desde', '2026-11-11'); await t.pg.dispatchEvent('#desde', 'change');
  await t.pg.evaluate(() => { location.hash = '#campanhas'; }); await t.pg.waitForTimeout(300);

  // Aviso 1: desligada (investimento continua aparecendo; visitas/contatos/custo/pós-campanha null viram "—", nunca 0)
  t.definirCampanhas({
    cobertura: { estado: 'desligada', desde: null, metas: null },
    contatos_configurados: true,
    campanhas: [
      { id: 3, nome: 'Outdoor av. Brasil', canal: 'offline', utm_campaign: 'outdoor-a', proxy: 'QR',
        inicio: '2026-11-01', fim: null, visitas: null, contatos: null, contatos_pos_campanha: null,
        investimento: 1500.00, rateado: false, custo_por_contato: null }
    ],
    total: { visitas: null, contatos: null, investimento: 1500.00, custo_por_contato: null }
  });
  await t.pg.click('#atualizar'); await t.pg.waitForTimeout(250);
  assert.ok((await sec.textContent()).includes(
    "Para ver visitas e contatos por campanha, ligue 'Guardar a origem das visitas por' em Configurações."), 'aviso desligada');
  assert.deepEqual(await sec.locator('table.camp-tab tbody tr').nth(0).locator('td').evaluateAll((tds) => tds.slice(1).map((x) => x.textContent)),
    [brl.format(1500), '—', '—', '—', '—']);
  assert.deepEqual(await sec.locator('table.camp-tab tfoot tr.total td').allTextContents(), ['Total das campanhas cadastradas', brl.format(1500), '—', '—', '—', '—']);

  // Gasto não conferido em todos os dias: investimento observado, contagem de dias, dias pendentes e o porquê do "—"
  t.definirCampanhas({
    cobertura: { estado: 'completa', desde: '2026-01-01', metas: true }, contatos_configurados: true,
    campanhas: [
      { id: 3, nome: 'Anúncio parcial', canal: 'social', utm_campaign: 'parcial', proxy: null, inicio: '2026-11-01', fim: null, visitas: 50, contatos: 5, contatos_pos_campanha: 0,
        investimento: 700, rateado: false, custo_por_contato: null,
        cobertura_investimento: { estado: 'parcial', dias_previstos: 30, dias_verificados: 7, dias_pendentes: 23, pendentes: ['2026-11-08', '2026-11-09', '2026-11-10', '2026-11-11'] } }
    ],
    total: { visitas: 50, contatos: 5, investimento: 700, custo_por_contato: null,
      cobertura_investimento: { estado: 'parcial', dias_previstos: 30, dias_verificados: 7, dias_pendentes: 23, campanhas_pendentes: [3] } }
  });
  await t.pg.click('#atualizar'); await t.pg.waitForTimeout(250);
  assert.match(await sec.locator('.aviso.gasto-incompleto').textContent(),
    /Gasto conferido em 7 de 30 dias.*retorno, custo por negócio ganho e custo por contato não aparecem.*Anúncio parcial \(08\/11\/2026, 09\/11\/2026, 10\/11\/2026, 11\/11\/2026 e mais 19\).*lance R\$\s0,00/);
  assert.match(await sec.locator('table.camp-tab tbody tr').nth(0).locator('td').nth(1).textContent(), /700,00.*7 de 30 dias conferidos/);
  assert.match(await sec.locator('.camp-resumo').textContent(), /observado: faltam 23 dias conferir.*gasto não conferido/);

  // Aviso 2: parcial + Aviso 3: contatos_configurados false
  t.definirCampanhas({
    cobertura: { estado: 'parcial', desde: '2026-11-25', metas: true },
    contatos_configurados: false,
    campanhas: [
      { id: 3, nome: 'Outdoor av. Brasil', canal: 'offline', utm_campaign: 'outdoor-a', proxy: 'QR',
        inicio: '2026-11-01', fim: null, visitas: 120, contatos: null, contatos_pos_campanha: null,
        investimento: 500, rateado: false, custo_por_contato: null }
    ],
    total: { visitas: 120, contatos: null, investimento: 500, custo_por_contato: null }
  });
  await t.pg.click('#atualizar'); await t.pg.waitForTimeout(250);
  assert.ok((await sec.textContent()).includes(
    'A origem das visitas está guardada desde 25/11/2026. Antes disso, zero não quer dizer nenhuma visita, e por isso o custo por contato não aparece.'), 'aviso parcial');
  assert.ok((await sec.textContent()).includes(
    'Escolha em Configurações quais metas contam como contato.'), 'aviso contatos_configurados false');
  assert.deepEqual(await sec.locator('table.camp-tab tbody tr').nth(0).locator('td').evaluateAll((tds) => tds.slice(2).map((x) => x.textContent)),
    ['120', '—', '—', '—']);

  // Aviso 4: cobertura.metas false
  t.definirCampanhas({
    cobertura: { estado: 'completa', desde: '2026-01-01', metas: false },
    contatos_configurados: true,
    campanhas: [
      { id: 3, nome: 'Outdoor av. Brasil', canal: 'offline', utm_campaign: 'outdoor-a', proxy: 'QR',
        inicio: '2026-11-01', fim: null, visitas: 120, contatos: null, contatos_pos_campanha: null,
        investimento: 500, rateado: false, custo_por_contato: null }
    ],
    total: { visitas: 120, contatos: null, investimento: 500, custo_por_contato: null }
  });
  await t.pg.click('#atualizar'); await t.pg.waitForTimeout(250);
  assert.ok((await sec.textContent()).includes(
    'A coleta de metas está desligada: não dá para contar contatos.'), 'aviso cobertura.metas false');

  // Estado vazio: sem campanhas, aponta e leva para Configurações -> Atribuição e investimento
  t.definirCampanhas({
    cobertura: { estado: 'completa', desde: '2026-01-01', metas: true },
    contatos_configurados: true,
    campanhas: [],
    total: { visitas: 0, contatos: 0, investimento: 0, custo_por_contato: null }
  });
  await t.pg.click('#atualizar'); await t.pg.waitForTimeout(250);
  assert.equal(await sec.locator('table').count(), 0, 'sem tabela quando não há campanhas');
  assert.match(await sec.locator('.vazio').textContent(), /Configurações → Atribuição e investimento/);
  await sec.getByText('Configurações → Atribuição e investimento').click(); await t.pg.waitForTimeout(250);
  assert.ok(await t.pg.locator('#atribuicao').isVisible(), 'atalho abre Configurações → Atribuição e investimento');

  // Só orgânico: sem campanha cadastrada, a tabela "Sem campanha cadastrada" aparece mesmo assim (null = "—")
  t.definirCampanhas({
    cobertura: { estado: 'completa', desde: '2026-01-01', metas: true },
    contatos_configurados: true,
    campanhas: [],
    sem_campanha: [{ fonte: 'instagram', meio: 'social', campanha: null, visitas: 30, contatos: 4 },
      { fonte: 'google', meio: 'cpc', campanha: '<img src=x onerror=alert(1)>', visitas: 5, contatos: null }],
    total: { visitas: 0, contatos: 0, contatos_pos_campanha: 0, investimento: 0, custo_por_contato: null }
  });
  await t.pg.click('#abas a[href="#campanhas"]').catch(() => {}); await t.pg.click('#atualizar'); await t.pg.waitForTimeout(250);
  const org = t.pg.locator('table.sem-campanha tbody tr');
  assert.equal(await org.count(), 2, 'site só com orgânico vê as origens');
  assert.deepEqual(await org.nth(0).locator('td').allTextContents(), ['instagram · social', '30', '4']);
  assert.deepEqual(await org.nth(1).locator('td').allTextContents(),
    ['google · cpc (utm_campaign "<img src=x onerror=alert(1)>" não cadastrada)', '5', '—'], 'utm não cadastrada como texto; contatos null = "—"');
  assert.equal(await t.pg.locator('table.sem-campanha img').count(), 0, 'sem HTML vindo de fora');
  assert.deepEqual(await t.pg.locator('table.sem-campanha tfoot td').allTextContents().catch(() => []), [], 'sem subtotal quando a API não manda');

  // Investimento não lançado: "não lançado" (não R$ 0,00) e um aviso pedindo o lançamento
  t.definirCampanhas({
    cobertura: { estado: 'completa', desde: '2026-01-01', metas: true }, contatos_configurados: true,
    campanhas: [{ id: 9, nome: 'Sem lançamento', canal: 'social', utm_campaign: 'sl', proxy: null, inicio: '2026-11-01', fim: null,
      visitas: 30, contatos: 30, contatos_pos_campanha: 0, investimento: null, rateado: false, custo_por_contato: null }],
    sem_campanha: [{ fonte: 'instagram', meio: 'social', campanha: null, visitas: 8, contatos: 1 }],
    total: { visitas: 30, contatos: 30, contatos_pos_campanha: 0, investimento: 0, campanhas_sem_investimento: 1, custo_por_contato: null },
    total_sem_campanha: { visitas: 8, contatos: 1 }
  });
  await t.pg.click('#atualizar'); await t.pg.waitForTimeout(250);
  const linhaSL = t.pg.locator('section.campanhas-roi table.camp-tab tbody tr').nth(0);
  assert.equal(await linhaSL.locator('td').nth(1).textContent(), 'não lançado', 'investimento desconhecido não é R$ 0,00');
  assert.equal(await linhaSL.locator('td').nth(4).textContent(), '—');
  assert.match(await t.pg.locator('section.campanhas-roi').textContent(), /1 campanha está sem investimento lançado/);
  assert.deepEqual(await t.pg.locator('table.sem-campanha tfoot td').allTextContents(), ['Total sem campanha cadastrada', '8', '1']);
  // fora da aba Campanhas os filtros voltam
  await t.pg.click('#abas a[href="#essencial"]'); await t.pg.waitForTimeout(150);
  assert.equal(await t.pg.locator('#f-fonte').isDisabled(), false, 'filtros voltam nas outras abas');
  await t.c.close();
}

// 14) receita (etapa "b"): colunas de receita com "~", cobertura, maturação, negócios fora das campanhas, visão/toque,
//     calendário, sem estágios, CSV com visão e toque, importação da planilha (";" e ",", aspas, número brasileiro,
//     rejeitadas com a linha da planilha), lista de negócios sem HTML vindo de fora
{
  const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const cDemo = await navegador.newContext({ locale: 'pt-BR' });
  const pgDemo = await cDemo.newPage();
  await pgDemo.goto(PAINEL + '?demo#campanhas'); await pgDemo.waitForTimeout(200);
  const secDemo = pgDemo.locator('section.campanhas-roi');
  const cab = await secDemo.locator('table.camp-tab thead th').allTextContents();
  // sem CAC nem ROI: custo por negócio ganho e retorno por R$ (ROAS); taxa = ganhos ÷ decididos; toques intermediários
  assert.deepEqual(cab.slice(6), ['Fechamentos', 'Receita', 'Custo por negócio ganho', 'Retorno por R$', 'Taxa de fechamento', 'Toques intermediários']);
  assert.deepEqual((await secDemo.locator('table.camp-tab tbody tr').nth(0).locator('td').allTextContents()).slice(6),
    ['4', brl.format(12000), '~' + brl.format(250), '~' + brl.format(12) + ' por ' + brl.format(1), '~40%', '1 · ' + brl.format(3000)]);
  assert.equal(await secDemo.locator('table.camp-tab tbody tr').nth(0).locator('td').nth(8).locator('.incerto').getAttribute('title'), 'base menor que 30: pista, não conclusão');
  assert.equal(await secDemo.locator('table.camp-tab tbody tr').nth(3).locator('td').nth(9).textContent(), '—', 'investimento 0: retorno não existe');
  assert.deepEqual((await secDemo.locator('table.camp-tab tfoot td').allTextContents()).slice(6, 9), ['7', brl.format(18200), '~' + brl.format(271.43)]);
  assert.match(await secDemo.textContent(), /Negócios fechados no período \(pela data de fechamento\): 18\. 13 com origem medida, 3 declarados, 2 sem origem/);
  assert.match(await secDemo.locator('.maturacao').textContent(), /\(38 dias, estimado com 41 fechamentos\)\. Os resultados ainda podem mudar\./);
  assert.equal(await secDemo.locator('.incompleto').count(), 0, 'demo declara o período completo');
  // CSV: número puro (sem "~", que viraria texto) e a coluna de base pequena; o total e a moeda vão junto
  const [csvDemo] = await Promise.all([pgDemo.waitForEvent('download'), secDemo.getByText('Exportar CSV').click()]);
  const linhasDemo = readFileSync(await csvDemo.path(), 'utf8').replace(/^\uFEFF/, '').split('\r\n');
  assert.match(linhasDemo[0], /^DADOS FICTÍCIOS \(demonstração\) · Campanhas · /, 'demonstração marcada no cabeçalho');
  assert.match(linhasDemo[0], / · moeda BRL · origem das visitas completa · último negócio recebido \d{2}\/\d{2}\/\d{4} · período declarado completo · fechados no período 18, com origem medida 13$/);
  assert.doesNotMatch(linhasDemo.join('\n'), /~/);
  assert.match(linhasDemo[1], /;Base pequena \(menos de 30\)$/);
  assert.equal(linhasDemo[2], 'Campanha;Black Friday Instagram;1.000;sim;20/20;640;40;5;25;4;12.000;250;12;40;1;3.000;custo por negócio ganho, retorno, taxa de fechamento');
  assert.ok(linhasDemo.includes('Total das campanhas cadastradas;;1.900;;80/80;1.365;78;5;24,36;7;18.200;271,43;9,58;;;;custo por negócio ganho, retorno'), 'linha de total');
  assert.ok(linhasDemo.includes('Sem campanha cadastrada;"facebook · social (utm_campaign ""promo-velha"" não cadastrada)";;;;45;1;;;0;0;;;;;;'), 'utm não cadastrada não vira "não lançado"');
  assert.ok(linhasDemo.some((l) => l.startsWith('Fora das campanhas (pela data de fechamento);Sem origem;')));
  assert.doesNotMatch(await secDemo.textContent(), /piso|ROI|CAC/, 'nada de ROI, CAC ou "piso"');
  assert.match(await secDemo.locator('.maturacao').textContent(), /Safra em maturação.*\(38 dias/);
  assert.deepEqual(await secDemo.locator('table.negocios-fora tbody td:first-child').allTextContents(),
    ['Origem declarada: Vitrine QR Code', 'Origem declarada: Indicação', 'Sem origem'], 'código sem origem com 0 não aparece');
  assert.deepEqual((await secDemo.locator('table.sem-campanha tfoot td').allTextContents()).slice(3), ['6', brl.format(15900)]);
  await cDemo.close();

  const t = await abrir();
  const base = (configurado, recebido = true, completo = true) => ({
    cobertura: { estado: 'completa', desde: '2026-01-01', metas: true }, contatos_configurados: true,
    campanhas: [{ id: 1, nome: 'Busca', canal: 'busca', utm_campaign: 'b', proxy: null, inicio: '2026-11-01', fim: null,
      visitas: 300, contatos: 40, contatos_pos_campanha: 0, investimento: 1000, rateado: false, custo_por_contato: 25,
      fechamentos: 31, receita: 9300, perdidos: 2, abertos: 0, assistidos: { negocios: 0, receita: 0 },
      taxa_fechamento: 31 / 33, custo_por_ganho: 32.26, retorno: 9.3, incerto: { taxa_fechamento: false, custo_por_contato: false, custo_por_ganho: false, retorno: false } }],
    sem_campanha: [], total: { visitas: 300, contatos: 40, investimento: 1000, custo_por_contato: 25, campanhas_sem_investimento: 0,
      fechamentos: 31, receita: 9300, custo_por_ganho: 32.26, retorno: 9.3 }, total_sem_campanha: { visitas: 0, contatos: 0 },
    negocios: { configurado, recebido_em: recebido ? '2026-12-01T13:00:00Z' : null, completo, cobertura: { fechados: 31, medidos: 31, declarados: 0, sem_origem: 0 }, declarados: [],
      sem_origem: { fechamentos: 0, receita: 0 }, codigo_sem_origem: { fechamentos: 0, receita: 0 }, maturacao: { janela_dias: null, em_maturacao: false, abertos: 0 } }
  });
  t.definirCampanhas(base(true));
  await entrar(t.pg);
  await aba(t.pg, 'Campanhas'); await t.pg.waitForTimeout(200);
  const linha = t.pg.locator('section.campanhas-roi table.camp-tab tbody tr').nth(0);
  assert.equal(await linha.locator('td').nth(8).textContent(), brl.format(32.26), 'base 30 ou mais: sem "~"');
  assert.equal(await linha.locator('td').nth(9).textContent(), brl.format(9.3) + ' por ' + brl.format(1));
  assert.equal(await linha.locator('td').nth(10).textContent(), '94%', '31 ganhos ÷ 33 decididos');
  assert.equal(await t.pg.locator('section.campanhas-roi .maturacao').count(), 0, 'safra madura sem aviso');
  assert.match(await t.pg.locator('section.campanhas-roi .camp-cobertura').textContent(), /Último negócio recebido: 01\/12\/2026/);
  await t.pg.selectOption('#camp-visao', 'calendario'); await t.pg.waitForTimeout(200);
  assert.equal(t.pedidos.filter((p) => p.params.campanhas === '1').at(-1).params.visao, 'calendario');
  assert.match(await t.pg.locator('section.campanhas-roi').textContent(), /Calendário mostra o fluxo do período: .* Por isso custo por negócio ganho e retorno não aparecem aqui; para decidir verba, use a safra/);
  // calendário: sem as colunas de custo por negócio ganho e retorno (receita de verba de meses antes)
  assert.deepEqual((await t.pg.locator('section.campanhas-roi table.camp-tab thead th').allTextContents()).slice(6), ['Fechamentos', 'Receita', 'Taxa de fechamento', 'Toques intermediários']);
  await t.pg.focus('#camp-toque');
  await t.pg.selectOption('#camp-toque', 'primeiro'); await t.pg.waitForTimeout(500);
  assert.equal(t.pedidos.filter((p) => p.params.campanhas === '1').at(-1).params.toque, 'primeiro');
  // TEL-06: o foco volta ao seletor redesenhado e a troca é anunciada ao leitor de tela
  assert.equal(await t.pg.evaluate(() => document.activeElement.id), 'camp-toque');
  assert.match(await t.pg.locator('.so-leitor[role=status]').textContent(), /Campanhas atualizadas: Primeiro toque/);

  assert.equal(await t.pg.locator('#camp-visao').inputValue(), 'calendario', 'a escolha continua depois de buscar de novo');
  const [csv] = await Promise.all([t.pg.waitForEvent('download'), t.pg.locator('section.campanhas-roi').getByText('Exportar CSV').click()]);
  const txt = readFileSync(await csv.path(), 'utf8').replace(/^\uFEFF/, '').split('\r\n');
  assert.match(txt[0], /^Campanhas · visão calendário · primeiro toque · \d{2}\/\d{2}\/\d{4} a \d{2}\/\d{2}\/\d{4} · moeda BRL · origem das visitas completa · último negócio recebido 01\/12\/2026 · período declarado completo · fechados no período 31, com origem medida 31$/);
  assert.match(txt[1], /^Linha;Nome;Investimento;Investimento proporcional;Dias de gasto conferidos;Visitas;Contatos;Contatos após o fim;Custo por contato;Fechamentos;Receita;Custo por negócio ganho;Retorno por 1 investido \(ROAS\);Taxa de fechamento \(%\);/);
  assert.equal(txt[2], 'Campanha;Busca;1.000;;;300;40;0;25;31;9.300;32,26;9,3;94;0;0;');
  // recebeu negócios, mas o período não foi declarado completo: aviso com o caminho para declarar
  t.definirCampanhas(base(true, true, false));
  await t.pg.click('#atualizar'); await t.pg.waitForTimeout(250);
  assert.match(await t.pg.locator('section.campanhas-roi .incompleto').textContent(), /Receita observada: .* declarar o período completo em Configurações → Negócios do CRM/);
  // sem estágios configurados: aviso e "—" em tudo de receita
  t.definirCampanhas(base(false));
  await t.pg.click('#atualizar'); await t.pg.waitForTimeout(250);
  assert.match(await t.pg.locator('section.campanhas-roi').textContent(), /Configure os estágios em Configurações para receber negócios do CRM/);
  assert.deepEqual((await linha.locator('td').allTextContents()).slice(6), Array(4).fill('—'));
  // configurado mas nenhum negócio recebido: aviso e "—" (receita desconhecida, não zero)
  t.definirCampanhas(base(true, false));
  await t.pg.click('#atualizar'); await t.pg.waitForTimeout(250);
  assert.match(await t.pg.locator('section.campanhas-roi .nunca-sincronizado').textContent(), /Nenhum negócio recebido do CRM ainda/);
  assert.deepEqual((await linha.locator('td').allTextContents()).slice(6), Array(4).fill('—'));
  // maturação desconhecida (menos de 5 fechados): aviso próprio, não "madura"
  t.definirCampanhas({ ...base(true), negocios: { ...base(true).negocios, maturacao: { janela_dias: null, em_maturacao: null, abertos: 0 } } });
  await t.pg.selectOption('#camp-visao', 'safra'); await t.pg.waitForTimeout(250);
  assert.match(await t.pg.locator('section.campanhas-roi .maturacao').textContent(), /Maturação desconhecida/);

  // Configurações → Negócios do CRM
  t.definirNegocios([{ id: '<img src=x onerror="window.__xss=1">', estagio: 'fechado', data: '2026-11-20', receita: 4500, codigos: [{ codigo: 'k', data: '2026-11-01' }] }]);
  await t.pg.click('text=Configurações'); await t.pg.waitForTimeout(300);
  const neg = t.pg.locator('.atrib-negocios');
  assert.equal(t.pedidos.filter((p) => p.params.negocios === '1').length, 0, 'lista só carrega quando abre');
  await neg.locator('summary').click(); await t.pg.waitForTimeout(150);
  assert.deepEqual(await neg.locator('.negocios-lista tbody td').allTextContents(), ['<img src=x onerror="window.__xss=1">', 'fechado', '20/11/2026', brl.format(4500), '1']);
  assert.equal(await neg.locator('img').count(), 0); assert.equal(await t.pg.evaluate(() => window.__xss), undefined);
  // importar lê e mostra a prévia (quantos, quanto, em que moeda); só envia depois de confirmar
  let previa = '';
  const enviar = async (nome, conteudo, enc) => {
    await neg.locator('input[name=planilha_negocios]').setInputFiles({ name: nome, mimeType: 'text/csv', buffer: Buffer.from(conteudo, enc) });
    await neg.getByText('Importar planilha').click(); await t.pg.waitForTimeout(150);
    previa = await neg.locator('.negocios-previa').count() ? await neg.locator('.negocios-previa').textContent() : '';
    if (previa) { await neg.locator('.negocios-confirmar').click(); await t.pg.waitForTimeout(250); }
  };
  const antes = t.pedidos.length;
  await enviar('faltando.csv', 'id;estagio\nX;fechado\n');
  assert.match(await neg.locator('.negocios-resultado').textContent(), /Falta a coluna codigos/);
  assert.equal(t.pedidos.length, antes, 'erro da planilha não envia nada');
  // ";" (Excel em português): aspas na célula de códigos, número brasileiro, data DD/MM/AAAA, origem que não existe, id inválido
  await enviar('crm.csv', '\uFEFFid;codigos;estagio;data;receita;referencia;motivo_perda;origem_declarada\r\n' +
    'CRM-1;"k3m9q2x|2026-11-02;a8d2k4p|02/11/2026";fechado;20/11/2026;"1.234,56";"350.000,00";;\r\n' +
    'CRM-2;;fechado;2026-11-21;800;;;inventada\r\n' +
    'CRM@3;;perdido;2026-11-22;;;preço;\r\n' +
    '\r\n' +
    'CRM-4;;fechado;2026-11-23;"1.500";;;Social\r\n');
  assert.equal(previa, '3 negócios lidos, receita dos ganhos ' + brl.format(2734.56) + ' (BRL); 1 linhas recusadas na leitura.');
  const post = t.pedidos.filter((p) => p.metodo === 'POST' && p.params.negocios === '1').at(-1);
  assert.deepEqual(post.corpo.negocios, [
    { id: 'CRM-1', estagio: 'fechado', codigos: [{ codigo: 'k3m9q2x', data: '2026-11-02' }, { codigo: 'a8d2k4p', data: '2026-11-02' }], data: '2026-11-20', receita: 1234.56, referencia: 350000 },
    { id: 'CRM@3', estagio: 'perdido', codigos: [], data: '2026-11-22', motivo_perda: 'preço' },
    { id: 'CRM-4', estagio: 'fechado', codigos: [], data: '2026-11-23', receita: 1500, origem_declarada: { canal: 'social' } }]);
  assert.match(await neg.locator('.negocios-resultado p').textContent(), /^2 gravados, 0 sem mudança, 2 rejeitados\.$/);
  assert.deepEqual(await neg.locator('table.rejeitadas tbody tr').evaluateAll((trs) => trs.map((tr) => tr.cells[0].textContent + ' ' + tr.cells[1].textContent)),
    ['3 CRM-2', '4 CRM@3'], 'linha da planilha, não a posição no envio');
  // "," com aspas, número americano (formato escolhido)
  await neg.locator('select[name=formato_numero]').selectOption('us');
  await enviar('crm2.csv', 'id,codigos,estagio,receita\nCRM-9,"k3m9q2x|2026-11-02;a8d2k4p|2026-11-03",fechado,1500.5\n');
  const post2 = t.pedidos.filter((p) => p.metodo === 'POST' && p.params.negocios === '1').at(-1);
  assert.deepEqual(post2.corpo.negocios, [{ id: 'CRM-9', estagio: 'fechado', receita: 1500.5,
    codigos: [{ codigo: 'k3m9q2x', data: '2026-11-02' }, { codigo: 'a8d2k4p', data: '2026-11-03' }] }]);
  assert.match(await neg.locator('.negocios-resultado').textContent(), /1 gravados, 0 sem mudança, 0 rejeitados/);
  assert.equal(await neg.locator('.negocios-lista tbody tr').count(), 4, 'lista aberta recarrega depois de importar');
  // planilha de CRM em inglês: nomes de coluna, número americano com moeda, data mês/dia
  assert.equal(await neg.locator('select[name=formato_data]').inputValue(), 'dmy', 'navegador em português: dia/mês');
  await neg.locator('select[name=formato_data]').selectOption('mdy');
  // o projeto é em reais: "R$" passa; "$" e "US$" são outra moeda e a linha é recusada, nunca lida como reais
  await enviar('hubspot.csv', 'Deal ID,Visit Codes,Deal Stage,Close Date,Amount,Loss Reason,Declared Source\n' +
    'D-1,k3m9q2x|2026-11-02,closed won,11/20/2026,"R$1,234.56",,\nD-2,,lost,12/1/2026,,price,\nD-3,,won,11/05/2026,"2,500",,referral\n' +
    'D-4,,won,11/06/2026,$300,,\nD-5,,won,11/06/2026,"US$ 2,500",,\n');
  assert.deepEqual(t.pedidos.filter((p) => p.metodo === 'POST' && p.params.negocios === '1').at(-1).corpo.negocios, [
    { id: 'D-1', estagio: 'closed won', codigos: [{ codigo: 'k3m9q2x', data: '2026-11-02' }], data: '2026-11-20', receita: 1234.56 },
    { id: 'D-2', estagio: 'lost', codigos: [], data: '2026-12-01', motivo_perda: 'price' },
    { id: 'D-3', estagio: 'won', codigos: [], data: '2026-11-05', receita: 2500, origem_declarada: { canal: 'indicacao' } }], 'canal em inglês com o painel em português');
  assert.deepEqual(await neg.locator('table.rejeitadas tbody tr').evaluateAll((trs) => trs.map((tr) => tr.cells[0].textContent + ' ' + tr.cells[2].textContent)),
    ['5 receita: moeda diferente da do projeto (BRL): "$300"', '6 receita: moeda diferente da do projeto (BRL): "US$ 2,500"']);
  await neg.locator('select[name=formato_numero]').selectOption('br');
  // Excel salvo em Windows-1252: o acento chega certo
  await neg.locator('select[name=formato_data]').selectOption('dmy');
  await enviar('ansi.csv', 'id;codigos;estagio;data;motivo_perda\r\nX-1;;perdido;05/11/2026;pre\xe7o\r\n', 'latin1');
  assert.deepEqual(t.pedidos.filter((p) => p.metodo === 'POST' && p.params.negocios === '1').at(-1).corpo.negocios,
    [{ id: 'X-1', estagio: 'perdido', codigos: [], data: '2026-11-05', motivo_perda: 'preço' }]);
  // planilha grande: vai em partes de 200 (limite do servidor), e a linha rejeitada continua a da planilha
  const antesGrande = t.pedidos.filter((p) => p.metodo === 'POST' && p.params.negocios === '1').length;
  await enviar('grande.csv', 'id;codigos;estagio\n' + Array.from({ length: 450 }, (_, i) => (i === 300 ? 'X@' : 'G-') + i + ';;lead').join('\n') + '\n');
  await t.pg.waitForTimeout(400);
  const partes = t.pedidos.filter((p) => p.metodo === 'POST' && p.params.negocios === '1').slice(antesGrande).map((p) => p.corpo.negocios.length);
  assert.deepEqual(partes, [200, 200, 50]);
  assert.match(await neg.locator('.negocios-resultado p').textContent(), /^449 gravados, 0 sem mudança, 1 rejeitados\.$/);
  assert.deepEqual(await neg.locator('table.rejeitadas tbody tr').evaluateAll((trs) => trs.map((tr) => tr.cells[0].textContent + ' ' + tr.cells[1].textContent)), ['302 X@300']);
  // arquivo malformado: recusado inteiro, sem enviar nada
  const postsNeg = () => t.pedidos.filter((p) => p.metodo === 'POST' && p.params.negocios === '1').length;
  const antesRuim = postsNeg();
  await enviar('dois-valores.csv', 'id;codigos;estagio;receita;amount\nA-1;;fechado;100;1000\n');
  assert.match(await neg.locator('.negocios-resultado').textContent(), /Colunas com o mesmo sentido: receita \(receita, amount\)\. Deixe uma só\./);
  await enviar('aspas.csv', 'id;codigos;estagio\nA-1;"k3m9q2x|2026-11-02;fechado\nA-2;;lead\n');
  assert.match(await neg.locator('.negocios-resultado').textContent(), /Aspas abertas e não fechadas a partir da linha 2/);
  assert.equal(postsNeg(), antesRuim, 'arquivo malformado não envia nada');
  // linha a linha: coluna deslocada, 1e3, parênteses, texto no meio, ID repetido com conteúdo diferente (linha física, com célula de 2 linhas)
  await enviar('linhas.csv', 'id;codigos;estagio;receita;motivo_perda\nB-1;;fechado;1e3;\nB-2;;fechado;(1.500,00);\nB-3;;fechado;100abc200;\n' +
    'B-4;;fechado;10\nB-5;;perdido;;"pre\nço"\nB-6;;fechado;5;\nB-6;;fechado;6;\nB-7;;fechado;R$ 7,50;\n');
  assert.equal(previa, '2 negócios lidos, receita dos ganhos ' + brl.format(7.5) + ' (BRL); 6 linhas recusadas na leitura.');
  assert.deepEqual(await neg.locator('table.rejeitadas tbody tr').evaluateAll((trs) => trs.map((tr) => tr.cells[0].textContent + ' ' + tr.cells[2].textContent)), [
    '2 receita: número inválido: "1e3"', '3 receita: número inválido: "(1.500,00)"', '4 receita: número inválido: "100abc200"', '5 4 colunas; o cabeçalho tem 5',
    '8 ID repetido na planilha com conteúdo diferente (linhas 8, 9)', '9 ID repetido na planilha com conteúdo diferente (linhas 8, 9)'], 'B-5 (célula de 2 linhas) passa e empurra a contagem');
  // negócio atualizado pela API: a planilha não sobrescreve sem marcar; marcando, vai com &sobrescrever=1
  await enviar('api.csv', 'id;codigos;estagio\nAPI-1;;lead\nP-1;;lead\n');
  assert.match(await neg.locator('.negocios-resultado p').textContent(), /^1 gravados, 0 sem mudança, 1 não sobrescritos \(atualizados pela API; marque "Sobrescrever" para corrigir pela planilha\), 0 rejeitados\.$/);
  await neg.locator('input[name=sobrescrever]').check();
  await enviar('api.csv', 'id;codigos;estagio\nAPI-1;;lead\n');
  assert.match(previa, /Negócios atualizados pela API serão sobrescritos/);
  assert.equal(t.pedidos.filter((p) => p.metodo === 'POST' && p.params.negocios === '1').at(-1).params.sobrescrever, '1');
  await neg.locator('input[name=sobrescrever]').uncheck();
  // a prévia vale só para o arquivo e as opções com que foi feita: mudar uma opção ou o arquivo a descarta
  const envios = () => t.pedidos.filter((p) => p.metodo === 'POST' && p.params.negocios === '1');
  await neg.locator('input[name=sobrescrever]').check();
  await neg.locator('input[name=planilha_negocios]').setInputFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from('id;codigos;estagio;receita\nA-1;;fechado;"900,00"\n') });
  await neg.getByText('Importar planilha').click(); await t.pg.waitForTimeout(150);
  const antesA = envios().length;
  await neg.locator('input[name=sobrescrever]').uncheck();
  assert.equal(await neg.locator('.negocios-confirmar').count(), 0, 'opção mudou: a prévia sai');
  await neg.getByText('Importar planilha').click(); await t.pg.waitForTimeout(150);
  await neg.locator('input[name=planilha_negocios]').setInputFiles({ name: 'b.csv', mimeType: 'text/csv', buffer: Buffer.from('id;codigos;estagio;receita\nB-1;;fechado;"100,00"\n') });
  assert.equal(await neg.locator('.negocios-confirmar').count(), 0, 'arquivo mudou: a prévia de A sai');
  assert.equal(envios().length, antesA, 'nada de A foi enviado');
  await neg.getByText('Importar planilha').click(); await t.pg.waitForTimeout(150);
  assert.match(await neg.locator('.negocios-previa').textContent(), /100,00/);
  await neg.locator('.negocios-confirmar').dblclick(); await t.pg.waitForTimeout(250);
  assert.equal(envios().length, antesA + 1, 'B vai uma vez, mesmo com dois cliques');
  assert.equal(envios().at(-1).corpo.negocios[0].id, 'B-1');
  assert.equal(envios().at(-1).params.sobrescrever, undefined, 'com as opções da prévia de B');
  // UX-09: a planilha de exemplo baixa e passa na própria leitura (3 negócios, nenhuma linha recusada)
  const [dl] = await Promise.all([t.pg.waitForEvent('download'), neg.getByText('Baixar planilha de exemplo').click()]);
  const exemplo = await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8');
  await enviar('negocios-exemplo.csv', exemplo);
  assert.match(previa, /3 negócios lidos/); assert.doesNotMatch(previa, /recusadas/);
  // a planilha declara o período completo: depois de todas as partes, numa operação à parte, e só sem recusa
  const hojeIso = await t.pg.evaluate(() => dataIso());

  const declaracoes = () => t.pedidos.filter((p) => p.corpo?.negocios_completo !== undefined).length;
  await neg.locator('input[name=completo_desde]').fill('2026-10-01');
  await neg.locator('input[name=planilha_completa]').check();
  let decl0 = declaracoes();
  await enviar('completa.csv', 'id;codigos;estagio\n' + Array.from({ length: 401 }, (_, i) => 'C-' + i + ';;lead').join('\n') + '\n');
  assert.match(previa, /Se tudo entrar sem recusa, declara completo o período de 01\/10\/2026 a \d{2}\/\d{2}\/\d{4}\./);
  assert.ok(t.pedidos.filter((p) => p.metodo === 'POST' && p.params.negocios === '1').slice(-3).every((p) => p.corpo.completo === undefined), 'nada de completo nas partes');
  assert.deepEqual(t.pedidos.filter((p) => p.corpo?.negocios_completo !== undefined).at(-1).corpo, { negocios_completo: { desde: '2026-10-01', ate: hojeIso } });
  assert.equal(declaracoes(), decl0 + 1);
  // três partes, recusa na primeira (servidor): não declara
  decl0 = declaracoes();
  await enviar('recusa.csv', 'id;codigos;estagio\nR 0;;lead\n' + Array.from({ length: 400 }, (_, i) => 'R-' + i + ';;lead').join('\n') + '\n');
  assert.equal(declaracoes(), decl0, 'recusa no servidor: sem declaração');
  assert.match(await neg.locator('.negocios-sem-declaracao').textContent(), /Período não declarado completo: 1 linhas recusadas/);
  // negócio da API que a planilha contradiz e não sobrescreveu (versionado): conflito sem resolver, não declara
  await enviar('versionado.csv', 'id;codigos;estagio\nAPI-9;;lead\nV-1;;lead\n');
  assert.equal(declaracoes(), decl0, 'versionado: sem declaração');
  assert.match(await neg.locator('.negocios-sem-declaracao').textContent(), /0 linhas recusadas e 1 negócios da API não sobrescritos/);
  // a moeda mudou entre a prévia (BRL) e o envio: o lote é recusado, nada gravado, nada declarado
  await neg.locator('input[name=planilha_negocios]').setInputFiles({ name: 'moeda.csv', mimeType: 'text/csv', buffer: Buffer.from('id;codigos;estagio;receita\nU-1;;fechado;"100,00"\n') });
  await neg.getByText('Importar planilha').click(); await t.pg.waitForTimeout(150);
  t.atrib().moedaServidor = 'USD';
  await neg.locator('.negocios-confirmar').click(); await t.pg.waitForTimeout(250);
  assert.deepEqual(t.pedidos.filter((p) => p.metodo === 'POST' && p.params.negocios === '1').at(-1).corpo.esperado,
    JSON.parse(JSON.stringify({ moeda: 'BRL', receita: { tipo: t.atrib().atribuicao?.receita?.tipo, unidade: t.atrib().atribuicao?.receita?.unidade, base: t.atrib().atribuicao?.receita?.base } })));
  assert.match(await neg.locator('.negocios-resultado').textContent(), /a moeda ou a definição da receita mudou desde a prévia/);
  assert.equal(declaracoes(), decl0, 'moeda mudou: sem declaração');
  t.atrib().moedaServidor = 'BRL';
  // recusa na leitura da planilha: a prévia avisa e também não declara
  await enviar('recusa-local.csv', 'id;codigos;estagio;receita\nL-1;;fechado;1e3\nL-2;;lead;\n');
  assert.match(previa, /O período não será declarado completo: há linhas recusadas\./);
  assert.equal(declaracoes(), decl0, 'recusa local: sem declaração');
  await neg.locator('input[name=planilha_completa]').uncheck();
  // aspas no meio do campo: arquivo recusado (lido de outro jeito, 1"2"3 virava 123)
  const antesAspas = t.pedidos.length;
  await enviar('aspas.csv', 'id;codigos;estagio;receita\nQ-1;;fechado;1"2"3\n');
  assert.match(await neg.locator('.negocios-resultado').textContent(), /Aspas no meio de um campo na linha 2/);
  await enviar('aspas2.csv', 'id;codigos;estagio;receita\nQ-1;;fechado;"12"3\n');
  assert.match(await neg.locator('.negocios-resultado').textContent(), /Aspas no meio de um campo na linha 2/);
  assert.equal(t.pedidos.length, antesAspas, 'nada enviado');
  // valores: espaço só nas pontas e entre a moeda e o número; símbolo de várias moedas pede o código
  assert.deepEqual(await t.pg.evaluate(() => [['1 2', 'br', 'BRL'], ['1\n2', 'br', 'BRL'], ['1. 234,56', 'br', 'BRL'], [' R$ 100,00 ', 'br', 'BRL'], ['100,00 BRL', 'br', 'BRL'],
    ['$300', 'us', 'USD'], ['US$ 300', 'us', 'USD'], ['USD 1,234.50', 'us', 'USD'], ['£5', 'us', 'GBP'], ['€ 5,10', 'br', 'EUR']].map(([x, f, m]) => { const r = lerValor(x, f, m); return r.erro ?? r.valor; })),
    ['número inválido (espaço no meio): "1 2"', 'número inválido (espaço no meio): "1\n2"', 'número inválido (espaço no meio): "1. 234,56"', 100, 100,
     'o símbolo "$" vale para várias moedas: escreva USD ou US$, ou só o número: "$300"', 300, 1234.5,
     'o símbolo "£" vale para várias moedas: escreva GBP, ou só o número: "£5"', 5.1]);
  // navegador sem Intl.supportedValuesOf: nenhum símbolo provado de uma moeda só; vale o código
  assert.deepEqual(await t.pg.evaluate(() => {
    const orig = Intl.supportedValuesOf; Intl.supportedValuesOf = undefined; MAPA_SIMBOLOS = null;
    try { return [['R$ 10,00', 'br', 'BRL'], ['BRL 10,00', 'br', 'BRL'], ['1.000.000.000.000,00', 'br', 'BRL']].map(([x, f, m]) => { const r = lerValor(x, f, m); return r.erro ?? r.valor; }); }
    finally { Intl.supportedValuesOf = orig; MAPA_SIMBOLOS = null; }
  }), ['moeda diferente da do projeto (BRL): "R$ 10,00"', 10, 'valor grande demais: "1.000.000.000.000,00"']);
  // separador: ";" dentro de aspas no cabeçalho não decide
  assert.deepEqual(await t.pg.evaluate(() => lerCsv('"id","codigos","a;b;c;d"\n1,2,3\n').map((r) => r.c)), [['id', 'codigos', 'a;b;c;d'], ['1', '2', '3']]);
  // proteção contra fórmula no CSV: "-1+2" ganha apóstrofo; "-12,5" é número
  assert.deepEqual(await t.pg.evaluate(() => { const cel = (v) => { let s = String(v); if (/^[=+@\t\r]/.test(s) || (s.startsWith('-') && !/^-\d+([.,]\d+)*$/.test(s))) s = "'" + s; return s; }; return ['-1+2', '-12,5'].map(cel); }), ["'-1+2", '-12,5']);
  // parou no meio: o que as partes anteriores gravaram aparece
  t.atrib().falharNegocios = 1;
  await enviar('meio.csv', 'id;codigos;estagio\n' + Array.from({ length: 300 }, (_, i) => 'M-' + i + ';;lead').join('\n') + '\n');
  assert.match(await neg.locator('.negocios-resultado').textContent(), /^Parou no meio: 200 gravados e 0 sem mudança nas partes anteriores já valem\. falha ao gravar negócio$/);
  // declarar o período completo pelo formulário: sempre com data final (receber negócio não estende)
  await t.pg.locator('form.negocios-completo input[name=completo_desde]').fill('2026-09-01');
  await t.pg.locator('form.negocios-completo input[name=completo_ate]').fill('2026-11-30');
  await t.pg.locator('form.negocios-completo').getByText('Declarar período completo').click(); await t.pg.waitForTimeout(200);
  assert.deepEqual(t.pedidos.filter((p) => p.corpo?.negocios_completo !== undefined).at(-1)?.corpo, { negocios_completo: { desde: '2026-09-01', ate: '2026-11-30' } });
  assert.match(await t.pg.locator('form.negocios-completo').textContent(), /Período completo declarado: de 01\/09\/2026 a 30\/11\/2026\./);
  // moeda: escolher outra não muda nada antes de salvar; recusada (409) volta para a salva
  t.atrib().moedaTravada = true;
  const regras = t.pg.locator('.atrib-regras');
  await regras.locator('select[name=receita_moeda]').selectOption('USD');
  assert.match(await t.pg.locator('.atrib-investimentos').textContent(), /Valor \(BRL\)/, 'o valor investido continua na moeda salva');
  await regras.locator('input[name=receita_base]').fill('valor pago');
  await regras.getByText('Salvar atribuição').click(); await t.pg.waitForTimeout(200);
  assert.match(await regras.textContent(), /moeda: não muda depois de lançar investimento ou receber negócio/);
  assert.equal(await regras.locator('select[name=receita_moeda]').inputValue(), 'BRL', 'recusada, volta para a moeda salva');
  await t.c.close();

  const usd = await abrir({ url: PAINEL + '?idioma=en', locale: 'en-US' });
  const usdData = base(true); usdData.moeda = 'USD'; usd.definirCampanhas(usdData);
  await entrar(usd.pg); await usd.pg.click('#abas a[href="#campanhas"]'); await usd.pg.waitForTimeout(250);
  assert.equal(await usd.pg.locator('section.campanhas-roi table.camp-tab tbody tr').nth(0).locator('td').nth(7).textContent(), '$9,300.00', 'USD comes from the campaigns response and uses the viewer locale');
  const [usdCsv] = await Promise.all([usd.pg.waitForEvent('download'), usd.pg.locator('section.campanhas-roi').getByText('Export CSV').click()]);
  const usdRows = readFileSync(await usdCsv.path(), 'utf8').replace(/^\uFEFF/, '').split('\r\n');
  assert.match(usdRows[0], /^Campaigns · cohort view · last touch · \d{2}\/\d{2}\/\d{4} to \d{2}\/\d{2}\/\d{4} · currency USD · visit sources complete · last deal received 12\/01\/2026 · period declared complete · closed in period 31, with a measured source 31$/);
  assert.match(usdRows[1], /^Row;Name;Investment;Proportional investment;Spend days checked;Visits;Contacts;Contacts after end;/);
  // em inglês, o painel pede ao servidor as mensagens de erro em inglês; em português, não manda nada
  assert.ok(usd.pedidos.length && usd.pedidos.every((p) => p.idioma === 'en'), 'x-idioma: en em todo pedido');
  assert.ok(t.pedidos.every((p) => p.idioma === undefined), 'painel em português não manda x-idioma');
  await usd.c.close();
}

// 15) idioma do painel, preferência, formatação e moeda da atribuição
{
  const en = await navegador.newContext({ locale: 'en-US' });
  const pg = await en.newPage();
  await pg.goto(PAINEL + '?demo&idioma=en'); await pg.waitForTimeout(200);
  assert.equal(await pg.locator('html').getAttribute('lang'), 'en');
  assert.equal(await pg.locator('#idioma-painel').inputValue(), 'en');
  assert.ok((await pg.locator('#abas').innerText()).includes('Overview'));
  assert.ok((await pg.locator('#abas').innerText()).includes('Campaigns'));
  assert.equal(await pg.locator('#dias option').nth(0).textContent(), 'Last 24 hours');
  const textosAbas = [];
  const capturarInterface = () => pg.evaluate(() => {
    const controles = [...document.querySelectorAll('input, textarea, select, [title], [aria-label]')]
      .filter((el) => el.getClientRects().length)
      .flatMap((el) => [el.value, el.placeholder, el.title, el.getAttribute('aria-label'),
        ...(el.tagName === 'SELECT' ? [...el.options].map((op) => op.textContent) : [])])
      .filter(Boolean);
    return [document.body.innerText, ...controles].join('\n');
  });
  for (const link of await pg.locator('#abas a').all()) { await link.click(); await pg.waitForTimeout(100); textosAbas.push(await capturarInterface()); }
  await pg.getByRole('button', { name: 'Settings' }).click(); await pg.waitForTimeout(200);
  assert.ok((await pg.locator('#configuracoes').innerText()).includes('Revenue type'));
  assert.ok((await pg.locator('#configuracoes').innerText()).includes('Currency'));
  assert.ok((await pg.locator('#configuracoes').innerText()).includes('Deal stages'));
  textosAbas.push(await capturarInterface());
  // não só abrir: os textos que só aparecem depois de clicar (editar, corrigir, salvar, importar) também em inglês
  const cfg = pg.locator('#configuracoes');
  await cfg.locator('.atrib-campanhas').getByRole('button', { name: 'Edit' }).first().click();
  await cfg.locator('.atrib-investimentos').getByRole('button', { name: 'Correct' }).first().click();
  await cfg.getByRole('button', { name: 'Save retention' }).click();
  await cfg.getByRole('button', { name: 'Save attribution' }).click();
  await cfg.getByRole('button', { name: 'Declare complete period' }).click();
  await cfg.locator('input[name=planilha_negocios]').setInputFiles({ name: 'en.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Deal ID,Visit Codes,Deal Stage,Amount\nD-1,,won,"1,234.56"\nD-2,,won,1e3\nD-3,,won\n') });
  await cfg.getByRole('button', { name: 'Import spreadsheet' }).click(); await pg.waitForTimeout(150);
  textosAbas.push(await capturarInterface());
  await cfg.locator('.negocios-confirmar').click(); await pg.waitForTimeout(100);
  textosAbas.push(await capturarInterface());
  const excecoesIdioma = [
    { nome: 'fusos', re: /\b(?:America|Europe|Etc)\/[A-Za-z_+-]+(?:\/[A-Za-z_+-]+)?\b/g },
    { nome: 'códigos de idioma', re: /\b(?:pt|en)-[A-Z]{2}\b/g },
    { nome: 'URLs, domÃ­nios e caminhos', re: /(?:https?:\/\/[^\s)]+|(?:\b[A-Za-z0-9-]+\.)+[A-Za-z]{2,}\b|\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]+)/g }
  ];
  const residual = [];
  const regexPt = /(?:[ãõçÃÕÇáéíóúâêôà]|\b(?:não|Não|de|para|com|sem|visitas|Visitas|campanha|Campanhas|período|Exportar|Salvar|dias|página|Páginas|fonte|aparelho|antes|hoje)\b)/i;
  for (const linha of textosAbas.join('\n').split('\n')) {
    const limpa = excecoesIdioma.reduce((s, x) => s.replace(x.re, ' '), linha).trim();
    if (limpa && regexPt.test(limpa)) residual.push(limpa);
  }
  assert.deepEqual(residual, [], `Portuguese remains in the English UI (exceptions: ${excecoesIdioma.map((x) => x.nome).join(', ')}):\n${residual.join('\n')}`);
  assert.equal(await pg.evaluate(() => (1234.56).toLocaleString('en-US')), '1,234.56');
  assert.equal(await pg.evaluate(() => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'BRL' }).format(1234.56)), 'R$1,234.56');
  assert.equal(await pg.evaluate(() => { const d = new Date('2026-11-20T12:00:00Z'); return `${String(d.getUTCMonth()+1).padStart(2,'0')}/${String(d.getUTCDate()).padStart(2,'0')}/${d.getUTCFullYear()}`; }), '11/20/2026');
  await pg.close(); await en.close();

  const pt = await navegador.newContext({ locale: 'en-US' });
  await pt.addInitScript(() => localStorage.setItem('tel-prefs', JSON.stringify({ idioma: 'en' })));
  const ptpg = await pt.newPage(); await ptpg.goto(PAINEL + '?demo&idioma=pt'); await ptpg.waitForTimeout(150);
  assert.equal(await ptpg.locator('html').getAttribute('lang'), 'pt-BR', 'URL em português supera o idioma do navegador');
  assert.equal(await ptpg.locator('#idioma-painel').inputValue(), 'pt');
  await ptpg.close(); await pt.close();

  const detectar = await navegador.newContext({ locale: 'en-US' });
  const detpg = await detectar.newPage(); await detpg.goto(PAINEL + '?demo'); await detpg.waitForTimeout(150);
  assert.equal(await detpg.locator('#idioma-painel').inputValue(), 'en', 'idioma do navegador é detectado');
  await detpg.close(); await detectar.close();

  const pref = await navegador.newContext({ locale: 'pt-BR' });
  await pref.addInitScript(() => localStorage.setItem('tel-prefs', JSON.stringify({ idioma: 'en' })));
  const prefpg = await pref.newPage(); await prefpg.goto(PAINEL + '?demo'); await prefpg.waitForTimeout(150);
  assert.equal(await prefpg.locator('#idioma-painel').inputValue(), 'en', 'saved preference beats browser locale');
  await Promise.all([prefpg.waitForNavigation(), prefpg.locator('#idioma-painel').selectOption('pt')]);
  assert.equal(await prefpg.locator('#idioma-painel').inputValue(), 'pt', 'language switch saves and reloads in the selected language');
  await pref.close();
}

// Primeiros passos: com metas e campanhas faltando, a Essencial mostra o que fazer; o que já aparece nos dados fica feito
{
  const metas = REL.goals, camps = REL.campanhas;
  REL.goals = []; REL.campanhas = [];
  const t = await abrir(); await entrar(t.pg); await t.pg.waitForSelector('.passos');
  const itens = await t.pg.locator('.passos li').allTextContents();
  assert.match(itens[0], /^✓ O script está no ar/); assert.match(itens[1], /Telemetria\.goal/); assert.match(itens[2], /Gerar link/);
  await t.pg.locator('.passos li').nth(2).locator('a').click();
  assert.equal(await t.pg.evaluate(() => location.hash), '#origem', 'o passo leva aos links de divulgação');
  await t.pg.goto(PAINEL + '#essencial'); await t.pg.waitForSelector('.passos');
  await t.pg.locator('.passos').locator('xpath=..').getByText('Dispensar').click();
  assert.equal(await t.pg.locator('.passos').count(), 0, 'dispensar some na hora');
  await t.pg.reload(); await t.pg.waitForSelector('#abas a[aria-current=page]');
  assert.equal(await t.pg.locator('.passos').count(), 0, 'e não volta');
  await t.c.close();
  REL.goals = metas; REL.campanhas = camps;
  const t2 = await abrir(); await entrar(t2.pg); await t2.pg.waitForSelector('#abas a[aria-current=page]');
  assert.equal(await t2.pg.locator('.passos').count(), 0, 'com tudo nos dados, não aparece');
  await t2.c.close();
}

// Manual "Como funciona": aviso só na primeira vez, "?" abre no trecho da aba atual sem trocar de aba, Esc fecha, em inglês também.
{
  const c = await navegador.newContext({ locale: 'pt-BR', viewport: { width: 1200, height: 850 } });
  const pg = await c.newPage();
  await pg.goto(PAINEL + '?demo#conversao'); await pg.waitForSelector('#abas a[aria-current=page]');
  assert.ok(await pg.isVisible('.aviso-manual'), 'aviso do manual na primeira vez');
  await pg.click('#abas button.mini');
  assert.ok(await pg.evaluate(() => document.querySelector('#manual').open), '? abre o manual');
  await pg.waitForTimeout(200);
  assert.ok(await pg.evaluate(() => { const r = document.querySelector('#manual-conversao').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; }), 'no trecho da aba atual');
  await pg.keyboard.press('Escape');
  assert.ok(!(await pg.evaluate(() => document.querySelector('#manual').open)), 'Esc fecha');
  assert.equal(await pg.evaluate(() => location.hash), '#conversao', 'abrir o manual não troca de aba');
  await pg.reload(); await pg.waitForSelector('#abas a[aria-current=page]');
  assert.ok(!(await pg.isVisible('.aviso-manual')), 'o aviso não volta depois de visto');
  await c.close();
  const en = await navegador.newContext({ locale: 'en-US' });
  const epg = await en.newPage(); await epg.goto(PAINEL + '?demo&idioma=en'); await epg.waitForSelector('#abas a');
  await epg.click('text=How it works');
  const t = await epg.locator('#manual').innerText();
  assert.ok(t.includes('What each number means') && !/Primeiros passos|O que cada número/.test(t), 'manual em inglês');
  await en.close();
}

// Anúncios: com a Meta ligada, mostra o resultado da última vez (sem par, erro do Google) e "Puxar agora" pede ao servidor
{
  const t = await abrir();
  t.atrib().anuncios = { meta: true, google: true, tentativa: '2026-12-12T09:00:00Z',
    resultado: { meta: { campanhas: 2, lancados: 3, sem_par: ['Remarketing Natal'], dias_com_manual: ['2026-12-07'] }, google: { erro: 'Google Ads: 401 Request had invalid authentication credentials.', credencial: true }, em: '2026-12-01T09:00:00Z' } };
  await entrar(t.pg);
  await t.pg.click('text=Configurações'); await t.pg.waitForTimeout(300);
  const inv = t.pg.locator('#atribuicao .atrib-investimentos');
  const txt = await inv.textContent();
  assert.match(txt, /Meta Ads: 2 campanhas com gasto, 3 lançamentos novos ou corrigidos\. Sem campanha no kit com esse nome em utm_campaign: Remarketing Natal\. Não lançou em 07\/12\/2026/);
  assert.match(txt, /Google Ads: erro na última vez: Google Ads: 401/);
  assert.match(txt, /401 .*o acesso venceu, foi revogado ou não tem permissão: gere um token novo e troque o segredo GOOGLE_ADS_REFRESH_TOKEN/, 'diz o que fazer');
  assert.match(txt, /Não lançou em 07\/12\/2026.*A última vez foi em 01\/12\/2026: puxa a cada 6 h/, 'sincronização parada não parece em dia');
  assert.ok(!/EAA|act_/.test(txt), 'conta e token nunca chegam ao painel');
  await inv.locator('button:text-is("Puxar agora")').click(); await t.pg.waitForTimeout(300);
  assert.ok(t.pedidos.some((p) => p.metodo === 'POST' && p.corpo?.anuncios_puxar === true), 'pediu ao servidor');
  assert.match(await t.pg.locator('#atribuicao .atrib-investimentos').textContent(), /Gasto puxado\..*|Meta Ads: 3 campanhas com gasto, 1 lançamentos/s);
  await t.c.close();
}
// UX-04/05: entrada com rótulos, "Lembrar neste dispositivo", sair e esquecer, chave de leitura e projeto sem visitas
{
  let t = await abrir();
  assert.ok(await t.pg.isVisible('#entrar'));
  assert.deepEqual(await t.pg.locator('#entrar label > span').allTextContents(), ['Endereço do projeto', 'Chave do relatório', 'Lembrar neste dispositivo']);
  assert.equal(await t.pg.locator('#entrar button').textContent(), 'Conectar');
  assert.ok(await t.pg.isHidden('#filtros') && await t.pg.isHidden('#dias'), 'filtros só depois de conectar');
  await t.pg.uncheck('#lembrar'); await entrar(t.pg);
  assert.ok(await t.pg.isVisible('#filtros'));
  assert.deepEqual(await t.pg.evaluate(() => [localStorage.getItem('tel-chave'), sessionStorage.getItem('tel-chave')]), [null, 'k1'], 'sem lembrar: só nesta aba');
  await t.pg.click('#sair'); await t.pg.waitForTimeout(150);   // no computador o menu fica aberto na barra
  assert.ok(await t.pg.isVisible('#entrar'));
  assert.match(await t.pg.textContent('#entrar-texto'), /Chave esquecida neste navegador/);
  assert.deepEqual(await t.pg.evaluate(() => [localStorage.getItem('tel-chave'), sessionStorage.getItem('tel-chave')]), [null, null]);
  await t.c.close();
  // chave de leitura: selo, sem Configurações; Meu painel continua (local)
  t = await abrir({ chaveTipo: 'leitura' }); await entrar(t.pg);
  assert.ok(await t.pg.isVisible('#selo-leitura'));
  assert.equal(await t.pg.locator('header button:text-is("Configurações")').count() && await t.pg.isVisible('header button:text-is("Configurações")'), false, 'sem Configurações');
  await aba(t.pg, 'Campanhas'); await t.pg.waitForTimeout(250);
  assert.equal(await t.pg.locator('section.campanhas-roi button.link').count(), 0, 'nenhum atalho para Configurações');
  await t.c.close();
  // projeto sem nenhuma visita no período
  const salvo = REL.resumo; REL.resumo = { ...REL.resumo, sessoes: 0 };
  t = await abrir(); await entrar(t.pg);
  assert.match(await t.pg.locator('.sem-atividade').textContent(), /Nenhuma visita registrada neste período/);
  assert.equal(await t.pg.locator('.ultimo-evento').count(), 0, 'servidor anterior: sem a linha do último evento');
  await t.c.close();
  // OPS-01: coleta configurada x atividade recente
  ULTIMO_MOCK = '2026-12-20T13:05:00Z'; t = await abrir(); await entrar(t.pg);
  assert.match(await t.pg.locator('.ultimo-evento').textContent(), /Último evento recebido: 20\/12\/2026/);
  await t.c.close();
  ULTIMO_MOCK = null; t = await abrir(); await entrar(t.pg);
  assert.match(await t.pg.locator('.ultimo-evento').textContent(), /nenhum ainda\. A coleta está configurada/);
  ULTIMO_MOCK = undefined; REL.resumo = salvo; await t.c.close();
  // SEG-01: a chave nunca sai no CSV nem nos layouts do Meu painel guardados no navegador
  const SEGREDO = 'chave-secreta-do-painel-123';
  t = await abrir({ chave: SEGREDO }); await entrar(t.pg, 'abc123', SEGREDO);
  await aba(t.pg, 'Audiência');
  const [csvSeg] = await Promise.all([t.pg.waitForEvent('download'),
    t.pg.locator('section, div').filter({ has: t.pg.locator('h2', { hasText: /^Fontes$/ }) }).last().getByText('Exportar CSV').click()]);
  assert.ok(!readFileSync(await csvSeg.path(), 'utf8').includes(SEGREDO), 'chave no CSV');
  await aba(t.pg, 'Meu painel'); await t.pg.waitForTimeout(300);
  const guardado = await t.pg.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'tel-chave').map((k) => localStorage.getItem(k)).join('\n'));
  assert.ok(guardado.length > 0 && !guardado.includes(SEGREDO), 'chave fora de tel-chave no navegador');
  await t.c.close();
}
// TEL-03: Conversão separa volume e taxa (taxa em p.p.); cada campo mostra base, abandono e recusas uma vez; a tabela
// de todos os campos fica recolhida; o texto não atribui causa
{
  const t = await abrir(); await entrar(t.pg); await aba(t.pg, 'Conversão');
  const vt = t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Volume e taxa$/ }) });
  assert.deepEqual(await vt.locator('.card > span').allTextContents(), ['Visitas (sessões)', 'Taxa de conversão']);
  assert.match(await vt.locator('.card').nth(1).textContent(), /p\.p\.|igual ao anterior/);
  const form = t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Formulário$/ }) });
  assert.match(await form.locator('.cv-atritos .card').first().textContent(), /n = \d+/);
  assert.ok(!(await form.locator('.cv-tabela-campos table').isVisible()), 'tabela recolhida');
  await form.locator('.cv-tabela-campos summary').click();
  assert.ok(await form.locator('.cv-tabela-campos table').isVisible());
  assert.match(await form.textContent(), /não prova que causou/);
  await t.c.close();
}
// TEL-02: Audiência com o gráfico diário junto da tabela e UTMs recebidas separadas das cadastradas; Páginas com a
// página escolhida no topo e o link para o mapa dela
{
  const t = await abrir(); await entrar(t.pg); await aba(t.pg, 'Audiência');
  const dias = t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Visitas por dia$/ }) });
  assert.equal(await dias.locator('svg').count(), 1, 'gráfico junto da tabela');
  assert.match(await t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Campanhas$/ }) }).textContent(), /UTMs recebidas.*aba Campanhas/);
  await aba(t.pg, 'Páginas');
  assert.equal(await t.pg.locator('.pagina-escolhida').count(), 0);
  await t.pg.selectOption('#f-caminho', { index: 1 }); await t.pg.waitForTimeout(400);
  const escolhida = await t.pg.locator('#f-caminho').inputValue();
  assert.match(await t.pg.locator('.pagina-escolhida').textContent(), /Página: .*Ver o mapa de calor desta página/);
  await t.pg.locator('.pagina-escolhida a').click(); await t.pg.waitForTimeout(300);
  assert.equal(await t.pg.evaluate(() => location.hash), '#mapa');
  assert.equal(await t.pg.locator('#f-caminho').inputValue(), escolhida, 'o mapa abre com a mesma página');
  await t.c.close();
}
// TEL-04: Saúde do site abre com a página e o sintoma em palavras; o link leva à linha exata

{
  const pg = await (await navegador.newContext({ locale: 'pt-BR' })).newPage();
  await pg.goto(PAINEL + '?demo#qualidade'); await pg.waitForTimeout(400);
  assert.equal(await pg.locator('#relatorio h2').first().textContent(), 'Resumo da saúde');
  const itens = await pg.locator('.saude-resumo li').allTextContents();
  assert.ok(itens.length > 0 && itens.every((x) => /demora para aparecer|responde devagar|pula enquanto carrega|erro "/.test(x)), 'sintoma em palavras');
  assert.equal(new Set(itens.map((x) => x.split(' ')[1])).size, itens.length, 'uma linha por página');
  assert.ok(itens.some((x) => /medições/.test(x)), 'com a base');
  await pg.locator('.saude-resumo li a').first().click(); await pg.waitForTimeout(500);
  assert.equal(await pg.locator('tr.alvo').count(), 1, 'destaca a linha');
  await pg.context().close();
}
// Chave de leitura num servidor anterior ao &mapa: o 403 do parâmetro não derruba o painel (pede como antes)



{
  const t = await abrir({ leituraAntiga: true });
  await entrar(t.pg); await t.pg.waitForTimeout(300);
  assert.ok(t.pedidos.some((p) => p.params.mapa === '0') && t.pedidos.some((p) => p.params.projeto && !('mapa' in p.params) && !p.params.campanhas), 'repetiu sem o parâmetro');
  assert.ok(!(await t.pg.textContent('main')).includes('Não consegui buscar'));
  await aba(t.pg, 'Mapa de calor');
  assert.match(await t.pg.locator('.ql-contagem').textContent(), /cliques nesta página/, 'o mapa veio junto, como antes');
  await t.c.close();
}
// F6b: o navegador recebe os totais calculados pelo Kit num banco PGlite.
{
  const { fixtureF6b } = await import('./fixture-f6b.mjs');
  const f = await fixtureF6b();
  const t = await abrir();
  t.definirCampanhas(f.ler);
  t.atrib().decidirAnuncio = async ({ plataforma, referencia, acao, campanha, por }) => {
    const { data, error } = await f.rpc('anuncio_decidir', { p_projeto: f.projeto, p_plataforma: plataforma, p_conta: null,
      p_externo: referencia, p_acao: acao, p_campanha: campanha, p_por: por });
    assert.ifError(error);
    if (acao === 'atribuir') await f.importar();
    return data;
  };
  try {
    await entrar(t.pg);
    await aba(t.pg, 'Campanhas');
    const sec = t.pg.locator('.campanhas-roi');
    const anuncio = sec.locator('li').filter({ hasText: f.nome });
    const ignorar = anuncio.getByRole('button', { name: 'Ignorar', exact: true });
    await ignorar.waitFor({ timeout: 5000 });
    const prova = sec.locator('.prova-investimento');
    const escopo = /todos os períodos.*gastos futuros/i;
    const antes = await sec.textContent();
    const referencia = (await f.ler()).anuncios_sem_candidata.find((a) => a.nome === f.nome).referencia;
    const pedidos = () => t.pedidos.filter((p) => p.corpo?.anuncio_decisao).map((p) => p.corpo.anuncio_decisao);
    assert.deepEqual(await anuncio.locator('option').allTextContents(), ['Escolha a campanha', f.nomeCampanha]);
    assert.match(await sec.locator('.camp-simples').textContent(), /113,34/);
    await t.pg.getByLabel('Quem decide').fill('Operador fictício');
    await ignorar.click();
    const ignorado = prova.locator('li').filter({ hasText: f.nome });
    await ignorado.getByText(/ignorado pelo operador/).waitFor();
    const linhaIgnorada = await ignorado.textContent();
    const dataBR = f.dia.split('-').reverse().join('/');
    assert.ok(linhaIgnorada.includes(dataBR));
    assert.match(await sec.locator('.camp-simples').textContent(), /101,00/);
    assert.deepEqual(pedidos().at(-1), { plataforma: 'meta', referencia, acao: 'ignorar', campanha: null, por: 'Operador fictício' });
    const [csv] = await Promise.all([t.pg.waitForEvent('download'), sec.getByText('Exportar CSV').click()]);
    const linhasCsv = readFileSync(await csv.path(), 'utf8').split(/\r?\n/);
    const ignoradoCsv = linhasCsv.find((l) => l.includes(f.nome)) || '';
    await t.pg.getByLabel('Quem decide').fill('Operador fictício');
    await ignorado.getByRole('button', { name: 'Desfazer' }).click();
    await ignorar.waitFor();
    assert.equal(pedidos().at(-1).acao, 'desfazer');
    await t.pg.getByLabel('Quem decide').fill('Operador fictício');
    await anuncio.locator('select').selectOption(String(f.campanha));
    await anuncio.getByRole('button', { name: 'Atribuir', exact: true }).click();
    await ignorar.waitFor({ state: 'detached' });
    assert.equal(pedidos().at(-1).acao, 'atribuir');
    assert.equal(pedidos().at(-1).campanha, f.campanha);
    const contabilizado = await f.ler();
    assert.equal(contabilizado.campanhas[0].investimento, 112.34);
    assert.equal(contabilizado.total.investimento, 113.34);
    assert.match(await sec.locator('.camp-simples').textContent(), /112,34.*113,34/s);
    assert.deepEqual({
      R1_antes: escopo.test(antes), R1_ignorado: escopo.test(linhaIgnorada),
      R2: /ignorado pelo operador/i.test(ignoradoCsv) && ignoradoCsv.includes('12,34') && ignoradoCsv.includes(dataBR),
      R3: /sem nome.*ID externo.*não há nome/i.test(antes) && /\b101\b/.test(antes),
    }, { R1_antes: true, R1_ignorado: true, R2: true, R3: true });
  } finally {
    await t.c.close();
    await f.db.close();
  }
}
// Identificação das campanhas: conflito de chave, anúncio sem par ou ambíguo, vínculos e histórico; decidir pede quem

{
  const t = await abrir();
  t.atrib().campanhas = [{ id: 3, canal: 'social', nome: 'BF B', utm_campaign: 'black_friday', proxy: null, inicio: '2026-11-01', fim: null },
    { id: 7, canal: 'social', nome: 'BF A', utm_campaign: 'black-friday', proxy: null, inicio: '2026-11-01', fim: null }];
  t.atrib().identidade = {
    conflitos: [{ chave: 'black-friday', campanhas: [{ id: 3, nome: 'BF B', utm_campaign: 'black_friday' }, { id: 7, nome: 'BF A', utm_campaign: 'black-friday' }], decisao: null,
      variantes: [{ valor: 'black friday', visitas: 12 }] }],
    variantes: [], vinculos: [{ plataforma: 'meta', externo: '55', nome: 'Black Friday antiga', campanha: 7, origem: 'manual', por: 'Ana', em: '2026-12-10T10:00:00Z' }],
    decisoes: [{ tipo: 'vinculo', chave: 'meta:55', de: null, para: 7, por: 'Ana', em: '2026-12-10T10:00:00Z' }] };
  t.atrib().anuncios = { meta: true, google: false, tentativa: '2026-12-12T09:00:00Z', resultado: { em: new Date().toISOString(),
    meta: { campanhas: 2, lancados: 0, sem_par: ['Black Friday', 'Fictício F2'], dias_com_manual: [], ambiguos: [
      { id: '91', nome: 'Black Friday', valor: 100, candidatos: [3, 7] },
      { id: '92', nome: 'Fictício F2', valor: 25, candidatos: [7] }], sem_vinculo: [] } } };
  await entrar(t.pg);
  await t.pg.click('text=Configurações'); await t.pg.waitForTimeout(300);
  const bloco = t.pg.locator('#atribuicao .atrib-identidade');
  const txt = await bloco.textContent();
  assert.match(txt, /Mesma chave "black-friday": black_friday e black-friday\. Variantes sem destino: "black friday" \(12 visitas\)\. Até decidir, não vão para nenhuma/);
  assert.match(txt, /Meta Ads · Black Friday \(R\$\s100,00\) serve a mais de uma campanha do kit: não foi lançado/);
  assert.match(txt, /Meta Ads · Fictício F2 \(R\$\s25,00\) mais de um anúncio disputa esse vínculo: não foi lançado/);
  assert.ok(!/act_|EAA/.test(await t.pg.locator('#atribuicao').textContent()), 'a conta de anúncios não aparece');
  // sem nome: não manda; com nome: manda a decisão com quem decidiu
  await bloco.locator('.id-conflitos button').click(); await t.pg.waitForTimeout(150);
  assert.match(await bloco.locator('[role=status]').textContent(), /Escreva quem decide/);
  assert.equal(t.atrib().decisoes, undefined);
  await bloco.locator('input').fill('Bia');
  await bloco.locator('.id-conflitos select').selectOption('7');
  await bloco.locator('.id-conflitos button').click(); await t.pg.waitForTimeout(300);
  assert.deepEqual(t.atrib().decisoes, [{ apelido: { valor: 'black-friday', campanha: 7, por: 'Bia' } }]);
  // anúncio ambíguo: só as duas candidatas na lista; ligar manda plataforma, ID e campanha (sem conta)
  const bloco2 = t.pg.locator('#atribuicao .atrib-identidade');
  await bloco2.locator('input').fill('Bia');
  const anuncio = bloco2.locator('.id-anuncios li').filter({ hasText: 'Meta Ads · Black Friday' });
  const disputado = bloco2.locator('.id-anuncios li').filter({ hasText: 'Fictício F2' });
  assert.deepEqual(await anuncio.locator('option').allTextContents(), ['Escolha a campanha', 'BF B', 'BF A']);
  assert.deepEqual(await disputado.locator('option').allTextContents(), ['Escolha a campanha', 'BF A']);
  await anuncio.locator('select').selectOption('3');
  await anuncio.locator('button').click(); await t.pg.waitForTimeout(300);
  assert.deepEqual(t.atrib().decisoes[1], { vinculo: { plataforma: 'meta', externo: '91', nome: 'Black Friday', campanha: 3, por: 'Bia' } });
  assert.match(await t.pg.locator('#atribuicao .atrib-identidade').textContent(), /Anúncios ligados \(1\).*Black Friday antiga → BF A \(por Ana\).*Histórico das decisões.*10\/12\/2026 · Ana: meta:55 · nenhuma → BF A/s);
  await t.c.close();
}
// Grupo 3: servidor antigo sem prova do gasto, contatos medidos só em parte do período, as duas contagens de vendas
{
  const base = (extra = {}) => ({ cobertura: { estado: 'completa', desde: '2026-01-01', metas: true, ...extra.cob }, contatos_configurados: true, moeda: 'BRL',
    negocios: { configurado: true, recebido_em: '2026-12-10T10:00:00Z', completo: true, maturacao: { em_maturacao: false, janela_dias: 20, observacoes: 40, abertos: 3 },
      cobertura: { fechados: 18, medidos: 13, declarados: 3, sem_origem: 2 } },
    campanhas: [{ id: 1, nome: 'Natal', canal: 'social', utm_campaign: 'natal', proxy: null, inicio: '2026-11-01', fim: null, visitas: 300, contatos: 30, contatos_pos_campanha: 0,
      investimento: 1000, rateado: false, custo_por_contato: 33.33, fechamentos: 7, receita: 4290, perdidos: 2, abertos: 3, assistidos: { negocios: 0, receita: 0 }, retorno: 4.29, custo_por_ganho: 142.86 }],
    total: { visitas: 300, contatos: 30, investimento: 1000, custo_por_contato: 33.33, fechamentos: 7, receita: 4290, retorno: 4.29, custo_por_ganho: 142.86 }, ...extra.raiz });
  let t = await abrir(); t.definirCampanhas({ ...base(), _antigo: true });
  await entrar(t.pg); await aba(t.pg, 'Campanhas'); await t.pg.waitForTimeout(250);
  let sec = t.pg.locator('section.campanhas-roi');
  assert.match(await sec.locator('.camp-resumo .card', { hasText: 'Retorno (ROAS)' }).textContent(), /—Retorno \(ROAS\)suspenso: gasto não conferido em todos os dias/, 'servidor antigo: sem prova do gasto, sem 4,29');
  assert.ok(!(await sec.textContent()).includes('4,29'));
  assert.match(await sec.locator('.camp-resumo .card', { hasText: 'Receita atribuída' }).textContent(), /4\.290/, 'o observado continua');
  assert.match(await sec.locator('.camp-calendarios').textContent(), /Duas contagens, não subtraia uma da outra: a tabela tem 7 negócios ganhos vindos das visitas deste período.*última visita.*os 18 fechamentos datados no período/);
  assert.match(await sec.locator('.visao-titulo').textContent(), /pela data da visita/);
  await t.c.close();
  t = await abrir(); t.definirCampanhas(base({ cob: { metas_desde: '2026-12-05', metas_completa: false } }));
  await entrar(t.pg); await aba(t.pg, 'Campanhas'); await t.pg.waitForTimeout(250);
  sec = t.pg.locator('section.campanhas-roi');
  assert.match(await sec.locator('.metas-parcial').textContent(), /Contatos medidos só a partir de 05\/12\/2026: .*desconhecidos \(não zero\)/);
  assert.match(await sec.locator('.camp-resumo .card', { hasText: 'Retorno (ROAS)' }).textContent(), /7 negócios ganhos · 3 em aberto/, 'o retorno com o que o sustenta');
  await t.c.close();
  // TEL-01: receita, gasto e retorno primeiro; falhas seguidas com o último sucesso; no celular, nome e dois valores
  const pend = { estado: 'parcial', dias_previstos: 30, dias_verificados: 29, dias_pendentes: 1, pendentes: ['2026-12-09'], fontes: ['google', 'meta'], fontes_pendentes: ['google'] };
  t = await abrir(); t.definirCampanhas(((b) => ({ ...b, campanhas: b.campanhas.map((c) => ({ ...c, retorno: null, custo_por_ganho: null, custo_por_contato: null, cobertura_investimento: pend })),
    total: { ...b.total, retorno: null, custo_por_ganho: null, custo_por_contato: null, cobertura_investimento: { ...pend, campanhas_pendentes: [1] } } }))(base({ raiz: { anuncios: { meta: true, google: true, tentativa: new Date().toISOString(),
    resultado: { em: new Date().toISOString(), meta: { lancados: 0, ok_em: new Date().toISOString(), falhas: 0 }, google: { erro: 'Google Ads: 500', falhas: 3, ok_em: '2026-12-08T09:00:00Z' } } } } })));
  await t.pg.setViewportSize({ width: 390, height: 800 });
  await entrar(t.pg); await aba(t.pg, 'Campanhas'); await t.pg.waitForTimeout(250);
  sec = t.pg.locator('section.campanhas-roi');
  const titulos = await sec.locator('.camp-resumo .cards > *').evaluateAll((xs) => xs.slice(0, 3).map((x) => x.textContent));
  assert.match(titulos.join(' | '), /Receita atribuída \| .*Investimento.* \| .*Retorno \(ROAS\)/);
  assert.match(await sec.locator('.cp-sinc').textContent(), /Google Ads ✕ erro na última vez: Google Ads: 500 \(3 tentativas seguidas com erro\); último sucesso em 08\/12/);
  assert.match(await sec.locator('.gasto-incompleto').first().textContent(), /Natal \(09\/12\/2026; falta conferir Google Ads\)/);
  const visiveis = await sec.locator('table.camp-simples thead th').evaluateAll((xs) => xs.filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.textContent));
  assert.deepEqual(visiveis, ['Campanha', 'Investimento', 'Retorno por R$ 1']);
  await t.c.close();

  // DEV-020 F1: o navegador recebe o retrato de um servidor que contou apenas a vigência de 7 dias.
  const curto = { estado: 'completa', dias_previstos: 7, dias_verificados: 7, dias_pendentes: 0 };
  const valoresF1 = { investimento: 700, receita: 3000, fechamentos: 30, abertos: 0, retorno: 4.29, cobertura_investimento: curto };
  const ficticio = base();
  t = await abrir();
  t.definirCampanhas({ ...ficticio, periodo: { desde: '2026-11-01', ate: '2026-11-30' },
    campanhas: [{ ...ficticio.campanhas[0], ...valoresF1, nome: 'Fictício F1', inicio: '2026-11-24' }],
    total: { ...ficticio.total, ...valoresF1 } });
  await entrar(t.pg); await aba(t.pg, 'Campanhas');
  sec = t.pg.locator('section.campanhas-roi');
  const cartao = await sec.locator('.camp-resumo .card', { hasText: 'Retorno (ROAS)' }).textContent();
  assert.doesNotMatch(cartao, /4,29/, 'R$ 3.000 ÷ R$ 700 de apenas 7 dias não sustenta o ROAS de 30 dias');
  assert.match(cartao, /Sem cobertura/);
  assert.doesNotMatch(await sec.textContent(), /4,29/);
  const falta = await sec.locator('.gasto-incompleto').textContent();
  assert.match(falta, /7 de 30 dias/);
  assert.deepEqual(falta.match(/\d{2}\/11\/2026/g), Array.from({ length: 23 }, (_, i) => `${String(i + 1).padStart(2, '0')}/11/2026`));
  await t.c.close();
}
// F6a C1: a segunda conta não entra no total dos dias legados.
{
  const t = await abrir();
  const k = { estado: 'completa', dias_previstos: 2, dias_verificados: 2, dias_pendentes: 0,
    verificados: ['2026-11-01', '2026-11-02'], conta_nao_identificada: ['2026-11-01', '2026-11-02'] };
  const periodo = { desde: '2026-11-01', ate: '2026-11-02' };
  const campanha = { id: 1, nome: 'Fictício C1', canal: 'social', inicio: periodo.desde,
    investimento: 200, investimento_por_origem: { digitado: 0, importado: 20000 }, cobertura_investimento: k };
  t.definirCampanhas({ periodo, campanhas: [campanha], total: { investimento: 200,
    investimento_por_origem: campanha.investimento_por_origem, cobertura_investimento: k } });
  try {
    await entrar(t.pg); await aba(t.pg, 'Campanhas');
    const aviso = await t.pg.locator('.conta-nao-identificada').allTextContents();
    assert.equal(aviso.length, 1, 'C1: mostra o aviso de conta legada');
    assert.match(aviso[0], /conta_nao_identificada.*Fictício C1.*01\/11\/2026, 02\/11\/2026.*gasto da segunda conta.*fora do total/i);
    const bloco = t.pg.locator('.prova-investimento');
    const verProva = t.pg.getByRole('button', { name: 'Origem, datas conferidas e total', exact: true }).first();
    await verProva.click();
    assert.ok(await bloco.evaluate((el) => el.open), 'a linha da campanha abre o bloco de reconciliação');
    assert.match(await bloco.textContent(), /total do período soma as linhas por campanha e o investimento importado que aguarda vínculo.*Digitado: R\$\s0,00.*Importado: R\$\s200,00.*Dias conferidos: 01\/11\/2026, 02\/11\/2026/);
  } finally { await t.c.close(); }
}
// Uma pendência antiga já vinculada continua no total e tem campanha, data e valor no aviso.
{
  const t = await abrir();
  const periodo = { desde: '2026-08-01', ate: '2026-08-02' };
  const k = { estado: 'pendente_vinculo', valor_pendente_vinculo: 12.34, vinculos_pendentes: ['2026-08-01'],
    fora_janela_importacao: [{ dia: '2026-08-01', campanha: 1, centavos: 1234 }], tem_pendencias_na_janela: false };
  t.definirCampanhas({ periodo, campanhas: [{ id: 1, nome: 'Fictício antigo', canal: 'social', inicio: periodo.desde, investimento: 100 }],
    total: { investimento: 112.34, cobertura_investimento: k } });
  try {
    await entrar(t.pg); await aba(t.pg, 'Campanhas');
    const aviso = await t.pg.locator('.gasto-fora-janela').allTextContents();
    assert.equal(aviso.length, 1);
    assert.match(aviso[0], /Fora da janela de importação: R\$\s12,34.*total do período.*Fictício antigo.*01\/08\/2026.*R\$\s12,34/);
    assert.equal(await t.pg.locator('.gasto-vinculo').count(), 0);
  } finally { await t.c.close(); }
}
// F6a: as linhas agregadas aparecem com seus valores e a base da qualidade é explícita.
{
  const t = await abrir();
  const salvo = { fontes: REL.fontes, sem_utm: REL.sem_utm, metas_por_origem: REL.metas_por_origem };
  REL.fontes = Array.from({ length: 7 }, (_, i) => ({ fonte: `ficticia-${i}`, meio: 'social', sessoes: 10 - i, conversoes: 1 }));
  REL.sem_utm = { sessoes: 11, conversoes: 2 };
  REL.metas_por_origem = [{ nome: 'fictícia', fonte: 'ficticia-0', meio: 'social', sessoes: 1, vezes: 2, valor: 0.05 }];
  try {
    await entrar(t.pg);
    const outras = t.pg.getByRole('row').filter({ hasText: 'Outras origens' });
    const origens = (await outras.locator('td').allTextContents()).slice(0, 4);
    const metasPorOrigem = await t.pg.getByText('Metas por origem', { exact: true }).count();
    await aba(t.pg, 'Audiência');
    const semUtm = t.pg.getByRole('row').filter({ hasText: 'Sem UTM de campanha' });
    const utm = (await semUtm.locator('td').allTextContents()).slice(0, 4);
    await aba(t.pg, 'Saúde do site');
    const baseQualidade = await t.pg.getByRole('columnheader', { name: 'Visitas na combinação' }).count();
    assert.deepEqual({ origens, metasPorOrigem, utm, baseQualidade },
      { origens: ['Outras origens', '—', '9', '2'], metasPorOrigem: 1, utm: ['Sem UTM de campanha', '—', '11', '2'], baseQualidade: 1 });
  } finally {
    Object.assign(REL, salvo);
    await t.c.close();
  }
}
// F1 Correção 1 O1: período longo, com dados fictícios.
{
  const t = await abrir();
  const s = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10));
  const k = { estado: 'pendente', dias_previstos: 40, dias_verificados: 0, dias_pendentes: 40, pendentes: s };
  const campanha = { id: 1, nome: 'Fictício O1', canal: 'social', inicio: s[0], cobertura_investimento: k };
  t.definirCampanhas({ periodo: { desde: s[0], ate: s.at(-1) }, campanhas: [campanha], total: { cobertura_investimento: k } });
  await entrar(t.pg); await aba(t.pg, 'Campanhas');
  const aviso = await t.pg.locator('.gasto-incompleto').textContent();
  assert.equal(aviso.match(/\d{2}\/\d{2}\/2026/g).length, 31, 'O1: máximo de 31 datas');
  assert.match(aviso, /31\/10\/2026 e mais 9/);
  await t.c.close();
}
// F1 Correção 1 A2: conflito e pendência têm avisos próprios e dividem o teto de datas.
{
  const t = await abrir();
  const s = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10));
  const k = { estado: 'conflito', dias_previstos: 40, dias_verificados: 0, dias_pendentes: 40,
    conflitos: s.slice(0, 20), pendentes: s.slice(20) };
  const valores = { investimento: 2000, receita: 1000, retorno: 0.5, fechamentos: 30, cobertura_investimento: k };
  t.definirCampanhas({ periodo: { desde: s[0], ate: s.at(-1) },
    negocios: { configurado: true, recebido_em: '2026-11-10T18:00:00Z', completo: true },
    campanhas: [{ id: 1, nome: 'Fictício A2', canal: 'social', inicio: s[0], ...valores }], total: valores });
  await entrar(t.pg); await aba(t.pg, 'Campanhas');
  const sec = t.pg.locator('section.campanhas-roi');
  assert.match(await sec.locator('.camp-resumo .card', { hasText: 'Retorno (ROAS)' }).textContent(), /Conflito de investimento/);
  assert.doesNotMatch(await sec.textContent(), /0,50/);
  const conflito = await sec.locator('.gasto-conflito').textContent();
  const falta = await sec.locator('.gasto-incompleto').textContent();
  assert.match(conflito, /Fictício A2 \(01\/10\/2026.*20\/10\/2026\)/);
  assert.doesNotMatch(conflito, /21\/10\/2026/);
  assert.match(falta, /Fictício A2 \(21\/10\/2026.*31\/10\/2026 e mais 9\)/);
  assert.equal((conflito + falta).match(/\d{2}\/\d{2}\/2026/g).length, 31);
  await t.c.close();
}
// DEV-020 F2: gasto importado em disputa entra no total com aviso de valor e data.
{
  const t = await abrir();
  const s = '2026-11-10';
  const k = { estado: 'pendente_vinculo', dias_previstos: 1, dias_verificados: 0, dias_pendentes: 1,
    vinculos_pendentes: [s], valor_pendente_vinculo: 12.34 };
  const valores = { investimento: 100, receita: 150, retorno: 1.5, fechamentos: 30, cobertura_investimento: k };
  t.definirCampanhas({ periodo: { desde: s, ate: s },
    negocios: { configurado: true, recebido_em: s, completo: true },
    campanhas: [{ id: 1, nome: 'Fictício F2 R1', canal: 'social', inicio: s, ...valores }],
    total: { ...valores, investimento: 112.34 } });
  await entrar(t.pg); await aba(t.pg, 'Campanhas');
  const sec = t.pg.locator('section.campanhas-roi');
  assert.match(await sec.locator('.gasto-vinculo').textContent(), /R\$\s12,34.*10\/11\/2026.*entra no total.*ROAS.*suspenso/);
  assert.match(await sec.locator('.camp-resumo .card', { hasText: 'Investimento' }).textContent(), /R\$\s112,34/);
  assert.match(await sec.locator('.camp-resumo .card', { hasText: 'Retorno (ROAS)' }).textContent(), /Vínculo pendente/);
  assert.doesNotMatch(await sec.textContent(), /1,50/);
  await t.c.close();
}
// Aba Campanhas: campanha em conflito de identidade avisa e não mostra retorno

{
  const t = await abrir();
  t.definirCampanhas({ cobertura: { estado: 'completa', desde: '2026-01-01', metas: true }, contatos_configurados: true,
    campanhas: [{ id: 7, nome: 'BF A', canal: 'social', utm_campaign: 'black-friday', proxy: null, inicio: '2026-11-01', fim: null, visitas: 40, contatos: 4, contatos_pos_campanha: 0,
      investimento: 100, rateado: false, custo_por_contato: null, identidade: { estado: 'conflito', chave: 'black-friday', visitas_sem_destino: 12, campanhas: [3, 7] } }],
    total: { visitas: 40, contatos: 4, investimento: 100, custo_por_contato: null, campanhas_em_conflito: [7] } });
  await entrar(t.pg); await aba(t.pg, 'Campanhas'); await t.pg.waitForTimeout(250);
  assert.match(await t.pg.locator('section.campanhas-roi .identidade-conflito').textContent(),
    /Duas campanhas com a mesma utm_campaign .*: BF A\. 12 visitas com uma variante ficaram sem campanha, e o retorno delas fica suspenso até decidir em Configurações → Atribuição\./);
  await t.c.close();
}
// 20) RM-04: segmentos (filtros com nome) e a aba Comparar (dois períodos, cada um com o seu recorte)
{
  const t = await abrir(), { pg } = t;
  await entrar(pg);
  assert.ok(await pg.isHidden('#segmento') && await pg.isHidden('#segmento-salvar') && await pg.isHidden('#segmento-excluir'), 'sem filtro nem segmento: nada a mais no topo');
  await pg.selectOption('#f-fonte', 'instagram'); await pg.waitForTimeout(200);
  await pg.selectOption('#f-disp', 'celular'); await pg.waitForTimeout(200);
  await pg.click('#segmento-salvar');
  assert.equal(await pg.inputValue('#segmento-nome'), 'instagram · celular', 'nome sugerido');
  await pg.fill('#segmento-nome', '<b>Insta</b> no celular'); await pg.press('#segmento-nome', 'Enter');
  assert.equal(await pg.inputValue('#segmento'), '<b>Insta</b> no celular');
  assert.ok(await pg.isVisible('#segmento-excluir') && await pg.isHidden('#segmento-salvar') && await pg.isHidden('#segmento-form'));
  // tirar pelo próprio seletor e voltar com um clique, depois de recarregar a página
  await pg.selectOption('#segmento', ''); await pg.waitForTimeout(200);
  assert.ok(!t.ultimo().params.fonte && !t.ultimo().params.disp, 'a primeira opção tira os filtros');
  await pg.reload(); await pg.waitForSelector('#abas a[aria-current=page]'); await pg.waitForTimeout(200);
  await pg.selectOption('#segmento', { index: 1 }); await pg.waitForTimeout(200);
  assert.deepEqual([t.ultimo().params.fonte, t.ultimo().params.disp], ['instagram', 'celular']);
  // nome repetido (sem diferenciar maiúsculas) é recusado e o formulário continua aberto
  await pg.selectOption('#f-disp', ''); await pg.waitForTimeout(200);
  await pg.click('#segmento-salvar'); await pg.fill('#segmento-nome', '<B>INSTA</B> no celular'); await pg.press('#segmento-nome', 'Enter');
  assert.match(await pg.$eval('#segmento-nome', (x) => x.validationMessage), /Já existe um segmento/);
  await pg.press('#segmento-nome', 'Escape');
  assert.ok(await pg.isHidden('#segmento-form') && await pg.isVisible('#segmento-salvar'));
  // cada site tem os seus
  await pg.selectOption('#projeto', 'outro'); await pg.waitForTimeout(200);
  assert.ok(await pg.isHidden('#segmento'), 'segmento de um site não aparece no outro');
  await pg.selectOption('#projeto', 'meu-site'); await pg.waitForTimeout(200);
  assert.ok(await pg.isVisible('#segmento'));

  // Comparar: nada é pedido até clicar; cada lado manda o seu período e os seus filtros
  const comparados = [];
  await pg.route(API + '**', (r) => {
    const q = Object.fromEntries(new URL(r.request().url()).searchParams);
    if (r.request().method() !== 'GET' || !q.desde || q.campanhas) return r.fallback();
    comparados.push(q);
    const corpo = q.fonte ? { resumo: { sessoes: 90, visitantes: 80, visualizacoes: 200, conversoes: 9, sairam_na_primeira_pagina: 30, tempo_medio_sessao_s: 50 }, por_dia: [{ dia: '2026-10-05', sessoes: 90 }],
      goals: [{ nome: 'WhatsApp', sessoes: 9 }], fontes: [{ fonte: 'instagram', meio: 'social', sessoes: 90 }], erros: [], vitals: {}, config: {} }
      : { resumo: { sessoes: 100, visitantes: 90, visualizacoes: 300, conversoes: 5, sairam_na_primeira_pagina: 50, tempo_medio_sessao_s: 50 }, por_dia: [{ dia: '2026-09-01', sessoes: 100 }],
        goals: [{ nome: 'WhatsApp', sessoes: 5 }, { nome: 'Orçamento', sessoes: 1 }], fontes: [{ fonte: 'google', meio: 'busca', sessoes: 60 }, { fonte: 'instagram', meio: 'social', sessoes: 40 }], erros: [], vitals: {}, config: {} };
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(corpo) });
  });
  await aba(pg, 'Comparar');
  assert.equal(comparados.length, 0, 'abrir a aba não pede nada');
  const lado = (i) => pg.locator('.comp-form fieldset').nth(i);
  const [ad, aa, bd, ba] = await pg.$$eval('.comp-form input[type=date]', (xs) => xs.map((x) => x.value));
  assert.equal((Date.parse(aa) - Date.parse(ad)) / 864e5, 29, 'A começa com os 30 dias do topo, encerrados ontem');
  assert.equal(Date.parse(ad) - Date.parse(ba), 864e5, 'B termina na véspera de A');
  assert.equal(Date.parse(aa) - Date.parse(ad), Date.parse(ba) - Date.parse(bd));
  await lado(0).locator('[name=desde]').fill('2026-10-01'); await lado(0).locator('[name=ate]').fill('2026-10-10');
  await lado(0).locator('select').selectOption({ label: '<b>Insta</b> no celular' });
  await pg.click('.comp-form button:text-is("B = um ano antes (mesmos dias da semana)")');
  assert.deepEqual(await lado(1).locator('input').evaluateAll((xs) => xs.map((x) => x.value)), ['2025-10-02', '2025-10-11']);
  await lado(1).locator('[name=desde]').fill('2026-09-01'); await lado(1).locator('[name=ate]').fill('2026-09-20');
  await lado(1).locator('select').selectOption('');
  await pg.click('.comp-form button:text-is("Comparar")'); await pg.waitForSelector('.comp-lado');
  assert.equal(comparados.length, 2);
  const [qa, qb] = comparados[0].fonte ? comparados : [...comparados].reverse();
  assert.deepEqual([qa.fonte, qa.disp, qa.mapa, qb.fonte, qb.disp], ['instagram', 'celular', '0', undefined, undefined]);
  assert.equal(Date.parse(qa.ate) - Date.parse(qa.desde), 10 * 864e5); assert.equal(Date.parse(qb.ate) - Date.parse(qb.desde), 20 * 864e5);
  const textoLado = await pg.$$eval('.comp-lado', (xs) => xs.map((x) => x.textContent));
  assert.match(textoLado[0], /^A · 01\/10\/2026 a 10\/10\/202610 dias · Filtros: instagram · celular◐ sem visitas antes de 05\/10\/2026 \(4 dias/);
  assert.match(textoLado[1], /^B · 01\/09\/2026 a 20\/09\/202620 dias · Filtros: todo o site$/);
  const linha = async (titulo, nome) => (await pg.locator('.comp-saida section', { has: pg.locator('h2', { hasText: titulo }) }).locator('tbody tr', { hasText: nome }).first().locator('td').allTextContents()).slice(1);
  // 90 em 10 dias contra 100 em 20: 9 contra 5 por dia
  assert.deepEqual(await linha('Lado a lado', 'Visitas'), ['90', '100', '▲ 80%']);
  assert.deepEqual(await linha('Lado a lado', 'Taxa de conversão'), ['10%', '5%', '▲ 5 p.p.']);
  assert.deepEqual(await linha('Lado a lado', 'LCP'), ['—', '—', '—'], 'sem dado não vira zero');
  assert.equal(await pg.locator('.comp-saida tr', { hasText: 'Saíram na 1ª página' }).locator('span').getAttribute('class'), 'bom', 'sair menos é bom');
  assert.deepEqual(await linha('Metas nos dois', 'Orçamento'), ['0% (0 de 90)', '1% (1 de 100)', '▼ 1 p.p.']);
  assert.deepEqual(await linha('Fontes nos dois', 'google'), ['busca', '0', '60', '▼ 100%']);
  assert.match(await pg.locator('.comp-saida section').first().textContent(), /média por dia/);
  const [arq] = await Promise.all([pg.waitForEvent('download'), pg.locator('.comp-saida button:text-is("Exportar CSV")').first().click()]);
  assert.match(readFileSync(await arq.path(), 'utf8').split('\r\n')[0], /^\uFEFF"?Meu site · A: 01\/10\/2026 a 10\/10\/2026 \(10 dias; instagram · celular; sem visitas.* · B: 01\/09\/2026 a 20\/09\/2026 \(20 dias; todo o site\) · gerado em/);
  // trocar de aba e voltar não pede de novo; Atualizar refaz a comparação com as mesmas escolhas
  await aba(pg, 'Páginas'); await aba(pg, 'Comparar');
  assert.equal(comparados.length, 2); assert.equal(await pg.locator('.comp-lado').count(), 2);
  await pg.click('#atualizar'); await pg.waitForTimeout(500);
  assert.equal(comparados.length, 4); assert.match(await pg.locator('.comp-lado').first().textContent(), /01\/10\/2026/);
  // datas trocadas e mais de 400 dias: avisa, some com o resultado antigo e não pede
  await lado(0).locator('[name=ate]').fill('2026-09-01'); await pg.click('.comp-form button:text-is("Comparar")');
  assert.match(await pg.textContent('.comp-saida'), /^Período A: escolha as duas datas/);
  await lado(0).locator('[name=desde]').fill('2025-01-01'); await pg.click('.comp-form button:text-is("Comparar")');
  assert.match(await pg.textContent('.comp-saida'), /no máximo 400 dias/); assert.equal(comparados.length, 4);
  // excluir o segmento usado num lado: o lado volta aos filtros do topo, que continuam ligados
  await pg.selectOption('#segmento', { index: 1 }); await pg.waitForTimeout(400);
  await pg.click('#segmento-excluir');
  assert.ok(await pg.isHidden('#segmento') && await pg.isVisible('#segmento-salvar'));
  assert.equal(await pg.inputValue('#f-fonte'), 'instagram');
  assert.equal(await lado(0).locator('select').inputValue(), '*');
  // no celular nada passa da largura da tela
  await pg.setViewportSize({ width: 320, height: 700 });
  await lado(0).locator('[name=desde]').fill('2026-08-25'); await pg.click('.comp-form button:text-is("Comparar")'); await pg.waitForSelector('.comp-lado');
  // opção comprida: a largura não pode depender da fonte do sistema (no Linux as letras são mais largas)
  await pg.$$eval('.comp-form select', (xs) => xs.forEach((x) => { x.selectedOptions[0].textContent = 'Filtros do topo (/produtos/camiseta-basica-com-nome-comprido · instagram)'; }));
  assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '320 px sem rolagem lateral');
  await pg.setViewportSize({ width: 390, height: 844 });
  assert.ok(await pg.$$eval('.comp-saida .tabela', (xs) => xs.every((x) => x.scrollWidth <= x.clientWidth)), 'a coluna da diferença aparece inteira no celular');
  await t.c.close();

  // demonstração: exemplo pronto, sem escolhas (é fixo), sem segmentos
  const d = await navegador.newPage({ locale: 'pt-BR' });
  await d.goto(PAINEL + '?demo#comparar'); await d.waitForSelector('.comp-lado');
  assert.ok(await d.isDisabled('.comp-form button >> nth=0') && await d.isHidden('#segmento-salvar'));
  assert.match(await d.textContent('.comp-saida'), /Taxa de conversão.*p\.p\./s);
  await d.close();
}
// 21) RM-05: comparar sites: um pedido de campanhas e um de visitas por site, moedas separadas, motivo no lugar do número,
//     critérios de contato diferentes avisados, e a moeda do site aberto não muda
{
  const t = await abrir(), { pg } = t, pedidos = [];
  const pronto = { estado: 'completa', metas: true, desde: '2026-01-01' };
  const base = (extra) => ({ periodo: { desde: '2026-11-01', ate: '2026-11-30' }, moeda: 'BRL', contatos_configurados: true, contatos_metas: ['WhatsApp'], cobertura: pronto, campanhas: [{ id: 1, nome: 'A', contatos: 40, investimento: 800, cobertura_investimento: { estado: 'completa' } }],
    total: { visitas: 100, contatos: 40, investimento: 800, custo_por_contato: 20, cobertura_investimento: { estado: 'completa' } }, total_sem_campanha: { visitas: 50, contatos: 10 }, ...extra });
  const SITES = { 'meu-site': base({}), outro: base({ moeda: 'USD', contatos_metas: ['<b>Form</b>'], total: { contatos: 5, investimento: 70, custo_por_contato: null, cobertura_investimento: { estado: 'parcial', dias_verificados: 7, dias_previstos: 30 } } }), quebrado: null };
  await pg.route(API + '**', (r) => {
    const q = Object.fromEntries(new URL(r.request().url()).searchParams);
    const json = (b, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (r.request().method() !== 'GET') return r.fallback();
    if (!q.projeto) return json(Object.keys(SITES).map((id) => ({ id, nome: 'Site ' + id, sessoes: 1 })));
    if (q.campanhas) { pedidos.push(q); return SITES[q.projeto] ? json(SITES[q.projeto]) : json({ erro: 'falha ao consultar campanhas' }, 500); }
    if (q.desde) { pedidos.push(q); return json({ resumo: { sessoes: q.projeto === 'outro' ? 20 : 1000 } }); }
    return r.fallback();
  });
  await entrar(pg); await aba(pg, 'Comparar');
  pedidos.length = 0;
  await pg.click('button:text-is("Comparar os 3 sites")'); await pg.waitForSelector('.moedas');
  assert.deepEqual(pedidos.filter((q) => q.campanhas).map((q) => q.projeto).sort(), ['outro', 'quebrado'], 'o site aberto já estava consultado');
  const visitas = pedidos.filter((q) => !q.campanhas);
  assert.equal(visitas.length, 2); assert.ok(visitas.every((q) => Date.parse(q.ate) - Date.parse(q.desde) === 30 * 864e5 && q.mapa === '0'), 'visitas nos mesmos dias do gasto');
  const sec = (nome) => pg.locator('section', { has: pg.locator('h2', { hasText: nome }) });
  const cel = async (nome) => (await sec(nome).locator('tbody td').allTextContents()).map((x) => x.replace(/\s+/g, ' ').trim());
  assert.deepEqual(await cel('Sites em BRL'), ['Site meu-site', '1.000', '50', '5% (50 de 1.000)', 'R$ 800,00', 'R$ 20,00', 'WhatsApp']);
  assert.deepEqual(await cel('Sites em USD'), ['Site outro', '20', '15', '~75% (15 de 20)', 'US$ 70,00 gasto conferido em 7 de 30 dias', '— gasto conferido em 7 de 30 dias', '<b>Form</b>']);
  assert.match(await pg.textContent('.criterios'), /metas diferentes como contato/);
  assert.match(await pg.locator('.comp-saida [role=alert]').textContent(), /Não consegui consultar: Site quebrado \(falha ao consultar campanhas\)/);
  assert.equal(await pg.evaluate(() => MOEDA), 'BRL', 'a moeda do outro site não vaza para o site aberto');
  const [arq] = await Promise.all([pg.waitForEvent('download'), sec('Sites em USD').getByText('Exportar CSV').click()]);
  assert.match(readFileSync(await arq.path(), 'utf8'), /^\uFEFFSites · 01\/11\/2026 a 30\/11\/2026 · moeda USD · gerado em/);
  await pg.setViewportSize({ width: 320, height: 700 });
  assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '320 px sem rolagem lateral da página');
  await pg.click('button.link:text-is("Site outro")'); await pg.waitForTimeout(300);
  assert.equal(await pg.inputValue('#projeto'), 'outro', 'o nome abre o site');
  await t.c.close();
  // chave de um site só: não há o que comparar
  const um = await abrir();
  await um.pg.route(API + '**', (r) => new URL(r.request().url()).searchParams.get('projeto') ? r.fallback() : r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '[{"id":"meu-site","nome":"Meu site","sessoes":9}]' }));
  await entrar(um.pg); await aba(um.pg, 'Comparar');
  assert.ok(!(await titulos(um.pg)).includes('Comparar sites'));
  await um.c.close();
}
// 22) VAL-02: tema escuro, 320 px, nomes compridos, teclado e papel (demonstração)
{
  const c = await navegador.newContext({ viewport: { width: 320, height: 700 }, colorScheme: 'dark' }), pg = await c.newPage();
  await pg.goto(PAINEL + '?demo&idioma=pt#essencial'); await pg.waitForSelector('.acao-recomendada a');
  const cor = (s, p = 'color') => pg.locator(s).first().evaluate((e, p) => getComputedStyle(e)[p], p);
  assert.equal(await cor('.acao-recomendada a'), 'rgb(111, 151, 238)', 'link da ação recomendada legível no escuro (era o azul padrão do navegador)');
  // Tab: nada com foco fica atrás da barra de baixo
  for (let i = 0; i < 45; i++) {
    await pg.keyboard.press('Tab');
    const coberto = await pg.evaluate(() => { const e = document.activeElement, q = e.getBoundingClientRect(), barra = document.getElementById('abas').getBoundingClientRect(); return e !== document.body && !e.closest('#abas') && q.height < 200 && q.bottom > barra.top + 1 ? e.outerHTML.slice(0, 120) : ''; });
    assert.equal(coberto, '', 'foco visível acima da barra do celular');
  }
  // Shift+Tab no computador: nem atrás do topo fixo
  await pg.setViewportSize({ width: 1024, height: 700 }); await pg.waitForTimeout(100);
  await pg.evaluate(() => { const x = [...document.querySelectorAll('main a, main button')].filter((e) => e.offsetParent); x.at(-1).focus(); });
  for (let i = 0; i < 25; i++) {
    await pg.keyboard.press('Shift+Tab');
    assert.equal(await pg.evaluate(() => { const e = document.activeElement; return e.closest('main') && e.getBoundingClientRect().top < document.querySelector('header').getBoundingClientRect().bottom - 1 ? e.outerHTML.slice(0, 120) : ''; }), '', 'foco visível abaixo do topo fixo');
  }
  await pg.setViewportSize({ width: 320, height: 700 }); await pg.waitForTimeout(100);
  await pg.addStyleTag({ content: '*{letter-spacing:.06em!important}' });   // letra larga, como a do Linux
  await pg.evaluate(() => { REL.fontes.forEach((f) => { f.fonte += ' com um nome bem comprido de campanha de fim de ano'; }); return carregar(); });
  for (const a of ['campanhas', 'origem', 'comparar']) {
    await pg.evaluate((x) => { location.hash = x; }, a); await pg.waitForTimeout(250);
    assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `320 px, ${a}: sem rolagem lateral`);
  }
  await pg.click('#menu summary'); await pg.click('button:text-is("Configurações")'); await pg.waitForSelector('#configuracoes [name=planilha_negocios]', { state: 'attached' });
  await pg.evaluate(() => document.querySelectorAll('#configuracoes details').forEach((d) => { d.open = true; }));
  assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '320 px, configurações: sem rolagem lateral');
  assert.deepEqual(await pg.$$eval('#configuracoes select', (xs) => xs.filter((x) => !x.labels.length && !x.getAttribute('aria-label')).map((x) => x.outerHTML.slice(0, 80))), [], 'toda lista tem nome para o leitor de tela');
  // no papel, texto escuro e barras pintadas mesmo com o computador no tema escuro
  await pg.emulateMedia({ media: 'print', colorScheme: 'dark' });
  assert.equal(await cor('body'), 'rgb(28, 28, 26)', 'papel usa as cores claras');
  await pg.emulateMedia({ media: 'screen', colorScheme: 'dark' }); assert.equal(await cor('body'), 'rgb(236, 236, 232)');
  await c.close();
}
// 23) ED-07: tela inicial, ordem e telas fora do menu, por site; "Telas" é a saída para todas
{
  const t = await abrir(), { pg } = t; await entrar(pg);
  const menu = () => pg.$$eval('#abas a', (xs) => xs.filter((x) => x.offsetParent).map((x) => x.textContent));
  const marcar = (rotulo) => pg.locator('#telas').getByLabel(rotulo, { exact: true });
  const padrao = await menu(); assert.equal(padrao.length, 9);
  await pg.click('button:text-is("Telas")');
  assert.equal(await pg.locator('#telas li').count(), 9);
  assert.ok(await marcar('No menu: Visão geral').isDisabled(), 'a inicial não sai do menu');
  await marcar('No menu: Mapa de calor').uncheck(); await marcar('No menu: Saúde do site').uncheck();
  await marcar('Abre primeiro: Campanhas').check();
  assert.equal(await pg.evaluate(() => location.hash), '#essencial', 'a tela aberta não troca por baixo');
  await marcar('Subir Comparar').click(); await marcar('Subir Campanhas').click();
  assert.equal(await pg.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Descer Campanhas', 'no topo, o foco vai para a outra seta');
  await pg.click('#telas button:text-is("Fechar")');
  assert.deepEqual(await menu(), ['Campanhas', 'Visão geral', 'Conversão', 'Audiência', 'Páginas', 'Comparar', 'Meu painel']);
  assert.equal(await pg.textContent('.todas-telas'), 'Telas (+2)');
  // tela escondida abre pela lista e aparece no menu enquanto está aberta
  await pg.click('.todas-telas'); await pg.click('#telas a:text-is("Mapa de calor")'); await pg.waitForTimeout(200);
  assert.ok(!(await pg.evaluate(() => document.getElementById('telas').open)) && (await titulos(pg)).includes('Mapa de calor'));
  assert.equal(await pg.getAttribute('#abas a:text-is("Mapa de calor")', 'aria-current'), 'page');
  await aba(pg, 'Conversão'); assert.ok(!(await menu()).includes('Mapa de calor'));
  // sem #tela no endereço abre a inicial escolhida; com #tela, o endereço manda. A chave fica só na aba: o recarregar a mantém
  await pg.goto('about:blank'); await pg.goto(PAINEL + '?idioma=pt'); if (await pg.isVisible('#entrar')) await entrar(pg); await pg.waitForTimeout(400);
  assert.equal(await pg.getAttribute('#abas a:text-is("Campanhas")', 'aria-current'), 'page', 'abre na inicial');
  // outro site: menu padrão, e volta ao trocar de novo
  await pg.selectOption('#projeto', 'outro'); await pg.waitForTimeout(400);
  assert.deepEqual(await menu(), padrao); assert.equal(await pg.getAttribute('#abas a:text-is("Visão geral")', 'aria-current'), 'page');
  await pg.selectOption('#projeto', 'meu-site'); await pg.waitForTimeout(400);
  assert.equal((await menu())[0], 'Campanhas');
  // celular: as 3 primeiras do menu ficam na barra; Telas fica dentro de Mais; nada passa da largura
  await pg.setViewportSize({ width: 320, height: 700 }); await pg.waitForTimeout(100);
  assert.deepEqual(await menu(), ['Campanhas', 'Visão geral', 'Conversão'], '"Início" só quando a Visão geral é a inicial');
  assert.ok(!(await pg.isVisible('.todas-telas')));
  await pg.click('.mais-abas'); await pg.click('.todas-telas');
  assert.ok(await pg.evaluate(() => { const d = document.getElementById('telas'); return d.open && d.scrollWidth <= d.clientWidth && !document.getElementById('abas').classList.contains('aberto'); }), 'cabe em 320 px');
  await pg.click('#telas button:text-is("Voltar ao padrão")'); await pg.click('#telas button:text-is("Fechar")');
  await pg.setViewportSize({ width: 1000, height: 700 }); await pg.waitForTimeout(100);
  assert.deepEqual(await menu(), padrao); assert.equal(await pg.textContent('.todas-telas'), 'Telas');
  assert.ok(await pg.evaluate(() => { const q = document.querySelector('.todas-telas').getBoundingClientRect(); return q.right <= innerWidth && q.left > 0; }), 'à vista mesmo com o menu mais largo que a tela');
  // no Meu painel a busca lista a saída
  await pg.setViewportSize({ width: 1366, height: 800 }); await aba(pg, 'Meu painel'); await pg.waitForTimeout(200);
  assert.ok(await pg.isVisible('.todas-telas'));
  await t.c.close();
}
await navegador.close();
console.log('ok — painel confere');
