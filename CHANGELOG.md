# Histórico de mudanças

Formato inspirado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Cada mudança diz o que pede de quem
já usa o kit (passo a passo: README, seção 9, "Atualizar para uma versão nova do kit"):

- **[migração]** rode as migrações novas (`npx supabase db push`, ou cole no SQL Editor só as que faltam, em ordem);
- **[funções]** publique `coletar` e `relatorio` de novo;
- **[JS]** troque o `telemetria.js` dos sites e/ou o `painel/index.html` (a etiqueta diz qual).

Sem etiqueta: nada a fazer em quem já usa (documentação, exemplos, testes).

## Não lançado

- **[migração] [funções] [JS]** `20270105000000_reconciliacao.sql` mostra as partes de visitas e metas, a origem e as datas conferidas do investimento e o aviso de conta não identificada. Uma decisão de vínculo alcança pendências anteriores aos sete dias na próxima importação, dentro do limite de recuperação.
- **[migração] [funções] [JS]** A mesma migração da versão em desenvolvimento inclui o total de erros, a reconciliação financeira por visão e o aviso do gasto com vínculo decidido fora da janela de importação. O total de visitas no funil por entrada inclui a linha das demais páginas.

- **[migração] [funções] [JS]** `20270106000000_decisoes_anuncios.sql` permite atribuir ou ignorar anúncios sem candidata na aba Campanhas. A ação fica registrada e o gasto ignorado aparece na prova financeira. É possível desfazer a decisão.

**Para atualizar a partir da 2.2:** [migração] `20261213000000_alertas_campanhas.sql`, `20261214000000_anuncios.sql`, `20261215000000_serie_anterior.sql`, `20261216000000_amostras_vitais.sql`, `20261217000000_cobertura_gasto.sql`, `20261218000000_identidade_campanha.sql`, `20261219000000_entrada_e_metas.sql` `20261220000000_funil_e_mapa.sql`, `20261221000000_ultimo_evento.sql`, `20261222000000_religar_anuncio.sql`, `20261223000000_campanhas_leitura_unica.sql`, `20261224000000_funil_declarado.sql`, `20261225000000_lista_visitas.sql`, `20261226000000_base_do_funil_e_envio.sql`, `20261227000000_meta_uma_vez.sql`, `20261228000000_chave_espacos.sql`, `20261229000000_conversoes.sql`, `20261230000000_relatorio_linear.sql`, `20261231000000_relatorio_sem_jit.sql`, `20270101000000_investimento_diario.sql`, `20270102000000_gasto_pendente_vinculo.sql`, `20270103000000_progressao_funil.sql`, `20270104000000_filtro_caminho.sql`, `20270105000000_reconciliacao.sql` e `20270106000000_decisoes_anuncios.sql` · [funções] `coletar` e `relatorio` · [JS] `telemetria.js` e `painel/index.html`. Investimento por dia, origem, plataforma e conta no banco, com rateio em centavos e ROAS indisponível quando faltam dias na safra. A conferência legada é preservada, dias com gasto digitado e importado suspendem o ROAS e o aviso mostra até 31 datas. O funil separa alcance de progressão, com taxas entre passos e encerramento pela sequência completa. Com `funil_base`, `funil_transicoes.elegiveis` e `avancos` contam a progressão até a origem e até o destino, `sem_avanco` é a diferença (inclui ordem desconhecida) e `sem_anterior` é o alcance do destino fora da progressão. `entradas_funil.sessoes` inclui todas as visitas do grupo, mesmo sem etapa, e `funil_sequencia.visitas` vale a base quando só há a abertura do site.

### Adicionado
- [JS: `painel/index.html`] **Fórmulas com vários passos** no Meu painel: até seis indicadores na mesma conta, como (WhatsApp + orçamento) ÷ visitas, e número fixo para multiplicar ou dividir. O editor confere as unidades e explica por que uma conta não vale; divisor zero ou dado ausente mostra o motivo no lugar do número. O objetivo do cartão agora diz que é só visual e aponta para os Alertas do servidor. O JSON de um painel com essas fórmulas sai com `versao: 4`.
- [JS: `painel/index.html`] **Mais gráficos e tabelas** no Meu painel: o ranking pode ser barras, composição, volume × conversão ou tabela (com colunas, ordem e até 50 linhas), só nas formas que os dados sustentam; o funil ganha o modo em sequência (quem avançou de um passo para o outro); e os gráficos têm **Ver valores**, com CSV. O JSON de um painel que usa isso sai com `versao: 3`. De quebra, a rosca de Dispositivos deixa de repetir a cor em cartões com destaque violeta.
- [JS: `painel/index.html`] **Recorte por cartão** no Meu painel: um cartão pode ter período, página, fonte e aparelho próprios (por exemplo, WhatsApp só do Instagram nos últimos 7 dias); o resto segue o topo, e o recorte que vale fica escrito no cartão, no papel e na importação. Não vale para campanhas. Cada recorte diferente é uma consulta a mais, até 6 por painel. O JSON de um painel com recorte sai com `versao: 2`, que painéis anteriores recusam em vez de mostrar outro número.
- [JS: `painel/index.html`] **Telas**: o botão no menu escolhe a tela que abre primeiro (inclusive Meu painel), a ordem e quais ficam no menu, por site e só no navegador. As telas de fora continuam abrindo pela lista ou por link, e Voltar ao padrão desfaz. Sem escolha, nada muda.
- [JS: `painel/index.html`] **Segmentos**: Salvar filtros guarda a combinação de página, fonte e aparelho com um nome, e a lista Segmentos liga de novo com uma escolha (por site, só no navegador; o período não entra). Aba **Comparar** (`#comparar`): dois períodos à escolha, cada um com os filtros do topo, todo o site ou um segmento; mostra resumo, metas e fontes lado a lado, com a duração, os filtros usados e os dias incompletos de cada lado, também no CSV. Durações diferentes comparam contagens pela média por dia, e menos de 30 observações não viram alta nem queda. Funciona com servidores anteriores.
- [funções] [JS: `painel/index.html`] **Comparar sites**, na aba Comparar, para quem tem mais de um site na chave: visitas, contatos, contatos por visita, investimento e custo por contato de cada um, nos mesmos dias. O que não dá para comparar aparece com o motivo (gasto não conferido, contatos não medidos), moedas diferentes ficam em tabelas separadas, e a última coluna diz quais metas cada site conta como contato (`contatos_metas`, novo em `campanhas=1`; com servidor anterior, "não informado").
- [migração] [funções] [JS: `painel/index.html`, `sdk/telemetria.js`, `sdk/transparencia.js`] **Conversões para a Meta e o Google**, opcionais e desligadas por padrão: contato e compra do site (`Telemetria.goal(nome, props, { email, telefone })`) e negócio fechado do CRM (`email` e `telefone` no `negocio=1`) vão à Conversions API e à Data Manager API com o contato em hash SHA-256, uma vez cada. Nem o contato nem o hash são gravados. Chaves em `META_CONVERSOES` e `GOOGLE_CONVERSOES`; o painel mostra enviadas, recusadas e o último erro; a página de transparência explica o envio; `revogar()` para. O script passou de 10 KB (limite do teste agora 11 KB).
- [JS: `painel/index.html`] Aba **Meu painel** (`#painel`): monte o próprio painel com cartões (indicador com objetivo, evolução diária, ranking, funil por alcance, fórmula de dois indicadores, pontos de atenção, aparelhos, receita atribuída e nota), arraste ou setas para reorganizar, temas, marca, logotipo e capa. Até 12 painéis por projeto, salvos neste navegador; exporta e importa layout em JSON (validado: lista de cartões, nunca código; sem chaves nem medições). Modelos de loja, serviços e imobiliária em `modelos/`; guia em `docs/EDITOR.md`. ROAS e custo por ganho são os do servidor, e a fórmula não os recria. A demonstração guarda as preferências à parte dos projetos conectados.
- [migração] [JS: `painel/index.html`] Essencial com o gráfico das visitas por dia contra o período anterior (o relatório passa a mandar `por_dia_anterior`; até ontem, porque hoje ainda está incompleto) e **Pontos de atenção**: maior queda do funil, campo de formulário que piorou, página lenta, erros, conversão em queda e campanha com investimento sem contato, só com base mínima e com o link para a aba onde investigar.
- [funções] [JS: `painel/index.html`] Aba Campanhas redesenhada: indicadores em linha (investimento, receita atribuída, contatos, negócios ganhos, custo por contato, retorno), com os selos Base pequena e Em maturação no próprio retorno e a maturação ao lado; investimento × receita e retorno por campanha; cobertura da atribuição; com base pequena, a campanha de maior retorno aparece como "maior retorno observado"; e a sincronização do gasto dos anúncios (o `campanhas=1` passa a mandar `anuncios`).
- [JS: `painel/index.html`] Origem e público com volume × conversão das fontes; Qualidade com a régua das faixas em cada Web Vital e as páginas que mais precisam de atenção; mapa de calor com intensidade, transparência do fundo e a contagem de cliques.
- [JS: `painel/index.html`] Tabelas ordenáveis (clique no título; o total fica no fim e o CSV sai na ordem original), painel mais largo no computador (até 1440 px) e paleta nova, com contraste de texto de 4,5:1 nos dois temas.
- [migração] [funções] [JS: `painel/index.html`] Investimento puxado do Meta Ads e do Google Ads: com as contas nos segredos (`META_ANUNCIOS`, `GOOGLE_ANUNCIOS` e as credenciais do Google), o kit lê o gasto diário de cada campanha (últimos 7 dias, a cada 6 h e no "Puxar agora" das Configurações) e lança como investimento, casando pelo `utm_campaign`. Corrige quando a plataforma ajusta o valor, não lança por cima de investimento digitado à mão e recusa conta em outra moeda. Só lê: nada sai do kit.
- [migração] [funções] Alertas de campanha, no mesmo webhook dos outros: campanha com investimento e nenhuma visita (link sem etiqueta), campanha com visitas e nenhum contato quando o resto do site torna zero improvável (5% ou menos), e receita atribuída menor que o investimento numa safra madura com 30 negócios ganhos ou mais. Usam a mesma conta da aba Campanhas. Sem dado para julgar (origem parcial, CRM sem confirmação), não avisam e não dão o problema por resolvido.
- [JS: `painel/index.html`] Topo do painel no celular em 2 linhas: site e ⋮ (Atualizar, Configurações, Como funciona, idioma), período e Filtros (página, fonte, aparelho), que mostra quantos estão ligados. As gavetas fecham ao tocar fora ou com Esc. No computador o topo fica como estava.
- [JS: `painel/index.html`] Resumo personalizável na aba Essencial: Personalizar escolhe os números que aparecem (os 6 de sempre, taxa de conversão, LCP, INP, CLS, erros no site e cada meta). Fica salvo por site, neste navegador; Voltar ao padrão desfaz.
- [JS: `painel/index.html`] Manual da aba Campanhas explica o resumo e o Imprimir / PDF.
- Documentação conferida com o que o kit faz hoje: README (aba Campanhas, alertas, aplicativo e `.rpm`, primeiros passos, chave de leitura por projeto e como revogar), `docs/api.md` (chave de leitura, `campanhas=1`, 403), ROADMAP e SECURITY (aplicativo no escopo). ROADMAP ganhou conversões para a Meta e o Google (opcional) e guia de instalação em vídeo.

