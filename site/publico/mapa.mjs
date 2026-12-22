// Mapa do painel em canvas: os mesmos nós em quatro vistas, com a troca animada entre elas.
// Tudo que muda a sensação fica em T.
import { tx } from './idioma.mjs';
import { iconeFonte, marcaFonte } from './galaxia.mjs';
import { PERSONAGENS } from './personagens.mjs';

const T = { MORPH: 950, ESCADA: 300, CAM: 5.5, FADE: 9, GIRO: .11, DERIVA: 2.4, PULSOS: 12, APAGADO: .09, ZOOM_VOO: 1.6, ONDA: 1600 };
// Cores do canvas: os papéis da Revy lidos do CSS (revy-tokens.css), relidos quando o tema troca (evento revy-tema).
// Monocromático: o tipo do nó é dito pela forma; cor de verdade só para falha.
const COR = {}, P = {};
function lerCores() {
  const css = getComputedStyle(document.documentElement), v = (n) => css.getPropertyValue(n).trim();
  Object.assign(P, { bg: v('--bg'), surface: v('--surface'), text: v('--text'), muted: v('--text-muted'), foco: v('--focus'), erro: v('--error'), cinza: v('--revy-cinza') });
  Object.assign(COR, { agente: v('--brand'), pessoa: P.text, cron: P.muted, skill: P.muted, fonte: P.cinza });
}
const RAIO = { agente: 26, pessoa: 15, cron: 7, skill: 6, fonte: 18 };
const PESO = { pessoa: 3, cron: 1.3, skill: 1.6, fonte: 3.4 };   // na roda, nó grande ganha mais arco
const CURVA = { orbitas: 1, constelacoes: 1, roda: .22, esfera: 1 };
export const VISTAS = ['orbitas', 'constelacoes', 'roda', 'esfera'];
const TAU = Math.PI * 2, pol = (r, a) => ({ x: Math.cos(a) * r, y: Math.sin(a) * r, d: 1 });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
// Passo entre rotinas da mesma pessoa no anel de raio 205. Embaixo do anel ele vira distância horizontal, e com
// .15 "Rotina de trabalho" cobria "Emails de recrutamento". A posição encolhe com o zoom k e a letra só com √k:
// no celular (k ≈ .41) os dois nomes pedem ~1,1 rad. Muitas rotinas fecham em meia volta, sem invadir as de
// outra pessoa.
export const passoDasRotinas = irmaos => Math.min(1.15, Math.PI / Math.max(1, irmaos - 1));

