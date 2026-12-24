import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { relativo } from '../../ops/comum/caminhos.mjs';
import { criarTelegram } from './telegram.mjs';

async function fixture(t) {
  const raiz = await mkdtemp(join(tmpdir(), 'telegram-'));
  t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'estado'), { recursive: true });
  return raiz;
}
const respondeOk = (pedidos) => async (url) => { pedidos.push(url); return { ok: true, status: 200, json: async () => ({ ok: true, result: { username: 'gustavo_bot' } }) }; };

test('getMe fica em cache por 5 minutos e volta a perguntar depois', async t => {
  const raiz = await fixture(t);
  const pedidos = []; let agora = 1_000_000;
  const tg = criarTelegram({ raiz, ambiente: { TELEGRAM_BOT_TOKEN: '1:segredo' }, buscar: respondeOk(pedidos), agora: () => agora });
  assert.deepEqual(await tg.estado(), { conectado: true, bot: 'gustavo_bot', ultimoEnvio: null });
  agora += 299_000; await tg.estado();
  assert.equal(pedidos.length, 1);
  agora += 2_000; await tg.estado();
  assert.equal(pedidos.length, 2);
});

test('sem token não há pedido: desconectado', async t => {
  const raiz = await fixture(t);
  const tg = criarTelegram({ raiz, ambiente: {}, buscar: async () => assert.fail('sem token não chama a API') });
  assert.deepEqual(await tg.estado(), { conectado: false, bot: null, ultimoEnvio: null });
});

test('ultimoEnvio é a última rotina entregue do crons.log', async t => {
  const raiz = await fixture(t);
  const linhas = [
    { quando: '2026-11-28T10:00:00.000Z', id: 'a', entregue: true },
    { quando: '2026-11-29T10:00:00.000Z', id: 'a', entregue: true },
    { quando: '2026-11-29T11:00:00.000Z', id: 'b', entregue: false, motivo: 'nada a enviar' },
  ];
  await writeFile(join(raiz, relativo.cronsLog), linhas.map(l => JSON.stringify(l)).join('\n') + '\nlixo\n');
  const tg = criarTelegram({ raiz, ambiente: { TELEGRAM_BOT_TOKEN: '1:segredo' }, buscar: respondeOk([]) });
  assert.equal((await tg.estado()).ultimoEnvio, '2026-11-29T10:00:00.000Z');
});
