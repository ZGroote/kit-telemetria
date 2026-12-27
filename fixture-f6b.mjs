// Banco em memória para o painel e o roteador. A plataforma de anúncios é fictícia.
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { importarAnuncios } from './supabase/functions/_shared/anuncios.ts';
import { tabelaCampanhas } from './supabase/functions/_shared/campanhas.ts';
import { datasPeriodoCampanhas } from './supabase/functions/_shared/regras.ts';

export async function fixtureF6b(projeto = 'meu-site') {
  const db = new PGlite();
  const hoje = datasPeriodoCampanhas(null, null, '1').ate;
  const dia = new Date(Date.parse(hoje + 'T00:00:00Z') - 86_400_000).toISOString().slice(0, 10);
  const nome = 'Anúncio fictício F6b', nomeCampanha = 'Campanha fictícia';
  const q = (sql, args = []) => db.query(sql, args);
  const rpc = async (funcao, args) => {
    try {
      const campos = Object.keys(args);
      const valores = Object.values(args).map((v) =>
        v != null && typeof v === 'object' && !(Array.isArray(v) && v.every(Number.isInteger)) ? JSON.stringify(v) : v);
      const { rows } = await q(`select public.${funcao}(${campos.map((k, i) => `${k} => $${i + 1}`).join(', ')}) dado`, valores);
      return { data: rows[0].dado, error: null };
    } catch (error) { return { data: null, error }; }
  };
  const banco = { rpc };
  const importar = async () => {
    const resultado = await importarAnuncios(banco, projeto, hoje,
      (k) => k === 'META_ANUNCIOS' ? `${projeto}:act_9:FICTICIO` : undefined,
      async () => Response.json({ data: [
        { campaign_id: '99', campaign_name: 'ficticio-campanha', date_start: dia, spend: '100.00', account_currency: 'BRL' },
        { campaign_id: '100', campaign_name: nome, date_start: dia, spend: '12.34', account_currency: 'BRL' },
        { campaign_id: '101', campaign_name: '', date_start: dia, spend: '1.00', account_currency: 'BRL' },
      ] }));
    if (resultado.meta?.erro) throw new Error(resultado.meta.erro);
  };
  try {
    const pasta = new URL('./supabase/migrations/', import.meta.url);
    await db.exec('create role anon; create role authenticated');
    for (const arquivo of readdirSync(pasta).filter((f) => f.endsWith('.sql')).sort()) {
      await db.exec(readFileSync(new URL(arquivo, pasta), 'utf8'));
    }
    await q('insert into projetos (id, nome) values ($1, $1) on conflict (id) do nothing', [projeto]);
    const { rows: [{ campanha }] } = await q(
      "select campanha_salvar($1, null, 'social', $2, 'ficticio-campanha', null, $3, null) campanha",
      [projeto, nomeCampanha, dia]);
    await importar();
    await q("update anuncio_gasto_pendente set nome = null where projeto = $1 and externo = '101'", [projeto]);
    const ler = async () => {
      const { m, semCandidata } = await tabelaCampanhas(banco, projeto, dia, dia);
      return { ...m, periodo: { desde: dia, ate: dia }, anuncios_sem_candidata: semCandidata,
        campanhas_para_anuncios: [{ id: campanha.id, nome: nomeCampanha }] };
    };
    return { db, q, rpc, importar, ler, projeto, dia, nome, nomeCampanha, campanha: campanha.id };
  } catch (e) {
    await db.close();
    throw e;
  }
}
