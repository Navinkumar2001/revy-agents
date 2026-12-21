import test from 'node:test';
import assert from 'node:assert/strict';
import { celulas, ehNumero, lerTabela, extrairMedia, nomeNoPainel, partesDaFonte, pedacosInline, separarFontes } from './markdown.mjs';

test('partesDaFonte: caminho .md vira link, tool fica texto', () => {
  assert.deepEqual(partesDaFonte('Fonte: Spaces/acme/MEMORY.md · github (repos.lista)'), [
    { texto: 'Fonte: ' }, { texto: 'Spaces/acme/MEMORY.md', caminho: 'Spaces/acme/MEMORY.md' },
    { texto: ' · ' }, { texto: 'github (repos.lista)' },
  ]);
  assert.deepEqual(partesDaFonte('  Fonte: MEMORY.md'), [{ texto: 'Fonte: ' }, { texto: 'MEMORY.md', caminho: 'MEMORY.md' }]);
});

test('partesDaFonte: só linha que começa com Fonte:', () => {
  assert.equal(partesDaFonte('A fonte é MEMORY.md'), null);
  assert.equal(partesDaFonte('Veja a Fonte: MEMORY.md'), null);
  assert.equal(partesDaFonte('Fonte:'), null);
});

test('partesDaFonte: caminho inválido não vira link', () => {
  for (const ruim of ['../config/pessoas.json', '../MEMORY.md', '/etc/passwd.md', 'C:/x/MEMORY.md', 'Spaces\\acme\\MEMORY.md',
    'Spaces/../MEMORY.md', '.env.md', 'Spaces/.git/x.md', 'privado/ana/MEMORY.md ou outro', 'http://x.md', 'Spaces//acme.md', 'arquivo.pdf', 'Spaces/acme/']) {
    const partes = partesDaFonte(`Fonte: ${ruim}`);
    assert.ok(partes.every(p => !p.caminho), ruim);
  }
});

test('celulas ignora pipes das bordas e respeita \\|', () => {
  assert.deepEqual(celulas('| a | b \\| c |'), ['a', 'b | c']);
  assert.deepEqual(celulas('a|b'), ['a', 'b']);
});
test('ehNumero aceita horas, moeda e percentual, não texto', () => {
  for (const n of ['12', '1.234,56', 'R$ 1.200', '8h', '45%', '-3']) assert.ok(ehNumero(n), n);
  for (const n of ['Ana', '2026-10-01 a', '']) assert.ok(!ehNumero(n), n);
});
test('lerTabela: cabeçalho, corpo, fim e alinhamento por coluna numérica', () => {
  const l = ['| Pessoa | Horas | Custo |', '|---|---|---|', '| Ana | 12 | R$ 1.200 |', '| Bia | 8,5 | R$ 800 |', '', 'depois'];
  const t = lerTabela(l, 0);
  assert.deepEqual(t.cab, ['Pessoa', 'Horas', 'Custo']);
  assert.deepEqual(t.alinhos, ['left', 'right', 'right']);
  assert.equal(t.corpo.length, 2); assert.equal(t.proximo, 4);
});
test('lerTabela: dois-pontos do separador mandam; linha curta é completada', () => {
  const t = lerTabela(['a|b|c', ':--|:-:|--:', 'x|y'], 0);
  assert.deepEqual(t.alinhos, ['left', 'center', 'right']);
  assert.deepEqual(t.corpo, [['x', 'y', '']]);
});
test('lerTabela devolve null sem separador ou com colunas diferentes', () => {
  assert.equal(lerTabela(['a | b', 'c | d'], 0), null);
  assert.equal(lerTabela(['a | b', '---|---|---'], 0), null);
  assert.equal(lerTabela(['só texto', '---'], 0), null);
});
test('extrairMedia tira a linha MEDIA e devolve o caminho, com ou sem aspas', () => {
  const r = extrairMedia('Pronto.\n\nMEDIA:/r/privado/ana/arquivos/a.pdf\n  MEDIA: "/r/privado/ana/arquivos/b c.xlsx"');
  assert.equal(r.texto, 'Pronto.');
  assert.deepEqual(r.midias, ['/r/privado/ana/arquivos/a.pdf', '/r/privado/ana/arquivos/b c.xlsx']);
});
test('extrairMedia ignora cerca de código, recuo de 4 espaços e meio de linha', () => {
  const t = '```\nMEDIA:/x/a.pdf\n```\n    MEDIA:/x/b.pdf\nveja MEDIA:/x/c.pdf';
  const r = extrairMedia(t);
  assert.deepEqual(r.midias, []); assert.equal(r.texto, t);
});
test('nomeNoPainel aceita só privado/<pessoa>/arquivos/<nome>', () => {
  assert.equal(nomeNoPainel('/Users/x/privado/ana/arquivos/rel.pdf'), 'rel.pdf');
  for (const c of ['/tmp/rel.pdf', '/x/privado/ana/arquivos/sub/rel.pdf', '/x/privado/ana/outro/rel.pdf']) assert.equal(nomeNoPainel(c), null, c);
  // Windows: o agente escreve o caminho com barra invertida.
  assert.equal(nomeNoPainel('C:\\Users\\x\\privado\\gustavo\\arquivos\\print.png'), 'print.png');
  assert.equal(nomeNoPainel('C:\\x\\privado\\gustavo\\arquivos\\sub\\print.png'), null);
});

