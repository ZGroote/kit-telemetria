/* Página de transparência da telemetria: escreve, em linguagem simples, o que este site mede, o que não mede,
   por quantos dias guarda e o modo atual, lendo a configuração real do projeto (a mesma que o telemetria.js lê).
   Nunca promete o que está desligado nem esconde o que está ligado.

   Uso (na página de privacidade do site, no mesmo domínio onde roda o telemetria.js):
     <div id="telemetria-transparencia"></div>
     <script src="transparencia.js" data-projeto="meu-site"
             data-endpoint="https://SEU-ID.supabase.co/functions/v1/coletar"
             data-contato="mailto:privacidade@seusite.com.br"></script>
   Sem o <div>, o texto entra logo depois do <script>. data-contato (opcional): e-mail ou link do encarregado. */
(function () {
  'use strict';
  var script = document.currentScript;
  if (!script) return;
  var projeto = script.getAttribute('data-projeto'), endpoint = script.getAttribute('data-endpoint');
  var contato = script.getAttribute('data-contato');
  var alvo = document.getElementById('telemetria-transparencia');
  if (!alvo) { alvo = document.createElement('section'); script.after(alvo); }
  if (!projeto || !endpoint) return console.warn('[telemetria] transparencia.js precisa de data-projeto e data-endpoint');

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
    p.append(h('span', off ? 'Suas visitas não estão sendo medidas neste navegador. '
      : 'Se preferir, suas visitas deixam de ser medidas neste navegador: '));
    p.append(botao(off ? 'Voltar a medir' : 'Não medir minhas visitas', function () {
      try { if (off) localStorage.removeItem('telemetria-off'); else localStorage.setItem('telemetria-off', '1'); } catch (e) {}
      p.replaceWith(escolhaMedir());
    }));
    return p;
  }
  // Revogar o reconhecimento: apaga as mesmas chaves que Telemetria.revogar() (as outras abas param pelo evento storage).
  function escolhaReconhecer() {
    var p = h('p');
    if (!guardado('tel-consentimento')) { p.textContent = 'Neste navegador, você não aceitou ser reconhecido.'; return p; }
    p.append(h('span', 'Neste navegador, você aceitou ser reconhecido. '));
    p.append(botao('Deixar de ser reconhecido', function () {
      try { localStorage.removeItem('tel-consentimento'); localStorage.removeItem('tel-id'); } catch (e) {}
      if (window.Telemetria) window.Telemetria.revogar();
      p.replaceWith(escolhaReconhecer());
    }));
    return p;
  }
  function blocoContato() {
    if (!contato) return null;
    var p = h('p', 'Dúvidas ou pedidos sobre seus dados: '), a = h('a', contato.replace(/^mailto:/, ''));
    a.href = contato;
    p.append(a);
    return p;
  }

  function montar(c) {
    var titulo = h('h2', 'Como medimos as visitas deste site');
    if (!c) {   // sem configuração: só o que vale em qualquer configuração
      alvo.replaceChildren(titulo,
        h('p', 'Não foi possível consultar agora a configuração da medição. Em qualquer configuração:'),
        lista(['Não guardamos seu endereço IP.', 'Não lemos nada que você digita nos formulários.']),
        escolhaMedir());
      var ct = blocoContato();
      if (ct) alvo.append(ct);
      return;
    }
    var medimos = [
      'Quais páginas são abertas e o título delas. O endereço é gravado sem os parâmetros, exceto as etiquetas de campanha (utm_*).',
      'De onde a visita veio: busca, rede social, anúncio, outro site ou link etiquetado.',
      'Tipo de aparelho, sistema, navegador, largura da tela, fuso horário e idioma do navegador e qualidade estimada da rede.'
    ];
    if (c.tempo) medimos.push('Quanto tempo a página fica aberta e em uso, até onde ela é rolada e quais partes aparecem na tela.');
    if (c.cliques) medimos.push('Onde as pessoas clicam e o texto dos botões e links clicados ou vistos. Nos formulários, só o nome dos campos alcançados, nunca o que foi digitado.');
    if (c.velocidade) medimos.push('A velocidade de carregamento e de resposta das páginas.');
    if (c.erros) medimos.push('Erros do site e arquivos que não carregaram.');
    if (c.metas) medimos.push('Ações que o site marca como importantes, como pedir um orçamento ou concluir uma compra.');
    if (c.visitante_dia) medimos.push('Um código do visitante do dia, para contar pessoas diferentes no mesmo dia (explicado abaixo).');

    var naoFazemos = [
      'Não usamos cookies. No seu navegador fica só o número da visita, apagado ao fechar a aba' +
        (c.identificar === 'id' ? '; um código para reconhecer você só é guardado se você aceitar.'
          : c.identificar === 'impressao' ? '; se você aceitar ser reconhecido, guardamos também esse aceite.' : '.'),
      'Não guardamos seu endereço IP.',
      'Não lemos nada que você digita nos formulários.'
    ];

    var modo = {
      off: 'Anônimo entre dias: não reconhecemos quem volta ao site em outro dia.',
      id: 'Reconhecendo só quem aceitou: se você aceitar, guardamos um código aleatório no seu navegador para reconhecer quando você voltar. Sem o seu aceite, nada disso acontece.',
      impressao: 'Reconhecendo só quem aceitou: se você aceitar, reconhecemos quando você volta por características do aparelho (como tela, fuso e fontes instaladas), sem guardar nada nele. Sem o seu aceite, nada disso acontece.'
    }[c.identificar] || 'Anônimo entre dias: não reconhecemos quem volta ao site em outro dia.';

    var partes = [titulo,
      h('p', 'Medimos o uso do site para melhorá-lo. Este texto é gerado a partir da configuração atual da medição: lista só o que está ligado agora.'),
      h('h3', 'O que medimos'), lista(medimos),
      h('p', 'Antes de gravar, e-mails, números longos (como CPF e telefone) e códigos que apareçam nesses textos são mascarados.'),
      h('h3', 'O que não fazemos'), lista(naoFazemos)];
    if (c.visitante_dia) partes.push(h('p', 'Para contar pessoas diferentes no mesmo dia sem cookie, o servidor calcula um código com o endereço IP, o navegador e um segredo sorteado todo dia. O IP não é gravado, e o segredo é apagado no dia seguinte: depois disso, ninguém, nem quem administra os dados, consegue ligar visitas de dias diferentes à mesma pessoa.'));
    if (c.guardar_dias > 0) partes.push(h('h3', 'Por quanto tempo guardamos'),
      h('p', 'As medições ficam guardadas por ' + c.guardar_dias + (c.guardar_dias === 1 ? ' dia' : ' dias') + ' e são apagadas automaticamente depois disso.'));
    partes.push(h('h3', 'Modo atual'), h('p', modo), h('h3', 'Suas escolhas'), escolhaMedir());
    if (c.identificar === 'id' || c.identificar === 'impressao') partes.push(escolhaReconhecer());
    var ct = blocoContato();
    if (ct) partes.push(ct);
    partes.push(h('p', 'Configuração consultada em ' + new Date().toLocaleString('pt-BR') + '.'));
    alvo.replaceChildren.apply(alvo, partes);
  }

  fetch(endpoint + '?projeto=' + encodeURIComponent(projeto))
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(montar, function () { montar(null); });
})();
