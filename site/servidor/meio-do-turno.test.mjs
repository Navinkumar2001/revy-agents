import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTINUE_O_TRABALHO, NADA_A_FAZER, OUVIU_NO_MEIO_GATEWAY, paraContinuar, soNadaAFazer } from './meio-do-turno.mjs';

test('paraContinuar: só as lidas depois da última ferramenta, uma vez cada', () => {
  // Produção, 21 dez 2026: a ferramenta pulada, a lida, a resposta só em texto e o fim.
  const itens = [{ tipo: 'passo', id: 'p1' }, { tipo: 'lida', id: 'a' }, { tipo: 'texto', texto: 'Nada ainda.' }];
  assert.deepEqual(paraContinuar(itens), ['a']);
  assert.deepEqual(paraContinuar(itens, new Set(['a'])), [], 'a continuação dessa já rodou');
  assert.deepEqual(paraContinuar([{ tipo: 'lida', id: 'a' }, { tipo: 'texto', texto: 'Li 0.' }, { tipo: 'passo', id: 'p2' }]), [], 'seguiu sozinho: chamou ferramenta depois de ler');
  assert.deepEqual(paraContinuar([{ tipo: 'passo' }]), []);
  assert.deepEqual(paraContinuar(null), []);
  assert.deepEqual(paraContinuar([{ tipo: 'lida', id: 'a' }, { tipo: 'passo' }, { tipo: 'lida', id: 'b' }, { tipo: 'lida', id: 'c' }]), ['b', 'c']);
});

test('soNadaAFazer: o marcador com pontuação ou negrito; qualquer outra resposta não', () => {
  for (const x of [NADA_A_FAZER, '(nada a fazer).', ' **(Nada a fazer)** ', '`(nada a fazer)`', '(nada a fazer)!']) assert.equal(soNadaAFazer(x), true, x);
  for (const x of ['', null, 'nada', 'Li os sete. (nada a fazer)', '(nada a fazer) — já li tudo']) assert.equal(soNadaAFazer(x), false, String(x));
});

test('os recados: a continuação diz o marcador; o do gateway pede resposta e ferramenta na mesma saída', () => {
  assert.ok(CONTINUE_O_TRABALHO.startsWith('[Painel: você respondeu ao dono. Agora siga o trabalho que ele tinha pedido antes'));
  assert.ok(CONTINUE_O_TRABALHO.includes(`responda só: ${NADA_A_FAZER}.]`));
  assert.match(OUVIU_NO_MEIO_GATEWAY, /Na mesma saída, logo depois desse texto, já chame a próxima ferramenta/);
});
