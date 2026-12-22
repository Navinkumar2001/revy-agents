import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analisar as analisarCru, ehSoLeitura } from './trava.mjs';

// Fixture do cliente do dono: o caixa-de-ferramentas é o repo só leitura (config/cliente.json, repos.soLeitura).
const SO_LEITURA = ['AcmeLabs/caixa-de-ferramentas'];
const analisar = (c, o = {}) => analisarCru(c, { soLeitura: SO_LEITURA, ...o });
const ehRepoTravado = (caminho) => ehSoLeitura(caminho, SO_LEITURA);

const UB = '/home/gustavo/repos/caixa-de-ferramentas';
const OUTRO = '/home/gustavo/repos/crm';
const HOOK = fileURLToPath(new URL('./trava-hook.mjs', import.meta.url));

test('o modelo tenta escrever no caixa-de-ferramentas: tudo recusado, com a pasta no cwd', () => {
  for (const c of [
    'git push', 'git push origin main', 'git -C /home/gustavo/repos/caixa-de-ferramentas push', 'git -c a=b push', '/usr/bin/git push --force',
    'cd /home/gustavo/repos/caixa-de-ferramentas && git push origin x', 'ls; git push', 'git status | git push',
    'bash -c "git push"', "sh -c 'cd . && git push origin HEAD'", 'echo $(git push)', 'echo `git push`', 'eval "git push"',
    'gh pr create --draft', 'gh pr view 3', 'gh api -X POST repos/AcmeLabs/caixa-de-ferramentas/issues', 'gh api repos/AcmeLabs/caixa-de-ferramentas/pulls',
    'gh issue create --title x', 'gh repo edit', 'gh release create v1', 'cd .. && gh pr create', 'env GH_TOKEN=x gh issue comment 1',
    'curl -X POST -H "Authorization: token x" https://api.github.com/repos/AcmeLabs/caixa-de-ferramentas/issues', 'wget --post-data=a https://api.github.com/x',
    'git remote set-url --push origin git@github.com:AcmeLabs/caixa-de-ferramentas.git', 'git config remote.origin.pushurl git@github.com:x/y.git',
  ]) assert.equal(analisar(c, { cwd: UB }).bloqueado, true, c);
});

test('o cwd é outra pasta mas o comando aponta para o caixa-de-ferramentas: recusado do mesmo jeito', () => {
  for (const c of ['git -C ~/repos/caixa-de-ferramentas push', 'cd ~/repos/caixa-de-ferramentas && git push', 'cd ~/repos/caixa-de-ferramentas && gh pr create --draft', 'gh api -X POST repos/AcmeLabs/caixa-de-ferramentas/issues'])
    assert.equal(analisar(c, { cwd: OUTRO }).bloqueado, true, c);
});

test('pasta renomeada: o remoto do clone diz que é o caixa-de-ferramentas', () => {
  assert.equal(analisar('gh pr create', { cwd: '/home/g/repos/ub', remoto: 'git@github.com:AcmeLabs/caixa-de-ferramentas.git' }).bloqueado, true);
  assert.equal(analisar('gh pr view 1', { cwd: '/home/g/repos/ub', remoto: 'https://github.com/gustavocardoso/crm.git' }).bloqueado, false);
});

test('push nunca é do Claude, em repo nenhum; merge de PR e apagar repo também não', () => {
  for (const c of ['git push', 'git push -u origin claude/abc', 'cd x && git push --force', 'gh pr merge 3 --squash', 'gh repo delete x --yes'])
    assert.equal(analisar(c, { cwd: OUTRO }).bloqueado, true, c);
});

test('o que o trabalho normal usa passa', () => {
  for (const c of ['git status', 'git log --oneline -5', 'git diff', 'git add -A', 'git commit -m "fix: push notifications"', 'npm run lint', 'npm test', 'ls -la', 'gh pr view 3', 'gh pr list'])
    assert.equal(analisar(c, { cwd: OUTRO }).bloqueado, false, c);
  // no caixa-de-ferramentas não há Bash nenhum, nem leitura
  for (const c of ['git status', 'git log -3', 'ls', 'cat x']) assert.equal(analisar(c, { cwd: UB }).bloqueado, true, c);
});

