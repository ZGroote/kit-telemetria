// Testa as migrações e o relatório num Postgres de verdade rodando dentro do Node (PGlite), sem Supabase.
// Uso: npm i -D @electric-sql/pglite && node teste-sql.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const PASTA = new URL('./supabase/migrations/', import.meta.url);
const R = await import(new URL('./supabase/functions/_shared/regras.ts', import.meta.url));

// As migrações também rodam num Postgres comum (servidor/, VPS): nada que só exista no Supabase (AGENTS.md, regra 11).
// Uma função plpgsql que chamasse auth.uid() seria criada sem erro e só quebraria na VPS na hora de rodar.
const SO_SUPABASE = /\b(auth|storage|vault|pgsodium|net|cron|realtime|graphql|graphql_public|supabase_functions|extensions)\.[a-z_]+|create\s+extension|\bservice_role\b/i;
for (const f of readdirSync(PASTA).filter((f) => f.endsWith('.sql'))) {
  const sql = readFileSync(new URL(f, PASTA), 'utf8').replace(/--.*$/gm, '').replace(/'(?:[^']|'')*'/g, "''");
  const achou = sql.match(SO_SUPABASE);
  assert.equal(achou, null, `${f} usa "${achou?.[0]}", que só existe no Supabase: a instalação na VPS quebraria`);
}
const db = new PGlite();
await db.exec('create role anon; create role authenticated;');   // papéis que o Supabase já tem
for (const f of readdirSync(PASTA).filter((f) => f.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(f, PASTA), 'utf8'));

const um = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const porteiro = (proj, ip, ua, n = 1) => um('select * from porteiro($1,$2,$3,$4,200,1000)', [proj, ip, ua, n]);

// F6a Correção 1: cada pv válido é contado uma vez e somente a sua origem recebe valor.
{
  const projeto = 'ficticio-f6a-pv';
  await db.query('insert into projetos (id,nome) values ($1,$1)', [projeto]);
  await db.query(`insert into eventos (projeto,sessao,pv,tipo,caminho,dados,criado) values
    ($1,'a','pv-a','view','/','{"fonte":"ficticia-a","fuso":"Ficticio A"}','2026-11-10 12:00Z'),
    ($1,'a','pv-a','view','/','{"entrada":1,"fonte":"ficticia-b","fuso":"Ficticio B"}','2026-11-10 12:01Z'),
    ($1,'b',null,'view','/','{"fonte":"ficticia-c","fuso":"Ficticio C"}','2026-11-10 12:02Z'),
    ($1,'a','pv-a','goal','/','{"nome":"ficticia","props":{"valor":12.34}}','2026-11-10 12:03Z'),
    ($1,'b',null,'goal','/','{"nome":"ficticia","props":{"valor":56.78}}','2026-11-10 12:04Z')`, [projeto]);
  const r = (await um("select relatorio($1,'2026-11-10T03:00Z','2026-11-11T03:00Z') r", [projeto])).r;
  assert.deepEqual({
    sessoes: r.resumo.sessoes,
    localidade: r.localidade.map((x) => [x.fuso, x.sessoes, x.conversoes]),
    valor: r.valor_por_fonte.map((x) => [x.fonte, x.valor]),
  }, { sessoes: 1, localidade: [['Ficticio A',1,1]], valor: [['ficticia-a',12.34]] });
}
// F6a Correção 1: o total de erros inclui as ocorrências depois do corte do ranking.
{
  const projeto = 'ficticio-f6a-erros';
  await db.query('insert into projetos (id,nome) values ($1,$1)', [projeto]);
  await db.query(`insert into eventos (projeto,sessao,pv,tipo,caminho,dados,criado)
    select $1,'ficticio','pv-ficticio','erro','/',jsonb_build_object('msg','ficticio-'||m,'fonte','js'),
      '2026-11-10T12:00Z'::timestamptz + (m*2+k)*interval '1 second'
    from generate_series(1,60) m cross join generate_series(1,2) k`, [projeto]);
  const r = (await um("select relatorio($1,'2026-11-10T03:00Z','2026-11-11T03:00Z') r", [projeto])).r;
  assert.deepEqual([r.erros.length, r.erros.reduce((s, e) => s + e.vezes, 0), r.total_erros], [50,100,120]);
}
assert.match(readFileSync(new URL('./docs/api.md', import.meta.url), 'utf8'), /Uma visita pode cumprir várias metas/);
assert.match(readFileSync(new URL('20270105000000_reconciliacao.sql', PASTA), 'utf8'), /centavos por origem à consulta/);
// F5: o plano do filtro de caminho e as respostas com a definição anterior.
{
  const desde = '2026-12-10T00:00:00Z', ate = '2026-12-12T00:00:00Z';
  const assinatura = 'public.eventos_filtrados(text,timestamptz,timestamptz,text,text,text)';
  await db.exec("begin; set local work_mem = '64kB'");
  try {
    for (const tamanho of [6000, 12000]) {
      const projeto = `ficticio-f5-${tamanho}`;
      await db.query('insert into projetos (id, nome) values ($1, $1)', [projeto]);
      // A abertura marcada chega depois da página interna, que tem outra fonte e outro aparelho.
      await db.query(`insert into eventos (projeto, sessao, pv, tipo, caminho, dados, criado)
        select $1, 'sessao-' || s, 'pv-' || s || '-' || e.pv, e.tipo, e.caminho, e.dados,
          $2::timestamptz + (s * 3 + e.ordem) * interval '1 second'
        from generate_series(1, $3::int / 3) s
        cross join lateral (values
          (2, 1, 'view', '/entrada', jsonb_build_object('entrada', 1,
            'fonte', case when s % 5 < 2 then 'instagram' else 'google' end,
            'disp', case when s % 7 < 3 then 'celular' else 'computador' end)),
          (1, 2, 'view', case when s % 3 = 0 then '/alvo' else '/outra' end,
            '{"fonte":"direto","disp":"tablet"}'::jsonb),
          (3, 2, 'clique', case when s % 3 = 0 then '/alvo' else '/outra' end,
            jsonb_build_object('x', s % 100, 'y', s % 600, 'h', 700 + s % 200, 'el', 'botao'))
        ) e(ordem, pv, tipo, caminho, dados)`, [projeto, desde, tamanho]);
    }
    await db.exec('analyze eventos');
    // EXPLAIN da chamada mostraria só Function Scan. Planeja o corpo SQL com o caminho conhecido.
    const { prosrc } = await um('select prosrc from pg_proc where oid = $1::regprocedure', [assinatura]);
    const parametros = {
      p_projeto: '$1::text', p_desde: '$2::timestamptz', p_ate: '$3::timestamptz',
      p_caminho: '$4::text', p_fonte: '$5::text', p_disp: '$6::text',
    };
    const corpo = prosrc.replace(/\bp_(?:projeto|desde|ate|caminho|fonte|disp)\b/g, (p) => parametros[p]);
    const plano = await um('explain (analyze, timing off, format json) ' + corpo,
      ['ficticio-f5-12000', desde, ate, '/entrada', null, null]);
    const nos = [plano['QUERY PLAN'][0].Plan];
    let maxVarreduras = 0;
    for (const no of nos) {
      if (no['CTE Name'] === 'base') maxVarreduras = Math.max(maxVarreduras, no['Actual Loops']);
      nos.push(...(no.Plans ?? []));
    }
    assert.ok(maxVarreduras <= 1, `F5: CTE base deve ser lido no máximo uma vez por nó do plano (observado: ${maxVarreduras})`);
    console.log(`ok — F5: filtro de caminho em 12.000 eventos (máximo de ${maxVarreduras} passagem pelo CTE por nó)`);

    const filtros = [
      [null, null, null], ['/entrada', null, null], ['/alvo', null, null], ['/ausente', null, null],
      [null, 'instagram', null], [null, null, 'celular'], ['/alvo', 'instagram', 'celular'],
    ];
    const consultar = async (filtro) => {
      const args = ['ficticio-f5-6000', desde, ate, ...filtro];
      const { rows: eventos } = await db.query('select * from eventos_filtrados($1,$2,$3,$4,$5,$6) order by id', args);
      const relatorios = await um('select relatorio($1,$2,$3,$4,$5,$6) relatorio, relatorio_mapa($1,$2,$3,$4,$5,$6) mapa', args);
      return { eventos, ...relatorios };
    };
    const atual = [];
    for (const filtro of filtros) atual.push(await consultar(filtro));
    // Restaura apenas a função original dentro da transação, mantendo dados, instante e funções chamadoras.
    const origem = readFileSync(new URL('20261219000000_entrada_e_metas.sql', PASTA), 'utf8');
    const anterior = origem.match(/create or replace function public\.eventos_filtrados\([\s\S]*?\$\$;/);
    assert.ok(anterior, 'F5: definição de eventos_filtrados na migração anterior');
    await db.exec(anterior[0]);
    for (const [i, filtro] of filtros.entries()) {
      assert.deepEqual(atual[i], await consultar(filtro), `F5: conteúdo e ordem para ${JSON.stringify(filtro)}`);
    }
    console.log('ok — F5: eventos, relatório e mapa equivalentes em sete recortes');
  } finally {
    await db.exec('rollback');
  }
}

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
assert.ok(Array.isArray(r.por_dia_anterior), 'série do período anterior para o gráfico (vazia quando não houve visita)');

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
// o mapa não vem no relatório (PERF-01): só em relatorio_mapa
assert.equal('mapa_calor' in m || 'alturas' in m, false, 'o relatório não calcula o mapa');
const mp = (await um(`select relatorio_mapa('teste', now() - interval '1 day', now()) x`)).x;
const cel = mp.mapa_calor.filter((x) => x.caminho === '/agendar' && x.disp === 'celular');
assert.deepEqual(cel.map((x) => [+x.x, +x.y, x.n]), [[40, 500, 2]], 'os dois cliques caem na mesma célula');
assert.equal(+mp.alturas.find((x) => x.caminho === '/agendar').altura, 2100);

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

  // alertas de campanha (calculados na coleta): o silêncio deles sobrevive ao alertas_verificar; julgado e normal limpa,
  // indeterminado (falta dado) não limpa
  const novos = async (avaliados, ativos) => (await um('select alertas_novos($1, $2, $3) r', ['alerta', JSON.stringify(avaliados), JSON.stringify(ativos)])).r;
  const a7 = { regra: 'campanha_sem_contato', chave: '7', n: 60 }, julgado7 = [{ regra: 'campanha_sem_contato', chave: '7' }];
  assert.deepEqual(await novos(julgado7, [a7]), [a7]);
  await db.query('select alertas_confirmar($1, $2)', ['alerta', JSON.stringify([a7])]);
  assert.deepEqual(await novos(julgado7, [a7]), [], 'confirmado: silêncio');
  await verificar();
  assert.deepEqual(await novos(julgado7, [a7]), [], 'alertas_verificar não limpa o que não calcula');
  assert.deepEqual(await novos([], []), [], 'indeterminado: nem avisa nem limpa');
  assert.deepEqual(await novos(julgado7, [a7]), [], 'continua em silêncio');
  assert.deepEqual(await novos(julgado7, []), [], 'julgado e normal: sai do silêncio');
  assert.deepEqual(await novos(julgado7, [a7]), [a7], 'voltou: avisa de novo');
}

// anúncios: no máximo 1 tentativa por intervalo, mesmo com coletas ao mesmo tempo; o estado some com o projeto
{
  const vez = async (i = '6 hours') => (await um('select anuncios_vez($1, $2::interval) r', ['teste', i])).r;
  assert.deepEqual(await Promise.all([vez(), vez(), vez()]).then((r) => r.filter(Boolean).length), 1, 'só uma coleta puxa');
  assert.equal(await vez(), false, 'dentro do intervalo: não é a vez');
  await db.exec("update anuncios_estado set tentativa = now() - interval '7 hours' where projeto = 'teste'");
  assert.equal(await vez(), true, 'passou o intervalo: é a vez');
  await db.exec("insert into projetos(id,nome) values ('anuncio','Anúncio')");
  // dados para a importação: moeda, campanhas e só os lançamentos ativos que tocam a janela
  const c1 = (await um(`select campanha_salvar('anuncio',null,'social','Anúncio','anuncio-x',null,current_date-30,null) x`)).x.id;
  const lanca = (ini, fim, valor, chave, substitui = null) => um(`select investimento_lancar('anuncio',$1,current_date-${ini},current_date-${fim},$2,'Meta Ads (automático)',$3,$4,$5) x`, [c1, valor, substitui, substitui ? 'valor atualizado' : null, chave]);
  const velho = (await lanca(3, 3, 10, 'an-1')).x;
  await lanca(3, 3, 12, 'an-2', velho.id);
  await lanca(20, 20, 5, 'an-3');
  const dd = (await um(`select anuncios_dados('anuncio', current_date-7, current_date-1) x`)).x;
  assert.equal(dd.moeda, 'BRL');
  assert.ok(dd.campanhas.some((c) => c.id === c1 && c.utm_campaign === 'anuncio-x'));
  assert.deepEqual(dd.lancamentos.filter((l) => l.campanha === c1).map((l) => Number(l.valor)), [12], 'só o ativo e dentro da janela');
  const salvar = (r) => db.query('select anuncios_salvar($1, $2)', ['anuncio', JSON.stringify(r)]);
  const res = async () => (await um("select resultado from anuncios_estado where projeto = 'anuncio'")).resultado;
  await salvar({ em: 'T1', meta: { lancados: 1 } });
  assert.deepEqual(await res(), { em: 'T1', meta: { lancados: 1, ok_em: 'T1', falhas: 0 } });
  // falhas seguidas não apagam o último sucesso; a plataforma que deu certo zera as dela
  await salvar({ em: 'T2', meta: { erro: 'Meta Ads: 500' }, google: { lancados: 0 } });
  await salvar({ em: 'T3', meta: { erro: 'Meta Ads: 500' }, google: { erro: 'Google Ads: 401' } });
  const r3 = await res();
  assert.deepEqual([r3.meta.ok_em, r3.meta.falhas, r3.google.ok_em, r3.google.falhas], ['T1', 2, 'T2', 1]);
  await salvar({ em: 'T4', meta: { lancados: 2 } });
  assert.deepEqual([(await res()).meta.ok_em, (await res()).meta.falhas], ['T4', 0]);
}


