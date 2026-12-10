// Testa as migrações e o relatório num Postgres de verdade rodando dentro do Node (PGlite), sem Supabase.
// Uso: npm i -D @electric-sql/pglite && node teste-sql.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const PASTA = new URL('./supabase/migrations/', import.meta.url);
const db = new PGlite();
await db.exec('create role anon; create role authenticated;');   // papéis que o Supabase já tem
for (const f of readdirSync(PASTA).filter((f) => f.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(f, PASTA), 'utf8'));

const um = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const porteiro = (proj, ip, ua, n = 1) => um('select * from porteiro($1,$2,$3,$4,200,1000)', [proj, ip, ua, n]);

// ---- porteiro: código do visitante e limite ----
const a = await porteiro('teste', '1.1.1.1', 'Chrome');
assert.equal((await porteiro('teste', '1.1.1.1', 'Chrome')).visitante, a.visitante, 'mesmo dia, mesma pessoa = mesmo código');
assert.notEqual((await porteiro('teste', '2.2.2.2', 'Chrome')).visitante, a.visitante, 'outro IP');
assert.notEqual((await porteiro('meu-site', '1.1.1.1', 'Chrome')).visitante, a.visitante, 'outro projeto');
assert.match(a.visitante, /^[0-9a-f]{16}$/);
assert.equal(a.liberado, true);
assert.equal((await porteiro('teste', '3.3.3.3', 'X', 150)).liberado, true);
assert.equal((await porteiro('teste', '3.3.3.3', 'X', 60)).liberado, false, 'passou de 200 eventos/min do visitante');
assert.equal((await porteiro('teste', '3.3.3.3', 'Y', 10)).liberado, true, 'outro navegador no mesmo IP passa');
for (let i = 0; i < 10; i++) await porteiro('teste', '4.4.4.4', 'ua' + i, 100);
assert.equal((await porteiro('teste', '4.4.4.4', 'novo', 1)).liberado, false, 'passou de 1000/min no mesmo IP');
assert.equal((await um('select count(*)::int n from sais')).n, 1);

// virada do dia: sal novo, o antigo some, código muda, dado vencido é apagado
await db.exec(`insert into eventos (projeto, sessao, tipo, caminho, criado) values ('teste','velha00001','view','/', now() - interval '500 days')`);
await db.exec(`update sais set dia = dia - 1`);
const b = await porteiro('teste', '1.1.1.1', 'Chrome');
assert.notEqual(b.visitante, a.visitante, 'dia novo, código novo');
assert.equal((await um('select count(*)::int n from sais')).n, 1, 'sal de ontem apagado');
assert.equal((await um(`select count(*)::int n from eventos where sessao = 'velha00001'`)).n, 0, 'evento com mais de 400 dias apagado');

// ---- relatório ----
const ins = (sessao, pv, tipo, caminho, dados, extra = {}) => db.query(
  `insert into eventos (projeto, sessao, pv, tipo, caminho, dados, visitante, criado) values ('teste',$1,$2,$3,$4,$5,$6, coalesce($7::timestamptz, now()))`,
  [sessao, pv, tipo, caminho, JSON.stringify(dados), extra.vis ?? null, extra.quando ?? null]);
// v1 (sem fonte, utm como texto) — como os dados que já existem
await ins('v1sessao01', 'pv1a000001', 'view', '/', { ref: 'direto', utm: '', disp: 'celular' });
await ins('v1sessao02', 'pv1b000001', 'view', '/', { ref: 'google.com', utm: 'instagram', disp: 'computador' });
// v2
await ins('v2sessao01', 'pv2a000001', 'view', '/', { fonte: 'instagram', meio: 'social', campanha: 'black', disp: 'celular' }, { vis: 'aaaa' });
await ins('v2sessao01', 'pv2a000001', 'tempo', '/', { ativo_s: 10, lcp: 1800, inp: 120, cls: 0.02 });
await ins('v2sessao01', 'pv2a000002', 'view', '/precos', { fonte: 'direto', meio: 'direto', disp: 'celular' }, { vis: 'aaaa' });
await ins('v2sessao01', 'pv2a000002', 'goal', '/precos', { nome: 'compra', props: { valor: 99.9 } });
await ins('v2sessao02', 'pv2b000001', 'view', '/', { fonte: 'google', meio: 'busca', campanha: '', disp: 'computador' }, { vis: 'bbbb' });
await ins('v2sessao02', 'pv2b000001', 'tempo', '/', { ativo_s: 30, lcp: 3200, inp: 400, cls: 0.3 });
await ins('v2sessao02', 'pv2b000001', 'goal', '/', { nome: 'compra', props: { valor: 50 } });
await ins('v2sessao02', 'pv2b000001', 'evento', '/', { nome: 'cupom invalido', props: { codigo: 'X' } });
await ins('antiga0001', 'pvantigo01', 'view', '/', { fonte: 'google', disp: 'celular' }, { vis: 'cccc', quando: new Date(Date.now() - 40 * 864e5).toISOString() });

const rel = async (filtros = {}) => (await um(
  `select relatorio('teste', now() - interval '30 days', now() + interval '1 minute', $1, $2, $3) r`,
  [filtros.caminho ?? null, filtros.fonte ?? null, filtros.disp ?? null])).r;
