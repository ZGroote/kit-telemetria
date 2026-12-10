// Testa as regras da coleta (origem, robôs, limpeza, máscara, configurações) sem servidor.
// Uso: node teste-regras.mjs   (Node 23.6 ou mais novo, que lê TypeScript direto)
import assert from 'node:assert/strict';
const R = await import(new URL('./supabase/functions/_shared/regras.ts', import.meta.url));
const atribuicao = { conversoes: ['whatsapp'], receita: { tipo: 'liquida', unidade: 'contrato', base: 'valor pago' }, estagios: ['lead', 'fechado', 'perdido'], motivos_perda: ['preço'], maturacao_percentil: 90 };
assert.deepEqual(R.lerAtribuicao(atribuicao), atribuicao);
assert.equal(R.lerAtribuicao({ ...atribuicao, estagios: ['lead'] }), null);
assert.equal(R.lerAtribuicao({ ...atribuicao, motivos_perda: Array(13).fill('x') }), null);
assert.equal(R.lerAtribuicao({ ...atribuicao, receita: { ...atribuicao.receita, tipo: 'errado' } }), null);
assert.deepEqual(R.lerAtribuicao({ ...atribuicao, extra: 'ignorar?' }), atribuicao);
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
  const linhas = R.montarCampanhas(cams, periodo, [{ campanha: 2, valor: 10, rateado: true }]);
  assert.deepEqual(linhas.campanhas.map((x) => x.nome), ['Custosa', 'Sem custo', 'Zero contato'], 'ordem por investimento e nome');
  assert.equal(linhas.campanhas[0].custo_por_contato, 3.33, 'custo arredondado');
  assert.deepEqual([linhas.campanhas[0].investimento, linhas.campanhas[0].rateado], [10, true]);
  assert.deepEqual([linhas.campanhas[1].investimento, linhas.campanhas[1].rateado, linhas.campanhas[1].custo_por_contato], [null, false, null],
    'investimento não lançado é null (não R$ 0) e não tem custo por contato');
  assert.equal(linhas.campanhas[2].custo_por_contato, null, 'nunca divide por zero');
  assert.deepEqual(linhas.total, { visitas: 16, contatos: 6, contatos_pos_campanha: 3, investimento: 10, campanhas_sem_investimento: 2, custo_por_contato: null },
    'total não divide R$ 10 pelos contatos de campanhas sem investimento lançado');
  // lançar R$ 0 é zero declarado: custo por contato R$ 0,00
  const zero = R.montarCampanhas(cams, periodo, [{ campanha: 1, valor: 0, rateado: false }, { campanha: 2, valor: 10, rateado: true }, { campanha: 3, valor: 5, rateado: false }]);
  assert.equal(zero.campanhas.find((x) => x.id === 1).custo_por_contato, 0, 'R$ 0 lançado = custo zero declarado');
  assert.equal(zero.total.custo_por_contato, 2.5, 'com todas lançadas, o total divide (15 / 6)');
  // cobertura parcial: contatos são só os observados, custo por contato some (o investimento fica)
  const parcial = R.montarCampanhas(cams, { ...periodo, cobertura: { ...cobertura, estado: 'parcial' } }, [{ campanha: 2, valor: 3000, rateado: false }]);
  const p2 = parcial.campanhas.find((x) => x.id === 2);
  assert.deepEqual([p2.investimento, p2.contatos, p2.custo_por_contato], [3000, 3, null], 'parcial: sem custo por contato');
  // coleta de metas desligada e nenhuma campanha: total de contatos null, não zero
  const semNada = R.montarCampanhas([], { cobertura: { ...cobertura, metas: false }, campanhas: [], sem_campanha: [], contatos_configurados: true }, []);
  assert.equal(semNada.total.contatos, null, 'metas desligadas: contatos desconhecidos');
  // "outras" (depois das 50 maiores) passa com quantas origens soma; subtotal sem campanha conserva tudo
  const comOutras = R.montarCampanhas(cams, { ...periodo, sem_campanha: [{ fonte: 'instagram', meio: 'social', campanha: null, visitas: 9, contatos: 2 },
    { fonte: 'outras', meio: null, campanha: null, visitas: 4, contatos: 1, origens: 7 }] }, []);
  assert.equal(comOutras.sem_campanha[1].origens, 7);
  assert.deepEqual(comOutras.total_sem_campanha, { visitas: 13, contatos: 3 }, 'subtotal sem campanha');
  assert.deepEqual(R.datasPeriodoCampanhas(null, null, '1', new Date('2026-12-10T03:00:00.000Z')), { desde: '2026-12-10', ate: '2026-12-10' }, 'à 0h00 em ponto, "1 dia" é hoje');
  assert.deepEqual(R.datasPeriodoCampanhas('2026-11-01', '2026-12-01', null), { desde: '2026-11-01', ate: '2026-11-30' }, 'datas puras = dias de São Paulo (ate exclusivo)');
  assert.deepEqual(linhas.sem_campanha, [], 'sem origem fora de campanha');
  const org = [{ fonte: 'instagram', meio: 'social', campanha: null, visitas: 7, contatos: 2 }, { fonte: 'google', meio: 'busca', campanha: 'x', visitas: 3, contatos: 0 }];
  assert.deepEqual(R.montarCampanhas(cams, { ...periodo, sem_campanha: org }, []).sem_campanha, org, 'orgânico e utm não cadastrada passam');
  assert.equal(R.montarCampanhas(cams, { ...periodo, sem_campanha: org, contatos_configurados: false }, []).sem_campanha[0].contatos, null);
  // dias: n dias de calendário terminando hoje (no fuso de São Paulo)
  assert.deepEqual(R.datasPeriodoCampanhas(null, null, '30', new Date('2026-12-10T15:00:00Z')), { desde: '2026-11-11', ate: '2026-12-10' }, '30 dias = 30 datas');
  assert.deepEqual(R.datasPeriodoCampanhas(null, null, '1', new Date('2026-12-10T02:30:00Z')), { desde: '2026-12-09', ate: '2026-12-09' }, '23h30 em São Paulo ainda é o dia anterior');
  const semConversoes = R.montarCampanhas(cams, { ...periodo, contatos_configurados: false }, []);
  assert.equal(semConversoes.contatos_configurados, false);
  assert.equal(semConversoes.campanhas[0].contatos, null);
  assert.equal(semConversoes.total.contatos, null);
  const desligada = R.montarCampanhas(cams, { cobertura: { estado: 'desligada', desde: null, metas: null }, campanhas: null, contatos_configurados: false }, []);
  assert.equal(desligada.campanhas[0].visitas, null);
  assert.equal(desligada.total.visitas, null, 'total sem cobertura não vira zero');
  assert.equal(desligada.sem_campanha, null, 'desligada: nem o orgânico');
  assert.equal(desligada.total_sem_campanha, null);
  const comNulo = R.montarCampanhas(cams, { ...periodo, campanhas: periodo.campanhas.map((x) => x.campanha === 1 ? { ...x, visitas: null } : x) }, []);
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

// monitor (examples/monitorar): silêncio só alarma em site que costuma ter visita
{
  const { silenciosos } = await import('./examples/monitorar/monitorar.mjs');
  const agora = [{ id: 'loja', sessoes: 0 }, { id: 'blog', sessoes: 0 }, { id: 'teste', sessoes: 0 }, { id: 'ok', sessoes: 3 }];
  const antes = [{ id: 'loja', nome: 'Loja', sessoes: 40 }, { id: 'blog', sessoes: 20 }, { id: 'teste', sessoes: 99 }, { id: 'ok', sessoes: 50 }];
  assert.deepEqual(silenciosos(agora, antes, 24).map((p) => p.id), ['loja'], '40 por semana ≈ 5,7 por dia: zero é estranho; 20 não');
  assert.deepEqual(silenciosos(agora, antes, 48).map((p) => p.id), ['loja', 'blog'], 'janela maior, mais sites contam');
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
console.log('ok — regras conferem');
