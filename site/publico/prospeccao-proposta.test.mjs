import test from 'node:test';
import assert from 'node:assert/strict';
import { separarPropostas, tituloDaProposta } from './prospeccao-proposta.mjs';

const p = (id, extra) => ({ id, agente: 'vendas', tipo: 'texto', conversa: null, texto: { chave: 'abertura' }, ...extra });

test('separarPropostas: só texto e nicho do agente; as da conversa aberta de um lado, o resto (rotina, outra conversa, sem rodada) do outro', () => {
  const lista = [p(1, { conversa: 'c1' }), p(2, { conversa: 'c2' }), p(3), p(4, { tipo: 'envio', conversa: 'c1' }), p(5, { agente: 'outro', conversa: 'c1' }), p(6, { tipo: 'nicho', conversa: 'c1', nicho: { nome: 'Pet' } })];
  const { daConversa, outras } = separarPropostas(lista, { agente: 'vendas', conversa: 'c1' });
  assert.deepEqual(daConversa.map(x => x.id), [1, 6]);
  assert.deepEqual(outras.map(x => x.id), [2, 3]);
  assert.deepEqual(separarPropostas(null, { agente: 'vendas', conversa: 'c1' }), { daConversa: [], outras: [] });
  assert.deepEqual(separarPropostas(lista, { agente: 'vendas', conversa: null }).daConversa, []);
});

test('tituloDaProposta: texto pela chave, nicho pelo nome; rascunho sumido diz isso', () => {
  assert.equal(tituloDaProposta(p(1)), 'Novo texto: abertura');
  assert.equal(tituloDaProposta(p(2, { tipo: 'nicho', nicho: { nome: 'Pet shop' } })), 'Novo nicho: Pet shop');
  assert.equal(tituloDaProposta(p(3, { tipo: 'nicho', nicho: null })), 'Novo nicho: (o rascunho não existe mais)');
});
