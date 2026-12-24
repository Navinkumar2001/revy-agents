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
    // O que a próxima espera devolve: null (o tempo venceu) ou { ok } (o CLI saiu sozinho).
    fim: null,
    async esperarFim(nome, tempo) { feitos.push(['esperar', nome, tempo]); if (this.fim instanceof Error) throw this.fim; return this.fim; },
    comecar: async (nome) => { feitos.push(['comecar', nome]); return { url: `https://claude.ai/oauth/${nome}` }; },
    codigo: async (nome, codigo) => { feitos.push(['codigo', nome, codigo]); return { ok: codigo === 'certo-123456' }; },
    encerrar: (nome) => feitos.push(['encerrar', nome]),
  };
}
const ccFalso = (logadas = new Set(), envios = [], ocupadas = new Set()) => ({
  emUso: (conta) => ocupadas.has(conta),
  estado: async ({ conta = 'pessoal' } = {}) => ({ estado: logadas.has(conta) || conta === 'pessoal' ? 'logado' : 'expirou', dica: '' }),
  contas: async () => [{ nome: 'pessoal', estado: 'logado', limites: null }],
  enviar: async (a) => { envios.push(a); return { mensagem: 'ok', custo: null, modelo: 'claude-code', uso: null, conta: a.conta }; },
  escrita: () => false, navegador: () => null,
  andamento: () => null, cancelar: () => true, listarNavegadores: async () => [],
});

async function subir(t, { modulos = { contasClaude: true }, logadas, envios, gravadas = [], ocupadas, trocas = [], padrao = 'pessoal' } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'cc-contas-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const casa = join(raiz, 'casa');
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123'); definirSenha(raiz, 'bia', 'senha-da-bia-123');
  usarFila(raiz, filaEmMemoria());
  if (padrao !== 'pessoal') await writeFile(join(raiz, 'config', 'contas-claude.json'), JSON.stringify({ padrao, contas: [{ nome: 'pessoal' }, { nome: padrao }] }));
  const login = loginFalso(), commits = [];
  const s = criarServidor({ raiz, senha: 'x', env: {}, claudeCode: ccFalso(logadas, envios, ocupadas), conversas: { donaDe: async () => 'ana', registrar: async (quem, c) => { gravadas.push(c); return { id: c.id }; }, listar: async () => [], trocarContaClaude: async (de, para) => { trocas.push([de, para]); return 1; } }, push: { avisar: async () => ({}), chavePublica: () => 'k' }, casaClaude: casa, loginClaude: login, sincronizar: ({ apenas }) => { commits.push(apenas); return { status: 'ok' }; }, pausaSync: 0 });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => new Promise((ok) => s.close(ok)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const auth = { cookie: entrada.headers.get('set-cookie').split(';')[0] };
  const perfil = async () => (await fetch(url + '/api/perfil', { headers: auth })).json();
  const { csrf } = await perfil();
  const post = async (rota, corpo, { semCsrf = false } = {}) => { const r = await fetch(url + rota, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', ...(!semCsrf && { 'x-painel-csrf': csrf }) }, body: JSON.stringify(corpo) }); return { status: r.status, corpo: await r.json().catch(() => ({})) }; };
  const rebaixar = () => writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: {}, bia: { dono: true } }));
  const get = async (rota) => (await fetch(url + rota, { headers: auth })).json();
  return { raiz, casa, login, commits, post, get, perfil, rebaixar };
}
const registro = (raiz) => JSON.parse(readFileSync(join(raiz, 'config', 'contas-claude.json'), 'utf8'));

test('módulo desligado: rotas 404 e o perfil não traz as contas', async (t) => {
  const s = await subir(t, { modulos: {} });
  for (const r of ['adicionar', 'codigo', 'esperar', 'renomear', 'remover']) assert.equal((await s.post(`/api/claude-contas/${r}`, { nome: 'trabalho' })).status, 404, r);
  assert.equal((await s.perfil()).contasClaude, undefined);
  assert.equal(s.login.feitos.length, 0);
});

