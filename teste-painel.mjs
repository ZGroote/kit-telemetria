// Teste do painel (painel/index.html) num navegador de verdade, com a função "relatorio" simulada.
// Uso: npm ci && npx playwright install chromium && node teste-painel.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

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
async function abrir({ chave = 'k1', erro401 = false, url = PAINEL } = {}) {
  const c = await navegador.newContext({ acceptDownloads: true });
  const pedidos = [];
  let config = { origens: ['https://exemplo.com.br'], guardar_dias: 400, config: { tempo: true, cliques: true, erros: true, velocidade: true, metas: true, visitante_dia: true, identificar: 'off' } };
  await c.route(API + '**', async (r) => {
    const q = r.request(), u = new URL(q.url()), corpo = q.postData() ? JSON.parse(q.postData()) : null;
    pedidos.push({ metodo: q.method(), params: Object.fromEntries(u.searchParams), chave: q.headers()['x-chave'], corpo });
    const json = (b, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b), headers: { 'access-control-allow-origin': '*' } });
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'x-chave, content-type', 'access-control-allow-methods': 'GET, POST' } });
    if (erro401 || q.headers()['x-chave'] !== chave) return json({ erro: 'chave inválida' }, 401);
    if (u.searchParams.get('alertas')) return json({ ok: true });
    if (q.method() === 'POST') { config = { ...config, ...corpo }; return json(config); }
    if (u.searchParams.get('config')) return json(config);
    if (!u.searchParams.get('projeto')) return json([{ id: 'meu-site', nome: 'Meu site', sessoes: 8840 }, { id: 'outro', nome: 'Outro', sessoes: 3 }]);
    return json(REL);
  });
  const pg = await c.newPage();
  await pg.goto(url);
  return { c, pg, pedidos, ultimo: () => pedidos.at(-1) };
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
  assert.ok(txt.includes('utm_source=whatsapp'), 'mostra como etiquetar');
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

await navegador.close();
console.log('ok — painel confere');
