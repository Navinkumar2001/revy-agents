// As peças da tela Ajustes: ícones, cartão, linha, chave, escolha, rosto e o pedido ao servidor. Todo texto que vem de
// fora passa por `esc`; o rosto e as cores vão pelo CSSOM (a CSP não deixa atributo style).
import { tx } from './idioma.mjs';
import { lerJson } from './resposta.mjs';
import { csrfDaRede } from '/pegar-rapido.mjs';
import { PERSONAGENS } from '/personagens.mjs';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const I = {
  ajustes: '<path d="M4 7h9m5 0h2M4 17h2m5 0h9"/><circle cx="15.5" cy="7" r="2.5"/><circle cx="8.5" cy="17" r="2.5"/>',
  sino: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15ZM10 21h4"/>', modelo: '<path d="m12 3 2 6 7 3-7 2-2 7-3-7-6-2 6-3Z"/>',
  agentes: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m3 9v-2a6 6 0 0 0-3-5"/>', skill: '<path d="m12 3 8 9-8 9-8-9Z"/>',
  pulso: '<path d="M3 12h4l2-5 4 10 2-5h6"/>', cadeado: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  volta: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v4h-4"/>', mundo: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3Z"/>',
  hora: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>', letra: '<path d="M4 19 9.5 5h1L16 19M6 14h8M17 19v-6m0 2.5a2.2 2.2 0 1 1 4 0V19"/>',
  codigo: '<path d="m8 7-5 5 5 5m8-10 5 5-5 5M14 4l-4 16"/>', pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8m-4-4v4"/>',
  cel: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>', som: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4ZM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  lua: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z"/>', mais: '<path d="M12 5v14M5 12h14"/>', seta: '<path d="m9 6 6 6-6 6"/>',
  relogio: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 1.5M9 2.5h6"/>', pasta: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  troca: '<path d="M4 8h14m-3-4 4 4-4 4M20 16H6m3-4-4 4 4 4"/>', ligar: '<path d="M9 3v5m6-5v5M6 8h12v3a6 6 0 0 1-12 0ZM12 17v4"/>',
};
export const svg = (nome) => `<svg class="aj-i" viewBox="0 0 24 24" aria-hidden="true">${I[nome] ?? I.ajustes}</svg>`;
// O ícone num quadradinho com o tom dele (ajustes.css: .tom-*). A cor ajuda a achar; o nome ao lado é quem diz.
export const selo = (nome, tom) => `<span class="aj-selo tom-${tom}">${svg(nome)}</span>`;

export const cartao = (dentro, { titulo = '', lado = '', classe = '', id = '' } = {}) => `<section class="aj-cartao ${classe}"${id ? ` id="${id}"` : ''}>${titulo ? `<header><h2>${titulo}</h2>${lado}</header>` : ''}${dentro}</section>`;
export const linha = (marca, nome, texto, controle = '', { classe = '', id = '' } = {}) => `<div class="aj-linha ${classe}"${id ? ` id="${id}"` : ''}>${marca}<div class="aj-txt"><b>${nome}</b>${texto ? `<span>${texto}</span>` : ''}</div>${controle}</div>`;
export const chave = (acao, ligada, rotulo, extra = '') => `<button type="button" class="aj-chave" role="switch" aria-checked="${!!ligada}" aria-label="${esc(rotulo)}" data-a="${acao}"${extra}><i></i></button>`;
export const escolha = (acao, opcoes, valor, rotulo, extra = '') => `<select class="aj-escolha" data-m="${acao}" aria-label="${esc(rotulo)}"${extra}>${opcoes.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(valor) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
export const botao = (acao, texto, classe = '', extra = '') => `<button type="button" class="aj-botao ${classe}" data-a="${acao}"${extra}>${texto}</button>`;

export const personagemDe = (a) => (PERSONAGENS.includes(a?.personagem) ? a.personagem : 'revy');
// O rosto do agente no campo da cor dele (ajustes.css: .de-*; a cor escolhida no agente vence, por `pintarCores`).
export const rosto = (a, tamanho = 40) => `<span class="aj-rosto de-${personagemDe(a)} t${tamanho}"${a?.cor ? ` data-cor="${esc(a.cor)}"` : ''}><img src="/personagens/${personagemDe(a)}-rosto.png" alt="" width="${tamanho}" height="${tamanho}"></span>`;
const TONS = ['azul', 'laranja', 'roxo', 'verde', 'ciano', 'rosa', 'amarelo', 'coral'];
export const tomDe = (s) => TONS[[...String(s)].reduce((n, c) => n + c.charCodeAt(0), 0) % TONS.length];
export const inicial = (id, nome) => `<span class="aj-rosto aj-pessoa tom-${tomDe(id)} t40" aria-hidden="true">${esc([...String(nome || id)][0]?.toUpperCase() ?? '?')}</span>`;
export function pintarCores(raiz) {
  for (const e of raiz.querySelectorAll('[data-cor]')) e.style.setProperty('--tom', e.dataset.cor);
  for (const e of raiz.querySelectorAll('[data-p]')) e.style.setProperty('--p', `${e.dataset.p}%`);
}

const sair = () => { location.href = '/entrar'; return new Error(tx('Entre novamente.')); };
export async function ler(rota) {
  const r = await fetch(rota, { cache: 'no-store' });
  if (r.status === 401) throw sair();
  const j = await lerJson(r);
  if (!r.ok) throw Object.assign(new Error(j.erro || tx('Não consegui ler agora. Atualize a página.')), { status: r.status, banco: j.banco });
  return j;
}
export async function pedir(rota, corpo = {}) {
  const r = await fetch(rota, { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': await csrfDaRede() }, body: JSON.stringify(corpo) });
  if (r.status === 401) throw sair();
  const j = await lerJson(r);
  if (!r.ok) throw Object.assign(new Error(j.erro || tx('Não foi possível salvar. Tente de novo.')), { status: r.status, codigo: j.codigo });
  return j;
}