test('quem deixou de ser dono recebe 401 e nada roda', async (t) => {
  const s = await subir(t);
  await s.rebaixar();
  assert.equal((await s.post('/api/claude-contas/adicionar', { nome: 'trabalho' })).status, 401);
  assert.equal((await s.post('/api/claude-contas/remover', { nome: 'trabalho' })).status, 401);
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
  await s.post('/api/claude-contas/adicionar', { nome: 'trabalho' });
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

test('sem conta no corpo (aba aberta antes de ligar), a mensagem vai para a padrão do registro', async (t) => {
  const envios = [];
  const s = await subir(t, { envios, padrao: 'trabalho' });
  const r = await s.post('/api/claude-code/mensagem', { texto: 'oi', conversa: '0b0c036e-0000-4000-8000-000000000002' });
  assert.equal(r.status, 200);
  assert.equal(envios[0].conta, 'trabalho');
  const sumiu = await s.post('/api/claude-code/mensagem', { texto: 'oi', conversa: '0b0c036e-0000-4000-8000-000000000002', conta: 'foi-embora' });
  assert.equal(envios[1].conta, 'trabalho');
  assert.match(sumiu.corpo.escolha.avisoConta, /A conta foi-embora não existe mais; usando trabalho/);
});

test('renomear leva junto a skill, o projeto, o uso e as conversas; remover tira a conta deles', async (t) => {
  const trocas = [];
  const s = await subir(t, { trocas });
  await s.post('/api/claude-contas/adicionar', { nome: 'trabalho' });
  await mkdir(join(s.raiz, 'Skills', 'vagas'), { recursive: true });
  await writeFile(join(s.raiz, 'Skills', 'vagas', 'SKILL.md'), '---\nname: vagas\nconta-claude: trabalho\n---\n\n# Vagas\n');
  await mkdir(join(s.raiz, 'Projects', 'obra'), { recursive: true });
  await writeFile(join(s.raiz, 'Projects', 'obra', 'projeto.json'), JSON.stringify({ nome: 'Obra', contaClaude: 'trabalho' }, null, 2) + '\n');
  await mkdir(join(s.raiz, 'estado', 'claude-code'), { recursive: true });
  await writeFile(join(s.raiz, 'estado', 'claude-code', 'limites.json'), JSON.stringify({ trabalho: { janelas: {}, lidoEm: 1 } }));
  assert.equal((await s.post('/api/claude-contas/renomear', { de: 'trabalho', para: 'firma' })).status, 200);
  assert.match(readFileSync(join(s.raiz, 'Skills', 'vagas', 'SKILL.md'), 'utf8'), /^conta-claude: firma$/m);
  assert.equal(JSON.parse(readFileSync(join(s.raiz, 'Projects', 'obra', 'projeto.json'), 'utf8')).contaClaude, 'firma');
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(s.raiz, 'estado', 'claude-code', 'limites.json'), 'utf8'))), ['firma']);
  assert.deepEqual(trocas, [['trabalho', 'firma']]);
  assert.deepEqual(s.commits.at(-1).sort(), ['Projects/obra/projeto.json', 'Skills/vagas/SKILL.md', 'config/contas-claude.json']);
  assert.equal((await s.post('/api/claude-contas/remover', { nome: 'firma' })).status, 200);
  assert.doesNotMatch(readFileSync(join(s.raiz, 'Skills', 'vagas', 'SKILL.md'), 'utf8'), /conta-claude/);
  assert.equal('contaClaude' in JSON.parse(readFileSync(join(s.raiz, 'Projects', 'obra', 'projeto.json'), 'utf8')), false);
  assert.deepEqual(trocas.at(-1), ['firma', null]);
});

test('renomear que falha no meio da troca de referências commita o que já mudou e diz o que faltou', async (t) => {
  const s = await subir(t);
  await s.post('/api/claude-contas/adicionar', { nome: 'trabalho' });
  await mkdir(join(s.raiz, 'Skills', 'vagas'), { recursive: true });
  await writeFile(join(s.raiz, 'Skills', 'vagas', 'SKILL.md'), '---\nname: vagas\nconta-claude: trabalho\n---\n\n# Vagas\n');
  // Uma SKILL.md que é pasta: a leitura estoura no meio da troca.
  await mkdir(join(s.raiz, 'Skills', 'quebrada', 'SKILL.md'), { recursive: true });
  const r = await s.post('/api/claude-contas/renomear', { de: 'trabalho', para: 'firma' });
  assert.equal(r.status, 500);
  assert.match(r.corpo.erro, /renomeada/);
  assert.match(r.corpo.erro, /trabalho/);
  assert.deepEqual(registro(s.raiz).contas.map((c) => c.nome), ['pessoal', 'firma']);
  const ultimo = s.commits.at(-1);
  assert.ok(ultimo.includes('config/contas-claude.json'));
  // O que a troca já tinha gravado antes de estourar vai no mesmo commit.
  if (/conta-claude: firma/.test(readFileSync(join(s.raiz, 'Skills', 'vagas', 'SKILL.md'), 'utf8'))) assert.ok(ultimo.includes('Skills/vagas/SKILL.md'));
});

