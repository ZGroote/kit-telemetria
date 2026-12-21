# AGENTS.md

Guia para agentes de programação (e pessoas) que vão mexer neste repositório.
O manual de uso está no [README.md](README.md); aqui ficam o mapa do código, as regras que não podem quebrar
e o passo a passo para estender. Nomes de variáveis, comentários e textos estão em português do Brasil: mantenha assim.

## O que é

Analytics para sites, sem cookies e sem guardar IP. Três peças, sem build e sem dependências no navegador:

```
sdk/telemetria.js ──POST lotes──> supabase/functions/coletar ──insert──> tabela eventos (Postgres)
   (no site)        <──GET config──      (Deno, pública)                      │
                                                                               │ SQL: relatorio()
painel/index.html ──GET/POST + x-chave──> supabase/functions/relatorio ───────┘
   (1 arquivo)                               (Deno, exige a chave)
```

## Mapa dos arquivos

| Arquivo | Papel | Pontos de entrada |
|---|---|---|
| `sdk/telemetria.js` | Script do site, JS ES5 sem dependências. Coleta, junta em lotes de até 60 eventos e envia com `sendBeacon`. | `abrirPagina`, `fecharPagina`, `por(tipo, dados)`, `enviar`, `permitido`, `window.Telemetria` |
| `sdk/transparencia.js` | Seção de transparência para a página de privacidade do site: lê `GET ?projeto=` da coleta e escreve só o que está ligado, sem `innerHTML`. | `montar(config)` |
| `supabase/functions/_shared/regras.ts` | Regras puras, sem I/O: campos aceitos por tipo, máscara de textos, robôs, origem da visita, configurações. | `TIPOS`, `limpar`, `texto`, `eRobo`, `origemDaVisita`, `lerConfig`, `permitidoPelaConfig`, `mensagemAlertas`, `enviarAlertas` (confere o destino com `destinoWebhook`: IP resolvido, rede interna só com `WEBHOOK_REDE_INTERNA=1`), `alertasCampanhas` (alertas de campanha: ativa, normal ou indeterminada), `digito`/`lerVisita` (dígito verificador do código da visita; o `telemetria.js` tem a mesma conta) |
| `supabase/functions/coletar/index.ts` | Recebe os lotes. Ordem das barreiras: tamanho → formato → robô → projeto/origem → limite (`porteiro`) → campos → configuração → insert. `GET ?projeto=` devolve a configuração e `guardar_dias` (lidos pelo script e pela página de transparência). Depois de responder, se o projeto tem webhook, verifica os alertas (`alertas_verificar`, no máximo 1x por `ALERTAS_MINUTOS`) e, na mesma vez, os de campanha (`campanhas_tabela` + `alertasCampanhas` + `alertas_novos`). Com conta de anúncios nos segredos, puxa o gasto do Meta Ads e do Google Ads (`anuncios_vez`, no máximo 1x por `ANUNCIOS_HORAS`). | `Deno.serve`, `verificarAlertas`, `alertasDeCampanha`, `puxarAnuncios` |
| `supabase/functions/_shared/campanhas.ts` | Tabela de campanhas com a cobertura do gasto numa leitura só (`campanhas_com_cobertura`; banco antigo: cobertura antes da tabela) e alertas de campanha, recebendo o banco: o relatório e a coleta chamam, e o `teste-piloto.mjs` roda o mesmo código. | `tabelaCampanhas`, `alertasDeCampanha` |
| `supabase/functions/_shared/anuncios.ts` | Gasto do Meta Ads (Insights, `META_VERSAO`) e do Google Ads (REST `googleAds:search`, `GOOGLE_VERSAO`) por campanha e dia; par pelo `utm_campaign`; lança como investimento só por rpc (`anuncios_dados`, `investimento_lancar_em`, `anuncios_salvar`), porque o cliente da VPS não tem os filtros do PostgREST. | `contasDoProjeto`, `planoAnuncios`, `importarAnuncios` |
| `supabase/functions/_shared/conversoes.ts` | Conversões para a Meta (Conversions API) e o Google (Data Manager API), desligadas por padrão. O contato vira hash e segue; nem ele nem o hash são gravados, só o recibo (`conversoes_enviadas`). A normalização é repetida em `idsDe`, no script: mude nos dois (`teste-sdk.mjs` compara). | `contasConversao`, `normalizar`, `repassar` |
| `supabase/functions/relatorio/index.ts` | Relatório e configurações, protegido por `x-chave` (segredo `RELATORIO_CHAVE`). Resultados do CRM com `RESULTADO_CHAVE`; só consulta (relatório, lista, campanhas) com `LEITURA_CHAVE` (`projeto:chave` só abre aquele projeto). | `Deno.serve` |
| `supabase/migrations/*.sql` | Esquema e relatório em SQL. Rodam em ordem de nome. | `porteiro()`, `eventos_filtrados()`, `relatorio_periodo()`, `relatorio_extra()`, `relatorio()`, `pessoas_periodo()`, `campos_erros()`, `projetos_resumo()`, `registrar_resultado()`, `alertas_verificar()`, `alertas_confirmar()`, `alertas_novos()`, `anuncios_vez()`, `anuncios_dados()`, `anuncios_salvar()` |
| `painel/index.html` | Painel em um arquivo (HTML + CSS + JS), em dois scripts. **Parte 1** (`<script id="puras">`): funções puras, sem página, rede nem armazenamento (idioma `escolherIdioma`/`usarIdioma`/`T`, formatação `num`/`pct`/`moeda`, datas, `apiDe`, `semProvaDoGasto`, planilha `lerCsv`/`lerValor`/`negociosDaPlanilha`, `qrMatriz`), testadas no Node pelo `teste-puras.mjs`. **Parte 2**: estado, cliente da API (`pedir`/`pedirRede`) e tela, em seções marcadas com `// ---- `. Modo demonstração com `?demo`. Relatório em abas (`ABAS`, link `#aba`), cada uma montada só quando aberta. | `h()`, `bloco()`, `tabela()` (ordena pelo cabeçalho com `ordenavel()`), `sv()` e `caixaGrafico()` (gráficos em SVG sem biblioteca, com a dica no mouse: `graficoVisitas()`, `graficoFontes()`), `carregar()` (monta `abas`, `pontosAtencao()` e `desenhar`), `abaCampanhas()`, `gerarDemo()`, listas `coleta` e `modos`, `linksCurtos()` (Links de divulgação; `paginaLinkCurto()` monta o arquivo do link curto; `qrMatriz()` gera o QR code, sem dependência), `mapaCalor()` (abre a página num iframe da altura de uma tela, `?telemetria=off&mapa`, e manda `postMessage({telMapa: y})` ao rolar; o script do site, com `?mapa`, rola até `y`) |
| `painel/index.html`, bloco `Estudio` | Aba Meu painel (`#painel`): layouts de cartões por projeto no `localStorage`, editor, JSON de importação/exportação validado em `validarPasta`/`validarCartao` (só lista de cartões, nunca código). CSS da aba só com `body.e-ativo`. Guia em `docs/EDITOR.md`; modelos em `modelos/`. | `Estudio.abrir`, `Estudio.ativar`, `metricas()` (o que um cartão pode mostrar), `compativel()` (fórmulas permitidas) |
| `painel/manifest.webmanifest`, ícones em `painel/` | Manifesto e ícones para instalar o painel pelo navegador (Chrome/Edge) como aplicativo, mantendo `painel/index.html` como arquivo único. | |
| `app/` | Aplicativo de computador (Tauri 2) para Windows, Mac e Linux: só embrulha `painel/index.html`, sem build no painel. Gerado no GitHub Actions por `.github/workflows/app.yml`. | |
| `examples/` | Instalação em HTML, WordPress, Next.js, React, Vue e banner de consentimento. `monitorar/`: tarefa do GitHub Actions que vigia o sistema de fora (falha = e-mail do GitHub). | `silenciosos()` e `silencioTotal()` em `monitorar.mjs` (testados em `teste-regras.mjs`) |
| `teste-regras.mjs`, `teste-instalar.mjs`, `teste-sql.mjs`, `teste-retencao.mjs`, `teste-sdk.mjs`, `teste-painel.mjs`, `teste-transparencia.mjs`, `teste-estudio.mjs` | Testes sem servidor (rodam no CI). | |
| `teste.mjs` | Teste de ponta a ponta contra um Supabase de verdade (precisa de `TEL_URL` e `TEL_CHAVE`). | |
| `servidor/` | Opção sem Supabase (VPS): `main.ts` roda as mesmas `coletar` e `relatorio`; `supabase-pg.ts` faz o papel do supabase-js num Postgres comum (o `deno.json` troca o import); `migrar.ts` aplica as migrações ao subir; `compose.yml` com Postgres, Caddy e backup diário; `conferir.sql` é a impressão digital do banco para conferir uma restauração ou mudança; `esvaziar.sql` prepara uma instalação nova para receber os dados de outra (recusa banco com dados). | Função nova usando outra parte do supabase-js? Implemente em `supabase-pg.ts`. Mudou a versão do supabase-js nas funções? Mude a chave do `deno.json` junto. |
| `instalar.mjs` | Instalação automática do servidor (cadastra o site, migrações, chave e funções). `--simular` só mostra; `--testar` roda o `teste.mjs` no fim. | |

