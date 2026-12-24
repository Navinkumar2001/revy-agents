import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarLoginGithub, codigoDoGh, ambienteDoGh } from './github-login.mjs';
import { criarServidor } from './server.mjs';
import { arquivoPessoas, arquivoIntegracoes } from '../../ops/comum/caminhos.mjs';
import { salvarContas } from '../../ops/conexoes/composio.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

// gh de mentira: `status` responde ao `gh auth status`; o login é um processo com stdout que o teste escreve.
function ghFalso({ logado = false, instalado = true } = {}) {
  const chamadas = [], processos = [];
  const rodar = async (cmd, args, op) => {
    chamadas.push({ cmd, args, ambiente: op.ambiente });
    if (!instalado) throw Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' });
    if (args[1] === 'status') return logado ? { status: 0, stdout: '', stderr: 'github.com\n  ✓ Logged in to github.com account dev-da-casa (keyring)\n' } : { status: 1, stdout: '', stderr: 'You are not logged into any GitHub hosts.' };
    return { status: 0, stdout: '', stderr: '' };
  };
  const gerar = (cmd, args, op) => {
    const p = new EventEmitter(); p.stdout = new PassThrough(); p.stderr = new PassThrough(); p.stdin = new PassThrough();
    p.entrada = ''; p.stdin.on('data', (d) => { p.entrada += d; });
    p.kill = () => { p.morto = true; setImmediate(() => p.emit('exit', null)); };
    processos.push({ cmd, args, env: op.env, p });
    return p;
  };
  return { rodar, gerar, chamadas, processos, logar: () => { logado = true; } };
}

test('o código sai das duas formas que o gh escreve', () => {
  assert.equal(codigoDoGh('! One-time code (5BC6-5C40) copied to clipboard'), '5BC6-5C40');
  assert.equal(codigoDoGh('! First copy your one-time code: ABCD-1234\n'), 'ABCD-1234');
  assert.equal(codigoDoGh('nada aqui'), null);
});

test('ambiente do gh: sem token de fora, sem abrir navegador, sem perguntar', () => {
  const a = ambienteDoGh({ PATH: '/bin', HOME: '/h', GH_TOKEN: 'ghp_x', GITHUB_TOKEN: 'ghp_y', OPENCODE_API_KEY: 'k', GH_CONFIG_DIR: '/cfg' }, 'linux');
  assert.equal(a.GH_TOKEN, undefined); assert.equal(a.GITHUB_TOKEN, undefined); assert.equal(a.OPENCODE_API_KEY, undefined);
  assert.equal(a.GH_BROWSER, 'true'); assert.equal(a.GH_PROMPT_DISABLED, '1'); assert.equal(a.GH_CONFIG_DIR, '/cfg');
  assert.equal(ambienteDoGh({}, 'win32').GH_BROWSER, 'cmd /c rem');
});

test('estado: logado com a conta, não logado, e sem o gh instalado', async () => {
  assert.deepEqual(await criarLoginGithub({ ...ghFalso({ logado: true }) }).estado(), { gh: true, logado: true, conta: 'dev-da-casa' });
  assert.deepEqual(await criarLoginGithub({ ...ghFalso() }).estado(), { gh: true, logado: false, conta: null });
  assert.deepEqual(await criarLoginGithub({ ...ghFalso({ instalado: false }) }).estado(), { gh: false, logado: false, conta: null });
});

test('já logado ou sem gh: não abre login (trocar a conta é coisa do terminal)', async () => {
  await assert.rejects(criarLoginGithub({ ...ghFalso({ logado: true }) }).entrar(), (e) => e.status === 409);
  await assert.rejects(criarLoginGithub({ ...ghFalso({ instalado: false }) }).entrar(), (e) => e.status === 409);
});

