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
//   POST /relatorio?projeto=meu-site&negocio=1 | &negocios=1  -> negócios do CRM (aceita também RESULTADO_CHAVE;
//                                                  &sobrescrever=1, só com a chave do relatório: a planilha sem
//                                                  versão corrige negócio da API)
//   GET  /relatorio?projeto=meu-site&negocios=1                -> últimos 200 negócios (só a chave do relatório)
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import { contasDoProjeto, importarAnuncios, LANCADO_POR } from '../_shared/anuncios.ts';
import { tabelaCampanhas } from '../_shared/campanhas.ts';
import { contasConversao, hashes, repassar } from '../_shared/conversoes.ts';
import { ORIGEM_VALIDA, cortarHoje, datasPeriodoCampanhas, enviarAlertas, erroEmIngles, lerConfig, lerNegocio, lerUtmCampanha, lerVisita, texto, urlValida, validarAtribuicao } from '../_shared/regras.ts';
const ambiente = (k: string) => Deno.env.get(k);
// O painel vê só se cada plataforma está ligada e o resumo da última vez: a conta e o token ficam nos segredos.
const anunciosEstado = (projeto: string, e: Record<string, unknown> | null) => {
  const c = contasDoProjeto(projeto, ambiente);
  return { meta: !!c.meta, google: !!c.google, tentativa: e?.tentativa ?? null, resultado: e?.resultado ?? null };
};
// identidade das campanhas sem o ID da conta de anúncios (nos vínculos e na chave das decisões de vínculo)
// deno-lint-ignore no-explicit-any
const semConta = (x: any) => x && {
  ...x,
  vinculos: (x.vinculos ?? []).map(({ conta: _, ...v }: Record<string, unknown>) => v),
  decisoes: (x.decisoes ?? []).map((d: { tipo: string; chave: string }) => d.tipo === 'vinculo' ? { ...d, chave: d.chave.split(':').filter((_, i) => i !== 1).join(':') } : d),
};

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});
const SEGREDO = Deno.env.get('RELATORIO_CHAVE') ?? '';
const RESULTADO = Deno.env.get('RESULTADO_CHAVE') ?? '';
// LEITURA_CHAVE: uma ou mais chaves separadas por vírgula. "projeto:chave" só lê aquele projeto; chave sem "projeto:"
// lê todos (como antes). Trocar ou revogar uma chave é editar o segredo: nada fica guardado no banco.
const LEITURAS = (Deno.env.get('LEITURA_CHAVE') ?? '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
  const i = x.indexOf(':');
  return i > 0 ? { projeto: x.slice(0, i), chave: x.slice(i + 1) } : { projeto: null, chave: x };
});
const DIA = 864e5;

