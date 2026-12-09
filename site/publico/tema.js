// Tema do painel: claro é o principal da Revy (<html data-theme="light">); escuro só por escolha, guardada no
// localStorage. Sem escolha, claro, mesmo com o sistema em escuro. Script clássico no <head>, antes da primeira pintura, para a página não piscar.
// Qualquer botão com data-tema alterna; o mapa (canvas) ouve o evento revy-tema para repintar.
(() => {
  const raiz = document.documentElement;
  const aplicar = (tema) => { if (tema === 'light') raiz.dataset.theme = 'light'; else delete raiz.dataset.theme; };
  let salvo = null;
  try { salvo = localStorage.getItem('revy-tema'); } catch { /* sem localStorage: claro */ }
  aplicar(salvo === 'dark' ? 'dark' : 'light');
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-tema]')) return;
    const novo = raiz.dataset.theme === 'light' ? 'dark' : 'light';
    try { localStorage.setItem('revy-tema', novo); } catch { /* vale só nesta página */ }
    aplicar(novo);
    dispatchEvent(new Event('revy-tema'));
  });
})();
