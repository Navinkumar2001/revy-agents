// O turno do Claude Code de um agente que não vê todos os projetos: worktree recortada, terminal só na caixa (ou nenhum) e parada
// quando ele perde um projeto. Ciclo e git de verdade; o `claude` é falso. Quem vê todos recebe exatamente o de antes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { criarClaudeCode } from './claude-code.mjs';
import { criarCiclo } from '../../ops/claude-code/ciclo.mjs';
import { criarProjeto } from '../../ops/empresa/projetos.mjs';
import { definirAcesso, definirNoAgente } from '../../ops/empresa/projetos-do-agente.mjs';

const SEGREDO = 'SEGREDO-DA-VITRINE';
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const grava = (base, rel, texto) => { const f = join(base, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, texto); };
function montar(t, { caixa = true, terminal = true, rodar = async () => ({}) } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'cc-restrito-')); t.after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const raiz = join(tmp, 'brain'), reposDir = join(tmp, 'repos'); mkdirSync(raiz); mkdirSync(reposDir);
  git(raiz, 'init', '-q', '-b', 'main'); git(raiz, 'config', 'user.email', 'a@x.invalid'); git(raiz, 'config', 'user.name', 'a'); git(raiz, 'config', 'core.autocrlf', 'false');
  grava(raiz, '.gitignore', 'estado/\n.claude/worktrees/\nprivado/\n');
  grava(raiz, 'config/pessoas.json', JSON.stringify({ ana: { dono: true } }));
  const ficha = (nome) => ({ nome, personagem: 'ideias', faz: '', instrucoes: '', contas: [] });
  grava(raiz, 'config/agentes.json', JSON.stringify({ agentes: { zelador: ficha('Zelador'), corredor: ficha('Corredor') } }));
  grava(raiz, 'config/cliente.json', JSON.stringify({ terminal, repos: { donos: ['ana'] } }));
  grava(raiz, 'config/identidade-git.json', JSON.stringify({ padrao: { nome: 'ana', email: 'ana@exemplo.invalid' }, repos: {} }));
  for (const nome of ['Obra', 'Vitrine']) criarProjeto(raiz, { nome, descricao: '', icone: '', cor: '#112233', colaboradores: [], instrucoes: '' });
  grava(raiz, 'Projects/vitrine/MEMORY.md', SEGREDO);
  git(raiz, 'add', '-A'); git(raiz, 'commit', '-q', '-m', 'base');
  const chamadas = [];
  const cc = criarClaudeCode({ raiz, reposDir, env: {}, estadoPassos: () => raiz, login: async () => ({ estado: 'logado', dica: '' }), sandbox: () => caixa, clonar: async () => {},
    ciclo: criarCiclo({ raiz, reposDir, pausaTrava: 0, tentativasTrava: 1, portao: async () => ({ ok: true }) }),
    rodar: async (o) => { chamadas.push(o); const r = await rodar(o, chamadas.length); return { texto: 'feito', erro: null, sessao: o.sessao, custo: 0, uso: { contexto: 1, janela: 2, cache: 0 }, ...r }; } });
  const enviar = (agente, conversa = randomUUID(), extra = {}) => cc.enviar({ texto: 'mexe na obra', conversa, pessoa: 'ana', agente, ...extra });
  return { tmp, raiz, reposDir, cc, chamadas, enviar };
}
const barra = (p) => p.replaceAll('\\', '/');
// Um clone de outro repo, já com o origin que o servidor confere; o fetch lê dele mesmo, sem rede.
function repo(reposDir, nome, url) {
  const dir = join(reposDir, nome); mkdirSync(dir); git(dir, 'init', '-q', '-b', 'main'); git(dir, 'config', 'user.email', 'a@x.invalid'); git(dir, 'config', 'user.name', 'a');
  grava(dir, 'a.txt', 'a'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'a'); git(dir, 'remote', 'add', 'origin', url);
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'main'); git(dir, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  if (nome === 'app') git(dir, 'config', `url.${barra(dir)}.insteadOf`, url);
  return dir;
}

test('quem vê todos recebe o mesmo turno com ou sem lista de outro agente, e nunca a caixa', async (t) => {
  const { raiz, chamadas, enviar } = montar(t), conversa = [randomUUID(), randomUUID()];
  await enviar('corredor', conversa[0]); await enviar(null, conversa[1]);
  definirAcesso(raiz, 'zelador', []);
  await enviar('corredor', conversa[0]); await enviar(null, conversa[1]);
  const limpo = (o) => JSON.parse(JSON.stringify({ settings: o.settings, livre: o.livre, ferramentas: o.ferramentas ?? null, env: o.env ?? null, extraDirs: o.extraDirs, cwd: o.cwd }));
  assert.deepEqual(limpo(chamadas[2]), limpo(chamadas[0])); assert.deepEqual(limpo(chamadas[3]), limpo(chamadas[1]));
  for (const o of chamadas) { assert.equal(o.settings.sandbox, undefined); assert.ok(o.settings.permissions.allow.includes('Bash')); assert.ok(existsSync(join(o.cwd, 'Projects/vitrine/MEMORY.md'))); }
  assert.deepEqual([chamadas[2].livre, chamadas[3].livre], [false, true]);
});

