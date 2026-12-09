/* Revy · landing · cookies (LGPD) e chat do site
   Sem dependências. O chat responde por palavra-chave, sem servidor;
   para conversa de verdade ele leva ao WhatsApp ou ao e-mail. */
(() => {
  'use strict';
  const $ = (s, c = document) => c.querySelector(s);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const WHATS = 'https://wa.me/5500000000000?text=Ol%C3%A1%2C%20quero%20saber%20mais%20sobre%20a%20Revy';
  const EMAIL = 'mailto:exemplo@email.com?subject=Revy';
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  };

  /* ---------- Cookies ---------- */
  const cookie = $('.cookie');
  const prefs = $('.cookie__prefs', cookie);
  function saveConsent(analise, marketing) {
    store.set('revy-cookies', { essenciais: true, analise, marketing, data: new Date().toISOString() });
    cookie.hidden = true;
    // ponto de integração: carregue scripts de análise/marketing aqui só se consentidos
    document.dispatchEvent(new CustomEvent('revy:consent', { detail: { analise, marketing } }));
  }
  function openCookie(showPrefs) {
    const saved = store.get('revy-cookies') || {};
    prefs.querySelector('[name="analise"]').checked = !!saved.analise;
    prefs.querySelector('[name="marketing"]').checked = !!saved.marketing;
    prefs.hidden = !showPrefs;
    $('[data-cookie="prefs"]', cookie).textContent = showPrefs ? 'Salvar escolhas' : 'Preferências';
    cookie.hidden = false;
  }
  cookie.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cookie]');
    if (!b) return;
    const act = b.dataset.cookie;
    if (act === 'all') saveConsent(true, true);
    else if (act === 'essential') saveConsent(false, false);
    else if (prefs.hidden) openCookie(true);
    else saveConsent(prefs.querySelector('[name="analise"]').checked, prefs.querySelector('[name="marketing"]').checked);
  });
  document.querySelectorAll('[data-cookie-prefs]').forEach((b) => b.addEventListener('click', () => openCookie(true)));
  if (!store.get('revy-cookies')) setTimeout(() => openCookie(false), reduced ? 0 : 2600);

  /* ---------- Chat do site ---------- */
  const w = $('.chatw');
  const btn = $('.chatw__btn', w);
  const panel = $('.chatw__panel', w);
  const teaser = $('.chatw__teaser', w);
  const R = '<svg viewBox="-80 -630 670 670" style="width:16px"><path d="M60 -60V-330A190 190 0 0 1 250 -520" fill="none" stroke="currentColor" stroke-width="120" stroke-linecap="round"/><circle cx="440" cy="-520" r="70" fill="currentColor"/></svg>';
  const SEND = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h10M9 4l4 4-4 4"/></svg>';

  const QUICK = ['O que é a Revy?', 'Quanto custa?', 'Quanto tempo leva?', 'Meus dados ficam seguros?', 'Falar com alguém'];
  const ANSWERS = [
    { k: /custa|pre[cç]o|valor|plano|mensal|quanto/i, a: 'Tem implantação e mensalidade, em três planos: Pessoal, Empresa Essencial e Empresa Pro. O valor depende das conexões e do tamanho da equipe. A gente te passa uma proposta depois de uma conversa curta.', contact: true },
    { k: /tempo|prazo|dias|demora|quando/i, a: 'Cerca de 7 dias: conversa, personalização, conexões e agente no ar, com um treino de 30 minutos.' },
    { k: /seguran|dados|privac|lgpd|servidor|vaza/i, a: 'Seu agente roda num servidor só seu, com backup cifrado toda noite. As contas ficam no seu nome e nada sai sem o seu sim.' },
    { k: /whats|telegram|canal|celular|[aá]udio/i, a: 'Você fala com o agente pelo Telegram ou pelo WhatsApp, em texto ou áudio. E acompanha tudo num painel web com o seu nome.' },
    { k: /conect|integra|erp|crm|gmail|sistema|banco|planilha|mcp/i, a: 'Ele conecta em e-mail, agenda, bancos, GitHub, planilhas, ERP e CRM. Se o seu sistema não estiver na lista, a gente constrói a conexão.' },
    { k: /empresa|equipe|funcion|time/i, a: 'Na Revy Empresa cada pessoa tem seu perfil e permissão. A equipe pergunta ao agente e o dono recebe o resumo do dia.' },
    { k: /o que [eé]|revy|como funciona|faz/i, a: 'A Revy monta um agente de IA só seu: com o seu nome, suas regras e conexões, num servidor exclusivo. Ele lê seus sistemas, cuida da rotina e só age com o seu sim.' },
    { k: /humano|algu[eé]m|contato|falar|atend|ligar|email|e-mail/i, a: 'Claro. Fale com a gente direto:', contact: true },
  ];
  let built = false, log;

  function build() {
    panel.innerHTML = `
      <div class="chatw__head"><span class="avatar">${R}</span><div><b>Revy</b><small>respostas automáticas · a equipe responde no WhatsApp</small></div></div>
      <div class="chatw__log" aria-live="polite"></div>
      <div class="chatw__quick">${QUICK.map((q) => `<button type="button">${q}</button>`).join('')}</div>
      <form class="chatw__form"><input name="m" autocomplete="off" placeholder="Escreva sua pergunta" aria-label="Sua pergunta"><button type="submit" aria-label="Enviar">${SEND}</button></form>`;
    log = $('.chatw__log', panel);
    $('.chatw__quick', panel).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) ask(b.textContent); });
    $('.chatw__form', panel).addEventListener('submit', (e) => {
      e.preventDefault();
      const v = e.target.m.value.trim();
      if (v) { ask(v); e.target.m.value = ''; }
    });
    say('Oi! Eu sou o assistente do site da Revy. Pergunte o que quiser ou escolha uma opção.');
    built = true;
  }
  function add(html, who) {
    const el = document.createElement('div');
    el.className = 'bubble bubble--' + who;
    el.innerHTML = html;
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function say(text, contact) {
    const t = add('<i></i><i></i><i></i>', 'ag');
    t.classList.add('typing');
    setTimeout(() => {
      t.remove();
      const links = contact ? `<div class="chatw__links"><a class="btn btn--primary btn--sm" href="${WHATS}" target="_blank" rel="noopener">WhatsApp</a><a class="btn btn--ghost btn--sm" href="${EMAIL}">E-mail</a></div>` : '';
      add(esc(text) + links, 'ag');
    }, reduced ? 0 : 700);
  }
  function ask(q) {
    add(esc(q), 'me');
    const hit = ANSWERS.find((x) => x.k.test(q));
    if (hit) say(hit.a, hit.contact);
    else say('Essa eu não sei responder por aqui. A equipe te responde rapidinho:', true);
  }
  function toggle(open) {
    if (open && !built) build();
    panel.hidden = !open;
    w.classList.toggle('is-open', open);
    btn.setAttribute('aria-expanded', open);
    btn.setAttribute('aria-label', open ? 'Fechar chat' : 'Abrir chat');
    teaser.hidden = true;
    if (open) setTimeout(() => $('input', panel).focus({ preventScroll: true }), 50);
  }
  btn.addEventListener('click', () => toggle(panel.hidden));
  teaser.addEventListener('click', () => toggle(true));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { toggle(false); btn.focus(); } });
  // convite discreto, uma vez por sessão
  try {
    if (!sessionStorage.getItem('revy-teaser')) {
      setTimeout(() => { if (panel.hidden) { teaser.hidden = false; sessionStorage.setItem('revy-teaser', '1'); setTimeout(() => (teaser.hidden = true), 9000); } }, 9000);
    }
  } catch (e) {}
})();
