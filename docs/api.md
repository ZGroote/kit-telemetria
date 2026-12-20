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
| `projeto` | `meu-site` | O site. Sem ele, a resposta é a lista de sites (`id`, `nome`, `sessoes`). |
| `dias` | `30` | Os últimos N dias, de 1 a 400. Padrão: 30. |
| `desde`, `ate` | `2026-11-01T03:00:00Z` | Período livre em ISO 8601, no máximo 400 dias. `ate` não entra (é o fim, exclusivo). Use no lugar de `dias`. |
| `caminho` | `/precos` | Só visitas que passaram por essa página. |
| `fonte` | `instagram` | Só visitas que vieram dessa fonte. |
| `disp` | `celular` | Só visitas desse tipo de aparelho (`celular`, `tablet`, `computador`). |
| `campanhas` | `1` | Em vez do relatório, a tabela de campanhas da aba Campanhas: investimento, contatos, negócios, receita e retorno de cada uma. Aceita `visao` (`safra`, padrão, ou `calendario`) e `toque` (`ultimo`, padrão, ou `primeiro`), com `dias` ou `desde`/`ate`; os filtros acima não valem aqui. Cada campanha e o total trazem `cobertura_investimento` (`estado`: `completa`, `parcial`, `pendente`, `sem_dias` ou `desconhecida`; `dias_previstos`, `dias_verificados`, `dias_pendentes` e, na campanha, os primeiros `pendentes`): sem o gasto conferido em todos os dias, `retorno`, `custo_por_ganho` e `custo_por_contato` vêm `null`. `cobertura.metas_desde` é o primeiro dia inteiro com a medição de contatos de hoje (metas ligadas, mesma definição de contato); com `cobertura.metas_completa = false` (período começa antes), `contatos` e `custo_por_contato` vêm `null`. Uma resposta sem `cobertura_investimento` (servidor anterior) não prova o gasto: o painel trata retorno e custos como indisponíveis. O mesmo vale para campanha com `identidade.estado = "conflito"`
 (duas campanhas com a mesma chave de `utm_campaign` e visitas que não foram para nenhuma; o total lista em `campanhas_em_conflito`). Campos: README, seção 6, "Ler os dados por programa (API)". |

Os três filtros se combinam. As datas são em UTC: `03:00:00Z` é meia-noite em Brasília. Os dias de `por_dia` são
contados no fuso da função `fuso()` do banco (Brasília, se você não mudou).

### Respostas

| Código | Quando |
|---|---|
| 200 | O relatório (ou a lista de sites), em JSON. |
| 400 | Período inválido: datas fora do formato, `desde` depois de `ate` ou mais de 400 dias. |
| 401 | Chave errada ou ausente. |
| 403 | Chave de leitura pedindo outra coisa (configurações, gravar) ou, com `projeto:chave`, outro projeto. |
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
| `funil` | `etapa`, `ordem`, `sessoes` (alcance: visitas que chegaram ao passo, em qualquer ordem). |
| `funil_transicoes` | Um item por par de passos seguidos: `de`, `para`, `elegiveis` (chegaram a `de`), `avancos` (fizeram `para` depois de `de`, no relógio do navegador; empate no mesmo segundo conta como depois), `sem_avanco`, `ordem_desconhecida` (script antigo, sem relógio), `sem_anterior` (chegaram a `para` sem `de` antes), `mediana_s` e `n_tempo`, e `por` (`fonte`, `entrada`, `disp`: as 5 maiores, com `valor`, `elegiveis`, `avancos`). Vale a 1ª vez de cada passo na visita; só os passos dentro do período. |
| `funil_sequencia` | `passos`, `visitas` (fizeram todos na ordem), `ordem_desconhecida`. |

| `tempo_etapas` | `etapa`, `mediana_s` (desde o passo anterior), `n`. |
| `funil_por_entrada` | `entrada`, `etapa`, `ordem`, `sessoes`. |
| `entradas_funil` | `entrada`, `origem`, `sessoes`, `chegaram_ao_fim`. |
| `campos` | `caminho`, `campo`, `chegaram`, `erros`, `pararam`. |
| `campos_anterior` | O mesmo `campos` no período anterior. |
| `campos_erros` | `caminho`, `campo`, `erro` (motivo da validação do navegador, como `valueMissing` ou `typeMismatch`), `n`. |
| `goals` | `nome`, `vezes`, `sessoes`, `taxa` (%), `valor`. |
| `eventos` | `nome`, `vezes`, `sessoes`. |
| `eventos_props` | `nome`, `campo`, `valor`, `vezes`, `sessoes`. |
| `erros` | `caminho`, `mensagem`, `fonte`, `vezes`, `sessoes`, `ultimo`. Os 50 mais frequentes. |
| `pessoas` | `pessoas`, `voltaram`, `visitas_reconhecidas`. `null` se "Reconhecer quem volta" estiver desligado. |
| `config` | O que está ligado nas Configurações (`{}` = padrão). |
| `site` | O endereço do site usado no fundo do mapa de calor. |

Campo sem dado vem `null` (por exemplo, `visitantes` de visitas da versão 1, que não tinham o código do dia). Listas
vazias vêm `[]`. Nenhum campo traz o código do visitante, IP ou qualquer coisa que identifique alguém: só contagens.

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
