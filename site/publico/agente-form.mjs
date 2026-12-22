// Formulário do agente, compartilhado por "Novo agente" e "Configurar". As partes puras (prévia, ideias, estado) não tocam o DOM.
import { tx, txHtml } from './idioma.mjs';
import { avatarHtml, escapar } from './personagens.mjs';
import { marcaFonte } from './galaxia.mjs';
import { nomeDaConta } from './nomes-contas.mjs';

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

// Desenha o formulário em `raiz`; `aoMudar(estado)` roda a cada mudança (a página redesenha a prévia).
export function montarFormulario({ raiz, opcoes, inicial, aoMudar }) {
  let estado = estadoInicial(inicial, opcoes);
  const revy = inicial?.id === 'revy';
  raiz.classList.add('agente-form');
  raiz.innerHTML = txHtml`<div class="af-bloco vidro"><h2>Personagem</h2><div data-af="personagens"></div></div>
<div class="af-bloco vidro"><h2>Quem ele é</h2>
${inicial ? '' : txHtml`<div class="ideias-rapidas" role="group" aria-label="Começar de uma ideia">${ideiasHtml(opcoes)}</div>`}
<label class="campo-m">Nome<input data-af="nome" maxlength="40" autocomplete="off" placeholder="Ex.: Atendimento"></label>
<label class="campo-m">O que ele faz<input data-af="faz" maxlength="160" autocomplete="off" placeholder="Uma frase. Aparece no cartão da equipe."></label>
${papelEGrupoHtml(opcoes, revy)}
<label class="campo-m">Instruções<textarea data-af="instrucoes" maxlength="${limiteInstrucoes}" placeholder="Como ele deve trabalhar: o que pode fazer sozinho, o que sempre pergunta antes, o tom das respostas."></textarea><span class="contador" data-af="contador" hidden></span></label>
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
  raiz.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.p) estado = { ...estado, personagem: b.dataset.p };
    else if (b.dataset.c) estado = { ...estado, contas: estado.contas.includes(b.dataset.c) ? estado.contas.filter((x) => x !== b.dataset.c) : [...estado.contas, b.dataset.c] };
    else if (b.dataset.aprende !== undefined) estado = { ...estado, aprende: estado.aprende !== true };
    else if (b.dataset.i) estado = aplicarIdeia(estado, IDEIAS[b.dataset.i], opcoes);
    else return;
    mudou();
  });
  raiz.addEventListener('input', (e) => {
    const c = campos.find((n) => e.target === $(n)); if (!c) return;
    estado = { ...estado, [c]: e.target.value };
    contador(); aoMudar?.(estado);
  });
  mudou();
  return {
    estado: () => ({ ...estado, contas: [...estado.contas] }),
    // Troca tudo pelo `inicial` (um modelo) ou volta ao branco; os ouvintes de cima seguem valendo.
    definir: (novo) => { estado = estadoInicial(novo, opcoes); mudou(); },
    // Travar guarda o que já estava desabilitado para destravar sem liberar o que não devia.
    travar: (sim) => raiz.querySelectorAll('button,input,textarea').forEach((x) => {
      if (sim) { x.dataset.travado = x.disabled ? '' : '1'; x.disabled = true; } else if (x.dataset.travado === '1') { x.disabled = false; delete x.dataset.travado; }
    }),
  };
}
