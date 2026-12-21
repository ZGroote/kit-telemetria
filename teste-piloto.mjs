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
import { PGlite } from '@electric-sql/pglite';
import { datasPeriodoCampanhas } from './supabase/functions/_shared/regras.ts';
import { importarAnuncios, LANCADO_POR } from './supabase/functions/_shared/anuncios.ts';
import { alertasDeCampanha, tabelaCampanhas } from './supabase/functions/_shared/campanhas.ts';

const db = new PGlite();
await db.exec('create role anon; create role authenticated;');
const PASTA = new URL('./supabase/migrations/', import.meta.url);
for (const f of readdirSync(PASTA).filter((f) => f.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(f, PASTA), 'utf8'));
const um = async (sql, p = []) => (await db.query(sql, p)).rows[0];
// o banco como as funções o veem (supabase-js / servidor/supabase-pg.ts): rpc(função, argumentos nomeados)
const banco = { rpc: async (f, a = {}) => {
  try {
    const ks = Object.keys(a), val = (v) => v != null && typeof v === 'object' && !(Array.isArray(v) && v.every((x) => typeof x === 'number')) ? JSON.stringify(v) : v;
    const r = await db.query(`select * from public.${f}(${ks.map((k, i) => `${k} => $${i + 1}`).join(', ')})`, ks.map((k) => val(a[k])));
    const cols = r.fields.map((x) => x.name);
    return { data: cols.length === 1 && cols[0] === f ? (r.rows[0]?.[f] ?? null) : r.rows, error: null };
  } catch (error) { return { data: null, error }; }
} };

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