const r = await rel();
assert.equal(r.resumo.sessoes, 4);
assert.equal(r.resumo.visualizacoes, 5);
assert.equal(r.resumo.visitantes, 2, 'só eventos v2 têm visitante');
assert.equal(r.resumo.conversoes, 2);
assert.equal(+r.resumo.taxa_conversao, 50);
assert.equal(r.anterior.sessoes, 1, 'período anterior (30-60 dias atrás) tem a visita antiga');
// a mesma fonte pode vir em mais de uma linha (meio diferente; v1 não tem meio)
const fonte = (f) => r.fontes.filter((x) => x.fonte === f)
  .reduce((s, x) => ({ sessoes: s.sessoes + x.sessoes, conversoes: s.conversoes + x.conversoes }), { sessoes: 0, conversoes: 0 });
assert.equal(fonte('instagram').sessoes, 2, 'v1 (utm texto) + v2');
assert.equal(fonte('direto').sessoes, 1, 'v1 com ref "direto"');
assert.equal(fonte('google').conversoes, 1);
assert.deepEqual(r.campanhas.map((c) => c.campanha), ['black']);
const g = r.goals.find((x) => x.nome === 'compra');
assert.equal(g.sessoes, 2); assert.equal(+g.valor, 149.9); assert.equal(+g.taxa, 50);
assert.equal(r.eventos[0].nome, 'cupom invalido');
assert.equal(+r.vitals.inp_p75_ms, 330, 'p75 de 120 e 400');
assert.equal(+r.vitals.lcp_p75_ms, 2850);
assert.ok(r.paginas.find((p) => p.caminho === '/').inp_p75_ms != null);
assert.equal(r.funil[0].sessoes, 4);
assert.ok(r.por_dia.length >= 1 && r.por_dia.at(-1).visitantes === 2);

const ri = await rel({ fonte: 'instagram' });
assert.equal(ri.resumo.sessoes, 2, 'filtro de fonte');
assert.equal(ri.resumo.visualizacoes, 3, 'a visita do instagram inteira, inclusive /precos');
assert.equal((await rel({ disp: 'computador' })).resumo.sessoes, 2, 'filtro de aparelho');
const rp = await rel({ caminho: '/precos' });
assert.equal(rp.resumo.sessoes, 1, 'filtro de página = visitas que passaram por /precos');
assert.equal(rp.resumo.visualizacoes, 2, 'a visita inteira (/ e /precos)');
assert.equal(rp.fontes[0].fonte, 'instagram', 'origem continua a da entrada, não "direto"');
assert.equal(rp.goals[0].sessoes, 1);
// meta de visita cuja página abriu antes do período não entra (taxa nunca passa de 100%)
await ins('foraperiod', 'pvfora0001', 'goal', '/', { nome: 'compra' });
assert.equal((await rel()).goals.find((x) => x.nome === 'compra').sessoes, 2);
// período só com dados da v1: visitantes "sem dado", não zero
const v1 = (await um(`select relatorio('teste', now() - interval '30 days', now() + interval '1 minute', null, 'direto', null) r`)).r;
assert.equal(v1.resumo.sessoes, 1); assert.equal(v1.resumo.visitantes, null);
// v1 sem código de visitante: "sem dado" (null), não 0; direto da v1 ganha meio "direto"
const dv1 = r.fontes.find((x) => x.fonte === 'direto');
assert.equal(dv1.visitantes, null); assert.equal(dv1.meio, 'direto');

