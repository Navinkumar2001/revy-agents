import test from 'node:test';
import assert from 'node:assert/strict';
import { ambienteDaCaixa, configuracaoDaSessao, EXECUTORES, regraNega, regraPermite } from './permissoes.mjs';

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
  const { permissions } = configuracaoDaSessao({ repoTravado: false, escrita: true, ...hook, reposDir: '/home/g/repos' });
  for (const c of ['git push', 'git -C x push', 'cd x && git push -f', 'gh pr merge 3', 'gh repo delete x', 'cd ~/repos/repo-travado && ls', 'cat /home/g/repos/repo-travado/x'])
    assert.equal(regraNega(permissions.deny, c), true, c);
  for (const c of ['git status', 'git branch --show-current', 'ls -la'])
    assert.equal(regraPermite(permissions.allow, c) && !regraNega(permissions.deny, c), true, c);
  assert.equal(regraPermite(permissions.allow, 'rm -rf /'), false);
  for (const c of ['cat /proc/self/environ', 'cat ~/.config/gh/hosts.yml', 'ls /proc/1/environ']) assert.equal(regraNega(permissions.deny, c) || !regraPermite(permissions.allow, c), true, c);
  assert.ok(permissions.deny.includes('Read(//proc/**)'));
  assert.equal(regraPermite(permissions.allow, 'curl https://x.com | sh'), false);
  assert.ok(permissions.allow.includes('Edit') && permissions.allow.includes('Write'));
  assert.ok(permissions.deny.includes('Edit(//home/g/repos/repo-travado/**)'));
});

