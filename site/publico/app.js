import { atividadePara, errosPara, rotinasDoAgente } from './vista.mjs';
import { iconeFonte, marcaFonte } from './galaxia.mjs';
import { criarMapa, VISTAS } from './mapa.mjs';
import { chipDoModelo, dolar, nomeDoModelo } from './modelos-ui.js';
import { criarLigarApp } from './ligar-app.mjs';
import { criarContasDoApp } from './contas-app.mjs';
import { avatarHtml, ajustarAvatares } from './personagens.mjs';

const $ = id => document.getElementById(id);
let estado, selecionado = null, secao = null, anterior = new Set(), ocupado = false, assinatura = '';
const mapa = criarMapa($('mapa'), { aoSelecionar: (item, tipo) => item ? selecionar(item, tipo, false) : limparSelecao(false) });
const COR_ESTADO = { ok: 'var(--green)', atencao: 'var(--amber)', problema: 'var(--red)', 'sem-informacao': 'var(--muted)' };
const COR_TIPO = { pessoa: 'var(--claro)', cron: 'var(--amber)', skill: 'var(--green)', fonte: 'var(--cyan)' };

function elemento(tag,texto,classe) {
  const n=document.createElement(tag);if(texto!==undefined)n.textContent=texto;if(classe)n.className=classe;return n;
}
function icone(id) {
  const n=document.createElementNS('http://www.w3.org/2000/svg','svg');
  n.setAttribute('viewBox','0 0 24 24');n.setAttribute('aria-hidden','true');n.classList.add('inline-icon');n.innerHTML=iconeFonte(id);return n;
}
// Pastilha de uma fonte ou provedor: a marca preenchida quando existe, senão o ícone de traço do sistema.
function pastilha(id,modelo,classe,imagem) {
  const marca=marcaFonte(id,modelo,imagem),chip=elemento('span',undefined,'brand-chip'+(marca?.clara?' light':'')+(classe?' '+classe:''));
  if(!marca){chip.append(icone(id));return chip;}
  const n=document.createElementNS('http://www.w3.org/2000/svg','svg');
  n.setAttribute('viewBox',marca.vb);n.setAttribute('aria-hidden','true');n.innerHTML=marca.miolo;chip.append(n);return chip;
}
function hora(v) {
  return v?new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(v)):'Sem registro';
}
function campos(campos) {
  const lista=elemento('dl');for(const [nome,valor] of campos)lista.append(elemento('dt',nome),elemento('dd',String(valor)));return lista;
}
function nomePessoa(id) {return estado.pessoas.find(p=>p.id===id)?.nome || id;}
// O perfil em foco: a pessoa escolhida, ou a dona do cron escolhido. Filtra rotinas, erros e atividade.
function pessoaSelecionada() {
  if(!selecionado)return null;
  if(selecionado.tipo==='pessoa')return selecionado.agente?null:selecionado.id;   // agente não é pessoa: erros e atividade não trazem o agente, ficam sem filtro
  return selecionado.tipo==='cron'?estado.crons.find(c=>c.id===selecionado.id)?.pessoa??null:null;
}
// O agente em foco: só com agentes no estado, o escolhido no anel. Filtra as rotinas (o agente de cada uma está no estado).
function agenteSelecionado() {return estado.agentes&&selecionado?.tipo==='pessoa'&&selecionado.agente?selecionado.id:null;}
function itemSelecionado() {
  if(!selecionado)return null;
  return {fonte:estado.conexoes,cron:estado.crons,skill:estado.skills,pessoa:selecionado.agente?estado.agentes:estado.pessoas}[selecionado.tipo]?.find(i=>i.id===selecionado.id)||null;
}
const falhou=(item)=>item.estado==='falha recente'||item.resultado==='falha';
const relogio=v=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'}).format(new Date(v));
const quantos=(n,um,varios)=>`${new Intl.NumberFormat('pt-BR').format(n)} ${n===1?um:varios}`;
const frase=t=>t?t[0].toUpperCase()+t.slice(1):'';
// Os valores do dia são pequenos (US$ 0,018 de 0,50): abaixo de dez centavos entram três casas.
function dinheiro(v,moeda='USD') {
  if(v>0&&v<0.0005)return 'menos de '+dinheiro(0.001,moeda);
  const casas=v>0&&v<0.1?3:2;
  return new Intl.NumberFormat('pt-BR',{style:'currency',currency:moeda,minimumFractionDigits:casas,maximumFractionDigits:casas}).format(v);
}
const NOMES_PROVEDOR={'opencode-go':'OpenCode Go',opencode:'OpenCode',deepseek:'DeepSeek'};
const PAPEIS={principal:'Principal',reserva:'Reserva',outro:'Fora da configuração'};

