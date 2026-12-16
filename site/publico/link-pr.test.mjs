import test from 'node:test';
import assert from 'node:assert/strict';
import { linkDaPR } from './link-pr.mjs';

test('linkDaPR monta https://github.com/<owner>/<repo>/pull/<n> só de repositório e número válidos', () => {
  assert.equal(linkDaPR('acme/app', 7), 'https://github.com/acme/app/pull/7');
  assert.equal(linkDaPR('Acme-Co/app.web_2', 1234), 'https://github.com/Acme-Co/app.web_2/pull/1234');
  for (const slug of ['acme', 'acme/app/x', '../app', 'acme/..', 'acme/.', '-acme/app', 'acme/a b', 'acme/a?b', 'acme/a#b', 'evil.com/app', 'https://evil.com/a/b', 'acme/app\n', '', null, undefined, 7]) {
    assert.equal(linkDaPR(slug, 7), null, String(slug));
  }
  for (const n of [0, -1, 1.5, '7', NaN, Infinity, 2 ** 53, null, undefined]) assert.equal(linkDaPR('acme/app', n), null, String(n));
});
