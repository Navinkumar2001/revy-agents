import test from 'node:test';
import assert from 'node:assert/strict';
import { antesDoRegistro, apoioDoCartao, comoResolver, diaDe, dinheiro, fraseDoMotivo, linhaDoErro, medidasDe, medidaValida, porcento, seteDias, tempo, veredito } from './monitor-dados.mjs';

const reto = (s) => s.replace(/\u00a0/g, ' ');

test('o tempo cabe em poucas letras, de décimo de segundo a horas', () => {
  assert.deepEqual([40, 5_740, 9_960, 25_700, 59_700, 178_000, 4_800_000, 3_600_000, null].map(tempo), ['<0,1 s', '5,7 s', '10 s', '26 s', '1 min', '3 min', '1 h 20 min', '1 h', '–']);
});

test('dinheiro em dólar, com o terceiro dígito só abaixo de um centavo; porcento sem dividir por zero', () => {
  assert.deepEqual([4.07, 0, 0.004, null].map((v) => reto(dinheiro(v))), ['US$ 4,07', 'US$ 0,00', 'US$ 0,004', '–']);
  assert.deepEqual([porcento(26, 437), porcento(0, 0)], ['5,9%', '0%']);
});

test('o dia é o do fuso do painel, e os sete dias terminam em hoje', () => {
  assert.equal(diaDe('2026-12-24T01:30:00.000Z'), '2026-12-23');
  assert.deepEqual(seteDias(Date.parse('2026-12-24T18:00:00Z')), ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']);
  assert.equal(antesDoRegistro({ dia: '2026-11-28' }, '2026-11-29T12:00:00Z'), true);
  assert.equal(antesDoRegistro({ dia: '2026-11-29' }, '2026-11-29T12:00:00Z'), false);
  assert.equal(antesDoRegistro({ hora: 3 }, '2026-11-29T12:00:00Z'), false);
});

const serie = (...falhas) => falhas.map((f, i) => ({ dia: `2026-12-${String(18 + i).padStart(2, '0')}`, n: 10, falhas: f }));
const frase = (falhas, extra) => veredito({ total: { n: 1437, falhas: falhas.reduce((a, b) => a + b, 0) }, serie: serie(...falhas) }, extra).texto;
test('a frase do alto diz se está tudo certo e, se não, em que dia pesou', () => {
  assert.equal(frase([0, 0]), 'Tudo certo. 1.437 respostas, nenhuma falhou.');
  assert.equal(frase([0, 0, 1, 1, 24, 0, 0]), '26 de 1.437 respostas falharam, 24 delas na terça-feira, 22 de dezembro.');
  assert.equal(frase([0, 5, 0]), '5 de 1.437 respostas falharam, todas no sábado, 19 de dezembro.');
  assert.equal(frase([1, 0, 9]), '10 de 1.437 respostas falharam, 9 delas hoje.');
  assert.equal(frase([0, 0, 4]), '4 de 1.437 respostas falharam, todas hoje.');
  assert.equal(frase([3, 3, 3]), '9 de 1.437 respostas falharam.', 'espalhadas, nenhum dia é apontado');
  assert.equal(frase([0, 1, 0]), '1 de 1.437 respostas falhou.');
  assert.equal(frase([0, 24, 0], { dia: '2026-12-19' }), '24 de 1.437 respostas falharam.', 'com o dia escolhido, o dia já está no filtro');
  assert.deepEqual(veredito({ total: { n: 0, falhas: 0 }, serie: serie(0) }), { tom: 'nada', texto: 'Nenhuma resposta neste período.' });
});

test('a linha de baixo do cartão compara com antes, ou diz desde quando há registro', () => {
  const d = { periodo: 7, inicio: '2026-11-29T12:00:00Z', total: { n: 437, falhas: 26, p90: 180_000, tokens: 31_900_000 }, anterior: { n: 103 }, serie: serie(0) };
  // O servidor corta o trecho de antes nesta mesma hora: a frase não fala em dias inteiros.
  assert.equal(apoioDoCartao('n', d), '+324% contra antes');
  assert.equal(apoioDoCartao('n', d, {}, true), '+324% contra o mesmo trecho antes');
  assert.equal(apoioDoCartao('n', { ...d, periodo: 1, anterior: { n: 874 } }), '-50% contra ontem');
  assert.equal(apoioDoCartao('n', { ...d, periodo: 1, anterior: { n: 874 } }, {}, true), '-50% contra ontem até esta hora');
  const comDias = { ...d, serie: serie(0, 0) };
  assert.equal(apoioDoCartao('n', comDias, { dia: '2026-12-18' }), '+324% contra a véspera');
  assert.equal(apoioDoCartao('n', comDias, { dia: '2026-12-18' }, true), '+324% contra o dia anterior', 'dia passado: inteiro contra inteiro');
  assert.equal(apoioDoCartao('n', comDias, { dia: '2026-12-19' }, true), '+324% contra ontem até esta hora');
  assert.equal(apoioDoCartao('n', { ...comDias, anterior: null }, { dia: '2026-12-18' }), '');
  assert.equal(apoioDoCartao('n', { ...d, anterior: null, serie: [{ dia: '2026-11-25' }] }), 'Desde 29/11');
  assert.equal(apoioDoCartao('n', { ...d, anterior: null }), '');
  assert.equal(apoioDoCartao('falhas', d), '5,9%');
  assert.equal(apoioDoCartao('tempo', d), '9 em 10 até 3 min');
  assert.equal(apoioDoCartao('tempo', d, {}, true), '9 em cada 10 em até 3 min');
});

test('sem preço nenhum, o quarto cartão é o de tokens, e a medida do endereço acompanha', () => {
  assert.deepEqual([medidasDe({ custo: null })[3], medidasDe({ custo: 0 })[3]], ['tokens', 'custo']);
  assert.equal(medidaValida('custo', { custo: null }), 'tokens');
  assert.equal(medidaValida('__proto__', { custo: 1 }), 'n');
});

test('cada erro vira título e motivo sem repetir, e o botão só aponta para dentro do painel', () => {
  assert.deepEqual(linhaDoErro({ fonte: 'resposta', motivo: 'tempo', erro: null }), { titulo: 'O modelo demorou demais para responder', detalhe: '' });
  assert.deepEqual(linhaDoErro({ fonte: 'resposta', motivo: 'tempo', erro: 'O modelo demorou demais para responder.' }).detalhe, '', 'a frase igual ao título não aparece duas vezes');
  assert.equal(linhaDoErro({ fonte: 'resposta', motivo: 'tempo', erro: 'O modelo demorou demais.' }).detalhe, '', 'nem a frase padrão do motivo');
  assert.equal(linhaDoErro({ fonte: 'rotina', nome: 'Conferir os posts', rotina: 'r2', motivo: 'tempo', erro: 'O modelo demorou demais.' }).detalhe, 'O modelo demorou demais.');
  assert.deepEqual(linhaDoErro({ fonte: 'rotina', nome: 'Conferir os posts', motivo: 'tempo', erro: null }), { titulo: 'Conferir os posts', detalhe: 'O modelo demorou demais para responder' });
  assert.deepEqual(linhaDoErro({ fonte: 'ferramenta', nome: 'Olhando o GitHub', motivo: null, erro: 'HTTP 403' }), { titulo: 'Olhando o GitHub', detalhe: 'HTTP 403' });
  assert.deepEqual(linhaDoErro({ fonte: 'ferramenta', nome: 'Olhando o GitHub', motivo: null, erro: null }), { titulo: 'Olhando o GitHub', detalhe: '' });
  assert.equal(linhaDoErro({ fonte: 'rotina', nome: 'c1f0', rotina: null, motivo: 'tempo' }).titulo, 'Uma rotina que não está mais aqui', 'o id não é nome');
  assert.deepEqual(linhaDoErro({ fonte: 'sistema', nome: 'timer', erro: 'vencidos' }), { titulo: 'Relógio das rotinas', detalhe: 'vencidos' });
  assert.deepEqual(linhaDoErro({ fonte: 'sistema', nome: 'timer', erro: 'backup' }), { titulo: 'A cópia de segurança falhou', detalhe: '' });
  assert.deepEqual(linhaDoErro({ fonte: 'sistema', nome: 'tool', erro: 'backup' }), { titulo: 'Ferramenta', detalhe: 'backup' });
  assert.equal(fraseDoMotivo('constructor'), fraseDoMotivo('outro'));
  assert.equal(comoResolver('conexao', 'github').href, '/conexoes?app=github');
  assert.equal(comoResolver('conexao', '//fora.com/"><x').href, '/conexoes');
  assert.equal(comoResolver('rotina', 'r2').href, '/rotinas?id=r2');
  assert.equal(comoResolver(null), null);
});