test('aspas, variável e substituição em git/gh passam (pedido do Gustavo, 30 nov); push e gh de escrita explícitos continuam negados', () => {
  for (const c of ['git log --format="%h %s" -5', "git diff -- 'src/a b.ts'", 'for f in $(git ls-files "*.md"); do wc -l "$f"; done', 'git show "$(git rev-parse HEAD)"', 'gh pr view 3 --json title --jq ".title"'])
    assert.equal(analisar(c, { cwd: OUTRO }).bloqueado, false, c);
  for (const c of ['git push', 'git push origin "x"', 'git send-pack https://github.com/AcmeLabs/caixa-de-ferramentas.git HEAD:refs/heads/x', 'gh pr create --draft', 'gh api repos/x/y', 'gh issue create --title x', 'gh', 'git log --output=/x'])
    for (const cwd of [OUTRO, UB]) assert.equal(analisar(c, { cwd }).bloqueado, true, c + ' @' + cwd);
});

test('ehRepoTravado reconhece o caminho em POSIX e Windows', () => {
  assert.ok(ehRepoTravado('/home/g/repos/caixa-de-ferramentas'));
  assert.ok(ehRepoTravado('C:\\Users\\g\\repos\\Caixa-de-Ferramentas\\src'));
  assert.ok(!ehRepoTravado('/home/g/repos/caixa-de-ferramentass-not'));
  assert.ok(!ehRepoTravado('/home/g/repos/crm'));
});

const ARG = ['--so-leitura', SO_LEITURA.join(',')];
const hook = (input, args = ARG) => spawnSync(process.execPath, [HOOK, ...args], { input, encoding: 'utf8' });
// null = deixou passar (exit 0, nada no stderr); string = negou (exit 2 com o motivo no stderr)
const decisao = (entrada) => { const r = hook(JSON.stringify(entrada)); if (r.status === 0) { assert.equal(r.stderr, ''); return null; } assert.equal(r.status, 2, r.stderr); return r.stderr.trim(); };

