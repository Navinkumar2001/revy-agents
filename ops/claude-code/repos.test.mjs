import test from 'node:test';
import assert from 'node:assert/strict';
import { acharRepo, atualizarRepoTravado, garantirClone, PUSHURL_INVALIDA } from './repos.mjs';

const apelidos = { 'repo-travado': { repo: 'AcmeLabs/repo-travado', apelidos: ['repo travado'] }, crm: { repo: 'gacherubini/crm-exemplo', apelidos: ['crm'] } };
const local = ['loja-exemplo', 'site'];

test('acha o repo citado: pasta local, apelido, dono/nome explícito, repo-travado', () => {
  assert.deepEqual(acharRepo('no loja-exemplo, corrige o botão', { local, apelidos }), { nome: 'loja-exemplo', repo: null });
  assert.deepEqual(acharRepo('No CRM, muda a mensagem', { local, apelidos }), { nome: 'crm', repo: 'gacherubini/crm-exemplo' });
  assert.deepEqual(acharRepo('olha o gacherubini/novo-app e lista os arquivos', { local, apelidos }), { nome: 'novo-app', repo: 'gacherubini/novo-app' });
  assert.deepEqual(acharRepo('no repo travado, onde fica o login?', { local, apelidos }), { nome: 'repo-travado', repo: 'AcmeLabs/repo-travado' });
  assert.deepEqual(acharRepo('lê AcmeLabs/repo-travado', { local, apelidos }), { nome: 'repo-travado', repo: 'AcmeLabs/repo-travado' });
});

test('sem repo citado volta null (o brain)', () => {
  assert.equal(acharRepo('cria uma skill de resumo semanal', { local, apelidos }), null);
});

test('recusa dono de fora, caminho torto e nome com barra', () => {
  for (const t of ['clona outro/x', 'no repo ../x', 'gacherubini/../etc', 'gacherubini/a/b/c', 'AcmeLabs/outro-repo', 'no repo /etc/passwd'])
    assert.equal(acharRepo(t, { local, apelidos }), null, t);
});

function falso(existentes = []) {
  const chamadas = [];
  const executar = async (cmd, args, o = {}) => { chamadas.push([cmd, ...args]); return { status: 0, stdout: '', stderr: '' }; };
  return { chamadas, executar, existe: (p) => existentes.includes(p) };
}

test('clona na primeira vez com gh, só de repo permitido, e não clona de novo', async () => {
  const f = falso();
  await garantirClone({ nome: 'crm', repo: 'gacherubini/bot', reposDir: '/r', ...f });
  assert.deepEqual(f.chamadas[0], ['gh', 'repo', 'clone', 'gacherubini/bot', '/r/crm']);
  const g = falso(['/r/crm']);
  await garantirClone({ nome: 'crm', repo: 'gacherubini/bot', reposDir: '/r', ...g });
  assert.equal(g.chamadas.length, 0);
  await assert.rejects(garantirClone({ nome: 'x', repo: 'outro/x', reposDir: '/r', ...falso() }), /não permitido/);
  await assert.rejects(garantirClone({ nome: '../x', repo: 'gacherubini/x', reposDir: '/r', ...falso() }), /nome/i);
});

test('repo-travado: pushurl inválido logo depois do clone e também com o clone já existente', async () => {
  const f = falso();
  await garantirClone({ nome: 'repo-travado', repo: 'AcmeLabs/repo-travado', reposDir: '/r', ...f });
  assert.deepEqual(f.chamadas.at(-1), ['git', '-C', '/r/repo-travado', 'config', 'remote.origin.pushurl', PUSHURL_INVALIDA]);
  const g = falso(['/r/repo-travado']);
  await garantirClone({ nome: 'repo-travado', repo: 'AcmeLabs/repo-travado', reposDir: '/r', ...g });
  assert.deepEqual(g.chamadas, [['git', '-C', '/r/repo-travado', 'config', 'remote.origin.pushurl', PUSHURL_INVALIDA]]);
  assert.ok(!PUSHURL_INVALIDA.includes('github.com'));
});

test('falha ao configurar o pushurl derruba a preparação (sem trava, sem sessão no repo-travado)', async () => {
  const executar = async (cmd, args) => (args.includes('config') ? { status: 1, stdout: '', stderr: 'x' } : { status: 0, stdout: '', stderr: '' });
  await assert.rejects(garantirClone({ nome: 'repo-travado', repo: 'AcmeLabs/repo-travado', reposDir: '/r', executar, existe: () => true }), /pushurl/);
});

const CONFIG_UB = ['core.repositoryformatversion=0', 'core.filemode=true', 'core.bare=false', 'core.logallrefupdates=true',
  'remote.origin.url=https://github.com/AcmeLabs/repo-travado.git', 'remote.origin.fetch=+refs/heads/*:refs/remotes/origin/*',
  `remote.origin.pushurl=${PUSHURL_INVALIDA}`, 'branch.main.remote=origin', 'branch.main.merge=refs/heads/main'];