test('conta em uso não é renomeada nem removida (409)', async (t) => {
  const s = await subir(t, { ocupadas: new Set(['trabalho']) });
  await s.post('/api/claude-contas/adicionar', { nome: 'trabalho' });
  assert.equal((await s.post('/api/claude-contas/remover', { nome: 'trabalho' })).status, 409);
  assert.equal((await s.post('/api/claude-contas/renomear', { de: 'trabalho', para: 'firma' })).status, 409);
  assert.deepEqual(registro(s.raiz).contas.map((c) => c.nome), ['pessoal', 'trabalho']);
});

test('Entrar de novo numa conta do registro sem pasta cria a pasta e o link do histórico', async (t) => {
  const s = await subir(t, { padrao: 'trabalho' });
  assert.equal(existsSync(join(s.casa, '.claude-contas', 'trabalho')), false);
  assert.equal((await s.post('/api/claude-contas/adicionar', { nome: 'trabalho' })).status, 200);
  assert.ok(lstatSync(join(s.casa, '.claude-contas', 'trabalho', 'projects')).isSymbolicLink());
});

test('a conta padrão do projeto só muda pelo dono; quem deixa de ser não lê nem grava', async (t) => {
  const s = await subir(t, { padrao: 'trabalho' });
  const criado = await s.post('/api/projetos/criar', { nome: 'Obra X', descricao: 'x', icone: 'O', cor: '#aabbcc', colaboradores: ['ana'], contaClaude: 'trabalho' });
  assert.equal(criado.status, 200, JSON.stringify(criado.corpo));
  const slug = criado.corpo.slug;
  const ler = () => JSON.parse(readFileSync(join(s.raiz, 'Projects', slug, 'projeto.json'), 'utf8'));
  assert.equal(ler().contaClaude, 'trabalho');
  await s.rebaixar();
  assert.equal((await s.post('/api/projetos/salvar', { slug, contaClaude: 'pessoal' })).status, 401);
  assert.equal(ler().contaClaude, 'trabalho', 'quem não é dono não troca');
  const lista = await s.get('/api/projetos');
  assert.deepEqual([lista.projetos, lista.contasClaude], [undefined, undefined]);
});

test('esperar: login que terminou sozinho devolve o estado logado sem código; tempo vencido devolve fim falso', async (t) => {
  const s = await subir(t, { logadas: new Set(['trabalho']) });
  await s.post('/api/claude-contas/adicionar', { nome: 'trabalho' });
  const vencido = await s.post('/api/claude-contas/esperar', { nome: 'trabalho' });
  assert.equal(vencido.status, 200);
  assert.deepEqual(vencido.corpo, { fim: false });
  s.login.fim = { ok: true };
  const feito = await s.post('/api/claude-contas/esperar', { nome: 'trabalho' });
  assert.equal(feito.status, 200);
  assert.equal(feito.corpo.fim, true);
  assert.equal(feito.corpo.estado.estado, 'logado');
  // Cada chamada segura o pedido no máximo ~55 s; nenhum código passou.
  const esperas = s.login.feitos.filter((f) => f[0] === 'esperar');
  assert.equal(esperas.length, 2);
  for (const [, nome, tempo] of esperas) { assert.equal(nome, 'trabalho'); assert.ok(tempo > 0 && tempo <= 55_000, String(tempo)); }
  assert.equal(s.login.feitos.some((f) => f[0] === 'codigo'), false);
});

test('esperar: fim com erro devolve o estado de verdade; conta desconhecida é 400; login fechado passa o 409', async (t) => {
  const s = await subir(t, { logadas: new Set() });
  await s.post('/api/claude-contas/adicionar', { nome: 'trabalho' });
  s.login.fim = { ok: false };
  const r = await s.post('/api/claude-contas/esperar', { nome: 'trabalho' });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.fim, true);
  assert.equal(r.corpo.estado.estado, 'expirou');
  assert.equal((await s.post('/api/claude-contas/esperar', { nome: 'outra' })).status, 400);
  s.login.fim = Object.assign(new Error('O login dessa conta não está aberto. Clique em Entrar de novo.'), { status: 409 });
  assert.equal((await s.post('/api/claude-contas/esperar', { nome: 'trabalho' })).status, 409);
});

test('esperar: só o dono e só com o CSRF', async (t) => {
  const s = await subir(t);
  assert.equal((await s.post('/api/claude-contas/esperar', { nome: 'pessoal' }, { semCsrf: true })).status, 403);
  await s.rebaixar();
  assert.equal((await s.post('/api/claude-contas/esperar', { nome: 'pessoal' })).status, 401);
  assert.equal(s.login.feitos.some((f) => f[0] === 'esperar'), false);
});
