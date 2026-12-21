# Meu painel

A aba **Meu painel** (`#painel`) monta um painel próprio com cartões, sem programar. O endereço do painel sem `#painel` continua abrindo a aba Visão geral (`#essencial`).

![Meu painel com métricas, gráfico e alertas](estudio.png)

## Criar uma visão

Para testar com dados fictícios, use `painel/index.html?demo&idioma=pt#painel` ou `painel/index.html#painel`. Para inglês, use `?idioma=en#painel`. No painel conectado, a janela de filtros vale para cartões de tráfego. Campanhas usam o projeto inteiro e o período escolhido. A demonstração tem uma amostra fixa, por isso os filtros conectados ficam disponíveis na nova aba somente com servidor.

**Menu ao lado do título** permite selecionar, duplicar, importar, criar ou excluir. Até 12 painéis por projeto, 36 cartões por painel. A criação e a duplicação salvam uma cópia independente. Cancelar uma edição descarta o rascunho, mantendo a última versão salva. Para apagar a cópia, use a lixeira no menu do título. Não é possível remover o último painel.

**Personalizar painel** permite usar a alça de arraste no computador ou as setas em qualquer dispositivo. A largura é uma fração da linha. Use o lápis para trocar título, origem dos dados ou configuração. O botão Desfazer mantém até 25 alterações durante a edição. Para concluir, clique em Salvar painel ou use Ctrl+S. No celular, gráficos e listas ocupam a linha completa e os cartões da visão geral priorizam os avisos. Ctrl+K abre a busca por tela ou ação.

**Aparência** permite editar nome, marca, logotipo, capa, densidade, fonte e cor. Ajuste o contraste com o fundo ao escolher a imagem. As imagens locais são redimensionadas para armazenamento. Use PNG, WebP ou JPG abaixo de 5 MB. Imagens grandes ou muitas capas podem exceder o espaço do navegador. Mantenha uma cópia dos layouts em JSON.

![Galeria de componentes](editor.png)

## O que os números significam

Ao editar um cartão, a linha **Definição** diz o que o indicador conta, de onde vem e quando fica vazio. Renomear o cartão muda só o título: o nome e a definição originais continuam no texto que aparece ao passar o mouse (e para leitor de tela).

- **Métricas do site** usam o relatório atual. A comparação exige valor anterior. A variação de taxas usa pontos percentuais. Visitantes são a soma das contagens diárias. As séries exibem dias completos disponíveis para visitas ou visitantes. Dias ausentes podem gerar intervalos.
- **Metas, eventos e etapas** contam visitas com aquela ação. Um clique no WhatsApp não comprova envio de mensagem. Um travessão indica medição indisponível, origem ausente ou cálculo indefinido. Os dados do servidor têm precedência sobre os nomes dados aos cartões.
- **Formas do ranking.** O mesmo ranking pode ser **barras**, **composição** (partes de um todo, com o resto somado em "Outras"), **volume e conversão** (cada ponto é uma fonte ou página de entrada: mais à direita, mais visitas; mais alto, mais conversão) ou **tabela**, com escolha de colunas, ordem e até 50 linhas. O editor só oferece o que os dados sustentam: metas e eventos não viram composição, porque uma visita pode cumprir várias, e só fontes e páginas de entrada têm visitas e conversão na mesma linha. Com menos de 30 visitas a taxa sai com "~": é uma pista.
- **Ver valores.** O botão de tabela nos gráficos, rankings, dispositivos e funil em sequência abre todos os números, ordenáveis pelo nome da coluna, com exportação em CSV.
- **Funil em sequência.** Em **Como contar**, a opção Sequência mostra, de quem fez um passo, quantos fizeram o seguinte depois, com o tempo mediano. Usa os passos do site, na ordem deles, contados pelo servidor. Servidor antigo, sem essa conta, mostra um aviso no lugar.
- **Funil por alcance** aceita a ordem do site ou uma lista manual de 2 a 12 ações. As barras mostram contagens independentes. Uma etapa com menos visitas não prova que as demais abandonaram o processo. Para medir progressão, use o funil em sequência.
- **Fórmulas** combinam dois indicadores por soma, subtração, multiplicação, divisão ou percentual. Um percentual de 10 representa 10%. O resultado fica indisponível diante de divisão por zero ou dado ausente. A fórmula `meta:Pediu orçamento` dividida por `visitas` em percentual mede a parcela das visitas com essa meta. Somar metas não elimina duplicidades. Use objetivos visuais como referência local. Eles não disparam webhooks.
- **Período e filtros do cartão.** Ao editar um indicador, gráfico, ranking, funil, fórmula ou dispositivos, marque **Usar período ou filtros próprios neste cartão** para ver, por exemplo, WhatsApp só do Instagram nos últimos 7 dias. O que ficar em "O do painel" continua seguindo o topo. O recorte que vale fica escrito no pé do cartão, também no papel. Uma fórmula usa o mesmo recorte nos dois indicadores, então não mistura períodos. Cartões de campanhas não aceitam recorte: valem para o projeto inteiro. Cada recorte diferente é uma consulta a mais ao servidor (até 6 por painel, 2 por vez; cartões iguais dividem a consulta).
- **Campanhas** usam a safra da visita e o último toque, como a aba Campanhas. A classificação de origem das vendas segue a data de fechamento. ROAS e custo por ganho são os do servidor: quando ele não devolve o número (origem ou CRM incompletos), o cartão mostra o motivo, e a fórmula não consegue recriá-lo, porque gasto não entra como operando.

