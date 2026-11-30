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
// duas coletas no primeiro instante do dia: só uma faz a faxina
await db.exec(`update sais set dia = dia - 1`);
await Promise.all([porteiro('teste', '9.9.9.9', 'A'), porteiro('teste', '9.9.9.8', 'B')]);
assert.equal((await um('select count(*)::int n from sais')).n, 1);

// ninguém de fora executa as funções
for (const f of ['porteiro', 'relatorio', 'relatorio_periodo', 'eventos_filtrados']) {
  const { rows } = await db.query(`select has_function_privilege('anon', p.oid, 'execute') ok from pg_proc p where proname = $1`, [f]);
  assert.equal(rows[0].ok, false, `anon não pode executar ${f}`);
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
assert.deepEqual((await um(`select config from projetos where id = 'teste'`)).config, {}, 'config começa vazia = padrão');
assert.deepEqual((await um(`select origens from projetos where id = 'teste'`)).origens, ['https://teste.invalid'], 'projeto teste fechado');
// o IP nunca fica no banco: depois de tudo acima, nenhuma linha de nenhuma tabela contém os IPs usados
const tabelas = (await db.query(`select tablename from pg_tables where schemaname = 'public'`)).rows.map((t) => t.tablename);
for (const t of tabelas) for (const ip of ['1.1.1.1', '2.2.2.2', '3.3.3.3', '4.4.4.4', '9.9.9.9'])
  assert.equal((await um(`select count(*)::int n from public.${t} x where x::text like $1`, [`%${ip}%`])).n, 0, `IP ${ip} gravado em ${t}`);
console.log('ok — banco v2 confere');
