import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { linkAsyncOuPular } from '../../ops/testes/teste-fs.mjs';
import { arquivoAgentes, arquivoConexao, arquivoCrons, relativo, relErros } from '../../ops/comum/caminhos.mjs';
import { registrarAviso } from '../../ops/operacao/avisos.mjs';
const agora = Date.parse('2026-10-09T10:00:00Z');
// O bloco de saúde consulta o agente local; aqui a resposta é fixa para o teste não tocar a rede.
const buscar = async () => ({ json: async () => ({ ready: true, failing: [] }) });
async function fixture(t) {
 const raiz = await mkdtemp(join(tmpdir(), 'painel-')); t.after(() => rm(raiz,{recursive:true,force: true, maxRetries: 9, retryDelay: 50 })); await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
 const gravar = (p,v) => writeFile(join(raiz,p),typeof v==='string'?v:JSON.stringify(v));
 await gravar(relativo.pessoas,{ana:{numero:'+5511999999999',telegram:{id:700700700},github:{usuario:'SECRETO_EMAIL',tokenId:'SECRETO_TOKEN'}}});
 await writeFile(arquivoAgentes(raiz),JSON.stringify({agentes:{financas:{nome:'Finanças',personagem:'financas',faz:'Cuida do dinheiro.',instrucoes:'SEGREDO_INSTR',modelo:'claude',contas:[],criadoEm:'2026-12-01T00:00:00.000Z'}}}));
 await gravar(relativo.crons,[{id:'cron-1',pessoa:'ana',horario:'0 8 * * *',pedido:'SEGREDO_PEDIDO',enviaPara:['SEGREDO_DESTINO']},{id:'invalido',pessoa:'ana',horario:'nunca'}]);
 await gravar(relativo.cronsLog,JSON.stringify({quando:'2026-10-09T09:00:00Z',pessoa:'ana',id:'cron-1',entregue:true,resposta:'SEGREDO_RESPOSTA',custo:'SEGREDO_CUSTO'})+'\nquebrado\n');
 await gravar(relErros('2026-10'),JSON.stringify({quando:'2026-10-09T09:10:00Z',pessoa:'ana',origem:'tool',tipo:'modelo',frase:'SEGREDO_FRASE'})+'\n');
 await gravar('SKILLS.md','| Skill | Quando usar |\n|---|---|\n| `anotar` | Registrar preferência |\n'); await gravar('.env','SEGREDO_ENV');
 return {raiz,gravar};
}
test('snapshot leva o nome do cron quando é uma linha curta, e só então', async t => {
 const {snapshot} = await import('./estado.mjs'); const {raiz,gravar}=await fixture(t);
 await gravar(relativo.crons,[{id:'a',pessoa:'ana',horario:'0 8 * * *',nome:' Resumo da manhã '},{id:'b',pessoa:'ana',horario:'0 8 * * *',nome:'x'.repeat(61)},{id:'c',pessoa:'ana',horario:'0 8 * * *',nome:'um\ndois'},{id:'d',pessoa:'ana',horario:'0 8 * * *',nome:7},{id:'e',pessoa:'ana',horario:'0 8 * * *'}]);
 const e=await snapshot({raiz,agora,buscar});
 assert.equal(e.crons[0].nome,'Resumo da manhã'); for(const c of e.crons.slice(1)) assert.ok(!('nome' in c),c.id);
});
test('snapshot projeta metadados, cron São Paulo, mudanças e readonly', async t => {
 const {snapshot} = await import('./estado.mjs'); const {raiz,gravar}=await fixture(t); const antes=await readFile(arquivoCrons(raiz),'utf8');
 const e=await snapshot({raiz,agora,buscar}); assert.equal(e.pessoas[0].id,'ana'); assert.equal(e.crons[0].proxima,'2026-10-09T11:00:00.000Z'); assert.equal(e.crons[1].status,'horário inválido');
 assert.equal(e.conexoes.find(c=>c.id==='modelo').estado,'falha recente'); assert.equal(e.conexoes.find(c=>c.id==='telegram').estado,'configurado');
 assert.equal(e.skills[0].id,'anotar'); assert.ok(e.agentes.some(a=>a.id==='financas'),'fixture com agente'); const texto=JSON.stringify(e); for(const segredo of ['SEGREDO','SECRETO','+5511']) assert.ok(!texto.includes(segredo),segredo); for(const campo of ['usuario','tokenId','pedido','enviaPara','frase','resposta','custo']) assert.ok(!texto.includes(`"${campo}":`),campo);
 assert.equal(await readFile(arquivoCrons(raiz),'utf8'),antes);
 await gravar('SKILLS.md','| `nova` | Nova rotina |'); assert.equal((await snapshot({raiz,agora,buscar})).skills[0].id,'nova');
 await gravar(relativo.crons,'{'); const vazio=await snapshot({raiz,agora,buscar}); assert.equal(vazio.crons.length,0); assert.ok(vazio.avisos.includes('crons: arquivo inválido'));
});
async function subir(t,raiz,senha,relogio=()=>agora,extra={}) {
 const {criarServidor}=await import('./server.mjs');const s=criarServidor({raiz,senha,agora:relogio,buscar,env:{OPENCODE_API_KEY:'chave-de-teste'},...extra});await new Promise(r=>s.listen(0,'127.0.0.1',r));t.after(()=>{s.closeAllConnections();return new Promise(r=>s.close(r));});
 const url=`http://127.0.0.1:${s.address().port}`;
 const entrar=(usuario,tentativa,extra={})=>fetch(url+'/entrar',{method:'POST',redirect:'manual',headers:{'content-type':'application/x-www-form-urlencoded',...extra},body:new URLSearchParams({usuario,senha:tentativa})});
 const sessao=async()=>({cookie:(await entrar('dono',senha)).headers.get('set-cookie').split(';')[0]});
 return {url,entrar,sessao};
}
test('/saude é pública, diz se há modelo e não leva mais nada', async t => {
  const { raiz } = await fixture(t);
  const sem = await subir(t, raiz, 'segredo', undefined, { env: {} });
  const r = await fetch(sem.url + '/saude');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await r.json(), { painel: 'ok', modelo: 'conecte um modelo' });
  const com = await subir(t, raiz, 'segredo', undefined, { env: { OPENCODE_API_KEY: 'chave-de-teste' } });
  const texto = await (await fetch(com.url + '/saude')).text();
  assert.deepEqual(JSON.parse(texto), { painel: 'ok', modelo: 'conectado' });
  assert.ok(!texto.includes('chave-de-teste'));
});
test('todas as rotas exigem sessão, somente leitura e caminhos explícitos', async t=>{
 const {criarServidor}=await import('./server.mjs'); const {raiz}=await fixture(t); const {url,entrar,sessao}=await subir(t,raiz,'uma-senha');
 for(const path of ['/','/app.js','/vista.mjs','/galaxia.mjs','/mapa.mjs','/painel.css','/casca.css','/skill','/conversa','/conversa.js','/conversa.css','/fila.js','/fila-modelo.mjs','/fila.css','/notificacoes.js','/notificacoes.css','/.env']){const r=await fetch(url+path,{redirect:'manual'});assert.equal(r.status,302,path);assert.equal(r.headers.get('location'),'/entrar');}
 for(const path of ['/api/estado','/api/skills?skill=anotar']) assert.equal((await fetch(url+path,{redirect:'manual'})).status,401,path);
 assert.equal((await fetch(url+'/',{redirect:'manual',headers:{Authorization:'Basic '+Buffer.from('dono:uma-senha').toString('base64')}})).status,302);
 for(const path of ['/entrar','/entrar.css','/fundo.svg','/fonts/manrope.ttf']) assert.equal((await fetch(url+path)).status,200,path);
 const pagina=await (await fetch(url+'/entrar')).text(); assert.ok(pagina.includes('action="/entrar"')); assert.ok(!pagina.includes('uma-senha'));
 const entrada=await entrar('dono','uma-senha'); assert.equal(entrada.status,303); assert.equal(entrada.headers.get('location'),'/');
 assert.match((await entrar('dono','uma-senha',{'x-forwarded-proto':'https'})).headers.get('set-cookie'),/; Secure/);
 const biscoito=entrada.headers.get('set-cookie'); assert.doesNotMatch(biscoito,/Secure/); assert.match(biscoito,/HttpOnly/); assert.match(biscoito,/SameSite=Lax/); assert.ok(!biscoito.includes('uma-senha'));
 const headers=await sessao();
 for(const path of ['/conversa','/conversa.js','/conversa.css','/fila.js','/fila-modelo.mjs','/fila.css','/notificacoes.js','/notificacoes.css']) assert.equal((await fetch(url+path,{headers})).status,200,path);
 assert.equal((await fetch(url+'/api/estado',{headers,method:'POST'})).status,405); assert.equal((await fetch(url+'/.env',{headers})).status,404);
 const response=await fetch(url+'/api/estado',{headers}); assert.equal(response.status,200); assert.equal(response.headers.get('cache-control'),'no-store'); assert.ok(response.headers.get('content-security-policy')); assert.ok(!(await response.text()).includes('SEGREDO'));
 assert.equal((await fetch(url+'/',{headers,method:'HEAD'})).status,200); assert.equal((await fetch(url+'/entrar',{headers,redirect:'manual'})).status,302); assert.throws(()=>criarServidor({raiz,senha:''}),/senha/);
});
test('arquivos ausentes, entradas inválidas e novas tarefas não derrubam a leitura',async t=>{
 const {snapshot}=await import('./estado.mjs');const {raiz,gravar}=await fixture(t);
 await gravar(relativo.pessoas,[null]);await gravar(relativo.crons,[null,{},false,{id:'nova',pessoa:'ana',horario:'30 9 * * 1-5',pedido:'SEGREDO_NOVO'}]);
 const e=await snapshot({raiz,agora,buscar});assert.equal(e.pessoas.length,0);assert.equal(e.crons.length,1);assert.equal(e.crons[0].id,'nova');assert.equal(e.crons[0].proxima,'2026-10-09T12:30:00.000Z');assert.ok(e.avisos.includes('pessoas: arquivo inválido'));
 const vazia=await mkdtemp(join(tmpdir(),'painel-vazio-'));t.after(()=>rm(vazia, { recursive:true,force:true, maxRetries: 9, retryDelay: 50 }));const empty=await snapshot({raiz:vazia,agora,buscar});assert.deepEqual(empty.atividade,[]);assert.deepEqual(empty.skills,[]);assert.deepEqual(empty.crons,[]);
});
test('credencial incorreta não abre sessão nem revela senha; API HEAD sem corpo',async t=>{
 const {raiz}=await fixture(t);const {url,entrar,sessao}=await subir(t,raiz,'nao-revelar');
 for(const [usuario,senha] of [['outro','nao-revelar'],['dono','errada'],['dono','']]){const r=await entrar(usuario,senha);assert.equal(r.status,401);assert.equal(r.headers.get('set-cookie'),null);const texto=await r.text();assert.ok(!texto.includes('nao-revelar'));assert.ok(texto.includes('Usuário ou senha incorretos.'));}
 const recusada=await entrar('dono','nao-revelar',{origin:'https://evil.invalid'});assert.equal(recusada.status,403);assert.match(recusada.headers.get('content-type'),/charset=utf-8/);
 for(const extra of [{origin:'null'},{origin:'null','sec-fetch-site':'cross-site'}])assert.equal((await entrar('dono','nao-revelar',extra)).status,403);
 assert.equal((await entrar('dono','nao-revelar',{origin:'null','sec-fetch-site':'same-origin'})).status,303);
 assert.equal((await fetch(url+'/api/estado',{headers:{cookie:'painel_sessao=inventado'}})).status,401);
 const head=await fetch(url+'/api/estado',{method:'HEAD',headers:await sessao()});assert.equal(head.status,200);assert.equal(await head.text(),'');assert.equal(head.headers.get('access-control-allow-origin'),null);
});
test('o cookie de login dura 90 dias',async t=>{
 const {raiz}=await fixture(t);const {entrar}=await subir(t,raiz,'uma-senha');
 const r=await entrar('dono','uma-senha');assert.equal(r.status,303);assert.match(r.headers.get('set-cookie'),/Max-Age=7776000(;|$)/);
});
test('sair encerra a sessão no servidor e limpa o cookie',async t=>{
 const {raiz}=await fixture(t);const {url,sessao}=await subir(t,raiz,'uma-senha');const headers=await sessao(),outra=await sessao();
 assert.equal((await fetch(url+'/sair',{headers,redirect:'manual'})).status,405);assert.equal((await fetch(url+'/api/estado',{headers})).status,200);
 assert.equal((await fetch(url+'/sair',{method:'POST',headers:{...headers,origin:'https://evil.invalid'},redirect:'manual'})).status,403);
 const saida=await fetch(url+'/sair',{method:'POST',headers,redirect:'manual'});assert.equal(saida.status,303);assert.equal(saida.headers.get('location'),'/entrar');assert.match(saida.headers.get('set-cookie'),/painel_sessao=;.*Max-Age=0/);
 assert.equal((await fetch(url+'/api/estado',{headers})).status,401);assert.equal((await fetch(url+'/api/estado',{headers:outra})).status,200);
});
test('marca da sessão para o cache do navegador: legível pelo JS, uma por sessão, vem na página se faltar e sai no /sair com o cache',async t=>{
 const {raiz}=await fixture(t);const {url,entrar}=await subir(t,raiz,'uma-senha');
 const marcas=async()=>{const r=await entrar('dono','uma-senha');const c=r.headers.getSetCookie();return {sessao:c.find(x=>x.startsWith('painel_sessao=')),vista:c.find(x=>x.startsWith('painel_vista='))};};
 const a=await marcas(),b=await marcas();
 assert.match(a.vista,/^painel_vista=[0-9a-f]{24}; SameSite=Lax; Path=\/; Max-Age=7776000$/);assert.doesNotMatch(a.vista,/HttpOnly/);
 assert.notEqual(a.vista.split(';')[0],b.vista.split(';')[0],'outra sessão, outra marca');
 const token=a.sessao.split(';')[0].split('=')[1];assert.ok(!a.vista.includes(token),'a marca não é o token');
 const cookie=a.sessao.split(';')[0];
 // Sessão de antes da marca: a página a põe; com a marca certa, não mexe.
 const pagina=await fetch(url+'/',{headers:{cookie}});assert.equal(pagina.headers.get('set-cookie')?.split(';')[0],a.vista.split(';')[0]);
 assert.equal((await fetch(url+'/',{headers:{cookie:`${cookie}; ${a.vista.split(';')[0]}`}})).headers.get('set-cookie'),null);
 assert.equal((await fetch(url+'/',{headers:{cookie:`${cookie}; painel_vista=outra`}})).headers.get('set-cookie')?.split(';')[0],a.vista.split(';')[0]);
 const saida=await fetch(url+'/sair',{method:'POST',headers:{cookie},redirect:'manual'});
 assert.equal(saida.headers.get('clear-site-data'),'"cache"');
 assert.ok(saida.headers.getSetCookie().some(c=>/^painel_vista=;.*Max-Age=0/.test(c)));
});
test('service worker: sai sem sessão e com o ?v= do sw-cache.js, que também sai sem sessão',async t=>{
 const {raiz}=await fixture(t);const {url}=await subir(t,raiz,'uma-senha');
 const sw=await fetch(url+'/sw.js');assert.equal(sw.status,200);assert.equal(sw.headers.get('cache-control'),'no-store');
 const [,v]=/importScripts\('\/sw-cache\.js\?v=([0-9a-f]{12})'\)/.exec(await sw.text());
 const cache=await fetch(`${url}/sw-cache.js?v=${v}`);assert.equal(cache.status,200);assert.match(cache.headers.get('cache-control'),/immutable/);
 assert.match(await cache.text(),/painel-v1/);
});
test('a sessão sobrevive ao reinício do painel; o arquivo guarda só o hash do token e quem saiu continua fora',async t=>{
 const {raiz}=await fixture(t);let relogio=agora;const primeiro=await subir(t,raiz,'uma-senha',()=>relogio);const headers=await primeiro.sessao(),saiu=await primeiro.sessao();
 assert.equal((await fetch(primeiro.url+'/sair',{method:'POST',headers:saiu,redirect:'manual'})).status,303);
 const gravado=await readFile(arquivoConexao(raiz,'sessoes-painel'),'utf8');for(const c of [headers.cookie,saiu.cookie])assert.ok(!gravado.includes(c.split('=')[1]));
 const segundo=await subir(t,raiz,'uma-senha',()=>relogio);
 assert.equal((await fetch(segundo.url+'/api/estado',{headers})).status,200);assert.equal((await fetch(segundo.url+'/api/estado',{headers:saiu})).status,401);
 relogio+=90*24*3600000+1;const terceiro=await subir(t,raiz,'uma-senha',()=>relogio);assert.equal((await fetch(terceiro.url+'/api/estado',{headers})).status,401);
 await writeFile(arquivoConexao(raiz,'sessoes-painel'),'{quebrado');relogio=agora;const quarto=await subir(t,raiz,'uma-senha',()=>relogio);assert.equal((await fetch(quarto.url+'/api/estado',{headers})).status,401);assert.equal((await quarto.entrar('dono','uma-senha')).status,303);
});
test('sessão expira em 90 dias e erros seguidos bloqueiam novas tentativas por um minuto',async t=>{
 const {raiz}=await fixture(t);let relogio=agora;const {url,entrar,sessao}=await subir(t,raiz,'uma-senha',()=>relogio);
 const headers=await sessao();relogio+=90*24*3600000-1;assert.equal((await fetch(url+'/api/estado',{headers})).status,200);relogio+=2;assert.equal((await fetch(url+'/api/estado',{headers})).status,401);
 for(let i=0;i<5;i++)assert.equal((await entrar('dono','errada')).status,401);
 const bloqueada=await entrar('dono','uma-senha');assert.equal(bloqueada.status,429);assert.equal(bloqueada.headers.get('set-cookie'),null);assert.ok((await bloqueada.text()).includes('Muitas tentativas.'));
 relogio+=60001;assert.equal((await entrar('dono','uma-senha')).status,303);
});
test('integrações externas só indicam configurado com manifesto válido ativo e dono',async t=>{
 const {snapshot}=await import('./estado.mjs');const {raiz,gravar}=await fixture(t);const manifesto={composio:{ativa:true,modo:'leitura',url:'${COMPOSIO_URL}',headers:{'x-consumer-api-key':'${COMPOSIO_TOKEN}'},tools:['GMAIL_FETCH_EMAILS']}};
 await gravar(relativo.integracoes,manifesto);assert.equal((await snapshot({raiz,agora,buscar})).conexoes.find(c=>c.id==='composio').estado,'não configurado');
 await gravar(relativo.pessoas,{ana:{dono:true}});const e=await snapshot({raiz,agora,buscar});assert.equal(e.conexoes.find(c=>c.id==='composio').estado,'configurado');for(const secreto of ['COMPOSIO_URL','COMPOSIO_TOKEN','x-consumer-api-key'])assert.ok(!JSON.stringify(e).includes(secreto));
 await gravar(relativo.integracoes,{composio:{...manifesto.composio,ativa:false}});assert.equal((await snapshot({raiz,agora,buscar})).conexoes.find(c=>c.id==='composio').estado,'não configurado');
});
test('Composio configurada não afirma que email e Drive estão ligados',async t=>{
 const {snapshot}=await import('./estado.mjs');const {raiz,gravar}=await fixture(t);await gravar(relativo.pessoas,{ana:{dono:true}});await gravar(relativo.integracoes,{composio:{url:'${COMPOSIO_URL}',tools:['NOME_EXATO']}});const e=await snapshot({raiz,agora,buscar});assert.equal(e.conexoes.find(c=>c.id==='composio')?.estado,'configurado');{const c=e.conexoes.find(c=>c.id==='email');assert.equal(c.estado,'sem medição');assert.equal(c.nota,'Composio configurada; serviço sem medição');}assert.equal(e.conexoes.find(c=>c.id==='drive'),undefined);
});
test('cron possui última execução e resultado próprios; eventos de sistema e brain permanecem',async t=>{
 const {snapshot}=await import('./estado.mjs');const {raiz,gravar}=await fixture(t);
 await gravar(relativo.crons,[{id:'cron-1',pessoa:'ana',horario:'0 8 * * *'},{id:'cron-2',pessoa:'ana',horario:'0 9 * * *'}]);
 await gravar(relativo.cronsLog,[
  {quando:'2026-10-09T09:00:00Z',pessoa:'ana',id:'cron-1',entregue:true},
  {quando:'2026-10-09T09:30:00Z',pessoa:'ana',id:'cron-2',erro:'SEGREDO_ERRO'},
  {quando:'2026-10-09T09:45:00Z',pessoa:null,id:'../SEGREDO',entregue:false}
 ].map(e=>JSON.stringify(e)).join('\n'));
 await gravar(relErros('2026-10'),[
  {quando:'2026-10-09T09:10:00Z',pessoa:null,origem:'timer',tipo:'git',frase:'SEGREDO_TIMER'},
  {quando:'2026-10-09T09:20:00Z',pessoa:'ana',origem:'tool',tipo:'ler',frase:'SEGREDO_LER'},
  {quando:'2026-10-09T09:25:00Z',pessoa:'ana',origem:'tool',tipo:'SEGREDO_TOOL',frase:'SEGREDO'}
 ].map(e=>JSON.stringify(e)).join('\n'));
 const e=await snapshot({raiz,agora,buscar});assert.equal(e.crons[0].ultima,'2026-10-09T09:00:00.000Z');assert.equal(e.crons[0].resultado,'entregue');assert.equal(e.crons[1].ultima,'2026-10-09T09:30:00.000Z');assert.equal(e.crons[1].resultado,'falha');
 assert.ok(e.atividade.some(a=>a.pessoa===null&&a.origem==='timer'));const ler=e.atividade.find(a=>a.categoria==='ler');assert.equal(ler.fonte,'brain');assert.equal(e.conexoes.find(c=>c.id==='brain').estado,'falha recente');assert.ok(!JSON.stringify(e).includes('SEGREDO'));
 const {atividadePara}=await import('../publico/vista.mjs');assert.equal(atividadePara(e,{tipo:'cron',id:'cron-1'}).length,1);assert.equal(atividadePara(e,{tipo:'cron',id:'cron-1'})[0].cronId,'cron-1');assert.deepEqual(atividadePara(e,{tipo:'skill',id:'anotar'}),[]);assert.ok(atividadePara(e,{tipo:'fonte',id:'brain'}).every(a=>a.fonte==='brain'));
});
test('mapa liga só o que o estado sustenta: skill ao agente, cron à pessoa, pessoa à fonte configurada',async()=>{
 const {ligacoes}=await import('../publico/mapa.mjs');
 const estado={pessoas:[{id:'ana',telegram:true},{id:'bia',telegram:false}],crons:[{id:'a',pessoa:'ana'},{id:'orfao',pessoa:'saiu'}],skills:[{id:'anotar'}],conexoes:[{id:'brain'},{id:'telegram'}]};
 const pares=ligacoes(estado).map(p=>p.join(' > '));
 assert.deepEqual(pares,['agente:agente > pessoa:ana','pessoa:ana > fonte:telegram','agente:agente > pessoa:bia','pessoa:ana > cron:a','agente:agente > cron:orfao','agente:agente > skill:anotar','agente:agente > fonte:brain','agente:agente > fonte:telegram']);
 assert.ok(!pares.some(p=>p.includes('skill')&&p.includes('pessoa')));
});
test('rotinas da mesma pessoa no anel ficam longe o bastante para o rótulo de uma não cobrir o da outra',async()=>{
 const {passoDasRotinas}=await import('../publico/mapa.mjs');
 // Embaixo do anel (raio 205) dois vizinhos ficam a 2·205·k·sen(passo/2) px; a letra mono 10,5 escala com √k
 // (~0,6 em de largura). "Rotina de trabalho" e "Emails de recrutamento" lado a lado, mais 8 px de fundo.
 const cabe=(k,passo)=>2*205*k*Math.sin(passo/2)>=((18+22)/2)*10.5*Math.sqrt(k)*.6+8;
 for(const irmaos of [2,3])assert.ok(cabe(.41,passoDasRotinas(irmaos)),`${irmaos} rotinas no celular`);
 for(const irmaos of [2,3,4,5])assert.ok(cabe(.82,passoDasRotinas(irmaos)),`${irmaos} rotinas no desktop`);
 // Muitas rotinas não dão a volta no anel e invadem as de outra pessoa.
 for(const irmaos of [6,10,20])assert.ok(passoDasRotinas(irmaos)*(irmaos-1)<=Math.PI,`${irmaos} rotinas`);
});
test('a barra lateral é uma só: o servidor encaixa nas quatro páginas e acende o item da página',async t=>{
 const {raiz}=await fixture(t); const {url,sessao}=await subir(t,raiz,'uma-senha'); const headers=await sessao();
 for(const [caminho,ativo] of [['/mapa','mapa'],['/conversa',null],['/skill?skill=anotar',null],['/projetos','projetos']]) {
  const html=await (await fetch(url+caminho,{headers})).text();
  assert.ok(!html.includes('<!--trilho-->'),caminho);assert.ok(html.includes('id="notif-botao"')&&html.includes('/notificacoes.js'),caminho);assert.equal(html.split('<aside class="sb"').length,2,caminho);
  // A Conversa abre pelo cartão do agente, e Skills saiu do menu (mora em Ajustes): nenhum item aceso.
  assert.equal(html.split('aria-current="page"').length,ativo?2:1,caminho);if(ativo)assert.ok(html.includes(`data-s="${ativo}" aria-current="page"`),caminho);
 }
});
test('/vps serve o contêiner do noVNC com o carregamento à mostra; sem dono, o trilho não traz o item Tela',async t=>{
 const {raiz}=await fixture(t); const {url,sessao}=await subir(t,raiz,'uma-senha'); const headers=await sessao();
 const html=await (await fetch(url+'/vps',{headers})).text();
 assert.ok(!html.includes('<!--trilho-->'));assert.ok(!html.includes('data-s="tela"'));
 assert.ok(!/<iframe/.test(html));assert.ok(html.includes('<div id="vps-tela" class="vps-tela"></div>'));
 assert.ok(/<div id="vps-carregando"[^>]*role="status"/.test(html));assert.ok(/<p id="vps-aviso"[^>]*hidden>/.test(html));
 assert.match(html,/<script type="module" src="\/vps\.js\?v=[0-9a-f]{12}"><\/script>/);
});
test('perfis exibem papel, atividade observada e rotinas sem conteúdo privado', async t => {
 const {snapshot}=await import('./estado.mjs');const {raiz,gravar}=await fixture(t);
 await gravar(relativo.pessoas,{ana:{dono:true,numero:'+5511999999999',github:{tokenId:'SEGREDO_TOKEN'}},bia:{}});
 const e=await snapshot({raiz,agora,buscar});const ana=e.pessoas.find(p=>p.id==='ana');const bia=e.pessoas.find(p=>p.id==='bia');
 assert.equal(ana.nome,'Ana');assert.equal(ana.papel,'dono');assert.equal(ana.crons,2);
 assert.equal(ana.ultimaAtividade,'2026-10-09T09:10:00.000Z');assert.equal(ana.eventosRecentes,2);assert.equal(ana.falhasRecentes,1);
 assert.equal(bia.papel,'colaborador');assert.equal(bia.ultimaAtividade,null);assert.equal(bia.eventosRecentes,0);
 assert.ok(!JSON.stringify(e).includes('SEGREDO'));
 const {atividadePara}=await import('../publico/vista.mjs');assert.equal(atividadePara(e,null,'ana').length,2);assert.deepEqual(atividadePara(e,null,'bia'),[]);
});

