// Teste de leitura: quanto demora abrir o painel com um volume conhecido (PERF-04, ampliado no RM-06).
// Uso: DATABASE_URL=postgres://… TEL_URL=http://127.0.0.1:8000 TEL_CHAVE=… node teste-leitura.mjs
//   (o CI roda no job "servidor", com Postgres comum; precisa do psql no PATH)
// NÃO rode contra produção: grava e apaga os projetos "leitura", "leitura-b" e "leitura-c".
// O banco imita uso real: páginas com audiência desigual (poucas recebem quase tudo, muitas quase nada), um ano de
// histórico, dois sites vizinhos na mesma tabela e a atribuição ligada no site medido (o gatilho trabalha na escrita).
// Mede, separados: relatório inicial (&mapa=0, o que o painel pede ao abrir), mapa (&mapa=1, só na aba Mapa), o
// completo de antes (sem o parâmetro), filtros seletivos e um ano. Para cada um: tempo até a resposta começar
// (consulta) e até o fim (transmissão), mediana e p95, e o tamanho. Depois, pedidos ao mesmo tempo (iguais e
// misturados), os planos das consultas de base e o custo de gravar eventos com os índices de hoje.
// Limite de regressão largo: um pedido acima de 60 s derruba o teste (o normal é até ~4 s). Os números servem de base reproduzível (mesma máquina do CI, mesmo volume)
// para decidir índice, pré-agregação ou partição com medida na mão, não antes.
// O tempo de desenho do painel fica fora (é medido à parte no navegador, não aqui).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import os from 'node:os';

const { DATABASE_URL, TEL_URL, TEL_CHAVE } = process.env;
assert.ok(DATABASE_URL && TEL_URL && TEL_CHAVE, 'defina DATABASE_URL, TEL_URL e TEL_CHAVE');
const EVENTOS = Number(process.env.EVENTOS ?? 120_000), HISTORICO = Number(process.env.HISTORICO ?? 120_000),
  VIZINHOS = Number(process.env.VIZINHOS ?? 240_000), VEZES = Number(process.env.VEZES ?? 12), ESCRITA = 12_000;