// cobertura do gasto: dia conferido = lançamento manual vigente (inclusive de R$ 0) ou importação completa dos anúncios (zero
// comprovado); hoje nunca é previsto; a importação sabe de onde recomeçar
{
  const H = '(now() at time zone fuso())::date';
  const dia = async (n) => (await um(`select (${H} - ${n})::text d`)).d;
  await db.exec("insert into projetos(id,nome) values ('cob','Cobertura')");
  const camp = async (nome, utm, ini, fim) => (await um(`select campanha_salvar('cob',null,'social',$1,$2,null,${H}-${ini},${fim == null ? 'null' : `${H}-${fim}`}) x`, [nome, utm])).x.id;
  const ca = await camp('Anúncio', 'cob-a', 30, null), cb = await camp('Folheto', 'cob-b', 9, 5);
  const lanca = (c, ini, fim, valor, por, chave) => um(`select investimento_lancar('cob',$1,${H}-${ini},${H}-${fim},$2,$3,null,null,$4) x`, [c, valor, por, chave]);
  await lanca(ca, 3, 3, 12, 'Meta Ads (automático)', 'cob-1');
  const cob = async () => Object.fromEntries((await um(`select investimento_cobertura('cob', ${H}-9, ${H}) x`)).x.map((x) => [x.campanha, x]));
  let k = await cob();
  // lançamento automático sem a conferência não resolve o dia (a importação sempre lança e confere juntos; religar tira
  // a conferência e o dia volta a pendente até reimportar, auditoria G05)
  assert.deepEqual([k[ca].previstos, k[ca].verificados, k[ca].anuncios], [9, 0, false], 'de -9 a ontem (hoje não), nada conferido');
  // quem já tinha lançamentos automáticos antes desta regra: a migração confere os dias deles uma vez (e roda de novo sem erro)
  await db.exec(readFileSync(new URL('./supabase/migrations/20261222000000_religar_anuncio.sql', import.meta.url), 'utf8'));
  assert.equal((await cob())[ca].verificados, 1, 'o dia lançado antes da regra continua conferido');
  await db.query(`delete from investimento_conferido where projeto = 'cob'`);
  assert.deepEqual([k[cb].previstos, k[cb].verificados, k[cb].pendentes[0]], [5, 0, await dia(9)], 'só a vigência da campanha');
  const pend = async () => (await um(`select anuncios_pendente('cob','meta','Meta Ads (automático)') x`)).x;
  assert.deepEqual(await pend(), { ja: false, desde: await dia(30) }, 'campanha da Meta (tem lançamento dela): pendente desde o início');
  // importação completa de -7 a ontem: confere os dias da campanha da Meta, mesmo os sem gasto; o folheto não é dela
  assert.equal((await um(`select investimento_conferir('cob','meta','Meta Ads (automático)',${H}-7,${H}-1,'{}') n`)).n, 7);
  k = await cob();
  assert.deepEqual([k[ca].verificados, k[ca].anuncios, k[ca].pendentes], [7, true, [await dia(9), await dia(8)]]);
  assert.equal(k[cb].verificados, 0);
  // repetir a importação não duplica; R$ 0 lançado à mão confere os dias do folheto
  await um(`select investimento_conferir('cob','meta','Meta Ads (automático)',${H}-7,${H}-1,'{}') n`);
  assert.equal((await um(`select count(*)::int n from investimento_conferido where projeto='cob'`)).n, 7);
  await lanca(cb, 9, 5, 0, 'Ana', 'cob-zero');
  assert.deepEqual([(await cob())[cb].verificados, (await cob())[cb].pendentes], [5, []]);
  assert.deepEqual(await pend(), { ja: true, desde: await dia(30) }, 'o buraco de antes da janela continua pendente');
  await um(`select investimento_conferir('cob','meta','Meta Ads (automático)',${H}-30,${H}-8,'{}') n`);
  assert.deepEqual(await pend(), { ja: true, desde: null });
  // campanha que casou agora (p_campanhas) entra mesmo sem lançamento; intervalo inválido é recusado
  const cc = await camp('Nova', 'cob-c', 2, null);
  await um(`select investimento_conferir('cob','google','Google Ads (automático)',${H}-2,${H}-1,$1) n`, [[cc]]);
  assert.deepEqual([(await cob())[cc].verificados, (await cob())[cc].previstos], [2, 2]);
  await assert.rejects(db.query(`select investimento_conferir('cob','tiktok','x',${H}-2,${H}-1,'{}')`), /parametro invalido/);
  await assert.rejects(db.query(`select investimento_conferir('cob','meta','x',${H}-1,${H}-2,'{}')`), /parametro invalido/);
  assert.deepEqual((await um(`select anuncios_dados('cob', ${H}-7, ${H}-1) x`)).x.campanhas.find((c) => c.id === ca).inicio, await dia(30));
}

