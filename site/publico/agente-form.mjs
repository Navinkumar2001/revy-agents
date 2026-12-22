// Formulário do agente, compartilhado por "Novo agente" e "Configurar". As partes puras (prévia, ideias, estado) não tocam o DOM.
import { tx, txHtml } from './idioma.mjs';
import { avatarHtml, escapar } from './personagens.mjs';
import { marcaFonte } from './galaxia.mjs';
import { nomeDaConta } from './nomes-contas.mjs';
import { anelHtml } from './espera.mjs';

export const limiteInstrucoes = 4000, contadorDesde = 3500;
const NOMES = {
  revy: tx('Preto com a luzinha'), carreira: tx('Azul de gravata'), trabalho: tx('Laranja com o notebook'), financas: tx('Verde com a moeda'), prospeccao: tx('Roxo com o binóculo'),
  ideias: tx('Preto com a lâmpada'), atendimento: tx('Azul com o balão de conversa'), agenda: tx('Laranja com o calendário'), vendas: tx('Verde com o gráfico'), divulgacao: tx('Roxo com o megafone'),
};
// `contas` são toolkits: vale a primeira conta das opções com esse toolkit (ou id).
export const IDEIAS = [
  { rotulo: tx('Organizar minha agenda'), personagem: 'agenda', nome: tx('Agenda'), faz: tx('Cuida dos meus compromissos e me avisa antes de cada um.'), instrucoes: tx('Leia os convites que chegam por email e me pergunte antes de aceitar. Me avise 30 minutos antes de cada compromisso pelo Telegram.'), contas: ['gmail', 'telegram'] },
  { rotulo: tx('Acompanhar as vendas'), personagem: 'vendas', nome: tx('Vendas'), faz: tx('Junta os pedidos da semana e me mostra como estamos indo.'), instrucoes: tx('Toda segunda de manhã, me mande o total da semana anterior e compare com a semana de antes. Só leia, nunca altere nada.'), contas: ['gmail', 'telegram'] },
  { rotulo: tx('Divulgar nas redes'), personagem: 'divulgacao', nome: tx('Divulgação'), faz: tx('Prepara posts e campanhas para eu aprovar.'), instrucoes: tx('Escreva posts curtos e animados sobre as novidades da loja. Nunca publique sem eu aprovar.'), contas: ['telegram'] },
  { rotulo: tx('Desenvolver código'), personagem: 'trabalho', nome: tx('Desenvolvedor'), faz: tx('Leva um pedido de código até a PR: grill, spec, código e checagem.'), instrucoes: tx('Trabalhe por cards: cada pedido vira um card, com a conversa e os arquivos dele.\nSó pergunte com botões de resposta; nunca com texto solto.\nNunca empurre código nem faça merge: quem abre a PR é o servidor.\nOs arquivos do card ficam na pasta de trabalho, nunca no repo.'), contas: ['github', 'navegador'], esteira: {} },
  { rotulo: tx('Prospectar clientes'), personagem: 'prospeccao', nome: tx('Prospecção'), faz: tx('Acha negócios no Google Maps, monta a fila e prepara a abordagem.'), instrucoes: '', contas: [], prospeccao: {} },
];

// Ideia com esteira (o Desenvolvedor) só com o módulo `desenvolvedor` ligado (`opcoes.desenvolvedor`). O data-i é o índice em IDEIAS.
export const ideiasHtml = (opcoes) => IDEIAS.map((d, i) => ((d.esteira && opcoes?.desenvolvedor !== true) || (d.prospeccao && opcoes?.prospeccao !== true) ? ''
  : `<button type="button" data-i="${i}">${escapar(d.rotulo)}</button>`)).join('');

export function aplicarIdeia(estado, ideia, opcoes) {
  const contas = ideia.contas.map((t) => opcoes.contas.find((c) => c.toolkit === t || c.id === t)?.id).filter(Boolean);
  // A esteira vale a da ideia; sem ela, some (a ideia anterior não deixa resto). O modelo não é do agente: é da conversa.
  const { esteira, prospeccao, aprende, ...resto } = estado;
  return { ...resto, aprende: aprende !== false, nome: ideia.nome, faz: ideia.faz, instrucoes: ideia.instrucoes, personagem: ideia.personagem, contas: [...new Set(contas)],
    ...(ideia.esteira && { esteira: structuredClone(ideia.esteira) }), ...(ideia.prospeccao && { prospeccao: structuredClone(ideia.prospeccao) }) };
}

