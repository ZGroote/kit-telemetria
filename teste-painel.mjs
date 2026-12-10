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
const demo = await navegador.newPage();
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

async function abrir({ chave = 'k1', erro401 = false, url = PAINEL } = {}) {
  const c = await navegador.newContext({ acceptDownloads: true });
  const pedidos = [];
  let config = { origens: ['https://exemplo.com.br'], guardar_dias: 400, config: { tempo: true, cliques: true, erros: true, velocidade: true, metas: true, visitante_dia: true, identificar: 'off' } };
  let atrib = { atribuicao: {}, guardar_atribuicao_dias: null, campanhas: [], investimentos: [] };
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
  await c.route(API + '**', async (r) => {
    const q = r.request(), u = new URL(q.url()), corpo = q.postData() ? JSON.parse(q.postData()) : null;
    pedidos.push({ metodo: q.method(), params: Object.fromEntries(u.searchParams), chave: q.headers()['x-chave'], corpo });
    const json = (b, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b), headers: { 'access-control-allow-origin': '*' } });
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'x-chave, content-type', 'access-control-allow-methods': 'GET, POST' } });
    if (erro401 || q.headers()['x-chave'] !== chave) return json({ erro: 'chave inválida' }, 401);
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
      const base = typeof campanhasRoi === 'function' ? campanhasRoi(periodo) : campanhasRoi;
      return json({ periodo, ...base });
    }
    if (u.searchParams.get('atribuicao')) {
      const proj = u.searchParams.get('projeto');
      if (!proj) return json({ erro: 'falta projeto' }, 400);
      const campComContatos = (cp) => {
        const conf = Array.isArray(atrib.atribuicao?.conversoes) && atrib.atribuicao.conversoes.length > 0;
        return { ...cp, contatos: conf ? (cp._contatos ?? 5) : null };
      };
      if (q.method() === 'GET') {
        return json({ atribuicao: atrib.atribuicao, guardar_atribuicao_dias: atrib.guardar_atribuicao_dias, campanhas: atrib.campanhas.map(campComContatos), investimentos: atrib.investimentos });
      }
      if (q.method() !== 'POST' || !corpo || typeof corpo !== 'object') return json({ erro: 'pedido inválido' }, 400);
      const chaves = ['atribuicao', 'guardar_atribuicao_dias', 'campanha', 'investimento'].filter((k) => corpo[k] !== undefined);
      if (chaves.length !== 1) return json({ erro: 'envie apenas um de: atribuicao, guardar_atribuicao_dias, campanha, investimento' }, 400);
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
        atrib.atribuicao = {
          conversoes: a.conversoes.map((x) => textoSim(String(x).trim(), 80)).filter(Boolean),
          receita: { tipo: a.receita.tipo, unidade: a.receita.unidade, base: textoSim(a.receita.base.trim(), 200) },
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
    if (!u.searchParams.get('projeto')) return json([{ id: 'meu-site', nome: 'Meu site', sessoes: 8840 }, { id: 'outro', nome: 'Outro', sessoes: 3 }]);
    return json(REL);
  });
  const pg = await c.newPage();
  await pg.goto(url);
  return { c, pg, pedidos, ultimo: () => pedidos.at(-1), definirCampanhas: (v) => { campanhasRoi = v; } };
}
const entrar = async (pg, servidor = 'abc123', chave = 'k1') => {
  await pg.fill('#servidor', servidor); await pg.fill('#chave', chave); await pg.click('#entrar button');
  await pg.waitForTimeout(400);
};

const aba = async (pg, nome) => { await pg.click(`#abas a:text-is("${nome}")`); await pg.waitForTimeout(100); };
const titulos = (pg) => pg.$$eval('main h2', (hs) => hs.map((x) => x.textContent));

