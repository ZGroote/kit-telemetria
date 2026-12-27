# Ler seus dados por fora do painel

Os dados são seus e ficam no seu Supabase. Este guia mostra três jeitos de levá-los para outra ferramenta:

| Jeito | Para quê | Precisa de |
|---|---|---|
| [CSV do painel](#1-csv-do-painel) | Uma tabela de vez em quando, no Excel ou no Google Planilhas | Nada |
| [API](#2-api-a-função-relatorio) | Planilha que se atualiza sozinha, script, automação | Uma chave de leitura (ou a do relatório) |
| [Acesso só-leitura ao banco](#4-metabase-e-looker-studio-acesso-só-leitura-ao-banco) | Metabase, Looker Studio e outras ferramentas que falam Postgres | Um usuário do banco criado por você |

Os números são os mesmos do painel nos três casos: a API e o acesso ao banco devolvem o mesmo relatório que o painel
lê, calculado pela mesma função SQL.

---

## 1. CSV do painel

Cada tabela do painel tem o botão **Exportar CSV**. O arquivo usa `;` como separador e vem em UTF-8 com BOM, então o
Excel em português abre direto, com acentos certos. Texto que começa com `=`, `+` ou `@` (ou com `-` sem um número
depois) ganha um apóstrofo na frente, para nenhuma célula virar fórmula. O CSV respeita o período e os filtros escolhidos no painel.

---

## 2. API: a função `relatorio`

Endereço: `https://SEU-ID.supabase.co/functions/v1/relatorio`. Toda chamada leva o cabeçalho `x-chave` com uma
chave de leitura (o segredo `LEITURA_CHAVE`) ou com a chave do relatório (`RELATORIO_CHAVE`, a mesma do painel).

```
curl -H "x-chave: SUA-CHAVE" "https://SEU-ID.supabase.co/functions/v1/relatorio?projeto=meu-site&dias=30"
```

> **Use uma chave de leitura.** A chave do relatório lê todos os sites **e** muda as Configurações (domínios
> permitidos, o que é coletado, por quantos dias guardar). A `LEITURA_CHAVE` só consulta o relatório e as campanhas
> (`GET`), e com `projeto:chave` só aquele site: outro projeto responde 403 e a lista de sites volta só com ele.
> Várias vão separadas por vírgula (`loja:chave1,blog:chave2`); trocar ou revogar uma é editar o segredo (README,
> seção 9). Guarde qualquer chave como uma senha: no cofre de segredos da ferramenta, nunca numa célula da planilha,
> num link ou num repositório. Ferramentas que falam Postgres têm ainda o
> [acesso só-leitura ao banco](#4-metabase-e-looker-studio-acesso-só-leitura-ao-banco).

### Parâmetros

| Parâmetro | Exemplo | O que faz |
|---|---|---|
| `projeto` | `meu-site` | O site. Sem ele, a resposta é a lista de sites (`id`, `nome`, `sessoes` no período e `ultimo`, a hora do último evento recebido, mesmo fora do período; servidor anterior à migração `…_ultimo_evento` não manda `ultimo`). |
| `dias` | `30` | Os últimos N dias, de 1 a 400. Padrão: 30. |
| `desde`, `ate` | `2026-11-01T03:00:00Z` | Período livre em ISO 8601, no máximo 400 dias. `ate` não entra (é o fim, exclusivo). Use no lugar de `dias`. |
| `caminho` | `/precos` | Só visitas que passaram por essa página. |
| `fonte` | `instagram` | Só visitas que vieram dessa fonte. |
| `disp` | `celular` | Só visitas desse tipo de aparelho (`celular`, `tablet`, `computador`). |
| `mapa` | `0` | `0`: o relatório sem `mapa_calor` e `alturas` (mais rápido; é como o painel abre). `1`: só o mapa (`mapa_calor`, `alturas`, `site`). Sem o parâmetro, tudo junto. |
| `campanhas` | `1` | Em vez do relatório, a tabela de campanhas da aba Campanhas: investimento, contatos, negócios, receita e retorno de cada uma. Aceita `visao` (`safra`, padrão, ou `calendario`) e `toque` (`ultimo`, padrão, ou `primeiro`), com `dias` ou `desde`/`ate`; os filtros acima não valem aqui. Cada campanha e o total trazem `cobertura_investimento` (`estado`: `completa`, `parcial`, `pendente`, `conflito`, `pendente_vinculo`, `sem_dias` ou `desconhecida`; `dias_previstos`, `dias_verificados`, `dias_pendentes` e, na campanha, os primeiros `pendentes`): sem o gasto conferido em todos os dias, `retorno`, `custo_por_ganho` e `custo_por_contato` vêm `null`. `cobertura.metas_desde` é o primeiro dia inteiro com a medição de contatos de hoje (metas ligadas, mesma definição de contato); com `cobertura.metas_completa = false` (período começa antes), `contatos` e `custo_por_contato` vêm `null`. Em `pendente_vinculo`, `vinculos_pendentes` lista os dias e `valor_pendente_vinculo` informa o gasto aguardando vínculo. Esse gasto entra no `total.investimento` uma vez e fica fora das linhas por campanha até a decisão e a reimportação. O ROAS fica indisponível no total e nas campanhas candidatas. Uma resposta sem `cobertura_investimento` (servidor anterior) não prova o gasto: o painel trata retorno e custos como indisponíveis. O mesmo vale para campanha com `identidade.estado = "conflito"`
 (duas campanhas com a mesma chave de `utm_campaign` e visitas que não foram para nenhuma; o total lista em `campanhas_em_conflito`) e `contatos_metas` (as metas que o site conta como contato; servidor anterior não manda). Campos: README, seção 6, "Ler os dados por programa (API)". |

Na resposta de campanhas, `investimento_por_origem` traz centavos digitados e importados. No total, o importado
é o gasto bruto observado, em centavos. Soma o importado das campanhas, `valor_pendente_vinculo` convertido
em centavos e os centavos de `cobertura_investimento.ignorados`. Cada ignorado traz nome, datas do recorte,
valor e a autoria e hora da decisão. `total.investimento` e o ROAS excluem o gasto ignorado.
`cobertura_investimento.dias_campanha_verificados`
conta os dias conferidos de cada campanha. No total, dois dias conferidos na mesma data em duas campanhas
contam como dois dias de campanha. `datas_distintas_verificadas` lista cada data uma vez no recorte.
`dias_verificados` e `verificados` continuam como aliases de compatibilidade dessas duas bases, respectivamente.
`conta_nao_identificada` lista os dias legados que preservam o valor original e podem excluir o gasto da segunda
conta da mesma plataforma. `total.receita` e `total.fechamentos` somam as linhas das campanhas cadastradas.
`total_sem_campanha` agrega os negócios com origem medida sem campanha cadastrada.
`reconciliacao_receita.total` soma as partes de receita do CRM no mesmo recorte. A safra soma campanhas cadastradas
e sem campanha com origem medida, pela data da visita. O calendário soma essas duas partes pela data do fechamento
e acrescenta a receita declarada, de código sem origem e sem origem. O CRM informa a cobertura dos negócios do período.
As pendências com vínculo decidido anteriores à janela de 90 dias aparecem em
`cobertura_investimento.fora_janela_importacao`, com data, campanha e centavos. Continuam no gasto observado
e ficam fora das próximas janelas automáticas.

A aba Campanhas usa `anuncios_sem_candidata` e `campanhas_para_anuncios` para mostrar as opções ao dono.
Quando uma pendência legada não tem nome gravado, a tela e a API mostram o ID externo porque não há nome
para recuperar dessa linha. A prova preserva o rótulo disponível quando a decisão foi gravada.
Com a chave completa, `POST ?projeto=...&atribuicao=1` recebe
`{ "anuncio_decisao": { "plataforma": "meta", "referencia": "...", "acao": "ignorar", "por": "..." } }`.
Use a referência exibida para o próprio projeto. A ação `atribuir` também requer `campanha` cadastrada no projeto
e usa o fluxo de vínculo manual, com lançamento na próxima importação. A decisão vale para o anúncio inteiro,
em todos os períodos, inclusive gastos futuros. O CSV de Campanhas declara o nome, o valor e as datas de cada
ignorado no recorte. Para `desfazer`, use a referência do
item em `ignorados`. A migração `20270106000000_decisoes_anuncios.sql` vem depois de
`20270105000000_reconciliacao.sql` e antes de publicar o importador, o relatório e o painel da F6b.

Os três filtros se combinam. As datas são em UTC: `03:00:00Z` é meia-noite em Brasília. Os dias de `por_dia` são
contados no fuso da função `fuso()` do banco (Brasília, se você não mudou).

### Respostas

| Código | Quando |
|---|---|
| 200 | O relatório (ou a lista de sites), em JSON. |
| 400 | Período inválido: datas fora do formato, `desde` depois de `ate` ou mais de 400 dias. |
| 401 | Chave errada ou ausente (a chave do CRM, `RESULTADO_CHAVE`, só grava negócios e resultados: lê nada). |
| 403 | Chave de leitura pedindo outra coisa (configurações, negócios, gravar, um parâmetro fora da tabela acima) ou, com `projeto:chave`, outro projeto. |
| 500 | Falha no banco. Os *Logs* da função no Supabase dizem o motivo (quase sempre, faltou rodar uma migração). |

Erros vêm como `{ "erro": "mensagem" }`. A função aceita chamadas de qualquer site (CORS aberto), mas sem a chave
não devolve nada.

### O que vem no JSON

Números de visitas são **visitas** (abas abertas no site, renovadas depois de 30 minutos parada ou ao chegar por outra campanha; a mesma "Visitas" do painel); `p75` quer dizer que 75% das
medições ficam nesse valor ou melhor. Tempos em segundos (`_s`) ou milissegundos (`_ms`).

| Campo | O que tem |
|---|---|
| `projeto`, `desde`, `ate`, `filtros` | O que foi pedido. |
| `resumo` | `sessoes` (visitas), `visitantes`, `visualizacoes` (páginas abertas), `paginas_por_sessao`, `tempo_medio_sessao_s`, `tempo_medio_pagina_s`, `sairam_na_primeira_pagina`, `conversoes`, `taxa_conversao` (%). |
| `anterior` | O mesmo `resumo` no período anterior de mesma duração. |
| `por_dia` | `dia`, `sessoes`, `visitantes`. |
| `por_dia_anterior` | O mesmo `por_dia` no período anterior de mesma duração (o gráfico de visitas da Essencial compara as duas curvas). |
| `fontes` | `fonte`, `meio`, `sessoes`, `visitantes`, `conversoes`. |
| `valor_por_fonte` | `fonte`, `meio`, `valor`: a soma do valor das metas, inclusive as que o CRM informou. |
| `campanhas` | `campanha`, `fonte`, `sessoes`, `conversoes`. |
| `sem_utm` | `sessoes` e `conversoes` das visitas sem UTM de campanha. Somadas às linhas de `campanhas`, fecham com `resumo`. |
| `entradas` | `entrada` (página por onde a visita entrou), `sessoes`, `conversoes`. |
| `dispositivos` | `dispositivo`, `sistema`, `navegador`, `sessoes`. |
| `por_aparelho` | `dispositivo`, `rede`, `sessoes`, `conversoes`, `lcp_p75_ms`, `inp_p75_ms`, `cls_p75`, `amostras_lcp`, `amostras_inp`, `amostras_cls` (medições de cada indicador) e `amostras` (= `amostras_lcp`, para painéis antigos). |
| `localidade` | `fuso`, `idioma`, `sessoes`, `conversoes`. |
| `paginas` | `caminho`, `visualizacoes`, `sessoes`, `visitantes`, `tempo_medio_s`, `rolagem_media` (%), `saidas`, `taxa_saida` (%), `lcp_p75_ms`, `inp_p75_ms`, `cls_p75`, `carga_p75_ms`, `amostras_lcp`, `amostras_inp`, `amostras_cls`. |
| `vitals` | `lcp_p75_ms`, `inp_p75_ms`, `cls_p75` do site todo; `amostras_lcp`, `amostras_inp`, `amostras_cls` (o INP só existe com toque ou clique, então costuma ter menos) e `amostras` (= `amostras_lcp`). |
| `secoes` | `caminho`, `secao`, `viram`, `aberturas`, `alcance` (%), `tempo_medio_s`. |
| `cliques` | `caminho`, `alvo` (texto do botão ou link), `destino` (domínio, nos links), `cliques`, `sessoes`. Os 100 mais clicados. |
| `nunca_clicados` | `caminho`, `alvo`: apareceram na tela e ninguém clicou. |
| `mapa_calor` | `caminho`, `disp`, `x` (% da largura), `y` (px desde o topo), `n` (cliques na célula). Só sem `&mapa=0`: com `&mapa=0` o relatório não calcula o mapa, e `&mapa=1` devolve só `mapa_calor` e `alturas` (o painel pede assim ao abrir a aba Mapa). |
| `alturas` | `caminho`, `disp`, `altura` (px da página), `cliques`. Como `mapa_calor`. |
| `funil_base` | Visitas do resumo após os mesmos filtros, igual a `resumo.sessoes`. A presença do campo indica a semântica de progressão acumulada. |
| `funil` | `etapa`, `ordem`, `alcance` (fez o passo em qualquer ordem, também disponível como `sessoes`), `progressao` (fez todos até aqui em ordem) e `pararam` (a progressão confirmada terminou aqui, sem completar o funil). O primeiro passo, “visitou o site”, vale a base inteira nas duas medidas. |
| `funil_transicoes` | Pares de etapas do SDK, com `i` (ordem de destino), `de`, `para`, `elegiveis` (progressão até `de`), `avancos` (progressão até `para`), `sem_avanco` (diferença, incluindo ordem desconhecida), `ordem_desconhecida` (elegíveis que fizeram `para` sem relógio suficiente para confirmar o avanço), `sem_anterior` (alcance de `para` fora da progressão até `para`), `mediana_s` e `n_tempo` dos avanços, e `por` (`fonte`, `entrada`, `disp`: os 5 maiores recortes por base elegível, com `valor`, `elegiveis`, `avancos`). A taxa de avanço é `avancos / elegiveis` quando a base é positiva. |
| `funil_sequencia` | `passos` é o número de etapas do SDK, `declarado` indica ordem definida nas configurações e `visitas` é a progressão até o último passo. A soma de `funil[].pararam` mais `visitas` dá `funil_base`. `ordem_desconhecida` conta visitas que fizeram todas as etapas do SDK mas têm relógio ausente, quando há pelo menos duas etapas. |

| `tempo_etapas` | `etapa`, `mediana_s` (desde o passo anterior), `n`. |
| `funil_por_entrada` | Alcance por página de entrada, com `entrada`, `etapa`, `ordem` e `sessoes`. “Visitou o site” traz a base daquela página. |
| `entradas_funil` | `entrada`, `origem`, `sessoes` (visitas do resumo no grupo) e `chegaram_ao_fim` (progressão até o fim). As bases somam `funil_base` e as conclusões somam `funil_sequencia.visitas`. |
| `campos` | `caminho`, `campo`, `chegaram`, `erros`, `pararam`. |
| `campos_anterior` | O mesmo `campos` no período anterior. |
| `campos_erros` | `caminho`, `campo`, `erro` (motivo da validação do navegador, como `valueMissing` ou `typeMismatch`), `n`. |
| `goals` | `nome`, `vezes`, `sessoes`, `taxa` (%), `valor`. Uma visita pode cumprir várias metas. |
| `metas_por_origem` | `nome`, `fonte`, `meio`, `sessoes`, `vezes`, `valor` da meta. Para cada nome, as origens somam os valores de `goals`. |
| `total_erros` | Ocorrências de erro no período e filtros selecionados, inclusive fora dos 50 grupos da lista `erros`. |
| `eventos` | `nome`, `vezes`, `sessoes`. |
| `eventos_props` | `nome`, `campo`, `valor`, `vezes`, `sessoes`. |
| `erros` | `caminho`, `mensagem`, `fonte`, `vezes`, `sessoes`, `ultimo`. Os 50 mais frequentes. |
| `pessoas` | `pessoas`, `voltaram`, `visitas_reconhecidas`. `null` se "Reconhecer quem volta" estiver desligado. |
| `config` | O que está ligado nas Configurações (`{}` = padrão). |
| `site` | O endereço do site usado no fundo do mapa de calor. |

Campo sem dado vem `null` (por exemplo, `visitantes` de visitas da versão 1, que não tinham o código do dia). Listas
vazias vêm `[]`. Nenhum campo traz o código do visitante, IP ou qualquer coisa que identifique alguém: só contagens.
O cabeçalho `x-chave-tipo` da resposta diz o que a chave pode: `leitura` ou `completa`.

No funil, o servidor conta a primeira ocorrência de cada etapa do SDK no período. Empates no relógio do navegador contam em ordem. A partir da segunda etapa do SDK, relógio ausente impede confirmar a passagem. Etapas declaradas que ninguém fez aparecem com zero. Sem declaração, a ordem é deduzida dos eventos do período. Quando só existe o passo “visitou o site”, a progressão termina nele para toda a base.

**Por que um campo vem vazio.** `null` ou `[]` quase sempre é uma destas causas, não "zero":

| Campo | Vazio quando |
|---|---|
| `visitantes` | "Visitante do dia" desligado nas Configurações, ou visitas da versão 1. |
| `tempo_*`, `rolagem_media`, `secoes` | Tempo desligado. |
| `vitals`, `lcp_p75_ms`… | Velocidade desligada. `inp_p75_ms` só existe quando alguém toca ou clica. |
| `erros` | Erros desligados. |
| `goals`, `metas_por_origem`, `conversoes`, `taxa_conversao` | Metas desligadas, ou o site não chama `Telemetria.goal`. |
| `funil_transicoes`, `tempo_etapas` | O período não tem pares de etapas do SDK para a medida. |
| `campos*` | Nenhum formulário com campo que tenha `name`, `id` ou `data-tel`. |
| `pessoas` | "Reconhecer quem volta" desligado. |
| `mapa_calor`, `alturas` | Pedido com `&mapa=0`, ou cliques desligados. |
| Campanhas: `contatos` | Nenhuma meta marcada como contato, ou dias antes de ligar as metas (desconhecido, não zero). |
| Campanhas: `receita`, `fechamentos` | Nenhum negócio recebido do CRM. |
| Campanhas: `retorno`, `custo_por_ganho` | Falta gasto conferido em algum dia, cobertura da origem parcial, base do CRM não declarada completa, ou visão `calendario`. |

---

## 3. Receitas com a API

### Terminal (CSV com `jq`)

```
curl -s -H "x-chave: $TEL_CHAVE" "https://SEU-ID.supabase.co/functions/v1/relatorio?projeto=meu-site&dias=30" \
  | jq -r '["fonte","meio","visitas","conversoes"], (.fontes[] | [.fonte, .meio, .sessoes, .conversoes]) | @csv' > fontes.csv
```

### Google Planilhas que se atualiza sozinha

1. Na planilha: **Extensões → Apps Script**. Cole o código abaixo, troque `meu-site` e salve.
2. **Configurações do projeto** (engrenagem) → **Propriedades do script**: crie `TELEMETRIA_URL` com
   `https://SEU-ID.supabase.co/functions/v1/relatorio` e `TELEMETRIA_CHAVE` com a chave.
3. Rode `atualizarTelemetria` uma vez (o Google pede autorização) e depois, em **Acionadores** (relógio), crie um
   acionador diário para ela.

```js
// Escreve três abas na planilha com os últimos 30 dias. A chave fica nas Propriedades do script, não nas células.
function atualizarTelemetria() {
  const p = PropertiesService.getScriptProperties();
  const resposta = UrlFetchApp.fetch(p.getProperty('TELEMETRIA_URL') + '?projeto=meu-site&dias=30',
    { headers: { 'x-chave': p.getProperty('TELEMETRIA_CHAVE') } });
  const r = JSON.parse(resposta.getContentText());
  escrever('Por dia', r.por_dia, ['dia', 'sessoes', 'visitantes']);
  escrever('Fontes', r.fontes, ['fonte', 'meio', 'sessoes', 'visitantes', 'conversoes']);
  escrever('Páginas', r.paginas, ['caminho', 'visualizacoes', 'sessoes', 'tempo_medio_s', 'lcp_p75_ms']);
}
function escrever(nome, linhas, colunas) {
  const planilha = SpreadsheetApp.getActive();
  const aba = planilha.getSheetByName(nome) || planilha.insertSheet(nome);
  aba.clearContents();
  aba.getRange(1, 1, 1, colunas.length).setValues([colunas]);
  if (linhas.length) aba.getRange(2, 1, linhas.length, colunas.length).setValues(linhas.map((l) => colunas.map((c) => l[c] ?? '')));
}
```

Quem pode editar o script pode ver as Propriedades, e portanto a chave: use numa planilha só sua.

### Excel (Power Query)

**Dados → Obter dados → De outras fontes → Consulta em branco → Editor Avançado**, cole e troque o endereço, o site e
a chave:

```
let
  r = Json.Document(Web.Contents("https://SEU-ID.supabase.co/functions/v1/relatorio",
        [Query = [projeto = "meu-site", dias = "30"], Headers = [#"x-chave" = "SUA-CHAVE"]])),
  fontes = Table.FromRecords(r[fontes])
in
  fontes
```

Troque `fontes` por outro campo da tabela acima para outra lista. A chave fica gravada dentro do arquivo do Excel: não
mande esse arquivo para ninguém.

---

## 4. Metabase e Looker Studio: acesso só-leitura ao banco

Ferramentas de painel conversam melhor com o banco do que com uma API. Em vez de entregar a chave do relatório, crie
um usuário do banco que **só** pode pedir o relatório pronto: ele não lê as tabelas (nem os eventos um a um, nem o
código do visitante do dia), não muda Configurações e não chama nenhuma outra função.

**Criar** (SQL Editor do Supabase; troque a senha por uma forte):

```sql
create role telemetria_leitura login password 'TROQUE-POR-UMA-SENHA-FORTE';
grant usage on schema public to telemetria_leitura;
grant execute on function public.relatorio(text, timestamptz, timestamptz, text, text, text) to telemetria_leitura;
```

**Tirar o acesso** quando não precisar mais:

```sql
drop owned by telemetria_leitura;
drop role telemetria_leitura;
```

**Conectar.** No Supabase, botão **Connect** → **Session pooler**: copie o host, a porta e o banco (`postgres`). O
usuário aparece como `postgres.SEU-ID`: use `telemetria_leitura.SEU-ID`, com a senha que você criou. Ative SSL.

**Consultas.** O relatório vem em JSON; `jsonb_to_recordset` transforma cada lista numa tabela:

```sql
-- visitas por dia nos últimos 30 dias
select x.* from jsonb_to_recordset(relatorio('meu-site', now() - interval '30 days') -> 'por_dia')
  as x(dia date, sessoes int, visitantes int);

-- fontes, com conversões
select x.* from jsonb_to_recordset(relatorio('meu-site', now() - interval '30 days') -> 'fontes')
  as x(fonte text, meio text, sessoes int, visitantes int, conversoes int);

-- páginas, com velocidade
select x.* from jsonb_to_recordset(relatorio('meu-site', now() - interval '30 days') -> 'paginas')
  as x(caminho text, visualizacoes int, sessoes int, tempo_medio_s int, lcp_p75_ms int, inp_p75_ms int, cls_p75 numeric);

-- só o resumo, uma linha
select x.* from jsonb_to_record(relatorio('meu-site', now() - interval '30 days') -> 'resumo')
  as x(sessoes int, visitantes int, conversoes int, taxa_conversao numeric);
```

Para outro período ou filtro: `relatorio('meu-site', desde, ate, caminho, fonte, disp)`, por exemplo
`relatorio('meu-site', '2026-11-01', '2026-12-01', null, 'instagram', null)`. Os nomes das colunas são os da tabela
da seção 2.

- **Metabase:** Admin → Bancos de dados → Adicionar → PostgreSQL, com os dados acima. Depois, **Novo → Consulta SQL**
  e cole uma das consultas.
- **Looker Studio:** Adicionar dados → **PostgreSQL**, com os dados acima e "Ativar SSL" marcado (se pedir o
  certificado, baixe em Project Settings → Database → SSL Configuration). Escolha **Consulta personalizada** e cole
  uma das consultas.

Cada consulta calcula o relatório inteiro do período. Para painéis que se atualizam a cada poucos minutos com muitos
dados, prefira períodos curtos ou o cache da própria ferramenta.

---

## 5. O caminho de uma venda, conferível no seu banco

A receita por campanha do painel não é uma estimativa de caixa-preta: cada passo é uma linha no seu Postgres.

1. **Visita.** O script dá um código a cada visita; `visitas_origem` guarda quando ela entrou e de onde veio (fonte,
   meio, `utm_campaign`), pelo prazo de "Guardar a origem das visitas".
2. **Contato.** Com `data-tel-visita` no link do WhatsApp, o código vai no texto da conversa; o atendente cola no CRM.
3. **Negócio.** O CRM manda o negócio com o código (README, "Negócios do CRM"): `negocios` (estágio, data, receita) e
   `negocios_codigos` (a visita, a data do contato e a origem copiada da visita na hora, que não muda depois).
4. **Campanha.** `campanha_da_utm()` liga a `utm_campaign` à campanha cadastrada, com a mesma regra do painel.
5. **Safra e receita.** Na visão safra (padrão), o negócio ganho conta no período em que a visita entrou; o retorno só
   aparece com gasto conferido em todos os dias e base do CRM completa. Na visão calendário, conta na data do
   fechamento, sem retorno.

Para abrir um negócio passo a passo (SQL Editor, como dono do banco; troque o projeto e o id):

```sql
-- de um negócio até a campanha
select n.id as negocio, n.estagio, n.data as fechado_em, n.receita,
       c.sessao as visita, c.data as contato_em, c.entrada as visita_entrou,
       coalesce(c.fonte, o.fonte) as fonte, coalesce(c.meio, o.meio) as meio,
       coalesce(c.campanha, o.campanha) as utm_campaign, cp.nome as campanha
from negocios n
join negocios_codigos c on c.projeto = n.projeto and c.negocio = n.id
left join visitas_origem o on o.projeto = c.projeto and o.sessao = c.sessao
left join campanhas cp on cp.projeto = n.projeto and cp.id = campanha_da_utm(n.projeto, coalesce(c.campanha, o.campanha))
where n.projeto = 'meu-site' and n.id = 'opp-123';
```
