// Retenção própria da atribuição (visitas_origem e visitas_metas) num Postgres em memória (PGlite).
// Uso: node teste-retencao.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const PASTA = new URL('./supabase/migrations/', import.meta.url);
const db = new PGlite();
await db.exec('create role anon; create role authenticated;');
for (const f of readdirSync(PASTA).filter((f) => f.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(f, PASTA), 'utf8'));
const um = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const n = async (sql, p = []) => (await um(`select count(*)::int n from ${sql}`, p)).n;
const ins = (proj, sessao, tipo, caminho, dados, quando) => db.query(
  `insert into eventos (projeto, sessao, tipo, caminho, dados, criado) values ($1,$2,$3,$4,$5, coalesce($6::timestamptz, now()))`,
  [proj, sessao, tipo, caminho, JSON.stringify(dados), quando ?? null]);
const faxina = async () => { await db.exec('update sais set dia = dia - 1'); await um(`select * from porteiro('x','1.1.1.1','ua',1,200,1000)`); };

await db.exec(`insert into projetos (id, nome, origens) values ('liga', 'liga', '{}'), ('desl', 'desl', '{}'), ('curto', 'curto', '{}') on conflict do nothing`);
const ig = { fonte: 'instagram', meio: 'social', campanha: 'outdoor-a' };

// 1. Desligado (padrão): nada vai para as tabelas da atribuição.
await ins('desl', 'sessao00001', 'view', '/', ig);
await ins('desl', 'sessao00001', 'goal', '/', { nome: 'lead' });
assert.equal(await n(`visitas_origem where projeto = 'desl'`), 0, 'desligado não guarda origem');
assert.equal(await n(`visitas_metas where projeto = 'desl'`), 0, 'desligado não guarda meta');

// 2. Ligar o prazo preenche com o que ainda está em eventos.
await db.exec(`update projetos set guardar_atribuicao_dias = 730 where id = 'desl'`);
assert.equal(await n(`visitas_origem where projeto = 'desl' and campanha = 'outdoor-a'`), 1, 'ligar preenche a origem');
assert.equal(await n(`visitas_metas where projeto = 'desl' and nome = 'lead'`), 1, 'ligar preenche a meta');

// 2b. Ligar com prazo de 30 dias não traz eventos mais velhos que isso (o operador escolheu 30), e a cobertura começa ali.
await ins('curto', 'sessao00020', 'view', '/', ig, new Date(Date.now() - 100 * 864e5).toISOString());
await ins('curto', 'sessao00020', 'goal', '/', { nome: 'lead' }, new Date(Date.now() - 100 * 864e5).toISOString());
await ins('curto', 'sessao00021', 'view', '/', ig, new Date(Date.now() - 10 * 864e5).toISOString());
await db.exec(`update projetos set eventos_desde = now() - interval '400 days' where id = 'curto'`);   // projeto antigo
await db.exec(`update projetos set guardar_atribuicao_dias = 30 where id = 'curto'`);
assert.deepEqual((await db.query(`select sessao from visitas_origem where projeto = 'curto'`)).rows.map((r) => r.sessao), ['sessao00021'], 'preenche só dentro do prazo');
assert.equal(await n(`visitas_metas where projeto = 'curto'`), 0, 'meta de 100 dias também fica de fora');
const desde = (await um(`select atribuicao_desde d from projetos where id = 'curto'`)).d;
assert.ok(Math.abs(Date.now() - 30 * 864e5 - desde) < 60e3, 'cobertura começa no menor dos prazos');

