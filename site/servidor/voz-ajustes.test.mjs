// Leitura e gravação da chave `voz` em config/cliente.json (peça 9, Task 7b). Workspace temporário, nada de rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerVozDoCliente, gravarVozNoCliente } from './voz-ajustes.mjs';
import { AJUSTES_PADRAO } from './voz.mjs';

async function raizCom(t, conteudo) {
  const raiz = await mkdtemp(join(tmpdir(), 'voz-ajustes-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true });
  if (conteudo !== undefined) await writeFile(join(raiz, 'config', 'cliente.json'), typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo));
  return raiz;
}

test('sem arquivo, sem a chave voz, ou com o arquivo quebrado: null (tudo como hoje)', async (t) => {
  assert.equal(lerVozDoCliente(await raizCom(t)), null);
  assert.equal(lerVozDoCliente(await raizCom(t, { modulos: { voz: true } })), null);
  assert.equal(lerVozDoCliente(await raizCom(t, '{quebrado')), null);
});

test('lê a chave voz com o padrão por campo quando o valor é ruim', async (t) => {
  const raiz = await raizCom(t, { voz: { nome: 'Jarvis', modo: 'x', voz: 'Kore' } });
  assert.deepEqual(lerVozDoCliente(raiz), { ...AJUSTES_PADRAO, nome: 'Jarvis', voz: 'Kore' });
  assert.deepEqual(lerVozDoCliente(await raizCom(t, { voz: true })), AJUSTES_PADRAO);
});

test('gravar mantém o resto do arquivo e devolve o caminho relativo', async (t) => {
  const raiz = await raizCom(t, { nome: 'Cliente', modulos: { voz: true } });
  const cfg = { ...AJUSTES_PADRAO, nome: 'Jarvis', modo: 'debochado' };
  assert.equal(gravarVozNoCliente(raiz, cfg), 'config/cliente.json');
  const dado = JSON.parse(await readFile(join(raiz, 'config', 'cliente.json'), 'utf8'));
  assert.deepEqual(dado, { nome: 'Cliente', modulos: { voz: true }, voz: cfg });
  assert.ok((await readFile(join(raiz, 'config', 'cliente.json'), 'utf8')).endsWith('}\n'));
  assert.deepEqual(lerVozDoCliente(raiz), cfg);
});

test('gravar sem arquivo cria o arquivo; arquivo quebrado não é sobrescrito', async (t) => {
  const raiz = await raizCom(t);
  gravarVozNoCliente(raiz, AJUSTES_PADRAO);
  assert.deepEqual(JSON.parse(await readFile(join(raiz, 'config', 'cliente.json'), 'utf8')), { voz: AJUSTES_PADRAO });
  const ruim = await raizCom(t, '{quebrado');
  assert.throws(() => gravarVozNoCliente(ruim, AJUSTES_PADRAO), { status: 500 });
  assert.equal(await readFile(join(ruim, 'config', 'cliente.json'), 'utf8'), '{quebrado');
});
