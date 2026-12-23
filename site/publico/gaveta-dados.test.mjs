import test from 'node:test';
import assert from 'node:assert/strict';
import { CORES, corDoAgente, nomeDaCor, salvarInstrucoes, linhasDaGaveta, cadernoDoAgente } from './gaveta-dados.mjs';

test('paleta: 8 cores com nome, em #rrggbb minúsculo; Azul e Grafite são os padrões', () => {
  assert.deepEqual(CORES.map((c) => c.nome), ['Azul', 'Violeta', 'Verde-mar', 'Petróleo', 'Rosa', 'Âmbar', 'Coral', 'Grafite']);
  for (const c of CORES) assert.match(c.cor, /^#[0-9a-f]{6}$/);
  assert.equal(corDoAgente({ esteira: {} }), '#4f7df3');
  assert.equal(corDoAgente({ esteira: { chat: true } }), '#8a8f98');
  assert.equal(corDoAgente({}), '#8a8f98');
  assert.equal(corDoAgente(null), '#8a8f98');
  assert.equal(corDoAgente({ cor: '#E25C9E' }), '#e25c9e');
  assert.equal(corDoAgente({ cor: 'url(x)' }), '#8a8f98', 'cor estranha do servidor cai no padrão');
  assert.equal(nomeDaCor('#e25c9e'), 'Rosa');
  assert.equal(nomeDaCor('#123456'), 'Outra');
});

test('salvarInstrucoes: manda a ficha como a tela Configurar (contas por id) só com as instruções trocadas', () => {
  const a = { id: 'x', nome: 'Vendas', personagem: 'vendas', faz: 'vende', instrucoes: 'antes', contas: [{ id: 'gmail_a', toolkit: 'gmail' }, { id: 'navegador' }], esteira: { etapas: {} }, quem: [], telegram: null };
  assert.deepEqual(salvarInstrucoes(a, '  depois  '), { nome: 'Vendas', personagem: 'vendas', faz: 'vende', instrucoes: 'depois', contas: ['gmail_a', 'navegador'] });
});

test('linhasDaGaveta: só as linhas com dado; Permissões sempre "Acesso completo"', () => {
  const dev = { id: 'dev', nome: 'Desenvolvedor', esteira: { etapas: { grill: true, produto: true, dev: true, qa: false } }, contas: [{ id: 'navegador', toolkit: 'navegador', apelido: '' }], quem: [{ pessoa: 'ana', nome: 'Ana', canais: ['telegram'] }], telegram: { usuario: 'dev_bot' } };
  const l = Object.fromEntries(linhasDaGaveta(dev, { rotinas: [{ agente: 'dev' }, { agente: 'outro' }] }).map((x) => [x.chave, x.valor]));
  assert.equal(l.trabalha, 'Entender, Plano, Fazer');
  assert.equal(l.rotinas, '1 rotina');
  assert.equal(l.contas, 'Navegador');
  assert.equal(l.canais, 'Telegram @dev_bot');
  assert.equal(l.quem, 'Ana');
  assert.equal(l.permissoes, 'Acesso completo');
  const vazio = Object.fromEntries(linhasDaGaveta({ id: 'y', contas: [], quem: [], telegram: null }, { rotinas: null }).map((x) => [x.chave, x.valor]));
  assert.equal('trabalha' in vazio, false);
  assert.equal('rotinas' in vazio, false, 'módulo de rotinas desligado: sem a linha');
  assert.equal(vazio.contas, 'Nenhuma');
  assert.equal(vazio.canais, 'Só o painel');
  assert.equal(vazio.quem, 'Só você');
  assert.equal(linhasDaGaveta({ id: 'y', contas: [], quem: [] }, { rotinas: [{ agente: 'y' }, { agente: 'y' }] }).find((x) => x.chave === 'rotinas').valor, '2 rotinas');
});

test('cadernoDoAgente: o caderno do agente na memória do dono; a Revy é "revy"; agente sem caderno (esteira) é null', () => {
  const m = { agentes: [{ id: 'revy', itens: [{ id: 'g:1', texto: 'a' }] }, { id: 'vendas', itens: [] }] };
  assert.deepEqual(cadernoDoAgente(m, null), m.agentes[0]);
  assert.deepEqual(cadernoDoAgente(m, 'vendas'), m.agentes[1]);
  assert.equal(cadernoDoAgente(m, 'dev'), null);
  assert.equal(cadernoDoAgente(null, 'dev'), null);
});

test('Me avisar: três níveis na ordem da tela, com o rótulo de cada um; sem nível legível mostra o padrão (Quando precisar de você)', async () => {
  const { NIVEIS_DE_AVISO, rotuloDoNivel } = await import('./gaveta-dados.mjs');
  assert.deepEqual(NIVEIS_DE_AVISO.map((n) => n.nivel), ['tudo', 'precisa', 'nada']);
  assert.equal(rotuloDoNivel('precisa'), 'Quando precisar de você');
  assert.equal(rotuloDoNivel('outro'), 'Quando precisar de você', 'sem escolha legível vale o padrão');
  assert.equal(rotuloDoNivel(undefined), 'Quando precisar de você');
});
