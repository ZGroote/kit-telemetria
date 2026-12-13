# Roadmap

O que o kit pretende fazer e o que ele **não** vai fazer, para quem decide se ele serve. Mantido por uma pessoa:
"planejado" quer dizer "quando houver uso que peça", sem data.

## Não vai fazer

Estes ficam de fora de propósito. Pedido para incluir será recusado, mesmo com *pull request* pronto.

- **Cookies, IP guardado ou impressão digital do aparelho para seguir alguém.** A pessoa só é reconhecida entre dias
  se aceitar (`Telemetria.consentir()`), e o IP nunca é gravado (AGENTS.md, regras 1 e 2).
- **Gravação de sessão** (vídeo do que a pessoa fez na tela) e **leitura do que é digitado** nos formulários.
- **Dado pessoal no banco**: nome, e-mail, telefone ou CPF, nem vindo do CRM. Negócios entram só com identificador opaco.
- **Seguir a pessoa entre sites diferentes**: cada projeto conta os seus visitantes, sem cruzar com outro.
- **Vender ou repassar dados a terceiros por conta própria.** Os dados ficam no seu Supabase ou na sua VPS; só saem
  para a Meta ou o Google se o dono do site ligar as conversões (veja Planejado).
- **Contas com login e permissões por pessoa.** O acesso é por chave: a do relatório (tudo), a de leitura
  (`LEITURA_CHAVE`, só consulta; de todos os projetos ou de um só, com `projeto:chave`) e a de resultados
  (`RESULTADO_CHAVE`, só o CRM grava).
- **Etapa de build ou dependência no navegador.** O script e o painel continuam arquivos únicos.

## Planejado

- **Levar os dados do Supabase para a VPS (e de volta)**, com passo a passo testado no CI. Hoje cada instalação
  começa vazia: o backup da VPS (README, seção 3D) restaura só na própria VPS.
- **Investimento puxado do Meta Ads e do Google Ads**, sem digitar: o kit só lê quanto cada campanha gastou por dia
  (com uma chave de leitura da conta de anúncios, guardada como segredo). Nada sai do kit para a Meta ou o Google.
- **Conversões para a Meta e o Google (opcional, desligado por padrão)**: quando a pessoa preenche os dados de uma
  compra ou de um contato e o site tem base legal para isso (aviso de privacidade e consentimento), o kit repassa o
  evento à Conversions API da Meta e às conversões otimizadas do Google, com e-mail e telefone em hash. Serve para os
  anúncios aprenderem com quem comprou e montar público parecido. O dado pessoal só passa: não fica no banco do kit.
- **Guia de instalação em vídeo** (e com prints no manual), do script no site ao primeiro link de campanha.
- **Segmentos salvos e comparação de períodos lado a lado** (um filtro com nome, que volta com um clique).
- **Comparar vários sites lado a lado** (visitas, contatos e custo por contato por projeto), para agências.
- **Teste com volume grande** (milhões de eventos) para medir o tempo do relatório e achar onde falta índice.

## Como pedir

Abra uma *issue* dizendo o que você precisa e por quê. Falha de segurança, não: veja o [SECURITY.md](SECURITY.md).
