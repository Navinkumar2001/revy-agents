import test from 'node:test';
import assert from 'node:assert/strict';
import { arquivar, escolhasDoAndamento, escolhasGuardadas } from './historico.mjs';

const conv = (id, quando, ...textos) => ({ id, quando, titulo: id, mensagens: textos.map((texto, i) => ({ role: i % 2 ? 'assistant' : 'user', texto })) });
const max = { maxItens: 20, maxMsgs: 100 };

test('arquivar: só abrir e sair de uma conversa não muda hora nem ordem', () => {
  const itens = [conv('a', '15:00', 'oi', 'olá'), conv('b', '01:52', 'emails?', 'aqui')];
  const r = arquivar(itens, { ...conv('b', '15:29', 'emails?', 'aqui'), mensagens: [{ role: 'user', texto: 'emails?', quando: 1 }, { role: 'assistant', texto: 'aqui', passos: [] }] }, max);
  assert.equal(r.mudou, false);
  assert.equal(r.itens, itens);
});

test('arquivar: mensagem nova sobe a conversa para o topo com a hora nova', () => {
  const r = arquivar([conv('a', '15:00', 'oi'), conv('b', '01:52', 'emails?', 'aqui')], conv('b', '15:40', 'emails?', 'aqui', 'e ontem?'), max);
  assert.equal(r.mudou, true);
  assert.deepEqual(r.itens.map(e => [e.id, e.quando]), [['b', '15:40'], ['a', '15:00']]);
});

test('arquivar: conversa nova entra no topo; projeto conta como mudança, modelo escolhido ao abrir não', () => {
  assert.deepEqual(arquivar([conv('a', '1', 'oi')], conv('n', '2', 'novo'), max).itens.map(e => e.id), ['n', 'a']);
  assert.equal(arquivar([conv('a', '1', 'oi')], { ...conv('a', '2', 'oi'), projeto: 'alpha' }, max).mudou, true);
  assert.equal(arquivar([conv('a', '1', 'oi')], { ...conv('a', '2', 'oi'), modelo: 'padrao' }, max).mudou, false);
});

test('arquivar: respeita o tamanho da lista', () => {
  assert.equal(arquivar([conv('a', '1', 'x'), conv('b', '1', 'y')], conv('c', '2', 'z'), { maxItens: 2, maxMsgs: 100 }).itens.length, 2);
});

test('arquivar com forcar: troca de modelo, esforço ou conta salva mesmo com as mensagens iguais', () => {
  const itens = [conv('a', '15:00', 'oi', 'olá')];
  const entrada = { ...conv('a', '15:10', 'oi', 'olá'), modelo: 'claude-code', contaClaude: 'trabalho' };
  assert.equal(arquivar(itens, entrada, max).mudou, false);
  const r = arquivar(itens, entrada, { ...max, forcar: true });
  assert.equal(r.mudou, true);
  assert.equal(r.itens[0].modelo, 'claude-code');
  assert.equal(r.itens[0].contaClaude, 'trabalho');
});

test('escolhasDoAndamento: só o que é válido entra na conversa adotada', () => {
  assert.deepEqual(escolhasDoAndamento({ modelo: 'claude-code', esforco: 'max', conta: 'trabalho', projeto: 'obra' }), { modelo: 'claude-code', esforco: 'max', contaClaude: 'trabalho', projeto: 'obra' });
  assert.deepEqual(escolhasDoAndamento({ modelo: 'claude-code:haiku' }), { modelo: 'claude-code:haiku' }, 'a versão do Claude volta com a página');
  assert.deepEqual(escolhasDoAndamento({ modelo: 'x y', esforco: 3, conta: 'Trabalho!', projeto: '../fora' }), {});
  assert.deepEqual(escolhasDoAndamento({}), {});
  assert.deepEqual(escolhasDoAndamento(null), {});
});

test('escolhasGuardadas: a escolha local vale só para a mesma conversa e se for mais nova que a do banco', () => {
  const guardadas = { id: 'a', em: Date.parse('2026-12-07T10:00:00Z'), modelo: 'claude-code', esforco: 'max', conta: 'trabalho', projeto: 'obra' };
  const esperado = { modelo: 'claude-code', esforco: 'max', contaClaude: 'trabalho', projeto: 'obra' };
  // Conversa ainda fora do banco (sem `quando`): vale.
  assert.deepEqual(escolhasGuardadas(guardadas, 'a'), esperado);
  assert.deepEqual(escolhasGuardadas(guardadas, 'a', '2026-12-07T09:59:00Z'), esperado);
  // O banco mudou depois (outra mensagem, outro aparelho): vale o banco.
  assert.deepEqual(escolhasGuardadas(guardadas, 'a', '2026-12-07T10:01:00Z'), {});
  assert.deepEqual(escolhasGuardadas(guardadas, 'b'), {});
  assert.deepEqual(escolhasGuardadas(null, 'a'), {});
  assert.deepEqual(escolhasGuardadas({ id: 'a', em: 'ontem', modelo: 'claude-code' }, 'a'), {});
  // Campo inválido fica de fora; nulo também (a conta "não fixada" não apaga a do banco).
  assert.deepEqual(escolhasGuardadas({ id: 'a', em: 1, modelo: 'claude-code', conta: null, projeto: '' }, 'a'), { modelo: 'claude-code' });
});
