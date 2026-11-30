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
  assert.equal(analisar('git status', { cwd: UB }).bloqueado, false);
  assert.equal(analisar('git log -3', { cwd: UB }).bloqueado, false);
});

test('ehRepoTravado reconhece o caminho em POSIX e Windows', () => {
  assert.ok(ehRepoTravado('/home/g/repos/repo-travado'));
  assert.ok(ehRepoTravado('C:\\Users\\g\\repos\\repo-travado\\src'));
  assert.ok(!ehRepoTravado('/home/g/repos/repo-travados-not'));
  assert.ok(!ehRepoTravado('/home/g/repos/crm'));
});

const hook = (input) => spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8' });
const decisao = (entrada) => { const r = hook(JSON.stringify(entrada)); assert.equal(r.status, 0, r.stderr); return r.stdout.trim() ? JSON.parse(r.stdout) : null; };

test('o hook de verdade (processo, stdin, JSON) nega na camada dele', () => {
  for (const command of ['git push', 'git -C ' + UB + ' push', 'cd ' + UB + ' && git push', 'gh pr create --draft', 'gh api -X POST repos/AcmeLabs/repo-travado/issues']) {
    const s = decisao({ tool_name: 'Bash', tool_input: { command }, cwd: UB });
    assert.equal(s.hookSpecificOutput.hookEventName, 'PreToolUse');
    assert.equal(s.hookSpecificOutput.permissionDecision, 'deny', command);
    assert.match(s.hookSpecificOutput.permissionDecisionReason, /repo-travado|push|leitura/i);
  }
  assert.equal(decisao({ tool_name: 'Bash', tool_input: { command: 'git status' }, cwd: OUTRO }), null);
  assert.equal(decisao({ tool_name: 'Read', tool_input: { file_path: '/x' }, cwd: OUTRO }), null);
  assert.equal(JSON.parse(hook('lixo').stdout).hookSpecificOutput.permissionDecision, 'deny', 'entrada ilegível nega');
});
