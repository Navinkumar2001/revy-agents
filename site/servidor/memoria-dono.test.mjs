// Painel: "O que sei de você" (/api/perfil/memoria): listar, editar, esquecer e ensinar, só o dono, com CSRF.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const AGORA = Date.parse('2026-10-29T15:00:00Z');

async function subir(t, { pessoas = { dono: { dono: true }, bia: { dono: true } }, usuario = 'dono' } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'memoria-dono-')); t.after(() => rm(raiz, { recursive: true, force: true }));
  for (const d of ['config', 'estado', 'Projects/alfa', 'Projects/vazio', 'Spaces/acme-ltda']) await mkdir(join(raiz, d), { recursive: true });
  await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'Teste', modulos: {} }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify(pessoas));
  await writeFile(join(raiz, 'USER.md'), '# USER.md\n\nTexto solto.\n\n- Nome: Ana Souza\n- Trato: direto\n');
  await writeFile(join(raiz, 'MEMORY.md'), '# Memória\n\n- 2026-09-14: Usa `pnpm`\n- 2026-10-02 [regra · substituído 2026-10-10]: velho\n- 2026-10-20: Resumo às sextas\n');
  await writeFile(join(raiz, 'Projects/alfa/projeto.json'), JSON.stringify({ nome: 'Projeto Alfa' }));
  await writeFile(join(raiz, 'Projects/alfa/MEMORY.md'), '# Alfa\n\n- 2026-10-01: Cliente prefere resumo curto\n');
  await writeFile(join(raiz, 'Projects/vazio/MEMORY.md'), '# Vazio\n');
  await writeFile(join(raiz, 'Spaces/acme-ltda/MEMORY.md'), '# Acme\n\n- 2026-08-03: Paga dia 5\n');
  for (const p of Object.keys(pessoas)) definirSenha(raiz, p, `senha-${p}-12345`);
  const commits = [];
  const s = criarServidor({ raiz, senha: 'x', agora: () => AGORA, sincronizar: (o) => { commits.push(o.apenas); return { status: 'ok' }; }, pausaSync: 0, env: {} });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha: `senha-${usuario}-12345` }) });
  const headers = { cookie: e.headers.get('set-cookie').split(';')[0] };
  const csrf = (await (await fetch(url + '/api/perfil', { headers })).json()).csrf;
  if (usuario === 'bia') await writeFile(arquivoPessoas(raiz), JSON.stringify({ dono: { dono: true }, bia: {} }));
  return {
    raiz, commits,
    get: () => fetch(url + '/api/perfil/memoria', { headers }),
    post: (acao, corpo, { semCsrf = false } = {}) => fetch(`${url}/api/perfil/memoria/${acao}`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json', ...(semCsrf ? {} : { 'x-painel-csrf': csrf }) }, body: JSON.stringify(corpo) }),
  };
}

test('lista os três grupos: quem é, o que lembro (novo primeiro, sem substituído) e por área', async (t) => {
  const c = await subir(t);
  const r = await c.get();
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
  const d = await r.json();
  assert.deepEqual(d.quem.map((i) => i.texto), ['Nome: Ana Souza', 'Trato: direto']);
  assert.deepEqual(d.lembro.map((i) => [i.texto, i.data]), [['Resumo às sextas', '2026-10-20'], ['Usa `pnpm`', '2026-09-14']]);
  assert.deepEqual(d.areas.map((a) => [a.nome, a.itens.length]), [['Acme ltda', 1], ['Projeto Alfa', 1]]);
  assert.ok(!JSON.stringify(d).includes('.md'));
});

test('editar troca o texto no lugar, mantém a data e commita só esse arquivo', async (t) => {
  const c = await subir(t);
  const d = await (await c.get()).json();
  const u = d.quem[1], m = d.lembro[0], a = d.areas[1].itens[0];
  assert.equal((await c.post('editar', { id: u.id, antes: u.texto, texto: 'Trato: calmo' })).status, 200);
  assert.equal((await c.post('editar', { id: m.id, antes: m.texto, texto: 'Resumo às quartas' })).status, 200);
  assert.equal((await c.post('editar', { id: a.id, antes: a.texto, texto: 'Prefere áudio' })).status, 200);
  assert.match(await readFile(join(c.raiz, 'USER.md'), 'utf8'), /^- Trato: calmo$/m);
  assert.match(await readFile(join(c.raiz, 'MEMORY.md'), 'utf8'), /^- 2026-10-20: Resumo às quartas$/m);
  assert.match(await readFile(join(c.raiz, 'Projects/alfa/MEMORY.md'), 'utf8'), /^- 2026-10-01: Prefere áudio$/m);
  assert.deepEqual(c.commits, [['USER.md'], ['MEMORY.md'], ['Projects/alfa/MEMORY.md']]);
});

