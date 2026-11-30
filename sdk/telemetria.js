/* Telemetria — mede visitas, origem, tempo por página e por seção, cliques,
   erros e velocidade. Sem cookies e sem dados pessoais: não lê campos de
   formulário, não grava endereço com parâmetros e a sessão some ao fechar a aba.

   Uso (antes dos outros scripts da página):
     <script src="telemetria.js" data-projeto="meu-site"></script>
   Seções: <section id="..."> ou qualquer elemento com data-secao="nome".
   Nome fixo de um botão/link: data-tel="nome".
   Funil: Telemetria.etapa('escolheu-dia', 2)   Evento solto: Telemetria.evento('nome')
   Não contar suas visitas: abra o site uma vez com ?telemetria=off (volta com ?telemetria=on). */
(function () {
  'use strict';
  var COLETA = 'https://SEU-PROJETO.supabase.co/functions/v1/coletar';   // <- troque SEU-PROJETO pelo ID do seu projeto Supabase
  var nada = function () {};
  var script = document.currentScript;
  var projeto = script && script.getAttribute('data-projeto');
  if (!projeto || window.Telemetria) return;
  window.Telemetria = { etapa: nada, evento: nada };

  var q = new URLSearchParams(location.search), desligado = false;
  try {
    if (q.get('telemetria') === 'off') localStorage.setItem('telemetria-off', '1');
    if (q.get('telemetria') === 'on') localStorage.removeItem('telemetria-off');
    desligado = localStorage.getItem('telemetria-off') === '1';
  } catch (e) {}
  var ua = navigator.userAgent;
  if (desligado || navigator.webdriver || /bot|crawl|spider|slurp|headless|lighthouse|preview/i.test(ua)) return;

  function novoId() { return Math.random().toString(36).slice(2, 12) + Date.now().toString(36); }
  var sessao;
  try { sessao = sessionStorage.getItem('tel-sessao') || novoId(); sessionStorage.setItem('tel-sessao', sessao); }
  catch (e) { sessao = novoId(); }

  // ---- envio em lote ----
  var fila = [], timer = 0;
  function enviar() {
    clearTimeout(timer); timer = 0;
    while (fila.length) {
      var corpo = JSON.stringify({ projeto: projeto, sessao: sessao, eventos: fila.splice(0, 60) });
      var foi = false;
      try { foi = navigator.sendBeacon && navigator.sendBeacon(COLETA, corpo); } catch (e) {}
      if (!foi && window.fetch) fetch(COLETA, { method: 'POST', body: corpo, keepalive: true }).catch(nada);
    }
  }
  function por(tipo, dados) {
    fila.push({ tipo: tipo, pv: pv, caminho: location.pathname, dados: dados || {} });
    if (!timer) timer = setTimeout(enviar, 5000);
  }

  // ---- abertura da página ----
  var pv = novoId();
  var ref = '';
  try { ref = document.referrer ? new URL(document.referrer).hostname : 'direto'; } catch (e) {}
  if (ref === location.hostname) ref = '';   // navegação dentro do próprio site
  var largura = window.innerWidth || 0, toque = matchMedia('(pointer:coarse)').matches;
  var nav = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung'
    : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Outro';
  var so = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && toque) ? 'iOS'
    : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Outro';
  por('view', {
    titulo: document.title, ref: ref, utm: q.get('utm_source') || '',
    disp: largura < 768 ? 'celular' : toque && largura < 1200 ? 'tablet' : 'computador',
    nav: nav, so: so, largura: largura
  });

  // ---- tempo ativo, rolagem e seções ----
  // Conta 1 s quando a aba está visível e houve mexida nos últimos 30 s.
  // A seção do segundo é a que está no meio da tela.
  var ativo = 0, rolagem = 0, secoes = {}, ultimaMexida = Date.now();
  ['mousemove', 'keydown', 'scroll', 'touchstart', 'click'].forEach(function (ev) {
    addEventListener(ev, function () { ultimaMexida = Date.now(); }, { passive: true, capture: true });
  });
  function medirRolagem() {
    var alto = document.documentElement.scrollHeight, tela = innerHeight;
    var r = alto <= tela ? 100 : Math.round((scrollY + tela) / alto * 100);
    if (r > rolagem) rolagem = Math.min(100, r);
  }
  addEventListener('scroll', medirRolagem, { passive: true });
  setInterval(function () {
    if (document.hidden || Date.now() - ultimaMexida > 30000) return;
    ativo++;
    var meio = innerHeight / 2, els = document.querySelectorAll('[data-secao], section[id]');
    for (var i = els.length - 1; i >= 0; i--) {   // de trás pra frente: a seção mais interna ganha
      var r = els[i].getBoundingClientRect();
      if (r.top <= meio && r.bottom >= meio && r.height > 0) {
        var nome = els[i].getAttribute('data-secao') || els[i].id;
        secoes[nome] = (secoes[nome] || 0) + 1;
        break;
      }
    }
  }, 1000);

  // ---- velocidade (Web Vitals simplificado) ----
  // ponytail: CLS somado sem janelas de sessão e sem INP; usar a lib web-vitals se precisar do número oficial.
  var lcp = 0, cls = 0;
  try {
    new PerformanceObserver(function (l) { var e = l.getEntries(); lcp = Math.round(e[e.length - 1].startTime); })
      .observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver(function (l) { l.getEntries().forEach(function (e) { if (!e.hadRecentInput) cls += e.value; }); })
      .observe({ type: 'layout-shift', buffered: true });
  } catch (e) {}

  function fecharPagina() {
    medirRolagem();
    var n = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    por('tempo', {
      ativo_s: ativo, rolagem: rolagem, secoes: secoes,
      lcp: lcp || undefined, cls: Math.round(cls * 1000) / 1000,
      ttfb: n ? Math.round(n.responseStart) : undefined,
      carga: n && n.loadEventEnd ? Math.round(n.loadEventEnd) : undefined
    });
    enviar();
  }
  // "tempo" é acumulado: mandar de novo não duplica, o relatório usa o maior valor.
  document.addEventListener('visibilitychange', function () { if (document.hidden) fecharPagina(); });
  addEventListener('pagehide', fecharPagina);

  // ---- cliques e o que existe para clicar ----
  var CLICAVEL = 'a,button,[role=button],[data-tel],summary';
  function rotulo(el) {
    var t = el.getAttribute('data-tel') || (el.innerText || '').replace(/\s+/g, ' ').trim() ||
      el.getAttribute('aria-label') || el.getAttribute('title') || el.id || el.tagName.toLowerCase();
    return t.length > 60 ? t.slice(0, 60) + '…' : t;
  }
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest && e.target.closest(CLICAVEL);
    if (!el || el.closest('[data-telemetry-mask]')) return;
    por('clique', { alvo: rotulo(el), tag: el.tagName.toLowerCase() });
  }, true);

  // Uma vez por sessão e página: a lista do que está visível para clicar,
  // para o relatório mostrar o que ninguém clicou.
  addEventListener('load', function () {
    setTimeout(function () {
      var chave = 'tel-inv:' + location.pathname;
      try { if (sessionStorage.getItem(chave)) return; sessionStorage.setItem(chave, '1'); } catch (e) {}
      var alvos = {};
      document.querySelectorAll(CLICAVEL).forEach(function (el) {
        if (el.offsetParent !== null && !el.closest('[data-telemetry-mask]')) alvos[rotulo(el)] = 1;
      });
      por('inventario', { alvos: Object.keys(alvos) });
    }, 2000);
  });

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

  window.Telemetria = {
    etapa: function (nome, ordem) { por('etapa', { nome: String(nome), ordem: ordem || 0 }); },
    evento: function (nome) { por('evento', { nome: String(nome) }); }
  };
})();