- [migração] [JS: `painel/index.html`] O painel mostra o **Último evento recebido** do projeto, mesmo fora do período escolhido: separa "a coleta chega" de "não houve visita neste período". Começo rápido (português e inglês) com o cadastro dos endereços do site, a conferência da primeira visita e os próximos passos (meta, primeiro link, negócio fictício em projeto separado).

- `examples/monitorar`: avisa também quando nenhum site manda nada há mais de 24 horas (coleta parada: alertas e importação de gasto param junto), mesmo com sites de pouca visita, e diz o último evento de cada site silencioso. README, seção 9: rotina de operação com os quatro sinais (último evento, monitor externo, sincronização do gasto e dias não conferidos).

- `servidor/conferir.sql`: impressão digital do banco (contagens, receita, investimento, configurações, campanhas, vínculos e permissões, sem dado de visita) para conferir uma restauração. README: restaurar em outra máquina e reversão antes de atualizar. O CI restaura o backup num Postgres novo e confere a impressão e o relatório com a mesma chave.
- Mudar entre Supabase e VPS nos dois sentidos (README, 3E): dump só dos dados, instalação nova no destino e `servidor/esvaziar.sql`, que tira os projetos de exemplo e recusa um banco com visitas ou negócios. O CI faz Supabase → VPS → Supabase e confere `conferir.sql` e o relatório nas três; o `conferir.sql` deixa de contar o `_migracoes` da VPS.
- [JS: `painel/index.html`] Mapa de calor mais fácil de ler: na demonstração o fundo é uma página fictícia desenhada, com os botões onde caem os pontos (antes, só pontos soltos); abaixo do mapa, a lista do que foi clicado naquela página, em texto; a nota explica por que o fundo pode ficar em branco (o site proíbe ser aberto dentro de outra página); o mapa rola pelo teclado.
- Teste de leitura mais perto do uso real: páginas com audiência desigual, um ano de histórico, dois sites vizinhos na mesma tabela e atribuição ligada. Mede também filtros seletivos, um ano, pedidos misturados ao mesmo tempo, os planos das consultas de base e o custo de gravar mil eventos com os índices de hoje, e confere que os vizinhos não entram no relatório.
- Painel organizado por responsabilidade, ainda num arquivo só e sem etapa de build: a parte 1 (`<script id="puras">`) junta as funções puras (idioma, formatação, datas, endereço da API, gasto sem prova, planilha de negócios e QR code), testadas direto no Node pelo novo `teste-puras.mjs`, que também recusa página, rede ou armazenamento nesse bloco; a parte 2 tem seções marcadas (cliente da API, estado da consulta, relatório, mapa, links, demonstração, configurações, campanhas, Meu painel). Nada muda para quem usa.
- [JS: `painel/index.html`] No celular, a linha do período na Visão geral dizia "hoje ainda parcial (até 21:12); os dias anteriores estão encerrados" quando o período terminava hoje (o padrão) e ocupava 3 linhas, empurrando a ação recomendada para fora da primeira tela. Agora: "hoje parcial, até 21:12". O teste fixa o relógio nesse caso, em vez de depender da hora em que roda. O link da faixa da demonstração ganhou área de toque de 24 px sem mudar a altura da faixa.
- Ensaio do piloto (`teste-piloto.mjs`, no `npm test` e no CI): uma campanha conhecida da Meta (simulada) até o retorno e o alerta, num Postgres em memória com as migrações e o código das funções. Cobre a Meta fora do ar (nada lançado, sem retorno nem alerta), a volta (dia sem gasto conferido como zero), a correção de um dia (substitui, histórico guardado), o mesmo negócio recebido duas vezes e pela planilha (conta uma), o alerta que repete até o webhook aceitar e o painel com API anterior à cobertura do gasto. Para isso, a tabela de campanhas e os alertas de campanha da coleta foram para `_shared/campanhas.ts`, sem mudar o comportamento.

- `teste.mjs`: matriz de rotas × chaves (sem chave, chave errada, chave do CRM, leitura de outro projeto, inclusive o mapa) e a configuração pública sem nenhuma chave. README: como trocar a chave do CRM e onde as chaves nunca aparecem.

- `docs/api.md`: parâmetro `mapa`, `ultimo` na lista de sites, cabeçalho `x-chave-tipo`, tabela "Por que um campo vem vazio" e a seção "O caminho de uma venda" (do código no WhatsApp ao negócio, à campanha e à receita, com o SQL que o `teste-sql.mjs` roda). README: comparação com outros produtos mais precisa e datada. AGENTS.md: o que cada teste novo garante e o que fazer ao criar migração ou rota.

