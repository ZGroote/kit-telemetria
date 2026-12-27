// Ensaio do piloto (VAL-01): uma campanha conhecida do gasto na plataforma até o retorno e o alerta, num Postgres em
// memória (PGlite) com as migrações de verdade e o mesmo código das funções (importação dos anúncios, tabela de
// campanhas, alertas de campanha). Só a Meta é simulada. Roteiro:
//   1. a Meta fora do ar: nada é lançado nem conferido; sem gasto conferido, sem retorno e sem alerta de campanha;
//   2. a Meta volta: lança dia a dia, um dia sem gasto fica conferido como zero (não "falta lançar");
//   3. a Meta corrige um dia: o valor novo substitui o antigo, que fica no histórico;
//   4. o CRM manda o mesmo negócio duas vezes (e pela planilha): conta uma vez;
//   5. relatório: investimento igual ao da plataforma, receita, retorno; alerta da campanha que gastou sem visita, que
//      repete até o webhook aceitar e depois silencia;
//   6. painel com uma API anterior à conferência do gasto (sem o campo de cobertura): retorno indisponível, não inventado;
//   7. o anúncio religado à mão a outra campanha: o gasto muda de lado sem dobrar; campanha que a Meta parou de informar vai a zero.
// Planilha (CSV) e arquivo do painel respeitando o bloqueio ficam no teste-painel.mjs; o caminho HTTP, no teste.mjs.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { datasPeriodoCampanhas } from './supabase/functions/_shared/regras.ts';
import { importarAnuncios, LANCADO_POR } from './supabase/functions/_shared/anuncios.ts';
import { alertasDeCampanha, tabelaCampanhas } from './supabase/functions/_shared/campanhas.ts';

const PASTA = new URL('./supabase/migrations/', import.meta.url);
const diaria = '20270101000000_investimento_diario.sql';
const migracoes = readdirSync(PASTA).filter((f) => f.endsWith('.sql')).sort();
const migrar = (db, f) => db.exec(readFileSync(new URL(f, PASTA), 'utf8'));
const novoBanco = async (legado = false) => {
  const db = new PGlite();
  await db.exec('create role anon; create role authenticated;');
  for (const f of migracoes) if (!legado || f < diaria) await migrar(db, f);
  return db;
};
const db = await novoBanco();
const um = async (sql, p = []) => (await db.query(sql, p)).rows[0];
// o banco como as funções o veem (supabase-js / servidor/supabase-pg.ts): rpc(função, argumentos nomeados)
const rpcBanco = (db) => ({ rpc: async (f, a = {}) => {
  try {
    const ks = Object.keys(a), val = (v) => v != null && typeof v === 'object' && !(Array.isArray(v) && v.every((x) => typeof x === 'number')) ? JSON.stringify(v) : v;
    const r = await db.query(`select * from public.${f}(${ks.map((k, i) => `${k} => $${i + 1}`).join(', ')})`, ks.map((k) => val(a[k])));
    const cols = r.fields.map((x) => x.name);
    return { data: cols.length === 1 && cols[0] === f ? (r.rows[0]?.[f] ?? null) : r.rows, error: null };
  } catch (error) { return { data: null, error }; }
} });
const banco = rpcBanco(db);

