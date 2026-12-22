import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registroEmMemoria } from '../../ops/aprovacao/aprovacao.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

async function subir(t, cliente) {
  const raiz = await mkdtemp(join(tmpdir(), 'fuso-rota-')); await mkdir(join(raiz, 'config')); await mkdir(join(raiz, 'estado'));
  await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'pessoas.json'), JSON.stringify({ ana: { dono: true }, bia: { dono: true } }));
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify(cliente));
  for (const a of [['init', '-q'], ['config', 'user.name', 'Ana'], ['config', 'user.email', 'ana@example.com'], ['config', 'core.hooksPath', 'nenhum']]) execFileSync('git', a, { cwd: raiz });
  for (const p of ['ana', 'bia']) definirSenha(raiz, p, `senha-da-${p}-123`);
  const s = criarServidor({ raiz, aprovacoes: registroEmMemoria(), agora: () => Date.now(), buscar: async () => ({ json: async () => ({}) }) });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(async () => { s.closeAllConnections(); await new Promise((r) => s.close(r)); await rm(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (quem) => {
    const r = await fetch(`${url}/entrar`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: quem, senha: `senha-da-${quem}-123` }) });
    const cookie = r.headers.get('set-cookie').split(';')[0], perfil = await (await fetch(`${url}/api/perfil`, { headers: { cookie } })).json();
    return {
      perfil, errada: async () => (await fetch(`${url}/nao-existe`, { headers: { cookie } })).text(), html: async () => (await fetch(`${url}/perfil`, { headers: { cookie } })).text(),
      salvar: async (dados) => { const x = await fetch(`${url}/api/perfil/fuso`, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': perfil.csrf }, body: JSON.stringify(dados) }); return { status: x.status, ...await x.json() }; },
    };
  };
  // Só dono entra: a bia entra como dona e perde o papel depois.
  const tirarDona = () => writeFile(join(raiz, 'config', 'pessoas.json'), JSON.stringify({ ana: { dono: true }, bia: {} }));
  return { entrar, tirarDona, cliente: async () => JSON.parse(await readFile(join(raiz, 'config', 'cliente.json'), 'utf8')) };
}

test('instalação nova: a página do dono pede o fuso do aparelho, e ele só entra uma vez sozinho', async (t) => {
  const { entrar, cliente } = await subir(t, { nome: 'Casa', fuso: null, modulos: { pessoas: true } }), ana = await entrar('ana');
  assert.match(await ana.html(), /<html lang="[^"]+" data-fuso="America\/Sao_Paulo" data-fuso-vazio/);
  assert.equal((await ana.salvar({ fuso: 'Europe/Lisbon', soSeVazio: true })).fuso, 'Europe/Lisbon');
  assert.equal((await ana.salvar({ fuso: 'Asia/Tokyo', soSeVazio: true })).fuso, 'Europe/Lisbon');
  const html = await ana.html();
  assert.match(html, /data-fuso="Europe\/Lisbon"/); assert.doesNotMatch(html, /data-fuso-vazio/);
  assert.deepEqual(await cliente(), { nome: 'Casa', fuso: 'Europe/Lisbon', modulos: { pessoas: true } });
});

test('trocar o fuso: só o dono, só fuso que existe; instalação antiga segue em São Paulo sem pedir nada', async (t) => {
  const { entrar, tirarDona, cliente } = await subir(t, { nome: 'Casa', modulos: { pessoas: true } }), ana = await entrar('ana'), bia = await entrar('bia');
  await tirarDona();
  assert.equal(ana.perfil.fuso, 'America/Sao_Paulo');
  assert.doesNotMatch(await ana.html(), /data-fuso-vazio/);
  assert.equal((await bia.salvar({ fuso: 'Asia/Tokyo' })).status, 403);
  for (const fuso of ['Marte/Base', '', null, 7]) assert.equal((await ana.salvar({ fuso })).status, 400);
  assert.deepEqual(await cliente(), { nome: 'Casa', modulos: { pessoas: true } });
  assert.equal((await ana.salvar({ fuso: 'America/New_York' })).fuso, 'America/New_York');
});

test('endereço errado: o aviso sai no idioma da instalação', async (t) => {
  for (const [idioma, aviso] of [['en', 'Page not found.'], ['pt', 'Página não encontrada.']]) {
    const { entrar } = await subir(t, { nome: 'Casa', idioma, modulos: { pessoas: true } });
    assert.equal(await (await entrar('ana')).errada(), aviso);
  }
});
