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
  await clicar('Adicionar cartão');await texto('Funil por alcance');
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
    assert.ok(await r.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'320 px sem rolagem lateral');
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
  // ROAS só com o gasto conferido em todos os dias: 7 de 30 dias lançados davam 4,29× no lugar de 1,00×
  const roas=await pagina();let cobGasto='parcial';
  await roas.route('https://teste.supabase.co/**',async route=>{
    const q=new URL(route.request().url()).searchParams,ok=cobGasto==='completa';
    const camp={...rel.campanhas_roi,total:{...rel.campanhas_roi.total,investimento:700,retorno:4.29,custo_por_ganho:23.33,
      cobertura_investimento:cobGasto&&{estado:cobGasto,dias_previstos:30,dias_verificados:ok?30:7,dias_pendentes:ok?0:23,campanhas_pendentes:ok?[]:[1]}}};
    const dados=!q.has('projeto')?[{id:'cliente',nome:'Projeto A',sessoes:13}]:q.has('campanhas')?camp:{...rel,resumo:{...rel.resumo,sessoes:13}};
    await route.fulfill({headers:{'access-control-allow-origin':'*'},json:dados});
  });
  await roas.goto(arquivo('painel/index.html?idioma=pt#painel').href);await roas.locator('#servidor').fill('teste');await roas.locator('#chave').fill('exemplo');await roas.locator('#entrar button').click();
  await roas.waitForSelector('.e-plot');
  await bot('Meus painéis',roas).click();await bot('Importar',roas).click();
  await roas.locator('.e-modal input[type=file]').setInputFiles({name:'roas.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({versao:1,nome:'ROAS',marca:'Telemetria',tema:'horizonte',
    cartoes:[{tipo:'valor',metrica:'retorno',titulo:'',cor:'auto',largura:3},{tipo:'dinheiro',largura:4}]}))});
  await bot('Criar cópia',roas).click();await bot('Salvar painel',roas).click();
  const valorRoas=()=>roas.locator('article.e-card').first().locator('b.e-valor').innerText();
  await roas.waitForTimeout(300);
  assert.equal(await valorRoas(),'—','7 de 30 dias: sem ROAS');
  assert.match(await roas.locator('article.e-card').first().innerText(),/Gasto não conferido/);
  assert.match(await roas.locator('article.e-card').nth(1).innerText(),/Gasto conferido em 7 de 30 dias/);
  for(const [estado,esperado] of [[null,/^—$/],['completa',/4,29/]]){
    cobGasto=estado;await roas.reload();await roas.waitForSelector('.e-plot, article.e-card b.e-valor');await roas.waitForTimeout(400);
    assert.match(await valorRoas(),esperado,String(estado));
  }
  await roas.close();
  console.log('ok — ROAS do editor só com o gasto conferido em todos os dias');
}finally{await b.close();}