### Tabelas

- `projetos (id, nome, origens text[], guardar_dias, config jsonb, alertas jsonb, alertas_checado)`: um por site. `config` vazio = padrão (`CONFIG_PADRAO` em `regras.ts`); é público (o script lê). `alertas` = `{ webhook, painel }`, segredo: nunca entra no `GET` da coleta.
- `alertas_estado (projeto, regra, chave, desde)`: alertas já enviados e ainda ativos (o silêncio até a condição limpar). `alertas_verificar` só limpa as próprias regras (conversao, lcp, erro); as de campanha saem por `alertas_novos`, e só quando julgadas normais.
- `anuncios_estado (projeto, tentativa, resultado jsonb)`: última importação do gasto de anúncios (quantos lançou, campanhas sem par, erro). Nunca guarda conta nem token: eles ficam nos segredos.
- `conversoes_enviadas (projeto, chave, plataforma, em, erro)`: recibo das conversões mandadas à Meta e ao Google; nunca o contato nem o hash. `conversao_reservar` impede o segundo envio e apaga recibo com mais de 100 dias.
- `coleta_mudancas (projeto, em, metas, conversoes, guardar_atribuicao_dias, contatos_mudou)`: histórico de liga/desliga das metas, da definição de contato e da retenção da origem (gatilho `projetos_coleta`). `metas_desde()` dá o primeiro dia inteiro medido; `campanhas_periodo` não conta contatos antes dele (desconhecido, não zero).
- `eventos (id, criado, projeto, sessao, pv, tipo, caminho, dados jsonb, visitante, pessoa)`: tudo que o site manda.

  `sessao` = aba (sessionStorage), renovada depois de 30 min parada ou ao chegar por outra campanha (`novaVisita()` no script); `pv` = uma abertura de página; `visitante` = código do dia; `pessoa` = só com consentimento.
