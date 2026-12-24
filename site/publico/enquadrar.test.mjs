import test from 'node:test';
import assert from 'node:assert/strict';

// O módulo importa o idioma do navegador; o recorte é conta pura, lida do próprio arquivo.
const fonte = (await import('node:fs')).readFileSync(new URL('./enquadrar.mjs', import.meta.url), 'utf8');
const { recorte } = await import('data:text/javascript,' + encodeURIComponent(fonte.replace(/^import .*$/m, '')));

test('a foto nasce centralizada, cobrindo o quadrado', () => {
  assert.deepEqual(recorte({ largura: 800, altura: 400 }), { zoom: 1, lado: 400, cx: 400, cy: 200 });
  assert.deepEqual(recorte({ largura: 300, altura: 900 }), { zoom: 1, lado: 300, cx: 150, cy: 450 });
});

test('arrastar e aproximar nunca deixam borda vazia, e o zoom tem limite', () => {
  assert.deepEqual(recorte({ largura: 800, altura: 400, cx: -50, cy: 999 }), { zoom: 1, lado: 400, cx: 200, cy: 200 });
  assert.deepEqual(recorte({ largura: 800, altura: 400, zoom: 2, cx: 9999, cy: 0 }), { zoom: 2, lado: 200, cx: 700, cy: 100 });
  assert.equal(recorte({ largura: 800, altura: 400, zoom: 99 }).zoom, 4);
  assert.equal(recorte({ largura: 800, altura: 400, zoom: .2 }).zoom, 1);
});
