// O painel pode ficar direto na internet: quem não entrou só alcança a porta e o que é público de propósito. As rotas saem do
// próprio código do servidor, então uma rota nova que responda sem sessão aparece aqui.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const PORTA = ['/entrar', '/entrar/esqueci', '/entrar/bilhete', '/entrar/criar', '/entrar/google', '/entrar/google/retorno', '/saude'];
const AQUI = import.meta.dirname, PUBLICA = join(AQUI, '..', 'publico');

// Com senha, e as duas que sobem sem nenhuma: o app e o Docker.
for (const [nome, env, comSenha] of [['com senha', {}, true], ['sem senha no app', { BRAIN_SUPERVISOR: 'desktop' }], ['sem senha no Docker', { BRAIN_SUPERVISOR: 'docker' }]]) test(`sem entrar, nenhuma rota do painel responde com dados: ${nome}`, async (t) => {
  const raiz = await mkdtemp(join(tmpdir(), 'sem-sessao-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); if (comSenha) definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, senha: comSenha && 'x', env: { PAINEL_DOMINIO: 'painel.exemplo.com.br', ...env }, sincronizar: () => ({ status: 'ok' }), pausaSync: 0 });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise((r) => s.close(r)); });
  const url = `http://127.0.0.1:${s.address().port}`;

  const rotas = new Set(['/', '/tela/vnc.html', '/prints/x.png', '/anexos/x']);
  for (const f of (await readdir(AQUI)).filter((f) => f.endsWith('.mjs') && !f.includes('.test.'))) {
    const codigo = await readFile(join(AQUI, f), 'utf8');
    for (const m of codigo.matchAll(/['"`](\/(?:api|tela|prints|anexos|arquivo|foto|card|conversa|projetos|mapa|vps|ws)[a-zA-Z0-9/_-]*)/g)) rotas.add(m[1]);
  }
  for (const f of (await readdir(PUBLICA)).filter((f) => f.endsWith('.html'))) rotas.add(`/${f.slice(0, -5)}`);
  for (const p of PORTA) rotas.delete(p);
  assert.ok(rotas.size > 150, `só ${rotas.size} rotas: a busca no código parou de achar`);

  const abertas = [];
  const conferir = async (rota, metodo) => {
    const r = await fetch(url + rota, { method: metodo, redirect: 'manual', ...(metodo === 'POST' && { headers: { origin: url, 'content-type': 'application/json' }, body: '{}' }) });
    const texto = await r.text(), foraDaPorta = r.status === 302 && r.headers.get('location') === '/entrar';
    if (!foraDaPorta && r.status !== 401 && r.status !== 403) abertas.push(`${metodo} ${rota} ${r.status} ${texto.slice(0, 60)}`);
  };
  const fila = [...rotas].flatMap((r) => [[r, 'GET'], [r, 'POST']]);
  await Promise.all(Array.from({ length: 8 }, async () => { while (fila.length) await conferir(...fila.pop()); }));
  assert.deepEqual(abertas.sort(), []);
});

for (const comSenha of [true, false]) test(`o que é público não traz nada da instalação${comSenha ? '' : ' sem senha'}`, async (t) => {
  const raiz = await mkdtemp(join(tmpdir(), 'sem-sessao-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ zulmira: { dono: true } })); if (comSenha) definirSenha(raiz, 'zulmira', 'senha-da-zulmira');
  const s = criarServidor({ raiz, senha: comSenha && 'x', env: { BRAIN_SUPERVISOR: 'docker' }, sincronizar: () => ({ status: 'ok' }), pausaSync: 0 });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise((r) => s.close(r)); });
  for (const rota of PORTA) {
    const r = await fetch(`http://127.0.0.1:${s.address().port}${rota}`, { redirect: 'manual' }), texto = (await r.text()) + JSON.stringify([...r.headers]);
    assert.ok(!texto.includes('zulmira') && !texto.includes(raiz) && !texto.includes(tmpdir()), rota);
  }
});
