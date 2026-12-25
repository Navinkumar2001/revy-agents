import { locale, tx, txDado } from './idioma.mjs';
import { tecnicoLigado } from './preferencias.mjs';
import { lerJson } from './resposta.mjs';
import { atividadePara, errosPara, rotinasDoAgente } from './vista.mjs';
import { iconeFonte, marcaFonte } from './galaxia.mjs';
import { criarMapa, VISTAS } from './mapa.mjs';
import { chipDoModelo, dolar, nomeDoModelo } from './modelos-ui.js';
import { paraEditar } from './numeros.mjs';
import { criarLigarApp } from './ligar-app.mjs';
import { criarContasDoApp } from './contas-app.mjs';
import { avatarHtml, ajustarAvatares } from './personagens.mjs';
import { mostrarAviso } from './toast.mjs';
import { ocupar } from './espera.mjs';
import { pegarRapido } from './pegar-rapido.mjs';
import { CIDADE, FUSO } from './fuso.mjs';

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
  return v?new Intl.DateTimeFormat(locale,{timeZone:FUSO,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(v)):tx('Sem registro');
}
function campos(campos) {
  // O terceiro item, quando vem, é a dica do valor (o cron cru do horário personalizado).
  const lista=elemento('dl');for(const [nome,valor,dica] of campos){const dd=elemento('dd',String(valor));if(dica)dd.title=dica;lista.append(elemento('dt',nome),dd);}return lista;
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
// O valor do servidor fica como é; na tela, "sem token" (navegador sem o código da extensão) vira "não conectado".
const rotuloEstado=(e)=>e==='sem token'?tx('não conectado'):tx(String(e??''));
const relogio=v=>new Intl.DateTimeFormat(locale,{timeZone:FUSO,hour:'2-digit',minute:'2-digit'}).format(new Date(v));
const quantos=(n,um,varios)=>`${new Intl.NumberFormat(locale).format(n)} ${n===1?um:varios}`;
const frase=t=>t?t[0].toUpperCase()+t.slice(1):'';
// Os valores do dia são pequenos (US$ 0,018 de 0,50): abaixo de dez centavos entram três casas.
function dinheiro(v,moeda='USD') {
  if(v>0&&v<0.0005)return tx('menos de ')+dinheiro(0.001,moeda);
  const casas=v>0&&v<0.1?3:2;
  return new Intl.NumberFormat(locale,{style:'currency',currency:moeda,minimumFractionDigits:casas,maximumFractionDigits:casas}).format(v);
}
const NOMES_PROVEDOR={'opencode-go':tx('OpenCode Go'),opencode:'OpenCode',deepseek:'DeepSeek'};
const PAPEIS={principal:tx('Principal'),reserva:tx('Reserva'),outro:tx('Fora da configuração')};

// Ficha do nó escolhido, no canto do mapa.
function desenharDetalhe(item,tipo) {
  const d=$('detalhe');d.replaceChildren();
  $('tipo-selecao').textContent={fonte:tx('Fonte do escritório'),cron:tx('Tarefa agendada'),skill:tx('Repertório do agente'),pessoa:item.personagem?tx('Agente'):tx('Perfil da pessoa')}[tipo];
  const titulo=elemento('h3');
  if(tipo==='pessoa'&&item.personagem){const av=elemento('span');av.innerHTML=avatarHtml(item,96,'deco');ajustarAvatares(av);titulo.append(av.firstElementChild);}   // avatarHtml escapa o nome
  else if(tipo==='pessoa')titulo.append(elemento('span',item.nome[0],'avatar'));
  else if(tipo==='fonte')titulo.append(pastilha(item.id,item.modelo,item.estado==='não configurado'?'off':'',item.marca));
  else {const p=elemento('i',undefined,'ponto');p.style.setProperty('--c',falhou(item)?'var(--red)':COR_TIPO[tipo]);titulo.append(p);}
  titulo.append(elemento('span',item.nome||item.id));d.append(titulo);
  if(tipo==='pessoa'&&item.personagem)d.append(elemento('p',item.faz||tx('Sem descrição.')));
  else if(tipo==='pessoa') {
    d.append(elemento('p',item.papel==='dono'?tx('Perfil do dono do escritório.'):tx('Perfil de colaborador do escritório.')),campos([
      [tx('Última atividade'),hora(item.ultimaAtividade)],[tx('Eventos recentes'),item.eventosRecentes],
      [tx('Falhas em 24h'),item.falhasRecentes],[tx('Rotinas'),item.crons],
      [tx('Telegram'),item.telegram?tx('Configurado; sem medição'):tx('Não configurado')],
    ]),elemento('p',tx('Contagens dos registros disponíveis. Sem medição de presença online.')));
  }
  if(tipo==='fonte'&&item.navegador)d.append((formNavegador??=criarNavegador()).atualizar(item));
  else if(tipo==='fonte') {
    if(item.nota)d.append(elemento('p',item.nota));
    d.append(elemento('p',item.estado==='falha recente'?tx('Há falha registrada nas últimas 24 horas. Confira a configuração e o serviço.'):tx('A configuração local não comprova acesso ao serviço.')));
    d.append(campos([[tx('Estado'),rotuloEstado(item.estado)],[tx('Verificação'),tx(String(item.medicao??''))],...(item.modelo?[[tx('Modelo'),item.modelo]]:[])]));
    if(item.toolkit&&item.contas)d.append(contasDoApp(item));
    if(item.coleta)d.append(coletaDoApp(item));
  }
  if(tipo==='cron')d.append(campos([[tx('Pessoa'),nomePessoa(item.pessoa)],[tx('Quando'),item.quando||item.horario||tx('Inválido'),item.personalizado?item.horario:''],[tx('Próxima'),item.status==='desligada'?tx('Desligada, não roda'):item.proxima?hora(item.proxima):tx('Fora dos próximos 7 dias')],[tx('Última'),hora(item.ultima)],[tx('Resultado'),item.resultado],[tx('Estado'),item.status]]));
  if(tipo==='cron')d.append(oQueFaz(item));
  if(tipo==='cron'&&item.liberar?.length)d.append(liberarNaRotina(item));
  if(tipo==='skill')d.append(elemento('p',item.descricao));
  const acoes=elemento('div',undefined,'acoes');
  if(tipo==='skill') {
    const abrir=elemento('a',tx('Abrir Markdown e chat'),'acao pri');abrir.href=`/skill?skill=${encodeURIComponent(item.id)}`;acoes.append(abrir);
  }
  if(tipo==='fonte'&&item.id==='modelo') {
    const abrir=elemento('a',tx('Escolher modelo na conversa'),'acao pri');abrir.href='/conversa';acoes.append(abrir);
  }
  if(tipo==='pessoa'&&item.personagem){
    const conversar=elemento('a',tx('Conversar'),'acao pri'),configurar=elemento('a',tx('Configurar'),'acao');
    conversar.href=`/conversa?agente=${encodeURIComponent(item.id)}`;configurar.href=`/agente?id=${encodeURIComponent(item.id)}`;acoes.append(conversar,configurar);
  }
  if(tipo==='pessoa')for(const cron of (estado.agentes?rotinasDoAgente(estado,item.id):estado.crons.filter(c=>c.pessoa===item.id))) {
    const b=elemento('button',cron.id,'acao');b.type='button';b.addEventListener('click',()=>selecionar(cron,'cron'));acoes.append(b);
  }
    if(tipo==='skill'||tipo==='cron'){const b=elemento('button',tipo==='skill'?tx('Apagar skill'):tx('Apagar rotina'),'acao perigo');b.type='button';b.addEventListener('click',()=>pedirApagar(item,tipo));acoes.append(b);}
  if(tipo==='fonte'&&item.removivel){const r=removerConexao(item,true);acoes.append(r.gatilho);d.append(acoes,r.area);}else d.append(acoes);
}
// Apagar pede confirmação num pop-up: diz o que some e que não tem volta.
function pedirApagar(item,tipo) {
  const d=$('apagar'),nome=item.nome||item.id,skill=tipo==='skill';
  $('apagar-titulo').textContent=skill?tx`Apagar a skill ${nome}?`:tx`Apagar a rotina ${nome}?`;
  $('apagar-texto').textContent=skill?tx('Você vai apagar esta skill e isso é irreversível. O agente deixa de saber fazer esta tarefa para todo o escritório.'):tx('Você vai apagar esta rotina e isso é irreversível. Ela para de rodar e ninguém mais recebe o que ela mandava.');
  $('apagar-erro').textContent='';$('apagar-sim').textContent=skill?tx('Apagar skill'):tx('Apagar rotina');$('apagar-sim').disabled=false;
  $('apagar-sim').onclick=async()=>{
    $('apagar-sim').disabled=true;$('apagar-sim').textContent=tx('Apagando…');
    try{await api(skill?'/api/skills/remover':'/api/rotinas/remover',skill?{skill:item.id}:{id:item.id});d.close();limparSelecao();await atualizar();}
    catch(e){$('apagar-erro').textContent=e.message||tx('Não foi possível apagar. Tente de novo.');$('apagar-sim').disabled=false;$('apagar-sim').textContent=skill?tx('Apagar skill'):tx('Apagar rotina');}
  };
  d.showModal();$('apagar-nao').focus();
}
$('apagar-nao').addEventListener('click',()=>$('apagar').close());
// Clique fora da caixa (no fundo escuro) fecha, como o Cancelar.
$('apagar').addEventListener('click',e=>{const r=$('apagar').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('apagar').close();});
// O pedido, quem recebe e as ações da rotina: não vêm no /api/estado, a ficha busca à parte.
const SIM_DA_ACAO={nao:tx('passa direto'),liberada:tx('passa sem "sim" para quem já recebeu; destinatário novo pergunta')};
function oQueFaz(item) {
  const caixa=elemento('div',undefined,'rotina-faz');caixa.append(elemento('p',tx('Carregando o que esta rotina faz…')));
  fetch('/api/rotinas/'+encodeURIComponent(item.id),{cache:'no-store'}).then(async r=>{
    if(r.status===401){location.href='/entrar';return;}
    const j=await lerJson(r);if(!r.ok)throw new Error(j.erro);
    const partes=[elemento('h4',tx('O que faz')),elemento('p',j.pedido,'pedido'),
      elemento('h4',tx('Quem recebe')),elemento('p',j.enviaPara.length?j.enviaPara.join(', '):tx('Só ')+nomePessoa(item.pessoa)+tx(', que pediu.'))];
    if(j.projeto)partes.push(elemento('h4',tx('Projeto')),elemento('p',j.projeto));
    partes.push(elemento('h4',tx('Ações com efeito')));
    if(!j.acoes.length)partes.push(elemento('p',tx('Nenhuma: só lê e responde. Qualquer ação fica de fora e vira "quer liberar?".')));
    else {const ul=elemento('ul');for(const a of j.acoes){const li=elemento('li');li.append(tecnicoLigado()?elemento('code',a.tool):elemento('b',frase(txDado(a.frase))),' ',elemento('span',SIM_DA_ACAO[a.sim]??tx`pede "sim" a cada vez (${Math.min(a.aprovadas,5)} de 5 aprovadas)`));if(a.destinatarios?.length)li.append(elemento('span',tx(' · já recebeu: ')+a.destinatarios.join(', ')));ul.append(li);}partes.push(ul);}
    if(j.versaoMudou)partes.push(elemento('p',tx('O horário ou o pedido mudou depois da aprovação: as ações ficam puladas até um novo "sim".'),'aviso'));
    caixa.replaceChildren(...partes);
  }).catch(e=>caixa.replaceChildren(elemento('p',e.message||tx('Não foi possível ler a rotina.'))));
  return caixa;
}
// Ação arriscada com cinco execuções aprovadas: o dono tira o "sim" desta rotina. Clique duplo para confirmar.
function liberarNaRotina(item) {
  const caixa=elemento('div',undefined,'liberar'),msg=elemento('p',undefined,'remover-erro');msg.setAttribute('role','alert');
  caixa.append(elemento('p',tx('Estas ações já tiveram cinco execuções aprovadas. Liberadas, rodam sem pedir "sim".')));
  for(const tool of item.liberar) {
    const nome=tecnicoLigado()?tool:txDado(item.liberarFrases[tool]),b=elemento('button',tx('Liberar ')+nome,'acao');b.type='button';
    b.onclick=()=>{
      if(!b.dataset.confirmar){b.dataset.confirmar='1';b.textContent=tx('Confirmar: ')+nome+tx(' sem "sim"');b.classList.add('pri');return;}
      msg.textContent='';
      ocupar(b,tx('Liberando…'),async()=>{
        try{await api('/api/rotinas/liberar',{id:item.id,tool});await atualizar();}
        catch(e){msg.textContent=e.message||tx('Não foi possível liberar.');}
      });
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
// Navegador: o token da extensão do Chrome. O formulário é criado uma vez, como o de adicionar fonte:
// para o dono, o token é "o código da extensão" e reiniciar o gateway é "quando o agente reiniciar".
// a leitura a cada 5 s redesenha a ficha, mas o que se colou fica.
let formNavegador=null;
function criarNavegador() {
  const caixa=elemento('div',undefined,'navegador');
  // Situação no topo: conectado (e se o agente já usa) ou sem token.
  const status=elemento('div',undefined,'nav-status'),marca=elemento('span',undefined,'nav-marca'),textos=elemento('div'),titulo=elemento('strong'),detalhe=elemento('p');
  marca.setAttribute('aria-hidden','true');textos.append(titulo,detalhe);status.append(marca,textos);status.setAttribute('role','status');
  const passos=elemento('ol',undefined,'passos');
  for(const t of [tx('No seu Chrome, instale a extensão Playwright Extension (na Chrome Web Store, "Playwright MCP Bridge").'),tx('Abra a extensão e copie o código que ela mostra.'),tx('Cole o código aqui e salve. O agente passa a usar o navegador quando reiniciar.')])passos.append(elemento('li',t));
  const f=elemento('form',undefined,'fonte-form'),l=elemento('label',tx('Código da extensão')),i=elemento('input'),b=elemento('button',tx('Salvar código'),'acao pri'),msg=elemento('small');
  i.type='password';i.autocomplete='off';i.spellcheck=false;b.type='submit';msg.setAttribute('role','status');l.append(i);f.append(l,b);
  f.onsubmit=async e=>{e.preventDefault();b.disabled=true;msg.textContent='';
    try{const r=await api('/api/fontes/navegador',{token:i.value});i.value='';mostrarAviso(r.reiniciar?tx('Código salvo. O agente passa a usar o navegador quando reiniciar.'):tx('Código salvo. O agente já reiniciou e usa o navegador.'),{ms:5000});troca.open=false;await atualizar();}
    catch(x){msg.textContent=x.message||tx('Não foi possível salvar o código.');}
    b.disabled=false;};
  // Com token, os passos e o campo ficam recolhidos em "Trocar token"; sem token, abertos.
  const troca=elemento('details',undefined,'nav-troca'),resumo=elemento('summary',tx('Trocar código'));troca.append(resumo,passos,f);
  caixa.append(status,troca,msg);
  let anterior=null;
  const quando=iso=>{const d=new Date(iso);return d.toLocaleDateString(locale,{day:'2-digit',month:'2-digit'})+tx(' às ')+d.toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit'});};
  return {caixa,atualizar(item){
    const ok=item.estado==='configurado';
    status.className='nav-status '+(ok?(item.ativo?'ativo':'pendente'):'vazio');
    marca.textContent=ok?(item.ativo?'✓':'↻'):'○';
    titulo.textContent=ok?(item.ativo?tx('Conectado ao Chrome'):tx('Código salvo, falta o agente reiniciar')):tx('Não conectado');
    const origem=item.salvoEm?tx('Código salvo em ')+quando(item.salvoEm)+'.':item.remocao?'':tx('Código posto na instalação; salvar aqui passa a valer no lugar dele.');
    detalhe.textContent=ok?(item.ativo?tx('O agente já usa o seu Chrome pela extensão: abre páginas, lê e clica, e pede o seu "sim" antes de enviar, comprar ou apagar. '):tx('O agente ainda está com a configuração de antes. Ele passa a usar o navegador quando reiniciar. '))+origem:tx('Sem o código, o agente não usa o navegador. Siga os passos abaixo.');
    if(ok!==anterior){troca.open=!ok;anterior=ok;}
    resumo.hidden=!ok;
    b.textContent=ok?tx('Trocar código'):tx('Salvar código');return caixa;}};
}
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
    catch(e){c.checked=!quer;msg.textContent=e.message||tx('Não foi possível salvar.');}
    salvando=false;atual.coleta={...atual.coleta,ligada:c.checked};c.disabled=!atual.coleta.disponivel&&!c.checked;
  });
  l.append(elemento('span',tx('Coletar fatos')),c,trilho);li.append(l);lista.append(li);caixa.append(lista,msg);painelColeta.set(item.id,{caixa,salvando:()=>salvando,sincronizar});return caixa;
}
// Remover conexão (só fontes ligadas pelo painel): ícone/botão discreto → confirmação inline → aviso (toast).
let fecharConfirmacao=null;
function removerConexao(item,detalhe=false) {
  const nome=item.nome||item.id,t=item.remocao?.tipo,ehComposio=t==='composio';
  const gatilho=elemento('button',detalhe?(t==='navegador'?tx('Apagar código'):tx('Desconectar')):undefined,detalhe?'remover-texto':'remover-icone');gatilho.type='button';
  if(!detalhe){gatilho.setAttribute('aria-label',tx('Desconectar ')+nome);gatilho.title=tx('Desconectar ')+nome;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    svg.innerHTML='<path d="m18.8 13.2 1.7-1.7a4 4 0 0 0-5.7-5.7l-1.7 1.7"/><path d="m5.2 10.8-1.7 1.7a4 4 0 0 0 5.7 5.7l1.7-1.7"/><path d="m8.5 8.5-2-2M15.5 15.5l2 2M9 3.5V5.5M3.5 9H5.5M15 18.5v2M18.5 15h2"/>';gatilho.append(svg);}
  else gatilho.setAttribute('aria-label',tx('Desconectar ')+nome);
  const area=elemento('div',undefined,'remover'),dentro=elemento('div',undefined,'remover-in'),msg=elemento('p',undefined,'remover-erro');msg.setAttribute('role','alert');
  const texto=elemento('p',t==='navegador'?tx('Apagar o código do navegador? O agente deixa de usar o Chrome quando reiniciar.'):ehComposio?tx('O agente deixa de ler ')+nome+tx('. Para voltar, será preciso entrar de novo.'):item.id==='composio'?tx('Remover a Composio? O agente perde Email, Drive e as outras fontes que vêm dela.'):tx('Remover ')+nome+tx('? O agente deixa de ler esta fonte.'),'remover-txt');
  const ok=elemento('button',ehComposio?tx('Desconectar'):t==='navegador'?tx('Apagar'):tx('Remover'),'acao perigo cheio'),nao=elemento('button',tx('Cancelar'),'acao fantasma'),bts=elemento('div',undefined,'remover-bts');
  ok.type=nao.type='button';bts.append(ok,nao);dentro.append(texto,msg,bts);area.append(dentro);area.inert=true;
  const linhaLi=()=>area.parentElement;
  const abrir=()=>{fecharConfirmacao?.(false);msg.textContent='';area.inert=false;area.classList.add('aberta');if(detalhe)gatilho.parentElement.hidden=true;fecharConfirmacao=fechar;ok.focus({preventScroll:true});};
  const fechar=(foco=true)=>{area.classList.remove('aberta');area.inert=true;if(detalhe)gatilho.parentElement.hidden=false;if(fecharConfirmacao===fechar)fecharConfirmacao=null;if(foco)gatilho.focus();};
  gatilho.onclick=abrir;nao.onclick=()=>fechar();
  area.addEventListener('keydown',e=>{if(e.key==='Escape'&&!ok.disabled){e.stopPropagation();fechar();}});
  ok.onclick=async()=>{ok.disabled=nao.disabled=true;ok.textContent=tx('Desconectando…');msg.textContent='';
    try{const r=await api('/api/fontes/remover',{id:item.remocao?.id??item.id.replaceAll('-','_'),tipo:item.remocao?.tipo});fecharConfirmacao=null;await atualizar();mostrarAviso(r.tipo==='navegador'?(r.reiniciar?tx('Código apagado. Vale quando o agente reiniciar.'):tx('Código apagado. O agente já reiniciou sem o navegador.')):r.tipo||r.revogado?tx('Removida.'):tx('Removida. Para cortar o acesso de vez, remova também nas configurações do app.'),{ms:5000});}
    catch(e){msg.textContent=e.message||tx('Não foi possível remover.');ok.disabled=nao.disabled=false;ok.textContent=ehComposio?tx('Desconectar'):tx('Remover');}};
  return {gatilho,area};
}
function linha(item,tipo,texto,status,antes) {
  const li=elemento('li'),abreModelos=tipo==='fonte'&&item.id==='modelo',b=elemento(abreModelos?'a':'button',undefined,'linha');
  if(abreModelos)b.href='/conversa';else b.type='button';b.dataset.k=tipo+':'+item.id;
  const label=elemento('span',undefined,'txt');label.append(elemento('strong',item.nome||item.id),(()=>{const sm=elemento('small',texto);sm.title=texto;return sm;})());
  if(antes)b.append(antes);b.append(label);
  if(status){const s=elemento('span',rotuloEstado(status),'tag');if(status==='falha recente'||status==='falha')s.style.setProperty('--c','var(--red)');b.append(s);}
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
  if(ultimo&&ultimo.modelo===p.modelo){const t=elemento('span',tx('Respondeu por último'),'tag');t.style.setProperty('--c',p.papel==='reserva'?'var(--amber)':'var(--green)');topo.append(t);}
  const partes=[topo,elemento('small',String(p.modelo||'').split('/').slice(1).join('/')||p.modelo||tx('Modelo não informado'))];
  // Sem saldo, o motivo vai escrito: zero ou traço passariam por medição.
  if(p.estado==='falha')partes.push(elemento('small',tx('Falha na medição: ')+(p.falha||tx('sem detalhe'))+'.'));
  else if(p.saldo)partes.push(elemento('small',dinheiro(p.saldo.valor,p.saldo.moeda)+tx(' de saldo.')));
  else partes.push(elemento('small',frase(p.motivo||tx('sem medição'))+'.'));
  if(p.abaixoDoPiso)partes.push(elemento('small',tx`Abaixo do piso de ${dinheiro(p.piso,p.saldo?.moeda)}.`));
  if(p.quando)partes.push(elemento('small',tx`Medido às ${relogio(p.quando)}.`));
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
  if(p.hoje)valor.append(elemento('b',dinheiro(p.hoje.usd)),tx` de ${dinheiro(p.teto.usdPorDia)}`);else valor.append(tx('Sem leitura'));
  topo.append(valor);barra.append(elemento('span'));barra.style.setProperty('--f',Math.min(1,Math.max(parte>0?.015:0,parte)));
  barra.style.setProperty('--c',!p.hoje?'var(--muted)':p.estourou?(p.teto.bloqueia?'var(--red)':'var(--amber)'):parte>=0.8?'var(--amber)':'var(--green)');
  barra.setAttribute('role','meter');barra.setAttribute('aria-valuemin','0');barra.setAttribute('aria-valuemax','100');barra.setAttribute('aria-valuenow',String(Math.min(100,pct)));
  barra.setAttribute('aria-label',p.hoje?tx`${nome}: ${pct}% do teto de hoje`:tx`${nome}: sem leitura do uso`);
  li.append(topo,barra);
  const modelos=p.hoje?.porModelo??[];
  if(modelos.length){const m=elemento('div',undefined,'cp-modelos');for(const x of modelos){const c=elemento('span',undefined,'cp-modelo');c.title=quantos(x.respostas,tx('resposta'),tx('respostas'));c.append(chipDoModelo(x.modelo),nomeDoModelo(x.modelo),elemento('b',dolar(x.usd)));m.append(c);}li.append(m);}
  else if(p.hoje)li.append(elemento('p',tx('Nada usado hoje.'),'cp-nada'));
  const pe=elemento('div',undefined,'cp-pe');
  if(bloqueado)pe.append(elemento('span',tx('Parou por hoje'),'cp-parou'));
  else if(p.teto.extraHoje)pe.append(elemento('span',tx`${dinheiro(p.teto.extraHoje)} a mais liberado hoje`,'cp-extra'));
  else if(!p.teto.bloqueia)pe.append(elemento('span',tx('Dono não é bloqueado'),'cp-dono'));
  if(p.teto.bloqueia&&liberando!==p.id){const b=elemento('button',tx('Liberar mais'),'acao');b.type='button';b.dataset.k='liberar:'+p.id;b.onclick=()=>{liberando=p.id;tetoDigitado=paraEditar(p.teto.usdPorDia-(p.teto.extraHoje||0));renderSecao(false);document.querySelector(`[data-k="hoje:${p.id}"]`)?.focus();};pe.append(b);}
  if(pe.childNodes.length)li.append(pe);
  if(liberando===p.id)li.append(painelLiberar(p,nome));
  return li;
}
function painelLiberar(p,nome) {
  const caixa=elemento('div',undefined,'cp-liberar'),msg=elemento('p',undefined,'remover-erro');msg.setAttribute('role','alert');
  const hoje=elemento('button',tx('Só hoje: + US$ 0,50'),'acao pri');hoje.type='button';hoje.dataset.k='hoje:'+p.id;
  const rot=elemento('label',undefined,'cp-teto'),campo=elemento('input');campo.type='text';campo.inputMode='decimal';campo.value=tetoDigitado;campo.dataset.k='teto:'+p.id;campo.setAttribute('aria-label',tx`Teto diário de ${nome}, em dólar`);
  campo.oninput=()=>{tetoDigitado=campo.value;};
  rot.append(tx('Teto de todo dia: US$'),campo);
  const salvar=elemento('button',tx('Mudar teto'),'acao');salvar.type='button';
  const nao=elemento('button',tx('Cancelar'),'acao fantasma');nao.type='button';nao.onclick=()=>{liberando=null;renderSecao(false);};
  const pedir=async(botao,modo,usd)=>{
    if(!(usd>0&&usd<=1000)){msg.textContent=tx('Use um valor entre 0,01 e 1000.');return;}
    const outro=botao===hoje?salvar:hoje;msg.textContent='';
    await ocupar(botao,tx('Liberando…'),async()=>{
      outro.disabled=true;
      try{await api('/api/consumo/liberar',{pessoa:p.id,modo,usd});liberando=null;await atualizar();}
      catch(e){msg.textContent=e.message||tx('Não foi possível liberar.');outro.disabled=false;}
    });
  };
  hoje.onclick=()=>pedir(hoje,'hoje',0.5);
  salvar.onclick=()=>pedir(salvar,'teto',Number(tetoDigitado.replace(',','.')));
  campo.onkeydown=e=>{if(e.key==='Enter')salvar.click();if(e.key==='Escape')nao.click();};
  const linha=elemento('div',undefined,'cp-linha');linha.append(rot,salvar);
  caixa.append(hoje,linha,msg,nao);return caixa;
}
async function api(rota,corpo) {
  const token=(await (await fetch('/api/agente',{cache:'no-store'})).json()).csrf;
  const r=await fetch(rota,{method:'POST',headers:{'Content-Type':'application/json','X-Painel-CSRF':token},body:JSON.stringify(corpo||{})});
  if(r.status===401){location.href='/entrar';throw new Error(tx('Sessão encerrada.'));}
  const j=await lerJson(r);if(!r.ok)throw new Error(j.erro);return j;
}
async function atualizarComposio() {await api('/api/composio/atualizar');await atualizar();}
function botaoComposio() {
  const caixa=elemento('div',undefined,'nova'),b=elemento('button',tx('Atualizar Composio'),'acao'),msg=elemento('small');b.type='button';msg.setAttribute('role','status');
  b.onclick=async()=>{
    b.disabled=true;b.textContent=tx('Atualizando…');msg.textContent='';
    try {await atualizarComposio();} catch(e) {msg.textContent=e.message||tx('Não foi possível atualizar a Composio.');}
    b.disabled=false;b.textContent=tx('Atualizar Composio');
  };
  caixa.append(b,msg);return caixa;
}
// Buscar e ligar app novo (site/publico/ligar-app.mjs). Criado uma vez: a leitura a cada 5 s redesenha a seção, mas o que se digitou fica.
let adicionar;
const criarAdicionar=()=>criarLigarApp({api,aoLigar:()=>atualizar()});
// Contas de um app da Composio na ficha da fonte (site/publico/contas-app.mjs). Criado uma vez, como o de adicionar fonte.
const contasDoApp=criarContasDoApp({elemento,api,aoMudar:()=>atualizar()});
const SECOES={
  saude:{titulo:tx('Saúde'),render(c) {
    const saude=estado.saude;if(!saude)return {resumo:tx('Sem leitura da saúde.')};
    c.append(lista(saude.itens.map(i=>{
      const p=elemento('i',undefined,'ponto');p.style.setProperty('--c',COR_ESTADO[i.estado]||'var(--muted)');
      const partes=[elemento('strong',i.nome),elemento('small',i.texto)];
      const li=fixa(partes);li.firstChild.prepend(p);li.dataset.id=i.id;return li;
    })));
    c.lastChild.classList.add('saude');
    return {resumo:saude.resumo,estado:saude.estado};
  }},
  consumo:{titulo:tx('Consumo de hoje'),render(c) {
    const u=estado.consumo;if(!u)return {resumo:tx('Sem bloco de consumo.')};
    const barrados=u.pessoas.filter(p=>p.estourou&&p.teto.bloqueia),ultimo=u.modelo.ultimo;
    const provedores=u.provedores.length?u.provedores:['principal','reserva'].filter(papel=>u.modelo[papel]).map(papel=>({id:u.modelo[papel].split('/')[0],papel,modelo:u.modelo[papel],estado:'sem-medicao',saldo:null,motivo:tx('sem medição do provedor'),quando:null,piso:null,abaixoDoPiso:false}));
    const ul=elemento('ul',undefined,'cps');ul.append(...u.pessoas.map(cartaoPessoa));
    c.append(u.pessoas.length?ul:vazio(tx('Nenhuma pessoa cadastrada.')));
    c.append(elemento('h3',tx('Modelos'),'sub-titulo'),provedores.length?lista(provedores.map(p=>linhaProvedor(p,ultimo))):vazio(tx('Modelo indisponível na configuração.')));
    return {estado:barrados.length?'problema':'',resumo:barrados.length?tx`${barrados.map(p=>nomePessoa(p.id)).join(', ')} ${barrados.length===1?tx('atingiu'):tx('atingiram')} o teto de hoje.`
      :!u.total?tx('Sem leitura do uso de hoje.'):!u.total.chamadasModelo?tx('Nenhum uso registrado hoje.')
      :tx`${dinheiro(u.total.usd)} hoje, em ${quantos(u.total.chamadasModelo,tx('resposta'),tx('respostas'))}.`};
  }},
  pessoas:{titulo:tx('Pessoas no escritório'),tipo:'pessoa',render(c) {
    // Papel, liberações e registro de uso ficam na tela Pessoas (/pessoas).
    const p=elemento('p',undefined,'nova'),a=elemento('a',tx('Permissões e uso'),'acao pri');a.href='/pessoas';a.dataset.k='nova:pessoas';p.append(a);c.append(p);
    c.append(estado.pessoas.length?lista(estado.pessoas.map(p=>linha(p,'pessoa',`${p.papel==='dono'?tx('Dono do escritório'):tx('Colaborador')}. ${p.ultimaAtividade?tx('Último registro: ')+hora(p.ultimaAtividade):tx('Sem atividade registrada')}`,`${p.crons} cron${p.crons===1?'':'s'}`,elemento('span',p.nome[0],'avatar'))))
      :vazio(tx('Nenhuma pessoa cadastrada. Os perfis aparecerão depois do cadastro.')));
    return {resumo:tx('Perfis cadastrados e atividade observada.')};
  }},
  rotinas:{titulo:tx('Tarefas agendadas'),tipo:'cron',render(c) {
    const agente=agenteSelecionado(),pessoa=agente?null:pessoaSelecionada(),crons=agente?rotinasDoAgente(estado,agente):estado.crons.filter(x=>!pessoa||x.pessoa===pessoa);
    c.append(nova(tx('Nova rotina'),'rotina'),crons.length?lista(crons.map(x=>linha(x,'cron',x.status==='desligada'?tx`${nomePessoa(x.pessoa)}. Desligada, não roda. Última: ${hora(x.ultima)}.`:tx`${nomePessoa(x.pessoa)}. Próxima: ${x.proxima?hora(x.proxima):tx('fora dos próximos 7 dias')}. Última: ${hora(x.ultima)}.`,x.status==='desligada'?'desligada':x.resultado==='sem registro'?x.status:x.resultado)))
      :vazio(agente?tx('Nenhuma rotina para este agente.'):pessoa?tx('Nenhum cron aprovado para esta pessoa.'):tx('Nenhuma tarefa agendada. Crie a primeira pelo botão acima.')));
    return {resumo:(agente?(estado.agentes.find(a=>a.id===agente)?.nome??agente)+'. ':pessoa?nomePessoa(pessoa)+'. ':'')+tx`Próximas execuções no horário de ${CIDADE}.`};
  }},
  skills:{titulo:tx('Skills disponíveis'),tipo:'skill',render(c) {
    c.append(nova(tx('Nova skill'),'skill'),estado.skills.length?lista(estado.skills.map(s=>{
      const li=linha(s,'skill',s.descricao),abrir=elemento('a',undefined,'abre');abrir.href=`/skill?skill=${encodeURIComponent(s.id)}`;
      abrir.setAttribute('aria-label',tx`Abrir Markdown e chat da skill ${s.nome||s.id}`);
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.innerHTML='<path d="m9 6 6 6-6 6"/>';
      abrir.append(svg);li.append(abrir);return li;
    })):vazio(tx('Nenhuma skill no índice compartilhado.')));
    return {resumo:tx('O repertório compartilhado do agente.')};
  }},
  conexoes:{titulo:tx('Conexões'),tipo:'fonte',render(c) {
    c.append(adicionar??=criarAdicionar());
    if(estado.conexoes.some(f=>f.id==='composio'&&f.estado==='configurado'))c.append(botaoComposio());
    c.append(lista(estado.conexoes.map(f=>linha(f,'fonte',f.nota||tx('Sem medição de acesso'),f.estado,pastilha(f.id,f.modelo,f.estado==='não configurado'?'off':'',f.marca)))));
    return {resumo:tx('Configurado não significa conectado.')};
  }},
  erros:{titulo:tx('Erros da semana'),render(c) {
    const pessoa=pessoaSelecionada(),grupos=errosPara(estado,pessoa);
    c.append(grupos.length?lista(grupos.map(g=>{
      const tag=elemento('span',`${g.total}x`,'tag');tag.style.setProperty('--c','var(--red)');
      return fixa([elemento('strong',`${g.origem}: ${g.tipo}`),elemento('small',tx`${g.pessoas.length} ${g.pessoas.length===1?tx('pessoa'):tx('pessoas')}${g.pessoas.length?' ('+g.pessoas.map(nomePessoa).join(', ')+')':''}. Primeira: ${hora(g.primeira)}. Última: ${hora(g.ultima)}.`)],tag);
    })):vazio(pessoa?tx('Nenhum erro registrado para esta pessoa nos últimos 7 dias.'):tx('Nenhum erro registrado nos últimos 7 dias.')));
    return {resumo:(pessoa?nomePessoa(pessoa):tx('Todos os perfis'))+tx('. Últimos 7 dias, por origem e tipo.')};
  }},
  atividade:{titulo:tx('Atividade recente'),render(c) {
    const pessoa=pessoaSelecionada(),eventos=atividadePara(estado,selecionado,pessoa);
    c.append(eventos.length?lista(eventos.map(e=>{
      const tag=elemento('span',rotuloEstado(e.status),'tag');tag.style.setProperty('--c',e.status==='falha'?'var(--red)':e.status==='entregue'?'var(--green)':'var(--muted)');
      return fixa([elemento('strong',e.categoria!=='outro'?`${e.origem}: ${e.categoria}`:e.fonte||e.origem),elemento('small',`${hora(e.quando)} · ${e.pessoa?nomePessoa(e.pessoa):tx('Sistema')}`)],tag);
    })):vazio(selecionado?.tipo==='skill'?tx('Sem telemetria por skill. Não há associação com execuções no registro.'):pessoa?tx('Nenhuma atividade registrada para esta pessoa.'):tx('Nenhuma atividade registrada para esta seleção.')));
    return {resumo:(pessoa?nomePessoa(pessoa):tx('Todos os perfis'))+(selecionado&&selecionado.tipo!=='pessoa'?` / ${selecionado.id}`:'')+tx('. Apenas metadados operacionais.')};
  }},
};
// Redesenha a seção aberta. Na leitura a cada 5 s mantém o foco do teclado e não repete a entrada das linhas.
function renderSecao(entrando) {
  if(!secao)return;
  // Aberta pelo endereço antes da primeira leitura: título já certo, conteúdo chega com o estado.
  if(!estado){$('secao-titulo').textContent=SECOES[secao].titulo;$('secao-resumo').textContent=tx('Carregando…');$('secao-resumo').dataset.estado='';$('corpo').replaceChildren();return;}
  const corpo=$('corpo'),foco=corpo.contains(document.activeElement)?document.activeElement.dataset.k:null,rolagem=corpo.scrollTop;
  corpo.replaceChildren();corpo.classList.toggle('entra',entrando);
  const r=SECOES[secao].render(corpo);
  $('secao-titulo').textContent=SECOES[secao].titulo;$('secao-resumo').textContent=r.resumo;$('secao-resumo').dataset.estado=r.estado||'';
  if(!entrando)corpo.scrollTop=rolagem;
  if(foco)Array.from(corpo.querySelectorAll('[data-k]')).find(b=>b.dataset.k===foco)?.focus({preventScroll:true});
}
function abrirSecao(id,manter) {
  if(id==='mapa'||(id===secao&&!manter))id=null;
  const mudou=id!==secao;secao=id;
  // O Painel do menu fica aceso com o mapa e com qualquer aba dele; a aba Mapa, com o mapa e com as seções do menu.
  const acesos={trilho:'mapa'};
  for(const a of document.querySelectorAll('#trilho [data-s],#eu-menu [data-s]')){if(a.dataset.s===acesos[a.parentElement.id])a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
  $('painel').classList.toggle('on',!!secao);mapa.abrirPainel(!!secao);mapa.destacar(secao?SECOES[secao].tipo:null);
  renderSecao(mudou);
}

// Cada nó do mapa tem um botão dentro do <canvas>: é por ele que teclado e leitor de tela chegam ao nó.
let nosNaTela='';
const NOME_TIPO={pessoa:tx('pessoa'),agente:tx('agente'),cron:tx('rotina'),skill:tx('skill'),fonte:tx('fonte')};
function renderNosDoMapa() {
  const grupos=[['pessoa',estado.agentes??estado.pessoas],['cron',estado.crons],['skill',estado.skills],['fonte',estado.conexoes]];
  const marca=JSON.stringify(grupos.map(([tipo,itens])=>itens.map(i=>[tipo,i.id,i.nome,i.estado,i.resultado,i.personagem])));if(marca===nosNaTela)return;nosNaTela=marca;
  const foco=document.activeElement?.closest?.('#nos-do-mapa')?document.activeElement.dataset.k:null;
  $('nos-do-mapa').replaceChildren(...grupos.flatMap(([tipo,itens])=>itens.map(item=>{
    const li=elemento('li'),b=elemento('button',`${item.nome||item.id}, ${NOME_TIPO[item.personagem?'agente':tipo]}${item.estado?', '+rotuloEstado(item.estado):falhou(item)?tx(', falha'):''}`);b.type='button';b.dataset.k=tipo+':'+item.id;li.dataset.id=tipo+':'+item.id;
    b.addEventListener('focus',()=>mapa.focar(tipo,item.id));b.addEventListener('blur',()=>mapa.focar(null));b.addEventListener('click',()=>selecionar(item,tipo));
    li.append(b);return li;
  })));
  if(foco)Array.from($('nos-do-mapa').querySelectorAll('button')).find(b=>b.dataset.k===foco)?.focus();
}
function render(novos) {
  if(selecionado&&!itemSelecionado())limparSelecao(false);
  mapa.atualizar(estado,novos);renderNosDoMapa();
  const item=itemSelecionado();if(item)desenharDetalhe(item,selecionado.tipo);
  const navConsumo=document.querySelector('#eu-menu [data-s="consumo"]');if(navConsumo)navConsumo.hidden=!estado.consumo;if(!estado.consumo&&secao==='consumo')abrirSecao(null);
  renderSecao(false);
  $('dados-avisos').hidden=!estado.avisos.length;
  $('dados-avisos').textContent=tx('Alguns dados locais estão indisponíveis. Confira os arquivos de configuração.');
}
// Lê o estado e redesenha se mudou. `primeira`: a abertura da página, que vem do guardado (pegar-rapido.mjs) e recebe o
// estado da rede por trás; as releituras (a cada 5 s, o botão Atualizar) vão sempre à rede.
async function atualizar(primeira=false) {
  if(ocupado)return;ocupado=true;$('atualizar').disabled=true;
  try {
    const resposta=primeira===true?await pegarRapido('/api/estado',r=>receber(r).catch(()=>{})):await fetch('/api/estado',{cache:'no-store'});
    await receber(resposta);
  } catch {
    $('erro').textContent=tx('Não foi possível atualizar. Confira se o servidor está aberto e tente novamente.');$('erro').hidden=false;
    $('atualizacao').textContent=estado?tx('Exibindo a última leitura'):tx('Leitura indisponível');
    if(!estado&&secao)$('secao-resumo').textContent=tx('Leitura indisponível.');
  } finally {ocupado=false;$('atualizar').disabled=false;}
}
async function receber(resposta) {
    if(resposta.status===401){location.href='/entrar';return;}if(!resposta.ok)throw new Error();
    const novo=await resposta.json(),chave=e=>JSON.stringify(e);
    const novas=estado?novo.atividade.filter(e=>!anterior.has(chave(e))):[];
    // A hora da leitura do uso muda a cada pedido: fora da assinatura, senão a seção aberta redesenharia a cada 5 s.
    const proximaAssinatura=JSON.stringify({...novo,atualizadoEm:null,consumo:novo.consumo&&{...novo.consumo,uso:null}});estado=novo;
    anterior=new Set(novo.atividade.map(chave));
    if(assinatura!==proximaAssinatura){assinatura=proximaAssinatura;render(novas);}
    $('erro').hidden=true;
    $('atualizacao').textContent=tx('Atualizado às ')+new Intl.DateTimeFormat(locale,{timeZone:FUSO,hour:'2-digit',minute:'2-digit'}).format(new Date(estado.atualizadoEm));
}
$('atualizar').addEventListener('click',()=>ocupar($('atualizar'),tx('Atualizando…'),atualizar));
$('limpar').addEventListener('click',()=>limparSelecao());
$('fechar-painel').addEventListener('click',()=>abrirSecao(null));
// No trilho as seções são links (/#skills): aqui abrem sem sair da página; Conversa navega.
for(const a of document.querySelectorAll('#trilho [data-s],#eu-menu [data-s]'))if(a.dataset.s==='mapa'||(Object.hasOwn(SECOES,a.dataset.s)&&a.getAttribute('href').startsWith('/mapa#')))a.addEventListener('click',e=>{e.preventDefault();if(estado)abrirSecao(a.dataset.s);});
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
function abrirDoEndereco() {const id=location.hash.slice(1);if(Object.hasOwn(SECOES,id)&&!document.querySelector(`#trilho [data-s="${id}"],#eu-menu [data-s="${id}"]`)?.hidden)abrirSecao(id,true);}
addEventListener('hashchange',abrirDoEndereco);
// A volta do login de um app (/mapa?fonte=<id>) abre Conexões e segue para o resumo das ferramentas.
function voltaDoLogin() {
  const q=new URLSearchParams(location.search);
  // Vindo de Pessoas ("Ligar outro aplicativo"): abre Conexões já no Adicionar fonte.
  if(q.get('nova')==='fonte'){history.replaceState(null,'','/mapa#conexoes');abrirSecao('conexoes',true);(adicionar??=criarAdicionar()).focar();return;}
  if(!q.has('fonte')&&!q.has('fonte_erro'))return;
  history.replaceState(null,'','/mapa');abrirSecao('conexoes',true);(adicionar??=criarAdicionar()).retornar(q.get('fonte'));
}
abrirDoEndereco();delete document.documentElement.dataset.secao;atualizar(true).then(voltaDoLogin);setInterval(()=>{if(!document.hidden)atualizar();},5000);