// Modelo pronto -> `inicial` do formulário. As `contas` do modelo são tipos (gmail): marca as contas da pessoa desse tipo.
// `faltam` são os tipos que a pessoa ainda não conectou, para a tela avisar.
const NOMES_DE_TIPO = { gmail: tx('Gmail'), googlecalendar: tx('Google Agenda'), instagram: tx('Instagram'), metaads: tx('Meta Ads'), excel: tx('Excel'), googlesheets: tx('Google Sheets'), notion: tx('Notion'), trello: tx('Trello'), asana: tx('Asana'), clickup: 'ClickUp', googledrive: tx('Google Drive'), googledocs: tx('Google Docs'), one_drive: 'OneDrive', googleads: tx('Google Ads'), custom_plaud: tx('Plaud'), timesheet: tx('Timesheet') };
// Contas que não se conectam em Conexões: só existem em algumas instalações. Sem elas em `opcoes.contas`, o modelo nem as cita.
const ESPECIAIS = ['timesheet', 'navegador'];
export const citaveis = (tipos, opcoes) => (tipos ?? []).filter((t) => !ESPECIAIS.includes(t) || opcoes.contas.some((c) => c.id === t));
export const nomeDoTipo = (t) => NOMES_DE_TIPO[t] ?? t;
// `algumaDas` são tipos em que basta ter um: marca todas as contas da pessoa desses tipos; só é falta (`faltaAlguma`) se ela não tem nenhuma.
export function inicialDoModelo(modelo, opcoes) {
  const contas = [], faltam = [], dos = (tipo) => opcoes.contas.filter((c) => c.toolkit === tipo || c.id === tipo);
  for (const tipo of citaveis(modelo.contas, opcoes)) {
    const dele = dos(tipo);
    if (dele.length) contas.push(...dele.map((c) => c.id)); else faltam.push(tipo);
  }
  const opcoesDele = citaveis(modelo.algumaDas, opcoes), alguma = opcoesDele.flatMap(dos);
  contas.push(...alguma.map((c) => c.id));
  const faltaAlguma = opcoesDele.length && !alguma.length ? opcoesDele : [];
  return { inicial: { nome: modelo.nome, faz: modelo.faz, instrucoes: modelo.instrucoes, personagem: modelo.personagem, aprende: modelo.aprende, contas: [...new Set(contas)] }, faltam, faltaAlguma };
}
const listaOu = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} ou ${l.at(-1)}` : l[0]);
// O aviso de contas que faltam ao aplicar um modelo ('' quando não falta nada).
export function avisoDoModelo(faltam, faltaAlguma = []) {
  const fixa = faltam.length ? tx`Este modelo usa ${faltam.map(nomeDoTipo).join(tx(' e '))}. Conecte em Conexões para ele poder usar.` : '';
  const uma = faltaAlguma.length ? tx`Este modelo usa ${listaOu(faltaAlguma.map(nomeDoTipo))}. ${faltaAlguma.length > 1 ? tx('Conecte um deles em Conexões.') : tx('Conecte em Conexões para ele poder usar.')}` : '';
  return [fixa, uma].filter(Boolean).join(' ');
}

// A pessoa já escreveu algo que um modelo apagaria? Compara os textos com o modelo aplicado (ou com o vazio).
export function mexido(estado, modelo) {
  return ['nome', 'faz', 'papel', 'grupo', 'instrucoes'].some((c) => (estado[c] ?? '').trim() !== (modelo?.[c] ?? '').trim());
}

// `esteira.repos` (a lista de repos de antes de 11 dez) não entra no formulário: o repo agora é de cada card.
const semRepos = ({ repos: _, ...resto }) => resto;
export function estadoInicial(inicial, opcoes) {
  if (inicial) return { nome: inicial.nome, faz: inicial.faz, papel: inicial.papel ?? '', grupo: inicial.grupo ?? '', instrucoes: inicial.instrucoes ?? '', personagem: inicial.personagem, contas: [...(inicial.contas ?? [])], aprende: inicial.aprende === true, ...(inicial.esteira ? { esteira: semRepos(inicial.esteira) } : inicial.prospeccao ? { prospeccao: inicial.prospeccao } : {}) };
  // Agente novo já nasce aprendendo; quem já existe começa desligado (ausente no registro).
  return { nome: '', faz: '', papel: '', grupo: '', instrucoes: '', personagem: 'ideias', contas: [], aprende: true };
}

const svgDe = (m) => `<svg viewBox="${m.vb}" aria-hidden="true">${m.miolo}</svg>`;
const pastilha = (conteudo, classe = '') => `<span class="brand-chip${classe}" aria-hidden="true">${conteudo}</span>`;
// Marcas da Composio desenhadas em preto: pedem a pastilha clara, como as de galaxia.mjs.
const MARCAS_PRETAS = new Set(['github', 'notion']);
function pastilhaDaConta(c) {
  if (c.marca) return pastilha(`<img src="${escapar(c.marca)}" alt="">`, MARCAS_PRETAS.has(c.toolkit) ? ' light' : '');
  const m = marcaFonte(c.toolkit);
  return m ? pastilha(svgDe(m), m.clara ? ' light' : '') : pastilha(escapar([...nomeDoTipo(c.toolkit)][0].toUpperCase()));
}
// As contas que o modelo usa, como marcas (até `max`, e "+N" para o resto): a conta da pessoa desse tipo, ou a marca do tipo quando ela ainda não conectou.
export function marcasDoModelo(modelo, opcoes, max = 4) {
  const tipos = [...citaveis(modelo.contas, opcoes), ...citaveis(modelo.algumaDas, opcoes)];
  const marca = (tipo) => `<span class="mdl-conta" title="${escapar(nomeDoTipo(tipo))}">${pastilhaDaConta(opcoes.contas.find((x) => x.toolkit === tipo || x.id === tipo) ?? { toolkit: tipo, marca: opcoes.marcas?.[tipo] })}</span>`;
  const cabem = tipos.length > max ? max - 1 : tipos.length, resto = tipos.slice(cabem);
  return tipos.slice(0, cabem).map(marca).join('') + (resto.length ? `<span class="mdl-mais" title="${escapar(resto.map(nomeDoTipo).join(', '))}" aria-hidden="true">+${resto.length}</span>` : '');
}
// O cartão da equipe como vai ficar, com o que já foi preenchido.
export function previaHtml(estado, opcoes) {
  const marcas = opcoes.contas.filter((c) => estado.contas.includes(c.id)).map(pastilhaDaConta).join('');
  return `<div class="ag vidro">${avatarHtml({ nome: estado.nome || tx('Novo agente'), personagem: estado.personagem }, 160, 'deco')}`
    + `<b>${escapar(estado.nome || tx('Novo agente'))}</b><span class="faz">${escapar(estado.faz || tx('O que ele faz aparece aqui.'))}</span>`
    + `<span class="contas">${marcas}</span></div>`;
}

const personagensHtml = (opcoes, sel) => txHtml`<div class="personagens" role="radiogroup" aria-label="Personagem">${opcoes.personagens.map((id) =>
  `<button type="button" class="personagem" role="radio" data-p="${escapar(id)}" aria-checked="${id === sel}" aria-label="${escapar(NOMES[id] ?? id)}" title="${escapar(NOMES[id] ?? id)}"><img src="/personagens/${escapar(id)}.png" alt=""></button>`).join('')}</div>`;
// Sem conta conectada, a lista diz isso e leva a Conexões, onde se conecta.
const SEM_CONTAS = txHtml('<li><p class="vazio">Nenhuma conta conectada ainda. <a href="/conexoes">Conectar em Conexões</a></p></li>');
const contasHtml = (opcoes, sel) => (!opcoes.contas.length ? SEM_CONTAS : opcoes.contas.map((c) => `<li><div class="linha fixa">${pastilhaDaConta(c)}<span class="txt"><strong>${escapar(nomeDaConta(c))}</strong></span>`
  + `<button type="button" class="troca" role="switch" data-c="${escapar(c.id)}" aria-checked="${sel.includes(c.id)}" aria-label="${escapar(nomeDaConta(c))}"></button></div></li>`).join(''));
// Papel (etiqueta na lista) e Grupo (a Revy não tem). Os grupos que já existem vêm como sugestão, mas o texto é livre.
export const papelEGrupoHtml = (opcoes, revy) => txHtml`<div class="campo-par">
<div class="campo-m"><label for="af-papel">Papel <span class="opc">(opcional)</span></label><input id="af-papel" data-af="papel" maxlength="20" autocomplete="off" placeholder="Ex.: Secretária" aria-describedby="af-papel-dica"><small id="af-papel-dica">Etiqueta curta ao lado do nome na lista.</small></div>
${revy ? '' : txHtml`<div class="campo-m"><label for="af-grupo">Grupo <span class="opc">(opcional)</span></label><input id="af-grupo" data-af="grupo" maxlength="30" autocomplete="off" list="af-grupos" placeholder="Ex.: Trabalho" aria-describedby="af-grupo-dica"><small id="af-grupo-dica">Agentes do mesmo grupo ficam juntos na lista.</small><datalist id="af-grupos">${(opcoes.grupos ?? []).map((g) => `<option value="${escapar(g)}">`).join('')}</datalist></div>`}
</div>`;

// "Melhorar com IA" (DESIGN.md): o botão no cabeçalho de "Quem ele é", e a sugestão logo abaixo das Instruções.
const BRILHO = '<svg class="ai-brilho" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2 6 7 3-7 2-2 7-3-7-6-2 6-3Z"/></svg>';
const BOTAO_IA = txHtml`<button type="button" class="ai-botao" data-ai="melhorar">${BRILHO}<span>Melhorar com IA</span></button>`;
const osso = (classe) => `<span class="osso ${classe}"></span>`;
const SUGESTAO_HTML = txHtml`<div class="ai">
<p class="so-leitor" role="status" data-ai="aviso"></p>
<div class="ai-caixa ai-espera" data-ai="espera" hidden><div class="ai-espera-linha"><span class="ai-anel" data-ai="anel"></span><span>Reescrevendo o seu texto…</span><button type="button" class="acao fantasma" data-ai="cancelar">Cancelar</button></div>
<div class="ai-ossos" aria-hidden="true">${osso('curto')}${osso('frase')}${osso('curto')}${osso('larga')}${osso('larga')}${osso('frase')}</div></div>
<section class="ai-caixa ai-sug" data-ai="sug" aria-labelledby="af-ai-titulo" hidden>
<h3 id="af-ai-titulo" tabindex="-1">${BRILHO}<span>É isso que você quer?</span></h3>
<p class="erro" role="alert" data-ai="erro-sug" hidden></p>
<div class="ai-texto"><h4>O que ele faz</h4><p class="ai-faz" data-ai="sug-faz"></p>
<h4 id="af-ai-instr">Instruções</h4><div class="ai-instr" data-ai="sug-instrucoes" role="group" aria-labelledby="af-ai-instr"></div></div>
<div class="ai-acoes"><button type="button" class="acao pri" data-ai="usar">Usar este texto</button><button type="button" class="acao fantasma" data-ai="descartar">Descartar</button></div>
<div class="ai-outra"><label for="af-ai-ajuste">O que mudar? <span class="opc">(opcional)</span></label><div><input id="af-ai-ajuste" data-ai="ajuste" maxlength="300" autocomplete="off" enterkeyhint="send" placeholder="Mais curto, e me avise às 22h"><button type="button" class="acao" data-ai="outra">Gerar outra</button></div></div>
</section>
<p class="erro ai-erro" role="alert" data-ai="erro" hidden></p>
<p class="ai-trocado" data-ai="trocado" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg><span>Texto trocado.</span><button type="button" data-ai="desfazer">Desfazer</button></p>
</div>`;

// O pedido à IA e a sugestão. `ler()` devolve o estado do formulário e `trocar(textos)` grava faz/instruções nele.
// Devolve `fechar()` (cancela o pedido e tira a sugestão) e `editou()` (o Desfazer some).
function ligarMelhorar({ raiz, melhorar, ler, trocar }) {
  const el = (n) => raiz.querySelector(`[data-ai="${n}"]`), campo = (n) => raiz.querySelector(`[data-af="${n}"]`);
  const botao = el('melhorar'), dica = raiz.querySelector('.ai-dica');
  let pedido = null, sugestao = null, antes = null;
  // O campo só aponta para a dica enquanto ela aparece: descrição escondida também é lida pelo leitor de tela.
  const mostrarDica = (sim) => { dica.hidden = !sim; if (sim) campo('faz').setAttribute('aria-describedby', dica.id); else campo('faz').removeAttribute('aria-describedby'); };
  const avisar = (texto) => { el('aviso').textContent = texto; };
  const mostrarNaTela = (alvo) => alvo.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  function ocupar(sim) {
    if (sim) botao.setAttribute('aria-busy', 'true'); else botao.removeAttribute('aria-busy');
    botao.querySelector('span').textContent = sim ? tx('Melhorando…') : tx('Melhorar com IA');
    for (const c of ['faz', 'instrucoes']) campo(c).readOnly = sim;
    el('espera').hidden = !sim;
    el('anel').innerHTML = sim ? anelHtml(22) : ''; // o anel só existe enquanto se espera
  }
  function semDesfazer() { antes = null; el('trocado').hidden = true; }
  // A caixa de Instruções cresce para mostrar o texto trocado (até 360px); vazio devolve o tamanho de antes.
  const altura = (px) => { campo('instrucoes').style.height = px; };
  // Para o pedido em curso (a resposta atrasada é ignorada) e volta ao que havia: a sugestão anterior, se tinha.
  function cancelar() {
    if (!pedido) return;
    pedido.abort(); pedido = null; ocupar(false); el('sug').hidden = !sugestao; avisar('');
  }
  function fechar() {
    cancelar(); sugestao = null; el('sug').hidden = true; el('erro').hidden = true; el('erro-sug').hidden = true; el('ajuste').value = ''; mostrarDica(false); avisar('');
  }
  function pintar() {
    el('sug-faz').textContent = sugestao.faz;
    const instr = el('sug-instrucoes');
    instr.textContent = sugestao.instrucoes;
    const sec = el('sug');
    sec.hidden = false;
    // Só o texto que passa da altura ganha rolagem própria, e então entra na ordem do Tab.
    instr.scrollTop = 0;
    if (instr.scrollHeight > instr.clientHeight) instr.tabIndex = 0; else instr.removeAttribute('tabindex');
    sec.classList.remove('chegou'); void sec.offsetWidth; sec.classList.add('chegou');
  }
  async function gerar() {
    if (pedido) return;
    const e = ler();
    semDesfazer(); el('erro').hidden = true; el('erro-sug').hidden = true;
    if (!e.faz.trim() && !e.instrucoes.trim()) { mostrarDica(true); campo('faz').focus(); return; }
    mostrarDica(false);
    const ajuste = el('ajuste').value.trim(), meu = new AbortController();
    const corpo = { nome: e.nome, faz: e.faz, instrucoes: e.instrucoes, ...(sugestao && ajuste && { ajuste }), ...(sugestao && { anterior: sugestao }) };
    const tinhaFoco = el('sug').contains(document.activeElement);
    pedido = meu; el('sug').hidden = true; ocupar(true); avisar(tx('Reescrevendo o seu texto.'));
    if (tinhaFoco) el('cancelar').focus({ preventScroll: true });
    mostrarNaTela(el('espera'));
    try {
      const d = await melhorar(corpo, meu.signal);
      if (pedido !== meu) return;
      // O texto mudou enquanto a IA escrevia: a resposta é sobre outra coisa.
      const agora = ler();
      if (agora.faz !== e.faz || agora.instrucoes !== e.instrucoes) { cancelar(); return; }
      if (typeof d.faz !== 'string' || typeof d.instrucoes !== 'string') throw new Error(tx('A IA respondeu de um jeito inesperado. Tente de novo.'));
      sugestao = { faz: d.faz.slice(0, 160), instrucoes: d.instrucoes.slice(0, limiteInstrucoes) };
      el('ajuste').value = '';
      const seguir = document.activeElement === document.body || raiz.querySelector('.ai').contains(document.activeElement) || document.activeElement === botao;
      pedido = null; ocupar(false); pintar(); avisar(tx('Sugestão pronta.'));
      if (seguir) el('sug').querySelector('h3').focus({ preventScroll: true });
      mostrarNaTela(el('sug'));
    } catch (erro) {
      if (pedido !== meu) return;
      pedido = null; ocupar(false); avisar('');
      el('sug').hidden = !sugestao;
      // Com sugestão na tela, o erro aparece dentro dela, junto do título.
      const onde = el(sugestao ? 'erro-sug' : 'erro');
      onde.textContent = erro.message; onde.hidden = false; mostrarNaTela(onde);
    }
  }
  const acoes = {
    melhorar: gerar,
    outra: gerar,
    cancelar: () => { cancelar(); botao.focus(); },
    descartar: () => { fechar(); botao.focus(); },
    usar: () => {
      if (!sugestao) return;
      const e = ler(), novo = sugestao;
      fechar(); antes = { faz: e.faz, instrucoes: e.instrucoes, altura: campo('instrucoes').style.height }; trocar(novo);
      const caixa = campo('instrucoes');
      if (caixa.scrollHeight > caixa.clientHeight) altura(`${Math.min(caixa.scrollHeight + 2, 360)}px`);
      el('trocado').hidden = false; avisar(tx('Texto trocado.'));
      for (const c of ['faz', 'instrucoes']) { const x = campo(c); x.classList.remove('ai-trocou'); void x.offsetWidth; x.classList.add('ai-trocou'); }
      el('desfazer').focus({ preventScroll: true }); mostrarNaTela(el('trocado'));
    },
    desfazer: () => {
      if (!antes) return;
      altura(antes.altura); trocar({ faz: antes.faz, instrucoes: antes.instrucoes }); semDesfazer(); avisar(tx('Voltou o seu texto.')); botao.focus();
    },
  };
  raiz.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-ai]'); if (b && !b.disabled) acoes[b.dataset.ai]?.(); });
  el('ajuste').addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); gerar(); } });
  return {
    fechar: () => { fechar(); semDesfazer(); },
    travar: fechar,
    editou: (c) => { if (c === 'faz' || c === 'instrucoes') { semDesfazer(); mostrarDica(false); } },
  };
}

// Desenha o formulário em `raiz`; `aoMudar(estado)` roda a cada mudança (a página redesenha a prévia).
// `melhorar(corpo, sinal)` chama a IA; sem ela o botão "Melhorar com IA" não aparece.
export function montarFormulario({ raiz, opcoes, inicial, aoMudar, melhorar }) {
  let estado = estadoInicial(inicial, opcoes);
  const revy = inicial?.id === 'revy';
  raiz.classList.add('agente-form');
  raiz.innerHTML = txHtml`<div class="af-bloco vidro"><h2>Personagem</h2><div data-af="personagens"></div></div>