test('última execução agrega entregas parciais sem depender da ordem dos destinos', async t => {
  const { snapshot } = await import('./estado.mjs');
  const { raiz, gravar } = await fixture(t);
  const quando = '2026-10-09T09:00:00Z';
  const entregue = { quando, pessoa: 'ana', id: 'cron-1', entregue: true, destino: 'SEGREDO_DESTINO_A' };
  const falhou = { quando, pessoa: 'ana', id: 'cron-1', erro: 'SEGREDO_ERRO', destino: 'SEGREDO_DESTINO_B' };
  const semEntrega = { quando, pessoa: 'ana', id: 'cron-1', entregue: false };
  const registrar = eventos => gravar(relativo.cronsLog, eventos.map(evento => JSON.stringify(evento)).join('\n'));

  for (const eventos of [[entregue, falhou], [falhou, entregue], [semEntrega, entregue]]) {
    await registrar(eventos);
    const estado = await snapshot({ raiz, agora, buscar });
    assert.equal(estado.crons[0].resultado, 'entrega parcial');
    assert.equal(estado.crons[0].ultima, '2026-10-09T09:00:00.000Z');
    assert.ok(!JSON.stringify(estado).includes('SEGREDO'));
  }

  await registrar([semEntrega, falhou]);
  assert.equal((await snapshot({ raiz, agora, buscar })).crons[0].resultado, 'falha');

  await registrar([entregue, falhou, { ...entregue, quando: '2026-10-09T09:30:00Z' }]);
  const posterior = await snapshot({ raiz, agora, buscar });
  assert.equal(posterior.crons[0].resultado, 'entregue');
  assert.equal(posterior.crons[0].ultima, '2026-10-09T09:30:00.000Z');
});

