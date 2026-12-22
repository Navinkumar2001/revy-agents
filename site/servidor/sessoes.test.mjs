import test from 'node:test';
import assert from 'node:assert/strict';
import { linkSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarSessoes } from './sessoes.mjs';

test('a sessão sobrevive ao reinício, e gravar outra troca o arquivo sem escrever por cima', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'sessoes-')), arquivo = join(pasta, 'sessoes.json');
  const validade = Date.now() + 60_000;
  criarSessoes(arquivo).set('um', { pessoa: 'ana', validade });
  const antes = readFileSync(arquivo, 'utf8');
  linkSync(arquivo, join(pasta, 'antes.json'));
  criarSessoes(arquivo).set('dois', { pessoa: 'bia', validade });
  assert.equal(readFileSync(join(pasta, 'antes.json'), 'utf8'), antes);
  const depois = criarSessoes(arquivo);
  assert.deepEqual([depois.get('um').pessoa, depois.get('dois').pessoa], ['ana', 'bia']);
  if (process.platform !== 'win32') assert.equal(statSync(arquivo).mode & 0o777, 0o600);
});
