// Teste do script (sdk/telemetria.js) num navegador de verdade, sem servidor: o site e a função
// "coletar" são simulados dentro do próprio navegador (Playwright).
// Roda em Chromium, Firefox e WebKit (o motor do Safari), e em celular Android e iPhone simulados.
// Uso: npm ci && npx playwright install chromium firefox webkit && node teste-sdk.mjs
//      (só alguns: NAVEGADORES=chromium,celular-iphone node teste-sdk.mjs)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { chromium, firefox, webkit, devices } from 'playwright';

const SDK = readFileSync(new URL('./sdk/telemetria.js', import.meta.url), 'utf8');
const COLETA = 'https://coleta.teste/functions/v1/coletar';
const CHAVE_CFG = 'tel-config:teste@' + COLETA;
const CHAVE_PENDENTE = 'tel-pendente:teste@' + COLETA;
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const TUDO = { tempo: true, cliques: true, erros: true, velocidade: true, metas: true, visitante_dia: true,
  identificar: 'off', estrito: false, conversoes: false };
const CABECALHOS_COLETA = { 'access-control-allow-origin': '*' };
const pagina = (corpo = '') => `<!doctype html><html><head><title>Teste</title>
<script src="/telemetria.js" data-projeto="teste" data-endpoint="${COLETA}"></script></head><body>${corpo}</body></html>`;

// O script não roda em navegador automatizado (navigator.webdriver); aqui o teste finge ser uma pessoa.
const PERFIS = {
  chromium: [chromium, {}], firefox: [firefox, {}], webkit: [webkit, {}],
  'celular-android': [chromium, devices['Pixel 7']], 'celular-iphone': [webkit, devices['iPhone 15']],
};
let navegador, perfil, nomePerfil;
const tempos = {};
// Abre um "site" em https://site.teste com o script e devolve os lotes que ele enviou.
async function abrir({ html = pagina(), url = 'https://site.teste/', config = TUDO, ua, ctx, atraso = 0,
  responderConfig, relogio = false } = {}) {
  const c = ctx ?? await navegador.newContext({ viewport: { width: 1000, height: 700 }, ...perfil, userAgent: ua ?? perfil.userAgent ?? CHROME });
  await c.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
  const lotes = [];
  await c.route('https://site.teste/**', (r) => r.request().url().endsWith('/telemetria.js')
    ? r.fulfill({ contentType: 'text/javascript; charset=utf-8', body: SDK })
    : r.fulfill({ contentType: 'text/html; charset=utf-8', body: typeof html === 'function' ? html(r.request().url()) : html }));
  await c.route(COLETA + '**', async (r) => {
    if (r.request().method() === 'GET') {
      if (responderConfig) return responderConfig(r);
      if (atraso) await new Promise((ok) => setTimeout(ok, atraso));
      const cfg = typeof config === 'function' ? config(r.request().url()) : config;
      if (cfg === null) return r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' } }).catch(() => {});
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify(cfg), headers: { 'access-control-allow-origin': '*' } }).catch(() => {});
    }
    if (r.request().method() === 'POST') lotes.push(JSON.parse(r.request().postDataBuffer().toString('utf8')));
    return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
  });
  const pg = await c.newPage();
  if (relogio) await pg.clock.install();
  await pg.goto(url);
  await pg.waitForTimeout(400);
  const eventos = () => lotes.flatMap((l) => l.eventos.map((e) => ({ ...e, pessoa: l.pessoa, sessao: l.sessao })));
  const fechar = async () => { await pg.evaluate(() => dispatchEvent(new Event('pagehide'))); await pg.waitForTimeout(200); };
  return { c, pg, lotes, eventos, fechar };
}