test('restrito com caixa: Bash só dentro dela, arquivo só nas pastas dele, e nada no pedido entrega o que ele não vê', async (t) => {
  let viva = null;
  const { raiz, reposDir, chamadas, enviar } = montar(t, { rodar: (o) => { viva = { tmp: existsSync(o.env.TMPDIR), projetos: readdirSync(join(o.cwd, 'Projects')) }; } });
  definirAcesso(raiz, 'zelador', ['obra']);
  await enviar('zelador');
  const o = chamadas[0], { permissions: p, sandbox: s } = o.settings, propria = join(raiz, 'privado/ana/agentes/zelador');
  assert.deepEqual(viva, { tmp: true, projetos: ['obra'] });
  assert.equal(existsSync(o.env.TMPDIR), false, 'a temporária sai com o turno');
  assert.equal(o.env.CLAUDE_CODE_TMPDIR, o.env.TMPDIR); assert.equal(o.livre, false);
  assert.ok(p.allow.includes('Bash')); assert.ok(o.ferramentas === undefined || o.ferramentas.includes('Bash'));
  for (const solta of ['Read', 'Glob', 'Grep', 'Edit', 'Write']) assert.ok(!p.allow.includes(solta), solta);
  assert.equal(p.blockReadsOutsideWorkingDirectories, true); assert.equal(p.blockWritesOutsideWorkingDirectories, true);
  assert.deepEqual([s.enabled, s.failIfUnavailable, s.allowUnsandboxedCommands, s.excludedCommands], [true, true, false, []]);
  for (const x of ['~', barra(raiz), barra(reposDir), '/tmp', `${barra(raiz)}/.git`]) assert.ok(s.filesystem.denyRead.includes(x), x);
  assert.deepEqual(s.filesystem.allowWrite, [o.cwd, propria, o.env.TMPDIR].map(barra));
  for (const x of [`${barra(o.cwd)}/.git`, `${barra(raiz)}/.git`]) assert.ok(s.filesystem.denyWrite.includes(x), x);
  const largas = [barra(raiz), barra(dirname(raiz)), barra(reposDir), '~', '/'];
  assert.deepEqual(s.filesystem.allowRead.filter((x) => largas.includes(x)), [], 'nenhuma pasta liberada contém o workspace');
  assert.ok(s.network.deniedDomains.includes('localhost') && s.network.deniedDomains.includes('127.0.0.1'));
  assert.ok(p.deny.some((r) => r.startsWith('Edit(') && r.endsWith('/zelador/AGENTE.md)')));
  assert.doesNotMatch(JSON.stringify([o.settings, o.texto, o.sistema, o.mcpConfig, o.env]), /vitrine/i);
  assert.match(o.texto, /numa caixa/);
});

test('sem caixa na máquina, ou sem terminal na instalação: o restrito não tem Bash', async (t) => {
  for (const opcoes of [{ caixa: false }, { caixa: true, terminal: false }]) {
    const { raiz, chamadas, enviar } = montar(t, opcoes);
    definirAcesso(raiz, 'zelador', ['obra']);
    await enviar('zelador');
    const { settings: s, ferramentas, texto } = chamadas[0];
    assert.doesNotMatch(ferramentas, /Bash/); assert.ok(s.permissions.deny.includes('Bash') && !s.permissions.allow.includes('Bash'));
    assert.equal(s.sandbox, undefined); assert.match(texto, /não há Bash/);
  }
});

test('o que ele grava fora do que vê fica fora do commit, e a resposta diz', async (t) => {
  const { raiz, enviar } = montar(t, { rodar: (o) => { grava(o.cwd, 'Projects/obra/nota.md', 'ok\n'); grava(o.cwd, 'Projects/vitrine/nota.md', 'x\n'); } });
  definirAcesso(raiz, 'zelador', ['obra']);
  const r = await enviar('zelador');
  assert.match(r.mensagem, /Ficou fora do commit o que este agente não pode gravar: Projects\/vitrine\/nota\.md\./);
  assert.ok(existsSync(join(raiz, 'Projects/obra/nota.md'))); assert.equal(existsSync(join(raiz, 'Projects/vitrine/nota.md')), false);
});

