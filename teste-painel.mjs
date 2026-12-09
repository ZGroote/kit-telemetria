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

await navegador.close();
console.log('ok — painel confere');
