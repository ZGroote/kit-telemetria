# Exemplos de instalação

Copie o [SDK](../sdk/telemetria.js) para o local indicado em cada exemplo. Troque `meu-site` pelo `id` do site cadastrado (seção 4 do manual) e `SEU-ID` pelo identificador do projeto no Supabase. Veja a [seção 5 do manual](../README.md#5-instalar-no-site).

- [HTML estático](html/index.html) — seção medida e formulário com meta de contato simulada.
- [WordPress](wordpress/telemetria.php) — plugin de um arquivo PHP para WordPress 6.2 ou posterior. Copie o SDK para a mesma pasta e ative o plugin.
- [Next.js App Router](nextjs/app/layout.tsx) — tag `<script>` comum no `<head>` do layout raiz.
- [React com Vite](react-vite/index.html) — acrescente a tag ao HTML existente e mantenha o caminho do módulo do seu projeto.
- [Vue com Vite](vue/index.html) — acrescente a tag ao HTML existente e mantenha o caminho do módulo do seu projeto.
- [Página de transparência](transparencia/index.html) — seção para a página de privacidade, gerada da configuração real do projeto. Copie `sdk/transparencia.js` para a mesma pasta.
- [Monitor do sistema](monitorar/monitorar.yml) — tarefa do GitHub Actions que confere a coleta e o relatório a cada 6 horas e avisa por e-mail se algo parar. Veja "Monitorar o próprio sistema" na seção 6 do manual.
- [Banner de consentimento](consentimento/banner.html) — use se ativar **Reconhecer quem volta** nas configurações do projeto. Descreva o modo escolhido no aviso do seu site, mantenha a opção de revogar acessível e use uma única tag do SDK por página. O exemplo esconde o aviso depois da escolha; no seu site, lembre a escolha para não mostrar de novo.

Nas SPAs, mudanças no caminho via History API já são registradas. Rotas que mudam apenas o fragmento (`#`) não geram uma nova visualização.
