import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paraDesenhar, textoAoVivo } from './texto-ao-vivo.mjs';
import { manchete } from './chat-forma.mjs';

test('texto ao vivo: o que a resposta final tira (bloco de opções, linha Commit) não aparece enquanto chega', () => {
  assert.equal(textoAoVivo('Feito.\n\nCommit: Fix the button'), 'Feito.');
  assert.equal(textoAoVivo('Feito.\nCom'), 'Feito.', 'a linha que ainda pode virar Commit fica de fora');
  assert.equal(textoAoVivo('Com'), 'Com', 'a primeira linha nunca sai');
  assert.equal(textoAoVivo('Qual?\n\n```opcoes\n{"pergunta": "Qual?", "opc'), 'Qual?', 'o bloco que ainda está chegando some');
  assert.equal(textoAoVivo('Antes\n\n```rotina\n{"horario": "0 8 * * *", "pedido": "x"}\n```\n\nDepois'), 'Antes\n\nDepois');
  assert.equal(textoAoVivo('código:\n```js\nx()\n```'), 'código:\n```js\nx()\n```', 'código comum fica');
});

test('texto ao vivo: manchete e balão curto pela mesma regra da resposta final', () => {
  assert.deepEqual(paraDesenhar('Oi! Tudo certo.'), { texto: 'Oi! Tudo certo.', curta: true });
  const longo = 'Li os três arquivos. ' + 'O README explica a instalação e o deploy. '.repeat(4);
  assert.deepEqual(paraDesenhar(longo), { texto: manchete(textoAoVivo(longo)), curta: false });
  assert.ok(paraDesenhar(longo).texto.startsWith('**Li os três arquivos.**'));
  assert.deepEqual(paraDesenhar(''), { texto: '', curta: true });
});