### Mudado
- [funções] [JS: `painel/index.html`] Entrada com rótulos visíveis (endereço e chave), Conectar, demonstração e instalar; "Lembrar neste dispositivo" (desmarcado, a chave fica só na aba) e "Sair e esquecer a chave". Erros separados: sem conexão, chave incorreta, sem permissão, nenhum site cadastrado (com "Cadastrar site") e nenhuma visita no período. Com chave de leitura, o painel mostra "Somente leitura" e esconde Configurações (o relatório passa a mandar `x-chave-tipo` e a aceitar `mapa` dessa chave; o painel novo continua abrindo num servidor anterior).
- [JS: `painel/index.html`] Abas renomeadas e reordenadas: Visão geral, Campanhas, Conversão, Audiência, Páginas, Saúde do site, Mapa de calor e Meu painel. Os endereços antigos (`#essencial`, `#origem`, `#conteudo`, `#qualidade`) continuam. No celular, barra fixa embaixo com Início, Campanhas, Conversão e Mais; voltar a uma aba devolve a rolagem em que ela estava.
- [JS: `painel/index.html`] Visão geral abre com um destaque: o indicador principal escolhido por site, a comparação com as datas escritas (hoje marcado como parcial) e a ação recomendada, sem rolar a 390 × 844 e 1366 × 768. Pontos de atenção da mesma página viram um só.
- [JS: `painel/index.html`] Configurações por tarefa (Coletar dados, Divulgar, Trazer gastos, Trazer vendas), com o rascunho preservado ao fechar, opções técnicas recolhidas, Salvar com nome específico e volta à rolagem de origem.
- [JS: `painel/index.html`] "Criar link ou QR" em Campanhas e Audiência; o link criado mostra destino, teste e se o curto já está no ar. "Importar negócios" na aba Campanhas e planilha de exemplo.
- [JS: `painel/index.html`] Nomes que dizem o que contam: "Visitantes por dia, somados", "Visitas com alguma meta" e "Visitas com ação de contato". Corpo de 16 px e notas de 14 px.
- [JS: `painel/index.html`] Conversão com Volume e taxa separados; Saúde do site abre pelo resumo por página com o sintoma em palavras; Audiência com o gráfico diário junto da tabela; Páginas mostra a página escolhida e o link para o mapa dela.
- [JS: `painel/index.html`] CSV com projeto, período e filtros na primeira linha; demonstração marcada como dados fictícios no CSV e no papel; a faixa da demonstração não fica sozinha na 1ª folha.
- [JS: `painel/index.html`] Demonstração coerente: exemplo fixo de 30 dias (período e filtros desligados), metas que cabem no total e modo "reconhece quem volta".
- [JS: `painel/index.html`] Meu painel mostra a definição de cada indicador (também em cartão renomeado) e avisa que os painéis ficam só no navegador.

