import test from 'node:test';
import assert from 'node:assert/strict';
import { creditosDoMolde, enderecoDaPrevia, semAprovacaoNoChat, separarPropostas, textoDoAjuste, tituloDaProposta } from './prospeccao-proposta.mjs';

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

test('semAprovacaoNoChat: opção que aprova pelo chat sai; a de ajuste e o resto ficam', () => {
  assert.deepEqual(semAprovacaoNoChat(['Aprovo assim', 'Mudar cidades', 'aprovar sem ver a prévia', 'Pode aprovar', 'Trocar o molde', 'Ver de novo']), ['Mudar cidades', 'Trocar o molde', 'Ver de novo']);
});

test('enderecoDaPrevia: a rota de amostra do agente, pelo slug do rascunho, com o nome escapado', () => {
  assert.equal(enderecoDaPrevia({ agente: 'vendas', nicho: { slug: 'estetica' } }, 5), '/api/prospeccao/vendas/previa/amostra?nicho=estetica&t=5');
  assert.equal(enderecoDaPrevia({ agente: 'a b', nicho: { slug: 'x&y' } }, 5), '/api/prospeccao/a%20b/previa/amostra?nicho=x%26y&t=5');
});

test('molde: entra no cartão do chat; título, endereço da prévia pela pendência, créditos das fotos e o texto do Ajustar', () => {
  const m = p(9, { tipo: 'molde', conversa: 'c1', molde: { nome: 'estetica', base: 'moveis', atualizar: false, creditos: [{ fonte: 'unsplash', autor: 'Ana' }, { fonte: 'pexels', autor: '' }, { fonte: 'unsplash', autor: 'Ana' }] } });
  assert.deepEqual(separarPropostas([m], { agente: 'vendas', conversa: 'c1' }).daConversa.map(x => x.id), [9]);
  assert.equal(tituloDaProposta(m), 'Novo molde de prévia: estetica');
  assert.equal(tituloDaProposta({ ...m, molde: { ...m.molde, atualizar: true } }), 'Molde de prévia atualizado: estetica');
  assert.equal(enderecoDaPrevia(m, 5), '/api/prospeccao/vendas/previa/molde?pendencia=9&t=5');
  assert.equal(creditosDoMolde(m.molde.creditos), 'Ana (Unsplash), autor sem nome (Pexels)');
  assert.equal(textoDoAjuste(m), 'Ajuste no molde estetica: ');
  assert.equal(textoDoAjuste(p(1)), 'Ajuste no texto abertura: ');
});
