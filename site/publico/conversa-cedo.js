// Primeira pintura da Conversa com o que a última visita guardou (conversa-guardada.mjs). Script comum, sem módulo, no fim do
// <body>: roda antes da primeira tela, então a lista de conversas do agente, o cabeçalho e o rosto da abertura já entram no
// primeiro quadro. conversa.js troca tudo quando a rede responde. ?abrir= fica de fora: o agente só se sabe lendo a conversa.
(() => {
  try {
    const m = /(?:^|;\s*)painel_vista=([A-Za-z0-9_-]+)/.exec(document.cookie)?.[1]; if (!m) return;
    const chave = 'revy:conversa:' + m;
    // Guardado de outra sessão não fica no aparelho.
    for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k?.startsWith('revy:conversa:') && k !== chave) localStorage.removeItem(k); }
    const q = new URLSearchParams(location.search); if (q.has('abrir')) return;
    const g = JSON.parse(localStorage.getItem(chave) || 'null'); if (g?.v !== 1) return;
    const id = q.get('agente') || 'revy', c = g.agentes?.[id]; if (!c || typeof c !== 'object') return;
    const $ = (x) => document.getElementById(x);
    const tamanhos = (raiz) => { for (const e of raiz.querySelectorAll('.ag-av[data-t]')) e.style.setProperty('--t', e.dataset.t + 'px'); };
    // Lista de conversas, já embaixo do agente na barra (trilho-cedo.js pintou os agentes), como o trilho.js a encaixa.
    const lista = $('historico'), caixa = $('cv-hist');
    if (lista && caixa && typeof c.hist === 'string') {
      lista.innerHTML = c.hist;
      const mais = $('hist-mais');
      if (mais && typeof c.mais === 'string' && c.mais) { mais.hidden = false; mais.textContent = c.mais; }
      const li = [...document.querySelectorAll('#sb-lista > .sb-ag')].find((x) => x.dataset.id === id);
      if (li) {
        const recolhida = localStorage.getItem('sb-convs-recolhida') === '1', link = li.querySelector('.sb-ag-link');
        li.append(caixa); caixa.hidden = recolhida;
        link?.setAttribute('aria-current', 'true'); link?.setAttribute('aria-expanded', String(!recolhida));
      }
    }
    if (id !== 'revy') {
      const cab = $('cabeca-agente');
      if (cab && typeof c.cabeca === 'string' && c.cabeca) { cab.innerHTML = c.cabeca; cab.hidden = false; tamanhos(cab); }
      const inicio = $('chat-inicio');
      if (inicio && typeof c.inicioAv === 'string' && c.inicioAv) {
        const av = document.createElement('span'); av.id = 'inicio-av'; av.innerHTML = c.inicioAv;
        inicio.querySelector('.cv-marca-grande')?.replaceWith(av); tamanhos(av);
        const h2 = inicio.querySelector('h2'); if (h2 && typeof c.inicioNome === 'string') h2.textContent = c.inicioNome;
        inicio.querySelector('.cv-sugestoes')?.replaceChildren(); // as sugestões são da Revy
      }
      // Desenvolvedor com o chat ligado (chat-tarefas.mjs): o topo e os exemplos dele, no lugar do cabeçalho grande.
      if (c.chat && typeof c.chat === 'object') {
        const novo = (tag, props) => Object.assign(document.createElement(tag), props);
        $('painel-chat').classList.add('com-tarefas');
        const rosto = novo('span', { id: 'tarefas-rosto', className: 'ag-av deco' }); rosto.append(novo('img', { src: String(c.chat.rosto), alt: '', width: 36, height: 36 })); rosto.style.setProperty('--t', '36px');
        $('chat-titulo').textContent = String(c.chat.nome); $('chat-titulo').before(rosto);
        $('tamanho').before(novo('a', { id: 'tarefas-quadro', className: 'ch-quadro', href: '/quadro?agente=' + encodeURIComponent(id), textContent: String(c.chat.quadro) }));
        const lugar = inicio?.querySelector('.cv-sugestoes');
        for (const [traco, frase] of Array.isArray(c.chat.exemplos) ? c.chat.exemplos : []) {
          const b = novo('button', { type: 'button' }), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); p.setAttribute('d', String(traco)); svg.append(p);
          b.append(svg, novo('span', { textContent: String(frase) })); lugar?.append(b);
        }
      }
    }
    // A Revy: os pedidos de exemplo da última vez (os do servidor), no lugar dos fixos do HTML.
    else if (typeof c.sugestoes === 'string' && c.sugestoes) { const sug = document.querySelector('#chat-inicio .cv-sugestoes'); if (sug) sug.innerHTML = c.sugestoes; }
    if (typeof c.titulo === 'string' && c.titulo) document.title = c.titulo;
    const nome = $('nome-agente'); if (nome && typeof c.nome === 'string' && c.nome) nome.textContent = c.nome;
    // Conversa nova (Nova conversa, ou a aberta da última vez não está na lista): a abertura já aparece, sem esperar a rede.
    // Com outra coisa no endereço (projeto, criar, tela) a conversa.js decide, e o meio fica escondido até lá, como antes.
    if (typeof c.dono === 'string' && [...q.keys()].every((k) => k === 'agente' || k === 'nova')) {
      const aberta = localStorage.getItem(`vb:conversa-atual:${c.dono}${id === 'revy' ? '' : ':' + id}`);
      const nova = q.has('nova') || !aberta || !lista?.querySelector(`[data-id="${CSS.escape(aberta)}"]`);
      if (nova) $('workspace')?.setAttribute('data-cedo', 'nova');
    }
  } catch { /* guardado torto: espera a rede */ }
})();