- `visitas_origem (projeto, sessao, entrada, fonte, meio, campanha, caminho, marcada)` e `visitas_metas (projeto, sessao, nome, primeiro)`:
  retenção própria da atribuição (`projetos.guardar_atribuicao_dias`; null = desligado e apagado na faxina). Gravadas pelo
  gatilho `eventos_atribuicao` (a view com `entrada: 1` vence; `eventos.criado` é a hora de chegada, não do clique); ao
  ligar o prazo, `projetos_atribuicao_ligada` aproveita os eventos dentro do prazo e `atribuicao_desde` marca a cobertura.
  Sem visitante, pessoa ou meta do CRM. Atribuição e ROI leem destas tabelas, nunca de `eventos` (que a faxina apaga).
- `campanhas (id, projeto, canal, nome, utm_campaign, proxy, inicio, fim)`: `utm_campaign` e `canal` imutáveis (`campanha_salvar()`);
  UTM validada por `lerUtmCampanha()` (recusa o que `texto()` mascararia). `investimentos (…, substituido_por, motivo, chave)`:
  só por `investimento_lancar()` (correção transacional, idempotente pela `chave`), FK `(projeto, campanha)`.
  `projetos.atribuicao` (privado, nunca no GET da coleta) é lido por `lerAtribuicao()`.
