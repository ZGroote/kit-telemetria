/* Página de transparência da telemetria: escreve, em linguagem simples, o que este site mede, o que não mede,
   por quantos dias guarda e o modo atual, lendo a configuração real do projeto (a mesma que o telemetria.js lê).
   Nunca promete o que está desligado nem esconde o que está ligado.

   Uso (na página de privacidade do site, no mesmo domínio onde roda o telemetria.js):
     <div id="telemetria-transparencia"></div>
     <script src="transparencia.js" data-projeto="meu-site"
             data-endpoint="https://SEU-ID.supabase.co/functions/v1/coletar"
             data-contato="mailto:privacidade@seusite.com.br"></script>
   Sem o <div>, o texto entra logo depois do <script>. data-contato (opcional): e-mail ou link do encarregado.
   Idioma: português ou inglês, pelo navegador de quem visita (depois pelo lang da página; sem nenhum dos dois,
   português). data-idioma="pt" ou "en" fixa um deles. */
(function () {
  'use strict';
  var script = document.currentScript;
  if (!script) return;
  var projeto = script.getAttribute('data-projeto'), endpoint = script.getAttribute('data-endpoint');
  var contato = script.getAttribute('data-contato');
  var alvo = document.getElementById('telemetria-transparencia');
  if (!alvo) { alvo = document.createElement('section'); script.after(alvo); }
  if (!projeto || !endpoint) return console.warn('[telemetria] transparencia.js precisa de data-projeto e data-endpoint');

  var TEXTOS = {
    pt: {
      titulo: 'Como medimos as visitas deste site',
      semConfig: 'Não foi possível consultar agora a configuração da medição. Em qualquer configuração:',
      semIp: 'Não guardamos seu endereço IP.',
      semDigitado: 'Não lemos nada que você digita nos formulários.',
      semDigitadoConv: 'Não lemos o que você digita nos formulários. A exceção é o e-mail e o telefone que o próprio site nos entrega quando você envia um contato ou uma compra: eles viram um código, como explicado abaixo, e o texto não é guardado.',
      semGuardarDigitado: 'Não guardamos o que você digita nos formulários.',
      conversoesTitulo: 'Aviso aos anúncios',
      conversoes: 'Quando você envia um contato ou uma compra, o e-mail e o telefone que você informou viram um código (hash SHA-256) e esse código é enviado à Meta (Facebook e Instagram) ou ao Google, com o valor da compra, para os anúncios saberem que aquele contato ou compra aconteceu. À Meta vão também o endereço IP e o navegador usados nessa hora. Nós não guardamos o e-mail, o telefone, nem o código. Para isso não acontecer neste navegador, use "Não medir minhas visitas" abaixo. Se fecharmos um negócio com você, a compra pode ser informada do mesmo jeito; para não participar, fale com o contato no fim desta página.',
      paginas: 'Quais páginas são abertas e o título delas. O endereço é gravado sem os parâmetros, exceto as etiquetas de campanha (utm_*).',
      origem: 'De onde a visita veio: busca, rede social, anúncio, outro site ou link etiquetado.',
      aparelho: 'Tipo de aparelho, sistema, navegador, largura da tela, fuso horário e idioma do navegador e qualidade estimada da rede.',
      aparelhoEstrito: 'Tipo de aparelho, sistema, navegador, largura da tela e a língua do navegador (sem a região). Não medimos fuso horário nem qualidade da rede.',
      tempo: 'Quanto tempo a página fica aberta e em uso, até onde ela é rolada e quais partes aparecem na tela.',
      cliques: 'Onde as pessoas clicam e o texto dos botões e links clicados ou vistos. Nos formulários, só o nome dos campos alcançados, nunca o que foi digitado.',
      velocidade: 'A velocidade de carregamento e de resposta das páginas.',
      erros: 'Erros do site e arquivos que não carregaram.',
      metas: 'Ações que o site marca como importantes, como pedir um orçamento ou concluir uma compra.',
      visitanteDia: 'Um código do visitante do dia, para contar pessoas diferentes no mesmo dia (explicado abaixo).',
      semCookie: 'Não usamos cookies. Os eventos esperam uma configuração válida antes de sair do navegador. O número da visita, a configuração guardada e os eventos pendentes ficam na aba e são apagados ao fechá-la',
      semCookieId: '; um código para reconhecer você só é guardado se você aceitar.',
      semCookieImpressao: '; se você aceitar ser reconhecido, guardamos também esse aceite.',
      modoOff: 'Anônimo entre dias: não reconhecemos quem volta ao site em outro dia.',
      modoEstrito: 'Privacidade máxima: medimos o mínimo, não reconhecemos quem volta ao site em outro dia e não guardamos fuso horário nem qualidade da rede.',
      modoId: 'Reconhecendo só quem aceitou: se você aceitar, guardamos um código aleatório no seu navegador para reconhecer quando você voltar. Sem o seu aceite, nada disso acontece.',
      modoImpressao: 'Reconhecendo só quem aceitou: se você aceitar, reconhecemos quando você volta por características do aparelho (como tela, fuso e fontes instaladas), sem guardar nada nele. Sem o seu aceite, nada disso acontece.',
      intro: 'Medimos o uso do site para melhorá-lo. Este texto é gerado a partir da configuração atual da medição: lista só o que está ligado agora.',
      oQueMedimos: 'O que medimos',
      mascara: 'Antes de gravar, e-mails, números longos (como CPF e telefone) e códigos que apareçam nesses textos são mascarados.',
      oQueNao: 'O que não fazemos',
      sal: 'Para contar pessoas diferentes no mesmo dia sem cookie, o servidor calcula um código com o endereço IP, o navegador e um segredo sorteado todo dia. O IP não é gravado, e o segredo é apagado no dia seguinte: depois disso, esse código não serve para ligar visitas de dias diferentes à mesma pessoa, nem para quem administra os dados (a não ser pelo código da visita que você mesmo nos mande, explicado abaixo).',
      quantoTempo: 'Por quanto tempo guardamos',
      guardamos: function (d) { return 'As medições ficam guardadas por ' + d + (d === 1 ? ' dia' : ' dias') + ' e são apagadas automaticamente depois disso.'; },
      guardamosOrigem: function (d) { return 'Para saber qual divulgação trouxe clientes, guardamos por ' + d + ' dias só de onde cada visita veio (site anterior, campanha e página de entrada) e quais metas ela atingiu, sem nome, contato ou endereço IP; depois disso, isso também é apagado automaticamente.'; },
      codigoVisita: 'Cada visita tem um código. Se você nos chamar pelo WhatsApp ou por formulário, ele pode ir junto na mensagem, e aí o atendimento sabe de onde veio aquela visita e pode ligá-la ao seu contato, mesmo em dias diferentes.',
      modoAtual: 'Modo atual',
      escolhas: 'Suas escolhas',
      offSim: 'Suas visitas não estão sendo medidas neste navegador. ',
      offNao: 'Se preferir, suas visitas deixam de ser medidas neste navegador: ',
      voltarMedir: 'Voltar a medir',
      naoMedir: 'Não medir minhas visitas',
      naoAceitou: 'Neste navegador, você não aceitou ser reconhecido.',
      aceitou: 'Neste navegador, você aceitou ser reconhecido. ',
      deixar: 'Deixar de ser reconhecido',
      contato: 'Dúvidas ou pedidos sobre seus dados: ',
      consultada: 'Configuração consultada em '
    },
    en: {
      titulo: 'How we measure visits to this site',
      semConfig: 'We could not check the measurement settings right now. Under any settings:',
      semIp: 'We do not store your IP address.',
      semDigitado: 'We do not read anything you type into forms.',
      semDigitadoConv: 'We do not read what you type into forms. The exception is the email and phone the site itself hands us when you send a contact or a purchase: they become a code, as explained below, and the text is not stored.',
      semGuardarDigitado: 'We do not store what you type into forms.',
      conversoesTitulo: 'Telling the ad platforms',
      conversoes: 'When you send a contact or a purchase, the email and phone you gave become a code (SHA-256 hash), and that code is sent to Meta (Facebook and Instagram) or Google, with the purchase value, so the ads know that contact or purchase happened. Meta also receives the IP address and browser used at that moment. We do not store the email, the phone or the code. To stop this in this browser, use "Do not measure my visits" below. If we close a deal with you, the purchase may be reported the same way; to opt out, use the contact at the end of this page.',
      paginas: 'Which pages are opened and their titles. The address is stored without its parameters, except campaign tags (utm_*).',
      origem: 'Where the visit came from: search, social network, ad, another site or a tagged link.',
      aparelho: 'Device type, operating system, browser, screen width, the browser\'s time zone and language, and estimated network quality.',
      aparelhoEstrito: 'Device type, operating system, browser, screen width and the browser\'s language (without the region). We do not measure time zone or network quality.',
      tempo: 'How long the page stays open and in use, how far it is scrolled and which parts appear on screen.',
      cliques: 'Where people click and the text of the buttons and links clicked or seen. In forms, only the names of the fields reached, never what was typed.',
      velocidade: 'How fast pages load and respond.',
      erros: 'Site errors and files that failed to load.',
      metas: 'Actions the site marks as important, such as requesting a quote or completing a purchase.',
      visitanteDia: 'A visitor-of-the-day code, to count different people on the same day (explained below).',
      semCookie: 'We do not use cookies. Events wait for valid settings before leaving your browser. The visit number, saved settings and pending events stay in the tab and are deleted when you close it',
      semCookieId: '; a code to recognize you is stored only if you agree.',
      semCookieImpressao: '; if you agree to be recognized, we also store that agreement.',
      modoOff: 'Anonymous across days: we do not recognize who comes back to the site on another day.',
      modoEstrito: 'Maximum privacy: we measure the minimum, do not recognize who comes back to the site on another day, and do not store time zone or network quality.',
      modoId: 'Recognizing only those who agreed: if you agree, we store a random code in your browser to recognize you when you come back. Without your agreement, none of this happens.',
      modoImpressao: 'Recognizing only those who agreed: if you agree, we recognize you when you come back by characteristics of your device (such as screen, time zone and installed fonts), without storing anything on it. Without your agreement, none of this happens.',
      intro: 'We measure how the site is used in order to improve it. This text is generated from the current measurement settings: it lists only what is switched on now.',
      oQueMedimos: 'What we measure',
      mascara: 'Before anything is stored, e-mail addresses, long numbers (such as ID and phone numbers) and codes that appear in these texts are masked.',
      oQueNao: 'What we do not do',
      sal: 'To count different people on the same day without cookies, the server computes a code from the IP address, the browser and a secret drawn every day. The IP is not stored, and the secret is deleted the next day: after that, this code cannot link visits on different days to the same person, not even for whoever manages the data (except through a visit code you send us yourself, explained below).',
      quantoTempo: 'How long we keep it',
      guardamos: function (d) { return 'Measurements are kept for ' + d + (d === 1 ? ' day' : ' days') + ' and deleted automatically after that.'; },
      guardamosOrigem: function (d) { return 'To know which promotion brought customers, we keep for ' + d + ' days only where each visit came from (previous site, campaign and landing page) and which goals it reached, with no name, contact or IP address; after that, this is deleted automatically too.'; },
      codigoVisita: 'Each visit has a code. If you contact us by WhatsApp or a form, it may go along in the message, and then our team knows where that visit came from and can link it to your contact, even across different days.',
      modoAtual: 'Current mode',
      escolhas: 'Your choices',
      offSim: 'Your visits are not being measured in this browser. ',
      offNao: 'If you prefer, your visits will no longer be measured in this browser: ',
      voltarMedir: 'Measure again',
      naoMedir: 'Do not measure my visits',
      naoAceitou: 'In this browser, you have not agreed to be recognized.',
      aceitou: 'In this browser, you agreed to be recognized. ',
      deixar: 'Stop recognizing me',
      contato: 'Questions or requests about your data: ',
      consultada: 'Settings checked on '
    }
  };
  // Idioma: data-idioma; senão o primeiro do navegador que for pt ou en; senão o lang da página; senão português.
  var idioma = 'pt', pedidos = [script.getAttribute('data-idioma')].concat(navigator.languages || [navigator.language], document.documentElement.lang);
  for (var i = 0; i < pedidos.length; i++) {
    var p2 = String(pedidos[i] || '').slice(0, 2).toLowerCase();
    if (Object.prototype.hasOwnProperty.call(TEXTOS, p2)) { idioma = p2; break; }
  }
  var T = TEXTOS[idioma];
  alvo.lang = idioma === 'pt' ? 'pt-BR' : 'en';

  function h(tag, texto) {
    var el = document.createElement(tag);
    if (texto) el.textContent = texto;
    return el;
  }
  function lista(itens) {
    var ul = h('ul');
    itens.forEach(function (t) { ul.append(h('li', t)); });
    return ul;
  }
  function guardado(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function botao(texto, acao) {
    var b = h('button', texto);
    b.type = 'button';
    b.addEventListener('click', acao);
    return b;
  }

  // Desligar a medição neste navegador: a mesma chave que ?telemetria=off grava (telemetria.js).
  function escolhaMedir() {
    var p = h('p'), off = guardado('telemetria-off') === '1';
    p.append(h('span', off ? T.offSim : T.offNao));
    p.append(botao(off ? T.voltarMedir : T.naoMedir, function () {
      try { if (off) localStorage.removeItem('telemetria-off'); else localStorage.setItem('telemetria-off', '1'); } catch (e) {}
      p.replaceWith(escolhaMedir());
    }));
    return p;
  }
  // Revogar o reconhecimento: apaga as mesmas chaves que Telemetria.revogar() (as outras abas param pelo evento storage).
  function escolhaReconhecer() {
    var p = h('p');
    if (!guardado('tel-consentimento')) { p.textContent = T.naoAceitou; return p; }
    p.append(h('span', T.aceitou));
    p.append(botao(T.deixar, function () {
      try { localStorage.removeItem('tel-consentimento'); localStorage.removeItem('tel-id'); } catch (e) {}
      if (window.Telemetria) window.Telemetria.revogar();
      p.replaceWith(escolhaReconhecer());
    }));
    return p;
  }
  function blocoContato() {
    if (!contato) return null;
    var p = h('p', T.contato), a = h('a', contato.replace(/^mailto:/, ''));
    a.href = contato;
    p.append(a);
    return p;
  }

  function montar(c) {
    var titulo = h('h2', T.titulo);
    if (!c) {   // sem configuração: só o que vale em qualquer configuração
      alvo.replaceChildren(titulo, h('p', T.semConfig), lista([T.semIp, T.semGuardarDigitado]), escolhaMedir());
      var ct = blocoContato();
      if (ct) alvo.append(ct);
      return;
    }
    var medimos = [T.paginas, T.origem, c.estrito ? T.aparelhoEstrito : T.aparelho];
    if (c.tempo) medimos.push(T.tempo);
    if (c.cliques) medimos.push(T.cliques);
    if (c.velocidade) medimos.push(T.velocidade);
    if (c.erros) medimos.push(T.erros);
    if (c.metas) medimos.push(T.metas);
    if (c.visitante_dia) medimos.push(T.visitanteDia);

    var naoFazemos = [
      T.semCookie + (c.estrito ? '.' : c.identificar === 'id' ? T.semCookieId : c.identificar === 'impressao' ? T.semCookieImpressao : '.'),
      T.semIp, c.conversoes ? T.semDigitadoConv : T.semDigitado
    ];
    var modo = c.estrito ? T.modoEstrito : c.identificar === 'id' ? T.modoId : c.identificar === 'impressao' ? T.modoImpressao : T.modoOff;

    var partes = [titulo, h('p', T.intro), h('h3', T.oQueMedimos), lista(medimos), h('p', T.mascara), h('h3', T.oQueNao), lista(naoFazemos)];
    if (c.visitante_dia) partes.push(h('p', T.sal));
    if (c.guardar_dias > 0) partes.push(h('h3', T.quantoTempo), h('p', T.guardamos(c.guardar_dias)));
    var da = Number(c.guardar_atribuicao_dias);   // número estranho vindo da coleta: não aparece
    if (Number.isInteger(da) && da > 0) partes.push(h('p', T.guardamosOrigem(da)));
    if (c.conversoes) partes.push(h('h3', T.conversoesTitulo), h('p', T.conversoes));
    partes.push(h('p', T.codigoVisita));   // vale mesmo sem a retenção: o código vai no WhatsApp de qualquer jeito
    partes.push(h('h3', T.modoAtual), h('p', modo), h('h3', T.escolhas), escolhaMedir());
    if (!c.estrito && (c.identificar === 'id' || c.identificar === 'impressao')) partes.push(escolhaReconhecer());
    var ct = blocoContato();
    if (ct) partes.push(ct);
    partes.push(h('p', T.consultada + new Date().toLocaleString(alvo.lang) + '.'));
    alvo.replaceChildren.apply(alvo, partes);
  }

  fetch(endpoint + '?projeto=' + encodeURIComponent(projeto))
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(montar, function () { montar(null); });
})();
