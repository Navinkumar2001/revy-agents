import test from 'node:test';
import assert from 'node:assert/strict';
import { partesDoTurno, itensDosPassos, semRespostaAoParar, semRespostaNoMeio } from './partes-do-turno.mjs';

const P = { tipo: 'passo' }, T = (texto) => ({ tipo: 'texto', texto }), L = (id, parcial = '') => ({ tipo: 'lida', id, parcial });

test('sem mensagem lida no meio: uma parte só, com tudo e a resposta final', () => {
  assert.deepEqual(partesDoTurno([P, T('Vou rodar.'), P], 'Feito.'), [{ tipo: 'fala', de: 0, ate: 3, texto: 'Feito.' }]);
  assert.deepEqual(partesDoTurno([], 'Oi.'), [{ tipo: 'fala', de: 0, ate: 0, texto: 'Oi.' }]);
});

test('lida no meio do trabalho: o bloco de antes fecha, a mensagem fica embaixo dele, a resposta dela e o resto vêm depois', () => {
  const itens = [P, P, L('m1'), T('Estou nos testes, faltam 2.'), P, P, T('Rodando o lint.'), P];
  assert.deepEqual(partesDoTurno(itens, 'Pronto.'), [
    { tipo: 'fala', de: 0, ate: 2, texto: '' },
    { tipo: 'meio', id: 'm1' },
    { tipo: 'fala', de: 3, ate: 4, texto: 'Estou nos testes, faltam 2.' },
    { tipo: 'fala', de: 4, ate: 8, texto: 'Pronto.' },
  ]);
});

test('a resposta à mensagem é a última fala: ela é a resposta final, sem parte vazia depois', () => {
  assert.deepEqual(partesDoTurno([P, L('m1')], 'Sim, terminei.'), [
    { tipo: 'fala', de: 0, ate: 1, texto: '' },
    { tipo: 'meio', id: 'm1' },
    { tipo: 'fala', de: 2, ate: 2, texto: 'Sim, terminei.' },
  ]);
});

test('lida com o turno fechando: o que ele já tinha escrito fica no bloco de antes, visível', () => {
  assert.deepEqual(partesDoTurno([L('m1', 'Oi.')], 'Banana.'), [
    { tipo: 'fala', de: 0, ate: 0, texto: 'Oi.' },
    { tipo: 'meio', id: 'm1' },
    { tipo: 'fala', de: 1, ate: 1, texto: 'Banana.' },
  ]);
});

test('lida antes de qualquer passo e duas seguidas: sem bloco vazio entre elas', () => {
  assert.deepEqual(partesDoTurno([L('m1'), L('m2'), P], 'Ok.'), [
    { tipo: 'meio', id: 'm1' }, { tipo: 'meio', id: 'm2' }, { tipo: 'fala', de: 2, ate: 3, texto: 'Ok.' },
  ]);
});

test('itensDosPassos: os cortes entram na posição em que a lista estava quando a mensagem foi lida', () => {
  const passos = [{ id: 'a', rotulo: 'Lendo' }, { id: 'texto-1', texto: 'Li.' }, { id: 'b', rotulo: 'Rodando' }];
  const itens = itensDosPassos(passos, [{ id: 'm1', n: 1, parcial: '' }, { id: 'm2', n: 9, parcial: 'x' }]);
  assert.deepEqual(itens.map((i) => i.tipo), ['passo', 'lida', 'texto', 'passo', 'lida']);
  assert.equal(itens[0].passo, passos[0]);
  assert.equal(itens[4].parcial, 'x');
});

test('semRespostaNoMeio: leu e foi para a próxima ferramenta sem escrever nada é a que ficou sem resposta', () => {
  const P = { tipo: 'passo' }, T = (texto) => ({ tipo: 'texto', texto });
  // O caso da produção (21 dez): 6 leituras com uma linha cada, a lida, e a 7ª leitura direto, sem texto.
  const producao = [T('a'), P, T('b'), P, T('c'), P, T('d'), P, T('e'), P, T('f'), P, { tipo: 'lida', id: 'm1', parcial: '' }, P];
  assert.deepEqual(semRespostaNoMeio(producao), ['m1']);
  // Respondeu em texto antes da próxima ferramenta.
  assert.deepEqual(semRespostaNoMeio([P, { tipo: 'lida', id: 'm1' }, T('li 6 de 7'), P]), []);
  // Leu e fechou o turno: a resposta final é a resposta a ela.
  assert.deepEqual(semRespostaNoMeio([P, P, { tipo: 'lida', id: 'm1' }]), []);
  // Texto em branco não conta; duas lidas seguidas sem resposta saem as duas.
  assert.deepEqual(semRespostaNoMeio([P, { tipo: 'lida', id: 'm1' }, T('  '), { tipo: 'lida', id: 'm2' }, P, { tipo: 'lida', id: 'm3' }, T('ok')]), ['m1', 'm2']);
  assert.deepEqual(semRespostaNoMeio(null), []);
});

test('semRespostaNoMeio: depois do lembrete (cutucada) vale de novo a regra; respondeu, sai da lista; calou de novo, volta', () => {
  const P = { tipo: 'passo' }, T = (texto) => ({ tipo: 'texto', texto });
  const base = [P, { tipo: 'lida', id: 'm1' }, P, { tipo: 'cutucada', ids: ['m1'] }];
  assert.deepEqual(semRespostaNoMeio([...base, T('Li 3 de 7.'), P]), []);
  assert.deepEqual(semRespostaNoMeio([...base, P]), ['m1']);
  assert.deepEqual(semRespostaNoMeio(base), [], 'leu o lembrete e fechou o turno: a final responde');
  // Lembrete de uma que não estava calada não muda nada.
  assert.deepEqual(semRespostaNoMeio([P, { tipo: 'lida', id: 'm1' }, T('ok'), { tipo: 'cutucada', ids: ['m1'] }, P]), []);
});

test('partesDoTurno soLidas (card): só a leitura corta; a resposta fica no bloco que segue', () => {
  const itens = [{ tipo: 'passo' }, { tipo: 'passo' }, { tipo: 'lida', id: 'm1', parcial: '' }, { tipo: 'texto', texto: 'Li 2.' }, { tipo: 'passo' }];
  assert.deepEqual(partesDoTurno(itens, 'Fim.', { soLidas: true }), [
    { tipo: 'fala', de: 0, ate: 2, texto: '' },
    { tipo: 'meio', id: 'm1' },
    { tipo: 'fala', de: 3, ate: 5, texto: 'Fim.' },
  ]);
});

test('a resposta à mensagem que ficou como a final (a continuação disse só "(nada a fazer)") não conta como passo do bloco', () => {
  assert.deepEqual(partesDoTurno([P, L('m1'), T('Beleza, parei.')], 'Beleza, parei.'), [
    { tipo: 'fala', de: 0, ate: 1, texto: '' }, { tipo: 'meio', id: 'm1' }, { tipo: 'fala', de: 2, ate: 2, texto: 'Beleza, parei.' },
  ]);
});

test('semRespostaAoParar: a lida sem texto depois volta; a que ele já respondia, não', () => {
  const L = { tipo: 'lida', id: 'm1' };
  assert.deepEqual([...semRespostaAoParar([P, L])], ['m1']);
  assert.deepEqual([...semRespostaAoParar([P, L, P])], ['m1']);
  assert.deepEqual([...semRespostaAoParar([P, L, T('Vi.'), P])], []);
  assert.deepEqual([...semRespostaAoParar([P, L], true)], []);
});
