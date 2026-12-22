// Tela Novo agente: o formulário de agente-form.mjs à esquerda, a prévia do cartão e o Criar à direita.
import { montarFormulario, previaHtml, inicialDoModelo, nomeDoTipo, mexido, marcasDoModelo, avisoDoModelo, citaveis } from '/agente-form.mjs';
import { avatarHtml, escapar, ajustarAvatares } from '/personagens.mjs';
import { pegar, enviar } from '/agente-api.mjs';
import { acaoComEtapas, anelHtml, esperarTela } from '/espera.mjs';

const form = document.getElementById('form'), cartao = document.getElementById('cartao'), criar = document.getElementById('criar'), erro = document.getElementById('erro');
const falta = document.getElementById('criar-dica'), regiao = document.getElementById('espera');

let opcoes;
try { opcoes = await esperarTela(() => pegar('/api/agentes/opcoes')); } catch (e) {
  form.innerHTML = `<p class="erro" role="alert">${e.status === 403 ? 'Só o dono cria agentes.' : e.message}</p>`;
  criar.hidden = true; falta.hidden = true; throw e;
}

function pintar(estado) {
  cartao.innerHTML = previaHtml(estado, opcoes);
  ajustarAvatares(cartao);
  const nome = estado.nome.trim();
  criar.textContent = nome ? `Criar ${nome}` : 'Criar agente';
  criar.disabled = !nome; falta.hidden = !!nome;
}

const nota = document.getElementById('modelo-nota'), barra = document.getElementById('mdl-barra');
const dlg = document.getElementById('mdl'), lista = document.getElementById('mdl-lista'), busca = document.getElementById('mdl-busca'), q = document.getElementById('mdl-q');
const vazio = document.getElementById('mdl-vazio'), aviso = document.getElementById('mdl-aviso');
const modelos = opcoes.modelos ?? [], LIMITE_BUSCA = 12;
// O formulário abre em branco; um modelo só preenche. `modeloAtual` é o que vai em `modelo` no Criar (é ele que propõe a rotina).
let modeloAtual = null, pendente = null;
const melhorar = (corpo, sinal) => enviar('/api/agentes/melhorar', opcoes.csrf, corpo, sinal);
const f = montarFormulario({ raiz: form, opcoes, inicial: null, aoMudar: pintar, melhorar });

const abrirHtml = () => {
  const rostos = [...new Map(modelos.map((m) => [m.personagem, m])).values()].slice(0, 4);
  return `<button type="button" class="mdl-abrir" id="mdl-abrir"><span class="mdl-rostos" aria-hidden="true">${rostos.map((m) => avatarHtml({ nome: m.nome, personagem: m.personagem }, 28, 'deco')).join('')}</span>`
    + `<span>Usar um modelo</span><svg class="mdl-seta" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>`;
};
const atualHtml = (m) => `<span class="mdl-atual">${avatarHtml({ nome: m.nome, personagem: m.personagem }, 28, 'deco')}<span>Modelo: <strong>${escapar(m.nome)}</strong></span></span>`
  + '<button type="button" class="mdl-bt" id="mdl-trocar">Trocar</button><button type="button" class="mdl-bt" id="mdl-limpar" aria-label="Limpar o modelo">Limpar</button>';
function pintarBarra() {
  barra.hidden = !modelos.length;
  document.querySelector('.duas').classList.toggle('com-modelos', modelos.length > 0);
  barra.classList.toggle('com-modelo', !!modeloAtual);
  barra.innerHTML = modeloAtual ? atualHtml(modeloAtual) : abrirHtml();
  ajustarAvatares(barra);
}

const contasDe = (m) => {
  const fixas = citaveis(m.contas, opcoes), alguma = citaveis(m.algumaDas, opcoes);
  if (!fixas.length && !alguma.length) return '<span class="mdl-contas sem">Não precisa de contas</span>';
  const fala = [fixas.length && fixas.map(nomeDoTipo).join(' e '), alguma.length && `uma entre ${alguma.map(nomeDoTipo).join(', ')}`].filter(Boolean).join(', mais ');
  return `<span class="mdl-contas">${marcasDoModelo(m, opcoes)}</span><span class="so-leitor">Usa ${fala}.</span>`;
};
const cartaoDe = (m, i) => `<button type="button" class="mdl-cartao" data-m="${i}">${avatarHtml({ nome: m.nome, personagem: m.personagem }, 56, 'deco')}<span class="txt"><strong>${escapar(m.nome)}</strong><small>${escapar(m.faz)}</small>${contasDe(m)}</span></button>`;
function pintarLista() {
  const t = q.value.trim().toLocaleLowerCase('pt-BR');
  const visiveis = modelos.map((m, i) => [m, i]).filter(([m]) => !t || `${m.nome} ${m.faz}`.toLocaleLowerCase('pt-BR').includes(t));
  lista.innerHTML = visiveis.map(([m, i]) => cartaoDe(m, i)).join('');
  vazio.hidden = visiveis.length > 0;
  ajustarAvatares(lista);
}

