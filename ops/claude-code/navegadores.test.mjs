import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { lerCliente } from '../comum/cliente.mjs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { NAVEGADORES, SOB_DEMANDA, configMcp, configMcpDoQa, disponiveis, navegadorDaConversa, navegadorPadrao, navegadoresDoLugar, origensBloqueadas, portaCdpVps, portaDoPc, sondarHttp } from './navegadores.mjs';

const APP = { BRAIN_SUPERVISOR: 'desktop' };

test('NAVEGADORES: os quatro ids com os nomes do seletor', () => {
  assert.deepEqual(NAVEGADORES.map(n => [n.id, n.nome]), [
    ['nenhum', 'nenhum'], ['vps-playwright', 'VPS · Playwright'], ['pc-playwright', 'PC · Playwright'], ['local-playwright', 'do app'],
  ]);
});

test('padrão por lugar: na VPS o Chromium do serviço; no app de desktop (BRAIN_SUPERVISOR=desktop) o Chromium do app', () => {
  assert.equal(navegadorPadrao({}), 'vps-playwright');
  assert.equal(navegadorPadrao({ BRAIN_SUPERVISOR: 'systemd' }), 'vps-playwright');
  assert.equal(navegadorPadrao(APP), 'local-playwright');
  assert.deepEqual(navegadoresDoLugar({}).map(n => n.id), ['nenhum', 'vps-playwright', 'pc-playwright']);
  assert.deepEqual(navegadoresDoLugar(APP).map(n => n.id), ['nenhum', 'local-playwright']);
  assert.equal(SOB_DEMANDA, 'local-playwright');
});

test('navegadorDaConversa: a escolha guardada vale só onde existe; sem escolha, ou a de outro lugar, vale o padrão', () => {
  assert.equal(navegadorDaConversa(undefined, {}), 'vps-playwright');
  assert.equal(navegadorDaConversa(undefined, APP), 'local-playwright');
  assert.equal(navegadorDaConversa('nenhum', APP), 'nenhum');
  assert.equal(navegadorDaConversa('nenhum', {}), 'nenhum');
  // A conversa de antes da correção guardou o da VPS: no app ele nunca responde, então vira o do app.
  assert.equal(navegadorDaConversa('vps-playwright', APP), 'local-playwright');
  assert.equal(navegadorDaConversa('pc-playwright', APP), 'local-playwright');
  assert.equal(navegadorDaConversa('local-playwright', {}), 'vps-playwright');
  assert.equal(navegadorDaConversa('pc-playwright', {}), 'pc-playwright');
});

test('configMcp do app: o adaptador local com o perfil fora do repo, a pasta do Chromium e as origens bloqueadas do painel e do gateway', () => {
  const raiz = join(tmpdir(), 'ws-app'), perfil = join(tmpdir(), 'dados', 'navegador-perfil'), navegadores = join(tmpdir(), 'dados', 'navegadores');
  const env = { ...APP, PAINEL_PORT: '8790', BRAIN_GATEWAY_PORTA: '18802', BRAIN_NAVEGADOR_PERFIL: perfil, PLAYWRIGHT_BROWSERS_PATH: navegadores };
  const { mcpServers } = configMcp('local-playwright', { motor: '/m', env, home: '/h', node: '/n', raiz });
  assert.deepEqual(Object.keys(mcpServers), ['navegador']);
  const { command, args, env: doMcp } = mcpServers.navegador;
  assert.equal(command, '/n');
  assert.equal(args[0], join('/m', 'ops', 'conexoes', 'navegador-local.mjs'));
  assert.equal(args[args.indexOf('--output-dir') + 1], join('/h', '.cache', 'brain', 'navegador-claude-code'));
  const bloqueadas = args[args.indexOf('--blocked-origins') + 1];
  assert.equal(bloqueadas, origensBloqueadas(env));
  for (const o of ['http://127.0.0.1:8790', 'http://localhost:8790', 'http://[::1]:8790', 'http://127.0.0.1:18802', 'http://localhost:18802']) assert.ok(bloqueadas.split(';').includes(o), o);
  assert.equal(args[args.indexOf('--init-page') + 1], join('/m', 'ops', 'conexoes', 'navegador-trava.mjs'));
  // Nunca o CDP fixo da VPS: o porteiro do adaptador acha o Chromium do perfil.
  assert.ok(!args.includes('--cdp-endpoint'));
  assert.ok(!args.some((a) => String(a).includes('9222')));
  assert.deepEqual(doMcp, { BRAIN_NAVEGADOR_PERFIL: perfil, PLAYWRIGHT_BROWSERS_PATH: navegadores });
  // Perfil relativo ou dentro do repositório é recusado: guarda os logins.
  assert.throws(() => configMcp('local-playwright', { motor: '/m', env: { ...env, BRAIN_NAVEGADOR_PERFIL: 'perfil' }, home: '/h', raiz }), /absoluto/);
  assert.throws(() => configMcp('local-playwright', { motor: '/m', env: { ...env, BRAIN_NAVEGADOR_PERFIL: join(raiz, 'perfil') }, home: '/h', raiz }), /repositório/);
});