// identidade da campanha: a regra do SQL é a mesma do regras.ts; visitas variantes vão para a única campanha da chave;
// duas campanhas com a mesma chave não dependem da ordem; decisões e vínculos ficam no histórico
{
  // mesma chave nos dois lados, em casos fixos e em textos aleatórios com acento, espaço, "-", "_" e "."
  let semente = 7;
  const aleat = (n) => { semente = (Math.imul(semente, 1103515245) + 12345) >>> 0; return semente % n; };
  const letras = 'aAbBçÇãÃéÉõÕüÜ -_.19\u00a0\u202f\t\u2003\u3000\ufeff';   // espaços especiais: auditoria D02
  const textos = ['Black Friday', ' BLACK_FRIDAY ', 'black--friday', 'Promoção Natal', 'PROMOÇÃO_NATAL', '-natal-', 'natal.26', '', '   ', '___', 'Açaí Ñandu', 'a\u00a0b', 'a\u202fb', '\u00a0natal\u2009', 'a\tb', 'A.1',
    ...Array.from({ length: 300 }, () => Array.from({ length: 1 + aleat(12) }, () => letras[aleat(letras.length)]).join(''))];
  const { rows } = await db.query('select t, campanha_chave(t) k from unnest($1::text[]) t', [textos]);
  for (const r of rows) assert.equal(r.k, R.chaveCampanha(r.t), `chave de ${JSON.stringify(r.t)}`);

  const H = '(now() at time zone fuso())::date', sp = (d) => `((current_date-${d})::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo'`;
  await db.exec("insert into projetos(id,nome,guardar_atribuicao_dias) values ('ident','Identidade',365)");
  const camp = async (utm) => (await um(`select campanha_salvar('ident',null,'social',$1,$1,null,${H}-60,null) x`, [utm])).x.id;
  const bf = await camp('black-friday'), natal = await camp('natal');
  await assert.rejects(db.query(`select campanha_salvar('ident',null,'social','BF 2','black_friday',null,${H}-60,null)`), /utm_campaign ambigua: black-friday/, 'cadastro novo ambíguo é recusado');
  const visita = (s, utm, d = 5) => db.exec(`insert into visitas_origem(projeto,sessao,entrada,fonte,meio,campanha) values ('ident','${s}',${sp(d)},'facebook','social',${utm == null ? 'null' : `'${utm}'`})`);
  await visita('i1', 'black-friday'); await visita('i2', 'black friday'); await visita('i3', 'black_friday'); await visita('i4', 'natal'); await visita('i5', 'outra');
  const periodo = async () => (await um(`select campanhas_periodo('ident',current_date-10,current_date) x`)).x;
  let per = await periodo();
  assert.equal(per.campanhas.find((c) => c.campanha === bf).visitas, 3, '"black friday" e "black_friday" vão para black-friday (única com a chave)');
  assert.deepEqual(per.sem_campanha.map((x) => x.campanha), ['outra']);
  // conflito antigo (cadastrado antes da regra): black_friday entra direto na tabela
  const bf2 = (await um(`insert into campanhas(projeto,canal,nome,utm_campaign,inicio) values ('ident','social','BF 2','black_friday',${H}-60) returning id`)).id;
  per = await periodo();
  assert.deepEqual([per.campanhas.find((c) => c.campanha === bf).visitas, per.campanhas.find((c) => c.campanha === bf2).visitas], [1, 1], 'cada idêntica na sua');
  assert.deepEqual(per.sem_campanha.map((x) => x.campanha).sort(), ['black friday', 'outra'], 'a variante fica sem campanha, não na primeira da lista');
  const tab = async () => (await um(`select campanhas_tabela('ident',current_date-10,current_date,'safra','ultimo') x`)).x;
  assert.deepEqual((await tab()).conflitos, [{ chave: 'black-friday', campanhas: [bf, bf2], visitas: 1 }]);
  // a função do SQL e a do regras.ts decidem igual, valor a valor
  const lista = (await um(`select jsonb_agg(jsonb_build_object('id', id, 'utm_campaign', utm_campaign)) x from campanhas where projeto='ident'`)).x;
  const confere = async (apelidos = []) => { for (const v of ['black-friday', 'Black Friday', 'BLACK_FRIDAY', 'black_friday', 'natal', 'Natal ', 'outra', '']) {
    assert.equal((await um('select campanha_da_utm($1,$2) c', ['ident', v])).c, R.resolverCampanha(v, lista, apelidos).campanha, `destino de ${JSON.stringify(v)}`); } };
  await confere();
  let ident = (await um(`select campanhas_identidade('ident') x`)).x;
  assert.deepEqual(ident.conflitos.map((k) => [k.chave, k.campanhas.map((c) => c.id), k.decisao, k.variantes]), [['black-friday', [bf, bf2], null, [{ valor: 'black friday', visitas: 1 }]]]);
  // decidir: a variante vai para a escolhida, entra no histórico; só entre as campanhas da chave; desfazer volta o conflito
  await assert.rejects(db.query(`select campanha_apelidar('ident','Black Friday',$1,'Ana')`, [natal]), /campanha nao encontrada/);
  await um(`select campanha_apelidar('ident','Black Friday',$1,'Ana') x`, [bf2]);
  await confere([{ chave: 'black-friday', campanha: bf2 }]);
  assert.deepEqual([(await tab()).conflitos, (await periodo()).campanhas.find((c) => c.campanha === bf2).visitas], [[], 2]);
  await um(`select campanha_apelidar('ident','black-friday',null,'Bia') x`);
  assert.equal((await tab()).conflitos.length, 1, 'desfeita: conflito de volta');
  ident = (await um(`select campanhas_identidade('ident') x`)).x;
  assert.deepEqual(ident.decisoes.map((d) => [d.tipo, d.chave, d.de, d.para, d.por]), [['apelido', 'black-friday', bf2, null, 'Bia'], ['apelido', 'black-friday', null, bf2, 'Ana']]);
  // vínculo do anúncio: a importação não troca o que existe; a decisão manual troca e fica no histórico; ID igual em outra conta é outro
  const vinc = (conta, ext, nome, c, origem, por) => um(`select anuncio_vincular('ident','meta',$1,$2,$3,$4,$5,$6) x`, [conta, ext, nome, c, origem, por]);
  await vinc('act_1', '55', 'Black Friday', bf, 'nome', 'Meta Ads (automático)');
  assert.equal((await vinc('act_1', '55', 'BF renomeada', natal, 'nome', 'Meta Ads (automático)')).x.campanha, bf, 'pelo nome nunca troca');
  await vinc('act_2', '55', 'Outra conta', natal, 'nome', 'Meta Ads (automático)');
  assert.equal((await vinc('act_1', '55', null, bf2, 'manual', 'Ana')).x.campanha, bf2);
  await vinc('act_1', '55', null, null, 'manual', 'Ana');
  ident = (await um(`select campanhas_identidade('ident') x`)).x;
  assert.deepEqual(ident.vinculos.map((v) => [v.conta, v.externo, v.campanha, v.origem]), [['act_2', '55', natal, 'nome']]);
  assert.deepEqual(ident.decisoes.slice(0, 2).map((d) => [d.tipo, d.chave, d.de, d.para]), [['vinculo', 'meta:act_1:55', bf2, null], ['vinculo', 'meta:act_1:55', bf, bf2]]);
  await assert.rejects(vinc('act_1', '56', 'x', 999999, 'manual', 'Ana'), /campanha nao encontrada/);
  await assert.rejects(vinc('act_1', '56', 'x', null, 'nome', 'Ana'), /parametro invalido/);
  // gasto de duas plataformas: o dia só fica conferido com as duas resolvidas; lançamento manual vale o dia inteiro
  await um(`select anuncio_vincular('ident','meta','act_1','70','Natal',$1,'nome','Meta Ads (automático)') x`, [natal]);
  await um(`select anuncio_vincular('ident','google','111','80','Natal',$1,'nome','Google Ads (automático)') x`, [natal]);
  await um(`select investimento_conferir('ident','meta','Meta Ads (automático)',${H}-3,${H}-1,'{}') n`);
  const cobN = async () => (await um(`select investimento_cobertura('ident',${H}-3,${H}-1) x`)).x.find((x) => x.campanha === natal);
  let k = await cobN();
  assert.deepEqual([k.previstos, k.verificados, k.fontes, k.fontes_pendentes], [3, 0, ['google', 'meta'], ['google']], 'só a Meta conferiu: nenhum dia completo');
  await um(`select investimento_lancar('ident',$1,${H}-1,${H}-1,0,'Ana',null,null,'ident-zero') x`, [natal]);
  await um(`select investimento_conferir('ident','google','Google Ads (automático)',${H}-2,${H}-2,'{}') n`);
  k = await cobN();
  assert.deepEqual([k.verificados, k.pendentes, k.fontes_pendentes], [2, [(await um(`select (${H}-3)::text d`)).d], ['google']], 'dia 2: as duas; dia 1: manual; dia 3: falta o Google');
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
  await db.exec(`update coleta_mudancas set em = em - interval '400 days' where projeto='teste'`);   // metas medidas desde então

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
  const tabNegocios = (await um(`select campanhas_tabela('teste',current_date-45,current_date-35,'safra','primeiro') x`)).x;
  assert.equal(tabNegocios.visao, 'safra'); assert.equal(tabNegocios.toque, 'primeiro'); assert.ok(tabNegocios.negocios?.cobertura);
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
{
  const camp = (await um(`select id from campanhas where projeto='teste' order by id limit 1`))?.id ?? null;
  const neg = { id: 'deal-001', estagio: 'fechado', data: '2026-12-01', receita: 100, referencia: 250, motivo_perda: null,
    declarada_campanha: camp, declarada_canal: null, codigos: [] };
  const salvar = async (n) => um(`select negocio_salvar('teste',$1::jsonb,'api') x`, [JSON.stringify(n)]);
  assert.equal((await salvar(neg)).x.mudou, true);
  assert.equal((await salvar(neg)).x.mudou, false, 'reenvio igual não cria histórico');
  assert.equal((await um(`select count(*)::int n from negocios_historico where projeto='teste' and negocio='deal-001'`)).n, 1);
  const comCodigo = { ...neg, codigos: [{ codigo: 'sessao-deal-001', data: '2026-11-20' }] };
  assert.equal((await salvar(comCodigo)).x.mudou, true);
  assert.equal((await um(`select count(*)::int n from negocios_codigos where projeto='teste' and negocio='deal-001'`)).n, 1);
  assert.equal((await salvar(neg)).x.mudou, true, 'lista vazia substitui a anterior');
  assert.equal((await um(`select count(*)::int n from negocios_codigos where projeto='teste' and negocio='deal-001'`)).n, 0);
  assert.equal((await um(`select count(*)::int n from negocios_historico where projeto='teste' and negocio='deal-001'`)).n, 3);
  assert.equal((await db.query(`select has_function_privilege('anon','negocio_salvar(text,jsonb,text,boolean,jsonb,text)','execute') ok`)).rows[0].ok, false);
  // atribuição desligada: não recebe negócio
  await assert.rejects(db.query(`select negocio_salvar('outro-projeto',$1::jsonb,'api')`, [JSON.stringify(neg)]), /atribuicao desligada/);
}

// Receita por campanha: primeiro/último toque, assistidos, safra × calendário, declarado, sem origem, código sem origem,
// maturação, lista e retenção — num projeto só deste teste, com as visitas gravadas direto na origem
{
  const hoje = (await um(`select current_date::text d`)).d;
  const dia = (n) => { const d = new Date(hoje + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  await db.exec(`insert into projetos(id,nome,guardar_atribuicao_dias) values ('roi','ROI',3650)`);
  await db.query(`update projetos set atribuicao=$1::jsonb where id='roi'`, [JSON.stringify({ conversoes: ['lead'],
    receita: { tipo: 'liquida', unidade: 'contrato', base: 'valor pago' }, estagios: ['lead', 'fechado', 'perdido'], motivos_perda: ['preço'], maturacao_percentil: 80 })]);
  await db.exec(`update projetos set moeda='USD' where id='roi'`);   // sem lançamento ainda: pode trocar
  const camp = {};
  for (const [k, canal] of [['a', 'social'], ['b', 'busca'], ['c', 'video']]) camp[k] = (await um(`select campanha_salvar('roi',null,$1,$2,$3,null,current_date-90,null) x`, [canal, 'Campanha ' + k, k])).x.id;
  const sp = (d) => `((current_date-${d})::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo'`;
  await db.exec(`insert into visitas_origem(projeto,sessao,entrada,fonte,meio,campanha) values
    ('roi','s1',${sp(40)},'instagram','social','a'), ('roi','s2',${sp(38)},'google','cpc','b'),
    ('roi','s3',${sp(39)},'youtube','video','c'), ('roi','s4',${sp(40)},'instagram','social',null),
    ('roi','s6',${sp(20)} - interval '3 hours','instagram','social','a'), ('roi','s7',${sp(20)} + interval '6 hours','google','cpc','b'),
    ('roi','s8',${sp(34)},'youtube','video','c'), ('roi','s9',${sp(25)},'google','cpc','b')`);   // s5: visita que não está guardada
  const salvar = (n) => um(`select negocio_salvar('roi',$1::jsonb,'api') x`, [JSON.stringify({ receita: null, referencia: null, motivo_perda: null,
    declarada_campanha: null, declarada_canal: null, codigos: [], ...n })]);
  const cod = (s, d) => ({ codigo: s, data: dia(d) });
  await salvar({ id: 'N1', estagio: 'fechado', data: dia(5), receita: 1000, referencia: 900000, codigos: [cod('s1', 40), cod('s3', 39), cod('s2', 38)] });
  await salvar({ id: 'N2', estagio: 'fechado', data: dia(30), receita: 500, codigos: [cod('s1', 40)] });
  await salvar({ id: 'N3', estagio: 'perdido', data: dia(20), motivo_perda: 'preço', codigos: [cod('s4', 40)] });
  await salvar({ id: 'N4', estagio: 'fechado', data: dia(10), receita: 200, codigos: [cod('s4', 40)] });
  await salvar({ id: 'N5', estagio: 'fechado', data: dia(10), receita: 300, declarada_canal: 'indicacao' });
  await salvar({ id: 'N6', estagio: 'fechado', data: dia(10), receita: 50 });
  await salvar({ id: 'N7', estagio: 'fechado', data: dia(10), receita: 70, codigos: [cod('s5', 41)] });
  await salvar({ id: 'N8', estagio: 'lead', codigos: [cod('s2', 38)] });
  await salvar({ id: 'N9', estagio: 'fechado', data: dia(2), receita: 10, codigos: [cod('s4', 40)] });
  // N11: dois toques no mesmo dia (9h em a, 18h em b); o CRM manda as datas na ordem errada
  await salvar({ id: 'N11', estagio: 'fechado', data: dia(16), receita: 100, codigos: [cod('s7', 20), cod('s6', 20)] });
  // N12: um código depois do fechamento (s9) não participa; N13: todos depois do fechamento, e não some
  await salvar({ id: 'N12', estagio: 'fechado', data: dia(30), receita: 40, codigos: [cod('s8', 34), cod('s9', 25)] });
  await salvar({ id: 'N13', estagio: 'fechado', data: dia(30), receita: 25, codigos: [cod('s9', 25)] });
  await assert.rejects(db.exec(`update projetos set moeda='EUR' where id='roi'`), /moeda travada/, 'com negócio gravado, a moeda não muda');
  assert.equal((await um(`select recebido_em is not null ok from negocios_estado where projeto='roi'`)).ok, true);
  // receita bruta → comissão com negócios guardados mudaria o sentido dos valores antigos
  await assert.rejects(db.query(`update projetos set atribuicao=jsonb_set(atribuicao,'{receita,tipo}','"comissao"') where id='roi'`), /receita travada/);
  await assert.rejects(db.query(`update projetos set atribuicao=jsonb_set(atribuicao,'{receita,base}','"valor pago sem taxa"') where id='roi'`), /receita travada/, 'a base também');
  // limpar e configurar de novo seria o mesmo que trocar: limpar também é recusado
  await assert.rejects(db.query(`update projetos set atribuicao=null where id='roi'`), /receita travada/);
  await db.query(`update projetos set atribuicao=jsonb_set(atribuicao,'{motivos_perda}','["preço","prazo"]') where id='roi'`);   // o resto muda
  // configuração validada pelo servidor diferente da gravada (mudou entre a leitura e a trava): recusa
  await assert.rejects(um(`select negocio_salvar('roi',$1::jsonb,'api',false,'{"estagios":["lead"]}'::jsonb) x`, [JSON.stringify({ id: 'N-cfg', estagio: 'lead', codigos: [] })]), /configuracao mudou/);
  assert.equal((await um(`select negocio_salvar('roi',$1::jsonb,'api',false,(select atribuicao from projetos where id='roi')) x`, [JSON.stringify({ id: 'N-cfg', estagio: 'lead', codigos: [] })])).x.mudou, true);
  await db.query(`delete from negocios where projeto='roi' and id='N-cfg'`);
  // a moeda com que o servidor validou mudou antes da trava: recusa
  await assert.rejects(um(`select negocio_salvar('roi',$1::jsonb,'api',false,null,'EUR') x`, [JSON.stringify({ id: 'N-cfg', estagio: 'lead', codigos: [] })]), /configuracao mudou/);
  // aberto reenviado sem mudança: conta como confirmado agora (a faxina mede a última vez que o CRM o mandou)
  await salvar({ id: 'N-ab', estagio: 'lead', data: dia(400), codigos: [] });
  await db.query(`update negocios set atualizado_em=now()-interval '500 days' where projeto='roi' and id='N-ab'`);
  assert.equal((await salvar({ id: 'N-ab', estagio: 'lead', data: dia(400), codigos: [] })).x.mudou, false);
  assert.equal((await um(`select atualizado_em>now()-interval '1 minute' ok from negocios where projeto='roi' and id='N-ab'`)).ok, true, 'reenvio idêntico renova a confirmação');
  await db.query(`delete from negocios where projeto='roi' and id='N-ab'`);
  // recebido_em não volta no tempo
  await db.query(`update negocios_estado set recebido_em=now()+interval '1 hour' where projeto='roi'`);
  await salvar({ id: 'N13', estagio: 'fechado', data: dia(30), receita: 25, codigos: [cod('s9', 25)] });
  assert.equal((await um(`select recebido_em>now()+interval '50 minutes' ok from negocios_estado where projeto='roi'`)).ok, true, 'greatest: não retrocede');
  // investimento com a moeda que o operador viu: outra moeda, recusado
  await assert.rejects(db.query(`select investimento_lancar_em('JPY','roi',$1,current_date-3,current_date-2,10,'T',null,null,'moeda-x')`, [camp.a]), /moeda mudou/);
  const tabela = async (a, b, visao, toque) => (await um(`select campanhas_tabela('roi',current_date-${a},current_date-${b},$1,$2) x`, [visao, toque])).x;
  const linha = (t, k) => t.negocios.campanhas[String(camp[k])] ?? null;
  const receitaMedida = (t) => Object.values(t.negocios.campanhas).reduce((s, x) => s + Number(x.receita), 0) + Number(t.negocios.sem_campanha.receita);

  const ult = await tabela(45, 35, 'safra', 'ultimo');
  assert.equal(ult.moeda, 'USD', 'moeda do projeto');
  assert.deepEqual([linha(ult, 'a').fechamentos, Number(linha(ult, 'a').receita)], [1, 500], 'último toque: N2 fica em a');
  assert.deepEqual([linha(ult, 'b').fechamentos, Number(linha(ult, 'b').receita), linha(ult, 'b').abertos], [1, 1000, 1], 'N1 vai para o último código (b); N8 aberto');
  assert.deepEqual([Number(linha(ult, 'c').assistidos.negocios), Number(linha(ult, 'c').assistidos.receita), linha(ult, 'c').fechamentos], [1, 1000, 0], 'c assistiu N1 sem receber');
  assert.equal(Number(linha(ult, 'a').assistidos.negocios), 0, 'o primeiro toque não é assistido no último toque');
  assert.deepEqual([ult.negocios.sem_campanha.fechamentos, Number(ult.negocios.sem_campanha.receita), ult.negocios.sem_campanha.perdidos], [2, 210, 1], 'orgânico: N4 e N9 fechados, N3 perdido');
  assert.deepEqual(ult.negocios.sem_campanha_origens.map((x) => [x.fonte, x.meio, x.campanha, x.fechamentos]), [['instagram', 'social', null, 2]]);
  assert.ok(ult.negocios.recebido_em);
  assert.equal(ult.negocios.completo, false, 'recebido não é completo: ninguém declarou');
  const pri = await tabela(45, 35, 'safra', 'primeiro');
  assert.deepEqual([linha(pri, 'a').fechamentos, Number(linha(pri, 'a').receita)], [2, 1500], 'primeiro toque: N1 e N2 em a');
  assert.equal(linha(pri, 'b').fechamentos, 0);
  assert.equal(receitaMedida(ult), 1710); assert.equal(receitaMedida(pri), 1710, 'primeiro e último fecham cada um em 100% da receita medida');
  assert.deepEqual(ult.negocios.cobertura, { fechados: 0, medidos: 0, declarados: 0, sem_origem: 0 }, 'cobertura é pela data de fechamento, também na safra');
  assert.deepEqual([ult.negocios.maturacao.janela_dias, ult.negocios.maturacao.em_maturacao, ult.negocios.maturacao.abertos, ult.negocios.maturacao.observacoes], [35, true, 1, 7],
    'p80 de 4, 5, 10, 30, 31, 35, 38 dias (um por negócio) = 35; há negócio aberto na safra');
  // mesmo dia: o último toque é a visita mais tarde (b, 18h), o primeiro a mais cedo (a, 9h); o outro não é intermediário
  const dia20u = await tabela(21, 19, 'safra', 'ultimo'), dia20p = await tabela(21, 19, 'safra', 'primeiro');
  assert.deepEqual([linha(dia20u, 'b')?.fechamentos, linha(dia20u, 'a')], [1, null], 'último toque no mesmo dia = o mais tarde');
  assert.deepEqual([linha(dia20p, 'a')?.fechamentos, linha(dia20p, 'b')], [1, null], 'primeiro toque no mesmo dia = o mais cedo');
  // código depois do fechamento não participa: N12 fica em c (s8), mesmo com s9 (b) mais recente
  const s34 = await tabela(35, 33, 'safra', 'ultimo');
  assert.deepEqual([linha(s34, 'c').fechamentos, Number(linha(s34, 'c').receita)], [1, 40]);
  const cal30 = await tabela(31, 29, 'calendario', 'ultimo');
  assert.deepEqual(cal30.negocios.cobertura, { fechados: 3, medidos: 2, declarados: 0, sem_origem: 1 }, 'N13 (só código depois do fechamento) continua na cobertura');
  assert.deepEqual([cal30.negocios.codigo_sem_origem.fechamentos, Number(cal30.negocios.codigo_sem_origem.receita)], [1, 25]);
  assert.equal(linha(cal30, 'b'), null, 's9 depois do fechamento não dá nada a b');

  const cal = await tabela(15, 0, 'calendario', 'ultimo');
  assert.deepEqual(cal.negocios.cobertura, { fechados: 6, medidos: 3, declarados: 1, sem_origem: 2 }, 'calendário: N1, N4, N9 medidos; N5 declarado; N6 e N7 sem origem');
  assert.deepEqual([linha(cal, 'b').fechamentos, linha(cal, 'a')], [1, null], 'N2 fechou fora do período');
  assert.deepEqual(cal.negocios.declarados.map((x) => [x.canal, x.fechamentos, Number(x.receita)]), [['indicacao', 1, 300]]);
  assert.deepEqual([cal.negocios.sem_origem.fechamentos, Number(cal.negocios.sem_origem.receita)], [1, 50]);
  assert.deepEqual([cal.negocios.codigo_sem_origem.fechamentos, Number(cal.negocios.codigo_sem_origem.receita)], [1, 70], 'código de visita não guardada');
  assert.equal(cal.negocios.maturacao.em_maturacao, null, 'maturação só na safra');
  const antes = await tabela(90, 60, 'calendario', 'ultimo');
  assert.deepEqual([antes.negocios.codigo_sem_origem.fechamentos, antes.negocios.cobertura.fechados], [0, 0], 'código sem origem conta só no período dele');

  const lista = (await um(`select negocios_lista('roi') x`)).x;
  assert.equal(lista.length, 12);
  assert.deepEqual(lista.find((n) => n.id === 'N1').codigos.map((c) => c.codigo), ['s1', 's3', 's2']);
  // retenção: com prazo de 30 dias, a faxina do dia apaga o negócio de 60 dias e mantém os outros
  await salvar({ id: 'N10', estagio: 'perdido', data: dia(60), motivo_perda: 'preço' });
  await db.exec(`update negocios_historico set quando=now()-interval '40 days' where projeto='roi' and negocio='N2'`);
  await db.exec(`update projetos set guardar_atribuicao_dias=30 where id='roi'; delete from sais`);
  await porteiro('roi', '10.0.0.1', 'ua');
  assert.deepEqual((await db.query(`select id from negocios where projeto='roi' order by id`)).rows.map((x) => x.id),
    ['N1', 'N11', 'N12', 'N13', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'N9']);
  const hist = async (n) => (await um(`select count(*)::int n from negocios_historico where projeto='roi' and negocio=$1`, [n])).n;
  assert.deepEqual([await hist('N10'), await hist('N2'), await hist('N1')], [0, 0, 1], 'histórico some com o negócio e pelo prazo');
  // a visita expirou (s1 a s4 tinham ~40 dias), mas a origem copiada no código mantém a atribuição
  assert.equal((await um(`select count(*)::int n from visitas_origem where projeto='roi' and sessao in ('s1','s2','s3','s4')`)).n, 0);
  const calDepois = await tabela(15, 0, 'calendario', 'ultimo');
  assert.deepEqual([linha(calDepois, 'b').fechamentos, calDepois.negocios.cobertura.medidos], [1, 3], 'N1 continua em b depois de a visita expirar');
}

// maturação (um valor por negócio, desconhecida com menos de 5), webhook atrasado e desligar a atribuição
{
  await db.exec(`insert into projetos(id,nome,guardar_atribuicao_dias,atribuicao) values ('mat','M',365,'{"estagios":["lead","fechado","perdido"]}')`);
  await db.exec(`insert into visitas_origem(projeto,sessao,entrada,fonte,meio,campanha)
    select 'mat','m'||g,((current_date-20)::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo','x','y',null from generate_series(1,5) g`);
  const hoje = (await um(`select (current_date-20)::text d`)).d;
  const salvar = (n) => um(`select negocio_salvar('mat',$1::jsonb,'api') x`, [JSON.stringify({ receita: null, referencia: null, motivo_perda: null,
    declarada_campanha: null, declarada_canal: null, codigos: [], ...n })]);
  await salvar({ id: 'M1', estagio: 'fechado', data: (await um(`select (current_date-10)::text d`)).d, receita: 1,
    codigos: [1, 2, 3, 4, 5].map((g) => ({ codigo: 'm' + g, data: hoje })) });
  const mat = (await um(`select campanhas_tabela('mat',current_date-21,current_date-19,'safra','ultimo') x`)).x.negocios.maturacao;
  assert.deepEqual([mat.janela_dias, mat.em_maturacao], [null, null], '5 códigos de 1 negócio não são 5 negócios; sem base, maturação desconhecida');
  // webhook atrasado: versão mais antiga do CRM não sobrescreve a mais nova
  await salvar({ id: 'M2', estagio: 'lead', origem_em: '2026-12-05T00:00:00Z' });
  const velho = (await salvar({ id: 'M2', estagio: 'perdido', data: hoje, motivo_perda: 'x', origem_em: '2026-12-01T00:00:00Z' })).x;
  assert.deepEqual([velho.mudou, velho.ignorado, (await um(`select estagio from negocios where projeto='mat' and id='M2'`)).estagio], [false, 'versao_antiga', 'lead']);
  assert.equal((await salvar({ id: 'M2', estagio: 'lead', origem_em: '2026-12-06T00:00:00Z' })).x.ignorado, undefined, 'versão mais nova passa');
  // desligar a atribuição apaga na hora negócios, códigos e histórico
  await db.exec(`update projetos set guardar_atribuicao_dias=null where id='mat'`);
  assert.deepEqual([(await um(`select count(*)::int n from negocios where projeto='mat'`)).n, (await um(`select count(*)::int n from negocios_historico where projeto='mat'`)).n], [0, 0]);
  await db.exec(`update projetos set moeda='EUR' where id='mat'`);   // sem negócio nem investimento: troca
}

// versões (igual com conteúdo diferente, planilha sem versão sobre negócio da API), prazo na entrada, período completo,
// desligar e religar, view marcada que chega depois do negócio, toques conhecido e desconhecido no mesmo dia,
// previsão vencida de negócio aberto e fechamento de amanhã
{
  // "hoje" é o dia de São Paulo, como nas funções (fuso()): current_date é UTC e das 21h à meia-noite de São Paulo já é amanhã
  const HOJE = '(now() at time zone fuso())::date';
  await db.exec(`insert into projetos(id,nome,guardar_atribuicao_dias,atribuicao) values ('ver','V',365,'{"estagios":["lead","fechado","perdido"]}')`);
  const cv = (await um(`select campanha_salvar('ver',null,'social','Campanha v','v',null,${HOJE}-90,null) x`)).x.id;
  const cw = (await um(`select campanha_salvar('ver',null,'busca','Campanha w','w',null,${HOJE}-90,null) x`)).x.id;
  const d = async (n) => (await um(`select (${HOJE}-${n})::text d`)).d;
  const sp = (n) => `((${HOJE}-${n})::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo'`;
  await db.exec(`insert into visitas_origem(projeto,sessao,entrada,fonte,meio,campanha) values
    ('ver','v1',${sp(20)},'instagram','social','v'), ('ver','p1',${sp(15)},'direto',null,null),
    ('ver','o1',${sp(34)},'instagram','social','v'), ('ver','o2',${sp(25)},'google','cpc','w')`);
  const salvar = (n, sob = false) => um(`select negocio_salvar('ver',$1::jsonb,$2,$3) x`, [JSON.stringify({ receita: null, referencia: null, motivo_perda: null,
    declarada_campanha: null, declarada_canal: null, codigos: [], ...n }), n.via ?? 'api', sob]);
  const tab = async (a, b, visao, toque) => (await um(`select campanhas_tabela('ver',${HOJE}-${a},${HOJE}-${b},$1,$2) x`, [visao, toque])).x;
  // mesmo atualizado_em com conteúdo diferente: conflito, não sobrescreve
  await salvar({ id: 'V1', estagio: 'lead', origem_em: '2026-12-05T00:00:00Z' });
  await assert.rejects(salvar({ id: 'V1', estagio: 'perdido', data: await d(1), motivo_perda: 'x', origem_em: '2026-12-05T00:00:00Z' }), /conflito de versao/);
  assert.equal((await salvar({ id: 'V1', estagio: 'lead', origem_em: '2026-12-05T00:00:00Z' })).x.mudou, false, 'mesma versão, mesmo conteúdo: sem mudança');
  // planilha sem versão sobre negócio versionado pela API: só com sobrescrever
  const semVersao = (await salvar({ id: 'V1', estagio: 'fechado', data: await d(1), receita: 10, via: 'planilha' })).x;
  assert.deepEqual([semVersao.mudou, semVersao.ignorado, 'negocio' in semVersao, (await um(`select estagio from negocios where projeto='ver' and id='V1'`)).estagio],
    [false, 'versionado', false, 'lead'], 'não sobrescreve e não devolve o negócio guardado');
  assert.equal((await salvar({ id: 'V1', estagio: 'fechado', data: await d(1), receita: 10, via: 'planilha' }, true)).x.mudou, true, 'com sobrescrever, corrige');
  assert.equal((await um(`select origem_em::text v from negocios where projeto='ver' and id='V1'`)).v.slice(0, 10), '2026-12-05', 'a versão da API continua');
  // versão antiga não devolve o negócio guardado (a chave do CRM só grava)
  const velho = (await salvar({ id: 'V1', estagio: 'lead', origem_em: '2026-12-01T00:00:00Z' })).x;
  assert.deepEqual([velho.ignorado, 'negocio' in velho], ['versao_antiga', false]);
  // mais velho que o prazo de guarda: recusado na entrada (a faxina apagaria)
  await assert.rejects(salvar({ id: 'V2', estagio: 'perdido', data: await d(400), motivo_perda: 'x' }), /fora do prazo/);
  // conhecido e desconhecido no mesmo dia: primeiro e último são as duas pontas da mesma fila
  await salvar({ id: 'V3', estagio: 'fechado', data: await d(10), receita: 30, codigos: [{ codigo: 'v1', data: await d(20) }, { codigo: 'x1', data: await d(20) }] });
  const p20 = await tab(21, 19, 'safra', 'primeiro'), c10u = await tab(11, 9, 'calendario', 'ultimo');
  assert.equal(p20.negocios.campanhas[String(cv)].fechamentos, 1, 'primeiro toque: a visita conhecida');
  assert.deepEqual([c10u.negocios.campanhas[String(cv)], c10u.negocios.codigo_sem_origem.fechamentos], [undefined, 1], 'último toque: o código sem visita');
  // negócio aberto com previsão vencida: o toque depois da previsão ainda conta (aberto vai até hoje)
  await salvar({ id: 'V4', estagio: 'lead', data: await d(30), codigos: [{ codigo: 'o1', data: await d(34) }, { codigo: 'o2', data: await d(25) }] });
  assert.equal((await tab(26, 24, 'safra', 'ultimo')).negocios.campanhas[String(cw)].abertos, 1, 'último toque do aberto: o2, depois da previsão');
  // fechamento com data de amanhã (fuso do CRM): ainda aberto aqui, não fechado
  await salvar({ id: 'V5', estagio: 'fechado', data: (await um(`select (${HOJE}+1)::text d`)).d, receita: 99, codigos: [{ codigo: 'o2', data: await d(25) }] });
  const t25 = (await tab(26, 24, 'safra', 'ultimo')).negocios.campanhas[String(cw)];
  assert.deepEqual([t25.fechamentos, t25.abertos], [0, 2]);
  // view marcada chega depois do negócio: a origem do negócio acompanha a da visita, e a cópia final fica quando expira
  await salvar({ id: 'V6', estagio: 'fechado', data: await d(5), receita: 70, codigos: [{ codigo: 'p1', data: await d(15) }] });
  assert.equal((await tab(16, 14, 'safra', 'ultimo')).negocios.sem_campanha.fechamentos, 1, 'antes: direto, sem campanha');
  await db.exec(`update visitas_origem set fonte='instagram',meio='social',campanha='v',marcada=true where projeto='ver' and sessao='p1'`);
  assert.equal((await tab(16, 14, 'safra', 'ultimo')).negocios.campanhas[String(cv)].fechamentos, 1, 'depois da view marcada: campanha v');
  await db.exec(`update visitas_origem set entrada=entrada-interval '400 days' where projeto='ver' and sessao='p1'; delete from sais`);
  await porteiro('ver', '10.0.0.3', 'ua');
  assert.deepEqual(Object.values(await um(`select fonte,campanha from negocios_codigos where projeto='ver' and sessao='p1'`)), ['instagram', 'v'], 'a faxina copiou a versão final antes de apagar a visita');
  // período completo declarado: indicadores conclusivos só dentro dele
  assert.equal((await tab(16, 14, 'calendario', 'ultimo')).negocios.completo, false);
  await um(`select negocios_completo_salvar('ver',${HOJE}-60,${HOJE}) x`);
  assert.deepEqual([(await tab(16, 14, 'calendario', 'ultimo')).negocios.completo, (await tab(16, 14, 'safra', 'ultimo')).negocios.completo, (await tab(90, 70, 'safra', 'ultimo')).negocios.completo],
    [true, true, false], 'safra precisa da base completa do início do período até hoje');
  await um(`select negocios_completo_salvar('ver',${HOJE}-60,${HOJE}-30) x`);
  assert.deepEqual([(await tab(50, 40, 'calendario', 'ultimo')).negocios.completo, (await tab(50, 40, 'safra', 'ultimo')).negocios.completo], [true, false]);
  // webhook parado: a confirmação não avança sozinha (receber negócio não muda completo_ate)
  await salvar({ id: 'V7', estagio: 'lead' });
  assert.equal((await um(`select completo_ate=${HOJE}-30 ok from negocios_estado where projeto='ver'`)).ok, true);
  await assert.rejects(um(`select negocios_completo_salvar('ver',${HOJE}+1,${HOJE}+1) x`), /periodo invalido/);
  await assert.rejects(um(`select negocios_completo_salvar('ver',${HOJE}-10,null) x`), /periodo invalido/, 'sem data final');
  await assert.rejects(um(`select negocios_completo_salvar('ver',${HOJE}-400,${HOJE}) x`), /periodo invalido/, 'antes do prazo de guarda');
  // retenção 365 → 30 → faxina → 365: a confirmação perde o que foi apagado e não volta
  await um(`select negocios_completo_salvar('ver',${HOJE}-300,${HOJE}-5) x`);
  await db.exec(`update projetos set guardar_atribuicao_dias=30 where id='ver'; delete from sais`);
  await porteiro('ver', '10.0.0.4', 'ua');
  await db.exec(`update projetos set guardar_atribuicao_dias=365 where id='ver'`);
  assert.equal((await um(`select completo_desde::text d from negocios_estado where projeto='ver'`)).d, await d(30), 'encurtada até o prazo');
  assert.equal((await tab(50, 40, 'calendario', 'ultimo')).negocios.completo, false, 'o período apagado não volta a ser completo');
  // aberto com previsão antiga e mudança recente: a faxina não apaga negócio vivo
  assert.equal((await um(`select count(*)::int n from negocios where projeto='ver' and id='V4'`)).n, 1, 'V4 (previsão de 30 dias atrás) continua');
  await um(`select negocios_completo_salvar('ver',${HOJE}-20,${HOJE}-10) x`);
  await db.exec(`update projetos set guardar_atribuicao_dias=30 where id='ver'; update negocios_estado set completo_desde=${HOJE}-40, completo_ate=${HOJE}-35 where projeto='ver'; delete from sais`);
  await porteiro('ver', '10.0.0.5', 'ua');
  assert.equal((await um(`select completo_desde is null and completo_ate is null ok from negocios_estado where projeto='ver'`)).ok, true, 'todo apagado: declaração some');
  await db.exec(`update projetos set guardar_atribuicao_dias=365 where id='ver'`);
  // desligar e religar: o estado da base some com os negócios (religar não acha "recebido" numa base vazia)
  await db.exec(`update projetos set guardar_atribuicao_dias=null where id='ver'`);
  await db.exec(`update projetos set guardar_atribuicao_dias=365 where id='ver'`);
  const religado = (await tab(16, 14, 'calendario', 'ultimo')).negocios;
  assert.deepEqual([religado.recebido_em, religado.completo, religado.completo_desde], [null, false, null]);
}

// FUN-02/03: o cenário do plano (100 visitas; 60 viram o produto, 50 reservaram, só 10 depois do produto)
{
  await db.exec("insert into projetos(id,nome) values ('funil','Funil'), ('funil2','Funil 2')");
  const linhas = [];
  for (let i = 1; i <= 100; i++) {
    const s = `f${i}`, viu = i <= 60, reservou = i <= 10 || i > 60 && i <= 100;
    linhas.push(`('funil','${s}','p${s}','view','/','{"disp":"${i % 2 ? 'celular' : 'computador'}","fonte":"${i <= 30 ? 'instagram' : 'google'}","entrada":1}',now() - interval '1 hour')`);
    if (viu) linhas.push(`('funil','${s}','p${s}','etapa','/p','{"nome":"produto","ordem":1,"seg":10}',now() - interval '1 hour')`);
    if (reservou) linhas.push(`('funil','${s}','p${s}','etapa','/r','{"nome":"reserva","ordem":2,"seg":${i <= 10 ? 40 : 20}}',now() - interval '1 hour')`);
  }
  await db.exec(`insert into eventos(projeto,sessao,pv,tipo,caminho,dados,criado) values ${linhas.join(',')}`);
  const r = (await um(`select relatorio_periodo('funil', now() - interval '1 day', now()) x`)).x;
  assert.deepEqual(r.funil.filter((x) => x.ordem >= 0).map((x) => [x.etapa, x.sessoes]), [['produto', 60], ['reserva', 50]], 'alcance de 60 e 50');
  // Fixture fictícia: 40 visitas reservaram sem ver produto. Contam no alcance, mas só 10 concluíram o funil.
  assert.equal(r.entradas_funil.reduce((n, x) => n + x.chegaram_ao_fim, 0), 10, 'F3: chegaram ao fim exige progressão, mesmo por entrada e origem');
  const conferirFunil = (rel, medidas) => {
    const { funil, funil_base: base, funil_sequencia: { visitas: fim }, entradas_funil: entradas } = rel;
    assert.equal(base, rel.resumo.sessoes);
    assert.equal(funil[0].alcance, base);
    assert.equal(funil[0].progressao, base);
    assert.deepEqual(funil.map(x => [x.alcance, x.progressao, x.pararam]), medidas);
    for (const [i, passo] of funil.entries()) {
      assert.ok(passo.progressao <= passo.alcance && passo.alcance <= base);
      if (i) assert.ok(passo.progressao <= funil[i - 1].progressao);
    }
    assert.equal(funil.reduce((n, x) => n + x.pararam, fim), base);
    assert.equal(entradas.reduce((n, x) => n + x.sessoes, 0), base);
    assert.equal(entradas.reduce((n, x) => n + x.chegaram_ao_fim, 0), fim);
  };
  conferirFunil(r, [[100, 100, 40], [60, 60, 50], [50, 10, 0]]);
  const filtrado = (await um(`select relatorio('funil', now() - interval '1 day', now(), null, 'google') x`)).x;
  conferirFunil(filtrado, [[70, 70, 40], [30, 30, 30], [40, 0, 0]]);
  const t = r.funil_transicoes[0];
  assert.deepEqual([t.de, t.para, t.elegiveis, t.avancos, t.sem_avanco, t.sem_anterior, t.ordem_desconhecida, +t.mediana_s, t.n_tempo],
    ['produto', 'reserva', 60, 10, 50, 40, 0, 30, 10], 'avanço 10/60, 50 sem avanço observado, 40 entradas sem a etapa anterior');
  assert.deepEqual(t.por.fonte, [{ valor: 'google', elegiveis: 30, avancos: 0 }, { valor: 'instagram', elegiveis: 30, avancos: 10 }], 'recorte por origem');
  assert.deepEqual(t.por.disp.map((x) => x.elegiveis).reduce((a, b) => a + b), 60);
  assert.deepEqual(r.funil_sequencia, { passos: 2, visitas: 10, ordem_desconhecida: 0, declarado: false });

  // repetição, empate, volta ao anterior, script antigo (sem seg) e três passos
  const ev = (s, nome, ordem, seg) => `('funil2','${s}','p${s}','etapa','/','${JSON.stringify(seg == null ? { nome, ordem } : { nome, ordem, seg })}',now() - interval '1 hour')`;
  await db.exec(`insert into eventos(projeto,sessao,pv,tipo,caminho,dados,criado) values
    ${['s1', 's2', 's3', 's4', 's5'].map((s) => `('funil2','${s}','p${s}','view','/','{"entrada":1}',now() - interval '2 hours')`).join(',')},
    ${ev('s1', 'a', 1, 5)}, ${ev('s1', 'b', 2, 5)}, ${ev('s1', 'c', 3, 6)},
    ${ev('s2', 'b', 2, 3)}, ${ev('s2', 'a', 1, 8)}, ${ev('s2', 'c', 3, 4)},
    ${ev('s3', 'a', 1, null)}, ${ev('s3', 'b', 2, 9)},
    ${ev('s4', 'a', 1, 2)}, ${ev('s4', 'a', 1, 7)}, ${ev('s4', 'b', 2, 4)}, ${ev('s4', 'c', 3, 1)}`);
  const r2 = (await um(`select relatorio_periodo('funil2', now() - interval '1 day', now()) x`)).x;
  const [ab, bc] = r2.funil_transicoes;
  // s1 empate; s4 primeira vez de "a"; s2 fez b→c sem prefixo válido; s3 sem relógio; s5 só abriu a página.
  conferirFunil(r2, [[5, 5, 1], [4, 4, 2], [4, 2, 1], [3, 1, 0]]);
  assert.deepEqual([ab.elegiveis, ab.avancos, ab.sem_avanco, ab.ordem_desconhecida, ab.sem_anterior], [4, 2, 2, 1, 2]);
  assert.deepEqual([bc.de, bc.para, bc.elegiveis, bc.avancos, bc.sem_avanco, bc.sem_anterior], ['b', 'c', 2, 1, 1, 2], 'só s1 e s4 fizeram a→b');
  assert.deepEqual(bc.por.entrada.map(x => [x.elegiveis, x.avancos]), [[2, 1]]);
  assert.deepEqual(r2.funil_sequencia, { passos: 3, visitas: 1, ordem_desconhecida: 0, declarado: false }, 'só s1 fez a, b e c na ordem');

  // auditoria F03/F04: 100 abriram o tour, 40 a planta, 5 agendaram; uma visita mandou uma etapa "x" de outro fluxo
  await db.exec("insert into projetos(id,nome) values ('funil3','Funil 3')");
  const ev3 = (i, nome, ordem) => `('funil3','g${i}','pg${i}','etapa','/','{"nome":"${nome}","ordem":${ordem},"seg":${ordem}}',now() - interval '1 hour')`;
  const lin3 = [];
  for (let i = 1; i <= 100; i++) {
    lin3.push(`('funil3','g${i}','pg${i}','view','/','{"entrada":1}',now() - interval '2 hours')`, ev3(i, 'tour', 1));
    if (i <= 40) lin3.push(ev3(i, 'planta', 2));
    if (i <= 5) lin3.push(ev3(i, 'agendou', 3));
  }
  lin3.push(ev3(100, 'x', 9));
  await db.exec(`insert into eventos(projeto,sessao,pv,tipo,caminho,dados,criado) values ${lin3.join(',')}`);
  const r3 = async () => (await um(`select relatorio_periodo('funil3', now() - interval '1 day', now()) x`)).x;
  const deduzido = await r3();
  assert.deepEqual(deduzido.funil_sequencia, { passos: 4, visitas: 0, ordem_desconhecida: 0, declarado: false }, 'deduzido: a etapa "x" virou passo e zerou');
  conferirFunil(deduzido, [[100, 100, 0], [100, 100, 60], [40, 40, 35], [5, 5, 5], [1, 0, 0]]);
  await db.exec(`update projetos set funil = '["tour","planta","agendou"]' where id = 'funil3'`);
  let d3 = await r3();
  assert.deepEqual(d3.funil_sequencia, { passos: 3, visitas: 5, ordem_desconhecida: 0, declarado: true }, 'declarado: "x" fica de fora');
  conferirFunil(d3, [[100, 100, 0], [100, 100, 60], [40, 40, 35], [5, 5, 0]]);
  // ninguém agendou (ou o site parou de mandar): o passo continua lá, com 0, e o funil não "melhora"
  await db.exec(`delete from eventos where projeto = 'funil3' and dados->>'nome' = 'agendou'`);
  d3 = await r3();
  assert.deepEqual(d3.funil_sequencia, { passos: 3, visitas: 0, ordem_desconhecida: 0, declarado: true });
  assert.deepEqual(d3.funil.filter((x) => x.ordem >= 0).map((x) => [x.etapa, x.sessoes]), [['tour', 100], ['planta', 40], ['agendou', 0]]);
  assert.deepEqual(d3.funil_transicoes.map((t) => [t.de, t.para, t.elegiveis, t.avancos]), [['tour', 'planta', 100, 40], ['planta', 'agendou', 40, 0]]);
  conferirFunil(d3, [[100, 100, 0], [100, 100, 60], [40, 40, 40], [0, 0, 0]]);
  await db.exec("update projetos set funil = '[]' where id = 'funil3'; delete from eventos where projeto = 'funil3' and tipo = 'etapa'");
  conferirFunil(await r3(), [[100, 100, 0]]);
}

// PERF-03: relatorio_mapa dá o mesmo que a consulta anterior (join com as aberturas), em ordem estável
{
  await db.exec("insert into projetos(id,nome) values ('mapa','Mapa')");
  const cl = (s, pv, cam, x, y, h = 1800) => `('mapa','${s}','${pv}','clique','${cam}','{"x":${x},"y":${y},"h":${h},"alvo":"b"}',now() - interval '30 minutes')`;
  await db.exec(`insert into eventos(projeto,sessao,pv,tipo,caminho,dados,criado) values
    ('mapa','m1','v1','view','/','{"disp":"celular","fonte":"instagram"}',now() - interval '40 minutes'),
    ('mapa','m1','v1','view','/','{"disp":"computador"}',now() - interval '39 minutes'),
    ${cl('m1', 'v1', '/', 10, 100)}, ${cl('m1', 'v1', '/', 10.5, 105)}, ${cl('m1', 'v1', '/', 50, 300, 2400)},
    ('mapa','m1','v2','view','/precos','{}',now() - interval '35 minutes'),
    ${cl('m1', 'v2', '/precos', 20, 40)}, ${cl('m1', 'v2', '/precos', 20, 41)},
    ('mapa','m2','v3','view','/','{"disp":"computador"}',now() - interval '35 minutes'),
    ${cl('m2', 'v3', '/', 10, 100)}, ${cl('m2', 'v3', '/', 90, 900)},
    ${cl('m3', 'v9', '/', 30, 30)},
    ('mapa','m4','v4','view','/precos','{"disp":"celular"}',now() - interval '35 minutes'),
    ${cl('m4', 'v4', '/precos', 20, 40)}`);
  const antigo = async (fonte = null, disp = null) => (await um(`with e as (select * from eventos_filtrados('mapa', now() - interval '1 day', now(), null, $1, $2)),
    disp as (select distinct on (pv) pv, coalesce(nullif(dados->>'disp', ''), '—') disp from e where tipo = 'view' and pv is not null order by pv, criado, id),
    cliques as (select c.caminho, d.disp, c.dados from e c join disp d using (pv) where c.tipo = 'clique' and jsonb_typeof(c.dados->'x') = 'number' and jsonb_typeof(c.dados->'y') = 'number')
    select jsonb_build_object('mapa_calor', coalesce((select jsonb_agg(t) from (select caminho, disp, round((dados->>'x')::numeric / 2) * 2 x, floor((dados->>'y')::numeric / 20) * 20 y, count(*) n
      from cliques group by 1, 2, 3, 4 order by n desc, 1, 2, 3, 4 limit 5000) t), '[]'),
      'alturas', coalesce((select jsonb_agg(x order by x.cliques desc, x.caminho, x.disp) from (select caminho, disp, round((percentile_cont(0.5) within group (order by (dados->>'h')::numeric))::numeric) altura, count(*) cliques
      from cliques where jsonb_typeof(dados->'h') = 'number' group by 1, 2) x), '[]')) x`, [fonte, disp])).x;
  const novo = async (fonte = null, disp = null) => (await um(`select relatorio_mapa('mapa', now() - interval '1 day', now(), null, $1, $2) x`, [fonte, disp])).x;
  for (const [f, d] of [[null, null], ['instagram', null], [null, 'computador'], [null, 'celular']]) assert.deepEqual(await novo(f, d), await antigo(f, d), `mesmo mapa (${f}, ${d})`);
  const m = await novo();
  assert.deepEqual(m.mapa_calor.map((c) => [c.caminho, c.disp, +c.x, +c.y, c.n]),
    [['/', 'celular', 10, 100, 2], ['/precos', '—', 20, 40, 2], ['/', 'celular', 50, 300, 1], ['/', 'computador', 10, 100, 1], ['/', 'computador', 90, 900, 1], ['/precos', 'celular', 20, 40, 1]],
    'aparelho da 1ª abertura do pv; sem aparelho = —; clique sem abertura fica fora; empate em ordem estável');
}

// MED-01: a página interna cujo lote chegou antes da entrada marcada não vira a entrada em nenhum relatório

{
  await db.exec("insert into projetos(id,nome,guardar_atribuicao_dias) values ('entr','Entrada',365)");
  await db.exec(`insert into eventos(projeto,sessao,pv,tipo,caminho,dados,criado) values
    ('entr','e1','p2','view','/produto','{"disp":"celular"}',now() - interval '2 hours'),
    ('entr','e1','p1','view','/oferta','{"fonte":"instagram","meio":"social","campanha":"natal","entrada":1,"disp":"celular"}',now() - interval '2 hours' + interval '3 seconds'),
    ('entr','e2','p3','view','/sobre','{"disp":"computador"}',now() - interval '1 hour'),
    ('entr','e2','p4','view','/','{"disp":"computador"}',now() - interval '1 hour' + interval '1 second')`);
  const r = (await um(`select relatorio_periodo('entr', now() - interval '1 day', now()) x`)).x;
  assert.deepEqual(r.entradas.map((x) => x.entrada).sort(), ['/oferta', '/sobre'], 'marcada vence; sem marca (script antigo), a que chegou antes');
  assert.deepEqual(r.fontes.map((x) => x.fonte).sort(), ['direto', 'instagram']);
  const filtradas = (await db.query(`select distinct sessao from eventos_filtrados('entr', now() - interval '1 day', now(), null, 'instagram', null)`)).rows;
  assert.deepEqual(filtradas.map((x) => x.sessao), ['e1'], 'o filtro de fonte usa a mesma entrada');
  assert.equal((await um(`select relatorio_extra('entr', now() - interval '1 day', now()) x`)).x != null, true);
  const vo = await um(`select caminho, fonte, campanha from visitas_origem where projeto='entr' and sessao='e1'`);
  assert.deepEqual(vo, { caminho: '/oferta', fonte: 'instagram', campanha: 'natal' }, 'atribuição concorda');
}

// MED-02/03: contatos só no período medido por inteiro; religar não cria "zero contatos" para trás
{
  await db.exec("insert into projetos(id,nome,guardar_atribuicao_dias,atribuicao) values ('med','Medição',365,'{\"conversoes\":[\"lead\"]}')");
  const hist = async () => (await db.query(`select metas, conversoes, contatos_mudou from coleta_mudancas where projeto='med' order by id`)).rows;
  assert.deepEqual(await hist(), [{ metas: true, conversoes: ['lead'], contatos_mudou: true }], 'o cadastro abre o histórico');
  await db.exec(`update coleta_mudancas set em = now() - interval '60 days' where projeto='med'`);
  const cp = async (d) => (await um(`select campanhas_periodo('med',current_date-${d},current_date) x`)).x;
  const c1 = (await cp(30)).cobertura;
  assert.equal(c1.metas_completa, true);
  // desligar e religar no meio do dia de hoje: o período de 30 dias não foi medido por inteiro
  await db.exec(`update projetos set config='{"metas":false}' where id='med'`);
  assert.equal((await um(`select metas_desde('med') x`)).x, null, 'desligada: sem medição');
  // horários fixos (13h desliga, 14h religa): com "agora", depois das 14h o desligamento parecia o mais recente
  await db.exec(`update coleta_mudancas set em = date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo' + interval '13 hours' where projeto='med' and id = (select max(id) from coleta_mudancas where projeto='med')`);
  await db.exec(`update projetos set config='{}' where id='med'`);
  await db.exec(`update coleta_mudancas set em = date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo' + interval '14 hours' where projeto='med' and id = (select max(id) from coleta_mudancas where projeto='med')`);
  const c2 = await cp(30);
  assert.equal(c2.cobertura.metas_completa, false);
  assert.equal(c2.cobertura.metas, true, 'a coleta está ligada agora: o aviso não é "desligada"');
  assert.equal(c2.cobertura.metas_desde, (await um(`select ((now() at time zone 'America/Sao_Paulo')::date + 1)::text d`)).d, 'o dia da mudança não conta');
  const camp = (await um(`select campanha_salvar('med',null,'social','Natal','natal',null,current_date-20,null) x`)).x.id;
  await db.exec(`insert into visitas_origem(projeto,sessao,entrada,fonte,meio,campanha) values ('med','m1',now() - interval '10 days','facebook','social','natal')`);
  const linha = c2.campanhas ? (await cp(30)).campanhas.find((x) => x.campanha === camp) : null;
  assert.deepEqual([linha.visitas, linha.contatos], [1, null], 'contatos desconhecidos, não zero');
  // mudar o que conta como contato também recomeça a medição; mudar só a retenção, não
  await db.exec(`update coleta_mudancas set em = now() - interval '60 days' where projeto='med'`);
  await db.exec(`update projetos set guardar_atribuicao_dias=400 where id='med'`);
  assert.equal((await cp(30)).cobertura.metas_completa, true, 'retenção não mexe nos contatos');
  await db.exec(`update projetos set atribuicao='{"conversoes":["lead","whatsapp"]}' where id='med'`);
  assert.equal((await cp(30)).cobertura.metas_completa, false, 'nova definição de contato');
  assert.equal((await hist()).length, 5);
  assert.equal((await db.query(`select 1 from coleta_mudancas where projeto='med'`)).rows.length, 5);
}


for (const f of ['porteiro', 'relatorio', 'relatorio_periodo', 'relatorio_extra', 'eventos_filtrados', 'registrar_resultado', 'campos_erros', 'metas_desde', 'coleta_registrar', 'relatorio_mapa',
  'alertas_verificar', 'alertas_confirmar', 'alertas_novos', 'anuncios_vez', 'anuncios_dados', 'anuncios_salvar', 'anuncios_pendente', 'investimento_conferir', 'investimento_cobertura', 'campanha_da_utm', 'campanhas_mapa', 'anuncio_vincular', 'campanha_apelidar', 'campanhas_identidade', 'investimento_periodo', 'campanhas_periodo', 'investimento_lancar', 'investimento_lancar_em', 'campanha_salvar', 'campanhas_tabela', 'negocio_salvar', 'negocios_lista', 'negocios_completo_salvar', 'investimento_importar']) {
  const { rows } = await db.query(`select has_function_privilege('anon', p.oid, 'execute') ok from pg_proc p where proname = $1`, [f]);
  assert.ok(rows.length && rows.every((r) => !r.ok), `anon não pode executar ${f}`);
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
// Web Vitals: cada indicador conta as próprias medições (página sem toque/clique tem LCP e CLS, mas não INP)
const am = (x) => [x.amostras_lcp, x.amostras_inp, x.amostras_cls].map(Number), antes = am((await rel()).vitals);
await ins('v2sessao01', 'pv2a000002', 'tempo', '/precos', { ativo_s: 5, lcp: 900, cls: 0 });
const rv = await rel();
assert.deepEqual(am(rv.vitals), [antes[0] + 1, antes[1], antes[2] + 1], 'amostras de cada indicador');
assert.equal(+rv.vitals.amostras, +rv.vitals.amostras_lcp, '"amostras" antigo continua = LCP');
const pp = rv.paginas.find((p) => p.caminho === '/precos');
assert.deepEqual(am(pp), [1, 0, 1], 'por página');
assert.ok(rv.por_aparelho.every((x) => x.amostras_inp != null && +x.amostras_inp <= +x.amostras_lcp), 'por aparelho');
// o IP nunca fica no banco: depois de tudo acima, nenhuma linha de nenhuma tabela contém os IPs usados
const tabelas = (await db.query(`select tablename from pg_tables where schemaname = 'public'`)).rows.map((t) => t.tablename);
for (const t of tabelas) for (const ip of ['1.1.1.1', '2.2.2.2', '3.3.3.3', '4.4.4.4', '9.9.9.9'])
  assert.equal((await um(`select count(*)::int n from public.${t} x where x::text like $1`, [`%${ip}%`])).n, 0, `IP ${ip} gravado em ${t}`);
// OPS-04: servidor/conferir.sql (impressão digital da restauração) roda num Postgres comum e cobre contagens,
// receita, configurações, campanhas, vínculos e permissões; a cópia do banco sai com as mesmas linhas
{
  const conferir = readFileSync(new URL('./servidor/conferir.sql', import.meta.url), 'utf8');
  const impressao = async (banco) => (await banco.query(conferir)).rows.map((r) => r.linha);
  const original = await impressao(db);
  for (const k of ['linhas eventos ', 'linhas negocios ', 'linhas campanha_apelidos ', 'receita dos negocios ', 'investimento ativo ',
    'projetos e configuracoes ', 'campanhas ', 'vinculos de anuncio ']) assert.ok(original.some((l) => l.startsWith(k)), 'conferir.sql: ' + k);
  assert.ok(original.includes('funcoes abertas a anon/authenticated fonte_de,fuso'), original.join('\n'));
  assert.ok(original.includes('tabelas sem RLS -'), original.join('\n'));
  const copia = new PGlite({ loadDataDir: await db.dumpDataDir() });
  assert.deepEqual(await impressao(copia), original, 'cópia do banco confere');
  await db.exec(`update projetos set config = config || '{"x":1}' where id = 'teste'`);
  assert.notDeepEqual(await impressao(db), original, 'mudar uma configuração muda a impressão');
  await db.exec(`update projetos set config = config - 'x' where id = 'teste'`);
  // auditoria O03: trocar o caminho das visitas (mesma contagem) muda a impressão; desfazer volta igual
  const caminhos = (await db.query(`select id, caminho from eventos where tipo = 'view' order by id limit 50`)).rows;
  await db.exec(`update eventos set caminho = '/alterado' where id in (${caminhos.map((r) => r.id).join(',')})`);
  const alterada = await impressao(db);
  assert.deepEqual(alterada.filter((l) => !original.includes(l)).map((l) => l.split(' ').slice(0, 2).join(' ')), ['conteudo eventos'], 'só o conteúdo dos eventos mudou');
  for (const r of caminhos) await db.query('update eventos set caminho = $1 where id = $2', [r.caminho, r.id]);
  assert.deepEqual(await impressao(db), original);
  // RM-01: esvaziar.sql (antes de receber os dados de outra instalação) recusa banco com dados e esvazia o recém-instalado
  const esvaziar = readFileSync(new URL('./servidor/esvaziar.sql', import.meta.url), 'utf8');
  await assert.rejects(copia.exec(esvaziar), /já tem dados \(tabela /);
  assert.deepEqual(await impressao(copia), original, 'recusa sem apagar nada');
  await copia.close();
  const nova = new PGlite();
  await nova.exec('create role anon; create role authenticated;');
  for (const f of readdirSync(PASTA).filter((f) => f.endsWith('.sql')).sort()) await nova.exec(readFileSync(new URL(f, PASTA), 'utf8'));
  assert.ok((await nova.query('select count(*)::int n from projetos')).rows[0].n > 0, 'a instalação nova traz os projetos de exemplo');
  // a lista do esvaziar.sql tem todas as tabelas que as migrações criam (tabela nova sem entrar na lista sobraria)
  const doKit = (await nova.query(`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where nspname = 'public' and relkind in ('r', 'p') order by 1`)).rows.map((r) => r.relname);
  assert.deepEqual(esvaziar.match(/array\[([^\]]+)\]/)[1].match(/'(\w+)'/g).map((x) => x.slice(1, -1)).sort(), doKit);
  // O01 (auditoria): sem visitas nem negócios, mas com campanha e gasto, não é instalação nova: recusa sem apagar
  await nova.exec(`create table public.outro_sistema (id int); insert into public.outro_sistema values (1);
    insert into campanhas (projeto, nome, canal, utm_campaign, inicio) values ('meu-site', 'Natal', 'social', 'natal', '2026-12-01');`);
  await assert.rejects(nova.exec(esvaziar), /já tem dados \(tabela campanhas\)/);
  assert.equal((await nova.query('select count(*)::int n from campanhas')).rows[0].n, 1, 'campanha preservada');
  // tabela de outro sistema apontando para o kit: o truncate falha e nada é apagado
  await nova.exec(`delete from campanhas; create table public.outro_ref (p text references public.projetos(id)); insert into public.outro_ref values ('meu-site');`);
  await assert.rejects(nova.exec(esvaziar));
  assert.ok((await nova.query('select count(*)::int n from projetos')).rows[0].n > 0, 'nada apagado');
  await nova.exec('drop table public.outro_ref');
  await nova.exec(esvaziar);
  assert.equal((await nova.query('select count(*)::int n from projetos')).rows[0].n, 0, 'esvaziada para receber os dados');
  assert.equal((await nova.query('select count(*)::int n from outro_sistema')).rows[0].n, 1, 'tabela de outro sistema intacta');
  await nova.close();
}
// OPS-01: a lista de projetos diz quando chegou o último evento, mesmo fora do período
{
  const lista = (await um(`select projetos_resumo(now() + interval '1 hour') r`)).r;
  const t = lista.find((p) => p.id === 'teste');
  assert.equal(t.sessoes, 0, 'nada no período escolhido');
  assert.ok(t.ultimo && Date.parse(t.ultimo) <= Date.now() + 60e3, 'último evento fora do período');
  assert.equal(lista.find((p) => p.id === 'meu-site').ultimo, (await um(`select max(criado) m from eventos where projeto = 'meu-site'`)).m?.toISOString?.() ?? null);
  // auditoria O04: a lista conta visitas como o relatório (sessão com página aberta), não qualquer evento
  await db.exec(`insert into projetos(id,nome) values ('lista','Lista');
    insert into eventos(projeto,sessao,pv,tipo,caminho,dados,criado) values
      ('lista','l1','pl1','view','/','{"entrada":1}',now() - interval '1 hour'), ('lista','l1','pl1','tempo','/','{"ativo_s":5}',now() - interval '1 hour'),
      ('lista','l2','pl2','goal','/','{"nome":"x"}',now() - interval '1 hour'), ('lista','l3','pl3','tempo','/','{"ativo_s":2}',now() - interval '1 hour')`);
  const naLista = (await um(`select projetos_resumo(now() - interval '1 day') r`)).r.find((p) => p.id === 'lista').sessoes;
  const noRel = (await um(`select relatorio_periodo('lista', now() - interval '1 day', now()) r`)).r.resumo.sessoes;
  assert.deepEqual([naLista, noRel], [1, 1], 'só a sessão com página aberta');
}
// auditoria F07: etapas de visita sem página aberta no período não entram no funil (a abertura foi 1 s antes do início)
// F08: quem parou no formulário. Página com envio observado: parou quem não enviou depois do último campo (meta em
// outra página não apaga a parada). Página sem envio observado: a regra da meta, como antes.
{
  const ini = new Date(Date.now() - 3 * 3600e3);
  const q = (s) => new Date(+ini + s * 1000).toISOString();
  await db.exec(`insert into projetos(id,nome) values ('base','Base');
    insert into eventos(projeto,sessao,pv,tipo,caminho,dados,criado) values
      ('base','fora','pf','view','/','{"entrada":1}','${q(-1)}'),
      ('base','fora','pf','etapa','/','{"nome":"a","ordem":1,"seg":2}','${q(1)}'),
      ('base','fora','pf','etapa','/','{"nome":"b","ordem":2,"seg":3}','${q(2)}'),
      ('base','dentro','pd','view','/','{"entrada":1}','${q(5)}'),
      ('base','dentro','pd','etapa','/','{"nome":"a","ordem":1,"seg":1}','${q(6)}')`);
  const r1 = (await um(`select relatorio_periodo('base', '${ini.toISOString()}', now()) r`)).r;
  assert.equal(r1.resumo.sessoes, 1);
  assert.deepEqual([r1.funil.map((x) => [x.etapa, x.sessoes]), r1.funil_sequencia.passos], [[['visitou o site', 1], ['a', 1]], 1], 'só a visita da base: sem o passo b de quem abriu antes');

  const linhas = [];
  for (let i = 1; i <= 6; i++) {
    linhas.push(`('form','f${i}','pf${i}','view','/contato','{"entrada":1}','${q(10)}')`, `('form','f${i}','pf${i}','campo','/contato','{"campo":"email","acao":"foco"}','${q(20)}')`);
    if (i <= 2) linhas.push(`('form','f${i}','pf${i}','campo','/contato','{"campo":"contato","acao":"envio"}','${q(30)}')`);
    else linhas.push(`('form','f${i}','pg${i}','goal','/outro','{"nome":"whatsapp"}','${q(40)}')`);   // meta alheia
  }
  // página sem envio observado: a meta continua valendo (2 de 3 converteram)
  for (let i = 1; i <= 3; i++) {
    linhas.push(`('form','h${i}','ph${i}','view','/velho','{"entrada":1}','${q(10)}')`, `('form','h${i}','ph${i}','campo','/velho','{"campo":"nome","acao":"foco"}','${q(20)}')`);
    if (i <= 2) linhas.push(`('form','h${i}','ph${i}','goal','/velho','{"nome":"lead"}','${q(30)}')`);
  }
  await db.exec(`insert into projetos(id,nome) values ('form','Form'); insert into eventos(projeto,sessao,pv,tipo,caminho,dados,criado) values ${linhas.join(',')}`);
  const r2 = (await um(`select relatorio_periodo('form', '${ini.toISOString()}', now()) r`)).r;
  assert.deepEqual(r2.campos.map((x) => [x.caminho, x.campo, x.chegaram, x.pararam]), [['/contato', 'email', 6, 4], ['/velho', 'nome', 3, 1]], 'o envio não vira campo');
}
// auditoria D01: meta com o mesmo código (eid) conta uma vez, também no mesmo lote; sem código, cada uma conta
{
  const g = (sessao, eid, valor) => `('reenvio','${sessao}','pr${sessao}','goal','/','${JSON.stringify({ nome: 'reserva', props: { valor }, ...(eid && { eid }) })}',now() - interval '1 hour')`;
  await db.exec(`insert into projetos(id,nome) values ('reenvio','Reenvio');
    insert into eventos(projeto,sessao,pv,tipo,caminho,dados,criado) values ('reenvio','r1','prr1','view','/','{"entrada":1}',now() - interval '2 hours'),
      ('reenvio','r2','prr2','view','/','{"entrada":1}',now() - interval '2 hours');
    insert into eventos(projeto,sessao,pv,tipo,caminho,dados,criado) values ${g('r1', 'abc', 200)}, ${g('r1', 'abc', 200)};
    insert into eventos(projeto,sessao,pv,tipo,caminho,dados,criado) values ${g('r1', 'abc', 200)}, ${g('r2', 'def', 200)}, ${g('r2', null, 50)}, ${g('r2', null, 50)}`);
  const meta = (await um(`select relatorio_periodo('reenvio', now() - interval '1 day', now()) r`)).r.goals[0];
  assert.deepEqual([meta.vezes, +meta.valor], [4, 500], 'abc 1 vez + def + 2 sem código');
}
// O relatório liga listas inteiras: com nested loop, o dobro de visitas leva o quádruplo do tempo (20261230). Uma migração
// que copie a função sem o "set enable_nestloop = off" passaria nos outros testes e só apareceria com volume.
const { proconfig: ajustes } = await um(`select proconfig from pg_proc where proname = 'relatorio_periodo'`);
assert.ok(ajustes.includes('enable_nestloop=off') && ajustes.includes('jit=off'), 'relatorio_periodo sem nested loop e sem JIT (um "create or replace" apaga os dois)');
// RM-02: recibo das conversões: a mesma conversão só é reservada uma vez por plataforma; o painel lê o resumo
{
  const res = async (chave, plataforma) => (await um(`select conversao_reservar('reenvio', $1, $2) r`, [chave, plataforma])).r;
  assert.deepEqual([await res('meta:a', 'meta'), await res('meta:a', 'meta'), await res('meta:a', 'google'), await res('negocio:1', 'meta')], [true, false, true, true]);
  await db.query(`select conversao_resultado('reenvio', 'negocio:1', 'meta', $1)`, ['Meta: 400 ' + 'x'.repeat(400)]);
  const est = (await um(`select conversoes_estado('reenvio') r`)).r;
  assert.deepEqual([await res('negocio:1', 'meta'), await res('negocio:1', 'meta')], [true, false], 'recusada: o reenvio do CRM tenta mais uma vez');
  await db.query(`update conversoes_enviadas set em = now() - interval '101 days' where chave = 'meta:a'`);
  await res('negocio:2', 'meta');
  assert.equal((await um(`select count(*)::int n from conversoes_enviadas where chave = 'meta:a'`)).n, 0, 'recibo velho sai');
  assert.deepEqual([est.meta.enviadas, est.meta.recusadas, est.meta.ultimo_erro.length, est.google.enviadas, est.google.recusadas], [2, 1, 300, 1, 0]);
}
// F6a: reconciliação no recorte e no período anterior, com páginas internas e metas repetidas.
{
  const projeto = 'ficticio-f6a';
  await db.exec(`
    insert into projetos (id, nome, funil) values ('ficticio-f6a', 'Fictício F6a', '["entrou","concluiu"]');
    insert into eventos (projeto, sessao, pv, tipo, caminho, dados, criado)
    select 'ficticio-f6a', periodo || ':' || s, periodo || ':' || s || ':' || v.pv, v.tipo, v.caminho, v.dados,
           '2026-11-01T12:00:00Z'::timestamptz + periodo * interval '1 day' + v.seg * interval '1 second'
    from generate_series(0,1) periodo cross join generate_series(1,7) s
    cross join lateral (values
      ('a', 'view', '/entrada',
       jsonb_build_object('entrada', 1, 'fonte', 'ficticia-' || s, 'meio', 'ficticio', 'disp', 'celular',
                          'rede', '4g', 'campanha', case when s % 2 = 0 then 'ficticia' else '' end), 0),
      ('b', 'view', '/interna', '{"disp":"tablet","rede":"wifi"}'::jsonb, 1),
      ('b', 'goal', '/interna', '{"nome":"ficticia","props":{"valor":0.12}}'::jsonb, 2),
      ('b', 'goal', '/interna', '{"nome":"ficticia","props":{"valor":0.03}}'::jsonb, 3),
      ('b', 'goal', '/interna', '{"nome":"outra","props":{"valor":0.01}}'::jsonb, 4),
      ('b', 'etapa', '/interna', '{"nome":"entrou","seg":5}'::jsonb, 5),
      ('b', 'etapa', '/interna', '{"nome":"concluiu","seg":6}'::jsonb, 6)
    ) v(pv, tipo, caminho, dados, seg)
    where v.tipo <> 'etapa' or v.seg - 4 <= s;
  `);
  const total = (xs, campo) => xs.reduce((s, x) => s + (x[campo] ?? 0), 0);
  const centavos = (xs) => xs.reduce((s, x) => s + Math.round((x.valor ?? 0) * 100), 0);
  const ler = async (d, a, filtros) => (await um('select relatorio($1,$2,$3,$4,$5,$6) r',
    [projeto, `2026-11-0${d}T03:00:00Z`, `2026-11-0${a}T03:00:00Z`, ...filtros])).r;
  for (const filtros of [[null, null, null], ['/interna', null, 'celular'], ['/interna', 'ficticia-1', 'celular']]) {
    const r = await ler(2, 3, filtros), ant = await ler(1, 2, filtros);
    assert.deepEqual(r.anterior, ant.resumo);
    assert.deepEqual(r.por_dia_anterior, ant.por_dia);
    for (const x of [r, ant]) {
      assert.equal(x.resumo.sessoes, filtros[1] ? 1 : 7);
      for (const particao of ['fontes', 'entradas', 'dispositivos', 'por_dia', 'localidade'])
        assert.equal(total(x[particao], 'sessoes'), x.resumo.sessoes, particao);
      for (const particao of ['fontes', 'entradas'])
        assert.equal(total(x[particao], 'conversoes'), x.resumo.conversoes, particao);
      assert.equal(total(x.funil, 'pararam') + x.funil_sequencia.visitas, x.funil_base);
      assert.equal(total(x.campanhas, 'sessoes') + x.sem_utm.sessoes, x.resumo.sessoes);
      assert.equal(total(x.campanhas, 'conversoes') + x.sem_utm.conversoes, x.resumo.conversoes);
      for (const meta of x.goals) {
        const partes = x.metas_por_origem.filter((m) => m.nome === meta.nome);
        assert.equal(total(partes, 'vezes'), meta.vezes);
        assert.equal(total(partes, 'sessoes'), meta.sessoes);
        assert.equal(centavos(partes), centavos([meta]));
      }
      assert.equal(centavos(x.valor_por_fonte), centavos(x.goals));
    }
  }
  console.log('ok — F6a fictícia: partições no período e no anterior, filtros combinados, metas e progressão');
}
console.log('ok — banco v2 confere');

// OPS-02: atualizar por cima da 2.2 não perde dado. Banco só com as migrações da 2.2, dados de uso real,
// depois as migrações novas em ordem: contagens, relatório, campanhas, negócios e permissões continuam.
{
  const todas = readdirSync(PASTA).filter((f) => f.endsWith('.sql')).sort();
  const ate22 = todas.filter((f) => f <= '20261212000000_negocios.sql'), novas = todas.filter((f) => !ate22.includes(f));
  assert.ok(novas.includes('20261216000000_amostras_vitais.sql') && novas.length >= 8, 'migrações depois da 2.2');
  const changelog = readFileSync(new URL('./CHANGELOG.md', import.meta.url), 'utf8');
  const resumo22 = changelog.split('\n').find((l) => l.startsWith('**Para atualizar a partir da 2.2:**'));
  for (const f of novas) assert.ok(resumo22.includes(f), `CHANGELOG: o resumo da atualização a partir da 2.2 não cita ${f}`);
  const v = new PGlite();
  await v.exec('create role anon; create role authenticated;');
  for (const f of ate22) await v.exec(readFileSync(new URL(f, PASTA), 'utf8'));
  const um2 = async (sql, p = []) => (await v.query(sql, p)).rows[0];
  await v.exec(`insert into projetos (id, nome, origens, guardar_atribuicao_dias, atribuicao_desde) values ('piloto', 'Piloto', array['https://piloto.invalid'], 400, now() - interval '30 days');
    insert into campanhas (projeto, canal, nome, utm_campaign, inicio) values ('piloto', 'social', 'Lançamento', 'lanc', current_date - 20);`);
  const camp = (await um2(`select id from campanhas where projeto = 'piloto'`)).id;
  for (let i = 0; i < 6; i++) {
    const s = 'pilsessao' + i, quando = `now() - interval '${i + 1} days'`;
    await v.exec(`insert into eventos (projeto, sessao, pv, tipo, caminho, dados, visitante, criado) values
      ('piloto','${s}','pv${s}','view','/','{"fonte":"instagram","meio":"social","campanha":"lanc","disp":"celular"}','vis${i}', ${quando}),
      ('piloto','${s}','pv${s}','tempo','/','{"ativo_s":40,"lcp":1800}','vis${i}', ${quando})`);
    if (i < 2) await v.exec(`insert into eventos (projeto, sessao, pv, tipo, caminho, dados, visitante, criado) values ('piloto','${s}','pv${s}','goal','/','{"nome":"whatsapp"}','vis${i}', ${quando})`);
  }
  await v.exec(`insert into investimentos (projeto, campanha, inicio, fim, valor, lancado_por, chave) values ('piloto', ${camp}, current_date - 10, current_date - 1, 500, 'teste', 'inv-1');
    insert into negocios (projeto, id, estagio, data, receita) values ('piloto', 'N1', 'fechado', current_date - 2, 1500);
    insert into negocios_codigos (projeto, negocio, sessao, data, fonte, meio, campanha) values ('piloto', 'N1', 'pilsessao0', current_date - 2, 'instagram', 'social', 'lanc');`);
  const tabelas22 = (await v.query(`select tablename from pg_tables where schemaname = 'public' order by 1`)).rows.map((t) => t.tablename);
  const contar = async () => Object.fromEntries(await Promise.all(tabelas22.filter((t) => t !== 'sais').map(async (t) => [t, (await um2(`select count(*)::int n from public.${t}`)).n])));
  const relV = async () => (await um2(`select relatorio('piloto', now() - interval '30 days', now() + interval '1 minute', null, null, null) r`)).r.resumo;
  const campV = async () => (await um2(`select campanhas_periodo('piloto', current_date - 29, current_date) x`)).x;
  const antes = { linhas: await contar(), rel: await relV(), camp: await campV(), proj: (await um2(`select to_jsonb(p) - 'criado' j from projetos p where id = 'piloto'`)).j };
  for (const f of novas) await v.exec(readFileSync(new URL(f, PASTA), 'utf8'));
  assert.deepEqual(await contar(), antes.linhas, 'nenhuma linha some na atualização');
  const depois = await relV();
  for (const k of ['sessoes', 'visualizacoes', 'visitantes', 'conversoes']) assert.equal(depois[k], antes.rel[k], `relatório: ${k}`);
  const porCampanha = (x) => Object.fromEntries((x.campanhas ?? []).map((l) => [l.campanha, l.visitas]));
  assert.deepEqual(porCampanha(antes.camp), { [camp]: 6 });
  assert.deepEqual(porCampanha(await campV()), porCampanha(antes.camp), 'campanhas: visitas por campanha');
  const proj = (await um2(`select to_jsonb(p) j from projetos p where id = 'piloto'`)).j;
  for (const [k, val] of Object.entries(antes.proj)) assert.deepEqual(proj[k], val, `projetos.${k} preservado`);
  // permissões: nenhuma função fica aberta para anon/authenticated, fora fuso() e fonte_de() (puras: não leem tabela)
  const abertas = (await v.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
    order by 1`)).rows.map((r) => r.proname);
  assert.deepEqual(abertas, ['fonte_de', 'fuso'], 'funções abertas para anon/authenticated: ' + abertas.join(', '));
  const rls = (await v.query(`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`)).rows.map((r) => r.relname);
  assert.deepEqual(rls, [], 'tabelas sem RLS: ' + rls.join(', '));
  // DEV-02: o SQL do caminho da venda (docs/api.md, seção 5) leva o negócio até a campanha
  const caminho = [...readFileSync(new URL('docs/api.md', import.meta.url), 'utf8').matchAll(/```sql\r?\n([\s\S]*?)```/g)]
    .map((m) => m[1]).find((x) => x.includes('de um negócio até a campanha'));
  const venda = (await v.query(caminho.replace("'meu-site'", "'piloto'").replace("'opp-123'", "'N1'"))).rows;
  assert.equal(venda.length, 1);
  assert.deepEqual([+venda[0].receita, venda[0].visita, venda[0].utm_campaign, venda[0].campanha, venda[0].fonte], [1500, 'pilsessao0', 'lanc', 'Lançamento', 'instagram']);
  await v.close();
  console.log(`ok — atualização da 2.2 (${novas.length} migrações) preserva linhas, relatório, campanhas, permissões e RLS`);
}