test('nomeNoPainel aceita a subpasta prints/ e nada além dela', async () => {
 assert.equal(nomeNoPainel(String.raw`C:\x\privado\gustavo\arquivos\prints\print-1.png`), 'prints/print-1.png');
 assert.equal(nomeNoPainel('/x/privado/gustavo/arquivos/outra/print-1.png'), null);
 assert.equal(nomeNoPainel('/x/privado/gustavo/arquivos/prints/../a.png'), null);
});

test('pedacosInline: negrito, itálico, código e texto, com aninhamento', () => {
  assert.deepEqual(pedacosInline('a **forte *e leve*** e *só leve* com `x*y*`'), [
    { tipo: 'texto', texto: 'a ' },
    { tipo: 'negrito', filhos: [{ tipo: 'texto', texto: 'forte ' }, { tipo: 'italico', filhos: [{ tipo: 'texto', texto: 'e leve' }] }] },
    { tipo: 'texto', texto: ' e ' },
    { tipo: 'italico', filhos: [{ tipo: 'texto', texto: 'só leve' }] },
    { tipo: 'texto', texto: ' com ' },
    { tipo: 'codigo', texto: 'x*y*' },
  ]);
});

test('pedacosInline: asterisco solto e snake_case ficam texto', () => {
  assert.deepEqual(pedacosInline('2 * 3 = 6 e repos_lista_x'), [{ tipo: 'texto', texto: '2 * 3 = 6 e repos_lista_x' }]);
  assert.deepEqual(pedacosInline(''), []);
});

test('pedacosInline: link só para http e https', () => {
  assert.deepEqual(pedacosInline('veja [o site](https://example.com/a?b=1).'), [
    { tipo: 'texto', texto: 'veja ' }, { tipo: 'link', texto: 'o site', endereco: 'https://example.com/a?b=1' }, { tipo: 'texto', texto: '.' },
  ]);
  assert.deepEqual(pedacosInline('[x](HTTP://a.b)'), [{ tipo: 'link', texto: 'x', endereco: 'HTTP://a.b' }]);
  for (const ruim of ['[x](javascript:alert(1))', '[x](data:text/html,oi)', '[x](docs/a.md)', '[x](//a.b)', '[x](vbscript:y)']) {
    const p = pedacosInline(ruim);
    assert.ok(p.every(q => q.tipo === 'texto'), ruim);
    assert.equal(p.map(q => q.texto).join(''), ruim);
  }
});

