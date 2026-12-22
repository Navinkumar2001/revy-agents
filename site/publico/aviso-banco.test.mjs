import test from 'node:test';
import assert from 'node:assert/strict';
import { textoDoBanco } from './aviso-banco.mjs';

test('só o banco fora do ar tem aviso; o comando aparece quando o servidor manda um', () => {
  for (const r of [undefined, {}, { banco: 'ok' }, { banco: 'sem' }]) assert.equal(textoDoBanco(r), null);
  assert.equal(textoDoBanco({ banco: 'fora' }).comando, undefined);
  assert.match(textoDoBanco({ banco: 'fora' }).titulo, /fora do ar/);
  assert.equal(textoDoBanco({ banco: 'fora', comando: 'docker compose up -d' }).comando, 'docker compose up -d');
});