// 3. Ligado: a view marcada pelo script (entrada: 1) vence, mesmo chegando depois (criado = hora de chegada, como na
//    coleta real); meta do CRM não entra; meta guarda a 1ª vez.
await db.exec(`update projetos set guardar_atribuicao_dias = 730 where id = 'liga'`);
await ins('liga', 'sessao00002', 'view', '/imovel', { fonte: 'direto', meio: 'direto' });   // 2ª página, lote chegou antes
await ins('liga', 'sessao00002', 'view', '/', { ...ig, entrada: 1 });                       // a entrada, atrasada
await ins('liga', 'sessao00002', 'view', '/contato', { fonte: 'google', meio: 'busca' });
const o = await um(`select fonte, campanha, caminho, entrada from visitas_origem where projeto = 'liga' and sessao = 'sessao00002'`);
assert.deepEqual([o.fonte, o.campanha, o.caminho], ['instagram', 'outdoor-a', '/'], 'a entrada é a view marcada, não a 1ª a chegar');
// script antigo (sem marca): vale a 1ª que chegou
await ins('liga', 'sessao00012', 'view', '/a', ig);
await ins('liga', 'sessao00012', 'view', '/b', { fonte: 'google', meio: 'busca' });
assert.equal((await um(`select caminho from visitas_origem where projeto = 'liga' and sessao = 'sessao00012'`)).caminho, '/a', 'sem marca, a 1ª que chegou');
await ins('liga', 'sessao00002', 'goal', '/', { nome: 'lead' }, '2026-12-01T13:30:00Z');
await ins('liga', 'sessao00002', 'goal', '/', { nome: 'lead' }, '2026-12-01T13:10:00Z');
await ins('liga', 'sessao00002', 'goal', '/', { nome: 'contrato', props: { origem: 'crm', valor: 9 } });
assert.equal(await n(`visitas_metas where projeto = 'liga' and nome = 'contrato'`), 0, 'meta do CRM não é contato do site');
assert.equal((await um(`select primeiro from visitas_metas where projeto = 'liga' and nome = 'lead'`)).primeiro.toISOString(), '2026-12-01T13:10:00.000Z', 'meta guarda a 1ª vez');

// 4. A faxina de guardar_dias apaga os eventos, mas a origem fica pelo prazo próprio.
await db.exec(`update projetos set guardar_dias = 30 where id = 'liga'`);
await ins('liga', 'sessao00003', 'view', '/', ig, new Date(Date.now() - 100 * 864e5).toISOString());
await ins('liga', 'sessao00004', 'view', '/', ig, new Date(Date.now() - 800 * 864e5).toISOString());
await faxina();
assert.equal(await n(`eventos where projeto = 'liga' and sessao = 'sessao00003'`), 0, 'evento de 100 dias apagado (guardar_dias 30)');
assert.equal(await n(`visitas_origem where projeto = 'liga' and sessao = 'sessao00003'`), 1, 'origem de 100 dias continua (prazo 730)');
assert.equal(await n(`visitas_origem where projeto = 'liga' and sessao = 'sessao00004'`), 0, 'origem de 800 dias apagada (prazo 730)');

// 4a. Cobertura só anda para frente: 730 → 30 → faxina → 730 não devolve o que foi apagado.
const desdeDe = async (id) => (await um(`select atribuicao_desde d from projetos where id = $1`, [id])).d;
await db.exec(`update projetos set atribuicao_desde = now() - interval '730 days' where id = 'liga'`);   // ligado há 2 anos
await db.exec(`update projetos set guardar_atribuicao_dias = 30 where id = 'liga'`);
await faxina();
await db.exec(`update projetos set guardar_atribuicao_dias = 730 where id = 'liga'`);
assert.ok(Math.abs(Date.now() - 30 * 864e5 - await desdeDe('liga')) < 60e3, 'religar 730 depois da faxina de 30: cobertura continua de 30 dias');
// guardar_dias 10 → faxina → 400 antes de ligar a atribuição: os eventos só existem de 10 dias para cá
await db.exec(`insert into projetos (id, nome, origens, eventos_desde) values ('enc', 'enc', '{}', now() - interval '400 days')`);
await db.exec(`update projetos set guardar_dias = 10 where id = 'enc'`);
await faxina();
await db.exec(`update projetos set guardar_dias = 400 where id = 'enc'; update projetos set guardar_atribuicao_dias = 730 where id = 'enc'`);
assert.ok(Math.abs(Date.now() - 10 * 864e5 - await desdeDe('enc')) < 60e3, 'a cobertura respeita a faxina antiga dos eventos');

