// Tela Equipe no servidor de verdade: cartões, contas só quando há, aside "Esperando você" e colaborador só com a Revy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoAgentes, arquivoComposioContas, relativo } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();

async function subir(t, { dono = true, largura = 1280, altura = 900 } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'equipe-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: { dono: true } }));
  await writeFile(arquivoComposioContas(raiz), JSON.stringify({ migrado: true, contas: {} }));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { financas: { nome: 'Finanças', personagem: 'financas', faz: 'Cuida do dinheiro.', instrucoes: '', modelo: 'claude', contas: [], criadoEm: '2026-12-01T00:00:00.000Z' } } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, agora: () => Date.now(), buscar: async () => ({ json: async () => ({}) }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  if (!dono) await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: {} })); // rebaixada depois de entrar
  const [nome, valor] = entrada.headers.get('set-cookie').split(';')[0].split('=');
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true }); t.after(() => navegador.close());
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura } });
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const p = await ctx.newPage(); await p.goto(url + '/'); await p.waitForSelector('.equipe .ag');
  return p;
}

test('dono: dois cartões, Finanças sem .contas vazio, link para a conversa e aside vazio', { skip: !CHROME }, async t => {
  const p = await subir(t);
  assert.equal(await p.locator('.equipe a.ag:not(.novo)').count(), 2);
  assert.equal(await p.locator('h1#t-equipe').textContent(), 'Equipe');
  assert.equal(await p.locator('#t-espera').textContent(), 'Esperando você');
  const fin = p.locator('.ag', { hasText: 'Finanças' });
  assert.equal(await fin.getAttribute('href'), '/conversa?agente=financas');
  assert.equal(await fin.locator('.contas').count(), 0);
  assert.equal(await p.locator('.ag.novo').isHidden(), true);
  await p.waitForFunction(() => document.getElementById('espera').textContent.includes('Nada esperando por você.'));
  assert.equal((await p.locator('#espera').textContent()).trim(), 'Nada esperando por você.');
});

test('celular 390x844: .equipe em 2 colunas e o aside abaixo', { skip: !CHROME }, async t => {
  const p = await subir(t, { largura: 390, altura: 844 });
  const colunas = await p.locator('.equipe').evaluate(e => getComputedStyle(e).gridTemplateColumns.split(' ').length);
  assert.equal(colunas, 2);
  const { fundo, topo } = await p.evaluate(() => ({ fundo: document.querySelector('.equipe').getBoundingClientRect().bottom, topo: document.querySelector('aside').getBoundingClientRect().top }));
  assert.ok(topo > fundo, `aside (${topo}) abaixo de .equipe (${fundo})`);
});

test('colaborador: só o cartão da Revy', { skip: !CHROME }, async t => {
  const p = await subir(t, { dono: false });
  assert.equal(await p.locator('.equipe a.ag:not(.novo)').count(), 1);
  assert.equal(await p.locator('.ag').first().getAttribute('href'), '/conversa?agente=revy');
});