test('erros repetidos agrupam por origem e tipo na janela de 7 dias, cruzando dois meses, sem a frase', async t => {
  const { snapshot } = await import('./estado.mjs');
  const { errosPara } = await import('../publico/vista.mjs');
  const { raiz, gravar } = await fixture(t);
  const hoje = Date.parse('2026-10-03T10:00:00Z');
  const erro = (quando, pessoa, origem, tipo) => JSON.stringify({ quando, pessoa, origem, tipo, frase: 'SEGREDO_FRASE_' + tipo });
  await gravar(relativo.pessoas, { ana: {}, bia: {} });
  await gravar(relErros('2026-09'), [
    erro('2026-09-25T10:00:00Z', 'ana', 'tool', 'github'), // fora da janela
    erro('2026-09-28T10:00:00Z', 'ana', 'tool', 'github'),
    erro('2026-09-30T10:00:00Z', 'bia', 'tool', 'github'),
    'linha cortada {',
    erro('2026-09-29T10:00:00Z', null, 'timer', 'git'),
  ].join('\n'));
  await gravar(relErros('2026-10'), [
    erro('2026-10-02T10:00:00Z', 'ana', 'tool', 'github'),
    erro('2026-10-02T11:00:00Z', 'ana', 'tool', 'ler'),
    erro('2026-10-03T09:00:00Z', 'bia', 'tool', 'ler'),
    erro('2026-10-04T09:00:00Z', 'bia', 'tool', 'ler'), // no futuro
  ].join('\n'));

  const e = await snapshot({ raiz, agora: hoje, buscar });
  assert.deepEqual(e.errosRepetidos.map(g => [g.origem, g.tipo, g.total]), [['tool', 'github', 3], ['tool', 'ler', 2], ['timer', 'git', 1]]);
  const [github, ler, git] = e.errosRepetidos;
  assert.deepEqual(github.pessoas, ['ana', 'bia']);
  assert.deepEqual(github.porPessoa, { ana: 2, bia: 1 });
  assert.equal(github.primeira, '2026-09-28T10:00:00.000Z');
  assert.equal(github.ultima, '2026-10-02T10:00:00.000Z');
  assert.equal(ler.ultima, '2026-10-03T09:00:00.000Z');
  assert.deepEqual(git.pessoas, []);
  assert.deepEqual(errosPara(e, 'bia').map(g => [g.tipo, g.total]), [['github', 1], ['ler', 1]]);
  assert.deepEqual(errosPara(e, 'ana').map(g => g.tipo), ['github', 'ler']);
  assert.ok(errosPara(e, 'ana').every(g => g.pessoas.length === 1));
  assert.ok(!JSON.stringify(e).includes('SEGREDO_FRASE'));

  const vazio = await snapshot({ raiz, agora: Date.parse('2026-12-01T00:00:00Z'), buscar });
  assert.deepEqual(vazio.errosRepetidos, []);

  const { url, sessao } = await subir(t, raiz, 'uma-senha', () => hoje);
  const headers = await sessao();
  for (const caminho of ['/api/estado', '/', '/app.js']) {
    const corpo = await (await fetch(url + caminho, { headers })).text();
    assert.ok(!corpo.includes('SEGREDO_FRASE'), caminho);
  }
  assert.ok((await (await fetch(url + '/api/estado', { headers })).text()).includes('errosRepetidos'));
});
// Bloco "consumo": o banco de um perfil no formato do OpenClaw, só com as colunas que a leitura usa.
async function estadoDoOpenClaw(t, perfis) {
 const {DatabaseSync}=await import('node:sqlite'); const estado=await mkdtemp(join(tmpdir(),'openclaw-')); t.after(()=>rm(estado, { recursive:true,force:true, maxRetries: 9, retryDelay: 50 }));
 for(const [pessoa,eventos] of Object.entries(perfis)){const pasta=join(estado,'agents',pessoa,'agent');await mkdir(pasta,{recursive:true});
  if(eventos===null){await writeFile(join(pasta,'openclaw-agent.sqlite'),'quebrado');continue;}
  const db=new DatabaseSync(join(pasta,'openclaw-agent.sqlite'));db.exec('create table transcript_events (session_id text, seq integer, event_json text, created_at integer, event_zstd blob)');
  eventos.forEach((e,i)=>db.prepare('insert into transcript_events values (?,?,?,?,null)').run('s1',i,JSON.stringify({type:'message',message:e}),agora-3600000+i));db.close();}
 return estado;
}
const respostaDoModelo=(custo,run)=>({role:'assistant',content:[{type:'text',text:'SEGREDO_RESPOSTA'}],provider:'opencode-go',model:'deepseek-v4.1-flash',usage:{input:1000,output:200,cacheRead:300,cacheWrite:0,cost:{total:custo}},__openclaw:{runId:run}});
const resultadoDeTool={role:'toolResult',toolName:'read',content:[{type:'text',text:'SEGREDO_TOOL'}]};
test('consumo sem leitura do uso: modelos, provedores sem medição e tetos padrão, sem aviso', async t => {
 const {snapshot}=await import('./estado.mjs'); const {raiz}=await fixture(t); const e=await snapshot({raiz,agora,buscar}); const c=e.consumo;
 assert.deepEqual(c.modelo,{principal:'opencode-go/deepseek-v4.1-flash',reserva:'deepseek/deepseek-flash',ultimo:null});
 assert.deepEqual(c.provedores.map(p=>[p.id,p.papel,p.estado,p.saldo,p.motivo,p.quando]),[['opencode-go','principal','sem-medicao',null,'ainda não medido',null],['deepseek','reserva','sem-medicao',null,'ainda não medido',null]]);
 assert.deepEqual(c.uso,{quando:null,motivo:'uso sem leitura'}); assert.equal(c.total,null); assert.equal(c.dia,'2026-10-09'); assert.equal(c.moeda,'USD'); assert.equal(c.estimativa,true);
 assert.deepEqual(c.pessoas,[{id:'ana',dono:false,hoje:null,teto:{usdPorDia:0.5,toolsPorTurno:20,bloqueia:true,extraHoje:0},fracao:null,estourou:false}]);
 assert.ok(!e.avisos.some(a=>/consumo|tetos/.test(a)));
});
test('consumo soma o dia por pessoa contra o teto dela, marca quem estourou e não leva texto de conversa', async t => {
 const {snapshot}=await import('./estado.mjs'); const {raiz,gravar}=await fixture(t);
 await gravar(relativo.pessoas,{ana:{numero:'+5511999999999'},bia:{},gustavo:{dono:true}}); await gravar(relativo.tetos,{padrao:{usdPorDia:0.01},pessoas:{bia:{usdPorDia:1,toolsPorTurno:5}}});
 const estadoOpenClaw=await estadoDoOpenClaw(t,{ana:[{role:'user',content:'SEGREDO_PERGUNTA'},respostaDoModelo(0.004,'r1'),resultadoDeTool,resultadoDeTool,respostaDoModelo(0.008,'r1')],gustavo:[respostaDoModelo(0.05,'r2')]});
 const e=await snapshot({raiz,agora,buscar,estadoOpenClaw}); const c=e.consumo; const de=id=>c.pessoas.find(p=>p.id===id);
 assert.deepEqual(de('ana'),{id:'ana',dono:false,hoje:{usd:0.012,tokensEntrada:2000,tokensSaida:400,tokensCache:600,chamadasTool:2,chamadasModelo:2,turnos:1,semPreco:0,porModelo:de('ana').hoje.porModelo},teto:{usdPorDia:0.01,toolsPorTurno:20,bloqueia:true,extraHoje:0},fracao:1.2,estourou:true});
 assert.deepEqual([de('bia').hoje.usd,de('bia').teto,de('bia').fracao,de('bia').estourou],[0,{usdPorDia:1,toolsPorTurno:5,bloqueia:true,extraHoje:0},0,false]);
 assert.deepEqual([de('gustavo').dono,de('gustavo').teto.bloqueia,de('gustavo').fracao,de('gustavo').estourou],[true,false,5,true]);
 assert.deepEqual(c.total,{usd:0.062,tokensEntrada:3000,tokensSaida:600,tokensCache:900,chamadasTool:2,chamadasModelo:3,turnos:2});
 assert.equal(c.modelo.ultimo.modelo,'opencode-go/deepseek-v4.1-flash'); assert.equal(c.modelo.ultimo.papel,'principal'); assert.equal(c.uso.motivo,null); assert.equal(c.uso.quando,new Date(agora).toISOString());
 const texto=JSON.stringify(e); for(const segredo of ['SEGREDO','SECRETO','+5511']) assert.ok(!texto.includes(segredo),segredo); assert.ok(!e.avisos.some(a=>/consumo|tetos/.test(a)));
});
test('consumo: tetos inválidos caem no padrão e banco ilegível deixa a pessoa sem número, os dois com aviso', async t => {
 // Sem banco de verdade: com BRAIN_DB_URL o uso do dia viria do diário de outro teste, e o "banco ilegível" não aconteceria.
 const urlAntes=process.env.BRAIN_DB_URL; delete process.env.BRAIN_DB_URL; t.after(()=>{ if(urlAntes!==undefined) process.env.BRAIN_DB_URL=urlAntes; });
 const {snapshot}=await import('./estado.mjs'); const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{},bia:{}}); await gravar(relativo.tetos,{padrao:{usdPorDia:-1}});
 const estadoOpenClaw=await estadoDoOpenClaw(t,{ana:null,bia:[respostaDoModelo(0.25,'r1')]}); const e=await snapshot({raiz,agora,buscar,estadoOpenClaw}); const c=e.consumo;
 assert.ok(e.avisos.includes('tetos: arquivo inválido')); assert.ok(e.avisos.includes('consumo: uso indisponível'));
 assert.deepEqual(c.pessoas.map(p=>[p.id,p.hoje?.usd??null,p.teto.usdPorDia,p.fracao]),[['ana',null,0.5,null],['bia',0.25,0.5,0.5]]); assert.equal(c.total.usd,0.25);
});
test('consumo mostra o que o vigia mediu do provedor: saldo, piso e falha, sem chamar ninguém', async t => {
 const {snapshot}=await import('./estado.mjs'); const {execFileSync}=await import('node:child_process'); const {raiz}=await fixture(t); execFileSync('git',['init','-q',raiz]);
 await writeFile(join(raiz,'.git/brain-provedor.json'),JSON.stringify({'opencode-go':{estado:'chave-recusada',quando:agora-60000,saldo:null,chave:'SEGREDO_CHAVE'},deepseek:{estado:'ok',quando:agora-120000,saldo:{valor:1.5,moeda:'USD'}}}));
 const pedidos=[]; const e=await snapshot({raiz,agora,buscar:async url=>{pedidos.push(url);return buscar();}}); const [go,ds]=e.consumo.provedores;
 assert.deepEqual(go,{id:'opencode-go',papel:'principal',modelo:'opencode-go/deepseek-v4.1-flash',estado:'falha',falha:'chave recusada',saldo:null,motivo:'chave recusada',quando:new Date(agora-60000).toISOString(),piso:null,abaixoDoPiso:false});
 assert.deepEqual(ds,{id:'deepseek',papel:'reserva',modelo:'deepseek/deepseek-flash',estado:'ok',falha:null,saldo:{valor:1.5,moeda:'USD'},motivo:null,quando:new Date(agora-120000).toISOString(),piso:2,abaixoDoPiso:true});
 assert.ok(pedidos.every(url=>url.includes('127.0.0.1'))); assert.ok(!JSON.stringify(e).includes('SEGREDO'));
});
test('conexões somam as contas ativas da Composio, sem tocar a rede', async t => {
 const {snapshot} = await import('./estado.mjs'); const {contasAtivas,listarContas}=await import('../../ops/conexoes/composio.mjs'); const {raiz,gravar}=await fixture(t);
 await gravar(relativo.pessoas,{ana:{dono:true}}); await gravar(relativo.integracoes,{composio:{ativa:true,modo:'leitura',url:'${COMPOSIO_MCP_URL}',headers:{Authorization:'Bearer ${COMPOSIO_MCP_TOKEN}'},tools:['GMAIL_FETCH_EMAILS']}});
 const contas=[{toolkit:'gmail',conta:'a@x.com'},{toolkit:'googlesheets',conta:'a@x.com'},{toolkit:'one_drive',conta:''}];
 const c=(await snapshot({raiz,agora,buscar,contasComposio:contas})).conexoes;
 assert.equal(c.find(f=>f.id==='email').estado,'configurado'); assert.equal(c.find(f=>f.id==='email').nota,'via Composio · a@x.com');
 assert.equal(c.find(f=>f.id==='drive'),undefined);
 assert.equal(c.find(f=>f.id==='googlesheets').nome,'Google Sheets');
 assert.equal(c.find(f=>f.id==='one-drive').nome,'OneDrive'); assert.equal(c.find(f=>f.id==='one-drive').nota,'via Composio');
 await gravar(relativo.pessoas,{ana:{}}); assert.equal((await snapshot({raiz,agora,buscar,contasComposio:contas})).conexoes.length,5);
 const corpo={successful:true,data:{results:{gmail:{status:'active',accounts:[{status:'active',user_info:{email:'a@x.com'}}]},excel:{status:'initiated',accounts:[]},notion:{status:'active',accounts:[]},slack:{status:'active',accounts:[{status:'active'}]}}}};
 const chamar=async()=>({content:[{type:'text',text:JSON.stringify(corpo)}]});
 assert.deepEqual(await contasAtivas(chamar),[{toolkit:'gmail',conta:'a@x.com'},{toolkit:'slack',conta:''}]);
 const varias={successful:true,data:{results:{gmail:{status:'active',accounts:[{status:'active',user_info:{email:'a@x.com'}},{status:'active',user_info:{email:'b@y.com'}},{status:'active',user_info:{email:'a@x.com'}},{status:'expired',user_info:{email:'velha@x.com'}}]},outlook:{status:'active',accounts:[{status:'active',user_info:{mail:'c@hotmail.com',user_principal_name:'c@hotmail.com'}}]},github:{status:'active',accounts:[{status:'active',user_info:{email:null,login:'fulano'}}]},googletasks:{status:'active',accounts:[{status:'active',user_info:{items:[{title:'My Tasks'}]}}]}}}};
 assert.deepEqual(await contasAtivas(async()=>({content:[{type:'text',text:JSON.stringify(varias)}]})),[{toolkit:'gmail',conta:'a@x.com, b@y.com'},{toolkit:'outlook',conta:'c@hotmail.com'},{toolkit:'github',conta:'@fulano'},{toolkit:'googletasks',conta:''}]);
 const visto=[]; const rede=async(url,o)=>{visto.push(url); const m=JSON.parse(o.body); return {ok:true,headers:new Headers(),text:async()=>JSON.stringify({jsonrpc:'2.0',id:m.id,result:m.method==='tools/call'?{content:[{type:'text',text:JSON.stringify(corpo)}]}:{}})};};
 assert.equal((await listarContas({raiz,env:{COMPOSIO_MCP_URL:'http://fake',COMPOSIO_MCP_TOKEN:'t'},buscar:rede})).length,2); assert.equal(visto[0],'http://fake');
 await assert.rejects(listarContas({raiz,env:{},buscar:rede}));
});
test('Composio só é consultada pelo botão: estado não busca, POST exige csrf e troca a lista', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); await gravar(relativo.integracoes,{composio:{ativa:true,modo:'leitura',url:'${COMPOSIO_MCP_URL}',headers:{Authorization:'Bearer ${COMPOSIO_MCP_TOKEN}'},tools:['GMAIL_FETCH_EMAILS']}});
 const {criarServidor}=await import('./server.mjs'); let chamadas=0,falhar=false;
 const corpo={successful:true,data:{results:{gmail:{status:'active',accounts:[{status:'active',user_info:{email:'a@x.com'}}]},googlesheets:{status:'active',accounts:[{status:'active'}]},linkedin:{status:'active',accounts:[{status:'active'}]}}}};
 const baixados=[]; const buscarMarcas=async url=>{baixados.push(url); const ok=url.endsWith('googlesheets'); return {ok:true,headers:new Headers({'content-type':ok?'image/svg+xml':'text/html'}),arrayBuffer:async()=>Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')};};
 const buscarContas=async(url,o)=>{chamadas++; if(falhar) throw new Error('rede'); const m=JSON.parse(o.body); return {ok:true,headers:new Headers(),text:async()=>JSON.stringify({jsonrpc:'2.0',id:m.id,result:m.method==='tools/call'?{content:[{type:'text',text:JSON.stringify(corpo)}]}:{}})};};
 const s=criarServidor({raiz,senha:'segredo',agora:()=>agora,buscar,buscarContas,buscarMarcas,env:{COMPOSIO_MCP_URL:'http://fake',COMPOSIO_MCP_TOKEN:'t'}}); await new Promise(r=>s.listen(0,'127.0.0.1',r)); t.after(()=>{s.closeAllConnections();return new Promise(r=>s.close(r));});
 const url=`http://127.0.0.1:${s.address().port}`;
 const login=await fetch(url+'/entrar',{method:'POST',redirect:'manual',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({usuario:'dono',senha:'segredo'})});
 const h={cookie:login.headers.get('set-cookie').split(';')[0]}; const post=(cab={})=>fetch(url+'/api/composio/atualizar',{method:'POST',headers:{...h,'content-type':'application/json',...cab},body:'{}'});
 const nota=async()=>(await (await fetch(url+'/api/estado',{headers:h})).json()).conexoes.find(c=>c.id==='email').nota;
 assert.equal(await nota(),'Composio configurada; serviço sem medição'); assert.equal(chamadas,0);
 assert.equal((await post()).status,403); assert.equal(chamadas,0);
 const {csrf}=await (await fetch(url+'/api/agente',{headers:h})).json();
 const ok=await post({'x-painel-csrf':csrf}); assert.equal(ok.status,200); assert.equal((await ok.json()).contas.length,3);
 assert.equal(await nota(),'via Composio · a@x.com'); const antes=chamadas; await nota(); assert.equal(chamadas,antes);
 const fontes=async()=>(await (await fetch(url+'/api/estado',{headers:h})).json()).conexoes; const f=await fontes();
 assert.equal(f.find(c=>c.id==='googlesheets').marca,'/marcas/composio/googlesheets.svg'); assert.equal(f.find(c=>c.id==='linkedin').marca,undefined); assert.equal(f.find(c=>c.id==='email').marca,undefined);
 const svg=await fetch(url+'/marcas/composio/googlesheets.svg',{headers:h}); assert.equal(svg.status,200); assert.equal(svg.headers.get('content-type'),'image/svg+xml'); assert.match(svg.headers.get('cache-control'),/max-age=86400/); assert.match(svg.headers.get('content-security-policy'),/default-src 'none'/);
 assert.equal((await fetch(url+'/marcas/composio/linkedin.svg',{headers:h})).status,404); assert.notEqual((await fetch(url+'/marcas/composio/googlesheets.svg',{redirect:'manual'})).status,200);
 const n=baixados.length; await post({'x-painel-csrf':csrf}); assert.equal(baixados.length-n,2);
 const {marcaFonte}=await import('../publico/galaxia.mjs'); assert.match(marcaFonte('googlesheets',null,'/marcas/composio/googlesheets.svg').miolo,/<image href="\/marcas\/composio\/googlesheets.svg"/); assert.equal(marcaFonte('googlesheets',null,'http://x/a.svg'),null);
 falhar=true; const ruim=await post({'x-painel-csrf':csrf}); assert.equal(ruim.status,502); assert.match((await ruim.json()).erro,/Composio/); assert.equal(await nota(),'via Composio · a@x.com');
});

