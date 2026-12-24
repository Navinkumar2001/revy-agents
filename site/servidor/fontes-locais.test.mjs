import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { snapshot } from './estado.mjs';
import { relativo } from '../../ops/comum/caminhos.mjs';
import { iconeFonte } from '../publico/galaxia.mjs';

const buscar = async () => ({ json: async () => ({ ready: true, failing: [] }) });
async function raizVazia(t) {
  const raiz = await mkdtemp(join(tmpdir(), 'locais-'));
  t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true });
  await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ gustavo: { dono: true } }));
  return raiz;
}
const fonte = async (raiz, id, ambiente) => (await snapshot({ raiz, agora: Date.parse('2026-10-29T12:00:00Z'), buscar, ambiente })).conexoes.find(c => c.id === id);

async function comMcps(t, mcps, arquivos = ['mcps/p.mjs']) {
  const raiz = await raizVazia(t);
  await mkdir(join(raiz, 'mcps'), { recursive: true });
  for (const a of arquivos) await writeFile(join(raiz, a), '// mcp\n');
  await writeFile(join(raiz, 'config', 'mcps.json'), JSON.stringify(mcps));
  return raiz;
}

test('MCP do workspace vira fonte: configurada só com as variáveis; sem segredo no estado e sem afirmar saúde', async t => {
  const raiz = await comMcps(t, { pluggy: { arquivo: 'mcps/p.mjs', env: ['PLUGGY_CLIENT_ID'], quem: 'dono' } });
  assert.equal((await fonte(raiz, 'pluggy', { PLUGGY_CLIENT_ID: '  ' })).estado, 'não configurado');
  const p = await fonte(raiz, 'pluggy', { PLUGGY_CLIENT_ID: 'SEGREDO_ID' });
  assert.equal(p.nome, 'Pluggy');
  assert.equal(p.estado, 'configurado');
  assert.equal(p.medicao, 'sem medição');
  assert.match(p.nota, /sem medição/);
  assert.ok(!JSON.stringify(p).includes('SEGREDO'));
  assert.equal(p.marca, undefined);
  assert.equal(p.removivel, undefined);
});

test('sem config/mcps.json, nenhuma fonte de MCP do workspace (nem Pluggy)', async t => {
  assert.equal(await fonte(await raizVazia(t), 'pluggy', { PLUGGY_CLIENT_ID: 'x' }), undefined);
});

test('Moodle, Plaud e RD Station não aparecem no mapa, mesmo com a variável do Moodle', async t => {
  const raiz = await raizVazia(t);
  for (const id of ['moodle', 'plaud', 'rd-station']) assert.equal(await fonte(raiz, id, { MOODLE_ICAL_URL: 'https://moodle.exemplo/x.ics' }), undefined, id);
});

test('o ícone dos dois é um hexágono de traço, não o genérico', () => {
  for (const id of ['moodle', 'pluggy']) assert.ok(iconeFonte(id).startsWith('<path d="M12 3l7.8 4.5'), id);
});