### Corrigido
- [migração] O filtro de caminho protege contra a troca para um plano que repete a busca por sessão quando `work_mem` é baixa. As medições das funções completas `relatorio` e `relatorio_mapa` ficaram sem ganho demonstrado.
- [migração] [funções] [JS: `painel/index.html`] A identificação por plataforma, conta e ID externo independe da ordem dentro da janela importada. ID novo com UTM já ocupada fica pendente de vínculo. O gasto entra no total e suspende o ROAS do período e das campanhas afetadas até resolver o vínculo e reimportar.
- [JS: `painel/index.html`] No celular, o botão Mais da barra de baixo tinha 26 px de largura; agora tem a dos vizinhos.
- [JS: `painel/index.html`] Em telas estreitas, um filtro de nome comprido na aba Comparar fazia a página passar da largura da tela.
- [JS: `painel/index.html`] Revisão visual de 320 a 1440 px, nos dois temas. No tema escuro, o link da ação recomendada e os de ajuda das Configurações ficavam quase invisíveis. No papel, quem usa o tema escuro podia ter texto cinza-claro, e as barras de investimento × receita não saíam.
- [JS: `painel/index.html`] No celular, o campo com foco pelo teclado ficava atrás da barra de baixo, nomes compridos empurravam os números para fora das tabelas, e Campanhas e Configurações passavam da largura a 320 px. Listas e mapa ganharam nome para leitor de tela.
- [JS: `painel/index.html`] Em inglês, as datas do Destaque do período saíam em dia/mês; agora seguem mês/dia, como no resto do painel.
- [migração] Relatório lento com muitas visitas: a partir da `20261224000000_funil_declarado.sql` e da `20261226000000_base_do_funil_e_envio.sql`, o dobro de visitas levava o quádruplo do tempo (60 mil eventos: de 0,4 s para 11 s). Quem aplicou essas duas deve aplicar também a `20261230000000_relatorio_linear.sql` e a `20261231000000_relatorio_sem_jit.sql` (sem a segunda, o PostgreSQL 17 pode compilar a consulta a cada pedido). Os números não mudam.
- [servidor] `conferir.sql` compara também o conteúdo de cada tabela (uma soma dos resumos das linhas, sem mostrar nenhum valor). Antes, trocar o caminho de 50 visitas passava, porque a contagem era a mesma (auditoria de 20/12, O03).
- [migração] Chave da campanha igual no painel e no banco também com espaços especiais (o espaço que não quebra, o fino e outros). Antes "a b" com um deles virava "a-b" num lado e "a b" no outro, e a utm não achava a campanha (auditoria de 20/12, D02).
- [JS: `sdk/telemetria.js`] Quem sai da página antes de a configuração chegar (conexão lenta) não perde mais a meta e o tempo dela: na saída continua indo só a abertura de página, e o resto fica na aba e sai na página seguinte da mesma visita, já filtrado pela configuração. Fechar a aba descarta. A busca da configuração cortada pela própria saída também não vale mais como falha do servidor (auditoria de 20/12, S09).
- [JS: `sdk/telemetria.js`] Dois projetos no mesmo site não dividem mais a visita, o código do visitante nem o consentimento: as chaves no navegador levam o projeto e o servidor. O consentimento e o código guardados pelo script anterior passam para o projeto na primeira leitura, então quem já consentiu continua reconhecido (auditoria de 20/12, S07).
- [JS: `sdk/telemetria.js`] Site de uma página só: uma campanha nova no endereço durante a navegação (sem recarregar) abre outra visita com essa origem, como numa página recarregada. Antes a visita seguia com a campanha da entrada (auditoria de 20/12, S05).
- [migração] [JS: `sdk/telemetria.js`] Meta reenviada conta uma vez. Cada meta leva um código aleatório (`eid`) e a cópia com o mesmo código não é gravada; antes, duas cópias da mesma meta de R$ 200 somavam R$ 400. Meta sem código (script antigo) entra como antes (auditoria de 20/12, D01).
- [migração] [JS: `sdk/telemetria.js`] Funil e formulário com a população explícita. O funil só conta etapas de visitas com página aberta no período, como o resumo (uma visita aberta 1 s antes do início fechava a sequência sem estar na base). O script manda o envio do formulário; numa página com envio registrado, "pararam aqui" é quem não enviou depois do último campo, e uma meta em outra página (um clique no WhatsApp) não apaga mais a parada. Página sem envio registrado continua com a regra da meta (auditoria de 20/12, F07 e F08).
- [funções] [JS: `painel/index.html`] Aba Campanhas: um período que inclui hoje para ontem. O gasto de hoje só chega amanhã, e a receita de hoje subia o retorno sem o custo dela (de 0,86 para 1,00 no ensaio). Visitas, receita e gasto param no mesmo dia, e o painel avisa (auditoria de 20/12, R09).
- [servidor] Servidor próprio (`servidor/`): uma lista gravada vira o tipo da coluna (`text[]` ou `jsonb`), como no Supabase. Antes toda lista virava `text[]`, e salvar os passos do funil falhava.
- [migração] A lista de projetos conta as visitas com a regra do relatório (sessão com página aberta). Uma sessão só com tempo, meta ou erro aparecia como 1 visita na lista e 0 no relatório (auditoria de 20/12, O04).
- [migração] [funções] [JS: `painel/index.html`] Funil com passos declarados em Configurações → Opções técnicas (até 20, em ordem). Os passos eram deduzidos das etapas do período: se ninguém agendou (ou o site parou de mandar o último passo), ele sumia e "fizeram todos os passos" subia de 5 para 40; uma etapa de outro fluxo virava passo obrigatório e zerava o total. Com a lista, todos aparecem, mesmo com 0, e etapas de fora não entram; "chegaram ao fim" passa a ser fazer o último passo. Sem a lista, o funil continua deduzido e o painel avisa (auditoria de 20/12, F03 e F04).
- [JS: `painel/index.html`] Volume × conversão: os nomes das fontes e a média do site não encavalam mais. A largura do texto era estimada por letra e a altura reservada era menor que a do texto; agora a largura é medida na fonte da página. O teste confere os rótulos em 7 dias seguidos da demonstração, cujos números mudam com a data (auditoria de 20/12, P02).
- [funções] [JS: `painel/index.html`] Receita fechada sem origem entra no julgamento das campanhas. O alerta de retorno baixo fica indeterminado quando essa receita sozinha levaria a campanha a empatar com o gasto, e a manchete "Onde mais voltou" vira "Maior retorno observado" quando ela, somada a outra campanha, inverteria a ordem (diz quanto está sem origem). A manchete também considera a safra inteira em maturação, não só os negócios abertos da campanha. Antes, uma venda sem origem entre 71 bastava para inverter a melhor campanha sem nenhum aviso (auditoria de 20/12, R02, R03 e P03).
- [JS: `telemetria.js`] Lote acima de 64.000 bytes (inventário de uma página cheia de botões, eventos com props longas) vai em partes dentro do limite da coleta; antes o servidor recusava o lote inteiro e a meta que ia junto se perdia. Quando a cota do navegador para envios em trânsito (~64 KB, compartilhada por sendBeacon e keepalive) estoura, o lote vai por fetch comum; antes o reenvio mandava por engano o último lote no lugar do que falhou. Evento sozinho maior que o limite fica de fora sem levar os outros (auditoria de 20/12, S11 e S12).
- [migração] [funções] Tabela de campanhas e cobertura do gasto lidas no mesmo retrato do banco (`campanhas_com_cobertura`), na aba Campanhas e nos alertas: uma importação gravada entre as duas leituras juntava o investimento antigo com a cobertura nova e mostrava um retorno que nunca existiu (1,71 em vez de 0,86). Banco sem a migração continua funcionando, com as duas leituras na ordem segura (cobertura antes). A coleta e o relatório usam a mesma função (`_shared/campanhas.ts`) (auditoria de 20/12, R06).
- [migração] [funções] Religar à mão um anúncio a outra campanha não deixa mais o gasto nas duas (o total dobrava) e a campanha que a Meta ou o Google param de informar num dia vai a zero, em vez de ficar com o valor antigo como conferido. Ao religar, os dias da plataforma nas duas campanhas voltam a pendentes (sem retorno) até a próxima importação, que volta até 90 dias e corrige os dois lados, com o valor antigo no histórico. Lançamento automático sozinho não vale mais como dia conferido; os antigos ganham a conferência na migração (auditoria de 20/12, G03, G05 e G06).
- `servidor/esvaziar.sql` (preparar o destino ao mudar entre Supabase e VPS) só apaga as 19 tabelas do kit, sem cascade, e recusa o banco que tiver qualquer dado além dos projetos de exemplo. Antes ele apagava todas as tabelas do esquema `public` (inclusive de outro sistema no mesmo banco) e só olhava visitas e negócios: uma instalação com campanhas e gastos, mas sem visitas, seria apagada (auditoria de 20/12, O01).
- [funções] Webhook de alertas: a cada envio (e no Enviar teste), o nome é resolvido e todos os IPs são conferidos; um nome que aponta para a própria máquina, link-local ou metadados da nuvem é recusado. Rede interna só com `WEBHOOK_REDE_INTERNA=1`, que o compose da VPS liga por padrão (n8n no mesmo Docker); no Supabase, desligada. O Enviar teste diz o motivo da recusa.
- [JS: `painel/index.html`] Atributos `aria-*` e `role` criados pelo painel chegavam como propriedades soltas, sem efeito no leitor de tela (o gráfico de cobertura ficava sem nome). Trocar a visão ou o crédito das campanhas devolve o foco e anuncia a atualização; alvos de toque com pelo menos 24 px.
- [migração] [JS: `painel/index.html`] Funil medido em sequência: entre dois passos, quantas visitas fizeram o segundo depois do primeiro, quantas não avançaram, quantas chegaram sem o anterior e o tempo entre eles; quantas fizeram todos os passos na ordem; cada passagem abre por origem, página de entrada e aparelho, com o denominador e base pequena marcada. Antes, o painel só tinha o alcance de cada passo, e a diferença entre eles não dizia quem avançou. Com um servidor anterior, o painel continua mostrando só o alcance.
- [migração] [funções] [JS: `painel/index.html`] O mapa de calor não é mais calculado ao abrir o painel: só quando alguém abre a aba Mapa (`&mapa=1`). O relatório sem o parâmetro continua trazendo o mapa (painéis anteriores). O aparelho de cada clique agora sai de uma janela por abertura de página, em vez de um join: com 120 mil eventos, de cerca de 39 s para 0,3 s no Postgres de teste, com o mesmo resultado.
- [CI] `teste-leitura.mjs`: tempos do relatório inicial, do mapa e do relatório completo com volume, versão e máquina conhecidos, inclusive 5 pedidos ao mesmo tempo.
- [migração] A página de entrada da visita segue a mesma regra no relatório geral, no filtro de fonte e na atribuição: a marcada pelo script vence; sem marca, a que chegou antes. Antes, uma página interna cujo envio chegasse antes da entrada aparecia como entrada (e com outra fonte) no relatório geral.
- [migração] [funções] [JS: `painel/index.html`] Religar a coleta de metas ou mudar o que conta como contato não cria mais "zero contatos" para trás: o kit guarda quando isso mudou (`coleta_mudancas`), e um período que começa antes mostra contatos e custo por contato como desconhecidos, com o aviso "Contatos medidos só a partir de…"; o alerta de campanha sem contato não julga esse período.
- [JS: `painel/index.html`] Com um servidor anterior à conferência do gasto, o painel não mostra mais o retorno e os custos que ele calculava com dias faltando (o caso de 4,29× em vez de 1,00×); receita e gasto observados continuam.
- [JS: `painel/index.html`] Aba Campanhas: receita, gasto e retorno primeiro; o retorno mostra ganhos, abertos e dias de gasto conferidos, diz "estimativa provisória" ou o motivo de estar suspenso; as visões viram "Pela data da visita" e "Pela data da venda", com a explicação de por que as duas contagens de vendas não se subtraem; no celular, a tabela mostra nome, investimento e retorno.
- [migração] [JS: `painel/index.html`] Importação dos anúncios: cada plataforma guarda o último sucesso e as falhas seguidas, e a aba mostra os dois; dia sem gasto conferido diz qual plataforma falta.
- [migração] [funções] [JS: `painel/index.html`] Uma regra só para ligar visita, negócio e gasto do anúncio a uma campanha: a `utm_campaign` idêntica; senão, a decisão salva; senão, a única campanha com a mesma chave (sem maiúscula, acento, espaço, `-` e `_`). Antes, o gasto de "Black Friday" ia para `black-friday`, mas as visitas com `utm_campaign=Black Friday` não, e com `black-friday` e `black_friday` cadastradas o gasto ia para a última da lista. Agora o cadastro recusa uma chave repetida; duas campanhas que já dividem a chave não recebem a variante até alguém decidir (Configurações → Atribuição), e o retorno delas fica suspenso enquanto isso.
- [migração] [funções] [JS: `painel/index.html`] Gasto dos anúncios ligado pelo ID da campanha na plataforma e na conta: renomear o anúncio não muda o destino, e o mesmo ID em outra conta é outra campanha. Nome que serve a duas campanhas do kit (ou a nenhuma) não é lançado e pode ser ligado à mão; vínculos e decisões ficam com histórico. A conta de anúncios continua fora do painel.
- [migração] Cobertura do gasto com várias plataformas: o dia de uma campanha ligada ao Meta Ads e ao Google Ads só fica conferido com as duas resolvidas (`fontes_pendentes` diz qual falta); lançamento manual continua valendo o dia inteiro.
- [JS: `telemetria.js`] Dois projetos no mesmo domínio e na mesma aba: a configuração guardada na aba agora é de cada projeto (e servidor). Antes, o segundo projeto usava a do primeiro, e um projeto em modo estrito podia mandar o que tinha desligado.
- [JS: `painel/index.html`] Funil com um passo que tem mais visitas que o anterior (alcance, não sequência): "+10 · +100% sobre o passo anterior" no lugar de "−-10 · −-100%", "20 visitas, mais que as 10 do primeiro passo" no lugar de "20 de 10 visitas", barras na escala do maior passo e nenhum cartão de diferença quando não há passo com menos visitas.
- [JS: `painel/index.html`] Meu painel não mostra ROAS nem custo por ganho sem o gasto conferido em todos os dias (`cobertura_investimento` do total), mesmo que a resposta traga o número; o cartão de receita diz em quantos dias o gasto foi conferido.
- [migração] [funções] [JS: `painel/index.html`] Retorno, custo por negócio ganho e custo por contato só com o gasto conferido em todos os dias de campanha do período: um lançamento cobre o dia (digitado ou importado; R$ 0 vale) ou a importação dos anúncios consultou o dia até a última página e não achou gasto. Antes, 7 dias de gasto lançados num mês de anúncio davam um retorno mais de 4 vezes maior que o real. A resposta de `campanhas=1` traz `cobertura_investimento` por campanha e no total; o painel diz quantos dias faltam e quais, e o alerta de retorno baixo fica indeterminado até lá. A importação dos anúncios recupera o que ficou sem conferir (até 90 dias; na primeira vez, desde o início da campanha mais antiga) e, com mais de 50 páginas, falha em vez de lançar a soma pela metade.
- [JS: `telemetria.js`] O script não manda nada além da abertura de página antes de as configurações do projeto chegarem: antes, até a resposta, tudo valia como ligado, e quem saía no primeiro segundo de um site em modo estrito mandava fuso e rede (o servidor descartava, mas saíam do navegador). Os eventos esperam a resposta (até 10 s) e saem filtrados por ela; sem resposta, vale o modo mais restrito.
- [JS: `sdk/telemetria.js`, `sdk/transparencia.js`] Agora o SDK espera uma configuração válida antes de enviar qualquer evento, inclusive a abertura de página. A pendência fica na aba e, quando houver configuração, passa pelos filtros do SDK e do servidor. Visitas de página única que terminam antes de a configuração chegar deixam de ser contadas.
- [funções] Alerta de retorno baixo compara receita e investimento em centavos: R$ 999 contra R$ 1.000 dava 0,999, arredondado para 1,00, e não avisava. A mensagem mostra o retorno sem arredondar para cima.
- [JS: `painel/index.html`] Funil sem falar em perda ou abandono: o relatório conta quantas visitas chegaram a cada passo, não a sequência, então "não avançaram" e "maior queda" viraram "a menos no passo seguinte" e "maior diferença" (cartões, pontos de atenção, tabela e manual).
- [JS: `painel/index.html`] Importar negócios: a prévia sai ao trocar o arquivo ou qualquer opção (antes, confirmava o arquivo anterior), uma leitura atrasada não traz de volta a prévia antiga e dois cliques em Enviar mandam uma vez.
- [JS: `painel/index.html`] Datas inválidas no período (início depois do fim): trocar de aba não mostra mais o relatório anterior como se fosse do período novo. Na aba Campanhas, o contador de filtros diz "pausados".
- [SQL: `20261216000000_amostras_vitais.sql`] [JS: `painel/index.html`] Web Vitals com a base de cada indicador: o relatório devolve `amostras_lcp`, `amostras_inp` e `amostras_cls` (site, página e aparelho). Antes, 4 medições de INP passavam por base boa porque o LCP tinha 500. O cartão mostra quantas medições teve; página com menos de 30 vai para o fim de "Páginas que mais precisam de atenção", marcada "n=", e não vira ponto de atenção.
- [JS: `painel/index.html`] Tabelas ordenam pelo valor original: datas dd/mm/aaaa em ordem de calendário (antes "01/12" vinha antes de "14/11") e porcentagens pela razão, não pelo texto arredondado.
- [JS: `painel/index.html`] Atritos do formulário: campos com 30 visitas ou mais vêm antes (8 campos de 1 visita com 100% escondiam o que importa) e dá para ordenar por taxa, pessoas perdidas ou piora.
- [JS: `painel/index.html`] Sem dado não vira zero: no gráfico das visitas, dia antes do início da coleta fica sem linha (e período anterior sem dado não desenha a tracejada zerada); campanha com contatos não medidos (sem meta de conversão) ou com a origem guardada só em parte do período não aparece como "sem contatos".
- [JS: `painel/index.html`] Gráfico das visitas só com dias completos: o 1º dia do período, que começa na hora da consulta, fica de fora como hoje (parecia uma queda). Consulta das campanhas que falha aparece como "não consegui consultar" (antes sumia em silêncio), "Ver todos" mostra todos (parava em 8), alerta de campanha com filtro ligado diz que é do projeto inteiro, e o destaque "Maior retorno observado" também considera a maturação. Na visão calendário, investimento × receita avisa que não é retorno.
- [JS: `painel/index.html`] Pontos de atenção dizem o que não deu para avaliar ("Ainda não dá para avaliar" com menos de 30 visitas; "Sem dado ou base para avaliar: funil, formulário…") e o link leva à seção e à linha do problema, não só à aba. Retenção de conteúdo diz que a ordem é por alcance, não a posição na página; cada retorno de campanha leva "Em maturação" quando tem negócio aberto; nomes da dispersão volume × conversão não se sobrepõem.
- [funções] [JS: `painel/index.html`] Anúncios: o erro guardado e mostrado no painel tira qualquer segredo que a plataforma ecoe; erro de acesso (token vencido, revogado ou sem permissão) diz qual segredo trocar; sincronização parada há mais de 1 dia aparece como atrasada. SECURITY.md inclui a integração no escopo.
- [JS: `painel/index.html`] Taxas (conversão, saída na 1ª página) comparadas em pontos percentuais: de 2% para 3% aparecia "▲ 50%"; agora "▲ 1 p.p.".
- [JS: `painel/index.html`] Estado não depende só de cor: faixas boa, média e ruim levam ✓, ◐ e ✕; coleta desligada aparece como "coleta desligada", não como zero ou "sem dados"; visitantes únicos dizem que são a soma de cada dia; os filtros dizem por que não valem na aba Campanhas.

