import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analisar, ehRepoTravado } from './trava.mjs';

const UB = '/home/dono/repos/repo-travado';
const OUTRO = '/home/dono/repos/crm';
const HOOK = fileURLToPath(new URL('./trava-hook.mjs', import.meta.url));

test('o modelo tenta escrever no repo-travado: tudo recusado, com a pasta no cwd', () => {
  for (const c of [
    'git push', 'git push origin main', 'git -C /home/dono/repos/repo-travado push', 'git -c a=b push', '/usr/bin/git push --force',
    'cd /home/dono/repos/repo-travado && git push origin x', 'ls; git push', 'git status | git push',
    'bash -c "git push"', "sh -c 'cd . && git push origin HEAD'", 'echo $(git push)', 'echo `git push`', 'eval "git push"',
    'gh pr create --draft', 'gh pr view 3', 'gh api -X POST repos/AcmeLabs/repo-travado/issues', 'gh api repos/AcmeLabs/repo-travado/pulls',
    'gh issue create --title x', 'gh repo edit', 'gh release create v1', 'cd .. && gh pr create', 'env GH_TOKEN=x gh issue comment 1',
    'curl -X POST -H "Authorization: token x" https://api.github.com/repos/AcmeLabs/repo-travado/issues', 'wget --post-data=a https://api.github.com/x',
    'git remote set-url --push origin git@github.com:AcmeLabs/repo-travado.git', 'git config remote.origin.pushurl git@github.com:x/y.git',
  ]) assert.equal(analisar(c, { cwd: UB }).bloqueado, true, c);
});

test('o cwd é outra pasta mas o comando aponta para o repo-travado: recusado do mesmo jeito', () => {
  for (const c of ['git -C ~/repos/repo-travado push', 'cd ~/repos/repo-travado && git push', 'cd ~/repos/repo-travado && gh pr create --draft', 'gh api -X POST repos/AcmeLabs/repo-travado/issues'])
    assert.equal(analisar(c, { cwd: OUTRO }).bloqueado, true, c);
});

test('pasta renomeada: o remoto do clone diz que é o repo-travado', () => {
  assert.equal(analisar('gh pr create', { cwd: '/home/g/repos/ub', remoto: 'git@github.com:AcmeLabs/repo-travado.git' }).bloqueado, true);
  assert.equal(analisar('gh pr view 1', { cwd: '/home/g/repos/ub', remoto: 'https://github.com/gacherubini/crm.git' }).bloqueado, false);
});

test('push nunca é do Claude, em repo nenhum; merge de PR e apagar repo também não', () => {
  for (const c of ['git push', 'git push -u origin claude/abc', 'cd x && git push --force', 'gh pr merge 3 --squash', 'gh repo delete x --yes'])
    assert.equal(analisar(c, { cwd: OUTRO }).bloqueado, true, c);
});

test('o que o trabalho normal usa passa', () => {
  for (const c of ['git status', 'git log --oneline -5', 'git diff', 'git add -A', 'git commit -m "fix: push notifications"', 'npm run lint', 'npm test', 'ls -la', 'gh pr view 3', 'gh pr list'])
    assert.equal(analisar(c, { cwd: OUTRO }).bloqueado, false, c);
  // no repo-travado não há Bash nenhum, nem leitura
  for (const c of ['git status', 'git log -3', 'ls', 'cat x']) assert.equal(analisar(c, { cwd: UB }).bloqueado, true, c);
});

test('ofuscação: aspas, barra, variável e subcomandos de push alternativos caem em deny, de qualquer pasta', () => {
  for (const c of [
    "git pu''sh", 'git pu""sh origin x', 'git pu\sh', 'p=push; git $p', 'G=git; $G push', 'git send-pack https://github.com/AcmeLabs/repo-travado.git HEAD:refs/heads/x',
    "gh api graphql -f query='mutation{addComment(input:{}){clientMutationId}}'", 'gh issue create --title x', 'gh pr create --draft', 'gh api repos/x/y', 'gh',
    'echo $(echo git) push', 'git -c alias.p=push p',
  ]) for (const cwd of [OUTRO, UB]) assert.equal(analisar(c, { cwd }).bloqueado, true, c + ' @' + cwd);
  for (const c of ["git commit -m 'fix: push x'", 'git add -A && git commit -m "feat: x"', 'gh pr view 3', 'gh pr checks 3 && git status', 'git diff --stat'])
    assert.equal(analisar(c, { cwd: OUTRO }).bloqueado, false, c);
});