function gitFalso(config = CONFIG_UB, pull = { status: 0, stdout: '', stderr: '' }) {
  const chamadas = [];
  const executar = async (cmd, args, o = {}) => {
    chamadas.push({ cmd, args, o });
    if (args.includes('--list')) return { status: 0, stdout: config.join('\n') + '\n', stderr: '' };
    return pull;
  };
  return { chamadas, executar, pulls: () => chamadas.filter((c) => c.args.includes('fetch') || c.args.includes('pull')) };
}

test('repo-travado: o servidor puxa só fast-forward, com ambiente mínimo e git sem nada que execute', async () => {
  const antes = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = 'SEGREDO_DO_ENV';
  try {
    const f = gitFalso();
    assert.deepEqual(await atualizarRepoTravado({ pasta: '/r/repo-travado', executar: f.executar }), { ok: true });
    for (const c of f.chamadas) {
      assert.equal(c.cmd, 'git');
      assert.ok(c.o.ambiente, 'ambiente por allowlist, não process.env');
      assert.equal(c.o.ambiente.GITHUB_TOKEN, undefined);
      assert.equal(c.o.ambiente.GIT_TERMINAL_PROMPT, '0');
      assert.equal(c.o.ambiente.GIT_CONFIG_NOSYSTEM, '1');
      for (const flag of ['core.fsmonitor=false', 'core.symlinks=false', 'submodule.recurse=false', 'protocol.allow=never', 'protocol.https.allow=always'])
        assert.ok(c.args.includes(flag), flag);
      assert.ok(c.args.some((a) => /^core\.hooksPath=/.test(a)), 'hooks desligados');
    }
    const [pull] = f.pulls();
    assert.deepEqual(pull.args.slice(0, 2), ['-C', '/r/repo-travado']);
    assert.deepEqual(pull.args.slice(-3), ['fetch', '--prune', 'origin'], 'só busca: quem avança é a worktree da conversa');
  } finally {
    if (antes === undefined) delete process.env.GITHUB_TOKEN; else process.env.GITHUB_TOKEN = antes;
  }
});

test('repo-travado: config local fora da lista ou remoto trocado não puxa', async () => {
  for (const extra of ['core.fsmonitor=/tmp/x', 'filter.x.smudge=sh -c id', 'core.sshcommand=ssh -o x', 'include.path=/tmp/c', 'url.https://evil/.insteadof=https://github.com/']) {
    const f = gitFalso([...CONFIG_UB, extra]);
    const r = await atualizarRepoTravado({ pasta: '/r/repo-travado', executar: f.executar });
    assert.equal(r.ok, false, extra);
    assert.match(r.motivo, /config/);
    assert.equal(f.pulls().length, 0, extra);
  }
  for (const url of ['https://github.com/AcmeLabs/repo-travado-x.git', 'https://evil.example/github.com/AcmeLabs/repo-travado.git', 'git@github.com:AcmeLabs/repo-travado.git', 'ext::sh -c id']) {
    const f = gitFalso(CONFIG_UB.map((l) => (l.startsWith('remote.origin.url=') ? `remote.origin.url=${url}` : l)));
    const r = await atualizarRepoTravado({ pasta: '/r/repo-travado', executar: f.executar });
    assert.equal(r.ok, false, url);
    assert.equal(f.pulls().length, 0, url);
  }
});

test('repo-travado: dois pulls na mesma pasta não se sobrepõem', async () => {
  let rodando = 0, maximo = 0;
  const executar = async (cmd, args) => {
    if (args.includes('--list')) return { status: 0, stdout: CONFIG_UB.join('\n'), stderr: '' };
    rodando++; maximo = Math.max(maximo, rodando);
    await new Promise((ok) => setTimeout(ok, 10));
    rodando--;
    return { status: 0, stdout: '', stderr: '' };
  };
  await Promise.all([atualizarRepoTravado({ pasta: '/r/repo-travado', executar }), atualizarRepoTravado({ pasta: '/r/repo-travado', executar })]);
  assert.equal(maximo, 1);
});

test('repo-travado: falha no pull não derruba a conversa', async () => {
  const falha = gitFalso(CONFIG_UB, { status: 1, stdout: '', stderr: 'fatal: Not possible to fast-forward, aborting.\nmais' }).executar;
  assert.deepEqual(await atualizarRepoTravado({ pasta: '/r/repo-travado', executar: falha }), { ok: false, motivo: 'fatal: Not possible to fast-forward, aborting.' });
  const quebra = async () => { throw new Error('spawn git ENOENT'); };
  assert.deepEqual(await atualizarRepoTravado({ pasta: '/r/repo-travado', executar: quebra }), { ok: false, motivo: 'spawn git ENOENT' });
});
