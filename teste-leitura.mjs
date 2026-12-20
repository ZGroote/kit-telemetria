// Teste de leitura: quanto demora abrir o painel com um volume conhecido (PERF-04).
// Uso: DATABASE_URL=postgres://… TEL_URL=http://127.0.0.1:8000 TEL_CHAVE=… node teste-leitura.mjs
//   (o CI roda no job "servidor", com Postgres comum; precisa do psql no PATH)
// NÃO rode contra produção: grava e apaga o projeto "leitura".
// Mede, separados: relatório inicial (&mapa=0, o que o painel pede ao abrir), mapa (&mapa=1, só na aba Mapa) e o
// relatório completo de antes (sem o parâmetro). Para cada um: tempo até a resposta começar (consulta) e até o fim
// (transmissão), mediana e p95, e o tamanho. Depois, o inicial com 5 pedidos ao mesmo tempo.
// ponytail: ainda sem limite de regressão; os números servem de base reproduzível (mesma máquina do CI, mesmo volume).
// O tempo de desenho do painel fica fora (é medido à parte no navegador, não aqui).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import os from 'node:os';

const { DATABASE_URL, TEL_URL, TEL_CHAVE } = process.env;
assert.ok(DATABASE_URL && TEL_URL && TEL_CHAVE, 'defina DATABASE_URL, TEL_URL e TEL_CHAVE');
const EVENTOS = Number(process.env.EVENTOS ?? 120_000), VEZES = Number(process.env.VEZES ?? 12);
const psql = (sql) => execFileSync('psql', [DATABASE_URL, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', sql], { encoding: 'utf8' }).trim();

// 60 dias (o período anterior dos 30 fica preenchido), 20 páginas, 3 aparelhos, 3 origens; cada visita tem 6 eventos:
// abertura de entrada, clique, tempo, segunda abertura, clique e um passo de funil
psql(`delete from eventos where projeto = 'leitura'; delete from projetos where id = 'leitura';
insert into projetos(id, nome, origens) values ('leitura', 'Leitura', '{https://leitura.invalid}');
insert into eventos(projeto, sessao, pv, tipo, caminho, dados, criado)
select 'leitura', 'l' || (g / 6), 'p' || (g / 3),
  (array['view', 'clique', 'tempo', 'view', 'clique', 'etapa'])[g % 6 + 1],
  '/pag' || ((g / 6 + g % 6 / 3) % 20),
  case g % 6
    when 0 then jsonb_build_object('entrada', 1, 'disp', (array['celular', 'computador', 'tablet'])[(g / 6) % 3 + 1],
                                   'fonte', (array['google', 'instagram', 'direto'])[(g / 6) % 3 + 1])
    when 3 then jsonb_build_object('disp', (array['celular', 'computador', 'tablet'])[(g / 6) % 3 + 1])
    when 1 then jsonb_build_object('x', (g * 7) % 100, 'y', (g * 13) % 3000, 'h', 3000, 'alvo', 'botao ' || (g % 15))
    when 4 then jsonb_build_object('x', (g * 3) % 100, 'y', (g * 17) % 3000, 'h', 3000, 'alvo', 'botao ' || (g % 15))
    when 2 then jsonb_build_object('ativo_s', g % 120, 'rolagem', g % 100)
    else jsonb_build_object('nome', (array['produto', 'carrinho', 'pagou'])[(g / 6) % 3 + 1], 'ordem', (g / 6) % 3 + 1, 'seg', 10 + g % 50)
  end,
  now() - make_interval(days => (g / 6) % 60, secs => g % 6 * 5)
from generate_series(1, ${EVENTOS}) g;
analyze eventos;`);

const pedir = async (extra) => {
  const t0 = performance.now();
  const r = await fetch(`${TEL_URL}/functions/v1/relatorio?projeto=leitura&dias=30${extra}`, { headers: { 'x-chave': TEL_CHAVE } });
  const t1 = performance.now(), corpo = await r.text(), t2 = performance.now();
  assert.equal(r.status, 200, corpo.slice(0, 200));
  return { consulta: t1 - t0, total: t2 - t0, kb: corpo.length / 1024, json: JSON.parse(corpo) };
};
const resumo = (xs, k) => { const v = xs.map((x) => x[k]).sort((a, b) => a - b); return { p50: Math.round(v[Math.floor((v.length - 1) / 2)]), p95: Math.round(v[Math.ceil(0.95 * (v.length - 1))]) }; };
const medir = async (nome, extra) => {
  await pedir(extra);   // aquece (planos e cache do banco)
  const xs = []; for (let i = 0; i < VEZES; i++) xs.push(await pedir(extra));
  const c = resumo(xs, 'consulta'), t = resumo(xs, 'total');
  console.log(`${nome.padEnd(22)} consulta p50 ${c.p50} ms · p95 ${c.p95} ms | até o fim p50 ${t.p50} ms · p95 ${t.p95} ms | ${Math.round(xs[0].kb)} KB`);
  return xs[0].json;
};

const versao = process.env.GITHUB_SHA?.slice(0, 7) ?? execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
console.log(`kit ${versao} · ${EVENTOS} eventos (${EVENTOS / 6} visitas, 60 dias) · Postgres ${psql('show server_version')} · Node ${process.version}`
  + ` · ${os.cpus()[0]?.model} (${os.cpus().length} núcleos, ${Math.round(os.totalmem() / 2 ** 30)} GB) · ${VEZES} medições`);
const inicial = await medir('relatório inicial', '&mapa=0');
const mapa = await medir('mapa (aba Mapa)', '&mapa=1');
const completo = await medir('completo (anterior)', '');
assert.ok(!('mapa_calor' in inicial) && inicial.funil_transicoes, 'o relatório inicial não calcula o mapa');
assert.ok(mapa.mapa_calor.length > 0 && completo.mapa_calor.length === mapa.mapa_calor.length, 'o mapa sob demanda é o mesmo de antes');
assert.ok(inicial.anterior?.sessoes > 0, 'período anterior preenchido');

const PARALELO = 5, t0 = performance.now();
const juntos = await Promise.all([...Array(PARALELO)].map(() => pedir('&mapa=0')));
const c = resumo(juntos, 'total');
console.log(`${PARALELO} iniciais juntos      até o fim p50 ${c.p50} ms · p95 ${c.p95} ms · todos em ${Math.round(performance.now() - t0)} ms`);
psql(`delete from eventos where projeto = 'leitura'; delete from projetos where id = 'leitura';`);
console.log('ok — leitura medida');
