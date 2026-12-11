// Formulário do agente, compartilhado por "Novo agente" e "Configurar". As partes puras (prévia, ideias, estado) não tocam o DOM.
import { avatarHtml, escapar } from './personagens.mjs';
import { marcaFonte } from './galaxia.mjs';

export const limiteInstrucoes = 4000, contadorDesde = 3500;
const MODELOS = {
  openclaw: { nome: 'DeepSeek', via: 'pelo OpenClaw', marca: 'deepseek' },
  'claude-code': { nome: 'DeepSeek', via: 'pelo Claude Code', marca: 'deepseek' },
  claude: { nome: 'Claude', via: 'pela sua assinatura', letra: 'C' },
};
const NOMES = {
  revy: 'Preto com a luzinha', carreira: 'Azul de gravata', trabalho: 'Laranja com o notebook', financas: 'Verde com a moeda', prospeccao: 'Roxo com o binóculo',
  ideias: 'Preto com a lâmpada', atendimento: 'Azul com o balão de conversa', agenda: 'Laranja com o calendário', vendas: 'Verde com o gráfico', divulgacao: 'Roxo com o megafone',
};
// `contas` são toolkits: vale a primeira conta das opções com esse toolkit (ou id).
export const IDEIAS = [
  { rotulo: 'Atender clientes no WhatsApp', personagem: 'atendimento', nome: 'Atendimento', faz: 'Responde os clientes no WhatsApp e me chama quando precisa.', instrucoes: 'Responda dúvidas sobre horário, preço e entrega. Pedido de desconto, reclamação ou qualquer coisa fora disso: me chame antes de responder.', contas: ['whatsapp', 'telegram'] },
  { rotulo: 'Organizar minha agenda', personagem: 'agenda', nome: 'Agenda', faz: 'Cuida dos meus compromissos e me avisa antes de cada um.', instrucoes: 'Leia os convites que chegam por email e me pergunte antes de aceitar. Me avise 30 minutos antes de cada compromisso pelo Telegram.', contas: ['gmail', 'telegram'] },
  { rotulo: 'Acompanhar as vendas', personagem: 'vendas', nome: 'Vendas', faz: 'Junta os pedidos da semana e me mostra como estamos indo.', instrucoes: 'Toda segunda de manhã, me mande o total da semana anterior e compare com a semana de antes. Só leia, nunca altere nada.', contas: ['gmail', 'telegram'] },
  { rotulo: 'Divulgar nas redes', personagem: 'divulgacao', nome: 'Divulgação', faz: 'Prepara posts e campanhas para eu aprovar.', instrucoes: 'Escreva posts curtos e animados sobre as novidades da loja. Nunca publique sem eu aprovar.', contas: ['telegram'] },
  { rotulo: 'Desenvolver código', personagem: 'trabalho', nome: 'Desenvolvedor', faz: 'Leva um pedido de código até a PR: grill, spec, código e checagem.', instrucoes: 'Trabalhe por cards: cada pedido vira um card, com a conversa e os arquivos dele.\nSó pergunte com botões de resposta; nunca com texto solto.\nNunca empurre código nem faça merge: quem abre a PR é o servidor.\nOs arquivos do card ficam na pasta de trabalho, nunca no repo.', contas: ['github', 'navegador'], modelo: 'claude', esteira: {} },
];

// Ideia com esteira (o Desenvolvedor) só com o módulo `desenvolvedor` ligado (`opcoes.desenvolvedor`). O data-i é o índice em IDEIAS.
export const ideiasHtml = (opcoes) => IDEIAS.map((d, i) => (d.esteira && opcoes?.desenvolvedor !== true ? ''
  : `<button type="button" data-i="${i}">${escapar(d.rotulo)}</button>`)).join('');

