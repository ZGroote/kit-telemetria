# Política de segurança

## Como reportar uma falha

**Não abra *issue*, *pull request* nem discussão pública** com detalhes da falha.

Reporte de forma privada pelo GitHub (**Security → Report a vulnerability** / *Private vulnerability reporting*):
https://github.com/ZGroote/kit-telemetria/security/advisories/new

Inclua os passos para reproduzir, os arquivos ou funções afetados e o impacto.
Não há canal por e-mail nem programa de recompensa (*bug bounty*).

## Versões suportadas e prazo de resposta

- **Versões que recebem correção:** apenas a mais recente, na branch `main`.
- **Prazo de resposta:** este projeto é mantido por uma pessoa, em tempo livre e sem garantia comercial (SLA). A meta honesta é confirmar o recebimento em até **14 dias** e publicar a correção conforme a gravidade e a disponibilidade.

## No escopo

Falhas neste repositório que quebrem as garantias de segurança e privacidade do `README.md` (seções 7 e 11) e do `AGENTS.md`:

- **`coletar` e `relatorio` (`supabase/functions/`):** contorno de `RELATORIO_CHAVE`; escalonamento de `RESULTADO_CHAVE` para ler relatórios/negócios, de `LEITURA_CHAVE` para gravar ou, com `projeto:chave`, para ler outro projeto, sobrescrever negócios versionados ou mudar configurações; exposição do webhook de alertas no `GET` público; SSRF no disparo de alertas (loopback ou metadados da nuvem); aceitação de campos fora do esquema.
- **`painel` (`painel/index.html`) e `sdk` (`sdk/telemetria.js`, `sdk/transparencia.js`):** XSS por dados coletados ou pela prévia de links curtos, injeção de fórmulas na exportação CSV ou abuso do `postMessage` do mapa de calor.
- **Aplicativo (`app/`):** o aplicativo só embrulha o painel; falha que dê a uma página ou dado coletado acesso a arquivos, comandos do sistema ou à chave guardada no computador.
- **Banco e `servidor/` (`supabase/migrations/`, `servidor/`):** leitura ou escrita direta por `anon`/`authenticated` (quebra de RLS ou de `revoke execute`), injeção de SQL, falsificação de IP por cabeçalhos na VPS (`X-Real-IP`) ou exposição de serviços internos na configuração padrão.
- **Vazamento de IP ou dado pessoal:** gravação, log ou retorno de IP; identificação entre dias sem consentimento (`consentir()`); retenção do sal diário vencido; leitura de valores digitados em formulários; envio de parâmetros da URL além de `utm_*` e do nome do identificador de clique; falha na máscara `texto()`.
- **Integração com anúncios (`supabase/functions/_shared/anuncios.ts`):** vazamento das credenciais `META_ANUNCIOS` e `GOOGLE_ADS_*` em resposta, log, banco, URL ou mensagem de erro mostrada no painel; uso da conta de um projeto para puxar ou lançar investimento em outro; lançamento fora das campanhas cadastradas, sobrescrita de investimento digitado à mão ou lançamento em outra moeda.
- **Contorno da configuração:** envio de eventos pelo SDK antes de uma configuração válida do projeto, recebida do servidor ou guardada na aba. O servidor também filtra eventos e campos desativados. Coleta, envio ou gravação de campos desligados (incluindo o modo de privacidade máxima) e contorno das origens permitidas entram no escopo.

## Fora do escopo

- **Instalações de terceiros:** projetos ou servidores operados por quem instalou o kit (chaves fracas ou vazadas, lista de origens vazia `'{}'`, falta de atualização, backups/firewall da VPS, proxy da Cloudflare ligado na frente da VPS ou uma mesma instância dividida entre clientes). Não teste instalações alheias.
- **Credenciais de anúncios com mais poder que o necessário:** token da Meta com permissão além de `ads_read`, ou refresh token do Google de uma conta com acesso de escrita, dado por quem instalou. O kit só lê o gasto; a permissão do token é escolha da instalação (o README pede só leitura).
- **Serviços externos em si:** falhas próprias do Supabase, Cloudflare, Postgres, Deno, Caddy ou Docker.
- **DoS por volume:** esgotamento de cota, rede, CPU ou disco por volume de requisições, ou poluição de dados por envios fora do navegador com `Origin` forjado dentro dos limites por minuto documentados.
- **Limitações já documentadas:** instalação do script em áreas logadas, dados pessoais enviados pelo próprio dono do site em `goal`/`evento`/`utm_*`, ou logs técnicos padrão da plataforma de hospedagem.