- Identidade da campanha: visita, negócio e gasto vão para a campanha por `campanha_da_utm()` (SQL) / `resolverCampanha()`
  (`regras.ts`), a mesma regra (idêntica → `campanha_apelidos` → única com a mesma `campanha_chave()`/`chaveCampanha()`);
  `teste-sql.mjs` compara as duas. Nunca case por `lower(utm_campaign)` direto. `anuncio_vinculos (projeto, plataforma,
  conta, externo, campanha, origem)` liga o gasto pelo ID da plataforma; decisões manuais em `campanha_decisoes`. O ID da
  conta de anúncios não vai ao painel (`semConta` no relatório).
- `sais (dia, sal)`: sal aleatório do dia; o de ontem é apagado na primeira coleta do dia.
- `limites (chave, minuto, n)`: contador por minuto, `unlogged`. Chaves são hashes com sal, nunca IP.

Todas com RLS ligado e **sem políticas**; as funções SQL que leem ou gravam dados têm `revoke execute` de `anon`/`authenticated`.
Só as Edge Functions, com a service role, acessam.

### Tipos de evento

| Tipo | Quando | `dados` |
|---|---|---|
| `view` | abriu página (inclusive troca de rota em SPA) | `titulo, ref, utm, clid, disp, nav, so, largura, rede, fuso, idioma`; o servidor acrescenta `fonte, meio, campanha` |
| `tempo` | ao esconder/fechar a página; reenviado acumulado (o SQL usa o maior valor por `pv`) | `ativo_s, rolagem, secoes`, e só na 1ª página da aba `lcp, cls, inp, ttfb, carga` |
| `clique` | qualquer clique; fora de `a, button, [role=button], [data-tel], summary` vira `alvo: "(fora de botão)"` | `alvo, tag, destino` (domínio de link para fora, ou `tel`/`mailto`), `x` (% da largura), `y` (px do topo), `h` (altura da página) |
| `campo` | 1º foco num campo de formulário na página (`acao: foco`) e recusa da validação do navegador (`acao: erro`) | `campo, form, acao, erro` (só nomes, nunca o valor) |
| `inventario` | ao fechar: clicáveis que apareceram ≥50% na tela | `alvos[]` |
| `erro` | erro de JS, promise rejeitada ou arquivo que não carregou (máx. 10 por aba) | `msg, fonte` |
| `goal`, `evento`, `etapa` | chamados pelo site via `Telemetria.goal/evento/etapa` | `nome, props` / `nome, ordem` |
| `goal` com `props.origem = "crm"` | o CRM avisou o que a visita virou: `POST relatorio?resultado=1` (chave `RESULTADO_CHAVE`) → `registrar_resultado()`, gravado na hora da visita | `nome, props.valor` |

## Regras que não podem quebrar

