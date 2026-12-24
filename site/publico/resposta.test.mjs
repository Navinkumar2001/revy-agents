import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { caiuNoCaminho, lerJson, semJson } from './resposta.mjs';
import { enviar, pegar } from './agente-api.mjs';

test('semJson: erro do túnel durante reinício pede para esperar; o resto continua apontando o servidor', () => {
  for (const s of [502, 503, 504]) assert.match(semJson(s), /reiniciando/);
  for (const s of [500, 404, 200]) assert.match(semJson(s), /O painel não respondeu/);
});

test('caiuNoCaminho: página de erro do túnel (inclui o 524 do corte de 100 s); erro do painel não', () => {
  for (const s of [502, 503, 504, 520, 522, 524]) assert.equal(caiuNoCaminho(s), true);
  for (const s of [500, 404, 401, 200]) assert.equal(caiuNoCaminho(s), false);
});

const PAGINA_DO_TUNEL = '<!DOCTYPE html><title>502: Bad gateway</title>';
test('lerJson: o JSON do painel; a página de erro do túnel vira a frase e o status; o pedido cancelado segue cancelado', async () => {
  assert.deepEqual(await lerJson(new Response('{"erro":"x"}', { status: 409 })), { erro: 'x' });
  await assert.rejects(lerJson(new Response(PAGINA_DO_TUNEL, { status: 502 })), (e) => e.status === 502 && e.message === semJson(502));
  const cancelado = Object.assign(new Error('parou'), { name: 'AbortError' });
  await assert.rejects(lerJson({ status: 200, json: async () => { throw cancelado; } }), (e) => e === cancelado);
});

test('agente-api: a frase do painel, ou a do túnel quando não foi ele que respondeu', async (t) => {
  let resposta; t.mock.method(globalThis, 'fetch', async () => resposta());
  resposta = () => new Response(JSON.stringify({ erro: 'A Composio não respondeu.', codigo: 'x' }), { status: 500 });
  await assert.rejects(enviar('/api/x', 'c', {}), (e) => e.status === 500 && e.codigo === 'x' && e.message === 'A Composio não respondeu.');
  resposta = () => new Response(PAGINA_DO_TUNEL, { status: 502 });
  await assert.rejects(pegar('/api/x'), (e) => e.status === 502 && e.message === semJson(502));
  resposta = () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(pegar('/api/x'), (e) => e.status === 0 && e.message === 'O painel não respondeu.');
});

// entrar.js fica fora: é a página de quem ainda não entrou, sem as frases traduzidas.
test('nenhuma tela lê a página de erro do túnel como um objeto vazio', () => {
  const pasta = import.meta.dirname, vazias = [];
  for (const f of readdirSync(pasta).filter((f) => /\.m?js$/.test(f) && !f.endsWith('.test.mjs') && f !== 'entrar.js'))
    readFileSync(join(pasta, f), 'utf8').split('\n').forEach((l, i) => { if (/\.json\(\)\.catch\(\(\) ?=> ?\(\{\}\)\)(?!\)\.(?:itens|avisos|pendencias))/.test(l)) vazias.push(`${f}:${i + 1}`); });
  assert.deepEqual(vazias, []);
});