// Só o que o estado sustenta: não existe vínculo registrado entre skill e pessoa ou cron.
// O anel de dentro: AGENTES quando o estado traz agentes, PESSOAS no estado antigo. O ângulo do nó i de n é o mesmo
// para o desenho, para a rotina que gira em volta dele e para o teste.
export const rotuloDoAnel = estado => Array.isArray(estado.agentes) ? tx('AGENTES') : tx('PESSOAS');
export const anguloDoAnel = (i, n) => -Math.PI / 2 + ((i + .5) / Math.max(1, n)) * TAU;
const RAIO_ROSTO = 19 / 15;   // o rosto pede mais chão que a letra
const rostoDe = personagem => '/personagens/' + (PERSONAGENS.includes(personagem) ? personagem : 'revy') + '-rosto.png';   // desconhecido cai na Revy, como avatarHtml
const sem = t => String(t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function ligacoes(estado) {
  const fontes = new Set(estado.conexoes.map(f => f.id));
  if (Array.isArray(estado.agentes)) return ligacoesDosAgentes(estado, fontes);
  const pares = [], pessoas = new Set(estado.pessoas.map(p => p.id));
  for (const p of estado.pessoas) {
    pares.push(['agente:agente', 'pessoa:' + p.id]);
    for (const f of ['telegram']) if (p[f] && fontes.has(f)) pares.push(['pessoa:' + p.id, 'fonte:' + f]);
  }
  for (const c of estado.crons) pares.push([pessoas.has(c.pessoa) ? 'pessoa:' + c.pessoa : 'agente:agente', 'cron:' + c.id]);
  for (const s of estado.skills) pares.push(['agente:agente', 'skill:' + s.id]);
  for (const f of estado.conexoes) pares.push(['agente:agente', 'fonte:' + f.id]);
  return pares;
}

// Com agentes o anel é o deles (o nó continua do tipo pessoa): cada conta liga ao agente que a usa, e a que só a
// Revy usa liga só a ela. Rotina de agente apagado cai na Revy, a mesma regra do timer. Skill segue no centro.
function ligacoesDosAgentes(estado, fontes) {
  const pares = [], ids = new Set(estado.agentes.map(a => a.id)), revy = estado.agentes.find(a => a.revy || a.id === 'revy')?.id;
  const dono = id => ids.has(id) ? 'pessoa:' + id : revy && ids.has(revy) ? 'pessoa:' + revy : 'agente:agente', ligadas = new Set();
  for (const a of estado.agentes) {
    pares.push(['agente:agente', 'pessoa:' + a.id]);
    for (const f of new Set(a.contas ?? [])) if (fontes.has(f)) { pares.push(['pessoa:' + a.id, 'fonte:' + f]); ligadas.add(f); }
  }
  for (const c of estado.crons) pares.push([dono(c.agente), 'cron:' + c.id]);
  for (const s of estado.skills) pares.push(['agente:agente', 'skill:' + s.id]);
  for (const f of estado.conexoes) if (!ligadas.has(f.id)) pares.push([dono(revy), 'fonte:' + f.id]);
  return pares;
}

// Marca ou ícone de uma fonte como caminhos de canvas. A CSP do painel barra imagem em data: e blob:,
// então o SVG de galaxia.mjs é lido elemento a elemento em vez de virar <img>.
const desenhos = new Map();
function desenhoDaFonte(id, modelo, imagem) {
  const marca = marcaFonte(id, modelo, imagem), chave = marca ? 'm:' + String(id === 'modelo' ? modelo : id) + (imagem ?? '') : 'i:' + id;
  if (desenhos.has(chave)) return desenhos.get(chave);
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${marca ? marca.miolo : iconeFonte(id)}</svg>`, 'image/svg+xml');
  const num = (e, a) => Number(e.getAttribute(a) || 0), formas = [];
  for (const e of doc.documentElement.children) {
    let p;
    if (e.tagName === 'path') p = new Path2D(e.getAttribute('d'));
    else if (e.tagName === 'circle') { p = new Path2D(); p.arc(num(e, 'cx'), num(e, 'cy'), num(e, 'r'), 0, Math.PI * 2); }
    else if (e.tagName === 'rect') { p = new Path2D(); p.roundRect(num(e, 'x'), num(e, 'y'), num(e, 'width'), num(e, 'height'), num(e, 'rx')); }
    else if (e.tagName === 'image') { const img = new Image(); img.src = e.getAttribute('href'); formas.push({ img, x: num(e, 'x'), y: num(e, 'y'), w: num(e, 'width'), h: num(e, 'height') }); continue; }
    else continue;
    // ícone do sistema não traz cor: é traço ciano, como nas listas
    const fill = e.getAttribute('fill'), stroke = e.getAttribute('stroke');
    formas.push(marca ? { p, fill: fill && fill !== 'none' ? fill : null, stroke, lw: num(e, 'stroke-width') || 1 } : { p, fill: null, stroke: COR.fonte, lw: 1.6 });
  }
  const [vx, vy, vw, vh] = (marca ? marca.vb : '0 0 24 24').split(' ').map(Number), d = { vx, vy, vw, vh, clara: !!marca?.clara, formas };
  desenhos.set(chave, d); return d;
}

export function criarMapa(cv, { aoSelecionar = () => {} } = {}) {
  const g = cv.getContext('2d'), RM = matchMedia('(prefers-reduced-motion:reduce)').matches;
  let nos = [], elos = [], rotuloAnel = tx('PESSOAS'), pessoas = [], crons = [], skills = [], fontes = [], ordem = [], porChave = new Map();
  let gravarLi = false, tLi = -1e9;   // os data-* da lista acessível se renovam a cada 200 ms, não a cada quadro
  let W = 1, H = 1, base = 1, dens = 1, hex = null, vista = 'orbitas', giro = 0, vGiro = 0, curva = 1, agora = 0, luz = RM ? 1 : 0;
  let mov = !RM, nomes = null, filtro = null, sel = null, hov = null, foc = null, seguir = false, aberto = false, ox = 0, oy = 0, arr = null, primeira = true;
  lerCores(); addEventListener('revy-tema', () => { lerCores(); hex = null; });
  const cam = { x: 0, y: 0, z: RM ? 1 : 2.6 }, alvo = { x: 0, y: 0, z: 1 }, guia = { orbitas: 0, constelacoes: 0, roda: 0, esfera: 0 }, pulsos = [];
  const aprox = (v, al, k, dt) => v + (al - v) * (RM ? 1 : 1 - Math.exp(-k * dt));
  const tela = (x, y) => [W / 2 + ox + (x - cam.x) * cam.z * base, H / 2 + oy + (y - cam.y) * cam.z * base];
  const estreito = () => W < 760;
  const falhou = n => n.item.estado === 'falha recente' || n.item.resultado === 'falha';
  const ausente = n => n.item.estado === 'não configurado';

  // ── vistas: cada uma só diz onde cada nó mora ─────────────────────────────
  const raioRotinas = () => 205;   // com os nomes embaixo dos rostos (como no mockup) o anel de rotinas não precisa sair do lugar
  const angP = i => anguloDoAnel(i, pessoas.length);
  const LUGAR = {
    orbitas(n) {
      if (n.tipo === 'pessoa') return pol(125, angP(n.i));
      if (n.tipo === 'cron') return pol(raioRotinas(), (n.dono ? angP(n.dono.i) : Math.PI / 2) + (n.k - (n.irmaos - 1) / 2) * passoDasRotinas(n.irmaos));
      if (n.tipo === 'skill') { const filas = skills.length > 22 ? 2 : 1, fila = n.i % filas; return pol(295 + fila * 52, (n.i / skills.length) * TAU + fila * .09 - 1.2); }
      return pol(430, (n.i / fontes.length) * TAU - Math.PI / 2 + Math.PI / fontes.length);
    },
    constelacoes(n) {
      if (n.tipo === 'fonte') return pol(Math.max(118, fontes.length * 20), (n.i / fontes.length) * TAU - Math.PI / 2);
      if (n.tipo === 'skill') { const p = pol(clamp(170 / Math.sqrt(skills.length), 30, 62) * Math.sqrt(n.i + .6), n.i * 2.39996); return { x: p.x - 430, y: p.y * 1.15, d: 1 }; }
      const dono = n.tipo === 'pessoa' ? n : n.dono, abre = Math.min(2.2, .55 * pessoas.length), a = dono && pessoas.length > 1 ? -abre / 2 + (dono.i / (pessoas.length - 1)) * abre : 0, c = dono ? pol(410, a) : { x: 0, y: 300 };
      if (n.tipo === 'pessoa') return c;
      const p = pol(60, a + (n.k - (n.irmaos - 1) / 2) * .7);
      return { x: c.x + p.x, y: c.y + p.y, d: 1 };
    },
    roda(n) { return pol(400, n.fatia); },
    esfera(n) {
      const y0 = 1 - (n.o + .5) / ordem.length * 2, r = Math.sqrt(1 - y0 * y0), th = n.o * 2.39996 + giro;
      const x = Math.cos(th) * r, z = Math.sin(th) * r, incl = .42, y = y0 * Math.cos(incl) - z * Math.sin(incl), zz = y0 * Math.sin(incl) + z * Math.cos(incl), p = 1 / (1.9 - zz * .55) * 1.9;
      return { x: x * 370 * p, y: y * 370 * p, d: .55 + (zz + 1) * .45 };
    }
  };
  // Raio na tela. Com rosto o nó é maior, mas limitado a 46% da corda entre vizinhos do anel: com 15 agentes os
  // rostos ficam colados e não se cruzam, em qualquer densidade.
  const raioDe = (n, k) => {
    let r = RAIO[n.tipo] * k * n.d;
    if (n.tipo === 'pessoa' && n.rosto) r = Math.min(r * RAIO_ROSTO, .46 * 2 * 125 * Math.sin(Math.PI / Math.max(2, pessoas.length)) * cam.z * base);
    return r * n.s;
  };
  // caixa (x, y, w, h) toca o círculo c?
  const cruzaCaixa = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const retocaCirculo = (x, y, w, h, c) => Math.hypot(Math.max(x, Math.min(c.x, x + w)) - c.x, Math.max(y, Math.min(c.y, y + h)) - c.y) >= c.r;
  let circulos = [], anelBox = null;   // rostos, rotinas, centro e ícones de fonte e skill na tela, e a caixa do rótulo AGENTES, relidos a cada quadro
  const lugar = n => n.tipo === 'agente' ? { x: 0, y: 0, d: 1 } : LUGAR[vista](n);

  // ── dados: reaproveita os nós entre leituras para o movimento não recomeçar ─
  function largar(escada) { nos.forEach((n, i) => { n.fx = n.x; n.fy = n.y; n.fd = n.d; n.t0 = performance.now() + (escada ? (i / nos.length) * T.ESCADA : 0); }); }
  function atualizar(estado, novos = []) {
    const antes = porChave, novo = new Map();
    const pegar = (tipo, item) => {
      const chave = tipo + ':' + item.id, n = antes.get(chave) || { tipo, chave, a: primeira ? 1 : 0, s: 1, x: 0, y: 0, d: 1, fx: 0, fy: 0, fd: 1, t0: performance.now(), fase: novo.size * 1.7, onda: -1e9 };
      n.item = item; n.id = item.id; n.nome = item.nome || item.id; n.viz = new Set(); novo.set(chave, n);
      if (tipo === 'fonte') n.desenho = desenhoDaFonte(item.id, item.modelo, item.marca);
      if (tipo === 'pessoa' && item.personagem && !n.rosto) { n.rosto = new Image(); n.rosto.src = rostoDe(item.personagem); }
      return n;
    };
    const agente = pegar('agente', { id: 'agente', nome: estado.centro || tx('Agente') });
    rotuloAnel = rotuloDoAnel(estado); pessoas = (estado.agentes ?? estado.pessoas).map(p => pegar('pessoa', p)); fontes = estado.conexoes.map(f => pegar('fonte', f)); skills = estado.skills.map(s => pegar('skill', s)); crons = estado.crons.map(c => pegar('cron', c));
    const mudou = novo.size !== antes.size || [...novo.keys()].some(k => !antes.has(k));
    nos = [...novo.values()]; porChave = novo; ordem = [...pessoas, ...crons, ...skills, ...fontes];
    for (const lista of [pessoas, fontes, skills]) lista.forEach((n, i) => n.i = i);
    // com agentes a rotina gira em volta do seu agente (o apagado cai na Revy); sem eles, em volta da pessoa
    const revy = estado.agentes?.find(a => a.revy || a.id === 'revy')?.id, chaveDono = c => estado.agentes ? 'pessoa:' + (novo.has('pessoa:' + c.item.agente) ? c.item.agente : revy) : 'pessoa:' + c.item.pessoa;
    for (const c of crons) { c.dono = novo.get(chaveDono(c)) || null; const ir = crons.filter(x => x.dono === c.dono); c.irmaos = ir.length; c.k = ir.indexOf(c); }
    let ac = 0, ant = null; for (const n of ordem) { if (ant && ant !== n.tipo) ac += 3; ac += PESO[n.tipo] / 2; n.fatia = ac; ac += PESO[n.tipo] / 2; ant = n.tipo; }
    ordem.forEach((n, i) => { n.o = i; n.fatia = n.fatia / (ac + 3) * TAU - Math.PI / 2; });
    elos = ligacoes(estado).map(([a, b]) => ({ a: novo.get(a), b: novo.get(b) })).filter(e => e.a && e.b);
    for (const e of elos) { e.a.viz.add(e.b); e.b.viz.add(e.a); }
    dens = clamp(Math.sqrt(46 / nos.length), .9, 1.5); if (nomes === null) nomes = nos.length <= 44;
    if (mudou) largar(primeira);
    if (primeira) { primeira = false; for (const n of nos) n.t0 += 150; }
    if (sel) { sel = novo.get(sel.chave) || null; if (!sel) limpar(); }
    if (hov && !novo.has(hov.chave)) hov = null;
    if (foc && !novo.has(foc.chave)) foc = null;
    pulsos.length = 0;
    for (const e of novos) { const n = novo.get('cron:' + e.cronId) || novo.get('pessoa:' + e.pessoa) || novo.get('fonte:' + e.fonte); if (n) n.onda = performance.now(); }
  }

  // ── desenho ───────────────────────────────────────────────────────────────
  function forma(n, x, y, r) {
    g.beginPath();
    if (n.tipo === 'skill') { g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); }
    else if (n.tipo === 'fonte' || n.tipo === 'agente') { for (let i = 0; i < 6; i++) { const a = i * TAU / 6 - Math.PI / 2; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); } g.closePath(); }
    else g.arc(x, y, r, 0, TAU);
  }
  function brilho(wx, wy, raio, cor, forca, a) {
    const [x, y] = tela(wx, wy), r = raio * cam.z * base, gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, cor + forca); gr.addColorStop(1, cor + '00'); g.globalAlpha = a * luz; g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function fundo() {
    if (!hex) { const o = document.createElement('canvas'), s = 26; o.width = s * 3; o.height = Math.round(s * 1.732); const c = o.getContext('2d'); c.strokeStyle = P.cinza + '17'; c.lineWidth = 1;
      for (const [hx, hy] of [[0, 0], [s * 1.5, s * .866], [s * 1.5, -s * .866], [-s * 1.5, s * .866], [s * 3, 0], [0, s * 1.732]]) { c.beginPath(); for (let i = 0; i < 6; i++) { const a = i * TAU / 6; c[i ? 'lineTo' : 'moveTo'](hx + s / 2 + Math.cos(a) * s, hy + Math.sin(a) * s + o.height / 2); } c.closePath(); c.stroke(); }
      hex = g.createPattern(o, 'repeat'); }
    g.fillStyle = P.bg; g.fillRect(0, 0, W, H);
    g.save(); g.translate(ox * .25 - cam.x * cam.z * base * .25, oy * .25 - cam.y * cam.z * base * .25); g.fillStyle = hex; g.fillRect(-2000, -2000, W + 4000, H + 4000); g.restore();
    g.globalCompositeOperation = 'lighter';
    brilho(0, 0, 300, COR.agente, '16', 1);
    for (const n of nos) if (n.tipo === 'pessoa' || n.tipo === 'fonte') brilho(n.x, n.y, n.tipo === 'pessoa' ? 190 : 120, COR[n.tipo], n.tipo === 'pessoa' ? '16' : '10', (.35 + n.a * .65) * (ausente(n) ? .3 : 1) * (n.rosto ? Math.min(1, 5 / pessoas.length) : 1));
    if (skills.length) { let sx = 0, sy = 0; for (const s of skills) { sx += s.x; sy += s.y; } brilho(sx / skills.length, sy / skills.length, 230, COR.skill, '12', guia.constelacoes * (.35 + skills[0].a * .65)); }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
  function guias() {
    const [cx, cy] = tela(0, 0), k = cam.z * base, foco = sel || hov;
    g.lineWidth = 1; g.font = `600 ${Math.max(9, 10 * Math.sqrt(cam.z))}px ui-monospace,Consolas,monospace`; g.textAlign = 'center';
    if (guia.orbitas > .01) for (const [r, rot, cor, tem] of [[125, rotuloAnel, COR.pessoa, pessoas.length], [raioRotinas(), tx('ROTINAS'), COR.cron, crons.length], [skills.length > 22 ? 321 : 295, 'SKILLS', COR.skill, skills.length], [430, tx('FONTES'), COR.fonte, fontes.length]]) {
      // órbita sem nenhum nó fica tracejada e apagada: o lugar existe, só está vazio
      g.globalAlpha = guia.orbitas * (tem ? .16 : .08); g.strokeStyle = P.muted; if (!tem) g.setLineDash([3, 7]); g.beginPath(); g.arc(cx, cy, r * k, 0, TAU); g.stroke(); g.setLineDash([]);
      // AGENTES fica no topo do anel, como no mockup; se um rosto cobre o topo (anel cheio) ele sobe para cima dos rostos, depois desce para dentro do anel (abaixo dos nomes), e some se nem lá cabe
      const texto = rot.split('').join(' '), w = g.measureText(texto).width + 14;
      let ly = cy - r * k;
      if (rot === tx('AGENTES')) {
        const livre = y => circulos.every(c => retocaCirculo(cx - w / 2, y - 8, w, 16, c));
        const y = [cy - r * k, cy - r * k - 40, cy - (r - 76) * k].find(livre);
        anelBox = y === undefined ? null : { x: cx - w / 2, y: y - 8, w, h: 16 }; if (gravarLi) { if (anelBox) cv.dataset.anel = [anelBox.x, anelBox.y, w, 16].map(v => Math.round(v)).join(' '); else cv.removeAttribute('data-anel'); }
        if (y === undefined) continue; ly = y;
      }
      g.globalAlpha = guia.orbitas; g.fillStyle = P.bg; g.fillRect(cx - w / 2, ly - 8, w, 16);
      g.globalAlpha = guia.orbitas * (foco ? .25 : tem ? .85 : .4); g.fillStyle = cor; g.fillText(texto, cx, ly + 4);
    }
    if (guia.roda > .01) { g.globalAlpha = guia.roda * .14; g.strokeStyle = P.muted; g.beginPath(); g.arc(cx, cy, 400 * k, 0, TAU); g.stroke(); }
    if (guia.esfera > .01) { g.strokeStyle = P.muted; for (const [rx, ry, a] of [[440, 150, .12], [400, 400, .07], [150, 430, .06]]) { g.globalAlpha = guia.esfera * a * 1.6; g.beginPath(); g.ellipse(cx, cy, rx * k, ry * k, -.12, 0, TAU); g.stroke(); } }
    g.globalAlpha = 1;
  }
  function caminho(e, p0 = 0, p1 = 1) { // quadrática com controle puxado para o centro quando curva < 1
    const mx = (e.a.x + e.b.x) / 2 * curva, my = (e.a.y + e.b.y) / 2 * curva;
    const pt = t => { const u = 1 - t; return tela(u * u * e.a.x + 2 * u * t * mx + t * t * e.b.x, u * u * e.a.y + 2 * u * t * my + t * t * e.b.y); };
    if (p0 === 0 && p1 === 1) { const [ax, ay] = tela(e.a.x, e.a.y), [bx, by] = tela(e.b.x, e.b.y), [qx, qy] = tela(mx, my); g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo(qx, qy, bx, by); return; }
    const [ax, ay] = pt(p0), [bx, by] = pt(p1); g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); return [bx, by];
  }
  // Nome embaixo do nó; na roda ele escorrega para fora do círculo. A caixa não passa da borda do canvas (no celular as
  // fontes da beirada perdiam metade do nome) e não cobre rosto, rotina, o centro, o AGENTES nem um nome já posto. Fora
  // da roda, se embaixo não cabe, o nome inteiro tenta ir para o lado e depois para cima do nó; sem lugar livre ele só
  // aparece no foco, nunca cortado. O do próprio foco sai sempre. O lugar escolhido fica em n.lugar e é o primeiro a ser
  // testado no quadro seguinte: com a Esfera girando, o nome só muda de lugar quando o dele fica ocupado, sem ir e voltar.
  function nomear({ n, x, y, r, al }, k, foco, postos) {
    const grande = n.tipo !== 'skill' && n.tipo !== 'cron';
    g.font = grande ? `650 ${12 * Math.sqrt(k)}px Manrope,sans-serif` : `500 ${10.5 * Math.sqrt(k)}px ui-monospace,Consolas,monospace`; g.textAlign = 'center';
    const h = Math.hypot(n.x, n.y) || 1, q = n.tipo === 'agente' ? 0 : guia.roda, dx = n.x / h * q, dy = (1 - q) + n.y / h * q, w = g.measureText(n.nome).width;
    const posicao = (lado, acima) => { const tx = clamp(x + lado * w + dx * (r + 10 + w / 2), w / 2 + 4, W - w / 2 - 4), ty = acima ? y - r - 6 : y + dy * (r + 15 * Math.sqrt(k)) + 4 * q; return { acima, tx, ty, b: { x: tx - w / 2 - 4, y: ty - 11, w: w + 8, h: 15 } }; };
    const livre = b => circulos.every(c => c.n === n || retocaCirculo(b.x, b.y, b.w, b.h, c)) && [anelBox, ...postos].every(o => !o || !cruzaCaixa(b, o));
    const lados = q > .01 ? [0] : [0, -.25, .25, -.5, .5], lugares = [...lados.map(l => posicao(l, false)), ...(q > .01 ? [] : lados.map(l => posicao(l, true)))];
    // o lugar de antes primeiro; ocupado, os do mesmo lado (embaixo ou em cima) antes dos do outro
    const antes = lugares[n.lugar], ordem = antes ? [antes, ...lugares.filter(l => l.acima === antes.acima), ...lugares.filter(l => l.acima !== antes.acima)] : lugares;
    const pos = ordem.find(l => livre(l.b)) ?? (n === foco ? lugares[0] : null);
    if (!pos) return;
    n.lugar = lugares.indexOf(pos);
    const b = pos.b; postos.push(b); n.rotStr = [b.x, b.y, b.w, b.h].map(v => Math.round(v * 10) / 10).join(' ');
    g.globalAlpha = al * .72; g.fillStyle = P.bg; g.fillRect(b.x, b.y, b.w, b.h); g.globalAlpha = al; g.fillStyle = grande ? P.text : P.muted; g.fillText(n.nome, pos.tx, pos.ty);
  }
  function quadro(ms) {
    const dt = Math.min(.05, (ms - agora) / 1000 || 0); agora = ms;
    gravarLi = ms - tLi >= 200; if (gravarLi) tLi = ms;
    const foco = sel || hov, vivo = mov && !RM;
    vGiro = aprox(vGiro, vivo && !sel ? T.GIRO : 0, 3, dt); giro += vGiro * dt;
    curva = aprox(curva, CURVA[vista], 4, dt); luz = aprox(luz, 1, 1.4, dt);
    for (const v in guia) guia[v] = aprox(guia[v], v === vista ? 1 : 0, 5, dt);
    ox = aprox(ox, estreito() ? 0 : 44 - (aberto ? 201 : 0), 5, dt); oy = aprox(oy, estreito() ? (aberto ? -H * .2 : -20) : 14, 5, dt);

    for (const n of nos) {
      const al = lugar(n), e = ease(RM ? 1 : clamp((ms - n.t0) / T.MORPH, 0, 1));
      let x = n.fx + (al.x - n.fx) * e, y = n.fy + (al.y - n.fy) * e;
      if (vivo && n.tipo !== 'agente') { x += Math.sin(ms / 1700 + n.fase) * T.DERIVA; y += Math.cos(ms / 2100 + n.fase * 1.7) * T.DERIVA; }
      n.x = x; n.y = y; n.d = n.fd + (al.d - n.fd) * e;
      const aceso = foco ? (n === foco || foco.viz.has(n)) : (!filtro || n.tipo === filtro || n.tipo === 'agente');
      n.a = aprox(n.a, aceso ? 1 : T.APAGADO, T.FADE, dt); n.s = aprox(n.s, n === hov || n === sel ? 1.4 : 1, 12, dt);
    }
    if (sel && seguir) { alvo.x = sel.x; alvo.y = sel.y; }
    cam.x = aprox(cam.x, alvo.x, T.CAM, dt); cam.y = aprox(cam.y, alvo.y, T.CAM, dt); cam.z = aprox(cam.z, alvo.z, T.CAM * .8, dt);

    { const kk = Math.pow(cam.z, .55) * base * dens; circulos = nos.filter(m => m.rosto || m.tipo !== 'pessoa').map(m => { const [cx, cy] = tela(m.x, m.y); return { n: m, x: cx, y: cy, r: m.tipo === 'cron' ? RAIO.cron * kk * m.d * 1.25 : m.tipo === 'agente' ? RAIO.agente * kk * 1.15 : raioDe(m, kk) }; }); }
    fundo(); guias();
    g.lineCap = 'round';
    for (const e of elos) {
      const forte = foco && (e.a === foco || e.b === foco), fraco = ausente(e.a) || ausente(e.b), a = Math.min(e.a.a, e.b.a) * Math.min(e.a.d, e.b.d) * (fraco ? .45 : 1);
      g.globalAlpha = forte ? .75 * a : a * (foco ? .04 : .14); g.strokeStyle = forte ? COR[foco.tipo] : P.muted; g.lineWidth = forte ? 1.4 : .8;
      if (fraco) g.setLineDash([3, 6]); caminho(e); g.stroke(); g.setLineDash([]);
    }
    if (vivo) {   // tracinhos: só correm por ligação configurada
      const vivos = elos.filter(e => !ausente(e.a) && !ausente(e.b)), fonte = foco ? vivos.filter(e => e.a === foco || e.b === foco) : vivos;
      while (pulsos.length < Math.min(T.PULSOS, fonte.length)) pulsos.push({ e: fonte[Math.floor(Math.random() * fonte.length)], p: 0, v: .3 + Math.random() * .45, r: Math.random() > .5 });
      for (let i = pulsos.length - 1; i >= 0; i--) {
        const p = pulsos[i]; p.p += p.v * dt; if (p.p > 1 || (foco && p.e.a !== foco && p.e.b !== foco)) { pulsos.splice(i, 1); continue; }
        const t = p.r ? 1 - p.p : p.p, rabo = p.r ? Math.min(1, t + .07) : Math.max(0, t - .07), a = Math.min(p.e.a.a, p.e.b.a) * Math.sin(p.p * Math.PI);
        g.globalAlpha = a * .8; g.strokeStyle = P.text; g.lineWidth = 1.6; const [hx, hy] = caminho(p.e, rabo, t); g.stroke(); g.beginPath(); g.arc(hx, hy, 1.8, 0, TAU); g.fillStyle = P.text; g.fill();
      }
    } else pulsos.length = 0;

    const k = Math.pow(cam.z, .55) * base * dens, vistos = [];
    for (const n of [...nos].sort((a, b) => a.d - b.d)) {
      const [x, y] = tela(n.x, n.y), r = raioDe(n, k), cor = falhou(n) ? P.erro : COR[n.tipo], al = n.a * clamp(n.d, .35, 1) * (ausente(n) ? .5 : 1);
      const onda = (ms - n.onda) / T.ONDA;   // evento novo entre duas leituras: o nó pulsa uma vez
      if (onda >= 0 && onda < 1) for (const f of RM ? [.5] : [onda, (onda + .5) % 1]) { g.globalAlpha = (1 - f) * .7; g.strokeStyle = cor; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, r + 6 + f * 34, 0, TAU); g.stroke(); }
      // foco de teclado: o botão correspondente mora dentro do <canvas>; o anel gelo é o que se vê
      if (n === foc) { g.globalAlpha = 1; g.strokeStyle = P.foco; g.lineWidth = 2; g.beginPath(); g.arc(x, y, r + 7, 0, TAU); g.stroke(); }
      g.globalAlpha = al;
      if (n.tipo === 'agente') { g.shadowColor = cor; g.shadowBlur = 26 + (vivo ? Math.sin(ms / 900) * 8 : 0); forma(n, x, y, r); g.fillStyle = P.surface; g.fill(); g.strokeStyle = cor; g.lineWidth = 2.2; g.stroke(); g.shadowBlur = 0; }
      else if (n.tipo === 'cron') { forma(n, x, y, r); g.strokeStyle = cor; g.lineWidth = 1.4; g.stroke(); g.beginPath(); g.arc(x, y, r * .42, 0, TAU); g.fillStyle = cor; g.fill(); }
      else if (n.tipo === 'fonte') {
        // hexágono com a marca dentro; marca preta pede fundo claro, não configurada perde saturação
        const m = n.desenho, lado = r * (m.clara ? .95 : 1.08), e = lado / Math.max(m.vw, m.vh);
        forma(n, x, y, r); g.fillStyle = m.clara ? '#FAFAFA' : P.surface; g.fill(); g.strokeStyle = cor; g.lineWidth = 1.5; if (ausente(n)) g.setLineDash([4, 4]); g.stroke(); g.setLineDash([]);
        g.save(); if (ausente(n)) g.filter = 'saturate(.35)'; g.translate(x - m.vw * e / 2, y - m.vh * e / 2); g.scale(e, e); g.translate(-m.vx, -m.vy); g.lineCap = g.lineJoin = 'round';
        for (const f of m.formas) { if (f.img) { if (f.img.complete && f.img.naturalWidth) { g.globalCompositeOperation = m.clara ? 'multiply' : 'source-over'; g.drawImage(f.img, f.x, f.y, f.w, f.h); g.globalCompositeOperation = 'source-over'; } continue; } if (f.fill) { g.fillStyle = f.fill; g.fill(f.p); } if (f.stroke) { g.strokeStyle = f.stroke; g.lineWidth = f.lw; g.stroke(f.p); } }
        g.restore();
      }
      else { if (n === foco) { g.shadowColor = cor; g.shadowBlur = 18; } forma(n, x, y, r); g.fillStyle = cor; g.fill(); g.shadowBlur = 0; }
      if (n.tipo === 'pessoa' && n.rosto?.complete && n.rosto.naturalWidth) {
        g.save(); forma(n, x, y, r * .94); g.clip(); g.fillStyle = P.surface; g.fill();
        if (document.documentElement.dataset.theme !== 'light') { const h = g.createRadialGradient(x, y, 0, x, y, r); h.addColorStop(0, P.text + '29'); h.addColorStop(1, P.text + '00'); g.fillStyle = h; g.fillRect(x - r, y - r, r * 2, r * 2); }   // halo do tema escuro, como no cartão
        g.drawImage(n.rosto, x - r * 1.05, y - r * 1.05, r * 2.1, r * 2.1); g.restore();
      }
      else if (n.tipo === 'pessoa') { g.fillStyle = P.bg; g.font = `750 ${r * 1.05}px Manrope,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n.nome[0], x, y + r * .06); g.textBaseline = 'alphabetic'; }
      const apertado = n.tipo === 'pessoa' && n.rosto && pessoas.length > 1 && 2 * 125 * Math.sin(Math.PI / pessoas.length) * cam.z * base - 8 < 44;   // cordas curtas: o nome não cabe no anel
      // rotina só mostra o nome no foco dela ou com o agente dela selecionado (o zoom afasta as rotinas): em volta de um
      // rosto elas ficam a poucos pixels umas das outras, e no hover ou no foco do agente os nomes longos caíam uns sobre
      // os outros e sobre os rostos. A rotina com falha mantém o nome, para o ponto vermelho dizer qual é
      const viz = foco && foco.viz.has(n) && (n.tipo !== 'cron' || sel === foco);
      const rotulo = n === foco || viz || n.tipo === 'agente' || (!foco && !apertado && (n.tipo !== 'cron' || falhou(n)) && (nomes || n.tipo === 'pessoa' || n.tipo === 'fonte'));
      vistos.push({ n, x, y, r, al, rotulo: rotulo && n.a > .5 });
    }
    // nomes por cima dos nós, nesta ordem: o do foco, os rostos, o do centro (o dono logado, que já está no canto) e o
    // resto, e no mesmo grupo o da frente antes do de trás; quem chega antes fica com o lugar
    const postos = [], vez = v => v.n === foco ? 0 : v.n.tipo === 'pessoa' ? 1 : v.n.tipo === 'agente' ? 2 : 3;
    for (const v of vistos) v.n.rotStr = null;
    for (const v of vistos.filter(v => v.rotulo).sort((a, b) => vez(a) - vez(b) || b.n.d - a.n.d)) nomear(v, k, foco, postos);
    if (gravarLi) for (const { n, x, y, r } of vistos) if (n.tipo === 'agente') { if (n.rotStr) cv.dataset.centro = n.rotStr; else cv.removeAttribute('data-centro'); }   // o centro não está na lista
    else {   // caixa do rosto, da rotina e do ícone de fonte e skill, e a do nome de qualquer nó, na lista acessível
      if (!n.li?.isConnected) n.li = cv.querySelector(`li[data-id="${CSS.escape(n.chave)}"]`);
      if (n.li) {
        if (n.rosto || n.tipo !== 'pessoa') n.li.dataset.caixa = [x, y, r].map(v => Math.round(v * 10) / 10).join(' ');
        if (n.rotStr) n.li.dataset.rotulo = n.rotStr; else n.li.removeAttribute('data-rotulo');
      }
    }
    g.globalAlpha = 1;
    requestAnimationFrame(quadro);
  }

  // ── seleção e câmera ──────────────────────────────────────────────────────
  function limpar() { sel = null; seguir = false; Object.assign(alvo, { x: 0, y: 0, z: 1 }); }
  function escolher(n, avisar) {
    if (n && n.tipo === 'agente') n = null;
    if (n) { sel = n; seguir = true; alvo.z = T.ZOOM_VOO; } else limpar();
    if (avisar) aoSelecionar(n ? n.item : null, n ? n.tipo : null);
  }
  function medir() { const DPR = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * DPR; cv.height = H * DPR; g.setTransform(DPR, 0, 0, DPR, 0, 0); base = Math.min(estreito() ? W : W - 120, H - (estreito() ? 200 : 110)) / 960; hex = null; }
  function sob(mx, my) { let m = null, md = 22; for (const n of nos) { if (n.a < .3) continue; const [x, y] = tela(n.x, n.y), d = Math.hypot(x - mx, y - my) - RAIO[n.tipo] * (n.rosto ? RAIO_ROSTO : 1) * base * dens * .6; if (d < md) { md = d; m = n; } } return m; }
  cv.addEventListener('pointerdown', e => { arr = { x: e.clientX, y: e.clientY, cx: alvo.x, cy: alvo.y, andou: false }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => {
    if (arr) { const dx = e.clientX - arr.x, dy = e.clientY - arr.y; if (Math.hypot(dx, dy) > 4) { arr.andou = true; seguir = false; cv.classList.add('pan'); alvo.x = arr.cx - dx / (cam.z * base); alvo.y = arr.cy - dy / (cam.z * base); cam.x = alvo.x; cam.y = alvo.y; } return; }
    hov = sob(e.clientX, e.clientY); cv.classList.toggle('alvo', !!hov);
  });
  cv.addEventListener('pointerup', e => { cv.classList.remove('pan'); if (arr && !arr.andou) escolher(sob(e.clientX, e.clientY), true); arr = null; });
  cv.addEventListener('pointerleave', () => { hov = null; });
  cv.addEventListener('wheel', e => { e.preventDefault(); seguir = false; const mx = e.clientX - W / 2 - ox, my = e.clientY - H / 2 - oy, z = clamp(alvo.z * Math.exp(-e.deltaY * .0014), .55, 5), wx = cam.x + mx / (cam.z * base), wy = cam.y + my / (cam.z * base); alvo.x = wx - mx / (z * base); alvo.y = wy - my / (z * base); alvo.z = z; }, { passive: false });
  addEventListener('resize', medir); medir();
  requestAnimationFrame(ms => { agora = ms; requestAnimationFrame(quadro); });

  return {
    atualizar,
    trocar(v) { if (v === vista || !LUGAR[v]) return; vista = v; largar(true); if (!sel) Object.assign(alvo, { x: 0, y: 0, z: 1 }); },
    selecionar(tipo, id) { escolher(tipo ? porChave.get(tipo + ':' + id) : null, false); },
    passar(tipo, id) { hov = tipo ? porChave.get(tipo + ':' + id) || null : null; },
    focar(tipo, id) { foc = tipo ? porChave.get(tipo + ':' + id) || null : null; hov = foc; },
    destacar(tipo) { filtro = tipo || null; },
    abrirPainel(v) { aberto = !!v; },
    buscar(q) { q = sem(q.trim()); return q.length < 2 ? null : nos.find(n => n.tipo !== 'agente' && sem(n.nome).includes(q)) || null; },
    get nomes() { return !!nomes; }, set nomes(v) { nomes = !!v; },
    get movimento() { return mov; }, set movimento(v) { mov = !!v; },
    get reduzido() { return RM; }
  };
}
