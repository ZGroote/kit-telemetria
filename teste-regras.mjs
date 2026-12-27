// Testa as regras da coleta (origem, robôs, limpeza, máscara, configurações) sem servidor.
// Uso: node teste-regras.mjs   (Node 23.6 ou mais novo, que lê TypeScript direto)
import assert from 'node:assert/strict';
import './teste-ordem-campanha.mjs';
const R = await import(new URL('./supabase/functions/_shared/regras.ts', import.meta.url));
// Cobertura do gasto nos testes antigos: sem dia previsto (sem_dias), o que mantém as contas de antes; os casos de cobertura passam a própria
const montar = (cs, p, inv, cob = cs.map((c) => ({ campanha: c.id, previstos: 0, verificados: 0 }))) => R.montarCampanhas(cs, p, inv, cob);
// Propriedades determinísticas: falhas podem ser repetidas com a mesma semente.
{
  let semente = 0x12ab34cd;
  const aleatorio = () => { semente = (Math.imul(semente, 1664525) + 1013904223) >>> 0; return semente / 0x100000000; };
  const inteiro = (n) => Math.floor(aleatorio() * n);
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 _./-@()';
  const de = (alfabeto, n) => Array.from({ length: n }, () => alfabeto[inteiro(alfabeto.length)]).join('');
  const d = (n) => de('0123456789', n), hex = (n) => de('0123456789abcdef', n), b64 = (n) => de('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-', n);
  for (let i = 0; i < 1000; i++) {
    const trecho = () => Array.from({ length: inteiro(30) }, () => chars[inteiro(chars.length)]).join('');
    // dados sorteados a cada caso (não um exemplo fixo): CPF com e sem pontuação, telefone, UUID, JWT, e-mail
    const cpf = inteiro(2) ? `${d(3)}.${d(3)}.${d(3)}-${d(2)}` : d(11);
    const telefone = inteiro(2) ? `(${d(2)}) 9${d(4)}-${d(4)}` : `+55${d(2)}9${d(8)}`;
    const uuid = `${hex(8)}-${hex(4)}-${hex(4)}-${hex(4)}-${hex(12)}`, jwt = `eyJ${b64(10 + inteiro(30))}.${b64(10 + inteiro(60))}.${b64(20 + inteiro(40))}`;
    const email = `${de('abcdefghijklmnopqrstuvwxyz0123456789.', 1 + inteiro(15)).replace(/^\.|\.$/g, 'x')}@${de('abcdefghijklmnopqrstuvwxyz', 2 + inteiro(10))}.com.br`;
    for (const sensivel of [email, cpf, telefone, uuid, jwt]) {
      const mascarado = R.texto(`${trecho()} ${sensivel} ${trecho()}`);
      assert.ok(!mascarado.includes(sensivel), `texto preservou dado reconhecível: ${sensivel}`);
    }
    const x = trecho() + trecho();
    const limite = inteiro(201), t = R.texto(x, limite);
    assert.ok(t.length <= limite, `texto respeita o limite pedido (${limite})`);
    assert.equal(R.texto(t), t, 'texto é idempotente');
    assert.doesNotThrow(() => R.eRobo(trecho()), 'eRobo aceita entrada aleatória');

    const codigo = Array.from({ length: 8 + inteiro(33) }, () => chars.slice(0, 62)[inteiro(62)].toLowerCase()).join('');
    const digito = R.digito(codigo);
    assert.equal(R.lerVisita(`${codigo}-${digito}`), codigo);
    const posicao = inteiro(codigo.length), original = codigo[posicao];
    const outro = original === '0' ? '1' : '0';
    assert.equal(R.lerVisita(`${codigo.slice(0, posicao)}${outro}${codigo.slice(posicao + 1)}-${digito}`), null, 'troca no código é detectada');
    assert.equal(R.lerVisita(`${codigo}-${digito === '0' ? '1' : '0'}`), null, 'troca no dígito é detectada');
  }
}
const atribuicao = { conversoes: ['whatsapp'], receita: { tipo: 'liquida', unidade: 'contrato', base: 'valor pago' }, estagios: ['lead', 'fechado', 'perdido'], motivos_perda: ['preço'], maturacao_percentil: 90 };
assert.deepEqual(R.lerAtribuicao(atribuicao), atribuicao);
assert.equal(R.lerAtribuicao({ ...atribuicao, estagios: ['lead'] }), null);
assert.equal(R.lerAtribuicao({ ...atribuicao, motivos_perda: Array(13).fill('x') }), null);
assert.equal(R.lerAtribuicao({ ...atribuicao, receita: { ...atribuicao.receita, tipo: 'errado' } }), null);
assert.deepEqual(R.lerAtribuicao({ ...atribuicao, extra: 'ignorar?' }), atribuicao);
{
  const sessao = 'k3j9x0a1bqmif8zq2c', codigo = `${sessao}-${R.digito(sessao)}`;
  const bruto = { id: 'crm-123', estagio: 'fechado', data: '2026-12-01', receita: 1200.5, referencia: 1500,
    codigos: [{ codigo, data: '2026-10-30' }, { codigo, data: '2026-10-30' }] };
  const ok = R.lerNegocio(bruto, atribuicao);
  assert.ok(ok.negocio); assert.equal(ok.negocio.codigos.length, 1, 'o mesmo código repetido com a mesma data vira um');
  assert.match(R.lerNegocio({ ...bruto, codigos: [{ codigo, data: '2026-11-01' }, { codigo, data: '2026-10-30' }] }, atribuicao).erro, /repetido com datas diferentes/);
  // cronologia: fechamento ou código no futuro é previsão, não fato
  const agora = new Date('2026-12-10T12:00:00Z');
  assert.ok(R.lerNegocio({ ...bruto, data: '2026-12-11' }, atribuicao, agora).negocio, 'amanhã tolera o fuso do CRM');
  assert.match(R.lerNegocio({ ...bruto, data: '2026-12-20' }, atribuicao, agora).erro, /futuro/);
  assert.match(R.lerNegocio({ ...bruto, codigos: [{ codigo, data: '2027-01-01' }] }, atribuicao, agora).erro, /futuro/);
  assert.ok(R.lerNegocio({ id: 'prev', estagio: 'lead', data: '2027-03-01', codigos: [] }, atribuicao, agora).negocio, 'negócio aberto pode ter previsão');
  // o mesmo campo em duas línguas com valores diferentes é recusado; iguais passam
  assert.match(R.lerNegocio({ ...bruto, receita: 1000, amount: 10000 }, atribuicao).erro, /receita: valores diferentes em receita e amount/);
  assert.equal(R.lerNegocio({ ...bruto, receita: 1000, amount: 1000 }, atribuicao).negocio.receita, 1000);
  // versão do CRM (updated_at): vai para o banco, que ignora webhook mais antigo que o gravado
  assert.equal(R.lerNegocio({ ...bruto, updated_at: '2026-12-01T10:00:00-03:00' }, atribuicao).negocio.origem_em, '2026-12-01T13:00:00.000Z');
  assert.equal('origem_em' in ok.negocio, false);
  assert.match(R.lerNegocio({ ...bruto, updated_at: 'ontem' }, atribuicao).erro, /atualizado_em/);
  // versão no futuro travaria as atualizações legítimas: mais de 1 hora adiante é recusada
  assert.match(R.lerNegocio({ ...bruto, data: '2026-12-01', updated_at: '2026-12-10T14:00:00Z' }, atribuicao, agora).erro, /atualizado_em: no futuro/);
  assert.equal(R.lerNegocio({ ...bruto, data: '2026-12-01', updated_at: '2026-12-10T12:30:00Z' }, atribuicao, agora).negocio.origem_em, '2026-12-10T12:30:00.000Z', 'relógio meia hora adiantado passa');
  assert.equal(ok.negocio.receita, 1200.5); assert.equal(R.lerNegocio({ ...bruto, id: 'pessoa@exemplo.com' }, atribuicao).erro.includes('id'), true);
  assert.match(R.lerNegocio({ ...bruto, receita: '100' }, atribuicao).erro, /receita/);
  assert.match(R.lerNegocio({ ...bruto, data: null }, atribuicao).erro, /data/);
  assert.match(R.lerNegocio({ ...bruto, codigos: [{ codigo: 'errado', data: '2026-01-01' }] }, atribuicao).erro, /codigo/);
  assert.match(R.lerNegocio({ ...bruto, codigos: [{ codigo: `${sessao}-${R.digito(sessao) === '0' ? '1' : '0'}`, data: '2026-01-01' }] }, atribuicao).erro, /dígito/);
  const perdido = R.lerNegocio({ id: 'opp-2', estagio: 'perdido', data: '2026-12-01', motivo_perda: 'preço', codigos: [] }, atribuicao);
  assert.equal(perdido.negocio.receita, null); assert.equal(perdido.negocio.motivo_perda, 'preço');
  const aberto = R.lerNegocio({ id: 'opp-3', estagio: 'lead', receita: 'ignorar', motivo_perda: 'ignorar', codigos: [] }, atribuicao);
  assert.equal(aberto.negocio.receita, null); assert.equal(aberto.negocio.motivo_perda, null);
  assert.deepEqual(R.lerPlanilhaCodigos(`${codigo}|2026-11-01`), [{ codigo: sessao, data: '2026-11-01' }]);
  assert.deepEqual(R.lerPlanilhaCodigos(''), []);
  assert.match(R.lerNegocio(bruto, { ...atribuicao, estagios: [] }).erro, /configure/);
  const periodoReceita = { cobertura: { estado: 'completa', desde: '2026-01-01', metas: true }, campanhas: [{ campanha: 1, visitas: 40, contatos: 20, contatos_pos_campanha: 0 }],
    contatos_configurados: true, negocios: { configurado: true, recebido_em: '2026-12-01T00:00:00Z', completo: true, cobertura: { fechados: 3, medidos: 3, declarados: 0, sem_origem: 0 },
      campanhas: { '1': { fechamentos: 2, receita: 300, perdidos: 1, abertos: 0, assistidos: { negocios: 1, receita: 25 } } },
      sem_campanha: { fechamentos: 0, receita: 0, perdidos: 0, abertos: 0, assistidos: { negocios: 0, receita: 0 } }, declarados: [],
      sem_origem: { fechamentos: 0, receita: 0 }, codigo_sem_origem: { fechamentos: 0, receita: 0 }, maturacao: { janela_dias: 45, em_maturacao: false, abertos: 0 } } };
  const roi = montar([{ id: 1, nome: 'A', canal: 'social', utm_campaign: 'a', proxy: null, inicio: '2026-01-01', fim: null }], periodoReceita, [{ campanha: 1, valor: 100, rateado: false }]);
  // Cobertura do gasto (aceite do plano): 30 ganhos de R$ 100 e 7 de 30 dias com R$ 100 lançados
  {
    const camA30 = [{ id: 1, nome: 'A', canal: 'social', utm_campaign: 'a', proxy: null, inicio: '2026-01-01', fim: null }];
    const p30 = { ...periodoReceita, negocios: { ...periodoReceita.negocios, campanhas: { '1': { fechamentos: 30, receita: 3000, perdidos: 0, abertos: 0, assistidos: { negocios: 0, receita: 0 } } } } };
    const cob = (verificados, extra = {}) => [{ campanha: 1, previstos: 30, verificados, pendentes: verificados < 30 ? ['2026-11-08', '2026-11-09'] : [], ...extra }];
    const sete = R.montarCampanhas(camA30, p30, [{ campanha: 1, valor: 700, rateado: false }], cob(7));
    const l = sete.campanhas[0];
    assert.deepEqual([l.investimento, l.retorno, l.custo_por_ganho, l.custo_por_contato], [700, null, null, null], '7 de 30 dias: 4,29× fica bloqueado');
    assert.deepEqual([l.cobertura_investimento.estado, l.cobertura_investimento.dias_verificados, l.cobertura_investimento.dias_pendentes, l.cobertura_investimento.pendentes[0]],
      ['parcial', 7, 23, '2026-11-08']);
    assert.deepEqual([sete.total.retorno, sete.total.custo_por_ganho, sete.total.cobertura_investimento.estado, sete.total.cobertura_investimento.dias_pendentes,
      sete.total.cobertura_investimento.campanhas_pendentes], [null, null, 'parcial', 23, [1]], 'o total herda o bloqueio');
    assert.equal(R.montarCampanhas(camA30, p30, [{ campanha: 1, valor: 3000, rateado: false }], cob(30)).campanhas[0].retorno, 1, 'outros 23 dias de R$ 100: 1,00×');
    const zerados = R.montarCampanhas(camA30, p30, [{ campanha: 1, valor: 700, rateado: false }], cob(30));
    assert.deepEqual([zerados.campanhas[0].retorno, zerados.total.retorno, zerados.total.cobertura_investimento.estado], [4.29, 4.29, 'completa'], '23 dias zerados conferidos: 4,29× vale');
    // sem a cobertura (servidor sem a migração): nada de retorno nem custo, e o estado diz por quê
    const antiga = R.montarCampanhas(camA30, p30, [{ campanha: 1, valor: 700, rateado: false }]);
    assert.deepEqual([antiga.campanhas[0].retorno, antiga.campanhas[0].cobertura_investimento.estado, antiga.total.cobertura_investimento.estado], [null, 'desconhecida', 'desconhecida']);
    // dias todos conferidos pela importação e nenhum gasto: investimento zero comprovado, não "não lançado"
    const semGasto = R.montarCampanhas(camA30, p30, [], cob(30, { anuncios: true }));
    assert.deepEqual([semGasto.campanhas[0].investimento, semGasto.total.campanhas_sem_investimento, semGasto.campanhas[0].cobertura_investimento.origem], [0, 0, 'anuncios']);
    assert.equal(R.montarCampanhas(camA30, p30, [], cob(29)).campanhas[0].investimento, null, 'faltando um dia: continua não lançado');
    // alerta de retorno baixo com o gasto incompleto: indeterminado (nem avisa nem limpa)
    const p30b = { ...p30, negocios: { ...p30.negocios, campanhas: { '1': { fechamentos: 30, receita: 100, perdidos: 0, abertos: 0, assistidos: { negocios: 0, receita: 0 } } } } };
    const madura = { m: R.montarCampanhas(camA30, p30b, [{ campanha: 1, valor: 700, rateado: false }], cob(7)), desde: '2026-10-01', ate: '2026-10-30' };
    assert.equal(R.alertasCampanhas(madura.m, [], madura, 30).avaliados.some((x) => x.regra === 'retorno_baixo'), false);
    madura.m = R.montarCampanhas(camA30, p30b, [{ campanha: 1, valor: 700, rateado: false }], cob(30));
    assert.equal(R.alertasCampanhas(madura.m, [], madura, 30).ativos.some((x) => x.regra === 'retorno_baixo'), true, 'conferido: avisa');
  }
  // custo por negócio ganho = investimento ÷ ganhos; retorno (ROAS) = receita ÷ investimento; sem ROI nem CAC
  assert.deepEqual([roi.campanhas[0].custo_por_ganho, roi.campanhas[0].retorno, 'roi' in roi.campanhas[0], 'cac' in roi.campanhas[0]], [50, 3, false, false]);
  assert.equal(roi.campanhas[0].incerto.retorno, true); assert.equal(roi.visao, 'safra');
  // taxa de fechamento = ganhos ÷ decididos (2 ganhos, 1 perdido), não fechamentos ÷ contatos
  assert.equal(roi.campanhas[0].taxa_fechamento, 2 / 3);
  const semInvest = montar([{ id: 1, nome: 'A', canal: 'social', utm_campaign: 'a', proxy: null, inicio: '2026-01-01', fim: null }], periodoReceita, []);
  assert.equal(semInvest.campanhas[0].retorno, null);
  const zeroInv = montar([{ id: 1, nome: 'A', canal: 'social', utm_campaign: 'a', proxy: null, inicio: '2026-01-01', fim: null }], periodoReceita, [{ campanha: 1, valor: 0, rateado: false }]);
  assert.equal(zeroInv.campanhas[0].retorno, null); assert.equal(zeroInv.campanhas[0].custo_por_ganho, 0);
  const parcialReceita = montar([{ id: 1, nome: 'A', canal: 'social', utm_campaign: 'a', proxy: null, inicio: '2026-01-01', fim: null }],
    { ...periodoReceita, cobertura: { ...periodoReceita.cobertura, estado: 'parcial' } }, [{ campanha: 1, valor: 100, rateado: false }]);
  assert.equal(parcialReceita.campanhas[0].custo_por_ganho, null);
  // base comercial completa, mas origem das visitas parcial: a taxa de fechamento também não é conclusão
  assert.equal(parcialReceita.campanhas[0].taxa_fechamento, null, 'taxa espera a cobertura completa das visitas');
  assert.notEqual(montar([{ id: 1, nome: 'A', canal: 'social', utm_campaign: 'a', proxy: null, inicio: '2026-01-01', fim: null }], periodoReceita, []).campanhas[0].taxa_fechamento, null);
  // uma visita, três negócios: a taxa não passa de 100%
  const tres = montar([{ id: 1, nome: 'A', canal: 'social', utm_campaign: 'a', proxy: null, inicio: '2026-01-01', fim: null }],
    { ...periodoReceita, campanhas: [{ campanha: 1, visitas: 1, contatos: 1, contatos_pos_campanha: 0 }],
      negocios: { ...periodoReceita.negocios, campanhas: { '1': { fechamentos: 3, receita: 300, perdidos: 0, abertos: 0, assistidos: { negocios: 0, receita: 0 } } } } }, []);
  assert.equal(tres.campanhas[0].taxa_fechamento, 1);
  // CRM configurado mas nenhum negócio recebido: receita, contagens e indicadores indisponíveis (null), não zero
  const camA = [{ id: 1, nome: 'A', canal: 'social', utm_campaign: 'a', proxy: null, inicio: '2026-01-01', fim: null }];
  const nunca = montar(camA, { ...periodoReceita, negocios: { ...periodoReceita.negocios, recebido_em: null, campanhas: {} } }, [{ campanha: 1, valor: 10000, rateado: false }]);
  assert.deepEqual([nunca.campanhas[0].receita, nunca.campanhas[0].retorno, nunca.campanhas[0].taxa_fechamento, nunca.total.receita, nunca.total.retorno], [null, null, null, null, null]);
  assert.deepEqual([nunca.campanhas[0].fechamentos, nunca.campanhas[0].perdidos, nunca.campanhas[0].abertos, nunca.campanhas[0].assistidos, nunca.total.fechamentos], [null, null, null, null, null]);
  // atribuição nunca salva: o banco manda configurado null; a API devolve false (o painel pede para configurar)
  assert.equal(montar(camA, { ...periodoReceita, negocios: { ...periodoReceita.negocios, configurado: null, recebido_em: null } }, []).negocios.configurado, false);
  // o bloco bruto também: nada de cobertura, declarados ou sem origem com zeros
  assert.deepEqual([nunca.negocios.cobertura, nunca.negocios.sem_origem, nunca.negocios.declarados, nunca.negocios.campanhas, nunca.negocios.maturacao], [null, null, null, null, null]);
  // valor que só passa do limite depois de arredondar a centavos
  assert.match(R.lerNegocio({ id: 'x1', estagio: 'fechado', data: '2026-12-01', receita: 999999999999.996, codigos: [] }, atribuicao).erro ?? '', /receita/);
  // recebeu um negócio, mas ninguém declarou o período completo: receita observada, sem custo, retorno nem taxa
  const parcial = montar(camA, { ...periodoReceita, negocios: { ...periodoReceita.negocios, completo: false } }, [{ campanha: 1, valor: 100, rateado: false }]);
  assert.deepEqual([parcial.campanhas[0].fechamentos, parcial.campanhas[0].receita, parcial.campanhas[0].custo_por_ganho, parcial.campanhas[0].retorno, parcial.campanhas[0].taxa_fechamento,
    parcial.total.receita, parcial.total.retorno, parcial.total.custo_por_ganho], [2, 300, null, null, null, 300, null, null]);
  // calendário: receita do período de verba de meses antes; custo e retorno não aparecem, taxa sim
  const calendario = montar(camA, { ...periodoReceita, visao: 'calendario' }, [{ campanha: 1, valor: 100, rateado: false }]);
  assert.equal(calendario.visao, 'calendario');
  assert.deepEqual([calendario.campanhas[0].receita, calendario.campanhas[0].custo_por_ganho, calendario.campanhas[0].retorno, calendario.campanhas[0].taxa_fechamento,
    calendario.total.retorno, calendario.total.custo_por_ganho], [300, null, null, 2 / 3, null, null]);
}
// outras línguas: CRM em inglês ou espanhol, estágio won/lost, motivo e canal sem diferença de maiúscula
{
  const sessao = 'k3j9x0a1bqmif8zq2c', codigo = `${sessao}-${R.digito(sessao)}`;
  const en = R.lerNegocio({ id: 'D-1', stage: 'Closed Won', close_date: '2026-12-01', amount: 99.9, reference_value: 500,
    codes: [{ code: codigo, date: '2026-11-01' }] }, atribuicao);
  assert.deepEqual([en.negocio.estagio, en.negocio.data, en.negocio.receita, en.negocio.referencia, en.negocio.codigos],
    ['fechado', '2026-12-01', 99.9, 500, [{ codigo: sessao, data: '2026-11-01' }]]);
  const lost = R.lerNegocio({ id: 'D-2', stage: 'lost', date: '2026-12-01', loss_reason: 'PREÇO', codes: [], declared_source: { channel: 'Referral' } }, atribuicao);
  assert.deepEqual([lost.negocio.estagio, lost.negocio.motivo_perda, lost.negocio.declarada_canal], ['perdido', 'preço', 'indicacao']);
  const es = R.lerNegocio({ id: 'D-3', etapa: 'Ganado', fecha: '2026-12-02', ingreso: 10, codigos: [], origen_declarado: { campana: 7 } }, atribuicao);
  assert.deepEqual([es.negocio.estagio, es.negocio.receita, es.negocio.declarada_campanha], ['fechado', 10, 7]);
  assert.equal(R.lerNegocio({ id: 'D-4', stage: 'LEAD', codes: [] }, atribuicao).negocio.estagio, 'lead', 'estágio configurado sem diferença de maiúscula');
  assert.match(R.lerNegocio({ id: 'D-5', estagio: 'fechado', stage: 'lost', data: '2026-12-01', receita: 1, codigos: [] }, atribuicao).erro, /estagio: valores diferentes/, 'conflito entre línguas é recusado');
  assert.match(R.lerNegocio({ id: 'D-6', stage: 'negotiation', codes: [] }, atribuicao).erro, /estagio/);
  // "closed" e "cerrado" sozinhos são ambíguos (há CRM em que querem dizer perdido): não viram fechado
  assert.match(R.lerNegocio({ id: 'D-7', stage: 'closed', date: '2026-12-01', amount: 1, codes: [] }, atribuicao).erro, /estagio/);
  assert.match(R.lerNegocio({ id: 'D-8', etapa: 'Cerrado', fecha: '2026-12-01', ingreso: 1, codigos: [] }, atribuicao).erro, /estagio/);
  // configuração com estágios em inglês: won/lost viram fechado/perdido; moeda opcional, ISO 4217 que existe
  const cfgEn = R.validarAtribuicao({ ...atribuicao, estagios: ['new', 'proposal', 'Won', 'Lost'], receita: { ...atribuicao.receita, moeda: 'USD' } });
  assert.deepEqual([cfgEn.atribuicao.estagios, cfgEn.atribuicao.receita.moeda], [['new', 'proposal', 'fechado', 'perdido'], 'USD']);
  assert.match(R.validarAtribuicao({ ...atribuicao, receita: { ...atribuicao.receita, moeda: 'usd' } }).erro, /moeda/);
  assert.match(R.validarAtribuicao({ ...atribuicao, receita: { ...atribuicao.receita, moeda: 'XYZ' } }).erro, /moeda/, 'três letras que não são moeda');
  // o banco guarda 2 casas: moeda sem centavos ou com 3 seria arredondada
  assert.match(R.validarAtribuicao({ ...atribuicao, receita: { ...atribuicao.receita, moeda: 'JPY' } }).erro, /2 casas/);
  assert.match(R.validarAtribuicao({ ...atribuicao, receita: { ...atribuicao.receita, moeda: 'KWD' } }).erro, /2 casas/);
  assert.equal(R.validarAtribuicao({ ...atribuicao, receita: { ...atribuicao.receita, moeda: 'EUR' } }).atribuicao.receita.moeda, 'EUR');
  assert.equal('moeda' in R.validarAtribuicao(atribuicao).atribuicao.receita, false, 'sem moeda continua sem moeda (o painel usa BRL)');
}
// sem campanha cadastrada: origem sem negócio tem zero (não o total), e "outras" leva o que sobra
{
  const z = { perdidos: 0, abertos: 0, assistidos: { negocios: 0, receita: 0 } };
  const r = montar([], { cobertura: { estado: 'completa', desde: '2026-01-01', metas: true }, campanhas: [], contatos_configurados: true,
    sem_campanha: [{ fonte: 'instagram', meio: 'social', campanha: null, visitas: 10, contatos: 2 }, { fonte: 'google', meio: 'busca', campanha: null, visitas: 5, contatos: 1 },
      { fonte: 'outras', meio: null, campanha: null, visitas: 3, contatos: 1, origens: 4 }],
    negocios: { configurado: true, recebido_em: '2026-12-01T00:00:00Z', completo: true, cobertura: { fechados: 5, medidos: 5, declarados: 0, sem_origem: 0 }, campanhas: {},
      sem_campanha: { fechamentos: 5, receita: 900, ...z }, sem_campanha_origens: [{ fonte: 'instagram', meio: 'social', campanha: null, fechamentos: 3, receita: 600, ...z }],
      declarados: [], sem_origem: { fechamentos: 0, receita: 0 }, codigo_sem_origem: { fechamentos: 0, receita: 0 }, maturacao: { janela_dias: null, em_maturacao: false, abertos: 0 } } }, []);
  assert.deepEqual(r.sem_campanha.map((x) => [x.fechamentos, x.receita]), [[3, 600], [0, 0], [2, 300]]);
  // calendário: origem com receita e sem visita no período vira linha (0 visitas), e os totais conservam tudo
  const cal = montar([], { cobertura: { estado: 'completa', desde: '2026-01-01', metas: true }, campanhas: [], contatos_configurados: true, visao: 'calendario',
    sem_campanha: [{ fonte: 'google', meio: 'busca', campanha: null, visitas: 5, contatos: 1 }],
    negocios: { configurado: true, recebido_em: '2026-12-01T00:00:00Z', completo: true, cobertura: { fechados: 1, medidos: 1, declarados: 0, sem_origem: 0 }, campanhas: {},
      sem_campanha: { fechamentos: 1, receita: 50000, ...z }, sem_campanha_origens: [{ fonte: 'a|b', meio: null, campanha: 'c', fechamentos: 1, receita: 50000, ...z }],
      declarados: [], sem_origem: { fechamentos: 0, receita: 0 }, codigo_sem_origem: { fechamentos: 0, receita: 0 }, maturacao: { janela_dias: null, em_maturacao: null, abertos: 0 } } }, []);
  assert.deepEqual(cal.sem_campanha.map((x) => [x.fonte, x.campanha, x.visitas, x.receita]), [['google', null, 5, 0], ['a|b', 'c', 0, 50000]], 'fonte com | não colide');
}
const o = (d, ua = 'Mozilla/5.0 Chrome/131') => { const x = R.origemDaVisita(d, ua); return `${x.fonte}/${x.meio}/${x.campanha}`; };
const IG = 'Mozilla/5.0 (iPhone) Mobile/15E148 Instagram 350.0.0.0';
const FB = 'Mozilla/5.0 (Linux; Android 14) [FBAN/EMA;FBLC/pt_BR;FBAV/400.0]';
// código da visita com dígito verificador: confere, pega a troca de 1 caractere e quase toda inversão de vizinhos
{
  const c = 'k3j9x0a1bqmif8zq2c', v = `${c}-${R.digito(c)}`;
  assert.equal(R.lerVisita(v), c);
  assert.equal(R.lerVisita(` ${v.toUpperCase()} `), c, 'maiúscula e espaço de quem cola no CRM');
  assert.equal(R.lerVisita(c), c, 'código antigo, sem dígito, continua aceito');
  assert.equal(R.lerVisita('curto-1'), '', 'formato inválido');
  assert.equal(R.lerVisita(42), '');
  let trocas = 0, inversoes = 0, pegas = 0, pegasInv = 0;
  for (let i = 0; i < c.length; i++) {
    for (const x of '0123456789abcdefghijklmnopqrstuvwxyz') {
      if (x === c[i]) continue;
      trocas++; if (R.lerVisita(`${c.slice(0, i)}${x}${c.slice(i + 1)}-${R.digito(c)}`) === null) pegas++;
    }
    if (i + 1 < c.length && c[i] !== c[i + 1]) {
      inversoes++; if (R.lerVisita(`${c.slice(0, i)}${c[i + 1]}${c[i]}${c.slice(i + 2)}-${R.digito(c)}`) === null) pegasInv++;
    }
  }
  assert.equal(pegas, trocas, 'toda troca de 1 caractere é pega');
  assert.equal(pegasInv, inversoes, 'inversão de vizinhos é pega (neste código, que não tem "0z" nem "z0" lado a lado)');
  // limite conhecido do Luhn mod 36: inverter "0z" ↔ "z0" não muda a soma (README não promete esse caso)
  assert.equal(R.digito('ab0zcd'), R.digito('abz0cd'));
}
assert.ok(R.validarAtribuicao({ ...atribuicao, conversoes: ['pedido 11999998888'] }).erro.includes('mascara'), 'meta que a coleta mascararia é recusada');
assert.ok(R.validarAtribuicao({ ...atribuicao, conversoes: [' lead'] }).erro, 'meta com espaço na ponta nunca casaria');
assert.ok(R.validarAtribuicao({ ...atribuicao, receita: { ...atribuicao.receita, tipo: ['bruta'] } }).erro, 'tipo da receita só como texto');
assert.deepEqual(R.limpar(R.TIPOS.view, { entrada: 1 }), { entrada: 1 }, 'a marca de entrada da visita passa pela coleta');
// período local (fim exclusivo) e montagem pura da tabela por safra.
{
  const p = R.datasPeriodoCampanhas('2026-11-01T03:00:00.000Z', '2026-11-02T03:00:00.000Z', null);
  assert.deepEqual(p, { desde: '2026-11-01', ate: '2026-11-01' }, 'meia-noite local e ate exclusivo');
  assert.deepEqual(R.datasPeriodoCampanhas('2026-11-01T03:00:00Z', '2026-11-02T02:59:59.999Z', null), p, 'virada UTC ainda pertence ao dia local anterior');
  assert.throws(() => R.datasPeriodoCampanhas('2026-11-02', '2026-11-02', null), /periodo invalido/);
  assert.throws(() => R.datasPeriodoCampanhas(null, null, '401'), /periodo invalido/);
  // auditoria R09: hoje sem gasto importado não entra no retorno; visitas, receita e gasto param ontem (dia de São Paulo)
  const agora = new Date('2026-12-21T02:00:00Z');   // 20/12, 23h em São Paulo
  assert.deepEqual(R.cortarHoje(R.datasPeriodoCampanhas(null, null, '32', agora), agora), { desde: '2026-11-19', ate: '2026-12-19', pedido_ate: '2026-12-20' });
  assert.deepEqual(R.cortarHoje({ desde: '2026-12-01', ate: '2026-12-19' }, agora), { desde: '2026-12-01', ate: '2026-12-19' }, 'até ontem: igual');
  assert.deepEqual(R.cortarHoje({ desde: '2026-12-20', ate: '2026-12-20' }, agora), { desde: '2026-12-20', ate: '2026-12-20' }, 'só hoje: fica');
  const cobertura = { estado: 'completa', desde: '2026-01-01', metas: true };
  const cams = [
    { id: 1, nome: 'Sem custo', canal: 'social', utm_campaign: null, proxy: null, inicio: '2026-01-01', fim: null },
    { id: 2, nome: 'Custosa', canal: 'offline', utm_campaign: 'rua', proxy: 'QR', inicio: '2026-01-01', fim: '2026-01-31' },
    { id: 3, nome: 'Zero contato', canal: 'busca', utm_campaign: 'busca', proxy: null, inicio: '2026-01-01', fim: null },
  ];
  const periodo = { cobertura, contatos_configurados: true, campanhas: [
    { campanha: 1, visitas: 4, contatos: 3, contatos_pos_campanha: 1 },
    { campanha: 2, visitas: 10, contatos: 3, contatos_pos_campanha: 2 },
    { campanha: 3, visitas: 2, contatos: 0, contatos_pos_campanha: 0 },
  ] };
  const linhas = montar(cams, periodo, [{ campanha: 2, valor: 10, rateado: true }]);
  assert.deepEqual(linhas.campanhas.map((x) => x.nome), ['Custosa', 'Sem custo', 'Zero contato'], 'ordem por investimento e nome');
  assert.equal(linhas.campanhas[0].custo_por_contato, 3.33, 'custo arredondado');
  assert.deepEqual([linhas.campanhas[0].investimento, linhas.campanhas[0].rateado], [10, true]);
  assert.deepEqual([linhas.campanhas[1].investimento, linhas.campanhas[1].rateado, linhas.campanhas[1].custo_por_contato], [null, false, null],
    'investimento não lançado é null (não R$ 0) e não tem custo por contato');
  assert.equal(linhas.campanhas[2].custo_por_contato, null, 'nunca divide por zero');
  assert.deepEqual({ ...linhas.total, cobertura_investimento: undefined, campanhas_em_conflito: undefined }, { cobertura_investimento: undefined, campanhas_em_conflito: undefined, visitas: 16, contatos: 6, contatos_pos_campanha: 3, investimento: 10, campanhas_sem_investimento: 2, custo_por_contato: null },
    'total não divide R$ 10 pelos contatos de campanhas sem investimento lançado');
  // lançar R$ 0 é zero declarado: custo por contato R$ 0,00
  const zero = montar(cams, periodo, [{ campanha: 1, valor: 0, rateado: false }, { campanha: 2, valor: 10, rateado: true }, { campanha: 3, valor: 5, rateado: false }]);
  assert.equal(zero.campanhas.find((x) => x.id === 1).custo_por_contato, 0, 'R$ 0 lançado = custo zero declarado');
  assert.equal(zero.total.custo_por_contato, 2.5, 'com todas lançadas, o total divide (15 / 6)');
  // cobertura parcial: contatos são só os observados, custo por contato some (o investimento fica)
  const parcial = montar(cams, { ...periodo, cobertura: { ...cobertura, estado: 'parcial' } }, [{ campanha: 2, valor: 3000, rateado: false }]);
  const p2 = parcial.campanhas.find((x) => x.id === 2);
  assert.deepEqual([p2.investimento, p2.contatos, p2.custo_por_contato], [3000, 3, null], 'parcial: sem custo por contato');
  // coleta de metas desligada e nenhuma campanha: total de contatos null, não zero
  const semNada = montar([], { cobertura: { ...cobertura, metas: false }, campanhas: [], sem_campanha: [], contatos_configurados: true }, []);
  assert.equal(semNada.total.contatos, null, 'metas desligadas: contatos desconhecidos');
  // "outras" (depois das 50 maiores) passa com quantas origens soma; subtotal sem campanha conserva tudo
  const comOutras = montar(cams, { ...periodo, sem_campanha: [{ fonte: 'instagram', meio: 'social', campanha: null, visitas: 9, contatos: 2 },
    { fonte: 'outras', meio: null, campanha: null, visitas: 4, contatos: 1, origens: 7 }] }, []);
  assert.equal(comOutras.sem_campanha[1].origens, 7);
  const venda = (fechamentos, receita) => ({ fechamentos, receita, perdidos: 0, abertos: 0, assistidos: { negocios: 0, receita: 0 } });
  const visoes = ['safra', 'calendario'];
  const resultados = visoes.map((visao) => montar(cams, { ...periodo, visao, sem_campanha: [
      { fonte: 'ficticia', meio: 'social', campanha: null, visitas: 9, contatos: 2 },
      { fonte: 'outras', meio: null, campanha: null, visitas: 4, contatos: 1, origens: 7 },
    ], negocios: { configurado: true, recebido_em: '2026-12-01T00:00Z', completo: true,
      campanhas: { 1: venda(1, 12.34) }, sem_campanha: venda(5, 56.78),
      sem_campanha_origens: [{ fonte: 'ficticia', meio: 'social', campanha: null, ...venda(2, 23.45) }],
      declarados: [{ campanha: null, canal: 'social', fechamentos: 1, receita: 8.90 }],
      sem_origem: venda(1, 90.12), codigo_sem_origem: venda(1, 34.56) } }, []));
  assert.deepEqual(resultados.map(({ total_sem_campanha: t }) => [t.fechamentos, Math.round(t.receita * 100)]), [[5, 5678], [5, 5678]]);
  for (const [i, r] of resultados.entries()) {
    const visao = visoes[i];
    assert.equal(r.sem_campanha.reduce((s, x) => s + x.fechamentos, 0), 5);
    assert.equal(r.sem_campanha.reduce((s, x) => s + Math.round(x.receita * 100), 0), 5678);
    assert.deepEqual(r.reconciliacao_receita, visao === 'safra'
      ? { base: 'safra_com_origem_medida', campanhas: 12.34, sem_campanha: 56.78, total: 69.12 }
      : { base: 'fechados_no_periodo', campanhas: 12.34, sem_campanha: 56.78, declarada: 8.90, codigo_sem_origem: 34.56, sem_origem: 90.12, total: 202.70 });
  }
  assert.deepEqual(comOutras.total_sem_campanha, { visitas: 13, contatos: 3 }, 'subtotal sem campanha');
  assert.deepEqual(R.datasPeriodoCampanhas(null, null, '1', new Date('2026-12-10T03:00:00.000Z')), { desde: '2026-12-10', ate: '2026-12-10' }, 'à 0h00 em ponto, "1 dia" é hoje');
  assert.deepEqual(R.datasPeriodoCampanhas('2026-11-01', '2026-12-01', null), { desde: '2026-11-01', ate: '2026-11-30' }, 'datas puras = dias de São Paulo (ate exclusivo)');
  assert.deepEqual(linhas.sem_campanha, [], 'sem origem fora de campanha');
  const org = [{ fonte: 'instagram', meio: 'social', campanha: null, visitas: 7, contatos: 2 }, { fonte: 'google', meio: 'busca', campanha: 'x', visitas: 3, contatos: 0 }];
  assert.deepEqual(montar(cams, { ...periodo, sem_campanha: org }, []).sem_campanha, org, 'orgânico e utm não cadastrada passam');
  assert.equal(montar(cams, { ...periodo, sem_campanha: org, contatos_configurados: false }, []).sem_campanha[0].contatos, null);
  // dias: n dias de calendário terminando hoje (no fuso de São Paulo)
  assert.deepEqual(R.datasPeriodoCampanhas(null, null, '30', new Date('2026-12-10T15:00:00Z')), { desde: '2026-11-11', ate: '2026-12-10' }, '30 dias = 30 datas');
  assert.deepEqual(R.datasPeriodoCampanhas(null, null, '1', new Date('2026-12-10T02:30:00Z')), { desde: '2026-12-09', ate: '2026-12-09' }, '23h30 em São Paulo ainda é o dia anterior');
  const semConversoes = montar(cams, { ...periodo, contatos_configurados: false }, []);
  assert.equal(semConversoes.contatos_configurados, false);
  assert.equal(semConversoes.campanhas[0].contatos, null);
  assert.equal(semConversoes.total.contatos, null);
  const desligada = montar(cams, { cobertura: { estado: 'desligada', desde: null, metas: null }, campanhas: null, contatos_configurados: false }, []);
  assert.equal(desligada.campanhas[0].visitas, null);
  assert.equal(desligada.total.visitas, null, 'total sem cobertura não vira zero');
  assert.equal(desligada.sem_campanha, null, 'desligada: nem o orgânico');
  assert.equal(desligada.total_sem_campanha, null);
  const comNulo = montar(cams, { ...periodo, campanhas: periodo.campanhas.map((x) => x.campanha === 1 ? { ...x, visitas: null } : x) }, []);
  assert.equal(comNulo.total.visitas, null, 'total propaga métricas nulas');
}
assert.equal(o({}, IG), 'instagram/social/', 'navegador do Instagram sem site anterior');
assert.equal(o({}, FB), 'facebook/social/');
assert.equal(o({ ref: '' }), 'direto/direto/');
assert.equal(o({ ref: 'direto' }), 'direto/direto/', 'valor antigo da v1');
assert.equal(o({ ref: 'l.instagram.com' }), 'instagram/social/');
assert.equal(o({ ref: 'www.google.com.br' }), 'google/busca/');
assert.equal(o({ ref: 'mail.google.com' }), 'gmail/email/');
assert.equal(o({ ref: 'gemini.google.com' }), 'gemini/ia/');
assert.equal(o({ ref: 'com.google.android.gm' }), 'gmail/email/');
assert.equal(o({ ref: 'chatgpt.com' }), 'chatgpt/ia/');
assert.equal(o({ ref: 'lm.facebook.com' }), 'facebook/social/');
assert.equal(o({ ref: 't.co' }), 'twitter/social/');
assert.equal(o({ ref: 'blog.exemplo.com.br' }), 'blog.exemplo.com.br/indicacao/');
assert.equal(o({ clid: 'gclid', ref: 'www.google.com' }), 'google/pago/', 'clique pago vence o site anterior');
assert.equal(o({ clid: 'fbclid' }, IG), 'instagram/social/', 'fbclid dentro do Instagram');
assert.equal(o({ clid: 'fbclid' }), 'facebook/social/');
assert.equal(o({ utm: { source: 'IG', campaign: 'Black Friday' } }), 'instagram/social/black friday', 'apelido + campanha');
assert.equal(o({ utm: { source: 'newsletter', medium: 'email' } }), 'newsletter/email/');
assert.equal(o({ utm: { source: 'google', medium: 'cpc' } }, IG), 'google/pago/', 'utm vence tudo');
assert.equal(o({ utm: { source: 'parceiro-x' } }), 'parceiro-x/outro/');
// robôs
for (const ua of ['', 'Googlebot/2.1', 'facebookexternalhit/1.1', 'WhatsApp/2.23.20.0', 'curl/8.4', 'Mozilla/5.0 HeadlessChrome/120', 'python-requests/2.31', 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)', 'Mozilla/5.0 (compatible; AhrefsBot/7.0)', 'TelegramBot (like TwitterBot)', 'Slackbot-LinkExpanding 1.0', 'Mozilla/5.0 Chrome-Lighthouse'])
  assert.equal(R.eRobo(ua), true, ua);
for (const ua of [IG, FB, 'Mozilla/5.0 (Windows NT 10.0) Chrome/131 Safari/537.36', 'Mozilla/5.0 (iPhone) CriOS/131 Mobile Safari', 'Mozilla/5.0 (Linux; Android 10; Cubot) Chrome/120'])
  assert.equal(R.eRobo(ua), false, ua);
// limpeza
const d = R.limpar(R.TIPOS.goal, { nome: 'compra', props: { valor: 10, ok: true, obj: { a: 1 }, longo: 'x'.repeat(300) }, extra: 1 });
assert.deepEqual(Object.keys(d.props), ['valor', 'ok', 'longo']); assert.equal(d.props.longo.length, 100); assert.equal(d.extra, undefined);
assert.equal(Object.keys(R.limpar(R.TIPOS.evento, { nome: 'x', props: Object.fromEntries([...Array(30)].map((_, i) => ['k' + i, i])) }).props).length, 10);
assert.equal(o({ utm: { source: '__proto__' } }), '__proto__/outro/', 'nada de protótipo');
assert.equal(o({ utm: { source: 'constructor', medium: 'constructor' } }), 'constructor/constructor/');
assert.equal(o({ clid: 'constructor' }), 'direto/direto/');
assert.equal(R.de(R.TIPOS, 'constructor'), undefined); assert.equal(R.de(R.TIPOS, 'goal') !== undefined, true);
assert.equal(o({ ref: 'google.exemplo.com' }), 'google.exemplo.com/indicacao/', 'subdomínio alheio');
assert.equal(o({ ref: 'www.google.de' }), 'google/busca/');
assert.equal(R.texto('falhou para fulano@exemplo.com ao salvar'), 'falhou para [email] ao salvar');
assert.equal(R.texto('/cliente/123.456.789-00/pedido'), '/cliente/[numero]/pedido');
assert.equal(R.texto('ligue (11) 98765-4321'), 'ligue ([numero]');
assert.equal(R.texto('app.js:1234'), 'app.js:1234', 'número curto continua');
assert.equal(R.texto('Comprar agora'), 'Comprar agora');
assert.equal(R.texto('/pedido/3f2b8c1e-9a7d-4e21-b0c4-5d6e7f8a9b0c/ver'), '/pedido/[id]/ver');
assert.equal(R.texto('/redefinir-senha/8f3a9c2b7e1d4f6a0b5c9d8e7f6a5b4c'), '/redefinir-senha/[token]');
assert.equal(R.texto('/x/eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'), '/x/[token]');
assert.equal(R.texto('/blog/como-escolher-um-sistema-para-pequenas-empresas'), '/blog/como-escolher-um-sistema-para-pequenas-empresas', 'texto longo sem dígito continua');
assert.equal(R.texto('Cannot read properties of undefined'), 'Cannot read properties of undefined');

// configurações
assert.deepEqual(R.lerConfig(null), R.CONFIG_PADRAO);
assert.deepEqual(R.lerConfig({ cliques: false, identificar: 'id', extra: 1, tempo: 'nao' }), { ...R.CONFIG_PADRAO, cliques: false, identificar: 'id' });
assert.equal(R.lerConfig({ identificar: 'espiao' }).identificar, 'off');
const C = (o) => R.lerConfig(o);
assert.equal(R.permitidoPelaConfig(C({ cliques: false }), 'clique', {}), null);
assert.equal(R.permitidoPelaConfig(C({ cliques: false }), 'inventario', {}), null);
assert.equal(R.permitidoPelaConfig(C({ cliques: false }), 'campo', {}), null);
// campo de formulário: só nome, ação e tipo do erro; um "value" mandado por engano é descartado
assert.deepEqual(R.limpar(R.TIPOS.campo, { campo: 'email', form: 'agenda', acao: 'erro', erro: 'typeMismatch', value: 'fulano@x.com' }),
  { campo: 'email', form: 'agenda', acao: 'erro', erro: 'typeMismatch' });
assert.equal(R.limpar(R.TIPOS.campo, { campo: 'fulano@exemplo.com' }).campo, '[email]');
assert.deepEqual(R.limpar(R.TIPOS.clique, { alvo: 'WhatsApp', tag: 'a', destino: 'wa.me' }).destino, 'wa.me');
assert.equal(R.limpar(R.TIPOS.view, { rede: '4g' }).rede, '4g');
assert.equal(R.permitidoPelaConfig(C({ erros: false }), 'erro', {}), null);
for (const t of ['goal', 'etapa', 'evento']) assert.equal(R.permitidoPelaConfig(C({ metas: false }), t, {}), null);
assert.deepEqual(R.permitidoPelaConfig(C({ velocidade: false }), 'tempo', { ativo_s: 5, lcp: 1, inp: 2 }), { ativo_s: 5 });
assert.deepEqual(R.permitidoPelaConfig(C({ tempo: false }), 'tempo', { ativo_s: 5, secoes: {}, lcp: 1 }), { lcp: 1 });
assert.equal(R.permitidoPelaConfig(C({ tempo: false, velocidade: false }), 'tempo', { ativo_s: 5 }), null);
assert.deepEqual(R.permitidoPelaConfig(C({}), 'view', { a: 1 }), { a: 1 });
// privacidade máxima: sem fuso e sem rede, só a língua; nunca reconhece quem volta, mesmo se pedirem
const vista = { disp: 'celular', fuso: 'America/Sao_Paulo', rede: '4g', idioma: 'pt-BR' };
assert.deepEqual(R.permitidoPelaConfig(C({ estrito: true }), 'view', vista), { disp: 'celular', idioma: 'pt' });
assert.deepEqual(R.permitidoPelaConfig(C({}), 'view', vista), vista, 'sem o modo estrito, nada muda');
assert.equal(C({ estrito: true, identificar: 'id' }).identificar, 'off');
assert.equal(C({ estrito: 'sim' }).estrito, false);
for (const o of ['https://site.com.br', 'http://localhost:*', 'http://127.0.0.1:5500', 'https://www.a-b.com']) assert.ok(R.ORIGEM_VALIDA.test(o), o);
for (const o of ['site.com', 'https://site.com/pagina', 'javascript:alert(1)', 'https://site.com:99999x', 'https://*.site.com']) assert.ok(!R.ORIGEM_VALIDA.test(o), o);
// alertas: mensagem para Slack/Discord/n8n, link para a aba certa, e o texto vindo do visitante sem menção nem link disfarçado
assert.ok(R.urlValida('https://hooks.slack.com/services/x') && R.urlValida('http://n8n:5678/webhook/y'));
assert.ok(!R.urlValida('ftp://x') && !R.urlValida('hooks.slack.com') && !R.urlValida('https://x/' + 'a'.repeat(500)));
// SSRF: a própria máquina e os metadados da nuvem, em qualquer grafia que o URL normaliza
for (const u of ['http://localhost:5678/x', 'http://LOCALHOST./x', 'http://a.localhost/x', 'http://127.0.0.1/x', 'http://2130706433/x',
  'http://0x7f.1/x', 'http://0.0.0.0/x', 'http://169.254.169.254/latest/meta-data', 'http://metadata.google.internal/x',
  'http://[::1]/x', 'http://[::ffff:127.0.0.1]/x', 'http://[fe80::1]/x', 'http://[fd00:ec2::254]/x']) assert.ok(!R.urlValida(u), u);
assert.ok(R.urlValida('http://192.168.0.10:5678/webhook/y') && R.urlValida('https://127.0.0.1.exemplo.com/x'));
// SEG-02: no envio, o IP resolvido decide. Proibido sempre; rede interna só com WEBHOOK_REDE_INTERNA=1
for (const ip of ['127.0.0.1', '127.0.1.1', '0.0.0.0', '169.254.169.254', '224.0.0.1', '255.255.255.255', '::1', '::', '[::1]', 'fe80::1',
  'fd00:ec2::254', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', 'ff02::1', 'nao-e-ip']) assert.equal(R.tipoIp(ip), 'proibido', ip);
for (const ip of ['10.0.0.5', '172.16.0.1', '172.31.255.255', '192.168.1.10', '100.64.0.1', 'fd12::1', 'fc00::1', '::ffff:10.0.0.1']) assert.equal(R.tipoIp(ip), 'interno', ip);
for (const ip of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '::ffff:8.8.8.8']) assert.equal(R.tipoIp(ip), 'publico', ip);
{
  const dns = (tabela) => async (h) => { if (!(h in tabela)) throw new Error('falhou'); return tabela[h]; };
  const tabela = { 'hooks.slack.com': ['54.1.2.3'], 'rebind.exemplo.com': ['54.1.2.3', '127.0.0.1'], 'n8n': ['172.18.0.4'], 'vazio.exemplo.com': [] };
  assert.equal(await R.destinoWebhook('https://hooks.slack.com/x', false, dns(tabela)), null, 'público passa');
  assert.match(await R.destinoWebhook('https://rebind.exemplo.com/x', true, dns(tabela)), /não permitido/, 'qualquer IP proibido barra, mesmo com rede interna');
  assert.match(await R.destinoWebhook('http://n8n:5678/webhook/y', false, dns(tabela)), /WEBHOOK_REDE_INTERNA/, 'rede interna desligada');
  assert.equal(await R.destinoWebhook('http://n8n:5678/webhook/y', true, dns(tabela)), null, 'n8n no mesmo Docker com a opção');
  assert.match(await R.destinoWebhook('http://192.168.0.10:5678/x', false, dns(tabela)), /WEBHOOK_REDE_INTERNA/, 'IP escrito também');
  assert.match(await R.destinoWebhook('https://nao-existe.exemplo.com/x', true, dns(tabela)), /não resolveu/);
  assert.match(await R.destinoWebhook('https://vazio.exemplo.com/x', true, dns(tabela)), /não resolveu/);
  assert.match(await R.destinoWebhook('http://localhost/x', true, dns(tabela)), /inválido/, 'o endereço escrito continua valendo');
  assert.equal(await R.destinoWebhook('https://hooks.slack.com/x', false, null), null, 'runtime sem DNS: fica a checagem do endereço');
  await assert.rejects(R.enviarAlertas('https://rebind.exemplo.com/x', {}, dns(tabela)), /não permitido/, 'enviarAlertas não chega a conectar');
  for (const m of ['destino do webhook não resolveu', 'destino do webhook na rede interna: ligue WEBHOOK_REDE_INTERNA=1 no servidor para permitir'])
    assert.notEqual(R.erroEmIngles(m), m, 'mensagem em inglês: ' + m);
}
const m = R.mensagemAlertas('loja', [
  { regra: 'conversao', chave: 'site', dias: 7, de: 4.2, para: 2.1, n: 312, n_anterior: 298 },
  { regra: 'lcp', chave: '/precos', caminho: '/precos', dias: 7, de: 2100, para: 3400, n: 80 },
  { regra: 'erro', chave: 'x', caminho: '/c', dias: 7, n: 3, mensagem: '@everyone <!channel> [clique](https://golpe.invalid) `x`', fonte: 'app.js:1' },
], 'https://zgroote.github.io/telemetria/?x=1#essencial');
assert.equal(m.text, m.content, 'Slack lê "text"; Discord lê "content"');
assert.deepEqual(m.allowed_mentions, { parse: [] }, 'Discord: nenhuma menção dispara');
const linhas = m.text.split('\n');
assert.equal(linhas[0], 'Telemetria · loja');
assert.equal(linhas[1], '• Conversão caiu de 4,2% para 2,1% (últimos 7 dias: 312 visitas; 7 dias antes: 298). https://zgroote.github.io/telemetria/?x=1&projeto=loja#conversao');
assert.match(linhas[2], /^• Página lenta: \/precos carrega em 3,4 s \(LCP p75, bom até 2,5 s\); antes, 2,1 s\. 80 medições em 7 dias\. .*#qualidade$/);
assert.doesNotMatch(linhas[3], /[@<>[\]`]/, 'texto do visitante sem menção, link disfarçado ou código');
assert.match(linhas[3], /^• Erro novo de JavaScript em \/c: "everyone !channel clique \(https:\/\/golpe\.invalid\) x" \(app\.js:1\), em 3 visitas\./);
assert.equal(m.alertas[2].mensagem.startsWith('@everyone'), true, 'os números e textos originais seguem em "alertas" (n8n, Make)');
assert.equal(R.mensagemAlertas('loja', [{ regra: 'lcp', chave: '/', caminho: '/', dias: 14, de: null, para: 2600, n: 60 }]).alertas[0].link, null, 'sem painel salvo, sem link');
assert.match(R.mensagemAlertas('loja', [{ regra: 'lcp', chave: '/', caminho: '/', dias: 14, de: null, para: 2600, n: 60 }]).text, /2,6 s \(LCP p75, bom até 2,5 s\)\. 60/, 'sem medição antes: não inventa');

// alertas de campanha: ativa, normal (limpa o silêncio) ou indeterminada (nem avisa nem limpa)
{
  const camp = (id, nome) => ({ id, nome, canal: 'social', utm_campaign: nome, proxy: null, inicio: '2026-01-01', fim: null });
  const lista = [camp(1, 'sem-visita'), camp(2, 'sem-contato'), camp(3, 'pouca-visita'), camp(4, 'ok')];
  const periodo = (estado = 'completa') => ({ cobertura: { estado, desde: '2026-01-01', metas: true }, contatos_configurados: true,
    campanhas: [{ campanha: 1, visitas: 0, contatos: 0, contatos_pos_campanha: 0 }, { campanha: 2, visitas: 60, contatos: 0, contatos_pos_campanha: 0 },
      { campanha: 3, visitas: 10, contatos: 0, contatos_pos_campanha: 0 }, { campanha: 4, visitas: 50, contatos: 5, contatos_pos_campanha: 0 }],
    sem_campanha: [{ fonte: 'direto', meio: null, campanha: null, visitas: 300, contatos: 30 }] });
  const inv = [1, 2, 3, 4].map((campanha) => ({ campanha, valor: 200, rateado: false }));
  const atual = montar(lista, periodo(), inv);
  const chaves = (xs) => xs.map((x) => `${x.regra}:${x.chave}`).sort();
  const r = R.alertasCampanhas(atual, inv, null, 30);
  assert.deepEqual(chaves(r.ativos), ['campanha_sem_contato:2', 'campanha_sem_visita:1']);
  // 3 tem 10 visitas e 0 contatos: (1 − 35/360)^10 ≈ 36% de chance por acaso, não dá para julgar; 4 tem contato: normal
  assert.deepEqual(chaves(r.avaliados), ['campanha_sem_contato:2', 'campanha_sem_contato:4', 'campanha_sem_visita:1', 'campanha_sem_visita:2',
    'campanha_sem_visita:3', 'campanha_sem_visita:4']);
  assert.equal(r.ativos.find((x) => x.chave === '2').esperado, 5.8, 'a taxa de referência exclui a própria campanha: 60 × 35/360');
  // investimento só de agora (nada até 7 dias antes): ainda não dá para dizer que a verba não trouxe visita
  assert.deepEqual(chaves(R.alertasCampanhas(atual, [], null, 30).ativos), ['campanha_sem_contato:2']);
  // metas religadas no meio do período: "sem contato" fica indeterminado (nem avisa nem limpa); "sem visita" segue
  const religadas = { ...periodo(), cobertura: { estado: 'completa', desde: '2026-01-01', metas: true, metas_desde: '2026-01-20', metas_completa: false } };
  const mr = montar(lista, religadas, inv);
  assert.deepEqual([mr.campanhas[1].contatos, mr.campanhas[1].custo_por_contato, mr.total.contatos], [null, null, null], 'contatos desconhecidos, não zero');
  const rr = R.alertasCampanhas(mr, inv, null, 30);
  assert.deepEqual(chaves(rr.ativos), ['campanha_sem_visita:1']);
  assert.ok(!rr.avaliados.some((x) => x.regra === 'campanha_sem_contato'));

  // origem das visitas parcial: nada é julgado (e o silêncio de antes fica)
  assert.deepEqual(R.alertasCampanhas(montar(lista, periodo('parcial'), inv), inv, null, 30), { ativos: [], avaliados: [] });
  // referência pequena (menos de 100 visitas ou 10 contatos no resto do site): não julga sem contato
  const pequeno = montar(lista, { ...periodo(), sem_campanha: [{ fonte: 'direto', meio: null, campanha: null, visitas: 300, contatos: 4 }] }, inv);
  assert.deepEqual(chaves(R.alertasCampanhas(pequeno, inv, null, 30).ativos), ['campanha_sem_visita:1']);
  // retorno: safra madura, retorno calculado e 30+ ganhos
  const neg = (fechamentos, em_maturacao = false, receita = 150) => ({ ...periodo(), campanhas: [{ campanha: 4, visitas: 500, contatos: 60, contatos_pos_campanha: 0 }],
    negocios: { configurado: true, recebido_em: '2026-12-01T00:00:00Z', completo: true, cobertura: { fechados: fechamentos, medidos: fechamentos, declarados: 0, sem_origem: 0 },
      campanhas: { '4': { fechamentos, receita, perdidos: 0, abertos: 0, assistidos: { negocios: 0, receita: 0 } } },
      sem_campanha: { fechamentos: 0, receita: 0, perdidos: 0, abertos: 0, assistidos: { negocios: 0, receita: 0 } }, declarados: [],
      sem_origem: { fechamentos: 0, receita: 0 }, codigo_sem_origem: { fechamentos: 0, receita: 0 }, maturacao: { janela_dias: 20, em_maturacao, abertos: 0 } } });
  const madura = (f, em) => ({ m: montar([camp(4, 'ok')], neg(f, em), [{ campanha: 4, valor: 300, rateado: false }]), desde: '2026-10-03', ate: '2026-11-01' });
  const baixo = R.alertasCampanhas(atual, inv, madura(30), 30, 'BRL').ativos.find((x) => x.regra === 'retorno_baixo');
  assert.deepEqual([baixo.chave, baixo.retorno, baixo.n, baixo.receita, baixo.investimento], ['4', 0.5, 30, 150, 300]);
  assert.equal(R.alertasCampanhas(atual, inv, madura(29), 30).avaliados.some((x) => x.regra === 'retorno_baixo'), false, 'menos de 30 ganhos: pista, não alerta');
  assert.equal(R.alertasCampanhas(atual, inv, madura(30, true), 30).avaliados.some((x) => x.regra === 'retorno_baixo'), false, 'safra em maturação: ainda pode subir');
  // auditoria R02/R03: receita sem origem (ou com código sem origem) que sozinha empataria a campanha com o gasto deixa
  // o retorno baixo indeterminado; menor que a diferença, o alerta continua
  for (const [semOrigem, codigo, julga] of [[150, 0, false], [100, 50, false], [149.99, 0, true]]) {
    const n = neg(30); n.negocios.sem_origem = { fechamentos: 1, receita: semOrigem }; n.negocios.codigo_sem_origem = { fechamentos: 0, receita: codigo };
    const m = { m: montar([camp(4, 'ok')], n, [{ campanha: 4, valor: 300, rateado: false }]), desde: '2026-10-03', ate: '2026-11-01' };
    assert.equal(R.alertasCampanhas(atual, inv, m, 30).avaliados.some((x) => x.regra === 'retorno_baixo'), julga, `sem origem ${semOrigem} + código ${codigo}`);
  }
  // o limite de 1× em centavos, antes de arredondar: só R$ 999 contra R$ 1.000 dispara (0,999 aparece como 1,00)
  for (const [receita, dispara] of [[999, true], [1000, false], [1001, false]]) {
    const m = { m: montar([camp(4, 'ok')], neg(30, false, receita), [{ campanha: 4, valor: 1000, rateado: false }]), desde: '2026-10-03', ate: '2026-11-01' };
    const a = R.alertasCampanhas(atual, inv, m, 30, 'BRL').ativos.find((x) => x.regra === 'retorno_baixo');
    assert.equal(!!a, dispara, `receita ${receita} contra 1000`);
    if (a) assert.match(R.mensagemAlertas('loja', [a], null).text, /0,99 por 1 investido/);
  }
  const textos = R.mensagemAlertas('loja', [...r.ativos, baixo], 'https://painel.exemplo/').text.split('\n');
  assert.match(textos[2], /^• Campanha "sem-visita": R\$\s200,00 investidos e nenhuma visita com ela em 30 dias\. O link está etiquetado \(utm_campaign\)\? https:\/\/painel\.exemplo\/\?projeto=loja#campanhas$/);
  assert.match(textos[1], /^• Campanha "sem-contato": 60 visitas e nenhum contato em 30 dias \(pela taxa do resto do site, o esperado seria 5,8\)\. R\$\s200,00 investidos\./);
  assert.match(textos[3], /^• Campanha "ok": receita atribuída \(R\$\s150,00\) menor que o investimento registrado \(R\$\s300,00\), 0,50 por 1 investido, 30 negócios ganhos, visitas de 03\/10\/2026 a 01\/11\/2026 \(safra madura\)\./);
}

// monitor (examples/monitorar): silêncio só alarma em site que costuma ter visita
{
  const { silenciosos } = await import('./examples/monitorar/monitorar.mjs');
  const agora = [{ id: 'loja', sessoes: 0 }, { id: 'blog', sessoes: 0 }, { id: 'teste', sessoes: 0 }, { id: 'ok', sessoes: 3 }];
  const antes = [{ id: 'loja', nome: 'Loja', sessoes: 40 }, { id: 'blog', sessoes: 20 }, { id: 'teste', sessoes: 99 }, { id: 'ok', sessoes: 50 }];
  assert.deepEqual(silenciosos(agora, antes, 24).map((p) => p.id), ['loja'], '40 por semana ≈ 5,7 por dia: zero é estranho; 20 não');
  assert.deepEqual(silenciosos(agora, antes, 48).map((p) => p.id), ['loja', 'blog'], 'janela maior, mais sites contam');
  // silêncio total: vale para site de pouca visita; servidor anterior (sem "ultimo") e instalação nova não alarmam
  const { silencioTotal } = await import('./examples/monitorar/monitorar.mjs');
  const T0 = Date.parse('2026-12-20T12:00:00Z'), h = (n) => new Date(T0 - n * 36e5).toISOString();
  assert.equal(silencioTotal([{ id: 'a', ultimo: h(30) }, { id: 'b', ultimo: h(26) }, { id: 'teste', ultimo: h(1) }], 24, T0)?.toISOString(), h(26), 'tudo parado há 26 h');
  assert.equal(silencioTotal([{ id: 'a', ultimo: h(30) }, { id: 'b', ultimo: h(2) }], 24, T0), null, 'um site ainda manda');
  assert.equal(silencioTotal([{ id: 'a', ultimo: null }], 24, T0), null, 'instalação que nunca recebeu nada');
  assert.equal(silencioTotal([{ id: 'a', sessoes: 0 }], 24, T0), null, 'servidor anterior');
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, ['examples/monitorar/monitorar.mjs'], { env: { ...process.env, TEL_URL: 'http://127.0.0.1:9', TEL_CHAVE: 'x', TEL_WEBHOOK: '' }, encoding: 'utf8' });
  assert.equal(r.status, 1, 'servidor fora do ar: falha (e o GitHub avisa)');
  assert.match(r.stdout, /::error::o servidor não respondeu/);
}

// utm_campaign cadastrada: toda UTM aceita chega igual pelo caminho real da coleta (limpar → origemDaVisita);
// a que a máscara mudaria (data longa, telefone) é recusada, para a campanha não ficar sem visitas em silêncio
for (const c of ['natal26', 'Black-Friday', ' outdoor_a ', 'promo.v2', 'bf 2026', 'lista-vip']) {
  const u = R.lerUtmCampanha(c);
  assert.ok(u, `aceita: ${c}`);
  const coletada = R.origemDaVisita(R.limpar(R.TIPOS.view, { utm: { source: 'ig', campaign: c } }), 'Mozilla/5.0 Chrome/131').campanha;
  assert.equal(coletada, u, `a coleta grava "${c}" igual à campanha cadastrada`);
}
for (const c of ['natal-2026-12-24', 'promo 11999998888', 'k3j9x0a1bqmif8zq2cxx7y8z9w', '-comeca-com-traco', 'acentuação', '', 42]) {
  assert.equal(R.lerUtmCampanha(c), null, `recusa: ${c}`);
}
// mensagens em inglês: toda mensagem do servidor e das regras tem tradução (o painel em inglês manda x-idioma: en)
{
  const { readFileSync } = await import('node:fs');
  const srv = readFileSync(new URL('./supabase/functions/relatorio/index.ts', import.meta.url), 'utf8');
  const reg = readFileSync(new URL('./supabase/functions/_shared/regras.ts', import.meta.url), 'utf8');
  const msgs = new Set();
  for (const m of srv.matchAll(/(?:erro: |\? |: |MSG_DESLIGADA = |mensagem = )'([^']{6,})'/g)) if (/[a-zà-ú] [a-zà-ú]/i.test(m[1]) && !/select|from|^p_/.test(m[1])) msgs.add(m[1]);
  for (const m of reg.matchAll(/erro: '([^']+ [^']+)'/g)) msgs.add(m[1]);
  for (const m of reg.matchAll(/erro\('([^']+)', '([^']+)'\)/g)) msgs.add(m[1] + ': ' + m[2]);
  const faltam = [...msgs].filter((x) => R.erroEmIngles(x) === x && !/^use (GET|POST)$/.test(x));
  assert.deepEqual(faltam, [], 'sem tradução');
  assert.equal(R.erroEmIngles('codigo: dígito verificador incorreto: abc-1'), 'codigo: incorrect check digit: abc-1');
  assert.equal(R.erroEmIngles('data do codigo: no futuro: 2027-01-01'), 'code date: in the future: 2027-01-01');
  assert.equal(R.erroEmIngles('receita: valores diferentes em receita e amount'), 'receita: different values in receita and amount');
  assert.equal(R.erroEmIngles('mensagem desconhecida'), 'mensagem desconhecida', 'sem tradução, fica como está');
}
// F5: o roteador real chama somente a RPC pedida quando mapa é explícito.
{
  const { registerHooks } = await import('node:module');
  const chamadas = [];
  let atender;
  globalThis.Deno = {
    env: { get: (k) => ({ RELATORIO_CHAVE: 'ficticio-f5', LEITURA_CHAVE: 'ficticio-f5:ficticio-leitura' })[k] },
    serve: (handler) => { atender = handler; },
    banco: { rpc: async (nome, args) => {
      chamadas.push(nome);
      if (nome === 'anuncio_decidir') return f.rpc(nome, args);
      return { data: {}, error: null };
    } },
  };
  const modulo = 'data:text/javascript,export const createClient = () => globalThis.Deno.banco';
  const hooks = registerHooks({
    resolve(especificador, contexto, proximo) {
      return proximo(especificador.startsWith('npm:@supabase/supabase-js@') ? modulo : especificador, contexto);
    },
  });
  const { fixtureF6b } = await import('./fixture-f6b.mjs');
  const f = await fixtureF6b('ficticio-f5');
  try {
    await import('./supabase/functions/relatorio/index.ts');
    for (const [mapa, esperada] of [['0', 'relatorio'], ['1', 'relatorio_mapa']]) {
      chamadas.length = 0;
      const req = new Request(`https://ficticio.invalid/relatorio?projeto=ficticio-f5&mapa=${mapa}`, {
        headers: { 'x-chave': 'ficticio-f5' },
      });
      assert.equal((await atender(req)).status, 200);
      assert.deepEqual(chamadas, [esperada], `F5: RPCs de mapa=${mapa}`);
    }
    const antes = await f.ler();
    const referencia = antes.anuncios_sem_candidata.find((a) => a.nome === f.nome).referencia;
    assert.equal(antes.total.investimento, 113.34);
    const postarDecisao = (chave) => atender(new Request('https://ficticio.invalid/relatorio?projeto=ficticio-f5&atribuicao=1', {
      method: 'POST', headers: { 'x-chave': chave, 'content-type': 'application/json' },
      body: JSON.stringify({ anuncio_decisao: { plataforma: 'meta', referencia,
        acao: 'ignorar', por: '  Operador fictício  ' } }),
    }));
    chamadas.length = 0;
    assert.equal((await postarDecisao('')).status, 401);
    assert.equal((await postarDecisao('ficticio-leitura')).status, 403);
    assert.deepEqual(chamadas, []);
    assert.equal((await f.ler()).total.investimento, 113.34);
    assert.equal((await postarDecisao('ficticio-f5')).status, 200);
    assert.deepEqual(chamadas, ['anuncio_decidir']);
    const depois = (await f.ler()).total;
    assert.deepEqual([depois.investimento, depois.investimento_por_origem.importado,
      depois.cobertura_investimento.valor_pendente_vinculo], [101, 11334, 1]);
    assert.deepEqual(depois.cobertura_investimento.ignorados.map((a) => [a.nome, a.centavos, a.datas, a.por]),
      [[f.nome, 1234, [f.dia], 'Operador fictício']]);
  } finally {
    hooks.deregister();
    delete globalThis.Deno;
    await f.db.close();
  }
  console.log('ok — F5: mapa=0 chama só relatorio, mapa=1 chama só relatorio_mapa');
}

