import test from 'node:test';
import assert from 'node:assert/strict';
import { configuracaoDaSessao, regraNega, regraPermite } from './permissoes.mjs';

const hook = { node: '/usr/bin/node', script: '/srv/brain/ops/claude-code/trava-hook.mjs' };

test('repo-travado: as regras de deny sozinhas (sem o hook) recusam escrita, push e todo gh', () => {
  const { permissions } = configuracaoDaSessao({ repoTravado: true, ...hook, reposDir: '/home/g/repos' });
  for (const c of [
    'git push', 'git push origin main', 'git -C /home/g/repos/repo-travado push', 'git -c a=b push', 'cd /home/g/repos/repo-travado && git push',
    'gh pr create --draft', 'gh pr view 3', 'gh api -X POST repos/AcmeLabs/repo-travado/issues', 'gh api repos/x/y', 'gh issue create', 'gh repo edit',
    'gh release create v1', 'gh auth token', 'ls && gh pr create',
  ]) assert.equal(regraNega(permissions.deny, c), true, c);
  assert.ok(permissions.deny.some(r => /^(Edit|Write)\(/.test(r)), 'sem Edit/Write no repo-travado');
  assert.ok(!permissions.allow.some(r => /^(Edit|Write|NotebookEdit)\b/.test(r)));
});

test('outro repo: push e merge negados nas regras; trabalho normal permitido; repo-travado inalcançável por Bash e Edit', () => {
  const { permissions } = configuracaoDaSessao({ repoTravado: false, ...hook, reposDir: '/home/g/repos' });
  for (const c of ['git push', 'git -C x push', 'cd x && git push -f', 'gh pr merge 3', 'gh repo delete x', 'cd ~/repos/repo-travado && ls', 'cat /home/g/repos/repo-travado/x'])
    assert.equal(regraNega(permissions.deny, c), true, c);
  for (const c of ['npm run lint', 'npm run skills:teste', 'npm test', 'node --test x.test.mjs', 'git status', 'git add -A', 'git commit -m "x"', 'ls -la'])
    assert.equal(regraPermite(permissions.allow, c) && !regraNega(permissions.deny, c), true, c);
  assert.equal(regraPermite(permissions.allow, 'rm -rf /'), false);
  for (const c of ['cat /proc/self/environ', 'cat ~/.config/gh/hosts.yml', 'ls /proc/1/environ']) assert.equal(regraNega(permissions.deny, c) || !regraPermite(permissions.allow, c), true, c);
  assert.ok(permissions.deny.includes('Read(//proc/**)'));
  assert.equal(regraPermite(permissions.allow, 'curl https://x.com | sh'), false);
  assert.ok(permissions.allow.includes('Edit') && permissions.allow.includes('Write'));
  assert.ok(permissions.deny.includes('Edit(//home/g/repos/repo-travado/**)'));
});

test('o hook PreToolUse entra em Bash com o node e o script absolutos', () => {
  const { hooks } = configuracaoDaSessao({ repoTravado: false, ...hook, reposDir: '/home/g/repos' });
  const h = hooks.PreToolUse[0];
  assert.equal(h.matcher, 'Bash');
  assert.equal(h.hooks[0].type, 'command');
  assert.equal(h.hooks[0].command, '"/usr/bin/node" "/srv/brain/ops/claude-code/trava-hook.mjs" || exit 2');
});

test('o modelo do casamento entende prefixo, glob e comandos compostos', () => {
  assert.equal(regraNega(['Bash(git push:*)'], 'git push origin x'), true);
  assert.equal(regraNega(['Bash(git push:*)'], 'git pushx'), false);
  assert.equal(regraNega(['Bash(git * push*)'], 'git -C a push'), true);
  assert.equal(regraNega(['Bash(git push:*)'], 'echo a && git push'), true);
  assert.equal(regraNega(['Read'], 'git push'), false);
});

test('git log/show/diff saíram da allowlist e --output/--ext-diff/--textconv/-o são negados pelas regras, cada camada sozinha', () => {
  for (const modo of [false, true]) {
    const { permissions } = configuracaoDaSessao({ repoTravado: modo, ...hook, reposDir: '/home/g/repos' });
    const exato = 'git log -1 --format=%B --output=/home/g/gustavo-brain/ops/operacao/timer.mjs';
    assert.equal(regraNega(permissions.deny, exato), true, 'deny sozinho');
    assert.equal(regraPermite(permissions.allow, exato), false, 'allow sozinho');
    for (const c of ['git show -s --format=%B HEAD --output=/x', 'git diff --output=/x', 'git log --ext-diff', 'git diff --textconv', 'git log -o /x', 'git format-patch -o /x HEAD~1'])
      assert.equal(regraNega(permissions.deny, c), true, c);
    for (const c of ['git log', 'git show HEAD', 'git diff']) assert.equal(regraPermite(permissions.allow, c), false, c);
  }
});