test('contas da Composio sobrevivem ao reinício do painel', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); await gravar(relativo.integracoes,{composio:{ativa:true,modo:'leitura',url:'${COMPOSIO_MCP_URL}',headers:{Authorization:'Bearer ${COMPOSIO_MCP_TOKEN}'},tools:['GMAIL_FETCH_EMAILS']}});
 const {lerContasSalvas,salvarContas}=await import('../../ops/conexoes/composio.mjs');
 assert.deepEqual(lerContasSalvas(raiz),[]);
 salvarContas(raiz,[{toolkit:'figma',conta:'p@x.com'},{toolkit:'linkedin',conta:''},{toolkit:'inventado',conta:''}]);
 assert.deepEqual(lerContasSalvas(raiz),[{toolkit:'figma',conta:'p@x.com'},{toolkit:'linkedin',conta:''}]);
 const {criarServidor}=await import('./server.mjs');
 const s=criarServidor({raiz,senha:'segredo',agora:()=>agora,buscar,env:{OPENCODE_API_KEY:'chave-de-teste'},buscarContas:async()=>{throw new Error('não deve consultar');}}); await new Promise(r=>s.listen(0,'127.0.0.1',r)); t.after(()=>{s.closeAllConnections();return new Promise(r=>s.close(r));});
 const url=`http://127.0.0.1:${s.address().port}`;
 const login=await fetch(url+'/entrar',{method:'POST',redirect:'manual',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({usuario:'dono',senha:'segredo'})});
 const conexoes=(await (await fetch(url+'/api/estado',{headers:{cookie:login.headers.get('set-cookie').split(';')[0]}})).json()).conexoes;
 assert.ok(conexoes.some(c=>c.id==='figma') && conexoes.some(c=>c.id==='linkedin'));
});

// Um import sem arquivo para servir derruba o script inteiro da página no navegador.
test('todo módulo importado pelas páginas existe em publico/ (ou em ops/comum, nas rotas COMUNS)', async () => {
  const { readdir, access } = await import('node:fs/promises');
  const publica = join(import.meta.dirname, '../publico'), comum = join(import.meta.dirname, '../../ops/comum');
  const servidor = await readFile(join(import.meta.dirname, 'server.mjs'), 'utf8');
  for (const f of (await readdir(publica)).filter(f => /\.(js|mjs)$/.test(f) && !/\.test\.mjs$/.test(f))) {
    const fonte = await readFile(join(publica, f), 'utf8');
    for (const [, p] of fonte.matchAll(/(?:from|import\() *'\.?(\/[^']+)'/g)) {
      if (p.startsWith('/tela/')) continue; // servido pelo proxy do noVNC, não por publico/
      const noComum = servidor.includes(`'${p}': '${p.slice(1)}'`);
      await access(noComum ? join(comum, p) : join(publica, p)).catch(() => assert.fail(`${f} importa ${p} sem arquivo para servir`));
    }
  }
});

test('arquivos do agente: sessão, só o dono, inline só PDF e imagem, sem fuga da pasta', async t => {
 const {raiz,gravar}=await fixture(t); const {symlink,mkdir:mk}=await import('node:fs/promises');
 await gravar(relativo.pessoas,{ana:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const pasta=join(raiz,'privado/ana/arquivos'); await mk(pasta,{recursive:true}); await mk(join(raiz,'privado/bia/arquivos'),{recursive:true});
 for(const n of ['r.pdf','r.html','r.docx','.oculto.pdf','r.exe']) await writeFile(join(pasta,n),'conteudo');
 await writeFile(join(raiz,'privado/bia/arquivos/b.pdf'),'da bia');
 if (!await linkAsyncOuPular(t, () => symlink(join(raiz,'privado/bia/arquivos/b.pdf'),join(pasta,'fuga.pdf')))) return;
 const {url,sessao}=await subir(t,raiz,'uma-senha'); const headers=await sessao();
 assert.equal((await fetch(url+'/api/arquivos/r.pdf?info=1')).status,401);
 const info=await fetch(url+'/api/arquivos/r.pdf?info=1',{headers}); assert.deepEqual(await info.json(),{nome:'r.pdf',bytes:8,formato:'pdf'});
 const pdf=await fetch(url+'/api/arquivos/r.pdf?ver=1',{headers}); assert.equal(pdf.status,200); assert.match(pdf.headers.get('content-disposition'),/^inline/); assert.equal(pdf.headers.get('content-type'),'application/pdf'); assert.equal(pdf.headers.get('x-content-type-options'),'nosniff'); assert.equal(pdf.headers.get('server-timing'),'revy-painel','a marca que tira o navegador do agente do painel'); assert.match(pdf.headers.get('content-security-policy'),/default-src 'none'/);
 assert.match((await fetch(url+'/api/arquivos/r.pdf',{headers})).headers.get('content-disposition'),/^attachment/);
 assert.match((await fetch(url+'/api/arquivos/r.docx?ver=1',{headers})).headers.get('content-disposition'),/^attachment/);
 const html=await fetch(url+'/api/arquivos/r.html?ver=1',{headers}); assert.match(html.headers.get('content-disposition'),/^attachment/); assert.notEqual(html.headers.get('content-type'),'text/html');
 for(const n of ['..%2F..%2F.env','%2e%2e%2f.env','.oculto.pdf','r.exe','fuga.pdf','a%2Fb.pdf','nao.pdf']) assert.equal((await fetch(url+'/api/arquivos/'+n,{headers})).status,404,n);
 assert.equal((await fetch(url+'/api/arquivos/r.pdf',{headers,method:'POST'})).status,404);
});

test('passos do agente: só o dono logado lê, por conversa, desde o byte pedido', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const {registrarPasso}=await import('../../ops/agente/passos.mjs'); const estado=await mkdtemp(join(tmpdir(),'estado-')); t.after(()=>rm(estado, { recursive:true,force:true, maxRetries: 9, retryDelay: 50 }));
 const conversa='11111111-2222-3333-4444-555555555555';
 const {url,sessao}=await subir(t,raiz,'uma-senha',undefined,{estadoOpenClaw:estado}); const headers=await sessao();
 assert.equal((await fetch(`${url}/api/agente/passos?conversa=${conversa}`)).status,401);
 assert.equal((await fetch(`${url}/api/agente/passos?conversa=../x`,{headers})).status,400);
 const marca=await (await fetch(`${url}/api/agente/passos?conversa=${conversa}&desde=-1`,{headers})).json(); assert.deepEqual({pos:marca.pos,eventos:marca.eventos},{pos:0,eventos:[]}); assert.ok(Number.isFinite(marca.agora),'a hora do servidor vem junto');
 registrarPasso(estado,conversa,{tipo:'passo',fase:'inicio',id:'a',tool:'read',rotulo:'Lendo documentos'});
 const r=await (await fetch(`${url}/api/agente/passos?conversa=${conversa}&desde=0`,{headers})).json(); assert.equal(r.eventos[0].rotulo,'Lendo documentos');
 assert.deepEqual((await (await fetch(`${url}/api/agente/passos?conversa=${conversa}&desde=${r.pos}`,{headers})).json()).eventos,[]);
});

test('turnos do agente: só o dono logado lê; vêm os turnos acabados, sem o pensamento; saída só do passo que falhou, cortada no fim', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const {registrarPasso}=await import('../../ops/agente/passos.mjs'); const estado=await mkdtemp(join(tmpdir(),'estado-')); t.after(()=>rm(estado, { recursive:true,force:true, maxRetries: 9, retryDelay: 50 }));
 const conversa='11111111-2222-3333-4444-555555555555';
 const {url,sessao}=await subir(t,raiz,'uma-senha',undefined,{estadoOpenClaw:estado}); const headers=await sessao();
 assert.equal((await fetch(`${url}/api/agente/turnos?conversa=${conversa}`)).status,401);
 assert.equal((await fetch(`${url}/api/agente/turnos?conversa=../x`,{headers})).status,400);
 assert.deepEqual(await (await fetch(`${url}/api/agente/turnos?conversa=${conversa}`,{headers})).json(),{turnos:[]});
 registrarPasso(estado,conversa,{tipo:'inicio'},{agora:100}); registrarPasso(estado,conversa,{tipo:'pensamento',texto:'segredo do raciocínio'},{agora:101});
 registrarPasso(estado,conversa,{tipo:'passo',fase:'fim',id:'a',rotulo:'Lendo documentos',ms:5,ok:true,saida:'conteúdo longo'},{agora:105});
 const erro=Array.from({length:60},(_,i)=>`linha ${i} `+'x'.repeat(20)).join('\n');
 registrarPasso(estado,conversa,{tipo:'passo',fase:'fim',id:'b',rotulo:'Rodando um comando',ms:5,ok:false,saida:erro},{agora:106});
 registrarPasso(estado,conversa,{tipo:'modelo',fase:'fim',id:'modelo-1',ms:3,entrada:2,saida:900,cacheLido:70000},{agora:107}); registrarPasso(estado,conversa,{tipo:'resumo',ms:10,chamadas:1,entrada:2,saida:900,cacheLido:70000},{agora:108}); registrarPasso(estado,conversa,{tipo:'fim'},{agora:110});
 const r=await (await fetch(`${url}/api/agente/turnos?conversa=${conversa}`,{headers})).json();
 assert.deepEqual(r.turnos.map(x=>[x.desde,x.fim,x.eventos.map(e=>e.tipo)]),[[100,110,['inicio','passo','passo','modelo','resumo','fim']]]);
 // `saida` no modelo e no resumo são os tokens de saída: ficam.
 assert.deepEqual(r.turnos[0].eventos.slice(3,5).map(e=>e.saida),[900,900]);
 assert.equal('saida' in r.turnos[0].eventos[1],false);
 // O erro: o fim da saída (o motor já guardou só os últimos 4 KB): as últimas 40 linhas, começando com … porque foi cortado.
 const saida=r.turnos[0].eventos[2].saida;
 assert.ok(saida.startsWith('…')); assert.ok(saida.endsWith('linha 59 '+'x'.repeat(20))); assert.equal(saida.split('\n').length,40); assert.ok(saida.startsWith('…linha 20 ')); assert.ok(Buffer.byteLength(saida)<=4096+3);
});

