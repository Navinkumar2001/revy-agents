import test from 'node:test';
import assert from 'node:assert/strict';
import { pararEscoposOrfaos } from './escopos.mjs';

const CG_PAINEL = '0::/user.slice/user-1000.slice/user@1000.service/app.slice/brain-painel.service\n';
const CG_SCOPE = '0::/user.slice/user-1000.slice/user@1000.service/app.slice/brain-claude-abc.scope\n';
const CG_SESSAO = '0::/user.slice/user-1000.slice/session-3.scope\n';

function falso(respostas) {
  const chamadas = [];
  const opcoesDe = [];
  const executar = (cmd, args, opcoes) => {
    chamadas.push([cmd, ...args]);
    opcoesDe.push(opcoes);
    return respostas(cmd, args);
  };
  return { chamadas, opcoesDe, executar };
}
const base = (executar, extra = {}) => ({ plataforma: 'linux', temSystemdRun: true, executar, cgroup: () => CG_PAINEL, ...extra });

test('no serviço do painel: um stop só com todos os brain-claude-* e teto de 30 s', () => {
  const { chamadas, opcoesDe, executar } = falso((_c, args) => args.includes('list-units')
    ? { status: 0, stdout: 'brain-claude-aaa.scope loaded active running x\n\nbrain-claude-bbb.scope loaded active running y\nfora.scope loaded active running z\n' }
    : { status: 0, stdout: '' });
  const r = pararEscoposOrfaos(base(executar));
  assert.deepEqual(r, { parados: 2 });
  assert.deepEqual(chamadas[0], ['systemctl', '--user', 'list-units', '--type=scope', '--plain', '--no-legend', 'brain-claude-*']);
  assert.equal(chamadas.length, 2);
  assert.deepEqual(chamadas[1], ['systemctl', '--user', 'stop', 'brain-claude-aaa.scope', 'brain-claude-bbb.scope']);
  assert.equal(opcoesDe[1].timeout, 30_000);
});

test('cgroup de um scope brain-claude-* ou de uma sessão: nenhuma chamada', () => {
  for (const cg of [CG_SCOPE, CG_SESSAO]) {
    const { chamadas, executar } = falso(() => ({ status: 0, stdout: 'brain-claude-a.scope loaded\n' }));
    const r = pararEscoposOrfaos(base(executar, { cgroup: () => cg }));
    assert.deepEqual(r, { parados: 0, pulado: 'fora do serviço do painel' });
    assert.equal(chamadas.length, 0);
  }
});

test('cgroup ilegível: nenhuma chamada', () => {
  const { chamadas, executar } = falso(() => ({ status: 0, stdout: '' }));
  const r = pararEscoposOrfaos(base(executar, { cgroup: () => { throw new Error('sem /proc'); } }));
  assert.equal(r.parados, 0);
  assert.equal(chamadas.length, 0);
});

test('prefixo próprio exige /<prefixo>painel.service', () => {
  const { chamadas, executar } = falso((_c, args) => args.includes('list-units')
    ? { status: 0, stdout: 'brain-claude-a.scope loaded\n' }
    : { status: 0, stdout: '' });
  assert.equal(pararEscoposOrfaos(base(executar, { prefixoUnits: 'cli-' })).pulado, 'fora do serviço do painel');
  assert.equal(chamadas.length, 0);
  const cg = '0::/user.slice/user@1000.service/app.slice/cli-painel.service\n';
  assert.deepEqual(pararEscoposOrfaos(base(executar, { prefixoUnits: 'cli-', cgroup: () => cg })), { parados: 1 });
  assert.equal(chamadas.length, 2);
});

test('fora do linux não chama nada', () => {
  const { chamadas, executar } = falso(() => ({ status: 0, stdout: '' }));
  assert.deepEqual(pararEscoposOrfaos(base(executar, { plataforma: 'win32' })), { parados: 0 });
  assert.equal(chamadas.length, 0);
});

test('sem systemd-run não chama nada', () => {
  const { chamadas, executar } = falso(() => ({ status: 0, stdout: '' }));
  assert.deepEqual(pararEscoposOrfaos(base(executar, { temSystemdRun: false })), { parados: 0 });
  assert.equal(chamadas.length, 0);
});

test('status 1 ou exceção devolve 0 sem lançar', () => {
  assert.deepEqual(pararEscoposOrfaos(base(() => ({ status: 1, stdout: '' }))), { parados: 0 });
  assert.deepEqual(pararEscoposOrfaos(base(() => { throw new Error('x'); })), { parados: 0 });
});

test('stop com falha não conta', () => {
  const { executar } = falso((_c, args) => args.includes('list-units')
    ? { status: 0, stdout: 'brain-claude-a.scope loaded\n' }
    : { status: 1, stdout: '' });
  assert.deepEqual(pararEscoposOrfaos(base(executar)), { parados: 0 });
});
