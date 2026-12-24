import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { estadoDoAcesso, mudarAcesso } from './projetos-acesso.mjs';
import { aplicarAgente } from './agentes.mjs';
import { criarProjeto, removerProjeto } from '../../ops/empresa/projetos.mjs';
import { ARQUIVO_PROJETOS_AGENTES, lerAcesso } from '../../ops/empresa/projetos-do-agente.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { traduzirFrase } from './idioma.mjs';

const ficha = (nome, extra = {}) => ({ nome, personagem: 'ideias', faz: '', instrucoes: '', contas: [], ...extra });
async function pasta(t) {
  const raiz = await mkdtemp(join(tmpdir(), 'acesso-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(join(raiz, 'config/pessoas.json'), JSON.stringify({ ana: { dono: true, numero: '+5551999990000', telegram: { id: 7 } }, bia: {} }));
  await writeFile(join(raiz, 'config/agentes.json'), JSON.stringify({ agentes: { zelador: ficha('Zelador', { telegram: { usuario: 'zelador_bot', id: 99 } }), corredor: ficha('Corredor', { whatsapp: true }), fabrica: ficha('Fábrica', { esteira: {} }) } }));
  for (const nome of ['Obra', 'Loja', 'Horta']) criarProjeto(raiz, { nome, descricao: '', icone: '', cor: '#112233', colaboradores: [], instrucoes: '' });
  return raiz;
}
async function subir(t, raiz, sincronizar = async () => ({ status: 'ok' })) {
  definirSenha(raiz, 'ana', 'senha-de-teste-123');
  const s = criarServidor({ raiz, senha: 'x', env: { OPENCODE_API_KEY: 'chave-de-teste' }, sincronizar, pausaSync: 0 });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => { s.closeAllConnections?.(); s.close(r); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-de-teste-123' }) });
  const auth = { cookie: entrada.headers.get('set-cookie').split(';')[0] };
  const ler = async () => (await fetch(url + '/api/projetos/acesso', { headers: auth })).json();
  const { csrf } = await (await fetch(url + '/api/projetos', { headers: auth })).json();
  assert.ok(csrf);
  const post = async (rota, corpo, h = { 'x-painel-csrf': csrf }) => { const r = await fetch(url + rota, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', ...h }, body: JSON.stringify(corpo) }); return { status: r.status, corpo: await r.json() }; };
  return { url, ler, post };
}
const do_ = (estado, id) => estado.agentes.find(a => a.id === id);

test('a forma da resposta: agentes com modo, projetos, fixo, canais, terminal e GitHub', async t => {
  const raiz = await pasta(t);
  let e = estadoDoAcesso(raiz, { sandbox: () => true, noGithub: () => true });
  assert.deepEqual(e.projetos, [{ slug: 'horta', nome: 'Horta', cor: '#112233', icone: '' }, { slug: 'loja', nome: 'Loja', cor: '#112233', icone: '' }, { slug: 'obra', nome: 'Obra', cor: '#112233', icone: '' }]);
  assert.deepEqual(e.agentes.map(a => a.id), ['revy', 'zelador', 'corredor', 'fabrica']);
  const todos = ['horta', 'loja', 'obra'], solto = { terminal: 'normal', semGithub: false };
  assert.deepEqual(do_(e, 'revy'), { id: 'revy', nome: 'Revy', personagem: 'revy', modo: 'todos', projetos: todos, fixo: 'revy', canais: { telegram: true, whatsapp: true }, ...solto });
  assert.deepEqual(do_(e, 'zelador'), { id: 'zelador', nome: 'Zelador', personagem: 'ideias', modo: 'todos', projetos: todos, fixo: null, canais: { telegram: true, whatsapp: false }, ...solto });
  assert.deepEqual([do_(e, 'fabrica').fixo, do_(e, 'corredor').canais], ['esteira', { telegram: false, whatsapp: true }]);
  mudarAcesso(raiz, { agente: 'zelador', projetos: ['obra', 'loja'] });
  removerProjeto(raiz, 'loja');
  e = estadoDoAcesso(raiz, { sandbox: () => true, noGithub: () => true });
  assert.deepEqual([do_(e, 'zelador').modo, do_(e, 'zelador').projetos, do_(e, 'zelador').terminal, do_(e, 'zelador').semGithub], ['escolhidos', ['obra'], 'fechado', true]);
  e = estadoDoAcesso(raiz, { sandbox: () => false, noGithub: () => false });
  assert.deepEqual([do_(e, 'zelador').terminal, do_(e, 'zelador').semGithub, do_(e, 'corredor').terminal], ['sem', false, 'normal']);
});

test('muda de um lado e aparece no outro, com um commit por Salvar', async t => {
  const raiz = await pasta(t), sync = [];
  const { ler, post } = await subir(t, raiz, async a => { sync.push(a); return { status: 'ok' }; });
  let r = await post('/api/projetos/acesso/projeto', { projeto: 'obra', mudancas: [{ agente: 'zelador', ve: false }, { agente: 'corredor', ve: false }] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.virouEscolhidos, ['zelador', 'corredor']);
  assert.deepEqual(do_(r.corpo, 'zelador').projetos, ['horta', 'loja']);
  assert.deepEqual(sync, [{ raiz, apenas: [ARQUIVO_PROJETOS_AGENTES] }]);
  assert.deepEqual(do_(await ler(), 'corredor').projetos, ['horta', 'loja']);
  r = await post('/api/projetos/acesso', { agente: 'zelador', projetos: ['obra'] });
  assert.equal(r.corpo.virouEscolhidos, undefined);
  assert.deepEqual(do_(await ler(), 'zelador').projetos, ['obra']);
  r = await post('/api/projetos/acesso', { agente: 'zelador', projetos: 'todos' });
  assert.equal(do_(r.corpo, 'zelador').modo, 'todos');
  assert.equal(sync.length, 3);
  await post('/api/projetos/acesso', { agente: 'zelador', projetos: 'todos' });
  assert.equal(sync.length, 3, 'sem mudança, sem commit');
});

test('duas abas: a mudança de uma não apaga a da outra, dos dois lados', async t => {
  const raiz = await pasta(t); const { post } = await subir(t, raiz);
  mudarAcesso(raiz, { agente: 'zelador', projetos: ['obra'] });
  // As duas abas abriram com ["obra"]. Uma põe a loja pelo agente; a outra tira a obra pelo projeto.
  const rs = await Promise.all([
    post('/api/projetos/acesso', { agente: 'zelador', mudancas: [{ projeto: 'loja', ve: true }] }),
    post('/api/projetos/acesso/projeto', { projeto: 'obra', mudancas: [{ agente: 'zelador', ve: false }] }),
    post('/api/projetos/acesso/projeto', { projeto: 'horta', mudancas: [{ agente: 'zelador', ve: true }, { agente: 'corredor', ve: false }] }),
  ]);
  assert.deepEqual(rs.map(r => r.status), [200, 200, 200]);
  assert.deepEqual(lerAcesso(raiz), { corredor: ['loja', 'obra'], zelador: ['horta', 'loja'] });
  // Duas janelas do mesmo projeto, cada uma com um agente.
  await Promise.all([post('/api/projetos/acesso/projeto', { projeto: 'loja', mudancas: [{ agente: 'zelador', ve: false }] }), post('/api/projetos/acesso/projeto', { projeto: 'loja', mudancas: [{ agente: 'corredor', ve: false }] })]);
  assert.deepEqual(lerAcesso(raiz), { corredor: ['obra'], zelador: ['horta'] });
});

test('a resposta não espera o commit, e commit que falha não desfaz a regra', async t => {
  const raiz = await pasta(t); let soltar;
  const { post } = await subir(t, raiz, () => new Promise((ok, no) => { soltar = no; }));
  const r = await Promise.race([post('/api/projetos/acesso', { agente: 'zelador', projetos: [] }), new Promise(ok => setTimeout(() => ok('esperou'), 3000).unref())]);
  assert.equal(r.status, 200);
  assert.deepEqual(lerAcesso(raiz), { zelador: [] });
  soltar(new Error('sem rede'));
  await new Promise(ok => setTimeout(ok, 20));
  assert.deepEqual(lerAcesso(raiz), { zelador: [] });
});

test('recusas: 400, 409, CSRF, sessão, e nada é gravado', async t => {
  const raiz = await pasta(t); const { url, post } = await subir(t, raiz);
  assert.equal((await fetch(url + '/api/projetos/acesso')).status, 401);
  assert.equal((await post('/api/projetos/acesso', { agente: 'zelador', projetos: [] }, {})).status, 403);
  assert.equal((await post('/api/projetos/acesso/projeto', { projeto: 'obra', mudancas: [] }, { 'x-painel-csrf': 'errado' })).status, 403);
  for (const [status, rota, corpo] of [
    [400, '', { agente: 'fantasma', projetos: [] }], [400, '', { agente: 'zelador', projetos: ['fantasma'] }], [400, '', { agente: 'zelador' }], [400, '', {}],
    [409, '', { agente: 'revy', projetos: [] }], [409, '', { agente: 'fabrica', projetos: 'todos' }],
    [400, '', { agente: 'zelador', mudancas: [{ projeto: 'obra', ve: false }, { projeto: 'obra', ve: true }] }],
    [400, '/projeto', { projeto: 'fantasma', mudancas: [{ agente: 'zelador', ve: false }] }], [400, '/projeto', { projeto: 'obra' }],
    [400, '/projeto', { projeto: 'obra', mudancas: [{ agente: 'zelador', ve: false }, { agente: 'fantasma', ve: false }] }],
    [409, '/projeto', { projeto: 'obra', mudancas: [{ agente: 'zelador', ve: false }, { agente: 'fabrica', ve: false }] }],
  ]) {
    const r = await post('/api/projetos/acesso' + rota, corpo);
    assert.equal(r.status, status, JSON.stringify(corpo));
    assert.notEqual(traduzirFrase('en', r.corpo.erro), r.corpo.erro, r.corpo.erro);
  }
  assert.equal(existsSync(join(raiz, ARQUIVO_PROJETOS_AGENTES)), false);
  await writeFile(join(raiz, ARQUIVO_PROJETOS_AGENTES), '{');
  assert.equal((await post('/api/projetos/acesso', { agente: 'zelador', projetos: [] })).status, 409);
  assert.equal(readFileSync(join(raiz, ARQUIVO_PROJETOS_AGENTES), 'utf8'), '{');
});

test('quem deixou de ser dono não vê nem muda quem vê os projetos', async t => {
  const raiz = await pasta(t);
  const { ler, post } = await subir(t, raiz);
  await writeFile(join(raiz, 'config/pessoas.json'), JSON.stringify({ ana: {}, gui: { dono: true } }));
  const negado = await ler();
  assert.equal(negado.agentes, undefined);
  for (const [rota, corpo] of [['', { agente: 'zelador', projetos: [] }], ['/projeto', { projeto: 'obra', mudancas: [{ agente: 'zelador', ve: false }] }]]) assert.equal((await post('/api/projetos/acesso' + rota, corpo)).status, 401);
  assert.equal(existsSync(join(raiz, ARQUIVO_PROJETOS_AGENTES)), false);
});

test('apagar o agente tira a lista dele; se o gateway recusa, a lista fica', async t => {
  const raiz = await pasta(t);
  mudarAcesso(raiz, { agente: 'corredor', projetos: ['obra'] });
  mudarAcesso(raiz, { agente: 'zelador', projetos: ['obra'] });
  const apagar = (regenerar) => aplicarAgente({ raiz, acao: 'apagar', id: 'zelador', regenerar, reiniciar: async () => [], pessoa: 'ana', env: {} });
  await assert.rejects(apagar(async () => { throw new Error('recusou'); }));
  assert.deepEqual(lerAcesso(raiz), { corredor: ['obra'], zelador: ['obra'] });
  const r = await apagar(async () => {});
  assert.ok(r.mexidos.includes(ARQUIVO_PROJETOS_AGENTES));
  assert.deepEqual(lerAcesso(raiz), { corredor: ['obra'] });
});

test('projeto chamado "Acesso" não toma o endereço da rota', async t => {
  const raiz = await pasta(t);
  assert.equal(criarProjeto(raiz, { nome: 'Acesso', descricao: '', icone: '', cor: '#112233', colaboradores: [], instrucoes: '' }).slug, 'acesso-2');
});