test('turnos de conversa do Telegram: vêm da sessão do gateway só quando o id da conversa, refeito, bate com ela', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const {registrarPasso}=await import('../../ops/agente/passos.mjs'); const {idDaConversa}=await import('../../ops/canal/historico.mjs');
 const estado=await mkdtemp(join(tmpdir(),'estado-')); t.after(()=>rm(estado, { recursive:true,force:true, maxRetries: 9, retryDelay: 50 }));
 const conversa=idDaConversa('ana','sess-tg-1',0,'telegram'), outra=idDaConversa('ana','sess-tg-2',0,'telegram');
 const {url,sessao}=await subir(t,raiz,'uma-senha',undefined,{estadoOpenClaw:estado}); const headers=await sessao();
 for (const s of ['sess-tg-1','sess-tg-2']) { registrarPasso(estado,s,{tipo:'inicio'},{agora:1}); registrarPasso(estado,s,{tipo:'fim'},{agora:2}); }
 const ok=await (await fetch(`${url}/api/agente/turnos?conversa=${conversa}&sessao=sess-tg-1&canal=telegram`,{headers})).json();
 assert.equal(ok.turnos.length,1);
 // A sessão de outra conversa não passa, nem com o id desta.
 assert.equal((await fetch(`${url}/api/agente/turnos?conversa=${conversa}&sessao=sess-tg-2&canal=telegram`,{headers})).status,404);
 assert.equal((await fetch(`${url}/api/agente/turnos?conversa=${outra}&sessao=sess-tg-1&canal=telegram`,{headers})).status,404);
 assert.equal((await fetch(`${url}/api/agente/turnos?conversa=${conversa}&sessao=sess-tg-1&canal=email`,{headers})).status,404);
 assert.equal((await fetch(`${url}/api/agente/turnos?conversa=${conversa}&sessao=../x&canal=telegram`,{headers})).status,404);
});

test('aprovações: só o dono logado vê e decide os pedidos do perfil dele; o sino lista os pendentes de todas as conversas', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const {conferir,registroEmMemoria}=await import('../../ops/aprovacao/aprovacao.mjs'); const estado=registroEmMemoria();
 const c1='11111111-2222-3333-4444-555555555555', c2='66666666-7777-8888-9999-000000000000', clique={toolName:'playwright__browser_click',params:{element:'Enviar',ref:'e1'}};
 const daAna=(await conferir(estado,{agente:'ana',chave:'k1',sessao:c1,canal:'telegram',destino:{chat:'123456'},...clique})).aprovacao;
 await conferir(estado,{agente:'ana',chave:'k2',sessao:c2,...clique,params:{element:'Comprar',ref:'e2'}});
 const daBia=(await conferir(estado,{agente:'bia',chave:'k3',sessao:c1,...clique})).aprovacao;
 const {url,sessao}=await subir(t,raiz,'uma-senha',()=>Date.now(),{aprovacoes:estado}); const headers=await sessao();
 assert.equal((await fetch(`${url}/api/aprovacoes?conversa=${c1}`)).status,401);
 assert.equal((await fetch(`${url}/api/aprovacoes/pendentes`)).status,401);
 assert.equal((await fetch(`${url}/api/aprovacoes?conversa=../x`,{headers})).status,400);
 const lista=await (await fetch(`${url}/api/aprovacoes?conversa=${c1}`,{headers})).json();
 assert.deepEqual(lista.aprovacoes.map(a=>a.id),[daAna.id]); assert.ok(!JSON.stringify(lista).includes('5551999')); assert.equal(lista.aprovacoes[0].hash,undefined);
 const sino=await (await fetch(`${url}/api/aprovacoes/pendentes`,{headers})).json();
 assert.deepEqual(sino.aprovacoes.map(a=>a.sessao).sort(),[c1,c2]);
 const {csrf}=await (await fetch(`${url}/api/agente`,{headers})).json();
 const decidir=(dados,cab={'x-painel-csrf':csrf})=>fetch(`${url}/api/aprovacoes/decidir`,{method:'POST',headers:{...headers,'content-type':'application/json',...cab},body:JSON.stringify(dados)});
 assert.equal((await decidir({id:daAna.id,decisao:'aceitar'},{})).status,403);
 assert.equal((await decidir({id:daBia.id,decisao:'aceitar'})).status,409);
 assert.equal((await decidir({id:daAna.id,decisao:'talvez'})).status,409);
 const ok=await decidir({id:daAna.id,decisao:'aceitar'}); assert.equal(ok.status,200); assert.equal((await ok.json()).aprovacao.estado,'aceito');
 const de_novo=await decidir({id:daAna.id,decisao:'recusar'}); assert.equal(de_novo.status,409); assert.equal((await de_novo.json()).aprovacao.estado,'aceito');
 assert.equal((await (await fetch(`${url}/api/aprovacoes/pendentes`,{headers})).json()).aprovacoes.length,1);
});

test('aprovações: decidir pedido do Telegram retoma o agente uma vez; painel e rotina não', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const {conferir,registroEmMemoria}=await import('../../ops/aprovacao/aprovacao.mjs'); const estado=registroEmMemoria();
 const clique=n=>({toolName:'playwright__browser_click',params:{element:'Enviar '+n,ref:'e'+n}}), chave='agent:ana:telegram:direct:123456';
 const zap=(await conferir(estado,{agente:'ana',chave,sessao:null,canal:'telegram',destino:{chat:'123456'},...clique(1)})).aprovacao;
 const zap2=(await conferir(estado,{agente:'ana',chave,sessao:null,canal:'telegram',destino:{chat:'123456'},...clique(4)})).aprovacao;
 const painel=(await conferir(estado,{agente:'ana',chave:'k2',sessao:'11111111-2222-3333-4444-555555555555',...clique(2)})).aprovacao;
 const rotina=(await conferir(estado,{agente:'ana',chave:'k3',sessao:null,canal:'telegram',cron:'c1',...clique(3)})).aprovacao;
 const chamadas=[]; const retomar=async(r,d)=>{chamadas.push([r.id,d]);};
 const {url,sessao}=await subir(t,raiz,'uma-senha',()=>Date.now(),{aprovacoes:estado,retomar}); const headers=await sessao();
 const {csrf}=await (await fetch(`${url}/api/agente`,{headers})).json();
 const decidir=(dados)=>fetch(`${url}/api/aprovacoes/decidir`,{method:'POST',headers:{...headers,'content-type':'application/json','x-painel-csrf':csrf},body:JSON.stringify(dados)});
 const sino=await (await fetch(`${url}/api/aprovacoes/pendentes`,{headers})).json();
 assert.deepEqual(sino.aprovacoes.map(a=>a.caminho).sort(),['painel','rotina','telegram','telegram']); assert.ok(!JSON.stringify(sino).includes('123456'));
 assert.equal((await decidir({id:painel.id,decisao:'aceitar'})).status,200);
 assert.equal((await decidir({id:rotina.id,decisao:'recusar'})).status,200);
 assert.deepEqual(chamadas,[]);
 assert.equal((await decidir({id:zap.id,decisao:'aceitar'})).status,200);
 assert.equal((await decidir({id:zap.id,decisao:'recusar'})).status,409);
 assert.equal((await decidir({id:zap2.id,decisao:'recusar'})).status,200);
 assert.deepEqual(chamadas,[[zap.id,'aceitar'],[zap2.id,'recusar']]);
});

test('aprovações: a conversa do Telegram mostra os pedidos do zap do dono dentro da janela dela, e só eles', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const {conferir,registroEmMemoria}=await import('../../ops/aprovacao/aprovacao.mjs'); const estado=registroEmMemoria();
 const z1='aaaaaaaa-2222-3333-4444-555555555555', z2='bbbbbbbb-2222-3333-4444-555555555555', p1='cccccccc-2222-3333-4444-555555555555', clique={toolName:'playwright__browser_click',params:{element:'Enviar',ref:'e1'}};
 const t0=Date.now(), conversas=await conversasFalsas();
 conversas.linhas.set(z1,{id:z1,pessoa:'ana',canal:'telegram',criada:t0-3600_000,mensagens:[]});
 conversas.linhas.set(z2,{id:z2,pessoa:'ana',canal:'telegram',criada:t0-1800_000,mensagens:[]});
 conversas.linhas.set(p1,{id:p1,pessoa:'ana',canal:'painel',criada:t0-3600_000,mensagens:[]});
 // Cada pedido nasce "agora"; o relógio do registro anda para ele cair na janela de cada conversa.
 const velho=(await conferir(estado,{agente:'ana',chave:'agent:ana:telegram:direct:123457',sessao:'sessao-do-zap',canal:'telegram',destino:{chat:'123457'},...clique},t0-2400_000)).aprovacao;
 const novo=(await conferir(estado,{agente:'ana',chave:'agent:ana:telegram:direct:123457',sessao:'sessao-do-zap',canal:'telegram',destino:{chat:'123457'},...clique,params:{element:'Comprar',ref:'e2'}},t0-600_000)).aprovacao;
 await conferir(estado,{agente:'bia',chave:'agent:bia:telegram:direct:123458',sessao:'s2',canal:'telegram',destino:{chat:'123458'},...clique},t0-2400_000);
 const {url,sessao}=await subir(t,raiz,'uma-senha',()=>Date.now(),{aprovacoes:estado,conversas}); const headers=await sessao();
 const ids=async c=>(await (await fetch(`${url}/api/aprovacoes?conversa=${c}`,{headers})).json()).aprovacoes;
 assert.deepEqual((await ids(z1)).map(a=>a.id),[velho.id]);
 assert.deepEqual((await ids(z2)).map(a=>a.id),[novo.id]);
 assert.equal((await ids(z2))[0].caminho,'telegram');
 assert.deepEqual(await ids(p1),[]);
});

test('aprovações: a conversa do WhatsApp mostra os pedidos do WhatsApp e não os do Telegram da mesma janela, e o contrário', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const {conferir,registroEmMemoria}=await import('../../ops/aprovacao/aprovacao.mjs'); const estado=registroEmMemoria();
 const w='aaaaaaaa-2222-3333-4444-555555555555', tg='bbbbbbbb-2222-3333-4444-555555555555', clique={toolName:'playwright__browser_click',params:{element:'Enviar',ref:'e1'}};
 const t0=Date.now(), conversas=await conversasFalsas();
 conversas.linhas.set(w,{id:w,pessoa:'ana',canal:'whatsapp',criada:t0-3600_000,mensagens:[]});
 conversas.linhas.set(tg,{id:tg,pessoa:'ana',canal:'telegram',criada:t0-3600_000,mensagens:[]});
 const doZap=(await conferir(estado,{agente:'ana',chave:'agent:ana:whatsapp:direct:+5551900000001',sessao:'sessao-zap',canal:'whatsapp',destino:{chat:'+5551900000001'},...clique},t0-2400_000)).aprovacao;
 const doTelegram=(await conferir(estado,{agente:'ana',chave:'agent:ana:telegram:direct:123457',sessao:'sessao-tg',canal:'telegram',destino:{chat:'123457'},...clique},t0-2400_000)).aprovacao;
 const {url,sessao}=await subir(t,raiz,'uma-senha',()=>Date.now(),{aprovacoes:estado,conversas}); const headers=await sessao();
 const ids=async c=>(await (await fetch(`${url}/api/aprovacoes?conversa=${c}`,{headers})).json()).aprovacoes;
 assert.deepEqual((await ids(w)).map(a=>[a.id,a.caminho]),[[doZap.id,'whatsapp']]);
 assert.deepEqual((await ids(tg)).map(a=>[a.id,a.caminho]),[[doTelegram.id,'telegram']]);
});

test('login por pessoa: senha scrypt do perfil dono, sessão leva a pessoa, PAINEL_SENHA antigo sai e o bloqueio é por usuário', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true},bia:{dono:true},caio:{}}); await writeFile(join(raiz,'.env'),'x');
 const {definirSenha}=await import('../../ops/pessoas/senha.mjs'); definirSenha(raiz,'ana','senha-da-ana-123'); definirSenha(raiz,'bia','senha-da-bia-123');
 let relogio=agora; const {url,entrar}=await subir(t,raiz,'senha-antiga',()=>relogio);
 // Com senhas.json, o login antigo não entra mais.
 assert.equal((await entrar('dono','senha-antiga')).status,401);
 const daAna=await entrar('ana','senha-da-ana-123'); assert.equal(daAna.status,303);
 const headers={cookie:daAna.headers.get('set-cookie').split(';')[0]};
 assert.equal((await (await fetch(url+'/api/agente',{headers})).json()).agente.dono,'ana');
 const daBia=await entrar('BIA','senha-da-bia-123'); assert.equal(daBia.status,303);
 assert.equal((await (await fetch(url+'/api/agente',{headers:{cookie:daBia.headers.get('set-cookie').split(';')[0]}})).json()).agente.dono,'bia');
 for(const [u,s] of [['caio','senha-da-ana-123'],['ana','senha-da-bia-123'],['zed','x']]) assert.equal((await entrar(u,s)).status,401,u);
 // Cinco erros da ana travam a ana por um minuto, não a bia.
 for(let i=0;i<5;i++) await entrar('ana','errada');
 assert.equal((await entrar('ana','senha-da-ana-123')).status,429);
 assert.equal((await entrar('bia','senha-da-bia-123')).status,303);
 relogio+=60001; assert.equal((await entrar('ana','senha-da-ana-123')).status,303);
 // Vinte erros do mesmo IP, espalhados entre usuários, travam o IP.
 for(let i=0;i<20;i++) await entrar(`u${i}`,'errada');
 assert.equal((await entrar('bia','senha-da-bia-123')).status,429);
 // Quem deixa de ser dono perde a sessão no próximo pedido que precisa do perfil.
 await gravar(relativo.pessoas,{ana:{},bia:{dono:true}});
 assert.equal((await (await fetch(url+'/api/agente',{headers})).json()).agente.disponivel,false);
});

test('sem senhas.json e sem PAINEL_SENHA o painel não sobe; só com senhas.json, sobe', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}});
 const {criarServidor}=await import('./server.mjs'); assert.throws(()=>criarServidor({raiz}),/senha obrigatória/);
 const {definirSenha}=await import('../../ops/pessoas/senha.mjs'); definirSenha(raiz,'ana','senha-da-ana-123');
 assert.doesNotThrow(()=>criarServidor({raiz}));
});