// ---- diagnóstico: entrada, funil por entrada, tempo entre passos, campos, aparelho/rede, n das seções ----
const seg = (s) => new Date(Date.now() - 3600e3 + s * 1000).toISOString();
// d1 entra por /agendar, faz os 3 passos (20 s e 40 s entre eles) e converte; d2 entra por /, para no 2º campo
await ins('diag000001', 'pvdiag0001', 'view', '/agendar', { fonte: 'direto', meio: 'direto', disp: 'celular', rede: '4g' }, { vis: 'dddd', quando: seg(0) });
await ins('diag000001', 'pvdiag0001', 'tempo', '/agendar', { ativo_s: 60, lcp: 1000, secoes: { horarios: 12 } }, { quando: seg(1) });
await ins('diag000001', 'pvdiag0001', 'etapa', '/agendar', { nome: 'abriu', ordem: 1, seg: 1 }, { quando: seg(1) });
await ins('diag000001', 'pvdiag0001', 'etapa', '/agendar', { nome: 'horario', ordem: 2, seg: 21 }, { quando: seg(30) });
await ins('diag000001', 'pvdiag0001', 'campo', '/agendar', { campo: 'nome', acao: 'foco' }, { quando: seg(30) });
await ins('diag000001', 'pvdiag0001', 'campo', '/agendar', { campo: 'email', acao: 'foco' }, { quando: seg(35) });
await ins('diag000001', 'pvdiag0001', 'campo', '/agendar', { campo: 'email', acao: 'erro', erro: 'typeMismatch' }, { quando: seg(40) });
await ins('diag000001', 'pvdiag0001', 'etapa', '/agendar', { nome: 'enviou', ordem: 3, seg: 61 }, { quando: seg(61) });
await ins('diag000001', 'pvdiag0001', 'goal', '/agendar', { nome: 'agendou' }, { quando: seg(61) });
await ins('diag000002', 'pvdiag0002', 'view', '/', { fonte: 'direto', meio: 'direto', disp: 'celular', rede: '3g' }, { vis: 'eeee', quando: seg(0) });
await ins('diag000002', 'pvdiag0003', 'view', '/agendar', { fonte: 'direto', meio: 'direto', disp: 'celular', rede: '3g' }, { vis: 'eeee', quando: seg(5) });
await ins('diag000002', 'pvdiag0003', 'tempo', '/agendar', { ativo_s: 30 }, { quando: seg(6) });
await ins('diag000002', 'pvdiag0003', 'etapa', '/agendar', { nome: 'abriu', ordem: 1, seg: 6 }, { quando: seg(6) });
await ins('diag000002', 'pvdiag0003', 'etapa', '/agendar', { nome: 'horario', ordem: 2, seg: 46 }, { quando: seg(46) });
await ins('diag000002', 'pvdiag0003', 'campo', '/agendar', { campo: 'nome', acao: 'foco' }, { quando: seg(50) });
await ins('diag000002', 'pvdiag0003', 'campo', '/agendar', { campo: 'email', acao: 'foco' }, { quando: seg(55) });
await ins('diag000002', 'pvdiag0003', 'clique', '/agendar', { alvo: 'WhatsApp', tag: 'a', destino: 'wa.me' }, { quando: seg(56) });
// a mesma visita antiga (período anterior) chegou ao campo "nome": vem em campos_anterior, para comparar
await ins('antiga0001', 'pvantigo01', 'campo', '/', { campo: 'nome', acao: 'foco' }, { quando: new Date(Date.now() - 40 * 864e5).toISOString() });
const d = await rel();
assert.deepEqual(d.entradas.find((x) => x.entrada === '/agendar'), { entrada: '/agendar', sessoes: 1, conversoes: 1 });
const fe = (entrada, etapa) => d.funil_por_entrada.find((x) => x.entrada === entrada && x.etapa === etapa)?.sessoes;
assert.equal(fe('/agendar', 'enviou'), 1); assert.equal(fe('/', 'horario'), 1); assert.equal(fe('/', 'enviou'), undefined);
const te = Object.fromEntries(d.tempo_etapas.map((x) => [x.etapa, x]));
assert.equal(+te.horario.mediana_s, 30, 'mediana de 20 s e 40 s'); assert.equal(te.horario.n, 2);
assert.equal(te.abriu, undefined, 'primeiro passo não tem anterior');
assert.equal(+te.enviou.mediana_s, 40, 'pelo relógio do navegador, não pela chegada do lote');
const ca = Object.fromEntries(d.campos.map((x) => [x.campo, x]));
assert.deepEqual([ca.nome.chegaram, ca.email.chegaram, ca.email.erros], [2, 2, 1]);
assert.equal(ca.email.pararam, 1, 'd2 parou no email; d1 converteu e não conta'); assert.equal(ca.nome.pararam, 0);
assert.deepEqual(d.campos_erros, [{ caminho: '/agendar', campo: 'email', erro: 'typeMismatch', n: 1 }], 'o tipo da recusa, nunca o valor');
assert.deepEqual(d.campos_anterior.map((x) => [x.caminho, x.campo, x.chegaram]), [['/', 'nome', 1]], 'formulário do período anterior');
assert.ok(!d.campos.some((x) => x.caminho === '/'), 'o campo antigo não entra no período atual');
const ap = d.por_aparelho.find((x) => x.dispositivo === 'celular' && x.rede === '4g');
assert.deepEqual([ap.sessoes, ap.conversoes, +ap.lcp_p75_ms], [1, 1, 1000]);
const sec = d.secoes.find((x) => x.secao === 'horarios');
assert.deepEqual([sec.viram, sec.aberturas, +sec.alcance], [1, 2, 50], 'alcance com o n por trás');
assert.equal(d.cliques.find((x) => x.alvo === 'WhatsApp').destino, 'wa.me');

// ---- CRM, mapa de calor, fuso/idioma, props dos acontecimentos, modo ----
await db.exec(`update eventos set dados = dados || '{"fuso":"America/Sao_Paulo","idioma":"pt-BR"}' where sessao = 'diag000001' and tipo = 'view'`);
await ins('diag000001', 'pvdiag0001', 'clique', '/agendar', { alvo: 'dia', tag: 'button', x: 40.6, y: 515, h: 2000 }, { quando: seg(10) });
await ins('diag000001', 'pvdiag0001', 'clique', '/agendar', { alvo: '(fora de botão)', tag: '', x: 40.2, y: 501, h: 2200 }, { quando: seg(11) });
await ins('diag000001', 'pvdiag0001', 'evento', '/agendar', { nome: 'viu-dia', props: { livres: '1-2' } }, { quando: seg(12) });
await ins('diag000002', 'pvdiag0003', 'evento', '/agendar', { nome: 'viu-dia', props: { livres: '1-2' } }, { quando: seg(52) });
// o CRM avisa: a visita d1 virou contrato de 5000; repetir troca o valor em vez de duplicar; visita que não existe = false
const resultado = (sessao, nome, props) => um('select registrar_resultado($1,$2,$3,$4) ok', ['teste', sessao, nome, JSON.stringify(props)]);
assert.equal((await resultado('diag000001', 'contrato', { valor: 4000 })).ok, true);
assert.equal((await resultado('diag000001', 'contrato', { valor: 5000 })).ok, true);
assert.equal((await resultado('naoexiste01', 'contrato', { valor: 1 })).ok, false);
const m = await rel();
const ct = m.goals.find((x) => x.nome === 'contrato');
assert.deepEqual([ct.vezes, +ct.valor], [1, 5000], 'sem duplicar');
assert.equal((await um(`select criado <= now() - interval '50 minutes' ok from eventos where tipo = 'goal' and dados->>'nome' = 'contrato'`)).ok, true, 'conta na hora da visita');
assert.equal(+m.valor_por_fonte.find((x) => x.fonte === 'direto' && x.meio === 'direto').valor, 5000);
assert.deepEqual(m.localidade.find((x) => x.fuso === 'America/Sao_Paulo'), { fuso: 'America/Sao_Paulo', idioma: 'pt-BR', sessoes: 1, conversoes: 1 });
const cel = m.mapa_calor.filter((x) => x.caminho === '/agendar' && x.disp === 'celular');
assert.deepEqual(cel.map((x) => [+x.x, +x.y, x.n]), [[40, 500, 2]], 'os dois cliques caem na mesma célula');
assert.equal(+m.alturas.find((x) => x.caminho === '/agendar').altura, 2100);
assert.deepEqual(m.eventos_props.find((x) => x.nome === 'viu-dia'), { nome: 'viu-dia', campo: 'livres', valor: '1-2', vezes: 2, sessoes: 2 });
assert.deepEqual(m.config, {}); assert.equal(m.site, 'https://teste.invalid');

