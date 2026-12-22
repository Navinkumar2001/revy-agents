// A janela do Trace (cálculo em trace.mjs): topo com busca, faixa de números, a tabela de passos com a linha do tempo e
// a legenda. Um <dialog> modal: Esc fecha, o foco fica dentro e volta ao botão que abriu. Ctrl+F com a janela aberta vai
// para a busca. Clicar num passo abre embaixo dele o comando inteiro e, se falhou, a saída do erro. Até 760px vira folha
// inferior e só a linha do tempo rola de lado. Estilo em trace.css.
import { tx, txHtml, txDado } from './idioma.mjs';
import { escapar } from './personagens.mjs';
import { filtrar, tempoCurto } from './trace.mjs';

const SVG = (d, classe = '') => `<svg class="${classe}" viewBox="0 0 16 16" aria-hidden="true" focusable="false">${d}</svg>`;
const ICONES = {
  modelo: SVG('<path d="M8 2.2 9.3 6.7 13.8 8 9.3 9.3 8 13.8 6.7 9.3 2.2 8 6.7 6.7Z"/>'),
  ferramenta: SVG('<path d="M10.2 2.6a3 3 0 0 0-3.6 3.9L2.7 10.4a1.3 1.3 0 0 0 1.9 1.9l3.9-3.9a3 3 0 0 0 3.9-3.6L10.5 6.7 9.3 6.7 9.3 5.5Z"/>'),
  espera: SVG('<path d="M4.5 2.5h7M4.5 13.5h7M5.5 2.5c0 3 5 3 5 5.5s-5 2.5-5 5.5M10.5 2.5c0 1.6-1.4 2.4-2.5 3.2"/>'),
  falhou: SVG('<path d="m4.5 4.5 7 7m0-7-7 7"/>'),
  agente: SVG('<circle cx="8" cy="5.6" r="2.6"/><path d="M3 13.6c.6-2.6 2.6-3.9 5-3.9s4.4 1.3 5 3.9"/>'),
  busca: SVG('<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/>'),
  fechar: SVG('<path d="m4 4 8 8m0-8-8 8"/>'),
  seta: SVG('<path d="m4.5 6.2 3.5 3.5 3.5-3.5"/>', 'tr-seta'),
};
// A CSP do painel barra o atributo style: as posições vão em data-l/-w/-r (em %) e o posicionar() as aplica pelo CSSOM.
const pct = (f) => (f * 100).toFixed(3);
function posicionar(raiz) {
  for (const n of raiz.querySelectorAll('[data-l],[data-w],[data-r]')) {
    if (n.dataset.l !== undefined) n.style.left = `${n.dataset.l}%`;
    if (n.dataset.w !== undefined) n.style.width = `${n.dataset.w}%`;
    if (n.dataset.r !== undefined) n.style.right = `${n.dataset.r}%`;
  }
}
const NOME_DO_TIPO = { modelo: tx('Modelo'), ferramenta: tx('Ferramenta'), espera: tx('Espera') };