test('túnel: com PAINEL_DOMINIO aceita a origem pública, cookie Secure e Strict, IP do CF-Connecting-IP; sem ele o cabeçalho é ignorado', async t => {
 const {raiz}=await fixture(t);
 const {entrar}=await subir(t,raiz,'uma-senha',undefined,{env:{PAINEL_DOMINIO:'Painel.Exemplo.com.br'}});
 const pub={origin:'https://painel.exemplo.com.br','cf-connecting-ip':'203.0.113.7'};
 const ok=await entrar('dono','uma-senha',pub); assert.equal(ok.status,303);
 const biscoito=ok.headers.get('set-cookie'); assert.match(biscoito,/; Secure/); assert.match(biscoito,/SameSite=Lax/);
 assert.equal((await entrar('dono','uma-senha',{origin:'http://painel.exemplo.com.br'})).status,403);
 assert.equal((await entrar('dono','uma-senha',{origin:'https://outro.exemplo.com.br'})).status,403);
 // Cada IP de fora conta à parte: vinte erros vindos de IPs diferentes não travam o IP do túnel.
 for(let i=0;i<20;i++) await entrar(`u${i}`,'errada',{...pub,'cf-connecting-ip':`198.51.100.${i}`});
 assert.equal((await entrar('dono','uma-senha',pub)).status,303);
 for(let i=0;i<20;i++) await entrar(`v${i}`,'errada',pub);
 assert.equal((await entrar('dono','uma-senha',pub)).status,429);
 assert.equal((await entrar('dono','uma-senha',{...pub,'cf-connecting-ip':'203.0.113.8'})).status,303);
 // Sem túnel configurado, o cabeçalho não muda o IP: os erros caem todos no mesmo.
 const {raiz:outra}=await fixture(t); const local=await subir(t,outra,'uma-senha');
 for(let i=0;i<20;i++) await local.entrar(`u${i}`,'errada',{'cf-connecting-ip':`198.51.100.${i}`});
 assert.equal((await local.entrar('dono','uma-senha',{'cf-connecting-ip':'203.0.113.9'})).status,429);
 assert.equal((await local.entrar('dono','uma-senha',{origin:'https://painel.exemplo.com.br'})).status,403);
});

test('passos ao vivo: a conversa fica de quem a usou primeiro; outra pessoa não lê nem escreve nela', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true},bia:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const {definirSenha}=await import('../../ops/pessoas/senha.mjs'); definirSenha(raiz,'ana','senha-da-ana-123'); definirSenha(raiz,'bia','senha-da-bia-123');
 const estado=await mkdtemp(join(tmpdir(),'estado-')); t.after(()=>rm(estado, { recursive:true,force:true, maxRetries: 9, retryDelay: 50 }));
 const {url,entrar}=await subir(t,raiz,undefined,undefined,{estadoOpenClaw:estado,agente:(await import('./agente.mjs')).criarAgente({raiz,perguntar:async()=>'oi',env:{}})});
 const sessao=async(u,s)=>({cookie:(await entrar(u,s)).headers.get('set-cookie').split(';')[0]});
 const ana=await sessao('ana','senha-da-ana-123'), bia=await sessao('bia','senha-da-bia-123');
 const conversa='11111111-2222-3333-4444-555555555555';
 assert.equal((await fetch(`${url}/api/agente/passos?conversa=${conversa}&desde=-1`,{headers:ana})).status,200);
 assert.equal((await fetch(`${url}/api/agente/passos?conversa=${conversa.toUpperCase()}&desde=-1`,{headers:bia})).status,404);
 const {csrf}=await (await fetch(`${url}/api/agente`,{headers:bia})).json();
 const msg=await fetch(`${url}/api/agente/mensagem`,{method:'POST',headers:{...bia,'content-type':'application/json','x-painel-csrf':csrf},body:JSON.stringify({texto:'oi',conversa})});
 assert.equal(msg.status,404);
 const {csrf:daAna}=await (await fetch(`${url}/api/agente`,{headers:ana})).json();
 const minha=await fetch(`${url}/api/agente/mensagem`,{method:'POST',headers:{...ana,'content-type':'application/json','x-painel-csrf':daAna},body:JSON.stringify({texto:'oi',conversa})});
 assert.equal(minha.status,200);
});

// O banco de verdade fica nos testes de ops/empresa/conversas.mjs; aqui as rotas usam um falso em memória com a mesma validação.
async function conversasFalsas() {
 const {validar,renomear}=await import('../../ops/empresa/conversas.mjs'); const linhas=new Map();
 // O renomear de verdade (validação e 404), sobre as linhas da memória.
 const naMemoria={consultar:async(sql,[id,p,titulo])=>{const c=linhas.get(id); if(c?.pessoa!==p) return {rows:[]}; c.titulo=titulo; c.tituloProprio=true; return {rows:[{titulo}]};}};
 const nao=()=>Object.assign(new Error('Conversa não encontrada.'),{status:404});
 return {linhas,
  listar:async p=>[...linhas.values()].filter(c=>c.pessoa===p&&!c.oculta).map(c=>({id:c.id,titulo:c.titulo,projeto:c.projeto??undefined,canal:c.canal,mensagens:c.mensagens})),
  salvar:async(p,e)=>{const c=validar(e),antes=linhas.get(c.id); if(antes&&(antes.pessoa!==p||antes.canal!=='painel')) throw nao(); linhas.set(c.id,{id:c.id,pessoa:p,canal:'painel',titulo:c.titulo,projeto:c.projeto,oculta:false,mensagens:c.linhas.map(l=>({...l.dados,role:l.papel,texto:l.texto}))}); return {id:c.id};},
  registrar:async(p,e)=>{const c=validar(e),antes=linhas.get(c.id); if(antes&&(antes.pessoa!==p||antes.canal!=='painel')) return null; const m=c.linhas.map(l=>({...l.dados,role:l.papel,texto:l.texto})); if(antes){antes.oculta=false;antes.mensagens.push(...m);} else linhas.set(c.id,{id:c.id,pessoa:p,canal:'painel',titulo:c.linhas[0]?.texto??'',projeto:c.projeto,oculta:false,mensagens:m}); return {id:c.id};},
  renomear:async(p,id,titulo)=>renomear(naMemoria,p,id,titulo),
  ocultar:async(p,ids)=>{let n=0; for(const id of ids) {const c=linhas.get(id); if(c?.pessoa===p){c.oculta=true;n++;}} return {ocultas:n};},
  donaDe:async id=>linhas.get(id)?.pessoa??null,
  janelaDoZap:async(p,id)=>{const c=linhas.get(id); if(c?.pessoa!==p||!['telegram','whatsapp'].includes(c.canal)) return null; const depois=[...linhas.values()].filter(x=>x.pessoa===p&&x.canal===c.canal&&x.criada>c.criada).map(x=>x.criada); return {criada:c.criada,proxima:depois.length?Math.min(...depois):null,canal:c.canal};}};
}

test('conversas: cada pessoa lista, grava e esconde só as dela; a dona no banco vale para passos e mensagem', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true},bia:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const {definirSenha}=await import('../../ops/pessoas/senha.mjs'); definirSenha(raiz,'ana','senha-da-ana-123'); definirSenha(raiz,'bia','senha-da-bia-123');
 const estado=await mkdtemp(join(tmpdir(),'estado-')); t.after(()=>rm(estado, { recursive:true,force:true, maxRetries: 9, retryDelay: 50 }));
 const conversas=await conversasFalsas();
 const {url,entrar}=await subir(t,raiz,undefined,undefined,{estadoOpenClaw:estado,conversas});
 const sessao=async(u,s)=>{const headers={cookie:(await entrar(u,s)).headers.get('set-cookie').split(';')[0]}; const {csrf}=await (await fetch(`${url}/api/agente`,{headers})).json(); return {headers,csrf};};
 const ana=await sessao('ana','senha-da-ana-123'), bia=await sessao('bia','senha-da-bia-123');
 const post=(quem,rota,corpo,extra={})=>fetch(url+rota,{method:'POST',headers:{...quem.headers,'content-type':'application/json','x-painel-csrf':quem.csrf,...extra},body:JSON.stringify(corpo)});
 const id='11111111-2222-3333-4444-555555555555';
 assert.equal((await fetch(`${url}/api/conversas`)).status,401);
 assert.equal((await post(ana,'/api/conversas/salvar',{id,mensagens:[]},{'x-painel-csrf':'x'})).status,403);
 assert.equal((await post(ana,'/api/conversas/salvar',{id:'x',mensagens:[]})).status,400);
 const msgs=[{role:'user',texto:'oi'},{role:'assistant',texto:'olá',passos:[{rotulo:'Lendo',ms:3,ok:true}]}];
 assert.equal((await post(ana,'/api/conversas/salvar',{id,titulo:'oi',mensagens:msgs})).status,200);
 const daAna=await (await fetch(`${url}/api/conversas`,{headers:ana.headers})).json();
 assert.deepEqual(daAna.conversas.map(c=>c.id),[id]); assert.deepEqual(daAna.conversas[0].mensagens,msgs);
 assert.deepEqual((await (await fetch(`${url}/api/conversas`,{headers:bia.headers})).json()).conversas,[]);
 assert.equal((await post(bia,'/api/conversas/salvar',{id,titulo:'tomada',mensagens:[]})).status,404);
 // A dona vem do banco, não de quem pediu primeiro neste processo.
 assert.equal((await fetch(`${url}/api/agente/passos?conversa=${id}&desde=-1`,{headers:bia.headers})).status,404);
 assert.equal((await post(bia,'/api/agente/mensagem',{texto:'oi',conversa:id})).status,404);
 assert.equal((await fetch(`${url}/api/agente/passos?conversa=${id}&desde=-1`,{headers:ana.headers})).status,200);
 // Corpo grande (100 mensagens com passos) passa dos 256 KB das outras rotas.
 const longa=Array.from({length:100},(_,i)=>({role:i%2?'assistant':'user',texto:'x'.repeat(3000)}));
 assert.equal((await post(ana,'/api/conversas/salvar',{id,titulo:'longa',mensagens:longa})).status,200);
 assert.equal((await post(bia,'/api/conversas/ocultar',{ids:[id]})).status,200); assert.equal(conversas.linhas.get(id).oculta,false);
 assert.deepEqual(await (await post(ana,'/api/conversas/ocultar',{ids:[id]})).json(),{ocultas:1});
 assert.deepEqual((await (await fetch(`${url}/api/conversas`,{headers:ana.headers})).json()).conversas,[]);
});

// Só dono entra no painel (senha.mjs); a outra dona não renomeia a conversa que não é dela.
test('conversas: renomear com CSRF, só a conversa da pessoa; título vazio ou longo é recusado', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true},bia:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const {definirSenha}=await import('../../ops/pessoas/senha.mjs'); definirSenha(raiz,'ana','senha-da-ana-123'); definirSenha(raiz,'bia','senha-da-bia-123');
 const conversas=await conversasFalsas();
 const {url,entrar}=await subir(t,raiz,undefined,undefined,{conversas});
 const sessao=async(u,s)=>{const headers={cookie:(await entrar(u,s)).headers.get('set-cookie').split(';')[0]}; const {csrf}=await (await fetch(`${url}/api/agente`,{headers})).json(); return {headers,csrf};};
 const ana=await sessao('ana','senha-da-ana-123'), bia=await sessao('bia','senha-da-bia-123');
 const post=(quem,corpo,extra={})=>fetch(url+'/api/conversas/renomear',{method:'POST',headers:{...quem.headers,'content-type':'application/json','x-painel-csrf':quem.csrf,...extra},body:JSON.stringify(corpo)});
 const id='11111111-2222-3333-4444-555555555555', outra='99999999-2222-3333-4444-555555555555';
 assert.equal((await fetch(`${url}/api/conversas/renomear`,{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,401);
 await conversas.salvar('ana',{id,titulo:'oi',mensagens:[{role:'user',texto:'oi'}]});
 assert.equal((await post(ana,{id,titulo:'Fechamento'},{'x-painel-csrf':'x'})).status,403);
 assert.equal((await post(bia,{id,titulo:'Tomada'})).status,404);
 for (const titulo of ['', '   ', 'x'.repeat(81), 3]) assert.equal((await post(ana,{id,titulo})).status,400,JSON.stringify(titulo));
 assert.equal((await post(ana,{id:'x',titulo:'a'})).status,400);
 assert.equal((await post(ana,{id:outra,titulo:'a'})).status,404);
 const r=await post(ana,{id,titulo:'  Fechamento   de novembro '});
 assert.equal(r.status,200); assert.deepEqual(await r.json(),{id,titulo:'Fechamento de novembro'});
 assert.equal(conversas.linhas.get(id).titulo,'Fechamento de novembro');
});

test('conversas: o servidor grava a troca assim que o agente responde, sem depender do navegador', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const conversas=await conversasFalsas();
 const agente=(await import('./agente.mjs')).criarAgente({raiz,perguntar:async()=>({texto:'Abri o vídeo.',custo:0.02,modelo:'deepseek/deepseek-chat'}),env:{}});
 const {url,sessao}=await subir(t,raiz,'uma-senha',undefined,{conversas,agente}); const headers=await sessao();
 const {csrf}=await (await fetch(url+'/api/agente',{headers})).json();
 const id='11111111-2222-3333-4444-555555555555';
 const r=await fetch(url+'/api/agente/mensagem',{method:'POST',headers:{...headers,'content-type':'application/json','x-painel-csrf':csrf},body:JSON.stringify({texto:'abra um vídeo',conversa:id})});
 assert.equal(r.status,200);
 const c=conversas.linhas.get(id);
 assert.equal(c.pessoa,'ana');
 assert.deepEqual(c.mensagens.map(m=>[m.role,m.texto]),[['user','abra um vídeo'],['assistant','Abri o vídeo.']]);
 assert.equal(c.mensagens[1].custo,0.02);
});

test('conversas: sem banco configurado a rota responde 503 com a frase, sem gravar em outro lugar', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); await writeFile(join(raiz,'.env'),'x'); const {url,sessao}=await subir(t,raiz,'uma-senha',undefined,{env:{}}); const headers=await sessao();
 const r=await fetch(`${url}/api/conversas`,{headers}); assert.equal(r.status,503); assert.match((await r.json()).erro,/Banco/);
});