test('esquecer tira a linha; texto velho dá 409 e não mexe em nada', async (t) => {
  const c = await subir(t);
  const d = await (await c.get()).json();
  const m = d.lembro[1];
  assert.equal((await c.post('esquecer', { id: m.id, antes: 'outro texto' })).status, 409);
  assert.equal((await c.post('editar', { id: m.id, antes: 'outro texto', texto: 'x' })).status, 409);
  assert.equal(c.commits.length, 0);
  assert.equal((await c.post('esquecer', { id: m.id, antes: m.texto })).status, 200);
  assert.doesNotMatch(await readFile(join(c.raiz, 'MEMORY.md'), 'utf8'), /pnpm/);
  assert.equal((await c.post('esquecer', { id: m.id, antes: m.texto })).status, 409);
});

test('ensinar grava no fim do MEMORY.md da raiz com a data de hoje', async (t) => {
  const c = await subir(t);
  const r = await c.post('ensinar', { texto: '  Prefere reunião de manhã ' });
  assert.equal(r.status, 200);
  const novo = (await r.json()).item;
  assert.deepEqual(novo, { id: novo.id, texto: 'Prefere reunião de manhã', data: '2026-10-29' });
  assert.equal((await (await c.get()).json()).lembro[0].id, novo.id);
  assert.match(await readFile(join(c.raiz, 'MEMORY.md'), 'utf8'), /\n- 2026-10-29: Prefere reunião de manhã\n$/);
  assert.deepEqual(c.commits, [['MEMORY.md']]);
});

test('texto inválido: vazio, várias linhas, longo, segredo', async (t) => {
  const c = await subir(t);
  const u = (await (await c.get()).json()).quem[0];
  for (const texto of ['', '   ', 'a\nb', 'x'.repeat(301), 'chave sk-abcdefghijklmnopqrstuvwxyz123', 5, undefined]) {
    assert.equal((await c.post('ensinar', { texto })).status, 400, String(texto).slice(0, 10));
    assert.equal((await c.post('editar', { id: u.id, antes: u.texto, texto })).status, 400);
  }
  assert.equal((await c.post('ensinar', { texto: 'x'.repeat(300) })).status, 200);
  assert.equal(c.commits.length, 1);
});

test('id que não veio da lista: 404, sem caminho solto', async (t) => {
  const c = await subir(t);
  for (const id of ['../x:1', 's:../..:1', 'p:vazio:1', 'USER.md', 'u:99', 5, null]) {
    const r = await c.post('esquecer', { id, antes: 'x' });
    assert.ok([404, 409].includes(r.status), `${id} ${r.status}`);
  }
  assert.equal(c.commits.length, 0);
});

test('só o dono, e escrita pede CSRF', async (t) => {
  const c = await subir(t, { usuario: 'bia' });
  assert.equal((await c.get()).status, 403);
  for (const a of ['ensinar', 'editar', 'esquecer']) assert.equal((await c.post(a, { texto: 'x', id: 'u:5', antes: 'x' })).status, 403, a);
  const d = await subir(t);
  for (const a of ['ensinar', 'editar', 'esquecer']) assert.equal((await d.post(a, { texto: 'x' }, { semCsrf: true })).status, 403, a);
  assert.equal(d.commits.length, 0);
});

test('esquecer apaga a linha do id, não a primeira igual', async (t) => {
  const c = await subir(t);
  await writeFile(join(c.raiz, 'MEMORY.md'), '# M\n\n- 2026-10-01: igual\n- 2026-10-02: outra\n- 2026-10-01: igual\n');
  const { lembro } = await (await c.get()).json();
  const segunda = lembro.find((i) => i.id === 'm:5');
  assert.equal((await c.post('esquecer', { id: segunda.id, antes: segunda.texto })).status, 200);
  assert.equal(await readFile(join(c.raiz, 'MEMORY.md'), 'utf8'), '# M\n\n- 2026-10-01: igual\n- 2026-10-02: outra\n');
});

test('MEMORY.md que é atalho (symlink) não é lido nem gravado', async (t) => {
  const c = await subir(t);
  await writeFile(join(c.raiz, 'fora.md'), '- 2026-10-01: de fora\n');
  await rm(join(c.raiz, 'Spaces/acme-ltda/MEMORY.md'));
  try { await symlink(join(c.raiz, 'fora.md'), join(c.raiz, 'Spaces/acme-ltda/MEMORY.md')); } catch { return t.skip('sem permissão para symlink'); }
  const d = await (await c.get()).json();
  assert.ok(!JSON.stringify(d).includes('de fora'));
  assert.equal((await c.post('esquecer', { id: 's:acme-ltda:1', antes: 'de fora' })).status, 409);
  assert.match(await readFile(join(c.raiz, 'fora.md'), 'utf8'), /de fora/);
});
