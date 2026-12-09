// Testa o links-curtos.mjs numa pasta de site temporária, sem rede.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const site = mkdtempSync(join(tmpdir(), 'links-'));
const gerar = (...a) => spawnSync(process.execPath, [fileURLToPath(new URL('links-curtos.mjs', import.meta.url)), site, ...a], { encoding: 'utf8' });
const ler = (n) => readFileSync(join(site, n, 'index.html'), 'utf8');
const destinoDe = (html) => JSON.parse(html.match(/location\.replace\((".*?")\)/)[1]);

try {
  writeFileSync(join(site, 'agendar.html'), `<html><head><title>Agenda</title><meta name="description" content="Marque um horário">
<meta property="og:image" content="https://x.com.br/a.png"><meta name="viewport" content="x"></head><body>oi</body></html>`);
  mkdirSync(join(site, 'contato'));
  writeFileSync(join(site, 'contato', 'index.html'), '<head><meta property="og:title" content="Fale conosco"></head>');
  writeFileSync(join(site, 'sobre.html'), '<p>página do site</p>');

  let r = gerar('ig', '/agendar', 'instagram', 'social', 'bio');
  assert.equal(r.status, 0, r.stderr);
  let html = ler('ig');
  assert.equal(destinoDe(html), '/agendar?utm_source=instagram&utm_medium=social&utm_campaign=bio');
  assert.match(html, /url=\/agendar\?utm_source=instagram&amp;utm_medium=social&amp;utm_campaign=bio"/);
  assert.match(html, /<title>Agenda<\/title>/);
  assert.match(html, /og:image/);
  assert.match(html, /Marque um horário/);
  assert.match(html, /noindex/);
  assert.doesNotMatch(html, /content="x"/, 'só a prévia é copiada');

  // campanha padrão = nome; página em pasta; consulta e âncora do destino continuam
  assert.equal(gerar('wpp', '/contato?a=1#form', 'whatsapp', 'social').status, 0);
  assert.equal(destinoDe(ler('wpp')), '/contato?a=1&utm_source=whatsapp&utm_medium=social&utm_campaign=wpp#form');
  assert.match(ler('wpp'), /Fale conosco/);

  // regerar o mesmo nome troca o link
  assert.equal(gerar('ig', '/', 'instagram', 'social', 'bio').status, 0);
  assert.equal(destinoDe(ler('ig')), '/?utm_source=instagram&utm_medium=social&utm_campaign=bio');

  // texto estranho vira texto, não código
  assert.equal(gerar('x', '/agendar', 'a"<\/script><b>', 'b&c', "d'e").status, 0);
  html = ler('x');
  assert.doesNotMatch(html, /<\/script><b>/);
  assert.equal(destinoDe(html), '/agendar?utm_source=a%22%3C%2Fscript%3E%3Cb%3E&utm_medium=b%26c&utm_campaign=d%27e');

  // destino sem página: avisa e gera sem prévia
  r = gerar('promo', '/nao-existe', 'email', 'email');
  assert.equal(r.status, 0);
  assert.match(r.stderr, /sem prévia/);

  // recusas
  assert.notEqual(gerar('sobre', '/', 'a', 'b').status, 0, 'não apaga página do site');
  assert.ok(existsSync(join(site, 'sobre.html')) && !existsSync(join(site, 'sobre')));
  assert.notEqual(gerar('../fora', '/', 'a', 'b').status, 0);
  // endereço completo: vale só o caminho (o link é sempre do próprio site)
  assert.equal(gerar('site', 'https://x.com.br/agendar?b=2', 'google', 'perfil').status, 0);
  assert.equal(destinoDe(ler('site')), '/agendar?b=2&utm_source=google&utm_medium=perfil&utm_campaign=site');
  assert.match(ler('site'), /<title>Agenda<\/title>/);
  r = gerar('ok', 'C:/Program Files/Git/agendar', 'a', 'b');   // o Git Bash troca /agendar por isto
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Git Bash/);
  assert.notEqual(gerar('ok', '//outro.com', 'a', 'b').status, 0);
  assert.notEqual(gerar('ok', 'javascript:alert(1)', 'a', 'b').status, 0);
  assert.notEqual(gerar('ok', 'agendar', 'a', 'b').status, 0);
  assert.notEqual(gerar('ok', '/', ' ', 'b').status, 0);
  assert.notEqual(gerar('ok', '/', 'a').status, 0);
  console.log('teste-links: ok');
} finally {
  rmSync(site, { recursive: true, force: true });
}
