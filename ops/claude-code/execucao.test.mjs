import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { argumentos, rodar } from './execucao.mjs';
import { criarFluxo } from './fluxo.mjs';

const FALSO = fileURLToPath(new URL('./teste/claude-falso.mjs', import.meta.url));
const GRAVADO = readFileSync(new URL('./teste/fluxo-gravado.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean);
const SESSAO = '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f';

function pasta(t) { const p = mkdtempSync(join(tmpdir(), 'cc-')); t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })); return p; }
const base = (extra = {}) => ({ bin: process.execPath, binArgs: [FALSO], texto: 'oi', sessao: SESSAO, primeira: true, settings: { permissions: { allow: [], deny: [] } }, ...extra });

test('argumentos: sempre sem terminal e sem cartão; primeira mensagem cria a sessão, as outras retomam', () => {
  const a = argumentos({ sessao: SESSAO, primeira: true, settings: { x: 1 }, esforco: 'high' });
  for (const f of ['-p', '--verbose']) assert.ok(a.includes(f), f);
  assert.deepEqual(a.slice(a.indexOf('--output-format'), a.indexOf('--output-format') + 2), ['--output-format', 'stream-json']);
  assert.deepEqual(a.slice(a.indexOf('--permission-prompts'), a.indexOf('--permission-prompts') + 2), ['--permission-prompts', 'none']);
  assert.deepEqual(a.slice(a.indexOf('--permission-mode'), a.indexOf('--permission-mode') + 2), ['--permission-mode', 'dontAsk']);
  assert.deepEqual(a.slice(a.indexOf('--session-id'), a.indexOf('--session-id') + 2), ['--session-id', SESSAO]);
  assert.deepEqual(JSON.parse(a[a.indexOf('--settings') + 1]), { x: 1 });
  assert.deepEqual(a.slice(a.indexOf('--effort'), a.indexOf('--effort') + 2), ['--effort', 'high']);
  assert.ok(!a.includes('--resume'));
  const b = argumentos({ sessao: SESSAO, primeira: false, settings: {} });
  assert.deepEqual(b.slice(b.indexOf('--resume'), b.indexOf('--resume') + 2), ['--resume', SESSAO]);
  assert.ok(!b.includes('--session-id') && !b.includes('--effort'));
});

test('argumentos: toda sessão é --restricted, sem MCP, com tools nomeadas; repo-travado só lê (sem Bash, Edit nem Write)', () => {
  const normal = argumentos({ sessao: SESSAO, primeira: true, settings: {} });
  assert.ok(normal.includes('--restricted') && normal.includes('--strict-mcp-config'));
  assert.equal(normal[normal.indexOf('--tools') + 1], 'Bash,Read,Edit,Write,Glob,Grep');
  const ub = argumentos({ sessao: SESSAO, primeira: true, settings: {}, leitura: true });
  assert.ok(ub.includes('--restricted') && ub.includes('--strict-mcp-config'));
  assert.equal(ub[ub.indexOf('--tools') + 1], 'Read,Glob,Grep');
  assert.ok(!/Bash|Edit|Write/.test(ub[ub.indexOf('--tools') + 1]));
  for (const a of ub) assert.ok(!/^(Bash|Edit|Write)(,|$)/.test(a), a);
});

test('o filho não herda segredo do .env nem GH_TOKEN; gh aponta para uma pasta vazia; HOME e PATH passam', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  process.env.SEGREDO_TESTE = 'x'; process.env.GITHUB_TOKEN = 'ghp_x'; t.after(() => { delete process.env.SEGREDO_TESTE; delete process.env.GITHUB_TOKEN; });
  await rodar(base({ cwd: dir, env: { FALSO_CLAUDE: JSON.stringify({ registro }) } }));
  const reg = JSON.parse(readFileSync(registro, 'utf8').trim());
  assert.equal(reg.temSegredo, false); assert.equal(reg.temGh, false);
  assert.ok(reg.ghConfig && !reg.ghConfig.includes('.config'));
});

