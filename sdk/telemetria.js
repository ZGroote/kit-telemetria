/* Telemetria v2 — sem cookies e sem dados pessoais (regras: AGENTS.md). Uso e opções: README.
   <script src="telemetria.js" data-projeto="meu-site" data-endpoint="https://SEU-ID.supabase.co/functions/v1/coletar"></script> */
(function () {
  'use strict';
  var nada = function () {};
  var script = document.currentScript;
  // Endereço da coleta: data-endpoint no <script> ou, se preferir, troque SEU-PROJETO aqui.
  var COLETA = (script && script.getAttribute('data-endpoint')) || 'https://SEU-PROJETO.supabase.co/functions/v1/coletar';
  var projeto = script && script.getAttribute('data-projeto');
  if (!projeto || window.Telemetria) return;
  window.Telemetria = { etapa: nada, evento: nada, goal: nada, consentir: nada, revogar: nada, visita: function () { return ''; } };
  if (COLETA.indexOf('SEU-PROJETO') >= 0) return console.warn('[telemetria] falta data-endpoint="https://SEU-ID.supabase.co/functions/v1/coletar" no <script>');

  // ?telemetria=off vale já nesta página, mesmo se o navegador bloquear o armazenamento
  var q = new URLSearchParams(location.search), modo = q.get('telemetria'), desligado = modo === 'off';
  // mapa de calor do painel: ele rola a página
  if (q.has('mapa')) addEventListener('message', function (e) { if ((e.data || 0).telMapa >= 0) scrollTo(0, e.data.telMapa); });
  try {
    if (modo === 'off') localStorage.setItem('telemetria-off', '1');
    if (modo === 'on') localStorage.removeItem('telemetria-off');
    desligado = desligado || (modo !== 'on' && localStorage.getItem('telemetria-off') === '1');
  } catch (e) {}
  var ua = navigator.userAgent;
  // "bot" solto não: existe celular Cubot. Mesma regra do servidor (regras.ts).
  if (desligado || navigator.webdriver ||
      /bot\/|bot-|\bbot\b|telegrambot|https?:\/\/|crawl|spider|slurp|headless|lighthouse|preview/i.test(ua)) return;

  function novoId() { return Math.random().toString(36).slice(2, 12) + Date.now().toString(36); }
  function digito(s) {   // verificador Luhn mod 36 do código da visita, igual ao regras.ts
    for (var i = s.length - 1, f = 2, n = 0, a; i >= 0; i--, f = 3 - f) { a = f * parseInt(s[i], 36); n += Math.floor(a / 36) + a % 36; }
    return ((36 - n % 36) % 36).toString(36);
  }
  // Chaves por projeto e coleta: dois projetos no mesmo site não dividem visita, código nem consentimento (auditoria
  // S07). A chave sem escopo do script anterior ainda é lida; a guardada no aparelho passa para este projeto uma vez.
  var ESCOPO = ':' + projeto + '@' + COLETA;
  function lido(k) { try { var v = sessionStorage.getItem('tel-' + k + ESCOPO); return v == null ? sessionStorage.getItem('tel-' + k) : v; } catch (e) {} }
  function guardar(k, v) { try { sessionStorage.setItem('tel-' + k + ESCOPO, v); } catch (e) {} }
  function local(k) {
    try {
      var v = localStorage.getItem('tel-' + k + ESCOPO), velho = localStorage.getItem('tel-' + k);
      if (v == null && velho != null) { localStorage.setItem('tel-' + k + ESCOPO, v = velho); localStorage.removeItem('tel-' + k); }
      return v;
    } catch (e) { return null; }
  }
  var sessao, inicio, MEIA_HORA = 18e5;   // inicio: ms em que a visita começou (o tempo entre passos do funil conta daqui)
  var abrindo = 0;   // 1 até a primeira view da visita nova sair (vai marcada com entrada: 1)
  function novaVisita() {
    if (fila) fila = [];
    pendenciaSerializada = []; bytesPendentes = 0;
    sessao = novoId(); inicio = Date.now(); abrindo = 1;
    guardar('sessao', sessao); guardar('inicio', inicio); guardar('camp', '');
  }

  // ---- reconhecer quem volta (OPCIONAL, desligado por padrão; README "Reconhecer quem volta") ----
  // "id" (código no navegador) ou "impressao" (assinatura do aparelho), SÓ depois de Telemetria.consentir().
  var modoId = '', pessoa = '';
  function lerConsentimento() { return !!modoId && local('consentimento') === modoId; }
  function hash(txt) {   // FNV-1a em duas passadas = 16 caracteres hexadecimais
    var a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
    for (var i = 0; i < txt.length; i++) { var c = txt.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 2246822519); }
    return ('0000000' + (a >>> 0).toString(16)).slice(-8) + ('0000000' + (b >>> 0).toString(16)).slice(-8);
  }
  function impressaoDoAparelho() {
    var s = [screen.width, screen.height, screen.colorDepth, window.devicePixelRatio, navigator.maxTouchPoints,
      navigator.hardwareConcurrency, navigator.deviceMemory, navigator.platform, navigator.language,
      (navigator.languages || []).join(','), new Date().getTimezoneOffset()];
    try { s.push(Intl.DateTimeFormat().resolvedOptions().timeZone); } catch (e) {}
    try {   // placa de vídeo
      var gl = document.createElement('canvas').getContext('webgl'), dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) s.push(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL), gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
    } catch (e) {}
    try {   // fontes instaladas: largura de um texto em cada fonte comparada à fonte padrão
      var ctx = document.createElement('canvas').getContext('2d'), t = 'mmmmmmmmmmlli10OQ@#', base = {};
      ['monospace', 'serif', 'sans-serif'].forEach(function (f) { ctx.font = '72px ' + f; base[f] = ctx.measureText(t).width; });
      ['Arial', 'Calibri', 'Cambria', 'Consolas', 'Courier New', 'Georgia', 'Helvetica', 'Helvetica Neue', 'Segoe UI', 'Roboto',
       'San Francisco', 'Ubuntu', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Futura', 'Avenir', 'Menlo', 'Noto Sans', 'Open Sans']
        .forEach(function (f) {
          s.push(f + ':' + ['monospace', 'serif', 'sans-serif'].some(function (b) {
            ctx.font = '72px "' + f + '",' + b; return ctx.measureText(t).width !== base[b];
          }));
        });
    } catch (e) {}
    return 'f' + hash(s.join('|'));
  }
  function ligarIdentificacao() {
    if (modoId === 'impressao') pessoa = impressaoDoAparelho();
    else if (modoId === 'id') {
      try { pessoa = local('id') || 'p' + novoId(); localStorage.setItem('tel-id' + ESCOPO, pessoa); } catch (e) {}
    }
  }
  function gravarConsentimento() {
    try { localStorage.setItem('tel-consentimento' + ESCOPO, modoId); } catch (e) {}
    ligarIdentificacao();
  }

  // ---- configurações do projeto (aba Configurações do painel) ----
  // Só uma configuração válida autoriza o envio. O servidor filtra de novo.
  var cfg = { tempo: true, cliques: true, erros: true, velocidade: true, metas: true, identificar: 'off', estrito: false, conversoes: false };
  var cfgChegou = false, consentiuAntes = false;
  function configValida(c) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) return false;
    for (var k in cfg) if (typeof c[k] !== typeof cfg[k]) return false;
    return typeof c.visitante_dia === 'boolean' &&
      (c.identificar === 'off' || c.identificar === 'id' || c.identificar === 'impressao');
  }
  function aplicarConfig(c) {
    for (var k in cfg) cfg[k] = c[k];
    modoId = cfg.identificar === 'id' || cfg.identificar === 'impressao' ? cfg.identificar : '';
    cfgChegou = true;
    pendenciaSerializada = []; bytesPendentes = 0;
    if (consentiuAntes && modoId) { consentiuAntes = false; gravarConsentimento(); }
    if (lerConsentimento()) { if (!pessoa) ligarIdentificacao(); } else pessoa = '';
    if (fila && fila.length) enviar();   // o que esperava a configuração
  }
  // por projeto e servidor: dois projetos no mesmo domínio dividem o sessionStorage da aba
  var cfgGuardada = null, CHAVE_CFG = 'tel-config:' + projeto + '@' + COLETA;
  try { cfgGuardada = JSON.parse(sessionStorage.getItem(CHAVE_CFG) || 'null'); } catch (e) {}
  if (configValida(cfgGuardada)) aplicarConfig(cfgGuardada);
  else if (window.fetch) {   // sem configuração válida na aba: uma tentativa nesta página
    var limiteConfig = performance.now() + 1e4;
    fetch(COLETA + '?projeto=' + encodeURIComponent(projeto)).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (c) {
        if (performance.now() >= limiteConfig || !configValida(c)) return;
        try { sessionStorage.setItem(CHAVE_CFG, JSON.stringify(c)); } catch (e) {}
        aplicarConfig(c);
      }).catch(nada);
  }
  function permitido(ev, c) {
    var t = ev.tipo, d = ev.dados;
    if ((t === 'clique' || t === 'inventario' || t === 'campo') && !c.cliques) return false;
    if (t === 'erro' && !c.erros) return false;
    if ((t === 'goal' || t === 'etapa' || t === 'evento') && !c.metas) return false;
    if (t === 'goal' && !c.conversoes) delete d.ids;   // contato em hash só sai com as conversões ligadas no painel
    if (t === 'tempo') {
      if (!c.tempo && !c.velocidade) return false;
      if (!c.tempo) { delete d.ativo_s; delete d.rolagem; delete d.secoes; }
      if (!c.velocidade) { delete d.lcp; delete d.cls; delete d.inp; delete d.ttfb; delete d.carga; }
    }
    if (t === 'view' && c.estrito) { delete d.fuso; delete d.rede; d.idioma = String(d.idioma).slice(0, 2); }   // privacidade máxima
    return true;
  }
  // Outra aba revogou (ou limpou os dados do site): para de identificar aqui também; consentiu: liga.
  addEventListener('storage', function (e) {
    if (e.key !== null && e.key !== 'tel-consentimento' + ESCOPO) return;
    if (lerConsentimento()) { if (!pessoa) ligarIdentificacao(); } else pessoa = '';
  });

  // ---- envio em lote ----
  var fila = [], timer = 0, pag, contando = 0;   // contando: metas à espera do hash do contato (RM-02)
  var MAX_PENDENTES = 120, MAX_BYTES_PENDENTES = 64e3;
  var pendenciaSerializada = [], bytesPendentes = 0;
  function porPendente(ev) {
    var json, bytes;
    try { json = JSON.stringify(ev); bytes = new Blob([json]).size + 1; } catch (e) { return; }
    fila.push(ev); pendenciaSerializada.push({ json: json, bytes: bytes }); bytesPendentes += bytes;
    var envelope = new Blob([JSON.stringify({ s: sessao, e: [] })]).size - 1;   // a última vírgula não existe
    while (fila.length && (fila.length > MAX_PENDENTES || envelope + bytesPendentes > MAX_BYTES_PENDENTES)) {
      fila.shift(); bytesPendentes -= pendenciaSerializada.shift().bytes;
    }
  }
  function guardarPendencia() {
    // A cópia foi serializada na inclusão, antes de calcular o hash do contato.
    var eventos = pendenciaSerializada.map(function (ev) { return ev.json; }).join(',');
    guardar('pendente', '{"s":' + JSON.stringify(sessao) + ',"e":[' + eventos + ']}');
  }
  function enviar(saindo) {
    clearTimeout(timer); timer = 0;
    if (!cfgChegou) {
      if (saindo) guardarPendencia();
      return;
    }
    if (contando && !saindo) { timer = setTimeout(enviar, 1000); return; }
    fila = fila.filter(function (ev) { return permitido(ev, cfg); });   // o que estiver desligado nem sai do navegador
    mandar(fila); fila = []; guardar('pendente', '');
  }
  // até 60 eventos e 64.000 bytes por lote (os limites da coleta): lote grande (inventário de uma página cheia de
  // botões) vai em partes, senão o servidor recusava o lote inteiro e a meta que ia junto se perdia
  function mandar(lista) {
    while (lista.length) {
      var n = Math.min(lista.length, 60), lote, corpo;
      for (;;) {
        lote = { projeto: projeto, sessao: sessao, eventos: lista.slice(0, n) };
        if (pessoa) lote.pessoa = pessoa;
        corpo = JSON.stringify(lote);
        if (n < 2 || new Blob([corpo]).size <= 64e3) break;
        n = n >> 1;
      }
      lista.splice(0, n);
      if (new Blob([corpo]).size <= 64e3) postar(corpo);   // um evento sozinho acima do limite: o servidor recusaria
    }
  }
  function postar(corpo) {
    var foi = false;
    try { foi = navigator.sendBeacon && navigator.sendBeacon(COLETA, corpo); } catch (e) {}
    // sendBeacon e keepalive dividem uma cota de ~64 KB em trânsito: vários lotes cheios seguidos a estouram. Aí vai
    // por fetch comum, que não tem cota (só não sobrevive ao fechar a página, quando nada mais sobreviveria)
    if (!foi && window.fetch) fetch(COLETA, { method: 'POST', body: corpo, keepalive: true })
      .catch(function () { return fetch(COLETA, { method: 'POST', body: corpo }); }).catch(nada);
  }
  function por(tipo, dados) {
    var ev = { tipo: tipo, pv: pag.pv, caminho: pag.caminho, dados: dados || {} };
    if (!cfgChegou) { porPendente(ev); return; }
    fila.push(ev);
    if (!timer) timer = setTimeout(enviar, 5000);
  }

  // ---- de onde veio (na primeira página da visita; o servidor transforma em fonte/meio) ----
  function origem() {   // utm e clique de anúncio do endereço atual
    var p = new URLSearchParams(location.search), u = {};
    ['source', 'medium', 'campaign', 'content', 'term'].forEach(function (k) {
      var v = p.get('utm_' + k); if (v) u[k] = v.slice(0, 100);
    });
    var c = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'ttclid', 'twclid', 'li_fat_id', 'igshid', 'igsh', 'srsltid', 'yclid', 'epik']
      .filter(function (k) { return p.has(k); })[0] || '';
    return { utm: u, clid: c, camp: c + JSON.stringify(u) };
  }
  var o = origem(), utm = o.utm, clid = o.clid;
  var ref = '';
  try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) {}
  if (ref === location.hostname) ref = '';   // navegação dentro do próprio site

  // Visita = a aba, até 30 min parada ou outra campanha (utm/clique de anúncio)
  var camp = o.camp;
  sessao = lido('sessao'); inicio = +lido('inicio');
  if (!sessao || !inicio || Date.now() - lido('ultimo') > MEIA_HORA || camp != '{}' && camp != lido('camp')) novaVisita();
  if (camp != '{}') guardar('camp', camp);

  var largura = window.innerWidth || 0, toque = matchMedia('(pointer:coarse)').matches;
  var aparelho = {
    disp: largura < 768 ? 'celular' : toque && largura < 1200 ? 'tablet' : 'computador',
    nav: /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung'
      : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Outro',
    so: /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && toque) ? 'iOS'
      : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Outro',
    // qualidade estimada da conexão (4g = boa, mesmo no wi-fi); só Chrome/Edge/Android informam
    rede: (navigator.connection && navigator.connection.effectiveType) || undefined,
    idioma: navigator.language
  };
  try { aparelho.fuso = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) {}

  // ---- velocidade, no algoritmo do web-vitals (só para a página carregada de verdade) ----
  // ponytail: sem tratamento de voltar/avançar pelo cache (bfcache) nem pré-renderização; usar a lib web-vitals se precisar.
  var lcp = 0, cls = 0, janela = 0, janelaIni = 0, janelaUlt = 0, interacoes = {};
  var ocultaEm = document.visibilityState === 'hidden' ? 0 : Infinity, lcpParou = false;
  ['keydown', 'click'].forEach(function (t) { addEventListener(t, function () { lcpParou = true; }, { once: true, capture: true }); });
  function observar(tipo, fn, extra) {
    try {
      var o = { type: tipo, buffered: true };
      for (var k in extra) o[k] = extra[k];
      new PerformanceObserver(function (l) { l.getEntries().forEach(fn); }).observe(o);
    } catch (e) {}
  }
  // LCP: maior elemento pintado antes da primeira tecla/clique e antes de a aba sumir
  observar('largest-contentful-paint', function (e) { if (!lcpParou && e.startTime < ocultaEm) lcp = Math.round(e.startTime); });
  // CLS: maior "janela" de pulos (pulos a menos de 1 s um do outro, janela de até 5 s)
  observar('layout-shift', function (e) {
    if (e.hadRecentInput) return;
    if (janela && e.startTime - janelaUlt < 1000 && e.startTime - janelaIni < 5000) janela += e.value;
    else { janela = e.value; janelaIni = e.startTime; }
    janelaUlt = e.startTime;
    if (janela > cls) cls = janela;
  });
  // INP: pior resposta a um toque/clique/tecla (ignorando 1 a cada 50 interações, como o oficial)
  function interacao(e) { if (e.interactionId) interacoes[e.interactionId] = Math.max(interacoes[e.interactionId] || 0, e.duration); }
  observar('event', interacao, { durationThreshold: 40 });
  observar('first-input', interacao);
  function inp() {
    var d = Object.keys(interacoes).map(function (k) { return interacoes[k]; }).sort(function (a, b) { return b - a; });
    if (!d.length) return undefined;
    return Math.round(d[Math.min(d.length - 1, Math.floor((performance.interactionCount || d.length) / 50))]);
  }

  // ---- página aberta ----
  var CLICAVEL = 'a,button,[role=button],[data-tel],summary';
  function rotulo(el) {
    var t = el.getAttribute('data-tel') || (el.innerText || '').replace(/\s+/g, ' ').trim() ||
      el.getAttribute('aria-label') || el.getAttribute('title') || el.id || el.tagName.toLowerCase();
    return t.length > 60 ? t.slice(0, 60) + '…' : t;
  }
  function abrirPagina(primeira, nova) {
    pag = { pv: novoId(), caminho: location.pathname, ativo: 0, rolagem: 0, secoes: {}, primeira: primeira, vistos: {}, enviados: {}, campos: {} };
    var d = { titulo: document.title, largura: largura };
    for (var k in aparelho) d[k] = aparelho[k];
    if (primeira || nova) { d.ref = primeira ? ref : ''; d.utm = utm; d.clid = clid; }
    if (abrindo) { d.entrada = 1; abrindo = 0; }   // a view que abre a visita: o servidor confia nela, não na ordem de chegada
    por('view', d);
    observarClicaveis();
  }
  // "Ninguém clicou": só botão/link que apareceu na tela (metade visível); vai no fechamento, sem repetir.
  // ponytail: elemento criado depois só entra na próxima varredura (a cada 3 s de uso ativo).
  var vigia = window.IntersectionObserver && new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (!e.isIntersecting) return;
      vigia.unobserve(e.target);
      if (!e.target.closest('[data-telemetry-mask]')) pag.vistos[rotulo(e.target)] = 1;
    });
  }, { threshold: 0.5 });
  function observarClicaveis() {
    if (vigia) document.querySelectorAll(CLICAVEL).forEach(function (el) { vigia.observe(el); });
  }
  function fecharPagina() {
    medirRolagem();
    var d = { ativo_s: pag.ativo, rolagem: pag.rolagem, secoes: pag.secoes };
    if (pag.primeira) {
      var n = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
      d.lcp = lcp || undefined; d.cls = Math.round(cls * 1000) / 1000; d.inp = inp();
      d.ttfb = n ? Math.round(n.responseStart) : undefined;
      d.carga = n && n.loadEventEnd ? Math.round(n.loadEventEnd) : undefined;
    }
    var novos = Object.keys(pag.vistos).filter(function (k) { return !pag.enviados[k]; });
    if (novos.length) { novos.forEach(function (k) { pag.enviados[k] = 1; }); por('inventario', { alvos: novos.slice(0, 150) }); }
    por('tempo', d);   // "tempo" é acumulado: mandar de novo não duplica, o relatório usa o maior valor
    enviar(true);
    guardar('ultimo', ultimaMexida);
  }
  function lerPendencia() {
    try {
      var pendente = JSON.parse(lido('pendente') || 'null');
      if (pendente && pendente.s === sessao && Array.isArray(pendente.e)) {
        pendente.e.forEach(function (ev) {
          delete ev.dados.ids;
          if (cfgChegou) fila.push(ev);
          else porPendente(ev);
        });
      }
    } catch (e) {}
    guardar('pendente', '');
  }
  lerPendencia();
  abrirPagina(true);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', observarClicaveis);
  addEventListener('load', observarClicaveis);

  // Sites de uma página só: a rota muda sem recarregar.
  // Outra campanha no endereço (utm/clique de anúncio novo) abre outra visita, como numa página recarregada (auditoria S05).
  function trocouRota() {
    var o = origem(), nova = o.camp != '{}' && o.camp != lido('camp');
    if (location.pathname === pag.caminho && !nova) return;
    fecharPagina();
    if (nova) { novaVisita(); guardar('camp', o.camp); utm = o.utm; clid = o.clid; }
    abrirPagina(false, nova);
  }
  ['pushState', 'replaceState'].forEach(function (m) {
    var original = history[m];
    history[m] = function () { var r = original.apply(this, arguments); trocouRota(); return r; };
  });
  addEventListener('popstate', trocouRota);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { ocultaEm = Math.min(ocultaEm, performance.now()); fecharPagina(); }
  });
  addEventListener('pagehide', function (e) {
    fecharPagina();
    // Se o navegador guardar este documento, a próxima página ainda pode consumir a pendência.
    if (e.persisted && !cfgChegou) { fila = []; pendenciaSerializada = []; bytesPendentes = 0; }
  });
  addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    lerPendencia();
    if (cfgChegou && fila.length) enviar();
  });

  // ---- tempo ativo, rolagem e seções ----
  // 1 s por segundo visível com mexida nos últimos 30 s; a seção é a do meio da tela.
  var ultimaMexida = Date.now();
  ['mousemove', 'keydown', 'scroll', 'touchstart', 'click'].forEach(function (ev) {
    addEventListener(ev, function () {
      // 30 min parada: visita nova (direto)
      if (Date.now() - ultimaMexida > MEIA_HORA) { fecharPagina(); novaVisita(); abrirPagina(false); }
      ultimaMexida = Date.now();
    }, { passive: true, capture: true });
  });
  function medirRolagem() {
    var alto = document.documentElement.scrollHeight, tela = innerHeight;
    var r = alto <= tela ? 100 : Math.round((scrollY + tela) / alto * 100);
    if (r > pag.rolagem) pag.rolagem = Math.min(100, r);
  }
  addEventListener('scroll', medirRolagem, { passive: true });
  setInterval(function () {
    if (document.hidden || Date.now() - ultimaMexida > 30000) return;
    pag.ativo++;
    if (pag.ativo % 3 === 0) observarClicaveis();   // pega botões que surgiram depois (menus, listas carregadas)
    var meio = innerHeight / 2, els = document.querySelectorAll('[data-secao], section[id]');
    for (var i = els.length - 1; i >= 0; i--) {   // de trás pra frente: a seção mais interna ganha
      var r = els[i].getBoundingClientRect();
      if (r.top <= meio && r.bottom >= meio && r.height > 0) {
        var nome = els[i].getAttribute('data-secao') || els[i].id;
        pag.secoes[nome] = (pag.secoes[nome] || 0) + 1;
        break;
      }
    }
  }, 1000);

  // ---- cliques ----
  // Todo clique vai com a posição (mapa de calor); fora de botão/link vira "(fora de botão)".
  document.addEventListener('click', function (e) {
    var t = e.target, el = t && t.closest && t.closest(CLICAVEL), r = document.documentElement, u, x, v;
    // WhatsApp com data-tel-visita: o código vai no fim do texto (README). ponytail: "abrir em nova aba" sai sem ele
    // data-tel-href = o endereço do site; data-tel-gerado = o que o script pôs. Cada clique põe o código da visita
    // atual (nunca acumula); href diferente do gerado = o site trocou o link. Só WhatsApp; mascarado volta ao original.
    if (el && el.hasAttribute('data-tel-visita')) try {
      if (el.href != el.getAttribute('data-tel-gerado')) el.setAttribute('data-tel-href', el.href);
      v = el.getAttribute('data-tel-href'); u = new URL(v); x = u.searchParams.get('text');
      if (t.closest('[data-telemetry-mask]') || !/^(wa\.me|(api|web)\.whatsapp\.com)$/.test(u.hostname)) el.href = v;
      else { u.searchParams.set('text', (x ? x + '\n\n' : '') + (el.getAttribute('data-tel-visita') || 'Código da visita:') + ' ' + window.Telemetria.visita()); el.href = u.href; }
      el.setAttribute('data-tel-gerado', el.href);
    } catch (x) {}
    if (!t || !t.closest || t.closest('[data-telemetry-mask]')) return;
    var d = el ? { alvo: rotulo(el), tag: el.tagName.toLowerCase() } : { alvo: '(fora de botão)', tag: '' };
    // link para fora: só o domínio (wa.me, instagram.com) ou o tipo (tel, mailto), nunca o endereço inteiro
    if (el && el.tagName === 'A' && el.href) d.destino = /^(tel|mailto|sms):/.test(el.protocol) ? el.protocol.slice(0, -1)
      : el.hostname && el.hostname !== location.hostname ? el.hostname : undefined;
    if (e.detail) { d.x = Math.round(e.pageX / r.scrollWidth * 1000) / 10; d.y = Math.round(e.pageY); d.h = r.scrollHeight; }   // teclado: sem posição
    por('clique', d);
  }, true);

  // ---- campos de formulário: só o NOME do campo, nunca o que foi digitado ----
  // "foco" = a pessoa chegou ao campo (1x por página); "erro" = validação do navegador recusou (required, type=email…).
  function nomeCampo(el) { return el.getAttribute('data-tel') || el.name || el.id || el.type || el.tagName.toLowerCase(); }
  function campoDe(e) {
    var el = e.target;
    if (!el || !el.matches || !el.matches('input,select,textarea') || /^(hidden|submit|button|reset|image)$/.test(el.type) ||
        el.closest('[data-telemetry-mask]')) return null;
    var f = el.form;
    return { campo: nomeCampo(el), form: f ? f.getAttribute('data-tel') || f.getAttribute('name') || f.id || '' : '' };
  }
  document.addEventListener('focusin', function (e) {
    var c = campoDe(e);
    if (!c || pag.campos[c.campo]) return;
    pag.campos[c.campo] = 1; c.acao = 'foco'; por('campo', c);
  }, true);
  document.addEventListener('invalid', function (e) {   // não sobe na árvore: só a captura pega
    var c = campoDe(e), v = e.target.validity;
    if (!c) return;
    c.acao = 'erro';
    for (var k in v) if (k !== 'valid' && v[k] === true) { c.erro = k; break; }
    por('campo', c);
  }, true);
  // "envio" = o formulário foi enviado (o navegador só dispara depois de validar): o painel separa quem parou no
  // formulário de quem atingiu uma meta qualquer em outra página (auditoria F08)
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (!f || !f.getAttribute || f.closest('[data-telemetry-mask]')) return;
    por('campo', { campo: f.getAttribute('data-tel') || f.getAttribute('name') || f.id || 'formulario', form: f.getAttribute('data-tel') || f.getAttribute('name') || f.id || '', acao: 'envio' });
  }, true);

  // ---- conversões (RM-02): a mesma normalização e o mesmo hash do servidor (conversoes.ts) ----
  function sha(s) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)).then(function (b) {
      return [].map.call(new Uint8Array(b), function (x) { return (x + 256).toString(16).slice(1); }).join('');
    });
  }
  function idsDe(c) {
    var r = {}, e = String(c.email || '').trim().toLowerCase(), t = String(c.telefone || '').trim(), n = t.replace(/\D/g, ''), br = t[0] != '+' && n.slice(0, 2) != '00', p;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { p = e.split('@'); r.em = e; r.eg = /^(gmail|googlemail)\.com$/.test(p[1]) ? p[0].replace(/\+.*|\./g, '') + '@' + p[1] : e; }
    n = n.replace(/^0+/, ''); if (br && (n.length == 10 || n.length == 11)) n = '55' + n;
    if (n.length > 7 && n.length < 16) { r.ph = n; r.pg = '+' + n; }
    var ks = Object.keys(r);
    return Promise.all(ks.map(function (k) { return sha(r[k]); })).then(function (h) {
      var o = {}; ks.forEach(function (k, i) { o[k] = h[i]; }); return ks.length ? o : null;
    });
  }

  // ---- erros ----
  var erros = 0;
  addEventListener('error', function (e) {
    if (++erros > 10) return;
    var alvo = e.target;
    if (alvo && alvo !== window && (alvo.src || alvo.href)) {   // imagem, script ou css que não carregou
      por('erro', { msg: 'não carregou: ' + alvo.tagName.toLowerCase(), fonte: String(alvo.src || alvo.href).split('?')[0] });
    } else if (e.message) {
      por('erro', { msg: e.message, fonte: String(e.filename || '').split('?')[0].split('/').pop() + ':' + e.lineno });
    }
  }, true);
  addEventListener('unhandledrejection', function (e) {
    if (++erros > 10) return;
    por('erro', { msg: String(e.reason && e.reason.message || e.reason), fonte: 'promise' });
  });

  // props: até 10 campos de texto curto, número ou sim/não. NUNCA mande e-mail, nome, telefone ou CPF.
  window.Telemetria = {
    etapa: function (nome, ordem) { por('etapa', { nome: String(nome), ordem: ordem || 0, seg: Math.round((Date.now() - inicio) / 1000) }); },
    evento: function (nome, props) { por('evento', { nome: String(nome), props: props }); },
    // eid: a mesma meta reenviada (rede caiu depois de o servidor gravar) conta uma vez (auditoria D01)
    // contato ({ email, telefone }, opcional): só de quem aceitou o aviso do site. Vira hash aqui; o texto nunca sai
    goal: function (nome, props, contato) {
      var d = { nome: String(nome), props: props, eid: novoId() };
      function vai() { contando--; enviar(); }
      por('goal', d); contando++;   // na fila já: se a página fechar antes do hash, a meta sai sem ele
      if (!contato || local('semconversao') || !window.crypto || !crypto.subtle) return vai();
      idsDe(contato).then(function (ids) { if (ids) d.ids = ids; }).then(vai, vai);
    },
    // consentir/revogar: só com a identificação ligada (README "Reconhecer quem volta")
    consentir: function () {
      try { localStorage.removeItem('tel-semconversao' + ESCOPO); } catch (e) {}
      if (!cfgChegou) { consentiuAntes = true; return; }   // aplica quando a configuração chegar
      if (modoId) gravarConsentimento();   // identificação desligada: nada a consentir
    },
    // código da aba + "-dígito verificador", para o CRM (README "Ligar com o CRM")
    visita: function () { return sessao + '-' + digito(sessao); },
    revogar: function () {
      try { ['consentimento', 'id'].forEach(function (k) { localStorage.removeItem('tel-' + k + ESCOPO); localStorage.removeItem('tel-' + k); }); } catch (e) {}
      pessoa = ''; consentiuAntes = false;
      try { localStorage.setItem('tel-semconversao' + ESCOPO, '1'); } catch (e) {}   // nem contato em hash (RM-02)
    }
  };
})();
