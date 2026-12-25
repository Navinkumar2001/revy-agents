import test from 'node:test';
import assert from 'node:assert/strict';
import { logoDe } from './marcas.mjs';

for (const id of ['github', 'whatsapp']) {
  test(`logoDe: o logo de ${id} é decorativo e contém um SVG`, () => {
    const html = logoDe(id);
    assert.match(html, /^<span\b[^>]*>\s*<svg\b[^>]*>[\s\S]+<\/svg>\s*<\/span>$/);
    assert.match(html, new RegExp(`^<span\\b[^>]* data-marca="${id}"`));
    assert.match(html, /^<span\b[^>]* aria-hidden="true"/);
  });
}

test('logoDe: uma conexão desconhecida não gera marcação', () => {
  assert.equal(logoDe('desconhecida'), '');
});
