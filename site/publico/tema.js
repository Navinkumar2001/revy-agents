// Tema do painel: escuro é o padrão; claro em <html data-theme="light">. A escolha fica no localStorage e, sem
// escolha, segue o sistema. Script clássico no <head>, antes da primeira pintura, para a página não piscar.
// Qualquer botão com data-tema alterna; o mapa (canvas) ouve o evento revy-tema para repintar.
(() => {
  const raiz = document.documentElement;
  const aplicar = (tema) => { if (tema === 'light') raiz.dataset.theme = 'light'; else delete raiz.dataset.theme; };
  let salvo = null;
  try { salvo = localStorage.getItem('revy-tema'); } catch { /* sem localStorage: segue o sistema */ }
  aplicar(salvo ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-tema]')) return;
    const novo = raiz.dataset.theme === 'light' ? 'dark' : 'light';
    try { localStorage.setItem('revy-tema', novo); } catch { /* vale só nesta página */ }
    aplicar(novo);
    dispatchEvent(new Event('revy-tema'));
  });
})();