// Anúncios: segredos por projeto, par pelo nome (utm_campaign), soma por dia, correção e lançamento manual
{
  const A = await import(new URL('./supabase/functions/_shared/anuncios.ts', import.meta.url));
  const env = (o) => (k) => o[k];
  const google = { GOOGLE_ADS_DEV_TOKEN: 'd', GOOGLE_ADS_CLIENT_ID: 'c', GOOGLE_ADS_CLIENT_SECRET: 's', GOOGLE_ADS_REFRESH_TOKEN: 'r' };
  assert.deepEqual(A.contasDoProjeto('loja', env({ META_ANUNCIOS: 'outra:act_1:T1, loja:act_22:EAAbc', GOOGLE_ANUNCIOS: 'loja:123-456-7890', ...google })),
    { meta: { conta: 'act_22', token: 'EAAbc' }, google: { cliente: '1234567890' } });
  assert.deepEqual(A.contasDoProjeto('loja', env({ META_ANUNCIOS: 'loja:22:T', GOOGLE_ANUNCIOS: 'loja:1234567890' })), {}, 'conta sem act_ e Google sem credenciais: ignorados');
  assert.deepEqual(A.contasDoProjeto('loj', env({ META_ANUNCIOS: 'loja:act_22:T' })), {}, 'prefixo de outro projeto não vale');
  assert.deepEqual(A.janelaAnuncios('2026-12-12'), { desde: '2026-12-05', ate: '2026-12-11' });
  // recupera o que ficou para trás: desde o 1º dia pendente; na 1ª importação, desde a campanha mais antiga; até 90 dias
  assert.equal(A.janelaAnuncios('2026-12-12', { ja: true, desde: '2026-11-20' }).desde, '2026-11-20');
  assert.equal(A.janelaAnuncios('2026-12-12', { ja: true, desde: '2026-12-09' }).desde, '2026-12-05', 'pendência dentro dos 7 dias');
  assert.equal(A.janelaAnuncios('2026-12-12', { ja: true, desde: null }, '2026-01-01').desde, '2026-12-05', 'já conferiu e nada pendente');
  assert.equal(A.janelaAnuncios('2026-12-12', { ja: false, desde: null }, '2026-11-01').desde, '2026-11-01');
  assert.equal(A.janelaAnuncios('2026-12-12', { ja: false, desde: null }, '2026-01-01').desde, '2026-09-13', 'no máximo 90 dias');

  const g = (nome, dia, valor, id = nome, moeda = 'BRL') => ({ plataforma: 'meta', conta: 'act_1', id, nome, dia, valor, moeda });
  const camps = [{ id: 1, utm_campaign: 'black-friday' }, { id: 2, utm_campaign: 'vitrine qr' }, { id: 3, utm_campaign: null }];
  const meu = A.LANCADO_POR.meta;
  const lanc = [{ id: 50, campanha: 1, inicio: '2026-12-06', fim: '2026-12-06', valor: 40, lancado_por: meu },
    { id: 51, campanha: 1, inicio: '2026-12-07', fim: '2026-12-07', valor: 30, lancado_por: meu },
    { id: 52, campanha: 2, inicio: '2026-12-01', fim: '2026-12-31', valor: 500, lancado_por: 'Ana' }];
  const vinculosAnteriores = ['Black Friday', 'x2'].map((externo) => ({ plataforma: 'meta', conta: 'act_1', externo, campanha: 1 }));
  const plano = A.planoAnuncios('meta', [g('Black Friday', '2026-12-05', 10.5), g('BLACK_FRIDAY', '2026-12-05', 4.25, 'x2'), g('Black Friday', '2026-12-06', 40),
    g('Black Friday', '2026-12-07', 35), g('Vitrine QR', '2026-12-07', 9), g('Remarketing Natal', '2026-12-07', 12), g('Pausada', '2026-12-07', 0)], camps, lanc, 'BRL', vinculosAnteriores);
  assert.deepEqual(plano.lancar, [
    { campanha: 1, dia: '2026-12-05', valor: 14.75, chave: 'meta:1:2026-12-05:14.75:0', substitui: null },
    { campanha: 1, dia: '2026-12-07', valor: 35, chave: 'meta:1:2026-12-07:35.00:51', substitui: 51 }], 'soma por dia; igual não relança; diferente corrige');
  assert.deepEqual(plano.sem_par, ['Remarketing Natal'], 'sem par e com gasto: avisa; gasto zero: ignora');
  assert.deepEqual(plano.manuais, ['2026-12-07'], 'dia com lançamento manual não lança (contaria duas vezes)');
  assert.deepEqual(plano.casadas, [1, 2], 'campanhas do kit que a plataforma devolveu (a sem gasto também conta)');
  assert.match(A.planoAnuncios('meta', [g('Black Friday', '2026-12-05', 1, 'b', 'USD')], camps, [], 'BRL').erro, /USD.*BRL/, 'moeda diferente: não lança');
  // auditoria G03/G05: lançamento automático num dia buscado que a plataforma não informa mais vai a zero; fora da
  // janela, de outra plataforma ou manual, fica
  const sem = A.planoAnuncios('meta', [g('Black Friday', '2026-12-07', 30)], camps, [...lanc,
    { id: 53, campanha: 2, inicio: '2026-12-08', fim: '2026-12-08', valor: 9, lancado_por: A.LANCADO_POR.google }], 'BRL', [], [], { desde: '2026-12-06', ate: '2026-12-08' });
  assert.deepEqual(sem.lancar.map((x) => [x.campanha, x.dia, x.valor, x.substitui]), [[1, '2026-12-06', 0, 50]]);
  assert.deepEqual(A.planoAnuncios('meta', [], camps, lanc, 'BRL').lancar, [], 'sem janela (chamada antiga): não zera nada');

  // Meta: token no cabeçalho (não na URL), segue a paginação
  const urls = [];
  const fMeta = async (url, op) => { urls.push(url); assert.equal(op.headers.Authorization, 'Bearer EAAbc');
    return new Response(JSON.stringify(urls.length === 1
      ? { data: [{ campaign_id: '9', campaign_name: 'Black Friday', spend: '12.30', account_currency: 'BRL', date_start: '2026-12-05' }], paging: { next: 'https://graph.facebook.com/p2' } }
      : { data: [{ campaign_id: '9', campaign_name: 'Black Friday', spend: '1', account_currency: 'BRL', date_start: '2026-12-06' }] })); };
  const gm = await A.gastoMeta('act_22', 'EAAbc', '2026-12-05', '2026-12-11', fMeta);
  assert.deepEqual(gm.map((x) => [x.dia, x.valor]), [['2026-12-05', 12.3], ['2026-12-06', 1]]);
  assert.ok(urls[0].startsWith(`https://graph.facebook.com/${A.META_VERSAO}/act_22/insights?`) && urls[0].includes('time_increment=1') && !urls.join().includes('EAAbc'));
  // páginas demais: parar no meio deixaria dias somados pela metade, então é erro (nada lançado nem conferido)
  await assert.rejects(A.gastoMeta('act_22', 'EAAbc', '2026-12-05', '2026-12-11', async () => new Response(JSON.stringify({ data: [], paging: { next: 'https://graph.facebook.com/px' } }))),
    /mais de 50 páginas/);
  await assert.rejects(A.gastoMeta('act_22', 'EAAbc', '2026-12-05', '2026-12-11', async () => new Response(JSON.stringify({ error: { message: 'Invalid OAuth access token.' } }), { status: 400 })),
    /Meta: 400 Invalid OAuth access token\./);

  // Google: troca o refresh token, manda developer-token e login-customer-id, converte micros, segue nextPageToken
  const chamadas = [];
  const fGoogle = async (url, op) => { chamadas.push({ url, op });
    if (url.includes('oauth2')) return new Response(JSON.stringify({ access_token: 'ya29' }));
    const corpo = JSON.parse(op.body);
    return new Response(JSON.stringify(corpo.pageToken ? { results: [{ campaign: { id: '7', name: 'Busca Marca' }, segments: { date: '2026-12-06' }, metrics: { costMicros: '990000' }, customer: { currencyCode: 'BRL' } }] }
      : { results: [{ campaign: { id: '7', name: 'Busca Marca' }, segments: { date: '2026-12-05' }, metrics: { costMicros: '25125000' }, customer: { currencyCode: 'BRL' } }], nextPageToken: 'p2' })); };
  const gg = await A.gastoGoogle('1234567890', env({ ...google, GOOGLE_ADS_LOGIN_CUSTOMER_ID: '111-222-3333' }), '2026-12-05', '2026-12-11', fGoogle);
  assert.deepEqual(gg.map((x) => [x.plataforma, x.nome, x.dia, x.valor]), [['google', 'Busca Marca', '2026-12-05', 25.13], ['google', 'Busca Marca', '2026-12-06', 0.99]]);
  const busca = chamadas[1];
  assert.equal(busca.url, `https://googleads.googleapis.com/${A.GOOGLE_VERSAO}/customers/1234567890/googleAds:search`);
  assert.deepEqual([busca.op.headers.authorization, busca.op.headers['developer-token'], busca.op.headers['login-customer-id']], ['Bearer ya29', 'd', '1112223333']);
  assert.match(JSON.parse(busca.op.body).query, /segments\.date BETWEEN '2026-12-05' AND '2026-12-11'/);

  // de ponta a ponta com banco falso (só rpc, como o servidor da VPS): lança, corrige e guarda o resultado; o Google
  // com erro não impede a Meta
  const rpcs = [];
  const dbFalso = { rpc: async (f, a) => { rpcs.push([f, a]);
    if (f === 'anuncio_vincular') return { data: { campanha: a.p_campanha }, error: null };
    if (f === 'investimento_importar') return { data: a.p_lancamentos.length, error: null };
    if (f === 'anuncios_dados') return { data: { moeda: 'BRL', campanhas: [{ id: 1, utm_campaign: 'Black Friday' }], lancamentos: [{ id: 9, campanha: 1, inicio: '2026-12-05', fim: '2026-12-05', valor: '1.00', lancado_por: A.LANCADO_POR.meta }] } };
    return { data: {}, error: null }; } };
  urls.length = 0;
  const fTudo = async (url, op) => url.includes('graph.facebook') ? fMeta(url, op) : new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
  const res = await A.importarAnuncios(dbFalso, 'loja', '2026-12-12', env({ META_ANUNCIOS: 'loja:act_22:EAAbc', GOOGLE_ANUNCIOS: 'loja:1234567890', ...google }), fTudo);
  const [importacao] = rpcs.filter(([f]) => f === 'investimento_importar').map(([, a]) => a);
  const { p_lancamentos: lancou, ...janela } = importacao;
  assert.deepEqual(lancou.map((x) => [x.dia, x.valor, x.substitui]), [['2026-12-05', 12.3, 9], ['2026-12-06', 1, null]], 'corrige o dia 5 (1 → 12,30) e lança o 6');
  assert.deepEqual(res.meta, { desde: '2026-12-05', campanhas: 1, lancados: 2, sem_par: [], dias_com_manual: [], ambiguos: [], sem_vinculo: [], vinculados: 1 });
  assert.deepEqual(rpcs.filter(([f]) => f === 'anuncio_vincular').map(([, a]) => [a.p_conta, a.p_externo, a.p_campanha, a.p_origem]), [['act_22', '9', 1, 'nome']],
    'achou pelo nome: guarda o vínculo pelo ID da conta e da campanha');
  assert.equal(rpcs.filter(([f]) => f === 'investimento_importar').length, 1);
  assert.deepEqual(janela, { p_projeto: 'loja', p_fonte: 'meta', p_conta: 'act_22', p_moeda: 'BRL', p_desde: '2026-12-05', p_ate: '2026-12-11', p_campanhas: [1], p_pendencias: [] },
    'a Meta, que veio inteira, confere a janela; o Google, com erro, não');
  assert.match(res.google.erro, /Google \(login\): 400 invalid_grant/);

  const concorrente = { rpc: (f, a) => f === 'anuncio_vincular'
    ? Promise.resolve({ data: { campanha: 2 }, error: null }) : dbFalso.rpc(f, a) };
  rpcs.length = 0;
  urls.length = 0;
  const disputa = await A.importarAnuncios(concorrente, 'loja', '2026-12-12', env({ META_ANUNCIOS: 'loja:act_22:EAAbc' }), fMeta);
  assert.match(disputa.meta.erro, /vínculo da campanha mudou/);
  assert.ok(!rpcs.some(([f]) => f === 'investimento_importar'), 'destino gravado por outra importação: não lança no destino antigo');
  assert.equal(res.google.credencial, true, 'invalid_grant = trocar a credencial, não esperar');
  // a plataforma ecoou o token na mensagem de erro: não vai ao banco nem ao painel
  rpcs.length = 0;
  const eco = await A.importarAnuncios(dbFalso, 'loja', '2026-12-12', env({ META_ANUNCIOS: 'loja:act_22:EAAsegredo123' }),
    async () => new Response(JSON.stringify({ error: { message: 'Error validating access token EAAsegredo123: Session has expired' } }), { status: 400 }));
  assert.equal(eco.meta.erro, 'Meta: 400 Error validating access token [segredo]: Session has expired');
  assert.equal(eco.meta.credencial, true);
  assert.ok(!JSON.stringify(rpcs).includes('EAAsegredo123'), 'token ecoado também não vai ao banco');
  assert.equal(A.CREDENCIAL_RE.test('Meta: 500 Service temporarily unavailable'), false, 'instabilidade não é credencial');
  assert.deepEqual(rpcs.at(-1)[0], 'anuncios_salvar');
  assert.ok(!JSON.stringify(rpcs).includes('EAAbc'), 'token nunca vai ao banco');
}
// Identidade da campanha (CAM-01 a CAM-03): uma regra para visita, negócio e gasto; nunca depende da ordem das linhas
{
  const A = await import(new URL('./supabase/functions/_shared/anuncios.ts', import.meta.url));
  for (const [v, k] of [['Black Friday', 'black-friday'], [' BLACK_FRIDAY ', 'black-friday'], ['black--friday', 'black-friday'], ['Promoção Natal', 'promocao-natal'],
    ['PROMOÇÃO_NATAL', 'promocao-natal'], ['-natal-', 'natal'], ['natal.26', 'natal.26'], ['', null], ['  ', null], [null, null], ['___', null]]) assert.equal(R.chaveCampanha(v), k, String(v));
  const bf = { id: 7, utm_campaign: 'black-friday' }, bf2 = { id: 3, utm_campaign: 'black_friday' }, natal = { id: 9, utm_campaign: 'natal' };
  assert.deepEqual(R.resolverCampanha('Black Friday', [bf, natal]), { campanha: 7 }, 'uma campanha: Black Friday liga a black-friday');
  for (const lista of [[bf, bf2, natal], [natal, bf2, bf]]) {
    assert.deepEqual(R.resolverCampanha('Black Friday', lista), { campanha: null, candidatos: [3, 7] }, 'duas com a mesma chave: nenhuma, nos dois sentidos');
    assert.deepEqual(R.resolverCampanha('BLACK_friday', lista), { campanha: 3 }, 'a idêntica (sem maiúscula) vai para ela');
    assert.deepEqual(R.resolverCampanha('Black Friday', lista, [{ chave: 'black-friday', campanha: 7 }]), { campanha: 7 }, 'decisão salva');
  }
  assert.deepEqual(R.resolverCampanha('outra', [bf]), { campanha: null, candidatos: [] });
  // gasto: R$ 100 de "Black Friday" em black-friday; com black_friday também cadastrada, não lança e pede revisão
  const g = (nome, valor, id = '55', conta = 'act_1') => ({ plataforma: 'meta', conta, id, nome, dia: '2026-12-05', valor, moeda: 'BRL' });
  const um = A.planoAnuncios('meta', [g('Black Friday', 100)], [bf, natal], [], 'BRL');
  assert.deepEqual([um.lancar.map((x) => [x.campanha, x.valor]), um.vincular], [[[7, 100]], [{ conta: 'act_1', externo: '55', nome: 'Black Friday', campanha: 7 }]]);
  const planos = [[bf, bf2, natal], [natal, bf2, bf]].map((lista) => A.planoAnuncios('meta', [g('Black Friday', 100)], lista, [], 'BRL'));
  for (const p of planos) assert.deepEqual([p.lancar, p.vincular, p.ambiguos], [[], [], [{ conta: 'act_1', id: '55', nome: 'Black Friday', valor: 100, candidatos: [3, 7] }]]);
  // com vínculo: o anúncio renomeado continua indo para a mesma campanha; o mesmo ID em outra conta é outra campanha
  const vinc = [{ plataforma: 'meta', conta: 'act_1', externo: '55', campanha: 7 }, { plataforma: 'meta', conta: 'act_2', externo: '55', campanha: 9 }];
  const renomeado = A.planoAnuncios('meta', [g('Black Friday 2026 - Conversão', 100), g('Qualquer nome', 40, '55', 'act_2')], [bf, bf2, natal], [], 'BRL', vinc);
  assert.deepEqual([renomeado.lancar.map((x) => [x.campanha, x.valor]), renomeado.vincular, renomeado.ambiguos], [[[7, 100], [9, 40]], [], []]);
  assert.deepEqual(A.planoAnuncios('google', [{ ...g('Natal', 5), plataforma: 'google' }], [natal], [], 'BRL', vinc).vincular.length, 1, 'vínculo da Meta não vale para o Google');
  // F2 fictício: um ID sem vínculo aparece com dois nomes exatos de UTMs distintas em dias diferentes.
  const ficticias = [{ id: 81, utm_campaign: 'ficticia-a' }, { id: 82, utm_campaign: 'ficticia-b' }];
  const linhasFicticias = [g('ficticia-a', 10, '81'), { ...g('ficticia-b', 20, '81'), dia: '2026-12-06' }];
  const planoFicticio = (linhas) => A.planoAnuncios('meta', linhas, ficticias, [], 'BRL');
  const conflitoFicticio = planoFicticio(linhasFicticias);
  assert.deepEqual([conflitoFicticio.lancar, conflitoFicticio.vincular, conflitoFicticio.ambiguos.map(({ candidatos, valor }) => [candidatos, valor])],
    [[], [], [[[81, 82], 30]]], 'F2: duas UTMs candidatas exigem revisão e preservam o gasto pendente');

  // F2: identidade externa e resolverCampanha concordam com a UTM quando há um só destino.
  const homonimas = [g('ficticia-a', 0.01, '91'), g('ficticia-a', 0.02, '92')];
  const homonimasPlano = planoFicticio(homonimas);
  assert.deepEqual([homonimasPlano.lancar, homonimasPlano.vincular, homonimasPlano.ambiguos.map((p) => [p.id, p.valor, p.candidatos])],
    [[], [], [['92', 0.02, [81]], ['91', 0.01, [81]]]], 'F2: IDs distintos na mesma conta com o mesmo nome ficam separados e pendentes');
  const salvo = [{ plataforma: 'meta', conta: 'act_1', externo: '91', campanha: 81 }];
  const ocupado = A.planoAnuncios('meta', homonimas, ficticias, [], 'BRL', salvo);
  assert.deepEqual([ocupado.lancar[0].valor, ocupado.vincular, ocupado.ambiguos[0].id], [0.01, [], '92']);

  const entradas = [...linhasFicticias, ...homonimas, g('ficticia-b', 0.04, '90'), g('Fictícia B', 0.08, '90'),
    g('ficticia-a', 0.16, '90', 'act_2'), { ...g('ficticia-b', 0.32, '90', 'act_2'), plataforma: 'google' },
    g('ficticia-b', 0.64, 'ext|x', 'act_3'), g('ficticia-a', 1.28, 'x', 'act_3|ext'), g('sem UTM fictícia', 2.56, '93')];
  const fontes = [['meta', 'act_1'], ['meta', 'act_2'], ['google', 'act_2'], ['meta', 'act_3'], ['meta', 'act_3|ext']];
  const planosFicticios = (linhas, campanhas) => fontes.map(([plataforma, conta]) =>
    A.planoAnuncios(plataforma, linhas, campanhas, [], 'BRL', [], [], null, conta));
  const esperado = planosFicticios(entradas, ficticias);
  assert.deepEqual(esperado.map((p) => p.lancar.map((l) => [l.campanha, Math.round(l.valor * 100)])),
    [[[82, 12]], [[81, 16]], [[82, 32]], [[82, 64]], [[81, 128]]], 'F2: valores e destinos independem dos IDs repetidos em outras fontes');
  assert.deepEqual(planoFicticio(entradas.slice(8, 10)).lancar.map((l) => [l.campanha, l.valor]),
    [[81, 1.28], [82, 0.64]], 'F2: separar conta e ID na chave impede colisões quando contêm delimitadores');
  assert.equal(esperado.flatMap((p) => [...p.lancar, ...p.ambiguos, ...p.sem_vinculo]).reduce((s, l) => s + Math.round(l.valor * 100), 0),
    entradas.reduce((s, g) => s + Math.round(g.valor * 100), 0), 'F2: gasto lançado e pendente reconciliam em centavos');
  assert.match(planoFicticio([g('ficticia-a', 1, '')]).erro, /sem ID/);

  let semente = 20201225;
  const permutar = (lista) => {
    const copia = [...lista];
    for (let i = copia.length - 1; i > 0; i--) {
      semente = (Math.imul(semente, 1664525) + 1013904223) >>> 0;
      const j = semente % (i + 1);
      [copia[i], copia[j]] = [copia[j], copia[i]];
    }
    return copia;
  };
  for (let i = 0; i < 128; i++) assert.deepEqual(planosFicticios(permutar(entradas), permutar(ficticias)), esperado, `F2: permutação ${i}`);
  console.log('ok — F2 fictícia: colisão por ordem, separação de IDs, centavos e 128 permutações com semente fixa');
  // receita e retorno: campanha em conflito com visitas sem destino fica sem retorno (e o total também); sem alerta de "sem visita"
  const per = { cobertura: { estado: 'completa', desde: '2026-01-01', metas: true }, contatos_configurados: true,
    campanhas: [{ campanha: 3, visitas: 0, contatos: 0, contatos_pos_campanha: 0 }, { campanha: 7, visitas: 40, contatos: 4, contatos_pos_campanha: 0 }],
    negocios: { configurado: true, recebido_em: '2026-12-01T00:00:00Z', completo: true, cobertura: { fechados: 30, medidos: 30, declarados: 0, sem_origem: 0 },
      campanhas: { '7': { fechamentos: 30, receita: 1000, perdidos: 0, abertos: 0, assistidos: { negocios: 0, receita: 0 } } },
      sem_campanha: { fechamentos: 0, receita: 0, perdidos: 0, abertos: 0, assistidos: { negocios: 0, receita: 0 } }, declarados: [],
      sem_origem: { fechamentos: 0, receita: 0 }, codigo_sem_origem: { fechamentos: 0, receita: 0 }, maturacao: { janela_dias: 30, em_maturacao: false, abertos: 0 } } };
  const cams = [{ id: 3, nome: 'BF B', canal: 'social', utm_campaign: 'black_friday', proxy: null, inicio: '2026-01-01', fim: null },
    { id: 7, nome: 'BF A', canal: 'social', utm_campaign: 'black-friday', proxy: null, inicio: '2026-01-01', fim: null }];
  const inv = [{ campanha: 3, valor: 50, rateado: false }, { campanha: 7, valor: 100, rateado: false }];
  const cob = [{ campanha: 3, previstos: 30, verificados: 30 }, { campanha: 7, previstos: 30, verificados: 30 }];
  const livre = R.montarCampanhas(cams, per, inv, cob);
  assert.equal(livre.campanhas.find((c) => c.id === 7).retorno, 10);
  const conflito = R.montarCampanhas(cams, { ...per, conflitos: [{ chave: 'black-friday', campanhas: [3, 7], visitas: 12 }] }, inv, cob);
  const l7 = conflito.campanhas.find((c) => c.id === 7);
  assert.deepEqual([l7.retorno, l7.custo_por_ganho, l7.custo_por_contato, l7.investimento, l7.receita], [null, null, null, 100, 1000], 'observado fica; retorno suspenso');
  assert.deepEqual(l7.identidade, { estado: 'conflito', chave: 'black-friday', visitas_sem_destino: 12, campanhas: [3, 7] });
  assert.deepEqual([conflito.total.retorno, conflito.total.campanhas_em_conflito], [null, [7, 3]]);
  assert.equal(R.montarCampanhas(cams, { ...per, conflitos: [{ chave: 'black-friday', campanhas: [3, 7], visitas: 0 }] }, inv, cob).campanhas.find((c) => c.id === 7).retorno, 10,
    'conflito sem visita perdida no período não suspende');
  const al = R.alertasCampanhas(conflito, inv, null, 30);
  assert.equal(al.avaliados.some((x) => x.regra === 'campanha_sem_visita'), false, 'BF B com 0 visitas, mas em conflito: indeterminado');
  assert.equal(R.alertasCampanhas(livre, inv, null, 30).ativos.some((x) => x.regra === 'campanha_sem_visita' && x.chave === '3'), true, 'sem conflito: avisa');
}
// auditoria R06: tabela e cobertura do gasto numa leitura só; sem a função nova (banco antigo), a cobertura vem antes
{
  const { tabelaCampanhas } = await import(new URL('./supabase/functions/_shared/campanhas.ts', import.meta.url));
  const tabela = { campanhas: [{ id: 1, nome: 'A' }], metricas: {}, investimentos: [{ campanha: 1, valor: 100 }] };
  const cobertura = [{ campanha: 1, previstos: 1, verificados: 1 }];
  const banco = (temNova) => { const chamadas = []; return { chamadas, rpc: async (f) => {
    chamadas.push(f);
    if (f === 'campanhas_com_cobertura') return temNova ? { data: { tabela, cobertura }, error: null } : { data: null, error: { message: 'Could not find the function' } };
    return { data: f === 'campanhas_tabela' ? tabela : cobertura, error: null };
  } }; };
  const nova = banco(true), antiga = banco(false);
  const [a, b] = [await tabelaCampanhas(nova, 'p', '2026-12-01', '2026-12-01'), await tabelaCampanhas(antiga, 'p', '2026-12-01', '2026-12-01')];
  assert.deepEqual(nova.chamadas, ['campanhas_com_cobertura'], 'uma leitura só');
  assert.deepEqual(antiga.chamadas, ['campanhas_com_cobertura', 'investimento_cobertura_periodo', 'campanhas_tabela'], 'fallback: cobertura integral antes da tabela');
  assert.deepEqual(a.m, b.m, 'o mesmo resultado pelos dois caminhos');
  assert.equal(a.m.campanhas[0].cobertura_investimento.estado, 'completa');
}
// RM-02: conversões para a Meta e o Google. Chaves, normalização, formato do evento, envio uma vez, prazo, falha
// do Google e o token fora da mensagem de erro guardada.
{
  const C = await import(new URL('./supabase/functions/_shared/conversoes.ts', import.meta.url));
  const G = { GOOGLE_ADS_CLIENT_ID: 'i', GOOGLE_ADS_CLIENT_SECRET: 's', GOOGLE_ADS_REFRESH_TOKEN: 'rtoken' };
  const env = (o) => (k) => o[k];
  assert.deepEqual(C.contasConversao('loja', env({ META_CONVERSOES: 'outra:111111:x, loja:123456:TK', GOOGLE_CONVERSOES: 'loja:123-456-7890:11:-', ...G })),
    { meta: { pixel: '123456', token: 'TK' }, google: { cliente: '1234567890', contato: '11', compra: null } });
  assert.deepEqual(C.contasConversao('loja', env({ META_CONVERSOES: 'loja:123456', META_ANUNCIOS: 'loja:act_9:TA' })).meta, { pixel: '123456', token: 'TA' }, 'token dos anúncios');
  assert.deepEqual(C.contasConversao('loja', env({ META_CONVERSOES: 'loja:123456', GOOGLE_CONVERSOES: 'loja:1234567890:-:-', ...G })), {}, 'sem token, sem ação: nada');
  assert.deepEqual(C.contasConversao('loja', env({ GOOGLE_CONVERSOES: 'loja:1234567890:1:2' })), {}, 'sem o login do Google Ads');
  assert.deepEqual(C.normalizar(' Fu.La.No+Loja.x@GMail.com ', '(11) 98888-7777'),
    { em: 'fu.la.no+loja.x@gmail.com', eg: 'fulano@gmail.com', ph: '5511988887777', pg: '+5511988887777' });
  assert.deepEqual(C.normalizar('x', '+1 (415) 555-2671'), { ph: '14155552671', pg: '+14155552671' }, 'com "+", sem 55');
  assert.deepEqual(C.normalizar(null, '0044 20 7946 0958'), { ph: '442079460958', pg: '+442079460958' });
  assert.deepEqual(C.normalizar('A.b+c@Loja.com', '0 11 3333-4444'), { em: 'a.b+c@loja.com', eg: 'a.b+c@loja.com', ph: '551133334444', pg: '+551133334444' }, 'fora do Gmail, inteiro; zero da operadora sai');
  assert.deepEqual(C.normalizar('a@b', '1234'), {});
  const { createHash } = await import('node:crypto');
  assert.deepEqual(await C.hashes(' A@B.co', '+5511988887777'), Object.fromEntries(Object.entries({ em: 'a@b.co', eg: 'a@b.co', ph: '5511988887777', pg: '+5511988887777' })
    .map(([k, v]) => [k, createHash('sha256').update(v).digest('hex')])), 'SHA-256 do texto normalizado');
  assert.deepEqual(C.idsValidos({ em: 'a'.repeat(64), ph: 'fulano@x.com', zz: 'b'.repeat(64) }), { em: 'a'.repeat(64) }, 'só hash, só as 4 chaves');
  assert.equal(C.idsValidos({ em: 'A'.repeat(64) }), null);

  const ids = await C.hashes('a@b.co', '11988887777'), agora = Date.now();
  const site = { chave: 'meta:e1', tipo: 'contato', quando: agora, ids, site: { url: 'https://loja.com/contato', ip: '1.2.3.4', ua: 'UA' } };
  const crm = { chave: 'negocio:N1', tipo: 'compra', quando: agora - 3 * 864e5, valor: 1500, moeda: 'BRL', ids };
  const velha = { ...crm, chave: 'negocio:N0', quando: agora - 10 * 864e5 };
  const ev = C.eventoMeta(site);
  assert.deepEqual([ev.event_name, ev.action_source, ev.event_id, ev.event_source_url, ev.user_data.em, ev.user_data.client_user_agent, ev.custom_data],
    ['Lead', 'website', 'meta:e1', 'https://loja.com/contato', [ids.em], 'UA', undefined]);
  assert.deepEqual([C.eventoMeta(crm).event_name, C.eventoMeta(crm).action_source, C.eventoMeta(crm).custom_data], ['Purchase', 'system_generated', { value: 1500, currency: 'BRL' }]);
  assert.deepEqual(C.eventoGoogle(crm), { transactionId: 'negocio:N1', eventTimestamp: new Date(crm.quando).toISOString(), eventSource: 'OTHER',
    userData: { userIdentifiers: [{ emailAddress: ids.eg }, { phoneNumber: ids.pg }] }, conversionValue: 1500, currency: 'BRL' });
  assert.equal(C.eventoGoogle(site).eventSource, 'WEB');

  // banco de mentira com o recibo (conversoes_enviadas) e plataformas de mentira
  const recibo = new Map();
  const db = { rpc: async (f, a) => {
    const k = `${a.p_chave}|${a.p_plataforma}`;
    if (f === 'conversao_reservar') { if (recibo.has(k)) return { data: false, error: null }; recibo.set(k, { erro: null }); return { data: true, error: null }; }
    if (f === 'conversao_resultado') { recibo.get(k).erro = a.p_erro; return { data: null, error: null }; }
  } };
  const chamadas = [];
  let metaFalha = false;
  const buscar = async (url, op) => {
    chamadas.push({ url, corpo: op?.body && typeof op.body === 'string' ? JSON.parse(op.body) : null });
    if (url.includes('oauth2')) return new Response(JSON.stringify({ access_token: 'at' }), { status: 200 });
    if (url.includes('graph.facebook')) return metaFalha
      ? new Response(JSON.stringify({ error: { message: 'Invalid OAuth access token TK-SEGREDO' } }), { status: 400 })
      : new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
    return new Response(JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'conversion action not enabled' } }), { status: 403 });
  };
  const contas = { meta: { pixel: '123456', token: 'TK-SEGREDO' }, google: { cliente: '1234567890', contato: '11', compra: null } };
  await C.repassar(db, 'loja', [site, crm, velha], contas, env(G), buscar);
  const meta = chamadas.find((c) => c.url.includes('graph.facebook'));
  assert.deepEqual(meta.corpo.data.map((e) => e.event_id), ['meta:e1', 'negocio:N1'], 'a de 10 dias não vai à Meta');
  const doGoogle = () => chamadas.filter((c) => c.url === 'https://datamanager.googleapis.com/v1/events:ingest').map((c) => c.corpo);
  const conta = (accountId) => ({ accountType: 'GOOGLE_ADS', accountId });
  assert.deepEqual(doGoogle().map((c) => [c.destinations, c.encoding, c.consent, c.events.map((e) => e.transactionId)]),
    [[[{ operatingAccount: conta('1234567890'), loginAccount: conta('1234567890'), productDestinationId: '11' }], 'HEX', { adUserData: 'CONSENT_GRANTED' }, ['meta:e1']]],
    'Google: compra sem ação configurada fica de fora');
  assert.deepEqual([recibo.get('meta:e1|meta').erro, recibo.get('meta:e1|google').erro], [null, 'Google: 403 conversion action not enabled'], 'recusa anotada');
  chamadas.length = 0;
  await C.repassar(db, 'loja', [site, crm], contas, env(G), buscar);
  assert.equal(chamadas.length, 0, 'a mesma conversão não vai duas vezes');
  await C.repassar(db, 'loja', [{ ...site, chave: 'meta:e4' }, { ...crm, chave: 'negocio:N4' }], { google: { cliente: '1234567890', contato: '11', compra: '22' } },
    env({ ...G, GOOGLE_ADS_LOGIN_CUSTOMER_ID: '999-888-7777' }), buscar);
  assert.deepEqual(doGoogle().map((c) => [c.destinations[0].loginAccount.accountId, c.destinations[0].productDestinationId, c.events.length]),
    [['9998887777', '11', 1], ['9998887777', '22', 1]], 'uma chamada por ação, com o login da conta de administrador');
  metaFalha = true;
  await C.repassar(db, 'loja', [{ ...site, chave: 'meta:e2' }], { meta: contas.meta }, env(G), buscar);
  assert.equal(recibo.get('meta:e2|meta').erro, 'Meta: 400 Invalid OAuth access token ***', 'o token nunca fica no recibo');
  await C.repassar(db, 'loja', [{ ...site, chave: 'meta:e3', ids: {} }], contas, env(G), buscar);
  assert.ok(!recibo.has('meta:e3|meta') && !recibo.has('meta:e3|google'), 'sem contato: nada');
  assert.deepEqual(R.limpar(R.TIPOS.goal, { nome: 'lead', eid: 'e1', ids, email: 'a@b.co' }), { nome: 'lead', eid: 'e1' }, 'a coleta nunca grava o hash nem o contato');
  assert.equal(R.lerConfig({ conversoes: true }).conversoes, true);
  assert.equal(R.lerConfig({ conversoes: true, estrito: true }).conversoes, false, 'privacidade máxima: nada sai para terceiros');
  assert.equal(R.lerConfig({}).conversoes, false, 'desligado por padrão');
}
console.log('ok — regras conferem');
