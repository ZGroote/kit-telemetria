# Kit de telemetria para sites

**Saiba de onde vêm seus clientes e onde o dinheiro de divulgação está voltando — sem cookies e com os dados no seu banco.** · **English:** [README.en.md](README.en.md)

> **Demonstração em 1 clique:** [https://zgroote.github.io/kit-telemetria/](https://zgroote.github.io/kit-telemetria/) — painel completo com dados fictícios, sem instalar nada *(offline: `painel/index.html?demo`)*.

[![Aba Visão geral do painel: resumo com a variação, gráfico das visitas por dia contra o período anterior e pontos de atenção](docs/painel.png)](https://zgroote.github.io/kit-telemetria/)

- **Privacidade de verdade:** sem cookies, sem guardar IP e sem dado pessoal por padrão (ver [Privacidade](#7-privacidade-lgpd--gdpr)).
- **Conversão e formulário:** mostra o alcance e a progressão do funil e onde as pessoas param no formulário.
- **Campanhas e retorno nos seus dados:** investimento → contatos → negócios do CRM → receita e retorno por R$ (ROAS) em cada campanha.

| Alternativa | O que entrega e o que cobra em troca |
|---|---|
| **Google Analytics** | Completo e gratuito. Usa cookies por padrão, os dados ficam com o Google e ligar a venda fechada no CRM pede configuração à parte; é complexo para quem só quer o essencial. |
| **Plausible** | Simples e sem cookies. O serviço pronto é pago (a edição para instalar por conta própria é grátis); mede receita de metas no site, mas não negócio fechado no CRM por campanha. |
| **Planilha + feeling** | O concorrente real no pequeno negócio: não custa nada, mas não diz de onde veio cada cliente. |
| **Este kit** | Privacidade + campanha → receita (retorno por R$ / ROAS) nos seus dados, com cada passo conferível em SQL ([caminho de uma venda](docs/api.md#5-o-caminho-de-uma-venda-conferível-no-seu-banco)). Em troca, você monta ([15 min](#começo-rápido)) e mantém no seu [Supabase](https://supabase.com) grátis ou VPS; não mede quem bloqueia scripts. |

*Comparação escrita em dezembro de 2026; os outros produtos mudam.*

[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue)](LICENSE) ![Sem cookies](https://img.shields.io/badge/cookies-nenhum-brightgreen) ![Sem guardar IP](https://img.shields.io/badge/IP-n%C3%A3o%20%C3%A9%20gravado-brightgreen) ![Supabase grátis](https://img.shields.io/badge/custo-plano%20gr%C3%A1tis%20do%20Supabase-3ecf8e)

## Por que usar

- **Privacidade por padrão.** Sem cookies e sem guardar IP: para contar pessoas, o servidor usa um código diário
  calculado com um sal aleatório que é apagado no dia seguinte. Na configuração padrão, ninguém é seguido entre dias.
- **Seus dados, seu banco.** Tudo fica num Postgres que é seu. Dá para consultar em SQL, exportar CSV ou ler pela API ([guia](docs/api.md): Google Planilhas, Excel, Metabase, Looker Studio).
- **Respostas, não só números.** Metas e taxa de conversão por fonte, funil com a maior queda na progressão entre etapas do SDK,
  botões que apareceram na tela e ninguém clicou, partes da página que ninguém alcança.
- **Sabe de onde a visita veio, mesmo quando o app esconde.** Quem toca no link da bio do Instagram abre o site no
  navegador do próprio app, que muitas vezes chega como "direto". O kit reconhece esse caso, além de `utm`, anúncios
  (`gclid`, `fbclid`…), buscadores, redes sociais e IAs como o ChatGPT.
- **Velocidade como o Google mede.** LCP, INP e CLS em p75, por site e por página, sem configurar nada.
- **Leve e sem dependências.** Um único arquivo de script, compatível com HTML puro, WordPress, React, Next e Vue
  (a troca de rota já conta como página nova).
- **Pronto para produção.** Filtro de robôs, limite de envios por visitante e por IP, cadastro de domínios permitidos,
  textos mascarados antes de gravar (e-mails, CPFs, tokens) e limpeza automática de dados antigos. Tem teste de
  ponta a ponta e teste do script num navegador de verdade.

<table>
  <tr>
    <td width="68%"><img src="docs/painel-origem.png" alt="Volume × conversão: cada fonte por visitas e taxa de conversão, com a média do site"></td>
    <td rowspan="2"><img src="docs/painel-celular.png" alt="Painel no celular"></td>
  </tr>
  <tr>
    <td><img src="docs/painel-funil.png" alt="Captura de uma versão anterior da tela do funil"></td>
  </tr>
</table>

## O que vem pronto

| Área | O que mostra |
|---|---|
| **Audiência** | Visitas, visitantes únicos do dia, páginas abertas, tempo ativo, saída na 1ª página, aparelhos, navegadores e qualidade da rede |
| **Origem** | Fonte e meio (busca, social, pago, e-mail, IA, indicação, direto), campanhas `utm`, conversão por fonte e por página de entrada |
| **Conteúdo** | Páginas com tempo, rolagem e saídas; alcance de cada parte da página; mais clicados (com o domínio de destino dos links) e "ninguém clicou" |
| **Conversão** | Metas com taxa e valor somado, alcance e progressão no funil, maior queda entre etapas do SDK, tempo dos avanços medidos, alcance por página de entrada e análise dos campos do formulário |
| **Qualidade** | LCP, INP e CLS em p75 por página e por aparelho × rede, tempo de carga, erros de JavaScript e arquivos que não carregaram |
| **Mapa de calor** | Onde as pessoas clicam em cada página, por aparelho, inclusive fora de botões, sobre a página do site, que rola junto com o mapa |
| **CRM** | O CRM avisa o que a visita virou (proposta, contrato) e com que valor; entra como meta da visita, por fonte e campanha |
| **Campanhas** | Investimento (digitado ou puxado todo dia do Meta Ads e do Google Ads) → contatos → negócios do CRM → receita e retorno por R$ 1 (ROAS) de cada campanha, com um resumo para ler em 10 segundos e **Imprimir / PDF** para levar a quem decide |
| **Alertas** | Aviso no Slack, Discord, Google Chat, n8n, Make ou Zapier quando a conversão cai, uma página fica lenta, aparece erro novo ou uma campanha com investimento não traz visita, contato ou receita |
| **Modo à vista** | O painel diz em que modo o site está (anônimo, privacidade máxima ou reconhecendo quem consentiu) e o que está desligado; cada opção das Configurações tem etiqueta de risco |
| **Transparência** | Texto para a página de privacidade do site, montado da configuração real: o que é medido, por quantos dias fica, o modo atual e botões para não ser medido e para revogar |
| **Painel** | Abre na aba Visão geral (um resumo com os números que você escolher, fontes, conversões e valor, e os primeiros passos até o primeiro número útil) e guarda o resto em abas com link próprio; manual "Como funciona" dentro do painel; comparação com o período anterior nos números principais, filtros por página, fonte e aparelho (que podem ser salvos com nome), dois períodos lado a lado, período livre, CSV, tema claro e escuro, celular (filtros e menu recolhidos no topo) |
| **Meu painel** | Aba para montar o seu painel com cartões, sem programar: indicadores com objetivo, gráficos, rankings, funil, fórmulas e notas, com temas e marca; salvo no navegador, exporta e importa em JSON ([guia](docs/EDITOR.md), [modelos](modelos/)) |
| **Configurações** | Por site, sem código: ligar e desligar cada coleta, domínios permitidos e por quantos dias guardar |
| **Aplicativo** | O mesmo painel como aplicativo de computador (Windows, Mac e Linux) ou instalado pelo Chrome e Edge |
| **Opcional** | Reconhecer quem volta (código no navegador ou impressão do aparelho), desligado por padrão e só com consentimento |

## Como funciona

```
seu site ── telemetria.js ──POST──> função "coletar" ──> tabela "eventos" (Postgres)
                                      │ robô? site cadastrado? passou do limite?
                                      │ de onde veio? código do visitante do dia
painel (1 arquivo HTML) ──GET + chave──> função "relatorio" ──> resumo calculado em SQL
```

## Começo rápido

1. Crie um projeto grátis no Supabase e rode as migrações de `supabase/migrations/` (`npx supabase db push`).
2. Publique as funções `coletar` e `relatorio` e crie a chave do painel (`RELATORIO_CHAVE`).
3. Cadastre o site com os endereços de onde ele abre, **com e sem `www`** ([seção 4](#4-cadastrar-um-site)).
   Endereço fora da lista é recusado: no F12 do site, o pedido `coletar` responde **403**.
4. Ponha `<script src="telemetria.js" data-projeto="meu-site" data-endpoint="https://SEU-ID.supabase.co/functions/v1/coletar"></script>` no `<head>` do site.
5. Abra uma página do site numa aba comum (sem bloqueador), espere uns 5 segundos e troque de aba.
6. Abra `painel/index.html`, informe o endereço do projeto e a chave. Confira a linha **Último evento recebido**:
   com o horário de agora, a coleta está funcionando. "Nenhum ainda" quer dizer que a instalação está pronta, mas
   o site não mandou nada: veja [Problemas comuns](#10-problemas-comuns).

Depois, quando quiser:
- marque uma meta no site (`window.Telemetria?.goal('contato')`) e veja a visita em **Conversão**;
- crie o primeiro link de divulgação em **Campanhas → Criar link ou QR** e abra o link uma vez;
- para testar a ligação com o CRM, mande um negócio fictício para um projeto separado (por exemplo `teste-crm`,
  cadastrado como no passo 3), não para o do site: assim os números de verdade ficam limpos.

Nenhum arquivo do kit precisa ser editado: o endereço do servidor vai no `<script>` e na entrada do painel.

O passo a passo completo, com os comandos e um caminho só pelo navegador (sem terminal), está no manual abaixo.

---

# Manual

1. [O que tem nesta pasta](#1-o-que-tem-nesta-pasta)
2. [Quanto custa](#2-quanto-custa)
3. [Montar o servidor](#3-montar-o-servidor-uma-vez-15-minutos)
4. [Cadastrar um site](#4-cadastrar-um-site)
5. [Instalar no site](#5-instalar-no-site)
6. [Usar o painel](#6-usar-o-painel)
7. [Privacidade (LGPD / GDPR)](#7-privacidade-lgpd--gdpr)
8. [O que ele não consegue medir](#8-o-que-ele-não-consegue-medir)
9. [Manutenção](#9-manutenção)
10. [Problemas comuns](#10-problemas-comuns)
11. [Segurança, em resumo](#11-segurança-em-resumo)

---

## 1. O que tem nesta pasta

| Arquivo | Para quê |
|---|---|
| `sdk/telemetria.js` | O script que vai no site. Coleta e envia os dados. |
| `sdk/transparencia.js` | Escreve na página de privacidade do site o que é medido, lido da configuração real (seção 7). |
| `supabase/migrations/` | Cria as tabelas e o relatório no banco (rode todos, na ordem dos nomes). |
| `supabase/functions/coletar/` | Recebe os dados do site (pública, mas só aceita sites cadastrados). |
| `supabase/functions/relatorio/` | Entrega o relatório pronto (protegida por uma chave). |
| `supabase/functions/_shared/regras.ts` | Regras usadas pela coleta: campos aceitos, robôs, de onde veio a visita. |
| `painel/index.html` | Painel visual para ler os números. Abre direto no navegador. Ao lado, o manifesto e os ícones para instalar como aplicativo. |
| `app/` | O painel como aplicativo de computador (Windows, Mac e Linux), gerado no GitHub Actions; os instaladores ficam em Releases (seção 6). |
| `teste.mjs` | Teste automático que confere tudo de ponta a ponta no seu Supabase. |
| `instalar.mjs` | Instalação automática do servidor (seção 3C). |
| `servidor/` | A opção sem Supabase: as mesmas funções e migrações num servidor seu (VPS), com Postgres e HTTPS automático (seção 3D). |
| `teste-*.mjs` | Testes sem servidor: o script em Chrome, Firefox, Safari (WebKit) e celulares simulados, com orçamento de desempenho; o painel; a página de transparência; o banco num Postgres em memória; as regras da coleta, incluindo as de privacidade; e o instalador em simulação. Como rodar: `AGENTS.md`. |
| `package.json`, `package-lock.json`, `deno.lock` | Versões fixas das dependências dos testes e das funções (o script do site não tem dependências). |
| `.github/workflows/` | Rodam todos os testes a cada mudança, inclusive o `teste.mjs` contra um Supabase local, e publicam a demonstração do painel no GitHub Pages. |
| `examples/` | Instalação em HTML, WordPress, Next.js, React, Vue e um banner de consentimento. |
| `AGENTS.md` | Mapa do código, regras de privacidade e como estender (para agentes de IA e para quem for contribuir). |
| `CHANGELOG.md` | O que mudou em cada versão. |
| `ROADMAP.md`, `SECURITY.md` | O que está planejado e o que fica de fora; como reportar uma falha de segurança. |
| `docs/` | `api.md` (ler os dados por fora do painel) e as imagens deste README (painel em modo demonstração). |

---

## 2. Quanto custa

Nada, no plano gratuito do Supabase. Os limites que importam (confira os valores atuais em supabase.com/pricing):

| Recurso | Limite grátis | Equivale a |
|---|---|---|
| Chamadas de funções | 500 mil/mês | cada página aberta faz de 1 a 4 envios, mais um a cada troca de aba e 1 leitura das configurações por aba → na faixa de 120 a 250 mil páginas vistas/mês (estimativa) |
| Banco de dados | 500 MB | ~2 KB por página vista (estimativa; cresce com cliques e metas) → ~200 mil páginas vistas **guardadas ao mesmo tempo**. O kit apaga sozinho o que passou do prazo (seção 9). |
| Pausa por inatividade | projeto grátis com pouca atividade no banco por 7 dias é pausado | cada visita gravada conta como atividade; se o site ficar uma semana sem visitas, abra o projeto no painel do Supabase e clique em *Resume project* (nada é perdido) |

Passou desses limites, ou prefere os dados numa máquina sua? O mesmo kit roda numa VPS (Oracle Cloud na camada
grátis, Hetzner, DigitalOcean…), sem pausa e sem limite de chamadas: seção **3D**. Para levar os dados de um
para o outro: **3E**.

---

## 3. Montar o servidor (uma vez, ~15 minutos)

Você vai precisar de: uma conta grátis no Supabase e o [Node.js](https://nodejs.org) 18 ou mais novo (para o `npx` e os testes).
Existe também um caminho só pelo navegador, sem instalar nada: veja **3B**. Sem Supabase, num servidor seu: **3D**.

### 3A. Pelo terminal (recomendado)

Abra o terminal **dentro desta pasta** e siga:

1. **Crie o projeto** em supabase.com → *New project*. Escolha a região mais perto dos seus visitantes.
   Anote o **ID do projeto** (aparece na URL: `https://supabase.com/dashboard/project/ESTE-ID`).

2. **Cadastre seus sites.** No primeiro arquivo de `supabase/migrations/`, troque
   `meu-site`, `Meu site` e `exemplo.com.br` pelo seu projeto e seus domínios.
   (Domínios se mudam depois pelo painel, em Configurações; sites novos, veja a seção 4.)

3. **Conecte e crie o banco:**
   ```
   npx supabase init            (se perguntar algo, pode responder "n")
   npx supabase login
   npx supabase link --project-ref SEU-ID
   npx supabase db push
   ```

4. **Crie a chave do relatório** (é a senha do painel; guarde num lugar seguro):
   ```
   node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
   npx supabase secrets set RELATORIO_CHAVE=A-CHAVE-QUE-APARECEU
   ```

5. **Publique as duas funções:**
   ```
   npx supabase functions deploy coletar   --no-verify-jwt --use-api
   npx supabase functions deploy relatorio --no-verify-jwt --use-api
   ```
   O `--no-verify-jwt` é necessário: os visitantes do site não fazem login.
   A proteção vem do cadastro de sites (coletar) e da chave (relatorio).

6. **Não precisa editar código.** O endereço do servidor vai no próprio `<script>` do site (`data-endpoint`, seção 5)
   e o painel pergunta o endereço na entrada, junto com a chave. Assim, atualizar o kit é só trocar os arquivos.
   (Opcional: para o painel não perguntar, troque `SEU-PROJETO` pelo seu ID na linha `const API_FIXA = …` de `painel/index.html`.)

7. **Teste** (opcional, recomendado):
   ```
   TEL_URL=https://SEU-ID.supabase.co TEL_CHAVE=SUA-CHAVE node teste.mjs
   ```
   (No PowerShell: `$env:TEL_URL="https://SEU-ID.supabase.co"; $env:TEL_CHAVE="SUA-CHAVE"; node teste.mjs`.)
   Tem que terminar com `ok — relatório confere` (leva cerca de 1 minuto: ele espera a coleta reler as configurações).
   O teste grava só no projeto `teste` e devolve as configurações dele como estavam; não suja seus dados.
   (Esse mesmo teste roda sozinho no GitHub a cada mudança do kit, contra um Supabase local.)

### 3B. Só pelo navegador (sem terminal)

1. Crie o projeto no supabase.com (passo 1 acima).
2. **SQL Editor** → cole o conteúdo de cada arquivo de `supabase/migrations/`, **na ordem dos nomes**
   (o primeiro já com seus domínios), e clique em *Run* para cada um.
3. **Edge Functions** → *Deploy a new function* → *Via editor*:
   - Crie `coletar` e `relatorio`. Nas **duas**: cole o `index.ts` dela, crie no mesmo editor um arquivo
     `regras.ts` com o conteúdo de `_shared/regras.ts` e troque, no `index.ts`, `'../_shared/regras.ts'` por `'./regras.ts'`.
   - Em cada uma, nas configurações, **desligue "Verify JWT"**.
4. **Edge Functions → Secrets**: crie `RELATORIO_CHAVE` com uma senha longa e aleatória (32+ letras e números).

### 3C. Instalação automática

Crie o projeto no Supabase (passo 1 da seção 3A). Com Node.js 23.6 ou mais novo, rode
`node instalar.mjs` na pasta do kit e informe o ID do projeto, o site e as origens.
O instalador cadastra o site, aplica as migrações, cria a chave do relatório se necessário,
publica as duas funções, diz o que fez e termina com tudo pronto para copiar: a tag do site, o endereço do painel
e o comando do teste de ponta a ponta.

É seguro rodar de novo. Com os mesmos dados, ele reaproveita o cadastro do site (não cria migração nova); com dados
novos, atualiza o cadastro. O `db push` só aplica as migrações que faltam no banco e a chave existente é mantida.

- `--simular`: mostra o SQL e os comandos sem gravar arquivos nem chamar o Supabase.
- `--testar`: no fim, roda o `teste.mjs` (passo 7) contra o projeto. Se a chave já existia, ela não fica guardada
  no kit: defina antes `TEL_CHAVE` com ela.

### 3D. Num servidor seu (VPS), sem o Supabase

Para quem não quer os limites do plano grátis (pausa depois de 7 dias sem visitas, 500 mil chamadas por mês, 500 MB)
ou prefere os dados numa máquina própria: Oracle Cloud (camada grátis), Hetzner, DigitalOcean, Contabo, Magalu Cloud…
A pasta `servidor/` roda **as mesmas** funções e migrações do Supabase num Postgres comum, com HTTPS automático (Caddy).
Os endereços são os mesmos (`/functions/v1/coletar` e `/functions/v1/relatorio`): o script do site, o painel, a
página de transparência e a API funcionam igual. Só o endereço do servidor muda.

Você vai precisar de: uma VPS Linux com 1 GB de RAM ou mais, Docker com o `docker compose`, e um domínio ou
subdomínio (ex.: `telemetria.meusite.com.br`) com um registro **A** apontando para o IP da VPS.

1. **Suba o servidor** (na VPS):
   ```
   git clone https://github.com/ZGroote/kit-telemetria.git
   cd kit-telemetria/servidor
   cp .env.exemplo .env
   nano .env                     # domínio, senha do banco e chave do relatório (gere com: openssl rand -hex 24)
   docker compose up -d --build
   ```
   Na primeira vez, o servidor aplica todas as migrações e o Caddy pede o certificado HTTPS. Confira no navegador:
   `https://SEU-DOMINIO/functions/v1/coletar?projeto=teste` responde com a configuração em JSON.
2. **Cadastre o site** (o mesmo SQL da seção 4, pelo `psql` da própria VPS):
   ```
   docker compose exec banco psql -U postgres -c "insert into projetos (id, nome, origens) values ('loja', 'Minha loja', array['https://minhaloja.com.br']);"
   ```
3. **No site**, `data-endpoint="https://SEU-DOMINIO/functions/v1/coletar"` (seção 5).
4. **Painel:** abra `https://SEU-DOMINIO/painel/` (ou o `painel/index.html` do seu computador) e, em "Endereço do
   projeto", ponha `https://SEU-DOMINIO`, com a chave do relatório.
5. **Teste** (opcional, de qualquer computador com Node.js, na pasta do kit):
   `TEL_URL=https://SEU-DOMINIO TEL_CHAVE=SUA-CHAVE TEL_SERVIDOR=1 node teste.mjs`. O `TEL_SERVIDOR=1` confere
   também que nenhum cabeçalho inventado por quem chama muda o IP usado no visitante do dia.

**Atualizar:** `git pull && docker compose up -d --build`. As migrações novas rodam sozinhas ao subir e as funções
novas vão no build: das etiquetas do CHANGELOG, só sobra o **[JS]** (trocar o script dos sites e o painel local).

**Backup:** o serviço `backup` do compose grava um por dia em `servidor/backups/telemetria-AAAA-MM-DD.dump` e apaga os
que passarem de `BACKUP_DIAS` (14 por padrão, no `.env`). Ele fica na mesma máquina: copie a pasta para fora da VPS
(ex.: `rsync` ou `rclone` num `cron`), porque negócios, campanhas e investimentos não se refazem como as visitas.
Backup na hora: `docker compose restart backup`. Restaurar (apaga o que está no banco e volta ao dia do arquivo):
```
docker compose stop funcoes
docker compose exec -T banco pg_restore -U postgres -d postgres --clean --if-exists < backups/telemetria-AAAA-MM-DD.dump
docker compose start funcoes
```
**Restaurar em outra máquina** (a VPS morreu, troca de provedor): na máquina nova, instale o kit como acima, com o
mesmo `.env` (as mesmas chaves) e `docker compose up -d`. Isso cria o banco vazio. Copie o `.dump` para
`servidor/backups/` e rode os mesmos três comandos de restauração acima. Para conferir, rode
`docker compose exec -T banco psql -U postgres -tA < conferir.sql` nas duas máquinas (ou na nova e guarde a saída
junto com cada backup): as linhas precisam sair iguais. Ela compara contagens de cada tabela, receita, investimento,
configurações dos projetos, campanhas, vínculos de anúncio e permissões, sem mostrar dado de visita. Depois abra o
painel com a mesma chave e confira o **Último evento recebido** de cada site.

**Antes de atualizar o kit** (principalmente quando o CHANGELOG traz **[migração]** que mexe em dados antigos):
`docker compose restart backup` e guarde o arquivo do dia fora da VPS. Se a atualização der errado, volte o código
(`git checkout` da versão anterior, `docker compose up -d --build`) e restaure esse backup: migração não tem desfazer
automático, o backup é a reversão.

O CI, a cada push, restaura o backup num Postgres novo com o kit instalado do zero, compara o `conferir.sql` linha a
linha e confere que o relatório da cópia responde com a mesma chave e a mesma lista de projetos.

**Oracle Cloud, camada grátis:** crie uma instância (Ampere/ARM ou AMD) com Ubuntu. Libere a entrada TCP 80 e 443 na
*Security List* da rede (VCN) **e** no firewall da própria máquina, que nas imagens da Oracle vem fechado:
`sudo iptables -I INPUT 6 -p tcp -m multiport --dports 80,443 -j ACCEPT && sudo netfilter-persistent save`.
As três imagens usadas (Postgres, Deno e Caddy) têm versão ARM.

**Cuidados:**
- **Cloudflare na frente:** deixe o registro como "DNS only" (nuvem cinza). Com o proxy ligado, todo visitante chega
  com o IP da Cloudflare, e o limite por IP e o visitante do dia deixam de funcionar direito.
- Só o Caddy fica exposto (portas 80 e 443); o banco e as funções ficam na rede interna do Docker. O IP de quem
  visita vem só do Caddy, que reescreve o cabeçalho `X-Real-IP`; o que o visitante mandar nos cabeçalhos é descartado.
- Sem limite de chamadas: o banco cresce até o disco da VPS (a limpeza da seção 9 continua valendo). Limites de envio
  por minuto: `LIMITE_VISITANTE` e `LIMITE_IP` no `.env`.
- O que no Supabase vinha pronto agora é seu: atualizações do sistema da VPS, SSH com chave e os backups.

### 3E. Mudar entre Supabase e VPS (nos dois sentidos)

Leva os dados de uma instalação para a outra: visitas, campanhas, investimentos, negócios e configurações. É diferente
de restaurar o backup da VPS (3D): aqui só os **dados** vão, porque o Supabase e a VPS têm esquemas de sistema
diferentes; as tabelas do kit vêm das migrações, que você instala do zero no destino. As duas instalações precisam
estar na **mesma versão do kit**. Use o `psql` 17 ou mais novo (dumps recentes têm comandos que versões antigas recusam).

**Do Supabase para a VPS:**
1. Na VPS, instale como na 3D (passo 1), com as mesmas chaves no `.env` (`RELATORIO_CHAVE`, `RESULTADO_CHAVE`,
   `LEITURA_CHAVE` e as contas de anúncio, se usa). Isso cria o banco com as migrações.
2. No seu computador, na pasta do kit ligada ao projeto: `npx supabase db dump --data-only -s public -f dados.sql`.
   Copie o `dados.sql` para a pasta `servidor/` da VPS.
3. Na VPS, em `servidor/`:
   ```
   docker compose stop funcoes
   docker compose exec -T banco psql -U postgres -v ON_ERROR_STOP=1 < esvaziar.sql
   docker compose exec -T banco psql -U postgres -v ON_ERROR_STOP=1 --single-transaction -c 'set session_replication_role = replica' -f - < dados.sql
   docker compose start funcoes
   ```
   O `esvaziar.sql` tira os projetos de exemplo da instalação nova e **recusa** um banco com qualquer outro dado do kit
   (campanha, gasto, visita, negócio…). Só mexe nas tabelas do kit: tabela de outro sistema no mesmo banco fica intacta.
   O `session_replication_role = replica` carrega as linhas como estão, sem refazer o que os gatilhos já calcularam.

**Da VPS para o Supabase:**
1. Crie o projeto e instale como na 3A (migrações, funções e as mesmas chaves nos segredos).
2. Na VPS, em `servidor/`: `docker compose exec -T banco pg_dump -U postgres --data-only -n public -T public._migracoes > dados.sql`
   (o `_migracoes` é o controle de migrações da VPS; o Supabase tem o dele).
3. No seu computador, com a *connection string* do projeto (Supabase → *Connect*):
   ```
   psql "SUA-CONNECTION-STRING" -v ON_ERROR_STOP=1 < servidor/esvaziar.sql
   psql "SUA-CONNECTION-STRING" -v ON_ERROR_STOP=1 --single-transaction -c 'set session_replication_role = replica' -f dados.sql
   ```

**Nos dois sentidos:**
- Confira: o [`servidor/conferir.sql`](servidor/conferir.sql) precisa sair com as mesmas linhas na origem e no destino.
- Depois troque o endereço: `data-endpoint` nos sites, "Endereço do projeto" no painel, a URL do CRM e do monitor.
  As visitas que chegarem à origem entre o dump e a troca ficam só lá: faça as duas coisas no mesmo dia, com pouco
  movimento. Desligue a origem só depois que o **Último evento recebido** do destino mostrar visitas novas.
- O CI faz o caminho inteiro a cada push: Supabase → VPS → Supabase, com o `conferir.sql` e o relatório iguais nas três.

---

## 4. Cadastrar um site

Cada site é um **projeto** com uma lista de **origens** (os endereços de onde ele pode enviar dados).
Envio vindo de um endereço fora da lista é recusado. Isso impede que outros sites usem o seu projeto.
Um programa rodando fora do navegador consegue falsificar a origem; contra isso valem o limite de envios por minuto
e o filtro de robôs (seção 9).

**Criar** um site novo é pelo **SQL Editor** do Supabase:

```sql
insert into projetos (id, nome, origens)
values ('loja', 'Minha loja', array['https://minhaloja.com.br', 'https://www.minhaloja.com.br']);
```

Depois disso, domínios, dias de retenção e o que coletar se mudam pelo painel, em **Configurações** (seção 6).

- O `id` usa só letras minúsculas, números e hífen (é o que vai no `data-projeto`).
- Coloque **com e sem `www`** se o site abre dos dois jeitos.
- `'http://localhost:*'` aceita qualquer porta local, útil enquanto desenvolve.
- Lista vazia (`'{}'`) aceita qualquer origem. Use só para testes.
- O projeto `teste`, criado pela primeira migração, só aceita `https://teste.invalid`: um domínio reservado que
  nenhum site real tem. Serve para o `teste.mjs`; se não for usar, pode apagar (`delete from projetos where id = 'teste';`).
- A coleta guarda a lista em memória por 1 minuto: mudanças valem em até 60 s.

---

## 5. Instalar no site

1. Copie `sdk/telemetria.js` para a pasta do site.
2. No `<head>` de cada página, **antes dos outros scripts**:
   ```html
   <script src="telemetria.js" data-projeto="loja"
           data-endpoint="https://SEU-ID.supabase.co/functions/v1/coletar"></script>
   ```
   `data-projeto` é o `id` cadastrado na seção 4; `data-endpoint` é o endereço da função `coletar` do seu projeto.
   (Prefere não repetir o endereço em cada página? Troque `SEU-PROJETO` na linha `var COLETA = …` do arquivo e omita o `data-endpoint`.)
3. Pronto: visitas, origem, aparelho, tempo, rolagem, cliques, erros e velocidade já são medidos.
   Em sites React/Next/Vue, a troca de rota já conta como página nova, sem configurar nada.

### Recursos extras (opcionais)

**Metas (conversões).** Chame quando a pessoa fizer o que você quer: comprar, cadastrar, agendar.
O painel mostra quantas visitas converteram, a taxa e de qual fonte vieram os clientes.
```js
window.Telemetria?.goal('compra', { valor: 149.90 });   // "valor" é somado no painel
window.Telemetria?.goal('cadastro');
```
Cada meta leva um código aleatório: se a rede cair depois de o servidor gravar e o script reenviar, a cópia não conta
de novo. Chamar `goal` duas vezes são duas metas.

**Funil** (passos até a meta, como carrinho → pagamento → compra):
```js
window.Telemetria?.etapa('carrinho', 1);
window.Telemetria?.etapa('pagamento', 2);
```
O **alcance** conta quantas visitas fizeram o passo em qualquer ordem. A **progressão** conta quantas fizeram todos os passos até ali, em ordem. Ambas usam as visitas do resumo como população. A tabela mostra a passagem de “visitou o site” para a primeira etapa. O destaque de maior queda compara somente as passagens entre etapas enviadas pelo SDK.
Declare os passos em **Configurações → Opções técnicas → Passos do funil** (um por linha, em ordem, com o mesmo nome do
`etapa`). Sem a lista, os passos são deduzidos do que aconteceu no período: um passo que ninguém fez some do funil (e
ele parece melhorar quando ninguém conclui), e uma etapa de outro fluxo vira passo obrigatório. Com a lista, todos os
passos aparecem, mesmo com 0, e o resto fica de fora.

**Acontecimento solto** (algo que você quer contar):
```js
window.Telemetria?.evento('cupom invalido', { codigo: 'BLACK10' });
```

As propriedades (`{ ... }`) aceitam até 10 campos de texto curto, número ou sim/não.
**Nunca mande e-mail, nome, telefone, CPF ou qualquer coisa que identifique a pessoa.** (A única exceção é o terceiro
argumento do `goal`, das [conversões para os anúncios](#conversões-para-a-meta-e-o-google-opcional-desligado-por-padrão).)

Use sempre o `?.`. Se um bloqueador de anúncios impedir o script de carregar, o site continua funcionando normalmente.

**Partes da página.** Todo `<section id="...">` já é contado. Para outro elemento:
```html
<div data-secao="depoimentos">…</div>
```

**Nome fixo para um botão.** Os cliques são agrupados pelo texto do botão. Se o texto muda
(ex.: "Comprar (3)"), dê um nome fixo: `<button data-tel="comprar">Comprar (3)</button>`

**Esconder uma área.** Cliques e campos de formulário dentro de um elemento com `data-telemetry-mask` não são registrados.

**Formulários.** Sem configurar nada, o painel mostra até qual campo as visitas chegaram, quantas vezes a validação do
navegador recusou cada um (`required`, `type="email"`…) e por qual motivo, e em qual campo parou quem não converteu.
Com 30 visitas ou mais num campo, ele sugere o que corrigir (ex.: "29,8% de quem chega em telefone para ali; a recusa
mais comum é fora do formato pedido: mostre o formato esperado") e compara com o período anterior. Vai só o **nome** do
campo (`data-tel`, `name` ou `id`), nunca o que foi digitado. Validação feita só em JavaScript (com `novalidate`) não aparece
como erro: registre com `Telemetria.evento('erro no formulario', { campo: 'email' })`.

### De onde veio a visita

O kit descobre sozinho, nesta ordem:
1. **`utm_source`** do link (com `utm_medium` e `utm_campaign`, se tiver). Apelidos viram o nome certo: `ig` → instagram, `fb` → facebook, `zap` → whatsapp…
2. **Identificador de clique** que os apps e anúncios põem no link: `gclid` (Google Ads), `fbclid`, `ttclid`, `msclkid`… Só o **nome** do identificador é usado; o valor nunca sai do navegador.
3. **Site anterior**: Google, Bing, Instagram, Facebook, YouTube, ChatGPT, Gmail e outros viram nome e tipo (busca, social, e-mail, IA). Site desconhecido aparece como "indicação".
4. **Navegador de dentro do app**: quem toca no link da bio do Instagram (ou num link no Facebook/TikTok) abre o site no navegador do próprio app, que quase nunca informa o site anterior. O kit reconhece esse navegador.
5. Nada disso: **direto**.

**"Direto" alto não é defeito.** Link mandado no WhatsApp, por e-mail, num QR code de evento ou digitado chega sem
origem. Num site sem campanha, é normal "direto" dominar. Quando passa de 70% das visitas e nenhum link tem campanha, o
painel avisa nas abas Visão geral e Audiência e mostra como etiquetar. A regra é simples: **todo link que você divulga
ganha `utm_source`** (bio, WhatsApp, e-mail, QR code, assinatura).

Para campanhas, ainda vale etiquetar o link (o painel mostra a coluna Campanhas):
```
https://minhaloja.com.br/?utm_source=instagram&utm_campaign=black-friday
https://minhaloja.com.br/?utm_source=whatsapp&utm_campaign=lista-vip
```

### Links de divulgação: a origem embutida num link bonito

Ninguém clica em `seusite.com.br/agendar?utm_source=instagram&utm_medium=social&utm_campaign=bio`. No painel, aba
**Audiência → Links de divulgação**, você escolhe onde vai divulgar (bio do Instagram, stories, WhatsApp, Perfil
da Empresa no Google, QR code…) e a página que o link abre, e recebe dois links e um QR code:

- **Link completo**: já funciona, é só copiar. Bom para anúncios, Linktree e e-mail, onde o tamanho não aparece.
- **Link curto** (`seusite.com.br/ig`): para a bio e os stories. O painel baixa um arquivo (`ig.html`); coloque-o na pasta
  principal do site, junto do `index.html`, e publique como de costume. Quem abre `seusite.com.br/ig` vai na hora para a
  página escolhida, com a origem embutida, e a prévia ao colar o link no WhatsApp ou no Instagram (título, descrição e
  imagem) é a da página de destino. Funciona no GitHub Pages, Netlify e Cloudflare Pages; na Vercel, ligue `cleanUrls`.
- **QR code** do link completo, em PNG ou SVG (o SVG não perde nitidez em nenhum tamanho: é o que a gráfica prefere).
  Feito no próprio painel, sem serviço de fora. Para impressos, escolha "QR code impresso" em "Onde você vai divulgar",
  para essas visitas aparecerem separadas, e imprima com pelo menos 2 cm de lado.

Fonte, meio e campanha já vêm preenchidos pelo lugar escolhido e são o que aparece nas colunas Fonte e Campanhas.
Use um link por lugar para comparar (bio × stories × WhatsApp). Site em WordPress, Wix ou Shopify? Crie lá um
redirecionamento de `/ig` para o link completo (plugin Redirection, por exemplo): o painel lê do mesmo jeito.

**Não contar as suas próprias visitas.** Abra o site uma vez com `?telemetria=off` em cada aparelho seu.
Para voltar a contar: `?telemetria=on`.

### Reconhecer quem volta (opcional, desligado por padrão)

Por padrão o kit não reconhece a mesma pessoa em dias diferentes (veja seção 7). Se você precisa saber
**quem volta**, ligue em **Configurações → Reconhecer quem volta** no painel (seção 6). Há dois modos, e os dois
**só funcionam depois que a pessoa consente**:

```js
// no botão "Aceitar" do seu aviso de privacidade/cookies:
window.Telemetria?.consentir();
// no "Recusar" ou em "Apagar meus dados" da política de privacidade:
window.Telemetria?.revogar();
```

O consentimento, o código e a visita valem para um projeto (e servidor): com dois projetos no mesmo site, cada um pede
o seu, e revogar num não desfaz o outro.

| Modo | Como reconhece | Precisão | O que fica no aparelho |
|---|---|---|---|
| Desligado | Não reconhece entre dias. **Padrão.** | — | nada |
| Código no navegador | Código aleatório guardado no navegador | Alta. Some se a pessoa limpar os dados do site ou trocar de navegador. | `localStorage` |
| Impressão do aparelho | Assinatura do aparelho: tela, fuso, idioma, fontes instaladas, placa de vídeo, processador | Média. Aparelhos iguais (ex.: mesmo modelo de iPhone) viram uma pessoa só; atualização do navegador pode mudar a assinatura; Safari e Firefox escondem ou padronizam parte dessas informações e o Brave as embaralha de propósito. | nada além do consentimento |

O painel ganha o bloco **Quem volta** (pessoas reconhecidas, quantas voltaram e quantas visitas foram reconhecidas),
contando só quem consentiu. Trocar de modo invalida os consentimentos anteriores (é outro tipo de coleta).

**Responsabilidade de quem liga.** Reconhecer alguém entre visitas é tratamento de dado pessoal: pela LGPD e pela
GDPR você precisa de base legal (normalmente o consentimento), informar na política de privacidade o que é coletado
e para quê, e oferecer como revogar. A impressão do aparelho é tratada pelas autoridades europeias exatamente como um
cookie (EDPB, Diretrizes 2/2023): exige o mesmo consentimento. Por isso o kit não identifica ninguém antes do
`consentir()`, e não há modo para pular essa etapa. Não existe detecção de extensões do navegador: é pouco confiável
(o Chrome bloqueia a maioria das sondagens) e é a parte mais invasiva.

---

## 6. Usar o painel

1. Abra `painel/index.html` no navegador (duplo clique já funciona).
   Para acessar de qualquer lugar, publique esse arquivo em qualquer hospedagem estática
   (GitHub Pages, Netlify, Cloudflare Pages…). Ele não contém segredo nenhum.
2. Informe o **endereço do projeto** (`https://SEU-ID.supabase.co`, ou só o ID) e a **chave do relatório** (do passo 4).
   Os dois ficam salvos só naquele navegador.
3. Escolha o site, o período (ou "Personalizado") e, se quiser, filtre por página, fonte ou aparelho.
   Clicar numa fonte ou página da tabela também filtra. Com um filtro ligado, **Salvar filtros** guarda a combinação com
   um nome, e depois ela volta pela lista **Segmentos** (por site, só naquele navegador; o período não entra).
4. O botão **Telas**, no menu (no celular, dentro de **Mais**), escolhe a tela que abre primeiro, a ordem e quais ficam no
   menu. As que ficam de fora continuam abrindo por ali ou por link. Vale por site, só naquele navegador.

O relatório abre na aba **Visão geral**: visitas, visitantes, tempo, saída na 1ª página e conversões comparados ao
período anterior, o gráfico das visitas por dia contra o período anterior, os **pontos de atenção** (o que o período
aponta, com o link para a aba onde investigar), as 5 fontes com mais visitas (com o valor que trouxeram) e as metas.
As tabelas ordenam ao clicar no título da coluna, e as taxas comparam em pontos percentuais. O resto fica nas outras abas,
com o mesmo período e os mesmos filtros:

| Aba | O que tem |
|---|---|
| Audiência | visitas por dia, todas as fontes, volume × conversão das fontes, campanhas, páginas de entrada, aparelhos, fuso e idioma, e os links de divulgação com QR code |
| Páginas | páginas, partes da página, mais clicados, "ninguém clicou" e acontecimentos |
| Conversão | metas, funil, funil por página de entrada, formulário e como chegaram ao funil |
| Campanhas | resumo (investimento, receita atribuída, contatos, negócios ganhos, custo por contato e retorno com os selos de base pequena e maturação), investimento × receita, retorno por campanha, cobertura da atribuição, se o gasto dos anúncios sincronizou, tabela por campanha, todos os números em "Ver todos os números" e **Imprimir / PDF** (seção "Atribuição e investimento") |
| Saúde do site | velocidade (LCP, INP, CLS) com a régua das faixas, páginas que mais precisam de atenção, aparelho × rede e erros no site |
| Mapa de calor | cliques sobre a página, por aparelho, com intensidade, transparência do fundo e quantos cliques há; role o mapa para ver a página toda (o fundo rola junto com o `telemetria.js` atual) |
| Comparar | dois períodos à sua escolha lado a lado (até 400 dias cada), cada um com os seus filtros ou um segmento salvo: resumo, metas e fontes, com a duração, os filtros e o que está incompleto em cada lado. Durações diferentes comparam pela média por dia. Com mais de um site na chave, **Comparar sites** mostra visitas, contatos e custo por contato de cada um, sem somar moedas |

No celular, a barra de baixo traz Início, Campanhas, Conversão e Mais (as outras abas). Os endereços de antes
(`#essencial`, `#origem`, `#conteudo`, `#qualidade`) continuam valendo.

Cada aba tem link próprio para mandar a alguém: `painel/index.html#conversao`, `#qualidade` e assim por diante.
O botão **Como funciona** (e o **?** de cada aba) abre o manual dentro do painel. Num projeto novo, a aba Visão geral
mostra os **Primeiros passos** (script no ar, primeira meta, primeiro link de campanha), que somem quando estão feitos.

O painel abre em português ou inglês pela língua do navegador; o seletor **PT | EN** no topo troca e lembra a escolha,
e `painel/index.html?idioma=en` fixa o inglês num link. Números e datas seguem a língua; o dinheiro, a moeda do projeto
(Atribuição). Em inglês, o painel pede ao servidor as mensagens de erro em inglês (cabeçalho `x-idioma: en`; a API
sem ele continua em português).

### Painel como aplicativo (Windows, Mac e Linux)

Se preferir abrir o painel fora das abas do navegador, há dois caminhos (os dois usam o mesmo painel, sem conta extra):

- **Pelo navegador (mais simples):** abra o painel publicado no Chrome ou no Edge e clique em **Instalar** (ícone na
  barra de endereço). Ele vira um aplicativo com ícone próprio, abre em janela separada e atualiza sozinho quando o
  painel publicado mudar.
- **Executável pronto:** baixe na página de [Releases](https://github.com/ZGroote/kit-telemetria/releases):
  - **Windows:** `.msi` ou `.exe`
  - **Mac:** `.dmg`
  - **Linux:** `.AppImage`, `.deb` ou `.rpm`

Como os arquivos não têm assinatura digital paga (projeto aberto), cada sistema avisa na **primeira abertura**:
- **Windows (SmartScreen):** clique em *Mais informações* → *Executar assim mesmo*.
- **Mac:** tente abrir uma vez, depois vá em *Ajustes do Sistema* → *Privacidade e Segurança* → *Abrir assim mesmo*
  (em versões antigas do macOS, botão direito → *Abrir* também serve). Se aparecer "danificado", rode no Terminal
  `xattr -dr com.apple.quarantine /Applications/Telemetria.app`.
- **Linux (`.AppImage`):** dê permissão de execução antes de abrir (`chmod +x` no arquivo).

O aplicativo guarda o endereço do projeto e a chave **só naquele computador**, como o navegador. Para entregar a
clientes, use uma chave de leitura do projeto dele (`LEITURA_CHAVE` com `projeto:chave`, veja "Ler os dados por
programa (API)" abaixo), que só consulta o relatório daquele projeto e não muda configurações.

### Configurações (botão no topo do painel)

Para cada site, sem mexer em código e sem republicar o site:

| Opção | Desligada significa |
|---|---|
| Tempo e partes da página | sem tempo ativo, rolagem e alcance das seções |
| Cliques, "ninguém clicou" e formulários | nenhum clique nem campo de formulário registrado |
| Erros do site | erros de JavaScript e arquivos quebrados não são registrados |
| Velocidade | sem LCP, INP, CLS e tempo de carga |
| Metas, funil e acontecimentos | `goal`, `etapa` e `evento` são ignorados |
| Visitante do dia | sem o código diário: o painel não mostra "visitantes por dia, somados" |
| Privacidade máxima (modo estrito) | **ligada**: não envia fuso horário nem qualidade da rede, guarda só a língua do navegador (`pt`, não `pt-BR`) e deixa "Reconhecer quem volta" desligado. Página, origem, conversão e velocidade continuam. Para sites em que até fuso e rede pesam como dado de quem visita. Aparece no modo à vista e na página de transparência. |
| Reconhecer quem volta | desligado (padrão), código no navegador ou impressão do aparelho, sempre com consentimento |
| Domínios permitidos | os endereços de onde o site pode enviar dados (um por linha; lista vazia aceita qualquer origem, só para testes) |
| Guardar dados por | dias até a limpeza automática |
| Alertas (webhook) | vazio = sem avisos. Veja "Alertas" abaixo |

O que estiver desligado **nem sai do navegador** do visitante (o script lê as configurações uma vez por aba) e,
se chegar mesmo assim, o servidor descarta. O servidor passa a obedecer em até 1 minuto. No navegador, uma aba
já aberta segue com as configurações que leu ao abrir; abas novas recebem as novas em até 5 minutos. Como o servidor
descarta o que estiver desligado, nada desligado é gravado depois desse 1 minuto. Salvar exige a chave do painel.

O SDK só envia eventos após receber uma configuração válida ou encontrar a configuração válida guardada na aba
para o mesmo projeto e servidor. Enquanto espera, a única requisição do SDK à coleta é o GET da configuração.
Se a configuração chegar depois de 10 segundos, o SDK a descarta mesmo que a página ainda esteja aberta.
Em caso de falha ou atraso, a página fica sem enviar eventos e sem nova tentativa. A próxima página da mesma
visita tenta buscar a configuração de novo.

O teto de 120 eventos e 64.000 bytes (JSON em UTF-8) vale para toda a pendência acumulada na aba ao longo da
visita. Quando um dos limites é ultrapassado, os eventos mais antigos dão lugar aos novos, inclusive aos de
páginas seguintes. A pendência inclui aberturas de página e é guardada sem o hash do contato. Na próxima
página da mesma visita, a configuração disponível nela filtra a pendência antes do envio, e o servidor filtra
de novo. Ao fechar a aba, a pendência se perde. Uma visita de página única que termina antes de a configuração
chegar deixa de ser contada.

Os números principais (visitas, visitantes, páginas, tempo, saídas e conversões) vêm com a **comparação com o período anterior** de mesma duração (▲ subiu, ▼ caiu).
Toda tabela tem **Exportar CSV**, que abre certo no Excel.

### O que cada número quer dizer

| No painel | Significado |
|---|---|
| **Visitas** | Uma aba aberta no site. Fechou a aba e voltou depois, ficou 30 minutos parada ou chegou por outra campanha (outro `utm_*` ou clique de anúncio, também numa troca de rota sem recarregar) = nova visita. A que começa depois de 30 minutos parada entra sem campanha nem site anterior. |
| **Visitantes por dia, somados** | Pessoas diferentes em cada dia, somadas no período. Sem cookie, a mesma pessoa em dias diferentes conta uma vez por dia (veja seção 7). "—" = sem dado (coletado antes da v2), não zero. |
| **Porcentagens** | Sempre com o n ao lado: `42,9% (3 de 7)`. Com "~" na frente, a base tem menos de 30 visitas: é uma pista, não uma conclusão. |
| **Páginas abertas** | Total de páginas carregadas (inclui troca de rota em React/Next). |
| **Tempo por visita / por página** | Só conta tempo **ativo**: aba visível e pessoa mexendo nos últimos 30 s. |
| **Saíram na 1ª página** | Visitas que viram uma página só e foram embora. |
| **Visitas com alguma meta / taxa** | Visitas que cumpriram alguma meta (`goal`) e a porcentagem do total. |
| **Fonte / meio** | De onde veio (instagram, google…) e o tipo (social, busca, pago, e-mail, ia, indicação, direto). Visitas anteriores à v2 aparecem com meio "—". |
| **LCP** | Tempo até o conteúdo principal aparecer. Bom: até 2,5 s. Ruim: acima de 4 s. |
| **INP** | Quanto a página demora para reagir a um toque ou clique. Bom: até 200 ms. Ruim: acima de 500 ms. |
| **CLS** | Quanto a página "pula" enquanto carrega. Bom: até 0,1. Ruim: acima de 0,25. |
| **p75** | 75% das visitas ficam nesse valor ou melhor (mais rápido); só 25% ficam piores. É a medida usada pelo Google. |
| **Aberturas × Visitas (Páginas)** | Aberturas conta cada carregamento (recarregar conta de novo); Visitas conta visitas diferentes. O funil conta visitas. |
| **Partes da página: alcance** | Em quantas aberturas a pessoa chegou a ver aquela parte. |
| **Funil** | Usa as visitas do resumo. **Alcance** conta quem fez o passo em qualquer ordem. **Progressão** conta quem fez todos os passos até ali em ordem. A taxa de avanço usa a progressão até o passo anterior como base. O destaque de maior queda considera as passagens entre etapas do SDK com 30 visitas elegíveis ou mais. O total de visitas que pararam em cada passo, mais as que chegaram ao fim, soma a base. As passagens medidas mostram tempo e recortes por origem, entrada e aparelho. O **funil por página de entrada** mostra alcance sobre as visitas daquela página. |
| **Formulário** | Chegaram = visitas que entraram no campo; Erros = recusas da validação do navegador; Pararam aqui = último campo alcançado por quem não enviou o formulário depois dele (numa página sem envio registrado, por quem não atingiu meta); Antes = o mesmo no período anterior (só com 30 ou mais nos dois); Recusa mais comum = o motivo (campo em branco, formato…), nunca o valor. As sugestões listam até 3 campos com 30 visitas ou mais e 10% ou mais parando neles. |
| **Rede** | Qualidade estimada da conexão (`4g` = boa, mesmo no wi-fi; `3g`/`2g` = lenta). Só Chrome, Edge e Android informam; os outros aparecem como "—". |
| **Ninguém clicou** | Botões e links que apareceram de fato na tela (pelo menos metade visível) e não tiveram nenhum clique. Botão de rodapé que ninguém alcançou não entra. |
| **Erros no site** | Erros de JavaScript e imagens/scripts que não carregaram, com quantas vezes aconteceram. |

### Ligar com o CRM: o que a visita virou (opcional)

"Agendou" ou "pediu orçamento" não é o fim: o que importa é quanto virou proposta e contrato. O kit recebe isso do
seu CRM e conta como meta **da visita que trouxe a pessoa**, com valor, para a fonte e a campanha certas.

1. No formulário do site, mande junto o código da visita: `visita: window.Telemetria?.visita() || ''`.
   Guarde esse código no CRM, junto do contato.
2. Crie o segredo `RESULTADO_CHAVE` (Edge Functions → Secrets), diferente da chave do painel: ela só serve para
   registrar resultados e é a que fica guardada no CRM.
3. Quando a proposta ou o contrato andar, o CRM avisa (repetir o mesmo nome troca o valor, não duplica):
   ```
   curl -X POST -H "x-chave: RESULTADO_CHAVE" -H "content-type: application/json" \
     -d '{"visita":"CODIGO","nome":"contrato assinado","valor":4800}' \
     "https://SEU-ID.supabase.co/functions/v1/relatorio?projeto=meu-site&resultado=1"
   ```
   Responde `404` se a visita não existe (já apagada pela retenção) e `422` se o código foi copiado errado: o código
   termina num dígito verificador (`…-x`) que pega a troca de um caractere e a inversão de dois vizinhos (menos a de
   "0z" com "z0", limite da conta). Maiúsculas e
   espaços em volta não atrapalham.

**Contato pelo WhatsApp:** ponha `data-tel-visita` no link do WhatsApp do site (`wa.me` ou `whatsapp.com`). No clique, o código da visita entra no
fim do texto inicial da conversa ("Código da visita: …"; para trocar o rótulo, use `data-tel-visita="Seu código:"`).
O atendente copia o código para o campo do CRM ao abrir o contato. A pessoa pode apagar o código antes de enviar.

```html
<a href="https://wa.me/5500000000000?text=Oi%2C%20quero%20saber%20mais" data-tel-visita>Falar no WhatsApp</a>
```

No painel, cada resultado aparece em **Metas** com o valor somado, e a tabela **Fontes** ganha a coluna **Valor**.
**Privacidade:** sozinho, o código da visita não identifica ninguém; guardado no CRM ao lado do nome e do e-mail,
passa a ser dado pessoal. Avise no formulário (ex.: "usamos o registro desta visita para saber como você nos
encontrou") e cite na política de privacidade.

### Atribuição e investimento: de onde veio a receita (opcional)

Para comparar o que cada campanha custou com os contatos que trouxe, configure em **Configurações → Atribuição e
investimento**:

- **Regras do negócio**: quais metas contam como contato (sem nenhuma, a atribuição fica "não configurada" e não
  conta contatos), o tipo de receita (bruta, líquida ou comissão), estágios (sempre com "fechado" e "perdido") e
  motivos de perda.
- **Campanhas**: canal, nome, `utm_campaign` e o meio físico (QR, link curto, telefone, cupom), com início e fim. A
  `utm_campaign` e o canal não mudam depois de criados; para mudar, crie outra campanha, e assim as visitas antigas
  não trocam de campanha. Evite datas e números longos na `utm_campaign` (`natal26`, não `natal-2026-12-24`): a
  coleta os mascara, e o cadastro recusa.
- **Identificação das campanhas:** visita, negócio e gasto dos anúncios seguem a mesma regra. Vão para a campanha com a
  `utm_campaign` idêntica (sem diferença de maiúscula); senão, para a única campanha com a mesma **chave** (sem
  maiúscula, acento, espaço, `-` e `_`: "Black Friday", `black_friday` e `black-friday` têm a mesma). O cadastro recusa
  uma campanha nova com a chave de outra. Se duas já dividem a chave (cadastradas antes desta regra), a variante não vai
  para nenhuma, nunca para "a primeira da lista": o painel avisa, o retorno das duas fica suspenso e você decide em
  Configurações → Atribuição para qual ela vai. Cada decisão fica no histórico, com quem decidiu.
- **Investimentos**: valor por campanha e período. Uma correção vira um lançamento novo com motivo, e o anterior fica
  no histórico. No relatório, um período que corta o lançamento recebe a parte proporcional aos dias. Cada
  lançamento leva uma `chave`: reenviar o mesmo lançamento (a internet caiu no meio) não duplica, e a mesma chave
  com outro valor ou outro autor é recusada (`409`), em vez de devolver o lançamento antigo como se fosse o novo.
- **Guardar a origem das visitas por**: veja "Retenção da atribuição" na seção 9. Sem esse prazo, a origem some
  junto com as medições.

Como as contas são feitas:

- **Por safra.** O período escolhe as visitas pela data em que **entraram** no site (no fuso de São Paulo), e conta
  os contatos dessas visitas até hoje, mesmo que o contato tenha vindo no mês seguinte. Assim a visita de novembro
  com contato em dezembro conta em novembro, uma vez só.
- **Contato** é a primeira meta configurada que a visita atingiu. Se essa primeira meta veio depois do fim da
  campanha, ele continua contando para ela, marcado como pós-campanha. A meta que vem do CRM ("Ligar com o CRM")
  nunca conta como contato do site.
- **A entrada da visita** é a página que o script marca como a primeira, mesmo quando os envios chegam fora de ordem.
- Visitas de antes do início cadastrado contam para a campanha (vieram daquela `utm_campaign`). Mudar o fim da
  campanha recalcula o pós-campanha de todo o histórico.
- **Cobertura.** Com o prazo desligado, ou com um período anterior ao que ficou guardado, o relatório diz
  "desligada" (sem nenhum número) ou "parcial", em vez de mostrar zero como se fosse "nenhuma visita". O que a
  limpeza apagou não volta a contar como guardado, nem se o prazo aumentar depois. Desligar o prazo apaga a origem
  das visitas na hora. Com a coleta de metas desligada, os contatos aparecem como desconhecidos, não como zero. O
  kit guarda quando as metas foram ligadas ou desligadas e quando mudou o que conta como contato: um período que
  começa antes da última mudança mostra contatos e custo por contato como desconhecidos ("Contatos medidos só a
  partir de…"), e o alerta de campanha sem contato não julga. Religar as metas não cria "zero contatos" para trás. A
  cobertura diz o que ficou guardado, não prova que toda visita foi coletada.
- O clique de anúncio (`gclid`, `fbclid`…) é guardado só pelo nome, nunca pelo valor: dois anúncios com as mesmas
  UTMs não se distinguem. Use `utm_content` para separá-los.

**A aba Campanhas** mostra, no período escolhido, cada campanha com investimento, visitas, contatos, custo por contato
e contatos após o fim, e embaixo as visitas **sem campanha cadastrada** por origem (Instagram orgânico, Google, direto,
outros sites, anúncio com `utm_campaign` que ninguém cadastrou), com os contatos que trouxeram. Um site sem anúncio
nenhum usa só essa segunda parte: não precisa cadastrar campanha para ver de onde vêm os contatos.

- **Contato** é uma visita que atingiu uma meta configurada como contato. Não são pessoas diferentes (a mesma pessoa em
  duas visitas conta duas vezes) nem negócios fechados.
- **Investimento não lançado** aparece como "não lançado", não como R$ 0,00, e não tem custo por contato. Se a campanha
  foi de graça, lance R$ 0. O custo por contato do total só aparece quando todas as campanhas têm investimento lançado.
- **Cobertura parcial**: visitas e contatos são só os observados, e o custo por contato não aparece.
- **Sem campanha cadastrada** não quer dizer de graça: essas linhas não têm investimento e não entram no custo.
- Os filtros de página, fonte e aparelho não valem nesta aba: ela mostra o projeto inteiro.
- **Nunca ponha dado de cliente numa `utm_campaign`** (nome, telefone, e-mail, número de pedido): ela é gravada e
  aparece no painel. A coleta mascara e-mails e números longos, mas não reconhece um nome.

**Um exemplo.** A campanha "Outdoor av. Brasil" (`utm_campaign=outdoor-a`, QR no outdoor) vai de 1 a 30 de
novembro e custou R$ 3.000, lançados para o mês inteiro.

1. Em 30/11, às 23h40, alguém lê o QR e entra no site pela página de um imóvel. Essa visita é da campanha, mesmo que
   depois ela abra outras páginas, ou que essas páginas cheguem ao servidor antes da primeira.
2. À 0h05 de 1/12, na mesma visita, a pessoa clica no WhatsApp. "WhatsApp" está entre as metas que contam como
   contato, então é um contato da campanha. Como veio depois do fim (30/11), aparece também como pós-campanha.
3. Na aba **Campanhas**, com o período "novembro": a visita conta em novembro (a data em que entrou, no fuso de São
   Paulo) e o contato também, porque ele é dessa visita, mesmo tendo vindo em dezembro. No período "dezembro", nada
   dela aparece.
4. Com 120 visitas e 9 contatos em novembro, o custo por contato é R$ 3.000 ÷ 9 = R$ 333,33. Se o período escolhido
   for de 16 a 30 de novembro, entram só os R$ 1.500 proporcionais aos 15 dias, marcados como "proporcional".
5. Se a visita chegou antes de ligar "Guardar a origem das visitas por", ela ainda é recuperada dos eventos ao ligar,
   desde que os eventos dela não tenham sido apagados pela limpeza ("Guardar dados por"). O que já tinha sido apagado
   não volta: a aba avisa que a cobertura é parcial, em vez de mostrar zero como se fosse "nenhuma visita", e não
   mostra custo por contato.

Voltar ao site no dia seguinte (ou depois de 30 minutos parada) é outra visita, sem campanha, a não ser que chegue
pelo QR de novo. O que acontece semanas depois, como o negócio fechado, chega pelo CRM com o código da visita: isso é
receita, não contato, e entra pelos negócios do CRM, com custo por negócio ganho e retorno por campanha.

### Investimento do Meta Ads e do Google Ads

Em vez de digitar o investimento, o kit puxa quanto cada campanha gastou por dia, direto da conta de anúncios, e lança
como investimento (o mesmo das Configurações, com "Meta Ads (automático)" ou "Google Ads (automático)" como autor). Só
**lê** o gasto: nada sai do kit para a Meta ou o Google.

- **Quando:** a cada 6 horas, enquanto o site recebe visitas (`ANUNCIOS_HORAS` muda), olhando os últimos 7 dias completos
  e o que ficou sem conferir antes deles (pane, token vencido), até 90 dias; na primeira vez, desde o início da campanha
  mais antiga, também até 90 dias. E na hora, com **Puxar agora** em Configurações → Atribuição e investimento, que
  também mostra o resultado da última vez.
- **Dias conferidos:** quando a plataforma responde até a última página e tudo é lançado, cada dia da janela fica
  conferido para as campanhas dela, inclusive os sem gasto (zero comprovado, não "esqueceram de lançar"). Resposta
  incompleta (mais de 50 páginas, erro no meio) não confere nem lança nada. A aba Campanhas mostra, por plataforma,
  a última sincronização, o erro da última vez, quantas tentativas seguidas falharam e quando foi o último sucesso;
  dia sem conferir aparece com a plataforma que falta. Dia que a plataforma parou de informar (campanha sem gasto,
  anúncio religado) tem o lançamento automático trocado por zero, com o valor antigo no histórico.

- **Par:** a campanha do anúncio fica ligada à do kit pelo **ID dela na plataforma** (e na conta). Na primeira vez, o kit
  acha pelo nome, com a regra acima ("Black Friday" vai para `black-friday`), e guarda o vínculo: renomear o anúncio
  depois não muda o destino do gasto. Nome que serve a duas campanhas do kit, ou a nenhuma, não é lançado e aparece em
  Configurações → Atribuição para ligar à mão. **Trocar** um vínculo devolve os dias dessa plataforma, nas duas
  campanhas, para "sem conferir" (sem retorno) até a próxima importação, que volta até 90 dias e passa o gasto de uma
  para a outra sem somar nas duas. Nos parâmetros de URL do anúncio, prefira a `utm_campaign` escrita
  (`utm_campaign=black-friday`) a `{{campaign.name}}`: com o nome da plataforma, renomear o anúncio muda a `utm_campaign`
  das visitas novas, e elas deixam de casar com a campanha do kit.
- **Correções:** a Meta e o Google ajustam o gasto dos últimos dias; quando o valor muda, o kit lança uma correção (o
  histórico fica). Dia que já tem investimento digitado à mão para a campanha não recebe o automático (contaria duas vezes).
- **Moeda:** a conta de anúncios precisa estar na moeda do projeto; se não estiver, o kit não lança e avisa.
- **Quando falha:** a aba Campanhas e as Configurações mostram o erro da última vez (sem o token, mesmo se a plataforma
  o ecoar). Token vencido, revogado ou sem permissão vem com o segredo a trocar; o investimento já lançado fica. Se a
  última sincronização tem mais de 1 dia (sem visitas ou servidor parado), o painel avisa que ficou para trás.

As chaves ficam nos segredos das funções, nunca no banco nem no painel (`npx supabase secrets set ...` ou o `.env` da VPS):

| Segredo | O que é |
|---|---|
| `META_ANUNCIOS` | `projeto:act_ID_DA_CONTA:TOKEN`, vários separados por vírgula. O token é de um usuário do sistema do Gerenciador de Negócios com permissão `ads_read` na conta. |
| `GOOGLE_ANUNCIOS` | `projeto:ID_DA_CONTA` (com ou sem traços), vários separados por vírgula. |
| `GOOGLE_ADS_DEV_TOKEN` | Token de desenvolvedor da API do Google Ads (Central de API da conta de administrador). Com acesso só de teste, ele lê apenas contas de teste: peça o acesso básico ao Google. |
| `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN` | Cliente OAuth do Google Cloud e o refresh token de quem tem acesso às contas (escopo `https://www.googleapis.com/auth/adwords`). |
| `GOOGLE_ADS_LOGIN_CUSTOMER_ID` | Opcional: o ID da conta de administrador (MCC), quando o acesso às contas vem por ela. |

### Conversões para a Meta e o Google (opcional, desligado por padrão)

O kit avisa a Meta (Conversions API) e o Google Ads (Data Manager API) quando alguém entra em contato ou compra, para os
anúncios aprenderem com quem virou cliente. O e-mail e o telefone viram hash SHA-256 e seguem na mesma hora: nem eles
nem o hash ficam no banco, nos logs ou em fila. Fica só um recibo (`conversoes_enviadas`: código da meta ou do negócio,
plataforma, data e erro), que impede o envio repetido.

**Antes de ligar:** hash de e-mail continua sendo dado pessoal. Você precisa de base legal (aviso de privacidade e, em
geral, consentimento) e só deve passar o contato de quem aceitou; o kit não confere isso. A
[página de transparência](#página-de-transparência) passa a explicar o envio sozinha. Vendas feitas pelo WhatsApp não são
lidas nem enviadas.

**1. Chaves**, nos segredos das funções (`npx supabase secrets set ...` ou o `.env` da VPS):

| Segredo | O que é |
|---|---|
| `META_CONVERSOES` | `projeto:ID_DO_PIXEL:TOKEN`, vários separados por vírgula. O token sai no Gerenciador de Eventos → o pixel → Configurações → API de Conversões → Gerar token de acesso. Sem o `:TOKEN`, usa o do `META_ANUNCIOS` do projeto (que precisa de acesso ao pixel). |
| `GOOGLE_CONVERSOES` | `projeto:ID_DA_CONTA:AÇÃO_DE_CONTATO:AÇÃO_DE_COMPRA`, com o número de cada ação de conversão e `-` na que não existir. As ações são do tipo "Site (importação de cliques)", com as conversões otimizadas para leads ligadas e os termos de dados do cliente aceitos no Google Ads. |

O Google usa também `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN` e, com conta de
administrador, `GOOGLE_ADS_LOGIN_CUSTOMER_ID` (tabela acima). Ative a **Data Manager API** no projeto do Google Cloud e
gere o refresh token com o escopo `https://www.googleapis.com/auth/datamanager` (junto do `.../auth/adwords`, se o mesmo
login lê o gasto): um token gerado só para o gasto não serve. O token de desenvolvedor não é usado aqui.

**2. Ligue** em Configurações → Conversões para os anúncios, que mostra a plataforma ligada, quantas foram, quantas
foram recusadas e o último erro. O modo estrito desliga.

**3. Mande o contato** por um dos caminhos, ou pelos dois:

- **Do site**, no terceiro argumento do `goal`, só quando a pessoa aceitou:
  ```js
  window.Telemetria?.goal('contato', null, { email: form.email.value, telefone: form.telefone.value });
  ```
  O hash é feito no navegador. Vai como contato (`Lead`); com `{ valor: 199.9 }` no segundo argumento e sem o CRM
  configurado (estágios da Atribuição), vai como compra (`Purchase`). Com o CRM, a compra vem só dele. À Meta vão também o
  IP e o navegador daquele envio, que ela exige para eventos de site.
- **Do CRM**, com `email` e `telefone` no `POST ?negocio=1`: ao fechar com receita, vai como compra. A importação de
  planilha não envia conversões.

`Telemetria.revogar()` faz o navegador parar de mandar o contato, e `Telemetria.consentir()` volta. O negócio fechado no
CRM não passa pelo navegador: para quem pediu para sair, não mande `email` nem `telefone`.

Bom saber:

- **Pixel da Meta no site:** se ele já dispara `Lead` ou `Purchase` para a mesma ação, ela conta duas vezes (os códigos
  dos eventos são diferentes). Deixe um dos dois.
- **Telefone** sem `+` e com 10 ou 11 dígitos é tratado como do Brasil; de outro país, mande com `+` e o código.
- **Prazo:** negócio fechado há mais de 7 dias não vai à Meta, e há mais de 90 não vai ao Google.
- **Falha:** o kit não tenta de novo sozinho, porque não guarda o contato. Se o CRM reenviar o negócio, ele tenta de novo.
- **"Enviada" é recebida pela plataforma.** O Google ainda confere depois; o resultado final aparece no Google Ads, no
  diagnóstico da ação de conversão.

### Negócios do CRM (receita)

O CRM pode enviar negócios por `POST ?projeto=loja&negocio=1`. Em `x-chave`, use a `RESULTADO_CHAVE` (a que fica no
CRM, n8n ou Zapier: só grava negócios e resultados, não lê relatório nem muda configuração) ou a chave do relatório.
O `id` deve ser um identificador opaco do CRM (letras, números, `. _ : / -`). O formato não impede um CPF ou telefone
só com números: nunca use nome, e-mail, CPF, telefone ou outro dado pessoal. (`email` e `telefone` em campos próprios só
servem às [conversões](#conversões-para-a-meta-e-o-google-opcional-desligado-por-padrão) e nunca são gravados.) A origem da atribuição precisa estar
ligada ("Guardar a origem das visitas"); desligada, o envio é recusado (`409`) e desligar apaga os negócios (o painel
pede confirmação). Ganho ou perdido com data mais velha que esse prazo é recusado: a faxina o apagaria (o aberto
conta pela última vez que o CRM o mandou, mesmo sem mudança, não pela previsão). Com a `RESULTADO_CHAVE`, a resposta traz só `id`, `mudou` e o motivo
de ignorar, nunca o negócio já gravado; `&sobrescrever=1` e a declaração de base completa exigem a chave do relatório.
Inclua estágio, data e receita ao fechar; cada código é o código de visita completo (`codigo-digito`) e a data do contato:

```json
{"id":"opp-123","estagio":"fechado","data":"2026-12-10","receita":12500,"referencia":15000,
 "codigos":[{"codigo":"k3j9x0a1bqmif8zq2c-7","data":"2026-10-30"}]}
```

`receita` é o valor fechado efetivo; `referencia` é informativo e nunca entra no retorno. Configure os estágios e motivos
de perda em Atribuição antes de enviar. O reenvio com o mesmo conteúdo é idempotente. A lista de códigos substitui a
lista anterior, então reenvie a lista completa quando outro contato for associado. Mande também `atualizado_em`
(`updated_at` do CRM, data ISO): um webhook atrasado, mais antigo que o gravado, é ignorado (`versao_antiga`) em vez
de desfazer a mudança mais nova; a mesma versão com conteúdo diferente é conflito (`409`); versão mais de 1 hora no
futuro é recusada. Envio sem versão (a planilha) não sobrescreve negócio que chegou versionado pela API (`versionado`),
a não ser com `&sobrescrever=1` (no painel, a opção "Sobrescrever"). Se a configuração da atribuição mudar entre a
validação e a gravação, o negócio é recusado (`409`) para ser mandado de novo. Fechamento ou código com data no futuro é
recusado (negócio aberto pode ter data prevista; fechamento com data de amanhã conta como aberto até o dia chegar), e o
mesmo código repetido com datas diferentes também.

**Outras línguas.** O CRM pode mandar os campos em inglês ou espanhol (`stage`, `close_date`, `amount`, `codes`
com `code`/`date`, `reference_value`, `loss_reason`, `declared_source` com `campaign`/`channel`; `etapa`, `fecha`,
`ingreso`…), e `won`/`closed won`/`ganado` valem como fechado, `lost`/`closed lost` como perdido (sem diferença de
maiúscula ou acento; os estágios da configuração também aceitam esses nomes). `closed` e `cerrado` sozinhos não valem:
em vários CRMs também querem dizer perdido. O mesmo campo em duas línguas com valores diferentes (`receita` e
`amount`) é recusado. A planilha aceita colunas e canais em inglês e espanhol, data dia/mês ou mês/dia e número
`1.234,56` ou `1,234.56` (os dois formatos são escolhidos ao importar; nada é adivinhado), e arquivo do Excel em
UTF-8 ou Windows-1252, até 5 MB. O valor aceita o código da moeda do projeto (`BRL`, `USD`) ou um símbolo que só
ela usa (`R$`, `US$`, `€`); `$` e `£` valem para várias moedas e pedem o código. `USD 500` num projeto em reais,
`1 2`, `1e3`, `(1.500,00)` ou texto no meio são recusados na linha, nunca reinterpretados (espaço só nas pontas e
entre a moeda e o número). Aspas sem fechar, aspas no meio de um campo (`1"2"3`) ou duas colunas com o mesmo sentido
(`receita` e `amount`) recusam o arquivo inteiro; linha com colunas a mais ou a menos e o mesmo ID repetido com
conteúdo diferente são recusados com o número da linha no arquivo. Antes de enviar, o painel mostra quantos negócios
leu, a receita dos ganhos e a moeda; o envio usa as opções que a prévia mostrou e manda em `esperado` a moeda e a
definição da receita que ela usou: se mudaram até o envio, o lote é recusado (`409`). Sem `Intl.supportedValuesOf`
(navegador antigo), só o código da moeda é aceito. A moeda do projeto (`receita.moeda`, código ISO 4217 com 2 casas
decimais, como `BRL`, `USD` ou `EUR`; padrão `BRL`) fica na Atribuição. É uma só, sem conversão, e trava depois do
primeiro investimento ou negócio (`409`): trocar faria os valores antigos passarem a valer em outra moeda. O painel manda a moeda que mostrou ao lançar um
investimento; se ela mudou no meio, o lançamento é recusado. O tipo, a unidade e a base da receita (bruta, líquida,
comissão) também travam com negócios gravados, e a configuração não pode ser apagada: para recomeçar, desligue a
atribuição.

Para importar registros estruturados em lote, use `POST ?negocios=1` com `{ "negocios": [...] }` (até 200 por envio, corpo
até 1 MB; o painel divide a planilha em partes pelos dois limites). O retorno informa gravados, sem mudança, `versao_antiga` (ignorados),
`versionados` (não sobrescritos) e rejeições com a linha e o erro. Se um envio parar no meio, as partes anteriores
continuam gravadas (o painel diz quantas). `GET ?negocios=1` lista os 200 mais recentes e exige a chave do relatório.

**Base completa.** Receber negócios não prova que o CRM mandou todos. Declare o período em que ele mandou todos os
negócios, ganhos, perdidos e abertos, no estágio atual (sem os perdidos, a taxa de fechamento sai inflada):
`POST ?atribuicao=1` com `{ "negocios_completo": { "desde": "2026-06-01", "ate": "2026-12-10" } }`, com a chave do
relatório (`null` no lugar do objeto apaga a declaração), ou em Configurações → Negócios do CRM. A data final é
obrigatória: receber negócios não estende a declaração, porque o webhook pode parar sem ninguém ver; confirme de novo
para estender. O início não pode ser anterior ao prazo de guarda, e a faxina encurta a declaração quando apaga negócios
antigos (aumentar o prazo depois não a devolve). No painel, a importação pode declarar o período ("Esta planilha traz
todos os negócios…"): a declaração vai à parte, depois de todas as partes, e só se nada for recusado; `"completo"`
dentro do lote é recusado, e negócio da API que a planilha contradiz sem sobrescrever (`versionado`) também impede a
declaração. Sem a declaração cobrindo o período (na safra, do início do período até hoje), a aba mostra
a receita observada e não mostra custo por negócio ganho, retorno nem taxa de fechamento. Desligar a atribuição apaga
também a declaração.
Na planilha, represente os códigos como `codigo|AAAA-MM-DD;codigo|AAAA-MM-DD`.

Em `GET ?campanhas=1`, `visao=safra` (padrão; use para avaliar campanha e decidir verba) atribui negócios às visitas
que entraram no período; `visao=calendario` mostra os fechamentos datados no período. `toque=ultimo` (padrão) ou
`toque=primeiro` escolhe o extremo de uma sequência só por negócio: os códigos até o fechamento (aberto: até hoje),
na ordem da visita observada (no mesmo dia, o código sem visita guardada vai depois); código depois do fechamento não
conta. Primeiro e último são as duas pontas da mesma fila. Os do meio são **toques intermediários** e a receita deles
não se soma à atribuída. Enquanto a visita existe, vale a origem dela (uma view marcada que chega depois corrige o
negócio também); antes de ela expirar, a faxina copia a versão final para o negócio, então a atribuição não muda
quando a visita some. Negócio sem toque medido fica em origem declarada, código sem origem (visita não guardada ou
todas depois do fechamento) ou sem origem; declaração nunca substitui código medido, e se o toque escolhido não tem
origem guardada mas o negócio tem origem declarada, ele conta como declarado. A cobertura conta os negócios fechados no
período pela data de fechamento, nas duas visões.

Os indicadores: **custo por negócio ganho** (investimento ÷ ganhos; não é CAC, porque dois negócios do mesmo cliente
contam dois), **retorno por real** (receita atribuída ÷ investimento, o ROAS; não é ROI, que descontaria o custo do que
foi vendido, e atribuição por toque não prova que a campanha causou a venda) e **taxa de fechamento** (ganhos ÷
ganhos + perdidos). Custo e retorno só aparecem com cobertura completa, investimento lançado, **gasto conferido em todos
os dias** e base declarada completa, e nunca na visão calendário. Gasto conferido: cada dia de campanha no período (até
ontem) tem um lançamento digitado que o cobre (R$ 0 vale, para dizer que não houve gasto), ou a importação dos anúncios
consultou o dia (com ou sem gasto). Com dia faltando, o investimento é só o observado (7 dias de R$ 100 num
mês de anúncio dariam um retorno mais de 4 vezes maior que o real), e o painel diz quantos dias faltam e quais. Na visão calendário,
nunca: lá a receita do mês pode vir de verba de meses antes (é fluxo, não eficiência). Sem nenhum
negócio recebido do CRM, receita, contagens e indicadores ficam vazios (não zero). "~" marca base menor que 30: pista,
não conclusão. A taxa de fechamento também espera a origem das visitas completa no período. No CSV os números vão puros, uma coluna diz quais têm base pequena (no total também) e o cabeçalho diz
se a origem das visitas está completa, parcial ou desligada. A maturação (percentil 80 ou 90 do
tempo até fechar, um valor por negócio, com o número de fechamentos usados) fica desconhecida com menos de 5 fechados,
e é estimativa: os resultados ainda podem mudar.

**Uma instância por cliente.** A chave do painel abre todos os projetos da instalação. Para o cliente só consultar o
projeto dele, dê a ele uma chave de leitura por projeto (`LEITURA_CHAVE` com `projeto:chave`). Mesmo assim, para separar
os dados de verdade (backup, exclusão, pedido de titular), use uma instalação (Supabase ou servidor) por cliente.

### Alertas: o kit avisa quando algo muda de verdade (opcional)

Em vez de abrir o painel todo dia, receba um aviso no Slack, Discord, Google Chat, Telegram, WhatsApp ou e-mail
quando:

| Aviso | Quando dispara |
|---|---|
| **Conversão caiu** | a taxa de conversão do site caiu pelo menos 20% em relação ao período anterior de mesmo tamanho, com 100 visitas ou mais em cada um e uma queda grande demais para ser acaso |
| **Página lenta** | o LCP p75 de uma página passou de 2,5 s nas duas metades do período (não foi um dia ruim), com 30 medições ou mais em cada metade |
| **Erro novo** | um erro de JavaScript que nunca tinha aparecido já atingiu 3 visitas |
| **Campanha sem visita** | uma campanha com investimento lançado há 7 dias ou mais não trouxe nenhuma visita nos últimos 30 dias (link sem `utm_campaign`, ou com outra grafia) |
| **Campanha sem contato** | uma campanha com investimento trouxe visitas e nenhum contato, e pela taxa de contato do resto do site (100 visitas e 10 contatos ou mais, sem a própria campanha) a chance de zero por acaso era de 5% ou menos |
| **Receita menor que o investimento** | numa safra já madura (30 dias de visitas que terminaram há a janela de maturação, sem negócio aberto), a receita atribuída a uma campanha ficou abaixo do investimento registrado, com 30 negócios ganhos ou mais |

**Guarda contra ruído.** Com 33 visitas, uma "queda de 10%" são 3 pessoas: alerta assim ensina a ignorar alerta.
O período é de 7 dias; com menos de 100 visitas, ele cresce para 14 e depois 28 dias. Sem volume nem assim, o kit
fica quieto. Cada problema avisa **uma vez** e só volta a avisar depois de resolvido. A verificação acontece no máximo
1 vez por hora, enquanto o site recebe visitas (sem servidor extra, sem agendador). Por isso um site que **parou de
receber visitas** não dispara alerta nenhum: quem avisa esse caso é o monitor ("Monitorar o próprio sistema", abaixo),
que roda de fora a cada 6 horas e acusa 24 h de silêncio num site que costumava ter visitas. Use os dois juntos.

Os três de campanha usam a mesma conta da aba Campanhas, na visão safra e no último toque, com as visitas até ontem
(a de hoje ainda pode virar contato). Só julgam com a origem das visitas completa no período e as metas de contato
configuradas; a receita, além disso, com o período de negócios declarado completo. Quando falta um desses dados, o
alerta não dispara e também não "resolve": se a confirmação do CRM vencer, o mesmo problema não avisa de novo.
Com menos de 30 negócios ganhos o retorno é pista (o "~" do painel), e alerta nenhum trata pista como conclusão; para
negócio pequeno, os dois primeiros é que avisam. Não há alerta de custo por contato alto (alto depende da sua meta) nem
na visão calendário.

**Ligar:** Configurações → Alertas (webhook) → cole o endereço → Salvar → **Enviar teste**.

| Onde receber | Endereço a colar |
|---|---|
| Slack | Apps → *Incoming Webhooks* → escolha o canal (`https://hooks.slack.com/services/…`) |
| Discord | Configurações do canal → Integrações → Webhooks → Novo webhook → Copiar URL |
| Google Chat | No espaço: Apps e integrações → Webhooks |
| n8n | Nó **Webhook** (método POST) → *Production URL*. Ligue a um nó de Telegram, WhatsApp ou e-mail com a mensagem `{{ $json.body.text }}` |
| Make | Módulo **Webhooks → Custom webhook** → copie o endereço; o **Enviar teste** ensina o formato ao Make |
| Zapier | **Webhooks by Zapier → Catch Hook** → copie o endereço |

O aviso é um `POST` com JSON. `text` (Slack, Google Chat) e `content` (Discord) trazem a mensagem pronta;
`alertas` traz os números, para montar a sua:

```json
{
  "text": "Telemetria · loja\n• Conversão caiu de 4,2% para 2,1% (últimos 7 dias: 312 visitas; 7 dias antes: 298). https://…/painel/?projeto=loja#conversao",
  "content": "(o mesmo texto)",
  "projeto": "loja",
  "alertas": [
    { "regra": "conversao", "dias": 7, "de": 4.2, "para": 2.1, "n": 312, "n_anterior": 298, "texto": "Conversão caiu…", "link": "https://…#conversao" },
    { "regra": "lcp", "caminho": "/precos", "dias": 7, "de": 2100, "para": 3400, "n": 80, "texto": "…", "link": "https://…#qualidade" },
    { "regra": "erro", "caminho": "/checkout", "mensagem": "TypeError: …", "fonte": "app.js:12", "n": 3, "primeira": "2026-12-07T14:34:46Z", "texto": "…", "link": "…" },
    { "regra": "campanha_sem_contato", "chave": "7", "campanha": "Anúncio de verão", "dias": 30, "n": 60, "esperado": 5.8, "investimento": 200, "moeda": "BRL", "texto": "…", "link": "…#campanhas" }
  ]
}
```

- O **link** leva à aba certa do painel, no projeto certo, quando o painel está publicado num endereço (GitHub Pages,
  seu domínio): ele guarda o próprio endereço ao salvar. Aberto do computador (`file://`), o aviso vai sem link.
- O endereço do webhook é um segredo (quem tem, posta no seu canal): fica só no banco, nunca vai para a coleta pública.
- O servidor não aceita webhook para a própria máquina (`localhost`, `127.0.0.1`, `[::1]`) nem para o endereço de
  metadados da nuvem (`169.254.169.254`, onde a VPS guarda credenciais), e não segue redirecionamento (espera até 10 s).
  A conferência vale para o endereço escrito, ao salvar, e para o IP para onde o nome aponta, a cada envio: um nome
  que resolve para `127.0.0.1` também é recusado.
- Rede interna (`10.x`, `172.16–31.x`, `192.168.x`, nomes sem ponto como `n8n`) só com `WEBHOOK_REDE_INTERNA=1`. Na VPS
  ela já vem ligada, para o n8n no mesmo Docker (`http://n8n:5678/webhook/…`); ponha `0` no `.env` se não usar. No
  Supabase fica desligada. O **Enviar teste** diz o motivo quando o destino é recusado.
- Mensagem de erro e página vêm do navegador de quem visita, e qualquer um pode inventar: no texto pronto, o kit
  tira menções (`@everyone`), links disfarçados e blocos de código. O original segue em `alertas`.
- Privacidade: o aviso só leva números somados, páginas e mensagens de erro; nada de quem visitou.
- Se o envio falhar (webhook fora do ar), o aviso não fica marcado e a verificação seguinte tenta de novo.

### Monitorar o próprio sistema (opcional)

Os alertas acima rodam dentro da coleta: se a coleta parar, eles param junto. Para saber disso, uma tarefa do
GitHub Actions confere o sistema **de fora**, a cada 6 horas, de graça, sem servidor:

- a coleta e o relatório respondem (pega função quebrada, projeto do Supabase pausado e chave trocada);
- nenhum evento chegou de nenhum site há mais de 24 horas (coleta parada: os alertas e a importação de gasto, que
  rodam dentro da coleta, param junto e não conseguem avisar sozinhos);
- nenhum site que costuma ter visitas ficou em silêncio (pega script tirado do site por engano ou coleta recusando).
  Só alarma quando a semana anterior prometia pelo menos 5 visitas na janela de 24 horas; site com pouca visita não
  dispara à toa.

Se algo falhar, a execução falha e **o GitHub manda e-mail** a você (e, se quiser, uma mensagem no seu webhook).

**Ligar:** no repositório do painel (ou em qualquer outro seu), copie
[`examples/monitorar/monitorar.yml`](examples/monitorar/monitorar.yml) para `.github/workflows/monitorar.yml` e
[`monitorar.mjs`](examples/monitorar/monitorar.mjs) para `.github/monitorar.mjs`. Em **Settings → Secrets and
variables → Actions**, crie `TEL_URL` (`https://SEU-ID.supabase.co`) e `TEL_CHAVE` (a chave do relatório); `TEL_WEBHOOK`
é opcional. Depois, em **Actions → monitorar → Run workflow**, rode uma vez para conferir. Em repositório público, o
GitHub desliga tarefas agendadas depois de 60 dias sem commit (e avisa antes por e-mail).

### Ler os dados por programa (API)

O guia completo, com o significado de cada campo, receitas para Google Planilhas e Excel e acesso só-leitura
para Metabase e Looker Studio, está em [docs/api.md](docs/api.md). O básico:

```
curl -H "x-chave: SUA-CHAVE" "https://SEU-ID.supabase.co/functions/v1/relatorio?projeto=loja&dias=30"
```
- Sem `projeto=`, devolve a lista de projetos.
- Chave só de leitura (opcional): crie o segredo `LEITURA_CHAVE` (Edge Functions → Secrets; na VPS, em `servidor/.env`) e entregue essa ao cliente ou a um painel embutido. Ela abre o painel e a API só para consultar a lista de projetos, o relatório (com filtros) e as campanhas; configurações, atribuição, negócios e qualquer gravação respondem `403`.
  **Uma chave por cliente:** escreva `projeto:chave` (várias separadas por vírgula, por exemplo
  `LEITURA_CHAVE=loja:ler-8f3a…,blog:ler-c41e…`). Cada uma só abre o próprio projeto: outro projeto responde `403` e a
  lista de projetos volta só com ele. Uma chave sem `projeto:` lê todos os projetos, como antes. Para trocar ou revogar
  uma chave, edite o segredo (na VPS, `servidor/.env` e reinicie): nada fica guardado no banco. Gere com
  `echo ler-$(openssl rand -hex 24)`.
- Período: `dias` (1 a 400) **ou** `desde` e `ate` em ISO (`2026-11-01T03:00:00Z`).
- Filtros: `caminho=/precos` (visitas que passaram pela página), `fonte=instagram`, `disp=celular`.
- Configurações: `GET ?projeto=loja&config=1` lê; `POST ?projeto=loja` com `{ origens, guardar_dias, config, alertas, funil }` (JSON) salva (`funil`: até 20 nomes de passo em ordem; `[]` volta a deduzir). Os dois exigem a mesma chave. `alertas` é `{ webhook, painel }` (`webhook` vazio desliga).
- Teste dos alertas: `POST ?projeto=loja&alertas=teste` manda uma mensagem ao webhook salvo.
- Resultado do CRM: `POST ?projeto=loja&resultado=1` com `{ visita, nome, valor }` (veja "Ligar com o CRM").
- Identificação das campanhas: o `GET ?projeto=loja&atribuicao=1` traz `identidade` (`conflitos`, `variantes`, `vinculos`, `decisoes`); `POST ?projeto=loja&atribuicao=1` com `{ apelido: { valor, campanha, por } }` decide para qual campanha vai uma chave que duas dividem (`campanha: null` desfaz) e `{ vinculo: { plataforma, externo, nome, campanha, por } }` liga uma campanha do anúncio (`campanha: null` desliga; a conta vem dos segredos).
- Atribuição: `GET ?projeto=loja&atribuicao=1` devolve `{ atribuicao, guardar_atribuicao_dias, campanhas, investimentos }`; `POST ?projeto=loja&atribuicao=1` com exatamente um de `{ atribuicao }`, `{ guardar_atribuicao_dias }`, `{ campanha }` ou `{ investimento }` (`chave` obrigatória: o reenvio igual devolve o mesmo lançamento e outro conteúdo com a mesma chave dá `409`; `substitui` e `motivo` para corrigir; `valor` em número, arredondado a centavos).
- Campanhas: `GET ?projeto=loja&campanhas=1&dias=30` (ou `desde`/`ate` ISO, com `ate` exclusivo; um período que inclui hoje para ontem, o último dia com gasto, e `periodo.pedido_ate` guarda o pedido) devolve cobertura, `contatos_metas` (as metas que contam como contato), visitas e contatos por safra e investimento/custo por contato de cada campanha (`investimento: null` = não lançado; `cobertura_investimento` = dias de gasto previstos, conferidos e pendentes, por campanha e no total; `identidade` = conflito de chave com visitas sem destino), e em `sem_campanha` as visitas e contatos das origens sem campanha cadastrada (as 50 maiores e uma linha `outras`), com `total_sem_campanha`. Com conta de anúncios ligada, `anuncios` traz o estado da última importação (o mesmo de `atribuicao=1`; `null` sem conta). `dias=30` = hoje e os 29 dias anteriores; `desde`/`ate` só com a data são dias de São Paulo, e um horário no meio do dia vale o dia inteiro.
- Negócios: `POST ?projeto=loja&negocio=1` recebe um negócio; `POST ?projeto=loja&negocios=1` recebe `{ negocios: [...] }` (até 200; os dois aceitam também a `RESULTADO_CHAVE`); `GET ?projeto=loja&negocios=1` lista os 200 mais recentes. Negócios do CRM (receita) documenta payload, estágios, origem medida/declarada, safra/calendário e toque.

O JSON traz `resumo`, `anterior`, `pessoas` (null se a identificação opcional estiver desligada), `por_dia`, `fontes`, `campanhas`, `dispositivos`, `paginas`, `vitals`,
`secoes`, `cliques`, `nunca_clicados`, `funil_base`, `funil`, `entradas_funil`, `goals`, `eventos`, `erros`, `entradas`, `funil_por_entrada`,
`tempo_etapas`, `funil_transicoes` (avanço na progressão entre etapas do SDK), `funil_sequencia`, `campos`, `campos_anterior`, `campos_erros` (motivo das recusas por campo), `por_aparelho`, `localidade` (fuso e idioma), `valor_por_fonte`, `mapa_calor` (células de cliques),
`alturas`, `eventos_props`, `config` (modo do projeto) e `site`. O mapa (`mapa_calor`, `alturas`) é a parte mais cara: com `&mapa=0` ele não é calculado, e `&mapa=1` devolve só ele (o painel abre assim).


---

## 7. Privacidade (LGPD / GDPR)

O que o script **não** faz (com a configuração padrão):
- não usa cookies nem guarda nada que identifique a pessoa entre visitas (a "visita" é um número aleatório guardado
  só enquanto a aba está aberta). A exceção é "Reconhecer quem volta", desligado por padrão e só com consentimento;
- não lê nada digitado em formulários (só o nome do campo em que a pessoa entrou);
- não grava o endereço com parâmetros (só os `utm_*` e o nome de um identificador de clique, sem o valor);
- ignora robôs e navegadores automatizados;
- antes de gravar, o servidor **mascara** em qualquer texto (botão, título, endereço, erro, propriedade)
  e-mails, UUIDs, códigos longos (como `/redefinir-senha/<token>` e JWT) e números longos (CPF, telefone, cartão).

**Visitante do dia.** Para contar pessoas diferentes sem cookie, o servidor calcula um código a partir de
IP + navegador + um **sal aleatório sorteado todo dia**. O IP não é gravado em lugar nenhum: entra só nessa conta.
O sal do dia anterior é apagado na primeira visita depois da meia-noite (de Brasília, configurável), e sem ele ninguém, nem quem
administra o banco, consegue recalcular o código de um dia passado ou ligar a mesma pessoa em dias diferentes.
(A exceção seria uma cópia de segurança do banco feita no meio do dia, se você tiver backups ligados.)
Enquanto o dia não acaba, porém, esse código é um **dado pseudonimizado** e a LGPD ainda o trata como dado pessoal.
Por isso:
- cite na política de privacidade do site que você mede o uso sem cookies e sem identificar quem visita, com um código que muda todo dia
  (a [página de transparência](#página-de-transparência), abaixo, escreve esse texto a partir da configuração real);
- não cruze esses dados com outras bases.
- na União Europeia, guardar o número da visita na aba (`sessionStorage`) também entra na regra de cookies (ePrivacy).
  Medição de audiência costuma ser dispensada de consentimento quando cumpre certas condições (a CNIL, da França,
  publica essas condições), mas confirme com quem cuida do jurídico do site.

O que o kit **grava**: página, título, fonte/meio/campanha, tipo de aparelho, sistema, navegador, largura da tela,
fuso horário e idioma do navegador, qualidade estimada da rede (no modo estrito, nem fuso nem rede, e do idioma só a língua), posição dos cliques na página, nome dos campos de formulário alcançados,
o código do visitante do dia, tempo, rolagem, texto dos botões clicados e vistos, metas, etapas e acontecimentos
(com as propriedades que você mandar), mensagens de erro e tempos de carregamento. Com "Reconhecer quem volta"
ligado, também o código de quem consentiu.
Nada disso vai para terceiros. A exceção, desligada por padrão, são as
[conversões para a Meta e o Google](#conversões-para-a-meta-e-o-google-opcional-desligado-por-padrão).
O Supabase, como qualquer servidor, registra o IP nos próprios logs técnicos por um tempo; esse dado não vai
para as suas tabelas.

**Não instale** em áreas logadas ou páginas com dados de clientes (painéis, CRM, área do cliente).
O texto dos botões clicados é gravado e pode conter informação pessoal.

### Página de transparência

Para quem visita o site saber, em linguagem simples, o que é medido. Copie `sdk/transparencia.js` para o site e ponha
na página de privacidade (no mesmo domínio do `telemetria.js`):

```html
<div id="telemetria-transparencia"></div>
<script src="transparencia.js" data-projeto="meu-site"
        data-endpoint="https://SEU-ID.supabase.co/functions/v1/coletar"
        data-contato="mailto:privacidade@seusite.com.br"></script>
```

O texto é montado na hora a partir das Configurações do projeto: lista só as coletas ligadas, diz por quantos dias os
dados ficam (Guardar dados por), mostra o modo atual (anônimo ou reconhecendo quem aceitou) e traz os botões
"Não medir minhas visitas" (o mesmo que `?telemetria=off`) e, com "Reconhecer quem volta" ligado, "Deixar de ser
reconhecido" (o mesmo que `Telemetria.revogar()`). `data-contato` é opcional: o e-mail ou link do encarregado.
Se a coleta estiver fora do ar, aparece só o que vale em qualquer configuração. Exemplo em `examples/transparencia/`.

**Idioma.** O texto sai em português ou em inglês, conforme o navegador de quem visita; se o navegador estiver em outra
língua, vale o `lang` da página e, sem nenhum dos dois, português. Para fixar um idioma (por exemplo, numa página de
privacidade só em inglês), use `data-idioma="en"` ou `data-idioma="pt"`. O texto em inglês diz o mesmo que o português,
com as mesmas regras: só o que está ligado aparece.

A página ajuda a cumprir a LGPD, mas não substitui a política de privacidade: revise o texto com quem cuida do
jurídico do site.

---

## 8. O que ele não consegue medir

- Visitantes com JavaScript desligado ou bloqueador agressivo (Brave, uBlock com listas de privacidade). Costuma ser uma parcela pequena.
- **Pessoa que volta outro dia.** O código muda todo dia de propósito, então não existe "visitante recorrente" nem retenção entre dias. É o preço de não usar cookie. Se precisar, ligue "Reconhecer quem volta" nas Configurações, com consentimento (seção 5).
- **Duas pessoas no mesmo Wi-Fi e com o mesmo celular/navegador** podem virar um visitante só naquele dia.
- Origem de quem usa app que esconde tudo (alguns leitores de e-mail, WhatsApp): aparece "direto". Etiquete esses links com `utm_source`.
- As medidas de velocidade seguem o algoritmo oficial do Google, mas não tratam voltar/avançar pelo cache do navegador. Nem todo navegador mede tudo: LCP e INP vêm de Chrome, Edge, Firefox (144 ou mais novo) e Safari (26.2 ou mais novo); CLS, só de Chrome e Edge. O p75 reflete quem usa esses navegadores.

---

## 9. Manutenção

**Rotina de operação.** Quatro sinais diferentes, cada um no seu lugar:
- **último evento recebido** (topo do relatório): a coleta está chegando, mesmo num período sem visita;
- **monitor externo** ([Monitorar o próprio sistema](#monitorar-o-próprio-sistema-opcional)): avisa por e-mail quando
  a coleta, o relatório ou todos os sites param. Ligue-o em toda instalação em uso: é o único sinal que não depende
  da própria coleta;
- **sincronização do gasto** (aba Campanhas): a última tentativa, o último sucesso e quantas falhas seguidas;
- **dias de gasto ainda não conferidos** (aba Campanhas): enquanto houver algum no período, o retorno e o custo por
  negócio ficam suspensos.

**Limpeza automática.** Uma vez por dia (na primeira visita do dia), o kit apaga os eventos mais antigos que
`guardar_dias` de cada projeto (padrão 400 dias). Para mudar: Configurações → Guardar dados por.

**Retenção da atribuição (opcional).** Uma venda pode fechar meses depois da visita, e a limpeza acima apaga junto a
informação de onde a visita veio. Com **Guardar a origem das visitas por** ligado (Configurações → Atribuição e
investimento; de 30 a 3.650 dias, sugestão 730), o kit guarda à parte, por esse prazo, só a entrada de cada visita
(quando, fonte, meio, campanha e página de entrada) e as metas que ela atingiu, sem visitante, pessoa, IP ou meta
vinda do CRM. A entrada é a página que o script marcou como entrada; sem a marca (script antigo), a que chegou
primeiro. A mesma regra vale para o relatório geral, o filtro de fonte e a atribuição, mesmo que os envios cheguem
fora de ordem. Ao ligar, o que
ainda está nos eventos é aproveitado; ao desligar, tudo isso é apagado na limpeza seguinte. O prazo aparece
sozinho na página de transparência do site.

**Limite de envios.** Para ninguém encher o banco de lixo, a coleta aceita por minuto até 200 eventos por visitante
e 1.000 por IP (várias pessoas de celular podem dividir o mesmo IP). Para mudar:
`npx supabase secrets set LIMITE_VISITANTE=300 LIMITE_IP=2000` (numa VPS: no `servidor/.env`).

**Trocar a chave do painel:** rode de novo o `secrets set RELATORIO_CHAVE=...` (ou mude em Edge Functions → Secrets).
O painel vai pedir a chave nova. **Trocar ou revogar uma chave de leitura:** edite a lista em `LEITURA_CHAVE`
(tire ou troque só o item daquele projeto); vale em segundos, sem publicar as funções de novo.
**Trocar a chave do CRM** (`RESULTADO_CHAVE`): crie a nova, troque no CRM, n8n ou Zapier e confira um envio; os
envios com a antiga passam a dar 401. Troque qualquer chave que tenha aparecido num print, num chat ou num
repositório. Na VPS, as três ficam no `servidor/.env` (depois, `docker compose up -d`). Nenhuma chave vai para a
configuração pública que o script lê, para o CSV, para o JSON do Meu painel ou para os registros das funções.

**Apagar um site e todos os dados dele:**
```sql
delete from projetos where id = 'loja';
```

**Mudar o fuso dos dias:** troque `'America/Sao_Paulo'` na função `fuso()` (arquivo `…_v2.sql`) e rode essa função de novo.

**Ver erros do servidor:** Supabase → Edge Functions → escolha a função → *Logs*.

### Atualizar para uma versão nova do kit

Cada versão roda por cima da anterior sem perder dados. No [CHANGELOG](CHANGELOG.md), cada versão diz o que pede:
**[migração]**, **[funções]** e/ou **[JS]**. Antes de uma **[migração]**, guarde uma cópia: na VPS, o backup do dia
(seção 3D); no Supabase, `npx supabase db dump --data-only -f antes.sql`, e rode o
[`servidor/conferir.sql`](servidor/conferir.sql) no SQL Editor, guardando o resultado para comparar depois.
Faça só os passos que aparecem:
1. rode `npx supabase db push` (ou cole no SQL Editor, em ordem, só as migrações que você ainda não rodou);
2. publique as duas funções de novo (passo 5);
3. troque o `telemetria.js` dos sites e o `index.html` do painel pelos novos (se você tinha trocado `SEU-PROJETO`
   dentro deles em vez de usar `data-endpoint`, troque de novo).

Visitas de antes da v2 continuam no relatório; elas só não têm visitante do dia nem meio.

---

## 10. Problemas comuns

| Sintoma | Causa provável |
|---|---|
| Nada aparece no painel | Abra o site, aperte F12 → *Network* e procure `coletar`. Veja o código abaixo. Lembre que os dados chegam em até ~5 s ou quando a pessoa troca de aba. |
| `coletar` responde **403** | O domínio do site não está em Configurações → Domínios permitidos. Confira `https` e o `www`. |
| `coletar` responde **404** | O `data-projeto` não existe na tabela `projetos`. |
| `coletar` responde **429** | Passou do limite de envios por minuto (seção 9). Em uso normal não acontece. |
| `coletar` responde **401** | A função foi publicada sem `--no-verify-jwt` (ou com "Verify JWT" ligado). |
| `coletar` responde **500** | Faltou rodar alguma migração: a coleta nova precisa de todas (veja "Atualizar para uma versão nova"). Os *Logs* da função dizem qual tabela ou coluna falta. |
| Nenhum pedido `coletar` aparece | O script não carregou (caminho errado no `src`), falta `data-projeto` ou `data-endpoint` (o console do F12 avisa), você está com `?telemetria=off` ativo, ou um bloqueador barrou. |
| Painel diz "Não consegui falar com esse endereço" | Endereço do projeto errado na entrada do painel, ou a função `relatorio` não foi publicada. |
| Painel diz "chave inválida" | A chave colada é diferente da `RELATORIO_CHAVE` (confira espaços no começo/fim), ou o segredo não foi criado. |
| Projeto parou de responder | Plano grátis pausado por inatividade: restaure no painel do Supabase. |

---

## 11. Segurança, em resumo

- As tabelas têm RLS ligado **sem nenhuma política**: ninguém lê nem escreve direto no banco.
  Só as duas funções, com a chave de serviço do próprio Supabase, acessam. As funções do banco que leem ou gravam
  dados também não podem ser chamadas pela chave pública.
- `coletar` aceita apenas projetos e origens cadastrados, apenas os campos conhecidos de cada tipo,
  com tamanho limitado (64 KB por envio, 60 eventos, textos cortados) e com limite por minuto.
- O IP nunca é gravado (nem no limite por minuto, que usa o mesmo código com sal); o sal do código diário é aleatório e apagado no dia seguinte.
- `relatorio` (ler relatório e ler/salvar configurações) exige a chave. A `LEITURA_CHAVE` opcional só consulta (todos os projetos, ou só um com `projeto:chave`), e a `RESULTADO_CHAVE` só grava o que vem do CRM.
- Achou uma falha? Não abra *issue*: reporte em particular, como diz o [SECURITY.md](SECURITY.md).
- Textos são mascarados antes de gravar (e-mail, UUID, códigos longos, números longos), veja seção 7.
- O painel monta a tela sem `innerHTML`: texto vindo do site nunca vira código.

---

## Contribuir

Encontrou um problema ou tem uma ideia? Abra uma *issue* ou mande um *pull request*.
Antes, leia o [AGENTS.md](AGENTS.md): ele traz o mapa do código, as regras que não podem quebrar e os testes.
O que está planejado e o que fica de fora de propósito está no [ROADMAP.md](ROADMAP.md).

## Licença

MIT: pode usar, copiar, modificar e distribuir à vontade, inclusive em projetos comerciais. Veja `LICENSE`.