test('disponiveis no app: só nenhum e o do app, sempre no ar e sem sonda (abre sob demanda)', async () => {
  let sondou = false;
  const lista = await disponiveis({ env: APP, sondar: async () => { sondou = true; return false; } });
  assert.deepEqual(lista, [{ id: 'nenhum', nome: 'nenhum', ok: true }, { id: 'local-playwright', nome: 'do app', ok: true }]);
  assert.equal(sondou, false);
});

test('configMcp: nenhum é null; vps conecta no CDP do Chromium externo; pc aponta para a porta do túnel; id estranho lança', () => {
  assert.equal(configMcp('nenhum', { motor: '/srv/brain', env: {} }), null);
  assert.deepEqual(configMcp('vps-playwright', { motor: '/srv/brain', env: {}, home: '/home/g', node: '/usr/bin/node' }), {
    mcpServers: { navegador: {
      command: '/usr/bin/node',
      args: [join('/srv/brain', 'node_modules', '@playwright', 'mcp', 'cli.js'),
        '--cdp-endpoint', 'http://127.0.0.1:9222',
        '--output-dir', join('/home/g', '.cache', 'brain', 'navegador-claude-code'),
        '--init-page', join('/srv/brain', 'ops', 'conexoes', 'navegador-trava.mjs'),
        '--blocked-origins', 'http://127.0.0.1:8787;http://localhost:8787;http://[::1]:8787;http://0.0.0.0:8787;http://127.0.0.1:18789;http://localhost:18789;http://[::1]:18789;http://0.0.0.0:18789;http://127.0.0.1:6080;http://localhost:6080;http://[::1]:6080;http://0.0.0.0:6080;https://entrar.revyapp.com.br'],
    } },
  });
  assert.deepEqual(configMcp('pc-playwright', { motor: '/srv/brain', env: { NAVEGADOR_PC_PORTA: '9000' } }), {
    mcpServers: { navegador: { type: 'http', url: 'http://127.0.0.1:9000/mcp' } },
  });
  assert.throws(() => configMcp('firefox', { motor: '/srv/brain', env: {} }));
});

test('portaDoPc: padrão 8931; valor fora da faixa ou não inteiro volta ao padrão', () => {
  assert.equal(portaDoPc({}), 8931);
  assert.equal(portaDoPc({ NAVEGADOR_PC_PORTA: '9000' }), 9000);
  for (const v of ['80', '70000', '1023', '12.5', 'abc', '', '1e3']) assert.equal(portaDoPc({ NAVEGADOR_PC_PORTA: v }), 8931, v);
  assert.equal(portaDoPc({ NAVEGADOR_PC_PORTA: '1024' }), 1024);
  assert.equal(portaDoPc({ NAVEGADOR_PC_PORTA: '65535' }), 65535);
});

