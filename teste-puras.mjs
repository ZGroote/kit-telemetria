// Funções puras do painel (parte 1 do painel/index.html, <script id="puras">), testadas direto no Node, sem navegador:
// idioma, formatação, datas, endereço da API, gasto sem prova, planilha de negócios. Também garante que o bloco continua
// puro: nada de página, rede ou armazenamento lá dentro (DEV-01).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('./painel/index.html', import.meta.url), 'utf8');
const codigo = html.match(/<script id="puras">([\s\S]*?)<\/script>/)?.[1];
assert.ok(codigo, 'painel/index.html sem o bloco <script id="puras">');
const sem = codigo.replace(/\/\/.*$/gm, '');
for (const proibido of [/\bdocument\b/, /\bwindow\b/, /\blocalStorage\b/, /\bsessionStorage\b/, /\bfetch\s*\(/, /\blocation\b/, /\bnavigator\b/, /\$\(/, /\bh\(/, /\bsv\(/])
  assert.ok(!proibido.test(sem), `a parte 1 do painel tem que ser pura, mas usa ${proibido}`);

const nomes = ['usarIdioma', 'escolherIdioma', 'T', 'apiDe', 'N', 'num', 'pct', 'pctCurto', 'razao', 'seg', 'ms', 'diaBR', 'dataIso', 'moeda',
  'faixa', 'marcasEixo', 'diaLocal', 'somarDias', 'semProvaDoGasto', 'semOrigemInverte', 'qrMatriz', 'lerCsv', 'lerValor', 'negociosDaPlanilha',
  'intervaloQs', 'diasNoIntervalo', 'ladoComparar', 'diferencaComparar', 'linhaSite', 'moedaEm', 'lerMenu', 'qsRecorte', 'nomeRecorte', 'tetoEixo', 'contaFormula', 'unidadeFormula'];
// o que vem do vm tem outro Array/Object: compara pelo conteúdo
const igual = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m);
const ctx = vm.createContext({ TextEncoder });
const P = vm.runInContext(`${codigo}\n;({ ${nomes.join(', ')}, moedaAtual: (m) => { if (m) MOEDA = m; return MOEDA; } })`, ctx);

// idioma: endereço > escolhido antes > navegador (inglês só se vier antes do português)
assert.equal(P.escolherIdioma('en', 'pt', ['pt-BR']), 'en');
assert.equal(P.escolherIdioma('xx', 'en', ['pt-BR']), 'en');
assert.equal(P.escolherIdioma(null, null, ['fr-FR', 'en-US', 'pt-BR']), 'en');
assert.equal(P.escolherIdioma(null, null, ['pt-PT', 'en-US']), 'pt');
assert.equal(P.escolherIdioma(null, undefined, ['fr-FR']), 'pt');
assert.equal(P.escolherIdioma(null, null, undefined), 'pt');

// formatação em português
P.usarIdioma('pt');
assert.equal(P.num(1234.56), '1.234,6');
assert.equal(P.num(null), '—');
assert.equal(P.num('abc'), '—');
assert.equal(P.pct(5, 20), '~25% (5 de 20)', 'base abaixo de 30: "~" (pista, não conclusão)');
assert.equal(P.pct(30, 120), '25% (30 de 120)');
assert.equal(P.pct(1, 0), '—');
assert.equal(P.razao(1, 0), null);
assert.equal(P.seg(59.6), '60 s');
assert.equal(P.seg(125), '2 min 5 s');
assert.equal(P.ms(1500), '1,5 s');
assert.equal(P.diaBR('2026-12-01'), '01/12/2026');
assert.equal(P.moeda(1234.5).replace(/\s/g, ' '), 'R$ 1.234,50');
assert.equal(P.faixa(2500, 2500, 4000), 'bom');
assert.equal(P.faixa(4001, 2500, 4000), 'ruim');
assert.equal(P.faixa(null, 1, 2), '');
// e em inglês
P.usarIdioma('en');
assert.equal(P.num(1234.56), '1,234.6');
assert.equal(P.pct(5, 20), '~25% (5 of 20)');
assert.equal(P.diaBR('2026-12-01'), '12/01/2026');
assert.equal(P.T('a', 'b'), 'b');
P.moedaAtual('USD');
assert.equal(P.moeda(10), '$10.00');
P.moedaAtual('BRL');
P.usarIdioma('pt');

// datas: dia de São Paulo (02h UTC ainda é o dia anterior lá) e soma que vira mês e ano
assert.equal(P.diaLocal('2026-12-21T02:00:00Z'), '2026-12-20');
assert.equal(P.somarDias('2026-12-31', 1), '2027-01-01');
assert.equal(P.somarDias('2026-03-01', -1), '2026-02-28');
assert.equal(P.dataIso(new Date(2026, 0, 5)), '2026-01-05');
igual(P.marcasEixo(0), [0, 1]);
igual(P.marcasEixo(87), [0, 20, 40, 60, 80, 100]);

// endereço da API a partir do que a pessoa cola
assert.equal(P.apiDe(' abc123 '), 'https://abc123.supabase.co/functions/v1/relatorio');
assert.equal(P.apiDe('https://telemetria.exemplo.com.br/'), 'https://telemetria.exemplo.com.br/functions/v1/relatorio');
assert.equal(P.apiDe('https://x.supabase.co/functions/v1/relatorio'), 'https://x.supabase.co/functions/v1/relatorio');
assert.equal(P.apiDe(''), '');

// servidor anterior à conferência do gasto: retorno e custos ficam indisponíveis; servidor novo passa igual
const antigo = P.semProvaDoGasto({ campanhas: [{ retorno: 3, custo_por_ganho: 10, investimento: 100 }], total: { retorno: 3 } });
assert.equal(antigo.campanhas[0].retorno, null);
assert.equal(antigo.campanhas[0].investimento, 100, 'o investimento continua');
assert.equal(antigo.total.cobertura_investimento.estado, 'desconhecida');
const conferido = { estado: 'completa' };
const novo = { campanhas: [{ retorno: 3, cobertura_investimento: conferido }], total: { retorno: 3, cobertura_investimento: conferido } };
assert.equal(P.semProvaDoGasto(novo).campanhas[0].retorno, 3);

// manchete do maior retorno (auditoria R02): a venda sem origem que, somada à segunda, passa a primeira inverte a ordem
const alfa = { nome: 'alfa', investimento: 3500, receita: 3000, retorno: 0.86 }, beta = { nome: 'beta', investimento: 3500, receita: 4000, retorno: 1.14 };
assert.equal(P.semOrigemInverte([alfa, beta], beta, 3000), true, 'R$ 3 mil sem origem levariam alfa a 1,71');
assert.equal(P.semOrigemInverte([alfa, beta], beta, 500), false, 'R$ 500 não bastam (alfa iria a 1,00)');
assert.equal(P.semOrigemInverte([alfa, beta], beta, 0), false);
assert.equal(P.semOrigemInverte([beta, { nome: 'sem gasto', investimento: null, receita: 10 }], beta, 9000), false, 'campanha sem investimento não entra');

// planilha: separador pela 1ª linha (o que está entre aspas não decide), aspas com "" e quebra de linha dentro
igual(P.lerCsv('\uFEFFa;b\n1;2').map((r) => r.c), [['a', 'b'], ['1', '2']]);
igual(P.lerCsv('"x;y",b\n"1\n2","diz ""oi"""').map((r) => [r.c, r.linha]), [[['x;y', 'b'], 1], [['1\n2', 'diz "oi"'], 2]]);
assert.throws(() => P.lerCsv('a\n1"2"3'), /Aspas no meio de um campo na linha 2/);
assert.throws(() => P.lerCsv('a\n"aberta'), /Aspas abertas e não fechadas a partir da linha 2/);

// valores: formato escolhido, moeda do projeto ou nenhuma; nada é reinterpretado
igual(P.lerValor('R$ 1.234,56', 'br', 'BRL'), { valor: 1234.56 });
igual(P.lerValor('1,234.56', 'us', 'BRL'), { valor: 1234.56 });
igual(P.lerValor('BRL 10', 'br', 'BRL'), { valor: 10 });
assert.match(P.lerValor('$ 10', 'br', 'BRL').erro ?? '', /moeda diferente|várias moedas/);
assert.match(P.lerValor('US$ 10', 'br', 'BRL').erro, /moeda diferente da do projeto \(BRL\)/);
assert.match(P.lerValor('1 2', 'br', 'BRL').erro, /espaço no meio/);
assert.match(P.lerValor('1e3', 'br', 'BRL').erro, /número inválido/);
assert.match(P.lerValor('1.234,56', 'us', 'BRL').erro, /fora do formato 1,234\.56/);
assert.match(P.lerValor('1000000000000', 'br', 'BRL').erro, /grande demais/);

// negócios da planilha: cabeçalho em outra língua, datas no formato escolhido, origem por campanha ou canal,
// linha torta recusada com o número, ID repetido igual vai uma vez, diferente recusa as duas
const camps = [{ id: 'c1', utm_campaign: 'Natal26' }];
const ok = P.negociosDaPlanilha(['Deal ID;Codes;Stage;Close date;Revenue;Source',
  'N1;ab12cd|05/11/2026;Won;06/11/2026;R$ 1.500,00;natal26',
  'N2;ef34gh|2026-11-07;aberto;;;Search',
  'N2;ef34gh|2026-11-07;aberto;;;Search',
  'N3;ij56kl|2026-11-08;perdido;;;tiktok',
  'N4;mn78op;ganho;;;',
  'N5;qr90st|2026-11-09;ganho;;10',
  'N6;uv12wx|2026-11-09;ganho;;20;',
  'N6;uv12wx|2026-11-09;ganho;;30;'].join('\n'), camps, 'dmy', 'br', 'BRL');
igual(ok.negocios.map((n) => n.id), ['N1', 'N2']);
igual(ok.negocios[0], { id: 'N1', estagio: 'Won', codigos: [{ codigo: 'ab12cd', data: '2026-11-05' }], data: '2026-11-06', receita: 1500, origem_declarada: { campanha: 'c1' } });
igual(ok.negocios[1].origem_declarada, { canal: 'busca' });
assert.equal(ok.receita, 1500, 'só ganhos somam');
igual(ok.locais.map((x) => [x.linha, x.id]), [[5, 'N3'], [6, 'N4'], [7, 'N5'], [8, 'N6'], [9, 'N6']]);
assert.match(ok.locais[0].erro, /não é utm_campaign/);
assert.match(ok.locais[1].erro, /codigo\|AAAA-MM-DD/);
assert.match(ok.locais[2].erro, /5 colunas; o cabeçalho tem 6/);
assert.match(ok.locais[3].erro, /ID repetido/);
assert.equal(P.negociosDaPlanilha('id;codigos;estagio\nN1;ab|05/11/2026;ganho', [], 'mdy').negocios[0].codigos[0].data, '2026-05-11', 'mês/dia');
assert.match(P.negociosDaPlanilha('id;estagio\nN1;ganho', []).erro, /Falta a coluna codigos/);
assert.match(P.negociosDaPlanilha('id;codigos;estagio;receita;amount\n', []).erro, /Colunas com o mesmo sentido: receita \(receita, amount\)/);
assert.match(P.negociosDaPlanilha('', []).erro, /vazia/);

// comparar períodos (RM-04): duração com os dois dias, inclusive em virada de horário de verão e ano bissexto
assert.equal(P.diasNoIntervalo('2026-12-01', '2026-12-30'), 30);
assert.equal(P.diasNoIntervalo('2028-02-28', '2028-03-01'), 3);
const qsDias = new URLSearchParams(P.intervaloQs('2026-12-01', '2026-12-02'));
assert.equal(+new Date(qsDias.get('ate')) - +new Date(qsDias.get('desde')), 2 * 864e5, '"ate" é exclusivo: o dia seguinte');
const relLado = { resumo: { sessoes: 200, visitantes: 0, visualizacoes: 500, conversoes: 0, sairam_na_primeira_pagina: 50, tempo_medio_sessao_s: 40 }, config: { metas: false },
  vitals: { lcp_p75_ms: 2000, amostras_lcp: 12 }, erros: [{ vezes: 2 }, { vezes: 3 }], por_dia: [{ dia: '2026-12-04', sessoes: 0 }, { dia: '2026-12-05', sessoes: 9 }] };
const la = P.ladoComparar(relLado, '2026-12-01', '2026-12-31', '2026-12-21');
assert.equal(la.dias, 21, 'dias futuros não entram na duração');
assert.match(la.avisos[0], /hoje ainda está incompleto e os dias futuros/);
assert.match(la.avisos[1], /sem visitas antes de 05\/12\/2026 \(4 dias/);
assert.equal(la.valores.conversoes.v, null, 'metas desligadas e zero: sem dado, não zero');
assert.equal(la.valores.taxa.v, null);
assert.equal(la.valores.saida.v, 25);
assert.equal(la.valores.erros.v, 5);
assert.equal(P.ladoComparar({ ...relLado, por_dia: [{ dia: '2026-12-01', sessoes: 1 }] }, '2026-12-01', '2026-12-20', '2026-12-21').avisos.length, 0);
assert.match(P.ladoComparar({}, '2026-12-01', '2026-12-20', '2026-12-21').avisos[0], /nenhuma visita/);
const dif = (...a) => P.diferencaComparar(...a, 30);
assert.equal(dif('soma', { v: 300 }, { v: 200 }, 30, 30).texto, '▲ 50%');
assert.equal(dif('soma', { v: 300 }, { v: 200 }, 30, 10).texto, '▼ 50%', 'durações diferentes: média por dia (10 contra 20)');
assert.equal(dif('soma', { v: 5 }, { v: 29 }, 30, 30).texto, 'base pequena');
assert.equal(dif('soma', { v: 40 }, { v: 0 }, 30, 30).texto, 'só em A');
assert.equal(dif('soma', { v: 0 }, { v: 0 }, 30, 30).texto, '= igual');
assert.equal(dif('soma', { v: null }, { v: 200 }, 30, 30).texto, '—');
assert.equal(dif('taxa', { v: 3, n: 500 }, { v: 2, n: 500 }, 30, 10).texto, '▲ 1 p.p.', 'taxa não muda com a duração');
assert.equal(dif('taxa', { v: 3, n: 500 }, { v: 2, n: 29 }, 30, 30).texto, 'base pequena');
assert.equal(dif('media', la.valores.lcp, { v: 3000, n: 400 }, 30, 30).texto, 'base pequena', 'base do LCP = medições do LCP');
igual(dif('media', { v: 2000, n: 400 }, { v: 4000, n: 400 }, 30, 30), { texto: '▼ 50%', sentido: -1, valor: -50 });

// comparar sites (RM-05): o que falta vira null com o motivo, nunca zero
const site = (extra = {}, tot = {}) => ({ moeda: 'USD', contatos_configurados: true, contatos_metas: ['whatsapp', 'form'], campanhas: [{}], cobertura: { estado: 'completa', metas: true, ...extra.cobertura },
  total: { contatos: 40, investimento: 800, custo_por_contato: 20, campanhas_sem_investimento: 0, cobertura_investimento: { estado: 'completa' }, ...tot }, total_sem_campanha: { contatos: 10 }, ...extra.topo });
const s1 = P.linhaSite(site(), 1000);
igual([s1.visitas, s1.contatos, s1.investimento, s1.custo, s1.incerto, s1.semCusto, s1.moeda], [1000, 50, 800, 20, false, '', 'USD']);
igual(s1.metas, ['form', 'whatsapp'], 'em ordem, para comparar critérios');
const s2 = P.linhaSite(site({}, { custo_por_contato: null, cobertura_investimento: { estado: 'parcial', dias_verificados: 7, dias_previstos: 30 } }), 1000);
igual([s2.custo, s2.semCusto, s2.gasto, s2.contatos], [null, 'gasto conferido em 7 de 30 dias', 'gasto conferido em 7 de 30 dias', 50]);
const s3 = P.linhaSite(site({ cobertura: { estado: 'parcial', desde: '2026-12-10' } }), 1000);
igual([s3.contatos, s3.semContatos, s3.semCusto, s3.custo], [null, 'origem das visitas guardada só desde 10/12/2026', 'origem das visitas guardada só desde 10/12/2026', null]);
assert.match(P.linhaSite({ cobertura: { estado: 'desligada' }, campanhas: [], total: { investimento: 0 }, total_sem_campanha: null }, 5).semContatos, /desligada/);
const s4 = P.linhaSite(site({ topo: { campanhas: [], contatos_metas: undefined } }, { contatos: 0, investimento: 0, custo_por_contato: null }), 5);
igual([s4.contatos, s4.investimento, s4.semCusto, s4.metas], [10, null, 'nenhuma campanha cadastrada', null], 'sem campanha: investimento não é zero; servidor anterior: critério desconhecido');
assert.equal(P.linhaSite(site({}, { contatos: 4 }), 5).incerto, true);
assert.match(P.linhaSite(site({}, { custo_por_contato: null, campanhas_em_conflito: [1, 2] }), 5).semCusto, /mesma utm_campaign/);
assert.match(P.moedaEm(10, 'USD'), /US\$/);

// recorte próprio do cartão (ED-08): ausente segue o topo, '' tira o filtro, igual ao topo dá o mesmo endereço
const topoR = { caminho: '', fonte: 'google', disp: 'celular' };
assert.equal(P.qsRecorte(null, 'dias=30', topoR), 'dias=30&fonte=google&disp=celular');
assert.equal(P.qsRecorte({ dias: 7, fonte: 'insta & cia' }, 'dias=30', topoR), 'dias=7&fonte=insta%20%26%20cia&disp=celular');
assert.equal(P.qsRecorte({ fonte: '', disp: '' }, 'desde=a&ate=b', topoR), 'desde=a&ate=b');
assert.equal(P.qsRecorte({ dias: 30, fonte: 'google' }, 'dias=30', topoR), P.qsRecorte(null, 'dias=30', topoR));
assert.equal(P.nomeRecorte({ dias: 7, fonte: 'instagram' }, '30 dias', topoR), 'instagram · celular · últimos 7 dias');
assert.equal(P.nomeRecorte({ fonte: '', caminho: '' }, '30 dias', topoR), 'todas as fontes · celular · 30 dias', 'só diz "todas" quando tira um filtro do topo');

assert.deepEqual([3100, 5.7, 0.83, 1000, 0, 0.3, 7].map(P.tetoEixo), [4000, 6, 1, 1000, 1, 0.3, 8], 'topo do eixo redondo e nunca abaixo do valor');

// fórmulas do Meu painel (ED-10): de cima para baixo, sem número inventado e com a unidade conferida
igual(P.contaFormula(150, [{ op: '+', v: 50 }, { op: '%', v: 8000 }]), { v: 2.5 });
igual(P.contaFormula(18000, [{ op: '*', v: 0.05 }, { op: '/', v: 9 }]), { v: 100 });
igual(P.contaFormula(5, [{ op: '-', v: 5 }, { op: '*', v: 3 }]), { v: 0 }, 'zero medido é zero');
igual(P.contaFormula(5, [{ op: '/', v: 0 }, { op: '+', v: null }]), { v: null, zero: true });
igual(P.contaFormula(5, [{ op: '+', v: null }]), { v: null, falta: true });
igual(P.contaFormula(1e300, [{ op: '*', v: 1e300 }]), { v: null, falta: true });
const un = (primeira, ...passos) => { const u = P.unidadeFormula(primeira, passos.map(([op, tipo, valor]) => ({ op, tipo, valor }))); return u.unidade || u.erro; };
assert.equal(un('n', ['+', 'n'], ['%', 'n']), '%');
assert.equal(un('n', ['+', 'n'], ['/', 'n']), 'decimal');
assert.equal(un('moeda', ['/', 'n'], ['*', 'numero', 0.05]), 'moeda');
assert.equal(un('n', ['%', 'n'], ['*', 'numero', 2]), '%');
assert.equal(un('n', ['/', 'n'], ['+', 'n']), 'unidade', 'razão mais contagem');
assert.equal(un('n', ['/', 'n'], ['/', 'n']), 'unidade');
assert.equal(un('n', ['%', 'n'], ['*', 'n']), 'percentual');
assert.equal(un('moeda', ['+', 'n']), 'unidade'); assert.equal(un('moeda', ['%', 'n']), 'unidade'); assert.equal(un('n', ['/', 'moeda']), 'moeda');
assert.equal(un('n', ['+', 'numero', 5]), 'numero'); assert.equal(un('n', ['/', 'numero', 0]), 'zero');

// menu do site (ED-07): lixo vira padrão, tela nova entra ao lado da vizinha, a inicial nunca some
const T5 = ['a', 'b', 'c', 'd', 'e'];
for (const lixo of [null, undefined, 'x', 3, [], { ordem: 'a', ocultas: {}, inicial: 9 }]) igual(P.lerMenu(lixo, T5), { inicial: 'a', ordem: T5, ocultas: [] });
igual(P.lerMenu({ inicial: 'c', ordem: ['e', 'c', 'sumiu', 'a', 'c'], ocultas: ['c', 'e', 'e', 'z'] }, T5), { inicial: 'c', ordem: ['e', 'c', 'd', 'a', 'b'], ocultas: ['e'] });
igual(P.lerMenu({ inicial: 'b', ocultas: T5 }, T5).ocultas, ['a', 'c', 'd', 'e'], 'sobra pelo menos a inicial');

// QR code: versão cresce com o texto e a matriz é quadrada (a leitura é conferida no teste-painel, com o jsqr)
const q1 = P.qrMatriz('https://exemplo.com.br/'), q2 = P.qrMatriz('https://exemplo.com.br/?' + 'x'.repeat(300));
assert.ok(q1.length >= 21 && q1.every((l) => l.length === q1.length) && q2.length > q1.length);

console.log('ok — funções puras do painel (idioma, formatação, datas, endereço, gasto sem prova, planilha, comparação e QR)');