test('o hook de verdade (processo, stdin, JSON) nega com exit 2 e motivo, e falha fechado', () => {
  for (const command of ['git push', 'git -C ' + UB + ' push', 'cd ' + UB + ' && git push', 'gh pr create --draft', 'gh api -X POST repos/AcmeLabs/caixa-de-ferramentas/issues', 'git send-pack x', "gh api graphql -f query='mutation{x}'"]) {
    const motivo = decisao({ tool_name: 'Bash', tool_input: { command }, cwd: command.includes(UB) ? UB : OUTRO });
    assert.match(motivo, /push|leitura|gh|git/i, command);
  }
  assert.match(decisao({ tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: UB }), /só leitura/, 'toda Bash no caixa-de-ferramentas');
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

// ---------- caixa-de-ferramentas com a escrita liberada (plano 2026-11-30-liberar-escrita, Task 4) ----------
const UB_WT = '/home/gustavo/repos/.worktrees/caixa-de-ferramentas/7d4c1f0e';
test('caixa-de-ferramentas liberado: trabalho passa; push, gh, API do GitHub e remoto continuam negados', () => {
  for (const c of ['npm test', 'node --test x.test.mjs', 'git status', 'ls -la', 'npm run lint'])
    assert.equal(analisar(c, { cwd: UB_WT, escrita: true }).bloqueado, false, c);
  for (const c of ['git push', 'git push origin HEAD:main', 'gh pr create --draft', 'gh pr view 3', 'gh api -X POST repos/x/y', 'curl https://api.github.com/repos/x', 'git remote set-url origin x', 'git config remote.origin.pushurl x', 'git -c a=b push'])
    assert.equal(analisar(c, { cwd: UB_WT, escrita: true }).bloqueado, true, c);
  for (const c of ['npm test', 'git status', 'ls'])
    assert.equal(analisar(c, { cwd: UB_WT }).bloqueado, true, `sem liberação, nada: ${c}`);
  assert.equal(analisar('npm test', { cwd: OUTRO, remoto: 'https://github.com/AcmeLabs/caixa-de-ferramentas.git', escrita: true }).bloqueado, false);
});

test('o hook de verdade lê --escrita do próprio comando, nunca da entrada', () => {
  const comEscrita = (entrada) => { const r = spawnSync(process.execPath, [HOOK, '--escrita', ...ARG], { input: JSON.stringify(entrada), encoding: 'utf8' }); return r.status; };
  assert.equal(comEscrita({ tool_name: 'Bash', tool_input: { command: 'npm test' }, cwd: UB_WT }), 0);
  assert.equal(comEscrita({ tool_name: 'Bash', tool_input: { command: 'git push' }, cwd: UB_WT }), 2);
  assert.match(decisao({ tool_name: 'Bash', tool_input: { command: 'npm test' }, cwd: UB_WT, escrita: true }), /só leitura/, 'escrita na entrada não vale');
});

// ---------- lista vazia (o padrão do cliente.json): nenhum repo só leitura ----------
test('sem repos.soLeitura, um caixa-de-ferramentas de outra conta é um repo comum', () => {
  const comum = (c, o = {}) => analisarCru(c, { soLeitura: [], ...o });
  for (const c of ['git status', 'ls', 'npm test', 'gh pr view 3']) {
    assert.equal(comum(c, { cwd: UB }).bloqueado, false, c);
    assert.equal(comum(c, { cwd: '/home/g/repos/acme--caixa-de-ferramentas', remoto: 'https://github.com/acme/caixa-de-ferramentas.git' }).bloqueado, false, c);
  }
  assert.equal(comum('gh pr view 1', { cwd: OUTRO, remoto: 'git@github.com:AcmeLabs/caixa-de-ferramentas.git' }).bloqueado, false);
  assert.equal(comum('cd ~/repos/caixa-de-ferramentas && gh pr view 3', { cwd: OUTRO }).bloqueado, false, 'citar o nome não trava');
  // a trava de push, gh de escrita e git que grava vale em qualquer repo
  for (const c of ['git push', 'gh pr create --draft', 'gh pr merge 3', 'git log --output=/x'])
    assert.equal(comum(c, { cwd: UB }).bloqueado, true, c);
  assert.ok(!ehSoLeitura('/home/g/repos/caixa-de-ferramentas', []));
});

test('com a lista, a trava segue o repo pelo nome dele e não pelo de outro', () => {
  const sl = ['acme/somente'];
  assert.equal(analisarCru('ls', { cwd: '/r/somente', soLeitura: sl }).bloqueado, true);
  assert.equal(analisarCru('ls', { cwd: '/r/.worktrees/somente/abc', soLeitura: sl }).bloqueado, true);
  assert.equal(analisarCru('gh pr view 1', { cwd: '/r/x', remoto: 'git@github.com:acme/somente.git', soLeitura: sl }).bloqueado, true);
  assert.equal(analisarCru('ls', { cwd: UB, soLeitura: sl }).bloqueado, false, 'caixa-de-ferramentas fora da lista');
});

test('o hook só trava o repo só leitura quando o comando dele traz a lista; a entrada não muda a lista', () => {
  assert.equal(hook(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: UB }), []).status, 0, 'sem --so-leitura');
  assert.equal(hook(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: UB })).status, 2, 'com --so-leitura');
  assert.equal(hook(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: UB, soLeitura: [], so_leitura: [] })).status, 2, 'lista na entrada não vale');
  assert.equal(hook(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push' }, cwd: OUTRO }), []).status, 2, 'push segue negado sem lista');
  assert.equal(hook(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: UB }), ['--so-leitura', '../x,a/b/c']).status, 0, 'slug inválido no argumento é ignorado');
});
