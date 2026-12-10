import test from 'node:test';
import assert from 'node:assert/strict';
import { pararEscoposOrfaos } from './escopos.mjs';

function falso(respostas) {
  const chamadas = [];
  const executar = (cmd, args) => {
    chamadas.push([cmd, ...args]);
    return respostas(cmd, args);
  };
  return { chamadas, executar };
}

test('para cada scope brain-claude-* listado', () => {
  const { chamadas, executar } = falso((_c, args) => args.includes('list-units')
    ? { status: 0, stdout: 'brain-claude-aaa.scope loaded active running x\n\nbrain-claude-bbb.scope loaded active running y\nfora.scope loaded active running z\n' }
    : { status: 0, stdout: '' });
  const r = pararEscoposOrfaos({ plataforma: 'linux', temSystemdRun: true, executar });
  assert.deepEqual(r, { parados: 2 });
  const stops = chamadas.filter((c) => c.includes('stop'));
  assert.deepEqual(stops.map((c) => c.at(-1)), ['brain-claude-aaa.scope', 'brain-claude-bbb.scope']);
  assert.equal(chamadas[0][0], 'systemctl');
});

test('fora do linux não chama nada', () => {
  const { chamadas, executar } = falso(() => ({ status: 0, stdout: '' }));
  assert.deepEqual(pararEscoposOrfaos({ plataforma: 'win32', temSystemdRun: true, executar }), { parados: 0 });
  assert.equal(chamadas.length, 0);
});

test('sem systemd-run não chama nada', () => {
  const { chamadas, executar } = falso(() => ({ status: 0, stdout: '' }));
  assert.deepEqual(pararEscoposOrfaos({ plataforma: 'linux', temSystemdRun: false, executar }), { parados: 0 });
  assert.equal(chamadas.length, 0);
});

test('status 1 ou exceção devolve 0 sem lançar', () => {
  assert.deepEqual(pararEscoposOrfaos({ plataforma: 'linux', temSystemdRun: true, executar: () => ({ status: 1, stdout: '' }) }), { parados: 0 });
  assert.deepEqual(pararEscoposOrfaos({ plataforma: 'linux', temSystemdRun: true, executar: () => { throw new Error('x'); } }), { parados: 0 });
});

test('stop com falha não conta', () => {
  const { executar } = falso((_c, args) => args.includes('list-units')
    ? { status: 0, stdout: 'brain-claude-a.scope loaded\n' }
    : { status: 1, stdout: '' });
  assert.deepEqual(pararEscoposOrfaos({ plataforma: 'linux', temSystemdRun: true, executar }), { parados: 0 });
});