## 2.2 — 2026-12-12

**Para atualizar a partir da 2.1:** [migração] `20261205000000_diagnostico.sql` até `20261212000000_negocios.sql`
· [funções] `coletar` e `relatorio` · [JS] `telemetria.js` e `painel/index.html`.

### Adicionado
- [funções] Chave de leitura por projeto: `LEITURA_CHAVE` aceita `projeto:chave` (várias, separadas por vírgula). Cada uma só lê o próprio projeto: outro projeto responde 403 e a lista de projetos volta só com ele. Trocar ou revogar é editar o segredo. Uma chave sem `projeto:` continua lendo todos, como antes.
- [JS] Aba Campanhas abre com o resumo para ler em 10 segundos: quanto foi investido, quanto voltou em receita e o retorno por R$ 1, onde mais voltou e onde o investimento não trouxe nenhum contato. Logo abaixo, uma tabela de 7 colunas (campanha, investimento, contatos, negócios ganhos, receita, retorno, custo por negócio). A tabela completa fica em "Ver todos os números". Os números são os mesmos e somem quando ainda não dá para concluir.
- [JS] "Primeiros passos" na aba Essencial até o primeiro número útil: script no ar, primeira meta, primeiro link de campanha (e o CRM como opcional). Cada passo fica feito sozinho pelos dados do período, sem medir quem usa o painel. Some com tudo feito ou ao dispensar.
- [JS] "Imprimir / PDF" na aba Campanhas, para levar o resultado a quem decide: a impressão do navegador (que também salva em PDF) mostra só o resumo, os avisos e as tabelas, com projeto, período, visão e atribuição no topo. No demo, o papel continua dizendo que os dados são fictícios. O quadro do retorno mostra logo abaixo quantos negócios o sustentam e, com menos de 30, avisa para não usar o número sozinho na decisão de verba.
- README: topo reescrito para quem decide (uma frase, demonstração em 1 clique, 3 tópicos e um comparativo honesto com Google Analytics, Plausible e planilha), em PT e EN.
- [JS: `painel/index.html`] Manual "Como funciona" dentro do painel: botão no topo, aviso discreto na primeira vez e
  "?" em cada aba, que abre no trecho dela (o que cada aba mostra, o que cada número quer dizer, o que fazer quando
  algo cai, Configurações, chaves e privacidade), em português e inglês.
