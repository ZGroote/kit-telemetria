// Teste da página de transparência (sdk/transparencia.js) num navegador de verdade, com a coleta simulada:
// o texto segue a configuração real (nunca promete o que está desligado nem esconde o que está ligado).
// Uso: npm ci && npx playwright install chromium && node teste-transparencia.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const JS = readFileSync(new URL('./sdk/transparencia.js', import.meta.url), 'utf8');
const COLETA = 'https://coleta.teste/functions/v1/coletar';
const TUDO = { tempo: true, cliques: true, erros: true, velocidade: true, metas: true, visitante_dia: true, identificar: 'off', guardar_dias: 400 };
const navegador = await chromium.launch();

async function abrir(config, { status = 200, contato = 'mailto:dpo@site.teste', guardado = {}, locale = 'pt-BR', lang = '', idioma = '' } = {}) {
  const c = await navegador.newContext({ locale });
  await c.addInitScript((g) => { for (const [k, v] of Object.entries(g)) localStorage.setItem(k, v); }, guardado);
  await c.route('https://site.teste/**', (r) => r.request().url().endsWith('/transparencia.js')
    ? r.fulfill({ contentType: 'text/javascript; charset=utf-8', body: JS })
    : r.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html${lang ? ` lang="${lang}"` : ''}><body><h1>Privacidade</h1>
<div id="telemetria-transparencia"></div>
<script src="/transparencia.js" data-projeto="teste" data-endpoint="${COLETA}" data-contato="${contato}"${idioma ? ` data-idioma="${idioma}"` : ''}></script></body></html>` }));
  await c.route(COLETA + '**', (r) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(config), headers: { 'access-control-allow-origin': '*' } }));
  const pg = await c.newPage();
  await pg.goto('https://site.teste/privacidade');
  await pg.waitForSelector('#telemetria-transparencia h2');
  const texto = () => pg.textContent('#telemetria-transparencia');
  return { c, pg, texto };
}

// 1. Tudo ligado, modo anônimo: lista tudo, retenção real, sem botão de reconhecimento.
{
  const { c, texto } = await abrir(TUDO);
  const t = await texto();
  for (const trecho of ['Onde as pessoas clicam', 'velocidade de carregamento', 'Erros do site', 'pedir um orçamento',
    'visitante do dia', '400 dias', 'Anônimo entre dias', 'Não guardamos seu endereço IP', 'dpo@site.teste',
    'Os eventos esperam uma configuração válida', 'os eventos pendentes ficam na aba']) assert.ok(t.includes(trecho), trecho);
  assert.ok(!t.includes('reconhecido.'), 'modo anônimo não fala em aceitar ser reconhecido');
  await c.close();
}
// 1b. RM-02: conversões ligadas: a página diz o que vai à Meta e ao Google (código, IP e navegador), que nada fica
//     guardado, e não promete mais que o script nunca lê o que se digita. Desligadas: nenhuma menção.
{
  const { c, texto } = await abrir({ ...TUDO, conversoes: true });
  const t = await texto();
  for (const trecho of ['Aviso aos anúncios', 'hash SHA-256', 'endereço IP e o navegador', 'não guardamos o e-mail, o telefone, nem o código', 'Não medir minhas visitas', 'fecharmos um negócio']) assert.ok(t.includes(trecho), trecho);
  assert.ok(!t.includes('Não lemos nada que você digita'), 'a frase antiga não vale com conversões ligadas');
  await c.close();
  const off = await abrir(TUDO);
  assert.ok(!(await off.texto()).includes('Meta (Facebook'), 'desligado: sem menção');
  await off.c.close();
}
// 2. Coletas desligadas somem do texto; retenção de 1 dia no singular.
{
  const { c, texto } = await abrir({ ...TUDO, cliques: false, metas: false, erros: false, visitante_dia: false, guardar_dias: 1 });
  const t = await texto();
  for (const fora of ['Onde as pessoas clicam', 'pedir um orçamento', 'Erros do site', 'visitante do dia', 'segredo sorteado']) assert.ok(!t.includes(fora), 'desligado aparece: ' + fora);
  assert.ok(t.includes('por 1 dia '), 'singular');
  assert.ok(!t.includes('qual divulgação'), 'retenção da atribuição desligada não aparece');
  assert.ok(t.includes('pode ligá-la ao seu contato'), 'o código da visita no WhatsApp aparece mesmo sem a retenção');
  await c.close();
}
// 2b. Retenção da atribuição ligada: o prazo próprio aparece (em português e em inglês); valor estranho não aparece.
{
  const { c, texto } = await abrir({ ...TUDO, guardar_atribuicao_dias: 730 });
  const t = await texto();
  assert.ok(t.includes('guardamos por 730 dias só de onde cada visita veio') && t.includes('sem nome, contato ou endereço IP') && t.includes('pode ligá-la ao seu contato'), 'prazo da atribuição e o código que vai no WhatsApp');
  await c.close();
  const en = await abrir({ ...TUDO, guardar_atribuicao_dias: 730 }, { locale: 'en-US' });
  const textoEn = await en.texto();
  assert.ok(textoEn.includes('we keep for 730 days only where each visit came from'));
  assert.ok(textoEn.includes('Events wait for valid settings') && textoEn.includes('pending events stay in the tab'));
  await en.c.close();
  const x = await abrir({ ...TUDO, guardar_atribuicao_dias: '<b>9</b>' });
  assert.ok(!(await x.texto()).includes('qual divulgação'), 'valor estranho ignorado');
  await x.c.close();
}
// 3. Reconhecimento ligado e aceito: o botão apaga o aceite e o código, como Telemetria.revogar().
{
  const { c, pg, texto } = await abrir({ ...TUDO, identificar: 'id' }, { guardado: { 'tel-consentimento': 'id', 'tel-id': 'pabc' } });
  assert.ok((await texto()).includes('Reconhecendo só quem aceitou'));
  await pg.click('text=Deixar de ser reconhecido');
  assert.deepEqual(await pg.evaluate(() => [localStorage.getItem('tel-consentimento'), localStorage.getItem('tel-id')]), [null, null]);
  assert.ok((await texto()).includes('você não aceitou ser reconhecido'));
  await c.close();
}
// 4. "Não medir minhas visitas" grava a mesma chave que ?telemetria=off; "Voltar a medir" apaga.
{
  const { c, pg } = await abrir(TUDO);
  await pg.click('text=Não medir minhas visitas');
  assert.equal(await pg.evaluate(() => localStorage.getItem('telemetria-off')), '1');
  await pg.click('text=Voltar a medir');
  assert.equal(await pg.evaluate(() => localStorage.getItem('telemetria-off')), null);
  await c.close();
}
// 5. Coleta fora do ar: só o que vale em qualquer configuração, sem inventar retenção nem modo.
{
  const { c, texto } = await abrir({}, { status: 500 });
  const t = await texto();
  assert.ok(t.includes('Não foi possível consultar'));
  assert.ok(!t.includes('dias') && !t.includes('Modo atual'));
  await c.close();
}
// 6. Valor estranho vindo do servidor vira texto, nunca HTML.
{
  const { c, pg } = await abrir({ ...TUDO, guardar_dias: '<img src=x onerror="window.__xss=1">', identificar: '<b>x</b>' });
  assert.equal(await pg.evaluate(() => window.__xss), undefined);
  assert.equal(await pg.locator('#telemetria-transparencia img, #telemetria-transparencia b').count(), 0);
  await c.close();
}
// 6b. Privacidade máxima: fala do que não mede (fuso, rede) e não oferece reconhecimento, mesmo com identificar no banco.
{
  const { c, texto } = await abrir({ ...TUDO, estrito: true, identificar: 'id' }, { guardado: { 'tel-consentimento': 'id' } });
  const t = await texto();
  for (const trecho of ['Privacidade máxima', 'Não medimos fuso horário nem qualidade da rede']) assert.ok(t.includes(trecho), trecho);
  assert.ok(!t.includes('Reconhecendo') && !t.includes('ser reconhecido'), 'modo estrito não fala em reconhecer');
  await c.close();
}
// 7. Idioma: navegador em inglês lê em inglês (com a mesma regra: desligado não aparece); data-idioma fixa;
//    navegador em outra língua segue o lang da página; sem nada que sirva, português.
{
  const { c, pg, texto } = await abrir({ ...TUDO, cliques: false, guardar_dias: 1 }, { locale: 'en-US' });
  const t = await texto();
  for (const trecho of ['How we measure visits', 'We do not store your IP address', 'kept for 1 day ', 'Anonymous across days']) assert.ok(t.includes(trecho), trecho);
  assert.ok(!t.includes('Where people click') && !t.includes('Como medimos'), 'inglês sem o que está desligado e sem português');
  assert.equal(await pg.getAttribute('#telemetria-transparencia', 'lang'), 'en');
  await pg.click('text=Do not measure my visits');
  assert.equal(await pg.evaluate(() => localStorage.getItem('telemetria-off')), '1');
  await c.close();
  for (const [opcoes, esperado] of [[{ locale: 'pt-BR', idioma: 'en' }, 'How we measure'], [{ locale: 'en-US', idioma: 'pt' }, 'Como medimos'],
    [{ locale: 'es-ES', lang: 'en' }, 'How we measure'], [{ locale: 'es-ES', lang: 'es' }, 'Como medimos']]) {
    const t2 = await abrir(TUDO, opcoes);
    assert.ok((await t2.texto()).includes(esperado), JSON.stringify(opcoes) + ' → ' + esperado);
    await t2.c.close();
  }
}
await navegador.close();
console.log('ok — transparência confere');
