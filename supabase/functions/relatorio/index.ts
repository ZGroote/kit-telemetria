// Devolve o relatório pronto. Exige o cabeçalho x-chave = segredo RELATORIO_CHAVE.
//   GET /relatorio                                   -> lista de projetos com nº de visitas
//   GET /relatorio?projeto=meu-site&dias=30
//   GET /relatorio?projeto=meu-site&desde=<ISO>&ate=<ISO>        (período livre, até 400 dias)
//   filtros opcionais: &caminho=/precos  &fonte=instagram  &disp=celular
//   GET  /relatorio?projeto=meu-site&config=1        -> { origens, guardar_dias, config }
//   POST /relatorio?projeto=meu-site  { origens?, guardar_dias?, config? }  -> salva (aba Configurações)
//   POST /relatorio?projeto=meu-site&resultado=1  { visita, nome, valor? }  -> o CRM avisa o que a visita virou
//   POST /relatorio?projeto=meu-site&alertas=teste                -> manda uma mensagem de teste ao webhook salvo
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import { ORIGEM_VALIDA, enviarAlertas, lerConfig, texto, urlValida } from '../_shared/regras.ts';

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
    const visita = typeof b.visita === 'string' && /^[a-z0-9]{8,40}$/.test(b.visita) ? b.visita : '';
    const nome = typeof b.nome === 'string' ? texto(b.nome.trim(), 60) : '';
    const valor = typeof b.valor === 'number' && Number.isFinite(b.valor) ? Math.max(-1e9, Math.min(b.valor, 1e9)) : undefined;
    if (!q('projeto') || !visita || !nome) return json({ erro: 'precisa de projeto, visita e nome' }, 400);
    const { data, error } = await db.rpc('registrar_resultado', {
      p_projeto: q('projeto'), p_sessao: visita, p_nome: nome, p_props: valor === undefined ? {} : { valor },
    });
    if (error) { console.error('resultado:', error.message); return json({ erro: 'falha ao gravar' }, 500); }
    return data ? json({ ok: true }) : json({ erro: 'visita não encontrada' }, 404);
  }
  if (!iguais(chave, SEGREDO)) return json({ erro: 'chave inválida' }, 401);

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
