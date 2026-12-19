import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_AGENTES, PREFIXO, VERSAO, guardarConversaCedo, juntarGuardado, lerConversaCedo } from './conversa-guardada.mjs';

const armazem = () => {
  const m = new Map();
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
};
const comSessao = (marca) => { globalThis.document = { cookie: marca ? `x=1; painel_vista=${marca}` : '' }; };

test('juntarGuardado: junta a parte ao agente, marca a hora e fica só com os mais recentes', () => {
  let g = null;
  for (let i = 0; i < MAX_AGENTES + 2; i++) g = juntarGuardado(g, `a${i}`, { hist: `<li>${i}</li>` }, 1000 + i);
  assert.equal(g.v, VERSAO);
  assert.equal(Object.keys(g.agentes).length, MAX_AGENTES);
  assert.ok(!('a0' in g.agentes) && !('a1' in g.agentes));
  g = juntarGuardado(g, 'a5', { cabeca: 'c' }, 5000);
  assert.deepEqual(g.agentes.a5, { hist: '<li>5</li>', cabeca: 'c', em: 5000 });
});

test('juntarGuardado: guardado de outra versão é descartado', () => {
  assert.deepEqual(juntarGuardado({ v: 0, agentes: { velho: {} } }, 'novo', { hist: '' }, 1), { v: VERSAO, agentes: { novo: { hist: '', em: 1 } } });
});

test('guardar e ler: por sessão; a sessão nova apaga a da outra, e sem sessão nada é guardado', () => {
  const a = armazem();
  comSessao(null); guardarConversaCedo('dev', { hist: 'x' }, a); assert.equal(a.length, 0);
  comSessao('s1'); guardarConversaCedo('dev', { hist: 'x', esteira: true }, a);
  assert.equal(lerConversaCedo('dev', a).esteira, true);
  a.setItem('outra-coisa', '1');
  comSessao('s2'); assert.equal(lerConversaCedo('dev', a), null, 'outra sessão não lê o guardado da primeira');
  guardarConversaCedo('dev', { hist: 'y' }, a);
  assert.equal(a.getItem(PREFIXO + 's1'), null);
  assert.equal(a.getItem('outra-coisa'), '1');
  assert.equal(lerConversaCedo('dev', a).hist, 'y');
  delete globalThis.document;
});
