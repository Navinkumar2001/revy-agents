import test from 'node:test';
import assert from 'node:assert/strict';
import { escolhaLembrada, ehNomeCru, semCaminhoDoServidor, fontesVisiveis } from './preferencias.mjs';
import { partesDaFonte } from './markdown.mjs';
import { nomeDoProvedor, textoUsado, linhaDaJanela } from './limites-formato.mjs';

const lista = [{ ref: 'modelo-a', esforcos: ['low', 'high'] }, { ref: 'modelo-b', esforcos: [] }];

test('escolhaLembrada: o último modelo e esforço do agente, se o modelo ainda roda', () => {
  const e = { 'agente-x': { modelo: 'modelo-a', esforco: 'low' }, 'agente-y': { modelo: 'saiu-do-ar', esforco: 'high' } };
  assert.deepEqual(escolhaLembrada(e, 'agente-x', lista), { modelo: 'modelo-a', esforco: 'low' });
  assert.equal(escolhaLembrada(e, 'agente-y', lista), null, 'modelo que saiu cai no padrão do agente');
  assert.equal(escolhaLembrada(e, 'agente-z', lista), null, 'agente sem escolha lembrada');
  assert.deepEqual(escolhaLembrada({ k: { modelo: 'modelo-b', esforco: 'high' } }, 'k', lista), { modelo: 'modelo-b', esforco: null }, 'esforço que o modelo não oferece não vale');
  assert.equal(escolhaLembrada(undefined, 'k', lista), null);
  const claude = [{ ref: 'claude-code', esforcos: ['high'], versoes: [{ ref: 'claude-code:haiku' }] }];
  assert.deepEqual(escolhaLembrada({ k: { modelo: 'claude-code:haiku', esforco: 'high' } }, 'k', claude), { modelo: 'claude-code:haiku', esforco: 'high' }, 'a versão do Claude é lembrada');
  assert.equal(escolhaLembrada({ k: { modelo: 'claude-code:saiu' } }, 'k', claude), null);
});

test('sem detalhes técnicos: nome cru de ferramenta e caminho do servidor somem da fonte', () => {
  const f = [partesDaFonte('Fonte: brain_gustavo__ler · Spaces/revy/MEMORY.md'), partesDaFonte('Fonte: /home/deploy/motor/x.md'), partesDaFonte('Fonte: github__listar')];
  const lim = fontesVisiveis(f, false);
  assert.equal(lim.length, 1);
  assert.deepEqual(lim[0].map((p) => p.texto), ['Fonte: ', 'Spaces/revy/MEMORY.md']);
  assert.equal(fontesVisiveis(f, true), f, 'ligado: tudo como hoje');
  assert.ok(ehNomeCru('brain_gustavo__ler') && !ehNomeCru('Spaces/revy/MEMORY.md'));
  assert.equal(semCaminhoDoServidor('lendo /home/deploy/motor/site/a.js'), 'lendo motor/site/a.js');
});

test('limites: sempre "% usado"; o provedor de outros modelos só tem nome com o modo técnico', () => {
  assert.equal(textoUsado('semana', 0.45), 'semana: 45% usado');
  assert.equal(textoUsado('semana', null), null);
  assert.equal(linhaDaJanela({ id: 'semana', uso: 0.45 }).rotulo, 'Semana: 45% usado.');
  const oc = { id: 'opencode', nome: 'OpenCode Go' };
  assert.equal(nomeDoProvedor(oc, false), 'Outros modelos');
  assert.equal(nomeDoProvedor(oc, true), 'OpenCode Go');
  assert.equal(nomeDoProvedor({ id: 'claude', nome: 'Claude' }, false), 'Claude');
});
