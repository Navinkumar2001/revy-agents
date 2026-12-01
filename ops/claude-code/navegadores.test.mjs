import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { NAVEGADORES, configMcp, disponiveis, portaDoPc } from './navegadores.mjs';

test('NAVEGADORES: os três ids com os nomes do seletor', () => {
  assert.deepEqual(NAVEGADORES.map(n => [n.id, n.nome]), [
    ['nenhum', 'nenhum'], ['vps-playwright', 'VPS · Playwright'], ['pc-playwright', 'PC · Playwright'],
  ]);
});

test('configMcp: nenhum é null; vps usa o perfil do Claude Code e a tela :99; pc aponta para a porta do túnel; id estranho lança', () => {
  assert.equal(configMcp('nenhum', { raiz: '/srv/brain', env: {} }), null);
  assert.deepEqual(configMcp('vps-playwright', { raiz: '/srv/brain', env: {}, home: '/home/g', node: '/usr/bin/node' }), {
    mcpServers: { navegador: {
      command: '/usr/bin/node',
      args: [join('/srv/brain', 'node_modules', '@playwright', 'mcp', 'cli.js'), '--browser', 'chromium', '--user-data-dir', join('/home/g', '.local', 'share', 'gustavo-brain', 'navegador-claude-code')],
      env: { DISPLAY: ':99' },
    } },
  });
  assert.deepEqual(configMcp('pc-playwright', { raiz: '/srv/brain', env: { NAVEGADOR_PC_PORTA: '9000' } }), {
    mcpServers: { navegador: { type: 'http', url: 'http://127.0.0.1:9000/mcp' } },
  });
  assert.throws(() => configMcp('firefox', { raiz: '/srv/brain', env: {} }));
});

test('portaDoPc: padrão 8931; valor fora da faixa ou não inteiro volta ao padrão', () => {
  assert.equal(portaDoPc({}), 8931);
  assert.equal(portaDoPc({ NAVEGADOR_PC_PORTA: '9000' }), 9000);
  for (const v of ['80', '70000', '1023', '12.5', 'abc', '', '1e3']) assert.equal(portaDoPc({ NAVEGADOR_PC_PORTA: v }), 8931, v);
  assert.equal(portaDoPc({ NAVEGADOR_PC_PORTA: '1024' }), 1024);
  assert.equal(portaDoPc({ NAVEGADOR_PC_PORTA: '65535' }), 65535);
});

test('disponiveis: no Windows a VPS fica indisponível; pc segue a sonda; nenhum sempre ok', async () => {
  const portas = [];
  const sondaOk = async p => { portas.push(p); return true; };
  const sondaNo = async () => false;
  const win = await disponiveis({ env: { BRAIN_NAVEGADOR: 'perfil' }, plataforma: 'win32', sondar: sondaOk });
  assert.deepEqual(win.map(n => [n.id, n.ok]), [['nenhum', true], ['vps-playwright', false], ['pc-playwright', true]]);
  assert.ok(win[1].motivo);
  assert.deepEqual(portas, [8931]);

  const sem = await disponiveis({ env: {}, plataforma: 'linux', sondar: sondaNo });
  assert.deepEqual(sem.map(n => n.ok), [true, false, false]);
  assert.equal(sem[2].motivo, 'PC desconectado: rode o navegador-pc no Windows.');

  const vps = await disponiveis({ env: { BRAIN_NAVEGADOR: 'perfil' }, plataforma: 'linux', sondar: sondaNo });
  assert.equal(vps[1].ok, true);
  assert.equal(vps[1].motivo, undefined);
});
