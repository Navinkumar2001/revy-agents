// Rotas das contas do Claude no Meu perfil: servidor real, workspace e casa temporários, login falso. Nada toca a rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { filaEmMemoria } from '../../ops/empresa/fila.mjs';
import { usarFila } from '../../ops/empresa/brain.mjs';

function loginFalso() {
  const feitos = [];
  return {
    feitos,
    comecar: async (nome) => { feitos.push(['comecar', nome]); return { url: `https://claude.ai/oauth/${nome}` }; },
    codigo: async (nome, codigo) => { feitos.push(['codigo', nome, codigo]); return { ok: codigo === 'certo-123456' }; },
    encerrar: (nome) => feitos.push(['encerrar', nome]),
  };
}
const ccFalso = (logadas = new Set(), envios = []) => ({
  estado: async ({ conta = 'pessoal' } = {}) => ({ estado: logadas.has(conta) || conta === 'pessoal' ? 'logado' : 'expirou', dica: '' }),
  contas: async () => [{ nome: 'pessoal', estado: 'logado', limites: null }],
  enviar: async (a) => { envios.push(a); return { mensagem: 'ok', custo: null, modelo: 'claude-code', uso: null, conta: a.conta }; },
  escrita: () => false, navegador: () => null,
  andamento: () => null, cancelar: () => true, listarNavegadores: async () => [],
});

async function subir(t, { modulos = { contasClaude: true }, logadas, envios, gravadas = [] } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'cc-contas-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const casa = join(raiz, 'casa');
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123'); definirSenha(raiz, 'bia', 'senha-da-bia-123');
  usarFila(raiz, filaEmMemoria());
  const login = loginFalso(), commits = [];
  const s = criarServidor({ raiz, senha: 'x', env: {}, claudeCode: ccFalso(logadas, envios), conversas: { donaDe: async () => 'ana', registrar: async (quem, c) => { gravadas.push(c); return { id: c.id }; }, listar: async () => [] }, push: { avisar: async () => ({}), chavePublica: () => 'k' }, casaClaude: casa, loginClaude: login, sincronizar: ({ apenas }) => { commits.push(apenas); return { status: 'ok' }; }, pausaSync: 0 });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => new Promise((ok) => s.close(ok)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const auth = { cookie: entrada.headers.get('set-cookie').split(';')[0] };
  const perfil = async () => (await fetch(url + '/api/perfil', { headers: auth })).json();
  const { csrf } = await perfil();
  const post = async (rota, corpo) => { const r = await fetch(url + rota, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }); return { status: r.status, corpo: await r.json().catch(() => ({})) }; };
  const rebaixar = () => writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: {}, bia: { dono: true } }));
  const get = async (rota) => (await fetch(url + rota, { headers: auth })).json();
  return { raiz, casa, login, commits, post, get, perfil, rebaixar };
}
const registro = (raiz) => JSON.parse(readFileSync(join(raiz, 'config', 'contas-claude.json'), 'utf8'));

test('módulo desligado: rotas 404 e o perfil não traz as contas', async (t) => {
  const s = await subir(t, { modulos: {} });
  for (const r of ['adicionar', 'codigo', 'renomear', 'remover']) assert.equal((await s.post(`/api/claude-contas/${r}`, { nome: 'trabalho' })).status, 404, r);
  assert.equal((await s.perfil()).contasClaude, undefined);
  assert.equal(s.login.feitos.length, 0);
});

test('quem não é dono recebe 403 e nada roda', async (t) => {
  const s = await subir(t);
  await s.rebaixar();
  assert.equal((await s.post('/api/claude-contas/adicionar', { nome: 'trabalho' })).status, 403);
  assert.equal((await s.post('/api/claude-contas/remover', { nome: 'trabalho' })).status, 403);
  assert.equal(s.login.feitos.length, 0);
  assert.equal((await s.perfil()).contasClaude, undefined);
});

test('adicionar registra, cria a pasta com o link projects, commita e devolve o link do login', async (t) => {
  const s = await subir(t);
  const r = await s.post('/api/claude-contas/adicionar', { nome: 'trabalho' });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.url, 'https://claude.ai/oauth/trabalho');
  assert.ok(lstatSync(join(s.casa, '.claude-contas', 'trabalho', 'projects')).isSymbolicLink());
  assert.deepEqual(registro(s.raiz).contas.map((c) => c.nome), ['pessoal', 'trabalho']);
  assert.deepEqual(s.commits, [['config/contas-claude.json']]);
  // Entrar de novo numa conta que já existe só abre o login, sem commit.
  const de_novo = await s.post('/api/claude-contas/adicionar', { nome: 'trabalho' });
  assert.equal(de_novo.corpo.commit, null);
  assert.equal(s.commits.length, 1);
  assert.equal((await s.perfil()).contasClaude.padrao, 'pessoal');
});

