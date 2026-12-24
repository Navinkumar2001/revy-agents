// Espelha PERSONAGENS de ops/agente/agentes.mjs (módulo do servidor, não importável no navegador).
export const PERSONAGENS = ['revy', 'carreira', 'trabalho', 'financas', 'prospeccao', 'ideias', 'atendimento', 'agenda', 'vendas', 'divulgacao', 'saude', 'professor', 'advogado', 'medico', 'chef', 'viagem', 'designer', 'dados', 'economias'];

// Texto do cartão da Revy quando o registro não tem um (o servidor e a tela Equipe usam este).
export const FAZ_REVY = 'Seu agente do dia a dia: lembretes, anotações e qualquer pedido.';

export const escapar = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// O desenho grande de uma tela, no mesmo <img> de um personagem para o outro. O navegador segue pintando o antigo até o
// novo chegar, quando a cor e a marcação já são do novo: por isso o <img> some na hora e só volta com o desenho pedido.
// Pedir outro no meio troca os ouvintes, então vale o último. Se falhar, pede de novo e, na segunda, fica o rosto pequeno.
export function mostrarPersonagem(img, id) {
  if (img.dataset.personagem === id) return;
  img.dataset.personagem = id;
  const inteiro = `/personagens/${encodeURIComponent(id)}.png`, tentativas = [inteiro, inteiro.replace('.png', '-rosto.png')];
  img.onload = () => {
    img.style.visibility = '';
    // O pulo pedido pela tela correu com o desenho escondido: recomeça agora que dá para ver.
    if (img.classList.contains('pula')) { img.classList.remove('pula'); void img.offsetWidth; img.classList.add('pula'); }
  };
  img.onerror = () => { const outra = tentativas.shift(); if (outra) img.src = outra; };
  img.style.visibility = 'hidden';
  img.src = inteiro;
}

// Avatar do agente: abaixo de 80px usa o rosto recortado; a partir de 80px, o personagem inteiro.
export function avatarHtml({ nome, personagem }, tamanho, classe = '') {
  const id = PERSONAGENS.includes(personagem) ? personagem : 'revy';
  const arquivo = tamanho < 80 ? `${id}-rosto.png` : `${id}.png`;
  const acessivel = classe.includes('deco') ? ' aria-hidden="true"' : ` role="img" aria-label="${escapar(nome)}"`;
  return `<span class="ag-av ${classe}" data-t="${tamanho}"${acessivel}><img src="/personagens/${arquivo}" alt="" width="${tamanho}" height="${tamanho}"></span>`;
}

// O CSP do painel bloqueia style="...": o tamanho vai em data-t e esta função o aplica pelo CSSOM depois do innerHTML.
export function ajustarAvatares(raiz = document) {
  for (const e of raiz.querySelectorAll('.ag-av[data-t]')) e.style.setProperty('--t', `${e.dataset.t}px`);
}