test('livre: o filho recebe o ambiente inteiro e --add-dir da home', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  process.env.GH_TOKEN = 'ghp_x'; process.env.XDG_RUNTIME_DIR = '/run/user/1000'; process.env.ANTHROPIC_API_KEY = 'sk-x';
  t.after(() => { delete process.env.GH_TOKEN; delete process.env.XDG_RUNTIME_DIR; delete process.env.ANTHROPIC_API_KEY; });
  await rodar(base({ cwd: dir, livre: true, env: { FALSO_CLAUDE: JSON.stringify({ registro }) } }));
  const reg = JSON.parse(readFileSync(registro, 'utf8').trim());
  assert.equal(reg.temGh, true, 'GH_TOKEN passa');
  assert.equal(reg.temChaveApi, false, 'chave de API não passa');
  assert.equal(reg.ghConfig, null, 'o gh não é redirecionado para pasta vazia');
  const i = reg.args.indexOf('--add-dir');
  assert.ok(i >= 0 && reg.args[i + 1] === homedir(), '--add-dir da home');
});

test('aoSessao dispara no primeiro evento com session_id, antes do fim', async (t) => {
  const dir = pasta(t); const vistos = [];
  await rodar(base({ cwd: dir, aoSessao: (s) => vistos.push(s) }));
  assert.deepEqual(vistos, [SESSAO]);
});

test('o fluxo gravado vira passos (leu, editou, rodou), pensamento e resposta; argumentos de tool não vazam', () => {
  const f = criarFluxo({ agora: (() => { let n = 1000; return () => (n += 50); })() });
  const eventos = GRAVADO.flatMap((l) => f.linha(l));
  assert.deepEqual(eventos.filter(e => e.tipo === 'pensamento').map(e => e.texto), ['Preciso ler o arquivo antes de mexer.']);
  const passos = eventos.filter(e => e.tipo === 'passo');
  assert.deepEqual(passos.map(e => [e.fase, e.rotulo]), [['inicio', 'Lendo arquivos'], ['fim', 'Lendo arquivos'], ['inicio', 'Editando arquivos'], ['fim', 'Editando arquivos'], ['inicio', 'Rodando um comando'], ['fim', 'Rodando um comando']]);
  assert.deepEqual(passos.filter(e => e.fase === 'fim').map(e => e.ok), [true, true, false]);
  assert.ok(passos.filter(e => e.fase === 'fim').every(e => e.ms === 50));
  assert.ok(!JSON.stringify(eventos).includes('git push') && !JSON.stringify(eventos).includes('SKILL.md'));
  const r = f.resultado();
  assert.match(r.texto, /Editei a skill/);
  assert.equal(r.erro, null);
  assert.equal(r.sessao, SESSAO);
  assert.equal(r.custo, 0.0421);
  assert.deepEqual(f.linha('{torto'), []);
  assert.deepEqual(f.linha(''), []);
});

test('janela do contexto vem do modelUsage do Claude Code; sem ele, 1M', () => {
  const f = criarFluxo();
  f.linha(JSON.stringify({ type: 'result', result: 'ok', usage: { input_tokens: 2, cache_read_input_tokens: 8, cache_creation_input_tokens: 0 }, modelUsage: { 'claude-haiku-5-5': { contextWindow: 1000000 }, 'claude-opus-5-5': { contextWindow: 1000000 } } }));
  assert.deepEqual(f.resultado().uso, { contexto: 10, janela: 1000000, cache: 0.8 });
  const g = criarFluxo();
  g.linha(JSON.stringify({ type: 'result', result: 'ok', usage: { input_tokens: 10 } }));
  assert.equal(g.resultado().uso.janela, 1000000);
  const h = criarFluxo();
  h.linha(JSON.stringify({ type: 'result', result: 'ok', usage: { input_tokens: 10 }, modelUsage: { x: { contextWindow: 200000 } } }));
  assert.equal(h.resultado().uso.janela, 200000);
});

