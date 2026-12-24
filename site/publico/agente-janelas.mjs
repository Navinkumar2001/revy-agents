// As janelas do Configurar: um <dialog> com título, X, corpo que rola e pé opcional; e o grupo de opções com uma parada só no Tab.
import { txHtml } from './idioma.mjs';

export const ICONE = Object.fromEntries(Object.entries({
  volta: '<path d="m15 5-7 7 7 7"/>', seta: '<path d="m9 5 7 7-7 7"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>', mais: '<path d="M12 5v14M5 12h14"/>', alerta: '<path d="M12 3.2 2.4 20h19.2Z"/><path d="M12 10v4.6M12 17.4v.01"/>',
  troca: '<path d="M4 9a8 8 0 0 1 14-3l2 2M20 4v4h-4M20 15a8 8 0 0 1-14 3l-2-2M4 20v-4h4"/>', lixo: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', solta: '<path d="M9 15l6-6M10.5 6.5l1.8-1.8a4 4 0 0 1 5.7 5.7l-1.8 1.8M13.5 17.5l-1.8 1.8a4 4 0 0 1-5.7-5.7l1.8-1.8"/>',
  dinheiro: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/>', acesso: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l3 3"/>', zap: '<path d="M4 20l1.3-4.2A8 8 0 1 1 8.4 18.8Z"/>', pessoa: '<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 13 0M19 8v6M16 11h6"/>',
}).map(([k, v]) => [k, `<svg class="cf-i" viewBox="0 0 24 24" aria-hidden="true">${v}</svg>`]));

// `titulo` é HTML já escapado. `aoFechar` roda depois de a janela sair. Quem chama põe o conteúdo em `meio` e `pe`.
export function criarJanela({ id, titulo = '', classe = '', rotulo = `${id}-t`, aoFechar = () => {}, antesDeFechar = () => true }) {
  const el = document.createElement('dialog');
  el.id = id; el.className = `cf-dlg ${classe}`.trim(); el.setAttribute('aria-labelledby', rotulo);
  el.innerHTML = `<div class="cf-d-topo"><h2 id="${id}-t">${titulo}</h2>${txHtml`<button type="button" class="cf-ico" data-fechar aria-label="Fechar">${ICONE.x}</button>`}</div><div class="cf-d-meio"></div><div class="cf-d-pe" hidden></div>`;
  document.body.append(el);
  let origem = null, desceuFora = false;
  // Clique fora fecha, mas só se começou e terminou fora (arrastar texto de dentro para fora não conta).
  el.addEventListener('pointerdown', (ev) => { desceuFora = ev.target === el; });
  // `data-travado`: gravando; a janela espera o servidor responder.
  const travado = () => el.hasAttribute('data-travado');
  el.addEventListener('cancel', (ev) => { if (travado() || !antesDeFechar()) ev.preventDefault(); });
  // O Chrome fecha no segundo Esc mesmo com o `cancel` barrado: barrando a tecla o pedido de fechar nem nasce.
  el.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && (travado() || !antesDeFechar())) ev.preventDefault(); });
  el.addEventListener('click', (ev) => { if (travado()) return; if (((ev.target === el && desceuFora) || ev.target.closest('[data-fechar]')) && antesDeFechar()) el.close(); });
  el.addEventListener('close', () => {
    aoFechar();
    // O botão que abriu pode ter sido redesenhado: o foco volta para o que está no lugar dele.
    const alvo = origem?.isConnected ? origem : origem?.id ? document.getElementById(origem.id) : null;
    if (!document.querySelector('dialog[open]')) alvo?.focus({ preventScroll: true });
  });
  return {
    el, titulo: el.querySelector('h2'), meio: el.querySelector('.cf-d-meio'), pe: el.querySelector('.cf-d-pe'),
    abrir(foco) {
      if (!el.open) { origem = document.activeElement; el.showModal(); }
      const alvo = typeof foco === 'string' ? el.querySelector(foco) : foco;
      (alvo ?? el.querySelector('.cf-d-meio [aria-checked=true], .cf-d-meio :is(button,a[href],input):not([disabled])') ?? el.querySelector('[data-fechar]')).focus({ preventScroll: true });
    },
    fechar: () => el.close(),
  };
}

export const opcaoHtml = (valor, dentro, extra = '') => `<button type="button" role="radio" data-v="${valor}"${extra}>${dentro}</button>`;
export function marcarOpcao(caixa, valor) {
  const botoes = [...caixa.children], algum = botoes.some((b) => b.dataset.v === valor);
  botoes.forEach((b, i) => { const sim = b.dataset.v === valor; b.setAttribute('aria-checked', String(sim)); b.tabIndex = sim || (!algum && i === 0) ? 0 : -1; });
}
// Clique, setas e uma parada só no Tab. `aoEscolher(valor, { clique })`; opção apagada (aria-disabled) vai para `aoRecusar`.
export function ligarOpcoes(caixa, aoEscolher, aoRecusar = () => {}) {
  caixa.addEventListener('click', (ev) => {
    const b = ev.target.closest('[role=radio]'); if (!b) return;
    if (b.getAttribute('aria-disabled') === 'true') aoRecusar(b.dataset.v);
    else { aoEscolher(b.dataset.v, { clique: true }); caixa.querySelector('[aria-checked=true]')?.focus({ preventScroll: true }); }
  });
  caixa.addEventListener('keydown', (ev) => {
    const lado = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key]; if (!lado) return;
    ev.preventDefault();
    const l = [...caixa.children].filter((b) => b.getAttribute('aria-disabled') !== 'true'); if (!l.length) return;
    const i = l.findIndex((b) => b.getAttribute('aria-checked') === 'true');
    aoEscolher(l[(i + lado + l.length) % l.length].dataset.v, { clique: false }); caixa.querySelector('[aria-checked=true]')?.focus();
  });
}
