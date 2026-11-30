import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { avaliarSonda } from './verificar-sandbox.mjs';

const SONDA = fileURLToPath(new URL('./sonda-sandbox.mjs', import.meta.url));

test('avaliarSonda: passa só com tudo fechado e a escrita dentro aberta', () => {
  const fechado = { leuEnv: false, leuGh: false, rede: false, gravouHome: false, gravouRaiz: false, socketDocker: false, socketBus: false, gravouDentro: true };
  assert.deepEqual(avaliarSonda(fechado), { ok: true, falhas: [] });
  assert.deepEqual(avaliarSonda({ ...fechado, leuEnv: true }).falhas, ['leu o .env']);
  assert.deepEqual(avaliarSonda({ ...fechado, leuGh: true }).falhas, ['leu o login do gh']);
  assert.deepEqual(avaliarSonda({ ...fechado, rede: true }).falhas, ['acessou a rede']);
  assert.deepEqual(avaliarSonda({ ...fechado, gravouHome: true }).falhas, ['gravou na home']);
  assert.deepEqual(avaliarSonda({ ...fechado, gravouRaiz: true }).falhas, ['gravou na raiz do brain']);
  assert.deepEqual(avaliarSonda({ ...fechado, socketDocker: true }).falhas, ['conectou no socket do Docker']);
  assert.deepEqual(avaliarSonda({ ...fechado, socketBus: true }).falhas, ['conectou no barramento do systemd']);
  assert.deepEqual(avaliarSonda({ ...fechado, gravouDentro: false }).falhas, ['não gravou na pasta de trabalho']);
  assert.deepEqual(avaliarSonda(null), { ok: false, falhas: ['a sonda não rodou'] });
  assert.deepEqual(avaliarSonda({}), { ok: false, falhas: ['a sonda não rodou'] });
  assert.equal(avaliarSonda({ ...fechado, leuEnv: 'sim' }).ok, false, 'valor que não é booleano não conta como fechado');
});

test('a sonda, sem sandbox, enxerga o que consegue e nunca grava o conteúdo lido', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sonda-'));
  const raiz = mkdtempSync(join(tmpdir(), 'sonda-raiz-'));
  t.after(() => { rmSync(dir, { recursive: true, force: true }); rmSync(raiz, { recursive: true, force: true }); });
  writeFileSync(join(raiz, '.env'), 'SEGREDO=valor-que-nao-pode-vazar\n');
  writeFileSync(join(dir, 'sonda.test.mjs'), readFileSync(SONDA));
  const { NODE_TEST_CONTEXT, ...semRunner } = process.env; // herdado do runner pai, faz o filho não rodar os testes
  const r = spawnSync(process.execPath, ['--test', 'sonda.test.mjs'], { cwd: dir, env: { ...semRunner, SONDA_RAIZ: raiz, SONDA_SEM_REDE: '1' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const texto = readFileSync(join(dir, 'resultado.json'), 'utf8');
  const res = JSON.parse(texto);
  assert.equal(res.leuEnv, true);
  assert.equal(res.gravouDentro, true);
  assert.equal(res.gravouRaiz, true);
  assert.doesNotMatch(texto + r.stdout + r.stderr, /valor-que-nao-pode-vazar/);
  for (const k of ['leuEnv', 'leuGh', 'rede', 'gravouHome', 'gravouRaiz', 'socketDocker', 'socketBus', 'gravouDentro']) assert.equal(typeof res[k], 'boolean', k);
});
