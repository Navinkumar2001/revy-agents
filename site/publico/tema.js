// Tema do painel: claro é o principal da Revy (<html data-theme="light">); escuro só por escolha, guardada no
// localStorage. Sem escolha, claro, mesmo com o sistema em escuro. Script clássico no <head>, antes da primeira pintura, para a página não piscar.
// Qualquer botão com data-tema alterna; o mapa (canvas) ouve o evento revy-tema para repintar.
// Tamanho do texto do chat: `--fs` no <html>, em passos fixos, guardado como o tema. Botões com data-tamanho="-1|0|1"
// diminuem, voltam ao padrão e aumentam; o do meio mostra a porcentagem e [data-tamanho-aviso] anuncia a troca.
(() => {
  const raiz = document.documentElement;
  const aplicar = (tema) => { if (tema === 'light') raiz.dataset.theme = 'light'; else delete raiz.dataset.theme; };
  let salvo = null;
  try { salvo = localStorage.getItem('revy-tema'); } catch { /* sem localStorage: claro */ }
  aplicar(salvo === 'dark' ? 'dark' : 'light');
  // Barra lateral recolhida: classe sb-fechada no <html>, aqui para a página já abrir sem ela. Quem troca é o trilho.js.
  let fechada = false;
  // Página que precisa da largura (o quadro por agente) diz no <script> até quantos px a barra abre recolhida; quem já escolheu, manda.
  const estreita = innerWidth < Number(document.currentScript?.dataset.barraFina ?? 0);
  try { const barra = localStorage.getItem('revy-barra'); fechada = barra === 'fechada' || (estreita && barra !== 'aberta'); } catch { fechada = estreita; }
  raiz.classList.toggle('sb-fechada', fechada);

  const PASSOS = [15, 16, 17, 18, 20, 22], PADRAO = 17;
  let tamanho = PADRAO;
  try { const n = Number(localStorage.getItem('revy-tamanho')); if (PASSOS.includes(n)) tamanho = n; } catch { /* sem localStorage: padrão */ }
  const porcento = () => `${Math.round(tamanho / PADRAO * 100)}%`;
  const pintar = () => {
    raiz.style.setProperty('--fs', `${tamanho}px`);
    for (const b of document.querySelectorAll('[data-tamanho]')) {
      const passo = Number(b.dataset.tamanho);
      if (passo) b.disabled = tamanho === (passo < 0 ? PASSOS[0] : PASSOS.at(-1));
      else {
        b.textContent = porcento();
        b.setAttribute('aria-label', raiz.lang?.startsWith('en') ? (tamanho === PADRAO ? 'Text at default size' : `Text at ${porcento()}; back to default`) : tamanho === PADRAO ? 'Texto no tamanho padrão' : `Texto em ${porcento()}; voltar ao padrão`);
      }
    }
  };
  pintar();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pintar);

  document.addEventListener('click', (e) => {
    const botaoTamanho = e.target.closest('[data-tamanho]');
    if (botaoTamanho) {
      const passo = Number(botaoTamanho.dataset.tamanho);
      tamanho = passo ? PASSOS[Math.min(PASSOS.length - 1, Math.max(0, PASSOS.indexOf(tamanho) + passo))] : PADRAO;
      try { localStorage.setItem('revy-tamanho', String(tamanho)); } catch { /* vale só nesta página */ }
      pintar();
      const aviso = document.querySelector('[data-tamanho-aviso]');
      if (aviso) aviso.textContent = `Texto em ${porcento()}`;
      return;
    }
    if (!e.target.closest('[data-tema]')) return;
    const novo = raiz.dataset.theme === 'light' ? 'dark' : 'light';
    try { localStorage.setItem('revy-tema', novo); } catch { /* vale só nesta página */ }
    aplicar(novo);
    dispatchEvent(new Event('revy-tema'));
  });
})();