// duas coletas no primeiro instante do dia: só uma faz a faxina
await db.exec(`update sais set dia = dia - 1`);
await Promise.all([porteiro('teste', '9.9.9.9', 'A'), porteiro('teste', '9.9.9.8', 'B')]);
assert.equal((await um('select count(*)::int n from sais')).n, 1);

// ---- alertas: três gatilhos, guarda de volume e silêncio até a condição limpar ----
{
  await db.exec(`insert into projetos (id, nome, origens) values ('alerta', 'Alertas', '{}'), ('pouco', 'Pouco', '{}')`);
  const verificar = async (p = 'alerta', intervalo = '0') => (await um('select alertas_verificar($1, $2::interval) r', [p, intervalo])).r;
  const gerar = (sql) => db.exec(`insert into eventos (projeto, sessao, pv, tipo, caminho, dados, criado) ${sql}`);
  assert.equal(await verificar(), null, 'sem webhook não verifica');
  await db.exec(`update projetos set alertas = '{"webhook":"https://hooks.exemplo/abc","painel":"https://painel.exemplo/"}' where id in ('alerta', 'pouco')`);
  const vazio = await verificar('alerta', '1 hour');
  assert.deepEqual(vazio, { webhook: 'https://hooks.exemplo/abc', painel: 'https://painel.exemplo/', alertas: [] });
  assert.equal(await verificar('alerta', '1 hour'), null, 'no máximo 1x por hora');

  // conversão: 200 visitas com 20% antes, 200 com 5% agora
  await gerar(`select 'alerta', 'ant' || g, 'pvant' || g, 'view', '/', '{}', now() - interval '10 days' + g * interval '1 minute' from generate_series(1, 200) g`);
  await gerar(`select 'alerta', 'ant' || g, 'pvant' || g, 'goal', '/', '{"nome":"compra"}', now() - interval '10 days' + g * interval '1 minute' from generate_series(1, 40) g`);
  await gerar(`select 'alerta', 'agr' || g, 'pvagr' || g, 'view', '/', '{}', now() - interval '3 days' + g * interval '1 minute' from generate_series(1, 200) g`);
  await gerar(`select 'alerta', 'agr' || g, 'pvagr' || g, 'goal', '/', '{"nome":"compra"}', now() - interval '3 days' + g * interval '1 minute' from generate_series(1, 10) g`);
  // velocidade: /lenta acima de 2,5 s nas duas metades; /melhorou só na primeira (não é sustentado)
  const lcp = (cam, n, dias, ms) => gerar(`select 'alerta', 'l' || md5('${cam}${dias}' || g), 'p' || md5('${cam}${dias}' || g), 'tempo', '${cam}',
    '{"lcp":${ms}}', now() - interval '${dias} days' + g * interval '1 minute' from generate_series(1, ${n}) g`);
  await lcp('/lenta', 20, 10, 1500); await lcp('/lenta', 40, 5, 4000); await lcp('/lenta', 40, 2, 3500);
  await lcp('/melhorou', 40, 5, 4000); await lcp('/melhorou', 40, 2, 1200);
  await lcp('/pouca', 10, 5, 9000); await lcp('/pouca', 10, 2, 9000);
  // erros: novo em 3 visitas (alerta); antigo e raro (não)
  const erro = (msg, sessoes, dias) => gerar(`select 'alerta', 'e' || md5('${msg}${dias}' || g), null, 'erro', '/checkout',
    '{"msg":"${msg}","fonte":"app.js:1"}', now() - interval '${dias} days' from generate_series(1, ${sessoes}) g`);
  await erro('TypeError: novo', 3, 1); await erro('velho', 1, 20); await erro('velho', 5, 1); await erro('raro', 2, 1);

  const r1 = await verificar();
  const por = (regra) => r1.alertas.filter((x) => x.regra === regra);
  assert.deepEqual(por('conversao').map(({ de, para, n, n_anterior, dias }) => ({ de, para, n, n_anterior, dias })),
    [{ de: 20, para: 5, n: 200, n_anterior: 200, dias: 7 }], 'conversão caiu de 20% para 5%');
  assert.deepEqual(por('lcp').map((x) => [x.caminho, x.de, x.para, x.n]), [['/lenta', 1500, 4000, 80]], 'só a página lenta de forma sustentada');
  assert.deepEqual(por('erro').map((x) => [x.mensagem, x.fonte, x.caminho, x.n]), [['TypeError: novo', 'app.js:1', '/checkout', 3]], 'só o erro novo');
  assert.equal(r1.alertas.length, 3);

  // silêncio: confirmado, não repete enquanto a condição continuar
  assert.equal((await verificar()).alertas.length, 3, 'sem confirmar (envio falhou), tenta de novo');
  await db.query('select alertas_confirmar($1, $2)', ['alerta', JSON.stringify(r1.alertas)]);
  assert.deepEqual((await verificar()).alertas, [], 'confirmado: silêncio');
  // a condição limpa (o erro some do período) e volta: avisa de novo
  await db.exec(`update eventos set criado = criado - interval '30 days' where projeto = 'alerta' and dados->>'msg' = 'TypeError: novo'`);
  assert.deepEqual((await verificar()).alertas, []);
  assert.equal((await um(`select count(*)::int n from alertas_estado where projeto = 'alerta'`)).n, 2, 'erro saiu do silêncio');
  await db.exec(`update eventos set criado = criado + interval '30 days' where projeto = 'alerta' and dados->>'msg' = 'TypeError: novo'`);
  assert.deepEqual((await verificar()).alertas.map((x) => x.regra), ['erro'], 'a condição voltou: avisa de novo');

  // pouco volume: queda de 30% para 0% em 60 visitas não é alerta (o período cresce até 28 dias e ainda não chega a 100)
  await gerar(`select 'pouco', 'pa' || g, 'pvpa' || g, 'view', '/', '{}', now() - interval '40 days' + g * interval '1 minute' from generate_series(1, 60) g`);
  await gerar(`select 'pouco', 'pa' || g, 'pvpa' || g, 'goal', '/', '{"nome":"x"}', now() - interval '40 days' from generate_series(1, 18) g`);
  await gerar(`select 'pouco', 'pb' || g, 'pvpb' || g, 'view', '/', '{}', now() - interval '2 days' + g * interval '1 minute' from generate_series(1, 60) g`);
  assert.deepEqual((await verificar('pouco')).alertas, [], 'menos de 100 visitas: sem alerta');
}