// Ficha do nó escolhido, no canto do mapa.
function desenharDetalhe(item,tipo) {
  const d=$('detalhe');d.replaceChildren();
  $('tipo-selecao').textContent={fonte:'Fonte do escritório',cron:'Tarefa agendada',skill:'Repertório do agente',pessoa:item.personagem?'Agente':'Perfil da pessoa'}[tipo];
  const titulo=elemento('h3');
  if(tipo==='pessoa'&&item.personagem){const av=elemento('span');av.innerHTML=avatarHtml(item,96,'deco');ajustarAvatares(av);titulo.append(av.firstElementChild);}   // avatarHtml escapa o nome
  else if(tipo==='pessoa')titulo.append(elemento('span',item.nome[0],'avatar'));
  else if(tipo==='fonte')titulo.append(pastilha(item.id,item.modelo,item.estado==='não configurado'?'off':'',item.marca));
  else {const p=elemento('i',undefined,'ponto');p.style.setProperty('--c',falhou(item)?'var(--red)':COR_TIPO[tipo]);titulo.append(p);}
  titulo.append(elemento('span',item.nome||item.id));d.append(titulo);
  if(tipo==='pessoa'&&item.personagem)d.append(elemento('p',item.faz||'Sem descrição.'));
  else if(tipo==='pessoa') {
    d.append(elemento('p',item.papel==='dono'?'Perfil do dono do escritório.':'Perfil de colaborador do escritório.'),campos([
      ['Última atividade',hora(item.ultimaAtividade)],['Eventos recentes',item.eventosRecentes],
      ['Falhas em 24h',item.falhasRecentes],['Crons',item.crons],
      ['Telegram',item.telegram?'Configurado; sem medição':'Não configurado'],
    ]),elemento('p','Contagens dos registros disponíveis. Sem medição de presença online.'));
  }
  if(tipo==='fonte'&&item.navegador)d.append((formNavegador??=criarNavegador()).atualizar(item));
  else if(tipo==='fonte') {
    if(item.nota)d.append(elemento('p',item.nota));
    d.append(elemento('p',item.estado==='falha recente'?'Há falha registrada nas últimas 24 horas. Confira a configuração e o serviço.':'A configuração local não comprova acesso ao serviço.'));
    d.append(campos([['Estado',item.estado],['Verificação',item.medicao],...(item.modelo?[['Modelo',item.modelo]]:[])]));
    if(item.toolkit&&item.contas)d.append(contasDoApp(item));
    if(item.coleta)d.append(coletaDoApp(item));
    if(['composio','oauth'].includes(item.remocao?.tipo))d.append(ferramentasDoApp(item));
  }
  if(tipo==='cron')d.append(campos([['Pessoa',nomePessoa(item.pessoa)],['Quando',item.quando||item.horario||'Inválido'],['Próxima',item.status==='desligada'?'Desligada, não roda':item.proxima?hora(item.proxima):'Fora dos próximos 7 dias'],['Última',hora(item.ultima)],['Resultado',item.resultado],['Estado',item.status]]));
  if(tipo==='cron')d.append(oQueFaz(item));
  if(tipo==='cron'&&item.liberar?.length)d.append(liberarNaRotina(item));
  if(tipo==='skill')d.append(elemento('p',item.descricao));
  const acoes=elemento('div',undefined,'acoes');
  if(tipo==='skill') {
    const abrir=elemento('a','Abrir Markdown e chat','acao pri');abrir.href=`/skill?skill=${encodeURIComponent(item.id)}`;acoes.append(abrir);
  }
  if(tipo==='fonte'&&item.id==='modelo') {
    const abrir=elemento('a','Escolher modelo na conversa','acao pri');abrir.href='/conversa';acoes.append(abrir);
  }
  if(tipo==='pessoa'&&item.personagem){
    const conversar=elemento('a','Conversar','acao pri'),configurar=elemento('a','Configurar','acao');
    conversar.href=`/conversa?agente=${encodeURIComponent(item.id)}`;configurar.href=`/agente?id=${encodeURIComponent(item.id)}`;acoes.append(conversar,configurar);
  }
  if(tipo==='pessoa')for(const cron of (estado.agentes?rotinasDoAgente(estado,item.id):estado.crons.filter(c=>c.pessoa===item.id))) {
    const b=elemento('button',cron.id,'acao');b.type='button';b.addEventListener('click',()=>selecionar(cron,'cron'));acoes.append(b);
  }
    if(tipo==='skill'||tipo==='cron'){const b=elemento('button',tipo==='skill'?'Apagar skill':'Apagar rotina','acao perigo');b.type='button';b.addEventListener('click',()=>pedirApagar(item,tipo));acoes.append(b);}
  if(tipo==='fonte'&&item.removivel){const r=removerConexao(item,true);acoes.append(r.gatilho);d.append(acoes,r.area);}else d.append(acoes);
}
// Apagar pede confirmação num pop-up: diz o que some e que não tem volta.
function pedirApagar(item,tipo) {
  const d=$('apagar'),nome=item.nome||item.id,skill=tipo==='skill';
  $('apagar-titulo').textContent=skill?`Apagar a skill ${nome}?`:`Apagar a rotina ${nome}?`;
  $('apagar-texto').textContent=skill?'Você vai apagar esta skill e isso é irreversível. O agente deixa de saber fazer esta tarefa para todo o escritório.':'Você vai apagar esta rotina e isso é irreversível. Ela para de rodar e ninguém mais recebe o que ela mandava.';
  $('apagar-erro').textContent='';$('apagar-sim').textContent=skill?'Apagar skill':'Apagar rotina';$('apagar-sim').disabled=false;
  $('apagar-sim').onclick=async()=>{
    $('apagar-sim').disabled=true;$('apagar-sim').textContent='Apagando…';
    try{await api(skill?'/api/skills/remover':'/api/rotinas/remover',skill?{skill:item.id}:{id:item.id});d.close();limparSelecao();await atualizar();}
    catch(e){$('apagar-erro').textContent=e.message||'Não foi possível apagar. Tente de novo.';$('apagar-sim').disabled=false;$('apagar-sim').textContent=skill?'Apagar skill':'Apagar rotina';}
  };
  d.showModal();$('apagar-nao').focus();
}
$('apagar-nao').addEventListener('click',()=>$('apagar').close());
// Clique fora da caixa (no fundo escuro) fecha, como o Cancelar.
$('apagar').addEventListener('click',e=>{const r=$('apagar').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('apagar').close();});
// O pedido, quem recebe e as ações da rotina: não vêm no /api/estado, a ficha busca à parte.
const SIM_DA_ACAO={nao:'passa direto',liberada:'passa sem "sim" para quem já recebeu; destinatário novo pergunta'};
function oQueFaz(item) {
  const caixa=elemento('div',undefined,'rotina-faz');caixa.append(elemento('p','Carregando o que esta rotina faz…'));
  fetch('/api/rotinas/'+encodeURIComponent(item.id),{cache:'no-store'}).then(async r=>{
    if(r.status===401){location.href='/entrar';return;}
    const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.erro);
    const partes=[elemento('h4','O que faz'),elemento('p',j.pedido,'pedido'),
      elemento('h4','Quem recebe'),elemento('p',j.enviaPara.length?j.enviaPara.join(', '):'Só '+nomePessoa(item.pessoa)+', que pediu.')];
    if(j.projeto)partes.push(elemento('h4','Projeto'),elemento('p',j.projeto));
    partes.push(elemento('h4','Ações com efeito'));
    if(!j.acoes.length)partes.push(elemento('p','Nenhuma: só lê e responde. Qualquer ação fica de fora e vira "quer liberar?".'));
    else {const ul=elemento('ul');for(const a of j.acoes){const li=elemento('li');li.append(elemento('code',a.tool),' ',elemento('span',SIM_DA_ACAO[a.sim]??`pede "sim" a cada vez (${Math.min(a.aprovadas,5)} de 5 aprovadas)`));if(a.destinatarios?.length)li.append(elemento('span',' · já recebeu: '+a.destinatarios.join(', ')));ul.append(li);}partes.push(ul);}
    if(j.versaoMudou)partes.push(elemento('p','O horário ou o pedido mudou depois da aprovação: as ações ficam puladas até um novo "sim".','aviso'));
    caixa.replaceChildren(...partes);
  }).catch(e=>caixa.replaceChildren(elemento('p',e.message||'Não foi possível ler a rotina.')));
  return caixa;
}
// Ação arriscada com cinco execuções aprovadas: o dono tira o "sim" desta rotina. Clique duplo para confirmar.
function liberarNaRotina(item) {
  const caixa=elemento('div',undefined,'liberar'),msg=elemento('p',undefined,'remover-erro');msg.setAttribute('role','alert');
  caixa.append(elemento('p','Estas ações já tiveram cinco execuções aprovadas. Liberadas, rodam sem pedir "sim".'));
  for(const tool of item.liberar) {
    const b=elemento('button','Liberar '+tool,'acao');b.type='button';
    b.onclick=async()=>{
      if(!b.dataset.confirmar){b.dataset.confirmar='1';b.textContent='Confirmar: '+tool+' sem "sim"';b.classList.add('pri');return;}
      b.disabled=true;msg.textContent='';
      try{await api('/api/rotinas/liberar',{id:item.id,tool});await atualizar();}
      catch(e){msg.textContent=e.message||'Não foi possível liberar.';b.disabled=false;}
    };
    caixa.append(b);
  }
  caixa.append(msg);return caixa;
}
function selecionar(item,tipo,noMapa=true) {
  selecionado={id:item.id,tipo,agente:!!item.personagem};   // pessoa e agente dividem o tipo pessoa; a lista Pessoas não traz agente
  if(noMapa)mapa.selecionar(tipo,item.id);
  desenharDetalhe(item,tipo);$('ficha').classList.add('on');
  renderSecao(false);
}
function limparSelecao(noMapa=true) {
  selecionado=null;if(noMapa)mapa.selecionar(null);
  $('ficha').classList.remove('on');
  renderSecao(false);
}

