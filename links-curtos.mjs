// Gera um link curto de divulgação (ex.: seusite.com.br/ig) que leva a uma página do site com a origem (utm) que a
// telemetria lê. É uma página estática: funciona em qualquer hospedagem, sem servidor. README, "Links curtos".
//   node links-curtos.mjs <pasta-do-site> <nome> <destino> <fonte> <meio> [campanha]
//   node links-curtos.mjs ./site ig https://seusite.com.br/agendar instagram social bio
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MARCA = '<!-- link curto (kit-telemetria) -->';
const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function falhar(msg) { console.error(msg); process.exit(1); }

const [site, nome, destino, fonte, meio, campanha = nome] = process.argv.slice(2);
if (!meio) falhar('Uso: node links-curtos.mjs <pasta-do-site> <nome> <destino> <fonte> <meio> [campanha]\n' +
  'Ex.:  node links-curtos.mjs ./site ig https://seusite.com.br/agendar instagram social bio');
if (!existsSync(site)) falhar(`Não achei a pasta do site: ${site}`);
if (!/^[a-z0-9][a-z0-9-]*$/i.test(nome)) falhar('O nome só pode ter letras, números e hífen (ex.: ig, wpp, black-friday).');
// Destino: o endereço da página (https://seusite.com.br/agendar) ou só o caminho (/agendar). Do endereço, vale só o caminho.
if (/^[a-z]:[\\/]/i.test(destino)) falhar('O terminal trocou o caminho por uma pasta do computador (acontece no Git Bash).\n' +
  'Use o endereço completo da página, ex.: https://seusite.com.br/agendar');
if (!/^https?:\/\/[^/]/i.test(destino) && (!destino.startsWith('/') || destino.startsWith('//'))) {
  falhar('O destino é o endereço da página (https://seusite.com.br/agendar) ou o caminho, começando com / (ex.: /agendar).');
}
for (const v of [fonte, meio, campanha]) if (!v.trim() || v.length > 100) falhar('Fonte, meio e campanha não podem ficar vazios (até 100 letras).');

const alvo = new URL(destino, 'https://site.invalid');   // só caminho, busca e âncora são usados
alvo.searchParams.set('utm_source', fonte.trim());
alvo.searchParams.set('utm_medium', meio.trim());
alvo.searchParams.set('utm_campaign', campanha.trim());
const url = alvo.pathname + alvo.search + alvo.hash;

// Não apaga página que não seja um link curto gerado aqui.
const arquivo = join(site, nome, 'index.html');
for (const outro of [arquivo, join(site, nome + '.html')]) {
  if (existsSync(outro) && !readFileSync(outro, 'utf8').includes(MARCA)) falhar(`Já existe ${outro} e não é um link curto: escolha outro nome.`);
}

// A prévia (WhatsApp, Instagram…) é a mesma da página de destino.
const caminho = decodeURIComponent(alvo.pathname).replace(/^\/+|\/+$/g, '');
const pagina = (caminho ? [caminho + '.html', join(caminho, 'index.html'), caminho] : ['index.html'])
  .map((p) => join(site, p)).find((p) => existsSync(p) && p.endsWith('.html'));
const head = pagina ? (readFileSync(pagina, 'utf8').match(/<head[\s\S]*?<\/head>/i)?.[0] || '') : '';
const previa = [
  ...head.match(/<title>[\s\S]*?<\/title>/i) || [],
  ...(head.match(/<meta\s[^>]*>/gi) || []).filter((m) => /\b(property|name)\s*=\s*["']?(og:|twitter:|description\b)/i.test(m))
];
if (!pagina) console.warn(`Aviso: não achei a página de ${alvo.pathname} na pasta do site; o link vai sem prévia.`);

const js = JSON.stringify(url).replace(/</g, '\\u003c');
mkdirSync(join(site, nome), { recursive: true });
writeFileSync(arquivo, `<!doctype html>
<html>
<head>
<meta charset="utf-8">
${MARCA}
<meta name="robots" content="noindex">
<meta name="viewport" content="width=device-width, initial-scale=1">
${previa.join('\n')}
<meta http-equiv="refresh" content="0; url=${attr(url)}">
<script>location.replace(${js});</script>
</head>
<body><a href="${attr(url)}">Abrir</a></body>
</html>
`);
console.log(`Criado ${arquivo}\nPublique o site e divulgue /${nome}. Leva a ${url}`);
