// O que o trilho mostrou por último (avatar, nome, lista de agentes, itens de limite), guardado no navegador por sessão. A página nova
// pinta isso antes da primeira tela (trilho-cedo.js), e a troca de página não faz o avatar e os limites sumirem e voltarem.
// As leituras da rede repintam depois, como sempre. A chave leva a marca da sessão (cookie painel_vista), como o pegar-rapido.
const PREFIXO = 'revy:trilho:';
const marca = () => /(?:^|;\s*)painel_vista=([A-Za-z0-9_-]+)/.exec(globalThis.document?.cookie ?? '')?.[1] ?? null;

export function guardarTrilho(parte) {
  try {
    const m = marca(); if (!m) return;
    const chave = PREFIXO + m, atual = JSON.parse(localStorage.getItem(chave) || '{}');
    for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k?.startsWith(PREFIXO) && k !== chave) localStorage.removeItem(k); }
    localStorage.setItem(chave, JSON.stringify({ ...atual, ...parte }));
  } catch { /* sem armazenamento: a página só pinta depois da rede */ }
}
