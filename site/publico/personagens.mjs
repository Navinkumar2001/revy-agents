// Espelha PERSONAGENS de ops/agente/agentes.mjs (módulo do servidor, não importável no navegador).
const PERSONAGENS = ['revy', 'carreira', 'trabalho', 'financas', 'prospeccao', 'ideias', 'atendimento', 'agenda', 'vendas', 'divulgacao'];

export const escapar = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Avatar do agente: abaixo de 80px usa o rosto recortado; a partir de 80px, o personagem inteiro.
export function avatarHtml({ nome, personagem }, tamanho, classe = '') {
  const id = PERSONAGENS.includes(personagem) ? personagem : 'revy';
  const arquivo = tamanho < 80 ? `${id}-rosto.png` : `${id}.png`;
  const acessivel = classe.includes('deco') ? ' aria-hidden="true"' : ` role="img" aria-label="${escapar(nome)}"`;
  return `<span class="ag-av ${classe}" style="--t:${tamanho}px"${acessivel}><img src="/personagens/${arquivo}" alt="" width="${tamanho}" height="${tamanho}"></span>`;
}
