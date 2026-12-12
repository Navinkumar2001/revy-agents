import test from 'node:test';
import assert from 'node:assert/strict';
import { lerBlocos } from './blocos.mjs';

const BLOCO = (j) => '```opcoes\n' + (typeof j === 'string' ? j : JSON.stringify(j)) + '\n```';

test('opções: o bloco sai do texto e vira pergunta, opções e varias', () => {
  const r = lerBlocos(`Oi, Guto!\n\n${BLOCO({ pergunta: 'Que horas?', opcoes: ['7h', '8h', '9h'] })}`);
  assert.equal(r.texto, 'Oi, Guto!');
  assert.deepEqual(r.opcoes, { pergunta: 'Que horas?', opcoes: ['7h', '8h', '9h'], varias: false });
  assert.equal(lerBlocos(BLOCO({ pergunta: 'Quais?', opcoes: ['a', 'b'], varias: true })).opcoes.varias, true);
});
test('opções malformadas ficam como texto', () => {
  for (const ruim of ['{nao e json', JSON.stringify({ pergunta: 'x', opcoes: ['só uma'] }), JSON.stringify({ opcoes: ['a', 'b'] }), JSON.stringify({ pergunta: 'x', opcoes: ['a', 7] }), JSON.stringify({ pergunta: 'x', opcoes: Array.from({ length: 9 }, (_, i) => `o${i}`) }), JSON.stringify({ pergunta: 'x', opcoes: ['a', 'b'.repeat(200)] })]) {
    const t = `Antes\n${BLOCO(ruim)}`;
    const r = lerBlocos(t);
    assert.equal(r.opcoes, null); assert.equal(r.texto, t);
  }
});
test('sem bloco, o texto passa igual', () => {
  assert.deepEqual(lerBlocos('1. a\n2. b'), { texto: '1. a\n2. b', opcoes: null, rotina: null });
  assert.deepEqual(lerBlocos(undefined), { texto: '', opcoes: null, rotina: null });
});
test('rotina: nome, horário e pedido', () => {
  const r = lerBlocos('Proponho isto.\n```rotina\n' + JSON.stringify({ nome: 'Notícias', horario: '0 8 * * 1-5', pedido: 'Resumir as notícias de IA' }) + '\n```');
  assert.equal(r.texto, 'Proponho isto.');
  assert.deepEqual(r.rotina, { nome: 'Notícias', horario: '0 8 * * 1-5', pedido: 'Resumir as notícias de IA' });
  assert.equal(lerBlocos('```rotina\n{"horario":"0 8 * * *"}\n```').rotina, null);
});