export function aplicarIdeia(estado, ideia, opcoes) {
  const contas = ideia.contas.map((t) => opcoes.contas.find((c) => c.toolkit === t || c.id === t)?.id).filter(Boolean);
  // Modelo e esteira valem os da ideia; sem eles, voltam ao padrão do formulário (a ideia anterior não deixa resto).
  const { esteira, ...resto } = estado;
  const padrao = (opcoes.modelos.find((m) => m.disponivel) ?? opcoes.modelos[0])?.id ?? 'openclaw';
  return { ...resto, nome: ideia.nome, faz: ideia.faz, instrucoes: ideia.instrucoes, personagem: ideia.personagem, contas: [...new Set(contas)],
    modelo: ideia.modelo ?? padrao, ...(ideia.esteira && { esteira: structuredClone(ideia.esteira) }) };
}

export function estadoInicial(inicial, opcoes) {
  if (inicial) return { nome: inicial.nome, faz: inicial.faz, instrucoes: inicial.instrucoes ?? '', personagem: inicial.personagem, modelo: inicial.modelo, contas: [...(inicial.contas ?? [])], ...(inicial.esteira && { esteira: inicial.esteira }) };
  return { nome: '', faz: '', instrucoes: '', personagem: 'ideias', modelo: (opcoes.modelos.find((m) => m.disponivel) ?? opcoes.modelos[0])?.id ?? 'openclaw', contas: [] };
}

const svgDe = (m) => `<svg viewBox="${m.vb}" aria-hidden="true">${m.miolo}</svg>`;
const pastilha = (conteudo, classe = '') => `<span class="brand-chip${classe}" aria-hidden="true">${conteudo}</span>`;
const nomeDaConta = (c) => { const t = (c.toolkit ?? '').charAt(0).toUpperCase() + (c.toolkit ?? '').slice(1); return c.apelido ? `${t} · ${c.apelido}` : t; };
function pastilhaDaConta(c) {
  if (c.marca) return pastilha(`<img src="${escapar(c.marca)}" alt="">`);
  const m = marcaFonte(c.toolkit);
  return m ? pastilha(svgDe(m), m.clara ? ' light' : '') : pastilha(escapar([...c.toolkit][0].toUpperCase()));
}
function pastilhaDoModelo(m) {
  const marca = m.marca && marcaFonte(m.marca);
  return marca ? pastilha(svgDe(marca), marca.clara ? ' light' : '') : pastilha(escapar(m.letra ?? ''), ' chip-claude');
}

// O cartão da equipe como vai ficar, com o que já foi preenchido.
export function previaHtml(estado, opcoes) {
  const m = MODELOS[estado.modelo] ?? MODELOS.openclaw;
  const marcas = opcoes.contas.filter((c) => estado.contas.includes(c.id)).map(pastilhaDaConta).join('');
  return `<div class="ag vidro">${avatarHtml({ nome: estado.nome || 'Novo agente', personagem: estado.personagem }, 160, 'deco')}`
    + `<b>${escapar(estado.nome || 'Novo agente')}</b><span class="faz">${escapar(estado.faz || 'O que ele faz aparece aqui.')}</span>`
    + `<span class="contas">${marcas}</span><span class="modelo-linha">${pastilhaDoModelo(m)}${m.nome} ${m.via}</span></div>`;
}

const personagensHtml = (opcoes, sel) => `<div class="personagens" role="radiogroup" aria-label="Personagem">${opcoes.personagens.map((id) =>
  `<button type="button" class="personagem" role="radio" data-p="${escapar(id)}" aria-checked="${id === sel}" aria-label="${escapar(NOMES[id] ?? id)}" title="${escapar(NOMES[id] ?? id)}"><img src="/personagens/${escapar(id)}.png" alt=""></button>`).join('')}</div>`;
const contasHtml = (opcoes, sel) => opcoes.contas.map((c) => `<li><div class="linha fixa">${pastilhaDaConta(c)}<span class="txt"><strong>${escapar(nomeDaConta(c))}</strong></span>`
  + `<button type="button" class="troca" role="switch" data-c="${escapar(c.id)}" aria-checked="${sel.includes(c.id)}" aria-label="${escapar(nomeDaConta(c))}"></button></div></li>`).join('');