## Modelos portáteis

Os painéis ficam só neste navegador (`localStorage`): limpar os dados do navegador, trocar de computador ou abrir o `index.html` de outra pasta começa sem eles. Exporte o JSON para guardar uma cópia. Se o navegador recusar por falta de espaço, a versão salva anterior continua lá.

O menu do título permite exportar o painel selecionado ou importar um JSON como cópia. O arquivo contém layout, títulos, textos, objetivos, nomes de métricas, os recortes dos cartões (páginas e fontes) e, se marcado, as imagens personalizadas. A exportação não copia as chaves de acesso nem as medições. Revise as notas, os nomes e as imagens que você incluir antes de compartilhar. Não cole credenciais em cartões.

| Modelo | Uso |
|---|---|
| `modelos/loja.json` | Ações e metas da demonstração em português |
| `modelos/servicos.json` | Pedidos de orçamento e cliques em WhatsApp da mesma amostra |
| `modelos/imobiliaria.json` | Eventos de tour e planta, metas de WhatsApp e agendamento, campanhas e entradas |

O exemplo imobiliário precisa receber as ações correspondentes. Se os eventos já têm outros nomes, use o lápis do cartão para selecionar os nomes recebidos. Se ainda não existem, chame o SDK dentro das ações correspondentes no site, uma vez por ocorrência. Para o agendamento, faça isso só depois de confirmado.

```js
// No início efetivo do tour
window.Telemetria?.evento('tour_iniciado')
// Quando a planta é aberta
window.Telemetria?.evento('planta_aberta')
// Ao clicar em WhatsApp
window.Telemetria?.goal('whatsapp')
// Após receber a confirmação do agendamento
window.Telemetria?.goal('agendamento')
```

Nenhum dado pessoal é necessário. Configurar metas no layout não instala a coleta no site. A receita vem dos negócios do CRM. O tipo de receita e as metas que contam como contato são definidos em Configurações do projeto.

## Formato e desenvolvimento

O JSON tem `versao`, `nome`, `tema` e `cartoes`. A `versao` é `1`; `3` quando algum cartão usa `visual` (`composicao`, `dispersao` ou `tabela`; a tabela aceita `colunas`, `ordem` e `crescente`) ou `sequencia: true` no funil; ou `2` quando algum cartão tem só `recorte` (`{ "dias": 7, "fonte": "instagram" }`; `dias` é 1, 7, 30, 90 ou 365, e `caminho`, `fonte` e `disp` são texto; campo ausente segue o topo e texto vazio tira o filtro). Painéis anteriores recusam as versões que não conhecem. O validador cria uma cópia com campos permitidos. Os tipos disponíveis são `valor`, `serie`, `lista`, `alcance`, `calculo`, `alertas`, `aparelhos`, `dinheiro` e `texto`. A grade tem 12 colunas e aceita larguras 3, 4, 6, 8, 9 e 12. Os temas são `horizonte`, `mata`, `tinta` e `noite`. O limite de importação é 1,4 MB. O editor usa `localStorage` por servidor e projeto, sem sincronização entre dispositivos. Em `file:` o comportamento pode mudar conforme o navegador e o caminho do HTML.

O código fica no próprio `painel/index.html`, no bloco `const Estudio = (() => { … })()`, separado em quatro partes: `modelo` (modelos, contrato JSON, indicadores e fórmulas), `componentes` (cartões, alertas, gráfico SVG), `editor` (galeria, formulários, importação e exportação) e `painel` (navegação, estado, reordenação e ligação com o relatório). O CSS da aba vem marcado com `/* Meu painel */` e só vale com `body.e-ativo`. Sem etapa de geração: edite o HTML e rode `node teste-estudio.mjs` (e o `npm test` completo antes de enviar).

O editor segue a licença MIT do kit. Os ícones são do Lucide (ISC), com o aviso no fim do `painel/index.html`. A fonte é a do sistema (a opção Inter usa a Inter só se ela estiver instalada). Os dados das imagens de documentação são fictícios.

