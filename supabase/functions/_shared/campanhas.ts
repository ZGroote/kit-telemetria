// Tabela de campanhas (relatorio e coletar) e alertas de campanha (coletar): a mesma tabela do painel e as
// regras de regras.ts (alertasCampanhas). Recebe o banco e o dia de hoje (fuso do relatório) de quem chama: o ensaio
// do piloto (teste-piloto.mjs) roda este mesmo código num Postgres em memória.
import { alertasCampanhas, montarCampanhas } from './regras.ts';

// deno-lint-ignore no-explicit-any
type Banco = any;
// Campanhas: a mesma tabela do painel (safra, último toque), até ontem; regras em regras.ts (alertasCampanhas).
const menosDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T00:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
export async function tabelaCampanhas(db: Banco, projeto: string, desde: string, ate: string, visao = 'safra', toque = 'ultimo') {
  // tabela e cobertura do gasto no mesmo retrato do banco (auditoria R06): uma importação entre duas leituras juntava
  // investimento antigo com cobertura nova
  const { data: junto, error: ej } = await db.rpc('campanhas_com_cobertura', { p_projeto: projeto, p_desde: desde, p_ate: ate, p_visao: visao, p_toque: toque });
  let t: Banco, cob: Banco = null, pendencias: Banco = [], ignorados: Banco = [], semCandidata: Banco = [];
  if (!ej) ({ tabela: t, cobertura: cob, pendencias_vinculo: pendencias = [], ignorados = [], anuncios_sem_candidata: semCandidata = [] } = junto);
  else {
    // banco sem a migração 20261223 (ou erro dela): duas leituras, a cobertura ANTES. A importação lança e só depois
    // confere; então o dia que a cobertura já dá como conferido tem o valor gravado antes, e a tabela lida em seguida
    // só pode estar igual ou mais nova. Na ordem inversa, gasto novo aparecia conferido com o valor antigo.
    // dias de gasto conferidos: sem eles, retorno fica null e o alerta de retorno baixo, indeterminado
    const r = await db.rpc('investimento_cobertura_periodo', { p_projeto: projeto, p_desde: desde, p_ate: ate, p_integral: true });
    if (r.error) console.error('investimento_cobertura_periodo:', r.error.message);
    else cob = r.data;
    const { data, error } = await db.rpc('campanhas_tabela', { p_projeto: projeto, p_desde: desde, p_ate: ate, p_visao: visao, p_toque: toque });
    if (error) throw error;
    t = data;
    if (t.investimentos?.some((x: { campanha: unknown }) => x.campanha === null)) cob = null;
  }
  return { t, semCandidata, m: montarCampanhas(t.campanhas ?? [], { ...t.metricas, contatos_configurados: !!t.conversoes, negocios: t.negocios, visao, toque, conflitos: t.conflitos }, t.investimentos ?? [], cob, pendencias, ignorados) };
}
export async function alertasDeCampanha(db: Banco, projeto: string, hoje: string) {
  const DIAS = 30, ate = menosDias(hoje, 1), desde = menosDias(ate, DIAS - 1);
  const { t, m } = await tabelaCampanhas(db, projeto, desde, ate);
  if (!m.campanhas.length) return [];   // sem campanha cadastrada, nada a julgar (a que já acabou ainda vale para a safra madura)
  const { data: antes, error } = await db.rpc('investimento_periodo', { p_projeto: projeto, p_desde: desde, p_ate: menosDias(ate, 6) });
  if (error) throw error;
  // safra madura: a janela de 30 dias que terminou há "janela de maturação" dias (desconhecida com menos de 5 fechados)
  const janela = t.negocios?.maturacao?.janela_dias;
  let madura = null;
  if (janela != null) {
    const ateM = menosDias(hoje, Math.max(janela, 1)), desdeM = menosDias(ateM, DIAS - 1);
    madura = { m: (await tabelaCampanhas(db, projeto, desdeM, ateM)).m, desde: desdeM, ate: ateM };
  }
  const { ativos, avaliados } = alertasCampanhas(m, antes ?? [], madura, DIAS, t.moeda ?? 'BRL');
  const { data: novos, error: e } = await db.rpc('alertas_novos', { p_projeto: projeto, p_avaliados: avaliados, p_ativos: ativos });
  if (e) throw e;
  return novos ?? [];
}
