import test from 'node:test';
import assert from 'node:assert/strict';
import { chegaram, decidir } from './sons.mjs';

const T = 1_000_000;
// Aplica os eventos na ordem, como o `tocar` faz, e devolve quais soaram.
function soaram(...eventos) {
  let memoria = {};
  return eventos.map(([depois, evento]) => { const d = decidir(memoria, evento, T + depois); memoria = d.memoria; return d.tocar; });
}
const resposta = (conversa, chave) => ({ tipo: 'resposta', conversa, chaves: [chave] });
const aviso = (chave, conversa) => ({ tipo: 'aviso', conversa, chaves: [chave] });

test('enviar toca sempre, mesmo em sequência', () => {
  assert.deepEqual(soaram([0, { tipo: 'enviar' }], [100, { tipo: 'enviar' }]), [true, true]);
});
test('o mesmo fato não toca de novo (outra aba, outra leitura)', () => {
  assert.deepEqual(soaram([0, resposta('a', 'r:a:1')], [3000, resposta('a', 'r:a:1')]), [true, false]);
  assert.deepEqual(soaram([0, aviso('aprov-9')], [3_600_000, aviso('aprov-9')]), [true, false]);
});
test('respostas seguidas da fila tocam cada uma', () => {
  assert.deepEqual(soaram([0, resposta('a', 'r:a:1')], [5000, { tipo: 'enviar', conversa: 'a' }], [9000, resposta('a', 'r:a:2')]), [true, true, true]);
  assert.deepEqual(soaram([0, resposta('a', 'r:a:1')], [5000, resposta('a', 'r:a:2')]), [true, true]);
});
test('o mesmo fato como resposta e como aviso toca um som só, nas duas ordens', () => {
  assert.deepEqual(soaram([0, resposta('a', 'r:a:1')], [20_000, aviso('card-a:pergunta', 'a')]), [true, false]);
  assert.deepEqual(soaram([0, aviso('aprov-1', 'a')], [20_000, resposta('a', 'r:a:1')]), [true, false]);
});
test('depois de ele enviar, a resposta toca mesmo que um aviso tenha soado antes', () => {
  assert.deepEqual(soaram([0, aviso('aprov-1', 'a')], [5000, { tipo: 'enviar', conversa: 'a' }], [9000, resposta('a', 'r:a:1')]), [true, true, true]);
});
test('várias de uma vez, um som', () => {
  assert.deepEqual(soaram([0, aviso('aviso-1')], [200, aviso('aprov-2')], [400, resposta('b', 'r:b:1')], [9000, aviso('aviso-3')]), [true, false, false, true]);
});
test('a primeira leitura não traz nada novo; a seguinte traz só o que não havia', () => {
  assert.deepEqual(chegaram(undefined, ['a', 'b']), []);
  assert.deepEqual(chegaram(new Set(['a']), ['a', 'b']), ['b']);
});
