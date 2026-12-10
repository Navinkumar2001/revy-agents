// Tela Equipe: a Revy primeiro, as contas que sumiram do registro somem do agente, e só o dono lê a rota.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { estadoAgentes, opcoesDoAgente } from './agentes.mjs';
import { arquivoAgentes, arquivoComposioContas, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

async function fixture(t) {
  const raiz = await mkdtemp(join(tmpdir(), 'agentes-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123'); definirSenha(raiz, 'gustavo', 'senha-do-gustavo-1');
  await writeFile(arquivoComposioContas(raiz), JSON.stringify({ migrado: true, contas: {
    gmail_a: { toolkit: 'gmail', dona: 'empresa', apelido: 'Caixa' },
    gmail_b: { toolkit: 'gmail', dona: 'ana', apelido: 'Da Ana' },
    notion_c: { toolkit: 'notion', dona: 'gustavo', apelido: 'Meu' },
  } }));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: {
    vendas: { nome: 'Vendas', personagem: 'vendas', faz: 'x', instrucoes: '', modelo: 'claude', contas: ['gmail_a', 'sumiu'], criadoEm: '2026-12-02T00:00:00.000Z' },
    agenda: { nome: 'Agenda', personagem: 'agenda', faz: '', instrucoes: '', modelo: 'claude', contas: [], criadoEm: '2026-12-01T00:00:00.000Z' },
  } }));
  return raiz;
}

test('a Revy vem primeiro, os outros por criadoEm; conta sumida do registro some; Revy lista as contas do dono', async (t) => {
  const e = estadoAgentes(await fixture(t), 'gustavo');
  assert.deepEqual(e.agentes.map((a) => a.id), ['revy', 'agenda', 'vendas']);
  assert.equal(e.agentes[0].revy, true);
  assert.equal(e.agentes[1].revy, false);
  assert.deepEqual(e.agentes[2].contas, [{ id: 'gmail_a', toolkit: 'gmail', apelido: 'Caixa' }]);
  assert.deepEqual(e.agentes[0].contas.map((c) => c.id), ['gmail_a', 'notion_c']);
  assert.deepEqual(Object.keys(e.agentes[2]).sort(), ['contas', 'faz', 'id', 'modelo', 'nome', 'personagem', 'revy']);
});

test('agente não-Revy mantém github e navegador como especiais', async (t) => {
  const raiz = await fixture(t);
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { dev: { nome: 'Dev', personagem: 'dev', faz: '', instrucoes: '', modelo: 'claude', contas: ['github', 'navegador', 'gmail_a'], criadoEm: '2026-12-01T00:00:00.000Z' } } }));
  const dev = estadoAgentes(raiz, 'gustavo').agentes.find((a) => a.id === 'dev');
  assert.deepEqual(dev.contas, [{ id: 'github', toolkit: 'github', apelido: '' }, { id: 'navegador', toolkit: 'navegador', apelido: '' }, { id: 'gmail_a', toolkit: 'gmail', apelido: 'Caixa' }]);
});

test('GET /api/agentes: dono lê; colaborador recebe 403', async (t) => {
  const raiz = await fixture(t);
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0 });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => ({ cookie: (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0] });
  assert.equal((await fetch(url + '/api/agentes')).status, 401);
  const colab = await entrar('ana', 'senha-da-ana-123'), dono = await entrar('gustavo', 'senha-do-gustavo-1');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} })); // rebaixada depois de entrar
  assert.equal((await fetch(url + '/api/agentes', { headers: colab })).status, 403);
  const r = await fetch(url + '/api/agentes', { headers: dono });
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
  const d = await r.json();
  assert.equal(d.agentes[0].id, 'revy'); assert.ok(d.csrf);
});

test('opcoesDoAgente: modelos, contas do dono e personagens', async (t) => {
  const raiz = await fixture(t);
  const o = opcoesDoAgente({ raiz, env: {}, claudeLogado: true, pessoa: 'gustavo' });
  assert.deepEqual(o.modelos, [{ id: 'openclaw', disponivel: true }, { id: 'claude-code', disponivel: false }, { id: 'claude', disponivel: true }]);
  assert.deepEqual(o.contas.map((c) => c.id), ['gmail_a', 'notion_c']);
  assert.deepEqual(Object.keys(o.contas[0]).sort(), ['apelido', 'id', 'marca', 'toolkit']);
  assert.ok(o.personagens.includes('revy'));
  const com = opcoesDoAgente({ raiz, env: { OPENCODE_API_KEY: 'k', GITHUB_TOKEN: 't' }, claudeLogado: false, pessoa: 'gustavo' });
  assert.equal(com.modelos.find((m) => m.id === 'claude-code').disponivel, true);
  assert.equal(com.modelos.find((m) => m.id === 'claude').disponivel, false);
  assert.ok(com.contas.some((c) => c.id === 'github'));
});

test('opcoesDoAgente: claude fica indisponível com terminal:false', async (t) => {
  const raiz = await fixture(t);
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ terminal: false }));
  const o = opcoesDoAgente({ raiz, env: {}, claudeLogado: true, pessoa: 'gustavo' });
  assert.equal(o.modelos.find((m) => m.id === 'claude').disponivel, false);
});

test('GET /api/agentes/opcoes: só o dono', async (t) => {
  const raiz = await fixture(t);
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0 });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => ({ cookie: (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0] });
  const colab = await entrar('ana', 'senha-da-ana-123'), dono = await entrar('gustavo', 'senha-do-gustavo-1');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  assert.equal((await fetch(url + '/api/agentes/opcoes', { headers: colab })).status, 403);
  const r = await fetch(url + '/api/agentes/opcoes', { headers: dono });
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
  const d = await r.json();
  assert.deepEqual(d.contas.map((c) => c.id), ['gmail_a', 'notion_c']); assert.equal(d.modelos.length, 3); assert.ok(d.csrf);
});
