// Vigia o próprio sistema de telemetria. Roda sozinho no GitHub Actions (monitorar.yml, ao lado) e falha
// (o GitHub manda e-mail) quando: a coleta ou o relatório não respondem (função quebrada, projeto pausado, chave
// trocada), nenhum site manda nada há mais de TEL_HORAS (coleta parada: alertas e importações param junto) ou um site
// que costuma ter visitas ficou em silêncio (script removido do site, bloqueio, coleta recusando).
// Variáveis: TEL_URL (https://SEU-ID.supabase.co), TEL_CHAVE (chave do relatório), opcionais TEL_WEBHOOK
// (Slack, Discord, Google Chat, n8n…) e TEL_HORAS (janela do silêncio, 24 por padrão).
import { pathToFileURL } from 'node:url';

// Silêncio estranho: zero visitas nas últimas `horas`, quando a semana anterior prometia pelo menos 5 nesse tempo
// (com média 5, zero por acaso acontece menos de 1 vez em 100). Site com pouca visita não alarma à toa.
// `agora` e `antes` são a lista do relatório desde (agora − horas) e desde (agora − horas − 7 dias).
export const silenciosos = (agora, antes, horas) => antes.filter((p) => {
  const recente = agora.find((a) => a.id === p.id)?.sessoes ?? 0;
  return p.id !== 'teste' && recente === 0 && (p.sessoes - recente) * horas / 168 >= 5;
});

// Silêncio total: nenhum evento em nenhum projeto há mais de `horas`, numa instalação que já recebeu algum. Pega o que
// o teste por site deixa passar (sites de pouca visita) e avisa que alertas e importações de gasto, que rodam dentro
// da coleta, pararam junto. Servidor anterior não manda `ultimo`: devolve null (sem opinião).
export const silencioTotal = (lista, horas, agora = Date.now()) => {
  const datas = lista.filter((p) => p.id !== 'teste' && p.ultimo !== undefined).map((p) => p.ultimo);
  if (!datas.length || datas.every((u) => u == null)) return null;
  const ultimo = Math.max(...datas.filter(Boolean).map((u) => Date.parse(u)));
  return agora - ultimo > horas * 36e5 ? new Date(ultimo) : null;
};
const quando = (u) => u ? new Date(u).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : 'nunca';

async function main() {
  const { TEL_URL, TEL_CHAVE, TEL_WEBHOOK } = process.env;
  const horas = Number(process.env.TEL_HORAS) || 24;
  if (!TEL_URL || !TEL_CHAVE) throw new Error('defina TEL_URL e TEL_CHAVE (Settings → Secrets and variables → Actions)');
  const base = `${TEL_URL.replace(/\/$/, '')}/functions/v1`;
  const lista = async (h) => {
    const r = await fetch(`${base}/relatorio?desde=${new Date(Date.now() - h * 36e5).toISOString()}`,
      { headers: { 'x-chave': TEL_CHAVE }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`o relatório respondeu ${r.status}${r.status === 401 ? ' (chave errada?)' : ''}`);
    return r.json();
  };
  const problemas = [];
  try {
    const [agora, antes] = await Promise.all([lista(horas), lista(horas + 168)]);
    const c = await fetch(`${base}/coletar?projeto=${encodeURIComponent(agora[0]?.id ?? 'teste')}`, { signal: AbortSignal.timeout(30_000) });
    if (!c.ok) problemas.push(`a coleta respondeu ${c.status}: as visitas não estão sendo gravadas`);
    const total = silencioTotal(agora, horas);
    if (total) problemas.push(`nenhum evento em nenhum site desde ${quando(total)}: a coleta parou. Alertas e importação de gasto rodam dentro dela e pararam junto.`);
    else for (const p of silenciosos(agora, antes, horas)) {
      const u = agora.find((a) => a.id === p.id)?.ultimo;
      problemas.push(`${p.nome}: nenhuma visita nas últimas ${horas} h (nos 7 dias antes foram ${p.sessoes}; último evento: ${quando(u)}). O script ainda está no site?`);
    }
  } catch (e) {
    problemas.push(`o servidor não respondeu (${e.message}). Projeto pausado ou fora do ar?`);
  }
  if (!problemas.length) return console.log('ok — telemetria funcionando');
  const text = ['Telemetria com problema:', ...problemas.map((p) => '• ' + p)].join('\n');
  for (const p of problemas) console.log(`::error::${p}`);
  if (TEL_WEBHOOK) {
    await fetch(TEL_WEBHOOK, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, content: text, problemas }), signal: AbortSignal.timeout(10_000) }).catch(() => {});
  }
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
