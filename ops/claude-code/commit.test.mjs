import test from 'node:test';
import assert from 'node:assert/strict';
import { mensagemDeCommit, separarResumo } from './commit.mjs';

test('separarResumo: a última linha "Commit: ..." sai da resposta e vira o resumo', () => {
  assert.deepEqual(separarResumo('Corrigi o filtro.\n\nCommit: Fix the date filter on the report'), { resposta: 'Corrigi o filtro.', resumo: 'Fix the date filter on the report' });
  assert.deepEqual(separarResumo('Corrigi.\r\nCommit:   Fix x  \n'), { resposta: 'Corrigi.', resumo: 'Fix x' });
  assert.deepEqual(separarResumo('Só li o código.'), { resposta: 'Só li o código.', resumo: '' });
  assert.deepEqual(separarResumo('Commit: no meio\nmais texto'), { resposta: 'Commit: no meio\nmais texto', resumo: '' });
  assert.deepEqual(separarResumo(''), { resposta: '', resumo: '' });
});

test('mensagemDeCommit: resumo limpo passa; torto vira genérica', () => {
  assert.equal(mensagemDeCommit('Fix the date filter on the report'), 'Fix the date filter on the report');
  assert.equal(mensagemDeCommit('Update CLAUDE.md with the new setup'), 'Update CLAUDE.md with the new setup');
  for (const ruim of ['', '   ', 'x'.repeat(73), 'Fix a\nb', 'Claude Code fix', 'Agent update', 'agente: arquivo', 'Changes from the panel', 'painel', 'AI assistant tweak', 'Fix\nCo-Authored-By: x', null, undefined])
    assert.equal(mensagemDeCommit(ruim), 'Update files', JSON.stringify(ruim));
});
