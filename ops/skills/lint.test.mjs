import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lint } from './lint.mjs';
import { raizDoMotor } from '../comum/raizes.mjs';

const achadosDaMemoria = (r) => r.categorias.find((c) => c.id === 'memoria').achados;

const caminhos = (r) => r.categorias.find((c) => c.id === 'caminhos').achados.map((a) => a.mensagem);

test('citação de estado/ não conta como caminho que não existe (estado vive fora do git e fora da worktree)', (t) => {
  const raiz = mkdtempSync(join(tmpdir(), 'lint-'));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  writeFileSync(join(raiz, 'nota.md'), 'Veja `estado/emails-recrutamento.json` e `docs/nao-existe.md`.\n');
  const msgs = caminhos(lint(raiz));
  assert.ok(!msgs.some((m) => m.includes('estado/')));
  assert.ok(msgs.some((m) => m.includes('docs/nao-existe.md')), 'o resto continua conferido');
});

// Workspace de teste sem ops/: o código mora no motor, e a citação a ele não pode virar erro.
function workspaceTempSemOps(t, arquivos) {
  const raiz = mkdtempSync(join(tmpdir(), 'lint-ws-'));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  for (const [rel, texto] of Object.entries(arquivos)) writeFileSync(join(raiz, rel), texto);
  return raiz;
}

test('caminho entre crases que só existe no motor não é erro', (t) => {
  const r = lint(workspaceTempSemOps(t, { 'STACK.md': 'Ver `ops/agente/config.mjs`.' }), { motor: raizDoMotor() });
  assert.deepEqual(caminhos(r).filter((e) => /ops\/agente\/config\.mjs/.test(e)), []);
});

test('memória: linha tipada vale como fato com data; linha sem data ou com texto vazio continua acusada', (t) => {
  const r = lint(workspaceTempSemOps(t, {
    'MEMORY.md': '- 2026-12-01 [prazo · até 2026-12-20 · Gmail "x"]: Entregar (via coleta)\n- sem data\n- 2026-10-11:\n',
  }), { motor: raizDoMotor() });
  const achados = achadosDaMemoria(r);
  assert.deepEqual(achados.map((a) => [a.arquivo, a.linha]), [['MEMORY.md', 2], ['MEMORY.md', 3]]);
  assert.deepEqual(achados.map((a) => a.mensagem), [
    'fato sem data (formato: `- AAAA-MM-DD: fato` ou `- AAAA-MM-DD [tipo · ...]: fato`)',
    'fato sem data (formato: `- AAAA-MM-DD: fato` ou `- AAAA-MM-DD [tipo · ...]: fato`)',
  ]);
});
