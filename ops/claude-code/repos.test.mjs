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

test('repo-travado: o servidor puxa só fast-forward, sem hooks e sem prompt; falha não derruba a conversa', async () => {
  const chamadas = [];
  const executar = async (cmd, args, o = {}) => { chamadas.push([cmd, args, o.env]); return { status: 0, stdout: '', stderr: '' }; };
  assert.deepEqual(await atualizarRepoTravado({ pasta: '/r/repo-travado', executar }), { ok: true });
  const [cmd, args, env] = chamadas[0];
  assert.equal(cmd, 'git');
  assert.deepEqual(args.slice(0, 2), ['-C', '/r/repo-travado']);
  assert.ok(args.some((a) => /^core\.hooksPath=/.test(a)), 'hooks desligados');
  assert.deepEqual(args.slice(-3), ['pull', '--ff-only', '--no-rebase']);
  assert.equal(env.GIT_TERMINAL_PROMPT, '0');
  const falha = async () => ({ status: 1, stdout: '', stderr: 'fatal: Not possible to fast-forward, aborting.\nmais' });
  assert.deepEqual(await atualizarRepoTravado({ pasta: '/r/repo-travado', executar: falha }), { ok: false, motivo: 'fatal: Not possible to fast-forward, aborting.' });
  const quebra = async () => { throw new Error('spawn git ENOENT'); };
  assert.deepEqual(await atualizarRepoTravado({ pasta: '/r/repo-travado', executar: quebra }), { ok: false, motivo: 'spawn git ENOENT' });
});
