// Tela Novo agente: o formulário de agente-form.mjs à esquerda, a prévia do cartão e o Criar à direita.
import { montarFormulario, previaHtml, inicialDoModelo, nomeDoTipo } from '/agente-form.mjs';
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

let f, modeloId = null;
const escolha = document.getElementById('escolha'), previa = document.getElementById('previa'), nota = document.getElementById('modelo-nota');

function abrirFormulario(modelo) {
  const { inicial, faltam } = modelo ? inicialDoModelo(modelo, opcoes) : { inicial: null, faltam: [] };
  modeloId = modelo?.id ?? null;
  escolha.hidden = true; form.hidden = false; previa.hidden = false;
  // Sem a conta, o modelo ainda funciona: a pessoa liga depois. O aviso diz o que ele usa.
  nota.hidden = !faltam.length;
  if (faltam.length) nota.textContent = `Este modelo usa ${faltam.map(nomeDoTipo).join(' e ')}. Conecte em Conexões para ele poder usar.`;
  f = montarFormulario({ raiz: form, opcoes, inicial, aoMudar: pintar });
}

const cartaoDe = (m, i) => `<button type="button" class="modelo" data-m="${i}">${avatarHtml({ nome: m.nome, personagem: m.personagem }, 56)}<span class="txt"><strong>${escapar(m.nome)}</strong><small>${escapar(m.faz)}</small></span></button>`;
if (opcoes.modelos?.length) {
  form.hidden = true; previa.hidden = true;
  escolha.innerHTML = `<h2 class="escolha-titulo">Por onde quer começar?</h2><div class="modelos">${opcoes.modelos.map(cartaoDe).join('')}<button type="button" class="modelo zero" data-m="zero"><span class="txt"><strong>Começar do zero</strong><small>Você escolhe o nome, o que ele faz e as contas.</small></span></button></div>`;
  escolha.hidden = false;
  ajustarAvatares(escolha);
  escolha.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]'); if (!b) return;
    abrirFormulario(b.dataset.m === 'zero' ? null : opcoes.modelos[b.dataset.m]);
  });
} else abrirFormulario(null);

criar.addEventListener('click', async () => {
  const dados = f.estado();
  f.travar(true); criar.disabled = true; erro.hidden = true;
  // O anel grande fica em volta do retrato da prévia; a região de status, embaixo, leva só o texto da etapa.
  const av = cartao.querySelector('.ag-av'), orbita = document.createElement('span');
  orbita.className = 'orbita'; av.replaceWith(orbita); orbita.append(av); orbita.insertAdjacentHTML('afterbegin', anelHtml());
  try {
    const { id } = await acaoComEtapas(regiao, (pedido) => enviar('/api/agentes/criar', opcoes.csrf, { dados, pedido, ...(modeloId && { modelo: modeloId }) }), { primeira: 'Guardando o agente…', anel: false });
    location.assign(`/conversa?agente=${encodeURIComponent(id)}`);
  } catch (e) {
    pintar(dados); f.travar(false); criar.disabled = !dados.nome.trim();
    erro.textContent = e.message; erro.hidden = false;
  }
});