1. **IP nunca é gravado.** Ele só entra no `sha256(sal || projeto|ip|ua)` dentro de `porteiro()`. Não logue, não grave, não devolva.
2. **Nada identifica alguém entre dias sem consentimento.** `pessoa` só é enviada depois de `Telemetria.consentir()` e só é gravada com `config.identificar` ≠ `off`.
3. **Todo texto gravado passa por `texto()`** (máscara de e-mail, UUID, JWT, códigos e números longos, mais o corte de tamanho). Campo novo do tipo texto: use `'s'` no `TIPOS`, que já faz isso.
4. **Só campos conhecidos.** O servidor descarta o que não está em `TIPOS`. Não aceite objetos aninhados livres.
5. **Sem URL com parâmetros.** `caminho` é só `location.pathname`; da query, só `utm_*` e o *nome* do identificador de clique.
6. **Não leia o valor de campos de formulário** nem o texto digitado. Do campo, só o nome (`data-tel`, `name`, `id`) e o tipo do erro de validação.
7. **Painel sem `innerHTML`.** Monte tudo com `h()`: texto vindo do site nunca vira HTML. No painel, cor de texto é `--cor`/`--bom`/`--med`/`--ruim` (contraste de 4,5:1) e cor de marca (barra, linha, faixa) é `--marca`/`--neutro`/`--z-*`; estado leva ícone ou texto (✓ ◐ ✕), nunca só cor.
8. **O que estiver desligado na configuração** é filtrado no navegador (`permitido`) **e** no servidor (`permitidoPelaConfig`). Mexeu num, mexa no outro.
9. **Migração aplicada não se edita.** Mudança no banco = arquivo novo em `supabase/migrations/` com nome maior, que roda por cima sem perder dados.
10. **Nenhum dado pessoal no repositório**: use `meu-site`, `exemplo.com.br`, `SEU-ID`, `SEU-PROJETO`.
11. **Migração roda em Postgres comum.** A VPS (`servidor/`) usa as mesmas migrações sem Supabase: nada de `auth.*`, `storage.*`, `vault.*`, `net.*`, `cron.*`, `create extension` nem `service_role`; só os papéis `anon` e `authenticated`. O `teste-sql.mjs` recusa.
12. **Uma regra de identidade de campanha.** Ligar visita, negócio ou gasto a uma campanha passa por `campanha_da_utm()` ou `resolverCampanha()`; duas campanhas com a mesma chave nunca dependem da ordem das linhas.

### Quais testes garantem cada regra

A documentação não garante nada sozinha: as regras acima são conferidas a cada push, e uma mudança que quebre alguma reprova.

| Regra | Teste |
|---|---|
| 1. IP nunca gravado | `teste-sql.mjs`: depois de várias coletas, nenhuma linha de nenhuma tabela contém os IPs usados |
| 2. Sem identificação sem consentimento | `teste-sdk.mjs` (cenário 6) no navegador e `teste.mjs` no servidor |
| 3. Máscara de textos | `teste-regras.mjs` (e-mail, CPF, telefone, UUID, token, JWT) |
| 4. Só campos conhecidos | `teste-regras.mjs` (`limpar`) e `teste.mjs` |
| 5. Sem URL com parâmetros | `teste-sdk.mjs` (cenário 1: o valor do `fbclid` não sai do navegador) |
| 6. Nada digitado sai do navegador | `teste-sdk.mjs` (cenários 9 e 9b) |
| 7. Painel sem `innerHTML` | CI: `grep` em `painel/index.html`, `sdk/telemetria.js` e `sdk/transparencia.js`; `teste-painel.mjs` abre o painel com um caminho malicioso e confere que não executa |
| 8. Desligado = não coletado | `teste-sdk.mjs` (cenários 5 e 5b, modo estrito), `teste-regras.mjs` e `teste.mjs` |
| Funções SQL fechadas para a chave pública | `teste-sql.mjs` (instalação limpa e atualização por cima da 2.2) |
| Atualização sem perder dados | `teste-sql.mjs`: banco da 2.2 com dados, migrações novas em ordem, mesmas linhas e relatório; o resumo da 2.2 no CHANGELOG precisa citar cada migração nova |
| Restauração | CI (job "servidor"): backup restaurado num Postgres novo, `servidor/conferir.sql` igual linha a linha e o relatório da cópia igual com a mesma chave |
| Mudar entre Supabase e VPS | CI (job "ponta-a-ponta"): Supabase → VPS → Supabase só com os dados, `conferir.sql` e relatório iguais nas três; `teste-sql.mjs`: `esvaziar.sql` recusa banco com dados |
| Fronteiras das chaves | `teste.mjs`: matriz de rotas × chaves (sem chave, errada, CRM, leitura global e por projeto); `teste-painel.mjs`: chave fora do CSV e dos layouts |
| Webhook sem SSRF | `teste-regras.mjs`: `tipoIp` e `destinoWebhook` com DNS simulado (IP resolvido, rede interna só com `WEBHOOK_REDE_INTERNA=1`) |
| 11. Migração em Postgres comum | `teste-sql.mjs` (recusa `auth.*`, `storage.*`, `net.*`, `cron.*`, `create extension`…) e o CI roda o `teste.mjs` na VPS (`servidor/`) |