test('o que a caixa deixa vazio na worktree não vira commit nem aviso, no brain e em outro repo', async (t) => {
  const { raiz, reposDir, enviar } = montar(t, { rodar: (o) => {
    for (const n of ['HEAD', '.bashrc', '.gitconfig', '.gitmodules', '.mcp.json', '.profile', '.zshrc']) writeFileSync(join(o.cwd, n), '');
    rmSync(join(o.cwd, '.git'), { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); grava(o.cwd, '.git/config', 'nada que preste');
    grava(o.cwd, '.claude/.cc-writes/x', 'meio'); grava(o.cwd, '.claude/loop.md', ''); grava(o.cwd, '.git.claude-sandbox-quarantine-c4e60b7893dc', 'x'); // no Linux, ela também troca o .git que não reconhece
    grava(o.cwd, existsSync(join(o.cwd, 'Projects')) ? 'Projects/obra/nota.md' : 'nota.md', 'ok\n');
  } });
  const dir = repo(reposDir, 'app', 'https://github.com/ana/app.git');
  definirAcesso(raiz, 'zelador', ['obra']);
  const r = await enviar('zelador');
  assert.doesNotMatch(r.mensagem, /Ficou fora do commit/); assert.ok(existsSync(join(raiz, 'Projects/obra/nota.md')), r.mensagem);
  const outro = await enviar('zelador', randomUUID(), { texto: 'no repo app, escreve a nota' });
  assert.equal(git(dir, 'show', '--name-only', '--format=', outro.branch), 'nota.md');
});

test('perdeu um projeto com o turno no ar: o turno para na hora, o dos outros segue', async (t) => {
  let rodando = 0;
  const { raiz, cc, enviar } = montar(t, { rodar: (o) => new Promise((ok, falha) => { rodando++; grava(o.cwd, 'Projects/vitrine/nota.md', 'x\n'); const fim = setTimeout(ok, 1500); o.sinal.addEventListener('abort', () => { clearTimeout(fim); falha(Object.assign(new Error('cancelado'), { cancelado: true })); }); }) });
  definirAcesso(raiz, 'zelador', ['obra', 'vitrine']);
  const dele = enviar('zelador'), outro = enviar('corredor');
  for (let i = 0; rodando < 2 && i < 1000; i++) await new Promise((r) => setTimeout(r, 10));
  definirNoAgente(raiz, 'zelador', [{ projeto: 'vitrine', ve: false }]);
  cc.pararQuemPerdeu(['zelador']);
  const r = await dele;
  assert.equal(r.parado, true); assert.match(r.mensagem, /^_Os projetos deste agente mudaram, então parei aqui\._$/);
  assert.equal((await outro).parado, undefined);
  assert.equal(git(raiz, 'log', '--all', '--format=%an', '--', 'Projects/vitrine/nota.md').split('\n').length, 1, 'só o commit de quem vê todos');
});

test('clone do brain: o restrito não abre; outro repo ele abre com a caixa, e o git do clone só para ler', async (t) => {
  const { raiz, reposDir, chamadas, enviar } = montar(t);
  git(raiz, 'remote', 'add', 'origin', 'git@github.com:ana/meu-brain.git');
  repo(reposDir, 'copia', 'https://github.com/ana/meu-brain.git'); repo(reposDir, 'app', 'https://github.com/ana/app.git');
  definirAcesso(raiz, 'zelador', ['obra']);
  await assert.rejects(enviar('zelador', randomUUID(), { texto: 'no repo copia, arruma o readme' }), (e) => e.status === 403 && /não abre o repositório do brain/.test(e.message));
  assert.equal(chamadas.length, 0);
  await enviar('zelador', randomUUID(), { texto: 'no repo app, arruma o readme' });
  const s = chamadas[0].settings.sandbox.filesystem, clone = barra(join(reposDir, 'app', '.git'));
  assert.match(barra(chamadas[0].cwd), /\.worktrees\/app\//);
  assert.ok(s.allowRead.includes(clone) && s.denyWrite.includes(clone) && !s.allowRead.includes(barra(reposDir)));
});

test('clone do brain com o remoto escrito de outro jeito, renomeado, ou de um fork: o restrito também não abre', async (t) => {
  const { raiz, reposDir, chamadas, enviar } = montar(t);
  git(raiz, 'remote', 'add', 'origin', 'git@github-cerebro:ana/meu-brain.git'); // apelido do ssh, uma chave por repo
  const clonar = (nome, url) => { git(raiz, 'clone', '-q', '--no-local', raiz, join(reposDir, nome)); git(join(reposDir, nome), 'remote', 'set-url', 'origin', url); };
  clonar('copia', 'https://github.com/ana/meu-brain.git');
  clonar('antigo', 'https://github.com/bia/outro-nome.git');
  // Sem a história (clone raso), vale o dono e o nome.
  mkdirSync(join(reposDir, 'raso')); git(join(reposDir, 'raso'), 'init', '-q', '-b', 'main'); git(join(reposDir, 'raso'), 'remote', 'add', 'origin', 'https://github.com/Ana/Meu-Brain');
  definirAcesso(raiz, 'zelador', ['obra']);
  for (const nome of ['copia', 'antigo', 'raso']) await assert.rejects(enviar('zelador', randomUUID(), { texto: `no repo ${nome}, arruma o readme` }), (e) => e.status === 403 && /não abre o repositório do brain/.test(e.message), nome);
  assert.equal(chamadas.length, 0);
});
