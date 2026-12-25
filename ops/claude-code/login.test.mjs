import test from 'node:test';
import assert from 'node:assert/strict';
import { BINARIO, DICA_LOGIN_APP, estadoDoClaude, executarSimples, versaoDoClaude } from './login.mjs';

test('BINARIO: CLAUDE_BIN manda; senão o instalador oficial em ~/.local/bin; senão o do PATH', () => {
  const home = '/home/g';
  assert.equal(BINARIO({ CLAUDE_BIN: ' /opt/claude ' }, { home, existe: () => true }), '/opt/claude');
  // a unit do painel não tem ~/.local/bin no PATH (visto na VPS em 30 nov 2026)
  assert.equal(BINARIO({}, { home, existe: (p) => p === '/home/g/.local/bin/claude' }), '/home/g/.local/bin/claude');
  assert.equal(BINARIO({}, { home, existe: () => false }), 'claude');
});

test('versaoDoClaude: lê "2.1.332 (Claude Code)"; qualquer outra coisa é null', async () => {
  const com = (stdout, status = 0) => async () => ({ status, stdout });
  assert.equal(await versaoDoClaude({ executar: com('2.1.332 (Claude Code)\n') }), '2.1.332');
  assert.equal(await versaoDoClaude({ executar: com('') }), null);
  assert.equal(await versaoDoClaude({ executar: com('Claude Code') }), null);
  assert.equal(await versaoDoClaude({ executar: com('2.1.332 (Claude Code)', 1) }), null);
  assert.equal(await versaoDoClaude({ executar: async () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); } }), null);
});

const AGORA = Date.parse('2026-11-30T12:00:00Z');
const com = (saida) => async () => saida;

test('logado: loggedIn e login que ainda não venceu', async () => {
  const r = await estadoDoClaude({ executar: com({ status: 0, stdout: JSON.stringify({ loggedIn: true, loginExpiresAt: '2026-12-28T06:45:32.883Z' }) }), agora: AGORA });
  assert.equal(r.estado, 'logado');
});

test('logado sem data de expiração (token longo) também vale', async () => {
  assert.equal((await estadoDoClaude({ executar: com({ status: 0, stdout: '{"loggedIn":true}' }), agora: AGORA })).estado, 'logado');
});

test('login expirou: deslogado, data vencida, saída torta, erro do binário, timeout (não sei = expirou)', async () => {
  for (const saida of [
    { status: 1, stdout: '{"loggedIn":false}' }, { status: 0, stdout: '{"loggedIn":false}' },
    { status: 0, stdout: JSON.stringify({ loggedIn: true, loginExpiresAt: '2026-11-01T00:00:00Z' }) },
    { status: 0, stdout: 'lixo' }, { status: 1, stdout: '' }, { status: null, stdout: '', timeout: true },
  ]) {
    const r = await estadoDoClaude({ executar: com(saida), agora: AGORA });
    assert.equal(r.estado, 'expirou', JSON.stringify(saida));
    assert.match(r.dica, /\/login/);
  }
});

test('binário ausente: ENOENT', async () => {
  const r = await estadoDoClaude({ executar: async () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); }, agora: AGORA });
  assert.equal(r.estado, 'ausente');
  assert.match(r.dica, /instal/i);
});

test('outro erro ao executar vale expirou', async () => {
  assert.equal((await estadoDoClaude({ executar: async () => { throw new Error('boom'); }, agora: AGORA })).estado, 'expirou');
});

test('a resposta nunca leva e-mail nem organização', async () => {
  const r = await estadoDoClaude({ executar: com({ status: 0, stdout: JSON.stringify({ loggedIn: true, email: 'a@b.c', orgName: 'Org' }) }), agora: AGORA });
  assert.deepEqual(Object.keys(r).sort(), ['dica', 'estado']);
});

test('executarSimples: env vai ao filho junto com o ambiente do painel', async () => {
  const r = await executarSimples(process.execPath, ['-e', 'process.stdout.write(process.env.CLAUDE_CONFIG_DIR ?? "nada")'], { env: { CLAUDE_CONFIG_DIR: '/h/.claude-contas/trabalho' } });
  assert.equal(r.stdout, '/h/.claude-contas/trabalho');
});