test('cache: arquivo com o ?v= dele fica guardado, versão velha não; imagem sem ?v= guarda um dia com ETag e 304', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); const {url,sessao}=await subir(t,raiz,'uma-senha'); const headers=await sessao();
 const html=await (await fetch(url+'/',{headers})).text();
 const [,v]=/src="\/equipe\.js\?v=([0-9a-f]{12})"/.exec(html);
 assert.equal((await fetch(`${url}/equipe.js?v=${v}`,{headers})).headers.get('cache-control'),'private, max-age=31536000, immutable');
 assert.equal((await fetch(`${url}/equipe.js?v=000000000000`,{headers})).headers.get('cache-control'),'no-store');
 // O módulo servido cita os filhos cada um com a sua versão.
 const js=await (await fetch(`${url}/equipe.js?v=${v}`,{headers})).text();
 const filhos=[...js.matchAll(/'(\/[a-z-]+\.mjs)\?v=([0-9a-f]{12})'/g)];
 assert.ok(filhos.length>=3); assert.ok(new Set(filhos.map(f=>f[2])).size>1,'cada filho com a sua versão');
 for(const [,e,n] of filhos) assert.match((await fetch(`${url}${e}?v=${n}`,{headers})).headers.get('cache-control'),/immutable/,e);
 const img=await fetch(url+'/personagens/revy.png',{headers});
 assert.equal(img.status,200); assert.equal(img.headers.get('cache-control'),'private, max-age=86400, stale-while-revalidate=604800');
 const etag=img.headers.get('etag'); assert.match(etag,/^"[0-9a-f]{32}"$/);
 const de=await fetch(url+'/personagens/revy.png',{headers:{...headers,'if-none-match':etag}}); assert.equal(de.status,304); assert.equal((await de.arrayBuffer()).byteLength,0);
 assert.equal((await fetch(url+'/personagens/revy.png',{headers:{...headers,'if-none-match':'"outro"'}})).status,200);
 assert.equal((await fetch(url+'/personagens/revy.png',{redirect:'manual'})).status,302,'imagem do painel segue pedindo sessão');
 const api=await fetch(url+'/api/agente',{headers}); assert.equal(api.headers.get('etag'),null); assert.notEqual(api.headers.get('cache-control'),'private, max-age=86400, stale-while-revalidate=604800');
});
test('push: manifest, ícones e service worker sem login; chave e inscrição só com sessão e CSRF', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const chamadas=[]; const push={chavePublica:()=>'CHAVE',inscrever:async(p,d)=>{chamadas.push(['inscrever',p,d.endpoint]);return {inscrito:true};},remover:async()=>({removido:true}),marcarPresenca:async(p)=>{chamadas.push(['presenca',p]);},avisar:async()=>0,avisosDesde:async(p,desde)=>{chamadas.push(['avisos',p,desde]);return {ultimo:'7',avisos:[]};}};
 const {url,sessao}=await subir(t,raiz,'uma-senha',undefined,{push}); const headers=await sessao();
 for(const p of ['/manifest.webmanifest','/sw.js','/icone-192.png','/icone-512.png','/icone-mascara.png','/icone-apple.png','/favicon.svg']) assert.equal((await fetch(url+p)).status,200,p);
 assert.match((await fetch(url+'/manifest.webmanifest')).headers.get('content-type'),/manifest\+json/);
 assert.equal((await fetch(url+'/api/push')).status,401);
 assert.equal((await (await fetch(url+'/api/push',{headers})).json()).chave,'CHAVE');
 const {csrf}=await (await fetch(url+'/api/agente',{headers})).json();
 const post=(rota,corpo,cab={'x-painel-csrf':csrf})=>fetch(url+rota,{method:'POST',headers:{...headers,'content-type':'application/json',...cab},body:JSON.stringify(corpo)});
 assert.equal((await post('/api/push/inscrever',{endpoint:'https://x/1'},{})).status,403);
 assert.equal((await post('/api/push/inscrever',{endpoint:'https://x/1'})).status,200);
 assert.equal((await post('/api/push/presenca',{})).status,200);
 // O app de desktop busca os avisos com a sessão; sem sessão não vê nada.
 assert.equal((await fetch(url+'/api/push/avisos?desde=3')).status,401);
 const avisos=await fetch(url+'/api/push/avisos?desde=3',{headers}); assert.equal(avisos.headers.get('cache-control'),'no-store'); assert.deepEqual(await avisos.json(),{ultimo:'7',avisos:[]});
 assert.deepEqual(chamadas,[['inscrever','ana','https://x/1'],['presenca','ana'],['avisos','ana','3']]);
});

test('rede de casa: PAINEL_HOST valida o IP e o login por IP da LAN funciona em http, sem Secure, com CSRF só para o próprio Host', async t => {
 const {hospedeDoPainel}=await import('./server.mjs');
 assert.equal(hospedeDoPainel({}),'127.0.0.1'); assert.equal(hospedeDoPainel({PAINEL_HOST:' '}),'127.0.0.1');
 assert.equal(hospedeDoPainel({PAINEL_HOST:'0.0.0.0'}),'0.0.0.0'); assert.equal(hospedeDoPainel({PAINEL_HOST:'192.168.0.10'}),'192.168.0.10');
 assert.throws(()=>hospedeDoPainel({PAINEL_HOST:'painel.local; x'}),/PAINEL_HOST/);
 // Com o domínio público (túnel), o painel só pode escutar em loopback: aberto na rede, passaria por fora do Access.
 assert.equal(hospedeDoPainel({PAINEL_DOMINIO:'gustavobrain.exemplo.com.br'}),'127.0.0.1'); assert.equal(hospedeDoPainel({PAINEL_DOMINIO:'x.com.br',PAINEL_HOST:'127.0.0.1'}),'127.0.0.1'); assert.equal(hospedeDoPainel({PAINEL_DOMINIO:'x.com.br',PAINEL_HOST:'::1'}),'::1');
 assert.throws(()=>hospedeDoPainel({PAINEL_DOMINIO:'x.com.br',PAINEL_HOST:'0.0.0.0'}),/PAINEL_DOMINIO/); assert.throws(()=>hospedeDoPainel({PAINEL_DOMINIO:'x.com.br',PAINEL_HOST:'192.168.0.10'}),/PAINEL_DOMINIO/);
 // No container, quem limita ao próprio computador é a porta do compose: em loopback, ela não chegaria ao painel.
 assert.equal(hospedeDoPainel({PAINEL_DOMINIO:'x.com.br',PAINEL_HOST:'0.0.0.0',BRAIN_SUPERVISOR:'docker'}),'0.0.0.0');
 const {raiz}=await fixture(t); const {url}=await subir(t,raiz,'uma-senha');
 const {request}=await import('node:http'); const porta=new URL(url).port;
 const post=(headers)=>new Promise((ok,erro)=>{const r=request({host:'127.0.0.1',port:porta,path:'/entrar',method:'POST',headers:{'content-type':'application/x-www-form-urlencoded',...headers}},res=>{res.resume();res.on('end',()=>ok(res));});r.on('error',erro);r.end('usuario=dono&senha=uma-senha');});
 const lan='192.168.0.10:8787';
 const ok=await post({host:lan,origin:'http://'+lan}); assert.equal(ok.statusCode,303);
 const biscoito=ok.headers['set-cookie'][0]; assert.doesNotMatch(biscoito,/Secure/); assert.match(biscoito,/HttpOnly; SameSite=Lax/);
 assert.equal((await post({host:lan,origin:'http://192.168.0.99:8787'})).statusCode,403);
 assert.equal((await post({host:lan,origin:'https://evil.invalid'})).statusCode,403);
});
test('WhatsApp volta ao painel só pela página /whatsapp: o html cru e a rota solta seguem em 404', async t => {
 const {raiz}=await fixture(t); const {url,sessao}=await subir(t,raiz,'uma-senha'); const headers=await sessao();
 for(const caminho of ['/whatsapp.html','/api/whatsapp']) assert.equal((await fetch(url+caminho,{headers})).status,404,caminho);
 assert.equal((await fetch(url+'/whatsapp',{headers})).status,200);
});
test('/api/telegram: só o dono; conectado vem do getMe injetado, em cache, sem token na resposta', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true,telegram:{id:700700700}}}); await writeFile(join(raiz,'.env'),'x');
 const {definirSenha}=await import('../../ops/pessoas/senha.mjs'); definirSenha(raiz,'ana','senha-da-ana-123');
 await writeFile(join(raiz,relativo.cronsLog),JSON.stringify({quando:'2026-10-09T09:00:00.000Z',id:'a',entregue:true})+'\n');
 const pedidos=[]; const buscarTelegram=async url=>{pedidos.push(url); return {ok:true,status:200,json:async()=>({ok:true,result:{username:'gustavo_bot'}})};};
 const {url,entrar}=await subir(t,raiz,undefined,undefined,{env:{TELEGRAM_BOT_TOKEN:'1:SEGREDO_TG'},buscarTelegram});
 const cabecalho={cookie:(await entrar('ana','senha-da-ana-123')).headers.get('set-cookie').split(';')[0]};
 assert.equal((await fetch(url+'/api/telegram')).status,401);
 const dona=await fetch(url+'/api/telegram',{headers:cabecalho});
 assert.equal(dona.status,200);
 const corpo=await dona.text(); assert.ok(!corpo.includes('SEGREDO_TG'));
 assert.deepEqual(JSON.parse(corpo),{conectado:true,bot:'gustavo_bot',ultimoEnvio:'2026-10-09T09:00:00.000Z'});
 await fetch(url+'/api/telegram',{headers:cabecalho});
 assert.equal(pedidos.length,1,'getMe fica em cache');
 // Quem deixou de ser dono depois de entrar não vê mais o canal.
 await gravar(relativo.pessoas,{ana:{telegram:{id:700700700}}});
 const colaboradora=await fetch(url+'/api/telegram',{headers:cabecalho});
 assert.equal(colaboradora.status,403);
 assert.ok(!(await colaboradora.text()).includes('gustavo_bot'));
});

test('avisos do sino: lista sem sessão é 401; com sessão traz rotina, lembrete e alerta; marcar lidos zera o contador', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 registrarAviso(raiz,{tipo:'rotina',titulo:'Resumo',texto:'42 horas'}); registrarAviso(raiz,{tipo:'alerta',titulo:'Timer parado'});
 const {url,sessao}=await subir(t,raiz,'uma-senha'); const headers=await sessao();
 assert.equal((await fetch(url+'/api/avisos')).status,401);
 const antes=await (await fetch(url+'/api/avisos',{headers})).json(); assert.equal(antes.novos,2); assert.deepEqual(antes.avisos.map(a=>a.tipo).sort(),['alerta','rotina']);
 const {csrf}=await (await fetch(url+'/api/agente',{headers})).json();
 assert.equal((await fetch(url+'/api/avisos/lidos',{method:'POST',headers:{...headers,'content-type':'application/json'},body:'{}'})).status,403);
 assert.equal((await fetch(url+'/api/avisos/lidos',{method:'POST',headers:{...headers,'content-type':'application/json','x-painel-csrf':csrf},body:'{}'})).status,200);
 assert.equal((await (await fetch(url+'/api/avisos',{headers})).json()).novos,0);
});

test('avisos do sino: colaboradora logada recebe 403 nas duas rotas; o dono recebe 200', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true},bia:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const {definirSenha}=await import('../../ops/pessoas/senha.mjs'); definirSenha(raiz,'ana','senha-da-ana-123'); definirSenha(raiz,'bia','senha-da-bia-123');
 registrarAviso(raiz,{tipo:'alerta',titulo:'Timer parado'});
 const {url,entrar}=await subir(t,raiz,undefined);
 const com=async(u,s)=>{const headers={cookie:(await entrar(u,s)).headers.get('set-cookie').split(';')[0]}; const {csrf}=await (await fetch(`${url}/api/agente`,{headers})).json(); return {headers,csrf};};
 const post=({headers,csrf})=>fetch(url+'/api/avisos/lidos',{method:'POST',headers:{...headers,'content-type':'application/json','x-painel-csrf':csrf},body:'{}'});
 const ana=await com('ana','senha-da-ana-123'), bia=await com('bia','senha-da-bia-123');
 // Só dono entra no painel; a sessão de quem perdeu o papel depois do login não pode ler os avisos.
 await gravar(relativo.pessoas,{ana:{dono:true},bia:{}});
 assert.equal((await fetch(url+'/api/avisos',{headers:bia.headers})).status,403);
 assert.equal((await post(bia)).status,403);
 assert.equal((await fetch(url+'/api/avisos',{headers:ana.headers})).status,200);
 assert.equal((await post(ana)).status,200);
});
test('sino: dispensar e desfazer pedem sessão do dono e CSRF, validam os itens e valem para a próxima leitura', async t => {
 const {dispensadosEmMemoria}=await import('../../ops/operacao/sino-dispensados.mjs');
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const sino=dispensadosEmMemoria(); const {url,sessao}=await subir(t,raiz,'uma-senha',undefined,{sino}); const headers=await sessao();
 assert.equal((await fetch(url+'/api/sino/dispensados')).status,401);
 const {csrf}=await (await fetch(url+'/api/agente',{headers})).json();
 const post=(rota,corpo,extra={})=>fetch(url+rota,{method:'POST',headers:{...headers,'content-type':'application/json','x-painel-csrf':csrf,...extra},body:JSON.stringify(corpo)});
 const itens=[{chave:'prosp-1',versao:'2026-12-01T10:00:00.000Z'},{chave:'aviso-a1',versao:'1'}];
 assert.equal((await post('/api/sino/dispensar',{itens},{'x-painel-csrf':'outro'})).status,403);
 assert.equal((await fetch(url+'/api/sino/dispensar',{method:'POST',headers:{cookie:'x','content-type':'application/json','x-painel-csrf':csrf},body:JSON.stringify({itens})})).status,401);
 for (const ruim of [{},{itens:[]},{itens:[{chave:'a b',versao:'1'}]},{itens:[{chave:'prosp-1'}]},{itens:'prosp-1'}]) assert.equal((await post('/api/sino/dispensar',ruim)).status,400,JSON.stringify(ruim));
 assert.equal((await post('/api/sino/dispensar',{itens})).status,200);
 const lido=await fetch(url+'/api/sino/dispensados',{headers}); assert.equal(lido.headers.get('cache-control'),'no-store');
 assert.deepEqual((await lido.json()).dispensados,itens);
 assert.equal((await post('/api/sino/desfazer',{chaves:['nao valida']})).status,400);
 assert.equal((await post('/api/sino/desfazer',{chaves:['prosp-1']})).status,200);
 assert.deepEqual((await (await fetch(url+'/api/sino/dispensados',{headers})).json()).dispensados,[itens[1]]);
});
test('sino: quem deixou de ser dono recebe 403 ao ler, dispensar e desfazer', async t => {
 const {dispensadosEmMemoria}=await import('../../ops/operacao/sino-dispensados.mjs');
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true},bia:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const {definirSenha}=await import('../../ops/pessoas/senha.mjs'); definirSenha(raiz,'bia','senha-da-bia-123');
 const sino=dispensadosEmMemoria(); const {url,entrar}=await subir(t,raiz,undefined,undefined,{sino});
 const headers={cookie:(await entrar('bia','senha-da-bia-123')).headers.get('set-cookie').split(';')[0]}; const {csrf}=await (await fetch(`${url}/api/agente`,{headers})).json();
 await gravar(relativo.pessoas,{ana:{dono:true},bia:{}});
 const post=(rota,corpo)=>fetch(url+rota,{method:'POST',headers:{...headers,'content-type':'application/json','x-painel-csrf':csrf},body:JSON.stringify(corpo)});
 {const r=await fetch(url+'/api/sino/dispensados',{headers}); assert.equal(r.status,403,await r.text());}
 assert.equal((await post('/api/sino/dispensar',{itens:[{chave:'prosp-1',versao:'1'}]})).status,403);
 assert.equal((await post('/api/sino/desfazer',{chaves:['prosp-1']})).status,403);
 assert.deepEqual(await sino.listar('bia'),[]);
});
test('/ abre a Equipe e o mapa mora em /mapa', async t=>{
 const {raiz}=await fixture(t); const {url,sessao}=await subir(t,raiz,'uma-senha'); const headers=await sessao();
 const mapa=await fetch(url+'/mapa',{headers}); assert.equal(mapa.status,200); assert.ok((await mapa.text()).includes('id="mapa"'));
 const equipe=await (await fetch(url+'/',{headers})).text(); assert.ok(equipe.includes('id="t-equipe"')); assert.ok(!equipe.includes('<!--trilho-->')); assert.ok(!equipe.includes('id="mapa"'));
 assert.equal((await fetch(url+'/conexoes',{headers})).status,200);
 assert.ok(equipe.indexOf('/ir-ao-mapa.js')>0&&equipe.indexOf('/ir-ao-mapa.js')<equipe.indexOf('stylesheet'),'redirecionamento de hash antes do CSS');
 const regras=await (await fetch(url+'/especulacao.json',{headers})).json(); assert.ok(regras.prerender[0].where.and[1].not.href_matches.includes('/mapa\\?fila*'));
});
test('links antigos /#secao caem em /mapa#secao e /#conexoes em /conexoes', async t=>{
 const {encontrarChrome}=await import('../../ops/arquivos/arquivos.mjs'); const CHROME=encontrarChrome(); if(!CHROME) return t.skip('sem Chrome');
 const {chromium}=await import('playwright'); const {raiz}=await fixture(t); const {url,sessao}=await subir(t,raiz,'uma-senha'); const {cookie}=await sessao();
 const navegador=await chromium.launch({executablePath:CHROME,headless:true}); t.after(()=>navegador.close());
 const contexto=await navegador.newContext(); await contexto.addCookies([{name:cookie.split('=')[0],value:cookie.split('=').slice(1).join('='),url}]); const p=await contexto.newPage();
 await p.goto(url+'/#skills'); await p.waitForURL(url+'/mapa#skills'); await p.locator('#painel.on').waitFor(); assert.equal(await p.locator('#painel.on').count(),1);
 await p.goto(url+'/#conexoes'); await p.waitForURL(url+'/conexoes'); await p.goto(url+'/'); assert.equal(await p.locator('#t-equipe').count(),1);
});
test('snapshot leva os agentes do dono com as contas que usam e o nome do centro', async t => {
 const {snapshot} = await import('./estado.mjs'); const {raiz,gravar}=await fixture(t);
 await gravar(relativo.pessoas,{ana:{dono:true}}); await gravar(relativo.integracoes,{composio:{url:'${COMPOSIO_URL}',tools:['NOME_EXATO']}});
 await gravar('config/agentes.json',{agentes:{financas:{nome:'Finanças',personagem:'x',faz:'f',modelo:'m',contas:['github','conta-sumida'],criadoEm:'2026-12-01T00:00:00Z'}}});
 const e=await snapshot({raiz,agora,buscar,pessoa:'ana'}); assert.equal(e.centro,'Ana');
 assert.deepEqual(e.agentes.map(a=>a.id),['revy','financas']);
 assert.ok(e.agentes[0].contas.length > 0 && e.agentes[0].contas.every(c=>e.conexoes.some(f=>f.id===c))); // a Revy usa as próprias contas, como os outros
 assert.ok(e.agentes[1].contas.every(c=>e.conexoes.some(f=>f.id===c)));
});
test('registro de agentes quebrado: snapshot sem agentes, o resto segue', async t => {
 const {snapshot} = await import('./estado.mjs'); const {raiz,gravar}=await fixture(t);
 await gravar('config/agentes.json','{'); const e=await snapshot({raiz,agora,buscar,pessoa:'ana'});
 assert.ok(!('agentes' in e)); assert.equal(e.pessoas[0].id,'ana');
});
test('snapshot leva o agente da rotina quando o cron tem um', async t => {
 const {snapshot} = await import('./estado.mjs'); const {raiz,gravar}=await fixture(t);
 await gravar(relativo.crons,[{id:'a',pessoa:'ana',horario:'0 8 * * *',agente:'financas'},{id:'b',pessoa:'ana',horario:'0 8 * * *'}]);
 const e=await snapshot({raiz,agora,buscar}); assert.equal(e.crons[0].agente,'financas'); assert.ok(!('agente' in e.crons[1]));
});

