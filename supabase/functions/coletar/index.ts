// Recebe os lotes do telemetria.js e grava em "eventos".
// Pública (sem login). Barreiras, nesta ordem: formato -> robô -> projeto/origem cadastrados
// -> limite de envios por minuto -> só os campos conhecidos de cada tipo.
// O IP nunca é gravado: entra só no código do visitante do dia, calculado no banco (função porteiro).
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import {
  TIPOS, alertasCampanhas, datasPeriodoCampanhas, de, eRobo, enviarAlertas, lerConfig, limpar, mensagemAlertas, montarCampanhas, origemDaVisita,
  permitidoPelaConfig, texto, type Config,
} from '../_shared/regras.ts';
import { contasDoProjeto, importarAnuncios } from '../_shared/anuncios.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});
// Eventos por minuto. Visitante = mesmo IP + mesmo navegador; o limite por IP é folgado
// porque operadoras de celular põem muita gente atrás do mesmo IP.
const LIMITE_VISITANTE = Number(Deno.env.get('LIMITE_VISITANTE') ?? 200);
const LIMITE_IP = Number(Deno.env.get('LIMITE_IP') ?? 1000);
const ALERTAS_MINUTOS = Number(Deno.env.get('ALERTAS_MINUTOS') ?? 60);
const ANUNCIOS_HORAS = Number(Deno.env.get('ANUNCIOS_HORAS') ?? 6);

const ID = /^[a-z0-9]{8,40}$/;