async function cenarios() {
// F4: só o GET pode sair enquanto a página não tem configuração válida, inclusive ao sair.
{
  const indevidos = {};
  for (const caso of ['atraso', 'HTTP 500', 'erro de rede', 'mais de 10 s']) {
    const resposta = Promise.withResolvers();
    let buscas = 0;
    const t = await abrir({ relogio: true, responderConfig: async (r) => {
      buscas++;
      if (caso === 'erro de rede') return r.abort('failed');
      if (caso === 'atraso' || caso === 'mais de 10 s') await resposta.promise;
      return r.fulfill({ status: caso === 'HTTP 500' ? 500 : 200,
        json: TUDO, headers: { 'access-control-allow-origin': '*' } }).catch(() => {});
    } });
    await t.pg.evaluate(() => Telemetria.goal('meta-ficticia'));
    if (caso === 'mais de 10 s') await t.pg.clock.fastForward(11_000);
    await t.fechar();
    indevidos[caso] = t.lotes.length;
    assert.equal(buscas, 1, caso + ': fez o GET de configuração');
    await t.pg.close();
    resposta.resolve();
    await t.c.close();
  }
  assert.deepEqual(indevidos, { atraso: 0, 'HTTP 500': 0, 'erro de rede': 0, 'mais de 10 s': 0 },
    'F4: POSTs indevidos para a coleta antes de haver configuração válida');
}
// 1) origem: utm e o NOME do identificador de clique; o valor do fbclid nunca sai do navegador
{
  const t = await abrir({ url: 'https://site.teste/?utm_source=ig&utm_campaign=x&fbclid=SEGREDO123' });
  await t.fechar();
  const v = t.eventos().find((e) => e.tipo === 'view');
  assert.deepEqual(v.dados.utm, { source: 'ig', campaign: 'x' });
  assert.equal(v.dados.clid, 'fbclid');
  assert.ok(!JSON.stringify(t.lotes).includes('SEGREDO123'), 'valor do fbclid vazou');
  await t.c.close();
}
// 2) troca de rota (React/Next): "tempo" da página anterior com o caminho dela; view nova sem origem
{
  const t = await abrir();
  await t.pg.evaluate(() => history.pushState({}, '', '/outra'));
  await t.fechar();
  const ev = t.eventos(), views = ev.filter((e) => e.tipo === 'view');
  assert.deepEqual(views.map((v) => v.caminho), ['/', '/outra']);
  assert.notEqual(views[0].pv, views[1].pv);
  assert.ok(ev.some((e) => e.tipo === 'tempo' && e.caminho === '/' && e.pv === views[0].pv));
  assert.equal(views[1].dados.utm, undefined);
  await t.c.close();
}
// 2b) auditoria S05: campanha nova na troca de rota abre outra visita com a origem nova; a mesma campanha ou nenhuma, não
{
  const t = await abrir({ url: 'https://site.teste/?utm_source=insta&utm_campaign=alfa' });
  await t.pg.evaluate(() => history.pushState({}, '', '/a?utm_source=insta&utm_campaign=alfa'));   // a mesma: segue a visita
  await t.pg.evaluate(() => history.pushState({}, '', '/a?utm_source=insta&utm_campaign=beta'));   // só a consulta mudou
  await t.pg.evaluate(() => history.pushState({}, '', '/b'));                                       // sem campanha: segue a beta
  await t.fechar();
  const views = t.eventos().filter((e) => e.tipo === 'view');
  assert.deepEqual(views.map((v) => [v.caminho, v.dados.utm?.campaign ?? null, v.dados.entrada ?? 0]),
    [['/', 'alfa', 1], ['/a', null, 0], ['/a', 'beta', 1], ['/b', null, 0]]);
  assert.equal(views[0].sessao, views[1].sessao); assert.notEqual(views[1].sessao, views[2].sessao); assert.equal(views[2].sessao, views[3].sessao);
  assert.ok(t.eventos().some((e) => e.tipo === 'tempo' && e.pv === views[1].pv && e.sessao === views[1].sessao), 'a página anterior fecha na visita dela');
  await t.c.close();
}
// 3b) RM-02: contato da meta. Desligado (padrão): nada do contato sai. Ligado: só os hashes, iguais aos do servidor
//     (conversoes.ts). revogar() para de mandar; consentir() volta. O texto do e-mail e do telefone nunca sai.
{
  const C = await import(new URL('./supabase/functions/_shared/conversoes.ts', import.meta.url));
  const contato = { email: ' Fu.La.No@GMail.com ', telefone: '(11) 98888-7777' };
  const t = await abrir();
  await t.pg.evaluate((c) => Telemetria.goal('lead', null, c), contato); await t.pg.waitForTimeout(300);
  assert.equal(t.eventos().find((e) => e.tipo === 'goal').dados.ids, undefined, 'desligado: sem hash');
  await t.c.close();
  const u = await abrir({ config: { ...TUDO, conversoes: true } });
  await u.pg.evaluate((c) => Telemetria.goal('lead', null, c), contato); await u.pg.waitForTimeout(300);
  assert.deepEqual(u.eventos().find((e) => e.tipo === 'goal').dados.ids, await C.hashes(contato.email, contato.telefone), 'o mesmo hash do servidor');
  const pares = [['a@b.co', '+1 415 555 2671'], ['x.y@googlemail.com', '0044 20 7946 0958'], ['sem-arroba', '123'], ['', '21 3333-4444'], ['Z@Site.com.br', 11987654321], ['Fu.La+x.y@gmail.com', '0 11 3333-4444'], ['a.b+c@loja.com', '+0 55 11 98888-7777']];
  await u.pg.evaluate((ps) => ps.forEach(([email, telefone], i) => Telemetria.goal('par' + i, null, { email, telefone })), pares); await u.pg.waitForTimeout(400);
  for (const [i, [email, tel]] of pares.entries()) {
    const h = await C.hashes(email, tel);
    assert.deepEqual(u.eventos().find((e) => e.dados.nome === 'par' + i).dados.ids, Object.keys(h).length ? h : undefined, `normalização igual: ${email} ${tel}`);
  }
  await u.pg.evaluate(() => { Telemetria.revogar(); Telemetria.goal('depois', null, { email: 'a@b.co' }); }); await u.pg.waitForTimeout(300);
  assert.equal(u.eventos().find((e) => e.dados.nome === 'depois').dados.ids, undefined, 'revogou: sem hash');
  await u.pg.evaluate(() => { Telemetria.consentir(); Telemetria.goal('voltou', null, { email: 'a@b.co' }); }); await u.pg.waitForTimeout(300);
  assert.ok(u.eventos().find((e) => e.dados.nome === 'voltou').dados.ids?.em, 'consentiu de novo');
  // página fechada antes de o hash ficar pronto: a meta sai mesmo assim (só a conversão se perde), na página certa
  await u.pg.evaluate(() => { Telemetria.goal('fechou', null, { email: 'a@b.co' }); dispatchEvent(new Event('pagehide')); }); await u.pg.waitForTimeout(300);
  const fechou = u.eventos().filter((e) => e.dados.nome === 'fechou');
  assert.deepEqual([fechou.length, fechou[0].dados.ids], [1, undefined]);
  await u.fechar();
  const tudo = JSON.stringify(u.lotes);
  for (const x of ['fu.la.no', 'fulano', 'gmail', '98888', '988887777', 'a@b.co']) assert.ok(!tudo.toLowerCase().includes(x), `o texto não sai: ${x}`);
  await u.c.close();
}
// 3) meta sai na hora (sem esperar os 5 s)
{
  const t = await abrir();
  await t.pg.evaluate(() => Telemetria.goal('compra', { valor: 10 }));
  await t.pg.waitForTimeout(200);
  const { eid, ...meta } = t.eventos().find((e) => e.tipo === 'goal').dados;
  assert.deepEqual(meta, { nome: 'compra', props: { valor: 10 } });
  assert.match(eid, /^[a-z0-9]{12,24}$/, 'código da meta: o reenvio dela conta uma vez (auditoria D01)');
  await t.pg.evaluate(() => Telemetria.etapa('pagou', 2)); await t.fechar();
  const et = t.eventos().find((e) => e.tipo === 'etapa').dados;
  assert.ok(et.nome === 'pagou' && et.ordem === 2 && Number.isInteger(et.seg) && et.seg >= 0, 'etapa com segundos desde o início da visita');
  await t.c.close();
}
// 4) cliques e "ninguém clicou": área mascarada fora; só entra no inventário botão que apareceu na tela
{
  const t = await abrir({ html: pagina(`<button>Topo</button><div data-telemetry-mask><button>Secreto</button></div>
    <button style="margin-top:3000px">Rodapé</button>`) });
  await t.pg.click('text=Topo'); await t.pg.click('text=Secreto');
  await t.fechar();
  const cliques = t.eventos().filter((e) => e.tipo === 'clique').map((e) => e.dados.alvo);
  const inv = () => t.eventos().filter((e) => e.tipo === 'inventario').flatMap((e) => e.dados.alvos);
  assert.deepEqual(cliques, ['Topo']);
  assert.ok(inv().includes('Topo') && !inv().includes('Rodapé') && !inv().includes('Secreto'), 'rodapé não visto não entra');
  await t.pg.evaluate(() => scrollTo(0, 3000)); await t.pg.waitForTimeout(300);
  await t.fechar();
  assert.ok(inv().includes('Rodapé'), 'depois de rolar até ele, entra');
  assert.equal(inv().filter((x) => x === 'Topo').length, 1, 'sem repetir');
  await t.c.close();
}
// 5) configurações: o que está desligado nem sai do navegador
{
  const t = await abrir({ config: { ...TUDO, cliques: false, metas: false, velocidade: false }, html: pagina('<button>B</button>') });
  await t.pg.click('text=B'); await t.pg.evaluate(() => Telemetria.goal('x'));
  await t.fechar();
  const tipos = new Set(t.eventos().map((e) => e.tipo));
  assert.ok(!tipos.has('clique') && !tipos.has('goal') && !tipos.has('inventario'));
  const tempo = t.eventos().find((e) => e.tipo === 'tempo').dados;
  assert.ok('ativo_s' in tempo && !('lcp' in tempo) && !('cls' in tempo));
  await t.c.close();
}
// 5b) privacidade máxima: fuso e rede nem saem do navegador; do idioma, só a língua
{
  const t = await abrir({ config: { ...TUDO, estrito: true } });
  await t.fechar();
  const v = t.eventos().find((e) => e.tipo === 'view').dados;
  assert.ok(!('fuso' in v) && !('rede' in v), 'fuso ou rede saíram no modo estrito');
  assert.match(v.idioma, /^[a-z]{2}$/i);
  await t.c.close();
}
// 5c) configuração lenta em modo estrito: a fila inteira espera, e o que estiver desligado é filtrado.
{
  const t = await abrir({ config: { ...TUDO, estrito: true, cliques: false, metas: false }, atraso: 1200, html: pagina('<button>B</button>') });
  await t.pg.click('text=B'); await t.pg.evaluate(() => Telemetria.goal('cedo'));
  await t.fechar();
  assert.equal(t.lotes.length, 0, 'antes da configuração, nenhum POST');
  await t.pg.waitForTimeout(1500);
  const tipos = t.eventos().map((e) => e.tipo);
  assert.ok(!tipos.includes('clique') && !tipos.includes('goal') && !tipos.includes('inventario'), 'desligado nunca sai: ' + tipos);
  assert.equal(tipos.filter((x) => x === 'view').length, 1, 'a abertura de página sai uma vez');
  const v = t.eventos().find((e) => e.tipo === 'view').dados;
  assert.ok(!('fuso' in v) && !('rede' in v) && /^[a-z]{2}$/i.test(v.idioma), 'abertura de página no modo estrito');
  await t.c.close();
}
// 5c2) auditoria S09: saiu antes da configuração (navegou para outra página da mesma visita): a meta e o tempo da
//      primeira página saem na seguinte, uma vez, filtrados pela configuração; num projeto sem metas, a meta nunca sai
for (const [config, metas] of [[{ ...TUDO, conversoes: true }, 1], [{ ...TUDO, metas: false, estrito: true }, 0]]) {
  const t = await abrir({ atraso: 1500, config });
  await t.pg.evaluate(() => Telemetria.goal('cedo', null, { email: 'ficticio@example.invalid' }));
  await t.fechar();   // a saída (os lotes de uma página que está descarregando não passam pela rota simulada)
  assert.equal(t.lotes.length, 0, 'na saída sem configuração, nenhum POST');
  await t.pg.goto('https://site.teste/dois'); await t.pg.waitForTimeout(2200);
  await t.fechar(); await t.pg.waitForTimeout(300);
  const ev = t.eventos();
  assert.equal(ev.filter((e) => e.tipo === 'goal').length, metas, 'a meta da 1ª página: ' + JSON.stringify(config.metas));
  assert.ok(ev.some((e) => e.tipo === 'tempo' && e.caminho === '/'), 'o tempo da 1ª página');
  assert.equal(new Set(t.lotes.map((l) => l.sessao)).size, 1, 'na mesma visita');
  assert.deepEqual(ev.filter((e) => e.tipo === 'view').map((e) => e.caminho), ['/', '/dois']);
  if (metas) assert.equal(ev.find((e) => e.tipo === 'goal').dados.ids, undefined, 'o hash não é guardado');
  if (config.estrito) assert.ok(ev.filter((e) => e.tipo === 'view').every((e) => !('fuso' in e.dados) && !('rede' in e.dados)));
  await t.c.close();
}
// 5d) configuração lenta num projeto que mede tudo: a meta do começo espera e sai uma vez quando a resposta chega
{
  const t = await abrir({ atraso: 1200, config: { ...TUDO, identificar: 'id' } });
  await t.pg.evaluate(() => { Telemetria.consentir(); Telemetria.goal('cedo'); });
  await t.pg.waitForTimeout(400);
  assert.equal(t.eventos().length, 0, 'nada sai antes da configuração');
  await t.pg.waitForTimeout(1600);
  const metas = t.eventos().filter((e) => e.tipo === 'goal');
  assert.equal(metas.length, 1);
  assert.match(metas[0].pessoa, /^p[a-z0-9]{8,40}$/, 'consentimento dado antes da configuração');
  assert.equal(t.eventos().filter((e) => e.tipo === 'view').length, 1);
  await t.c.close();
}
// 5e) Falha ou resposta tardia deixa a fila para a próxima página, que tenta de novo.
for (const falha of ['http', 'rede', 'invalida', 'timeout']) {
  const resposta = Promise.withResolvers(), respondida = Promise.withResolvers();
  let buscas = 0;
  const t = await abrir({ relogio: true, responderConfig: async (r) => {
    if (++buscas > 1) return r.fulfill({ json: TUDO, headers: CABECALHOS_COLETA });
    if (falha === 'rede') return r.abort('failed');
    if (falha === 'timeout') await resposta.promise;
    await r.fulfill({ status: falha === 'http' ? 503 : 200,
      json: falha === 'invalida' ? { ...TUDO, cliques: 'false' } : TUDO, headers: CABECALHOS_COLETA });
    respondida.resolve();
  } });
  await t.pg.evaluate(() => Telemetria.goal('ficticia'));
  if (falha === 'timeout') {
    await t.pg.clock.fastForward(11_000);
    resposta.resolve();
    await respondida.promise;
  }
  await t.fechar();
  assert.equal(t.lotes.length, 0, falha + ': nenhum POST');
  assert.equal(await t.pg.evaluate((k) => sessionStorage.getItem(k), CHAVE_CFG), null);
  await t.pg.goto('https://site.teste/dois');
  await t.fechar();
  assert.equal(buscas, 2, falha + ': nova tentativa');
  assert.deepEqual(t.eventos().filter((e) => e.tipo === 'goal').map((e) => e.caminho), ['/']);
  await t.pg.goto('https://site.teste/tres');
  await t.fechar();
  assert.equal(buscas, 2, 'a configuração válida da aba dispensa outro GET');
  assert.ok(t.eventos().some((e) => e.tipo === 'view' && e.caminho === '/tres'));
  await t.c.close();
}
// Um objeto guardado sem os campos da configuração não autoriza o envio.
{
  const ctx = await navegador.newContext({ ...perfil, userAgent: perfil.userAgent ?? CHROME });
  await ctx.addInitScript((k) => sessionStorage.setItem(k, '{}'), CHAVE_CFG);
  let buscas = 0;
  const t = await abrir({ ctx, responderConfig: (r) => { buscas++; return r.abort('failed'); } });
  await t.fechar();
  assert.equal(buscas, 1);
  assert.equal(t.lotes.length, 0);
  await t.c.close();
}
// A pendência conserva os eventos mais recentes, por quantidade e por bytes UTF-8.
for (const caso of [{ n: 140, texto: '', retidos: 119 }, { n: 10, texto: 'á'.repeat(10_000), retidos: 3 }]) {
  const t = await abrir({ config: null });
  await t.pg.evaluate(({ n, texto }) => {
    for (let i = 0; i < n; i++) Telemetria.evento('ficticio-' + i, { texto });
  }, caso);
  await t.fechar();
  const corpo = await t.pg.evaluate((k) => sessionStorage.getItem(k), CHAVE_PENDENTE);
  const pendente = JSON.parse(corpo).e;
  assert.ok(pendente.length <= 120 && Buffer.byteLength(corpo, 'utf8') <= 64_000);
  assert.deepEqual(pendente.filter((e) => e.tipo === 'evento').map((e) => e.dados.nome),
    Array.from({ length: caso.retidos }, (_, i) => 'ficticio-' + (caso.n - caso.retidos + i)));
  assert.equal(t.lotes.length, 0);
  await t.c.close();
}
// 5f) dois projetos no mesmo domínio e na mesma aba: o segundo, estrito, não herda a configuração do primeiro
{
  const t = await abrir({ html: (u) => u.includes('/b') ? pagina('<button id="b">B</button>').replace('data-projeto="teste"', 'data-projeto="estrito"') : pagina(),
    config: (u) => u.includes('projeto=estrito') ? { ...TUDO, tempo: false, cliques: false, erros: false, velocidade: false, metas: false, estrito: true } : TUDO });
  await t.pg.goto('https://site.teste/b'); await t.pg.waitForTimeout(400);
  await t.pg.evaluate(() => Telemetria.goal('x')); await t.pg.click('#b'); await t.pg.waitForTimeout(300);
  await t.fechar();
  const b = t.lotes.filter((l) => l.projeto === 'estrito').flatMap((l) => l.eventos);
  assert.deepEqual([...new Set(b.map((e) => e.tipo))], ['view'], 'estrito: só a abertura de página');
  assert.ok(!('fuso' in b[0].dados), 'estrito: sem fuso');
  assert.ok(t.lotes.some((l) => l.projeto === 'teste'), 'o primeiro projeto mandou normalmente');
  await t.c.close();
}
// 5g) auditoria S07: dois projetos no mesmo site, identificação ligada nos dois: cada um com a sua visita, o seu código
//     e o seu consentimento (consentir no primeiro não identifica no segundo; revogar no segundo não desfaz o primeiro)
{
  const ID = { ...TUDO, identificar: 'id' };
  const t = await abrir({ html: (u) => u.includes('/b') ? pagina().replace('data-projeto="teste"', 'data-projeto="outro"') : pagina(), config: () => ID });
  await t.pg.evaluate(() => { Telemetria.consentir(); Telemetria.goal('a1'); });
  await t.pg.goto('https://site.teste/b'); await t.pg.waitForTimeout(400);
  await t.pg.evaluate(() => Telemetria.goal('b1'));
  await t.pg.evaluate(() => { Telemetria.consentir(); Telemetria.goal('b2'); Telemetria.revogar(); });
  await t.pg.goto('https://site.teste/'); await t.pg.waitForTimeout(400);
  await t.pg.evaluate(() => Telemetria.goal('a2')); await t.pg.waitForTimeout(300);
  await t.fechar();
  const g = Object.fromEntries(t.lotes.flatMap((l) => l.eventos.filter((e) => e.tipo === 'goal').map((e) => [e.dados.nome, [l.projeto, l.sessao, l.pessoa ?? null]])));
  assert.equal(g.b1[2], null, 'o consentimento do primeiro projeto não vale no segundo');
  assert.ok(g.a1[2] && g.b2[2] && g.a1[2] !== g.b2[2], 'códigos diferentes');
  assert.notEqual(g.a1[1], g.b1[1], 'visitas diferentes');
  assert.deepEqual([g.a2[1], g.a2[2]], [g.a1[1], g.a1[2]], 'o primeiro segue com a visita e o código dele');
  await t.c.close();
  // script anterior (chave sem projeto): o consentimento e o código passam para o projeto, uma vez
  const v = await abrir({ config: ID, ctx: await navegador.newContext({ viewport: { width: 1000, height: 700 }, ...perfil, userAgent: perfil.userAgent ?? CHROME,
    storageState: { cookies: [], origins: [{ origin: 'https://site.teste', localStorage: [{ name: 'tel-consentimento', value: 'id' }, { name: 'tel-id', value: 'pantigo123' }] }] } }) });
  await v.pg.evaluate(() => Telemetria.goal('g')); await v.pg.waitForTimeout(300);
  assert.equal(v.eventos().find((e) => e.tipo === 'goal').pessoa, 'pantigo123');
  assert.deepEqual(await v.pg.evaluate(() => [localStorage.getItem('tel-id'), Object.keys(localStorage).filter((k) => k.startsWith('tel-id:')).length]), [null, 1]);
  await v.c.close();
}
// 6) reconhecer quem volta: só depois de consentir; revogar para; sem identificação ligada, nada
{
  const t = await abrir({ config: { ...TUDO, identificar: 'id' } });
  await t.pg.evaluate(() => Telemetria.goal('antes'));
  await t.pg.evaluate(() => { Telemetria.consentir(); Telemetria.goal('depois'); });
  await t.pg.evaluate(() => { Telemetria.revogar(); Telemetria.goal('revogou'); });
  await t.pg.waitForTimeout(200);
  const p = Object.fromEntries(t.eventos().filter((e) => e.tipo === 'goal').map((e) => [e.dados.nome, e.pessoa]));
  assert.equal(p.antes, undefined); assert.match(p.depois, /^p[a-z0-9]{8,40}$/); assert.equal(p.revogou, undefined);
  await t.c.close();
  const s = await abrir();   // identificação desligada (padrão)
  await s.pg.evaluate(() => { Telemetria.consentir(); Telemetria.goal('g'); });
  await s.pg.waitForTimeout(200);
  assert.equal(s.lotes.some((l) => l.pessoa), false);
  await s.c.close();
}
// 7) desligado (?telemetria=off) e robô: nada é enviado, e a API continua existindo sem erro
for (const caso of [{ url: 'https://site.teste/?telemetria=off' }, { ua: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }]) {
  const t = await abrir(caso);
  await t.pg.evaluate(() => { Telemetria.goal('x'); Telemetria.consentir(); Telemetria.revogar(); });
  await t.fechar();
  assert.equal(t.lotes.length, 0);
  await t.c.close();
}
// 8) celular Cubot não é confundido com robô
{
  const t = await abrir({ ua: 'Mozilla/5.0 (Linux; Android 10; Cubot X19) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36' });
  await t.fechar();
  assert.ok(t.eventos().some((e) => e.tipo === 'view'));
  await t.c.close();
}

// 9) o que a pessoa digita nunca sai do navegador (nem por clique, nem por "ninguém clicou")
{
  const t = await abrir({ html: pagina(`<form><input name="email"><textarea name="msg"></textarea>
    <button type="button">Enviar</button></form>`) });
  await t.pg.fill('input', 'fulano@exemplo.com'); await t.pg.fill('textarea', 'SEGREDO-DIGITADO');
  await t.pg.click('text=Enviar'); await t.fechar();
  const tudo = JSON.stringify(t.lotes);
  assert.ok(t.eventos().some((e) => e.tipo === 'clique'), 'o clique foi registrado');
  assert.ok(!tudo.includes('fulano@exemplo.com') && !tudo.includes('SEGREDO-DIGITADO'), 'texto digitado vazou');
  await t.c.close();
}
// 9b) formulário: sai só o NOME do campo alcançado e o tipo do erro de validação; link para fora leva só o domínio
{
  const t = await abrir({ html: pagina(`<form name="agenda"><input name="nome"><input name="email" type="email" required>
    <input type="hidden" name="h" value="oculto"><button>Enviar</button></form><a href="https://wa.me/5511999999999">Zap</a>
    <a href="https://wa.me/5511999999999?text=Oi%2C%20quero%20saber%20mais" data-tel-visita>Falar no WhatsApp</a>
    <a href="https://wa.me/5511999999999" data-tel-visita="Atendimento:">Zap sem texto</a>
    <div data-telemetry-mask><a href="https://wa.me/5511999999999?text=Oi" data-tel-visita>Zap mascarado</a></div>
    <a href="https://exemplo.com/contato?text=Oi" data-tel-visita>Outro site</a>
    <p style="margin-top:300px">Texto solto</p>`) });
  await t.pg.fill('input[name=nome]', 'Fulano Secreto'); await t.pg.fill('input[name=email]', 'nao-e-email');
  await t.pg.click('text=Enviar');   // o navegador recusa o e-mail
  await t.pg.focus('input[name=nome]');   // voltar a um campo não repete
  await t.pg.evaluate(() => document.querySelector('form').addEventListener('submit', (e) => e.preventDefault()));
  await t.pg.fill('input[name=email]', 'fulano@exemplo.com'); await t.pg.click('text=Enviar');   // agora vale: o envio, sem valor
  await t.pg.evaluate(() => document.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => e.preventDefault())));
  await t.pg.click('text=Zap'); await t.pg.click('text=Texto solto');
  await t.pg.click('text=Falar no WhatsApp'); await t.pg.click('text=Falar no WhatsApp');   // 2 cliques: o código entra 1 vez
  await t.pg.click('text=Zap sem texto'); await t.pg.click('text=Zap mascarado'); await t.pg.click('text=Outro site');
  const visita = await t.pg.evaluate(() => Telemetria.visita());
  const textos = await t.pg.evaluate(() => [...document.querySelectorAll('a[data-tel-visita]')].map((a) => new URL(a.href).searchParams.get('text')));
  await t.fechar();
  assert.deepEqual(t.eventos().filter((e) => e.tipo === 'campo').map((e) => e.dados), [
    { campo: 'nome', form: 'agenda', acao: 'foco' }, { campo: 'email', form: 'agenda', acao: 'foco' },
    { campo: 'email', form: 'agenda', acao: 'erro', erro: 'typeMismatch' }, { campo: 'agenda', form: 'agenda', acao: 'envio' }]);
  const zap = t.eventos().find((e) => e.tipo === 'clique' && e.dados.alvo === 'Zap').dados;
  assert.equal(zap.destino, 'wa.me');
  assert.ok(zap.x > 0 && zap.x <= 100 && zap.y > 0 && zap.h >= zap.y, 'posição do clique para o mapa de calor');
  assert.ok(t.eventos().some((e) => e.tipo === 'clique' && e.dados.alvo === '(fora de botão)' && e.dados.y > 300), 'clique fora de botão');
  const R = await import(new URL('./supabase/functions/_shared/regras.ts', import.meta.url));
  assert.equal(visita, `${t.lotes[0].sessao}-${R.digito(t.lotes[0].sessao)}`, 'Telemetria.visita() = código da visita + dígito, a mesma conta do servidor');
  assert.equal(R.lerVisita(visita), t.lotes[0].sessao, 'o servidor aceita o código que o script gera');
  assert.deepEqual(textos, [`Oi, quero saber mais\n\nCódigo da visita: ${visita}`, `Atendimento: ${visita}`, 'Oi', 'Oi'], 'código no texto do WhatsApp (mascarado e fora do WhatsApp ficam intactos)');
  // o site troca o link depois do 1º clique: vale o endereço novo, com o código uma vez só
  const depois = await t.pg.evaluate(async () => {
    const a = document.querySelector('a[data-tel-visita]');
    a.href = 'https://wa.me/5521888888888?text=Novo';
    a.click();
    const z = document.querySelectorAll('a[data-tel-visita]')[1];   // e um link que passa a ser mascarado volta ao original
    z.setAttribute('data-telemetry-mask', ''); z.click();
    return [a.href, z.href];
  });
  assert.equal(new URL(depois[0]).pathname, '/5521888888888', 'link trocado pelo site');
  assert.equal(new URL(depois[0]).searchParams.get('text'), `Novo\n\nCódigo da visita: ${visita}`);
  assert.equal(depois[1], 'https://wa.me/5511999999999', 'mascarado depois: sem o código');
  assert.ok(!JSON.stringify(t.lotes).includes(visita), 'o link com o código não vai para a coleta');
  const v = t.eventos().find((e) => e.tipo === 'view').dados;
  assert.ok(v.fuso && v.idioma, 'fuso e idioma');
  const tudo = JSON.stringify(t.lotes);
  assert.ok(!tudo.includes('Fulano') && !tudo.includes('nao-e-email') && !tudo.includes('oculto') && !tudo.includes('99999'), 'valor vazou');
  await t.c.close();
}
// 9c) ciclo da visita: mesma visita entre páginas; outra campanha, 30 min parada na página ou voltar depois de 30 min
//     = visita nova (código novo, com a sua própria entrada); a nova por inatividade entra sem campanha
{
  const ctx = await navegador.newContext({ viewport: { width: 1000, height: 700 }, ...perfil, userAgent: perfil.userAgent ?? CHROME });
  await ctx.clock.install();
  const t = await abrir({ ctx, url: 'https://site.teste/?utm_source=ig&utm_campaign=a', html: pagina('<a href="https://wa.me/5511999999999?text=Oi" data-tel-visita>Zap</a>') });
  const cod = () => t.pg.evaluate(() => Telemetria.visita());
  const zap = async () => {
    await t.pg.evaluate(() => document.querySelector('a').addEventListener('click', (e) => e.preventDefault()));
    await t.pg.click('text=Zap');
    return t.pg.evaluate(() => new URL(document.querySelector('a').href).searchParams.get('text'));
  };
  const ir = async (url) => { await t.fechar(); await t.pg.goto(url); await t.pg.waitForTimeout(300); };   // o envio da saída da página some na navegação automatizada
  const v1 = await cod();
  await t.pg.clock.fastForward('20:00'); await ir('https://site.teste/precos');
  assert.equal(await cod(), v1, 'outra página em 20 min: mesma visita');
  await ir('https://site.teste/?utm_source=ig&utm_campaign=a');
  assert.equal(await cod(), v1, 'mesma campanha de novo: mesma visita');
  await ir('https://site.teste/?utm_source=ig&utm_campaign=b');
  const v2 = await cod();
  assert.notEqual(v2, v1, 'outra campanha: visita nova');
  assert.equal(await zap(), `Oi\n\nCódigo da visita: ${v2}`);
  await t.pg.clock.fastForward('31:00'); await t.pg.mouse.move(50, 50); await t.pg.mouse.move(60, 60);
  const v3 = await cod();
  assert.notEqual(v3, v2, '31 min parada na página e voltou a mexer: visita nova');
  assert.equal(await zap(), `Oi\n\nCódigo da visita: ${v3}`, 'WhatsApp depois da visita nova: troca o código, não acumula');
  await t.pg.clock.fastForward('31:00'); await ir('https://site.teste/precos');
  const v4 = await cod();
  assert.notEqual(v4, v3, 'abriu outra página 31 min depois: visita nova');
  await ir('https://site.teste/?utm_source=ig&utm_campaign=b');
  assert.notEqual(await cod(), v4, 'campanha b → parada → direto → campanha b de novo: visita nova');
  await t.fechar();
  const s3 = v3.split('-')[0], views3 = t.lotes.filter((l) => l.sessao === s3).flatMap((l) => l.eventos).filter((e) => e.tipo === 'view');
  assert.ok(views3.length === 1 && !views3[0].dados.ref && !views3[0].dados.utm, 'a visita nova por inatividade começa com uma view, sem origem (direto)');
  const sessoes = new Set(t.lotes.map((l) => l.sessao));
  assert.equal(sessoes.size, 5, 'cinco visitas');
  for (const s of sessoes) {
    const views = t.lotes.filter((l) => l.sessao === s).flatMap((l) => l.eventos).filter((e) => e.tipo === 'view');
    assert.deepEqual(views.map((e) => e.dados.entrada ?? 0), [1, ...Array(views.length - 1).fill(0)], 'só a 1ª view da visita vai com entrada: 1');
  }
  await ctx.close();
}
// 10) sem data-endpoint (e sem trocar SEU-PROJETO no arquivo): avisa no console, não envia nada e a API existe
{
  const t = await abrir({ html: pagina().replace(/ data-endpoint="[^"]+"/, '') });
  const avisos = []; t.pg.on('console', (m) => avisos.push(m.text()));
  await t.pg.reload(); await t.pg.waitForTimeout(300);
  await t.pg.evaluate(() => Telemetria.goal('x'));
  await t.fechar();
  assert.equal(t.lotes.length, 0);
  assert.ok(avisos.some((a) => a.includes('data-endpoint')), 'avisa que falta data-endpoint');
  await t.c.close();
}

// 10b) lote acima de 64.000 bytes (auditoria S11/S12): vai em partes dentro do limite e, estourada a cota do navegador
//      para envios em trânsito (~64 KB), por fetch comum; a meta chega. Um evento sozinho
//      maior que o limite (o servidor recusaria) fica de fora sem levar os outros junto
{
  const t = await abrir();
  await t.pg.evaluate(() => {
    for (let i = 0; i < 50; i++) Telemetria.evento('grande', { t: 'ç'.repeat(1500) });   // 3.000 bytes cada (acento = 2 bytes)
    Telemetria.evento('enorme', { t: 'x'.repeat(70000) });
    Telemetria.goal('compra');
  });
  await t.pg.waitForTimeout(300);
  const bytes = t.lotes.map((l) => Buffer.byteLength(JSON.stringify(l)));
  assert.ok(bytes.length >= 3 && bytes.every((b) => b <= 64000), `lotes de ${bytes.join(', ')} bytes`);
  const ev = t.eventos();
  assert.equal(ev.filter((e) => e.dados.nome === 'grande').length, 50);
  assert.equal(ev.filter((e) => e.dados.nome === 'enorme').length, 0);
  assert.equal(ev.filter((e) => e.tipo === 'goal' && e.dados.nome === 'compra').length, 1, 'a meta chegou');
  await t.c.close();
}

// 11) desempenho (só a execução, com o script embutido; o download depende do site): rodar o script custa pouco e ele não trava a página enquanto a pessoa usa
{
  const t = await abrir({ html: `<!doctype html><html><head><script>t0 = performance.now()</script>
    <script data-projeto="teste" data-endpoint="${COLETA}">${SDK}</script>
    <script>t1 = performance.now()</script></head><body>${'<section id="s"><button>b</button></section>'.repeat(200)}</body></html>` });
  const ms = await t.pg.evaluate(() => t1 - t0);
  assert.ok(ms < 50, `script levou ${ms.toFixed(1)} ms para rodar`);
  tempos[nomePerfil] = ms.toFixed(1) + ' ms';
  if (nomePerfil === 'chromium') {   // só o Chromium tem a API de tarefas longas
    const longas = await t.pg.evaluate(() => new Promise((ok) => {
      const n = []; new PerformanceObserver((l) => n.push(...l.getEntries())).observe({ type: 'longtask' });
      for (let i = 0; i < 30; i++) setTimeout(() => dispatchEvent(new Event('scroll')), i * 100);   // "rolando" por 3 s
      setTimeout(() => ok(n.length), 3200);
    }));
    assert.equal(longas, 0, 'tarefa longa (>50 ms) durante o uso');
  }
  await t.c.close();
}
}

const kb = gzipSync(SDK).length / 1024;
// limite de peso do script; 11 KB desde as conversões (RM-02: hash e normalização do contato, ~0,6 KB)
assert.ok(kb < 11, `telemetria.js tem ${kb.toFixed(1)} KB compactado (limite 11 KB)`);
assert.ok(!/\bimport\b|\brequire\s*\(/.test(SDK), 'telemetria.js sem dependências (selo do README)');
for (const nome of (process.env.NAVEGADORES || Object.keys(PERFIS).join(',')).split(',')) {
  const [tipo, p] = PERFIS[nome];
  [navegador, perfil, nomePerfil] = [await tipo.launch(), p, nome];
  await cenarios();
  await navegador.close();
  console.log(`  ${nome}: ok (script roda em ${tempos[nome]})`);
}
console.log(`ok — script confere nos navegadores (${kb.toFixed(1)} KB compactado)`);