test('aprovações: pedido de colaborador sobe para o dono, e decidir retoma a conversa de quem pediu (não o retomar do canal)', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{gustavo:{dono:true},ana:{agentes:['financas']}}); await writeFile(join(raiz,'.env'),'x');
 const {conferir,registroEmMemoria}=await import('../../ops/aprovacao/aprovacao.mjs'); const estado=registroEmMemoria();
 const envio={toolName:'composio__GMAIL_SEND_EMAIL',params:{recipient_email:'joao@x.com',subject:'Oi',body:'x'}};
 const dela=(await conferir(estado,{agente:'ana--financas',chave:'k1',sessao:'11111111-2222-3333-4444-555555555555',...envio,aprovador:'gustavo'})).aprovacao;
 const chamadas=[], canal=[];
 const {url,sessao}=await subir(t,raiz,'uma-senha',()=>Date.now(),{aprovacoes:estado,retomar:async(r)=>{canal.push(r.id);},retomarColaborador:async(r,d)=>{chamadas.push([r.id,d]);}}); const headers=await sessao();
 const {csrf}=await (await fetch(`${url}/api/agente`,{headers})).json();
 const sino=await (await fetch(`${url}/api/aprovacoes/pendentes`,{headers})).json();
 assert.deepEqual(sino.aprovacoes.map(a=>[a.id,a.aprovador,a.pessoa]),[[dela.id,'gustavo','ana']]);
 // A tela mostra as pessoas pelo nome (nomeDe), não pelo id.
 assert.deepEqual(sino.aprovacoes.map(a=>[a.pessoaNome,a.aprovadorNome]),[['Ana','Gustavo']]);
 const decidir=(dados)=>fetch(`${url}/api/aprovacoes/decidir`,{method:'POST',headers:{...headers,'content-type':'application/json','x-painel-csrf':csrf},body:JSON.stringify(dados)});
 assert.equal((await decidir({id:dela.id,decisao:'aceitar'})).status,200);
 await new Promise(r=>setTimeout(r,20));
 assert.deepEqual(chamadas,[[dela.id,'aceitar']]); assert.deepEqual(canal,[]);
});

test('aprovações: pedido do agente do dono (com conversa, sem aprovador) decide por POST e retoma a conversa, não o retomar do canal', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{gustavo:{dono:true},ana:{agentes:['financas']}}); await writeFile(join(raiz,'.env'),'x');
 const {conferir,registroEmMemoria}=await import('../../ops/aprovacao/aprovacao.mjs'); const estado=registroEmMemoria();
 const envio={toolName:'composio__GMAIL_SEND_EMAIL',params:{recipient_email:'joao@x.com',subject:'Oi',body:'x'}};
 const dele=(await conferir(estado,{agente:'gustavo--financas',chave:'11111111-2222-3333-4444-555555555555',sessao:'11111111-2222-3333-4444-555555555555',...envio,conversa:'agent:gustavo:telegram:direct:555',canal:'telegram',destino:{chat:'555'}})).aprovacao;
 const chamadas=[], canal=[];
 const {url,sessao}=await subir(t,raiz,'uma-senha',()=>Date.now(),{aprovacoes:estado,retomar:async(r)=>{canal.push(r.id);},retomarColaborador:async(r,d)=>{chamadas.push([r.id,d]);}}); const headers=await sessao();
 const {csrf}=await (await fetch(`${url}/api/agente`,{headers})).json();
 const sino=await (await fetch(`${url}/api/aprovacoes/pendentes`,{headers})).json();
 assert.deepEqual(sino.aprovacoes.map(a=>[a.id,a.caminho,a.aprovador]),[[dele.id,'delegado',null]]);
 assert.ok(!JSON.stringify(sino).includes('agent:gustavo:telegram'));
 const decidir=(dados)=>fetch(`${url}/api/aprovacoes/decidir`,{method:'POST',headers:{...headers,'content-type':'application/json','x-painel-csrf':csrf},body:JSON.stringify(dados)});
 assert.equal((await decidir({id:dele.id,decisao:'aceitar'})).status,200);
 await new Promise(r=>setTimeout(r,20));
 assert.deepEqual(chamadas,[[dele.id,'aceitar']]); assert.deepEqual(canal,[]);
});

test('aprovações: pedido do Claude Code só decide, sem retomar canal nem colaborador', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{gustavo:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const {conferir,registroEmMemoria}=await import('../../ops/aprovacao/aprovacao.mjs'); const estado=registroEmMemoria();
 const sessaoCC='11111111-2222-3333-4444-555555555555';
 const pedido=(await conferir(estado,{agente:'gustavo--claude-code',chave:`claude-code:${sessaoCC}`,sessao:sessaoCC,toolName:'composio__GMAIL_SEND_EMAIL',params:{recipient_email:'joao@x.com',subject:'Oi',body:'x'},canal:'claude-code'})).aprovacao;
 const chamadas=[], canal=[];
 const {url,sessao}=await subir(t,raiz,'uma-senha',()=>Date.now(),{aprovacoes:estado,retomar:async(r)=>{canal.push(r.id);},retomarColaborador:async(r,d)=>{chamadas.push([r.id,d]);}}); const headers=await sessao();
 const {csrf}=await (await fetch(`${url}/api/agente`,{headers})).json();
 const sino=await (await fetch(`${url}/api/aprovacoes/pendentes`,{headers})).json();
 assert.deepEqual(sino.aprovacoes.map(a=>[a.id,a.caminho]),[[pedido.id,'claude-code']]);
 const decidir=(dados)=>fetch(`${url}/api/aprovacoes/decidir`,{method:'POST',headers:{...headers,'content-type':'application/json','x-painel-csrf':csrf},body:JSON.stringify(dados)});
 const r=await decidir({id:pedido.id,decisao:'aceitar'}); assert.equal(r.status,200); assert.equal((await r.json()).aprovacao.estado,'aceito');
 await new Promise(r=>setTimeout(r,20));
 assert.deepEqual(chamadas,[]); assert.deepEqual(canal,[]);
});

test('aprovações: o painel escolhe o evento do review só da lista fechada; fora dela é COMMENT, e pedido que não é review ignora o campo', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{gustavo:{dono:true}}); await writeFile(join(raiz,'.env'),'x');
 const {conferir,registroEmMemoria,pedidoDeReview}=await import('../../ops/aprovacao/aprovacao.mjs'); const estado=registroEmMemoria();
 const rev=n=>({...pedidoDeReview({cron:{id:'r1'},pessoa:'gustavo',slug:'acme/app',numero:n,autor:'ana',url:`https://github.com/acme/app/pull/${n}`,reviewId:40+n,cabeca:'a'.repeat(40),assinatura:'b',comentarios:[],texto:'aviso'},Date.now())});
 const casos=[['APPROVE','APPROVE'],['REQUEST_CHANGES','REQUEST_CHANGES'],['COMMENT','COMMENT'],[undefined,'COMMENT'],['approve','COMMENT'],['DISMISS','COMMENT'],['APPROVE -f x=1','COMMENT'],[['APPROVE'],'COMMENT'],[{evento:'APPROVE'},'COMMENT'],[7,'COMMENT'],[null,'COMMENT']];
 const pedidos=casos.map((_,i)=>rev(100+i)); for(const p of pedidos) await estado.gravar(p);
 const comum=(await conferir(estado,{agente:'gustavo',chave:'k9',sessao:'11111111-2222-3333-4444-555555555555',toolName:'playwright__browser_click',params:{element:'Enviar',ref:'e1'}})).aprovacao;
 const recusa=rev(200); await estado.gravar(recusa);
 const {url,sessao}=await subir(t,raiz,'uma-senha',()=>Date.now(),{aprovacoes:estado}); const headers=await sessao();
 const {csrf}=await (await fetch(`${url}/api/agente`,{headers})).json();
 const decidir=(dados)=>fetch(`${url}/api/aprovacoes/decidir`,{method:'POST',headers:{...headers,'content-type':'application/json','x-painel-csrf':csrf},body:JSON.stringify(dados)});
 for(const [i,[dado,grava]] of casos.entries()){
  const r=await decidir({id:pedidos[i].id,decisao:'aceitar',evento:dado}); assert.equal(r.status,200,JSON.stringify(dado));
  assert.equal((await estado.ler(pedidos[i].id)).review.evento,grava,JSON.stringify(dado));
 }
 assert.equal((await decidir({id:recusa.id,decisao:'recusar',evento:'APPROVE'})).status,200);
 assert.equal((await estado.ler(recusa.id)).review.evento,undefined);
 assert.equal((await decidir({id:comum.id,decisao:'aceitar',evento:'APPROVE'})).status,200);
 const salvo=await estado.ler(comum.id); assert.equal(salvo.estado,'aceito'); assert.equal(salvo.review,undefined); assert.equal(salvo.evento,undefined);
});

test('snapshot: o modelo só aparece ligado com a chave do provedor ou com o Claude logado', async t => {
 const {snapshot} = await import('./estado.mjs'); const {raiz,gravar}=await fixture(t); await gravar(relErros('2026-10'),'');
 const modelo=async o=>(await snapshot({raiz,agora,buscar,...o})).conexoes.find(c=>c.id==='modelo');
 const sem=await modelo({ambiente:{}}); assert.equal(sem.estado,'não configurado'); assert.equal(sem.modelo,null);
 const com=await modelo({ambiente:{OPENCODE_API_KEY:'k'}}); assert.equal(com.estado,'configurado'); assert.match(com.modelo,/deepseek/);
 const claude=await modelo({ambiente:{},claudeLogado:true}); assert.equal(claude.estado,'configurado'); assert.equal(claude.modelo,'claude-code');
});

test('arquivo com o ?v= de agora sai comprimido quando o navegador aceita; página e API seguem inteiras', async t => {
 const {raiz,gravar}=await fixture(t); await gravar(relativo.pessoas,{ana:{dono:true}}); const {url,sessao}=await subir(t,raiz,'uma-senha'); const headers=await sessao();
 const pagina=await fetch(url+'/',{headers:{...headers,'accept-encoding':'br, gzip'}}); assert.equal(pagina.headers.get('content-encoding'),null);
 const [,v]=/src="\/trilho\.js\?v=([0-9a-f]{12})"/.exec(await pagina.text()), alvo=`${url}/trilho.js?v=${v}`;
 const pedir=(forma,e=alvo)=>fetch(e,{headers:{...headers,'accept-encoding':forma}});
 const inteiro=await pedir('identity'); assert.equal(inteiro.headers.get('content-encoding'),null); const texto=await inteiro.text();
 for(const forma of ['br','gzip']){const r=await pedir(forma); assert.equal(r.headers.get('content-encoding'),forma); assert.equal(r.headers.get('vary'),'Accept-Encoding'); assert.match(r.headers.get('cache-control'),/immutable/); assert.equal(await r.text(),texto);}
 assert.equal((await pedir('br',url+'/trilho.js?v=000000000000')).headers.get('content-encoding'),null,'versão que não é a de agora não entra no guardado');
 assert.equal((await pedir('br',url+'/api/agente')).headers.get('content-encoding'),null);
});
