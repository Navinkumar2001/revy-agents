import test from 'node:test';
import assert from 'node:assert/strict';
import { ehBaseDeRotina, acharRepo as acharRepoCru, atualizarSoLeitura, garantirClone as garantirCloneCru, pastaDoRepo as pastaDoRepoCru, permitidoNaConversa, PUSHURL_INVALIDA, prepararBase as prepararBaseCru, removerBase, REF_VALIDA } from './repos.mjs';

// Fixture do cliente do dono (config/cliente.json, repos): a conta dele e o caixa-de-ferramentas só leitura.
const UB = 'AcmeLabs/caixa-de-ferramentas';
const VPS = { donos: ['gustavocardoso'], soLeitura: [UB] };
const acharRepo = (t, o = {}) => acharRepoCru(t, { ...VPS, ...o });
const garantirClone = (o) => garantirCloneCru({ ...VPS, ...o });
const pastaDoRepo = (s, o = {}) => pastaDoRepoCru(s, { soLeitura: VPS.soLeitura, ...o });
const prepararBase = (o) => prepararBaseCru({ slug: UB, ...o });
const atualizarRepoTravado = (o) => atualizarSoLeitura({ slug: UB, ...o });
import { TRAVAS_GIT } from './git-seguro.mjs';
import { join, resolve } from 'node:path';

const apelidos = { 'caixa-de-ferramentas': { repo: 'AcmeLabs/caixa-de-ferramentas', apelidos: ['repo travado'] }, crm: { repo: 'gustavocardoso/crm-exemplo', apelidos: ['crm'] } };
const local = ['loja-exemplo', 'site'];

test('acha o repo citado: pasta local, apelido, dono/nome explícito, caixa-de-ferramentas', () => {
  assert.deepEqual(acharRepo('no loja-exemplo, corrige o botão', { local, apelidos }), { nome: 'loja-exemplo', repo: null });
  assert.deepEqual(acharRepo('No CRM, muda a mensagem', { local, apelidos }), { nome: 'crm', repo: 'gustavocardoso/crm-exemplo' });
  assert.deepEqual(acharRepo('olha o gustavocardoso/novo-app e lista os arquivos', { local, apelidos }), { nome: 'novo-app', repo: 'gustavocardoso/novo-app' });
  assert.deepEqual(acharRepo('no repo travado, onde fica o login?', { local, apelidos }), { nome: 'caixa-de-ferramentas', repo: 'AcmeLabs/caixa-de-ferramentas' });
  assert.deepEqual(acharRepo('lê AcmeLabs/caixa-de-ferramentas', { local, apelidos }), { nome: 'caixa-de-ferramentas', repo: 'AcmeLabs/caixa-de-ferramentas' });
});

test('sem repo citado volta null (o brain)', () => {
  assert.equal(acharRepo('cria uma skill de resumo semanal', { local, apelidos }), null);
});

test('recusa dono de fora, caminho torto e nome com barra', () => {
  for (const t of ['clona outro/x', 'no repo ../x', 'gustavocardoso/../etc', 'gustavocardoso/a/b/c', 'AcmeLabs/outro-repo', 'no repo /etc/passwd'])
    assert.equal(acharRepo(t, { local, apelidos }), null, t);
});

function falso(existentes = []) {
  const chamadas = [];
  const executar = async (cmd, args, o = {}) => { chamadas.push([cmd, ...args]); return { status: 0, stdout: '', stderr: '' }; };
  return { chamadas, executar, existe: (p) => existentes.includes(p) };
}

test('clona na primeira vez com gh, só de repo permitido, e não clona de novo', async () => {
  const f = falso();
  await garantirClone({ nome: 'crm', repo: 'gustavocardoso/bot', reposDir: '/r', ...f });
  assert.deepEqual(f.chamadas[0], ['gh', 'repo', 'clone', 'gustavocardoso/bot', '/r/crm']);
  const g = falso(['/r/crm']);
  await garantirClone({ nome: 'crm', repo: 'gustavocardoso/bot', reposDir: '/r', ...g });
  assert.equal(g.chamadas.length, 0);
  await assert.rejects(garantirClone({ nome: 'x', repo: 'outro/x', reposDir: '/r', ...falso() }), /não permitido/);
  await assert.rejects(garantirClone({ nome: '../x', repo: 'gustavocardoso/x', reposDir: '/r', ...falso() }), /nome/i);
});