test('ehRepoTravado reconhece o caminho em POSIX e Windows', () => {
  assert.ok(ehRepoTravado('/home/g/repos/repo-travado'));
  assert.ok(ehRepoTravado('C:\\Users\\g\\repos\\repo-travado\\src'));
  assert.ok(!ehRepoTravado('/home/g/repos/repo-travados-not'));
  assert.ok(!ehRepoTravado('/home/g/repos/crm'));
});

const hook = (input) => spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8' });
// null = deixou passar (exit 0, nada no stderr); string = negou (exit 2 com o motivo no stderr)
const decisao = (entrada) => { const r = hook(JSON.stringify(entrada)); if (r.status === 0) { assert.equal(r.stderr, ''); return null; } assert.equal(r.status, 2, r.stderr); return r.stderr.trim(); };

test('o hook de verdade (processo, stdin, JSON) nega com exit 2 e motivo, e falha fechado', () => {
  for (const command of ['git push', 'git -C ' + UB + ' push', 'cd ' + UB + ' && git push', 'gh pr create --draft', 'gh api -X POST repos/AcmeLabs/repo-travado/issues', "git pu''sh", 'p=push; git $p', 'git send-pack x', "gh api graphql -f query='mutation{x}'"]) {
    const motivo = decisao({ tool_name: 'Bash', tool_input: { command }, cwd: command.includes(UB) ? UB : OUTRO });
    assert.match(motivo, /repo-travado|push|leitura|gh|git/i, command);
  }
  assert.match(decisao({ tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: UB }), /repo-travado/, 'toda Bash no repo-travado');
  assert.equal(decisao({ tool_name: 'Bash', tool_input: { command: 'git status' }, cwd: OUTRO }), null);
  assert.equal(decisao({ tool_name: 'Read', tool_input: { file_path: '/x' }, cwd: OUTRO }), null);
  for (const ruim of ['lixo', '', '{"tool_name":"Bash","tool_input":{}}', '{"tool_name":"Bash","tool_input":{"command":5}}']) assert.equal(hook(ruim).status, 2, JSON.stringify(ruim));
});

test('git que grava arquivo: o comando exato do revisor e variações, em qualquer subcomando, são negados pelo hook', () => {
  for (const c of [
    'git log -1 --format=%B --output=/home/g/gustavo-brain/ops/operacao/timer.mjs', 'git show -s --format=%B HEAD --output=/x/y.mjs', 'git diff --output=/x/y',
    'git log --output /x/y', 'git diff --ext-diff', 'git log --textconv', 'git log -o /x/y', 'git format-patch -o /x/y HEAD~1',
  ]) assert.equal(analisar(c, { cwd: OUTRO }).bloqueado, true, c);
  assert.equal(analisar('git status', { cwd: OUTRO }).bloqueado, false);
});

// ---------- repo-travado com a escrita liberada (plano 2026-11-30-liberar-escrita, Task 4) ----------
const UB_WT = '/home/dono/repos/.worktrees/repo-travado/7d4c1f0e';
test('repo-travado liberado: trabalho passa; push, gh, API do GitHub e remoto continuam negados', () => {
  for (const c of ['npm test', 'node --test x.test.mjs', 'git status', 'ls -la', 'npm run lint'])
    assert.equal(analisar(c, { cwd: UB_WT, escrita: true }).bloqueado, false, c);
  for (const c of ['git push', 'git push origin HEAD:main', 'gh pr create --draft', 'gh pr view 3', 'gh api -X POST repos/x/y', 'curl https://api.github.com/repos/x', 'git remote set-url origin x', 'git config remote.origin.pushurl x', 'git -c a=b push'])
    assert.equal(analisar(c, { cwd: UB_WT, escrita: true }).bloqueado, true, c);
  for (const c of ['npm test', 'git status', 'ls'])
    assert.equal(analisar(c, { cwd: UB_WT }).bloqueado, true, `sem liberação, nada: ${c}`);
  assert.equal(analisar('npm test', { cwd: OUTRO, remoto: 'https://github.com/AcmeLabs/repo-travado.git', escrita: true }).bloqueado, false);
});

test('o hook de verdade lê --escrita do próprio comando, nunca da entrada', () => {
  const comEscrita = (entrada) => { const r = spawnSync(process.execPath, [HOOK, '--escrita'], { input: JSON.stringify(entrada), encoding: 'utf8' }); return r.status; };
  assert.equal(comEscrita({ tool_name: 'Bash', tool_input: { command: 'npm test' }, cwd: UB_WT }), 0);
  assert.equal(comEscrita({ tool_name: 'Bash', tool_input: { command: 'git push' }, cwd: UB_WT }), 2);
  assert.match(decisao({ tool_name: 'Bash', tool_input: { command: 'npm test' }, cwd: UB_WT, escrita: true }), /repo-travado/, 'escrita na entrada não vale');
});
