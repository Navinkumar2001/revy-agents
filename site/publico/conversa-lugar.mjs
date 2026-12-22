// Acrescentar ou atualizar no lugar (card 21, 21 dez 2026). A conversa de todo agente e a ponta do card não apagam e refazem o
// que já está na tela: cada peça tem uma chave, a que continua é o mesmo elemento, a que mudou é atualizada nele, a que sumiu sai
// e a nova entra na posição dela. Elemento fora de ordem é movido, e só ele (os que já estão na ordem certa ficam parados).
// Sem `document`: o que mexe no DOM vem por parâmetro, para o teste rodar no node.

// A subsequência crescente mais longa de `v` (índices): os elementos que já estão na ordem certa e não precisam mexer.
export function maiorCrescente(v) {
  const fim = [], antes = new Array(v.length);
  for (let i = 0; i < v.length; i++) {
    let lo = 0, hi = fim.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (v[fim[m]] < v[i]) lo = m + 1; else hi = m; }
    antes[i] = lo > 0 ? fim[lo - 1] : -1;
    fim[lo] = i;
  }
  const fica = new Set();
  for (let i = fim.at(-1) ?? -1; i >= 0; i = antes[i]) fica.add(i);
  return fica;
}

// Põe `pecas` (na ordem certa) dentro de `pai`, mexendo só no que mudou.
// `atuais`: os elementos de agora que esta lista cuida, na ordem da tela (cada um com `_lugar`, a chave); os outros filhos de
// `pai` ficam onde estão. `fim`: antes de quem entra o que vem depois de tudo (o bloco ao vivo, a ponta); sem ele, no fim do pai.
// `chave(peca)`: string estável; `criar(peca)`: o elemento da chave nova; `atualizar(el, peca)`: a chave continua, muda no lugar.
// Devolve os elementos na ordem das peças.
export function reconciliar(pai, pecas, { chave, criar, atualizar = () => {}, atuais = [...pai.children], fim = null }) {
  const livres = new Map();
  atuais.forEach((el, i) => { if (el._lugar !== undefined && !livres.has(el._lugar)) livres.set(el._lugar, { el, i }); });
  const lista = pecas.map((p) => {
    const k = chave(p), ja = livres.get(k);
    if (ja) { livres.delete(k); atualizar(ja.el, p); return { el: ja.el, i: ja.i }; }
    const el = criar(p); el._lugar = k;
    return { el, i: -1 };
  });
  for (const { el } of livres.values()) el.remove();
  // Os que já estavam e seguem na ordem certa entre si não se mexem.
  const velhos = lista.map((x, k) => [x.i, k]).filter(([i]) => i >= 0);
  const fica = new Set([...maiorCrescente(velhos.map(([i]) => i))].map((j) => velhos[j][1]));
  // O que vem depois do último que fica vai logo depois dele (ou antes do `fim`, se o `fim` vem depois dele).
  const ultimo = [...fica].reduce((a, b) => Math.max(a, b), -1), pivo = ultimo >= 0 ? lista[ultimo].el : null;
  const depois = !pivo ? fim : fim && fim.parentNode === pai && seguem(pivo, fim) ? fim : pivo.nextSibling;
  let ref = depois;
  for (let k = lista.length - 1; k >= 0; k--) {
    const { el } = lista[k];
    if (fica.has(k)) { ref = el; continue; }
    if (el.parentNode !== pai || el.nextSibling !== ref) {
      if (lista[k].i >= 0) el.classList?.add('sem-entrada'); // já estava na tela: muda de lugar sem a animação de quem chega
      pai.insertBefore(el, ref);
    }
    ref = el;
  }
  return lista.map((x) => x.el);
}
// `b` vem depois de `a` entre os filhos do mesmo pai.
function seguem(a, b) {
  for (let n = a.nextSibling; n; n = n.nextSibling) if (n === b) return true;
  return false;
}

// O texto que a pessoa vê numa fala, para comparar a ao vivo com a gravada: sem espaço a mais, sem marca do painel, sem `*`/`_`
// de ênfase que o desenho já tira. Diferença que ninguém vê não faz a conversa "mudar".
export const textoVisto = (t) => String(t ?? '').replace(/[*_`]+/g, '').replace(/\s+/g, ' ').trim();
// A chave de cada fala, na ordem: o papel e o texto visto, com a vez em que ele se repete (duas falas iguais são duas chaves).
export function chavesDasFalas(falas, base = (m) => `${m.role}:${textoVisto(m.texto)}`) {
  const vezes = new Map();
  return falas.map((m) => { const b = base(m), n = vezes.get(b) ?? 0; vezes.set(b, n + 1); return `${b}#${n}`; });
}
