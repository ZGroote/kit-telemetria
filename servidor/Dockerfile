# As funções coletar e relatorio num Deno só (veja main.ts). Construído a partir da raiz do kit:
#   docker compose -f servidor/compose.yml up -d --build
FROM denoland/deno:2.9.6
WORKDIR /app
COPY supabase/ supabase/
COPY servidor/ servidor/
USER deno
RUN deno cache --config servidor/deno.json --frozen servidor/main.ts
EXPOSE 8000
CMD ["deno", "run", "--config", "servidor/deno.json", "--frozen", "--cached-only", "--allow-net", "--allow-env", "--allow-read=/app", "servidor/main.ts"]
