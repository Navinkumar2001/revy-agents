import test from 'node:test';
import assert from 'node:assert/strict';
import { citarPergunta, escolhidasDe, estadoDasPerguntas, juntarEscolhas, lerCitada, lerPergunta, opcaoEscolhida } from './pergunta.mjs';

test('lerPergunta: texto, pergunta e opções no fim', () => {
  const p = lerPergunta('Achei o repo.\n\nO que costuma dar errado?\n1. Lançamento no projeto errado\n2. **Semana sem hora lançada**\n');
  assert.deepEqual(p, { antes: 'Achei o repo.', pergunta: 'O que costuma dar errado?', opcoes: ['Lançamento no projeto errado', 'Semana sem hora lançada'], depois: '' });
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

test('opcaoEscolhida: só a mensagem inteira vale; o texto da opção vence o número', () => {
  const o = ['Projeto errado', 'Semana vazia'];
  for (const r of ['2 coisas que quero mudar', '1. faça isso\n2. faça aquilo', '2. Semana cheia', '10']) assert.equal(opcaoEscolhida(o, r), -1, r);
  assert.equal(opcaoEscolhida(o, '2)'), 1);
  assert.equal(opcaoEscolhida(['3 vezes', '1 vez'], '1 vez'), 1);
  assert.equal(opcaoEscolhida(Array.from({ length: 12 }, (_, i) => `item ${String.fromCharCode(97 + i)}`), '11'), 10);
});

test('várias escolhas: uma por linha quando alguma opção tem vírgula; a forma antiga com vírgula segue valendo', () => {
  const textos = { opcoes: ['Todos os 7', '1, 2 e 3', '4 e 5'], varias: true }, fontes = { opcoes: ['Blogs', 'Papers', 'Redes'], varias: true };
  assert.equal(juntarEscolhas(textos.opcoes, ['1, 2 e 3', '4 e 5']), '1, 2 e 3\n4 e 5');
  assert.deepEqual(escolhidasDe(textos, '1, 2 e 3\n4 e 5'), [1, 2]);
  assert.deepEqual(escolhidasDe(textos, '1, 2 e 3'), [1]);
  assert.equal(juntarEscolhas(fontes.opcoes, ['Blogs', 'Redes']), 'Blogs, Redes');
  assert.deepEqual(escolhidasDe(fontes, 'blogs, redes'), [0, 2]);
  assert.deepEqual(escolhidasDe(fontes, 'Blogs, e mais um que não está aí'), []);
  assert.deepEqual(escolhidasDe({ opcoes: ['a', 'b'], varias: false }, '2'), [1]);
});

test('a resposta que leva a pergunta: vai citada e volta em duas partes; o texto comum não é citação', () => {
  const t = citarPergunta('O que mudar no post?', 'Reescrever');
  assert.equal(t, '> O que mudar no post?\n\nReescrever');
  assert.deepEqual(lerCitada(t), { pergunta: 'O que mudar no post?', resposta: 'Reescrever' });
  assert.deepEqual(lerCitada(citarPergunta('Quais?', 'a\nb')), { pergunta: 'Quais?', resposta: 'a\nb' });
  for (const x of ['Reescrever', '> só a citação', '> a\n> b\n\nc', `> ${'x'.repeat(301)}\n\nc`, '', undefined]) assert.equal(lerCitada(x), null, String(x));
  // Pergunta enorme: a citação é cortada e ainda acha a pergunta dela.
  const longa = `${'muito '.repeat(100)}longa?`, citada = citarPergunta(longa, 'sim');
  assert.ok(citada.length < 320);
  assert.equal(estadoDasPerguntas([{ role: 'assistant', texto: 'x', perguntas: [{ pergunta: longa, opcoes: ['Sim', 'Não'] }] }, { role: 'user', texto: citada }])[0].respondida, true);
});

// ---- o estado de cada pergunta, só pelas mensagens da conversa ----
const POST = { pergunta: 'O que mudar no post?', opcoes: ['Reescrever', 'Só o título', 'Cortar pela metade', 'Nada'] }, TROCO = { pergunta: 'No comentário 5, troco para "a gente"?', opcoes: ['Sim', 'Não'] };
const ele = (texto, ...perguntas) => ({ role: 'assistant', texto, perguntas }), eu = (texto, mais) => ({ role: 'user', texto, ...mais });
const resumo = (falas, o) => estadoDasPerguntas(falas, o).map((e) => (e.respondida ? `respondida:${e.escolhidas.join('+') || e.resposta}` : e.repetida ? 'repetida' : e.antiga ? 'antiga' : 'aberta'));

test('estado: a mensagem sem relação não fecha nada; a citada fecha só a pergunta dela, em qualquer ordem', () => {
  const falas = [ele('Escolha.', POST, TROCO), eu('tem como postar aqui?'), ele('Tem.')];
  assert.deepEqual(resumo(falas), ['aberta', 'aberta']);
  assert.deepEqual(resumo([...falas, eu(citarPergunta(TROCO.pergunta, 'Não'))]), ['aberta', 'respondida:1']);
  assert.deepEqual(resumo([...falas, eu(citarPergunta(TROCO.pergunta, 'Não')), eu(citarPergunta(POST.pergunta, 'um texto meu'))]), ['respondida:um texto meu', 'respondida:1']);
});

test('estado: sem citação, só a única pergunta aberta da última fala; número solto não decide entre duas', () => {
  assert.deepEqual(resumo([ele('x', TROCO), eu('sim')]), ['respondida:0']);
  assert.deepEqual(resumo([ele('x', TROCO), eu('2')]), ['respondida:1']);
  assert.deepEqual(resumo([ele('x', TROCO), eu('tem como?'), eu('sim')]), ['respondida:0'], 'nada do agente no meio: a última fala dele ainda é a da pergunta');
  assert.deepEqual(resumo([ele('x', TROCO), eu('tem como?'), ele('Tem.'), eu('sim')]), ['aberta'], 'a última fala dele já é outra');
  assert.deepEqual(resumo([ele('x', TROCO), eu('tem como?'), ele(''), eu('sim')]), ['respondida:0'], 'bloco só de passos não é fala');
  assert.deepEqual(resumo([ele('x', POST, TROCO), eu('2')]), ['aberta', 'aberta']);
  assert.deepEqual(resumo([ele('x', TROCO, { ...TROCO, pergunta: 'E o título?' }), eu('Sim')]), ['aberta', 'aberta'], 'serve às duas');
});

test('estado: conversa antiga, com o texto puro da opção, segue mostrando a escolha, também com duas perguntas na fala', () => {
  assert.deepEqual(resumo([ele('x', { pergunta: 'Qual?', opcoes: ['Azul', 'Verde'] }), eu('2. Verde'), ele('ok')]), ['respondida:1']);
  assert.deepEqual(resumo([ele('x', POST, TROCO), eu('Só o título'), ele('ok')]), ['respondida:1', 'aberta']);
});

test('estado: a pergunta feita de novo fecha a mais velha; a que não é da última fala com perguntas fica quieta', () => {
  assert.deepEqual(resumo([ele('x', TROCO), eu('oi'), ele('y', TROCO)]), ['repetida', 'aberta']);
  assert.deepEqual(resumo([ele('x', TROCO), eu('oi'), ele('y', POST), ele('z')]), ['antiga', 'aberta']);
  assert.deepEqual(resumo([ele('x', TROCO), eu('Sim'), ele('y', TROCO), eu(citarPergunta(TROCO.pergunta, 'Não'))]), ['respondida:0', 'respondida:1']);
});

test('estado: a mensagem que não chegou ao agente, ou que foi tirada, não responde', () => {
  assert.deepEqual(resumo([ele('x', TROCO), eu('Sim', { vale: false })]), ['aberta']);
  const nota = (t) => `Tirei: «${t}»`, resposta = citarPergunta(TROCO.pergunta, 'Sim');
  assert.deepEqual(resumo([ele('x', TROCO), eu(resposta), eu(nota(resposta))], { nota }), ['aberta'], 'a nota de tirar desfaz a resposta, também depois de recarregar');
  assert.deepEqual(resumo([ele('x', TROCO), eu(resposta), eu(nota(resposta)), eu(resposta)], { nota }), ['respondida:0'], 'respondeu de novo depois de tirar');
});

test('estado: na conversa de tarefa vale a regra de sempre, qualquer fala depois fecha', () => {
  assert.deepEqual(resumo([ele('x', TROCO), eu('outra coisa')], { qualquer: true }), ['respondida:']);
  assert.deepEqual(resumo([ele('x', TROCO), eu('1. Sim')], { qualquer: true }), ['respondida:0']);
  assert.deepEqual(resumo([ele('x', TROCO)], { qualquer: true }), ['aberta']);
});
