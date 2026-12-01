import test from 'node:test';
import assert from 'node:assert/strict';
import { configuracaoDaSessao, NAVEGADOR_NEGADO, regraNega, regraPermite } from './permissoes.mjs';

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

test('repo-travado liberado: push e merge negados nas regras; trabalho normal permitido; clone inalcançável por Bash e Edit', () => {
  const { permissions } = configuracaoDaSessao({ repoTravado: true, escrita: true, ...hook, reposDir: '/home/g/repos' });
  for (const c of ['git push', 'git -C x push', 'cd x && git push -f', 'gh pr merge 3', 'gh repo delete x'])
    assert.equal(regraNega(permissions.deny, c), true, c);
  for (const c of ['git status', 'git branch --show-current', 'ls -la'])
    assert.equal(regraPermite(permissions.allow, c) && !regraNega(permissions.deny, c), true, c);
  for (const c of ['cat /proc/self/environ', 'cat ~/.config/gh/hosts.yml', 'ls /proc/1/environ']) assert.equal(regraNega(permissions.deny, c) || !regraPermite(permissions.allow, c), true, c);
  assert.ok(permissions.deny.includes('Read(//proc/**)'));
  assert.ok(permissions.allow.includes('Edit') && permissions.allow.includes('Write'));
  assert.ok(permissions.deny.includes('Edit(//home/g/repos/repo-travado/**)'));
});

test('o hook PreToolUse entra em Bash com o node e o script absolutos', () => {
  const { hooks } = configuracaoDaSessao({ repoTravado: true, ...hook, reposDir: '/home/g/repos' });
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

test('liberada fora do repo-travado: Bash livre, sem deny de git e sem hook', () => {
  const s = configuracaoDaSessao({ repoTravado: false, escrita: true, ...hook, reposDir: '/home/g/repos' });
  assert.deepEqual(s.permissions.allow, ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash']);
  assert.equal(s.hooks, undefined);
  assert.equal(s.sandbox, undefined);
  const { allow, deny } = s.permissions;
  const passa = (c) => regraPermite(allow, c) && !regraNega(deny, c);
  for (const c of ['python3 scripts/gerar.py', 'git log --oneline -5', 'npm test', 'systemctl --user status painel', 'cat .env', 'git add -A', 'git commit -m x', 'git push origin x', 'gh pr merge 3', 'rm -rf dist'])
    assert.equal(passa(c), true, c);
  assert.deepEqual(deny, [], 'sem deny: o shell é livre');
});

test('liberada com navegador: soma mcp__navegador__* e nega só as tools perigosas do navegador', () => {
  const s = configuracaoDaSessao({ repoTravado: false, escrita: true, navegador: true, ...hook, reposDir: '/home/g/repos' });
  assert.ok(s.permissions.allow.includes('mcp__navegador__*'));
  assert.ok(s.permissions.allow.includes('Bash'));
  assert.deepEqual(s.permissions.deny.filter((r) => r.startsWith('mcp__')), NAVEGADOR_NEGADO);
});

test('repo-travado continua só lendo e com o hook', () => {
  const c = configuracaoDaSessao({ repoTravado: true, ...hook, reposDir: '/home/g/repos' });
  assert.deepEqual(c.permissions.allow, ['Read', 'Glob', 'Grep']);
  assert.ok(c.permissions.deny.includes('Bash'));
  assert.equal(c.sandbox, undefined);
  assert.equal(c.hooks.PreToolUse[0].hooks[0].command, '"/usr/bin/node" "/srv/brain/ops/claude-code/trava-hook.mjs" || exit 2');
});

test('modo leitura (sem liberação): só Read/Glob/Grep, sem Bash nem escrita; padrão é leitura', () => {
  for (const extra of [{ escrita: false }, {}]) {
    const c = configuracaoDaSessao({ repoTravado: false, ...hook, reposDir: '/home/g/repos', ...extra });
    assert.deepEqual(c.permissions.allow, ['Read', 'Glob', 'Grep']);
    for (const d of ['Bash', 'Edit', 'Write']) assert.ok(c.permissions.deny.includes(d), d);
    assert.equal(c.sandbox, undefined);
  }
});

test('repo-travado liberado: trabalho no allow, hook com --escrita, deny do repo-travado mantido', () => {
  const c = configuracaoDaSessao({ repoTravado: true, escrita: true, ...hook, reposDir: '/home/g/repos' });
  for (const cmd of ['git status', 'ls -la']) assert.equal(regraPermite(c.permissions.allow, cmd) && !regraNega(c.permissions.deny, cmd), true, cmd);
  for (const cmd of ['git push', 'gh pr view 3', 'gh api -X POST x', 'git remote set-url origin x', 'git config remote.origin.pushurl x']) assert.equal(regraNega(c.permissions.deny, cmd), true, cmd);
  assert.ok(c.permissions.allow.includes('Edit') && c.permissions.allow.includes('Write'));
  assert.equal(c.permissions.allow.includes('Bash'), false, 'repo-travado não ganha o shell livre');
  assert.ok(c.permissions.deny.includes('Edit(//home/g/repos/repo-travado/**)'), 'o clone continua intocável');
  assert.equal(c.hooks.PreToolUse[0].hooks[0].command, '"/usr/bin/node" "/srv/brain/ops/claude-code/trava-hook.mjs" --escrita || exit 2');
  const semLiberar = configuracaoDaSessao({ repoTravado: true, ...hook, reposDir: '/home/g/repos' });
  assert.equal(semLiberar.hooks.PreToolUse[0].hooks[0].command, '"/usr/bin/node" "/srv/brain/ops/claude-code/trava-hook.mjs" || exit 2');
});

test('navegador: true libera mcp__navegador__* em leitura e escrita; leitura continua negando Edit, Write e Bash', () => {
  for (const escrita of [false, true]) {
    const sem = configuracaoDaSessao({ repoTravado: false, escrita, ...hook, reposDir: '/home/g/repos' }).permissions;
    assert.ok(!sem.allow.includes('mcp__navegador__*'));
    const com = configuracaoDaSessao({ repoTravado: false, escrita, navegador: true, ...hook, reposDir: '/home/g/repos' }).permissions;
    assert.ok(com.allow.includes('mcp__navegador__*'), `escrita=${escrita}`);
  }
  const { deny } = configuracaoDaSessao({ repoTravado: false, escrita: false, navegador: true, ...hook, reposDir: '/home/g/repos' }).permissions;
  for (const t of ['Edit', 'Write', 'Bash']) assert.ok(deny.includes(t), t);
});

test('navegador: run_code_unsafe, file_upload e drop ficam no deny com navegador e somem sem ele, em leitura e escrita', () => {
  const nega = ['mcp__navegador__browser_run_code_unsafe', 'mcp__navegador__browser_file_upload', 'mcp__navegador__browser_drop'];
  for (const escrita of [false, true]) {
    const com = configuracaoDaSessao({ repoTravado: false, escrita, navegador: true, ...hook, reposDir: '/home/g/repos' }).permissions.deny;
    const sem = configuracaoDaSessao({ repoTravado: false, escrita, ...hook, reposDir: '/home/g/repos' }).permissions.deny;
    for (const t of nega) { assert.ok(com.includes(t), `${t} escrita=${escrita}`); assert.ok(!sem.includes(t), `${t} sem navegador`); }
  }
});
