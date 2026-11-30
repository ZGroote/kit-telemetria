// Coloque no layout raiz app/layout.tsx e copie telemetria.js para public/.
// Uma tag <script> comum no <head> roda antes do JavaScript do Next, então a troca de rota já é contada
// desde a primeira página. (Não use next/script aqui: ele insere o script depois e os data-* podem não chegar.)
import type { ReactNode } from 'react';

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <head>
        <script
          src="/telemetria.js"
          data-projeto="meu-site"
          data-endpoint="https://SEU-ID.supabase.co/functions/v1/coletar"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