function aplicar(m) {
  const { inicial, faltam, faltaAlguma } = inicialDoModelo(m, opcoes), texto = avisoDoModelo(faltam, faltaAlguma);
  modeloAtual = m;
  f.definir(inicial);
  // Sem a conta, o modelo ainda funciona: a pessoa liga depois. O aviso diz o que ele usa.
  nota.hidden = !texto; nota.textContent = texto;
  pintarBarra();
  dlg.close();
  form.querySelector('[data-af=nome]')?.focus();
}
function limpar() {
  // Tira o vínculo com o modelo (o Criar para de mandar `modelo`) e volta ao branco; se a pessoa já mexeu no texto, ele fica.
  if (!mexido(f.estado(), modeloAtual)) f.definir(null);
  modeloAtual = null; nota.hidden = true;
  pintarBarra(); document.getElementById('mdl-abrir')?.focus();
}
function abrirGaleria() {
  pendente = null; aviso.hidden = true; lista.hidden = false; q.value = ''; pintarLista();
  busca.hidden = modelos.length <= LIMITE_BUSCA;
  dlg.showModal();
  (busca.hidden ? lista.querySelector('button') : q)?.focus();
}
function escolher(m) {
  if (!mexido(f.estado(), modeloAtual)) return aplicar(m);
  // O que a pessoa escreveu não some em silêncio: a pergunta fica dentro da galeria.
  pendente = m; lista.hidden = true; busca.hidden = true; vazio.hidden = true;
  document.getElementById('mdl-aviso-p').textContent = `${m.nome} vai trocar o nome, o que ele faz, as instruções e as contas que você marcou.`;
  aviso.hidden = false; document.getElementById('mdl-aviso-sim').focus();
}

if (modelos.length) {
  pintarBarra();
  barra.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'mdl-abrir' || b.id === 'mdl-trocar') abrirGaleria(); else if (b.id === 'mdl-limpar') limpar();
  });
  lista.addEventListener('click', (e) => { const b = e.target.closest('button[data-m]'); if (b) escolher(modelos[b.dataset.m]); });
  q.addEventListener('input', pintarLista);
  document.getElementById('mdl-fechar').addEventListener('click', () => dlg.close());
  document.getElementById('mdl-aviso-nao').addEventListener('click', () => { pendente = null; aviso.hidden = true; lista.hidden = false; busca.hidden = modelos.length <= LIMITE_BUSCA; pintarLista(); lista.querySelector('button')?.focus(); });
  document.getElementById('mdl-aviso-sim').addEventListener('click', () => pendente && aplicar(pendente));
  // Clique fora fecha, mas só se começou e terminou fora (arrastar texto de dentro para fora não conta).
  let desceuFora = false;
  dlg.addEventListener('pointerdown', (e) => { desceuFora = e.target === dlg; });
  dlg.addEventListener('click', (e) => { if (e.target === dlg && desceuFora) dlg.close(); });
}

criar.addEventListener('click', async () => {
  const dados = f.estado();
  f.travar(true); criar.disabled = true; erro.hidden = true;
  // O anel grande fica em volta do retrato da prévia; a região de status, embaixo, leva só o texto da etapa.
  const av = cartao.querySelector('.ag-av'), orbita = document.createElement('span');
  orbita.className = 'orbita'; av.replaceWith(orbita); orbita.append(av); orbita.insertAdjacentHTML('afterbegin', anelHtml());
  try {
    const { id } = await acaoComEtapas(regiao, (pedido) => enviar('/api/agentes/criar', opcoes.csrf, { dados, pedido, ...(modeloAtual && { modelo: modeloAtual.id }) }), { primeira: 'Guardando o agente…', anel: false });
    location.assign(`/conversa?agente=${encodeURIComponent(id)}`);
  } catch (e) {
    pintar(dados); f.travar(false); criar.disabled = !dados.nome.trim();
    erro.textContent = e.message; erro.hidden = false;
  }
});