const hoje = datasPeriodoCampanhas(null, null, '1').ate;   // dia de hoje no fuso do relatório, como a coleta calcula
const dia = (n) => new Date(Date.parse(`${hoje}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
const P = 'piloto', DIAS = 10;   // campanhas começaram há 10 dias; o período lido vai até ontem

// projeto com a origem das visitas guardada há 60 dias, contatos = WhatsApp, receita e estágios definidos
await db.query(`insert into projetos (id, nome, origens, guardar_atribuicao_dias, atribuicao) values ($1, 'Piloto', '{https://piloto.invalid}', 400, $2::jsonb)`,
  [P, JSON.stringify({ conversoes: ['whatsapp'], receita: { tipo: 'bruta', unidade: 'venda', base: 'valor da venda' }, estagios: ['lead', 'fechado', 'perdido'], motivos_perda: ['preço'] })]);
await db.exec(`update projetos set atribuicao_desde = now() - interval '60 days' where id = '${P}'; update coleta_mudancas set em = now() - interval '60 days' where projeto = '${P}';`);
const natal = (await um(`select campanha_salvar($1, null, 'social', 'Natal', 'natal26', null, $2::date, null) x`, [P, dia(DIAS)])).x.id;
const outdoor = (await um(`select campanha_salvar($1, null, 'offline', 'Outdoor', 'outdoor26', null, $2::date, null) x`, [P, dia(DIAS)])).x.id;
// visitas: 3 por dia vindas do Natal (uma chama no WhatsApp) e 2 orgânicas; o Outdoor não traz ninguém
for (let d = 1; d <= DIAS; d++) for (let k = 0; k < 5; k++) {
  const s = `${d}-${k}`, natalV = k < 3, quando = `(('${dia(d)}'::date + time '15:00') at time zone 'America/Sao_Paulo')`;
  const dados = natalV ? { fonte: 'instagram', meio: 'social', campanha: 'natal26', entrada: 1, disp: 'celular' } : { fonte: 'google', meio: 'busca', entrada: 1, disp: 'computador' };
  await db.query(`insert into eventos (projeto, sessao, pv, tipo, caminho, dados, criado) values ($1, $2, $2, 'view', '/', $3::jsonb, ${quando})`, [P, 's' + s, JSON.stringify(dados)]);
  if (natalV && k === 0) await db.query(`insert into eventos (projeto, sessao, pv, tipo, caminho, dados, criado) values ($1, $2, $2, 'goal', '/', '{"nome":"whatsapp"}', ${quando})`, [P, 's' + s]);
}

// a Meta simulada: gasto por campanha e dia dentro do período pedido (Natal: R$ 50 por dia, sem gasto no dia 6;
// Outdoor: R$ 20 por dia); "corrigido" troca o dia 2 do Natal para R$ 80, como a plataforma faz nos dias recentes
let meta = 'fora', urls = 0;
const buscar = async (url, op) => {
  urls++;
  assert.equal(op.headers.Authorization, 'Bearer EAAfalso', 'token no cabeçalho');
  if (meta === 'fora') return new Response(JSON.stringify({ error: { message: 'Service temporarily unavailable' } }), { status: 500 });
  const { since, until } = JSON.parse(new URL(url).searchParams.get('time_range'));
  const data = [];
  for (let d = 1; d <= DIAS; d++) {
    if (dia(d) < since || dia(d) > until) continue;
    if (d !== 6) data.push({ campaign_id: '901', campaign_name: 'natal26', spend: meta === 'corrigido' && d === 2 ? '80.00' : '50.00', account_currency: 'BRL', date_start: dia(d) });
    data.push({ campaign_id: '902', campaign_name: 'Outdoor26', spend: '20.00', account_currency: 'BRL', date_start: dia(d) });
  }
  return new Response(JSON.stringify({ data }));
};
const env = (k) => ({ META_ANUNCIOS: `${P}:act_1:EAAfalso` })[k];
const importar = () => importarAnuncios(banco, P, hoje, env, buscar);
const relatorio = async () => (await tabelaCampanhas(banco, P, dia(DIAS), dia(1))).m;
const linha = (m, id) => m.campanhas.find((c) => c.id === id);
const alertasAtivos = async () => (await um(`select count(*)::int n from alertas_estado where projeto = $1`, [P])).n;

// a leitura única (campanhas_com_cobertura, auditoria R06) devolve o mesmo que as duas funções separadas
const junto = (await banco.rpc('campanhas_com_cobertura', { p_projeto: P, p_desde: dia(DIAS), p_ate: dia(1), p_visao: 'safra', p_toque: 'ultimo' })).data;
assert.deepEqual(junto.tabela, (await banco.rpc('campanhas_tabela', { p_projeto: P, p_desde: dia(DIAS), p_ate: dia(1), p_visao: 'safra', p_toque: 'ultimo' })).data);
assert.deepEqual(junto.cobertura, (await banco.rpc('investimento_cobertura', { p_projeto: P, p_desde: dia(DIAS), p_ate: dia(1) })).data);

// 1) a Meta fora do ar
const r1 = await importar();
assert.match(r1.meta.erro, /^Meta: 500 Service temporarily unavailable/);
assert.equal((await um(`select count(*)::int n from investimentos where projeto = $1`, [P])).n, 0, 'nada lançado');
let m = await relatorio();
assert.notEqual(linha(m, natal).cobertura_investimento.estado, 'completa', 'nada conferido');
assert.equal(linha(m, natal).investimento, null, 'sem gasto conferido, investimento desconhecido (não zero)');
assert.equal(m.total.cobertura_investimento.dias_pendentes, 2 * DIAS, 'cada dia de cada campanha pendente');
assert.deepEqual(await alertasDeCampanha(banco, P, hoje), [], 'sem gasto conferido, a campanha não é julgada');
assert.equal(await alertasAtivos(), 0);

// 2) a Meta volta: 9 dias do Natal e 10 do Outdoor lançados; a janela inteira conferida, o dia 6 do Natal como zero
meta = 'ok';
const r2 = await importar();
assert.equal(r2.meta.lancados, 2 * DIAS - 1, JSON.stringify(r2.meta));
assert.equal(r2.meta.desde, dia(DIAS), 'a primeira importação volta até o início da campanha');
m = await relatorio();
assert.equal(linha(m, natal).cobertura_investimento.estado, 'completa');
assert.equal(linha(m, natal).cobertura_investimento.dias_verificados, DIAS, 'os 10 dias conferidos, com 9 lançamentos');
assert.equal((await um(`select count(*)::int n from investimentos where projeto = $1 and campanha = $2 and inicio = $3`, [P, natal, dia(6)])).n, 0, 'dia sem gasto: nenhum lançamento');
assert.equal(linha(m, natal).investimento, 450);
assert.equal(linha(m, outdoor).investimento, 200);
assert.equal(m.total.investimento, 650, 'igual à soma da plataforma');
assert.equal(m.total.cobertura_investimento.estado, 'completa');

// 3) a Meta corrige o dia 2 do Natal (50 → 80): substitui, sem somar, e o valor antigo fica no histórico
meta = 'corrigido';
const r3 = await importar();
assert.equal(r3.meta.lancados, 1, 'só o dia corrigido');
const dia2 = (await db.query(`select valor::float v, substituido_por is not null trocado, motivo from investimentos where projeto = $1 and campanha = $2 and inicio = $3 order by id`, [P, natal, dia(2)])).rows;
assert.deepEqual(dia2.map((x) => [x.v, x.trocado]), [[50, true], [80, false]]);
assert.equal(dia2[1].motivo, 'valor atualizado pelo Meta Ads');
assert.equal((await relatorio()).total.investimento, 680);
assert.equal((await um(`select lancado_por from investimentos where projeto = $1 and substituido_por is null limit 1`, [P])).lancado_por, LANCADO_POR.meta);

// 4) o CRM manda o mesmo negócio duas vezes e de novo pela planilha: grava uma vez
const salvar = async (n, via = 'api') => (await um(`select negocio_salvar($1, $2::jsonb, $3) x`, [P, JSON.stringify(n), via])).x;
const n1 = { id: 'N1', estagio: 'fechado', data: dia(1), receita: 1200, referencia: null, motivo_perda: null, declarada_campanha: null, declarada_canal: null,
  codigos: [{ codigo: 's3-0', data: dia(3) }] };
assert.equal((await salvar(n1)).mudou, true);
assert.equal((await salvar(n1)).mudou, false, 'o mesmo negócio de novo não muda nada');
await salvar(n1, 'planilha');
await salvar({ ...n1, id: 'N2', estagio: 'perdido', receita: null, motivo_perda: 'preço', codigos: [{ codigo: 's4-1', data: dia(4) }] });
assert.equal((await um(`select count(*)::int n, sum(receita)::float r from negocios where projeto = $1`, [P])).n, 2);
// tudo do CRM enviado, do início das campanhas até hoje (na safra, os negócios das visitas antigas ainda podem fechar hoje)
assert.equal((await banco.rpc('negocios_completo_salvar', { p_projeto: P, p_desde: dia(DIAS), p_ate: hoje })).error, null);

// 5) relatório e alerta: receita uma vez, retorno sobre o gasto conferido; o Outdoor gastou sem trazer visita
m = await relatorio();
const nat = linha(m, natal);
assert.deepEqual([nat.visitas, nat.investimento, nat.fechamentos, nat.receita, nat.retorno], [3 * DIAS, 480, 1, 1200, 2.5], JSON.stringify(nat));
assert.equal(linha(m, outdoor).visitas, 0);
assert.equal(m.total.receita, 1200, 'o negócio repetido conta uma vez');
assert.equal(m.total.retorno, Math.round(1200 / 680 * 100) / 100);
const novos = await alertasDeCampanha(banco, P, hoje);
assert.deepEqual(novos.map((a) => [a.regra, a.chave]), [['campanha_sem_visita', String(outdoor)]], JSON.stringify(novos));
// como a coleta: o alerta só fica registrado depois que o webhook aceitou (alertas_confirmar); antes disso, repete
assert.equal((await alertasDeCampanha(banco, P, hoje)).length, 1, 'webhook não confirmou: tenta de novo');
assert.equal((await banco.rpc('alertas_confirmar', { p_projeto: P, p_alertas: novos })).error, null);
assert.deepEqual(await alertasDeCampanha(banco, P, hoje), [], 'enviado: não repete enquanto a condição continua');

// 6) painel com uma API anterior à conferência do gasto: a mesma resposta sem o campo de cobertura
const html = readFileSync(new URL('./painel/index.html', import.meta.url), 'utf8');
const puras = vm.runInContext(`${html.match(/<script id="puras">([\s\S]*?)<\/script>/)[1]}\n;({ semProvaDoGasto })`, vm.createContext({ TextEncoder }));
const antiga = JSON.parse(JSON.stringify(m));
for (const x of [...antiga.campanhas, antiga.total]) delete x.cobertura_investimento;
const vista = puras.semProvaDoGasto(antiga);
assert.ok([...vista.campanhas, vista.total].every((x) => x.retorno === null && x.custo_por_ganho === null), 'retorno indisponível, não o calculado sem prova');
assert.equal(vista.campanhas.find((c) => c.id === natal).investimento, 480, 'investimento e receita continuam');
assert.equal(vista.total.receita, 1200);

// 7) alguém religa à mão o anúncio do Outdoor ao Natal (auditoria G05/G06): o gasto muda de lado, não dobra
assert.equal((await banco.rpc('anuncio_vincular', { p_projeto: P, p_plataforma: 'meta', p_conta: 'act_1', p_externo: '902', p_nome: 'Outdoor26',
  p_campanha: natal, p_origem: 'manual', p_por: 'painel' })).error, null);
m = await relatorio();
assert.ok([natal, outdoor].every((id) => linha(m, id).cobertura_investimento.estado !== 'completa'), 'religado: os dias das duas voltam a pendentes');
assert.equal(m.total.retorno, null, 'sem retorno enquanto não reconfere');
const r7 = await importar();
assert.equal(r7.meta.desde, dia(DIAS), 'volta até o primeiro dia pendente');
m = await relatorio();
assert.deepEqual([linha(m, natal).investimento, linha(m, outdoor).investimento, m.total.investimento], [680, 0, 680], 'o Outdoor foi para o Natal, sem ficar nos dois (o total não muda)');
assert.equal(m.total.cobertura_investimento.estado, 'completa');
assert.equal((await um(`select count(*)::int n from investimentos where projeto = $1 and campanha = $2 and substituido_por is not null and valor = 20`, [P, outdoor])).n, DIAS, 'o valor antigo fica no histórico');
// a plataforma para de informar uma campanha (G03): o dia lançado antes vai a zero, não fica com o valor velho
const buscarAntes = buscar;
const semNatal = async (url, op) => { const r = await (await buscarAntes(url, op)).json(); r.data = r.data.filter((x) => x.campaign_id !== '901' || x.date_start !== dia(1)); return new Response(JSON.stringify(r)); };
await importarAnuncios(banco, P, hoje, env, semNatal);
assert.equal((await relatorio()).total.investimento, 630, 'o dia 1 do Natal perdeu os R$ 50 que a Meta não informa mais');

console.log(`ok — piloto ensaiado: Meta fora, de volta e corrigida (${urls} consultas), dia zerado, negócio repetido, retorno, alerta, API antiga e anúncio religado`);

// DEV-020 F1: cenário fictício. A safra de 30 dias atribui negócios anteriores ao início cadastrado.
{
  const projeto = 'ficticio-f1';
  await db.query('insert into projetos (id, nome, guardar_atribuicao_dias, atribuicao) select $1, $1, guardar_atribuicao_dias, atribuicao from projetos where id = $2', [projeto, P]);
  await db.query("update projetos set atribuicao_desde = now() - interval '60 days' where id = $1", [projeto]);
  const campanha = (await um("select campanha_salvar($1, null, 'social', 'Fictício F1', 'ficticio-f1', null, $2::date, null) x", [projeto, dia(7)])).x.id;
  const gastoReal = Array.from({ length: 30 }, (_, i) => ({ date_start: dia(30 - i), spend: '100.00',
    campaign_id: '999', campaign_name: projeto, account_currency: 'BRL' }));
  const importarF1 = () => importarAnuncios(banco, projeto, hoje, (k) => k === 'META_ANUNCIOS' ? `${projeto}:act_2:FICTICIO` : undefined,
    async (url) => {
      const { since, until } = JSON.parse(new URL(url).searchParams.get('time_range'));
      assert.deepEqual([since, until], [dia(7), dia(1)]);
      return Response.json({ data: gastoReal.filter((g) => g.date_start >= since && g.date_start <= until) });
    });
  assert.equal((await importarF1()).meta.lancados, 7);
  for (const { date_start: data } of gastoReal) {
    const codigo = `ficticio-${data}`;
    await db.query(`insert into eventos (projeto, sessao, pv, tipo, caminho, dados, criado)
      values ($1, $2, $2, 'view', '/', '{"fonte":"instagram","meio":"social","campanha":"ficticio-f1","entrada":1}', ($3::date + time '15:00') at time zone 'America/Sao_Paulo')`, [projeto, codigo, data]);
    await um('select negocio_salvar($1, $2::jsonb, $3) x', [projeto,
      JSON.stringify({ ...n1, id: codigo, receita: 100, codigos: [{ codigo, data }] }), 'api']);
  }
  assert.equal((await banco.rpc('negocios_completo_salvar', { p_projeto: projeto, p_desde: dia(30), p_ate: hoje })).error, null);
  const ler = async () => (await tabelaCampanhas(banco, projeto, dia(30), dia(1))).m;
  const parcial = await ler();
  assert.deepEqual([parcial.total.receita, parcial.total.investimento], [3000, 700]);
  assert.equal(parcial.total.receita / gastoReal.reduce((s, g) => s + Number(g.spend), 0), 1);
  assert.equal(parcial.total.retorno, null, '30 dias, R$ 3.000 de receita e R$ 700 de gasto observado: ROAS sem cobertura');
  assert.deepEqual(linha(parcial, campanha).cobertura_investimento.pendentes, gastoReal.slice(0, 23).map((g) => g.date_start));

  const digitar = (c, inicio, fim, valor, chave) => um('select investimento_lancar_em($1,$2,$3,$4,$5,$6,$7,null,null,$8) x',
    ['BRL', projeto, c, inicio, fim, valor, 'Equipe fictícia', chave]);
  await digitar(campanha, dia(30), dia(8), 2300, 'ficticio-23');
  const completo = await ler();
  assert.deepEqual([completo.total.investimento, completo.total.retorno, completo.total.cobertura_investimento.dias_verificados], [3000, 1, 30]);

  assert.equal((await banco.rpc('anuncio_vincular', { p_projeto: projeto, p_plataforma: 'meta', p_conta: 'act_3', p_externo: '999',
    p_nome: projeto, p_campanha: campanha, p_origem: 'nome', p_por: 'fictício' })).error, null);
  assert.equal((await ler()).total.cobertura_investimento.dias_pendentes, 7, 'a primeira conta Meta não cobre a segunda');
  const importarOutras = () => importarAnuncios(banco, projeto, hoje, (k) => ({
    META_ANUNCIOS: `${projeto}:act_3:FICTICIO`, GOOGLE_ANUNCIOS: `${projeto}:123456`,
    GOOGLE_ADS_DEV_TOKEN: 'FICTICIO', GOOGLE_ADS_CLIENT_ID: 'FICTICIO',
    GOOGLE_ADS_CLIENT_SECRET: 'FICTICIO', GOOGLE_ADS_REFRESH_TOKEN: 'FICTICIO',
  })[k], async (url) => {
    const host = new URL(url).hostname;
    if (host === 'graph.facebook.com') return Response.json({ data: [{ ...gastoReal.at(-1), spend: '0.02' }] });
    if (host === 'oauth2.googleapis.com') return Response.json({ access_token: 'FICTICIO' });
    assert.equal(host, 'googleads.googleapis.com');
    return Response.json({ results: [{ campaign: { id: '999', name: projeto }, segments: { date: dia(1) },
      metrics: { costMicros: '10000' }, customer: { currencyCode: 'BRL' } }] });
  });
  let outras = await importarOutras();
  assert.deepEqual([outras.meta.lancados, outras.google.lancados], [1, 1]);
  outras = await importarOutras();
  assert.deepEqual([outras.meta.lancados, outras.google.lancados], [0, 0], 'reimportar as mesmas contas mantém os totais');
  assert.equal((await ler()).total.investimento, 3000.03);

  const outra = (await um("select campanha_salvar($1, null, 'offline', 'Fictícia digitada', null, null, $2::date, null) x", [projeto, dia(3)])).x.id;
  await digitar(outra, dia(3), dia(1), 100, 'ficticio-rateio');
  const dias = async (desde, ate) => (await db.query('select *, dia::text dia_iso, centavos::int cents from investimento_dias($1,$2,$3) order by dia',
    [projeto, desde, ate])).rows;
  const particoes = await dias(dia(3), dia(1));
  const painel = (await tabelaCampanhas(banco, projeto, dia(3), dia(1))).m;
  const esperado = Math.round(painel.total.investimento * 100);
  assert.equal(esperado, 40003);
  for (const dimensao of ['plataforma', 'conta', 'campanha', 'dia']) {
    const grupos = new Map();
    for (const x of particoes) grupos.set(x[dimensao], (grupos.get(x[dimensao]) ?? 0) + x.cents);
    assert.equal([...grupos.values()].reduce((a, b) => a + b, 0), esperado, dimensao);
  }
  assert.deepEqual(particoes.filter((x) => x.campanha === outra).map((x) => [x.origem, x.cents]),
    [['digitado', 3333], ['digitado', 3333], ['digitado', 3334]]);
  assert.deepEqual(particoes.filter((x) => x.dia_iso === dia(1) && x.origem === 'importado')
    .map((x) => [x.plataforma, x.conta, x.cents]).sort(), [['google', '123456', 1], ['meta', 'act_2', 10000], ['meta', 'act_3', 2]]);
  assert.ok(particoes.some((x) => x.dia_iso === dia(2) && x.conta === '123456' && x.origem === 'importado' && x.cents === 0));
  assert.equal((await dias(dia(1), dia(1))).find((x) => x.campanha === outra).cents, 3334, 'o centavo segue o dia mesmo isolado');
  console.log('ok — F1 fictício: 23 datas pendentes, ROAS 1,00 com cobertura, Meta e Google por conta e rateio exato');
}

// Correção 1: casos 5 (banco atualizado) e 3 (duas origens vigentes) da revisão.
async function prepararCorrecao(db, projeto) {
  const q = (sql, p = []) => db.query(sql, p);
  await q(`insert into projetos (id, nome, guardar_atribuicao_dias, atribuicao_desde, atribuicao)
    values ($1, $1, 400, now() - interval '60 days', $2)`, [projeto,
    JSON.stringify({ receita: { tipo: 'bruta', unidade: 'venda', base: 'valor da venda' }, estagios: ['lead', 'fechado', 'perdido'] })]);
  await q("update projetos set atribuicao_desde = now() - interval '60 days' where id = $1", [projeto]);
  const campanha = (await q("select campanha_salvar($1, null, 'social', $1, $1, null, $2::date, null) x", [projeto, dia(10)])).rows[0].x.id;
  const serie = Array.from({ length: 10 }, (_, i) => ({ date_start: dia(10 - i), spend: '100.00',
    campaign_id: '99', campaign_name: projeto, account_currency: 'BRL' }));
  const banco = rpcBanco(db);
  for (const { date_start: data } of serie) {
    const codigo = `ficticio-${data}`;
    await q(`insert into eventos (projeto, sessao, pv, tipo, caminho, dados, criado)
      values ($1, $2, $2, 'view', '/', $3, ($4::date + time '12:00') at time zone 'America/Sao_Paulo')`,
    [projeto, codigo, JSON.stringify({ fonte: 'instagram', meio: 'social', campanha: projeto, entrada: 1 }), data]);
    await q('select negocio_salvar($1, $2::jsonb, $3)', [projeto,
      JSON.stringify({ ...n1, id: codigo, data, receita: 100, codigos: [{ codigo, data }] }), 'api']);
  }
  assert.equal((await banco.rpc('negocios_completo_salvar', { p_projeto: projeto, p_desde: dia(10), p_ate: hoje })).error, null);
  return { campanha, q, serie, banco, ler: async () => (await tabelaCampanhas(banco, projeto, dia(10), dia(1))).m,
    importar: (conta) => importarAnuncios(banco, projeto, hoje, (k) => k === 'META_ANUNCIOS' ? `${projeto}:${conta}:FICTICIO` : undefined,
      async (url) => {
        const { since, until } = JSON.parse(new URL(url).searchParams.get('time_range'));
        return Response.json({ data: serie.filter((x) => x.date_start >= since && x.date_start <= until) });
      }) };
}

await test('F1 A1: conferência legada sobrevive à primeira importação com conta', async () => {
  const antigo = await novoBanco(true);
  try {
    const cenarios = [];
    for (const multipla of [false, true]) {
      const projeto = multipla ? 'ficticio-a1-multi' : 'ficticio-a1-unica';
      const c = await prepararCorrecao(antigo, projeto);
      for (const { date_start: data } of c.serie) await c.q(
        'select investimento_lancar_em($1,$2,$3,$4,$4,100,$5,null,null,$6)', ['BRL', projeto, c.campanha, data, LANCADO_POR.meta, data]);
      await c.q('select investimento_conferir($1,$2,$3,$4,$5,$6)', [projeto, 'meta', LANCADO_POR.meta, dia(10), dia(1), [c.campanha]]);
      if (multipla) await c.q("select anuncio_vincular($1,'meta','act_8','98','Fictício',$2,'nome','Fictício')", [projeto, c.campanha]);
      cenarios.push({ projeto, c, multipla });
    }
    for (const f of migracoes) if (f >= diaria) await migrar(antigo, f);
    for (const { projeto, c, multipla } of cenarios) {
      const r = await c.importar('act_9');
      const m = await c.ler(), k = m.campanhas[0].cobertura_investimento;
      assert.deepEqual([r.meta.erro, r.meta.desde, r.meta.lancados, m.total.investimento, m.total.retorno, k.estado, k.pendentes],
        [undefined, dia(7), multipla ? 0 : 7, 1000, 1, 'completa', []], projeto);
      const particao = await c.q('select conta, conta_nao_identificada, centavos::int c from investimento_dias($1,$2,$2)', [projeto, dia(10)]);
      assert.deepEqual(particao.rows, [{ conta: multipla ? null : 'act_9', conta_nao_identificada: multipla, c: 10000 }]);
      assert.deepEqual(k.conta_nao_identificada ?? [], multipla ? c.serie.map((x) => x.date_start) : []);
    }
  } finally {
    await antigo.close();
  }
});

await test('F1 A2: duas origens vigentes suspendem o ROAS e preservam os valores', async () => {
  const projeto = 'ficticio-a2';
  const c = await prepararCorrecao(db, projeto);
  assert.equal((await c.importar('act_9')).meta.lancados, 10);
  assert.equal((await c.ler()).total.retorno, 1);
  await c.q('select investimento_lancar_em($1,$2,$3,$4,$5,1000,$6,null,null,$7)',
    ['BRL', projeto, c.campanha, dia(10), dia(1), 'Equipe fictícia', 'ficticio-mix']);
  const m = await c.ler(), k = m.campanhas[0].cobertura_investimento, datas = c.serie.map((x) => x.date_start);
  assert.deepEqual([m.total.investimento, m.total.retorno, m.total.cobertura_investimento.estado], [2000, null, 'conflito']);
  assert.deepEqual([k.estado, k.dias_verificados, k.pendentes, k.conflitos], ['conflito', 0, [], datas]);
  assert.deepEqual(m.total.cobertura_investimento.conflitos, datas);
  assert.deepEqual((await c.q('select origem, sum(centavos)::int c from investimento_dias($1,$2,$3) group by origem order by origem',
    [projeto, dia(10), dia(1)])).rows, [{ origem: 'digitado', c: 100000 }, { origem: 'importado', c: 100000 }]);
});

await test('F6a: total financeiro informa origem em centavos, datas verificadas e reconciliação', async () => {
  const projeto = 'ficticio-f6a-financeiro';
  const c = await prepararCorrecao(db, projeto);
  await c.importar('act_9');
  c.serie.push({ ...c.serie.at(-1), campaign_id: '100', spend: '12.34' });
  await c.importar('act_9');
  const m = await c.ler();
  const k = m.total.cobertura_investimento;
  assert.deepEqual(m.total.investimento_por_origem, { digitado: 0, importado: 101234 });
  assert.deepEqual(k.verificados, c.serie.slice(0, -2).map((x) => x.date_start));
  assert.equal(Math.round(m.total.investimento * 100),
    m.campanhas.reduce((s, x) => s + Math.round(x.investimento * 100), 0) + Math.round(k.valor_pendente_vinculo * 100));
  const registros = (await c.q('select plataforma, conta, campanha, dia::text, centavos from investimento_dias($1, $2, $3)',
    [projeto, dia(10), dia(1)])).rows;
  for (const dimensao of ['plataforma', 'conta', 'campanha', 'dia']) {
    const partes = new Map();
    for (const r of registros) partes.set(r[dimensao], (partes.get(r[dimensao]) ?? 0) + Number(r.centavos));
    assert.equal([...partes.values()].reduce((s, x) => s + x, 0), 101234, dimensao);
    assert.equal(partes.size, dimensao === 'dia' ? 10 : dimensao === 'campanha' ? 2 : 1);
  }
  const ant = (await tabelaCampanhas(c.banco, projeto, dia(10), dia(2))).m;
  assert.deepEqual(ant.total.investimento_por_origem, { digitado: 0, importado: 90000 });
  assert.deepEqual(ant.total.cobertura_investimento.verificados, k.verificados);
});

await test('F6a C1 item 7: dias por campanha e datas distintas têm nomes próprios', async () => {
  const projeto = 'ficticio-f6a-c1-bases';
  const c = await prepararCorrecao(db, projeto);
  const outra = `${projeto}-b`;
  await c.q("select campanha_salvar($1, null, 'social', $2, $2, null, $3, null)", [projeto, outra, dia(10)]);
  c.serie.push(...c.serie.map((x) => ({ ...x, campaign_id: '101', campaign_name: outra })));
  await c.importar('act_9');
  const { total } = await c.ler(), k = total.cobertura_investimento;
  assert.deepEqual([k.dias_campanha_verificados, k.datas_distintas_verificadas?.length, k.dias_verificados, k.verificados?.length],
    [20, 10, 20, 10]);
});

await test('F6a C1 item 8: pendência fora da janela conserva valor e não prolonga a importação', async () => {
  const projeto = 'ficticio-f6a-c1-janela', conta = 'act_9', antiga = dia(100);
  const c = await prepararCorrecao(db, projeto);
  await c.importar(conta);
  await c.q('insert into anuncio_gasto_pendente (projeto, plataforma, conta, dia, externo, centavos, candidatos) values ($1,$2,$3,$4,$5,1234,$6)',
    [projeto, 'meta', conta, antiga, '55', [c.campanha]]);
  await c.q("select anuncio_vincular($1,'meta',$2,'55','Fictício',$3,'manual','Fictício')", [projeto, conta, c.campanha]);
  const janelas = [];
  for (let i = 0; i < 3; i++) janelas.push((await c.importar(conta)).meta.desde);
  const { m } = await tabelaCampanhas(c.banco, projeto, antiga, dia(1));
  assert.deepEqual([janelas, m.total.investimento, m.total.cobertura_investimento.fora_janela_importacao],
    [[dia(10), dia(7), dia(7)], 1012.34, [{ dia: antiga, campanha: c.campanha, centavos: 1234 }]]);
});

await test('F6a O1: a primeira importação após decidir os dois vínculos alcança os dias antigos', async () => {
  const projeto = 'ficticio-f6a-o1', conta = 'act_9';
  const c = await prepararCorrecao(db, projeto);
  const outra = `${projeto}-b`;
  await c.q("select campanha_salvar($1, null, 'social', $2, $2, null, $3, null)", [projeto, outra, dia(10)]);
  c.serie.push(...c.serie.map((x) => ({ ...x, campaign_id: '101', campaign_name: outra })));
  c.serie.push({ ...c.serie[1], campaign_id: '100', spend: '12.34' });
  const vincular = async (externo) => assert.equal((await c.banco.rpc('anuncio_vincular', {
    p_projeto: projeto, p_plataforma: 'meta', p_conta: conta, p_externo: externo,
    p_nome: projeto, p_campanha: c.campanha, p_origem: 'manual', p_por: 'Fictício',
  })).error, null);
  const verificar = async () => {
    const m = await c.ler();
    assert.equal(m.total.investimento, 2012.34);
    assert.equal(m.total.cobertura_investimento.estado, 'pendente_vinculo');
    assert.ok(m.total.cobertura_investimento.vinculos_pendentes.includes(dia(9)));
  };
  await c.importar(conta);
  await verificar();
  await vincular('100');
  await c.importar(conta);
  await verificar();
  await vincular('99');
  const r = await c.importar(conta);
  const m = await c.ler();
  assert.deepEqual([r.meta.erro, r.meta.desde, m.total.investimento,
    m.campanhas.find((x) => x.id === c.campanha).investimento, m.total.cobertura_investimento.estado],
  [undefined, dia(10), 2012.34, 1012.34, 'completa']);
  assert.equal((await c.q('select count(*)::int n from anuncio_gasto_pendente where projeto = $1', [projeto])).rows[0].n, 0);
});

async function prepararF6b(caso, diaGasto = dia(1)) {
  const projeto = 'ficticio-f6b-' + caso, conta = 'act_9', nome = 'Anúncio fictício sem candidata';
  const c = await prepararCorrecao(db, projeto);
  const anuncio = { date_start: diaGasto, spend: '12.34', campaign_id: '100', campaign_name: nome, account_currency: 'BRL' };
  c.serie.push(anuncio);
  const importar = () => c.importar(conta);
  const r = await importar();
  assert.deepEqual(r.meta.sem_vinculo.map((a) => [a.id, a.valor]), [['100', 12.34]]);
  const decidir = async (acao, campanha = null, alvo = projeto) => {
    const { error } = await c.banco.rpc('anuncio_decidir', { p_projeto: alvo, p_plataforma: 'meta', p_conta: conta,
      p_externo: '100', p_acao: acao, p_campanha: campanha, p_por: 'Operador fictício' });
    if (error) throw error;
  };
  return { ...c, importar, decidir, projeto, conta, nome, anuncio };
}

await test('F6b ignorar: remove o gasto do total e declara nome, valor e data', async () => {
  const c = await prepararF6b('ignorar');
  assert.equal((await c.ler()).total.investimento, 1012.34);
  await c.decidir('ignorar');
  const { total } = await c.ler();
  assert.equal(total.investimento, 1000);
  assert.equal(total.retorno, 1);
  assert.deepEqual(total.cobertura_investimento.ignorados.map((a) => [a.nome, a.centavos, a.datas]), [[c.nome, 1234, [dia(1)]]]);
});

await test('F6b atribuir: segue o vínculo e recupera gasto além dos sete dias', async () => {
  const c = await prepararF6b('atribuir', dia(9));
  await c.decidir('atribuir', c.campanha);
  const r = await c.importar();
  assert.equal(r.meta.erro, undefined);
  assert.ok(r.meta.desde <= dia(9), 'a primeira importação alcança a pendência antiga');
  const { campanhas, total } = await c.ler();
  assert.deepEqual([campanhas[0].investimento, total.investimento, total.cobertura_investimento.estado], [1012.34, 1012.34, 'completa']);
});

await test('F6b desfazer: o gasto volta a ficar pendente e a decisão é registrada', async () => {
  const c = await prepararF6b('desfazer');
  await c.decidir('ignorar');
  await c.decidir('desfazer');
  const { total } = await c.ler();
  assert.deepEqual([total.investimento, total.retorno, total.cobertura_investimento.estado], [1012.34, null, 'pendente_vinculo']);
  const { rows } = await c.q('select acao, por, em from anuncio_decisoes where projeto = $1 order by id', [c.projeto]);
  assert.deepEqual(rows.map((r) => [r.acao, r.por, !!r.em]), [
    ['ignorar', 'Operador fictício', true], ['desfazer', 'Operador fictício', true],
  ]);
});

await test('F6b ACL: somente a interface oficial tem acesso à RPC de decisão', async () => {
  const assinatura = 'public.anuncio_decidir(text,text,text,text,text,bigint,text)';
  const { rows } = await db.query(`select has_function_privilege('anon', $1, 'execute') anon,
    has_function_privilege('authenticated', $1, 'execute') authenticated,
    has_function_privilege(current_user, $1, 'execute') servidor`, [assinatura]);
  assert.deepEqual(rows[0], { anon: false, authenticated: false, servidor: true });
});

await test('F6b outro projeto: rejeita campanha alheia e não toca anúncio alheio', async () => {
  const c = await prepararF6b('dono'), outro = await prepararF6b('outro');
  await assert.rejects(c.decidir('atribuir', outro.campanha), /campanha nao encontrada/);
  const { semCandidata } = await tabelaCampanhas(outro.banco, outro.projeto, dia(10), dia(1));
  const { error } = await c.banco.rpc('anuncio_decidir', { p_projeto: c.projeto, p_plataforma: 'meta', p_conta: null,
    p_externo: semCandidata[0].referencia, p_acao: 'ignorar', p_campanha: null, p_por: 'Operador fictício' });
  assert.match(error?.message ?? '', /anuncio pendente nao encontrado/);
  assert.equal((await c.ler()).total.investimento, 1012.34);
  assert.equal((await outro.ler()).total.investimento, 1012.34);
});

await test('F6b C1 O3: a chamada direta grava a mesma autoria aparada no vínculo e na decisão', async () => {
  const c = await prepararF6b('por-aparado');
  await c.q("select anuncio_decidir($1,'meta',$2,'100','atribuir',$3,'  Operador fictício  ')",
    [c.projeto, c.conta, c.campanha]);
  const { rows } = await c.q('select v.por vinculo, d.por decisao from anuncio_vinculos v join anuncio_decisoes d using (projeto, plataforma, conta, externo) where v.projeto = $1', [c.projeto]);
  assert.deepEqual(rows, [{ vinculo: 'Operador fictício', decisao: 'Operador fictício' }]);
});

await test('F6b reimportar: valor atualizado continua ignorado sem duplicar', async () => {
  const c = await prepararF6b('reimportar');
  await c.decidir('ignorar');
  c.anuncio.spend = '23.45';
  c.anuncio.campaign_name = c.projeto;
  await c.importar();
  await c.importar();
  const { total } = await c.ler();
  assert.equal(total.investimento, 1000);
  assert.deepEqual(total.cobertura_investimento.ignorados.map((a) => a.centavos), [2345]);
});

await test('F6b fechamento: importado soma campanhas, pendentes e ignorados', async () => {
  const c = await prepararF6b('fechamento');
  await c.decidir('ignorar');
  c.serie.push({ ...c.anuncio, campaign_id: '101', spend: '4.56' });
  await c.importar();
  const { campanhas, total } = await c.ler();
  const prova = total.cobertura_investimento;
  assert.deepEqual([total.investimento, total.investimento_por_origem.importado], [1004.56, 101690]);
  assert.equal(total.investimento_por_origem.importado, campanhas[0].investimento_por_origem.importado
    + Math.round(prova.valor_pendente_vinculo * 100) + prova.ignorados.reduce((s, a) => s + a.centavos, 0));
});

await test('F2 R1: gasto em disputa entra no total e suspende o ROAS no recorte afetado', async () => {
  const projeto = 'ficticio-f2-r1';
  const c = await prepararCorrecao(db, projeto);
  const conta = 'act_9', data = dia(1);
  assert.equal((await c.importar(conta)).meta.lancados, 10);
  c.serie.push({ ...c.serie.at(-1), campaign_id: '100', spend: '12.34' });
  const r = await c.importar(conta);
  assert.deepEqual(r.meta.ambiguos.map((a) => [a.id, a.valor, a.candidatos]), [['100', 12.34, [c.campanha]]]);
  const m = await c.ler(), k = m.total.cobertura_investimento;
  assert.deepEqual([m.total.investimento, m.total.retorno, k.estado], [1012.34, null, 'pendente_vinculo'],
    'F2 R1: os R$ 12,34 observados entram no total e impedem ROAS de um dia em disputa');
  assert.deepEqual([k.vinculos_pendentes, k.valor_pendente_vinculo, k.dias_verificados], [[data], 12.34, 9]);
  const linha = m.campanhas.find((x) => x.id === c.campanha);
  assert.deepEqual([linha.investimento, linha.retorno, linha.cobertura_investimento.estado], [1000, null, 'pendente_vinculo']);
  const anterior = (await tabelaCampanhas(c.banco, projeto, dia(10), dia(2))).m;
  assert.deepEqual([anterior.total.investimento, anterior.total.retorno, anterior.total.cobertura_investimento.estado], [900, 1, 'completa']);
  assert.deepEqual((await c.q(`select campanha, plataforma, conta, dia::text dia, sum(centavos)::int c
      from investimento_dias($1,$2,$2) group by 1,2,3,4 order by campanha nulls last`, [projeto, data])).rows,
    [{ campanha: c.campanha, plataforma: 'meta', conta, dia: data, c: 10000 }, { campanha: null, plataforma: 'meta', conta, dia: data, c: 1234 }]);
  await c.importar(conta);
  assert.equal((await c.ler()).total.investimento, 1012.34, 'reimportar a janela não dobra a pendência');
  await assert.rejects(c.q(`select investimento_importar($1,'meta',$2,'BRL',$3,$3,'{}','[]',$4)`,
    [projeto, conta, data, JSON.stringify([{ externo: '100', dia: data, centavos: 0, candidatos: [c.campanha] }])]), /check constraint/);
  assert.equal((await c.ler()).total.investimento, 1012.34, 'uma importação rejeitada mantém a pendência anterior');
  assert.equal((await c.banco.rpc('anuncio_vincular', { p_projeto: projeto, p_plataforma: 'meta', p_conta: conta,
    p_externo: '100', p_nome: projeto, p_campanha: c.campanha, p_origem: 'manual', p_por: 'Fictício' })).error, null);
  await c.importar(conta);
  const resolvida = await c.ler();
  assert.deepEqual([resolvida.total.investimento, resolvida.campanhas[0].investimento, resolvida.total.cobertura_investimento.estado],
    [1012.34, 1012.34, 'completa'], 'reimportar o vínculo decidido transfere o gasto sem duplicar');
  for (let i = 0; i < 21; i++) c.serie.push({ ...c.serie.at(-1), campaign_id: `20${i}`, spend: '0.01' });
  assert.equal((await c.importar(conta)).meta.ambiguos.length, 20, 'o limite da lista de revisão permanece');
  const acimaDoLimite = (await c.ler()).total;
  assert.deepEqual([acimaDoLimite.investimento, acimaDoLimite.cobertura_investimento.valor_pendente_vinculo],
    [1012.55, 0.21], 'a reconciliação financeira inclui todos os IDs, mesmo fora da lista de revisão');
});
