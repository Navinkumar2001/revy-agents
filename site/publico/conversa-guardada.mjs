// O que a Conversa mostrou por último de cada agente (lista de conversas, cabeçalho, rosto da abertura), guardado no navegador
// por sessão. A página nova pinta isso antes da primeira tela (conversa-cedo.js), e a rede troca quando responde. Só vai o que
// já estava na tela: títulos das conversas, nome e "faz" do agente. Nada de mensagem, csrf ou dado de outra pessoa.
// A chave leva a marca da sessão (cookie painel_vista), como trilho-guardado.mjs: sessão nova apaga a das outras.
export const PREFIXO = 'revy:conversa:';
export const VERSAO = 1;
export const MAX_AGENTES = 8;
const marca = () => /(?:^|;\s*)painel_vista=([A-Za-z0-9_-]+)/.exec(globalThis.document?.cookie ?? '')?.[1] ?? null;

// Junta `parte` ao guardado do agente `id` e corta os agentes mais antigos. Puro: recebe e devolve o objeto guardado.
export function juntarGuardado(guardado, id, parte, agora = Date.now()) {
  const base = guardado?.v === VERSAO && guardado.agentes && typeof guardado.agentes === 'object' ? guardado.agentes : {};
  const agentes = { ...base, [id]: { ...base[id], ...parte, em: agora } };
  const fica = Object.entries(agentes).sort((a, b) => (b[1].em ?? 0) - (a[1].em ?? 0)).slice(0, MAX_AGENTES);
  return { v: VERSAO, agentes: Object.fromEntries(fica) };
}

export function guardarConversaCedo(id, parte, armazem = globalThis.localStorage) {
  try {
    const m = marca(); if (!m) return;
    const chave = PREFIXO + m;
    for (let i = armazem.length - 1; i >= 0; i--) { const k = armazem.key(i); if (k?.startsWith(PREFIXO) && k !== chave) armazem.removeItem(k); }
    armazem.setItem(chave, JSON.stringify(juntarGuardado(JSON.parse(armazem.getItem(chave) || 'null'), id, parte)));
  } catch { /* sem armazenamento: a página só pinta depois da rede */ }
}

export function lerConversaCedo(id, armazem = globalThis.localStorage) {
  try {
    const m = marca(); if (!m) return null;
    const g = JSON.parse(armazem.getItem(PREFIXO + m) || 'null');
    return g?.v === VERSAO ? g.agentes?.[id] ?? null : null;
  } catch { return null; }
}

// O HTML de um nó como a próxima página pode repor: sem `style` (a CSP do painel o barra; o tamanho do avatar volta do
// data-t), sem a conversa marcada como aberta e sem o "respondendo" de um turno que já pode ter acabado.
export function htmlParaGuardar(no) {
  const c = no.cloneNode(true);
  for (const e of [c, ...c.querySelectorAll('[style]')]) e.removeAttribute('style');
  for (const e of c.querySelectorAll('[aria-current]')) e.removeAttribute('aria-current');
  for (const e of c.querySelectorAll('.atual, .respondendo, .pronta')) e.classList.remove('atual', 'respondendo', 'pronta');
  return c.innerHTML;
}
