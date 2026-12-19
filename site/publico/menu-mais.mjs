// O "+" à esquerda do campo (spec de 19 dez 2026): anexar, usar um projeto e usar uma skill num menu só. Os itens são os
// botões de sempre (#anexar, #escolher-projeto): os ouvintes deles seguem em conversa.js; aqui só abre, fecha e anda.
export function ligarMenuMais({ caixa, botao, menu, fechaCom = [] }) {
  const aberto = () => !menu.hidden;
  const itens = () => [...menu.querySelectorAll('[role=menuitem]:not(:disabled)')];
  function fechar(focar = false) {
    if (!aberto()) return;
    menu.hidden = true; botao.setAttribute('aria-expanded', 'false');
    for (const f of fechaCom) f();
    if (focar) botao.focus();
  }
  function abrir() {
    menu.hidden = false; botao.setAttribute('aria-expanded', 'true');
    itens()[0]?.focus();
  }
  botao.addEventListener('click', () => (aberto() ? fechar() : abrir()));
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(true); return; }
    const lista = itens(), i = lista.indexOf(document.activeElement);
    const passo = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!passo || i < 0) return;
    e.preventDefault(); lista[(i + passo + lista.length) % lista.length].focus();
  });
  document.addEventListener('click', (e) => { if (aberto() && !caixa.contains(e.target)) fechar(); });
  return { fechar, aberto };
}