// atribuição: identidade imutável, escopo por projeto, idempotência e correção concorrente.
{
  await db.exec("insert into projetos(id,nome) values ('outro-projeto','Outro')");
  const camp = await um(`select campanha_salvar('teste',null,'social','Campanha antiga','camp-atrib','QR',current_date-20,current_date-5) x`);
  const campanha = camp.x;
  await assert.rejects(db.query(`insert into investimentos(projeto,campanha,inicio,fim,valor,lancado_por,chave) values ('outro-projeto',$1,current_date,current_date,1,'Teste','fk')`, [campanha.id]), /foreign key/i, 'campanha não pode ser usada por outro projeto');
  await assert.rejects(db.query(`select campanha_salvar('teste',$1,'busca','Nome','camp-atrib',null,current_date-20,null)`, [campanha.id]), /imutaveis/i);
  await assert.rejects(db.query(`select campanha_salvar('teste',$1,'social','Nome','utm-diferente',null,current_date-20,current_date-5)`, [campanha.id]), /imutaveis/i, 'utm_campaign também é imutável');
  await assert.rejects(db.query(`select investimento_lancar('teste',$1,current_date-10,current_date-8,100,'Teste',null,null,null)`, [campanha.id]), /chave obrigatoria/, 'sem chave não lança');
  const original = await um(`select investimento_lancar('teste',$1,current_date-10,current_date-8,100,'Teste',null,null,'chave-atrib') x`, [campanha.id]);
  const mesmo = await um(`select investimento_lancar('teste',$1,current_date-10,current_date-8,100,'Teste',null,null,'chave-atrib') x`, [campanha.id]);
  assert.equal(mesmo.x.id, original.x.id, 'reenvio idempotente devolve a linha existente');
  await assert.rejects(db.query(`select investimento_lancar('teste',$1,current_date-10,current_date-8,999,'Teste',null,null,'chave-atrib')`, [campanha.id]), /chave ja usada/, 'mesma chave com outro valor é conflito, não sucesso');
  await assert.rejects(db.query(`select investimento_lancar('teste',$1,current_date-10,current_date-8,100,'Outra pessoa',null,null,'chave-atrib')`, [campanha.id]), /chave ja usada/, 'mesma chave com outro autor também');
  await assert.rejects(db.query(`insert into investimentos(projeto,campanha,inicio,fim,valor,lancado_por) values ('teste',$1,current_date,current_date,1,'x')`, [campanha.id]), /null/i, 'chave obrigatória no esquema');
  const corrigir = () => um(`select investimento_lancar('teste',$1,current_date-10,current_date-8,120,'Teste',$2,'ajuste','correcao-' || $3) x`, [campanha.id, original.x.id, Math.random().toString(36).slice(2)]);
  const correcoes = await Promise.allSettled([corrigir(), corrigir()]);
  assert.equal(correcoes.filter((x) => x.status === 'fulfilled').length, 1, 'uma correção concorrente vence');
  assert.equal((await um('select count(*)::int n from investimentos where projeto=$1 and substituido_por is null', ['teste'])).n, 1);
  // R$ 100 em 3 dias: cada dia leva 33,33
  const tres = (await um(`select investimento_lancar('teste',$1,current_date-200,current_date-198,100,'Teste',null,null,'tres-dias') x`, [campanha.id])).x;
  assert.equal(Number((await um(`select investimento_periodo('teste',current_date-199,current_date-199) x`)).x[0].valor), 33.33, 'rateio fracionário');
  assert.ok(tres.id);
  assert.ok((await db.query(`select investimento_periodo('teste',current_date-30,current_date) x`)).rows[0].x.some((x) => x.campanha === campanha.id), 'investimento aparece sem exigir visitas');
  // rateio: R$ 120 em 3 dias; um período que pega 1 dia leva R$ 40 (e diz que foi rateado)
  const umDia = (await um(`select investimento_periodo('teste',current_date-10,current_date-10) x`)).x.find((x) => x.campanha === campanha.id);
  assert.deepEqual([Number(umDia.valor), umDia.rateado], [40, true], 'rateio por dias');
  const doisDias = (await um(`select investimento_periodo('teste',current_date-9,current_date) x`)).x.find((x) => x.campanha === campanha.id);
  assert.equal(Number(doisDias.valor), 80, 'interseção parcial no fim');
  for (const f of ['investimento_periodo', 'campanhas_periodo']) {
    await assert.rejects(db.query(`select ${f}('teste',current_date,current_date-5)`), /periodo invalido/, `${f}: período invertido é recusado (nunca valor negativo)`);
    await assert.rejects(db.query(`select ${f}('teste',null,current_date)`), /periodo invalido/, `${f}: período sem data é recusado`);
  }

  await db.query(`update projetos set atribuicao=$1::jsonb where id='teste'`, [JSON.stringify({ conversoes: ['lead', 'orcamento'] })]);
  await db.exec(`update projetos set eventos_desde = now() - interval '400 days' where id='teste'`);   // projeto antigo
  await db.exec(`update projetos set guardar_atribuicao_dias=730 where id='teste'`);
  const dia = (n) => `now() - interval '${n} days'`;
  await db.exec(`insert into eventos(projeto,sessao,tipo,caminho,dados,criado) values
    ('teste','atrib-s1','view','/','{"campanha":"camp-atrib"}',${dia(2)}),
    ('teste','atrib-s1','view','/segunda','{"campanha":"outra-campanha"}',${dia(1)}),
    ('teste','atrib-s1','goal','/','{"nome":"lead"}',${dia(1)}),
    ('teste','atrib-s1','goal','/','{"nome":"orcamento"}',${dia(1)}),
    ('teste','atrib-s2','view','/','{"campanha":"camp-atrib"}',${dia(12)}),
    ('teste','atrib-s2','view','/segunda','{"campanha":"outra-campanha"}',${dia(1)}),
    ('teste','atrib-s2','goal','/','{"nome":"lead"}',${dia(1)}),
    ('teste','atrib-s3','view','/','{"campanha":"camp-atrib"}',${dia(2)}),
    ('teste','atrib-s3','goal','/','{"nome":"crm","props":{"origem":"crm"}}',${dia(1)})`);
  const metricas = await um(`select campanhas_periodo('teste',current_date-4,current_date) x`);
  const m = metricas.x.campanhas.find((x) => x.campanha === campanha.id);
  assert.equal(m.visitas, 2, 'visita atribuída pela primeira view, inclusive se outra view muda utm; duas metas não contam a visita duas vezes');
  assert.equal(m.contatos, 1, 'goal CRM não conta e conversão conta na data do goal');
  assert.equal(m.contatos_pos_campanha, 1, 'contato posterior ao fim mantém a campanha original');
  // A faxina curta remove os eventos, mas a origem e as metas seguem na retenção declarada para atribuição.
  await db.exec(`update projetos set guardar_dias=1 where id='teste'; update sais set dia=dia-1`);
  await porteiro('teste','5.5.5.5','faxina');
  assert.equal((await um(`select count(*)::int n from eventos where projeto='teste' and sessao like 'atrib-s%'`)).n, 0, 'faxina remove eventos vencidos');
  const aposFaxina = await um(`select campanhas_periodo('teste',current_date-4,current_date) x`);
  const retido = aposFaxina.x.campanhas.find((x) => x.campanha === campanha.id);
  assert.equal(retido.visitas, m.visitas, 'faxina não altera visitas atribuídas');
  assert.equal(retido.contatos, m.contatos, 'faxina não altera contatos atribuídos');
  assert.equal(metricas.x.cobertura.estado, 'completa');

  // safra: a visita conta no período em que ENTROU, com os contatos que vieram depois (até hoje); pós-campanha é
  // decidido pela 1ª meta da visita, não pela última
  const safra = (await um(`select campanha_salvar('teste',null,'busca','Safra','safra26',null,current_date-60,current_date-30) x`)).x;
  const sp = (d, h) => `((current_date-${d})::timestamp + interval '${h} hours') at time zone 'America/Sao_Paulo'`;
  await db.exec(`insert into eventos(projeto,sessao,tipo,caminho,dados,criado) values
    ('teste','safra-s1','view','/','{"campanha":"safra26","entrada":1}',${sp(40, 10)}),
    ('teste','safra-s1','goal','/','{"nome":"lead"}',now()),
    ('teste','safra-s2','view','/','{"campanha":"safra26","entrada":1}',${sp(40, 11)}),
    ('teste','safra-s2','goal','/','{"nome":"lead"}',${sp(35, 9)}),
    ('teste','safra-s2','goal','/','{"nome":"orcamento"}',${sp(1, 9)}),
    ('teste','safra-s3','view','/','{"campanha":"safra26","entrada":1}',${sp(21, 23.5)})`);
  const periodo = async (a, b) => (await um(`select campanhas_periodo('teste',current_date-${a},current_date-${b}) x`)).x.campanhas.find((x) => x.campanha === safra.id);
  assert.deepEqual(await periodo(45, 35), { campanha: safra.id, visitas: 2, contatos: 2, contatos_pos_campanha: 1 },
    'visita de um mês com contato no outro conta na safra da entrada; 1ª meta durante a campanha não é pós-campanha');
  assert.equal((await periodo(5, 0)).contatos, 0, 'o contato não conta de novo no mês em que aconteceu');
  // meia-noite em São Paulo: 23h30 de lá é o dia anterior, mesmo já sendo o dia seguinte em UTC
  assert.equal((await periodo(21, 21)).visitas, 1, '23h30 em São Paulo conta no próprio dia');
  assert.equal((await periodo(20, 20)).visitas, 0, 'e não no dia seguinte (UTC)');
  // sem campanha cadastrada: orgânico e utm que ninguém cadastrou aparecem por origem; a campanha cadastrada não repete
  await db.exec(`insert into eventos(projeto,sessao,tipo,caminho,dados,criado) values
    ('teste','org-s1','view','/','{"fonte":"instagram","meio":"social","entrada":1}',${sp(40, 12)}),
    ('teste','org-s1','goal','/','{"nome":"lead"}',${sp(40, 13)}),
    ('teste','org-s2','view','/','{"fonte":"instagram","meio":"social","entrada":1}',${sp(39, 12)}),
    ('teste','org-s3','view','/','{"fonte":"google","meio":"cpc","campanha":"sem-cadastro","entrada":1}',${sp(38, 12)})`);
  const sem = (await um(`select campanhas_periodo('teste',current_date-45,current_date-35) x`)).x.sem_campanha;
  const ig = sem.find((x) => x.fonte === 'instagram' && x.campanha === null);
  assert.deepEqual([ig.visitas, ig.contatos], [2, 1], 'orgânico por origem, com contatos');
  assert.ok(sem.some((x) => x.campanha === 'sem-cadastro' && x.visitas === 1), 'utm não cadastrada aparece');
  assert.ok(!sem.some((x) => x.campanha === 'safra26'), 'campanha cadastrada não repete');
  // UTM com maiúsculas gravada direto no banco ainda casa com a campanha (lower dos dois lados)
  await db.exec(`insert into visitas_origem(projeto,sessao,entrada,fonte,meio,campanha) values ('teste','maiusc-s1',${sp(40, 15)},'google','cpc','SAFRA26')`);
  assert.equal((await periodo(45, 35)).visitas, 3, 'SAFRA26 conta para safra26');
  assert.ok(!(await um(`select campanhas_periodo('teste',current_date-45,current_date-35) x`)).x.sem_campanha.some((x) => x.campanha === 'SAFRA26'), 'e não aparece como sem campanha');
  // 51+ origens: as 50 maiores e uma linha "outras" que soma o resto (o total não perde nada)
  await db.exec(`insert into visitas_origem(projeto,sessao,entrada,fonte,meio,campanha)
    select 'teste', 'muitas-' || g, ${sp(36, 12)}, 'site' || g || '.com', 'referencia', null from generate_series(1, 60) g`);
  const muitas = (await um(`select campanhas_periodo('teste',current_date-36,current_date-36) x`)).x.sem_campanha;
  assert.equal(muitas.length, 51, '50 origens e "outras"');
  assert.deepEqual([muitas[50].fonte, muitas[50].origens, muitas[50].visitas], ['outras', 10, 10], 'outras soma as 10 que sobraram');
  assert.equal(muitas.reduce((s, x) => s + Number(x.visitas), 0), 60, 'nenhuma visita some');
  // a tabela inteira numa leitura só
  const tab = (await um(`select campanhas_tabela('teste',current_date-45,current_date-35) x`)).x;
  assert.deepEqual(Object.keys(tab).sort(), ['campanhas', 'conversoes', 'investimentos', 'metricas']);
  assert.ok(tab.campanhas.some((c) => c.id === safra.id && c.utm_campaign === 'safra26') && tab.conversoes === true);
  await assert.rejects(db.query(`select campanhas_tabela('nao-existe',current_date-1,current_date)`), /projeto nao encontrado/);

  // cobertura: sem prazo é "desligada"; ligado há pouco, o período anterior aos eventos guardados é "parcial"
  await db.exec(`insert into campanhas(projeto,canal,nome,utm_campaign,inicio) values ('outro-projeto','social','X','x1',current_date)`);
  const cob = async (d) => (await um(`select campanhas_periodo('outro-projeto',current_date-${d},current_date) x`)).x.cobertura;
  assert.equal((await cob(30)).estado, 'desligada', 'sem prazo, zero não quer dizer sem visitas');
  await db.exec(`update projetos set guardar_dias=10, eventos_desde = now() - interval '10 days' where id='outro-projeto'; update projetos set guardar_atribuicao_dias=30 where id='outro-projeto'`);
  assert.equal((await cob(30)).estado, 'parcial', 'os eventos só tinham 10 dias quando o prazo foi ligado');
  assert.equal((await cob(5)).estado, 'completa');
  // desligada: nenhum número, nem o que ainda não foi apagado
  await db.exec(`update projetos set guardar_atribuicao_dias=null where id='outro-projeto'`);
  assert.deepEqual((await um(`select campanhas_periodo('outro-projeto',current_date-5,current_date) x`)).x,
    { cobertura: { estado: 'desligada', desde: null, metas: null }, campanhas: null, sem_campanha: null }, 'desligada não devolve números');
  // coleta de metas desligada: contatos desconhecidos (null), não zero
  await db.exec(`update projetos set config = config || '{"metas": false}' where id='teste'`);
  const semMetas = (await um(`select campanhas_periodo('teste',current_date-45,current_date-35) x`)).x;
  assert.equal(semMetas.cobertura.metas, false);
  assert.equal(semMetas.campanhas.find((x) => x.campanha === safra.id).contatos, null, 'sem metas coletadas, contatos null');
  await db.exec(`update projetos set config = config - 'metas' where id='teste'`);
}

