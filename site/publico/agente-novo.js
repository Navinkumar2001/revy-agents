// Tela Novo agente: o formulário de agente-form.mjs à esquerda, a prévia do cartão e o Criar à direita.
import { montarFormulario, previaHtml } from '/agente-form.mjs';
import { ajustarAvatares } from '/personagens.mjs';
import { pegar, enviar } from '/agente-api.mjs';

const form = document.getElementById('form'), cartao = document.getElementById('cartao'), criar = document.getElementById('criar'), erro = document.getElementById('erro');
const falta = document.getElementById('criar-dica');

let opcoes;
try { opcoes = await pegar('/api/agentes/opcoes'); } catch (e) {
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
  try {
    const { id } = await enviar('/api/agentes/criar', opcoes.csrf, { dados });
    location.assign(`/conversa?agente=${encodeURIComponent(id)}`);
  } catch (e) {
    f.travar(false); criar.disabled = !dados.nome.trim();
    erro.textContent = e.message; erro.hidden = false;
  }
});