// 1) entrada: chave errada volta para a entrada com aviso; certa mostra o relatório
{
  const t = await abrir();
  await entrar(t.pg, 'abc123', 'errada');
  assert.ok(await t.pg.isVisible('#entrar'));
  assert.match(await t.pg.textContent('#entrar-texto'), /Chave inválida/);
  await entrar(t.pg);
  assert.ok(await t.pg.isHidden('#entrar'));
  assert.equal(t.ultimo().chave, 'k1');
  assert.deepEqual(t.ultimo().params, { projeto: 'meu-site', dias: '30' });
  assert.ok((await t.pg.textContent('main')).includes(REL.resumo.sessoes.toLocaleString('pt-BR')), 'número de visitas na tela');
  await t.c.close();
}
// 2) texto vindo do site nunca vira HTML; CSV abre certo no Excel e não executa fórmula
{
  const t = await abrir();
  await entrar(t.pg);
  await aba(t.pg, 'Conteúdo');
  assert.equal(await t.pg.evaluate(() => window.__xss), undefined, 'caminho malicioso executou');
  assert.ok((await t.pg.textContent('main')).includes('<img src=x'), 'aparece como texto');
  await aba(t.pg, 'Origem e público');
  const [baixado] = await Promise.all([t.pg.waitForEvent('download'),
    t.pg.locator('section, div').filter({ has: t.pg.locator('h2', { hasText: /^Fontes$/ }) }).last().getByText('Exportar CSV').click()]);
  const csv = readFileSync(await baixado.path(), 'utf8');
  assert.equal(baixado.suggestedFilename(), 'fontes.csv');
  assert.equal(csv.charCodeAt(0), 0xfeff, 'BOM para o Excel reconhecer UTF-8');
  assert.ok(csv.includes('google;busca;'), 'separador ;');
  assert.ok(csv.includes(`"'=HYPERLINK(""http://golpe.invalid"")"`), 'fórmula neutralizada');
  await t.c.close();
}
// 3) filtros: clicar numa fonte filtra; período personalizado manda desde/ate
{
  const t = await abrir();
  await entrar(t.pg);
  await aba(t.pg, 'Origem e público');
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
  await t.pg.fill('textarea[name=origens]', 'https://exemplo.com.br\n\nhttps://www.exemplo.com.br ');
  await t.pg.fill('input[name=guardar_dias]', '90');
  await t.pg.click('text=Salvar'); await t.pg.waitForTimeout(300);
  const { metodo, corpo } = t.ultimo();
  assert.equal(metodo, 'POST');
  assert.deepEqual(corpo.origens, ['https://exemplo.com.br', 'https://www.exemplo.com.br']);
  assert.equal(corpo.guardar_dias, 90);
  assert.equal(corpo.config.cliques, false); assert.equal(corpo.config.tempo, true); assert.equal(corpo.config.identificar, 'id');
  assert.match(await t.pg.textContent('#configuracoes'), /Salvo/);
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
  await t.pg.click('text=Salvar'); await t.pg.waitForTimeout(300);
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
  await t.pg.fill('input[name=webhook]', 'https://hooks.exemplo/abc');
  await t.pg.click('text=Salvar'); await t.pg.waitForTimeout(300);
  assert.deepEqual(t.ultimo().corpo.alertas, { webhook: 'https://hooks.exemplo/abc', painel: '' }, 'aberto do computador (file://): sem link');
  await t.pg.click('text=Enviar teste'); await t.pg.waitForTimeout(300);
  assert.equal(t.ultimo().metodo, 'POST'); assert.equal(t.ultimo().params.alertas, 'teste');
  assert.match(await t.pg.textContent('#configuracoes'), /Teste enviado/);
  await t.pg.fill('input[name=webhook]', '');
  await t.pg.click('text=Salvar'); await t.pg.waitForTimeout(300);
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
  const linhasFontes = await t.pg.locator('section', { has: t.pg.locator('h2', { hasText: /^Principais fontes$/ }) }).locator('tbody tr').count();
  assert.ok(linhasFontes <= 5, 'só as 5 principais');
  await aba(t.pg, 'Conversão');
  h2 = await titulos(t.pg);
  assert.ok(h2.includes('Funil') && h2.includes('Formulário') && h2.includes('Metas'));
  assert.ok(t.pg.url().endsWith('#conversao'));
  assert.equal(await t.pg.getAttribute('#abas a:text-is("Conversão")', 'aria-current'), 'page');
  assert.ok((await t.pg.textContent('main')).includes('Modo:'), 'modo à vista em toda aba');
  await aba(t.pg, 'Qualidade');
  assert.ok((await titulos(t.pg)).includes('Velocidade (Web Vitals)'));
  await aba(t.pg, 'Mapa de calor');
  assert.ok((await titulos(t.pg)).includes('Mapa de calor'));
  assert.equal(t.pedidos.length, pedidos, 'trocar de aba não busca o relatório de novo');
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
  await t.c.close();
}
// 7) celular: a Essencial cabe sem rolagem infinita (números, 5 fontes e metas)
{
  const c = await navegador.newContext({ viewport: { width: 390, height: 844 } });
  const pg = await c.newPage();
  await pg.goto(PAINEL + '?demo'); await pg.waitForTimeout(300);
  const altura = await pg.evaluate(() => document.documentElement.scrollHeight);
  assert.ok(altura < 844 * 3.5, `Essencial no celular tem ${altura}px de altura`);
  assert.equal(await pg.evaluate(() => document.documentElement.scrollWidth), 390, 'sem rolagem para o lado');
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
  await aba(t.pg, 'Origem e público');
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
  await aba(t.pg, 'Origem e público');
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
  const t2 = await abrir(); await entrar(t2.pg); await aba(t2.pg, 'Origem e público');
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
//     mapa pelo telemetria.js de verdade (?mapa) e não conta visita (?telemetria=off)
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
  await entrar(t.pg); await aba(t.pg, 'Mapa de calor');
  await t.pg.selectOption('main select', { label: REL.alturas.map((a, i) => [a, i]).filter(([a]) => a.disp === 'computador').map(([a]) => `${a.caminho} · ${a.disp} (${a.cliques.toLocaleString('pt-BR')} cliques)`)[0] });
  await t.pg.waitForTimeout(800);
  const quadro = () => t.pg.frames().find((f) => f.url().startsWith('https://exemplo.com.br/'));
  assert.ok(quadro()?.url().includes('telemetria=off') && quadro().url().includes('mapa'));
  assert.equal(await quadro().evaluate(() => [innerHeight, document.getElementById('topo').offsetHeight].join()), '800,800', 'tela do tamanho de um computador');
  await t.pg.locator('.mapa-rolagem').evaluate((e) => { e.scrollTop = 150; });   // 150 px no painel = 300 px na página (escala 0,5)
  await t.pg.waitForTimeout(300);
  assert.equal(await quadro().evaluate(() => scrollY), 300, 'o fundo rola junto');
  assert.equal(coletas.length, 0, 'o mapa não conta visita');
  await t.c.close();
  REL.site = salvo;
}

