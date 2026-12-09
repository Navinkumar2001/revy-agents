/* Revy · landing · motion e interação
   GSAP + ScrollTrigger + Lenis. Só transform/opacity nas animações de scroll. */
(() => {
  'use strict';

  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const isDesktop = () => innerWidth >= 900;
  if (reduced) root.classList.add('reduced');

  const { gsap, ScrollTrigger } = window;
  gsap.registerPlugin(ScrollTrigger);
  gsap.defaults({ ease: 'expo.out', duration: 1 });
  window.__revyReady = true;

  /* ---------- Utilidades ---------- */
  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) { // mulberry32: mesmo nome, mesma constelação
    return () => {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const listPt = (a) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' e ' + a[a.length - 1];

  /* ---------- Constelação ---------- */
  class Constellation {
    constructor(canvas, opts = {}) {
      this.c = canvas;
      this.ctx = canvas.getContext('2d');
      this.count = opts.count || 60;
      this.skew = opts.skew || 0;        // empurra pontos para a direita (hero)
      this.mouse = opts.mouse && fine && !reduced;
      this.still = !!opts.still;
      this.m = { x: -9999, y: -9999 };
      this.running = false;
      this.setName(opts.name || canvas.dataset.constellation || 'Revy');
      this.resize();
      this.readColor();
      if (this.mouse) {
        const host = canvas.parentElement;
        host.addEventListener('pointermove', (e) => {
          const r = canvas.getBoundingClientRect();
          this.m.x = e.clientX - r.left; this.m.y = e.clientY - r.top;
        });
        host.addEventListener('pointerleave', () => { this.m.x = this.m.y = -9999; });
      }
      new ResizeObserver(() => { this.resize(); if (!this.running) this.draw(0); }).observe(canvas);
      new IntersectionObserver(([e]) => (e.isIntersecting ? this.start() : this.stop())).observe(canvas);
    }
    setName(name) {
      const r = rng(hash(name.toLowerCase()));
      const pts = [];
      for (let i = 0; i < this.count; i++) {
        let x = r();
        if (this.skew) x = 1 - Math.pow(1 - x, 1 + this.skew);
        pts.push({ x, y: r(), z: r(), ph: r() * Math.PI * 2, sp: 0.2 + r() * 0.5, ox: 0, oy: 0 });
      }
      // cada ponto liga aos 2 vizinhos mais próximos
      const links = new Set();
      pts.forEach((p, i) => {
        pts.map((q, j) => [j, (p.x - q.x) ** 2 + (p.y - q.y) ** 2])
          .filter(([j]) => j !== i).sort((a, b) => a[1] - b[1]).slice(0, 2)
          .forEach(([j]) => links.add(i < j ? i + '-' + j : j + '-' + i));
      });
      this.pts = pts;
      this.links = [...links].map((k) => k.split('-').map(Number));
      if (!this.running) this.draw(0);
    }
    readColor() {
      const v = getComputedStyle(this.c).getPropertyValue('--text').trim() || '#FAFAFA';
      const n = parseInt(v.replace('#', ''), 16);
      this.rgb = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
      if (!this.running) this.draw(0);
    }
    resize() {
      const r = this.c.getBoundingClientRect();
      const dpr = Math.min(devicePixelRatio || 1, innerWidth < 900 ? 1.25 : 1.5); // linhas finas: DPR alto no celular só custa GPU
      this.w = r.width; this.h = r.height;
      this.c.width = Math.max(1, r.width * dpr); this.c.height = Math.max(1, r.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    start() {
      if (this.running || this.still || reduced || !fine) return; // touch e fundos: desenho estático, poupa GPU
      this.running = true;
      const loop = (t) => { if (!this.running) return; this.draw(t / 1000); this.raf = requestAnimationFrame(loop); };
      this.raf = requestAnimationFrame(loop);
    }
    stop() { this.running = false; cancelAnimationFrame(this.raf); }
    draw(t) {
      const { ctx, w, h, pts, m } = this;
      if (!w || !h) return;
      ctx.clearRect(0, 0, w, h);
      const R = 160;
      const pos = pts.map((p) => {
        let x = p.x * w + Math.sin(t * p.sp + p.ph) * 6;
        let y = p.y * h + Math.cos(t * p.sp * 0.8 + p.ph) * 6;
        let tx = 0, ty = 0;
        const dx = x - m.x, dy = y - m.y, d = Math.hypot(dx, dy);
        if (d < R && d > 0.1) { const f = (1 - d / R) ** 2 * 48; tx = (dx / d) * f; ty = (dy / d) * f; }
        p.ox += (tx - p.ox) * 0.08; p.oy += (ty - p.oy) * 0.08;
        return [x + p.ox, y + p.oy];
      });
      ctx.lineWidth = 1;
      ctx.strokeStyle = `rgba(${this.rgb},.12)`;
      ctx.beginPath();
      this.links.forEach(([a, b]) => { ctx.moveTo(pos[a][0], pos[a][1]); ctx.lineTo(pos[b][0], pos[b][1]); });
      ctx.stroke();
      pts.forEach((p, i) => {
        ctx.fillStyle = `rgba(${this.rgb},${0.25 + p.z * 0.6})`;
        ctx.beginPath(); ctx.arc(pos[i][0], pos[i][1], 0.8 + p.z * 1.6, 0, Math.PI * 2); ctx.fill();
      });
    }
  }

  const stars = [];
  const heroCanvas = $('.hero__canvas');
  stars.push(new Constellation(heroCanvas, { count: innerWidth < 600 ? 40 : 64, skew: isDesktop() ? 1.4 : 0, mouse: true }));
  stars.push(new Constellation($('.cta canvas'), { count: innerWidth < 600 ? 30 : 50, still: true }));
  const avatarStar = new Constellation($('.preview__top canvas'), { count: 14, name: 'Lia', still: true });
  stars.push(avatarStar);

  /* ---------- Tema ---------- */
  const invert = $('[data-invert]');
  const metaTheme = $('meta[name="theme-color"]');
  function syncTheme() {
    const t = root.dataset.theme;
    invert.dataset.theme = t === 'light' ? 'dark' : 'light'; // seção de segurança sempre ao contrário
    metaTheme.content = t === 'light' ? '#FAFAFA' : '#0A0A0A';
    stars.forEach((s) => s.readColor());
  }
  syncTheme();
  $('.theme-toggle').addEventListener('click', () => {
    const next = root.dataset.theme === 'light' ? 'dark' : 'light';
    const apply = () => {
      root.dataset.theme = next;
      try { localStorage.setItem('revy-tema', next); } catch (e) {}
      syncTheme();
    };
    if (document.startViewTransition && !reduced) document.startViewTransition(apply);
    else { root.classList.add('theme-fade'); apply(); setTimeout(() => root.classList.remove('theme-fade'), 650); }
  });

  /* ---------- Conteúdo gerado ---------- */
  $$('[data-wave]').forEach((el) => {
    const r = rng(hash(el.dataset.wave));
    el.innerHTML = Array.from({ length: +el.dataset.wave }, () => `<i style="height:${4 + r() * 18}px"></i>`).join('');
  });
  $$('[data-clone]').forEach((slot) => {
    slot.setAttribute('aria-hidden', 'true');
    slot.appendChild($$('.how__screen')[+slot.dataset.clone].firstElementChild.cloneNode(true));
  });

  /* ---------- Diagrama de conexões ---------- */
  const diag = $('.diag');
  const DIAG = {
    inner: [['gmail', 'Gmail'], ['microsoftoutlook', 'Outlook'], ['googlecalendar', 'Agenda'], ['whatsapp', 'WhatsApp'], ['github', 'GitHub'], ['telegram', 'Telegram'], ['linkedin', 'LinkedIn']],
    outer: [['googlesheets', 'Planilhas'], ['microsoftexcel', 'Excel'], ['notion', 'Notion'], [null, 'ERP'], ['hubspot', 'CRM'], ['slack', 'Slack'], [null, 'Estoque'], ['Banco Exemplo', 'Bancos'], ['pix', 'Pix'], ['googledrive', 'Drive'], [null, 'MCP']],
  };
  const SYMBOL = '<svg viewBox="-80 -630 670 670"><path d="M60 -60V-330A190 190 0 0 1 250 -520" fill="none" stroke-width="120" stroke-linecap="round"/><circle cx="440" cy="-520" r="70"/></svg>';
  function orbit(items, radius, cls, start, outEvery) {
    let lines = '', nodes = '';
    items.forEach(([icon, label], i) => {
      const a = start + (i / items.length) * Math.PI * 2;
      const x = (50 + Math.cos(a) * radius).toFixed(2), y = (50 + Math.sin(a) * radius).toFixed(2);
      const d = `M${x} ${y}L50 50`;
      const delay = (-(i * 1.37) % 3.6).toFixed(2);
      lines += `<path class="diag__line" pathLength="1" d="${d}"/>`;
      lines += `<path class="diag__pulse${i % outEvery === 0 ? ' diag__pulse--out' : ''}" pathLength="1" d="${d}" style="animation-delay:${delay}s"/>`;
      const glyph = icon ? `<svg><use href="#i-${icon}"/></svg>` : `<b>${label}</b>`;
      nodes += `<div class="diag__node" style="left:${x}%;top:${y}%"><div class="diag__chip">${glyph}${icon ? `<span class="diag__label">${label}</span>` : ''}</div></div>`;
    });
    return `<div class="diag__orbit diag__orbit--${cls}"><svg viewBox="0 0 100 100">${lines}</svg>${nodes}</div>`;
  }
  diag.innerHTML = orbit(DIAG.outer, 45, 'outer', -Math.PI / 2 + 0.3, 4) + orbit(DIAG.inner, 27, 'inner', -Math.PI / 2, 3) + `<div class="diag__core">${SYMBOL}</div>`;
  new IntersectionObserver(([e]) => diag.classList.toggle('is-on', e.isIntersecting)).observe(diag);
  if (reduced) diag.classList.add('is-live');

  /* ---------- Scroll suave ---------- */
  let lenis = null;
  if (!reduced) {
    lenis = new window.Lenis({ lerp: 0.12, wheelMultiplier: 1 });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((t) => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
    lenis.stop();
  }

  /* ---------- Header e menu ---------- */
  const header = $('.header');
  let lastY = 0, ticking = false;
  addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const y = scrollY;
      header.classList.toggle('is-scrolled', y > 20);
      header.classList.toggle('is-hidden', y > 400 && y > lastY && !root.classList.contains('menu-open'));
      lastY = y; ticking = false;
    });
  }, { passive: true });

  const menuBtn = $('.menu-btn');
  const setMenu = (open) => {
    root.classList.toggle('menu-open', open);
    menuBtn.setAttribute('aria-expanded', open);
    menuBtn.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
    if (lenis) open ? lenis.stop() : lenis.start();
  };
  menuBtn.addEventListener('click', () => setMenu(!root.classList.contains('menu-open')));
  addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });

  $$('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
    const target = a.getAttribute('href') === '#topo' ? 0 : $(a.getAttribute('href'));
    if (target === null) return;
    e.preventDefault();
    setMenu(false);
    if (lenis) lenis.scrollTo(target, { duration: 1.4 });
    else (target === 0 ? root : target).scrollIntoView();
    if (target !== 0) { target.setAttribute('tabindex', '-1'); target.focus({ preventScroll: true }); }
  }));

  /* ---------- Loader + entrada do hero ---------- */
  const heroLines = $$('.hero h1 .line > span');
  const heroFades = $$('.hero [data-fade]');
  function heroIntro() {
    const tl = gsap.timeline();
    tl.fromTo(heroLines, { y: 0, yPercent: 110 }, { y: 0, yPercent: 0, duration: 1.2, stagger: 0.09 })
      .fromTo(heroFades, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 1, stagger: 0.08, ease: 'power3.out' }, 0.35)
      .fromTo(heroCanvas, { opacity: 0 }, { opacity: 1, duration: 1.2, ease: 'power3.out' }, 0);
    return tl;
  }
  const loader = $('.loader');
  function boot() {
    const done = () => { loader.remove(); lenis && lenis.start(); };
    if (reduced) { gsap.to(loader, { opacity: 0, duration: 0.4, ease: 'none', onComplete: done }); return; }
    gsap.timeline({ onComplete: done })
      .to($('path', loader), { strokeDashoffset: 0, duration: 0.85, ease: 'power3.inOut' })
      .fromTo($('circle', loader), { scale: 0, opacity: 0, transformOrigin: '50% 50%' }, { scale: 1, opacity: 1, duration: 0.6 }, '-=0.12')
      .to(loader, { yPercent: -100, duration: 0.95, ease: 'expo.inOut' }, '+=0.1')
      .add(heroIntro(), '-=0.5');
  }
  // fontes prontas (ou 900 ms) antes de abrir, para o reveal não pular
  Promise.race([document.fonts ? document.fonts.ready : Promise.resolve(), new Promise((r) => setTimeout(r, 900))]).then(boot);

  /* ---------- Contadores ---------- */
  const countIO = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    countIO.unobserve(e.target);
    const el = e.target, end = parseFloat(el.dataset.count), dec = +(el.dataset.decimals || 0);
    const fmt = (v) => v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    if (reduced) { el.textContent = fmt(end); return; }
    const o = { v: 0 };
    gsap.to(o, { v: end, duration: 1.6, ease: 'power3.out', onUpdate: () => (el.textContent = fmt(o.v)) });
  }), { threshold: 0.6 });
  $$('[data-count]').forEach((el) => countIO.observe(el));

  /* ---------- FAQ ---------- */
  $$('.faq__q').forEach((q) => q.addEventListener('click', () => {
    const open = q.getAttribute('aria-expanded') !== 'true';
    q.setAttribute('aria-expanded', open);
    q.parentElement.classList.toggle('is-open', open);
    setTimeout(() => ScrollTrigger.refresh(), 850);
  }));

  /* ---------- Configurador ---------- */
  const form = $('.config__form');
  const pv = { name: $('.preview__name'), url: $('.preview__url'), msg: $('.preview__msg'), conns: $('.preview__conns') };
  const what = {
    Gmail: '3 e-mails pedem resposta', Agenda: 'reunião às 10h', GitHub: '2 PRs esperam revisão',
    Bancos: 'saldo de R$ 12,4 mil', ERP: 'R$ 18,2 mil em vendas ontem', Planilhas: 'a planilha de metas foi atualizada',
  };
  function configure(animate) {
    const name = form.nome.value.trim() || 'Agente';
    const slug = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '') || 'agente';
    const tone = form.tom.value;
    const conns = $$('input[name="con"]:checked', form).map((i) => i.value);
    const items = listPt(conns.map((c) => what[c]));
    let msg;
    if (!conns.length) msg = tone === 'formal' ? 'Bom dia. Ainda não tenho conexões. Assim que me conectar, começo a trabalhar.' : 'Bom dia. Me conecta a alguma coisa e eu começo a trabalhar.';
    else if (tone === 'direto') msg = `Bom dia. ${items[0].toUpperCase() + items.slice(1)}.`;
    else if (tone === 'calmo') msg = `Bom dia, aqui é ${name}. Sem pressa: ${items}. O resto pode esperar.`;
    else msg = `Bom dia. ${name} com o resumo de hoje: ${items}. Fico à disposição.`;

    pv.name.textContent = name;
    pv.url.textContent = slug + '.exemplo.com.br';
    pv.conns.innerHTML = conns.map((c) => `<span class="status status--ok">${c}</span>`).join('');
    avatarStar.setName(name);
    if (animate && !reduced) {
      gsap.to(pv.msg, { opacity: 0, y: -6, duration: 0.25, ease: 'power3.in', onComplete: () => {
        pv.msg.textContent = msg;
        gsap.fromTo(pv.msg, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.7 });
      } });
      gsap.fromTo(pv.conns.children, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.6, stagger: 0.04 });
    } else pv.msg.textContent = msg;
  }
  form.addEventListener('input', (e) => configure(e.target.name !== 'nome'));
  configure(false);

  /* ---------- Hero: caixa de pergunta animada ---------- */
  const ask = $('.ask');
  const ASKS = [
    { q: 'Como fechou o caixa ontem?', src: ['bancos', 'erp'], a: 'R$ 18,2 mil em vendas, 6% acima da média. Duas contas vencem amanhã.' },
    { q: 'O que eu tenho hoje?', src: ['agenda', 'gmail'], a: 'Reunião com a Marina às 10h e três e-mails pedem resposta. Rascunho as respostas?' },
    { q: 'Responde o João: a proposta sai sexta.', src: ['gmail'], a: 'Escrevi o e-mail para o João. Mostro antes de enviar.', approve: true },
    { q: 'Algum PR esperando por mim?', src: ['github'], a: 'O PR #42 espera sua revisão há 2 dias.' },
  ];
  const askText = $('.ask__text', ask), askAnswer = $('.ask__answer', ask), askP = $('p', askAnswer);
  const askApprove = $('.ask__approve', ask), askSrc = $$('[data-src]', ask);
  let askTl = null;
  function playAsk(i) {
    const item = ASKS[i % ASKS.length];
    const typed = { n: 0 };
    askTl = gsap.timeline({ onComplete: () => playAsk(i + 1) })
      .call(() => askSrc.forEach((el) => el.classList.remove('is-on')))
      .to([askAnswer, askApprove], { opacity: 0, y: 8, duration: 0.4, ease: 'power3.in' })
      .call(() => { askText.textContent = ''; askP.textContent = item.a; askApprove.style.display = item.approve ? '' : 'none'; })
      .to(typed, { n: item.q.length, duration: item.q.length * 0.045, ease: 'none', onUpdate: () => (askText.textContent = item.q.slice(0, Math.round(typed.n))) })
      .add(() => askSrc.forEach((el) => el.classList.toggle('is-on', item.src.includes(el.dataset.src))), '+=0.25')
      .to(askAnswer, { opacity: 1, y: 0, duration: 0.8 }, '+=0.5')
      .to(askApprove, { opacity: item.approve ? 1 : 0, y: 0, duration: 0.8 }, '-=0.4')
      .to({}, { duration: 3 });
  }
  if (!reduced) {
    gsap.set([askAnswer, askApprove], { opacity: 0, y: 8 });
    askApprove.style.display = 'none';
    let started = false;
    new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { if (!started) { started = true; setTimeout(() => playAsk(0), 1600); } else askTl && askTl.resume(); }
      else askTl && askTl.pause();
    }).observe(ask);
  } else {
    askApprove.style.display = 'none';
    askSrc.forEach((el) => el.classList.toggle('is-on', ASKS[0].src.includes(el.dataset.src)));
  }

  /* ---------- Casos de uso: abas com troca automática ---------- */
  const tabs = $$('.cases__tabs [role="tab"]');
  const panels = tabs.map((t) => $('#' + t.getAttribute('aria-controls')));
  let caseIdx = 0, caseTimer = null, caseVisible = false;
  const CASE_MS = 7000;
  function showCase(i, user) {
    caseIdx = (i + tabs.length) % tabs.length;
    tabs.forEach((t, k) => {
      const on = k === caseIdx;
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
      panels[k].hidden = !on;
    });
    const p = panels[caseIdx];
    if (!reduced) {
      gsap.fromTo($('.case__txt', p).children, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.9, stagger: 0.08 });
      gsap.fromTo($('.case__chat', p).children, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.8, stagger: 0.55, delay: 0.3 });
      const bar = $('i', tabs[caseIdx]);
      tabs.forEach((t) => gsap.killTweensOf($('i', t)));
      gsap.set($$('i', $('.cases__tabs')), { scaleX: 0 });
      if (!user && caseVisible) gsap.fromTo(bar, { scaleX: 0 }, { scaleX: 1, duration: CASE_MS / 1000, ease: 'none' });
    }
    clearTimeout(caseTimer);
    if (!user && !reduced && caseVisible) caseTimer = setTimeout(() => showCase(caseIdx + 1), CASE_MS);
  }
  tabs.forEach((t, k) => {
    t.addEventListener('click', () => showCase(k, true)); // clique: para a troca automática
    t.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); showCase(caseIdx + d, true); tabs[caseIdx].focus(); }
    });
  });
  new IntersectionObserver(([e]) => {
    const was = caseVisible;
    caseVisible = e.isIntersecting;
    if (caseVisible && !was) showCase(caseIdx);
    if (!caseVisible) clearTimeout(caseTimer);
  }, { threshold: 0.35 }).observe($('.cases__ui'));

  /* ---------- Vídeo: 16:9 no desktop, 9:16 no celular; lazy; toca só visível ---------- */
  const vbox = $('.video__box');
  const video = $('video', vbox);
  {
    let loaded = false, visible = false;
    new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !loaded) {
        loaded = true;
        const base = isDesktop() || reduced ? video.dataset.wide : video.dataset.tall;
        video.poster = base + '-poster.webp';
        video.innerHTML = `<source src="${base}.webm" type="video/webm"><source src="${base}.mp4" type="video/mp4">`;
        video.load();
        video.addEventListener('loadeddata', () => { if (visible && !reduced) video.play().catch(() => {}); }, { once: true });
      }
    }, { rootMargin: '600px' }).observe(vbox);
    if (reduced) video.controls = true;
    else new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? video.play().catch(() => {}) : video.pause(); }, { threshold: 0.3 }).observe(vbox);
  }

  /* ---------- Magnético e tilt (só desktop com mouse) ---------- */
  if (fine && !reduced) {

    $$('.magnetic').forEach((el) => {
      const inner = el.firstElementChild;
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
        gsap.to(el, { x: x * 0.25, y: y * 0.35, duration: 0.6, ease: 'power3.out' });
        inner && gsap.to(inner, { x: x * 0.12, y: y * 0.12, duration: 0.6, ease: 'power3.out' });
      });
      el.addEventListener('pointerleave', () => gsap.to([el, inner], { x: 0, y: 0, duration: 1 }));
    });

    $$('.tilt').forEach((el) => {
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
        gsap.to(el, { rotateY: px * 6, rotateX: -py * 6, transformPerspective: 900, duration: 0.6, ease: 'power3.out' });
      });
      el.addEventListener('pointerleave', () => gsap.to(el, { rotateX: 0, rotateY: 0, duration: 1 }));
    });
  }

  /* ---------- Scroll: reveals ---------- */
  // ScrollTriggers numa tarefa separada: não bloqueia a primeira pintura
  setTimeout(() => {
  const mm = gsap.matchMedia();
  // Revelação "uma vez": um IntersectionObserver em vez de dezenas de ScrollTriggers (não força layout)
  const revealIO = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    revealIO.unobserve(e.target);
    (e.target.__onView || []).forEach((f) => f());
    e.target.__onView = null;
  }), { rootMargin: '0px 0px -12% 0px' });
  const onView = (el, f) => {
    el = typeof el === 'string' ? $(el) : el;
    if (!el) return;
    (el.__onView = el.__onView || []).push(f);
    revealIO.observe(el);
  };
  // como gsap.fromTo, mas dispara quando o "trigger" entra na tela
  const ft = (targets, from, to) => {
    const { scrollTrigger: st, ...rest } = to;
    gsap.set(targets, from);
    onView(st.trigger, () => gsap.fromTo(targets, from, rest));
  };

  mm.add({
    desktop: '(min-width: 900px) and (prefers-reduced-motion: no-preference)',
    mobile: '(max-width: 899px) and (prefers-reduced-motion: no-preference)',
    reduce: '(prefers-reduced-motion: reduce)',
  }, (ctx) => {
    const { desktop, reduce } = ctx.conditions;

    /* Movimento reduzido: só fades */
    if (reduce) {
      $$('section:not(.hero) [data-fade], section:not(.hero) [data-lines], [data-reveal], .card, .timeline li').forEach((el) => {
        ft(el, { opacity: 0 }, { opacity: 1, duration: 0.6, ease: 'none', scrollTrigger: { trigger: el, start: 'top 90%', once: true } });
      });
      $$('.timeline li').forEach((li) => li.classList.add('is-on'));
      ft('.diag', { opacity: 0 }, { opacity: 1, duration: 0.6, ease: 'none', scrollTrigger: { trigger: '.diag', start: 'top 85%', once: true } });
      return;
    }

    // Títulos com máscara por linha
    $$('[data-lines]').forEach((el) => {
      if (el.closest('.hero')) return;
      ft($$('.line > span', el), { yPercent: 110 }, {
        yPercent: 0, duration: 1.2, stagger: 0.09,
        scrollTrigger: { trigger: el, start: 'top 85%', once: true },
      });
    });
    $$('[data-fade]').forEach((el) => {
      if (el.closest('.hero')) return;
      ft(el, { opacity: 0, y: 28 }, {
        opacity: 1, y: 0, duration: 1, ease: 'power3.out',
        scrollTrigger: { trigger: el, start: 'top 88%', once: true },
      });
    });

    // Problema: palavras acendem com o scroll
    const st = $('[data-words]');
    if (!st.dataset.split) {
      st.dataset.split = '1';
      st.innerHTML = st.textContent.trim().split(/\s+/).map((w) => `<span class="w">${w}</span>`).join(' ');
    }
    gsap.fromTo($$('.w', st), { opacity: 0.45 }, { // 0.45 mantém contraste AA para texto grande nos dois temas
      opacity: 1, stagger: 0.1, ease: 'none',
      scrollTrigger: { trigger: st, start: 'top 80%', end: 'bottom 45%', scrub: true },
    });

    // Imagens: clip-path reveal, zoom lento e parallax
    $$('[data-reveal]').forEach((fig) => {
      const img = $('img', fig);
      ft(fig, { clipPath: 'inset(100% 0% 0% 0%)' }, {
        clipPath: 'inset(0% 0% 0% 0%)', duration: 1.2, ease: 'expo.inOut',
        scrollTrigger: { trigger: fig, start: 'top 85%', once: true },
      });
      ft(img, { scale: 1.25 }, {
        scale: 1.02, duration: 2.4, ease: 'power3.out',
        scrollTrigger: { trigger: fig, start: 'top 85%', once: true },
      });
      if (desktop) gsap.fromTo(img, { yPercent: -5 }, {
        yPercent: 5, ease: 'none',
        scrollTrigger: { trigger: fig, start: 'top bottom', end: 'bottom top', scrub: true },
      });
    });

    // Cards em sequência
    $$('.pricing__list, .secure__cards, .problem__quotes').forEach((group) => {
      ft(group.children, { opacity: 0, y: 40 }, {
        opacity: 1, y: 0, duration: 1.1, stagger: 0.1,
        scrollTrigger: { trigger: group, start: 'top 85%', once: true },
      });
    });

    // Rótulos: o ponto cresce e o texto desliza
    $$('.label').forEach((el) => {
      if (el.closest('.hero')) return;
      ft(el, { opacity: 0, x: -16 }, { opacity: 1, x: 0, duration: 1, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 90%', once: true } });
    });
    // Itens de listas em sequência
    $$('.plan ul, .faq__list, .integr__legend, .stats__list, .problem__cards').forEach((list) => {
      ft(list.children, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.9, stagger: 0.06, ease: 'power3.out', scrollTrigger: { trigger: list, start: 'top 88%', once: true } });
    });
    // Diagrama: núcleo surge, linhas desenham, conexões aparecem, dados começam a fluir
    gsap.set('.diag__core', { scale: 0.5, opacity: 0 }); gsap.set('.diag__line', { strokeDashoffset: 1 }); gsap.set('.diag__chip', { scale: 0.4, opacity: 0 });
    onView('.diag', () => gsap.timeline({ onComplete: () => $('.diag').classList.add('is-live') })
      .fromTo('.diag__core', { scale: 0.5, opacity: 0 }, { scale: 1, opacity: 1, duration: 1.1 })
      .fromTo('.diag__line', { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.2, stagger: 0.05, ease: 'power3.inOut' }, 0.15)
      .fromTo('.diag__chip', { scale: 0.4, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.9, stagger: 0.05 }, 0.35));
    // O que ele faz: cards com reveal e zoom lento da imagem
    $$('.feat').forEach((card, k) => {
      ft(card, { opacity: 0, y: 48 }, { opacity: 1, y: 0, duration: 1.2, delay: (k % 3) * 0.08, scrollTrigger: { trigger: card, start: 'top 88%', once: true } });
      ft($('img', card), { scale: 1.18 }, { scale: 1, duration: 2, ease: 'power3.out', scrollTrigger: { trigger: card, start: 'top 88%', once: true } });
    });
    gsap.fromTo('.hero__ask .ask', { rotateX: 8, y: 30 }, { rotateX: 0, y: 0, transformPerspective: 1200, duration: 1.6, delay: 2 });
    // Rodapé: a palavra sobe
    ft('.footer__word', { yPercent: 40, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 1.4, scrollTrigger: { trigger: '.footer', start: 'top 85%', once: true } });

    // Linha do tempo: a linha desenha e cada passo acende
    gsap.fromTo('.timeline__fill', { scaleY: 0 }, {
      scaleY: 1, ease: 'none',
      scrollTrigger: { trigger: '.timeline', start: 'top 65%', end: 'bottom 65%', scrub: true },
    });
    $$('.timeline li').forEach((li) => {
      ScrollTrigger.create({ trigger: li, start: 'top 65%', toggleClass: 'is-on' });
      ft(li, { opacity: 0, y: 32 }, { opacity: 1, y: 0, duration: 1, ease: 'power3.out', scrollTrigger: { trigger: li, start: 'top 88%', once: true } });
    });
    ft('.config__preview', { opacity: 0, y: 48 }, { opacity: 1, y: 0, duration: 1.2, scrollTrigger: { trigger: '.config', start: 'top 80%', once: true } });

    // Inversão de tema: o fundo claro cresce até cobrir a tela e recolhe na saída
    gsap.fromTo('.secure__bg', { scale: 0.95 }, {
      scale: 1, ease: 'none',
      scrollTrigger: { trigger: '.secure', start: 'top bottom', end: 'top 40%', scrub: true },
    });
    gsap.fromTo('.secure__bg', { scale: 1 }, {
      scale: 0.95, ease: 'none', immediateRender: false,
      scrollTrigger: { trigger: '.secure', start: 'bottom 80%', end: 'bottom top', scrub: true },
    });
    // Header acompanha o tema da seção
    ScrollTrigger.create({
      trigger: '.secure', start: 'top 36px', end: 'bottom 36px',
      onToggle: (s) => (s.isActive ? (header.dataset.theme = invert.dataset.theme) : header.removeAttribute('data-theme')),
    });

    if (!desktop) {
      // Mobile: vídeo e cards entram sem pin
      ft('.video__frame', { opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1, duration: 1.2, scrollTrigger: { trigger: '.video__stage', start: 'top 85%', once: true } });
      $$('.panel:not(.panel--intro)').forEach((p) => ft(p, { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 1.1, scrollTrigger: { trigger: p, start: 'top 85%', once: true } }));
      gsap.to('.hero__inner', { opacity: 0, y: -40, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
      return;
    }

    /* ---------- Desktop: pins e scrub ---------- */

    // Hero escala e desfoca ao sair
    gsap.to('.hero__inner', {
      scale: 0.92, opacity: 0, yPercent: -8, ease: 'none',
      scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true },
    });
    gsap.to(heroCanvas, { opacity: 0.15, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });

    // Vídeo: começa pequeno e expande até tela cheia
    gsap.timeline({ scrollTrigger: { trigger: '.video__stage', start: 'top top', end: '+=150%', pin: true, scrub: true } })
      .fromTo('.video__frame', { scale: 0.42 }, { scale: 1, ease: 'power2.inOut', duration: 1 })
      .to({}, { duration: 0.25 });

    // Como funciona: texto troca por passo, tela ao lado muda
    const steps = $$('.how__step'), screens = $$('.how__screen'), bar = $('.how__bar i'), num = $('.how__num');
    gsap.set(steps.slice(1), { opacity: 0, y: 40 });
    gsap.set(screens.slice(1), { opacity: 0, scale: 1.04 });
    const howTl = gsap.timeline({ defaults: { ease: 'power3.inOut', duration: 0.5 } });
    howTl.addLabel('s0');
    ft($$('.mock__body > *', screens[0]), { opacity: 0, y: 14 }, { opacity: 1, y: 0, stagger: 0.08, duration: 0.8, ease: 'power3.out', scrollTrigger: { trigger: '.how__pin', start: 'top 60%', once: true } });
    for (let i = 1; i < steps.length; i++) {
      howTl.to(steps[i - 1], { opacity: 0, y: -40 }, '+=0.5')
        .fromTo(steps[i], { opacity: 0, y: 40 }, { opacity: 1, y: 0 }, '<0.2')
        .to(screens[i - 1], { opacity: 0, scale: 0.96 }, '<-0.2')
        .fromTo(screens[i], { opacity: 0, scale: 1.04 }, { opacity: 1, scale: 1 }, '<0.15')
        .fromTo($$('.mock__body > *', screens[i]), { opacity: 0, y: 14 }, { opacity: 1, y: 0, stagger: 0.06, duration: 0.4, ease: 'power3.out' }, '<0.1')
        .to(bar, { scaleX: (i + 1) / steps.length }, '<')
        .addLabel('s' + i);
    }
    howTl.to({}, { duration: 0.5 });
    ScrollTrigger.create({
      trigger: '.how__pin', start: 'top top', end: '+=' + steps.length * 80 + '%', pin: true, scrub: true, animation: howTl,
      onUpdate: () => {
        let idx = 0;
        for (let i = 0; i < steps.length; i++) if (howTl.time() >= howTl.labels['s' + i] - 0.3) idx = i;
        num.textContent = String(idx + 1).padStart(2, '0');
      },
    });

    // Pessoal x Empresa: scroll horizontal
    const track = $('.plans-h__track');
    const dist = () => track.scrollWidth - innerWidth;
    const hTween = gsap.to(track, {
      x: () => -dist(), ease: 'none',
      scrollTrigger: { trigger: '.plans-h', start: 'top top', end: () => '+=' + dist(), pin: true, scrub: true, invalidateOnRefresh: true },
    });
    $$('.panel:not(.panel--intro)').forEach((p) => {
      gsap.fromTo($$('h3, .lead, .kpi, li', p), { opacity: 0, y: 24 }, {
        opacity: 1, y: 0, duration: 0.9, stagger: 0.05, ease: 'power3.out',
        scrollTrigger: { trigger: p, containerAnimation: hTween, start: 'left 70%', once: true },
      });
    });
  });
  ScrollTrigger.sort();
  ScrollTrigger.refresh();
  }, 0);

})();
