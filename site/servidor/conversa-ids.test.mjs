import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Todo $('id') do conversa.js precisa existir no conversa.html: um id que sumiu do HTML vira null
// e derruba a função no meio (22 out 2026: "Nova conversa" trocava o id sem limpar a tela).
test('conversa.js só pede ids que existem no conversa.html', () => {
  const js = readFileSync(new URL('../publico/conversa.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../publico/conversa.html', import.meta.url), 'utf8');
  const noHtml = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
  const pedidos = new Set([...js.matchAll(/\$\('([^']+)'\)/g)].map(m => m[1]));
  assert.deepEqual([...pedidos].filter(id => !noHtml.has(id)), []);
});
