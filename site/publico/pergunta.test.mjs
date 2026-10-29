import test from 'node:test';
import assert from 'node:assert/strict';
import { lerPergunta, opcaoEscolhida } from './pergunta.mjs';

test('lerPergunta: texto, pergunta e opções no fim', () => {
  const p = lerPergunta('Achei o timesheet.\n\nO que costuma dar errado?\n1. Lançamento no projeto errado\n2. **Semana sem hora lançada**\n');
  assert.deepEqual(p, { antes: 'Achei o timesheet.', pergunta: 'O que costuma dar errado?', opcoes: ['Lançamento no projeto errado', 'Semana sem hora lançada'], depois: '' });
});

test('lerPergunta: frase entre a pergunta e a lista, e uma linha de fecho depois (resposta real de 28 out)', () => {
  const p = lerPergunta('Entrevista aberta.\n\nComeço pelo começo: **o que você faz toda semana?** Me conta a tarefa.\n\nSe ajudar a escolher, pensa em qual dessas é a mais chata de repetir:\n\n1. A que mais toma tempo\n2. A que só você sabe fazer\n3. A que mais dá retrabalho\n\nResponde com o nome da tarefa.');
  assert.equal(p.antes, 'Entrevista aberta.');
  assert.equal(p.pergunta, 'Começo pelo começo: o que você faz toda semana? Me conta a tarefa. Se ajudar a escolher, pensa em qual dessas é a mais chata de repetir:');
  assert.deepEqual(p.opcoes, ['A que mais toma tempo', 'A que só você sabe fazer', 'A que mais dá retrabalho']);
  assert.equal(p.depois, 'Responde com o nome da tarefa.');
  assert.equal(lerPergunta('Se te pedirem *"confere"*, o que sai?\n1. a\n2. b').pergunta, 'Se te pedirem "confere", o que sai?');
});

test('lerPergunta: sem pergunta, uma opção só, mais de 4, lista no meio ou fora de ordem dá null', () => {
  assert.equal(lerPergunta('Passos:\n1. a\n2. b'), null);
  assert.equal(lerPergunta('Certo?\n1. a'), null);
  assert.equal(lerPergunta('Certo?\n1. a\n2. b\n3. c\n4. d\n5. e'), null);
  assert.equal(lerPergunta('Certo?\n1. a\n2. b\n\nFeito.\n\nMais uma coisa.'), null);
  assert.equal(lerPergunta('Certo.\n\nOs passos:\n1. a\n2. b'), null);
  assert.equal(lerPergunta('Certo?\n2. a\n1. b'), null);
  assert.equal(lerPergunta(''), null);
});

test('opcaoEscolhida: número, número com texto, texto igual; resposta livre dá -1', () => {
  const o = ['Projeto errado', 'Semana vazia'];
  assert.equal(opcaoEscolhida(o, '2. Semana vazia'), 1);
  assert.equal(opcaoEscolhida(o, '1'), 0);
  assert.equal(opcaoEscolhida(o, 'semana vazia'), 1);
  assert.equal(opcaoEscolhida(o, '3'), -1);
  assert.equal(opcaoEscolhida(o, 'Outra coisa: falta aprovar'), -1);
});