test('pedacosInline aberto: marca que ainda não fechou não aparece solta', () => {
  assert.deepEqual(pedacosInline('isto é **impor', { aberto: true }), [
    { tipo: 'texto', texto: 'isto é ' }, { tipo: 'negrito', filhos: [{ tipo: 'texto', texto: 'impor' }] },
  ]);
  assert.deepEqual(pedacosInline('rode `npm', { aberto: true }), [{ tipo: 'texto', texto: 'rode ' }, { tipo: 'codigo', texto: 'npm' }]);
  assert.deepEqual(pedacosInline('a *b', { aberto: true }), [{ tipo: 'texto', texto: 'a ' }, { tipo: 'italico', filhos: [{ tipo: 'texto', texto: 'b' }] }]);
  assert.deepEqual(pedacosInline('fim **', { aberto: true }), [{ tipo: 'texto', texto: 'fim ' }]);
  assert.deepEqual(pedacosInline('veja [o site](https://exa', { aberto: true }), [{ tipo: 'texto', texto: 'veja [o site](https://exa' }]);
  // sem aberto, nada muda
  assert.deepEqual(pedacosInline('isto é **impor'), [{ tipo: 'texto', texto: 'isto é **impor' }]);
});

test('separarFontes: tira as linhas Fonte: do corpo e devolve cada uma em partes', () => {
  const { corpo, fontes } = separarFontes('O repo tem 3 PRs.\nFonte: Spaces/acme/MEMORY.md\n\nE 2 issues.\nFonte: github (issues.lista)');
  assert.equal(corpo, 'O repo tem 3 PRs.\n\nE 2 issues.');
  assert.deepEqual(fontes, [
    [{ texto: 'Fonte: ' }, { texto: 'Spaces/acme/MEMORY.md', caminho: 'Spaces/acme/MEMORY.md' }],
    [{ texto: 'Fonte: ' }, { texto: 'github (issues.lista)' }],
  ]);
});

test('separarFontes: Fonte: depois de uma frase, na mesma linha, também sai do corpo', () => {
  const { corpo, fontes } = separarFontes('**Mandei "oi" pro Zé.** Fonte: zap_x, aberta pelo `listar`.\n\nQuer que eu guarde?');
  assert.equal(corpo, '**Mandei "oi" pro Zé.**\n\nQuer que eu guarde?');
  assert.deepEqual(fontes, [[{ texto: 'Fonte: ' }, { texto: 'zap_x, aberta pelo `listar`.' }]]);
  // Dentro de código inline, ou sem fim de frase antes, fica no texto.
  assert.equal(separarFontes('Rode `echo ok. Fonte: x` agora.').fontes.length, 0);
});

test('separarFontes: sem fonte, corpo igual e lista vazia', () => {
  assert.deepEqual(separarFontes('Só texto.\n\nVeja a Fonte: MEMORY.md'), { corpo: 'Só texto.\n\nVeja a Fonte: MEMORY.md', fontes: [] });
});

test('separarFontes: linha Fonte: dentro de cerca de código fica no corpo', () => {
  const texto = '```\nFonte: MEMORY.md\n```\nFonte: RULES.md';
  const { corpo, fontes } = separarFontes(texto);
  assert.equal(corpo, '```\nFonte: MEMORY.md\n```');
  assert.equal(fontes.length, 1);
});

// Teste real de 20 dez: "_Parado a pedido._" aparecia com os sublinhados.
test('pedacosInline: _itálico_ com sublinhado vira itálico; dentro de palavra (snake_case, nome_de_arquivo) fica como está', () => {
  assert.deepEqual(pedacosInline('_Parado a pedido._'), [{ tipo: 'italico', filhos: [{ tipo: 'texto', texto: 'Parado a pedido.' }] }]);
  assert.deepEqual(pedacosInline('veja arquivo_de_teste.md e snake_case'), [{ tipo: 'texto', texto: 'veja arquivo_de_teste.md e snake_case' }]);
  assert.deepEqual(pedacosInline('um _dois_ três'), [{ tipo: 'texto', texto: 'um ' }, { tipo: 'italico', filhos: [{ tipo: 'texto', texto: 'dois' }] }, { tipo: 'texto', texto: ' três' }]);
  assert.deepEqual(pedacosInline('ação_ruim_ e __init__'), [{ tipo: 'texto', texto: 'ação_ruim_ e __init__' }]);
});