## Rodar os testes

Versões fixas: dependências dos testes no `package-lock.json`, das funções no `deno.lock`, Deno e Supabase CLI no workflow.

```
npm ci && npx playwright install chromium firefox webkit
npm test                  # todos os testes sem servidor
deno check --node-modules-dir=none supabase/functions/coletar/index.ts supabase/functions/relatorio/index.ts
```

- `teste-regras.mjs`: `regras.ts` (Node 23.6+, lê TypeScript direto).
- `teste-leitura.mjs` (CI, job "servidor"): grava um volume conhecido (páginas com audiência desigual, um ano de histórico, dois sites vizinhos, atribuição ligada) e mede o relatório inicial (`&mapa=0`), o mapa (`&mapa=1`), o completo, filtros seletivos e um ano; pedidos juntos (iguais e misturados), planos das consultas de base e custo de escrita por mil eventos. Mediana e p95, ainda sem limite: antes de criar índice, pré-agregação ou partição, compare com estes números. O mapa (`relatorio_mapa`) nunca entra no relatório inicial.

- `teste-piloto.mjs`: ensaio do piloto (VAL-01) num Postgres em memória com o código das funções: Meta simulada fora do ar, de volta e corrigindo um dia; dia sem gasto conferido como zero; negócio repetido; retorno; alerta que repete até o webhook aceitar; painel com API anterior à cobertura do gasto.
- `teste-puras.mjs`: a parte 1 do painel (funções puras) direto no Node, e a garantia de que ela continua pura.
- `teste-sql.mjs`: migrações e relatório num Postgres em memória (PGlite).
- `teste-retencao.mjs`: retenção própria da atribuição (gatilho, entrada fora de ordem, faxina, desligar apaga) no mesmo PGlite.
- `teste-instalar.mjs`: o `instalar.mjs` em modo simulação (SQL, comandos, validações), sem rede.
- `teste-sdk.mjs`: o script em Chromium, Firefox, WebKit (Safari), Android e iPhone simulados, com site e coleta simulados;
  inclui o orçamento de desempenho (até 11 KB compactado, até 50 ms para rodar, nenhuma tarefa longa durante o uso).
- `teste-painel.mjs`: o painel com a função `relatorio` simulada: entrada, números, filtros, período, CSV
  (BOM, `;` e fórmulas neutralizadas), texto malicioso, Configurações, links de divulgação (link completo, arquivo do curto com a prévia escapada, QR code lido pelo `jsqr` nas versões 1 a 40) e abas (Essencial primeiro, nenhuma seção perdida,
  link direto, sem buscar de novo ao trocar, celular sem rolagem infinita).
- `teste-estudio.mjs`: a aba Meu painel com a demonstração e com a função simulada: editor, fórmula, etapas, tema, arraste e teclado, persistência, JSON inválido ou com HTML, modelos de `modelos/`, larguras de 320 a 1366 e isolamento entre projetos.
- `teste-transparencia.mjs`: a página de transparência com a coleta simulada: só o que está ligado aparece,
  retenção real, botões de não medir e de revogar, coleta fora do ar e valores estranhos tratados como texto.
- `teste-carga.mjs`: 300 envios, 30 ao mesmo tempo, contra o Supabase local no CI (mede p50/p95 e exige zero erros).
  Não rode contra produção.
- `teste.mjs`: ponta a ponta, com as funções e o banco de verdade. O CI roda contra um Supabase local (Docker);
  à mão, rode contra o seu projeto (`TEL_URL` e `TEL_CHAVE`, README seção 3A). Duas checagens de IP falsificado
  só valem no Supabase hospedado, porque dependem da Cloudflare, e são puladas no local.

