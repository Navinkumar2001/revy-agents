import test from 'node:test';
import assert from 'node:assert/strict';
import { passosHtml, trilhoHtml, itensHtml, tempoEmPalavras, SITUACOES } from './passos-trilho.mjs';

const texto = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const PASSOS = [
  { id: 'a', nome: 'Entender', estado: 'feita', ms: 3 * 60_000, link: { chave: 'decisoes', texto: 'Ver as decisões' } },
  { id: 'b', nome: 'Plano', estado: 'feita', ms: 6 * 60_000, link: { chave: 'spec', texto: 'Ver o plano' } },
  { id: 'c', nome: 'Fazer', estado: 'agora', ms: 38 * 60_000 },
  { id: 'd', nome: 'Revisar', estado: 'falta' },
];
const ENTRADA = { passos: PASSOS, situacao: 'trabalhando', rotulo: 'Trabalhando', aberto: false, onde: 'Loja nova' };

test('tempoEmPalavras: minutos, horas e menos de um minuto', () => {
  assert.equal(tempoEmPalavras(38 * 60_000), '38 min');
  assert.equal(tempoEmPalavras(80 * 60_000), '1 h 20 min');
  assert.equal(tempoEmPalavras(60 * 60_000), '1 h');
  assert.equal(tempoEmPalavras(20_000), 'menos de 1 min');
});

test('trilho: um passo por etapa, só o atual leva aria-current="step" e nome de cada um fica no texto', () => {
  const html = trilhoHtml(PASSOS);
  assert.equal(texto(html), 'Entender Plano Fazer Revisar');
  assert.deepEqual(html.match(/aria-current="step"/g), ['aria-current="step"']);
  assert.match(html, /<span class="ps-passo agora" aria-current="step">/);
  assert.doesNotMatch(html, /<button|<ol|<li/, 'dentro do botão só texto em linha');
});

test('trilho: um traço entre cada dois passos, todos iguais, e a situação em texto embaixo do passo atual', () => {
  const html = trilhoHtml(PASSOS, { situacao: 'voce', rotulo: 'Esperando você' });
  assert.equal((html.match(/<span class="ps-traco [a-z]+" aria-hidden="true"><\/span>/g) ?? []).length, 3);
  assert.deepEqual([...html.matchAll(/class="ps-traco (\w+)"/g)].map((m) => m[1]), ['feita', 'feita', 'agora'], 'o traço leva o estado do passo de antes');
  assert.match(html, /<span class="ps-bloco"><span class="ps-txt">Fazer<\/span><span class="ps-sit">Esperando você<\/span><\/span>/);
  assert.doesNotMatch(trilhoHtml(PASSOS, { situacao: 'trabalhando', rotulo: 'Trabalhando' }), /ps-sit|ps-bloco/);
});

test('passo com estado desconhecido ou sem nome fica fora', () => {
  const html = trilhoHtml([{ id: 'x', nome: 'Boa', estado: 'feita' }, { id: 'y', nome: 'Pulada', estado: 'pulada' }, { id: 'z', nome: '', estado: 'falta' }, null, 7]);
  assert.equal(texto(html), 'Boa');
});

test('o botão do trilho: aria-expanded, aria-controls e o nome diz o passo e a situação em texto', () => {
  const html = passosHtml(ENTRADA);
  assert.match(html, /<button type="button" class="ps-abre" aria-expanded="false" aria-controls="passos-lista" aria-label="Passos, 3 de 4: Fazer\. Trabalhando"/);
  assert.match(passosHtml({ ...ENTRADA, aberto: true }), /class="ps-abre" aria-expanded="true"/);
  assert.match(passosHtml({ ...ENTRADA, aberto: true }), /<div class="ps-lista on" id="passos-lista">/);
  assert.match(passosHtml({ ...ENTRADA, id: 'outro' }), /aria-controls="outro-lista"/);
});

test('situação: classe na raiz, e o texto do rótulo vai no botão (fora o trabalhando) e na lista aberta', () => {
  assert.deepEqual(SITUACOES, ['trabalhando', 'voce', 'travou', 'pronto']);
  for (const [situacao, rotulo] of [['voce', 'Esperando você'], ['travou', 'Travou'], ['pronto', 'Pronto']]) {
    const html = passosHtml({ ...ENTRADA, situacao, rotulo });
    assert.match(html, new RegExp(`<div class="ps ps-${situacao}" data-situacao="${situacao}">`));
    assert.match(html, new RegExp(`aria-label="Passos, 3 de 4: Fazer\\. ${rotulo}"`));
    assert.match(html, new RegExp(`<span class="ps-sit">${rotulo}</span>`), 'texto visível, a cor não vai sozinha');
  }
  const trab = passosHtml(ENTRADA);
  assert.match(trab, /class="ps ps-trabalhando"/);
  assert.doesNotMatch(trab.split('ps-lista')[0], /class="ps-sit"/, 'trabalhando não pede texto no botão');
  assert.match(itensHtml(PASSOS, ENTRADA), /<span class="ps-sit">Trabalhando<\/span>/, 'a lista aberta diz a situação do passo atual');
  assert.match(passosHtml({ ...ENTRADA, situacao: null, rotulo: 'Cancelado' }), /class="ps ps-neutra" data-situacao=""/);
  assert.match(passosHtml({ ...ENTRADA, situacao: 'qualquer', rotulo: 'x' }), /class="ps ps-neutra"/);
});