test('login: devolve o código, aperta Enter, espera autorizar, liga o git e fica pronto', async () => {
  const g = ghFalso(); const l = criarLoginGithub({ rodar: g.rodar, gerar: g.gerar });
  const indo = l.entrar();
  await new Promise((r) => setImmediate(r));
  const { p, args, env } = g.processos[0];
  assert.deepEqual(args, ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web', '--skip-ssh-key', '--scopes', 'workflow']);
  assert.equal(env.GH_TOKEN, undefined);
  p.stderr.write('! First copy your one-time code: WDJB-MJHT\n');
  assert.deepEqual(await indo, { codigo: 'WDJB-MJHT', url: 'https://github.com/login/device' });
  assert.equal(p.entrada, '\n');
  // Uma segunda chamada com o login em curso devolve o mesmo código, sem outro processo.
  assert.deepEqual(await l.entrar(), { codigo: 'WDJB-MJHT', url: 'https://github.com/login/device' }); assert.equal(g.processos.length, 1);
  const esperando = l.esperar({ esperaMs: 5000 });
  g.logar(); p.emit('exit', 0);
  assert.deepEqual(await esperando, { estado: 'pronto', conta: 'dev-da-casa' });
  assert.ok(g.chamadas.some((c) => c.args.join(' ') === 'auth setup-git --hostname github.com'));
});

test('esperar: volta "esperando" quando o tempo passa, e "falhou" se o gh sai com erro', async () => {
  const g = ghFalso(); const l = criarLoginGithub({ rodar: g.rodar, gerar: g.gerar });
  assert.deepEqual(await l.esperar(), { estado: 'nada' });
  const indo = l.entrar(); await new Promise((r) => setImmediate(r));
  g.processos[0].p.stdout.write('! One-time code (AAAA-BBBB) copied to clipboard\n'); await indo;
  assert.deepEqual(await l.esperar({ esperaMs: 20 }), { estado: 'esperando' });
  const espera = l.esperar({ esperaMs: 5000 }); g.processos[0].p.emit('exit', 1);
  const r = await espera; assert.equal(r.estado, 'falhou'); assert.match(r.erro, /não terminou/);
});

test('sem código a tempo: o processo morre e o pedido falha; código vencido vira "expirou"', async () => {
  const g = ghFalso(); const l = criarLoginGithub({ rodar: g.rodar, gerar: g.gerar, codigoMs: 30 });
  await assert.rejects(l.entrar(), (e) => e.status === 502);
  assert.equal(g.processos[0].p.morto, true);
  const g2 = ghFalso(); const l2 = criarLoginGithub({ rodar: g2.rodar, gerar: g2.gerar, validadeMs: 40 });
  const indo = l2.entrar(); await new Promise((r) => setImmediate(r));
  g2.processos[0].p.stdout.write('one-time code: CCCC-DDDD'); await indo;
  const r = await l2.esperar({ esperaMs: 5000 });
  assert.equal(r.estado, 'expirou'); assert.equal(g2.processos[0].p.morto, true);
});

async function subir(t, loginGithub, { env = {}, antes = async () => {} } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'gh-rota-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { dono: true } }));
  definirSenha(raiz, 'gustavo', 'senha-do-gustavo-123'); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  await antes(raiz);
  const s = criarServidor({ raiz, senha: 'x', env: { OPENCODE_API_KEY: 'chave-secreta-do-teste', ...env }, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, loginGithub });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => {
    const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) });
    const cookie = e.headers.get('set-cookie').split(';')[0];
    const csrf = (await (await fetch(url + '/api/pessoas', { headers: { cookie } })).json()).csrf;
    return { cookie, csrf, post: (rota, h = { 'x-painel-csrf': csrf }) => fetch(url + rota, { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...h }, body: '{}' }) };
  };
  return { url, raiz, entrar };
}