function iguais(a: string, b: string) {
  if (!b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'x-chave, content-type, x-idioma',
    'Access-Control-Allow-Methods': 'GET, POST',
    'Access-Control-Expose-Headers': 'x-chave-tipo',
    'Content-Type': 'application/json; charset=utf-8',
  };
  // x-idioma: en (o painel em inglês): erro e linhas recusadas em inglês; sem ele, português, como sempre
  const ingles = req.headers.get('x-idioma') === 'en';
  const traduzir = (c: any) => !ingles || !c || typeof c !== 'object' ? c : { ...c,
    ...(typeof c.erro === 'string' ? { erro: erroEmIngles(c.erro) } : {}),
    ...(Array.isArray(c.rejeitados) ? { rejeitados: c.rejeitados.map((x: any) => ({ ...x, erro: erroEmIngles(x.erro) })) } : {}) };
  const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(traduzir(corpo)), { status, headers });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const u = new URL(req.url);
  const q = (k: string) => u.searchParams.get(k) || null;
  let chave = req.headers.get('x-chave') ?? '';
  // Chave de leitura (LEITURA_CHAVE, opcional): para o cliente ou um painel embutido, só GET do relatório, da lista de
  // projetos e das campanhas. Lista do que ela pode (não do que não pode): rota nova fica fechada até entrar aqui.
  // Com "projeto:chave", só aquele projeto: outro projeto dá 403 e a lista de projetos volta só com ele.
  let soProjeto: string | null = null;
  const leitura = iguais(chave, SEGREDO) ? undefined : LEITURAS.find((l) => iguais(chave, l.chave));
  if (leitura) {
    const LE = ['projeto', 'dias', 'desde', 'ate', 'caminho', 'fonte', 'disp', 'campanhas', 'visao', 'toque', 'mapa'];

    if (req.method !== 'GET' || [...u.searchParams.keys()].some((k) => !LE.includes(k))) {
      return json({ erro: 'a chave de leitura só consulta o relatório e as campanhas' }, 403);
    }
    if (leitura.projeto && q('projeto') && q('projeto') !== leitura.projeto) return json({ erro: 'esta chave de leitura é de outro projeto' }, 403);
    soProjeto = leitura.projeto;
    chave = SEGREDO;
  }
  // JSON com teto de 1 MB (~200 negócios folgados) contado em bytes e lido aos pedaços: sem Content-Length (envio
  // em partes), o corpo grande para no primeiro MB em vez de entrar inteiro na memória
  const lerJson = async () => {
    if (Number(req.headers.get('content-length') ?? 0) > 1e6) throw new Error('grande');
    const partes: Uint8Array[] = []; let n = 0;
    if (req.body) for await (const p of req.body) { n += p.length; if (n > 1e6) throw new Error('grande'); partes.push(p); }
    const tudo = new Uint8Array(n); let i = 0;
    for (const p of partes) { tudo.set(p, i); i += p.length; }
    return JSON.parse(new TextDecoder().decode(tudo));
  };

  // ---- resultado vindo do CRM: o que a visita virou (proposta, contrato…), com valor ----
  // Aceita a chave RESULTADO_CHAVE (só serve para isto; é a que fica guardada no CRM) ou a chave do relatório.
  if (q('resultado')) {
    if (!iguais(chave, RESULTADO) && !iguais(chave, SEGREDO)) return json({ erro: 'chave inválida' }, 401);
    if (req.method !== 'POST') return json({ erro: 'use POST' }, 405);
    let b: Record<string, unknown>;
    try { b = await lerJson(); } catch (e) { return json({ erro: (e as Error).message === 'grande' ? 'corpo maior que 1 MB' : 'JSON inválido' }, 400); }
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
  // ---- negócios do CRM: recebe somente identificador opaco, estágio, valores e códigos de visita ----
  // Gravar aceita a RESULTADO_CHAVE (a que fica no CRM, n8n ou Zapier); listar exige a chave do relatório.
  if (q('negocio') !== null || q('negocios') !== null) {
    if (!iguais(chave, SEGREDO) && (req.method !== 'POST' || !iguais(chave, RESULTADO))) return json({ erro: 'chave inválida' }, 401);
    const FK = /foreign key|declarada_campanha/i;   // origem declarada para uma campanha que não existe
    const DESLIGADA = /atribuicao desligada/i, MSG_DESLIGADA = 'ligue "Guardar a origem das visitas" antes de receber negócios';
    // erro do banco que é do negócio (vira rejeição dele), não do servidor
    const erroNegocio = (m: string) => FK.test(m) ? 'origem_declarada: campanha não existe'
      : /conflito de versao/i.test(m) ? 'atualizado_em igual ao já gravado, com conteúdo diferente: mande a versão nova com atualizado_em novo'
      : /fora do prazo/i.test(m) ? 'data mais antiga que o prazo de guarda da atribuição (a faxina apagaria)'
      : /configuracao mudou/i.test(m) ? 'a configuração da atribuição mudou durante o envio: mande de novo' : null;
    // a chave do CRM só grava: a resposta não devolve o negócio, e sobrescrever o que veio da API é da chave do relatório
    const restrita = !iguais(chave, SEGREDO), sobrescrever = q('sobrescrever') === '1';
    if (restrita && sobrescrever) return json({ erro: 'sobrescrever exige a chave do relatório' }, 401);
    const projeto = q('projeto');
    if (!projeto) return json({ erro: 'falta projeto' }, 400);
    const lote = q('negocios') === '1';
    if ((!lote && q('negocio') !== '1') || (lote && q('negocios') !== '1')) return json({ erro: 'parâmetro deve ser 1' }, 400);
    if (lote && req.method === 'GET') {
      const { data, error } = await db.rpc('negocios_lista', { p_projeto: projeto });
      if (error) return json({ erro: 'falha ao consultar negócios' }, 500);
      return json({ negocios: data ?? [] });
    }
    if (req.method !== 'POST') return json({ erro: 'use GET ou POST' }, 405);
    let body: any;
    try { body = await lerJson(); } catch (e) { return json({ erro: (e as Error).message === 'grande' ? 'corpo maior que 1 MB' : 'JSON inválido' }, 400); }
    const { data: projetoDb, error: projetoErro } = await db.from('projetos').select('atribuicao, moeda, config').eq('id', projeto).maybeSingle();
    if (projetoErro) return json({ erro: 'falha ao consultar projeto' }, 500);
    if (!projetoDb) return json({ erro: 'projeto não existe' }, 404);
    const validacao = validarAtribuicao(projetoDb.atribuicao);
    const atribuicao = validacao?.atribuicao ?? ({ estagios: [], motivos_perda: [] } as any);
    if (!atribuicao.estagios?.length) return json({ erro: 'configure a atribuição (estágios) antes de receber negócios' }, 409);
    if (!lote) {
      const lido = lerNegocio(body, atribuicao);
      if ('erro' in lido) return json({ erro: lido.erro }, 400);
      const { data, error } = await db.rpc('negocio_salvar', { p_projeto: projeto, p_negocio: lido.negocio, p_via: 'api', p_sobrescrever: sobrescrever, p_atribuicao: projetoDb.atribuicao, p_moeda: projetoDb.moeda });
      if (error) return /projeto nao encontrado/i.test(error.message) ? json({ erro: 'projeto não existe' }, 404)
        : DESLIGADA.test(error.message) ? json({ erro: MSG_DESLIGADA }, 409)
        : /conflito de versao|configuracao mudou/i.test(error.message) ? json({ erro: erroNegocio(error.message) }, 409)
        : erroNegocio(error.message) ? json({ erro: erroNegocio(error.message) }, 400) : json({ erro: 'falha ao gravar negócio' }, 500);
      // RM-02: negócio fechado com e-mail/telefone e conversões ligadas: a compra vai à Meta/Google (uma vez por
      // negócio). O contato só vira hash e segue; não entra no negócio gravado nem no log. Falha não derruba a resposta.
      const n = lido.negocio, contas = lerConfig(projetoDb.config).conversoes ? contasConversao(projeto, ambiente) : {};
      if (n.estagio === 'fechado' && n.receita != null && !data?.ignorado && (contas.meta || contas.google)) {
        const ids = await hashes(body.email ?? body.e_mail, body.telefone ?? body.phone ?? body.celular);
        const quando = Math.min(Date.parse(`${n.data}T12:00:00-03:00`), Date.now());
        if (Object.keys(ids).length) await repassar(db, projeto, [{ chave: 'negocio:' + n.id, tipo: 'compra', quando, valor: n.receita, moeda: projetoDb.moeda ?? 'BRL', ids }], contas, ambiente)
          .catch((e) => console.error('conversões:', (e as Error).message));
      }
      return json(restrita ? { id: data.id, mudou: data.mudou, ...(data.ignorado ? { ignorado: data.ignorado } : {}) } : data);
    }
    // ponytail: um RPC por negócio; 200 por lote cabe no tempo da função. Importação maior: o painel manda em partes
    if (!body || !Array.isArray(body.negocios) || body.negocios.length > 200) return json({ erro: 'envie negocios: lista de até 200 itens' }, 400);
    // a confirmação de base completa não vem no lote: um lote com recusas declararia completo o que não chegou. Ela é
    // uma operação à parte (POST ?atribuicao=1 { negocios_completo }), com a chave do relatório, depois de tudo gravado
    if (body.completo !== undefined) return json({ erro: 'completo não vai no lote: depois de gravar tudo sem recusa, use POST ?atribuicao=1 com { negocios_completo }' }, 400);
    // esperado (opcional; o painel manda): a moeda e a definição da receita que a prévia mostrou. Mudaram depois da
    // prévia: recusa o lote inteiro, em vez de gravar como dólar o que o operador leu como real
    const esp = body.esperado;
    if (esp !== undefined) {
      const r = (atribuicao as { receita?: Record<string, unknown> }).receita ?? {}, er = esp?.receita ?? {};
      if (!esp || typeof esp !== 'object' || esp.moeda !== (projetoDb.moeda ?? 'BRL') || er.tipo !== r.tipo || er.unidade !== r.unidade || er.base !== r.base)
        return json({ erro: 'a moeda ou a definição da receita mudou desde a prévia: recarregue o painel e importe de novo' }, 409);
    }
    let gravados = 0, sem_mudanca = 0, versao_antiga = 0, versionados = 0;
    const rejeitados: { linha: number; id: unknown; erro: string }[] = [];
    for (const [i, bruto] of body.negocios.entries()) {
      const lido = lerNegocio(bruto, atribuicao);
      if ('erro' in lido) { rejeitados.push({ linha: i + 1, id: (bruto as any)?.id ?? null, erro: lido.erro }); continue; }
      const { data, error } = await db.rpc('negocio_salvar', { p_projeto: projeto, p_negocio: lido.negocio, p_via: 'planilha', p_sobrescrever: sobrescrever, p_atribuicao: projetoDb.atribuicao, p_moeda: projetoDb.moeda });
      if (error && DESLIGADA.test(error.message)) return json({ erro: MSG_DESLIGADA, gravados, sem_mudanca, versao_antiga, versionados, rejeitados }, 409);
      if (error) rejeitados.push({ linha: i + 1, id: lido.negocio.id, erro: erroNegocio(error.message) ?? 'falha ao gravar negócio' });
      else if (data?.ignorado === 'versionado') versionados++;
      else if (data?.ignorado) versao_antiga++;
      else if (data?.mudou) gravados++;
      else sem_mudanca++;
    }
    return json({ gravados, sem_mudanca, versao_antiga, versionados, rejeitados });
  }

  if (!iguais(chave, SEGREDO)) return json({ erro: 'chave inválida' }, 401);
  // o painel esconde o que a chave não pode gravar (o servidor continua barrando tudo acima)
  headers['x-chave-tipo'] = leitura ? 'leitura' : 'completa';



  // ---- tabela de campanhas por safra e investimento ----
  if (q('campanhas') !== null) {
    if (req.method !== 'GET') return json({ erro: 'use GET' }, 405);
    if (q('campanhas') !== '1') return json({ erro: 'campanhas deve ser 1' }, 400);
    const visao = q('visao') ?? 'safra', toque = q('toque') ?? 'ultimo';
    if (!['safra', 'calendario'].includes(visao)) return json({ erro: 'visao deve ser safra ou calendario' }, 400);
    if (!['ultimo', 'primeiro'].includes(toque)) return json({ erro: 'toque deve ser ultimo ou primeiro' }, 400);
    const projeto = q('projeto');
    if (!projeto) return json({ erro: 'falta projeto' }, 400);
    let periodo: ReturnType<typeof cortarHoje>;
    try { periodo = cortarHoje(datasPeriodoCampanhas(q('desde'), q('ate'), q('dias'))); }
    catch { return json({ erro: 'período inválido (use dias de 1 a 400 ou desde/ate ISO, com ate exclusivo)' }, 400); }
    // uma leitura só (campanhas_com_cobertura): cadastro, métricas, investimento e cobertura do gasto do mesmo retrato
    // do banco; a coleta usa a mesma função (_shared/campanhas.ts)
    let lido: Awaited<ReturnType<typeof tabelaCampanhas>>;
    try { lido = await tabelaCampanhas(db, projeto, periodo.desde, periodo.ate, visao, toque); }
    catch (error) {
      const msg = String((error as Error)?.message ?? '');
      if (/projeto nao encontrado/i.test(msg)) return json({ erro: 'projeto não existe' }, 404);
      return /periodo invalido/i.test(msg) ? json({ erro: 'período inválido' }, 400) : json({ erro: 'falha ao consultar campanhas' }, 500);
    }
    const { t, m: montado, semCandidata } = lido;
    // estado da importação dos anúncios (a aba Campanhas mostra se sincronizou); só lê com conta ligada, e falha aqui não derruba a tabela
    let anuncios = null;
    const contas = contasDoProjeto(projeto, ambiente);
    if (contas.meta || contas.google) {
      const { data: e, error: ea } = await db.from('anuncios_estado').select('tentativa, resultado').eq('projeto', projeto).maybeSingle();
      if (ea) console.error('anuncios_estado:', ea.message);
      anuncios = anunciosEstado(projeto, ea ? null : e);
    }
    // quais metas contam como contato: comparar sites (RM-05) sem isso compararia critérios diferentes. Falha aqui não derruba a tabela
    const { data: regra, error: er } = await db.from('projetos').select('atribuicao').eq('id', projeto).maybeSingle();
    if (er) console.error('atribuicao:', er.message);
    const metas = regra?.atribuicao?.conversoes;
    return json({ periodo, moeda: t.moeda ?? 'BRL', ...montado, contatos_metas: er ? null : Array.isArray(metas) ? metas : [], anuncios,
      ...(!leitura && semCandidata.length ? { anuncios_sem_candidata: semCandidata,
        campanhas_para_anuncios: (t.campanhas ?? []).map(({ id, nome }: { id: number; nome: string }) => ({ id, nome })) } : {}) });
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
    let recusado = '';
    const ok = await enviarAlertas(webhook, { text: t, content: t, allowed_mentions: { parse: [] }, projeto: id, teste: true, alertas: [] })
      .catch((e) => { const m = (e as Error).message; if (m.startsWith('destino do webhook')) recusado = m; else console.error('alertas:', m); return false; });
    if (recusado) return json({ erro: recusado }, 400);
    return ok ? json({ ok: true }) : json({ erro: 'o webhook não aceitou o envio (confira o endereço)' }, 502);
  }

  // ---- atribuição, campanhas e investimentos ----
  if (q('atribuicao') === '1') {
    const id = q('projeto');
    if (!id) return json({ erro: 'falta projeto' }, 400);
    if (req.method === 'GET') {
      const [{ data: projeto, error: ep }, { data: campanhas, error: ec }, { data: investimentos, error: ei }, { data: base, error: eb }] = await Promise.all([
        db.from('projetos').select('atribuicao, guardar_atribuicao_dias, moeda').eq('id', id).maybeSingle(),
        db.from('campanhas').select('*').eq('projeto', id),
        db.from('investimentos').select('id, campanha, inicio, fim, valor, lancado_por, lancado_em, substituido_por, motivo').eq('projeto', id),
        db.from('negocios_estado').select('recebido_em, completo_desde, completo_ate').eq('projeto', id).maybeSingle(),
      ]);
      const { data: anuncio, error: ea } = await db.from('anuncios_estado').select('tentativa, resultado').eq('projeto', id).maybeSingle();
      if (ep || ec || ei || eb || ea) return json({ erro: 'falha ao consultar atribuição' }, 500);
      // conflitos de chave, variantes, vínculos dos anúncios e decisões (sem a migração da identidade: null, o resto segue)
      const { data: identidade, error: eid } = await db.rpc('campanhas_identidade', { p_projeto: id });
      if (eid) console.error('campanhas_identidade:', eid.message);
      if (!projeto) return json({ erro: 'projeto não existe' }, 404);
      const a = projeto.atribuicao, comMoeda = a?.receita ? { ...a, receita: { ...a.receita, moeda: projeto.moeda ?? 'BRL' } } : a;
      return json({ atribuicao: comMoeda, guardar_atribuicao_dias: projeto.guardar_atribuicao_dias, moeda: projeto.moeda ?? 'BRL', campanhas, investimentos,
        negocios: { recebido_em: base?.recebido_em ?? null, completo_desde: base?.completo_desde ?? null, completo_ate: base?.completo_ate ?? null },
        anuncios: anunciosEstado(id, anuncio), identidade: eid ? null : semConta(identidade) });
    }
    if (req.method !== 'POST') return json({ erro: 'use GET ou POST' }, 405);
    let b: Record<string, any>;
    try { b = await lerJson(); } catch (e) { return json({ erro: (e as Error).message === 'grande' ? 'corpo maior que 1 MB' : 'JSON inválido' }, 400); }
    // uma operação por POST: nada de salvar o prazo e depois falhar na campanha
    const permitidas = ['atribuicao', 'guardar_atribuicao_dias', 'campanha', 'investimento', 'negocios_completo', 'anuncios_puxar', 'apelido', 'vinculo', 'anuncio_decisao'];
    const ops = permitidas.filter((k) => b && typeof b === 'object' && Object.hasOwn(b, k));
    if (ops.length !== 1) return json({ erro: 'envie exatamente um de: atribuicao, guardar_atribuicao_dias, campanha, investimento, negocios_completo, anuncios_puxar, apelido, vinculo, anuncio_decisao' }, 400);
    const quem = (x: unknown) => typeof x === 'string' && x.trim() && x.length <= 80 ? texto(x.trim(), 80) : null;
    const idCampanha = (x: unknown) => x === null || (typeof x === 'number' && Number.isSafeInteger(x) && x > 0);
    if (ops[0] === 'anuncio_decisao') {
      const a = b.anuncio_decisao, campanha = a?.campanha ?? null, por = quem(a?.por);
      if (!a || !['meta', 'google'].includes(a.plataforma) || !['atribuir', 'ignorar', 'desfazer'].includes(a.acao)
        || typeof a.referencia !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(a.referencia)
        || !por || !idCampanha(campanha) || (a.acao === 'atribuir') !== (campanha !== null)) {
        return json({ erro: 'decisão de anúncio inválida' }, 400);
      }
      const { error } = await db.rpc('anuncio_decidir', { p_projeto: id, p_plataforma: a.plataforma, p_conta: null,
        p_externo: a.referencia, p_acao: a.acao, p_campanha: campanha, p_por: por });
      if (error) return json({ erro: 'não foi possível salvar a decisão. Atualize Campanhas e tente novamente.' }, 400);
      return json({ ok: true });
    }
    // duas campanhas com a mesma chave: para qual vai a variante ({ valor, campanha } ou campanha null para desfazer)
    if (ops[0] === 'apelido') {
      const a = b.apelido;
      if (!a || typeof a !== 'object' || typeof a.valor !== 'string' || !a.valor.trim() || a.valor.length > 100 || !idCampanha(a.campanha) || !quem(a.por)) {
        return json({ erro: 'apelido: informe valor, campanha (ou null para desfazer) e por' }, 400);
      }
      const { data, error } = await db.rpc('campanha_apelidar', { p_projeto: id, p_valor: a.valor, p_campanha: a.campanha, p_por: quem(a.por) });
      if (error) return /nao encontrada/i.test(error.message) ? json({ erro: 'apelido: a campanha precisa ter a mesma chave do valor' }, 400)
        : json({ erro: 'não foi possível salvar a decisão' }, 400);
      return json({ apelido: data });
    }
    // campanha do anúncio ligada à mão a uma campanha do kit ({ plataforma, conta, externo, nome, campanha } ou campanha null para desligar)
    if (ops[0] === 'vinculo') {
      const v = b.vinculo, curto = (x: unknown) => typeof x === 'string' && x.trim() !== '' && x.length <= 100;
      if (!v || typeof v !== 'object' || !['meta', 'google'].includes(v.plataforma) || (v.conta != null && !curto(v.conta)) || !curto(v.externo) || !idCampanha(v.campanha) || !quem(v.por)
          || (v.nome != null && typeof v.nome !== 'string')) {
        return json({ erro: 'vinculo: informe plataforma (meta ou google), externo, campanha (ou null para desligar) e por' }, 400);
      }
      // a conta vem dos segredos (o painel nunca recebe o ID dela); pela API, dá para mandar outra (conta antiga)
      const contas = contasDoProjeto(id, ambiente), conta = v.conta ?? (v.plataforma === 'meta' ? contas.meta?.conta : contas.google?.cliente);
      if (!conta) return json({ erro: 'nenhuma conta de anúncios configurada para este projeto (segredos META_ANUNCIOS ou GOOGLE_ANUNCIOS)' }, 409);
      const { data, error } = await db.rpc('anuncio_vincular', { p_projeto: id, p_plataforma: v.plataforma, p_conta: conta, p_externo: v.externo,
        p_nome: v.nome ? texto(v.nome, 200) : null, p_campanha: v.campanha, p_origem: 'manual', p_por: quem(v.por) });
      if (error) return /nao encontrada/i.test(error.message) ? json({ erro: 'campanha não encontrada' }, 400) : json({ erro: 'não foi possível salvar o vínculo' }, 400);
      return json({ vinculo: semConta({ vinculos: [data] }).vinculos[0] });
    }
    // "Puxar agora": não espera a vez da coleta; com as chaves nos segredos (META_ANUNCIOS / GOOGLE_ANUNCIOS)
    if (ops[0] === 'anuncios_puxar') {
      const contas = contasDoProjeto(id, ambiente);
      if (!contas.meta && !contas.google) return json({ erro: 'nenhuma conta de anúncios configurada para este projeto (segredos META_ANUNCIOS ou GOOGLE_ANUNCIOS)' }, 409);
      try {
        await importarAnuncios(db, id, datasPeriodoCampanhas(null, null, '1').ate, ambiente);
      } catch (e) {
        console.error('anúncios:', (e as Error).message);
        return json({ erro: 'falha ao puxar os anúncios' }, 500);
      }
      const { data: anuncio } = await db.from('anuncios_estado').select('tentativa, resultado').eq('projeto', id).maybeSingle();
      return json({ anuncios: anunciosEstado(id, anuncio) });
    }
    // período confirmado em que o CRM mandou todos os negócios ({ desde, ate } ou null para apagar). Sempre com data
    // final: quem confirma "até hoje" precisa confirmar de novo amanhã (o webhook pode parar sem ninguém ver)
    if (ops[0] === 'negocios_completo') {
      const c = b.negocios_completo, iso = (x: unknown) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
      if (c !== null && (!c || typeof c !== 'object' || !iso(c.desde) || !iso(c.ate))) return json({ erro: 'negocios_completo: use { desde: AAAA-MM-DD, ate: AAAA-MM-DD } ou null' }, 400);
      const { data, error } = await db.rpc('negocios_completo_salvar', { p_projeto: id, p_desde: c?.desde ?? null, p_ate: c?.ate ?? null });
      if (error) return /projeto nao encontrado/i.test(error.message) ? json({ erro: 'projeto não existe' }, 404)
        : /atribuicao desligada/i.test(error.message) ? json({ erro: 'ligue "Guardar a origem das visitas" antes' }, 409)
        : /periodo invalido/i.test(error.message) ? json({ erro: 'negocios_completo: período inválido (desde até ate, sem passar de hoje nem começar antes do prazo de guarda)' }, 400)
        : json({ erro: 'falha ao salvar o período completo' }, 500);
      return json({ negocios_completo: data });
    }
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
      const moeda = (atribuicao as { receita?: { moeda?: string } }).receita?.moeda;
      const { data, error } = await db.from('projetos').update(moeda ? { atribuicao, moeda } : { atribuicao }).eq('id', id).select('id');
      if (error) return /moeda travada/i.test(error.message)
        ? json({ erro: 'moeda: não muda depois de lançar investimento ou receber negócio (os valores antigos passariam a valer em outra moeda)' }, 409)
        : /receita travada/i.test(error.message)
        ? json({ erro: 'receita: tipo, unidade e base não mudam nem são apagados com negócios guardados (os valores antigos mudariam de sentido); para recomeçar, desligue a atribuição' }, 409)
        : json({ erro: 'falha ao salvar atribuição' }, 500);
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
        const ambigua = /utm_campaign ambigua: (.*)$/i.exec(error.message);
        if (ambigua) return json({ erro: `utm_campaign ambígua (igual a outra sem maiúscula, acento, espaço, "-" e "_"; use a que existe ou outro nome): ${ambigua[1]}` }, 409);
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
      if (i.moeda !== undefined && (typeof i.moeda !== 'string' || !/^[A-Z]{3}$/.test(i.moeda))) return json({ erro: 'investimento: moeda deve ser o código ISO (ex.: BRL)' }, 400);
      if (typeof i.valor !== 'number' || !Number.isFinite(i.valor) || i.valor < 0 || Math.round(i.valor * 100) / 100 >= 1e12) return json({ erro: 'investimento: valor deve ser um número de 0 a 999.999.999.999,99 (arredondado a centavos)' }, 400);
      if (typeof i.chave !== 'string' || !i.chave.trim() || i.chave.length > 100) return json({ erro: 'investimento: chave obrigatória (até 100 caracteres), a mesma ao reenviar' }, 400);
      if (typeof i.lancado_por !== 'string' || !i.lancado_por.trim() || (i.substitui != null && (!inteiro(i.substitui) || typeof i.motivo !== 'string' || !i.motivo.trim()))) return json({ erro: 'investimento: informe lancado_por e, numa correção, substitui e motivo' }, 400);
      const autor = texto(i.lancado_por.trim(), 80);
      if (Object.values(LANCADO_POR).includes(autor)) return json({ erro: 'investimento: informe lancado_por e, numa correção, substitui e motivo' }, 400);
      // moeda (opcional): a que o operador viu; se mudou antes do lançamento, é recusado em vez de gravar na outra
      const { data, error } = await db.rpc('investimento_lancar_em', { p_moeda: i.moeda ?? null, p_projeto: id, p_campanha: i.campanha, p_inicio: i.inicio, p_fim: i.fim, p_valor: i.valor, p_lancado_por: autor, p_substitui: i.substitui ?? null, p_motivo: i.motivo ? texto(i.motivo.trim(), 200) : null, p_chave: i.chave });
      if (error) {
        if (/moeda mudou/i.test(error.message)) return json({ erro: 'a moeda do projeto mudou: recarregue o painel e confira o valor' }, 409);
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
      try { b = await lerJson(); } catch (e) { return json({ erro: (e as Error).message === 'grande' ? 'corpo maior que 1 MB' : 'JSON inválido' }, 400); }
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
      // passos do funil em ordem, como o site manda em Telemetria.etapa(nome); [] volta a deduzir do período
      if (b.funil !== undefined) {
        const f = Array.isArray(b.funil) ? b.funil.map((x) => typeof x === 'string' ? x.trim() : '') : null;
        if (!f || f.length > 20 || f.some((x) => !x || x.length > 100) || new Set(f).size !== f.length) {
          return json({ erro: 'passos do funil inválidos: até 20 nomes diferentes, de 1 a 100 caracteres' }, 400);
        }
        mudar.funil = f;
      }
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
    const { data, error } = await db.from('projetos').select('origens, guardar_dias, config, alertas, funil').eq('id', id).maybeSingle();
    if (error) { console.error('config:', error.message); return json({ erro: 'falha ao consultar' }, 500); }
    if (!data) return json({ erro: 'projeto não existe' }, 404);
    // RM-02: quais plataformas têm as chaves nos segredos (nunca as chaves) e como foram os envios dos últimos 30 dias
    const cc = contasConversao(id, ambiente), { data: estado, error: ee } = await db.rpc('conversoes_estado', { p_projeto: id });
    if (ee) console.error('conversoes_estado:', ee.message);
    return json({ origens: data.origens, guardar_dias: data.guardar_dias, config: lerConfig(data.config), alertas: data.alertas ?? {}, funil: data.funil ?? [],
      conversoes: { meta: !!cc.meta, google: !!cc.google, envios: ee ? null : estado ?? {} } });
  }
  const dias = Math.min(Math.max(parseInt(q('dias') ?? '30', 10) || 30, 1), 400);
  const ate = q('ate') ? new Date(q('ate')!) : new Date();
  const desde = q('desde') ? new Date(q('desde')!) : new Date(ate.getTime() - dias * DIA);
  if (isNaN(+desde) || isNaN(+ate) || desde >= ate || +ate - +desde > 400 * DIA) {
    return json({ erro: 'período inválido (desde/ate ISO, no máximo 400 dias)' }, 400);
  }
  const projeto = q('projeto');
  const filtros = { p_projeto: projeto, p_desde: desde.toISOString(), p_ate: ate.toISOString(), p_caminho: q('caminho'), p_fonte: q('fonte'), p_disp: q('disp') };
  // mapa de calor (PERF-01): só sob demanda. ?mapa=1 devolve só o mapa; ?mapa=0 = relatório sem mapa (painel atual);
  // sem o parâmetro, o relatório leva o mapa junto, como antes (painéis anteriores)
  const mapa = projeto && q('mapa') !== '0' ? db.rpc('relatorio_mapa', filtros) : null;
  if (projeto && q('mapa') === '1') {
    const { data, error } = await mapa!;
    if (error) { console.error('relatorio_mapa:', error.message); return json({ erro: 'falha ao consultar' }, 500); }
    return json(data);
  }
  const [{ data, error }, m] = await Promise.all([
    projeto ? db.rpc('relatorio', filtros) : db.rpc('projetos_resumo', { p_desde: desde.toISOString() }),
    mapa,
  ]);
  if (error || m?.error) {
    console.error('relatorio:', (error ?? m?.error)!.message);
    return json({ erro: 'falha ao consultar' }, 500);
  }
  if (m) return json({ ...data, ...m.data });
  return json(!projeto && soProjeto ? (data as { id: string }[]).filter((p) => p.id === soProjeto) : data);

});