<div class="af-bloco vidro"><div class="af-cab"><h2>Quem ele é</h2>${melhorar ? BOTAO_IA : ''}</div>
${inicial ? '' : txHtml`<div class="ideias-rapidas" role="group" aria-label="Começar de uma ideia">${ideiasHtml(opcoes)}</div>`}
<label class="campo-m">Nome<input data-af="nome" maxlength="40" autocomplete="off" placeholder="Ex.: Atendimento"></label>
<label class="campo-m">O que ele faz<input data-af="faz" maxlength="160" autocomplete="off" placeholder="Uma frase. Aparece no cartão da equipe."></label>
${melhorar ? txHtml('<p class="ai-dica" id="af-ai-dica" hidden>Escreva aqui o que ele vai fazer, do seu jeito.</p>') : ''}
${papelEGrupoHtml(opcoes, revy)}
<label class="campo-m">Instruções<textarea data-af="instrucoes" maxlength="${limiteInstrucoes}" placeholder="Como ele deve trabalhar: o que pode fazer sozinho, o que sempre pergunta antes, o tom das respostas."></textarea><span class="contador" data-af="contador" hidden></span></label>
${melhorar ? SUGESTAO_HTML : ''}
<div class="af-aprende" data-af="aprende-bloco"><ul class="linhas"><li><div class="linha fixa"><span class="txt"><strong>Aprende com você</strong><small>Guarda sozinho o jeito que você gosta das coisas e avisa na conversa. Você vê e apaga tudo em <a href="/memoria${inicial?.id ? `?agente=${encodeURIComponent(inicial.id)}` : ''}">Memória</a>.</small></span><button type="button" class="troca" role="switch" data-aprende aria-checked="false" aria-label="Aprende com você"></button></div></li></ul></div></div>
<div class="af-bloco vidro"><h2>Contas que ele pode usar</h2><ul class="linhas" data-af="contas"></ul></div>`;
  const $ = (n) => raiz.querySelector(`[data-af="${n}"]`);
  const campos = ['nome', 'faz', 'papel', 'grupo', 'instrucoes'].filter((n) => $(n)); // a Revy não tem grupo
  const contador = () => { const n = estado.instrucoes.length; $('contador').hidden = n < contadorDesde; $('contador').textContent = `${n} / ${limiteInstrucoes}`; };
  function desenhar() {
    // O innerHTML recria os botões: devolve o foco ao que o tinha (mesmo data-p/c).
    const f = raiz.contains(document.activeElement) ? document.activeElement : null;
    const chave = f && ['p', 'c', 'aprende'].find((k) => f.dataset[k] !== undefined);
    $('personagens').innerHTML = personagensHtml(opcoes, estado.personagem);
    $('contas').innerHTML = contasHtml(opcoes, estado.contas);
    // A chave vale para todo tipo de agente, o Desenvolvedor e a Prospecção também.
    $('aprende-bloco').querySelector('[data-aprende]').setAttribute('aria-checked', String(estado.aprende === true));
    for (const c of campos) if ($(c).value !== estado[c]) $(c).value = estado[c];
    contador();
    if (chave) raiz.querySelector(chave === 'aprende' ? '[data-aprende]' : `[data-${chave}="${CSS.escape(f.dataset[chave])}"]`)?.focus();
  }
  const mudou = () => { desenhar(); aoMudar?.(estado); };
  const ia = melhorar && ligarMelhorar({ raiz, melhorar, ler: () => estado, trocar: ({ faz, instrucoes }) => { estado = { ...estado, faz, instrucoes }; mudou(); } });
  raiz.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.p) estado = { ...estado, personagem: b.dataset.p };
    else if (b.dataset.c) estado = { ...estado, contas: estado.contas.includes(b.dataset.c) ? estado.contas.filter((x) => x !== b.dataset.c) : [...estado.contas, b.dataset.c] };
    else if (b.dataset.aprende !== undefined) estado = { ...estado, aprende: estado.aprende !== true };
    else if (b.dataset.i) { ia?.fechar(); estado = aplicarIdeia(estado, IDEIAS[b.dataset.i], opcoes); }
    else return;
    mudou();
  });
  raiz.addEventListener('input', (e) => {
    const c = campos.find((n) => e.target === $(n)); if (!c) return;
    estado = { ...estado, [c]: e.target.value };
    ia?.editou(c); contador(); aoMudar?.(estado);
  });
  mudou();
  return {
    estado: () => ({ ...estado, contas: [...estado.contas] }),
    // Troca tudo pelo `inicial` (um modelo) ou volta ao branco; os ouvintes de cima seguem valendo.
    definir: (novo) => { ia?.fechar(); estado = estadoInicial(novo, opcoes); mudou(); },
    // Travar guarda o que já estava desabilitado para destravar sem liberar o que não devia.
    travar: (sim) => {
      if (sim) ia?.travar();
      raiz.querySelectorAll('button,input,textarea').forEach((x) => {
        if (sim) { x.dataset.travado = x.disabled ? '' : '1'; x.disabled = true; } else if (x.dataset.travado === '1') { x.disabled = false; delete x.dataset.travado; }
      });
    },
  };
}