const psql = (sql) => execFileSync('psql', [DATABASE_URL, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', sql], { encoding: 'utf8', maxBuffer: 1 << 26 }).trim();
const PROJETOS = ['leitura', 'leitura-b', 'leitura-c'];
const limpar = () => psql(`delete from projetos where id in (${PROJETOS.map((p) => `'${p}'`).join(',')});`);   // eventos e atribuição vão junto (cascade)

// n eventos de um projeto, espalhados entre os dias d0 e d0 + dias - 1 atrás; cada visita tem 6 eventos: abertura de
// entrada, clique, tempo, segunda abertura, clique e um passo de funil. Página de entrada: 40 páginas com audiência
// desigual (r³: a /pag0 recebe ~30% das visitas, a /pag39 menos de 2%); a segunda abertura é a página seguinte.
const inserir = (projeto, lote, n, d0, dias) => `insert into eventos(projeto, sessao, pv, tipo, caminho, dados, criado)
select '${projeto}', '${lote}' || s, '${lote}' || (g / 3),
  (array['view', 'clique', 'tempo', 'view', 'clique', 'etapa'])[g % 6 + 1],
  '/pag' || case when g % 6 >= 3 then (p + 1) % 40 else p end,
  case g % 6
    when 0 then jsonb_build_object('entrada', 1, 'disp', (array['celular', 'computador', 'tablet'])[s % 3 + 1],
                                   'fonte', (array['google', 'instagram', 'direto'])[s % 3 + 1])
    when 3 then jsonb_build_object('disp', (array['celular', 'computador', 'tablet'])[s % 3 + 1])
    when 1 then jsonb_build_object('x', (g * 7) % 100, 'y', (g * 13) % 3000, 'h', 3000, 'alvo', 'botao ' || (g % 15))
    when 4 then jsonb_build_object('x', (g * 3) % 100, 'y', (g * 17) % 3000, 'h', 3000, 'alvo', 'botao ' || (g % 15))
    when 2 then jsonb_build_object('ativo_s', g % 120, 'rolagem', g % 100)
    else jsonb_build_object('nome', (array['produto', 'carrinho', 'pagou'])[s % 3 + 1], 'ordem', s % 3 + 1, 'seg', 10 + g % 50)
  end,
  now() - make_interval(days => ${d0} + s % ${dias}, secs => g % 6 * 5)
from generate_series(1, ${n}) g, lateral (select g / 6 s) a,
  lateral (select least(39, floor(40 * power((s::bigint * 2654435761 % 1000) / 1000.0, 3)))::int p) b;`;

limpar();
const t0Carga = performance.now();
psql(`insert into projetos(id, nome, origens, guardar_atribuicao_dias) values
  ('leitura', 'Leitura', '{https://leitura.invalid}', 400), ('leitura-b', 'Vizinho B', '{https://b.invalid}', null), ('leitura-c', 'Vizinho C', '{https://c.invalid}', null);
${inserir('leitura', 'l', EVENTOS, 0, 60)}
${inserir('leitura', 'h', HISTORICO, 60, 305)}
${inserir('leitura-b', 'b', VIZINHOS / 2, 0, 365)}
${inserir('leitura-c', 'c', VIZINHOS / 2, 0, 365)}
analyze eventos; analyze visitas_origem; analyze visitas_metas;`);
const carga = Math.round((performance.now() - t0Carga) / 1000);

const pedir = async (q) => {
  const t0 = performance.now();
  const r = await fetch(`${TEL_URL}/functions/v1/relatorio?${q}`, { headers: { 'x-chave': TEL_CHAVE }, signal: AbortSignal.timeout(60_000) });
  const t1 = performance.now(), corpo = await r.text(), t2 = performance.now();
  assert.equal(r.status, 200, corpo.slice(0, 200));
  return { consulta: t1 - t0, total: t2 - t0, kb: corpo.length / 1024, json: JSON.parse(corpo) };
};
const resumo = (xs, k) => { const v = xs.map((x) => x[k]).sort((a, b) => a - b); return { p50: Math.round(v[Math.floor((v.length - 1) / 2)]), p95: Math.round(v[Math.ceil(0.95 * (v.length - 1))]) }; };
const medir = async (nome, q) => {
  await pedir(q);   // aquece (planos e cache do banco)
  const xs = []; for (let i = 0; i < VEZES; i++) xs.push(await pedir(q));
  const c = resumo(xs, 'consulta'), t = resumo(xs, 'total');
  console.log(`${nome.padEnd(26)} consulta p50 ${c.p50} ms · p95 ${c.p95} ms | até o fim p50 ${t.p50} ms · p95 ${t.p95} ms | ${Math.round(xs[0].kb)} KB`);
  return xs[0].json;
};

const versao = process.env.GITHUB_SHA?.slice(0, 7) ?? execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
const tamanho = psql(`select pg_size_pretty(pg_table_size('eventos')) || ' de tabela, ' || pg_size_pretty(pg_indexes_size('eventos')) || ' de índices'`);
console.log(`kit ${versao} · site medido: ${EVENTOS} eventos em 60 dias + ${HISTORICO} de histórico (até 1 ano) · vizinhos: ${VIZINHOS}`
  + ` · eventos: ${tamanho} · carga em ${carga} s · Postgres ${psql('show server_version')} · Node ${process.version}`
  + ` · ${os.cpus()[0]?.model} (${os.cpus().length} núcleos, ${Math.round(os.totalmem() / 2 ** 30)} GB) · ${VEZES} medições`);
const B = 'projeto=leitura&dias=30';
const inicial = await medir('relatório inicial', B + '&mapa=0');
const mapa = await medir('mapa (aba Mapa)', B + '&mapa=1');
const completo = await medir('completo (anterior)', B);
const rara = await medir('página rara (/pag39)', B + '&mapa=0&caminho=/pag39');
const cheia = await medir('página mais vista (/pag0)', B + '&mapa=0&caminho=/pag0');
const tablet = await medir('aparelho (tablet)', B + '&mapa=0&disp=tablet');
await medir('fonte (instagram)', B + '&mapa=0&fonte=instagram');
const ano = await medir('um ano (dias=365)', 'projeto=leitura&dias=365&mapa=0');
assert.ok(!('mapa_calor' in inicial) && inicial.funil_transicoes, 'o relatório inicial não calcula o mapa');
assert.ok(mapa.mapa_calor.length > 0 && completo.mapa_calor.length === mapa.mapa_calor.length, 'o mapa sob demanda é o mesmo de antes');
assert.ok(inicial.anterior?.sessoes > 0, 'período anterior preenchido');
// os vizinhos não entram: as visitas ficam entre as do próprio site em 29 e em 31 dias (os vizinhos somariam ~3 mil)
const visitas = (d) => Number(psql(`select count(distinct sessao) from eventos where projeto = 'leitura' and tipo = 'view' and criado >= now() - interval '${d} days'`));
const s = inicial.resumo.sessoes;
assert.ok(s >= visitas(29) && s <= visitas(31), `visitas do site medido: ${s} (entre ${visitas(29)} e ${visitas(31)})`);
assert.ok(rara.resumo.sessoes > 0 && rara.resumo.sessoes * 10 < cheia.resumo.sessoes, 'a página rara é rara e a cheia é cheia');
assert.ok(tablet.resumo.sessoes < s && ano.resumo.sessoes > s * 2, 'filtro reduz, um ano soma o histórico');

const PARALELO = 5, t0 = performance.now();
const juntos = await Promise.all([...Array(PARALELO)].map(() => pedir(B + '&mapa=0')));
const c = resumo(juntos, 'total');
console.log(`${PARALELO} iniciais juntos            até o fim p50 ${c.p50} ms · p95 ${c.p95} ms · todos em ${Math.round(performance.now() - t0)} ms`);
// misturados, como vários painéis abertos ao mesmo tempo: sites, filtros, mapa e um ano
const t1 = performance.now();
const mistos = await Promise.all([B + '&mapa=0', B + '&mapa=0&caminho=/pag3', B + '&mapa=1', 'projeto=leitura&dias=365&mapa=0',
  'projeto=leitura-b&dias=30&mapa=0', 'projeto=leitura-c&dias=30&mapa=0'].map(pedir));
const m = resumo(mistos, 'total');
console.log(`6 misturados juntos         até o fim p50 ${m.p50} ms · p95 ${m.p95} ms · todos em ${Math.round(performance.now() - t1)} ms`);

// planos: como o banco lê eventos para o período, para uma página rara e para um ano (índice usado, linhas lidas e
// descartadas pelo filtro, tempo e páginas lidas). Muitas descartadas na página rara = o filtro de página percorre o período inteiro.
const plano = (nome, sql) => {
  const [p] = JSON.parse(psql(`explain (analyze, buffers, format json) ${sql}`));
  const nos = []; const andar = (n) => { if (/Scan/.test(n['Node Type']) && n['Relation Name'] === 'eventos') nos.push(n['Node Type'] + (n['Index Name'] ? ` ${n['Index Name']}` : '') + ` (${n['Actual Rows']} linhas${n['Rows Removed by Filter'] ? `, ${n['Rows Removed by Filter']} descartadas` : ''})`); (n.Plans || []).forEach(andar); };
  andar(p.Plan);
  console.log(`plano ${nome.padEnd(20)} ${nos.join(' + ') || '(eventos não lido direto)'} · ${Math.round(p['Execution Time'])} ms · ${(p.Plan['Shared Hit Blocks'] ?? 0) + (p.Plan['Shared Read Blocks'] ?? 0)} páginas de 8 KB`);
};
plano('30 dias', `select count(*) from eventos where projeto = 'leitura' and criado >= now() - interval '30 days'`);
plano('página rara', `select count(distinct sessao) from eventos where projeto = 'leitura' and criado >= now() - interval '30 days' and caminho = '/pag39'`);
plano('um ano', `select count(*) from eventos where projeto = 'leitura' and criado >= now() - interval '365 days'`);

// escrita com os índices de hoje: o mesmo lote num site com a atribuição ligada (gatilho grava visitas_origem e
// visitas_metas) e num sem; descontado o tempo de abrir o psql
const cronometro = (sql) => { const t = performance.now(); psql(sql); return performance.now() - t; };
const vazio = Math.min(cronometro('select 1'), cronometro('select 1'));
const porMil = (sql) => Math.max(0, (cronometro(sql) - vazio) / (ESCRITA / 1000)).toFixed(1);
console.log(`escrita de ${ESCRITA} eventos   com atribuição ${porMil(inserir('leitura', 'w', ESCRITA, 0, 1))} ms por mil · sem ${porMil(inserir('leitura-b', 'w', ESCRITA, 0, 1))} ms por mil`
  + ` · índices de eventos: ${psql(`select string_agg(indexname, ', ' order by indexname) from pg_indexes where tablename = 'eventos'`)}`);

limpar();
console.log('ok — leitura medida');