test('caixa-de-ferramentas: pushurl inválido logo depois do clone e também com o clone já existente', async () => {
  const f = falso();
  await garantirClone({ nome: 'caixa-de-ferramentas', repo: 'AcmeLabs/caixa-de-ferramentas', reposDir: '/r', ...f });
  assert.deepEqual(f.chamadas.at(-1), ['git', '-C', '/r/caixa-de-ferramentas', 'config', 'remote.origin.pushurl', PUSHURL_INVALIDA]);
  const g = falso(['/r/caixa-de-ferramentas']);
  await garantirClone({ nome: 'caixa-de-ferramentas', repo: 'AcmeLabs/caixa-de-ferramentas', reposDir: '/r', ...g });
  assert.deepEqual(g.chamadas, [['git', '-C', '/r/caixa-de-ferramentas', 'config', 'remote.origin.pushurl', PUSHURL_INVALIDA]]);
  assert.ok(!PUSHURL_INVALIDA.includes('github.com'));
});

test('falha ao configurar o pushurl derruba a preparação (sem trava, sem sessão no caixa-de-ferramentas)', async () => {
  const executar = async (cmd, args) => (args.includes('config') ? { status: 1, stdout: '', stderr: 'x' } : { status: 0, stdout: '', stderr: '' });
  await assert.rejects(garantirClone({ nome: 'caixa-de-ferramentas', repo: 'AcmeLabs/caixa-de-ferramentas', reposDir: '/r', executar, existe: () => true }), /pushurl/);
});

