import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// tema.js é script clássico no <head>: roda num contexto com documento, localStorage e botões de mentira.
const CODIGO = readFileSync(new URL('./tema.js', import.meta.url), 'utf8');

function botao(passo) {
  return { dataset: { tamanho: String(passo) }, disabled: false, textContent: '', atributos: {}, setAttribute(n, v) { this.atributos[n] = v; }, closest(s) { return s === '[data-tamanho]' ? this : null; } };
}

function abrir(guardado, barra, { largura = 1920, fina } = {}) {
  const guardados = new Map([...(guardado === undefined ? [] : [['revy-tamanho', guardado]]), ...(barra === undefined ? [] : [['revy-barra', barra]])]);
  const classes = new Set();
  const props = new Map(), ouvintes = {};
  const botoes = [botao(-1), botao(0), botao(1)];
  const aviso = { textContent: '' };
  const document = {
    currentScript: { dataset: fina ? { barraFina: String(fina) } : {} },
    documentElement: { dataset: {}, style: { setProperty: (n, v) => props.set(n, v) }, classList: { toggle: (c, sim) => (sim ? classes.add(c) : classes.delete(c)) } },
    readyState: 'complete',
    addEventListener: (tipo, f) => { ouvintes[tipo] = f; },
    querySelectorAll: (s) => (s === '[data-tamanho]' ? botoes : []),
    querySelector: (s) => (s === '[data-tamanho-aviso]' ? aviso : null),
  };
  const localStorage = { getItem: (k) => guardados.get(k) ?? null, setItem: (k, v) => guardados.set(k, String(v)) };
  runInNewContext(CODIGO, { document, localStorage, innerWidth: largura, dispatchEvent: () => {}, Event: class {} });
  const clicar = (passo) => ouvintes.click({ target: { closest: (s) => (s === '[data-tamanho]' ? botoes[passo + 1] : null) } });
  return { fs: () => props.get('--fs'), guardado: () => guardados.get('revy-tamanho'), botoes, aviso, clicar, classes };
}

test('sem escolha guardada, o texto abre em 17px, maior que os 15 de antes', () => {
  const p = abrir();
  assert.equal(p.fs(), '17px');
  assert.equal(p.botoes[1].textContent, '100%');
});

test('o tamanho guardado volta ao abrir; valor fora da lista vale o padrão', () => {
  assert.equal(abrir('20').fs(), '20px');
  assert.equal(abrir('19').fs(), '17px');
  assert.equal(abrir('lixo').fs(), '17px');
});

test('A+ e A- andam pelos passos, param nos limites e o do meio volta ao padrão', () => {
  const p = abrir('20');
  p.clicar(1);
  assert.equal(p.fs(), '22px');
  assert.equal(p.guardado(), '22');
  assert.equal(p.botoes[2].disabled, true, 'A+ desliga no máximo');
  p.clicar(1);
  assert.equal(p.fs(), '22px');
  assert.equal(p.botoes[1].textContent, '129%');
  assert.equal(p.aviso.textContent, 'Texto em 129%');
  p.clicar(0);
  assert.equal(p.fs(), '17px');
  for (let i = 0; i < 5; i++) p.clicar(-1);
  assert.equal(p.fs(), '15px');
  assert.equal(p.botoes[0].disabled, true, 'A- desliga no mínimo');
  assert.equal(p.botoes[2].disabled, false);
});

test('a barra lateral recolhida volta recolhida antes da primeira pintura; sem escolha, aberta', () => {
  assert.ok(abrir(undefined, 'fechada').classes.has('sb-fechada'));
  assert.ok(!abrir().classes.has('sb-fechada'));
  assert.ok(!abrir(undefined, 'aberta').classes.has('sb-fechada'));
  // A página que pede largura abre com ela recolhida em tela estreita, a não ser que a pessoa a tenha aberto.
  const quadro = (barra, largura) => abrir(undefined, barra, { largura, fina: 1500 }).classes.has('sb-fechada');
  assert.deepEqual([quadro(undefined, 1440), quadro('aberta', 1440), quadro(undefined, 1635), quadro('fechada', 1635)], [true, false, false, true]);
});