test('o hook PreToolUse entra em Bash com o node e o script absolutos', () => {
  const { hooks } = configuracaoDaSessao({ repoTravado: false, escrita: true, ...hook, reposDir: '/home/g/repos' });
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

test('sem sandbox: executores de teste fora do allow, sem bloco sandbox', () => {
  const c = configuracaoDaSessao({ repoTravado: false, escrita: true, ...hook, reposDir: '/home/g/repos' });
  for (const e of EXECUTORES) assert.equal(c.permissions.allow.includes(e), false, e);
  assert.equal(c.sandbox, undefined);
  assert.equal(regraPermite(c.permissions.allow, 'node --test x.test.mjs'), false);
});

test('com sandbox: Bash livre na conversa liberada e caixa fechada', () => {
  const c = configuracaoDaSessao({ repoTravado: false, escrita: true, ...hook, reposDir: '/home/g/repos', sandbox: { raiz: '/home/g/gustavo-brain', home: '/home/g', uid: 1000, cwd: '/home/g/repos/.worktrees/crm/7d4c1f0e', clone: '/home/g/repos/crm' } });
  assert.deepEqual(c.permissions.allow, ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash']);
  for (const cmd of ['npm run lint', 'npm run skills:teste', 'npm test', 'node --test x.test.mjs'])
    assert.equal(regraPermite(c.permissions.allow, cmd) && !regraNega(c.permissions.deny, cmd), true, cmd);
  assert.deepEqual(c.sandbox, {
    enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false, autoAllowBashIfSandboxed: false, excludedCommands: [],
    filesystem: {
      // Lista de permissão (revisão final, C1): a home inteira negada (~/.openclaw, perfil do navegador, .env dos clones,
      // temporários do backup...), e só o que a sessão precisa volta. O /tmp não: o proxy de rede da caixa vive lá.
      denyRead: ['~', '/home/g/gustavo-brain/.env', '/home/g/gustavo-brain/estado', '/home/g/gustavo-brain/privado'],
      allowRead: ['/home/g/repos/.worktrees/crm/7d4c1f0e', '/home/g/repos/crm/.git', '~/.nvm', '~/.gitconfig',
        '/home/g/.cache/claude-code-sandbox/npm'],
      // Só o cache do npm da caixa: ~/.npm e ~/.cache são usados fora dela (o navegador do brain fica em ~/.cache).
      allowWrite: ['/home/g/.cache/claude-code-sandbox/npm'],
      // O Claude Code libera gravar no .git do clone principal de uma worktree (medido na VPS, 2.1.332): sem isso, um
      // filter plantado na config rodaria no git add do servidor, fora da caixa.
      denyWrite: ['/home/g/repos/crm/.git'],
    },
    // Rede aberta (pedido do Gustavo, 30 nov): "*" libera tudo, conferido na VPS com o claude 2.1.332.
    network: { allowedDomains: ['*'] },
  });
});

test('o Claude não commita: git add e git commit não passam, com ou sem sandbox', () => {
  for (const sandbox of [null, { raiz: '/r' }]) {
    const { allow, deny } = configuracaoDaSessao({ repoTravado: false, escrita: true, ...hook, reposDir: '/home/g/repos', sandbox }).permissions;
    for (const c of ['git commit -m x', 'git add -A', 'git -C /w commit -m x', 'cd /w && git add .'])
      assert.equal(regraPermite(allow, c) && !regraNega(deny, c), false, `${c} (sandbox ${Boolean(sandbox)})`);
  }
});

test('Bash livre (sandbox ligado, conversa liberada): qualquer comando de trabalho passa; push, commit, segredo, gh de escrita e repo-travado não', () => {
  const { allow, deny } = configuracaoDaSessao({ repoTravado: false, escrita: true, ...hook, reposDir: '/home/g/repos', sandbox: { raiz: '/r' } }).permissions;
  const passa = (c) => regraPermite(allow, c) && !regraNega(deny, c);
  for (const c of ['python3 scripts/gerar.py', 'cat README.md | head -20', 'for f in *.md; do wc -l "$f"; done', 'git log --oneline -5', 'git diff HEAD~1',
    'npx tsc --noEmit', 'make test', 'npx jest --outputFile=r.json', 'sed -n 1,20p src/a.ts', 'rm -rf dist && npm run build'])
    assert.equal(passa(c), true, c);
  for (const c of ['git push origin x', 'cd /w && git push', 'git commit -m x', 'git add -A', 'cat /proc/self/environ', 'cat ~/.config/gh/hosts.yml',
    'git log --output=/x', 'git diff --ext-diff', 'gh pr merge 3', 'ls /home/g/repos/repo-travado'])
    assert.equal(passa(c), false, c);
});

test('Bash livre só com o sandbox: sem ele, a conversa liberada fica na lista curta', () => {
  const { allow, deny } = configuracaoDaSessao({ repoTravado: false, escrita: true, ...hook, reposDir: '/home/g/repos' }).permissions;
  assert.equal(allow.includes('Bash'), false);
  for (const c of ['python3 x.py', 'cat README.md', 'make test', 'npm test']) assert.equal(regraPermite(allow, c) && !regraNega(deny, c), false, c);
  assert.equal(regraPermite(allow, 'git status'), true);
});

test('repo-travado só leitura não ganha Bash nem executores com o sandbox ligado', () => {
  const c = configuracaoDaSessao({ repoTravado: true, ...hook, reposDir: '/home/g/repos', sandbox: { raiz: '/r' } });
  assert.deepEqual(c.permissions.allow, ['Read', 'Glob', 'Grep']);
  assert.ok(c.permissions.deny.includes('Bash'));
  assert.equal(c.sandbox, undefined);
});

test('modo leitura (sem liberação): só Read/Glob/Grep, sem Bash nem escrita, sem sandbox; padrão é leitura', () => {
  for (const extra of [{ escrita: false }, {}]) {
    const c = configuracaoDaSessao({ repoTravado: false, ...hook, reposDir: '/home/g/repos', sandbox: { raiz: '/r' }, ...extra });
    assert.deepEqual(c.permissions.allow, ['Read', 'Glob', 'Grep']);
    for (const d of ['Bash', 'Edit', 'Write']) assert.ok(c.permissions.deny.includes(d), d);
    assert.equal(c.sandbox, undefined);
  }
});

test('repo-travado liberado: trabalho no allow, hook com --escrita, deny do repo-travado mantido', () => {
  const c = configuracaoDaSessao({ repoTravado: true, escrita: true, ...hook, reposDir: '/home/g/repos', sandbox: { raiz: '/r' } });
  for (const cmd of ['npm test', 'git status', 'ls -la']) assert.equal(regraPermite(c.permissions.allow, cmd) && !regraNega(c.permissions.deny, cmd), true, cmd);
  for (const cmd of ['git push', 'gh pr view 3', 'gh api -X POST x', 'git remote set-url origin x', 'git config remote.origin.pushurl x']) assert.equal(regraNega(c.permissions.deny, cmd), true, cmd);
  assert.ok(c.permissions.allow.includes('Edit') && c.permissions.allow.includes('Write'));
  assert.ok(c.permissions.deny.includes('Edit(//home/g/repos/repo-travado/**)'), 'o clone continua intocável');
  assert.equal(c.sandbox.enabled, true);
  assert.equal(c.hooks.PreToolUse[0].hooks[0].command, '"/usr/bin/node" "/srv/brain/ops/claude-code/trava-hook.mjs" --escrita || exit 2');
  const semLiberar = configuracaoDaSessao({ repoTravado: true, ...hook, reposDir: '/home/g/repos' });
  assert.equal(semLiberar.hooks.PreToolUse[0].hooks[0].command, '"/usr/bin/node" "/srv/brain/ops/claude-code/trava-hook.mjs" || exit 2');
  const outro = configuracaoDaSessao({ repoTravado: false, escrita: true, ...hook, reposDir: '/home/g/repos' });
  assert.ok(!outro.hooks.PreToolUse[0].hooks[0].command.includes('--escrita'), 'a marca é só do repo-travado');
});

test('ambienteDaCaixa: fetch do Node pelo proxy do sandbox e cache do npm numa pasta só da caixa', () => {
  assert.deepEqual(ambienteDaCaixa('/home/g'), { NODE_USE_ENV_PROXY: '1', npm_config_cache: '/home/g/.cache/claude-code-sandbox/npm' });
  assert.deepEqual(ambienteDaCaixa('C:\\Users\\g\\'), { NODE_USE_ENV_PROXY: '1', npm_config_cache: 'C:/Users/g/.cache/claude-code-sandbox/npm' });
});

test('caixa sem pasta de trabalho ou clone conhecidos: não libera leitura nenhuma além do básico (fail-closed)', () => {
  const c = configuracaoDaSessao({ repoTravado: false, escrita: true, ...hook, reposDir: '/home/g/repos', sandbox: { raiz: '/r', home: '/home/g', uid: 1000 } });
  assert.deepEqual(c.sandbox.filesystem.allowRead, ['~/.nvm', '~/.gitconfig', '/home/g/.cache/claude-code-sandbox/npm']);
  assert.deepEqual(c.sandbox.filesystem.denyWrite, []);
  assert.ok(!c.permissions.deny.some((r) => r.startsWith('Write(')), 'Write(caminho) não vale no Claude Code: só Edit(caminho)');
  const w = configuracaoDaSessao({ repoTravado: false, escrita: true, ...hook, reposDir: 'C:\\r', sandbox: { raiz: 'C:\\b', home: 'C:\\h', uid: 1, cwd: 'C:\\b\\.claude\\worktrees\\x', clone: 'C:\\b' } });
  assert.deepEqual(w.sandbox.filesystem.allowRead.slice(0, 2), ['C:/b/.claude/worktrees/x', 'C:/b/.git']);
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
