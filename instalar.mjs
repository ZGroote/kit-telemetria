import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { ORIGEM_VALIDA } from './supabase/functions/_shared/regras.ts';

const raiz = new URL('.', import.meta.url);
const migracoes = new URL('supabase/migrations/', raiz);
const cli = 'supabase@3.4.0';

async function entrada(args) {
  const perguntas = {
    projeto: 'ID do projeto Supabase',
    site: 'ID do site (ex.: meu-site)',
    nome: 'Nome do site',
    dominios: 'Origens separadas por vírgula (vazio aceita qualquer origem)'
  };
  const valores = {};
  let simular = false, testar = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--simular') { simular = true; continue; }
    if (args[i] === '--testar') { testar = true; continue; }
    const campo = args[i].slice(2);
    if (!args[i].startsWith('--') || !Object.hasOwn(perguntas, campo)) {
      throw new Error('Argumento desconhecido: ' + args[i]);
    }
    const valor = args[++i];
    if (valor == null || valor.startsWith('--')) throw new Error('Falta o valor de --' + campo);
    valores[campo] = valor.trim();
  }

  const faltam = Object.keys(perguntas).filter((campo) => !Object.hasOwn(valores, campo));
  if (faltam.length) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const linhas = rl[Symbol.asyncIterator]();
      for (const campo of faltam) {
        rl.setPrompt(perguntas[campo] + ': ');
        rl.prompt();
        const resposta = await linhas.next();
        if (resposta.done) throw new Error('Falta responder: ' + perguntas[campo]);
        valores[campo] = resposta.value.trim();
      }
    } finally {
      rl.close();
    }
  }
  return { ...valores, simular, testar };
}

function sqlTexto(valor) {
  const texto = valor.replaceAll("'", "''");
  return texto.includes('\\') ? "E'" + texto.replaceAll('\\', '\\\\') + "'" : "'" + texto + "'";
}

function nomeMigracao(site) {
  const versao = (data) => data.toISOString().slice(0, 19).replace(/\D/g, '');
  let agora = versao(new Date());
  const ultima = readdirSync(migracoes).map((nome) => /^(\d{14})_.*\.sql$/.exec(nome)?.[1]).filter(Boolean).sort().at(-1);
  // A migração do site precisa vir depois das que já estão no kit, mesmo com datas futuras.
  if (ultima && ultima >= agora) {
    const iso = ultima.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/, '$1-$2-$3T$4:$5:$6Z');
    agora = versao(new Date(Date.parse(iso) + 1000));
  }
  return agora + '_site_' + site + '.sql';
}

function rodar(passo, args, { listar = false, vincular = false } = {}) {
  return new Promise((resolve, reject) => {
    // No Windows, npx é um .cmd. Só passam ao shell argumentos fixos, REF validado e chave hexadecimal.
    const filho = spawn('npx', [cli, ...args], {
      cwd: raiz, shell: process.platform === 'win32',
      stdio: ['inherit', listar ? 'pipe' : 'inherit', vincular ? 'pipe' : 'inherit']
    });
    let saida = '', erros = '';
    filho.stdout?.setEncoding('utf8').on('data', (trecho) => { saida += trecho; });
    filho.stderr?.setEncoding('utf8').on('data', (trecho) => {
      erros += trecho;
      process.stderr.write(trecho);
    });
    filho.on('error', (e) => reject(new Error(passo + ' — ' + e.message)));
    filho.on('close', (codigo, sinal) => {
      if (codigo === 0) resolve(saida);
      else if (vincular && /access token not provided|not logged in|supply an access token/i.test(erros)) resolve(null);
      else reject(new Error(passo + ' — CLI terminou com ' + (sinal || 'código ' + codigo)));
    });
  });
}

