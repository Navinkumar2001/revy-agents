// O mapa com o painel em inglês, no Chrome de verdade: a etiqueta de cada conexão e de cada rotina sai em inglês, e o que não
// está configurado segue apagado (a tela compara o valor do servidor, que é em português).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoCrons, relativo } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { registroEmMemoria } from '../../ops/aprovacao/aprovacao.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();
delete process.env.BRAIN_DB_URL;

async function etiquetas(t, idioma, secao) {
  const raiz = await mkdtemp(join(tmpdir(), 'mapa-en-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: { dono: true } }));
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ idioma }));
  await writeFile(arquivoCrons(raiz), JSON.stringify([{ id: 'c1', nome: 'Horta', pessoa: 'ana', horario: '0 8 * * *', pedido: 'x', ligada: false }]));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, aprovacoes: registroEmMemoria(), agora: () => Date.now(), buscar: async () => ({ json: async () => ({}) }) });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`, navegador = await chromium.launch({ executablePath: CHROME, headless: true });
  t.after(async () => { await navegador.close(); s.closeAllConnections(); await new Promise((r) => s.close(r)); });
  const p = await (await navegador.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await p.goto(url + '/entrar'); await p.fill('[name=usuario]', 'ana'); await p.fill('[name=senha]', 'senha-da-ana-123');
  await Promise.all([p.waitForURL(url + '/'), p.press('[name=senha]', 'Enter')]);
  await p.goto(`${url}/mapa#${secao}`); await p.waitForSelector('.linha .tag');
  return { tags: await p.locator('.linha .tag').allInnerTexts(), apagadas: await p.locator('.linha .off').count() };
}

test('conexões e rotinas: a etiqueta sai em inglês, e em português é a de sempre', { skip: !CHROME, timeout: 120_000 }, async (t) => {
  const en = await etiquetas(t, 'en', 'conexoes'), pt = await etiquetas(t, 'pt', 'conexoes');
  assert.ok(en.tags.includes('not configured'), en.tags.join(', '));
  for (const tag of en.tags) assert.doesNotMatch(tag, /não|configurado|sem |falha/);
  assert.ok(pt.tags.includes('não configurado')); assert.equal(en.apagadas, pt.apagadas); assert.ok(en.apagadas > 0);
  assert.deepEqual((await etiquetas(t, 'en', 'rotinas')).tags, ['off']);
  assert.deepEqual((await etiquetas(t, 'pt', 'rotinas')).tags, ['desligada']);
});
