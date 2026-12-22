// Passos: o trilho de etapas no topo da conversa de qualquer agente que trabalha por passos. Não sabe de card nem de agente:
// quem usa dá os passos, a situação e o rótulo dela. Tudo que chega entra escapado. Estilo em passos-trilho.css.
// Entrada: { passos: [{ id, nome, estado: 'feita'|'agora'|'falta', ms?, link?: { chave, texto } }], situacao: 'trabalhando'|'voce'|'travou'|'pronto'|null,
//   rotulo, aberto, onde?: string | { frase, dica }, linkAberto?, id? }. Passo de outro estado (pulado) fica fora.
// A peça deixa quatro encaixes para o que é de quem usa: `lado` (nível, links), `extra` (abaixo da linha), `lista` (dentro da lista, depois dos passos) e `pe` (rodapé da lista).
import { tx, txHtml } from './idioma.mjs';
import { escapar } from './personagens.mjs';

export const SITUACOES = Object.freeze(['trabalhando', 'voce', 'travou', 'pronto']);
const ESTADOS = ['feita', 'agora', 'falta'];
const ICONE_OK = '<svg class="ps-ok" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M2.5 6.4 5 8.8 9.6 3.6"/></svg>';
export const ICONE_SETA = '<svg class="ps-seta" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="m2.5 4.5 3.5 3.5 3.5-3.5"/></svg>';

export function tempoEmPalavras(ms) {
  const min = Math.round(ms / 60_000);
  if (min < 1) return tx('menos de 1 min');
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}
const bola = (estado) => `<span class="ps-bola" aria-hidden="true">${estado === 'feita' ? ICONE_OK : ''}</span>`;
const validos = (passos) => (Array.isArray(passos) ? passos : []).filter((p) => p && typeof p.nome === 'string' && p.nome.trim() && ESTADOS.includes(p.estado));
const situacaoDe = (s) => (SITUACOES.includes(s) ? s : '');
const comTempo = (p) => Number.isFinite(p.ms) && p.ms >= 0;
const idDe = (e) => (typeof e?.id === 'string' && e.id ? e.id : 'passos');
const ondeDe = (onde) => (typeof onde === 'string' && onde.trim() ? { frase: tx`Em ${onde}`, dica: '' } : typeof onde?.frase === 'string' && onde.frase ? { frase: onde.frase, dica: typeof onde.dica === 'string' ? onde.dica : '' } : null);

// O que fica dentro do botão: os passos, um traço igual entre cada dois, e a situação em texto embaixo do nome do passo atual
// (ou como último item, "Pronto", quando não há passo atual): a cor nunca vai sozinha.
export function trilhoHtml(passos, { situacao, rotulo } = {}) {
  const lista = validos(passos), comTexto = rotulo && situacao !== 'trabalhando';
  const itens = lista.map((p) => {
    const nome = `<span class="ps-txt">${escapar(p.nome)}</span>`;
    const dentro = p.estado === 'agora' && comTexto ? `<span class="ps-bloco">${nome}<span class="ps-sit">${escapar(rotulo)}</span></span>` : nome;
    return { estado: p.estado, html: `<span class="ps-passo ${p.estado}"${p.estado === 'agora' ? ' aria-current="step"' : ''}>${bola(p.estado)}${dentro}</span>` };
  });
  if (rotulo && !lista.some((p) => p.estado === 'agora')) itens.push({ estado: 'feita', html: `<span class="ps-passo ps-fim"><span class="ps-txt">${escapar(rotulo)}</span></span>` });
  return `<span class="ps-trilho">${itens.map((x, i) => (i ? `<span class="ps-traco ${itens[i - 1].estado}" aria-hidden="true"></span>` : '') + x.html).join('')}</span>`;
}
// A lista vertical de baixo: tempo por passo (só com `ms`), o link de cada passo e a situação ao lado do passo atual.
export function itensHtml(passos, { rotulo, linkAberto = null } = {}) {
  const lista = validos(passos), item = (p) => {
    const link = p.link && typeof p.link.chave === 'string' && typeof p.link.texto === 'string' && p.link.texto
      ? `<button type="button" class="ps-link" data-link="${escapar(p.link.chave)}" aria-expanded="${linkAberto === p.link.chave}">${escapar(p.link.texto)}</button>` : '';
    const sit = p.estado === 'agora' && rotulo ? `<span class="ps-sit">${escapar(rotulo)}</span>` : '';
    return `<li class="ps-item ${p.estado}"${p.estado === 'agora' ? ' aria-current="step"' : ''}>${bola(p.estado)}<span class="ps-nome">${escapar(p.nome)}</span>${link}${sit}${comTempo(p) ? `<span class="ps-tempo">${tempoEmPalavras(p.ms)}</span>` : ''}</li>`;
  };
  return txHtml`<ol class="ps-itens" aria-label="Passos">${lista.map(item).join('')}</ol>`;
}
const ondeHtml = (onde) => { const o = ondeDe(onde); return o ? `<span class="ps-onde"${o.dica ? ` title="${escapar(o.dica)}"` : ''}>${escapar(o.frase)}</span>` : ''; };
function nomeDoBotao(passos, rotulo) {
  const lista = validos(passos), i = lista.findIndex((p) => p.estado === 'agora');
  const parte = i >= 0 ? tx`Passos, ${i + 1} de ${lista.length}: ${lista[i].nome}` : tx('Passos');
  return rotulo ? `${parte}${i >= 0 ? '.' : ':'} ${rotulo}` : parte;
}
function partes(e) {
  const situacao = situacaoDe(e.situacao), rotulo = typeof e.rotulo === 'string' ? e.rotulo : '', id = idDe(e);
  return {
    id, situacao, aberto: e.aberto === true,
    classe: `ps ps-${situacao || 'neutra'}`,
    nome: nomeDoBotao(e.passos, rotulo),
    trilho: trilhoHtml(e.passos, { situacao, rotulo }),
    itens: itensHtml(e.passos, { rotulo, linkAberto: e.linkAberto }),
    onde: ondeHtml(e.onde),
  };
}
export function passosHtml(e) {
  if (!validos(e?.passos).length) return '';
  const p = partes(e), i = escapar(p.id);
  return `<div class="${p.classe}" data-situacao="${p.situacao}"><div class="ps-linha"><button type="button" class="ps-abre" aria-expanded="${p.aberto}" aria-controls="${i}-lista" aria-label="${escapar(p.nome)}">${p.trilho}</button>`
    + `<span class="ps-lado" data-encaixe="lado"></span></div><div class="ps-extra" data-encaixe="extra"></div>`
    + `<div class="ps-lista${p.aberto ? ' on' : ''}" id="${i}-lista"><div class="ps-lista-dentro"><div class="ps-lista-itens">${p.itens}</div><div class="ps-lista-extra" data-encaixe="lista"></div><div class="ps-pe"><span class="ps-pe-onde">${p.onde}</span><span class="ps-pe-acao" data-encaixe="pe"></span></div></div></div></div>`;
}