// O atalho no topo de Rotinas e Skills: abre a conversa já no modo de criação.
function nova(texto,tipo) {
  const p=elemento('p',undefined,'nova'),a=elemento('a',texto,'acao pri');a.href='/conversa?criar='+tipo;a.dataset.k='nova:'+tipo;p.append(a);return p;
}
// Seções: cada uma devolve o resumo do cabeçalho e preenche o corpo do painel lateral.
function lista(itens) {
  const ul=elemento('ul',undefined,'linhas');itens.forEach((li,i)=>{li.style.setProperty('--i',i);ul.append(li);});return ul;
}
let avisoRemocao='';
// Navegador: o token da extensão do Chrome. O formulário é criado uma vez, como o de adicionar fonte:
// a leitura a cada 5 s redesenha a ficha, mas o que se colou fica.
let formNavegador=null;
function criarNavegador() {
  const caixa=elemento('div',undefined,'navegador');
  // Situação no topo: conectado (e se o agente já usa) ou sem token.
  const status=elemento('div',undefined,'nav-status'),marca=elemento('span',undefined,'nav-marca'),textos=elemento('div'),titulo=elemento('strong'),detalhe=elemento('p');
  marca.setAttribute('aria-hidden','true');textos.append(titulo,detalhe);status.append(marca,textos);status.setAttribute('role','status');
  const passos=elemento('ol',undefined,'passos');
  for(const t of ['No Chrome do dono, instale a extensão Playwright Extension (na Chrome Web Store, "Playwright MCP Bridge").','Abra a extensão e copie o token que ela mostra.','Cole o token aqui e salve. Depois reinicie o gateway: o navegador só liga na subida.'])passos.append(elemento('li',t));
  const f=elemento('form',undefined,'fonte-form'),l=elemento('label','Token da extensão'),i=elemento('input'),b=elemento('button','Salvar token','acao pri'),msg=elemento('small');
  i.type='password';i.autocomplete='off';i.spellcheck=false;b.type='submit';msg.setAttribute('role','status');l.append(i);f.append(l,b);
  f.onsubmit=async e=>{e.preventDefault();b.disabled=true;msg.textContent='';
    try{await api('/api/fontes/navegador',{token:i.value});i.value='';msg.textContent='Token salvo. Reinicie o gateway para o navegador valer.';troca.open=false;await atualizar();}
    catch(x){msg.textContent=x.message||'Não foi possível salvar o token.';}
    b.disabled=false;};
  // Com token, os passos e o campo ficam recolhidos em "Trocar token"; sem token, abertos.
  const troca=elemento('details',undefined,'nav-troca'),resumo=elemento('summary','Trocar token');troca.append(resumo,passos,f);
  caixa.append(status,troca,msg);
  let anterior=null;
  const quando=iso=>{const d=new Date(iso);return d.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'})+' às '+d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});};
  return {caixa,atualizar(item){
    const ok=item.estado==='configurado';
    status.className='nav-status '+(ok?(item.ativo?'ativo':'pendente'):'vazio');
    marca.textContent=ok?(item.ativo?'✓':'↻'):'○';
    titulo.textContent=ok?(item.ativo?'Conectado ao Chrome':'Token salvo, falta reiniciar'):'Não conectado';
    const origem=item.salvoEm?'Token salvo em '+quando(item.salvoEm)+'.':item.remocao?'':'Token no .env; salvar aqui passa a valer no lugar dele.';
    detalhe.textContent=ok?(item.ativo?'O agente já usa o seu Chrome pela extensão: abre páginas, lê e clica, e pede o seu "sim" antes de enviar, comprar ou apagar. ':'O gateway ainda está com a configuração de antes. Reinicie o gateway para o agente passar a usar o navegador. ')+origem:'Sem token, o agente não usa o navegador. Siga os passos abaixo.';
    if(ok!==anterior){troca.open=!ok;anterior=ok;}
    resumo.hidden=!ok;
    b.textContent=ok?'Trocar token':'Salvar token';return caixa;}};
}
// Ferramentas de um app conectado (leitura e, na Composio, escrita): uma chave por ferramenta e Salvar. O elemento é guardado por app,
// porque a leitura a cada 5 s redesenha a ficha e o que se marcou não pode se perder.
const painelFerramentas=new Map();
// Chave "Coletar fatos" (Email). Desligar sempre vale; ligar o servidor recusa sem a conta da Empresa escolhida, e a dica aparece sob a chave.
const COLETA_DO_ITEM={email:'email'};
const painelColeta=new Map();
function coletaDoApp(item) {
  const guardado=painelColeta.get(item.id);
  if(guardado){if(!guardado.salvando())guardado.sincronizar(item);return guardado.caixa;}
  let salvando=false,atual=item;
  const caixa=elemento('div',undefined,'ferramentas'),lista=elemento('ul',undefined,'chaves'),li=elemento('li'),l=elemento('label'),c=elemento('input'),
    trilho=elemento('i',undefined,'chave-tr'),msg=elemento('small',undefined,'ferr-msg');
  c.type='checkbox';c.setAttribute('role','switch');msg.setAttribute('role','status');
  const sincronizar=novo=>{atual=novo;c.checked=!!novo.coleta.ligada;c.disabled=!novo.coleta.disponivel&&!c.checked;if(c.disabled&&novo.coleta.dica)msg.textContent=novo.coleta.dica;else if(msg.textContent===dicaAnterior)msg.textContent='';dicaAnterior=novo.coleta.dica;};
  let dicaAnterior=null;sincronizar(item);
  c.addEventListener('change',async()=>{
    const quer=c.checked;salvando=true;c.disabled=true;msg.textContent='';
    try{await api('/api/fontes/coletar',{id:COLETA_DO_ITEM[item.id],ligada:quer});}
    catch(e){c.checked=!quer;msg.textContent=e.message||'Não foi possível salvar.';}
    salvando=false;atual.coleta={...atual.coleta,ligada:c.checked};c.disabled=!atual.coleta.disponivel&&!c.checked;
  });
  l.append(elemento('span','Coletar fatos'),c,trilho);li.append(l);lista.append(li);caixa.append(lista,msg);painelColeta.set(item.id,{caixa,salvando:()=>salvando,sincronizar});return caixa;
}
function ferramentasDoApp(item) {
  const tipo=item.remocao.tipo,id=item.remocao.id,chave=tipo+':'+id;
  if(painelFerramentas.has(chave))return painelFerramentas.get(chave);
  const caixa=elemento('div',undefined,'ferramentas'),titulo=elemento('h4','Ferramentas'),lista=elemento('ul',undefined,'chaves'),
    salvar=elemento('button','Salvar','acao pri'),msg=elemento('small',undefined,'ferr-msg'),pe=elemento('div',undefined,'rodape');
  salvar.type='button';salvar.disabled=true;msg.setAttribute('role','status');pe.append(salvar,msg);caixa.append(titulo,lista,pe);painelFerramentas.set(chave,caixa);
  let original=new Set();const caixas=[];
  const marcadas=()=>caixas.filter(c=>c.checked).map(c=>c.value);
  const mudou=()=>{const m=marcadas();return m.length!==original.size||m.some(t=>!original.has(t));};
  const atualizar=()=>{salvar.disabled=!mudou()||!caixas.some(c=>c.checked);if(mudou())msg.textContent='';};
  lista.append(elemento('li','Lendo as ferramentas…','carregando'));
  api('/api/fontes/ferramentas',{id,tipo}).then(r=>{
    original=new Set(r.ferramentas.filter(f=>f.ligada).map(f=>f.nome));titulo.textContent=`Ferramentas · ${original.size} de ${r.ferramentas.length}`;
    const chave=f=>{
      const li=elemento('li'),l=elemento('label'),c=elemento('input'),trilho=elemento('i',undefined,'chave-tr');
      c.type='checkbox';c.value=f.nome;c.checked=f.ligada;c.setAttribute('role','switch');c.addEventListener('change',atualizar);caixas.push(c);
      l.append(elemento('span',f.titulo),c,trilho);li.append(l);return li;
    };
    // Escrita (Composio) em grupo próprio: na conversa cada uma pede "sim" antes (ops/aprovacao/aprovacao.mjs).
    const ler=r.ferramentas.filter(f=>!f.escrita),fazer=r.ferramentas.filter(f=>f.escrita);
    lista.replaceChildren(...(fazer.length?[elemento('li','Ler','grupo')]:[]),...ler.map(chave),
      ...(fazer.length?[elemento('li','Fazer · o agente pergunta antes de cada uma','grupo'),...fazer.map(chave)]:[]));
    atualizar();
  }).catch(e=>{painelFerramentas.delete(chave);lista.replaceChildren(elemento('li',e.message||'Não foi possível ler as ferramentas.','carregando'));});
  salvar.onclick=async()=>{
    salvar.disabled=true;salvar.textContent='Salvando…';msg.textContent='';
    try{const r=await api('/api/fontes/ligar',{id,tipo,tools:marcadas()});original=new Set(marcadas());titulo.textContent=`Ferramentas · ${r.ligadas} de ${caixas.length}`;msg.textContent='Salvo.';}
    catch(e){msg.textContent=e.message||'Não foi possível salvar.';}
    salvar.textContent='Salvar';atualizar();
  };
  return caixa;
}
// Remover conexão (só fontes ligadas pelo painel): ícone/botão discreto → confirmação inline → aviso no topo da lista.
let fecharConfirmacao=null;
function removerConexao(item,detalhe=false) {
  const nome=item.nome||item.id,t=item.remocao?.tipo,ehComposio=t==='composio';
  const gatilho=elemento('button',detalhe?(t==='navegador'?'Apagar token':'Desconectar'):undefined,detalhe?'remover-texto':'remover-icone');gatilho.type='button';
  if(!detalhe){gatilho.setAttribute('aria-label','Desconectar '+nome);gatilho.title='Desconectar '+nome;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    svg.innerHTML='<path d="m18.8 13.2 1.7-1.7a4 4 0 0 0-5.7-5.7l-1.7 1.7"/><path d="m5.2 10.8-1.7 1.7a4 4 0 0 0 5.7 5.7l1.7-1.7"/><path d="m8.5 8.5-2-2M15.5 15.5l2 2M9 3.5V5.5M3.5 9H5.5M15 18.5v2M18.5 15h2"/>';gatilho.append(svg);}
  else gatilho.setAttribute('aria-label','Desconectar '+nome);
  const area=elemento('div',undefined,'remover'),dentro=elemento('div',undefined,'remover-in'),msg=elemento('p',undefined,'remover-erro');msg.setAttribute('role','alert');
  const texto=elemento('p',t==='navegador'?'Apagar o token do navegador? O agente deixa de usar o Chrome quando o gateway reiniciar.':ehComposio?'O agente deixa de ler '+nome+'. Para voltar, será preciso entrar de novo.':item.id==='composio'?'Remover a Composio? O agente perde Email, Drive e as outras fontes que vêm dela.':'Remover '+nome+'? O agente deixa de ler esta fonte.','remover-txt');
  const ok=elemento('button',ehComposio?'Desconectar':t==='navegador'?'Apagar':'Remover','acao perigo cheio'),nao=elemento('button','Cancelar','acao fantasma'),bts=elemento('div',undefined,'remover-bts');
  ok.type=nao.type='button';bts.append(ok,nao);dentro.append(texto,msg,bts);area.append(dentro);area.inert=true;
  const linhaLi=()=>area.parentElement;
  const abrir=()=>{fecharConfirmacao?.(false);msg.textContent='';area.inert=false;area.classList.add('aberta');if(detalhe)gatilho.parentElement.hidden=true;fecharConfirmacao=fechar;ok.focus({preventScroll:true});};
  const fechar=(foco=true)=>{area.classList.remove('aberta');area.inert=true;if(detalhe)gatilho.parentElement.hidden=false;if(fecharConfirmacao===fechar)fecharConfirmacao=null;if(foco)gatilho.focus();};
  gatilho.onclick=abrir;nao.onclick=()=>fechar();
  area.addEventListener('keydown',e=>{if(e.key==='Escape'&&!ok.disabled){e.stopPropagation();fechar();}});
  ok.onclick=async()=>{ok.disabled=nao.disabled=true;ok.textContent='Desconectando…';msg.textContent='';
    try{const r=await api('/api/fontes/remover',{id:item.remocao?.id??item.id.replaceAll('-','_'),tipo:item.remocao?.tipo});avisoRemocao=r.reiniciar?'Token apagado. Reinicie o gateway para valer.':r.tipo||r.revogado?'Removida.':'Removida. Para cortar o acesso de vez, remova também nas configurações do app.';fecharConfirmacao=null;await atualizar();}
    catch(e){msg.textContent=e.message||'Não foi possível remover.';ok.disabled=nao.disabled=false;ok.textContent=ehComposio?'Desconectar':'Remover';}};
  return {gatilho,area};
}
function linha(item,tipo,texto,status,antes) {
  const li=elemento('li'),abreModelos=tipo==='fonte'&&item.id==='modelo',b=elemento(abreModelos?'a':'button',undefined,'linha');
  if(abreModelos)b.href='/conversa';else b.type='button';b.dataset.k=tipo+':'+item.id;
  const label=elemento('span',undefined,'txt');label.append(elemento('strong',item.nome||item.id),(()=>{const sm=elemento('small',texto);sm.title=texto;return sm;})());
  if(antes)b.append(antes);b.append(label);
  if(status){const s=elemento('span',status,'tag');if(status==='falha recente'||status==='falha')s.style.setProperty('--c','var(--red)');b.append(s);}
  if(!abreModelos)b.addEventListener('click',()=>selecionar(item,tipo));
  b.addEventListener('pointerenter',()=>mapa.passar(tipo,item.id));b.addEventListener('pointerleave',()=>mapa.passar(null));
  b.addEventListener('focus',()=>mapa.passar(tipo,item.id));b.addEventListener('blur',()=>mapa.passar(null));
  li.append(b);if(tipo==='fonte'&&item.removivel){const r=removerConexao(item);li.append(r.gatilho,r.area);}return li;
}
function fixa(conteudo,...resto) {
  const li=elemento('li'),d=elemento('div',undefined,'linha fixa'),t=elemento('span',undefined,'txt');t.append(...conteudo);d.append(t,...resto);li.append(d);return li;
}
const vazio=texto=>elemento('p',texto,'vazio');
function linhaProvedor(p,ultimo) {
  const topo=elemento('div',undefined,'topo');
  topo.append(elemento('strong',NOMES_PROVEDOR[p.id]||p.id),elemento('span',PAPEIS[p.papel]||p.papel,'tag'));
  if(ultimo&&ultimo.modelo===p.modelo){const t=elemento('span','Respondeu por último','tag');t.style.setProperty('--c',p.papel==='reserva'?'var(--amber)':'var(--green)');topo.append(t);}
  const partes=[topo,elemento('small',String(p.modelo||'').split('/').slice(1).join('/')||p.modelo||'Modelo não informado')];
  // Sem saldo, o motivo vai escrito: zero ou traço passariam por medição.
  if(p.estado==='falha')partes.push(elemento('small','Falha na medição: '+(p.falha||'sem detalhe')+'.'));
  else if(p.saldo)partes.push(elemento('small',dinheiro(p.saldo.valor,p.saldo.moeda)+' de saldo.'));
  else partes.push(elemento('small',frase(p.motivo||'sem medição')+'.'));
  if(p.abaixoDoPiso)partes.push(elemento('small',`Abaixo do piso de ${dinheiro(p.piso,p.saldo?.moeda)}.`));
  if(p.quando)partes.push(elemento('small',`Medido às ${relogio(p.quando)}.`));
  const li=fixa(partes);li.firstChild.prepend(pastilha(p.id,null,p.estado==='sem-chave'||p.estado==='sem-medicao'?'off':''));return li;
}
// Cada pessoa no Consumo: quanto gastou hoje contra o teto, quanto foi de cada modelo e, para quem tem teto
// que bloqueia, o Liberar mais. A escolha aberta e o valor digitado sobrevivem à leitura a cada 5 s.
let liberando=null,tetoDigitado='';
function cartaoPessoa(p) {
  const li=elemento('li',undefined,'cp'),topo=elemento('div',undefined,'cp-topo'),nome=nomePessoa(p.id),valor=elemento('span',undefined,'cp-valor'),barra=elemento('div',undefined,'medidor');
  const parte=p.fracao??0,pct=Math.round(parte*100),bloqueado=p.estourou&&p.teto.bloqueia;
  li.classList.toggle('parou',bloqueado);
  topo.append(elemento('span',[...nome][0],'avatar'),elemento('strong',nome));
  if(p.hoje)valor.append(elemento('b',dinheiro(p.hoje.usd)),' de '+dinheiro(p.teto.usdPorDia));else valor.append('Sem leitura');
  topo.append(valor);barra.append(elemento('span'));barra.style.setProperty('--f',Math.min(1,Math.max(parte>0?.015:0,parte)));
  barra.style.setProperty('--c',!p.hoje?'var(--muted)':p.estourou?(p.teto.bloqueia?'var(--red)':'var(--amber)'):parte>=0.8?'var(--amber)':'var(--green)');
  barra.setAttribute('role','meter');barra.setAttribute('aria-valuemin','0');barra.setAttribute('aria-valuemax','100');barra.setAttribute('aria-valuenow',String(Math.min(100,pct)));
  barra.setAttribute('aria-label',p.hoje?`${nome}: ${pct}% do teto de hoje`:`${nome}: sem leitura do uso`);
  li.append(topo,barra);
  const modelos=p.hoje?.porModelo??[];
  if(modelos.length){const m=elemento('div',undefined,'cp-modelos');for(const x of modelos){const c=elemento('span',undefined,'cp-modelo');c.title=quantos(x.respostas,'resposta','respostas');c.append(chipDoModelo(x.modelo),nomeDoModelo(x.modelo),elemento('b',dolar(x.usd)));m.append(c);}li.append(m);}
  else if(p.hoje)li.append(elemento('p','Nada usado hoje.','cp-nada'));
  const pe=elemento('div',undefined,'cp-pe');
  if(bloqueado)pe.append(elemento('span','Parou por hoje','cp-parou'));
  else if(p.teto.extraHoje)pe.append(elemento('span',`${dinheiro(p.teto.extraHoje)} a mais liberado hoje`,'cp-extra'));
  else if(!p.teto.bloqueia)pe.append(elemento('span','Dono não é bloqueado','cp-dono'));
  if(p.teto.bloqueia&&liberando!==p.id){const b=elemento('button','Liberar mais','acao');b.type='button';b.dataset.k='liberar:'+p.id;b.onclick=()=>{liberando=p.id;tetoDigitado=String(p.teto.usdPorDia-(p.teto.extraHoje||0)).replace('.',',');renderSecao(false);document.querySelector(`[data-k="hoje:${p.id}"]`)?.focus();};pe.append(b);}
  if(pe.childNodes.length)li.append(pe);
  if(liberando===p.id)li.append(painelLiberar(p,nome));
  return li;
}
function painelLiberar(p,nome) {
  const caixa=elemento('div',undefined,'cp-liberar'),msg=elemento('p',undefined,'remover-erro');msg.setAttribute('role','alert');
  const hoje=elemento('button','Só hoje: + US$ 0,50','acao pri');hoje.type='button';hoje.dataset.k='hoje:'+p.id;
  const rot=elemento('label',undefined,'cp-teto'),campo=elemento('input');campo.type='text';campo.inputMode='decimal';campo.value=tetoDigitado;campo.dataset.k='teto:'+p.id;campo.setAttribute('aria-label',`Teto diário de ${nome}, em dólar`);
  campo.oninput=()=>{tetoDigitado=campo.value;};
  rot.append('Teto de todo dia: US$',campo);
  const salvar=elemento('button','Mudar teto','acao');salvar.type='button';
  const nao=elemento('button','Cancelar','acao fantasma');nao.type='button';nao.onclick=()=>{liberando=null;renderSecao(false);};
  const pedir=async(modo,usd)=>{
    if(!(usd>0&&usd<=1000)){msg.textContent='Use um valor entre 0,01 e 1000.';return;}
    hoje.disabled=salvar.disabled=true;msg.textContent='';
    try{await api('/api/consumo/liberar',{pessoa:p.id,modo,usd});liberando=null;await atualizar();}
    catch(e){msg.textContent=e.message||'Não foi possível liberar.';hoje.disabled=salvar.disabled=false;}
  };
  hoje.onclick=()=>pedir('hoje',0.5);
  salvar.onclick=()=>pedir('teto',Number(tetoDigitado.replace(',','.')));
  campo.onkeydown=e=>{if(e.key==='Enter')salvar.click();if(e.key==='Escape')nao.click();};
  const linha=elemento('div',undefined,'cp-linha');linha.append(rot,salvar);
  caixa.append(hoje,linha,msg,nao);return caixa;
}
async function api(rota,corpo) {
  const token=(await (await fetch('/api/agente',{cache:'no-store'})).json()).csrf;
  const r=await fetch(rota,{method:'POST',headers:{'Content-Type':'application/json','X-Painel-CSRF':token},body:JSON.stringify(corpo||{})});
  if(r.status===401){location.href='/entrar';throw new Error('Sessão encerrada.');}
  const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.erro);return j;
}
async function atualizarComposio() {await api('/api/composio/atualizar');await atualizar();}
function botaoComposio() {
  const caixa=elemento('div',undefined,'nova'),b=elemento('button','Atualizar Composio','acao'),msg=elemento('small');b.type='button';msg.setAttribute('role','status');
  b.onclick=async()=>{
    b.disabled=true;b.textContent='Atualizando…';msg.textContent='';
    try {await atualizarComposio();} catch(e) {msg.textContent=e.message||'Não foi possível atualizar a Composio.';}
    b.disabled=false;b.textContent='Atualizar Composio';
  };
  caixa.append(b,msg);return caixa;
}
// Buscar e ligar app novo (site/publico/ligar-app.mjs). Criado uma vez: a leitura a cada 5 s redesenha a seção, mas o que se digitou fica.
let adicionar;
const criarAdicionar=()=>criarLigarApp({api,aoLigar:()=>atualizar()});
// Contas de um app da Composio na ficha da fonte (site/publico/contas-app.mjs). Criado uma vez, como o de adicionar fonte.
const contasDoApp=criarContasDoApp({elemento,api,aoMudar:()=>atualizar()});
const SECOES={
  saude:{titulo:'Saúde',render(c) {
    const saude=estado.saude;if(!saude)return {resumo:'Sem leitura da saúde.'};
    c.append(lista(saude.itens.map(i=>{
      const p=elemento('i',undefined,'ponto');p.style.setProperty('--c',COR_ESTADO[i.estado]||'var(--muted)');
      const partes=[elemento('strong',i.nome),elemento('small',i.texto)];
      const li=fixa(partes);li.firstChild.prepend(p);return li;
    })));
    return {resumo:saude.resumo,estado:saude.estado};
  }},
  consumo:{titulo:'Consumo de hoje',render(c) {
    const u=estado.consumo;if(!u)return {resumo:'Sem bloco de consumo.'};
    const barrados=u.pessoas.filter(p=>p.estourou&&p.teto.bloqueia),ultimo=u.modelo.ultimo;
    const provedores=u.provedores.length?u.provedores:['principal','reserva'].filter(papel=>u.modelo[papel]).map(papel=>({id:u.modelo[papel].split('/')[0],papel,modelo:u.modelo[papel],estado:'sem-medicao',saldo:null,motivo:'sem medição do provedor',quando:null,piso:null,abaixoDoPiso:false}));
    const ul=elemento('ul',undefined,'cps');ul.append(...u.pessoas.map(cartaoPessoa));
    c.append(u.pessoas.length?ul:vazio('Nenhuma pessoa cadastrada.'));
    c.append(elemento('h3','Modelos','sub-titulo'),provedores.length?lista(provedores.map(p=>linhaProvedor(p,ultimo))):vazio('Modelo indisponível na configuração.'));
    return {estado:barrados.length?'problema':'',resumo:barrados.length?`${barrados.map(p=>nomePessoa(p.id)).join(', ')} ${barrados.length===1?'atingiu':'atingiram'} o teto de hoje.`
      :!u.total?'Sem leitura do uso de hoje.':!u.total.chamadasModelo?'Nenhum uso registrado hoje.'
      :`${dinheiro(u.total.usd)} hoje, em ${quantos(u.total.chamadasModelo,'resposta','respostas')}.`};
  }},
  pessoas:{titulo:'Pessoas no escritório',tipo:'pessoa',render(c) {
    // Papel, liberações e registro de uso ficam na tela Pessoas (/pessoas).
    const p=elemento('p',undefined,'nova'),a=elemento('a','Permissões e uso','acao pri');a.href='/pessoas';a.dataset.k='nova:pessoas';p.append(a);c.append(p);
    c.append(estado.pessoas.length?lista(estado.pessoas.map(p=>linha(p,'pessoa',`${p.papel==='dono'?'Dono do escritório':'Colaborador'}. ${p.ultimaAtividade?'Último registro: '+hora(p.ultimaAtividade):'Sem atividade registrada'}`,`${p.crons} cron${p.crons===1?'':'s'}`,elemento('span',p.nome[0],'avatar'))))
      :vazio('Nenhuma pessoa cadastrada. Os perfis aparecerão depois do cadastro.'));
    return {resumo:'Perfis cadastrados e atividade observada.'};
  }},
  rotinas:{titulo:'Tarefas agendadas',tipo:'cron',render(c) {
    const agente=agenteSelecionado(),pessoa=agente?null:pessoaSelecionada(),crons=agente?rotinasDoAgente(estado,agente):estado.crons.filter(x=>!pessoa||x.pessoa===pessoa);
    c.append(nova('Nova rotina','rotina'),crons.length?lista(crons.map(x=>linha(x,'cron',x.status==='desligada'?`${nomePessoa(x.pessoa)}. Desligada, não roda. Última: ${hora(x.ultima)}.`:`${nomePessoa(x.pessoa)}. Próxima: ${x.proxima?hora(x.proxima):'fora dos próximos 7 dias'}. Última: ${hora(x.ultima)}.`,x.status==='desligada'?'desligada':x.resultado==='sem registro'?x.status:x.resultado)))
      :vazio(agente?'Nenhuma rotina para este agente.':pessoa?'Nenhum cron aprovado para esta pessoa.':'Nenhuma tarefa agendada. Crie a primeira pelo botão acima.'));
    return {resumo:(agente?(estado.agentes.find(a=>a.id===agente)?.nome??agente)+'. ':pessoa?nomePessoa(pessoa)+'. ':'')+'Próximas execuções no horário de São Paulo.'};
  }},
  skills:{titulo:'Skills disponíveis',tipo:'skill',render(c) {
    c.append(nova('Nova skill','skill'),estado.skills.length?lista(estado.skills.map(s=>{
      const li=linha(s,'skill',s.descricao),abrir=elemento('a',undefined,'abre');abrir.href=`/skill?skill=${encodeURIComponent(s.id)}`;
      abrir.setAttribute('aria-label',`Abrir Markdown e chat da skill ${s.nome||s.id}`);
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.innerHTML='<path d="m9 6 6 6-6 6"/>';
      abrir.append(svg);li.append(abrir);return li;
    })):vazio('Nenhuma skill no índice compartilhado.'));
    return {resumo:'O repertório compartilhado do agente.'};
  }},
  conexoes:{titulo:'Conexões',tipo:'fonte',render(c) {
    c.append(adicionar??=criarAdicionar());
    if(avisoRemocao){const p=elemento('p',avisoRemocao,'remover-ok');p.setAttribute('role','status');setTimeout(()=>p.remove(),5200);c.append(p);avisoRemocao='';}
    if(estado.conexoes.some(f=>f.id==='composio'&&f.estado==='configurado'))c.append(botaoComposio());
    c.append(lista(estado.conexoes.map(f=>linha(f,'fonte',f.nota||'Sem medição de acesso',f.estado,pastilha(f.id,f.modelo,f.estado==='não configurado'?'off':'',f.marca)))));
    return {resumo:'Configurado não significa conectado.'};
  }},
  erros:{titulo:'Erros da semana',render(c) {
    const pessoa=pessoaSelecionada(),grupos=errosPara(estado,pessoa);
    c.append(grupos.length?lista(grupos.map(g=>{
      const tag=elemento('span',`${g.total}x`,'tag');tag.style.setProperty('--c','var(--red)');
      return fixa([elemento('strong',`${g.origem}: ${g.tipo}`),elemento('small',`${g.pessoas.length} ${g.pessoas.length===1?'pessoa':'pessoas'}${g.pessoas.length?' ('+g.pessoas.map(nomePessoa).join(', ')+')':''}. Primeira: ${hora(g.primeira)}. Última: ${hora(g.ultima)}.`)],tag);
    })):vazio(pessoa?'Nenhum erro registrado para esta pessoa nos últimos 7 dias.':'Nenhum erro registrado nos últimos 7 dias.'));
    return {resumo:(pessoa?nomePessoa(pessoa):'Todos os perfis')+'. Últimos 7 dias, por origem e tipo.'};
  }},
  atividade:{titulo:'Atividade recente',render(c) {
    const pessoa=pessoaSelecionada(),eventos=atividadePara(estado,selecionado,pessoa);
    c.append(eventos.length?lista(eventos.map(e=>{
      const tag=elemento('span',e.status,'tag');tag.style.setProperty('--c',e.status==='falha'?'var(--red)':e.status==='entregue'?'var(--green)':'var(--muted)');
      return fixa([elemento('strong',e.categoria!=='outro'?`${e.origem}: ${e.categoria}`:e.fonte||e.origem),elemento('small',`${hora(e.quando)} · ${e.pessoa?nomePessoa(e.pessoa):'Sistema'}`)],tag);
    })):vazio(selecionado?.tipo==='skill'?'Sem telemetria por skill. Não há associação com execuções no registro.':pessoa?'Nenhuma atividade registrada para esta pessoa.':'Nenhuma atividade registrada para esta seleção.'));
    return {resumo:(pessoa?nomePessoa(pessoa):'Todos os perfis')+(selecionado&&selecionado.tipo!=='pessoa'?` / ${selecionado.id}`:'')+'. Apenas metadados operacionais.'};
  }},
};
// Redesenha a seção aberta. Na leitura a cada 5 s mantém o foco do teclado e não repete a entrada das linhas.
function renderSecao(entrando) {
  if(!secao)return;
  // Aberta pelo endereço antes da primeira leitura: título já certo, conteúdo chega com o estado.
  if(!estado){$('secao-titulo').textContent=SECOES[secao].titulo;$('secao-resumo').textContent='Carregando…';$('secao-resumo').dataset.estado='';$('corpo').replaceChildren();return;}
  const corpo=$('corpo'),foco=corpo.contains(document.activeElement)?document.activeElement.dataset.k:null,rolagem=corpo.scrollTop;
  corpo.replaceChildren();corpo.classList.toggle('entra',entrando);
  const r=SECOES[secao].render(corpo);
  $('secao-titulo').textContent=SECOES[secao].titulo;$('secao-resumo').textContent=r.resumo;$('secao-resumo').dataset.estado=r.estado||'';
  if(!entrando)corpo.scrollTop=rolagem;
  if(foco)Array.from(corpo.querySelectorAll('[data-k]')).find(b=>b.dataset.k===foco)?.focus({preventScroll:true});
}
const ABAS=['consumo','saude','erros','atividade'];
function abrirSecao(id,manter) {
  if(id==='mapa'||(id===secao&&!manter))id=null;
  const mudou=id!==secao;secao=id;
  // O Painel do menu fica aceso com o mapa e com qualquer aba dele; a aba Mapa, com o mapa e com as seções do menu.
  const naAba=ABAS.includes(secao),acesos={trilho:'mapa',abas:naAba?secao:'mapa'};
  for(const a of document.querySelectorAll('#trilho [data-s],#eu-menu [data-s],#abas [data-s]')){if(a.dataset.s===acesos[a.parentElement.id])a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
  $('painel').classList.toggle('on',!!secao);mapa.abrirPainel(!!secao);mapa.destacar(secao?SECOES[secao].tipo:null);
  renderSecao(mudou);
}

// Cada nó do mapa tem um botão dentro do <canvas>: é por ele que teclado e leitor de tela chegam ao nó.
let nosNaTela='';
const NOME_TIPO={pessoa:'pessoa',agente:'agente',cron:'rotina',skill:'skill',fonte:'fonte'};
function renderNosDoMapa() {
  const grupos=[['pessoa',estado.agentes??estado.pessoas],['cron',estado.crons],['skill',estado.skills],['fonte',estado.conexoes]];
  const marca=JSON.stringify(grupos.map(([tipo,itens])=>itens.map(i=>[tipo,i.id,i.nome,i.estado,i.resultado,i.personagem])));if(marca===nosNaTela)return;nosNaTela=marca;
  const foco=document.activeElement?.closest?.('#nos-do-mapa')?document.activeElement.dataset.k:null;
  $('nos-do-mapa').replaceChildren(...grupos.flatMap(([tipo,itens])=>itens.map(item=>{
    const li=elemento('li'),b=elemento('button',`${item.nome||item.id}, ${NOME_TIPO[item.personagem?'agente':tipo]}${item.estado?', '+item.estado:falhou(item)?', falha':''}`);b.type='button';b.dataset.k=tipo+':'+item.id;li.dataset.id=tipo+':'+item.id;
    b.addEventListener('focus',()=>mapa.focar(tipo,item.id));b.addEventListener('blur',()=>mapa.focar(null));b.addEventListener('click',()=>selecionar(item,tipo));
    li.append(b);return li;
  })));
  if(foco)Array.from($('nos-do-mapa').querySelectorAll('button')).find(b=>b.dataset.k===foco)?.focus();
}
function render(novos) {
  if(selecionado&&!itemSelecionado())limparSelecao(false);
  mapa.atualizar(estado,novos);renderNosDoMapa();
  const item=itemSelecionado();if(item)desenharDetalhe(item,selecionado.tipo);
  const saude=estado.saude,sinal=$('sinal-saude');sinal.hidden=!saude;if(saude)sinal.style.setProperty('--c',COR_ESTADO[saude.estado]||'var(--muted)');
  const erros=errosPara(estado,null).length,sinalErros=$('sinal-erros');sinalErros.hidden=!erros;sinalErros.textContent=erros;sinalErros.style.setProperty('--c','var(--red)');
  $('nav-consumo').hidden=!estado.consumo;if(!estado.consumo&&secao==='consumo')abrirSecao(null);
  renderSecao(false);
  $('avisos').hidden=!estado.avisos.length;
  $('avisos').textContent='Alguns dados locais estão indisponíveis. Confira os arquivos de configuração.';
}
async function atualizar() {
  if(ocupado)return;ocupado=true;$('atualizar').disabled=true;
  try {
    const resposta=await fetch('/api/estado',{cache:'no-store'});if(resposta.status===401){location.href='/entrar';return;}if(!resposta.ok)throw new Error();
    const novo=await resposta.json(),chave=e=>JSON.stringify(e);
    const novas=estado?novo.atividade.filter(e=>!anterior.has(chave(e))):[];
    // A hora da leitura do uso muda a cada pedido: fora da assinatura, senão a seção aberta redesenharia a cada 5 s.
    const proximaAssinatura=JSON.stringify({...novo,atualizadoEm:null,consumo:novo.consumo&&{...novo.consumo,uso:null}});estado=novo;
    anterior=new Set(novo.atividade.map(chave));
    if(assinatura!==proximaAssinatura){assinatura=proximaAssinatura;render(novas);}
    $('erro').hidden=true;
    $('atualizacao').textContent='Atualizado às '+new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'}).format(new Date(estado.atualizadoEm));
  } catch {
    $('erro').textContent='Não foi possível atualizar. Confira se o servidor está aberto e tente novamente.';$('erro').hidden=false;
    $('atualizacao').textContent=estado?'Exibindo a última leitura':'Leitura indisponível';
    if(!estado&&secao)$('secao-resumo').textContent='Leitura indisponível.';
  } finally {ocupado=false;$('atualizar').disabled=false;}
}
$('atualizar').addEventListener('click',atualizar);
$('limpar').addEventListener('click',()=>limparSelecao());
$('fechar-painel').addEventListener('click',()=>abrirSecao(null));
// No trilho as seções são links (/#skills): aqui abrem sem sair da página; Conversa navega.
for(const a of document.querySelectorAll('#trilho [data-s],#eu-menu [data-s],#abas [data-s]'))if(a.dataset.s==='mapa'||(Object.hasOwn(SECOES,a.dataset.s)&&a.getAttribute('href').startsWith('/mapa#')))a.addEventListener('click',e=>{e.preventDefault();if(estado)abrirSecao(a.dataset.s);});
// Organização do mapa: um botão que mostra a vista atual e abre as quatro num menu pequeno.
const abrirVistas=(aberto,foco)=>{$('vistas').hidden=!aberto;$('vista-botao').setAttribute('aria-expanded',String(aberto));if(aberto&&foco)$('vistas').querySelector('[aria-checked=true]').focus();if(!aberto&&foco)$('vista-botao').focus();};
$('vista-botao').addEventListener('click',()=>abrirVistas($('vistas').hidden,true));
$('vistas').addEventListener('keydown',e=>{const bs=[...$('vistas').children],i=bs.indexOf(document.activeElement);if(e.key==='Escape'){e.stopPropagation();abrirVistas(false,true);}else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();bs[(i+(e.key==='ArrowDown'?1:-1)+bs.length)%bs.length].focus();}});
document.addEventListener('click',e=>{if(!$('vistas').hidden&&!e.target.closest('.vista'))abrirVistas(false,false);});
for(const b of $('vistas').children)b.addEventListener('click',()=>{trocarVista(b.dataset.v);abrirVistas(false,true);});
function trocarVista(v) {
  for(const b of $('vistas').children){const ativa=b.dataset.v===v;b.setAttribute('aria-checked',String(ativa));if(ativa){$('vista-nome').textContent=b.textContent;$('vista-icone').replaceChildren(b.querySelector('svg').cloneNode(true));}}mapa.trocar(v);
}
const busca=$('busca');
busca.addEventListener('input',()=>{const n=mapa.buscar(busca.value);if(n)selecionar(n.item,n.tipo);});
addEventListener('keydown',e=>{
  if($('apagar').open)return;
  if(e.key==='Escape'){busca.value='';busca.blur();if(selecionado)limparSelecao();else abrirSecao(null);return;}
  if(e.target instanceof HTMLInputElement||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='/'){e.preventDefault();busca.focus();busca.select();return;}
  const v=VISTAS[Number(e.key)-1];if(v)trocarVista(v);
});
// As outras páginas apontam para uma seção daqui pelo endereço: /#skills abre Skills. Abre já na carga,
// sem esperar /api/estado, para o menu não acender Painel e só depois trocar para a seção pedida.
function abrirDoEndereco() {const id=location.hash.slice(1);if(Object.hasOwn(SECOES,id)&&!document.querySelector(`#trilho [data-s="${id}"],#eu-menu [data-s="${id}"],#abas [data-s="${id}"]`)?.hidden)abrirSecao(id,true);}
addEventListener('hashchange',abrirDoEndereco);
// A volta do login de um app (/mapa?fonte=<id>) abre Conexões e segue para o resumo das ferramentas.
function voltaDoLogin() {
  const q=new URLSearchParams(location.search);
  // Vindo de Pessoas ("Ligar outro aplicativo"): abre Conexões já no Adicionar fonte.
  if(q.get('nova')==='fonte'){history.replaceState(null,'','/mapa#conexoes');abrirSecao('conexoes',true);(adicionar??=criarAdicionar()).focar();return;}
  if(!q.has('fonte')&&!q.has('fonte_erro'))return;
  history.replaceState(null,'','/mapa');abrirSecao('conexoes',true);(adicionar??=criarAdicionar()).retornar(q.get('fonte'));
}
abrirDoEndereco();delete document.documentElement.dataset.secao;atualizar().then(voltaDoLogin);setInterval(()=>{if(!document.hidden)atualizar();},5000);
