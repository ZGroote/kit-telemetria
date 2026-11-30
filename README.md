# Kit de telemetria para sites

Um medidor de uso para sites, feito por você e sob seu controle. Mostra quantas visitas chegam,
de onde vêm, que páginas e partes da página são vistas, onde clicam, onde desistem,
que erros acontecem e se o site está rápido. É uma alternativa simples ao Google Analytics:
**sem cookies, sem dados pessoais e sem custo** para sites pequenos e médios.

Funciona com qualquer site (HTML puro, WordPress, React, etc.): basta colocar uma linha `<script>`.
O servidor roda no [Supabase](https://supabase.com) (banco Postgres + funções), então
não precisa de computador ligado nem de servidor próprio.

---

## 1. O que tem nesta pasta

| Arquivo | Para quê |
|---|---|
| `sdk/telemetria.js` | O script que vai no site. Coleta e envia os dados. |
| `supabase/migrations/…_telemetria.sql` | Cria as tabelas e o relatório no banco. |
| `supabase/functions/coletar/` | Recebe os dados do site (pública, mas só aceita sites cadastrados). |
| `supabase/functions/relatorio/` | Entrega o relatório pronto (protegida por uma chave). |
| `painel/index.html` | Painel visual para ler os números. Abre direto no navegador. |
| `teste.mjs` | Teste automático que confere se tudo funciona de ponta a ponta. |

Como os dados andam:

```
site (telemetria.js) ──POST──> função "coletar" ──> tabela "eventos"
painel (index.html) ──GET + chave──> função "relatorio" ──> resumo calculado em SQL
```

---

## 2. Quanto custa

Nada, no plano gratuito do Supabase. Os limites que importam (confira os valores atuais em supabase.com/pricing):

| Recurso | Limite grátis | Equivale a |
|---|---|---|
| Chamadas de funções | ~500 mil/mês | cada página aberta faz 2 a 4 envios → ~120 a 250 mil páginas vistas/mês |
| Banco de dados | ~500 MB | ~2 KB por página vista → ~200 mil páginas vistas acumuladas (veja "Limpar dados antigos") |
| Pausa por inatividade | projeto grátis sem uso por 7 dias é pausado | se o site ficar uma semana sem visitas, entre no painel do Supabase e clique em "Restore" |

Passou disso? Ou apague dados antigos, ou mude para o plano pago do Supabase.

---

## 3. Montar o servidor (uma vez, ~15 minutos)

Você vai precisar de: uma conta grátis no Supabase e o [Node.js](https://nodejs.org) instalado (para o `npx`).
Existe também um caminho só pelo navegador, sem instalar nada: veja **3B**.

### 3A. Pelo terminal (recomendado)

Abra o terminal **dentro desta pasta** e siga:

1. **Crie o projeto** em supabase.com → *New project*. Escolha a região mais perto dos seus visitantes.
   Anote o **ID do projeto** (aparece na URL: `https://supabase.com/dashboard/project/ESTE-ID`).

2. **Cadastre seus sites.** No arquivo `supabase/migrations/…_telemetria.sql`, troque
   `meu-site`, `Meu site` e `exemplo.com.br` pelo seu projeto e seus domínios.
   (Dá para mudar depois também, veja a seção 4.)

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

6. **Aponte o script e o painel para o seu servidor:** troque `SEU-PROJETO` pelo seu ID em
   `sdk/telemetria.js` (linha `var COLETA = …`) e em `painel/index.html` (linha `const API = …`).

7. **Teste** (opcional, recomendado):
   ```
   TEL_URL=https://SEU-ID.supabase.co TEL_CHAVE=SUA-CHAVE node teste.mjs
   ```
   (No PowerShell: `$env:TEL_URL="https://SEU-ID.supabase.co"; $env:TEL_CHAVE="SUA-CHAVE"; node teste.mjs`.)
   Tem que terminar com `ok — relatório confere`. O teste grava no projeto `teste`, não suja seus dados.

### 3B. Só pelo navegador (sem terminal)

1. Crie o projeto no supabase.com (passo 1 acima).
2. **SQL Editor** → cole todo o conteúdo de `supabase/migrations/…_telemetria.sql` (já com seus domínios) → *Run*.
3. **Edge Functions** → *Deploy a new function* → *Via editor*: crie `coletar` e cole o `index.ts` dela;
   faça o mesmo com `relatorio`. Em cada uma, nas configurações, **desligue "Verify JWT"**.
4. **Edge Functions → Secrets**: crie `RELATORIO_CHAVE` com uma senha longa e aleatória (32+ letras e números).
5. Faça o passo 6 da seção 3A.

---

## 4. Cadastrar um site

Cada site é um **projeto** com uma lista de **origens** (os endereços de onde ele pode enviar dados).
Envio vindo de um endereço fora da lista é recusado. Isso impede que outra pessoa encha seu banco de lixo.

No **SQL Editor** do Supabase:

```sql
-- novo site
insert into projetos (id, nome, origens)
values ('loja', 'Minha loja', array['https://minhaloja.com.br', 'https://www.minhaloja.com.br']);

-- mudar os domínios de um site que já existe
update projetos set origens = array['https://novodominio.com'] where id = 'loja';
```

- O `id` usa só letras minúsculas, números e hífen (é o que vai no `data-projeto`).
- Coloque **com e sem `www`** se o site abre dos dois jeitos.
- `'http://localhost:*'` aceita qualquer porta local, útil enquanto desenvolve.
- Lista vazia (`'{}'`) aceita qualquer origem. Use só para testes.
- A função guarda a lista em memória por 1 minuto: mudanças valem em até 60 s.

---

## 5. Instalar no site

1. Copie `sdk/telemetria.js` para a pasta do site.
2. No `<head>` de cada página, **antes dos outros scripts**:
   ```html
   <script src="telemetria.js" data-projeto="loja"></script>
   ```
3. Pronto: visitas, origem, aparelho, tempo, rolagem, cliques, erros e velocidade já são medidos.

### Recursos extras (opcionais)

**Partes da página.** Todo `<section id="...">` já é contado. Para outro elemento:
```html
<div data-secao="depoimentos">…</div>
```
O painel mostra quantas visitas chegaram a ver cada parte e quanto tempo ficaram nela.

**Nome fixo para um botão.** Os cliques são agrupados pelo texto do botão. Se o texto muda
(ex.: "Comprar (3)"), dê um nome fixo:
```html
<button data-tel="comprar">Comprar (3)</button>
```

**Esconder uma área.** Cliques dentro de um elemento com `data-telemetry-mask` não são registrados.

**Funil** (passos que a pessoa percorre, como escolher produto → carrinho → pagamento):
```js
window.Telemetria?.etapa('carrinho', 1);
window.Telemetria?.etapa('pagamento', 2);
window.Telemetria?.etapa('compra concluida', 3);
```
O painel mostra quantas visitas chegaram a cada passo e onde mais gente desiste.

**Acontecimento solto** (algo que você quer contar):
```js
window.Telemetria?.evento('cupom invalido');
```

Use sempre o `?.`. Se um bloqueador de anúncios impedir o script de carregar, o site continua funcionando normalmente.

**Saber de onde veio cada link.** Instagram, WhatsApp e outros apps quase nunca dizem de onde a pessoa veio,
e aparece "direto". Coloque uma etiqueta no link que você divulga:
```
https://minhaloja.com.br/?utm_source=instagram
https://minhaloja.com.br/?utm_source=whatsapp
```

**Não contar as suas próprias visitas.** Abra o site uma vez com `?telemetria=off` em cada aparelho seu.
Para voltar a contar: `?telemetria=on`.

---

## 6. Usar o painel

1. Abra `painel/index.html` no navegador (duplo clique já funciona).
   Para acessar de qualquer lugar, publique esse arquivo em qualquer hospedagem estática
   (GitHub Pages, Netlify, Cloudflare Pages…). Ele não contém segredo nenhum.
2. Cole a **chave do relatório** (do passo 4). Ela fica salva só naquele navegador.
3. Escolha o site e o período.

### O que cada número quer dizer

| No painel | Significado |
|---|---|
| **Visitas (sessões)** | Uma aba aberta no site. Fechou a aba e voltou depois = nova visita. |
| **Páginas abertas** | Total de páginas carregadas. |
| **Tempo por visita / por página** | Só conta tempo **ativo**: aba visível e pessoa mexendo nos últimos 30 s. |
| **Saíram na 1ª página** | Visitas que viram uma página só e foram embora. |
| **De onde vêm** | Site que mandou a visita, ou o `utm_source` do link. "direto" = sem informação. |
| **Rolou até** | Até onde, em média, a página foi rolada (100% = até o fim). |
| **Saídas** | Quantas visitas terminaram naquela página. |
| **LCP** | Tempo até o conteúdo principal aparecer. Bom: até 2,5 s. |
| **CLS** | Quanto a página "pula" enquanto carrega. Bom: até 0,1. |
| **Partes da página: alcance** | Em quantas aberturas a pessoa chegou a ver aquela parte. |
| **Funil** | Quantas visitas chegaram a cada passo. A maior queda mostra onde as pessoas desistem. |
| **Como chegaram ao funil** | Por qual página e de onde vieram as visitas que entraram no funil. |
| **Ninguém clicou** | Botões e links que apareceram na tela e não tiveram nenhum clique. |
| **Erros no site** | Erros de JavaScript e imagens/scripts que não carregaram, com quantas vezes aconteceram. |

### Ler os dados por programa (API)

```
curl -H "x-chave: SUA-CHAVE" "https://SEU-ID.supabase.co/functions/v1/relatorio?projeto=loja&dias=30"
```
Sem `projeto=`, devolve a lista de projetos. `dias` vai de 1 a 400. O JSON traz `resumo`, `por_dia`,
`origens`, `dispositivos`, `paginas`, `secoes`, `cliques`, `nunca_clicados`, `funil`, `entradas_funil`,
`eventos` e `erros`.

---

## 7. Privacidade (LGPD / GDPR)

O que o script **não** faz:
- não usa cookies (a "visita" é um número aleatório guardado só enquanto a aba está aberta);
- não lê nada digitado em formulários;
- não grava parâmetros do endereço (só o `utm_source`);
- não grava IP, nome, e-mail nem identificador de pessoa;
- ignora robôs e navegadores automatizados.

O que ele **grava**: página, título, site de origem, tipo de aparelho, sistema, navegador, largura da tela,
tempo, rolagem, texto dos botões clicados, erros e tempos de carregamento.

Mesmo assim, é boa prática citar na política de privacidade do site que você mede o uso de forma anônima.
Lembre que o Supabase, como qualquer servidor, registra o IP nos próprios logs técnicos por um tempo.
Esse dado não vai para as suas tabelas.

**Não instale** em áreas logadas ou páginas com dados de clientes (painéis, CRM, área do cliente).
O texto dos botões clicados é gravado e pode conter informação pessoal.

---

## 8. O que ele não consegue medir

- Visitantes com JavaScript desligado ou bloqueador agressivo (Brave, uBlock com listas de privacidade). Costuma ser uma parcela pequena.
- **Pessoas únicas.** Sem cookie, a mesma pessoa voltando outro dia conta como nova visita. É o preço da privacidade.
- Origem de quem vem por apps (Instagram, WhatsApp, TikTok): aparece "direto". Use `utm_source` (seção 5).
- O CLS é uma versão simplificada (soma sem janelas) e não mede INP. Serve para ver tendência, não para comparar com o PageSpeed.

---

## 9. Manutenção

**Limpar dados antigos** (rode no SQL Editor quando o banco crescer):
```sql
delete from eventos where criado < now() - interval '1 year';
```

**Trocar a chave do painel:** rode de novo o `secrets set RELATORIO_CHAVE=...` (ou mude em Edge Functions → Secrets).
O painel vai pedir a chave nova.

**Apagar um site e todos os dados dele:**
```sql
delete from projetos where id = 'loja';
```

**Mudar o fuso dos dias:** na migração, troque `'America/Sao_Paulo'` e rode o `create or replace function public.relatorio…` de novo.

**Ver erros do servidor:** Supabase → Edge Functions → escolha a função → *Logs*.

---

## 10. Problemas comuns

| Sintoma | Causa provável |
|---|---|
| Nada aparece no painel | Abra o site, aperte F12 → *Network* e procure `coletar`. Veja o código abaixo. Lembre que os dados chegam em até ~5 s ou quando a pessoa troca de aba. |
| `coletar` responde **403** | O domínio do site não está em `origens` (seção 4). Confira `https` e o `www`. |
| `coletar` responde **404** | O `data-projeto` não existe na tabela `projetos`. |
| `coletar` responde **401** | A função foi publicada sem `--no-verify-jwt` (ou com "Verify JWT" ligado). |
| Nenhum pedido `coletar` aparece | O script não carregou (caminho errado no `src`), falta `data-projeto`, você está com `?telemetria=off` ativo, ou um bloqueador barrou. |
| Painel diz "chave inválida" | A chave colada é diferente da `RELATORIO_CHAVE` (confira espaços no começo/fim), ou o segredo não foi criado. |
| Projeto parou de responder | Plano grátis pausado por inatividade: restaure no painel do Supabase. |

---

## 11. Segurança, em resumo

- As tabelas têm RLS ligado **sem nenhuma política**: ninguém lê nem escreve direto no banco.
  Só as duas funções, com a chave de serviço do próprio Supabase, acessam.
- `coletar` aceita apenas projetos e origens cadastrados, apenas os campos conhecidos de cada tipo,
  com tamanho limitado (64 KB por envio, 60 eventos, textos cortados).
- `relatorio` exige a chave e compara sem vazar tempo.
- O painel monta a tela sem `innerHTML`: texto vindo do site nunca vira código.
- Não há limite de envios por IP. Se aparecer spam, adicione um contador por minuto na função `coletar`.

---

## Licença

MIT: pode usar, copiar, modificar e distribuir à vontade, inclusive em projetos comerciais. Veja `LICENSE`.