test('sem passo atual (tudo feito) o rótulo vira o texto do fim, em vez de um passo', () => {
  const feitos = PASSOS.map((p) => ({ ...p, estado: 'feita' }));
  const html = passosHtml({ ...ENTRADA, passos: feitos, situacao: 'pronto', rotulo: 'Pronto' });
  assert.doesNotMatch(html, /aria-current/);
  assert.match(html, /<span class="ps-passo ps-fim"><span class="ps-txt">Pronto<\/span><\/span>/);
  assert.match(html, /aria-label="Passos: Pronto"/);
});

test('lista: tempo por passo só quando há ms; sem nenhum ms, a coluna não existe', () => {
  const html = itensHtml(PASSOS, ENTRADA);
  assert.deepEqual([...html.matchAll(/<span class="ps-tempo">([^<]*)<\/span>/g)].map((m) => m[1]), ['3 min', '6 min', '38 min']);
  const sem = itensHtml(PASSOS.map(({ ms, ...p }) => p), ENTRADA);
  assert.doesNotMatch(sem, /ps-tempo/);
  assert.doesNotMatch(itensHtml([{ id: 'a', nome: 'A', estado: 'feita', ms: -4 }, { id: 'b', nome: 'B', estado: 'feita', ms: 'x' }], ENTRADA), /ps-tempo/);
});

test('lista: o link do passo é botão com a chave, aria-expanded pelo linkAberto, e o passo atual leva aria-current', () => {
  const html = itensHtml(PASSOS, { ...ENTRADA, linkAberto: 'spec' });
  assert.match(html, /<button type="button" class="ps-link" data-link="decisoes" aria-expanded="false">Ver as decisões<\/button>/);
  assert.match(html, /<button type="button" class="ps-link" data-link="spec" aria-expanded="true">Ver o plano<\/button>/);
  assert.deepEqual(html.match(/aria-current="step"/g), ['aria-current="step"']);
  assert.equal(texto(html), 'Entender Ver as decisões 3 min Plano Ver o plano 6 min Fazer Trabalhando 38 min Revisar');
});

test('o rodapé da lista diz Em <lugar>, com a dica; sem lugar, a frase dada', () => {
  assert.match(passosHtml(ENTRADA), /<span class="ps-onde">Em Loja nova<\/span>/);
  const html = passosHtml({ ...ENTRADA, onde: { frase: 'Lugar a escolher', dica: 'dono/loja-nova · projeto x' } });
  assert.match(html, /<span class="ps-onde" title="dono\/loja-nova · projeto x">Lugar a escolher<\/span>/);
  assert.doesNotMatch(passosHtml({ ...ENTRADA, onde: undefined }), /ps-onde/);
});

test('tem os encaixes para quem usa a peça (lado, extra, lista, pé) e nenhum botão dentro de botão', () => {
  const html = passosHtml(ENTRADA);
  for (const e of ['lado', 'extra', 'lista', 'pe']) assert.match(html, new RegExp(`data-encaixe="${e}"`));
  const abre = html.match(/<button type="button" class="ps-abre"[\s\S]*?<\/button>/)[0];
  assert.equal((abre.match(/<button/g) ?? []).length, 1);
});

test('texto do modelo ou do agente entra escapado', () => {
  const sujo = '<img src=x onerror=alert(1)>';
  const html = passosHtml({ passos: [{ id: sujo, nome: sujo, estado: 'agora', link: { chave: sujo, texto: sujo } }, { id: 'f', nome: 'ok', estado: 'feita', link: { chave: '"><b>', texto: sujo } }], situacao: 'voce', rotulo: sujo, aberto: false, onde: sujo, id: 'a"b' });
  assert.doesNotMatch(html, /<img|<b>/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('entrada ruim: sem passos válidos, nada', () => {
  for (const ruim of [undefined, null, {}, { passos: [] }, { passos: 'x' }, { passos: [{ nome: 'a', estado: 'pulada' }] }]) assert.equal(passosHtml(ruim), '');
});
