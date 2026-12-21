// Teste de ponta a ponta contra o Supabase de verdade (projeto "teste").
// Uso: TEL_URL=https://SEU-PROJETO.supabase.co TEL_CHAVE=<chave do relatório> node teste.mjs
//      (ou contra o Supabase local: TEL_URL=http://127.0.0.1:54321; é o que o CI faz)
//      Servidor próprio (servidor/): some TEL_SERVIDOR=1, que confere também o IP vindo só da conexão ou do Caddy.
//      Com ALERTAS_MINUTOS=0 no servidor, TEL_ALERTAS=1 recebe o webhook de alertas numa porta desta máquina
//      (ou TEL_ALERTAS=host.docker.internal, se as funções rodam no Docker, como no Supabase local).
// Usa só o projeto "teste" (criado pela migração). Leva ~1 minuto: espera a coleta reler as configurações.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { hostname, networkInterfaces } from 'node:os';

const BASE = `${process.env.TEL_URL}/functions/v1`;
const CHAVE = process.env.TEL_CHAVE;
assert.ok(process.env.TEL_URL && CHAVE, 'defina TEL_URL e TEL_CHAVE');
const run = Date.now().toString(36);              // caminhos únicos por rodada
const c = (p) => `/t${run}${p}`;
const id = (s) => (s + run + 'xxxxxxxx').slice(0, 20);

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';
async function coletar(sessao, eventos, { projeto = 'teste', origem = 'https://teste.invalid', ua = CHROME, extra = {}, pessoa } = {}) {
  const r = await fetch(`${BASE}/coletar`, {
    method: 'POST', headers: { 'content-type': 'text/plain', origin: origem, 'user-agent': ua, ...extra },
    body: JSON.stringify({ projeto, sessao, eventos, ...(pessoa ? { pessoa } : {}) }),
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
// mapa de calor sob demanda: sem o parâmetro vem junto (painéis anteriores); &mapa=0 não calcula; &mapa=1 só o mapa
assert.ok(Array.isArray(r.mapa_calor) && Array.isArray(r.alturas), 'compatível com o painel anterior');
const semMapa = await (await fetch(`${BASE}/relatorio?projeto=teste&dias=1&mapa=0`, { headers: { 'x-chave': CHAVE } })).json();
assert.ok(!('mapa_calor' in semMapa) && semMapa.paginas, 'relatório sem mapa');
const soMapa = await (await fetch(`${BASE}/relatorio?projeto=teste&dias=1&mapa=1`, { headers: { 'x-chave': CHAVE } })).json();
assert.deepEqual(Object.keys(soMapa).sort(), ['alturas', 'mapa_calor']);
assert.deepEqual(soMapa.mapa_calor, r.mapa_calor);

assert.equal(r.funil.find((x) => x.etapa === `dia${run}`).sessoes, 1);
assert.equal(r.funil[0].etapa, 'visitou o site');
assert.ok(r.funil[0].sessoes >= 3, 'primeiro passo = todas as visitas');
assert.equal(r.entradas_funil.find((x) => x.entrada === c('/a')).origem, 'google', 'B entrou por /a vindo do google');
assert.equal(r.erros.find((x) => x.mensagem === `quebrou${run}`).vezes, 1);
assert.equal(pag('/b').saidas, 2, 'A e C saíram em /b');
assert.equal(pag('/a').saidas, 1, 'B saiu em /a');

// ---- v2: origem normalizada, visitante do dia, metas, filtros, robôs, limite ----
const IG = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148 Instagram 350.0.0.0';
const D = id('sessaod'), E = id('sessaoe'), F = id('sessaof');
const v2 = (pv, caminho, dados) => ({ tipo: 'view', pv, caminho, dados: { disp: 'celular', ...dados } });
assert.equal(await coletar(D, [v2(id('pvd1'), c('/v2'), {})], { ua: IG }), 204);                       // navegador do Instagram, sem site anterior
assert.equal(await coletar(E, [v2(id('pve1'), c('/v2'), { utm: { source: 'ig', campaign: `camp${run}` } }),
  { tipo: 'goal', pv: id('pve1'), caminho: c('/v2'), dados: { nome: `meta${run}`, props: { valor: 25, cor: 'azul' } } }]), 204);
assert.equal(await coletar(F, [v2(id('pvf1'), c('/v2'), { ref: 'www.google.com.br', clid: 'gclid' }),
  { tipo: 'tempo', pv: id('pvf1'), caminho: c('/v2'), dados: { ativo_s: 5, lcp: 1500, inp: 180, cls: 0.05 } }]), 204);
assert.equal(await coletar(id('sessaog'), [v2(id('pvg1'), c('/v2'), {})], { ua: 'Googlebot/2.1 (+http://www.google.com/bot.html)' }), 204);  // descartado

const pedir = async (qs) => (await fetch(`${BASE}/relatorio?projeto=teste&${qs}`, { headers: { 'x-chave': CHAVE } })).json();
{
  const url = `${BASE}/relatorio?projeto=teste&campanhas=1&dias=1`;
  const resposta = await fetch(url, { headers: { 'x-chave': CHAVE } });
  assert.equal(resposta.status, 200);
  const tabela = await resposta.json();
  assert.ok(tabela.cobertura && Array.isArray(tabela.campanhas), 'GET de campanhas inclui cobertura e lista');
  assert.ok(tabela.periodo?.desde && tabela.periodo?.ate);
  assert.equal(tabela.anuncios, null, 'sem conta de anúncios ligada: sem estado de sincronização');
  assert.ok(Array.isArray(tabela.contatos_metas), 'quais metas contam como contato (comparar sites)');
  assert.equal((await fetch(url)).status, 401, 'tabela exige a chave do relatório');
  assert.equal((await fetch(`${BASE}/relatorio?projeto=teste&campanhas=1&desde=x&ate=y`, { headers: { 'x-chave': CHAVE } })).status, 400, 'período inválido');
  const opcoes = await fetch(`${BASE}/relatorio?projeto=teste&campanhas=1&dias=1&visao=calendario&toque=primeiro`, { headers: { 'x-chave': CHAVE } });
  assert.equal(opcoes.status, 200); const comNegocios = await opcoes.json();
  assert.equal(comNegocios.visao, 'calendario'); assert.equal(comNegocios.toque, 'primeiro'); assert.ok(comNegocios.negocios);
  assert.match(comNegocios.moeda, /^[A-Z]{3}$/, 'moeda do projeto');
  assert.equal((await fetch(`${BASE}/relatorio?projeto=teste&campanhas=1&visao=agora`, { headers: { 'x-chave': CHAVE } })).status, 400);
  assert.equal((await fetch(`${BASE}/relatorio?projeto=nao-existe&campanhas=1&dias=1`, { headers: { 'x-chave': CHAVE } })).status, 404, 'projeto inexistente');
  assert.equal((await fetch(url, { method: 'POST', headers: { 'x-chave': CHAVE } })).status, 405, 'endpoint é só GET');
}
// Negócios: configuração explícita, idempotência, rejeição por linha e consulta dos últimos registros.
{
  const atribuicaoUrl = `${BASE}/relatorio?projeto=teste&atribuicao=1`;
  const atribuicaoBody = { conversoes: [], receita: { tipo: 'liquida', unidade: 'contrato', base: 'valor pago' },
    estagios: ['lead', 'fechado', 'perdido'], motivos_perda: ['preço'], maturacao_percentil: 90 };
  const cfg = await fetch(atribuicaoUrl, { method: 'POST', headers: { 'x-chave': CHAVE, 'content-type': 'application/json' }, body: JSON.stringify({ atribuicao: atribuicaoBody }) });
  assert.equal(cfg.status, 200, 'configura estágios para receber negócios');
  const postNegocio = async (body, chave = CHAVE) => fetch(`${BASE}/relatorio?projeto=teste&negocio=1`, { method: 'POST', headers: { 'x-chave': chave, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const negocio = { id: `crm-${run}`, estagio: 'fechado', data: new Date().toISOString().slice(0, 10), receita: 123.45, codigos: [] };
  const prazoAntes = (await (await fetch(atribuicaoUrl, { headers: { 'x-chave': CHAVE } })).json()).guardar_atribuicao_dias;
  if (prazoAntes == null) {
    assert.equal((await postNegocio(negocio)).status, 409, 'atribuição desligada não recebe negócio');
    assert.equal((await fetch(atribuicaoUrl, { method: 'POST', headers: { 'x-chave': CHAVE, 'content-type': 'application/json' }, body: JSON.stringify({ guardar_atribuicao_dias: 730 }) })).status, 200);
  }
  let resp = await postNegocio(negocio); assert.equal(resp.status, 200); assert.equal((await resp.json()).mudou, true);
  // anúncios: sem conta nos segredos, o estado diz desligado e "Puxar agora" responde 409 sem chamar ninguém
  const anuncios = (await (await fetch(atribuicaoUrl, { headers: { 'x-chave': CHAVE } })).json()).anuncios;
  assert.deepEqual([anuncios.meta, anuncios.google], [false, false], 'anúncios desligados sem segredo');
  assert.equal((await fetch(atribuicaoUrl, { method: 'POST', headers: { 'x-chave': CHAVE, 'content-type': 'application/json' }, body: JSON.stringify({ anuncios_puxar: true }) })).status, 409);
  resp = await postNegocio(negocio); assert.equal(resp.status, 200); assert.equal((await resp.json()).mudou, false, 'reenvio idêntico não muda');
  // RM-02: contato junto do negócio e da meta (hash): nada dele volta nem fica gravado, com as conversões desligadas ou não
  const contato = { email: `pessoa-${run}@exemplo.com`, telefone: '11987650001' }, hash = 'c'.repeat(64);
  resp = await postNegocio({ ...negocio, id: `contato-${run}`, ...contato });
  assert.equal(resp.status, 200); assert.ok(!/pessoa-|98765/.test(await resp.text()), 'o contato não volta na resposta');
  assert.equal(await coletar(id('conv'), [view(id('pvconv'), c('/conv')), { tipo: 'goal', pv: id('pvconv'), caminho: c('/conv'), dados: { nome: `lead${run}`, eid: id('eid'), ids: { em: hash } } }]), 204);
  const guardado = await (await fetch(`${BASE}/relatorio?projeto=teste&negocios=1`, { headers: { 'x-chave': CHAVE } })).text() +
    await (await fetch(`${BASE}/relatorio?projeto=teste&dias=1`, { headers: { 'x-chave': CHAVE } })).text();
  assert.ok(guardado.includes(`contato-${run}`) && guardado.includes(`lead${run}`), 'o negócio e a meta foram gravados');
  assert.ok(!guardado.includes(contato.email) && !guardado.includes('11987650001') && !guardado.includes(hash), 'sem o contato nem o hash (gravação: limpar descarta ids, teste-regras)');
  assert.equal((await postNegocio({ ...negocio, id: 'cliente@exemplo.com' })).status, 400);
  // CRM em inglês: nomes de campo e estágio "won" são aceitos
  const ingles = await postNegocio({ id: `en-${run}`, stage: 'Closed Won', close_date: negocio.data, amount: 10, codes: [] });
  assert.equal(ingles.status, 200); assert.equal((await ingles.json()).negocio.estagio, 'fechado');
  assert.equal((await postNegocio({ ...negocio, id: `decl-${run}`, origem_declarada: { campanha: 999999999 } })).status, 400, 'campanha declarada que não existe');
  const lote = await fetch(`${BASE}/relatorio?projeto=teste&negocios=1`, { method: 'POST', headers: { 'x-chave': CHAVE, 'content-type': 'application/json' },
    body: JSON.stringify({ negocios: [{ ...negocio, id: `planilha-${run}` }, { ...negocio, id: 'email@exemplo.com' }] }) });
  assert.equal(lote.status, 200); const resultadoLote = await lote.json();
  assert.equal(resultadoLote.gravados, 1); assert.equal(resultadoLote.rejeitados.length, 1); assert.equal(resultadoLote.rejeitados[0].linha, 2);
  const lista = await fetch(`${BASE}/relatorio?projeto=teste&negocios=1`, { headers: { 'x-chave': CHAVE } });
  assert.equal(lista.status, 200); assert.ok((await lista.json()).negocios.some((n) => n.id === negocio.id));
  const grande = await fetch(`${BASE}/relatorio?projeto=teste&negocios=1`, { method: 'POST', headers: { 'x-chave': CHAVE, 'content-type': 'application/json' },
    body: JSON.stringify({ negocios: Array.from({ length: 201 }, (_, i) => ({ ...negocio, id: `g${i}-${run}` })) }) });
  assert.equal(grande.status, 400, 'lote passa de 200');
  // a chave de resultados (a que fica no CRM) grava negócios, mas não lista nem lê relatório
  const CR = process.env.TEL_CHAVE_RESULTADO;
  if (CR) {
    const gravouCR = await postNegocio({ ...negocio, id: `crm-r-${run}` }, CR);
    assert.equal(gravouCR.status, 200, 'RESULTADO_CHAVE grava');
    assert.deepEqual(Object.keys(await gravouCR.json()).sort(), ['id', 'mudou'], 'e a resposta não devolve o negócio');
    // versão antiga com a chave do CRM: ignorada, sem devolver o que já estava gravado
    await postNegocio({ ...negocio, id: `crm-v-${run}`, updated_at: '2026-12-05T00:00:00Z' }, CR);
    const velhoCR = await (await postNegocio({ ...negocio, id: `crm-v-${run}`, receita: 9, updated_at: '2026-12-01T00:00:00Z' }, CR)).json();
    assert.deepEqual(velhoCR, { id: `crm-v-${run}`, mudou: false, ignorado: 'versao_antiga' });
    // sobrescrever o que veio da API e declarar base completa são da chave do relatório
    assert.equal((await fetch(`${BASE}/relatorio?projeto=teste&negocios=1&sobrescrever=1`, { method: 'POST', headers: { 'x-chave': CR, 'content-type': 'application/json' }, body: JSON.stringify({ negocios: [] }) })).status, 401, 'RESULTADO_CHAVE não sobrescreve');
    assert.equal((await fetch(atribuicaoUrl, { method: 'POST', headers: { 'x-chave': CR, 'content-type': 'application/json' }, body: JSON.stringify({ negocios_completo: null }) })).status, 401, 'nem declara base completa');
    assert.equal((await fetch(`${BASE}/relatorio?projeto=teste&negocios=1`, { headers: { 'x-chave': CR } })).status, 401, 'RESULTADO_CHAVE não lista');
    assert.equal((await fetch(`${BASE}/relatorio?projeto=teste&campanhas=1`, { headers: { 'x-chave': CR } })).status, 401, 'nem lê relatório');
    assert.equal((await fetch(atribuicaoUrl, { method: 'POST', headers: { 'x-chave': CR, 'content-type': 'application/json' }, body: JSON.stringify({ guardar_atribuicao_dias: 30 }) })).status, 401, 'nem altera configuração');
  }
  // a chave de leitura (cliente, painel embutido) só consulta: lista de projetos, relatório e campanhas
  const LE = process.env.TEL_CHAVE_LEITURA;
  if (LE) {
    const ler = (qs, metodo = 'GET') => fetch(`${BASE}/relatorio${qs}`, { method: metodo, headers: { 'x-chave': LE, 'content-type': 'application/json' },
      ...(metodo === 'POST' ? { body: '{"guardar_dias":1}' } : {}) }).then((r) => r.status);
    assert.equal(await ler('?dias=7'), 200, 'leitura lista os projetos');
    assert.equal(await ler('?projeto=teste&dias=7&fonte=direto&disp=celular&caminho=/'), 200, 'lê o relatório com filtros');
    assert.equal(await ler('?projeto=teste&campanhas=1&dias=1&visao=calendario&toque=primeiro'), 200, 'lê as campanhas');
    assert.equal(await ler('?projeto=teste&dias=7&mapa=0'), 200, 'relatório sem mapa (o painel pede assim)');
    assert.equal(await ler('?projeto=teste&dias=7&mapa=1'), 200, 'e o mapa');
    const tipo = (k) => fetch(`${BASE}/relatorio?projeto=teste&dias=1&mapa=0`, { headers: { 'x-chave': k } }).then((r) => r.headers.get('x-chave-tipo'));
    assert.deepEqual([await tipo(LE), await tipo(CHAVE)], ['leitura', 'completa'], 'o painel sabe o que a chave pode');

    for (const qs of ['?projeto=teste&config=1', '?projeto=teste&atribuicao=1', '?projeto=teste&negocios=1', '?projeto=teste&dias=7&exportar=1']) {
      assert.equal(await ler(qs), 403, `leitura não abre ${qs}`);
    }
    for (const qs of ['?projeto=teste', '?projeto=teste&alertas=teste', '?projeto=teste&resultado=1', '?projeto=teste&negocios=1']) {
      assert.equal(await ler(qs, 'POST'), 403, `leitura não grava em ${qs}`);
    }
    assert.equal((await (await fetch(`${BASE}/relatorio?projeto=teste&config=1`, { headers: { 'x-chave': CHAVE } })).json()).guardar_dias !== 1, true, 'e nada mudou');
  }
  // chave de leitura de um projeto só ("teste:chave" no segredo): os outros projetos ficam fechados, inclusive na lista
  const LP = process.env.TEL_CHAVE_LEITURA_PROJETO;
  if (LP) {
    const lerP = (qs, metodo = 'GET') => fetch(`${BASE}/relatorio${qs}`, { method: metodo, headers: { 'x-chave': LP } });
    const lista = await (await lerP('?dias=7')).json();
    assert.deepEqual(lista.map((p) => p.id), ['teste'], 'a lista só traz o projeto da chave');
    assert.equal((await lerP('?projeto=teste&dias=7')).status, 200, 'lê o próprio projeto');
    assert.equal((await lerP('?projeto=teste&campanhas=1&dias=1')).status, 200, 'e as campanhas dele');
    for (const qs of ['?projeto=outro&dias=7', '?projeto=outro&campanhas=1&dias=1']) assert.equal((await lerP(qs)).status, 403, `não lê outro projeto: ${qs}`);
    assert.equal((await lerP('?projeto=teste&config=1')).status, 403, 'continua só leitura');
    assert.equal((await lerP('?projeto=teste', 'POST')).status, 403, 'e não grava');
    assert.equal((await fetch(`${BASE}/relatorio?dias=7`, { headers: { 'x-chave': 'teste:' + LP } })).status, 401, 'o prefixo do projeto não faz parte da chave');
  }
  // SEG-01: matriz de rotas × chaves. Sem chave, chave errada, chave do CRM e chaves de leitura: cada rota só abre
  // para quem deve. Rota nova entra aqui (e no LE do relatorio/index.ts, se for de leitura).
  {
    const rotas = [['?dias=7'], ['?projeto=teste&dias=7&mapa=0'], ['?projeto=teste&dias=7&mapa=1'], ['?projeto=teste&campanhas=1&dias=1'],
      ['?projeto=teste&config=1'], ['?projeto=teste&atribuicao=1'], ['?projeto=teste&negocios=1'], ['?projeto=teste&dias=7&exportar=1'],
      ['?projeto=teste', 'POST'], ['?projeto=teste&atribuicao=1', 'POST'], ['?projeto=teste&alertas=teste', 'POST'],
      ['?projeto=teste&negocio=1', 'POST'], ['?projeto=teste&negocios=1', 'POST'], ['?projeto=teste&resultado=1', 'POST']];
    const status = (k, [qs, metodo = 'GET']) => fetch(`${BASE}/relatorio${qs}`, { method: metodo,
      headers: { ...(k != null && { 'x-chave': k }), 'content-type': 'application/json' }, ...(metodo === 'POST' ? { body: '{}' } : {}) }).then((r) => r.status);
    for (const r of rotas) {
      assert.equal(await status(null, r), 401, `sem chave: ${r.join(' ')}`);
      assert.equal(await status(CHAVE + 'x', r), 401, `chave errada: ${r.join(' ')}`);
      const crm = r[1] === 'POST' && /negocios?=1|resultado=1/.test(r[0]);
      if (CR && !crm) assert.equal(await status(CR, r), 401, `chave do CRM: ${r.join(' ')}`);
    }
    if (LP) for (const qs of ['?projeto=outro&dias=7&mapa=1', '?projeto=outro&dias=7&mapa=0']) assert.equal(await status(LP, [qs]), 403, `leitura de outro projeto: ${qs}`);
    // a configuração pública (o script lê sem chave) não carrega nenhuma chave
    const publica = await (await fetch(`${BASE}/coletar?projeto=teste`)).text();
    for (const k of [CHAVE, CR, LE, LP].filter(Boolean)) assert.ok(!publica.includes(k), 'chave na configuração pública');
  }
  // com negócio gravado, a moeda não muda (os valores antigos passariam a valer em outra moeda)
  const trocaMoeda = await fetch(atribuicaoUrl, { method: 'POST', headers: { 'x-chave': CHAVE, 'content-type': 'application/json' },
    body: JSON.stringify({ atribuicao: { ...atribuicaoBody, receita: { ...atribuicaoBody.receita, moeda: 'EUR' } } }) });
  assert.equal(trocaMoeda.status, 409, 'moeda travada');
  // tipo da receita também travado com negócios (líquida → bruta mudaria o sentido dos valores antigos)
  const trocaTipo = await fetch(atribuicaoUrl, { method: 'POST', headers: { 'x-chave': CHAVE, 'content-type': 'application/json' },
    body: JSON.stringify({ atribuicao: { ...atribuicaoBody, receita: { ...atribuicaoBody.receita, tipo: 'bruta' } } }) });
  assert.equal(trocaTipo.status, 409, 'receita travada');
  // mesma versão (updated_at) com conteúdo diferente: conflito; planilha sem versão só sobrescreve com &sobrescrever=1
  const versionado = { ...negocio, id: `ver-${run}`, updated_at: '2026-12-05T00:00:00Z' };
  assert.equal((await postNegocio(versionado)).status, 200);
  assert.equal((await postNegocio({ ...versionado, receita: 999 })).status, 409, 'mesma versão, outro conteúdo');
  const planilha = (q) => fetch(`${BASE}/relatorio?projeto=teste&negocios=1${q}`, { method: 'POST', headers: { 'x-chave': CHAVE, 'content-type': 'application/json' },
    body: JSON.stringify({ negocios: [{ ...negocio, id: versionado.id, receita: 5 }] }) }).then((r) => r.json());
  assert.deepEqual([(await planilha('')).versionados, (await planilha('&sobrescrever=1')).gravados], [1, 1]);
  // negócio mais velho que o prazo de guarda: recusado (a faxina apagaria)
  assert.equal((await postNegocio({ ...negocio, id: `antigo-${run}`, data: '2015-01-01' })).status, 400, 'fora do prazo');
  // período completo: uma operação à parte, sempre com data final; no lote é recusado (lote com recusa declararia o que não chegou)
  const diaAtras = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const postAtrib = (corpo) => fetch(atribuicaoUrl, { method: 'POST', headers: { 'x-chave': CHAVE, 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  assert.equal((await postAtrib({ negocios_completo: { desde: diaAtras(20), ate: null } })).status, 400, 'sem data final');
  assert.equal((await postAtrib({ negocios_completo: { desde: diaAtras(20), ate: diaAtras(2) } })).status, 200);
  const estadoBase = (await (await fetch(atribuicaoUrl, { headers: { 'x-chave': CHAVE } })).json()).negocios;
  assert.deepEqual([estadoBase.completo_desde, estadoBase.completo_ate], [diaAtras(20), diaAtras(2)]); assert.ok(estadoBase.recebido_em);
  assert.equal((await fetch(`${BASE}/relatorio?projeto=teste&negocios=1`, { method: 'POST', headers: { 'x-chave': CHAVE, 'content-type': 'application/json' },
    body: JSON.stringify({ negocios: [], completo: { desde: diaAtras(20), ate: diaAtras(2) } }) })).status, 400, 'completo no lote');
  // a moeda que a prévia mostrou não é a do projeto: o lote inteiro é recusado
  const loteEsperado = (esperado) => fetch(`${BASE}/relatorio?projeto=teste&negocios=1`, { method: 'POST', headers: { 'x-chave': CHAVE, 'content-type': 'application/json' },
    body: JSON.stringify({ negocios: [{ ...negocio, id: `esp-${run}` }], esperado }) });
  assert.equal((await loteEsperado({ moeda: 'XTS', receita: atribuicaoBody.receita })).status, 409, 'moeda diferente da prévia');
  // x-idioma: en devolve o erro em inglês (o painel em inglês manda); sem ele, português
  const emIngles = await fetch(`${BASE}/relatorio?projeto=teste&negocio=1`, { method: 'POST', headers: { 'x-chave': CHAVE, 'content-type': 'application/json', 'x-idioma': 'en' }, body: JSON.stringify({ ...negocio, id: 'a b' }) });
  assert.match((await emIngles.json()).erro, /^id: use 1 to 100 letters/);
  // limpar a configuração com negócios gravados também é recusado (seria trocar a definição da receita em dois passos)
  assert.equal((await postAtrib({ atribuicao: {} })).status, 409, 'receita travada ao limpar');
  // corpo grande sem Content-Length (enviado aos pedaços): para no primeiro MB
  const pedaco = new TextEncoder().encode(' '.repeat(256 * 1024));
  const corpoPartes = new ReadableStream({ start(c) { for (let i = 0; i < 5; i++) c.enqueue(pedaco); c.close(); } });
  const enorme = await fetch(`${BASE}/relatorio?projeto=teste&negocios=1`, { method: 'POST', headers: { 'x-chave': CHAVE, 'content-type': 'application/json' }, body: corpoPartes, duplex: 'half' });
  assert.ok([400, 413].includes(enorme.status), 'corpo de mais de 1 MB recusado: ' + enorme.status);
  assert.equal((await postNegocio({ ...negocio, id: `velho-${run}`, receita: 1, amount: 2 })).status, 400, 'mesmo campo em duas línguas com valores diferentes');
}
const v = await pedir(`dias=1&caminho=${encodeURIComponent(c('/v2'))}`);
assert.equal(v.resumo.sessoes, 3, 'o robô não entrou');
const fontes = Object.fromEntries(v.fontes.map((x) => [x.fonte + '/' + x.meio, x]));
assert.equal(fontes['instagram/social'].sessoes, 2, 'navegador do Instagram + utm_source=ig');
assert.equal(fontes['google/pago'].sessoes, 1, 'gclid vence o site anterior');
assert.equal(v.campanhas[0].campanha, `camp${run}`);
assert.equal(v.goals[0].nome, `meta${run}`); assert.equal(+v.goals[0].valor, 25);
assert.equal(v.resumo.conversoes, 1);
assert.ok(v.resumo.visitantes >= 1, 'visitante do dia calculado');
assert.equal(+v.vitals.inp_p75_ms, 180);
assert.ok(v.anterior && 'sessoes' in v.anterior, 'resumo do período anterior');
assert.equal((await pedir(`dias=1&caminho=${encodeURIComponent(c('/v2'))}&fonte=instagram`)).resumo.sessoes, 2, 'filtro de fonte');
const desde = new Date(Date.now() - 3600e3).toISOString(), ate = new Date(Date.now() + 600e3).toISOString();   // folga para relógio local atrasado
assert.equal((await pedir(`desde=${desde}&ate=${ate}&caminho=${encodeURIComponent(c('/v2'))}`)).resumo.sessoes, 3, 'período livre');
assert.equal((await fetch(`${BASE}/relatorio?projeto=teste&desde=x`, { headers: { 'x-chave': CHAVE } })).status, 400);

// IP inventado nos cabeçalhos não pode criar visitantes novos (nem fugir do limite).
// Só no Supabase hospedado: quem garante o cf-connecting-ip é a Cloudflare, que não existe no Supabase local.
if (!/\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) {
  const uaIp = CHROME + ' ip' + run;
  for (const [i, ipFalso] of ['10.0.0.1', '10.0.0.2'].entries())
    assert.equal(await coletar(id('sessaoi' + i), [v2(id('pvi' + i), c('/ip'), {})],
      { ua: uaIp, extra: { 'x-forwarded-for': ipFalso, 'x-real-ip': ipFalso } }), 204);
  // o cf-connecting-ip (o que a coleta usa) a própria Cloudflare recusa quando vem do cliente
  assert.equal(await coletar(id('sessaoj'), [], { extra: { 'cf-connecting-ip': '10.0.0.3' } }), 403, 'Cloudflare barra IP inventado');
  assert.equal((await pedir(`dias=1&caminho=${encodeURIComponent(c('/ip'))}`)).resumo.visitantes, 1, 'IP falso foi ignorado');
}

// Servidor próprio (servidor/, TEL_SERVIDOR=1): o IP vem da conexão; nenhum cabeçalho inventado cria visitante novo.
if (process.env.TEL_SERVIDOR) {
  const uaIp = CHROME + ' ipvps' + run;
  for (const [i, extra] of [{ 'x-forwarded-for': '10.0.0.1' }, { 'x-real-ip': '10.0.0.2' }, { 'cf-connecting-ip': '10.0.0.3' }].entries())
    assert.equal(await coletar(id('sessaov' + i), [v2(id('pvv' + i), c('/ipvps'), {})], { ua: uaIp, extra }), 204);
  assert.equal((await pedir(`dias=1&caminho=${encodeURIComponent(c('/ipvps'))}`)).resumo.visitantes, 1, 'IP falso foi ignorado');
}

// identificação desligada (padrão): o servidor ignora "pessoa"
assert.equal(await coletar(id('sessaom'), [v2(id('pvm1'), c('/pessoa-off'), {})], { pessoa: 'p' + run + 'off' }), 204);
assert.equal((await pedir(`dias=1&caminho=${encodeURIComponent(c('/pessoa-off'))}`)).pessoas, null, 'desligada: ninguém identificado');

// limite: um visitante mandando 240 eventos no mesmo minuto (limite padrão 200) é barrado
const lote = [...Array(60)].map(() => ({ tipo: 'evento', pv: id('pvz1'), caminho: c('/limite'), dados: { nome: 'spam' } }));
const ua = CHROME + ' limite' + run, status = [];
for (let i = 0; i < 4; i++) status.push(await coletar(id('sessaoz'), lote, { ua }));
assert.deepEqual(status, [204, 204, 204, 429], 'quarto lote passa do limite');

// ---- configurações (aba do painel): salvar, validar e o servidor obedecer ----
const cfgUrl = `${BASE}/relatorio?projeto=teste`;
const atribUrl = `${cfgUrl}&atribuicao=1`;
const atribReq = (corpo) => fetch(atribUrl, { method: corpo ? 'POST' : 'GET', headers: { 'x-chave': CHAVE, 'content-type': 'application/json' }, body: corpo && JSON.stringify(corpo) });
const atribuicaoOriginal = await (await atribReq()).json();
assert.ok(Object.hasOwn(atribuicaoOriginal, 'guardar_atribuicao_dias'));
assert.equal((await atribReq({ guardar_atribuicao_dias: 29 })).status, 400, 'prazo de retenção abaixo do mínimo');
// mesma definição de receita do bloco dos negócios (tipo, unidade e base): com negócio gravado, mudar é recusado (409)
const atribuicaoTeste = { conversoes: [`lead${run}`], receita: { tipo: 'liquida', unidade: 'contrato', base: 'valor pago' }, estagios: ['lead', 'fechado', 'perdido'], motivos_perda: [], maturacao_percentil: 80 };
assert.equal((await atribReq({ atribuicao: { ...atribuicaoTeste, estagios: ['lead'] } })).status, 400, 'atribuição inválida');
assert.equal((await atribReq({ atribuicao: atribuicaoTeste, guardar_atribuicao_dias: 730 })).status, 400, 'uma operação por POST');
assert.equal((await atribReq({ atribuicao: atribuicaoTeste })).status, 200);
assert.equal((await atribReq({ guardar_atribuicao_dias: 730 })).status, 200);
const novaCampanha = await (await atribReq({ campanha: { canal: 'social', nome: 'E2E', utm_campaign: `e2e${run}`, inicio: '2026-01-01' } })).json();
assert.ok(novaCampanha.campanha.id, 'campanha criada é devolvida com id');
assert.equal((await atribReq({ campanha: { ...novaCampanha.campanha, canal: 'busca' } })).status, 400, 'canal não pode mudar');
const lancamento = await (await atribReq({ investimento: { campanha: novaCampanha.campanha.id, inicio: '2026-01-01', fim: '2026-01-02', valor: 10, lancado_por: 'Teste', chave: `lanc${run}` } })).json();
assert.ok(lancamento.investimento.id);
const inv = { campanha: novaCampanha.campanha.id, inicio: '2026-01-01', fim: '2026-01-02', valor: 10, lancado_por: 'Teste', chave: `lanc${run}` };
const idempotente = await (await atribReq({ investimento: inv })).json();
assert.equal(idempotente.investimento.id, lancamento.investimento.id, 'reenvio igual devolve o mesmo lançamento');
assert.equal((await atribReq({ investimento: { ...inv, valor: 99 } })).status, 409, 'mesma chave, outro valor: conflito');
assert.equal((await atribReq({ investimento: { ...inv, chave: undefined } })).status, 400, 'sem chave');
assert.equal((await atribReq({ investimento: { ...inv, valor: null, chave: `nulo${run}` } })).status, 400, 'valor null não vira zero');
const cfgReq = (corpo) => fetch(corpo ? cfgUrl : cfgUrl + '&config=1', {
  method: corpo ? 'POST' : 'GET', headers: { 'x-chave': CHAVE, 'content-type': 'application/json' }, body: corpo && JSON.stringify(corpo) });
const original = await (await cfgReq()).json();
assert.equal(typeof original.config.cliques, 'boolean');
assert.equal((await cfgReq({ origens: ['site-sem-protocolo.com'] })).status, 400, 'domínio inválido');
assert.equal((await cfgReq({ guardar_dias: 0 })).status, 400, 'dias inválidos');
assert.equal((await fetch(cfgUrl, { method: 'POST', headers: { 'x-chave': 'errada' }, body: '{}' })).status, 401);
assert.equal((await cfgReq({ alertas: { webhook: 'hooks.sem-protocolo.com' } })).status, 400, 'webhook inválido');
assert.equal((await cfgReq({ alertas: { webhook: 'http://169.254.169.254/latest/meta-data' } })).status, 400, 'webhook para os metadados da nuvem');
assert.equal(typeof original.alertas, 'object', 'config devolve os alertas (só com a chave)');
// passos do funil (auditoria F03/F04): lista em ordem, sem vazio nem repetido; [] volta a deduzir
assert.deepEqual(original.funil, [], 'sem passos declarados');
for (const ruim of [['a', 'a'], [''], 'a', Array.from({ length: 21 }, (_, i) => `p${i}`)]) assert.equal((await cfgReq({ funil: ruim })).status, 400, `funil ${JSON.stringify(ruim).slice(0, 30)}`);
assert.deepEqual((await (await cfgReq({ funil: [' tour ', 'planta'] })).json()).funil, ['tour', 'planta']);
assert.deepEqual((await (await cfgReq({ funil: [] })).json()).funil, []);
// RM-02: sem chaves nos segredos, a configuração diz que nenhuma plataforma está ligada; a opção salva e volta
assert.deepEqual([original.conversoes.meta, original.conversoes.google, original.config.conversoes], [false, false, false]);
assert.equal((await (await cfgReq({ config: { ...original.config, conversoes: true } })).json()).config.conversoes, true);
assert.equal((await (await cfgReq({ config: original.config })).json()).config.conversoes, false);
assert.equal(JSON.stringify(await (await fetch(`${BASE}/coletar?projeto=teste`)).json()).includes('webhook'), false, 'webhook nunca vai para a coleta pública');
// webhook de mentira nesta máquina: guarda o que chegar
const recebidos = [];
const ouvinte = process.env.TEL_ALERTAS && createServer(async (req, res) => {
  let b = ''; for await (const x of req) b += x;
  recebidos.push(JSON.parse(b)); res.end('ok');
});
// 127.0.0.1 é recusado (SSRF), também depois de resolver o nome: vai o IP de rede desta máquina (rede interna, que o
// servidor do teste libera com WEBHOOK_REDE_INTERNA=1)
const ipDaRede = () => Object.values(networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal)?.address ?? hostname();
const hostAlertas = process.env.TEL_ALERTAS === '1' ? ipDaRede() : process.env.TEL_ALERTAS;
if (ouvinte) await new Promise((r) => ouvinte.listen(0, '0.0.0.0', r));
try {
  if (ouvinte) {
    assert.equal((await cfgReq({ alertas: { webhook: `http://${hostAlertas}:${ouvinte.address().port}/gancho`, painel: 'https://painel.invalid/' } })).status, 200);
    const t = await fetch(cfgUrl + '&alertas=teste', { method: 'POST', headers: { 'x-chave': CHAVE } });
    assert.equal(t.status, 200, 'teste do webhook');
    assert.equal(recebidos.at(-1).teste, true); assert.match(recebidos.at(-1).text, /teste/);
  }
  // limita os domínios do "teste" a um só e desliga cliques e metas (tudo é devolvido no finally)
  const OK = 'https://permitido.teste';
  const salvo = await (await cfgReq({ origens: [OK], config: { ...original.config, cliques: false, metas: false, identificar: 'id' } })).json();
  assert.deepEqual(salvo.origens, [OK]);
  assert.equal(salvo.config.cliques, false); assert.equal(salvo.config.identificar, 'id');
  await new Promise((r) => setTimeout(r, 61_000));   // a coleta relê as configurações a cada minuto
  const publica = await (await fetch(`${BASE}/coletar?projeto=teste`)).json();
  assert.equal(publica.cliques, false, 'script do site recebe a config');
  assert.equal(typeof publica.guardar_dias, 'number', 'página de transparência recebe por quantos dias os dados ficam');
  const S = id('sessaoc'), pv = id('pvcfg1'), cam = c('/config');
  assert.equal(await coletar(S, [], { origem: 'https://golpe.invalid' }), 403, 'origem não cadastrada');
  assert.equal(await coletar(S, [v2(pv, cam, {}),
    { tipo: 'clique', pv, caminho: cam, dados: { alvo: 'Botão', tag: 'button' } },
    { tipo: 'goal', pv, caminho: cam, dados: { nome: `metacfg${run}` } }], { origem: OK }), 204);
  const rc = await pedir(`dias=1&caminho=${encodeURIComponent(cam)}`);
  assert.equal(rc.resumo.sessoes, 1, 'a visita entra');
  assert.equal(rc.cliques.length, 0, 'clique desligado não foi gravado');
  assert.equal(rc.goals.length, 0, 'meta desligada não foi gravada');
  // identificação ligada: lote com "pessoa" (quem consentiu) aparece em "pessoas"; código inválido é ignorado
  assert.equal(await coletar(id('sessaok'), [v2(id('pvk1'), c('/pessoa'), {})], { pessoa: 'p' + run + 'abc', origem: OK }), 204);
  assert.equal(await coletar(id('sessaol'), [v2(id('pvl1'), c('/pessoa'), {})], { pessoa: 'Inválido!', origem: OK }), 204);
  assert.deepEqual((await pedir(`dias=1&caminho=${encodeURIComponent(c('/pessoa'))}`)).pessoas, { pessoas: 1, voltaram: 0, visitas_reconhecidas: 1 });
  if (ouvinte) {
    // erro novo em 3 visitas: a própria coleta verifica e avisa (depois de responder), uma vez só
    const msg = `TypeError: alerta ${run}`;
    const erroEm = async (i) => {
      assert.equal(await coletar(id('sessaoal' + i), [{ tipo: 'erro', pv: id('pval' + i), caminho: c('/alerta'), dados: { msg, fonte: 'app.js:9' } }], { origem: OK }), 204);
      await new Promise((r) => setTimeout(r, 1500));   // a verificação roda depois da resposta
    };
    const doErro = () => recebidos.flatMap((r) => r.alertas ?? []).filter((a) => a.regra === 'erro' && a.mensagem === msg);
    await erroEm(1); await erroEm(2);
    assert.equal(doErro().length, 0, 'em 2 visitas ainda não avisa');
    await erroEm(3);
    assert.equal(doErro().length, 1, 'na 3ª visita avisa');
    await erroEm(4);
    assert.equal(doErro().length, 1, 'e não repete enquanto o erro continuar');
    assert.ok(doErro()[0].n >= 3); assert.equal(doErro()[0].link, 'https://painel.invalid/?projeto=teste#qualidade');
    assert.ok(recebidos.some((r) => r.text.includes(msg) && r.content === r.text), 'texto pronto para Slack e Discord');
  }
} finally {
  // uma operação por POST: prazo e atribuição em dois pedidos
  await atribReq({ guardar_atribuicao_dias: atribuicaoOriginal.guardar_atribuicao_dias });
  await atribReq({ atribuicao: atribuicaoOriginal.atribuicao ?? {} });
  await cfgReq({ origens: original.origens, config: original.config, ...(ouvinte ? { alertas: original.alertas } : {}) });   // devolve como estava
  ouvinte?.close();
}
console.log('ok — relatório confere');
