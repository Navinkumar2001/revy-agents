// Tela Novo agente: o formulário de agente-form.mjs à esquerda, a prévia do cartão e o Criar à direita.
import { montarFormulario, previaHtml } from '/agente-form.mjs';
import { ajustarAvatares } from '/personagens.mjs';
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

const f = montarFormulario({ raiz: form, opcoes, inicial: null, aoMudar: pintar });

criar.addEventListener('click', async () => {
  const dados = f.estado();
  f.travar(true); criar.disabled = true; erro.hidden = true;
  // O anel grande fica em volta do retrato da prévia; a região de status, embaixo, leva só o texto da etapa.
  const av = cartao.querySelector('.ag-av'), orbita = document.createElement('span');
  orbita.className = 'orbita'; av.replaceWith(orbita); orbita.append(av); orbita.insertAdjacentHTML('afterbegin', anelHtml());
  try {
    const { id } = await acaoComEtapas(regiao, (pedido) => enviar('/api/agentes/criar', opcoes.csrf, { dados, pedido }), { primeira: 'Guardando o agente…', anel: false });
    location.assign(`/conversa?agente=${encodeURIComponent(id)}`);
  } catch (e) {
    pintar(dados); f.travar(false); criar.disabled = !dados.nome.trim();
    erro.textContent = e.message; erro.hidden = false;
  }
});