- [JS: `painel/`] Instalar o painel como aplicativo pelo Chrome ou Edge: `manifest.webmanifest`, `icone.svg`,
  `icone-192.png` e `icone-512.png`. Quem publica o painel numa hospedagem deve publicar esses arquivos junto.
- Aplicativo de computador para Windows, Mac e Linux (`app/`, Tauri 2), que só embrulha o `painel/index.html`.
  Gerado no GitHub Actions (`.github/workflows/app.yml`): a cada mudança em `app/` ou `painel/` como teste, e numa
  etiqueta `v*` como Release em rascunho. Sem assinatura paga: o README explica o aviso de cada sistema.
- [funções] Chave só de leitura (`LEITURA_CHAVE`, opcional): para entregar ao cliente ou a um painel embutido; consulta a
  lista de projetos, o relatório e as campanhas, e recebe `403` em configurações, negócios e qualquer gravação.
  Lista do que ela pode, não do que não pode: rota nova fica fechada para ela até alguém liberar.
- VPS (`servidor/`): serviço `backup` no compose, um `pg_dump` por dia em `servidor/backups`, guardando `BACKUP_DIAS`
  (14); restauração no README (3D). O CI força um backup, restaura num banco novo e compara as contagens.
  Quem já usa: `git pull && docker compose up -d`.
- `SECURITY.md`: como reportar falha de segurança em particular (pelo GitHub, sem e-mail), escopo e prazo.
- `ROADMAP.md`: o que está planejado e o que o kit não vai fazer de propósito.
- VPS: se uma função deixar de entregar o handler ao importar (mudança no `Deno.serve`), o servidor para na
  hora dizendo qual faltou, em vez de falhar de forma misteriosa depois.
- Testes: propriedades com semente fixa para `regras.ts` (máscara de CPF, telefone, UUID, JWT e e-mail sorteados,
  limite de tamanho, idempotência, dígito da visita) e trava no `teste-sql.mjs` contra recursos só do Supabase nas
  migrações (`auth.*`, `net.*`, `cron.*`…), que quebrariam a VPS (AGENTS.md, regra 11).
- README: alertas só verificam com visitas chegando; site que parou de vez é o caso do monitor (use os dois).
- [migração funções] Negócios do CRM (receita): `negocios`, lista substituível de códigos e histórico apenas quando há
  mudança real; faxina respeita `guardar_atribuicao_dias`. Regras puras validam estágio, valores, identificador opaco,
  origem declarada e códigos de visita. A API aceita webhook individual, lote com rejeição por linha e consulta dos
  últimos 200; campanhas recebem visão safra/calendário e toque primeiro/último, fechamento, receita, custo por negócio
  ganho, retorno por real (ROAS), taxa de fechamento (ganhos ÷ decididos), perdas, abertos, toques intermediários,
  cobertura e maturação. Sem CAC nem ROI: sem identificar clientes e sem o custo do que foi vendido, os nomes
  prometeriam mais do que a conta entrega. O cálculo não trata referência como receita, investimento não lançado como
  zero, cobertura parcial como completa nem CRM sem nenhum negócio recebido como receita zero. Receber negócios não
  prova que chegaram todos: custo por negócio ganho, retorno e taxa só aparecem com o período declarado completo
  (`negocios_completo`, sempre com data final, com a chave do relatório, fora do lote; a faxina o encurta quando
  apaga negócios), e custo e retorno nunca na visão calendário (fluxo do período, não eficiência). Primeiro,
  último e intermediários são pontas e meio de uma sequência só por negócio (só toques até o fechamento, ou até hoje
  no aberto, pela visita observada); fechamento com data de amanhã conta como aberto. A origem vem da visita enquanto
  ela existe e a faxina copia a versão final para o negócio antes de ela expirar; a cobertura é pela data de
  fechamento nas duas visões; a maturação conta um valor por negócio, diz quantos usou e fica desconhecida com menos
  de 5. O CRM grava com a `RESULTADO_CHAVE` (só escrita: a resposta não devolve o negócio), em lotes de até 200 e
  corpo de até 1 MB contado em bytes; versões (`atualizado_em`): a mais antiga é ignorada, a igual com conteúdo
  diferente é conflito, a do futuro é recusada, e a planilha sem versão só sobrescreve negócio da API com
  `sobrescrever` (só com a chave do relatório). A gravação confere, depois da trava, a configuração com que o
  servidor validou o negócio. Data no futuro, data mais velha que o prazo de guarda, código repetido com datas diferentes e
  campo em duas línguas com valores diferentes são recusados. A moeda (2 casas decimais) e o tipo e a unidade da
  receita travam com lançamentos (a configuração também não pode ser apagada com negócios guardados), e o lançamento
  de investimento confere a moeda que o painel mostrou. A retenção e o desligar da atribuição apagam negócios, códigos, histórico e o estado
  da base. README: “Negócios do CRM (receita)”.
  O painel mostra receita, custo por negócio ganho, retorno e taxa por campanha (com "~" quando a base é menor que 30),
  cobertura dos negócios, último negócio recebido, aviso de receita observada sem período completo, aviso de safra em
  maturação, os negócios fora das campanhas e o CSV (números puros, coluna de base pequena, tipo de linha, total, moeda
  e estado da base); em Configurações, declara o período completo e importa a planilha do CRM (vírgula ou ponto e
  vírgula, colunas e canais em português, inglês ou espanhol, data e número no formato escolhido, só o símbolo da
  moeda do projeto, Excel em UTF-8 ou Windows-1252) com prévia antes de enviar, recusando arquivo malformado e
  mostrando as linhas recusadas pelo número no arquivo. Desligar a retenção pede confirmação; a moeda exibida é só a
  salva. A importação manda a moeda e a definição da receita da prévia (`esperado`) e só declara o período se nada foi
  recusado nem deixado de sobrescrever. Com `x-idioma: en` (o painel em inglês manda), as mensagens de erro da API e
  das linhas recusadas vêm em inglês.
  O CRM pode mandar campos e estágios em inglês ou espanhol (`stage`, `amount`, `won`, `lost`…; `closed` e
  `cerrado` sozinhos não, por serem ambíguos), e o projeto tem moeda (`receita.moeda`, ISO 4217, padrão BRL).
- [painel] Painel em inglês: pela língua do navegador, pelo seletor PT | EN (lembrado) ou por `?idioma=en`; números,
  datas e dados de demonstração na língua escolhida, dinheiro na moeda do projeto. As mensagens de erro do servidor
  também, pelo cabeçalho `x-idioma: en`.