O CI (`.github/workflows/testes.yml`) roda tudo isso a cada push e pull request, sem segredos.

## Como estender

### Novo tipo de evento

1. `regras.ts`: adicione o tipo e os campos em `TIPOS` (`'s'` texto, `'n'` número, `'props'`, `'mapa'`, `'lista'`).
2. Migração nova: troque o `check` de `eventos.tipo` (veja como `20261201000000_v2.sql` faz com `eventos_tipo_check`).
3. `telemetria.js`: emita com `por('tipo', { ... })`. Se for exposto ao site, acrescente em `window.Telemetria` **e** no objeto vazio do começo do arquivo (que existe quando o script é desligado).
4. Se puder ser desligado: `permitido()` no script e `permitidoPelaConfig()` no `regras.ts`.
5. Relatório: migração nova com `create or replace function relatorio_extra(...)` (só o período pedido) ou `relatorio_periodo(...)` (se precisar do período anterior), copiando a atual e acrescentando a chave no `jsonb_build_object`. Cuidado: em `jsonb_agg(x)`, `x` não pode ser também nome de coluna da subconsulta.
6. Painel: um `bloco(titulo, dica, tabela(linhas, colunas))` em `carregar()`, e dados equivalentes em `gerarDemo()`.
7. Testes: casos em `teste-regras.mjs`, `teste-sql.mjs` e, se o script mudou, `teste-sdk.mjs`.

### Novo campo num evento existente

Só os passos 1, 3, 5 e 6 acima. Campo de velocidade ou de tempo também entra em `CAMPOS_VELOCIDADE`/`CAMPOS_TEMPO` (`regras.ts`) e no `permitido()` do script.

### Nova fonte de tráfego

`regras.ts`: site anterior em `SITES` (regex do domínio sem `www.`, fonte, meio), identificador de clique em `CLIQUES`
(e no array `clid` do script), navegador de app em `APPS`, apelido de `utm_source` em `APELIDOS`. Teste em `teste-regras.mjs`.

### Nova opção nas Configurações

1. `regras.ts`: campo em `Config`, `CONFIG_PADRAO` e na lista de chaves de `lerConfig`; regra em `permitidoPelaConfig`.
2. `telemetria.js`: chave no objeto `cfg` e regra em `permitido()`.
3. `coletar/index.ts`, se a opção mudar o que é gravado fora de `dados` (como `visitante_dia`).
4. `painel/index.html`: linha na lista `coleta` (ou `modos`).

### Função nova no painel

Se ela só calcula ou formata (recebe valores, devolve valores), vai na parte 1 (`<script id="puras">`) com um caso no
`teste-puras.mjs`; o teste recusa `document`, `window`, `fetch`, `localStorage`, `location`, `navigator`, `$(` e `h(` lá dentro.
Se mexe na tela, na rede ou no armazenamento, vai na parte 2, na seção certa (`// ---- `).

## Ao terminar uma mudança

- Rode os testes acima.
- Anote em `CHANGELOG.md` (seção "Não lançado"), com a etiqueta do que a mudança pede de quem já usa: [migração], [funções] e/ou [JS] (sem etiqueta = nada a fazer).
- Mudou instalação, privacidade ou o que é coletado? Atualize o `README.md` (e o `README.en.md`, se for da parte de apresentação).
- Mudou o visual do painel? Refaça os prints de `docs/` a partir de `painel/index.html?demo`.
- Mudou um campo do JSON do relatório? Atualize a tabela de `docs/api.md`, inclusive "Por que um campo vem vazio" (o `teste-sql.mjs` roda o SQL de lá, incluindo o caminho de uma venda).
- Nova migração? Acrescente o nome ao resumo "Para atualizar a partir da …" do CHANGELOG (o `teste-sql.mjs` cobra).
- Nova rota no `relatorio`? Entre na matriz de chaves do `teste.mjs` e, se for de leitura, no `LE` da função.
