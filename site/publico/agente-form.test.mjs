import test from 'node:test';
import assert from 'node:assert/strict';
import { previaHtml, aplicarIdeia, ideiasHtml, IDEIAS, limiteInstrucoes } from './agente-form.mjs';

const opcoes = {
  contas: [{ id: 'gmail-1', toolkit: 'gmail', apelido: 'pessoal', marca: '/marcas/composio/gmail.svg' }, { id: 'github', toolkit: 'github', apelido: '', marca: null }],
  modelos: [{ id: 'openclaw', disponivel: true }, { id: 'claude-code', disponivel: false }, { id: 'claude', disponivel: true }],
  personagens: [],
};
const vazio = { nome: '', faz: '', instrucoes: '', personagem: 'ideias', modelo: 'openclaw', contas: [] };

test('previaHtml: agente em branco mostra os textos de espera, o retrato e o modelo', () => {
  const h = previaHtml({ nome: '', faz: '', personagem: 'vendas', modelo: 'claude', contas: [] }, opcoes);
  for (const t of ['Novo agente', 'O que ele faz aparece aqui.', '/personagens/vendas.png', 'pela sua assinatura']) assert.ok(h.includes(t), t);
});

test('previaHtml: escapa o texto e mostra só as marcas das contas ligadas', () => {
  const h = previaHtml({ ...vazio, nome: '<b>x</b>', contas: ['gmail-1', 'github', 'some'] }, opcoes);
  assert.ok(h.includes('&lt;b&gt;x&lt;/b&gt;') && !h.includes('<b>x</b>'));
  assert.ok(h.includes('/marcas/composio/gmail.svg'));
  assert.equal(h.match(/brand-chip/g).length, 3); // gmail, github (letra) e o modelo
});

test('aplicarIdeia: preenche tudo e marca só as contas que existem', () => {
  const e = aplicarIdeia(vazio, IDEIAS.find((i) => i.rotulo === 'Organizar minha agenda'), opcoes);
  assert.deepEqual([e.nome, e.personagem, e.contas], ['Agenda', 'agenda', ['gmail-1']]);
  assert.ok(e.faz && e.instrucoes);
});

test('aplicarIdeia: sem Gmail nas opções, as contas ficam vazias', () => {
  const semGmail = { ...opcoes, contas: [opcoes.contas[1]] };
  assert.deepEqual(aplicarIdeia(vazio, IDEIAS.find((i) => i.rotulo === 'Organizar minha agenda'), semGmail).contas, []);
});

test('as ideias e o limite das instruções', () => {
  assert.deepEqual(IDEIAS.map((i) => i.personagem), ['atendimento', 'agenda', 'vendas', 'divulgacao', 'trabalho']);
  assert.equal(limiteInstrucoes, 4000);
});

test('aplicarIdeia: o Desenvolvedor leva modelo claude e esteira vazia', () => {
  const ideia = IDEIAS.find((i) => i.rotulo === 'Desenvolver código');
  const e = aplicarIdeia(vazio, ideia, opcoes);
  assert.equal(e.modelo, 'claude'); assert.deepEqual(e.esteira, {});
  assert.equal(ideia.instrucoes.split('\n').length, 4);
});

test('aplicarIdeia: Desenvolvedor e depois outra ideia tira o claude e a esteira', () => {
  const dev = aplicarIdeia(vazio, IDEIAS.find((i) => i.rotulo === 'Desenvolver código'), opcoes);
  const e = aplicarIdeia(dev, IDEIAS.find((i) => i.rotulo === 'Organizar minha agenda'), opcoes);
  assert.equal('esteira' in e, false);
  assert.equal(e.modelo, (opcoes.modelos.find((m) => m.disponivel) ?? opcoes.modelos[0]).id);
});

test('ideiasHtml: "Desenvolver código" só com o módulo desenvolvedor ligado; o data-i segue o índice de IDEIAS', () => {
  const i = IDEIAS.findIndex((d) => d.esteira);
  assert.ok(i >= 0);
  assert.ok(!ideiasHtml({ ...opcoes, desenvolvedor: false }).includes('Desenvolver código'));
  assert.ok(!ideiasHtml(opcoes).includes('Desenvolver código'));
  const ligado = ideiasHtml({ ...opcoes, desenvolvedor: true });
  assert.ok(ligado.includes(`data-i="${i}">Desenvolver código`));
  assert.equal((ligado.match(/<button/g) ?? []).length, IDEIAS.length);
});