// 12) atribuição e investimento (Contrato + EMENDA 1 itens 9, 10 e 11): dados em ?demo, configuração vazia
//     ("Atribuição não configurada", sem contatos), campanhas (criar/editar com canal e utm_campaign só leitura),
//     investimentos (chave UUID reaproveitada em falha, correção com motivo obrigatório e histórico riscado), sem innerHTML
{
  // ?demo traz dados equivalentes em gerarDemo()
  const cDemo = await navegador.newContext();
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
      receita: { tipo: 'comissao', unidade: 'contrato', base: '10% do contrato fechado' },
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
    'Sem esse prazo, a origem some junto com as medições e o ROI de ciclos longos fica incompleto.'), 'aviso com atribuição configurada e prazo desligado');
  assert.match(await sec.locator('.atrib-retencao').textContent(), /Guardar a origem das visitas por \(dias\)/);
  assert.match(await sec.locator('.atrib-retencao').textContent(), /página de transparência do site/);
  await sec.locator('input[name=guardar_atribuicao_dias]').fill('15');
  await sec.getByText('Salvar prazo').click(); await t.pg.waitForTimeout(200);
  assert.match(await sec.locator('.atrib-retencao').textContent(), /30 a 3650/, 'fora de 30..3650 mostra erro 400');
  await sec.locator('input[name=guardar_atribuicao_dias]').fill('730');
  await sec.getByText('Salvar prazo').click(); await t.pg.waitForTimeout(200);
  assert.deepEqual(t.ultimo().corpo, { guardar_atribuicao_dias: 730 });
  assert.equal(await sec.locator('.atrib-sem-prazo').count(), 0, 'aviso some depois de ligar o prazo');
  await sec.locator('input[name=guardar_atribuicao_dias]').fill('');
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
    investimento: { campanha: 1, inicio: '2026-06-10', fim: '2026-06-30', valor: 500, lancado_por: 'Equipe', chave: chave1 }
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
    investimento: { substitui: 1, campanha: 1, inicio: '2026-06-10', fim: '2026-06-30', valor: 750.5, lancado_por: 'Coordenação', motivo: 'Nota fiscal ajustada', chave: chaveCorr }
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
  const cDemo = await navegador.newContext();
  const pgDemo = await cDemo.newPage();
  await pgDemo.goto(PAINEL + '?demo#campanhas'); await pgDemo.waitForTimeout(200);
  const nomesAbas = await pgDemo.$$eval('#abas a', (as) => as.map((a) => a.textContent));
  assert.equal(nomesAbas[nomesAbas.indexOf('Conversão') + 1], 'Campanhas', 'Campanhas fica logo depois de Conversão');
  const secDemo = pgDemo.locator('section.campanhas-roi');
  assert.equal(await secDemo.locator('table:not(.sem-campanha) tbody tr').count(), 4, '4 campanhas no demo');
  assert.equal(await secDemo.locator('table.sem-campanha tbody tr').count(), 4, 'demo mostra o orgânico');
  assert.match(await secDemo.locator('table:not(.sem-campanha) tbody tr').nth(0).textContent(), /Black Friday Instagram.*encerrada.*proporcional/);
  assert.equal(await secDemo.locator('table:not(.sem-campanha) tbody tr').nth(2).locator('td').nth(4).textContent(), '—', 'contatos 0 -> custo por contato null = —');
  assert.equal(await secDemo.locator('table:not(.sem-campanha) tbody tr').nth(3).locator('td').nth(1).textContent(), brl.format(0), 'campanha sem investimento = R$ 0,00');
  assert.match(await secDemo.locator('table:not(.sem-campanha) tfoot tr.total').textContent(), /Total das campanhas cadastradas.*1\.900,00.*1\.365.*78.*24,36/);
  assert.match(await secDemo.textContent(), /parte do investimento que cai nos dias do período/);
  assert.ok(!(await secDemo.textContent()).includes('false'), 'aviso que não se aplica não vira o texto "false"');
  await cDemo.close();

  // API simulada: tabela, total, rateado, "—" para null, XSS e período selecionado
  const t = await abrir();
  t.definirCampanhas({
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
  assert.deepEqual(pedInicial.params, { projeto: 'meu-site', campanhas: '1', dias: '30' });

  const sec = t.pg.locator('section.campanhas-roi');
  assert.equal(await sec.locator('.aviso').count(), 0, 'cobertura completa e configurada: nenhum aviso de pendência');
  assert.ok((await sec.textContent()).includes(
    'Visitas pela data em que entraram no site') && (await sec.textContent()).includes('Os filtros de página, fonte e aparelho não valem nesta aba'), 'nota discreta sempre visível');
  assert.equal(await sec.locator('tbody tr').count(), 3);

  // Linha 1: nome, encerrada, canal + meio físico, investimento rateado com explicação, métricas
  const l0 = sec.locator('tbody tr').nth(0);
  assert.match(await l0.locator('td').nth(0).textContent(), /Outdoor av\. Brasil.*encerrada.*Offline · QR/);
  assert.match(await l0.locator('td').nth(1).textContent(), /1\.500,00.*proporcional/);
  assert.equal(await l0.locator('td').nth(1).locator('.rateado').getAttribute('title'), 'parte proporcional aos dias do período');
  assert.ok((await sec.textContent()).includes('parte do investimento que cai nos dias do período'));
  assert.deepEqual(await l0.locator('td').evaluateAll((tds) => tds.slice(2).map((x) => x.textContent)), ['120', '9', brl.format(166.67), '2']);

  // Linha 2: XSS nunca vira HTML; fim null não mostra encerrada; rateado false não marca rateado; null vira "—" e 0 continua "0"
  const l1 = sec.locator('tbody tr').nth(1);
  assert.equal(await t.pg.evaluate(() => window.__xss), undefined, 'XSS no nome da campanha não executou');
  assert.ok((await l1.locator('td').nth(0).textContent()).includes('<img src=x'), 'nome malicioso aparece como texto');
  assert.ok(!(await l1.locator('td').nth(0).textContent()).includes('encerrada'));
  assert.equal(await l1.locator('td').nth(1).textContent(), brl.format(300), 'sem marca de rateado');
  assert.deepEqual(await l1.locator('td').evaluateAll((tds) => tds.slice(2).map((x) => x.textContent)), ['80', '0', '—', '0']);

  // Linha 3 (fim futuro não é encerrada, investimento 0) e linha de Total no fim
  const l2 = sec.locator('tbody tr').nth(2);
  assert.ok(!(await l2.locator('td').nth(0).textContent()).includes('encerrada'));
  assert.deepEqual(await sec.locator('tfoot tr.total td').allTextContents(),
    ['Total das campanhas cadastradas', brl.format(1800), '240', '14', brl.format(128.57), '—']);

  // Período selecionado: trocar para 7 dias e para período personalizado busca campanhas=1 com o mesmo período
  await t.pg.selectOption('#dias', '7'); await t.pg.waitForTimeout(250);
  assert.deepEqual(t.pedidos.filter((p) => p.params.campanhas === '1').at(-1).params, { projeto: 'meu-site', campanhas: '1', dias: '7' });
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
  assert.deepEqual(await sec.locator('tbody tr').nth(0).locator('td').evaluateAll((tds) => tds.slice(1).map((x) => x.textContent)),
    [brl.format(1500), '—', '—', '—', '—']);
  assert.deepEqual(await sec.locator('tfoot tr.total td').allTextContents(), ['Total das campanhas cadastradas', brl.format(1500), '—', '—', '—', '—']);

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
  assert.deepEqual(await sec.locator('tbody tr').nth(0).locator('td').evaluateAll((tds) => tds.slice(2).map((x) => x.textContent)),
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
  const linhaSL = t.pg.locator('section.campanhas-roi table:not(.sem-campanha) tbody tr').nth(0);
  assert.equal(await linhaSL.locator('td').nth(1).textContent(), 'não lançado', 'investimento desconhecido não é R$ 0,00');
  assert.equal(await linhaSL.locator('td').nth(4).textContent(), '—');
  assert.match(await t.pg.locator('section.campanhas-roi').textContent(), /1 campanha está sem investimento lançado/);
  assert.deepEqual(await t.pg.locator('table.sem-campanha tfoot td').allTextContents(), ['Total sem campanha cadastrada', '8', '1']);
  // fora da aba Campanhas os filtros voltam
  await t.pg.click('#abas a[href="#essencial"]'); await t.pg.waitForTimeout(150);
  assert.equal(await t.pg.locator('#f-fonte').isDisabled(), false, 'filtros voltam nas outras abas');
  await t.c.close();
}

await navegador.close();
console.log('ok — painel confere');
