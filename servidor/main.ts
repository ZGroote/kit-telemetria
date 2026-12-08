// Servidor enxuto: as MESMAS funções coletar e relatorio do Supabase (supabase/functions), num Deno só,
// com um Postgres comum. Para quem prefere uma VPS (Oracle Cloud, Hetzner, DigitalOcean…) ao plano do Supabase.
// Os endereços são os do Supabase (/functions/v1/coletar e /functions/v1/relatorio): script, painel e API não mudam.
//
//   DATABASE_URL     postgres://usuario:senha@host:5432/banco   (obrigatório)
//   RELATORIO_CHAVE  chave do painel e da API                    (obrigatório)
//   RESULTADO_CHAVE  chave só para o CRM avisar resultados        (opcional)
//   CONFIAR_PROXY=1  o IP vem do cabeçalho X-Real-IP escrito pelo Caddy; sem isso, vem da conexão
//   PORTA            padrão 8000
import { migrar } from './migrar.ts';

if (!Deno.env.get('DATABASE_URL') || !Deno.env.get('RELATORIO_CHAVE')) {
  console.error('Defina DATABASE_URL e RELATORIO_CHAVE (veja servidor/.env.exemplo).');
  Deno.exit(1);
}
await migrar();

// Cada função chama Deno.serve(handler) ao ser importada; aqui o handler é guardado em vez de abrir uma porta.
// ponytail: troca Deno.serve durante os dois imports para reaproveitar as funções sem mexer nelas.
const rotas = new Map<string, Deno.ServeHandler>();
const servir = Deno.serve;
const guardar = (nome: string) => {
  (Deno as unknown as { serve: unknown }).serve = (h: Deno.ServeHandler) => { rotas.set(nome, h); return {}; };
};
guardar('coletar');
await import('../supabase/functions/coletar/index.ts');
guardar('relatorio');
await import('../supabase/functions/relatorio/index.ts');
(Deno as unknown as { serve: unknown }).serve = servir;

const PROXY = Deno.env.get('CONFIAR_PROXY') === '1';
Deno.serve({ port: Number(Deno.env.get('PORTA') ?? 8000) }, (req, info) => {
  const caminho = new URL(req.url).pathname;
  const rota = /^\/functions\/v1\/(coletar|relatorio)\/?$/.exec(caminho)?.[1];
  if (!rota) return new Response(caminho === '/' ? 'ok' : 'não encontrado', { status: caminho === '/' ? 200 : 404 });
  // O IP entra no código do visitante do dia e no limite de envios: nunca pode vir de um cabeçalho que quem chama invente.
  // Atrás do Caddy, vale o X-Real-IP que ele escreve; sem proxy, o endereço da conexão.
  const cab = new Headers(req.headers);
  const ip = PROXY ? (cab.get('x-real-ip') ?? '') : (info.remoteAddr as Deno.NetAddr).hostname;
  cab.delete('cf-connecting-ip');
  cab.delete('x-forwarded-for');
  cab.set('x-real-ip', ip);
  return rotas.get(rota)!(new Request(req, { headers: cab }), info);
});