function numerosHtml(t) {
  return `<dl class="tr-numeros">${t.numeros.map((n) => `<div class="tr-num${n.alerta ? ' alerta' : ''}"${n.dica ? ` title="${escapar(n.dica)}"` : ''}><dt>${n.curto ? `<span class="tr-longo">${escapar(n.rotulo)}</span><span class="tr-curto" aria-hidden="true">${escapar(n.curto)}</span>` : escapar(n.rotulo)}</dt><dd>${escapar(n.valor)}</dd></div>`).join('')}</dl>`;
}
function reguaHtml(t) {
  return t.marcas.map((m) => `<span class="tr-marca" data-l="${pct(m.ms / t.total)}"><span>${escapar(m.texto)}</span></span>`).join('');
}
const grade = (t) => `<span class="tr-grade" aria-hidden="true">${t.marcas.slice(1).map((m) => `<i data-l="${pct(m.ms / t.total)}"></i>`).join('')}</span>`;
// O número fica sempre à direita da barra: a faixa guarda uma margem no fim (trace.css) para ele e o "Mais lento".
function barraHtml(l) {
  const classe = `tr-barra ${l.ok ? l.tipo : 'falhou'}`;
  const etiqueta = l.lento ? txHtml('<span class="tr-lento">Mais lento</span>') : '';
  return `<span class="${classe}" data-l="${l.esq}" data-w="${l.larg}"></span>`
    + `<span class="tr-tempo${l.ok ? '' : ' falhou'}" data-l="${(l.esq + l.larg).toFixed(3)}">${escapar(l.tempo)}${etiqueta}</span>`;
}
// Cada passo: ícone, rótulo e, embaixo, o detalhe (o comando, o arquivo, o endereço, a busca; na chamada ao modelo, os
// tokens) em mono, cortado com reticências. Passo com detalhe ou que falhou é um botão: abre embaixo o bloco com o detalhe
// inteiro e a saída (detalheEl). Até 760px o detalhe só aparece aberto (a coluna do nome tem 148px).
function linhaHtml(l, t) {
  const tipo = l.ok ? l.tipo : 'falhou';
  const quando = tx`começou em ${tempoCurto(l.ini) || '0s'}, levou ${l.tempo}`;
  const leitor = `${NOME_DO_TIPO[l.tipo]}: ${txDado(l.rotulo)}${l.detalhe ? ` (${l.detalhe})` : ''}, ${t.medido ? quando : tx`levou ${l.tempo}`}${l.ok ? '' : tx(', falhou')}${l.lento ? tx(', o mais lento') : ''}`;
  const abre = Boolean(l.detalhe || l.saida || !l.ok);
  const visivel = `<span class="tr-textos"${abre ? ' aria-hidden="true"' : ''}><span class="tr-rotulo">${escapar(txDado(l.rotulo))}</span>${l.detalhe ? `<span class="tr-detalhe">${escapar(l.detalhe)}</span>` : ''}</span>`;
  const dentro = `<span class="tr-icone ${tipo}">${ICONES[tipo]}</span>${visivel}<span class="tr-leitor">${escapar(leitor)}</span>`;
  const titulo = escapar(l.detalhe ? `${txDado(l.rotulo)}\n${l.detalhe}` : txDado(l.rotulo));
  const nome = abre
    ? `<button type="button" class="tr-nome tr-passo" aria-expanded="false" aria-controls="tr-det-${l.id}" title="${titulo}">${ICONES.seta}${dentro}</button>`
    : `<span class="tr-nome" title="${titulo}">${dentro}</span>`;
  return `<li class="tr-linha ${tipo}${l.detalhe ? ' com-detalhe' : ''}${abre ? ' abre' : ''}" data-id="${l.id}">${nome}`
    + `<span class="tr-faixa" aria-hidden="true">${grade(t)}${barraHtml(l)}</span></li>`;
}
// O que o detalhe é, pelo rótulo do passo (as frases de ops/claude-code/fluxo.mjs e do agente).
function nomeDoDetalhe(l) {
  if (l.tipo === 'modelo') return tx('Tokens');
  if (/comando/i.test(l.rotulo)) return tx('Comando');
  if (/arquivo|anota/i.test(l.rotulo)) return tx('Arquivo');
  if (/página|link|endereço/i.test(l.rotulo)) return tx('Endereço');
  if (/pesquis|procur|busca/i.test(l.rotulo)) return tx('Busca');
  return tx('Detalhe');
}
// O bloco aberto embaixo do passo. A saída é texto da ferramenta: entra só por textContent, nunca como HTML.
function detalheEl(l) {
  const caixa = document.createElement('div');
  caixa.className = 'tr-det';
  caixa.id = `tr-det-${l.id}`;
  const bloco = (titulo, texto, falhou = false) => {
    const h = document.createElement('p'); h.className = `tr-det-titulo${falhou ? ' falhou' : ''}`; h.textContent = titulo;
    const pre = document.createElement('pre'); pre.className = 'tr-det-texto'; pre.textContent = texto; pre.tabIndex = 0;
    caixa.append(h, pre);
  };
  if (l.detalhe) bloco(nomeDoDetalhe(l), l.detalhe);
  if (l.saida) bloco(l.ok ? tx('Saída') : tx('Saída do erro'), l.saida, !l.ok);
  else if (!l.ok) { const p = document.createElement('p'); p.className = 'tr-det-nota'; p.textContent = tx('A saída deste passo não foi guardada.'); caixa.append(p); }
  return caixa;
}
// A linha do agente: o turno inteiro, com as barras dos filhos encaixadas e "36s · US$ 0,25" no fim.
function maeHtml(t, agente) {
  const custo = t.numeros.find((n) => n.chave === 'custo');
  const fim = [tempoCurto(t.duracao), custo?.valor].filter(Boolean).join(' · ');
  // Os filhos ficam dentro da barra do turno: a posição deles é relativa a ela.
  const turno = Math.max(0.001, Math.min(100, (t.duracao / t.total) * 100));
  const filhos = t.linhas.map((l) => `<i class="${l.ok ? l.tipo : 'falhou'}" data-l="${(l.esq / turno * 100).toFixed(3)}" data-w="${(l.larg / turno * 100).toFixed(3)}"></i>`).join('');
  return txHtml`<div class="tr-mae"><button type="button" class="tr-nome tr-abre" aria-expanded="true" aria-controls="tr-filhos">${ICONES.seta}<span class="tr-icone agente">${ICONES.agente}</span><span class="tr-rotulo">${escapar(agente)}</span><span class="tr-leitor">, turno inteiro: ${escapar(fim)}</span></button>`
    + `<span class="tr-faixa" aria-hidden="true">${grade(t)}<span class="tr-turno" data-w="${turno.toFixed(3)}">${filhos}</span><span class="tr-tempo" data-l="${turno.toFixed(3)}">${escapar(fim)}</span></span></div>`;
}
function legendaHtml(t) {
  const item = (tipo, nome) => `<span class="tr-leg"><i class="${tipo}"></i>${nome}</span>`;
  const nota = !t.medido ? tx('Os inícios não foram medidos nesta resposta: os passos aparecem em sequência, na ordem em que rodaram.')
    : !t.comModelo ? tx('O tempo do modelo não foi medido nesta resposta: os espaços entre as ferramentas ficam vazios.') : '';
  return `<footer class="tr-pe"><span class="tr-legenda">${item('modelo', tx('Modelo'))}${item('ferramenta', tx('Ferramenta'))}${item('espera', tx('Espera'))}${item('falhou', tx('Falhou'))}</span>${nota ? `<span class="tr-nota">${nota}</span>` : ''}</footer>`;
}