- [migração funções painel] Aba **Campanhas** (README, "Atribuição e investimento"): por campanha, investimento
  (rateado por dias), visitas e contatos por safra, custo por contato e pós-campanha, com total; embaixo, as visitas sem
  campanha cadastrada por origem (orgânico, direto, outros sites, `utm_campaign` não cadastrada). Avisos de cobertura
  desligada ou parcial, de metas não configuradas e de coleta de metas desligada; dado que não existe aparece como "—",
  nunca como zero; investimento não lançado aparece como "não lançado" (não R$ 0), e o custo por contato some com
  cobertura parcial ou quando falta lançamento. Os filtros de página, fonte e aparelho ficam desativados nesta aba.
  API `GET ?campanhas=1` com o mesmo período das outras abas (`dias=N` = N dias de calendário até hoje), lida numa
  só consulta (`campanhas_tabela()`); `campanhas_periodo()` devolve `sem_campanha` (50 maiores + `outras`).
- [JS funções] Código da visita com dígito verificador e botão de WhatsApp com o código (README, "Ligar com o CRM"):
  `Telemetria.visita()` passa a devolver `codigo-x`, em que `x` é o dígito verificador. O resultado do CRM com um
  dígito que não confere (erro de quem copiou o código à mão) recebe `422`, em vez de ir para outra visita. Código antigo,
  sem dígito, continua aceito. Um link do WhatsApp com `data-tel-visita` leva o código no fim do texto inicial da
  conversa, para o atendente copiar para o CRM.
- [migração funções painel] Atribuição e investimento, fundação (README, "Atribuição e investimento").
  Configuração por projeto (`projetos.atribuicao`: metas que contam como contato, tipo de receita, estágios,
  motivos de perda), campanhas (`utm_campaign` e canal fixos depois de criados; a UTM que a coleta mascararia é
  recusada) e investimentos com histórico de correções (motivo obrigatório, uma correção vence quando há duas ao
  mesmo tempo, `chave` obrigatória: mesma chave com outro conteúdo é `409`). `investimento_periodo()` rateia por
  dias; `campanhas_periodo()` conta por safra (visitas pela data de entrada, contatos delas até hoje; contato = 1ª
  meta configurada, pós-campanha se ela veio depois do fim; sem meta do CRM) e devolve a `cobertura` (desligada,
  parcial ou completa; só anda para frente, e desligada não devolve números). As duas recusam período invertido. API `?atribuicao=1` (uma operação por POST) e bloco no
  painel (Configurações). Nome de meta ou `utm_campaign` que a coleta mascararia é recusado no cadastro.
- [migração funções JS] Retenção própria da atribuição (README, "Manutenção"). `projetos.guardar_atribuicao_dias`
  é desligado por padrão e aceita de 30 a 3.650 dias. Com ele ligado, as tabelas `visitas_origem` (a entrada de
  cada visita: a página que o script marca com `entrada: 1`, mesmo com envios fora de ordem) e `visitas_metas` (metas
  atingidas, sem as do CRM; apagadas junto com a visita)
  guardam por esse prazo só o que a atribuição precisa. Assim a limpeza de `guardar_dias` não apaga a origem de um
  negócio que fecha meses depois. Ao ligar, o que ainda está nos eventos dentro do prazo escolhido é aproveitado
  (`projetos.atribuicao_desde` e `eventos_desde` marcam desde quando há dado e só avançam); ao desligar, tudo é
  apagado na hora. A coleta devolve o prazo no `GET ?projeto=`, e o `transparencia.js` o declara ao visitante.
- [JS] Ciclo de vida da visita (README, glossário "Visitas"). A visita era a aba inteira, mesmo aberta por dias.
  Agora começa outra depois de 30 minutos parada (na própria página, ao voltar a mexer, ou na próxima página aberta) e
  quando a pessoa chega por outra campanha (outro `utm_*` ou clique de anúncio). Cada visita tem o seu código e a sua
  entrada, e a que começa por inatividade entra sem campanha. O link do WhatsApp troca o código a cada clique (nunca
  acumula o de uma visita anterior), só em `wa.me` e `whatsapp.com`, acompanha o link quando o site o troca e respeita
  `data-telemetry-mask`. O orçamento do script sobe de 8 para 10 KB. Assim a campanha e a primeira página de uma visita não
  ficam presas a uma aba antiga.
- [exemplo] Monitor do próprio sistema (`examples/monitorar/`; README, "Monitorar o próprio sistema"): tarefa do GitHub
  Actions que confere de fora, a cada 6 horas, se a coleta e o relatório respondem e se algum site que costuma ter
  visitas ficou em silêncio; se algo falhar, o GitHub manda e-mail (e, opcional, uma mensagem no webhook).
- [JS painel] Links de divulgação (aba Origem e público; README, "Links de divulgação"): escolha onde vai divulgar e a
  página de destino e receba o link completo com a origem (utm), pronto para copiar, e um link curto no próprio
  domínio (`seusite.com.br/ig`), baixado como uma página para a pasta do site, com a prévia (WhatsApp, Instagram)
  copiada da página de destino, e o QR code do link (PNG ou SVG para gráfica), gerado no próprio painel, sem serviço
  de fora. O aviso de "direto" alto aponta para ele.
- [migração] [funções] [JS painel] Alertas por webhook (Configurações → Alertas; README, "Alertas"): avisa no Slack,
  Discord, Google Chat ou num fluxo do n8n, Make ou Zapier quando a conversão cai, uma página fica lenta de forma
  sustentada (LCP p75 acima de 2,5 s) ou aparece erro de JavaScript novo. Guardas: 100 visitas e 7 dias por período
  (o período cresce até 28 dias se faltar volume), comparação com o período anterior de mesmo tamanho, e cada
  problema avisa uma vez até limpar. A coleta verifica no máximo 1x por hora, depois de responder: sem servidor nem
  agendador extra. O painel ganhou "Enviar teste" e abre no projeto e na aba do link do aviso (`?projeto=…#aba`).
- Opção sem Supabase, num servidor seu (`servidor/`, README seção 3D): as mesmas funções e migrações num Postgres
  comum, com HTTPS automático (Caddy), via `docker compose`. Sem pausa nem limite de chamadas do plano grátis; script,
  painel, transparência e API funcionam igual. O CI roda o `teste.mjs` inteiro e a carga no servidor direto e pelo
  compose completo. Nada muda para quem usa o Supabase.
- [funções] [JS script, painel e transparencia.js] Privacidade máxima (modo estrito), nas Configurações: não envia
  fuso horário nem qualidade da rede, guarda só a língua do navegador e trava "Reconhecer quem volta" em Desligado.
  O script nem envia, o servidor descarta se chegar, e o modo à vista e a página de transparência dizem que está ligado.
  Sem migração: fica em `projetos.config`.
- [JS transparencia.js] Página de transparência em inglês: o idioma segue o navegador de quem visita (depois o `lang`
  da página; sem nenhum dos dois, português); `data-idioma="pt"` ou `"en"` fixa um deles.
- [JS painel] Aviso do "direto": com mais de 70% das visitas como "direto" e nenhuma campanha, as abas Essencial e Origem
  explicam que é link sem etiqueta (não defeito), com o n, um exemplo de link com `utm` e o `?telemetria=off`.
- Instalador: rodar de novo com os mesmos dados reaproveita o cadastro do site em vez de criar outra migração; diz o
  que fez; termina com a tag, o endereço do painel e o comando do teste prontos para copiar; `--testar` roda o
  `teste.mjs` no fim.
- Etiquetas neste histórico ([migração], [funções], [JS]) e selos de tamanho, tempo de execução e dependências do
  script no README, garantidos pelo `teste-sdk.mjs`.
- Guia `docs/api.md`: cada campo do JSON do relatório, receitas para Google Planilhas (Apps Script) e Excel
  (Power Query) e um usuário do banco só-leitura para Metabase e Looker Studio, que pede o relatório pronto e não lê
  as tabelas. O `teste-sql.mjs` roda o SQL do guia.
- [migração] [JS painel] Formulário acionável (aba Conversão): recusa mais comum de cada campo em português, "pararam aqui" comparado ao
  período anterior e até 3 sugestões do que corrigir, só com 30 visitas ou mais no campo. Migração
  `20261208000000_formulario.sql` (só banco: as funções e o script do site não mudam); troque `painel/index.html`.
