// Testes funcionais com dados fictícios, sem conexão com uma instalação real.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const b=await chromium.launch(),erros=[];
const arquivo=nome=>new URL(nome,import.meta.url);
async function pagina(largura=1440){
  const p=await b.newPage({viewport:{width:largura,height:918},locale:'pt-BR',timezoneId:'America/Sao_Paulo'});
  p.on('pageerror',e=>erros.push(e.message));p.setDefaultTimeout(4500);
  return p;
}
// ao encolher a tela, o gráfico se redesenha no quadro seguinte: espera por isso e falha se a sobra ficar
const semSobra=pg=>pg.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth).catch(()=>assert.fail(pg.viewportSize().width+' px com rolagem lateral'));
try{
  const p=await pagina();
  const bot=(nome,onde=p)=>onde.getByRole('button',nome==='Meus painéis'?{name:/: Meus painéis$/}:{name:nome,exact:true});
  const clicar=(nome,onde)=>bot(nome,onde).click();
  const dialogo=p.locator('.e-modal');
  const texto=t=>p.getByText(t,{exact:true}).click();
  const cards=p.locator('article.e-card');
  const card=i=>cards.nth(i);
  await p.goto(arquivo('painel/index.html?demo&idioma=pt#painel').href);
  await p.waitForSelector('.e-dinheiro b.e-valor');
  assert.equal(await cards.count(),9);
  assert.match(await p.locator('.e-dinheiro').innerText(),/18\.200/);
  const rel=await p.evaluate(()=>REL);
  await clicar('Alternar linha e barras');
  await p.waitForSelector('.e-plot svg rect');
  assert.ok(await p.locator('.e-plot svg rect').count()>=28);
  await clicar('Ampliar gráfico');await p.keyboard.press('Escape');
  await clicar('Personalizar painel');
  await card(0).locator('.e-pega').dragTo(card(1));
  assert.equal(await card(0).getAttribute('aria-label'),'Visitas com alguma meta');
  await clicar('Desfazer');
  assert.equal(await card(0).getAttribute('aria-label'),'Visitas');
  await clicar('Mover para depois',card(0));
  await card(0).locator('select').selectOption('6');
  assert.equal(await card(0).getAttribute('data-largura'),'6');
  await clicar('Duplicar cartão',card(0));assert.equal(await cards.count(),10);
  await clicar('Remover cartão',card(0));assert.equal(await cards.count(),9);
  await clicar('Editar Visitas com alguma meta');
  await dialogo.getByLabel('Título do cartão').fill('Visitas pelo WhatsApp');
  await dialogo.getByLabel('Indicador',{exact:true}).selectOption({label:'Clicou no WhatsApp'});
  assert.match(await dialogo.locator('.e-prev').innerText(),/Definição: Visitas com o acontecimento|Definição: Visitas que cumpriram a meta "Clicou no WhatsApp"/,'definição no editor (ED-03)');
  await dialogo.getByLabel('Valor opcional').fill('120');await clicar('Aplicar');
  assert.match(await card(0).innerText(),/150.*✓/s);
  assert.match(await card(0).locator('[title*=" — "]').first().getAttribute('title'),/^Clicou no WhatsApp — Visitas que cumpriram a meta/,'renomear mantém a definição original (ED-04)');

  await clicar('Adicionar cartão');await texto('Fórmula');
  await dialogo.getByLabel('Título do cartão').fill('Taxa de orçamento');
  await dialogo.getByLabel('Primeiro indicador').selectOption({label:'Pediu orçamento'});
  await clicar('Adicionar ao painel');
  assert.match(await cards.last().innerText(),/0,5\d%/);
  await clicar('Adicionar cartão');await texto('Funil');
  await dialogo.getByLabel('Seguir as etapas enviadas pelo site').uncheck();
  await clicar('Adicionar etapa');await clicar('Subir etapa',dialogo.locator('.e-etapa').last());
  await clicar('Adicionar ao painel');assert.equal(await cards.last().locator('.e-barra').count(),3);
  await clicar('Aparência');await dialogo.getByLabel('Nome do painel').fill('Meu controle');
  await texto('Verde');await dialogo.getByLabel('Logotipo').setInputFiles(fileURLToPath(arquivo('painel/icone-192.png')));
  await dialogo.getByText('Imagem pronta').waitFor();await clicar('Aplicar');
  await clicar('Salvar painel');await p.reload();
  await p.waitForSelector('.e-marca img');assert.equal(await cards.count(),11);
  assert.equal(await p.locator('.e-titulo').textContent(),'Meu controle');
  assert.match(await card(0).textContent(),/WhatsApp/);
  await clicar('Exportar layout');
  assert.match(await dialogo.innerText(),/ficam só neste navegador.*Guarde este JSON/s,'avisa que o layout é local (ED-05)');
  const baixar=p.waitForEvent('download');await clicar('Baixar JSON');

  const raw=readFileSync(await (await baixar).path(),'utf8');
  assert.doesNotMatch(raw,/tel-chave|tel-servidor|base64|18\.200,00|18200/);
  const json=JSON.parse(raw);assert.equal(json.nome,'Meu controle');assert.equal(json.cartoes.length,11);
  await clicar('Meus painéis');await clicar('Importar');
  const arquivoJson=obj=>dialogo.locator('input[type=file]').setInputFiles({name:'layout.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(obj))});
  await arquivoJson({...json,cartoes:[{tipo:'script',largura:4}]});
  await dialogo.locator('.e-erro').waitFor({state:'visible'});assert.ok(await bot('Criar cópia').isDisabled());
  await arquivoJson({...json,capa:'https://example.invalid/externa.png'});await dialogo.getByText('Imagem inválida.').waitFor();
  await arquivoJson({...json,cartoes:[{tipo:'calculo',largura:6,metrica:'investimento',b:'ganhos',op:'/'}]});
  await dialogo.getByText(/Combinação indisponível/).waitFor();
  await arquivoJson({...json,cartoes:[{tipo:'texto',titulo:'Teste',texto:'<img src=x onerror=window.invalido=1>',largura:12},...json.cartoes]});
  await clicar('Criar cópia');await clicar('Salvar painel');
  assert.equal(await cards.count(),12);assert.equal(await p.locator('article img').count(),0);
  assert.ok((await card(0).innerText()).includes('<img'));
  await clicar('Meus painéis');await clicar('Excluir Meu controle (2)');await clicar('Excluir');
  assert.equal(await cards.count(),11);
  await clicar('Meus painéis');await clicar('Novo painel');await texto('Em branco');
  await clicar('Salvar painel');assert.equal(await cards.count(),0);
  await clicar('Personalizar painel');await clicar('Restaurar modelo inicial');await clicar('Restaurar');
  await clicar('Salvar painel');assert.equal(await cards.count(),9);
  await p.keyboard.press('Control+k');await p.locator('[aria-label="Procure uma tela ou ação"]').fill('receita');await p.keyboard.press('Enter');
  await p.waitForSelector('.camp-resumo');await p.locator('#abas a[href="#painel"]').click();await p.waitForSelector('.e-serie');
  await clicar('Alternar tema claro e escuro');await clicar('Recolher capa');
  await p.reload();await p.waitForSelector('.e-escuro .e-dobrada');
  for(const modelo of ['loja','servicos','imobiliaria']){
    const obj=JSON.parse(readFileSync(arquivo('modelos/'+modelo+'.json'),'utf8'));
    await clicar('Meus painéis');await clicar('Importar');await arquivoJson(obj);
    await clicar('Criar cópia');await clicar('Salvar painel');
    assert.equal(await cards.count(),obj.cartoes.length);
    if(modelo==='imobiliaria')assert.equal(await card(1).locator('b.e-valor').textContent(),'—');
  }
  await p.close();
  console.log('ok — editor, gráficos, fórmula, etapas, tema, edição por arraste e teclado, persistência, JSON e conteúdo inválido');
  for(const width of [320,390,768,1024,1366]){
    const pg=await pagina(width);
    await pg.goto(arquivo('painel/index.html?demo&idioma=pt#painel').href);await pg.waitForSelector('.e-plot svg');
    const checar=async()=>{
      const fora=await pg.evaluate(()=>[...document.querySelectorAll('#abas,article,.e-editor,.e-modal[open],.e-acoes,.e-hero')].filter(el=>el.scrollWidth>el.clientWidth+2||el.getBoundingClientRect().right>innerWidth+1).map(el=>[el.id||el.className,el.clientWidth,el.scrollWidth]));
      assert.deepEqual(fora,[],String(width)+'px '+JSON.stringify(fora));
    };
    await checar();
    if(width===390)assert.ok((await pg.locator('.e-aviso').first().boundingBox()).y<800);
    await bot('Personalizar painel',pg).click();await checar();
    await bot('Adicionar cartão',pg).click();await checar();
    await pg.keyboard.press('Escape');await bot('Aparência',pg).click();await checar();
    await pg.close();
  }
  // ED-06: inglês (rótulos mais longos) em tela estreita, editando e na impressão
  for(const width of [320,390]){
    const pg=await pagina(width);
    await pg.goto(arquivo('painel/index.html?demo&idioma=en#painel').href);await pg.waitForSelector('.e-plot svg');
    const fora=()=>pg.evaluate(()=>[...document.querySelectorAll('#abas,article,.e-editor,.e-modal[open],.e-acoes,.e-hero,.e-card')].filter(el=>el.getBoundingClientRect().right>innerWidth+1).map(el=>el.id||el.className));
    assert.deepEqual(await fora(),[],`en ${width}px`);
    await bot('Customize dashboard',pg).click();assert.deepEqual(await fora(),[],`en ${width}px editando`);
    await pg.keyboard.press('Escape');
    await pg.emulateMedia({media:'print'});assert.deepEqual(await fora(),[],`en ${width}px impressão`);
    await pg.close();
  }
  console.log('ok — larguras 320, 390, 768, 1024 e 1366 (e inglês a 320 e 390, editando e impresso)');

  const real=await pagina();
  const pedidos=[];
  await real.route('https://teste.supabase.co/**',async route=>{
    const req=route.request(),q=new URL(req.url()).searchParams;
    pedidos.push(Object.fromEntries(q));
    const dados=!q.has('projeto')?[{id:'cliente',nome:'Projeto A',sessoes:13},{id:'outro',nome:'Projeto B',sessoes:14}]:q.has('campanhas')?rel.campanhas_roi:{...rel,config:{metas:false},resumo:{...rel.resumo,sessoes:13}};
    await route.fulfill({headers:{'access-control-allow-origin':'*'},json:dados});
  });
  await real.goto(arquivo('painel/index.html?idioma=pt#painel').href);await real.locator('#servidor').fill('teste');await real.locator('#chave').fill('exemplo');await real.locator('#entrar button').click();
  await real.waitForSelector('.e-plot');
  assert.equal(await real.locator('article b.e-valor').first().innerText(),'13');
  assert.equal(await real.locator('article b.e-valor').nth(1).innerText(),'—');
  await bot('Filtros',real).click();await real.locator('.e-modal select').first().selectOption('7');
  await real.locator('.e-modal select').nth(2).selectOption('google');await bot('Aplicar',real).click();
  await real.waitForSelector('.e-plot');
  assert.ok(pedidos.some(x=>x.dias==='7'&&x.fonte==='google'&&x.projeto==='cliente'));
  assert.ok(pedidos.some(x=>x.campanhas==='1'&&!x.fonte&&x.visao==='safra'&&x.toque==='ultimo'));
  await bot('Personalizar painel',real).click();await bot('Remover cartão',real.locator('article').first()).click();await bot('Salvar painel',real).click();
  await real.locator('.e-conta').click();await real.getByText(/Projeto B/).filter({visible:true}).click();
  await real.waitForSelector('.e-plot');assert.equal(await real.locator('article').count(),9);
  assert.equal(await real.locator('.e-recorte').count(),0);
  assert.deepEqual(erros,[]);
  console.log('ok — conexão com API simulada, coleta desligada, filtros, escopo das campanhas e isolamento entre projetos');
  // ED-08: recorte por cartão: segue o topo no que não escolheu, uma consulta por recorte, escrito no cartão, nunca em campanhas
  {
    const r=await pagina(),vistos=[];let falhar=false;
    await r.route('https://teste.supabase.co/**',async route=>{
      const q=Object.fromEntries(new URL(route.request().url()).searchParams);
      if(q.projeto&&!q.campanhas)vistos.push(q);
      if(falhar&&q.fonte==='instagram')return route.fulfill({status:500,headers:{'access-control-allow-origin':'*'},json:{erro:'banco fora'}});
      const n=q.fonte==='instagram'?(q.dias==='7'?71:300):q.dias==='7'?700:3000;
      const dados=!q.projeto?[{id:'cliente',nome:'Projeto A',sessoes:13}]:q.campanhas?rel.campanhas_roi:{...rel,resumo:{...rel.resumo,sessoes:n},goals:[{nome:'Clicou no WhatsApp',sessoes:n/10,vezes:n/10}]};
      await route.fulfill({headers:{'access-control-allow-origin':'*'},json:dados});
    });
    await r.goto(arquivo('painel/index.html?idioma=pt#painel').href);await r.locator('#servidor').fill('teste');await r.locator('#chave').fill('exemplo');await r.locator('#entrar button').click();
    await r.waitForSelector('.e-plot');
    const dlg=r.locator('.e-modal'),cartoes=r.locator('article.e-card'),valorDe=i=>cartoes.nth(i).locator('b.e-valor').innerText(),selo=i=>cartoes.nth(i).locator('.e-proprio').innerText();
    vistos.length=0;
    await bot('Personalizar painel',r).click();await bot('Editar Visitas',r).click();
    assert.ok(!(await dlg.getByLabel('Período do cartão').isVisible()),'sem marcar, nada muda');
    await dlg.getByLabel('Usar período ou filtros próprios neste cartão').check();
    await dlg.getByLabel('Indicador',{exact:true}).selectOption({label:'Clicou no WhatsApp'});
    await dlg.getByLabel('Período do cartão').selectOption({label:'últimos 7 dias'});await dlg.getByLabel('Fonte',{exact:true}).selectOption('v:instagram');
    assert.match(await dlg.locator('.e-prev').innerText(),/Neste recorte: instagram · últimos 7 dias/,'a prévia não mostra o número do recorte errado');
    await bot('Aplicar',r).click();await r.waitForFunction(()=>document.querySelector('article b.e-valor')?.innerText==='7');
    assert.equal(await selo(0),'instagram · últimos 7 dias');assert.equal(await valorDe(2)!=='',true);
    // fórmula e cópia no mesmo recorte: a mesma consulta
    await bot('Duplicar cartão',cartoes.nth(0)).click();
    await bot('Adicionar cartão',r).click();await r.getByText('Fórmula',{exact:true}).click();
    await dlg.getByLabel('Primeiro indicador').selectOption({label:'Clicou no WhatsApp'});await dlg.getByLabel('Usar período ou filtros próprios neste cartão').check();
    await dlg.getByLabel('Período do cartão').selectOption({label:'últimos 7 dias'});await dlg.getByLabel('Fonte',{exact:true}).selectOption('v:instagram');
    await bot('Adicionar ao painel',r).click();
    assert.match(await cartoes.last().innerText(),/10%|10,0/,'os dois indicadores do mesmo recorte: 7,1 de 71');
    assert.equal(vistos.length,1,'três cartões iguais, uma consulta');
    assert.deepEqual([vistos[0].dias,vistos[0].fonte,vistos[0].mapa],['7','instagram','0']);
    // campanhas não aceitam: a opção some e o recorte não é salvo
    await bot('Editar Clicou no WhatsApp',cartoes.nth(1)).click();await dlg.getByLabel('Indicador',{exact:true}).selectOption('receita');
    assert.ok(!(await dlg.getByLabel('Usar período ou filtros próprios neste cartão').isVisible()));
    assert.match(await dlg.innerText(),/Cartões de campanhas usam o período do painel/);
    await bot('Aplicar',r).click();assert.equal(await cartoes.nth(1).locator('.e-proprio').count(),0);
    await bot('Salvar painel',r).click();
    const salvo=()=>r.evaluate(()=>JSON.parse(Object.entries(localStorage).find(([k])=>k.startsWith('tel-layout-v1:'))[1]).paineis[0]);
    assert.equal((await salvo()).versao,2);assert.deepEqual((await salvo()).cartoes[0].recorte,{dias:7,fonte:'instagram'});
    // o topo muda: o que o cartão não escolheu acompanha; igual ao topo não consulta de novo
    await bot('Filtros',r).click();await dlg.locator('select').nth(3).selectOption('celular');await bot('Aplicar',r).click();
    await r.waitForFunction(()=>document.querySelector('.e-proprio')?.innerText==='instagram · celular · últimos 7 dias');
    await r.waitForFunction(()=>document.querySelector('article b.e-valor')?.innerText==='7');
    assert.ok(vistos.some(x=>x.fonte==='instagram'&&x.disp==='celular'&&x.dias==='7'));
    // erro só no cartão, com o motivo; o resto do painel continua
    falhar=true;await bot('Atualizar',r.locator('.e-dados')).click();
    await r.getByText('Não consegui consultar este recorte: banco fora').first().waitFor();
    await r.setViewportSize({width:320,height:700});
    await semSobra(r);
    // JSON: recorte em campanha, período desconhecido, série de 1 dia e mais de 6 recortes são recusados
    await r.setViewportSize({width:1440,height:900});
    const base=await salvo(),card=x=>({tipo:'valor',metrica:'visitas',largura:3,...x});
    for(const [cartoesRuins,msg] of [[[card({metrica:'receita',recorte:{dias:7}})],/campanhas e notas não aceitam/],[[card({recorte:{dias:8}})],/Opção desconhecida/],[[card({recorte:[7]})],/Recorte inválido/],
      [[{tipo:'serie',metrica:'visitas',grafico:'linha',largura:8,recorte:{dias:1}}],/mais de um dia/],[Array.from({length:7},(_,i)=>card({recorte:{caminho:'/p'+i}})),/até 6 recortes/]]){
      await bot('Meus painéis',r).click();await bot('Importar',r).click();
      await dlg.locator('input[type=file]').setInputFiles({name:'x.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...base,cartoes:cartoesRuins}))});
      await dlg.locator('.e-erro').filter({hasText:msg}).waitFor();await r.keyboard.press('Escape');
    }
    await bot('Meus painéis',r).click();await bot('Importar',r).click();
    await dlg.locator('input[type=file]').setInputFiles({name:'x.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(base))});
    await dlg.getByText(/Com período ou filtros próprios: Clicou no WhatsApp \(instagram/).waitFor();
    assert.deepEqual(erros,[]);await r.close();
    // na demonstração (dados fixos) o recorte não finge um número
    const demo=await pagina();await demo.goto(arquivo('painel/index.html?demo&idioma=pt#painel').href);await demo.waitForSelector('.e-plot');
    await bot('Meus painéis',demo).click();await bot('Importar',demo).click();
    await demo.locator('.e-modal input[type=file]').setInputFiles({name:'x.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...base,nome:'Recorte'}))});await bot('Criar cópia',demo).click();
    const c0=demo.locator('article.e-card').first();assert.match(await c0.innerText(),/dados fixos/);assert.equal(await c0.locator('b.e-valor').count(),0);await demo.close();
    console.log('ok — recorte por cartão: segue o topo, consulta dividida, escrito no cartão, fora das campanhas e validado no JSON');
  }
  // ED-09: formas de ver cada lista, só as que os dados sustentam; valores e CSV; funil em sequência
  {
    const r=await pagina(),dlg=r.locator('.e-modal'),ult=r.locator('article.e-card').last();
    await r.goto(arquivo('painel/index.html?demo&idioma=pt#painel').href);await r.waitForSelector('.e-plot');
    const opcoesDe=async nome=>dlg.getByLabel(nome,{exact:true}).locator('option').allInnerTexts();
    const novo=async(visual,dados)=>{
      await bot('Adicionar cartão',r).click();await r.getByText('Ranking',{exact:true}).click();
      if(dados)await dlg.getByLabel('Dados',{exact:true}).selectOption(dados);
      await dlg.getByLabel('Visualização',{exact:true}).selectOption(visual);
    };
    await bot('Personalizar painel',r).click();
    await novo('dispersao');
    assert.deepEqual(await opcoesDe('Visualização'),['Barras','Composição','Volume e conversão','Tabela']);assert.deepEqual(await opcoesDe('Exibir'),['5 linhas','10 linhas']);
    await dlg.getByLabel('Dados',{exact:true}).selectOption('goals');
    assert.deepEqual(await opcoesDe('Visualização'),['Barras','Tabela'],'meta não vira composição nem dispersão');
    assert.equal(await dlg.getByLabel('Visualização',{exact:true}).inputValue(),'barras','a forma que não serve volta para barras');
    await dlg.getByLabel('Dados',{exact:true}).selectOption('paginas');assert.deepEqual(await opcoesDe('Visualização'),['Barras','Composição','Tabela']);
    await dlg.getByLabel('Dados',{exact:true}).selectOption('fontes');await dlg.getByLabel('Visualização',{exact:true}).selectOption('dispersao');await dlg.getByLabel('Exibir',{exact:true}).selectOption('10');
    await bot('Adicionar ao painel',r).click();
    assert.equal(await ult.locator('.e-plano .e-ponto').count(),7);assert.match(await ult.innerText(),/google[^]*3\.100 · 2,39%[^]*média do site/);
    const pos=await ult.locator('.e-plano .e-ponto').evaluateAll(l=>l.map(x=>[parseFloat(x.style.left),parseFloat(x.style.bottom)]));
    assert.ok(Math.abs(pos[0][0]-77.5)<.01,'3.100 num eixo de 0 a 4.000');assert.ok(pos.every(([x,y])=>x>0&&x<=100&&y>=0&&y<=100));
    assert.ok((await ult.locator('.e-eixo-x').evaluateAll(l=>l.map(x=>x.offsetHeight))).every(a=>a<24),'número do eixo numa linha só');
    // composição: o resto entra em "Outras" e as partes somam 100%
    await novo('composicao');await dlg.getByLabel('Exibir',{exact:true}).selectOption('3');await bot('Adicionar ao painel',r).click();
    const partes=await ult.locator('.e-leg .e-linha strong').allInnerTexts();
    assert.equal(partes.length,4);assert.match(await ult.innerText(),/Outras \(4\)/);
    assert.ok(Math.abs(partes.reduce((t,x)=>t+parseFloat(x.replace(',','.')),0)-100)<.3,partes.join());
    // tabela: colunas, ordem e linhas escolhidas; clicar no cabeçalho reordena
    await novo('tabela','paginas');await dlg.getByLabel('LCP p75').check();await dlg.getByLabel('Saída',{exact:true}).uncheck();
    await dlg.getByLabel('Ordenar por').selectOption({label:'LCP p75'});await bot('Adicionar ao painel',r).click();
    const topo=()=>ult.locator('thead th').allInnerTexts(),col=()=>ult.locator('tbody tr td:first-child').allInnerTexts();
    assert.deepEqual((await topo()).map(x=>x.trim()),['Página','Aberturas','Visitas','Tempo médio','LCP p75']);
    assert.deepEqual([(await col())[0],(await col()).at(-1)],['/produtos/camiseta-basica','/contato'],'maior LCP primeiro e sem medição no fim');
    await ult.getByRole('button',{name:'Aberturas'}).click();assert.equal((await col())[0],'/');
    // todos os valores, com CSV
    await bot('Ver valores',ult).click();assert.equal(await dlg.locator('thead th').count(),10);
    const [arq]=await Promise.all([r.waitForEvent('download'),bot('Exportar CSV',dlg).click()]);
    const csv=readFileSync(await arq.path(),'utf8');assert.match(csv,/DADOS FICTÍCIOS/);assert.match(csv,/camiseta-basica/);
    await r.keyboard.press('Escape');
    await bot('Ver valores',r.locator('.e-serie').first()).click();assert.ok(await dlg.locator('tbody tr').count()>=28);await r.keyboard.press('Escape');
    // funil em sequência: 1.180 dos 3.900 que viram um produto
    await bot('Adicionar cartão',r).click();await r.getByText('Funil',{exact:true}).click();await dlg.getByLabel('Como contar').selectOption('sequencia');
    assert.ok(!(await dlg.getByLabel('Seguir as etapas enviadas pelo site').isVisible()));await bot('Adicionar ao painel',r).click();
    assert.match(await ult.innerText(),/Funil em sequência[^]*Progressão · 104 de [\d.]+ visitas do resumo chegaram ao fim em ordem[^]*30,26%[^]*1\.180 de 3\.900 visitas[^]*104 de 590 visitas/);
    // destaque violeta não repete a cor de duas fatias (defeito anterior)
    const rosca=r.locator('.e-donut').first();assert.equal(new Set(await rosca.locator('.e-bolinha').evaluateAll(l=>l.map(x=>getComputedStyle(x).backgroundColor))).size,3);
    await bot('Salvar painel',r).click();
    const base=await r.evaluate(()=>JSON.parse(Object.entries(localStorage).find(([k])=>k.startsWith('tel-layout-v1:'))[1]).paineis[0]);
    assert.equal(base.versao,3);assert.deepEqual(base.cartoes.at(-2),{tipo:'lista',titulo:'',largura:6,cor:'auto',lista:'paginas',limite:5,visual:'tabela',colunas:['visualizacoes','sessoes','tempo_medio_s','lcp_p75_ms'],ordem:'lcp_p75_ms'});
    for(const w of [320,390,768]){await r.setViewportSize({width:w,height:800});await semSobra(r);}
    await r.setViewportSize({width:1440,height:900});
    const L=x=>({tipo:'lista',lista:'goals',largura:6,...x});
    for(const [c,msg] of [[L({visual:'composicao'}),/não aceitam essa visualização/],[L({visual:'tabela',colunas:['receita']}),/Opção desconhecida/],[L({visual:'tabela',colunas:[]}),/pelo menos uma coluna/],[L({limite:50}),/Opção desconhecida/],[{tipo:'alcance',largura:6,sequencia:true,etapas:['visitas','conversoes']},/ordem deles/]]){
      await bot('Meus painéis',r).click();await bot('Importar',r).click();
      await dlg.locator('input[type=file]').setInputFiles({name:'x.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...base,cartoes:[c]}))});
      await dlg.locator('.e-erro').filter({hasText:msg}).waitFor();await r.keyboard.press('Escape');
    }
    // Metas desligadas e servidor com pares isolados, sem a progressão por prefixo.
    await r.evaluate(()=>{REL.config={...REL.config,metas:false};delete REL.funil_base;carregar();});
    await r.getByText('A conversão precisa de visitas e de metas ligadas.').waitFor();
    await r.evaluate(()=>{REL.config={...REL.config,metas:true};carregar();});await r.getByText(/Este servidor ainda não mede a sequência/).waitFor();
    assert.deepEqual(erros,[]);await r.close();
    console.log('ok — formas do ranking só onde os dados sustentam, tabela com colunas e ordem, valores em CSV e funil em sequência');
  }
  // ED-10: fórmula em passos, unidades conferidas, divisor zero e dado ausente com motivo, objetivo que não é alerta
  {
    const r=await pagina(),dlg=r.locator('.e-modal'),ult=r.locator('article.e-card').last(),prev=dlg.locator('.e-prev'),L=(n)=>dlg.getByLabel(n,{exact:true});
    await r.goto(arquivo('painel/index.html?demo&idioma=pt#painel').href);await r.waitForSelector('.e-plot');
    await bot('Personalizar painel',r).click();await bot('Adicionar cartão',r).click();await r.getByText('Fórmula',{exact:true}).click();
    // (150 WhatsApp + 49 orçamento) ÷ visitas × 100
    await L('Primeiro indicador').selectOption('meta:Clicou no WhatsApp');await L('Operação').selectOption('+');await L('Segundo indicador').selectOption('meta:Pediu orçamento');
    await bot('Adicionar passo',dlg).click();await L('Operação 2').selectOption('%');await L('Indicador 3').selectOption('visitas');
    const visitas=await r.evaluate(()=>REL.resumo.sessoes),esperado=(100*199/visitas).toLocaleString('pt-BR',{maximumFractionDigits:2})+'%';
    assert.match(await prev.innerText(),/\(Clicou no WhatsApp \+ Pediu orçamento\) % Visitas/);assert.ok((await prev.innerText()).includes(esperado),esperado);
    assert.match(await dlg.innerText(),/ninguém é avisado[^]*Alertas em Configurações/,'objetivo não se passa por alerta');
    await L('Valor opcional').fill('1');await bot('Adicionar ao painel',r).click();
    assert.ok((await ult.innerText()).includes(esperado));assert.match(await ult.innerText(),/✓ Objetivo: mínimo 1%/);
    // número fixo: divide; somado é recusado com o motivo, e zero ou vazio também
    await bot('Duplicar cartão',ult).click();await ult.locator('button[title^="Editar"]').click();
    await bot('Remover passo',dlg.locator('.e-passo').last()).click();
    await L('Segundo indicador').selectOption('#');assert.equal(await L('Operação').inputValue(),'*','número fixo entra multiplicando');
    await L('Operação').selectOption('/');await L('Número do passo 1').fill('30');await L('Operação').selectOption('/');assert.match(await prev.innerText(),/Clicou no WhatsApp ÷ 30\n+5\n/);
    await L('Operação').selectOption('+');assert.match(await prev.innerText(),/número fixo só multiplica ou divide/);
    await bot('Aplicar',r).click();await dlg.locator('.e-erro').filter({hasText:'número fixo só multiplica'}).waitFor();
    await L('Operação').selectOption('/');await L('Número do passo 1').fill('0');assert.match(await prev.innerText(),/não pode ser zero/);
    await L('Número do passo 1').fill('');assert.match(await prev.innerText(),/Preencha o número/);
    await L('Número do passo 1').fill('30');await bot('Aplicar',r).click();assert.match(await ult.innerText(),/Clicou no WhatsApp ÷ 30/);
    await bot('Salvar painel',r).click();
    const base=await r.evaluate(()=>JSON.parse(Object.entries(localStorage).find(([k])=>k.startsWith('tel-layout-v1:'))[1]).paineis[0]);
    assert.equal(base.versao,4);
    assert.deepEqual(base.cartoes.slice(-2).map(c=>c.passos),[[{op:'+',metrica:'meta:Pediu orçamento'},{op:'%',metrica:'visitas'}],[{op:'/',numero:30}]]);
    const importa=async cartao=>{
      await bot('Meus painéis',r).click();await bot('Importar',r).click();
      await dlg.locator('input[type=file]').setInputFiles({name:'x.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...base,nome:'Conta',cartoes:[{tipo:'calculo',largura:6,...cartao}]}))});
    };
    const P=(...passos)=>passos.map(([op,x])=>typeof x==='number'?{op,numero:x}:{op,metrica:x});
    for(const [metrica,passos,msg] of [['visitas',P(['/','paginas'],['+','visitas']),/unidades não batem/],['receita',P(['/','ganhos'],['/','visitas']),/projeto inteiro/],['receita',P(['/','abertos']),/só se divide por ganhos/],
      ['ganhos',P(['/','receita']),/primeiro indicador/],['ganhos',P(['+','semorigem']),/data de fechamento/],['visitas',P(['%','paginas'],['*','visitas']),/depois do percentual/],['visitas',P(['/','taxa']),/já vêm prontos/],
      ['visitas',P(['/','formula:1']),/indicador desconhecido/],['visitas',Array(6).fill({op:'+',metrica:'paginas'}),/1 a 5 passos/],['visitas',[{op:'*',numero:'alert(1)'}],/número da fórmula é inválido/],['visitas',[{op:'constructor',metrica:'paginas'}],/Opção desconhecida/]]){
      await importa({metrica,passos});await dlg.locator('.e-erro').filter({hasText:msg}).waitFor();await r.keyboard.press('Escape');
    }
    // um passo só com indicador volta ao formato antigo: painel anterior continua lendo
    await importa({metrica:'conversoes',passos:P(['%','visitas'])});await bot('Criar cópia',r).click();await bot('Salvar painel',r).click();
    const antigo=await r.evaluate(()=>JSON.parse(Object.entries(localStorage).find(([k])=>k.startsWith('tel-layout-v1:'))[1]).paineis.at(-1));
    assert.equal(antigo.versao,1);assert.deepEqual([antigo.cartoes[0].b,antigo.cartoes[0].op,antigo.cartoes[0].passos],['visitas','%',undefined]);
    // receita com comissão (dinheiro), divisor zero e dado ausente com o nome
    const mostra=async(c,regra)=>{await importa(c);await bot('Criar cópia',r).click();await bot('Salvar painel',r).click();assert.match(await ult.innerText(),regra);};
    await mostra({metrica:'receita',passos:P(['*',0.05],['/','ganhos'])},/R\$\s130,00/);
    await mostra({metrica:'visitas',passos:P(['+','meta:Não existe'],['/','paginas'])},/—[^]*Sem dados: Não existe/);
    await r.evaluate(()=>{REL.goals[0].sessoes=0;carregar();});
    await mostra({metrica:'visitas',passos:P(['+','paginas'],['/','meta:Compra concluída'])},/—[^]*Divisor igual a zero/);
    assert.deepEqual(erros,[]);await r.close();
    console.log('ok — fórmula em passos com unidades conferidas, número fixo, divisor zero, dado ausente e objetivo só visual');
  }
  // ROAS só com o gasto conferido em todos os dias: 7 de 30 dias lançados davam 4,29× no lugar de 1,00×
  const roas=await pagina();let cobGasto='parcial';
  await roas.route('https://teste.supabase.co/**',async route=>{
    const q=new URL(route.request().url()).searchParams,ok=cobGasto==='completa';
    const cobertura=cobGasto&&{estado:cobGasto,dias_previstos:30,dias_verificados:ok?30:7,dias_pendentes:ok?0:23,campanhas_pendentes:ok?[]:[1],
      dias_campanha_verificados:ok?30:7,datas_distintas_verificadas:['2026-11-06']};
    const origem={digitado:20000,importado:50000};
    const camp={...rel.campanhas_roi,campanhas:[{...rel.campanhas_roi.campanhas[0],investimento:700,investimento_por_origem:origem,cobertura_investimento:cobertura}],
      reconciliacao_receita:{base:'safra_com_origem_medida',total:34100},
      total:{...rel.campanhas_roi.total,investimento:700,investimento_por_origem:origem,retorno:4.29,custo_por_ganho:23.33,cobertura_investimento:cobertura}};
    const dados=!q.has('projeto')?[{id:'cliente',nome:'Projeto A',sessoes:13}]:q.has('campanhas')?camp:{...rel,resumo:{...rel.resumo,sessoes:13},
      erros:Array.from({length:50},(_,i)=>({mensagem:`Fictício ${i}`,caminho:'/',vezes:2})),total_erros:120};
    await route.fulfill({headers:{'access-control-allow-origin':'*'},json:dados});
  });
  await roas.goto(arquivo('painel/index.html?idioma=pt#painel').href);await roas.locator('#servidor').fill('teste');await roas.locator('#chave').fill('exemplo');await roas.locator('#entrar button').click();
  await roas.waitForSelector('.e-plot');
  await bot('Meus painéis',roas).click();await bot('Importar',roas).click();
  await roas.locator('.e-modal input[type=file]').setInputFiles({name:'roas.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({versao:1,nome:'ROAS',marca:'Telemetria',tema:'horizonte',
    cartoes:[{tipo:'valor',metrica:'retorno',titulo:'',cor:'auto',largura:3},{tipo:'dinheiro',largura:4},
      {tipo:'lista',lista:'campanhas',visual:'tabela',largura:8,limite:5,colunas:['receita','investimento'] },
      {tipo:'valor',metrica:'erros',titulo:'',cor:'auto',largura:3}]}))});
  await bot('Criar cópia',roas).click();await bot('Salvar painel',roas).click();
  const valorRoas=()=>roas.locator('article.e-card').first().locator('b.e-valor').innerText();
  await roas.waitForTimeout(300);
  assert.equal(await valorRoas(),'—','7 de 30 dias: sem ROAS');
  assert.match(await roas.locator('article.e-card').first().innerText(),/Gasto não conferido/);
  assert.match(await roas.locator('article.e-card').nth(1).innerText(),/Gasto conferido em 7 de 30 dias/);
  const dinheiroF6 = await roas.locator('.e-dinheiro').innerText();
  const receitaF6 = roas.locator('article.e-card').nth(2);
  const listaF6 = await receitaF6.innerText();
  await bot('Ver valores', receitaF6).click();
  const download = roas.waitForEvent('download');
  await bot('Exportar CSV', roas.locator('.e-modal')).click();
  const csvF6 = readFileSync(await (await download).path(), 'utf8');
  await roas.keyboard.press('Escape');
  assert.equal(await roas.locator('article.e-card').nth(3).locator('b.e-valor').innerText(), '120');
  assert.deepEqual({
    cartao: /Digitado:.*Importado:[\s\S]*06\/11\/2026[\s\S]*Total da aba Campanhas/i.test(dinheiroF6),
    lista: /Origem, datas conferidas e total/i.test(listaF6),
    csv: /Digitado:.*Importado:.*06\/11\/2026.*Total da aba Campanhas/i.test(csvF6),
  }, { cartao: true, lista: true, csv: true });
  for(const [estado,esperado] of [[null,/^—$/],['completa',/4,29/]]){
    cobGasto=estado;await roas.reload();await roas.waitForSelector('.e-plot, article.e-card b.e-valor');await roas.waitForTimeout(400);
    assert.match(await valorRoas(),esperado,String(estado));
  }
  await roas.close();
  console.log('ok — ROAS do editor só com o gasto conferido em todos os dias');
}finally{await b.close();}
