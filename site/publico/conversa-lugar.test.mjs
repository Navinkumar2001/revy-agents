import test from 'node:test';
import assert from 'node:assert/strict';
import { reconciliar, maiorCrescente, chavesDasFalas, textoVisto } from './conversa-lugar.mjs';

// Um DOM de mentira, só com o que reconciliar usa, contando quem saiu (mover também tira e põe de novo).
function pai() {
  const p = { filhos: [], saiu: [] };
  const ligar = (n) => {
    Object.defineProperty(n, 'parentNode', { get: () => (p.filhos.includes(n) ? p : null), configurable: true });
    Object.defineProperty(n, 'nextSibling', { get: () => { const i = p.filhos.indexOf(n); return i >= 0 ? p.filhos[i + 1] ?? null : null; }, configurable: true });
    n.remove = () => { const i = p.filhos.indexOf(n); if (i >= 0) { p.filhos.splice(i, 1); p.saiu.push(n.nome); } };
    return n;
  };
  p.no = (nome, lugar) => ligar({ nome, ...(lugar !== undefined && { _lugar: lugar }) });
  p.insertBefore = (n, ref) => { if (p.filhos.includes(n)) n.remove(); const i = ref ? p.filhos.indexOf(ref) : p.filhos.length; p.filhos.splice(i < 0 ? p.filhos.length : i, 0, n); };
  p.append = (...ns) => { for (const n of ns) p.insertBefore(n, null); };
  Object.defineProperty(p, 'children', { get: () => [...p.filhos] });
  p.nomes = () => p.filhos.map((n) => n.nome);
  return p;
}
const opcoes = (p, extra = {}) => ({ chave: (x) => x, criar: (x) => p.no(x), ...extra });

test('a mesma lista: nada sai, nada entra, os mesmos objetos', () => {
  const p = pai(); const a = p.no('a', 'a'), b = p.no('b', 'b'); p.append(a, b);
  const mudou = [];
  const els = reconciliar(p, ['a', 'b'], opcoes(p, { atualizar: (el) => mudou.push(el.nome) }));
  assert.deepEqual(p.saiu, []); assert.equal(els[0], a); assert.equal(els[1], b); assert.deepEqual(mudou, ['a', 'b']);
});

test('nova no fim entra antes do `fim`; nova no meio entra no lugar; a que sumiu sai', () => {
  const p = pai(); const a = p.no('a', 'a'), b = p.no('b', 'b'), c = p.no('c', 'c'), vivo = p.no('vivo'); p.append(a, b, c, vivo);
  reconciliar(p, ['a', 'x', 'c', 'y'], opcoes(p, { atuais: [a, b, c], fim: vivo }));
  assert.deepEqual(p.nomes(), ['a', 'x', 'c', 'y', 'vivo']);
  assert.deepEqual(p.saiu, ['b']);
});

test('o `fim` que vem antes do último que fica não puxa a nova para cima dele', () => {
  // A fala que espera a leitura fica depois do bloco ao vivo; a nova que vem depois dela entra depois dela.
  const p = pai(); const a = p.no('a', 'a'), vivo = p.no('vivo'), x = p.no('x', 'x'); p.append(a, vivo, x);
  reconciliar(p, ['a', 'x', 'z'], opcoes(p, { atuais: [a, x], fim: vivo }));
  assert.deepEqual(p.nomes(), ['a', 'vivo', 'x', 'z']);
  assert.deepEqual(p.saiu, []);
});

test('fora de ordem: só o que está fora sai do lugar; quem não é da lista fica onde está', () => {
  const p = pai(); const a = p.no('a', 'a'), r = p.no('relatorio'), b = p.no('b', 'b'), c = p.no('c', 'c'), d = p.no('d', 'd'); p.append(a, r, b, c, d);
  reconciliar(p, ['b', 'c', 'd', 'a'], opcoes(p, { atuais: [a, b, c, d] }));
  assert.deepEqual(p.nomes(), ['relatorio', 'b', 'c', 'd', 'a']);
  assert.deepEqual(p.saiu, ['a'], 'só o "a" mexeu');
});

test('maiorCrescente acha os que ficam', () => {
  assert.deepEqual([...maiorCrescente([3, 0, 1, 2])].sort(), [1, 2, 3]);
  assert.deepEqual([...maiorCrescente([])], []);
});

test('chaves: o texto visto, sem espaço ou ênfase a mais, e a vez de cada repetida', () => {
  assert.equal(textoVisto('  **Fechei** o caixa.\n'), 'Fechei o caixa.');
  assert.deepEqual(chavesDasFalas([{ role: 'user', texto: 'ok' }, { role: 'assistant', texto: 'Feito.' }, { role: 'user', texto: 'ok ' }]), ['user:ok#0', 'assistant:Feito.#0', 'user:ok#1']);
});