test('result com is_error vira erro com a mensagem', () => {
  const f = criarFluxo();
  f.linha(JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'Invalid API key · Please run /login' }));
  assert.match(f.resultado().erro, /\/login/);
});

test('rodar: o prompt vai pelo stdin, a chave de API não vai no ambiente, os eventos chegam em ordem', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  const eventos = [];
  const r = await rodar(base({ cwd: dir, aoEvento: (e) => eventos.push(e), env: { FALSO_CLAUDE: JSON.stringify({ registro }), ANTHROPIC_API_KEY: 'sk-x', CLAUDE_API_KEY: 'sk-y' }, texto: 'faz isso' }));
  assert.match(r.texto, /Editei a skill/);
  const reg = JSON.parse(readFileSync(registro, 'utf8').trim());
  assert.equal(reg.entrada, 'faz isso');
  assert.equal(reg.temChaveApi, false, 'a assinatura vale; chave de API no ambiente cobraria da API');
  assert.ok(reg.args.includes('--session-id'));
  assert.equal(eventos.filter(e => e.tipo === 'passo').length, 6);
});

test('cancelar no meio mata o filho e rejeita com cancelado', async (t) => {
  const dir = pasta(t), parar = new AbortController();
  const promessa = rodar(base({ cwd: dir, sinal: parar.signal, aoEvento: (e) => { if (e.tipo === 'passo') parar.abort(); }, env: { FALSO_CLAUDE: JSON.stringify({ dormir: 400 }) } }));
  await assert.rejects(promessa, (e) => e.cancelado === true);
});

test('saída com código 1 e sem result: erro com o fim do stderr', async (t) => {
  const dir = pasta(t);
  await assert.rejects(rodar(base({ cwd: dir, env: { FALSO_CLAUDE: JSON.stringify({ linhas: [], codigo: 1, stderr: 'Not logged in' }) } })), /Not logged in/);
});

test('argumentos: leitura usa só Read,Glob,Grep; escrita usa as tools de trabalho', () => {
  const ler = argumentos({ sessao: SESSAO, primeira: true, settings: {}, leitura: true });
  assert.equal(ler[ler.indexOf('--tools') + 1], 'Read,Glob,Grep');
  const escrever = argumentos({ sessao: SESSAO, primeira: true, settings: {}, leitura: false });
  assert.equal(escrever[escrever.indexOf('--tools') + 1], 'Bash,Read,Edit,Write,Glob,Grep');
});

test('argumentos: sem mcpConfig igual a hoje; com mcpConfig põe --mcp-config com o JSON logo depois de --strict-mcp-config', () => {
  const sem = argumentos({ sessao: SESSAO, primeira: true, settings: {} });
  assert.deepEqual(argumentos({ sessao: SESSAO, primeira: true, settings: {}, mcpConfig: null }), sem);
  assert.ok(!sem.includes('--mcp-config'));
  const cfg = { mcpServers: { navegador: { type: 'http', url: 'http://127.0.0.1:8931/mcp' } } };
  const com = argumentos({ sessao: SESSAO, primeira: true, settings: {}, mcpConfig: cfg });
  const i = com.indexOf('--strict-mcp-config');
  assert.equal(com[i + 1], '--mcp-config');
  assert.equal(com[i + 2], JSON.stringify(cfg));
  assert.equal(com.length, sem.length + 2);
});

test('fluxo.resultado expõe textos: cada bloco text do turno, em ordem', () => {
  const f = criarFluxo();
  const a = (text) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
  f.linha(a('primeira\nCommit: Add x')); f.linha(a('segunda'));
  f.linha(JSON.stringify({ type: 'result', result: 'segunda', session_id: 's' }));
  assert.deepEqual(f.resultado().textos, ['primeira\nCommit: Add x', 'segunda']);
  assert.deepEqual(criarFluxo().resultado().textos, []);
});