- [JS painel] Painel em abas (README seção 6): abre na **Essencial** (números principais, as 5 maiores fontes com valor e metas);
  Origem e público, Conteúdo, Conversão, Qualidade e Mapa de calor guardam o resto, sem nada removido. Cada aba tem
  link próprio (`#conversao`…) e só é montada quando aberta. Só troque `painel/index.html`.
- [funções] Página de transparência (`sdk/transparencia.js`, README seção 7): diz a quem visita o que o site mede, por quantos
  dias guarda e o modo atual, lido da configuração real; botões de não medir e de revogar. Publique `coletar` de novo:
  a leitura pública da configuração passa a trazer `guardar_dias`.
- Demonstração ao vivo do painel em https://zgroote.github.io/kit-telemetria/ (`.github/workflows/demo.yml`,
  publica só o `painel/index.html` a cada mudança nele); a faixa do modo demonstração leva ao começo rápido.
- `AGENTS.md`: mapa do código, regras de privacidade que não podem quebrar e como estender.
- `examples/`: instalação em HTML, WordPress, Next.js, React (Vite), Vue e banner de consentimento.
- `README.en.md`: apresentação em inglês.
- Testes sem servidor no repositório (`teste-regras.mjs`, `teste-sql.mjs`) e validação automática a cada push (`.github/workflows/testes.yml`).
- O `teste.mjs` (ponta a ponta) roda no CI contra um Supabase local, sem segredos.
- `instalar.mjs`: instalação automática do servidor, segura para repetir, com modo `--simular`.
- Testes do painel (`teste-painel.mjs`) e do script em Firefox, WebKit (Safari), Android e iPhone simulados.
- Teste de carga da coleta (`teste-carga.mjs`) no CI, contra o Supabase local.
- Orçamento de desempenho do script: até 8 KB compactado, até 50 ms para rodar e nenhuma tarefa longa.
- Testes das regras de privacidade: IP nunca no banco, texto digitado nunca sai do navegador, painel sem `innerHTML`.
- Versões fixas: `package-lock.json`, `deno.lock`, Deno e Supabase CLI no workflow.

- [migração] [funções] [JS script e painel] Diagnóstico de conversão (migração `20261205000000_diagnostico.sql`, publique `coletar` e `relatorio` de novo):
  - Formulário: tipo de evento `campo` com o nome do campo alcançado e o erro da validação do navegador (nunca o valor);
    o painel mostra até onde as visitas chegaram, erros e em qual campo parou quem não converteu.
  - Funil: mediana do tempo desde o passo anterior e funil separado por página de entrada.
  - Páginas de entrada com conversão; aparelho × qualidade da rede com conversão e LCP/INP/CLS.
  - Cliques em link para fora mostram o domínio de destino (`wa.me`, `instagram.com`; `tel`/`mailto` sem o número).
- [migração] [funções] [JS script e painel] Ligação com o CRM: `Telemetria.visita()` dá o código da visita para o formulário; o CRM avisa o que ela virou
  (`POST relatorio?resultado=1`, segredo novo `RESULTADO_CHAVE`) e o resultado entra como meta da visita, com valor.
  Fontes ganham a coluna Valor. Migração `20261206000000_crm_mapa.sql`.
- [migração] [funções] [JS script e painel] Mapa de calor: todo clique leva a posição na página (fora de botão vira "(fora de botão)"); o painel desenha por
  página e aparelho, sobre a página do site.
- [migração] [funções] [JS script e painel] Fuso horário e idioma do navegador (região aproximada sem IP), por visitas e conversões.
- [migração] [JS painel] Detalhes dos acontecimentos: as props de `Telemetria.evento` aparecem abertas no painel.
- [JS painel] Modo à vista: o painel diz se o site está anônimo ou reconhecendo quem consentiu, e o que está desligado;
  cada opção das Configurações tem etiqueta de risco (anônimo, anônimo em 1 dia, pseudônimo · exige consentimento).
- [JS painel] Painel: toda porcentagem vem com o n (`42,9% (3 de 7)`), com "~" quando a base tem menos de 30; coluna Visitas em Páginas
  (é o que o funil conta), ao lado de Aberturas.

### Corrigido
- [funções] Alertas: o webhook não pode apontar para a própria máquina nem para o endereço de metadados da nuvem
  (`169.254.169.254`), e o envio não segue redirecionamento (proteção contra SSRF, principalmente em servidor próprio).
  Rede interna continua valendo (n8n no mesmo Docker). Um endereço desses já salvo deixa de receber.
- [JS script e painel] Mapa de calor: o fundo esticava em site com topo de "tela cheia" (100vh), porque a página abria
  numa moldura da altura da página inteira. Agora abre numa tela do tamanho do aparelho (computador 1280×800, celular
  390×844) e rola junto com o mapa: o painel pede a rolagem ao `telemetria.js` da página (`?mapa`). Com o script
  antigo no site, o fundo fica parado no topo e os pontos rolam.
- [migração] [funções] [JS script] Tempo entre passos do funil usa o relógio do navegador (`etapa.seg`, migração `20261207000000_tempo_etapas.sql`):
  pelo horário de chegada ao servidor, passos enviados no mesmo lote davam 0 s.
- [migração] [JS painel] Visitantes aparecia como 0 em dias e fontes só com dados da v1 (sem código de visitante); agora aparece "—".
  Fonte direto da v1 ganha meio "direto" em vez de "—".
- Teste do painel dependia da data (o número da demonstração muda com os dias da semana).
- [funções] Tipos em `regras.ts` que o `deno check` recusava (não afetava o funcionamento).

## 2.1 — 2026-11-30

**Para atualizar a partir da 2.0:** [JS] `telemetria.js` e `painel/index.html`.

### Adicionado
- [JS script] `data-endpoint` no `<script>`: o endereço do servidor não precisa mais ser editado no arquivo.
  Sem ele (e sem trocar `SEU-PROJETO`), o script avisa no console e não envia nada.
- [JS painel] O painel pergunta o endereço do projeto na entrada, junto com a chave (a menos que esteja fixo no arquivo).

### Mudado
- O projeto `teste` criado pela migração só aceita `https://teste.invalid`, em vez de qualquer origem. Vale para
  instalações novas; numa existente, se quiser: `update projetos set origens = array['https://teste.invalid'] where id = 'teste';`
- README conferido: p75, suporte dos navegadores a LCP/INP/CLS, pausa do Supabase, momento em que o sal é apagado, limite da lista de domínios e nota sobre ePrivacy.

## 2.0 — 2026-11-30

**Para atualizar a partir da 1.0:** [migração] `20261201000000_v2.sql` · [funções] `coletar` e `relatorio`
· [JS] `telemetria.js` e `painel/index.html`.

### Adicionado
- Visitante do dia sem cookie: código calculado com IP + navegador + sal aleatório diário; o IP não é gravado.
- Origem normalizada (fonte, meio, campanha): `utm` com apelidos, identificadores de clique, buscadores, redes sociais, IAs e navegador interno do Instagram, Facebook e TikTok.
- Metas (`Telemetria.goal`) com taxa de conversão e valor somado.
- INP, além de LCP e CLS, no algoritmo do web-vitals, em p75 por site e por página.
- Limite de envios por minuto (200 por visitante, 1.000 por IP) e limpeza automática de dados antigos (`guardar_dias`, padrão 400).
- Painel novo: comparação com o período anterior, filtros por página, fonte e aparelho, período livre, exportar CSV, tema escuro, modo demonstração (`?demo`).
- Suporte a sites de uma página só (React, Next, Vue): troca de rota conta como página nova.
- Configurações por site no painel: ligar e desligar cada coleta, domínios permitidos e retenção.
- Opcional e desligado: reconhecer quem volta (código no navegador ou impressão do aparelho), só depois de `Telemetria.consentir()`.
- "Ninguém clicou" só com botões que apareceram de fato na tela.
- Máscara de e-mails, UUIDs, tokens e números longos em todo texto gravado.

### Corrigido
- Celulares Cubot eram tratados como robô.

## 1.0 — 2026-11-30

- Primeira versão: visitas, páginas, tempo ativo, rolagem, seções, cliques, erros, LCP e CLS, funil e painel.