async function instalar() {
  const { projeto, site, nome, dominios, simular, testar } = await entrada(process.argv.slice(2));
  if (!/^[a-z0-9][a-z0-9-]{1,62}$/i.test(projeto)) throw new Error('ID do projeto Supabase inválido.');
  if (!/^[a-z0-9-]{2,40}$/.test(site)) throw new Error('ID do site inválido. Use de 2 a 40 letras minúsculas, números ou hífens.');
  if (!nome || nome.includes('\0')) throw new Error('Nome do site inválido.');
  const origens = dominios === '' ? [] : dominios.split(',').map((origem) => origem.trim());
  const invalida = origens.find((origem) => !ORIGEM_VALIDA.test(origem));
  if (invalida !== undefined) throw new Error('Origem inválida: ' + (invalida || '(vazia)'));

  const sql = 'insert into public.projetos (id, nome, origens)\n'
    + 'values (' + [sqlTexto(site), sqlTexto(nome), 'array[' + origens.map(sqlTexto).join(', ') + ']::text[]'].join(', ') + ')\n'
    + 'on conflict (id) do update set nome = excluded.nome, origens = excluded.origens;\n';
  // Rodar de novo com os mesmos dados reaproveita o cadastro em vez de empilhar migrações iguais.
  const anterior = readdirSync(migracoes).filter((n) => new RegExp('^\\d{14}_site_' + site + '\\.sql$').test(n)).sort().at(-1);
  const igual = anterior !== undefined && readFileSync(new URL(anterior, migracoes), 'utf8').replace(/\r\n/g, '\n') === sql;
  const arquivo = igual ? anterior : nomeMigracao(site);
  const feito = [igual ? 'cadastro do site: sem mudança, reaproveitado (' + arquivo + ')'
    : 'cadastro do site: ' + (anterior ? 'atualizado' : 'novo') + ' (supabase/migrations/' + arquivo + ')'];
  const link = ['link', '--project-ref', projeto];
  const push = ['db', 'push'];
  const listar = ['secrets', 'list', '-o', 'json'];
  const segredo = (chave) => ['secrets', 'set', 'RELATORIO_CHAVE=' + chave];
  const deploy = (funcao) => ['functions', 'deploy', funcao, '--no-verify-jwt', '--use-api'];
  let chave = '';
  if (simular) {
    const mostrar = (args, nota = '') => console.log(['npx', cli, ...args].join(' ') + nota);
    console.log(igual ? 'Simulação: o cadastro do site não mudou; reaproveita supabase/migrations/' + arquivo + ' (nenhuma migração nova)'
      : 'Simulação da migração supabase/migrations/' + arquivo + '\n' + sql);
    mostrar(['init'], ' (se ainda não existir supabase/config.toml)');
    mostrar(link);
    mostrar(['login'], ' (se faltar login)');
    mostrar(link, ' (após o login)');
    mostrar(push);
    mostrar(listar);
    mostrar(segredo('********'), ' (se a chave ainda não existir)');
    mostrar(deploy('coletar'));
    mostrar(deploy('relatorio'));
  } else {
    if (!igual) {
      try {
        writeFileSync(new URL(arquivo, migracoes), sql, { flag: 'wx' });
      } catch (e) {
        throw new Error('gravar a migração ' + arquivo + ' — ' + e.message);
      }
    }
    if (!existsSync(new URL('supabase/config.toml', raiz))) await rodar('preparar a pasta do Supabase', ['init']);
    if (await rodar('vincular o projeto', link, { vincular: true }) === null) {
      await rodar('entrar no Supabase', ['login']);
      await rodar('vincular o projeto após login', link);
    }
    await rodar('aplicar as migrações', push);
    const saida = await rodar('listar os segredos', listar, { listar: true });
    let nomes;
    try {
      nomes = JSON.parse(saida).map((segredo) => segredo.name ?? segredo.Name);
      if (nomes.some((nome) => typeof nome !== 'string')) throw new Error();
    } catch {
      throw new Error('ler a lista de segredos — formato inesperado do CLI');
    }
    if (!nomes.includes('RELATORIO_CHAVE')) {
      const nova = randomBytes(24).toString('hex');
      await rodar('criar a chave do relatório', segredo(nova));
      chave = nova;
    }
    try {
      for (const funcao of ['coletar', 'relatorio']) await rodar('publicar ' + funcao, deploy(funcao));
    } finally {
      if (chave) console.log('Nova chave do relatório (guarde em local seguro): ' + chave);
    }
    feito.push('migrações: o db push aplicou só as que faltavam no banco',
      'chave do relatório: ' + (chave ? 'criada (acima)' : 'mantida a que já existia'),
      'funções coletar e relatorio: publicadas com a versão desta pasta');
    console.log('\nO que foi feito:\n' + feito.map((f) => '- ' + f).join('\n'));
  }

  const servidor = 'https://' + projeto + '.supabase.co';
  const chaveTeste = chave || 'SUA-CHAVE';
  console.log('\n' + (simular ? 'No fim da instalação de verdade, para copiar:' : 'Pronto. Para copiar:'));
  console.log('\n1. Tag para o site (copie também o sdk/telemetria.js para o site):\n<script src="telemetria.js" data-projeto="' + site
    + '" data-endpoint="' + servidor + '/functions/v1/coletar"></script>');
  console.log('\n2. Painel: abra ' + new URL('painel/index.html', raiz).href
    + '\n   Endereço do projeto para a entrada do painel: ' + servidor + '\n   Chave: a do relatório.');
  if (!testar) {
    console.log('\n3. Teste de ponta a ponta (opcional, cerca de 1 minuto; ou rode o instalador com --testar):'
      + '\n   TEL_URL=' + servidor + ' TEL_CHAVE=' + chaveTeste + ' node teste.mjs'
      + '\n   No PowerShell: $env:TEL_URL="' + servidor + '"; $env:TEL_CHAVE="' + chaveTeste + '"; node teste.mjs');
  } else if (simular) {
    console.log('\n3. Teste de ponta a ponta: node teste.mjs (com TEL_URL=' + servidor + ' e a chave do relatório)');
  } else if (!(chave || process.env.TEL_CHAVE)) {
    console.error('\n3. Para o teste, a chave existente não fica guardada aqui: rode de novo com TEL_CHAVE definido, ou'
      + '\n   TEL_URL=' + servidor + ' TEL_CHAVE=SUA-CHAVE node teste.mjs');
    process.exitCode = 1;
  } else {
    console.log('\n3. Teste de ponta a ponta (cerca de 1 minuto; grava só no projeto "teste"):');
    const codigo = await new Promise((resolve) => spawn(process.execPath, ['teste.mjs'], {
      cwd: raiz, stdio: 'inherit', env: { ...process.env, TEL_URL: servidor, TEL_CHAVE: chave || process.env.TEL_CHAVE }
    }).on('close', resolve).on('error', () => resolve(1)));
    if (codigo !== 0) {
      console.error('O teste falhou (veja acima). A instalação terminou; veja a seção 10 do README (Problemas comuns).');
      process.exitCode = 1;
    }
  }
}

try {
  await instalar();
} catch (e) {
  console.error('Instalação interrompida: ' + e.message + '\nVocê pode corrigir o problema e rodar de novo.');
  process.exitCode = 1;
}