// Põe a peça na `raiz` e a mantém: a repintura só troca o que mudou, então a lista e o nível continuam como estão, o foco
// fica no mesmo botão, a respiração do ponto não recomeça e a altura da faixa fechada não muda. `ganchos`: aoAlternar(aberto),
// aoLink(chave, botao). Retorna o nó de cada encaixe: { lado, extra, lista, pe }, ou null sem passos.
const estados = new WeakMap();
export function montarPassos(raiz, e, ganchos = {}) {
  if (!validos(e?.passos).length) { raiz.replaceChildren(); estados.delete(raiz); return null; }
  const p = partes(e);
  let s = estados.get(raiz);
  if (!s || !raiz.querySelector(':scope > .ps')) {
    raiz.innerHTML = passosHtml(e);
    s = { ganchos, trilho: p.trilho, itens: p.itens, onde: p.onde };
    estados.set(raiz, s);
    raiz.addEventListener('click', (ev) => {
      const l = ev.target.closest('.ps-link'), a = ev.target.closest('.ps-abre');
      if (l && raiz.contains(l)) estados.get(raiz).ganchos.aoLink?.(l.dataset.link, l);
      else if (a && raiz.contains(a)) estados.get(raiz).ganchos.aoAlternar?.(a.getAttribute('aria-expanded') !== 'true');
    });
    // O clique de mouse no trilho não leva o foco para ele: com o botão focado, qualquer tecla depois (o atalho do print, um
    // Shift) acendia o anel de teclado em volta da fileira toda. Pelo teclado o foco chega com Tab, e Enter abre como antes.
    raiz.addEventListener('mousedown', (ev) => { if (ev.button === 0 && ev.target.closest('.ps-abre') && raiz.contains(ev.target)) ev.preventDefault(); });
    raiz.addEventListener('keydown', (ev) => {
      const ps = raiz.querySelector('.ps-lista.on');
      if (ev.key !== 'Escape' || !ps || !ps.contains(ev.target) && !ev.target.closest?.('.ps-abre')) return;
      ev.preventDefault(); estados.get(raiz).ganchos.aoAlternar?.(false); raiz.querySelector('.ps-abre').focus({ preventScroll: true });
    });
  } else s.ganchos = ganchos;
  const ps = raiz.querySelector(':scope > .ps'), abre = ps.querySelector('.ps-abre'), lista = ps.querySelector('.ps-lista');
  if (ps.className !== p.classe) ps.className = p.classe;
  ps.dataset.situacao = p.situacao;
  abre.setAttribute('aria-expanded', String(p.aberto)); abre.setAttribute('aria-label', p.nome);
  lista.classList.toggle('on', p.aberto);
  if (s.trilho !== p.trilho) { abre.innerHTML = p.trilho; s.trilho = p.trilho; }
  if (s.itens !== p.itens) {
    const dentro = lista.querySelector('.ps-lista-itens'), foco = dentro.contains(document.activeElement) ? document.activeElement.dataset?.link : null;
    dentro.innerHTML = p.itens; s.itens = p.itens;
    if (foco) [...dentro.querySelectorAll('.ps-link')].find((b) => b.dataset.link === foco)?.focus({ preventScroll: true });
  }
  if (s.onde !== p.onde) { lista.querySelector('.ps-pe-onde').innerHTML = p.onde; s.onde = p.onde; }
  const encaixe = (n) => ps.querySelector(`[data-encaixe="${n}"]`);
  return { lado: encaixe('lado'), extra: encaixe('extra'), lista: encaixe('lista'), pe: encaixe('pe') };
}