const modelosHtml = (opcoes, sel) => `<div class="modelos" role="radiogroup" aria-label="Modelo">${opcoes.modelos.filter((o) => MODELOS[o.id]).map((o) => {
  const m = MODELOS[o.id];
  return `<button type="button" class="modelo" role="radio" data-m="${o.id}" aria-checked="${o.id === sel}"${o.disponivel === false ? ' disabled' : ''}>${pastilhaDoModelo(m)}<span><b>${m.nome}</b><small>${m.via}</small></span></button>`;
}).join('')}</div>`;

// Desenha o formulário em `raiz`; `aoMudar(estado)` roda a cada mudança (a página redesenha a prévia).
export function montarFormulario({ raiz, opcoes, inicial, aoMudar }) {
  let estado = estadoInicial(inicial, opcoes);
  const revy = inicial?.id === 'revy';
  raiz.classList.add('agente-form');
  raiz.innerHTML = `<div class="af-bloco vidro"><h2>Personagem</h2><div data-af="personagens"></div></div>
<div class="af-bloco vidro"><h2>Quem ele é</h2>
${inicial ? '' : `<div class="ideias-rapidas" role="group" aria-label="Começar de uma ideia">${ideiasHtml(opcoes)}</div>`}
<label class="campo-m">Nome<input data-af="nome" maxlength="40" autocomplete="off" placeholder="Ex.: Atendimento"></label>
<label class="campo-m">O que ele faz<input data-af="faz" maxlength="160" autocomplete="off" placeholder="Uma frase. Aparece no cartão da equipe."></label>
<label class="campo-m">Instruções<textarea data-af="instrucoes" maxlength="${limiteInstrucoes}" placeholder="Como ele deve trabalhar: o que pode fazer sozinho, o que sempre pergunta antes, o tom das respostas."></textarea><span class="contador" data-af="contador" hidden></span></label></div>
${revy ? '' : '<div class="af-bloco vidro"><h2>Contas que ele pode usar</h2><ul class="linhas" data-af="contas"></ul></div>'}
<div class="af-bloco vidro"><h2>Modelo</h2><div data-af="modelos"></div><p class="modelo-aviso" data-af="aviso" hidden>No WhatsApp e no Telegram ele usa o DeepSeek.</p></div>`;
  const $ = (n) => raiz.querySelector(`[data-af="${n}"]`);
  const campos = ['nome', 'faz', 'instrucoes'];
  const contador = () => { const n = estado.instrucoes.length; $('contador').hidden = n < contadorDesde; $('contador').textContent = `${n} / ${limiteInstrucoes}`; };
  function desenhar() {
    // O innerHTML recria os botões: devolve o foco ao que o tinha (mesmo data-p/c/m).
    const f = raiz.contains(document.activeElement) ? document.activeElement : null;
    const chave = f && ['p', 'c', 'm'].find((k) => f.dataset[k] !== undefined);
    $('personagens').innerHTML = personagensHtml(opcoes, estado.personagem);
    if (!revy) $('contas').innerHTML = contasHtml(opcoes, estado.contas);
    $('modelos').innerHTML = modelosHtml(opcoes, estado.modelo);
    $('aviso').hidden = estado.modelo === 'openclaw';
    for (const c of campos) if ($(c).value !== estado[c]) $(c).value = estado[c];
    contador();
    if (chave) raiz.querySelector(`[data-${chave}="${CSS.escape(f.dataset[chave])}"]`)?.focus();
  }
  const mudou = () => { desenhar(); aoMudar?.(estado); };
  raiz.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.p) estado = { ...estado, personagem: b.dataset.p };
    else if (b.dataset.m) estado = { ...estado, modelo: b.dataset.m };
    else if (b.dataset.c) estado = { ...estado, contas: estado.contas.includes(b.dataset.c) ? estado.contas.filter((x) => x !== b.dataset.c) : [...estado.contas, b.dataset.c] };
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
    // Travar guarda o que já estava desabilitado (modelo indisponível) para destravar sem liberar o que não devia.
    travar: (sim) => raiz.querySelectorAll('button,input,textarea').forEach((x) => {
      if (sim) { x.dataset.travado = x.disabled ? '' : '1'; x.disabled = true; } else if (x.dataset.travado === '1') { x.disabled = false; delete x.dataset.travado; }
    }),
  };
}
