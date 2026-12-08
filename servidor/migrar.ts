// Aplica as migrações de supabase/migrations em ordem de nome, cada uma uma vez só (o mesmo que o "db push"),
// guardando quais já rodaram em public._migracoes. Roda toda vez que o servidor sobe: atualizar o kit é só subir de novo.
import { banco as sql } from './supabase-pg.ts';

export async function migrar(pasta = new URL('../supabase/migrations/', import.meta.url)) {
  // Papéis que o Supabase já traz e que as migrações citam ("revoke ... from anon, authenticated").
  await sql.unsafe(`
    do $$ begin
      if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    end $$;
    create table if not exists public._migracoes (nome text primary key, aplicada timestamptz not null default now());`);
  const feitas = new Set((await sql`select nome from public._migracoes`).map((r) => r.nome));
  const arquivos = [...Deno.readDirSync(pasta)].map((e) => e.name).filter((n) => /^\d{14}_[\w.-]+\.sql$/.test(n)).sort();
  for (const n of arquivos) {
    if (feitas.has(n)) continue;
    const texto = await Deno.readTextFile(new URL(n, pasta));
    await sql.begin(async (t) => {
      await t.unsafe(texto);
      await t`insert into public._migracoes (nome) values (${n})`;
    });
    console.log('migração aplicada:', n);
  }
}