test('portaCdpVps: padrão 9222; NAVEGADOR_VPS_CDP_PORTA com a mesma validação da porta do PC', () => {
  assert.equal(portaCdpVps({}), 9222);
  assert.equal(portaCdpVps({ NAVEGADOR_VPS_CDP_PORTA: '9333' }), 9333);
  for (const v of ['80', '70000', '12.5', 'abc', '']) assert.equal(portaCdpVps({ NAVEGADOR_VPS_CDP_PORTA: v }), 9222, v);
  const args = configMcp('vps-playwright', { raiz: '/r', env: { NAVEGADOR_VPS_CDP_PORTA: '9333' }, home: '/h' }).mcpServers.navegador.args;
  assert.equal(args[args.indexOf('--cdp-endpoint') + 1], 'http://127.0.0.1:9333');
});

test('disponiveis: vps segue a sonda do CDP (/json/version, 2xx); pc segue a sonda do túnel; nenhum sempre ok', async () => {
  const chamadas = [];
  const sonda = vivos => async (p, op = {}) => { chamadas.push([p, op.caminho, op.soSucesso]); return vivos.includes(p); };
  const todos = await disponiveis({ env: {}, sondar: sonda([9222, 8931]) });
  assert.deepEqual(todos.map(n => [n.id, n.ok]), [['nenhum', true], ['vps-playwright', true], ['pc-playwright', true]]);
  assert.deepEqual(chamadas, [[9222, '/json/version', true], [8931, undefined, undefined]]);

  const sem = await disponiveis({ env: {}, sondar: async () => false });
  assert.deepEqual(sem.map(n => n.ok), [true, false, false]);
  assert.equal(sem[1].motivo, `Navegador da VPS desligado: ligue o serviço ${lerCliente().prefixoUnits}navegador.`);
  assert.equal(sem[2].motivo, 'PC desconectado: rode o navegador-pc no Windows.');

  const soVps = await disponiveis({ env: { NAVEGADOR_VPS_CDP_PORTA: '9333' }, sondar: sonda([9333]) });
  assert.deepEqual(soVps.map(n => n.ok), [true, true, false]);
  assert.equal(soVps[1].motivo, undefined);
});

test('configMcp vps: PAINEL_PORT entra nas origens bloqueadas', () => {
  const args = configMcp('vps-playwright', { raiz: '/r', env: { PAINEL_PORT: '9999' }, home: '/h' }).mcpServers.navegador.args;
  assert.ok(args.at(-1).includes("http://127.0.0.1:9999;http://localhost:9999"));
});

test('origensBloqueadas: painel, gateway e noVNC nos quatro hosts de loopback; o configMcp vps usa a mesma lista', () => {
  assert.equal(origensBloqueadas({}), 'http://127.0.0.1:8787;http://localhost:8787;http://[::1]:8787;http://0.0.0.0:8787;http://127.0.0.1:18789;http://localhost:18789;http://[::1]:18789;http://0.0.0.0:18789;http://127.0.0.1:6080;http://localhost:6080;http://[::1]:6080;http://0.0.0.0:6080;https://entrar.revyapp.com.br');
  assert.ok(origensBloqueadas({ PAINEL_PORT: '9999' }).startsWith('http://127.0.0.1:9999;http://localhost:9999'));
  assert.ok(origensBloqueadas({ PAINEL_DOMINIO: ' Https://Painel.Exemplo.com/ ' }).includes(';https://painel.exemplo.com;'), 'o endereço público também');
  assert.ok(!origensBloqueadas({ REVY_GOOGLE_CLIENTE: 'desligado' }).includes('entrar.revyapp'));
  const env = { PAINEL_PORT: '9100' };
  const args = configMcp('vps-playwright', { motor: '/m', env, home: '/h', node: '/n' }).mcpServers.navegador.args;
  assert.equal(args[args.indexOf('--blocked-origins') + 1], origensBloqueadas(env));
});