// origens e configurações de cada projeto, relidas do banco no máximo 1x por minuto
let cache = { t: 0, projetos: new Map<string, { origens: string[]; config: Config; guardar_dias: number; guardar_atribuicao_dias: number | null; alertas: boolean }>() };
async function projetoDe(projeto: string) {
  if (Date.now() - cache.t > 60_000) {
    const { data, error } = await db.from('projetos').select('id, origens, config, guardar_dias, guardar_atribuicao_dias, alertas');
    if (error) throw error;
    cache = { t: Date.now(), projetos: new Map(data.map((p) => [p.id, {
      origens: p.origens, config: lerConfig(p.config), guardar_dias: p.guardar_dias,
      guardar_atribuicao_dias: p.guardar_atribuicao_dias ?? null, alertas: !!p.alertas?.webhook,
    }])) };
  }
  return cache.projetos.get(projeto);
}
// Alertas (migração alertas.sql): o banco diz se é a vez e o que é novo; o aviso só fica em silêncio depois que
// o webhook recebeu (se falhar, a próxima verificação tenta de novo).
// ponytail: verifica dentro de uma coleta, no máximo 1x por hora por projeto (como a faxina); site sem visita não verifica.
async function verificarAlertas(projeto: string) {
  const { data, error } = await db.rpc('alertas_verificar', { p_projeto: projeto, p_intervalo: `${ALERTAS_MINUTOS} minutes` });
  if (error) throw error;
  if (!data) return;   // não é a vez (ou sem webhook)
  // um problema nas campanhas não segura os outros avisos
  const campanhas = await alertasDeCampanha(projeto).catch((err) => (console.error('alertas de campanha:', (err as Error).message), []));
  const alertas = [...(data.alertas ?? []), ...campanhas];
  if (!alertas.length) return;
  if (!await enviarAlertas(data.webhook, mensagemAlertas(projeto, alertas, data.painel))) throw new Error('o webhook recusou');
  const { error: e } = await db.rpc('alertas_confirmar', { p_projeto: projeto, p_alertas: alertas });
  if (e) throw e;
}
// Campanhas: a mesma tabela do painel (safra, último toque), até ontem; regras em regras.ts (alertasCampanhas).
const menosDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T00:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
async function tabelaCampanhas(projeto: string, desde: string, ate: string) {
  const { data: t, error } = await db.rpc('campanhas_tabela', { p_projeto: projeto, p_desde: desde, p_ate: ate, p_visao: 'safra', p_toque: 'ultimo' });
  if (error) throw error;
  // dias de gasto conferidos: sem eles, retorno fica null e o alerta de retorno baixo, indeterminado
  const { data: cob, error: ec } = await db.rpc('investimento_cobertura', { p_projeto: projeto, p_desde: desde, p_ate: ate });
  if (ec) console.error('investimento_cobertura:', ec.message);
  return { t, m: montarCampanhas(t.campanhas ?? [], { ...t.metricas, contatos_configurados: !!t.conversoes, negocios: t.negocios, visao: 'safra', toque: 'ultimo', conflitos: t.conflitos }, t.investimentos ?? [], ec ? null : cob) };
}
async function alertasDeCampanha(projeto: string) {
  const DIAS = 30, hoje = datasPeriodoCampanhas(null, null, '1').ate, ate = menosDias(hoje, 1), desde = menosDias(ate, DIAS - 1);
  const { t, m } = await tabelaCampanhas(projeto, desde, ate);
  if (!m.campanhas.length) return [];   // sem campanha cadastrada, nada a julgar (a que já acabou ainda vale para a safra madura)
  const { data: antes, error } = await db.rpc('investimento_periodo', { p_projeto: projeto, p_desde: desde, p_ate: menosDias(ate, 6) });
  if (error) throw error;
  // safra madura: a janela de 30 dias que terminou há "janela de maturação" dias (desconhecida com menos de 5 fechados)
  const janela = t.negocios?.maturacao?.janela_dias;
  let madura = null;
  if (janela != null) {
    const ateM = menosDias(hoje, Math.max(janela, 1)), desdeM = menosDias(ateM, DIAS - 1);
    madura = { m: (await tabelaCampanhas(projeto, desdeM, ateM)).m, desde: desdeM, ate: ateM };
  }
  const { ativos, avaliados } = alertasCampanhas(m, antes ?? [], madura, DIAS, t.moeda ?? 'BRL');
  const { data: novos, error: e } = await db.rpc('alertas_novos', { p_projeto: projeto, p_avaliados: avaliados, p_ativos: ativos });
  if (e) throw e;
  return novos ?? [];
}
// Investimento do Meta Ads e do Google Ads (_shared/anuncios.ts): só com as chaves nos segredos; o banco diz se é a vez.
// ponytail: puxa dentro de uma coleta, no máximo 1x a cada 6 h por projeto (como os alertas); "Puxar agora" no painel não espera.
const ambiente = (k: string) => Deno.env.get(k);
async function puxarAnuncios(projeto: string) {
  const { data: vez, error } = await db.rpc('anuncios_vez', { p_projeto: projeto, p_intervalo: `${ANUNCIOS_HORAS} hours` });
  if (error) throw error;
  if (vez) await importarAnuncios(db, projeto, datasPeriodoCampanhas(null, null, '1').ate, ambiente);
}
// Depois da resposta: quem visita não espera. No Supabase, o EdgeRuntime.waitUntil mantém a função viva até acabar.
const depois = (p: Promise<unknown>, nome = 'alertas') => {
  const q = p.catch((err) => console.error(nome + ':', (err as Error).message));
  (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(q);
};
const aceita = (lista: string[], origem: string) =>
  !lista.length || lista.some((p) => (p.endsWith('*') ? origem.startsWith(p.slice(0, -1)) : origem === p));

Deno.serve(async (req) => {
  const origem = req.headers.get('origin') ?? '';
  const cors = { 'Access-Control-Allow-Origin': origem || '*', 'Vary': 'Origin' };
  const resp = (status: number) => new Response(null, { status, headers: cors });
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'content-type' } });
  }
  // GET ?projeto=ID: o script do site e a página de transparência perguntam o que está ligado e por quantos dias
  // os dados ficam (não é segredo; cache de 5 min)
  if (req.method === 'GET') {
    try {
      const proj = await projetoDe(new URL(req.url).searchParams.get('projeto') ?? '');
      if (!proj) return resp(404);
      // guardar_atribuicao_dias: público como guardar_dias, porque a página de transparência declara os dois prazos
      return new Response(JSON.stringify({ ...proj.config, guardar_dias: proj.guardar_dias, guardar_atribuicao_dias: proj.guardar_atribuicao_dias }), {
        headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
      });
    } catch (err) {
      console.error('coletar GET:', (err as Error).message);
      return resp(500);
    }
  }
  if (req.method !== 'POST') return resp(405);

  if (Number(req.headers.get('content-length') ?? 0) > 64_000) return resp(413);   // antes de ler o corpo
  const corpo = await req.text();
  if (new TextEncoder().encode(corpo).length > 64_000) return resp(413);
  let p: { projeto?: unknown; sessao?: unknown; eventos?: unknown; pessoa?: unknown };
  try { p = JSON.parse(corpo); } catch { return resp(400); }
  const { projeto, sessao, eventos } = p ?? {};
  // código de quem consentiu ser reconhecido (opcional; só é gravado se "identificar" estiver ligado nas configurações)
  const pessoa = typeof p?.pessoa === 'string' && ID.test(p.pessoa) ? p.pessoa : null;
  if (typeof projeto !== 'string' || typeof sessao !== 'string' || !ID.test(sessao) || !Array.isArray(eventos) || eventos.length > 60) {
    return resp(400);
  }
  const ua = req.headers.get('user-agent') ?? '';
  if (eRobo(ua)) return resp(204);   // robô: descarta sem avisar

  try {
    const proj = await projetoDe(projeto);
    if (!proj) return resp(404);
    if (!aceita(proj.origens, origem)) return resp(403);
    const cfg = proj.config;
    const validos = eventos.filter((ev) => typeof ev?.tipo === 'string' && de(TIPOS, ev.tipo) && typeof ev.caminho === 'string');
    if (!validos.length) return resp(204);

    // IP de quem chamou: o cf-connecting-ip é escrito pela Cloudflare na frente do Supabase
    // (o x-forwarded-for pode trazer um primeiro valor inventado pelo cliente).
    const ip = (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-real-ip') ??
      (req.headers.get('x-forwarded-for') ?? '').split(',')[0]).trim();
    const { data, error } = await db.rpc('porteiro', {
      p_projeto: projeto, p_ip: ip, p_ua: ua, p_eventos: validos.length,
      p_max_visitante: LIMITE_VISITANTE, p_max_ip: LIMITE_IP,
    });
    if (error) throw error;
    const { visitante, liberado } = data[0];
    if (!liberado) return resp(429);

    const linhas = validos.flatMap((ev) => {
      const spec = de(TIPOS, ev.tipo)!;
      const bruto = { ...(ev.dados ?? {}) };
      if (typeof bruto.utm === 'string') bruto.utm = { source: bruto.utm };   // script da v1 ainda em cache
      const dados = permitidoPelaConfig(cfg, ev.tipo, limpar(spec, bruto));
      if (!dados) return [];   // desligado nas configurações
      if (ev.tipo === 'view') Object.assign(dados, origemDaVisita(dados, ua));
      return [{
        projeto, sessao,
        visitante: cfg.visitante_dia ? visitante : null,
        pessoa: cfg.identificar === 'off' ? null : pessoa,
        pv: typeof ev.pv === 'string' && ID.test(ev.pv) ? ev.pv : null,
        tipo: ev.tipo,
        caminho: texto(ev.caminho),
        dados,
      }];
    });
    if (linhas.length) {
      const { error: erroInsert } = await db.from('eventos').insert(linhas);
      if (erroInsert) throw erroInsert;
    }
    if (proj.alertas) depois(verificarAlertas(projeto));
    const contas = contasDoProjeto(projeto, ambiente);
    if (contas.meta || contas.google) depois(puxarAnuncios(projeto), 'anúncios');
    return resp(204);
  } catch (err) {
    console.error('coletar:', (err as Error).message);
    return resp(500);
  }
});