const CONFIG_UB = ['core.repositoryformatversion=0', 'core.filemode=true', 'core.bare=false', 'core.logallrefupdates=true',
  'remote.origin.url=https://github.com/AcmeLabs/caixa-de-ferramentas.git', 'remote.origin.fetch=+refs/heads/*:refs/remotes/origin/*',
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

test('caixa-de-ferramentas: o servidor puxa só fast-forward, com ambiente mínimo e git sem nada que execute', async () => {
  const antes = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = 'SEGREDO_DO_ENV';
  try {
    const f = gitFalso();
    assert.deepEqual(await atualizarRepoTravado({ pasta: '/r/caixa-de-ferramentas', executar: f.executar }), { ok: true });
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
    assert.deepEqual(pull.args.slice(0, 2), ['-C', '/r/caixa-de-ferramentas']);
    assert.deepEqual(pull.args.slice(-3), ['fetch', '--prune', 'origin'], 'só busca: quem avança é a worktree da conversa');
  } finally {
    if (antes === undefined) delete process.env.GITHUB_TOKEN; else process.env.GITHUB_TOKEN = antes;
  }
});

test('caixa-de-ferramentas: config local fora da lista ou remoto trocado não puxa', async () => {
  for (const extra of ['core.fsmonitor=/tmp/x', 'filter.x.smudge=sh -c id', 'core.sshcommand=ssh -o x', 'include.path=/tmp/c', 'url.https://evil/.insteadof=https://github.com/']) {
    const f = gitFalso([...CONFIG_UB, extra]);
    const r = await atualizarRepoTravado({ pasta: '/r/caixa-de-ferramentas', executar: f.executar });
    assert.equal(r.ok, false, extra);
    assert.match(r.motivo, /config/);
    assert.equal(f.pulls().length, 0, extra);
  }
  for (const url of ['https://github.com/AcmeLabs/caixa-de-ferramentas-x.git', 'https://evil.example/github.com/AcmeLabs/caixa-de-ferramentas.git', 'git@github.com:AcmeLabs/caixa-de-ferramentas.git', 'ext::sh -c id']) {
    const f = gitFalso(CONFIG_UB.map((l) => (l.startsWith('remote.origin.url=') ? `remote.origin.url=${url}` : l)));
    const r = await atualizarRepoTravado({ pasta: '/r/caixa-de-ferramentas', executar: f.executar });
    assert.equal(r.ok, false, url);
    assert.equal(f.pulls().length, 0, url);
  }
});

test('caixa-de-ferramentas: dois pulls na mesma pasta não se sobrepõem', async () => {
  let rodando = 0, maximo = 0;
  const executar = async (cmd, args) => {
    if (args.includes('--list')) return { status: 0, stdout: CONFIG_UB.join('\n'), stderr: '' };
    rodando++; maximo = Math.max(maximo, rodando);
    await new Promise((ok) => setTimeout(ok, 10));
    rodando--;
    return { status: 0, stdout: '', stderr: '' };
  };
  await Promise.all([atualizarRepoTravado({ pasta: '/r/caixa-de-ferramentas', executar }), atualizarRepoTravado({ pasta: '/r/caixa-de-ferramentas', executar })]);
  assert.equal(maximo, 1);
});

test('caixa-de-ferramentas: falha no pull não derruba a conversa', async () => {
  const falha = gitFalso(CONFIG_UB, { status: 1, stdout: '', stderr: 'fatal: Not possible to fast-forward, aborting.\nmais' }).executar;
  assert.deepEqual(await atualizarRepoTravado({ pasta: '/r/caixa-de-ferramentas', executar: falha }), { ok: false, motivo: 'fatal: Not possible to fast-forward, aborting.' });
  const quebra = async () => { throw new Error('spawn git ENOENT'); };
  assert.deepEqual(await atualizarRepoTravado({ pasta: '/r/caixa-de-ferramentas', executar: quebra }), { ok: false, motivo: 'spawn git ENOENT' });
});

// ---------- cards da esteira: qualquer repo (repo livre) ----------
test('pastaDoRepo: dono de donosMain fica com o nome; os outros ganham <dono minúsculo>--<nome>', async () => {
  assert.equal(pastaDoRepo('acme/App', { donos: ['dono1'] }), 'acme--App');
  assert.equal(pastaDoRepo('Dono1/x', { donos: ['dono1'] }), 'x');
  assert.equal(pastaDoRepo('ACME/app', { donos: [] }), 'acme--app');
  assert.equal(pastaDoRepo('AcmeLabs/caixa-de-ferramentas', { donos: [] }), 'caixa-de-ferramentas', 'o caixa-de-ferramentas fica na pasta de sempre (as travas por nome valem)');
  assert.equal(pastaDoRepo('dono1/.github', { donos: ['dono1'] }), 'dono1--.github', 'nome que não vira pasta sozinho ganha o dono');
  const maior = `${'a'.repeat(39)}/${'b'.repeat(100)}`, longo = pastaDoRepo(maior, { donos: [] });
  assert.equal(longo, `${'a'.repeat(39)}--${'b'.repeat(100)}`);
  assert.equal(await garantirClone({ card: true, repo: maior, nome: longo, reposDir: '/r', ...falso() }), `/r/${longo}`, 'o maior slug válido ainda cabe numa pasta');
  for (const ruim of ['-x/y', 'a/../b', 'a/b --upload-pack', 'git@evil:x/y', 'a/b/c', '', null, 'a/.', 'a/..'])
    assert.throws(() => pastaDoRepo(ruim, { donos: ['a'] }), /repo inválido/, String(ruim));
});

function remotoFalso(url, existentes = []) {
  const chamadas = [];
  const executar = async (cmd, args) => {
    chamadas.push([cmd, ...args]);
    if (args.includes('--get')) return url === null ? { status: 1, stdout: '', stderr: '' } : { status: 0, stdout: `${url}\n`, stderr: '' };
    return { status: 0, stdout: '', stderr: '' };
  };
  return { chamadas, executar, existe: (p) => existentes.includes(p) };
}

test('garantirClone de card: clona qualquer repo válido com gh, nunca slug hostil', async () => {
  const f = falso();
  assert.equal(await garantirClone({ card: true, repo: 'acme/app', nome: 'acme--app', reposDir: '/r', ...f }), '/r/acme--app');
  assert.deepEqual(f.chamadas, [['gh', 'repo', 'clone', 'acme/app', '/r/acme--app']]);
  for (const ruim of ['-x/y', 'a/../b', 'a/b --upload-pack', 'git@evil:x/y', null]) {
    const g = falso();
    await assert.rejects(garantirClone({ card: true, repo: ruim, nome: 'x', reposDir: '/r', ...g }), /repo inválido/, String(ruim));
    assert.equal(g.chamadas.length, 0, String(ruim));
  }
});

test('garantirClone de card: pasta que já existe tem que ser do mesmo repo', async () => {
  for (const url of ['https://github.com/acme/app.git', 'git@github.com:ACME/App.git', 'https://github.com/acme/app']) {
    const f = remotoFalso(url, ['/r/acme--app']);
    assert.equal(await garantirClone({ card: true, repo: 'acme/app', nome: 'acme--app', reposDir: '/r', ...f }), '/r/acme--app', url);
    assert.ok(!f.chamadas.some((c) => c[0] === 'gh'), 'não clona de novo');
    const get = f.chamadas.find((c) => c.includes('--get'));
    assert.deepEqual(get.slice(0, 3), ['git', '-C', '/r/acme--app']);
    assert.deepEqual(get.slice(-3), ['config', '--get', 'remote.origin.url']);
  }
  const outro = remotoFalso('https://github.com/dono1/app.git', ['/r/app']);
  await assert.rejects(garantirClone({ card: true, repo: 'acme/app', nome: 'app', reposDir: '/r', ...outro }), (e) => e.message === 'A pasta app em ~/repos é de outro repo (dono1/app).');
  const semRemoto = remotoFalso(null, ['/r/app']);
  await assert.rejects(garantirClone({ card: true, repo: 'acme/app', nome: 'app', reposDir: '/r', ...semRemoto }), /A pasta app em ~\/repos é de outro repo/);
  // github.com/acme/app no meio de outra URL não passa por um clone do acme/app.
  for (const url of ['https://evil.example/github.com/acme/app.git', 'ext::sh -c id github.com/acme/app']) {
    const f = remotoFalso(url, ['/r/acme--app']);
    await assert.rejects(garantirClone({ card: true, repo: 'acme/app', nome: 'acme--app', reposDir: '/r', ...f }), /é de outro repo/, url);
  }
});

test('garantirClone sem card segue só com os repos permitidos', async () => {
  await assert.rejects(garantirClone({ nome: 'x', repo: 'outro/x', reposDir: '/r', ...falso() }), /não permitido/);
  await assert.rejects(garantirClone({ nome: 'acme--app', repo: 'acme/app', reposDir: '/r', ...falso() }), /não permitido/);
});

// prepararBase / removerBase
const REPOS = '/r';
const PASTA = '/r/app';
const DESTINO = '/r/.worktrees/rotinas/abc';
function gitBase(falha = () => false) {
  const chamadas = [];
  const executar = async (cmd, args, o = {}) => { chamadas.push([cmd, args, o]); return falha(args) ? { status: 1, stdout: '', stderr: 'x\ny' } : { status: 0, stdout: '', stderr: '' }; };
  return { chamadas, executar };
}

test('busca e cria worktree destacada na base', async () => {
  const { chamadas, executar } = gitBase();
  assert.equal(await prepararBase({ pasta: PASTA, base: 'main', destino: DESTINO, executar }), DESTINO);
  assert.deepEqual(chamadas[0].slice(0, 2), ['git', ['-C', PASTA, ...TRAVAS_GIT, 'fetch', 'origin', 'main']]);
  assert.equal(chamadas[0][2].tempo, 60_000);
  assert.deepEqual(chamadas[1].slice(0, 2), ['git', ['-C', PASTA, ...TRAVAS_GIT, '-c', 'core.symlinks=false', 'worktree', 'add', '--detach', DESTINO, 'origin/main']]);
  assert.equal(chamadas.length, 2);
});

test('caixa-de-ferramentas busca pelo atualizarRepoTravado (config conferida)', async () => {
  const pasta = '/r/caixa-de-ferramentas';
  const chamadas = [];
  const executar = async (cmd, args, o = {}) => {
    chamadas.push(args);
    if (args.includes('--list')) return { status: 0, stdout: CONFIG_UB.join('\n') + '\n', stderr: '' };
    return { status: 0, stdout: '', stderr: '' };
  };
  await prepararBase({ pasta, base: 'main', destino: '/r/.worktrees/rotinas/u1', repoTravado: true, executar });
  assert.ok(chamadas.some((a) => a.includes('--list')));
  assert.ok(chamadas.some((a) => a.includes('--prune')));
  assert.ok(chamadas.at(-1).includes('worktree'));
  const ruim = async (cmd, args) => (args.includes('--list') ? { status: 0, stdout: [...CONFIG_UB, 'core.sshcommand=x'].join('\n'), stderr: '' } : { status: 0, stdout: '', stderr: '' });
  await assert.rejects(prepararBase({ pasta, base: 'main', destino: '/r/.worktrees/rotinas/u2', repoTravado: true, executar: ruim }), /só leitura/);
});

test('base inválida lança antes de chamar o git', async () => {
  const { chamadas, executar } = gitBase();
  for (const base of ['-x', 'a..b', '', 'a b', 'a;b', '$(x)', undefined, 'x'.repeat(201)])
    await assert.rejects(prepararBase({ pasta: PASTA, base, destino: DESTINO, executar }));
  assert.equal(chamadas.length, 0);
  assert.ok(REF_VALIDA.test('feat/x-1.2'));
});

test('destino fora de .worktrees/rotinas lança antes do git', async () => {
  const { chamadas, executar } = gitBase();
  for (const destino of ['/etc', '/r/app', '/r/.worktrees/rotinas', '/r/.worktrees/rotinas/a/b', '/r/.worktrees/rotinas/..', '', undefined])
    await assert.rejects(prepararBase({ pasta: PASTA, base: 'main', destino, executar }), undefined, String(destino));
  assert.equal(chamadas.length, 0);
});

test('falha do fetch ou do worktree add lança', async () => {
  await assert.rejects(prepararBase({ pasta: PASTA, base: 'main', destino: DESTINO, executar: gitBase((a) => a.includes('fetch')).executar }), /busquei/);
  await assert.rejects(prepararBase({ pasta: PASTA, base: 'main', destino: DESTINO, executar: gitBase((a) => a.includes('worktree')).executar }), /worktree/);
});

test('removerBase tira a worktree e não lança se o git falhar', async () => {
  const { chamadas, executar } = gitBase();
  await removerBase({ pasta: PASTA, destino: DESTINO, executar });
  assert.deepEqual(chamadas[0].slice(0, 2), ['git', ['-C', PASTA, ...TRAVAS_GIT, 'worktree', 'remove', '--force', DESTINO]]);
  await removerBase({ pasta: PASTA, destino: DESTINO, executar: async () => { throw new Error('boom'); } });
  await removerBase({ pasta: PASTA, destino: DESTINO, executar: gitBase(() => true).executar });
});

test('removerBase não toca em destino fora da pasta de worktrees', async () => {
  const { chamadas, executar } = gitBase();
  for (const destino of ['/etc', '/r/app', '/r/.worktrees/rotinas', '/r/.worktrees/rotinas/..', '', undefined]) await removerBase({ pasta: PASTA, destino, executar });
  assert.equal(chamadas.length, 0);
});

test('ehBaseDeRotina: só filho direto de <repos>/.worktrees/rotinas', () => {
  const repos = resolve('/srv/repos');
  assert.equal(ehBaseDeRotina(repos, join(repos, '.worktrees', 'rotinas', 'r1')), true);
  for (const d of [join(repos, '.worktrees', 'rotinas'), join(repos, '.worktrees', 'rotinas', 'r1', 'x'), join(repos, '.worktrees', 'rotinas', '..', 'r1'), join(repos, 'x'), resolve('/etc'), '', undefined]) assert.equal(ehBaseDeRotina(repos, d), false, String(d));
});

test('o clone roda sem o GITHUB_TOKEN do .env: o gh usa o login guardado, que alcança a org da Acme', async () => {
  const antes = { GITHUB_TOKEN: process.env.GITHUB_TOKEN, GH_TOKEN: process.env.GH_TOKEN };
  process.env.GITHUB_TOKEN = 'token-do-env'; process.env.GH_TOKEN = 'outro-token';
  try {
    const opcoes = [];
    const executar = async (cmd, args, o = {}) => { opcoes.push(o); return { status: 0, stdout: '', stderr: '' }; };
    await garantirClone({ nome: 'caixa-de-ferramentas', repo: 'AcmeLabs/caixa-de-ferramentas', reposDir: '/r', executar, existe: () => false, repoTravado: true, card: true });
    const amb = opcoes[0].ambiente;
    assert.ok(amb, 'o clone passa um ambiente por allowlist');
    assert.equal(amb.GITHUB_TOKEN, undefined);
    assert.equal(amb.GH_TOKEN, undefined);
    assert.equal(amb.GIT_TERMINAL_PROMPT, '0');
  } finally {
    for (const [k, v] of Object.entries(antes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

// ---------- repos do cliente: listas vazias (o padrão) e a do dono ----------
test('sem repos.soLeitura, um caixa-de-ferramentas de outra conta é um repo comum (pasta com dono, sem pushurl inválido)', async () => {
  assert.deepEqual(acharRepoCru('no repo acme/caixa-de-ferramentas', {}), { nome: 'acme--caixa-de-ferramentas', repo: 'acme/caixa-de-ferramentas' });
  assert.equal(pastaDoRepoCru('acme/caixa-de-ferramentas', {}), 'acme--caixa-de-ferramentas');
  assert.equal(pastaDoRepoCru('AcmeLabs/caixa-de-ferramentas', {}), 'acmelabs--caixa-de-ferramentas', 'sem a lista, nem o do dono tem pasta especial');
  const f = falso();
  await garantirCloneCru({ nome: 'caixa-de-ferramentas', repo: 'acme/caixa-de-ferramentas', reposDir: '/r', ...f });
  assert.ok(!f.chamadas.some((c) => c.includes('remote.origin.pushurl')), 'nada de pushurl inválido');
});

test('com repos.soLeitura, só o repo da lista tem a pasta e a trava; outro dono com o mesmo nome ganha pasta própria', async () => {
  assert.equal(pastaDoRepo('gustavocardoso/caixa-de-ferramentas', { donos: ['gustavocardoso'] }), 'gustavocardoso--caixa-de-ferramentas');
  assert.deepEqual(acharRepo('no gustavocardoso/caixa-de-ferramentas'), { nome: 'gustavocardoso--caixa-de-ferramentas', repo: 'gustavocardoso/caixa-de-ferramentas' });
  assert.deepEqual(acharRepoCru('lê acme/somente agora', { soLeitura: ['acme/somente'] }), { nome: 'somente', repo: 'acme/somente' });
  const f = falso(['/r/somente']);
  await garantirCloneCru({ nome: 'somente', repo: 'acme/somente', reposDir: '/r', soLeitura: ['acme/somente'], ...f });
  assert.deepEqual(f.chamadas, [['git', '-C', '/r/somente', 'config', 'remote.origin.pushurl', PUSHURL_INVALIDA]]);
});

test('sem repos.donos, a conversa comum aceita qualquer dono/nome válido; caminho torto não', async () => {
  assert.equal(permitidoNaConversa('acme/app', {}), true);
  for (const ruim of ['../x', 'a/b/c', 'acme/..', '-x/y', 'acme/-x', '', null]) assert.equal(permitidoNaConversa(ruim, {}), false, String(ruim));
  const f = falso();
  assert.equal(await garantirCloneCru({ nome: 'acme--app', repo: 'acme/app', reposDir: '/r', ...f }), '/r/acme--app');
  assert.deepEqual(f.chamadas[0], ['gh', 'repo', 'clone', 'acme/app', '/r/acme--app']);
  for (const ruim of ['../x', 'a/b/c']) await assert.rejects(garantirCloneCru({ nome: 'x', repo: ruim, reposDir: '/r', ...falso() }), /não permitido/, ruim);
  // o chat acha o repo por endereço do GitHub ou depois de "repo"; caminho de arquivo não vira repo
  assert.deepEqual(acharRepoCru('no repo acme/app, corrige o login', {}), { nome: 'acme--app', repo: 'acme/app' });
  assert.deepEqual(acharRepoCru('olha https://github.com/acme/app/pull/3', {}), { nome: 'acme--app', repo: 'acme/app' });
  for (const t of ['no repo ../x', 'no repo a/b/c', 'edita site/servidor.mjs', 'e/ou isso', 'acme/app'])
    assert.equal(acharRepoCru(t, {}), null, t);
});

test('com repos.donos do dono, acme/app é recusado na conversa comum, como antes', async () => {
  assert.equal(permitidoNaConversa('acme/app', VPS), false);
  assert.equal(permitidoNaConversa('gustavocardoso/x', VPS), true);
  assert.equal(permitidoNaConversa(UB, VPS), true);
  await assert.rejects(garantirClone({ nome: 'acme--app', repo: 'acme/app', reposDir: '/r', ...falso() }), /não permitido/);
  assert.equal(acharRepo('no repo acme/app'), null);
});

test('o fetch do repo só leitura confere o remoto contra o slug da lista', async () => {
  const comUrl = (url) => async (cmd, args) => (args.includes('--list') ? { status: 0, stdout: [...CONFIG_UB.filter((l) => !l.startsWith('remote.origin.url=')), `remote.origin.url=${url}`].join('\n'), stderr: '' } : { status: 0, stdout: '', stderr: '' });
  assert.deepEqual(await atualizarSoLeitura({ pasta: '/r/somente', slug: 'acme/somente', executar: comUrl('https://github.com/acme/somente.git') }), { ok: true });
  assert.equal((await atualizarSoLeitura({ pasta: '/r/somente', slug: 'acme/somente', executar: comUrl('https://github.com/AcmeLabs/caixa-de-ferramentas.git') })).ok, false);
  assert.equal((await atualizarSoLeitura({ pasta: '/r/somente', slug: null, executar: comUrl('https://github.com/acme/somente.git') })).ok, false);
});
