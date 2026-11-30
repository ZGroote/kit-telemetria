// Teste de ponta a ponta contra o Supabase de verdade (projeto "teste").
// Uso: TEL_URL=https://SEU-PROJETO.supabase.co TEL_CHAVE=<chave do relatório> node teste.mjs
// Precisa dos projetos "teste" (qualquer origem) e "meu-site" (com origens cadastradas), criados pela migração.
import assert from 'node:assert/strict';

const BASE = `${process.env.TEL_URL}/functions/v1`;
const CHAVE = process.env.TEL_CHAVE;
assert.ok(process.env.TEL_URL && CHAVE, 'defina TEL_URL e TEL_CHAVE');
const run = Date.now().toString(36);              // caminhos únicos por rodada
const c = (p) => `/t${run}${p}`;
const id = (s) => (s + run + 'xxxxxxxx').slice(0, 20);

async function coletar(sessao, eventos, { projeto = 'teste', origem = 'https://qualquer.site' } = {}) {
  const r = await fetch(`${BASE}/coletar`, {
    method: 'POST', headers: { 'content-type': 'text/plain', origin: origem },
    body: JSON.stringify({ projeto, sessao, eventos }),
  });
  return r.status;
}
const view = (pv, caminho, ref = 'google.com') => ({ tipo: 'view', pv, caminho, dados: { ref, disp: 'celular', nav: 'Chrome', so: 'Android' } });
const tempo = (pv, caminho, ativo_s, secoes = {}) => ({ tipo: 'tempo', pv, caminho, dados: { ativo_s, rolagem: 50, secoes } });

// 3 sessões, 5 visualizações (o painel antigo mostrava 3×5 = 15)
const A = id('sessaoa'), B = id('sessaob'), C = id('sessaoc');
assert.equal(await coletar(A, [view(id('pva1'), c('/a')), tempo(id('pva1'), c('/a'), 10, { topo: 5, precos: 3 })]), 204);
assert.equal(await coletar(A, [tempo(id('pva1'), c('/a'), 20, { topo: 12, precos: 3 })]), 204);   // reenvio acumulado: vale 20
assert.equal(await coletar(A, [view(id('pva2'), c('/b'), ''), tempo(id('pva2'), c('/b'), 4)]), 204);
assert.equal(await coletar(B, [view(id('pvb1'), c('/a')), tempo(id('pvb1'), c('/a'), 40, { topo: 4 }),
  { tipo: 'clique', pv: id('pvb1'), caminho: c('/a'), dados: { alvo: 'Contato', tag: 'a' } },
  { tipo: 'clique', pv: id('pvb1'), caminho: c('/a'), dados: { alvo: 'Contato', tag: 'a' } },
  { tipo: 'inventario', pv: id('pvb1'), caminho: c('/a'), dados: { alvos: ['Contato', 'Ver projetos'] } },
  { tipo: 'etapa', pv: id('pvb1'), caminho: c('/a'), dados: { nome: `dia${run}`, ordem: 2 } },
  { tipo: 'erro', pv: id('pvb1'), caminho: c('/a'), dados: { msg: `quebrou${run}`, fonte: 'app.js:1' } },
  { tipo: 'inventado', caminho: c('/a') }]), 204);                                                  // tipo desconhecido é ignorado
assert.equal(await coletar(C, [view(id('pvc1'), c('/a')), view(id('pvc2'), c('/b'), ''), tempo(id('pvc2'), c('/b'), 6)]), 204);

// barreiras
assert.equal(await coletar('ruim!', []), 400, 'sessão inválida');
assert.equal(await coletar(A, [], { projeto: 'nao-existe' }), 404, 'projeto desconhecido');
assert.equal(await coletar(A, [], { projeto: 'meu-site', origem: 'https://golpe.invalid' }), 403, 'origem não cadastrada');
assert.equal((await fetch(`${BASE}/relatorio?projeto=teste`, { headers: { 'x-chave': 'errada' } })).status, 401);

const r = await (await fetch(`${BASE}/relatorio?projeto=teste&dias=1`, { headers: { 'x-chave': CHAVE } })).json();
const pag = (p) => r.paginas.find((x) => x.caminho === c(p));
assert.equal(pag('/a').visualizacoes, 3);
assert.equal(pag('/b').visualizacoes, 2);
assert.equal(pag('/a').sessoes, 3);
assert.equal(+pag('/a').tempo_medio_s, 30, 'média de 20 e 40 (pvc1 sem tempo não entra)');
const secao = (s) => r.secoes.find((x) => x.caminho === c('/a') && x.secao === s);
assert.equal(+secao('precos').alcance, 33, '1 de 3 aberturas de /a chegou em preços');
assert.equal(+secao('topo').tempo_medio_s, 8, 'média de 12 e 4');
assert.equal(r.cliques.find((x) => x.caminho === c('/a') && x.alvo === 'Contato').cliques, 2);
assert.ok(r.nunca_clicados.some((x) => x.caminho === c('/a') && x.alvo === 'Ver projetos'));
assert.ok(!r.nunca_clicados.some((x) => x.caminho === c('/a') && x.alvo === 'Contato'));
assert.equal(r.funil.find((x) => x.etapa === `dia${run}`).sessoes, 1);
assert.equal(r.funil[0].etapa, 'visitou o site');
assert.ok(r.funil[0].sessoes >= 3, 'primeiro passo = todas as visitas');
assert.equal(r.entradas_funil.find((x) => x.entrada === c('/a')).origem, 'google.com', 'B entrou por /a vindo do google');
assert.equal(r.erros.find((x) => x.mensagem === `quebrou${run}`).vezes, 1);
assert.equal(pag('/b').saidas, 2, 'A e C saíram em /b');
assert.equal(pag('/a').saidas, 1, 'B saiu em /a');
console.log('ok — relatório confere');