// ninguém de fora executa as funções
for (const f of ['porteiro', 'relatorio', 'relatorio_periodo', 'relatorio_extra', 'eventos_filtrados', 'registrar_resultado', 'campos_erros',
  'alertas_verificar', 'alertas_confirmar', 'investimento_periodo', 'campanhas_periodo', 'investimento_lancar', 'campanha_salvar', 'campanhas_tabela']) {
  const { rows } = await db.query(`select has_function_privilege('anon', p.oid, 'execute') ok from pg_proc p where proname = $1`, [f]);
  assert.equal(rows[0].ok, false, `anon não pode executar ${f}`);
}

// o acesso só-leitura de docs/api.md: roda o SQL do próprio guia; pede o relatório pronto e nada mais
{
  const sql = [...readFileSync(new URL('docs/api.md', import.meta.url), 'utf8').matchAll(/```sql\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
  const [criar, tirar, consultas] = [sql.find((x) => x.includes('create role')), sql.find((x) => x.includes('drop role')), sql.find((x) => x.includes('jsonb_to_recordset'))];
  await db.exec(criar);
  await db.exec('set role telemetria_leitura');
  for (const q of consultas.replaceAll("'meu-site'", "'teste'").split(';').filter((q) => q.replace(/--.*$/gm, '').trim()))
    assert.ok((await db.query(q)).rows.length > 0, 'consulta do guia devolve linhas: ' + q.trim().split('\n')[0]);
  for (const q of ['select * from eventos', 'select * from projetos', `select relatorio_periodo('teste', now() - interval '1 day', now())`,
    `select registrar_resultado('teste', 'x', 'y', '{}')`, `update projetos set guardar_dias = 1`])
    await assert.rejects(db.query(q), /permission denied/, 'só-leitura não pode: ' + q);
  await db.exec('reset role');
  await db.exec(tirar);
}

// ---- pessoas (opcional) ----
assert.equal((await rel()).pessoas, null, 'sem ninguém identificado: null');
const comPessoa = (sessao, pv, pessoa, quando) => db.query(
  `insert into eventos (projeto, sessao, pv, tipo, caminho, dados, pessoa, criado) values ('teste',$1,$2,'view','/', '{"fonte":"google","disp":"celular"}', $3, coalesce($4::timestamptz, now()))`, [sessao, pv, pessoa, quando ?? null]);
await comPessoa('pes0000001', 'pvpes00001', 'pmaria0001');
await comPessoa('pes0000002', 'pvpes00002', 'pmaria0001', new Date(Date.now() - 2 * 864e5).toISOString());   // voltou outro dia
await comPessoa('pes0000003', 'pvpes00003', 'pjoao00001');
await comPessoa('pes0000004', 'pvpes00004', 'pana000001', new Date(Date.now() - 90 * 864e5).toISOString()); // veio antes do período...
await comPessoa('pes0000005', 'pvpes00005', 'pana000001');                                                     // ...e voltou agora
const pe = (await rel()).pessoas;
assert.deepEqual(pe, { pessoas: 3, voltaram: 2, visitas_reconhecidas: 4 });
await assert.rejects(db.query(`insert into eventos (projeto, sessao, tipo, caminho) values ('teste','x','inventado','/')`), 'tipo desconhecido recusado');
assert.deepEqual((await um(`select config from projetos where id = 'teste'`)).config, {}, 'config começa vazia = padrão');
assert.deepEqual((await um(`select origens from projetos where id = 'teste'`)).origens, ['https://teste.invalid'], 'projeto teste fechado');
// o IP nunca fica no banco: depois de tudo acima, nenhuma linha de nenhuma tabela contém os IPs usados
const tabelas = (await db.query(`select tablename from pg_tables where schemaname = 'public'`)).rows.map((t) => t.tablename);
for (const t of tabelas) for (const ip of ['1.1.1.1', '2.2.2.2', '3.3.3.3', '4.4.4.4', '9.9.9.9'])
  assert.equal((await um(`select count(*)::int n from public.${t} x where x::text like $1`, [`%${ip}%`])).n, 0, `IP ${ip} gravado em ${t}`);
console.log('ok — banco v2 confere');
