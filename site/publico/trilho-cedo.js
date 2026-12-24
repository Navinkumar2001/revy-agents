// Primeira pintura da barra lateral com o que a última página guardou (trilho-guardado.mjs). Script comum, sem módulo,
// logo depois do HTML da barra: roda antes da primeira tela, então pessoa, agentes e limites já entram na troca de página.
(() => {
  try {
    const m = /(?:^|;\s*)painel_vista=([A-Za-z0-9_-]+)/.exec(document.cookie)?.[1]; if (!m) return;
    const g = JSON.parse(localStorage.getItem('revy:trilho:' + m) || 'null'); if (!g) return;
    if (typeof g.avatar === 'string') for (const av of document.querySelectorAll('.eu-av')) av.innerHTML = g.avatar;
    if (/^[a-z]+$/.test(g.tom ?? '')) for (const av of document.querySelectorAll('.eu-av')) av.classList.add('tom-' + g.tom);
    const nome = document.getElementById('eu-nome'); if (nome && typeof g.nome === 'string') nome.textContent = g.nome;
    const papel = document.getElementById('eu-papel'); if (papel && typeof g.papel === 'string') papel.textContent = g.papel;
    const ags = document.getElementById('sb-lista'); if (ags && typeof g.agentes === 'string') ags.innerHTML = g.agentes;
    // Na Conversa o agente do endereço já sai aceso: sem isto o destaque sumia na troca de página e voltava depois.
    if (ags && location.pathname === '/conversa') {
      const q = new URLSearchParams(location.search);
      if (!q.has('abrir')) ags.dataset.atual = q.get('agente') || 'revy';
    }
    if (ags?.dataset.atual) [...ags.children].find((x) => x.dataset.id === ags.dataset.atual)?.querySelector('.sb-ag-link')?.setAttribute('aria-current', 'true');
    const lim = document.getElementById('limites');
    if (lim && typeof g.limites === 'string' && g.limites) {
      lim.innerHTML = g.limites; lim.hidden = false;
      for (const b of lim.querySelectorAll('[aria-expanded]')) b.setAttribute('aria-expanded', 'false');
      for (const e of lim.querySelectorAll('[data-estilo]')) {
        for (const par of e.dataset.estilo.split(';')) { const i = par.indexOf(':'); if (i > 0) e.style.setProperty(par.slice(0, i).trim(), par.slice(i + 1).trim()); }
        e.removeAttribute('data-estilo');
      }
      document.documentElement.style.setProperty('--limites-n', String(Number(g.limitesN) || 0));
    }
  } catch { /* guardado torto: espera a rede */ }
})();
