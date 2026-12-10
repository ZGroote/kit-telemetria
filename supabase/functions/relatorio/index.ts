// Devolve o relatório pronto. Exige o cabeçalho x-chave = segredo RELATORIO_CHAVE.
//   GET /relatorio                                   -> lista de projetos com nº de visitas
//   GET /relatorio?projeto=meu-site&dias=30
//   GET /relatorio?projeto=meu-site&desde=<ISO>&ate=<ISO>        (período livre, até 400 dias)
//   filtros opcionais: &caminho=/precos  &fonte=instagram  &disp=celular
//   GET  /relatorio?projeto=meu-site&config=1        -> { origens, guardar_dias, config }
//   POST /relatorio?projeto=meu-site  { origens?, guardar_dias?, config? }  -> salva (aba Configurações)
//   POST /relatorio?projeto=meu-site&resultado=1  { visita, nome, valor? }  -> o CRM avisa o que a visita virou
//                                                  (422 se o dígito verificador do código não confere)
//   POST /relatorio?projeto=meu-site&alertas=teste                -> manda uma mensagem de teste ao webhook salvo
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import { ORIGEM_VALIDA, datasPeriodoCampanhas, enviarAlertas, lerConfig, lerUtmCampanha, lerVisita, montarCampanhas, texto, urlValida, validarAtribuicao } from '../_shared/regras.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});
const SEGREDO = Deno.env.get('RELATORIO_CHAVE') ?? '';
const RESULTADO = Deno.env.get('RESULTADO_CHAVE') ?? '';
const DIA = 864e5;