export function traceHtml(t, { agente = tx('Agente'), titulo = tx('Trace') } = {}) {
  return `<div class="tr-caixa"><header class="tr-topo"><h2 id="tr-titulo">${escapar(titulo)}</h2>`
    + txHtml`<label class="tr-busca">${ICONES.busca}<input type="search" placeholder="Buscar nos passos" aria-label="Buscar nos passos" autocomplete="off" spellcheck="false"><kbd>Ctrl F</kbd></label>`
    + txHtml`<button type="button" class="tr-fechar" aria-label="Fechar o Trace">${ICONES.fechar}</button></header>`
    + numerosHtml(t)
    + txHtml`<div class="tr-rola"><div class="tr-tabela"><div class="tr-cab"><span class="tr-nome">Passo</span><span class="tr-faixa tr-regua" aria-hidden="true">${reguaHtml(t)}</span></div>`
    + maeHtml(t, agente)
    + txHtml`<ol class="tr-filhos" id="tr-filhos" aria-label="Passos do turno">${t.linhas.map((l) => linhaHtml(l, t)).join('')}</ol>`
    + txHtml(`<p class="tr-vazio" hidden>Nenhum passo com esse nome.</p></div></div>`)
    + legendaHtml(t) + '</div>';
}

// Abre a janela. `volta`: o botão que abriu (recebe o foco quando fecha). `titulo`: "Trace", "Trace · ao vivo", "Trace · Fazer".
// A janela devolvida tem `atualizar(t)`: o turno ao vivo troca os números e as linhas sem fechar nem perder a busca.
export function abrirTrace(t, { agente, volta, titulo } = {}) {
  const d = document.createElement('dialog');
  d.className = 'tr';
  d.setAttribute('aria-labelledby', 'tr-titulo');
  d.innerHTML = traceHtml(t, { agente, titulo });
  posicionar(d);
  document.body.append(d);
  const busca = d.querySelector('.tr-busca input'), filhos = d.querySelector('.tr-filhos'), vazio = d.querySelector('.tr-vazio'), abre = d.querySelector('.tr-abre');
  // Passos abertos (por id): o turno ao vivo refaz as linhas a cada segundo e eles continuam abertos.
  const abertos = new Set();
  const alternar = (li, abrir) => {
    const b = li.querySelector('.tr-passo'), l = t.linhas.find((x) => x.id === li.dataset.id);
    if (!b || !l) return;
    b.setAttribute('aria-expanded', String(abrir));
    li.classList.toggle('aberta', abrir);
    let det = li.querySelector('.tr-det');
    if (abrir && !det) { det = detalheEl(l); li.append(det); }
    if (det) det.hidden = !abrir;
    if (abrir) abertos.add(l.id); else abertos.delete(l.id);
  };
  // Clique em qualquer ponto da linha (nome ou linha do tempo) abre; no bloco aberto não, para dar para selecionar o texto.
  // Enter e Espaço vêm do próprio botão do nome.
  filhos.addEventListener('click', (e) => {
    const li = e.target.closest('.tr-linha.abre');
    if (!li || e.target.closest('.tr-det')) return;
    alternar(li, li.querySelector('.tr-passo').getAttribute('aria-expanded') !== 'true');
  });
  const fechar = () => d.close();
  d.querySelector('.tr-fechar').addEventListener('click', fechar);
  // Clique no fundo (fora da caixa) fecha.
  d.addEventListener('click', (e) => { if (e.target === d) fechar(); });
  d.addEventListener('close', () => { d.remove(); volta?.focus?.({ preventScroll: true }); });
  d.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); busca.focus(); busca.select(); }
    // Esc fecha sempre, também com a busca preenchida (no campo de busca o Chrome só limparia o texto).
    else if (e.key === 'Escape') { e.preventDefault(); fechar(); }
  });
  abre.addEventListener('click', () => {
    const aberto = abre.getAttribute('aria-expanded') !== 'true';
    abre.setAttribute('aria-expanded', String(aberto)); filhos.hidden = !aberto;
  });
  busca.addEventListener('input', () => {
    const ids = new Set(filtrar(t.linhas, busca.value).map((l) => l.id));
    for (const li of filhos.children) li.hidden = !ids.has(li.dataset.id);
    vazio.hidden = ids.size > 0;
    const a = d.querySelector('.tr-abre'); // a linha do agente é refeita no atualizar()
    if (busca.value && a.getAttribute('aria-expanded') !== 'true') a.click();
  });
  d.atualizar = (novo) => {
    if (!novo || !d.open) return;
    t = novo;
    d.querySelector('.tr-numeros').outerHTML = numerosHtml(t);
    d.querySelector('.tr-cab .tr-regua').innerHTML = reguaHtml(t);
    const mae = d.querySelector('.tr-mae'), expandido = mae.querySelector('.tr-abre').getAttribute('aria-expanded');
    mae.outerHTML = maeHtml(t, agente ?? tx('Agente'));
    const nova = d.querySelector('.tr-mae .tr-abre'); nova.setAttribute('aria-expanded', expandido);
    nova.addEventListener('click', () => { const ab = nova.getAttribute('aria-expanded') !== 'true'; nova.setAttribute('aria-expanded', String(ab)); filhos.hidden = !ab; });
    filhos.innerHTML = t.linhas.map((l) => linhaHtml(l, t)).join('');
    for (const id of [...abertos]) { const li = filhos.querySelector(`.tr-linha[data-id="${id}"]`); if (li) alternar(li, true); else abertos.delete(id); }
    posicionar(d);
    if (busca.value) busca.dispatchEvent(new Event('input'));
  };
  d.showModal();
  // Foco no fechar, não na busca: no celular o teclado não sobe sozinho.
  d.querySelector('.tr-fechar').focus({ preventScroll: true });
  return d;
}