test('rotas: estado das configurações e login do GitHub só para o dono, com CSRF; sem segredo na resposta', async (t) => {
  const pedidos = [];
  const falso = { estado: async () => ({ gh: true, logado: false, conta: null }), entrar: async () => { pedidos.push('entrar'); return { codigo: 'WDJB-MJHT', url: 'https://github.com/login/device' }; }, esperar: async () => { pedidos.push('esperar'); return { estado: 'esperando' }; } };
  const { url, raiz, entrar } = await subir(t, falso);
  assert.equal((await fetch(url + '/api/configuracoes')).status, 401);
  const dono = await entrar('gustavo', 'senha-do-gustavo-123');
  const r = await fetch(url + '/api/configuracoes', { headers: { cookie: dono.cookie } });
  assert.equal(r.status, 200);
  const texto = await r.text(), cfg = JSON.parse(texto);
  assert.ok(!texto.includes('chave-secreta-do-teste'));
  assert.deepEqual(cfg.deepseek, { via: 'opencode-go' });
  assert.deepEqual(cfg.composio, { ligada: false });
  assert.deepEqual(cfg.github, { gh: true, logado: false, conta: null, agentes: { ligado: false, conta: null } });
  assert.equal(typeof cfg.claude.disponivel, 'boolean'); assert.equal(typeof cfg.claude.logado, 'boolean');
  assert.match(cfg.sessao, /^[0-9a-f]{16}$/);
  assert.equal((await dono.post('/api/configuracoes/github/entrar', {})).status, 403, 'sem CSRF');
  assert.deepEqual(pedidos, []);
  assert.deepEqual(await (await dono.post('/api/configuracoes/github/entrar')).json(), { codigo: 'WDJB-MJHT', url: 'https://github.com/login/device' });
  assert.deepEqual(await (await dono.post('/api/configuracoes/github/esperar')).json(), { estado: 'esperando' });
  // Outra sessão do mesmo dono tem outra marca de sessão (o aviso do sino volta no próximo login).
  const outra = await entrar('gustavo', 'senha-do-gustavo-123');
  const cfg2 = await (await fetch(url + '/api/configuracoes', { headers: { cookie: outra.cookie } })).json();
  assert.notEqual(cfg2.sessao, cfg.sessao);
  // Quem deixou de ser dono: fora de tudo.
  const ana = await entrar('ana', 'senha-da-ana-123');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  assert.equal((await fetch(url + '/api/configuracoes', { headers: { cookie: ana.cookie } })).status, 401);
  assert.equal((await ana.post('/api/configuracoes/github/entrar')).status, 401);
  assert.equal((await fetch(url + '/api/configuracoes/github', { headers: { cookie: ana.cookie } })).status, 401);
  assert.equal((await fetch(url + '/configuracoes', { headers: { cookie: ana.cookie }, redirect: 'manual' })).status, 302);
  assert.deepEqual(pedidos, ['entrar', 'esperar']);
});

// O GitHub são dois acessos à mesma conta: o `gh` do Desenvolvedor e a conta GitHub da Composio dos agentes. As duas rotas
// (o assistente e o app GitHub de Conexões) dizem o mesmo, sem token nenhum.
test('rotas: o GitHub junta o gh e a conta GitHub da Composio, igual nas duas leituras e sem segredo', async (t) => {
  const falso = { estado: async () => ({ gh: true, logado: true, conta: 'dev-da-casa' }), entrar: async () => ({}), esperar: async () => ({}) };
  const env = { COMPOSIO_MCP_URL: 'https://connect.composio.dev/mcp', COMPOSIO_MCP_TOKEN: 'ck_segredo_do_teste' };
  const antes = async (raiz) => {
    await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio: { ativa: true, url: '${COMPOSIO_MCP_URL}', headers: { 'x-consumer-api-key': '${COMPOSIO_MCP_TOKEN}' }, modo: 'leitura' } }));
    salvarContas(raiz, [{ toolkit: 'gmail', conta: 'casa@exemplo.com' }, { toolkit: 'github', conta: '@dev-da-casa' }]);
  };
  const { url, entrar } = await subir(t, falso, { env, antes });
  assert.equal((await fetch(url + '/api/configuracoes/github')).status, 401);
  const dono = await entrar('gustavo', 'senha-do-gustavo-123');
  const r = await fetch(url + '/api/configuracoes/github', { headers: { cookie: dono.cookie } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const texto = await r.text();
  assert.ok(!texto.includes('ck_segredo_do_teste') && !texto.includes('chave-secreta-do-teste'));
  const junto = { gh: true, logado: true, conta: 'dev-da-casa', agentes: { ligado: true, conta: '@dev-da-casa' } };
  assert.deepEqual(JSON.parse(texto), { github: junto, composio: { ligada: true } });
  const cfg = await (await fetch(url + '/api/configuracoes', { headers: { cookie: dono.cookie } })).json();
  assert.deepEqual(cfg.github, junto); assert.deepEqual(cfg.composio, { ligada: true });
  assert.equal((await dono.post('/api/configuracoes/github')).status, 404, 'só leitura: não há POST nesta rota');
});

test('rotas: sem a conta GitHub na Composio, os agentes aparecem como não ligados', async (t) => {
  const falso = { estado: async () => ({ gh: false, logado: false, conta: null }), entrar: async () => ({}), esperar: async () => ({}) };
  const { url, entrar } = await subir(t, falso, { antes: async (raiz) => { salvarContas(raiz, [{ toolkit: 'gmail', conta: 'casa@exemplo.com' }]); } });
  const dono = await entrar('gustavo', 'senha-do-gustavo-123');
  const j = await (await fetch(url + '/api/configuracoes/github', { headers: { cookie: dono.cookie } })).json();
  assert.deepEqual(j, { github: { gh: false, logado: false, conta: null, agentes: { ligado: false, conta: null } }, composio: { ligada: false } });
});