// 4c. Desligar apaga na hora; religar sem faxina usa a view marcada que chegou enquanto estava desligado.
await db.exec(`update projetos set guardar_atribuicao_dias = 730 where id = 'enc'`);
await ins('enc', 'sessao00040', 'view', '/b', { fonte: 'google', meio: 'busca' });
await db.exec(`update projetos set guardar_atribuicao_dias = null where id = 'enc'`);
assert.equal(await n(`visitas_origem where projeto = 'enc'`), 0, 'desligar apaga na hora');
await ins('enc', 'sessao00040', 'view', '/', { ...ig, entrada: 1 });
await db.exec(`update projetos set guardar_atribuicao_dias = 730 where id = 'enc'`);
assert.equal((await um(`select caminho from visitas_origem where projeto = 'enc' and sessao = 'sessao00040'`)).caminho, '/', 'religar: vence a marcada');

// 4d. Já existe a marcada; chega uma sem marca com hora anterior: a origem fica, a hora vira a menor.
await ins('enc', 'sessao00041', 'view', '/', { ...ig, entrada: 1 });
await ins('enc', 'sessao00041', 'view', '/x', { fonte: 'google', meio: 'busca' }, new Date(Date.now() - 0.01 * 864e5).toISOString());
const o41 = await um(`select caminho, entrada from visitas_origem where projeto = 'enc' and sessao = 'sessao00041'`);
assert.equal(o41.caminho, '/', 'a origem continua a da marcada');
assert.ok(Date.now() - o41.entrada > 0.009 * 864e5, 'a hora é a menor');

// 4b. Meta sem a origem da visita (a origem venceu ou nunca chegou) não fica órfã; com folga de 1 dia para o lote atrasado.
await ins('liga', 'sessao00030', 'goal', '/', { nome: 'lead' }, new Date(Date.now() - 3 * 864e5).toISOString());
await ins('liga', 'sessao00031', 'goal', '/', { nome: 'lead' });
await faxina();
assert.equal(await n(`visitas_metas where projeto = 'liga' and sessao = 'sessao00030'`), 0, 'meta órfã apagada');
assert.equal(await n(`visitas_metas where projeto = 'liga' and sessao = 'sessao00031'`), 1, 'meta recente sem origem espera o lote atrasado');
assert.equal(await n(`visitas_metas where projeto = 'liga' and sessao = 'sessao00002'`), 1, 'meta com origem fica');

// 5. Desligar apaga tudo daquele projeto na faxina seguinte.
await db.exec(`update projetos set guardar_atribuicao_dias = null where id = 'desl'`);
await faxina();
assert.equal(await n(`visitas_origem where projeto = 'desl'`) + await n(`visitas_metas where projeto = 'desl'`), 0, 'desligado apaga');
assert.ok(await n(`visitas_origem where projeto = 'liga'`) > 0, 'o outro projeto não é afetado');

// 6. Prazo fora de 30..3650 é recusado; tabelas sem acesso da chave pública; funções fechadas.
await assert.rejects(db.exec(`update projetos set guardar_atribuicao_dias = 5 where id = 'liga'`), /check/i, 'prazo curto demais');
for (const f of ['atribuicao_guardar()', 'atribuicao_preencher()', 'atribuicao_inicio()']) {
  assert.equal((await um(`select has_function_privilege('anon', 'public.${f}', 'execute') a`)).a, false, f);
}
for (const t of ['visitas_origem', 'visitas_metas']) {
  assert.equal((await um(`select relrowsecurity r from pg_class where relname = $1`, [t])).r, true, `RLS em ${t}`);
}
console.log('ok — retenção da atribuição confere');