test('executarSimples: com a pasta de uma conta, o CLAUDE_CODE_OAUTH_TOKEN do painel não vai ao filho', async (t) => {
  const antes = process.env.CLAUDE_CODE_OAUTH_TOKEN;
  process.env.CLAUDE_CODE_OAUTH_TOKEN = 'token-do-painel';
  t.after(() => { if (antes === undefined) delete process.env.CLAUDE_CODE_OAUTH_TOKEN; else process.env.CLAUDE_CODE_OAUTH_TOKEN = antes; });
  const script = 'process.stdout.write(process.env.CLAUDE_CODE_OAUTH_TOKEN ?? "nada")';
  assert.equal((await executarSimples(process.execPath, ['-e', script], { env: { CLAUDE_CONFIG_DIR: '/h/.claude-contas/trabalho' } })).stdout, 'nada');
  // A pessoal (sem pasta própria) segue com o ambiente do painel como antes.
  assert.equal((await executarSimples(process.execPath, ['-e', script])).stdout, 'token-do-painel');
});

test('estadoDoClaude repassa env ao executor', async () => {
  let visto;
  const executar = async (bin, args, opcoes) => { visto = { bin, args, opcoes }; return { status: 0, stdout: '{"loggedIn":true}' }; };
  const env = { CLAUDE_CONFIG_DIR: '/h/.claude-contas/trabalho' };
  const r = await estadoDoClaude({ executar, bin: 'claude', agora: AGORA, env });
  assert.equal(r.estado, 'logado');
  assert.deepEqual(visto, { bin: 'claude', args: ['auth', 'status', '--json'], opcoes: { env } });
});

test('no app de desktop a dica de login aponta para o menu do app, não para a VPS', async () => {
  const fora = async () => ({ status: 1, stdout: '{"loggedIn":false}' });
  const r = await estadoDoClaude({ executar: fora, ambiente: { BRAIN_SUPERVISOR: 'desktop' }, existe: () => true });
  assert.deepEqual(r, { estado: 'expirou', dica: DICA_LOGIN_APP });
  assert.match((await estadoDoClaude({ executar: fora, ambiente: {} })).dica, /VPS/);
});

test('no Docker as dicas apontam para a Configuração e para a próxima subida, não para a VPS', async () => {
  const ambiente = { BRAIN_SUPERVISOR: 'docker' };
  const expirou = await estadoDoClaude({ ambiente, executar: async () => ({ status: 1, stdout: '{"loggedIn":false}' }) });
  const ausente = await estadoDoClaude({ ambiente, executar: async () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); } });
  assert.match(expirou.dica, /Configuração/);
  assert.match(ausente.dica, /docker compose restart revy/);
  for (const r of [expirou, ausente]) assert.doesNotMatch(r.dica, /VPS/);
});

test('nunca: deslogado e sem o arquivo do login é "ainda não entrou"; com o arquivo, ou sem saber, é login que expirou', async () => {
  const fora = com({ status: 1, stdout: '{"loggedIn":false}' }), procurados = [];
  const nunca = await estadoDoClaude({ executar: fora, agora: AGORA, ambiente: {}, home: '/casa', existe: (p) => { procurados.push(p.replaceAll('\\', '/')); return false; } });
  assert.equal(nunca.estado, 'expirou'); assert.equal(nunca.nunca, true);
  await estadoDoClaude({ executar: fora, agora: AGORA, ambiente: {}, env: { CLAUDE_CONFIG_DIR: '/contas/trabalho' }, existe: (p) => { procurados.push(p.replaceAll('\\', '/')); return false; } });
  assert.deepEqual(procurados, ['/casa/.claude/.credentials.json', '/contas/trabalho/.credentials.json']);
  assert.equal((await estadoDoClaude({ executar: fora, agora: AGORA, ambiente: {}, existe: () => true })).nunca, undefined);
  assert.equal((await estadoDoClaude({ executar: com({ status: 1, stdout: 'x' }), agora: AGORA, ambiente: {}, existe: () => false })).nunca, undefined);
});
