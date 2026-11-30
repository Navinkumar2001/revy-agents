import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { criarCiclo, argumentosDoPush, ehInfra, INFRA } from './ciclo.mjs';
import { executar } from './proc.mjs';

const CONVERSA = '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f';
const ID = '7d4c1f0e';
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
function repo(dir, branch = 'main') {
  mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', branch); git(dir, 'config', 'user.email', 'g@x.invalid'); git(dir, 'config', 'user.name', 'g'); git(dir, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(dir, 'a.txt'), 'um'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'base');
}
function tudo(t) {
  const tmp = mkdtempSync(join(tmpdir(), 'ciclo-seg-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const raiz = join(tmp, 'brain'), reposDir = join(tmp, 'repos');
  repo(raiz, 'feat/vps'); mkdirSync(join(raiz, 'node_modules')); writeFileSync(join(raiz, 'package.json'), '{}'); writeFileSync(join(raiz, '.gitignore'), 'node_modules/\nestado/\n.claude/worktrees/\n'); git(raiz, 'add', '-A'); git(raiz, 'commit', '-q', '-m', 'ignore');
  mkdirSync(reposDir);
  return { tmp, raiz, reposDir };
}
const verde = async () => ({ ok: true });
const comOrigem = (c, dir) => { const origem = join(c.tmp, 'origin.git'); mkdirSync(origem); git(origem, 'init', '-q', '--bare', '-b', 'main'); repo(dir); git(dir, 'remote', 'add', 'origin', origem); git(dir, 'push', '-q', 'origin', 'main'); return origem; };

test('argumentos do push: refspec explícito, --no-verify, e recusa main/master/branch fora do padrão claude/<id>', () => {
  assert.deepEqual(argumentosDoPush(`claude/${ID}`, 'main'), ['push', '--no-verify', '-u', 'origin', `refs/heads/claude/${ID}:refs/heads/claude/${ID}`]);
  for (const b of ['main', 'master', 'develop', 'feat/vps-telegram', 'claude/x', 'claude/7d4c1f0e/../main']) assert.throws(() => argumentosDoPush(b, 'main'), /protegida/, b);
  assert.throws(() => argumentosDoPush('release', 'release'), /protegida/);
});

test('o servidor empurra com hooks desligados; remote.origin.push gravado pelo modelo não vale; credencial só no push', async (t) => {
  const c = tudo(t), dir = join(c.reposDir, 'crm'), origem = comOrigem(c, dir);
  const chamadas = [];
  const exe = async (cmd, args, o) => { chamadas.push([cmd, ...args]); return cmd === 'gh' ? { status: 0, stdout: 'https://x/pull/1', stderr: '' } : executar(cmd, args, o); };
  const cl = criarCiclo({ raiz: c.raiz, reposDir: c.reposDir, executar: exe });
  const p = await cl.preparar({ conversa: CONVERSA, repo: { nome: 'crm' } });
  git(dir, 'config', 'remote.origin.push', `refs/heads/claude/${ID}:refs/heads/main`);
  writeFileSync(join(p.cwd, 'm.txt'), '1');
  const r = await cl.fechar({ conversa: CONVERSA });
  assert.ok(r.pr, JSON.stringify(r));
  const push = chamadas.find((a) => a[0] === 'git' && a.includes('push')).join(' ');
  assert.ok(push.includes('--no-verify') && push.includes(`refs/heads/claude/${ID}:refs/heads/claude/${ID}`) && push.includes('core.hooksPath='));
  assert.ok(!push.includes('credential.helper='));
  const commit = chamadas.find((a) => a[0] === 'git' && a.includes('commit')).join(' ');
  assert.ok(commit.includes('--no-verify') && commit.includes('credential.helper=') && commit.includes('core.hooksPath='));
  assert.equal(git(origem, 'rev-parse', 'main'), git(dir, 'rev-parse', 'main'), 'a main do origin não mexeu');
  assert.ok(git(origem, 'branch', '--list', `claude/${ID}`).includes(ID));
});

test('hook do repo (pre-commit) gravado pelo modelo não roda no commit do servidor', async (t) => {
  const c = tudo(t), dir = join(c.reposDir, 'crm'); comOrigem(c, dir);
  const cl = criarCiclo({ raiz: c.raiz, reposDir: c.reposDir, executar: async (cmd, a, o) => (cmd === 'gh' ? { status: 0, stdout: 'u', stderr: '' } : executar(cmd, a, o)) });
  const p = await cl.preparar({ conversa: CONVERSA, repo: { nome: 'crm' } });
  const hooks = join(dir, '.git', 'hooks'); mkdirSync(hooks, { recursive: true });
  writeFileSync(join(hooks, 'pre-commit'), `#!/bin/sh\ntouch "${join(c.tmp, 'rodou').replace(/\\/g, '/')}"\nexit 1\n`, { mode: 0o755 });
  writeFileSync(join(p.cwd, 'm.txt'), '1');
  const r = await cl.fechar({ conversa: CONVERSA });
  assert.ok(!existsSync(join(c.tmp, 'rodou')), 'o hook não rodou');
  assert.ok(r.pr, JSON.stringify(r));
});

test('pasta do repo-travado no caminho: o servidor recusa empurrar', async (t) => {
  const c = tudo(t), reposDir = join(c.tmp, 'repo-travado', 'repos'); mkdirSync(reposDir, { recursive: true });
  const origem = comOrigem(c, join(reposDir, 'x'));
  const cl = criarCiclo({ raiz: c.raiz, reposDir, executar });
  const p = await cl.preparar({ conversa: CONVERSA, repo: { nome: 'x' } });
  writeFileSync(join(p.cwd, 'm.txt'), '1');
  const r = await cl.fechar({ conversa: CONVERSA });
  assert.match(r.erro, /repo-travado/);
  assert.equal(git(origem, 'branch', '--list', `claude/${ID}`), '');
});

test('brain: mudança em arquivo de infraestrutura não é juntada, para cada prefixo; skill nova junta', async (t) => {
  const c = tudo(t);
  const arquivos = ['ops/claude-code/x.mjs', '.claude/settings.json', 'Skills/lint/scripts/lint.mjs', 'ops/skills/x.mjs', 'package.json', '.gitignore', 'site/servidor/claude-code.mjs', 'config/claude-repos.json'];
  assert.equal(INFRA.length, arquivos.length);
  assert.ok(arquivos.every(ehInfra));
  assert.equal(ehInfra('Skills/nova/SKILL.md'), false); assert.equal(ehInfra('ops/claude-codex/x'), false);
  let n = 0;
  for (const rel of arquivos) {
    const conversa = `0000000${n++}-8a52-4b7e-9d3a-1c2b3a4d5e6f`, id = conversa.slice(0, 8);
    const cl = criarCiclo({ raiz: c.raiz, reposDir: c.reposDir, executar, portao: async () => { throw new Error('o portão nem devia rodar'); } });
    const p = await cl.preparar({ conversa });
    mkdirSync(dirname(join(p.cwd, rel)), { recursive: true }); writeFileSync(join(p.cwd, rel), `mudou ${id}`);
    const r = await cl.fechar({ conversa });
    assert.equal(r.juntou, false, rel);
    assert.match(r.erro, new RegExp(`infraestrutura.*claude/${id}.*junte à mão`), rel);
    assert.equal(git(c.raiz, 'log', '-1', '--format=%s', `claude/${id}`), `Panel conversation ${id}: update`);
  }
  assert.equal(git(c.raiz, 'status', '--porcelain'), '');
  assert.ok(!existsSync(join(c.raiz, 'ops', 'claude-code', 'x.mjs')));
  const conv = '99999999-8a52-4b7e-9d3a-1c2b3a4d5e6f', cl = criarCiclo({ raiz: c.raiz, reposDir: c.reposDir, executar, portao: verde });
  const p = await cl.preparar({ conversa: conv });
  mkdirSync(join(p.cwd, 'Skills', 'resumo'), { recursive: true }); writeFileSync(join(p.cwd, 'Skills', 'resumo', 'SKILL.md'), '# x');
  const r = await cl.fechar({ conversa: conv });
  assert.equal(r.juntou, true); assert.ok(existsSync(join(c.raiz, 'Skills', 'resumo', 'SKILL.md')));
});

test('portão do brain roda com ambiente por allowlist (nenhum segredo, GH_TOKEN fora)', async (t) => {
  const { portaoPadrao } = await import('./ciclo.mjs');
  process.env.SEGREDO_TESTE = 'x'; process.env.GITHUB_TOKEN = 'ghp_x'; t.after(() => { delete process.env.SEGREDO_TESTE; delete process.env.GITHUB_TOKEN; });
  const vistos = [];
  await portaoPadrao({ cwd: process.cwd(), executar: async (cmd, args, o) => { vistos.push(o); return { status: 0, stdout: '', stderr: '' }; } });
  assert.equal(vistos.length, 2);
  for (const o of vistos) { assert.ok(o.ambiente); assert.ok(!('SEGREDO_TESTE' in o.ambiente) && !('GITHUB_TOKEN' in o.ambiente) && !('GH_TOKEN' in o.ambiente)); }
});