test('nome inválido é 400 sem abrir login; a pessoal não sai nem muda de nome', async (t) => {
  const s = await subir(t);
  for (const nome of ['Trabalho', '../fora', '', 'a b']) assert.equal((await s.post('/api/claude-contas/adicionar', { nome })).status, 400, nome);
  assert.equal(s.login.feitos.length, 0);
  assert.equal((await s.post('/api/claude-contas/remover', { nome: 'pessoal' })).status, 400);
  assert.equal((await s.post('/api/claude-contas/renomear', { de: 'pessoal', para: 'eu' })).status, 400);
  assert.equal(existsSync(join(s.casa, '.claude-contas')), false);
});

test('o código vai ao login da conta e a resposta traz o estado logado; código recusado é 400', async (t) => {
  const s = await subir(t, { logadas: new Set() });
  await s.post('/api/claude-contas/adicionar', { nome: 'trabalho' });
  const errado = await s.post('/api/claude-contas/codigo', { nome: 'trabalho', codigo: 'errado-123456' });
  assert.equal(errado.status, 400);
  assert.match(errado.corpo.erro, /recusou/);
  const s2 = await subir(t, { logadas: new Set(['trabalho']) });
  await s2.post('/api/claude-contas/adicionar', { nome: 'trabalho' });
  const certo = await s2.post('/api/claude-contas/codigo', { nome: 'trabalho', codigo: 'certo-123456' });
  assert.equal(certo.status, 200);
  assert.equal(certo.corpo.estado.estado, 'logado');
  assert.deepEqual(s2.login.feitos.at(-1), ['codigo', 'trabalho', 'certo-123456']);
  assert.equal((await s2.post('/api/claude-contas/codigo', { nome: 'outra', codigo: 'certo-123456' })).status, 400);
});

test('renomear e remover mexem no registro e na pasta, encerram o login aberto e commitam', async (t) => {
  const s = await subir(t);
  await s.post('/api/claude-contas/adicionar', { nome: 'trabalho' });
  const ren = await s.post('/api/claude-contas/renomear', { de: 'trabalho', para: 'firma' });
  assert.equal(ren.status, 200);
  assert.ok(Array.isArray(ren.corpo.contas));
  assert.ok(existsSync(join(s.casa, '.claude-contas', 'firma')));
  assert.deepEqual(registro(s.raiz).contas.map((c) => c.nome), ['pessoal', 'firma']);
  const rem = await s.post('/api/claude-contas/remover', { nome: 'firma' });
  assert.equal(rem.status, 200);
  assert.equal(existsSync(join(s.casa, '.claude-contas', 'firma')), false);
  assert.deepEqual(registro(s.raiz).contas.map((c) => c.nome), ['pessoal']);
  assert.deepEqual(s.login.feitos.filter(([o]) => o === 'encerrar'), [['encerrar', 'trabalho'], ['encerrar', 'firma']]);
  assert.equal(s.commits.length, 3);
});

test('estado do Claude Code traz as contas e a padrão só com o módulo ligado', async (t) => {
  const ligado = await subir(t);
  const e = await ligado.get('/api/claude-code/estado');
  assert.equal(e.estado, 'logado');
  assert.equal(e.padrao, 'pessoal');
  assert.deepEqual(e.contas.map((c) => c.nome), ['pessoal']);
  const desligado = await subir(t, { modulos: {} });
  const d = await desligado.get('/api/claude-code/estado');
  assert.equal(d.contas, undefined);
  assert.equal(d.padrao, undefined);
});

test('mensagem leva a conta ao Claude Code, grava na conversa e devolve na escolha; desligado é sempre a pessoal', async (t) => {
  const envios = [], gravadas = [];
  const s = await subir(t, { envios, gravadas });
  const id = '0b0c036e-0000-4000-8000-000000000001';
  const r = await s.post('/api/claude-code/mensagem', { texto: 'oi', conversa: id, conta: 'trabalho' });
  assert.equal(r.status, 200);
  assert.equal(envios[0].conta, 'trabalho');
  assert.equal(r.corpo.escolha.conta, 'trabalho');
  assert.equal(gravadas[0].contaClaude, 'trabalho');
  const e2 = [], g2 = [];
  const d = await subir(t, { modulos: {}, envios: e2, gravadas: g2 });
  const r2 = await d.post('/api/claude-code/mensagem', { texto: 'oi', conversa: id, conta: 'trabalho' });
  assert.equal(r2.status, 200);
  assert.equal(e2[0].conta, 'pessoal');
  assert.equal(r2.corpo.escolha.conta, undefined);
  assert.equal(g2[0].contaClaude, undefined);
});
