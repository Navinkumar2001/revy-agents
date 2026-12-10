// Trilho de três lugares e o menu grande do avatar, no servidor de verdade (dono e colaborador).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { relativo } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();

async function subir(t, dono) {
  const raiz = await mkdtemp(join(tmpdir(), 'trilho-')); t.after(() => rm(raiz, { recursive: true, force: true }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, agora: () => Date.now(), buscar: async () => ({ json: async () => ({}) }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  // Entra como dono e só então rebaixa: a sessão segue valendo.
  if (!dono) await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: {} }));
  const [nome, valor] = entrada.headers.get('set-cookie').split(';')[0].split('=');
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true }); t.after(() => navegador.close());
  const ctx = await navegador.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const p = await ctx.newPage(); await p.goto(url + '/');
  return p;
}

test('dono: trilho com três lugares e menu em grupos', { skip: !CHROME }, async t => {
  const p = await subir(t, true);
  assert.deepEqual(await p.locator('#trilho a').evaluateAll(a => a.map(x => x.dataset.s)), ['equipe', 'conexoes', 'mapa']);
  await p.click('#eu-botao');
  const grupos = await p.locator('#eu-menu .eu-grupo').allTextContents();
  assert.deepEqual(grupos, ['O que os agentes fazem', 'Acompanhar', 'Avançado']);
  await p.waitForFunction(() => /Dono · \d+ agentes?/.test(document.getElementById('eu-menu-papel').textContent));
  assert.equal(await p.locator('#eu-menu [data-s="tela"]').count(), 1);
  assert.equal(await p.locator('#fab-conversa').count(), 0);
  const caixa = await p.locator('#eu-menu').boundingBox();
  assert.ok(caixa.y >= 0 && caixa.y + caixa.height <= 900, 'o menu cabe na tela');
});

test('colaborador: sem Tela no HTML', { skip: !CHROME }, async t => {
  const p = await subir(t, false);
  assert.equal(await p.locator('[data-s="tela"]').count(), 0);
  await p.click('#eu-botao');
  assert.equal(await p.locator('#eu-menu .eu-grupo').count(), 3);
});