function iguais(a: string, b: string) {
  if (!b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'x-chave, content-type',
    'Access-Control-Allow-Methods': 'GET, POST',
    'Content-Type': 'application/json; charset=utf-8',
  };
  const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const u = new URL(req.url);
  const q = (k: string) => u.searchParams.get(k) || null;
  const chave = req.headers.get('x-chave') ?? '';

  // ---- resultado vindo do CRM: o que a visita virou (proposta, contrato…), com valor ----
  // Aceita a chave RESULTADO_CHAVE (só serve para isto; é a que fica guardada no CRM) ou a chave do relatório.
  if (q('resultado')) {
    if (!iguais(chave, RESULTADO) && !iguais(chave, SEGREDO)) return json({ erro: 'chave inválida' }, 401);
    if (req.method !== 'POST') return json({ erro: 'use POST' }, 405);
    let b: Record<string, unknown>;
    try { b = await req.json(); } catch { return json({ erro: 'JSON inválido' }, 400); }
    const visita = lerVisita(b.visita);
    const nome = typeof b.nome === 'string' ? texto(b.nome.trim(), 60) : '';
    const valor = typeof b.valor === 'number' && Number.isFinite(b.valor) ? Math.max(-1e9, Math.min(b.valor, 1e9)) : undefined;
    // dígito que não confere = código copiado errado: avisa com status próprio, em vez de procurar outra visita
    if (visita === null) return json({ erro: 'código da visita inválido (dígito verificador não confere)' }, 422);
    if (!q('projeto') || !visita || !nome) return json({ erro: 'precisa de projeto, visita e nome' }, 400);
    const { data, error } = await db.rpc('registrar_resultado', {
      p_projeto: q('projeto'), p_sessao: visita, p_nome: nome, p_props: valor === undefined ? {} : { valor },
    });
    if (error) { console.error('resultado:', error.message); return json({ erro: 'falha ao gravar' }, 500); }
    return data ? json({ ok: true }) : json({ erro: 'visita não encontrada' }, 404);
  }
  if (!iguais(chave, SEGREDO)) return json({ erro: 'chave inválida' }, 401);

  // ---- tabela de campanhas por safra e investimento ----
  if (q('campanhas') !== null) {
    if (req.method !== 'GET') return json({ erro: 'use GET' }, 405);
    if (q('campanhas') !== '1') return json({ erro: 'campanhas deve ser 1' }, 400);
    const projeto = q('projeto');
    if (!projeto) return json({ erro: 'falta projeto' }, 400);
    let periodo: ReturnType<typeof datasPeriodoCampanhas>;
    try { periodo = datasPeriodoCampanhas(q('desde'), q('ate'), q('dias')); }
    catch { return json({ erro: 'período inválido (use dias de 1 a 400 ou desde/ate ISO, com ate exclusivo)' }, 400); }
    // uma leitura só (campanhas_tabela): cadastro, métricas e investimento do mesmo retrato do banco
    const { data: t, error } = await db.rpc('campanhas_tabela', { p_projeto: projeto, p_desde: periodo.desde, p_ate: periodo.ate });
    if (error) {
      if (/projeto nao encontrado/i.test(error.message)) return json({ erro: 'projeto não existe' }, 404);
      return /periodo invalido/i.test(error.message) ? json({ erro: 'período inválido' }, 400) : json({ erro: 'falha ao consultar campanhas' }, 500);
    }
    const montado = montarCampanhas(t.campanhas ?? [], { ...t.metricas, contatos_configurados: !!t.conversoes }, t.investimentos ?? []);
    return json({ periodo, ...montado });
  }

  // ---- teste do webhook de alertas (Configurações → Alertas → Enviar teste) ----
  if (q('alertas')) {
    const id = q('projeto');
    if (req.method !== 'POST' || !id) return json({ erro: 'use POST com projeto' }, 400);
    const { data, error } = await db.from('projetos').select('alertas').eq('id', id).maybeSingle();
    if (error) { console.error('alertas:', error.message); return json({ erro: 'falha ao consultar' }, 500); }
    const webhook = data?.alertas?.webhook;
    if (!webhook) return json({ erro: 'salve um endereço de webhook primeiro' }, 400);
    const t = `Telemetria · ${id}: teste. Os alertas deste projeto vão chegar aqui.`;
    const ok = await enviarAlertas(webhook, { text: t, content: t, allowed_mentions: { parse: [] }, projeto: id, teste: true, alertas: [] })
      .catch((e) => { console.error('alertas:', (e as Error).message); return false; });
    return ok ? json({ ok: true }) : json({ erro: 'o webhook não aceitou o envio (confira o endereço)' }, 502);
  }

  // ---- atribuição, campanhas e investimentos ----
  if (q('atribuicao') === '1') {
    const id = q('projeto');
    if (!id) return json({ erro: 'falta projeto' }, 400);
    if (req.method === 'GET') {
      const [{ data: projeto, error: ep }, { data: campanhas, error: ec }, { data: investimentos, error: ei }] = await Promise.all([
        db.from('projetos').select('atribuicao, guardar_atribuicao_dias').eq('id', id).maybeSingle(),
        db.from('campanhas').select('*').eq('projeto', id), db.from('investimentos').select('*').eq('projeto', id),
      ]);
      if (ep || ec || ei) return json({ erro: 'falha ao consultar atribuição' }, 500);
      if (!projeto) return json({ erro: 'projeto não existe' }, 404);
      return json({ atribuicao: projeto.atribuicao, guardar_atribuicao_dias: projeto.guardar_atribuicao_dias, campanhas, investimentos });
    }
    if (req.method !== 'POST') return json({ erro: 'use GET ou POST' }, 405);
    let b: Record<string, any>;
    try { b = await req.json(); } catch { return json({ erro: 'JSON inválido' }, 400); }
    // uma operação por POST: nada de salvar o prazo e depois falhar na campanha
    const ops = ['atribuicao', 'guardar_atribuicao_dias', 'campanha', 'investimento'].filter((k) => b && typeof b === 'object' && Object.hasOwn(b, k));
    if (ops.length !== 1) return json({ erro: 'envie exatamente um de: atribuicao, guardar_atribuicao_dias, campanha, investimento' }, 400);
    if (ops[0] === 'guardar_atribuicao_dias') {
      const prazo = b.guardar_atribuicao_dias;
      if (prazo !== null && (!Number.isInteger(prazo) || prazo < 30 || prazo > 3650)) return json({ erro: 'guardar_atribuicao_dias deve ser null ou inteiro de 30 a 3650' }, 400);
      const { data, error } = await db.from('projetos').update({ guardar_atribuicao_dias: prazo }).eq('id', id).select('id');
      if (error) return json({ erro: 'falha ao salvar prazo da atribuição' }, 500);
      if (!data?.length) return json({ erro: 'projeto não existe' }, 404);
      return json({ guardar_atribuicao_dias: prazo });
    }
    if (b.atribuicao !== undefined) {
      const limparAtribuicao = b.atribuicao && typeof b.atribuicao === 'object' && !Array.isArray(b.atribuicao) && Object.keys(b.atribuicao).length === 0;
      const validacao = limparAtribuicao ? null : validarAtribuicao(b.atribuicao);
      const atribuicao = limparAtribuicao ? {} : validacao?.atribuicao;
      if (!atribuicao) return json({ erro: validacao?.erro ?? 'atribuição inválida' }, 400);
      const { data, error } = await db.from('projetos').update({ atribuicao }).eq('id', id).select('id');
      if (error) return json({ erro: 'falha ao salvar atribuição' }, 500);
      return data?.length ? json({ atribuicao }) : json({ erro: 'projeto não existe' }, 404);
    }
    if (b.campanha && typeof b.campanha === 'object') {
      const c = b.campanha, canais = ['busca', 'social', 'video', 'offline', 'indicacao', 'direto', 'outro'];
      if (!canais.includes(c.canal) || (c.id != null && !(typeof c.id === 'number' && Number.isSafeInteger(c.id) && c.id > 0)) || typeof c.nome !== 'string' || !c.nome.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(c.inicio) || (c.fim && !/^\d{4}-\d{2}-\d{2}$/.test(c.fim))) return json({ erro: 'dados da campanha inválidos' }, 400);
      const utm = c.utm_campaign == null || c.utm_campaign === '' ? null : lerUtmCampanha(c.utm_campaign);
      if (c.utm_campaign != null && c.utm_campaign !== '' && !utm) return json({ erro: 'utm_campaign inválida: use letras, números, "-", "_" ou "." e evite datas e números longos (a coleta os mascara, ex.: natal-2026-12-24 → use natal26)' }, 400);
      const row = { projeto: id, canal: c.canal, nome: texto(c.nome.trim(), 100), utm_campaign: utm, proxy: c.proxy ? texto(c.proxy, 100) : null, inicio: c.inicio, fim: c.fim || null };
      const { data, error } = await db.rpc('campanha_salvar', { p_projeto: id, p_id: c.id == null ? null : c.id, p_canal: row.canal, p_nome: row.nome, p_utm_campaign: row.utm_campaign, p_proxy: row.proxy, p_inicio: row.inicio, p_fim: row.fim });
      if (error) {
        const mensagem = /imutaveis/i.test(error.message) ? 'canal e utm_campaign são imutáveis; crie outra campanha' : /nao encontrada/i.test(error.message) ? 'campanha não encontrada' : 'não foi possível salvar a campanha (confira os dados e a utm_campaign)';
        return json({ erro: mensagem }, 400);
      }
      return json({ campanha: data });
    }
    if (b.investimento && typeof b.investimento === 'object') {
      const i = b.investimento;
      // números de verdade: Number(null), Number('') e Number(false) dariam 0 e passariam como valor válido
      const inteiro = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
      if (!inteiro(i.campanha) || !/^\d{4}-\d{2}-\d{2}$/.test(i.inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(i.fim) || i.fim < i.inicio) return json({ erro: 'investimento: informe campanha, inicio e fim (AAAA-MM-DD)' }, 400);
      if (typeof i.valor !== 'number' || !Number.isFinite(i.valor) || i.valor < 0 || i.valor >= 1e12) return json({ erro: 'investimento: valor deve ser um número de 0 a 999.999.999.999,99 (arredondado a centavos)' }, 400);
      if (typeof i.chave !== 'string' || !i.chave.trim() || i.chave.length > 100) return json({ erro: 'investimento: chave obrigatória (até 100 caracteres), a mesma ao reenviar' }, 400);
      if (typeof i.lancado_por !== 'string' || !i.lancado_por.trim() || (i.substitui != null && (!inteiro(i.substitui) || typeof i.motivo !== 'string' || !i.motivo.trim()))) return json({ erro: 'investimento: informe lancado_por e, numa correção, substitui e motivo' }, 400);
      const { data, error } = await db.rpc('investimento_lancar', { p_projeto: id, p_campanha: i.campanha, p_inicio: i.inicio, p_fim: i.fim, p_valor: i.valor, p_lancado_por: texto(i.lancado_por.trim(), 80), p_substitui: i.substitui ?? null, p_motivo: i.motivo ? texto(i.motivo.trim(), 200) : null, p_chave: i.chave });
      if (error) {
        if (/chave ja usada/i.test(error.message)) return json({ erro: 'esta chave já foi usada num lançamento diferente; para um lançamento novo, gere outra chave' }, 409);
        const mensagem = /motivo/i.test(error.message) ? 'informe o motivo da correção' : /substituido|inexistente/i.test(error.message) ? 'investimento já corrigido ou não encontrado' : 'não foi possível lançar o investimento (confira campanha e dados)';
        return json({ erro: mensagem }, 400);
      }
      return json({ investimento: data });
    }
    return json({ erro: 'informe atribuição, campanha ou investimento' }, 400);
  }

  // ---- configurações de um projeto ----
  if (q('config') || req.method === 'POST') {
    const id = q('projeto');
    if (!id) return json({ erro: 'falta projeto' }, 400);
    if (req.method === 'POST') {
      let b: Record<string, unknown>;
      try { b = await req.json(); } catch { return json({ erro: 'JSON inválido' }, 400); }
      const mudar: Record<string, unknown> = {};
      if (b.origens !== undefined) {
        const o = Array.isArray(b.origens) ? b.origens.map((x) => String(x).trim().toLowerCase().replace(/\/$/, '')).filter(Boolean) : null;
        if (!o || o.length > 20 || !o.every((x) => ORIGEM_VALIDA.test(x))) {
          return json({ erro: 'domínios inválidos: use https://site.com.br (sem caminho), até 20' }, 400);
        }
        mudar.origens = [...new Set(o)];
      }
      if (b.guardar_dias !== undefined) {
        const d = Number(b.guardar_dias);
        if (!Number.isInteger(d) || d < 1 || d > 3650) return json({ erro: 'guardar_dias deve ser de 1 a 3650' }, 400);
        mudar.guardar_dias = d;
      }
      if (b.config !== undefined) mudar.config = lerConfig(b.config);
      if (b.alertas !== undefined) {
        const a = (b.alertas ?? {}) as Record<string, unknown>;
        const webhook = typeof a.webhook === 'string' ? a.webhook.trim() : '';
        const painel = typeof a.painel === 'string' ? a.painel.trim() : '';
        if ((webhook && !urlValida(webhook)) || (painel && !urlValida(painel))) {
          return json({ erro: 'endereço do webhook inválido: use https://… (até 500 caracteres; nada de localhost nem 169.254…)' }, 400);
        }
        mudar.alertas = webhook ? (painel ? { webhook, painel } : { webhook }) : {};
      }
      if (!Object.keys(mudar).length) return json({ erro: 'nada para salvar' }, 400);
      const { error } = await db.from('projetos').update(mudar).eq('id', id);
      if (error) { console.error('config:', error.message); return json({ erro: 'falha ao salvar' }, 500); }
    }
    const { data, error } = await db.from('projetos').select('origens, guardar_dias, config, alertas').eq('id', id).maybeSingle();
    if (error) { console.error('config:', error.message); return json({ erro: 'falha ao consultar' }, 500); }
    if (!data) return json({ erro: 'projeto não existe' }, 404);
    return json({ origens: data.origens, guardar_dias: data.guardar_dias, config: lerConfig(data.config), alertas: data.alertas ?? {} });
  }
  const dias = Math.min(Math.max(parseInt(q('dias') ?? '30', 10) || 30, 1), 400);
  const ate = q('ate') ? new Date(q('ate')!) : new Date();
  const desde = q('desde') ? new Date(q('desde')!) : new Date(ate.getTime() - dias * DIA);
  if (isNaN(+desde) || isNaN(+ate) || desde >= ate || +ate - +desde > 400 * DIA) {
    return json({ erro: 'período inválido (desde/ate ISO, no máximo 400 dias)' }, 400);
  }
  const projeto = q('projeto');

  const { data, error } = projeto
    ? await db.rpc('relatorio', {
      p_projeto: projeto, p_desde: desde.toISOString(), p_ate: ate.toISOString(),
      p_caminho: q('caminho'), p_fonte: q('fonte'), p_disp: q('disp'),
    })
    : await db.rpc('projetos_resumo', { p_desde: desde.toISOString() });
  if (error) {
    console.error('relatorio:', error.message);
    return json({ erro: 'falha ao consultar' }, 500);
  }
  return json(data);
});
