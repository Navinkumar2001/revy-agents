import test from 'node:test';
import assert from 'node:assert/strict';
import { casas, linhasDasContas, partesDaFrase, porServico, servicoDaAcao } from './agente-pecas.mjs';

const c = (id, toolkit, apelido, resto = {}) => ({ id, toolkit, apelido, ...resto });

test('porServico: uma casa por serviço com o número de ligadas; quem o agente usa vem antes e não muda de lugar depois', () => {
  const ordem = new Map(), contas = [c('n1', 'notion', 'Casa'), c('g1', 'gmail', 'Pessoal', { ligada: true }), c('g2', 'gmail', 'Trabalho', { ligada: true }), c('g3', 'gmail', 'Velha', { perdida: true })];
  const um = porServico(contas, ordem);
  assert.deepEqual(um.map((s) => [s.toolkit, s.ligadas, s.perdidas]), [['gmail', 2, 1], ['notion', 0, 0]]);
  contas[0].ligada = true; contas[1].ligada = contas[2].ligada = false; contas[3].perdida = false;
  assert.deepEqual(porServico(contas, ordem).map((s) => s.toolkit), ['gmail', 'notion']);
});

test('casas: até sete serviços sobra a casa de conectar; de oito em diante a última vira "+N"', () => {
  const n = (x) => Array.from({ length: x }, (_, i) => i);
  assert.deepEqual([casas(n(7)).visiveis.length, casas(n(7)).resto], [7, 0]);
  assert.deepEqual([casas(n(8)).visiveis.length, casas(n(8)).resto], [7, 1]);
  assert.deepEqual([casas(n(12)).visiveis.length, casas(n(12)).resto], [7, 5]);
});

test('linhasDasContas: nome e endereço, e nunca duas linhas iguais', () => {
  const l = linhasDasContas([c('a', 'gmail', 'Trabalho', { endereco: 'a@x.example' }), c('b', 'gmail', 'Trabalho', { endereco: 'b@x.example' }), c('c', 'gmail', ''), c('d', 'gmail', ''), c('e', 'gmail', '', { endereco: 'e@x.example' })]);
  assert.deepEqual(l.map((x) => [x.nome, x.endereco]), [['Trabalho', 'a@x.example'], ['Trabalho', 'b@x.example'], ['Gmail (conta 1)', ''], ['Gmail (conta 2)', ''], ['e@x.example', '']]);
});
test('Sempre deixar: o serviço da ação e a conta separada da frase', () => {
  assert.equal(servicoDaAcao('composio__gmail_send_email@ca_1'), 'gmail'); assert.equal(servicoDaAcao('timesheet__registrar'), 'timesheet');
  assert.deepEqual(partesDaFrase('mandar um e-mail pelo Gmail (Caixa (velha))'), { acao: 'mandar um e-mail pelo Gmail', conta: 'Caixa (velha)' });
  assert.deepEqual(partesDaFrase('atualizar no Notion'), { acao: 'atualizar no Notion', conta: '' });
});
