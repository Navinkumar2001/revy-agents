import test from 'node:test';
import assert from 'node:assert/strict';
import { detalheVisivel, escolhaLembrada, ehNomeCru, semCaminhoDoServidor, fontesVisiveis, rotuloVisivel } from './preferencias.mjs';
import { partesDaFonte } from './markdown.mjs';
import { textoUsado, linhaDaJanela } from './limites-formato.mjs';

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

// As ferramentas daqui não existem: a regra não pode depender de lista de nomes. Com e sem `__`, com argumento, dos dois motores.
const CRUS = ['mcp__lojinha__empacotar_pedido', 'mcp__lojinha__empacotar_pedido · pedido 12', 'brain_bia__carimbar', 'lojinha__empacotar_pedido · 12', 'CarimbarNota', 'CarimbarNota · nota 9 da Bia', 'carimbar_nota', 'mcp:lojinha.empacotar'];
test('sem detalhes técnicos: passo sem frase própria não mostra o nome da ferramenta, qualquer que seja ela', () => {
  for (const detalhe of CRUS) {
    assert.equal(detalheVisivel({ rotulo: 'Trabalhando', detalhe }, false), '', detalhe);
    assert.equal(detalheVisivel({ rotulo: 'Trabalhando', detalhe }, true), detalhe, 'ligado: o nome aparece');
  }
  assert.equal(detalheVisivel({ rotulo: 'Procurando a ferramenta', detalhe: 'select:CarimbarNota' }, false), '', 'a busca de ferramenta é o nome dela');
  assert.equal(detalheVisivel({ rotulo: 'Olhando o Drive', detalhe: 'lojinha__empacotar_pedido' }, false), '');
});
test('sem detalhes técnicos: o que é de gente continua no passo', () => {
  for (const [rotulo, detalhe, visto = detalhe] of [['Olhando a agenda', 'hoje, 17 dez'], ['Olhando o Gmail', 'is:unread'], ['Lendo arquivos', '/home/deploy/loja/README.md', 'loja/README.md'], ['Lendo o e-mail', 'não lidos · 9'],
    ['Trabalhando', 'Consultando a loja'], ['Perguntei ao Finanças', 'fecha o mês']]) assert.equal(detalheVisivel({ rotulo, detalhe }, false), visto);
  for (const p of [{ rotulo: 'Trabalhando' }, { rotulo: 'Trabalhando', detalhe: 7 }, null]) assert.equal(detalheVisivel(p, false), '');
});
test('rótulo antigo com o nome da ferramenta dentro vira "Trabalhando"; a frase fica', () => {
  for (const r of ['Usando GITHUB_LIST_PULL_REQUESTS', 'Usando mcp__lojinha__empacotar_pedido', 'Usando CarimbarNota', 'lojinha__empacotar_pedido']) {
    assert.equal(rotuloVisivel(r, false), 'Trabalhando', r);
    assert.equal(rotuloVisivel(r, true), r);
  }
  for (const r of ['Usando o navegador', 'Usando a skill fechar-mes', 'Olhando o Gmail', 'Rodando: git status']) assert.equal(rotuloVisivel(r, false), r);
});

test('limites: sempre "% usado"', () => {
  assert.equal(textoUsado('semana', 0.45), 'semana: 45% usado');
  assert.equal(textoUsado('semana', null), null);
  assert.equal(linhaDaJanela({ id: 'semana', uso: 0.45 }).rotulo, 'Semana: 45% usado.');
});
