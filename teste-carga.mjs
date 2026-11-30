// Teste de carga da coleta: muitos envios ao mesmo tempo, como um pico de visitas.
// Uso: TEL_URL=http://127.0.0.1:54321 node teste-carga.mjs   (o CI roda contra o Supabase local)
// NÃO rode contra o seu projeto em produção: grava no projeto "teste" e conta nas chamadas do plano.
// ponytail: mede a função e o banco numa máquina só; não substitui um teste no plano/região de produção.
import assert from 'node:assert/strict';

const URL_COLETA = `${process.env.TEL_URL}/functions/v1/coletar`;
assert.ok(process.env.TEL_URL, 'defina TEL_URL');
const TOTAL = Number(process.env.TOTAL ?? 300), PARALELO = Number(process.env.PARALELO ?? 30), EVENTOS = 3;
const run = Date.now().toString(36);

// Cada envio é uma "pessoa" diferente (navegador diferente); o total fica abaixo do limite por IP (1.000/min).
async function envio(i) {
  const sessao = ('c' + run + i + 'xxxxxxxx').slice(0, 20), pv = ('p' + run + i + 'xxxxxxxx').slice(0, 20);
  const eventos = [
    { tipo: 'view', pv, caminho: '/carga', dados: { titulo: 'Carga', disp: 'celular', ref: 'www.google.com' } },
    { tipo: 'clique', pv, caminho: '/carga', dados: { alvo: 'Comprar', tag: 'button' } },
    { tipo: 'tempo', pv, caminho: '/carga', dados: { ativo_s: 12, rolagem: 80, lcp: 1500 } },
  ];
  const t0 = performance.now();
  const r = await fetch(URL_COLETA, {
    method: 'POST',
    headers: { 'content-type': 'text/plain', origin: 'https://teste.invalid', 'user-agent': `Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36 carga${i}` },
    body: JSON.stringify({ projeto: 'teste', sessao, eventos }),
  });
  return { status: r.status, ms: performance.now() - t0 };
}

// Espera 61 s: a coleta relê os domínios do projeto a cada minuto (o teste.mjs mexe neles e devolve) e o limite
// por IP conta por minuto, então começa sem sobras de testes anteriores.
if (!process.env.SEM_ESPERA) await new Promise((ok) => setTimeout(ok, 61_000));
const fila = [...Array(TOTAL).keys()], resultados = [];
const inicio = performance.now();
await Promise.all([...Array(PARALELO)].map(async () => { while (fila.length) resultados.push(await envio(fila.shift())); }));
const segundos = (performance.now() - inicio) / 1000;

const tempos = resultados.map((r) => r.ms).sort((a, b) => a - b), p = (q) => Math.round(tempos[Math.floor(q * (tempos.length - 1))]);
const porStatus = Object.groupBy(resultados, (r) => r.status);
console.log(`${TOTAL} envios (${TOTAL * EVENTOS} eventos), ${PARALELO} ao mesmo tempo, em ${segundos.toFixed(1)} s`
  + ` = ${Math.round(TOTAL / segundos)} envios/s · p50 ${p(0.5)} ms · p95 ${p(0.95)} ms · máx ${p(1)} ms`
  + ` · status ${Object.entries(porStatus).map(([s, l]) => `${s}×${l.length}`).join(' ')}`);
assert.equal(porStatus[204]?.length, TOTAL, 'todo envio deve ser aceito (nenhum erro nem 429)');
assert.ok(p(0.95) < 2000, `p95 ${p(0.95)} ms acima de 2 s`);
console.log('ok — carga confere');
