import test from 'node:test';
import assert from 'node:assert/strict';
import { acharPR, conferirPR } from './pr-existente.mjs';

const SLUG = 'AcmeLabs/caixa-de-ferramentas';

test('acharPR: "PR #123", "pr 123", link do mesmo repo; número solto ou link de outro repo não', () => {
  assert.equal(acharPR('na PR #123 corrige x', SLUG), 123);
  assert.equal(acharPR('mexe na pr 45 por favor', SLUG), 45);
  assert.equal(acharPR('pull request #7', SLUG), 7);
  assert.equal(acharPR('olha https://github.com/AcmeLabs/caixa-de-ferramentas/pull/45/files', SLUG), 45);
  assert.equal(acharPR('olha https://github.com/acmelabs/CAIXA-DE-FERRAMENTAS/pull/46', SLUG), 46);
  assert.equal(acharPR('https://github.com/outro/repo/pull/45', SLUG), null);
  assert.equal(acharPR('tem 3 bugs e o #12 é antigo', SLUG), null);
  assert.equal(acharPR('', SLUG), null);
  assert.equal(acharPR('PR #0', SLUG), null);
});

function gh({ pr = {}, login = 'gustavocardoso', protegida = false } = {}) {
  const chamadas = [];
  const base = { state: 'OPEN', author: { login: 'gustavocardoso' }, headRefName: 'feat/x', baseRefName: 'main', isCrossRepository: false, url: 'https://github.com/AcmeLabs/caixa-de-ferramentas/pull/45' };
  const executar = async (cmd, args) => {
    chamadas.push([cmd, ...args]);
    if (args[0] === 'pr' && args[1] === 'view') return { status: 0, stdout: JSON.stringify({ ...base, ...pr }), stderr: '' };
    if (args[0] === 'api' && args[1] === 'user') return { status: 0, stdout: `${login}\n`, stderr: '' };
    if (args[0] === 'api' && /\/branches\//.test(args[1])) return { status: 0, stdout: `${protegida}\n`, stderr: '' };
    return { status: 1, stdout: '', stderr: 'inesperado' };
  };
  return { chamadas, executar };
}

test('conferirPR: só PR aberta, do Gustavo, do próprio repo e com head não protegida', async () => {
  const ok = await conferirPR({ slug: SLUG, numero: 45, ...gh() });
  assert.deepEqual(ok, { ok: true, numero: 45, head: 'feat/x', base: 'main', url: 'https://github.com/AcmeLabs/caixa-de-ferramentas/pull/45' });
  const casos = [
    [gh({ pr: { state: 'CLOSED' } }), /fechada/],
    [gh({ pr: { state: 'MERGED' } }), /mergeada/],
    [gh({ pr: { author: { login: 'outra' } } }), /não é sua/],
    [gh({ login: 'outra-conta' }), /não é sua/],
    [gh({ pr: { isCrossRepository: true } }), /fork/],
    [gh({ pr: { headRefName: 'main' } }), /protegida/],
    [gh({ pr: { headRefName: 'Develop' } }), /protegida/],
    [gh({ pr: { headRefName: 'feat/x', baseRefName: 'feat/x' } }), /protegida/],
    [gh({ protegida: true }), /protegida/],
  ];
  for (const [f, re] of casos) {
    const r = await conferirPR({ slug: SLUG, numero: 45, executar: f.executar });
    assert.equal(r.ok, false); assert.match(r.motivo, re);
  }
  const f = gh();
  await conferirPR({ slug: SLUG, numero: 45, executar: f.executar });
  assert.deepEqual(f.chamadas[0], ['gh', 'pr', 'view', '45', '--repo', SLUG, '--json', 'state,author,headRefName,baseRefName,isCrossRepository,url']);
  const falha = await conferirPR({ slug: SLUG, numero: 45, executar: async () => ({ status: 1, stdout: '', stderr: 'no pull requests found' }) });
  assert.equal(falha.ok, false); assert.match(falha.motivo, /não consegui ler a PR/);
});
