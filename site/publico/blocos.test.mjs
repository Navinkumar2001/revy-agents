import test from 'node:test';
import assert from 'node:assert/strict';
import { lerBlocos } from './blocos.mjs';

const BLOCO = (j) => '```opcoes\n' + (typeof j === 'string' ? j : JSON.stringify(j)) + '\n```';

test('opções: o bloco sai do texto e vira pergunta, opções e varias', () => {
  const r = lerBlocos(`Oi, Guto!\n\n${BLOCO({ pergunta: 'Que horas?', opcoes: ['7h', '8h', '9h'] })}`);
  assert.equal(r.texto, 'Oi, Guto!');
  assert.deepEqual(r.opcoes, [{ pergunta: 'Que horas?', opcoes: ['7h', '8h', '9h'], varias: false }]);
  assert.equal(lerBlocos(BLOCO({ pergunta: 'Quais?', opcoes: ['a', 'b'], varias: true })).opcoes[0].varias, true);
});
test('opções malformadas ficam como texto', () => {
  for (const ruim of ['{nao e json', JSON.stringify({ pergunta: 'x', opcoes: ['só uma'] }), JSON.stringify({ opcoes: ['a', 'b'] }), JSON.stringify({ pergunta: 'x', opcoes: ['a', 7] }), JSON.stringify({ pergunta: 'x', opcoes: Array.from({ length: 9 }, (_, i) => `o${i}`) }), JSON.stringify({ pergunta: 'x', opcoes: ['a', 'b'.repeat(200)] }), JSON.stringify({ pergunta: 'x', opcoes: ['a, b', 'c'], varias: true })]) {
    const t = `Antes\n${BLOCO(ruim)}`;
    const r = lerBlocos(t);
    assert.deepEqual(r.opcoes, []); assert.equal(r.texto, t);
  }
});
test('sem bloco, o texto passa igual', () => {
  assert.deepEqual(lerBlocos('1. a\n2. b'), { texto: '1. a\n2. b', opcoes: [], rotinas: [] });
  assert.deepEqual(lerBlocos(undefined), { texto: '', opcoes: [], rotinas: [] });
});
test('rotina: nome, horário e pedido', () => {
  const r = lerBlocos('Proponho isto.\n```rotina\n' + JSON.stringify({ nome: 'Notícias', horario: '0 8 * * 1-5', pedido: 'Resumir as notícias de IA' }) + '\n```');
  assert.equal(r.texto, 'Proponho isto.');
  assert.deepEqual(r.rotinas, [{ nome: 'Notícias', horario: '0 8 * * 1-5', pedido: 'Resumir as notícias de IA' }]);
  assert.deepEqual(lerBlocos('```rotina\n{"horario":"0 8 * * *"}\n```').rotinas, []);
});
test('vários blocos válidos: todos ficam, na ordem', () => {
  const r = lerBlocos(`${BLOCO({ pergunta: 'A?', opcoes: ['1', '2'] })}\nmeio\n${BLOCO({ pergunta: 'B?', opcoes: ['3', '4'] })}`);
  assert.deepEqual(r.opcoes.map((o) => o.pergunta), ['A?', 'B?']); assert.equal(r.texto, 'meio');
});
