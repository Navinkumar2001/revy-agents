import test from 'node:test';
import assert from 'node:assert/strict';
import { lerBlocos, LIMITES } from './blocos.mjs';

const BLOCO = (j) => '```opcoes\n' + (typeof j === 'string' ? j : JSON.stringify(j)) + '\n```';

test('opções: o bloco sai do texto e vira pergunta, opções e varias', () => {
  const r = lerBlocos(`Oi, Guto!\n\n${BLOCO({ pergunta: 'Que horas?', opcoes: ['7h', '8h', '9h'] })}`);
  assert.equal(r.texto, 'Oi, Guto!');
  assert.deepEqual(r.opcoes, [{ pergunta: 'Que horas?', opcoes: ['7h', '8h', '9h'], varias: false }]);
  assert.equal(lerBlocos(BLOCO({ pergunta: 'Quais?', opcoes: ['a', 'b'], varias: true })).opcoes[0].varias, true);
});
const uma = (j) => { const r = lerBlocos(BLOCO(j)); assert.equal(r.opcoes.length, 1, JSON.stringify(j)); return { ...r.opcoes[0], texto: r.texto }; };
test('várias escolhas com vírgula na opção viram cartão (24 dez 2026: chegou como JSON cru na conversa)', () => {
  const j = { pergunta: 'Quais textos estão aprovados?', varias: true, opcoes: ['Todos os 7', '1, 2 e 3', '4 e 5', '6 e 7', 'Quero mudar algum, vou dizer qual'] };
  assert.deepEqual(lerBlocos(BLOCO(j)), { texto: '', opcoes: [{ pergunta: j.pergunta, opcoes: j.opcoes, varias: true }], rotinas: [] });
});
test('bloco com defeito pequeno ainda vira pergunta: opção e pergunta longas, repetidas, uma só, sem pergunta, com quebra de linha', () => {
  const longa = 'b'.repeat(150);
  assert.deepEqual(uma({ pergunta: 'x', opcoes: ['a', longa] }).opcoes, ['a', longa], 'longa, mas cabe: inteira');
  const cortada = uma({ pergunta: 'p '.repeat(1000), opcoes: ['a', 'c'.repeat(5000)] });
  assert.equal(cortada.opcoes[1].length, LIMITES.opcao); assert.match(cortada.opcoes[1], /c…$/);
  assert.ok(cortada.pergunta.length <= LIMITES.pergunta && cortada.pergunta.endsWith('…'));
  assert.deepEqual(uma({ pergunta: 'x', opcoes: ['Sim', 'sim ', 'Não', 'Sim'] }).opcoes, ['Sim', 'Não']);
  assert.deepEqual(uma({ pergunta: 'x', opcoes: ['só uma'], varias: true }), { pergunta: 'x', opcoes: ['só uma'], varias: false, texto: '' }, 'uma só: um botão que já responde');
  assert.deepEqual(uma({ opcoes: ['a', 'b'] }), { pergunta: '', opcoes: ['a', 'b'], varias: false, texto: '' }, 'sem pergunta: a tela põe o título');
  assert.deepEqual(uma({ pergunta: 'x' }).opcoes, [], 'sem opções: resta o campo de escrever');
  assert.deepEqual(uma({ pergunta: 'uma\nlinha?', opcoes: ['a\nb', 7, null, { label: 'Com rótulo', description: 'd' }] }), { pergunta: 'uma linha?', opcoes: ['a b', '7', 'Com rótulo'], varias: false, texto: '' });
});
test('muitas opções: até 12 viram botões; acima disso a lista fica no texto e o cartão pede a resposta escrita', () => {
  const n = (k) => Array.from({ length: k }, (_, i) => `opção ${i + 1}`);
  assert.equal(uma({ pergunta: 'x', opcoes: n(9) }).opcoes.length, 9);
  assert.equal(uma({ pergunta: 'x', opcoes: n(12) }).opcoes.length, 12);
  const r = uma({ pergunta: 'Qual?', opcoes: n(15), varias: true });
  assert.deepEqual([r.pergunta, r.opcoes, r.varias], ['Qual?', [], false]);
  assert.match(r.texto, /^1\. opção 1\n/); assert.match(r.texto, /\n15\. opção 15$/);
  const enorme = uma({ pergunta: 'Qual?', opcoes: n(5000) });
  assert.equal(enorme.texto.split('\n').length, LIMITES.lista + 1); assert.match(enorme.texto, /\n…$/);
});
test('JSON inválido, ou sem pergunta nem opção, fica como veio', () => {
  for (const ruim of ['{nao e json', '[]', '7', 'null', '{}', JSON.stringify({ pergunta: 7, opcoes: [null] }).replace('7', '""')]) {
    const t = `Antes\n${BLOCO(ruim)}`, r = lerBlocos(t);
    assert.deepEqual(r.opcoes, [], ruim); assert.equal(r.texto, t);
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
