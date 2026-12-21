// No lugar do supabase-js, para rodar as mesmas funções (coletar, relatorio) num Postgres comum.
// Cobre só o que elas usam: rpc(função, args), from(tabela).select/insert/update (com .select() devolve as linhas), eq e maybeSingle.
// O deno.json desta pasta troca o import 'npm:@supabase/supabase-js' por este arquivo.
import postgres from 'npm:postgres@3.4.10';

const sql = postgres(Deno.env.get('DATABASE_URL') ?? '', {
  max: Number(Deno.env.get('PG_CONEXOES') ?? 10),
  onnotice: () => {},
  // date volta como texto AAAA-MM-DD, como no Supabase (PostgREST); o padrão viraria Date e meia-noite UTC
  types: { dia: { to: 1082, from: [1082], serialize: (x: unknown) => x instanceof Date ? x.toISOString().slice(0, 10) : x, parse: (x: string) => x } },
});
export const banco = sql;

// Nomes vêm do código das funções, nunca de quem chama; mesmo assim, só passa nome simples.
const nome = (n: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(n)) throw new Error('nome inválido: ' + n);
  return n;
};
// Os valores vão como estão: o driver pergunta ao banco o tipo de cada parâmetro (coluna ou argumento) e converte
// sozinho (objeto vira jsonb, texto ISO vira timestamptz…). Converter antes aqui codificaria o JSON duas vezes.
// deno-lint-ignore no-explicit-any
type Linha = Record<string, any>;
type Resposta<T> = { data: T; error: Error | null };
const tentar = async <T>(fazer: () => Promise<T>): Promise<Resposta<T>> => {
  try { return { data: await fazer(), error: null }; } catch (e) { return { data: null as T, error: e as Error }; }
};
// deno-lint-ignore no-explicit-any
type Params = any[];

export function createClient(..._ignorados: unknown[]) {
  return {
    // Como o PostgREST: função que devolve um valor só vira esse valor; função que devolve tabela vira lista de linhas.
    // deno-lint-ignore no-explicit-any
    rpc: (funcao: string, args: Record<string, unknown> = {}) => tentar<any>(async () => {
      const chaves = Object.keys(args).map(nome);
      const linhas = await sql.unsafe(`select * from public.${nome(funcao)}(${chaves.map((k, i) => `${k} => $${i + 1}`).join(', ')})`,
        chaves.map((k) => args[k]) as Params);
      const cols = linhas.columns.map((c) => c.name);
      return cols.length === 1 && cols[0] === funcao ? (linhas[0]?.[funcao] ?? null) : [...linhas];
    }),
    from: (tabela: string) => consulta(nome(tabela)),
  };
}

function consulta(tabela: string) {
  let acao: 'select' | 'insert' | 'update' = 'select', colunas = '*', um = false, devolver = false;
  let filtro: [string, unknown] | null = null, dados: Record<string, unknown> | Record<string, unknown>[] = {};
  const executar = async (): Promise<Linha[] | Linha | null> => {
    const p: unknown[] = [];
    const $ = (v: unknown) => { p.push(v); return '$' + p.length; };
    // lista vai como JSON e vira o tipo da coluna (text[] em projetos.origens, jsonb em projetos.funil), como o PostgREST
    const campo = (c: string, v: unknown) => Array.isArray(v)
      ? `(jsonb_populate_record(null::public.${tabela}, jsonb_build_object(${$(c)}::text, ${$(JSON.stringify(v))}::jsonb))).${c}` : $(v);
    const onde = () => filtro ? ` where ${nome(filtro[0])} = ${$(filtro[1])}` : '';
    let texto: string;
    const cols = colunas === '*' ? '*' : colunas.split(',').map((c) => nome(c.trim())).join(', ');
    if (acao === 'insert') {
      const linhas = Array.isArray(dados) ? dados : [dados];
      if (!linhas.length) return null;
      const cols = Object.keys(linhas[0]).map(nome);
      texto = `insert into public.${tabela} (${cols.join(', ')}) values ` +
        linhas.map((l) => '(' + cols.map((c) => campo(c, l[c] ?? null)).join(', ') + ')').join(', ');
    } else if (acao === 'update') {
      const d = dados as Record<string, unknown>;
      texto = `update public.${tabela} set ${Object.keys(d).map((c) => `${nome(c)} = ${campo(nome(c), d[c])}`).join(', ')}` + onde();
    } else {
      texto = `select ${cols} from public.${tabela}` + onde();
    }
    // .update(…).select(…) / .insert(…).select(…) devolvem as linhas gravadas, como no Supabase (returning)
    if (acao !== 'select' && devolver) texto += ` returning ${cols}`;
    const linhas = await sql.unsafe(texto, p as Params);
    if (acao !== 'select' && !devolver) return null;
    return um ? (linhas[0] ?? null) : [...linhas];
  };
  const q = {
    select(c = '*') { colunas = c; if (acao !== 'select') devolver = true; return q; },
    insert(d: Record<string, unknown> | Record<string, unknown>[]) { acao = 'insert'; dados = d; return q; },
    update(d: Record<string, unknown>) { acao = 'update'; dados = d; return q; },
    eq(c: string, v: unknown) { filtro = [c, v]; return q; },
    maybeSingle(): PromiseLike<Resposta<Linha | null>> {
      um = true;
      return { then: (ok, falha) => tentar(executar as () => Promise<Linha | null>).then(ok, falha) };
    },
    then<A = Resposta<Linha[]>, B = never>(ok?: ((r: Resposta<Linha[]>) => A | PromiseLike<A>) | null,
      falha?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
      return tentar(executar as () => Promise<Linha[]>).then(ok, falha);
    },
  };
  return q;
}
