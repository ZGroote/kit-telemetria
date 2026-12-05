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
async function abrir({ chave = 'k1', erro401 = false } = {}) {
  const c = await navegador.newContext({ acceptDownloads: true });
  const pedidos = [];
  let config = { origens: ['https://exemplo.com.br'], guardar_dias: 400, config: { tempo: true, cliques: true, erros: true, velocidade: true, metas: true, visitante_dia: true, identificar: 'off' } };
  await c.route(API + '**', async (r) => {
    const q = r.request(), u = new URL(q.url()), corpo = q.postData() ? JSON.parse(q.postData()) : null;
    pedidos.push({ metodo: q.method(), params: Object.fromEntries(u.searchParams), chave: q.headers()['x-chave'], corpo });
    const json = (b, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b), headers: { 'access-control-allow-origin': '*' } });
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'x-chave, content-type', 'access-control-allow-methods': 'GET, POST' } });
    if (erro401 || q.headers()['x-chave'] !== chave) return json({ erro: 'chave inválida' }, 401);
    if (q.method() === 'POST') { config = { ...config, ...corpo }; return json(config); }
    if (u.searchParams.get('config')) return json(config);
    if (!u.searchParams.get('projeto')) return json([{ id: 'meu-site', nome: 'Meu site', sessoes: 8840 }]);
    return json(REL);
  });
  const pg = await c.newPage();
  await pg.goto(PAINEL);
  return { c, pg, pedidos, ultimo: () => pedidos.at(-1) };
}
const entrar = async (pg, servidor = 'abc123', chave = 'k1') => {
  await pg.fill('#servidor', servidor); await pg.fill('#chave', chave); await pg.click('#entrar button');
  await pg.waitForTimeout(400);
};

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
  assert.equal(await t.pg.evaluate(() => window.__xss), undefined, 'caminho malicioso executou');
  assert.ok((await t.pg.textContent('main')).includes('<img src=x'), 'aparece como texto');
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
// 5) chave trocada no servidor: o painel volta para a entrada em vez de quebrar
{
  const t = await abrir({ erro401: true });
  await entrar(t.pg);
  assert.ok(await t.pg.isVisible('#entrar'));
  await t.c.close();
}

await navegador.close();
console.log('ok — painel confere');
