import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, unlinkSync, writeFileSync } from 'node:fs';

const raiz = new URL('.', import.meta.url);
const migracoes = new URL('supabase/migrations/', raiz);
const antes = readdirSync(migracoes);
const rodar = (site, nome, dominios) => spawnSync(process.execPath, [
  'instalar.mjs', '--simular', '--projeto', 'SEU-ID', '--site', site, '--nome', nome, '--dominios', dominios
], { cwd: raiz, encoding: 'utf8', timeout: 10000 });

const resultado = rodar('meu-site', "Exemplo d'água", 'https://exemplo.com.br,http://localhost:*');
assert.equal(resultado.status, 0, resultado.stderr);
assert.match(resultado.stdout, /supabase\/migrations\/\d{14}_site_meu-site\.sql/);
assert.match(resultado.stdout, /insert into public\.projetos \(id, nome, origens\)/);
assert.ok(resultado.stdout.includes("values ('meu-site', 'Exemplo d''água', array['https://exemplo.com.br', 'http://localhost:*']::text[])"));
assert.match(resultado.stdout, /on conflict \(id\) do update set nome = excluded\.nome, origens = excluded\.origens;/);
assert.match(resultado.stdout, /data-projeto="meu-site" data-endpoint="https:\/\/SEU-ID\.supabase\.co\/functions\/v1\/coletar"/);
const comandos = resultado.stdout.split(/\r?\n/).filter((linha) => linha.startsWith('npx '));
assert.deepEqual(comandos, [
  'init (se ainda não existir supabase/config.toml)',
  'link --project-ref SEU-ID',
  'login (se faltar login)',
  'link --project-ref SEU-ID (após o login)',
  'db push',
  'secrets list -o json',
  'secrets set RELATORIO_CHAVE=******** (se a chave ainda não existir)',
  'functions deploy coletar --no-verify-jwt --use-api',
  'functions deploy relatorio --no-verify-jwt --use-api'
].map((comando) => 'npx supabase@3.4.0 ' + comando));

// saída pronta para copiar: tag, painel e comando do teste
assert.match(resultado.stdout, /Painel: abra file:\/\/\S+\/painel\/index\.html/);
assert.match(resultado.stdout, /Endereço do projeto para a entrada do painel: https:\/\/SEU-ID\.supabase\.co/);
assert.ok(resultado.stdout.includes('TEL_URL=https://SEU-ID.supabase.co TEL_CHAVE=SUA-CHAVE node teste.mjs'));
const comTeste = spawnSync(process.execPath, ['instalar.mjs', '--simular', '--testar', '--projeto', 'SEU-ID', '--site', 'meu-site',
  '--nome', 'Meu site', '--dominios', ''], { cwd: raiz, encoding: 'utf8', timeout: 10000 });
assert.equal(comTeste.status, 0, comTeste.stderr);
assert.match(comTeste.stdout, /Teste de ponta a ponta: node teste\.mjs \(com TEL_URL=https:\/\/SEU-ID\.supabase\.co/);

// rodar de novo com os mesmos dados reaproveita o cadastro; com dados novos, cria outra migração
const reuso = new URL('20000101000000_site_reuso-teste.sql', migracoes);
writeFileSync(reuso, "insert into public.projetos (id, nome, origens)\r\nvalues ('reuso-teste', 'Reuso', array['https://exemplo.com.br']::text[])\r\n"
  + 'on conflict (id) do update set nome = excluded.nome, origens = excluded.origens;\r\n');
try {
  const igual = rodar('reuso-teste', 'Reuso', 'https://exemplo.com.br');
  assert.equal(igual.status, 0, igual.stderr);
  assert.match(igual.stdout, /não mudou; reaproveita supabase\/migrations\/20000101000000_site_reuso-teste\.sql/);
  assert.ok(!igual.stdout.includes('insert into'), 'nenhuma migração nova');
  const mudou = rodar('reuso-teste', 'Reuso novo', 'https://exemplo.com.br');
  assert.match(mudou.stdout, /Simulação da migração supabase\/migrations\/\d{14}_site_reuso-teste\.sql/);
  assert.ok(!mudou.stdout.includes('20000101000000'), 'dados novos: migração nova, depois das do kit');
} finally {
  unlinkSync(reuso);
}

const semOrigens = rodar('meu-site', 'Meu site', '');
assert.equal(semOrigens.status, 0, semOrigens.stderr);
assert.match(semOrigens.stdout, /array\[\]::text\[\]/);
for (const [site, origens, erro] of [
  ['meu-site', 'https://exemplo.com.br/caminho', /Origem inválida/],
  ['Meu Site', 'https://exemplo.com.br', /ID do site inválido/]
]) {
  const invalido = rodar(site, 'Meu site', origens);
  assert.equal(invalido.status, 1);
  assert.match(invalido.stderr, erro);
  assert.equal(invalido.stdout, '');
}
assert.deepEqual(readdirSync(migracoes), antes);
console.log('ok — instalador em simulação');