test('configMcpDoQa: Chromium próprio, headless, sem sandbox, com perfil e saída da etapa; nunca --cdp-endpoint', () => {
  const tmp = tmpdir(), saida = join(tmp, 'prints'), perfil = join(tmp, 'perfil'), env = { PAINEL_PORT: '9100' };
  const { mcpServers } = configMcpDoQa({ saida, perfil, motor: '/m', node: '/n', env });
  assert.deepEqual(Object.keys(mcpServers), ['navegador']);
  const { command, args } = mcpServers.navegador;
  assert.equal(command, '/n');
  assert.equal(args[0], join('/m', 'node_modules', '@playwright', 'mcp', 'cli.js'));
  assert.ok(args.includes('--headless'));
  assert.ok(args.includes('--no-sandbox'));
  assert.equal(args[args.indexOf('--browser') + 1], 'chromium');
  assert.equal(args[args.indexOf('--user-data-dir') + 1], perfil);
  assert.equal(args[args.indexOf('--output-dir') + 1], saida);
  assert.equal(args[args.indexOf('--blocked-origins') + 1], origensBloqueadas(env));
  assert.equal(args[args.indexOf('--init-page') + 1], join('/m', 'ops', 'conexoes', 'navegador-trava.mjs'));
  assert.ok(!args.includes('--cdp-endpoint'));
  assert.ok(!args.some((a) => String(a).includes('9222')));
  assert.deepEqual(mcpServers.navegador.env, { BRAIN_NAVEGADOR_LIMPO: '1' });
  assert.ok(!('BRAIN_NAVEGADOR_LIMPO' in (configMcp('vps-playwright', { env }).mcpServers.navegador.env ?? {})), 'o navegador com a sessão do dono segue com a marca');
  assert.throws(() => configMcpDoQa({ saida, motor: '/m' }));
});

test('sondarHttp: qualquer resposta HTTP é no ar; porta fechada é fora do ar', async () => {
  const srv = http.createServer((_q, r) => { r.statusCode = 405; r.end(); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const { port } = srv.address();
  try { assert.equal(await sondarHttp(port), true); } finally { await new Promise(ok => srv.close(ok)); }
  assert.equal(await sondarHttp(port), false);
});

test('sondarHttp: aceita a conexão mas não responde (túnel morto) conta como fora do ar', async () => {
  const socks = [], mudo = net.createServer(c => { socks.push(c); });
  await new Promise(ok => mudo.listen(0, '127.0.0.1', ok));
  try { assert.equal(await sondarHttp(mudo.address().port), false); } finally { socks.forEach(c => c.destroy()); await new Promise(ok => mudo.close(ok)); }
});

test('sondarHttp soSucesso: 2xx no caminho pedido é no ar; 404 não é', async () => {
  const srv = http.createServer((q, r) => { r.statusCode = q.url === '/json/version' ? 200 : 404; r.end('{}'); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const { port } = srv.address();
  try {
    assert.equal(await sondarHttp(port, { caminho: '/json/version', soSucesso: true }), true);
    assert.equal(await sondarHttp(port, { caminho: '/outro', soSucesso: true }), false);
    assert.equal(await sondarHttp(port, { caminho: '/outro' }), true);
  } finally { await new Promise(ok => srv.close(ok)); }
});

test('origensBloqueadas usa a porta do gateway de BRAIN_GATEWAY_PORTA', () => {
  const o = origensBloqueadas({ BRAIN_GATEWAY_PORTA: '18801' });
  assert.ok(o.includes('http://127.0.0.1:18801'));
  assert.ok(!o.includes(':18789'));
});

test('no container, navegador fora do ar diz como ligar ali, e o do PC não existe', async () => {
  const env = { BRAIN_SUPERVISOR: 'docker' };
  const lista = await disponiveis({ env, sondar: async () => false });
  assert.deepEqual(lista.map(n => n.id), ['nenhum', 'vps-playwright']);
  assert.match(lista[1].motivo, /REVY_NAVEGADOR/);
  assert.equal(navegadorPadrao(env), 'vps-playwright');
});
