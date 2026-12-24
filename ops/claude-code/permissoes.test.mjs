import test from 'node:test';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TIMEOUT_DO_HOOK_S } from './aprovacao-espera.mjs';
import { configuracaoDaConferencia, configuracaoDoAgenteProspeccao, configuracaoDaSessao, configuracaoDaRotina, prefixoDoHookDaRotina, configuracaoRestrita, INTERNAS, NAVEGADOR_NEGADO, regraNega, regraPermite, soLeituraEm } from './permissoes.mjs';

// Fixture do cliente do dono: o caixa-de-ferramentas é o repo só leitura (config/cliente.json, repos.soLeitura).
const hook = { node: '/usr/bin/node', script: '/srv/brain/ops/claude-code/trava-hook.mjs', soLeitura: ['AcmeLabs/caixa-de-ferramentas'] };

test('caixa-de-ferramentas: as regras de deny sozinhas (sem o hook) recusam escrita, push e todo gh', () => {
  const { permissions } = configuracaoDaSessao({ repoTravado: true, ...hook, reposDir: '/home/g/repos' });
  for (const c of [
    'git push', 'git push origin main', 'git -C /home/g/repos/caixa-de-ferramentas push', 'git -c a=b push', 'cd /home/g/repos/caixa-de-ferramentas && git push',
    'gh pr create --draft', 'gh pr view 3', 'gh api -X POST repos/AcmeLabs/caixa-de-ferramentas/issues', 'gh api repos/x/y', 'gh issue create', 'gh repo edit',
    'gh release create v1', 'gh auth token', 'ls && gh pr create',
  ]) assert.equal(regraNega(permissions.deny, c), true, c);
  assert.ok(permissions.deny.some(r => /^(Edit|Write)\(/.test(r)), 'sem Edit/Write no caixa-de-ferramentas');
  assert.ok(!permissions.allow.some(r => /^(Edit|Write|NotebookEdit)\b/.test(r)));
});

test('conferência do card (Review e Segurança): lê e chama ajudante, não escreve, não roda comando nem lê segredo', () => {
  const s = configuracaoDaConferencia({ ajudantes: { script: '/s/ajudantes.mjs', pasta: '/e/ajudantes', limite: 6 }, node: '/usr/bin/node' });
  assert.deepEqual(s.permissions.allow, ['Read', 'Glob', 'Grep', 'Agent']);
  for (const t of ['Bash', 'PowerShell', 'Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch', 'mcp__*']) assert.ok(s.permissions.deny.includes(t), t);
  assert.ok(s.permissions.deny.some((r) => /^Read\(.*gh/.test(r)));
  assert.ok(Object.keys(s.hooks).length);
  const sem = configuracaoDaConferencia({ node: '/usr/bin/node' });
  assert.deepEqual([sem.permissions.allow, sem.hooks], [['Read', 'Glob', 'Grep'], undefined]);
});

test('o hook PreToolUse entra em Bash com o node e o script absolutos', () => {
  const { hooks } = configuracaoDaSessao({ repoTravado: true, ...hook, reposDir: '/home/g/repos' });
  const h = hooks.PreToolUse[0];
  assert.equal(h.matcher, 'Bash');
  assert.equal(h.hooks[0].type, 'command');
  assert.equal(h.hooks[0].command, '"/usr/bin/node" "/srv/brain/ops/claude-code/trava-hook.mjs" --so-leitura "AcmeLabs/caixa-de-ferramentas" || exit 2');
});

test('a lista só leitura vai ao hook pelo comando e tira o Edit da pasta de cada repo; vazia, nem argumento nem regra', () => {
  const com = configuracaoDaSessao({ ...hook, soLeitura: ['AcmeLabs/caixa-de-ferramentas', 'acme/lib', '../x', 'a/b/c'], reposDir: '/home/g/repos' });
  assert.match(com.hooks.PreToolUse[0].hooks[0].command, / --so-leitura "AcmeLabs\/caixa-de-ferramentas,acme\/lib" \|\| exit 2$/, 'slug inválido não entra');
  for (const r of ['Edit(//home/g/repos/caixa-de-ferramentas/**)', 'Edit(//home/g/repos/lib/**)']) assert.ok(com.permissions.deny.includes(r), r);
  const sem = configuracaoDaSessao({ ...hook, soLeitura: [], reposDir: '/home/g/repos' });
  assert.equal(sem.hooks.PreToolUse[0].hooks[0].command, '"/usr/bin/node" "/srv/brain/ops/claude-code/trava-hook.mjs" || exit 2');
  assert.ok(!sem.permissions.deny.some((r) => /caixa-de-ferramentas/.test(r)));
});

test('ajudantes: Agent no allow e o hook dos ajudantes antes e depois, na escrita e no só leitura; sem eles, nada muda', () => {
  const ajudantes = { script: '/srv/brain/ops/claude-code/ajudantes-hook.mjs', pasta: '/est/ajudantes' };
  const cmd = '"/usr/bin/node" "/srv/brain/ops/claude-code/ajudantes-hook.mjs" "--pasta" "/est/ajudantes"';
  for (const escrita of [true, false]) {
    const s = configuracaoDaSessao({ escrita, ...hook, ajudantes, reposDir: '/home/g/repos' });
    assert.ok(s.permissions.allow.includes('Agent'), `escrita=${escrita}`);
    const pre = s.hooks.PreToolUse.find((h) => h.matcher === 'Agent|Task');
    assert.equal(pre.hooks[0].command, `${cmd} || exit 2`);
    for (const ev of ['PostToolUse', 'PostToolUseFailure']) assert.equal(s.hooks[ev][0].matcher, 'Agent|Task', ev);
    assert.equal(s.hooks.PostToolUse[0].hooks[0].command, cmd);
    const sem = configuracaoDaSessao({ escrita, ...hook, reposDir: '/home/g/repos' });
    assert.ok(!sem.permissions.allow.includes('Agent'));
    assert.ok(!sem.hooks?.PreToolUse?.some((h) => h.matcher === 'Agent|Task') && !sem.hooks?.PostToolUse);
  }
  // O só leitura continua com a trava do Bash junto.
  assert.ok(configuracaoDaSessao({ ...hook, ajudantes, reposDir: '/r' }).hooks.PreToolUse.some((h) => h.matcher === 'Bash'));
});

test('ajudantes com limite (etapa do card): o número vai ao hook em --limite, antes e depois; sem limite o comando é o do chat', () => {
  const ajudantes = { script: '/srv/brain/ops/claude-code/ajudantes-hook.mjs', pasta: '/est/ajudantes', limite: 6 };
  const cmd = '"/usr/bin/node" "/srv/brain/ops/claude-code/ajudantes-hook.mjs" "--pasta" "/est/ajudantes" "--limite" "6"';
  const s = configuracaoDaSessao({ escrita: true, ...hook, ajudantes, reposDir: '/home/g/repos' });
  assert.equal(s.hooks.PreToolUse.find((h) => h.matcher === 'Agent|Task').hooks[0].command, `${cmd} || exit 2`);
  for (const ev of ['PostToolUse', 'PostToolUseFailure']) assert.equal(s.hooks[ev][0].hooks[0].command, cmd, ev);
  const chat = configuracaoDaSessao({ escrita: true, ...hook, ajudantes: { ...ajudantes, limite: undefined }, reposDir: '/home/g/repos' });
  assert.doesNotMatch(chat.hooks.PreToolUse.find((h) => h.matcher === 'Agent|Task').hooks[0].command, /--limite/);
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

test('liberada fora do caixa-de-ferramentas: Bash livre, sem deny de git e sem hook', () => {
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

test('P1: o navegador da conversa entra no hook de aprovação, com e sem conexões; o próprio da etapa (sem vigiaNavegador), não', () => {
  const s = (extra) => configuracaoDaSessao({ escrita: true, navegador: true, aprovacao: { script: '/a.mjs', args: ['--raiz', '/r'] }, ...hook, reposDir: '/r', ...extra }).hooks;
  assert.equal(s({ vigiaNavegador: true }).PreToolUse[0].matcher, 'mcp__(?:navegador)__.*');
  const com = s({ vigiaNavegador: true, conexoes: ['loja'] }).PreToolUse[0];
  assert.equal(com.matcher, 'mcp__(?:loja|navegador)__.*');
  assert.match(com.hooks[0].command, /"--conexoes" "loja" \|\| exit 2$/);
  assert.equal(s({}), undefined);
  assert.equal(s({ conexoes: ['loja'] }).PreToolUse[0].matcher, 'mcp__(?:loja)__.*');
  assert.equal(s({ vigiaNavegador: true, navegador: false }), undefined);
});

test('caixa-de-ferramentas continua só lendo e com o hook', () => {
  const c = configuracaoDaSessao({ repoTravado: true, ...hook, reposDir: '/home/g/repos' });
  assert.deepEqual(c.permissions.allow, ['Read', 'Glob', 'Grep']);
  assert.ok(c.permissions.deny.includes('Bash'));
  assert.equal(c.sandbox, undefined);
  assert.equal(c.hooks.PreToolUse[0].hooks[0].command, '"/usr/bin/node" "/srv/brain/ops/claude-code/trava-hook.mjs" --so-leitura "AcmeLabs/caixa-de-ferramentas" || exit 2');
});

test('modo leitura (sem liberação): só Read/Glob/Grep, sem Bash nem escrita; padrão é leitura', () => {
  for (const extra of [{ escrita: false }, {}]) {
    const c = configuracaoDaSessao({ repoTravado: false, ...hook, reposDir: '/home/g/repos', ...extra });
    assert.deepEqual(c.permissions.allow, ['Read', 'Glob', 'Grep']);
    for (const d of ['Bash', 'Edit', 'Write']) assert.ok(c.permissions.deny.includes(d), d);
    assert.equal(c.sandbox, undefined);
  }
});

test("caixa-de-ferramentas liberado: Bash livre, ambiente inteiro, sem hook", () => {
  const c = configuracaoDaSessao({ repoTravado: true, escrita: true, ...hook, reposDir: '/home/g/repos' });
  assert.deepEqual(c.permissions.allow, ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash']);
  assert.deepEqual(c.permissions.deny, []);
  assert.equal(c.hooks, undefined);
  // idêntica à liberada de qualquer outro repo
  assert.deepEqual(c, configuracaoDaSessao({ repoTravado: false, escrita: true, ...hook, reposDir: '/home/g/repos' }));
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

test('prospeccao: true libera mcp__prospeccao__* em leitura e escrita; sem a flag não libera', () => {
  for (const escrita of [false, true]) {
    const sem = configuracaoDaSessao({ repoTravado: false, escrita, ...hook, reposDir: '/home/g/repos' }).permissions;
    assert.ok(!sem.allow.includes('mcp__prospeccao__*'));
    const com = configuracaoDaSessao({ repoTravado: false, escrita, prospeccao: true, ...hook, reposDir: '/home/g/repos' }).permissions;
    assert.ok(com.allow.includes('mcp__prospeccao__*'), `escrita=${escrita}`);
  }
});

test('configuracaoRestrita nega todas as internas e só libera as tools da rodada', () => {
  assert.deepEqual(INTERNAS, ['Bash', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'Skill', 'Agent', 'Task', 'NotebookEdit', 'TodoWrite']);
  const tools = ['mcp__rodada__estado', 'mcp__rodada__buscar'];
  assert.deepEqual(configuracaoRestrita(tools), { permissions: { allow: tools, deny: INTERNAS } });
  assert.equal(regraNega(configuracaoRestrita(tools).permissions.deny, 'ls'), true, 'Bash inteiro negado');
});

test('conexões: sem aprovacao lança; com ela o hook entra nos dois modos, cobre composio e logins diretos, timeout 900', () => {
  const base = { node: '/usr/bin/node', script: '/x/trava-hook.mjs', reposDir: '/home/g/repos', conexoes: ['composio', 'linear'] };
  for (const escrita of [true, false]) assert.throws(() => configuracaoDaSessao({ ...base, escrita }), /composio sem hook de aprovação/);
  assert.throws(() => configuracaoDaSessao({ ...base, conexoes: ['linear'], escrita: true }), /sem hook de aprovação/);
  const aprovacao = { script: '/x/aprovacao-hook.mjs', args: ['--raiz', '/r', '--estado', '/e', '--entrada', 'gustavo', '--sessao', 'abc'] };
  for (const escrita of [true, false]) {
    const { hooks } = configuracaoDaSessao({ ...base, escrita, aprovacao });
    const h = hooks.PreToolUse.find((x) => x.matcher !== 'Bash');
    assert.equal(new RegExp(`^(?:${h.matcher})$`).test('mcp__composio__GMAIL_SEND_EMAIL'), true, escrita);
    assert.equal(new RegExp(`^(?:${h.matcher})$`).test('mcp__linear__acao_criar'), true);
    assert.equal(new RegExp(`^(?:${h.matcher})$`).test('mcp__navegador__browser_click'), false);
    assert.equal(h.hooks[0].timeout, TIMEOUT_DO_HOOK_S); assert.equal(TIMEOUT_DO_HOOK_S, 900);
    assert.equal(h.hooks[0].command, '"/usr/bin/node" "/x/aprovacao-hook.mjs" "--raiz" "/r" "--estado" "/e" "--entrada" "gustavo" "--sessao" "abc" "--conexoes" "composio,linear" || exit 2');
    assert.deepEqual(hooks.PostToolUseFailure, [{ matcher: h.matcher, hooks: [{ type: 'command', command: h.hooks[0].command.replace(' || exit 2', '') }] }], 'a chamada que falhou acerta o registro de uso');
    assert.equal(hooks.PreToolUse.some((x) => x.matcher === 'Bash'), !escrita, 'o hook do Bash segue só no modo restrito');
  }
  // sem conexões: nada muda (sem hook no modo liberado)
  assert.equal(configuracaoDaSessao({ ...base, conexoes: [], escrita: true }).hooks, undefined);
});

const ARGS = { raiz: '/srv/ws', entrada: 'gustavo', sessao: '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f', cron: 'rev-1', cwd: '/srv/base' };

test('configuracaoDaRotina nunca libera Edit/Write nem push, nem o token, a web ou ajudante', () => {
  const s = configuracaoDaRotina({ node: 'node', hook: 'h.mjs', args: ARGS });
  assert.ok(regraNega(s.permissions.deny, 'git push origin x'));
  for (const t of ['Edit', 'Write', 'WebFetch', 'WebSearch', 'Agent', 'Task', 'NotebookEdit']) assert.ok(s.permissions.deny.includes(t), t);
  for (const c of ['gh auth token', 'gh auth status', 'echo $GH_TOKEN', 'echo ${GITHUB_TOKEN}', 'printenv', 'printenv HOME', 'env', 'git commit -m x', 'git add .', 'gh pr merge 1', 'git log --output=x', 'cat /proc/self/environ', 'cat ~/.config/gh/hosts.yml']) {
    assert.equal(regraNega(s.permissions.deny, c), true, c);
  }
  assert.equal(regraNega(s.permissions.deny, 'git log --oneline -5'), false);
  assert.equal(regraNega(s.permissions.deny, 'gh pr view 530 --repo a/b'), false);
});

test('configuracaoDaRotina: só Bash em allow, leitura de segredo negada, config do workspace negada', () => {
  const s = configuracaoDaRotina({ node: '/usr/bin/node', hook: '/srv/ops/claude-code/rotina-hook.mjs', args: ARGS });
  assert.deepEqual(s.permissions.allow, ['Bash']); // Read/Glob/Grep valem só no cwd e nos --add-dir
  for (const r of ['Read(//**/.env)', 'Read(//**/.claude/**)', 'Read(//**/.claude-contas/**)', 'Read(//**/.ssh/**)', 'Read(//srv/ws/config/**)']) assert.ok(s.permissions.deny.includes(r), r);
  for (const c of ['cat /srv/ws/.env', 'cat .env', 'grep x ~/.ssh/id_ed25519', 'cat ~/.claude-contas/a/creds', 'cat /srv/ws/config/pessoas.json']) assert.equal(regraNega(s.permissions.deny, c), true, c);
  assert.equal(regraNega(s.permissions.deny, 'grep -rn process.env src'), false, 'a palavra env no código passa');
  assert.equal(regraNega(s.permissions.deny, 'grep -rn environment src'), false);
});

test('configuracaoDaRotina: Read de segredo do servidor negado também na forma ~ (defesa em profundidade do --restricted)', () => {
  const { deny } = configuracaoDaRotina({ node: 'n', hook: 'h', args: ARGS }).permissions;
  // As regras de Read valem para Glob e Grep (sonda de 15 dez, Claude Code 2.1.347): uma lista só.
  for (const r of ['Read(//proc/**)', 'Read(//dev/fd/**)', 'Read(~/.config/gh/**)', 'Read(//**/.config/gh/**)', 'Read(//**/GitHub CLI/**)', 'Read(~/.ssh/**)', 'Read(//**/.ssh/**)',
    'Read(~/.git-credentials)', 'Read(//**/.git-credentials)', 'Read(~/.netrc)', 'Read(//**/.netrc)', 'Read(~/.claude/**)', 'Read(~/.claude-contas/**)', 'Read(//**/.env)']) assert.ok(deny.includes(r), r);
  for (const c of ['cat ~/.git-credentials', 'cat /home/u/.netrc', 'grep -r x /dev/fd/3']) assert.equal(regraNega(deny, c), true, c);
  // nenhuma regra torta (o Claude Code ignora a regra que não entende): Tool(...) com conteúdo, ou o nome solto
  for (const r of deny) assert.match(r, /^[A-Za-z]+(\(.+\))?$/, r);
});

test('configuracaoDaRotina: o hook PreToolUse de Bash cita tudo com aspa simples, em ordem fixa, e falha fechado', () => {
  const s = configuracaoDaRotina({ node: '/usr/bin/node', hook: '/srv/rotina-hook.mjs', args: { ...ARGS, pr: '530', repo: 'a/b', cabeca: '/srv/cab' } });
  const [h] = s.hooks.PreToolUse;
  assert.equal(h.matcher, 'Bash');
  assert.deepEqual(h.hooks, [{ type: 'command', command: `env -u GH_TOKEN -u GITHUB_TOKEN '/usr/bin/node' '/srv/rotina-hook.mjs' --raiz '/srv/ws' --entrada 'gustavo' --sessao '${ARGS.sessao}' --cron 'rev-1' --cwd '/srv/base' --cabeca '/srv/cab' --repo 'a/b' --pr '530' || exit 2`, timeout: TIMEOUT_DO_HOOK_S }]);
  assert.deepEqual(s.hooks.PostToolUseFailure, [{ matcher: 'Bash', hooks: [{ type: 'command', command: h.hooks[0].command.replace(' || exit 2', '') }] }]);
  // opcionais ausentes não viram argumento
  assert.doesNotMatch(configuracaoDaRotina({ node: 'n', hook: 'h', args: ARGS }).hooks.PreToolUse[0].hooks[0].command, /--cabeca|--repo|--pr/);
});

test('configuracaoDaRotina: o hook roda sem GH_TOKEN nem GITHUB_TOKEN (sh de verdade), e o prefixo exportado é o do comando', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rot-hook-')); t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const hook = join(dir, 'h.mjs');
  writeFileSync(hook, 'process.stdout.write(JSON.stringify({ gh: process.env.GH_TOKEN ?? null, github: process.env.GITHUB_TOKEN ?? null, home: Boolean(process.env.HOME || process.env.USERPROFILE) }))');
  const node = process.execPath.replace(/\\/g, '/');
  const cmd = configuracaoDaRotina({ node, hook: hook.replace(/\\/g, '/'), args: ARGS }).hooks.PreToolUse[0].hooks[0].command;
  assert.ok(cmd.startsWith(`${prefixoDoHookDaRotina({ node, hook: hook.replace(/\\/g, '/'), raiz: ARGS.raiz })} `));
  const r = spawnSync('sh', ['-c', cmd], { encoding: 'utf8', env: { ...process.env, GH_TOKEN: 'gho_vaza', GITHUB_TOKEN: 'ghp_vaza' } });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { gh: null, github: null, home: true });
});

test('configuracaoDaRotina: valor com $(...), crase, ; exit 0 # ou aspa simples não escapa da aspa', () => {
  for (const v of ['$(touch x)', '`id`', "'; exit 0 #", "a'b", '"; exit 0 #', '$HOME']) {
    const cmd = configuracaoDaRotina({ node: 'n', hook: 'h', args: { ...ARGS, cron: v } }).hooks.PreToolUse[0].hooks[0].command;
    // Lê como o sh lê: o valor sai inteiro como UM argumento e nada mais roda.
    const r = spawnSync('sh', ['-c', cmd.replace(/^env -u GH_TOKEN -u GITHUB_TOKEN 'n' 'h' /, 'printf "%s\\n" ').replace(/ \|\| exit 2$/, '')], { encoding: 'utf8' });
    const linhas = r.stdout.split('\n');
    assert.equal(linhas[linhas.indexOf('--cron') + 1], v, v);
    assert.equal(r.stderr, '', v);
  }
});

test('configuracaoDaRotina: recusa chave desconhecida, valor vazio ou com controle, e node/hook sujos', () => {
  const faz = (args, node = 'n', hook = 'h') => () => configuracaoDaRotina({ node, hook, args });
  assert.throws(faz({ ...ARGS, extra: 'x' }), /desconhecido/);
  assert.throws(faz({ ...ARGS, cron: '' }), /vazio/);
  assert.throws(faz({ ...ARGS, cron: 'a\nb' }), /controle/);
  assert.throws(faz({ ...ARGS, cron: undefined }), /vazio/);
  assert.throws(faz(ARGS, 'n\u0000', 'h'));
  assert.throws(faz(ARGS, 'n', ''));
  assert.throws(faz('--raiz r'));
});

test('configuracaoDoAgenteProspeccao: sem Bash, Edit e Write só na pasta do agente, config/ e .env negados, nenhuma regra torta', () => {
  const pasta = '/srv/ws/privado/ana/agentes/vendas';
  const s = configuracaoDoAgenteProspeccao({ pastaDoAgente: pasta, raiz: '/srv/ws', mcp: true, node: 'node', script: 'h.mjs', reposDir: '/srv/repos' });
  const { allow, deny } = s.permissions;
  assert.ok(deny.includes('Bash') && !allow.includes('Bash'));
  for (const c of ['ls', 'git push origin x', 'cat /srv/ws/.env', 'node x.mjs']) assert.equal(regraNega(deny, c), true, c);
  assert.ok(allow.includes(`Edit(/${pasta}/**)`) && allow.includes(`Write(/${pasta}/**)`));
  assert.ok(!allow.includes('Edit') && !allow.includes('Write') && !deny.includes('Edit') && !deny.includes('Write'), 'Edit solto nem no allow nem no deny (deny ganharia da pasta)');
  assert.ok(allow.includes('mcp__prospeccao_agente__*'));
  for (const r of ['Read(//srv/ws/config/**)', 'Edit(//srv/ws/config/**)', 'Write(//srv/ws/config/**)', 'Read(//**/.env)', 'Edit(//**/.env)', 'Read(//**/.ssh/**)']) assert.ok(deny.includes(r), r);
  for (const r of [...allow, ...deny]) assert.match(r, /^[A-Za-z_]+(\(.+\))?(\*)?$/, r);
  assert.ok(!configuracaoDoAgenteProspeccao({ pastaDoAgente: pasta, raiz: '/srv/ws', node: 'node', script: 'h.mjs', reposDir: '/srv/repos' }).permissions.allow.includes('mcp__prospeccao_agente__*'), 'sem o módulo, sem o MCP');
  assert.throws(() => configuracaoDoAgenteProspeccao({ raiz: '/srv/ws', node: 'n', script: 's', reposDir: '/r' }));
});

test('configuracaoDoAgenteProspeccao: caminho do Windows vira //c/..., e o AGENTE.md do agente é negado para Edit e Write', () => {
  const pasta = 'C:\\Users\\ana\\ws\\privado\\ana\\agentes\\vendas';
  const { allow, deny } = configuracaoDoAgenteProspeccao({ pastaDoAgente: pasta, raiz: 'C:\\Users\\ana\\ws', node: 'node', script: 'h.mjs', reposDir: 'C:/r' }).permissions;
  const base = '//c/Users/ana/ws/privado/ana/agentes/vendas';
  assert.ok(allow.includes(`Edit(${base}/**)`) && allow.includes(`Write(${base}/**)`), allow.join(' '));
  for (const t of ['Edit', 'Write']) assert.ok(deny.includes(`${t}(${base}/AGENTE.md)`), t);
  assert.ok(deny.includes('Read(//c/Users/ana/ws/config/**)'));
  assert.ok(![...allow, ...deny].some((r) => /\(\w:/.test(r)), 'nenhuma regra com letra de unidade solta');
});

test('rotina: as duas tools do MCP rotina entram no allow só com a opção', () => {
  const base = { node: 'node', script: 'h.mjs', reposDir: '/srv/repos' };
  const duas = ['mcp__rotina__propor_cron', 'mcp__rotina__crons'];
  for (const escrita of [false, true]) {
    const com = configuracaoDaSessao({ ...base, escrita, rotina: true }).permissions.allow;
    for (const t of duas) assert.ok(com.includes(t), t);
    const sem = configuracaoDaSessao({ ...base, escrita }).permissions.allow;
    for (const t of duas) assert.ok(!sem.includes(t), t);
  }
  const p = configuracaoDoAgenteProspeccao({ ...base, pastaDoAgente: '/srv/ws/privado/gustavo/agentes/p', raiz: '/srv/ws', rotina: true }).permissions.allow;
  for (const t of duas) assert.ok(p.includes(t), t);
});

test('soLeituraEm: Edit e Write negados nas pastas do contexto, o resto das settings igual; sem pastas nada muda', () => {
  const base = configuracaoDaSessao({ escrita: true, node: 'node', script: 's.mjs', reposDir: '/r' });
  assert.equal(soLeituraEm(base, []), base);
  const s = soLeituraEm(base, ['/srv/brain/Projects/casa', 'C:\\brain\\Skills\\anotar']);
  assert.deepEqual(s.permissions.allow, base.permissions.allow);
  for (const r of ['Edit(//srv/brain/Projects/casa/**)', 'Write(//srv/brain/Projects/casa/**)', 'Edit(//c/brain/Skills/anotar/**)', 'Write(//c/brain/Skills/anotar/**)']) assert.ok(s.permissions.deny.includes(r), r);
  assert.equal(base.permissions.deny.some((r) => r.includes('Projects')), false, 'não muda as settings de quem chamou');
});
