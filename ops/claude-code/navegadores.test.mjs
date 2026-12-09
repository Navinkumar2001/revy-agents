import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { lerCliente } from '../comum/cliente.mjs';
import http from 'node:http';
import net from 'node:net';
import { NAVEGADORES, configMcp, disponiveis, portaCdpVps, portaDoPc, sondarHttp } from './navegadores.mjs';

test('NAVEGADORES: os três ids com os nomes do seletor', () => {
  assert.deepEqual(NAVEGADORES.map(n => [n.id, n.nome]), [
    ['nenhum', 'nenhum'], ['vps-playwright', 'VPS · Playwright'], ['pc-playwright', 'PC · Playwright'],
  ]);
});

test('configMcp: nenhum é null; vps conecta no CDP do Chromium externo; pc aponta para a porta do túnel; id estranho lança', () => {
  assert.equal(configMcp('nenhum', { motor: '/srv/brain', env: {} }), null);
  assert.deepEqual(configMcp('vps-playwright', { motor: '/srv/brain', env: {}, home: '/home/g', node: '/usr/bin/node' }), {
    mcpServers: { navegador: {
      command: '/usr/bin/node',
      args: [join('/srv/brain', 'node_modules', '@playwright', 'mcp', 'cli.js'),
        '--cdp-endpoint', 'http://127.0.0.1:9222',
        '--output-dir', join('/home/g', '.cache', 'brain', 'navegador-claude-code'),
        '--blocked-origins', 'http://127.0.0.1:8787;http://localhost:8787;http://[::1]:8787;http://0.0.0.0:8787;http://127.0.0.1:18789;http://localhost:18789;http://[::1]:18789;http://0.0.0.0:18789;http://127.0.0.1:6080;http://localhost:6080;http://[::1]:6080;http://0.0.0.0:6080'],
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
