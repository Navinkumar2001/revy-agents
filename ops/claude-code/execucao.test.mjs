import { NOTA_DA_RESPOSTA } from '../agente/fala-de-agente.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { argumentos, motivoDaSaida, argumentosRestritos, comandoDoClaude, contextoDoTranscript, matarArvoreDoClaude, pararArvoreDoClaude, reiniciarSondaSystemd, rodar, TOOLS_ROTINA, toolsDoChat } from './execucao.mjs';
import { criarFluxo, fraseDoLimite, rotuloDoClaude, usoDoTranscript } from './fluxo.mjs';
import { ambienteRestrito } from './ambiente.mjs';
import { configuracaoRestrita } from './permissoes.mjs';
import { MAX_TEXTO } from '../agente/passos.mjs';
import { modeloDoClaudeCode } from '../agente/modelo.mjs';

const FALSO = fileURLToPath(new URL('./teste/claude-falso.mjs', import.meta.url));
const GRAVADO = readFileSync(new URL('./teste/fluxo-gravado.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean);
const SESSAO = '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f';

function pasta(t) { const p = mkdtempSync(join(tmpdir(), 'cc-')); t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })); return p; }
const base = (extra = {}) => ({ bin: process.execPath, binArgs: [FALSO], texto: 'oi', sessao: SESSAO, primeira: true, settings: { permissions: { allow: [], deny: [] } }, temSystemdRun: false, ...extra });

test('argumentos: toda sessão compacta aos 400 mil, conversa, só leitura ou etapa; quem passa o seu valor, ganha', () => {
  const janela = (o) => { const a = argumentos({ sessao: SESSAO, primeira: true, ...o }); return JSON.parse(a[a.indexOf('--settings') + 1]).autoCompactWindow; };
  for (const o of [{}, { leitura: true }, { esteira: true }, { settings: { permissions: { allow: [] } } }]) assert.equal(janela(o), 400_000);
  assert.equal(janela({ settings: { autoCompactWindow: 200_000 } }), 200_000);
});

test('argumentos: sempre sem terminal e sem cartão; primeira mensagem cria a sessão, as outras retomam', () => {
  const a = argumentos({ sessao: SESSAO, primeira: true, settings: { x: 1 }, esforco: 'high' });
  for (const f of ['-p', '--verbose']) assert.ok(a.includes(f), f);
  assert.deepEqual(a.slice(a.indexOf('--output-format'), a.indexOf('--output-format') + 2), ['--output-format', 'stream-json']);
  assert.deepEqual(a.slice(a.indexOf('--permission-prompts'), a.indexOf('--permission-prompts') + 2), ['--permission-prompts', 'none']);
  assert.deepEqual(a.slice(a.indexOf('--permission-mode'), a.indexOf('--permission-mode') + 2), ['--permission-mode', 'dontAsk']);
  assert.deepEqual(a.slice(a.indexOf('--session-id'), a.indexOf('--session-id') + 2), ['--session-id', SESSAO]);
  assert.deepEqual(JSON.parse(a[a.indexOf('--settings') + 1]), { autoCompactWindow: 400_000, x: 1 });
  assert.deepEqual(a.slice(a.indexOf('--effort'), a.indexOf('--effort') + 2), ['--effort', 'high']);
  assert.ok(!a.includes('--resume'));
  const b = argumentos({ sessao: SESSAO, primeira: false, settings: {} });
  assert.deepEqual(b.slice(b.indexOf('--resume'), b.indexOf('--resume') + 2), ['--resume', SESSAO]);
  assert.ok(!b.includes('--session-id') && !b.includes('--effort'));
});

test('argumentos: toda sessão é --restricted, sem MCP, com tools nomeadas; caixa-de-ferramentas só lê (sem Bash, Edit nem Write)', () => {
  const normal = argumentos({ sessao: SESSAO, primeira: true, settings: {} });
  assert.ok(normal.includes('--restricted') && normal.includes('--strict-mcp-config'));
  assert.equal(normal[normal.indexOf('--tools') + 1], 'Bash,Read,Edit,Write,Glob,Grep,Skill,ToolSearch');
  const ub = argumentos({ sessao: SESSAO, primeira: true, settings: {}, leitura: true });
  assert.ok(ub.includes('--restricted') && ub.includes('--strict-mcp-config'));
  assert.equal(ub[ub.indexOf('--tools') + 1], 'Read,Glob,Grep,Skill,ToolSearch');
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
  // A checagem da esteira roda dentro de um filho do painel, que já traz GH_CONFIG_DIR da pasta vazia: o livre repassaria.
  const ghAntes = process.env.GH_CONFIG_DIR; delete process.env.GH_CONFIG_DIR;
  t.after(() => { delete process.env.GH_TOKEN; delete process.env.XDG_RUNTIME_DIR; delete process.env.ANTHROPIC_API_KEY; if (ghAntes !== undefined) process.env.GH_CONFIG_DIR = ghAntes; });
  await rodar(base({ cwd: dir, livre: true, env: { FALSO_CLAUDE: JSON.stringify({ registro }) } }));
  const reg = JSON.parse(readFileSync(registro, 'utf8').trim());
  assert.equal(reg.temGh, true, 'GH_TOKEN passa');
  assert.equal(reg.temChaveApi, false, 'chave de API não passa');
  assert.equal(reg.ghConfig, null, 'o gh não é redirecionado para pasta vazia');
  const i = reg.args.indexOf('--add-dir');
  assert.ok(i >= 0 && reg.args[i + 1] === homedir(), '--add-dir da home');
});

test('etapa da esteira: o banco e o workspace do painel não chegam ao filho, o banco de teste chega; a conversa livre segue com tudo', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl'), doPainel = ['BRAIN_DB_URL', 'BRAIN_WORKSPACE', 'BRAIN_RAIZ'];
  const antes = { ...process.env };
  for (const k of [...doPainel, 'BRAIN_DB_URL_TESTE']) { process.env[k] = 'x'; t.after(() => { if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k]; }); }
  const vistas = async (extra, env) => {
    rmSync(registro, { force: true });
    await rodar(base({ cwd: dir, livre: true, ...extra, env: falso({ registro, ambiente: true, ...env }) }));
    const e = lerRegistro(registro).ambiente;
    return [...doPainel, 'BRAIN_DB_URL_TESTE'].filter((k) => k in e);
  };
  assert.deepEqual(await vistas({ esteira: true }, { roteiro: [{ esperarStdin: 'user' }, { escrever: RES() }] }), ['BRAIN_DB_URL_TESTE']);
  assert.deepEqual(await vistas({}, {}), [...doPainel, 'BRAIN_DB_URL_TESTE']);
});

test('aoSessao dispara no primeiro evento com session_id, antes do fim', async (t) => {
  const dir = pasta(t); const vistos = [];
  await rodar(base({ cwd: dir, aoSessao: (s) => vistos.push(s) }));
  assert.deepEqual(vistos, [SESSAO]);
});

test('o fluxo gravado vira passos com detalhe, saída e texto entre passos', () => {
  const f = criarFluxo({ cwd: '/work', agora: (() => { let n = 1000; return () => (n += 50); })() });
  const eventos = GRAVADO.flatMap((l) => f.linha(l));
  assert.deepEqual(eventos.filter(e => e.tipo === 'pensamento').map(e => e.texto), ['Preciso ler o arquivo antes de mexer.']);
  const passos = eventos.filter(e => e.tipo === 'passo');
  assert.deepEqual(passos.map(e => [e.fase, e.rotulo]), [['inicio', 'Lendo arquivos'], ['fim', 'Lendo arquivos'], ['inicio', 'Editando arquivos'], ['fim', 'Editando arquivos'], ['inicio', 'Rodando um comando'], ['fim', 'Rodando um comando']]);
  assert.deepEqual(passos.filter(e => e.fase === 'inicio').map(e => e.detalhe), ['Skills/x/SKILL.md', 'Skills/x/SKILL.md', 'git push']);
  assert.deepEqual(passos.filter(e => e.fase === 'fim').map(e => e.saida), ['conteudo', 'ok', 'Permission denied']);
  assert.deepEqual(passos.filter(e => e.fase === 'fim').map(e => e.ok), [true, true, false]);
  assert.ok(passos.filter(e => e.fase === 'fim').every(e => e.ms === 50));
  // texto pendente sai antes do passo seguinte; o último do turno (a resposta) não sai
  const ordem = eventos.filter(e => e.tipo === 'texto' || (e.tipo === 'passo' && e.fase === 'inicio')).map(e => e.tipo === 'texto' ? 'texto:' + e.texto : 'passo:' + e.tool);
  assert.deepEqual(ordem, ['texto:Vou ler o arquivo.', 'passo:Read', 'texto:Agora a edição.', 'passo:Edit', 'passo:Bash']);
  const r = f.resultado();
  assert.match(r.texto, /Editei a skill/);
  assert.equal(r.erro, null);
  assert.equal(r.sessao, SESSAO);
  assert.equal(r.custo, 0.0421);
  assert.deepEqual(f.linha('{torto'), []);
  assert.deepEqual(f.linha(''), []);
});

test('detalhe por tool: web, busca, delegação, mcp e caminho fora do cwd; saída em blocos de texto', () => {
  const f = criarFluxo({ cwd: 'C:\\proj' });
  const uso = (id, name, input) => f.linha(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } }))[0];
  assert.equal(uso('a', 'WebFetch', { url: 'https://x.com/a' }).rotulo, 'Lendo uma página');
  assert.equal(uso('b', 'WebSearch', { query: 'node 24' }).rotulo, 'Pesquisando na web');
  assert.equal(uso('c', 'Grep', { pattern: 'foo', path: 'src' }).detalhe, 'foo (src)');
  assert.equal(uso('d', 'Grep', { pattern: 'foo' }).rotulo, 'Procurando nos arquivos');
  assert.equal(uso('ts', 'ToolSearch', { query: 'email' }).rotulo, 'Procurando a ferramenta');
  assert.equal(uso('e', 'Task', { description: 'achar bug' }).detalhe, 'achar bug');
  assert.equal(uso('g', 'Read', { file_path: 'C:\\proj\\src\\a.mjs' }).detalhe, 'src/a.mjs');
  assert.equal(uso('h', 'Read', { file_path: '/fora/b.txt' }).detalhe, '/fora/b.txt');
  assert.equal(uso('i', 'mcp__brain__ler', { caminho: 'USER.md' }).detalhe, 'USER.md');
  assert.equal(uso('j', 'Bash', {}).rotulo, 'Rodando um comando');
  assert.equal(uso('k', 'mcp__playwright__browser_click', {}).rotulo, 'Usando o navegador');
  assert.equal(uso('l', 'mcp__brain__ler', {}).rotulo, 'Lendo as anotações');
  assert.equal(uso('m', 'mcp__github__list_pull_requests', {}).rotulo, 'Olhando o GitHub');
  assert.equal(uso('n', 'TodoWrite', {}).rotulo, 'Organizando as tarefas');
  assert.equal(uso('o', 'Xyz', {}).rotulo, 'Trabalhando');
  assert.equal(uso('o2', 'Xyz', {}).detalhe, 'Xyz');
  assert.equal(uso('o3', 'mcp__pluggy__extrato', { conta: 'itau' }).detalhe, 'mcp__pluggy__extrato · itau');
  assert.equal(uso('o4', 'Bash', { command: 'ls' }).detalhe, 'ls');
  // Modo busca da Composio: o passo mostra a tool de verdade e o argumento dela; a busca é "Procurando a ferramenta".
  assert.equal(uso('cb', 'mcp__composio__buscar_ferramenta', { consulta: 'send email' }).rotulo, 'Procurando a ferramenta');
  const usado = uso('cu', 'mcp__composio__usar_ferramenta', { ferramenta: 'GMAIL_SEND_EMAIL', argumentos: { to: 'a@b.c' } });
  assert.deepEqual([usado.rotulo, usado.tool, usado.detalhe], ['Mandando o e-mail', 'mcp__composio__GMAIL_SEND_EMAIL', 'a@b.c']);
  assert.equal(uso('cu2', 'mcp__composio__usar_ferramenta', { ferramenta: 'x y', argumentos: {} }).tool, 'mcp__composio__usar_ferramenta');
  const fim = f.linha(JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: [{ type: 'text', text: 'um' }, { type: 'image' }, { type: 'text', text: 'dois' }] }] } }))[0];
  assert.equal(fim.saida, 'um\ndois');
});

test('vários blocos de texto antes da tool saem todos, em ordem; em branco não apaga; sem tool nada sai', () => {
  const turno = (blocos) => { const f = criarFluxo(); return f.linha(JSON.stringify({ type: 'assistant', message: { content: blocos } })); };
  const t = (x) => ({ type: 'text', text: x }), tool = { type: 'tool_use', id: 'x', name: 'Bash', input: { command: 'ls' } };
  const forma = (ev) => ev.map((e) => (e.tipo === 'texto' ? 'texto:' + e.texto : 'passo'));
  assert.deepEqual(forma(turno([t('A'), t('B'), tool])), ['texto:A', 'texto:B', 'passo']);
  assert.deepEqual(forma(turno([t('A'), t('  '), tool])), ['texto:A', 'passo']);
  assert.deepEqual(forma(turno([t('A'), t('B')])), []);
});

test('fluxo: a fala do subagente não aparece nem conta como texto do agente; os comandos dele, sim', () => {
  const f = criarFluxo(), linha = (blocos, extra = {}) => f.linha(JSON.stringify({ type: 'assistant', message: { content: blocos }, ...extra }));
  const tool = (id) => ({ type: 'tool_use', id, name: 'Bash', input: { command: 'ls' } });
  const eventos = [...linha([{ type: 'thinking', thinking: 'x' }, { type: 'text', text: 'Relatório do ajudante' }, tool('a')], { parent_tool_use_id: 'toolu_1' }), ...linha([{ type: 'text', text: 'Achei' }, tool('b')])];
  assert.deepEqual(eventos.map((e) => e.texto ?? e.id), ['a', 'Achei', 'b']);
  assert.deepEqual(f.resultado().textos, ['Achei']);
});

// Linha `stream_event` de texto do `--include-partial-messages` (2.1.332).
const delta = (text, extra = {}) => JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }, session_id: SESSAO, parent_tool_use_id: null, ...extra });

test('parciais: os pedaços de texto saem como o acumulado inteiro, no máximo a cada 150 ms', () => {
  let t = 1000;
  const f = criarFluxo({ parciais: true, agora: () => t });
  assert.deepEqual(f.linha(delta('Olá')), [{ tipo: 'parcial', texto: 'Olá' }]);
  t += 100;
  assert.deepEqual(f.linha(delta(', tudo')), []);
  t += 50;
  assert.deepEqual(f.linha(delta(' bem?')), [{ tipo: 'parcial', texto: 'Olá, tudo bem?' }]);
});

test('parciais: o bloco de texto completo fecha o parcial e zera; a resposta final é a de sempre', () => {
  let t = 0;
  const f = criarFluxo({ parciais: true, agora: () => t });
  f.linha(delta('Olá'));
  f.linha(delta(', tudo'));
  // O bloco inteiro manda um último parcial com o texto completo (o fim pode ter ficado no intervalo).
  assert.deepEqual(f.linha(JSON.stringify({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'Olá, tudo bem?' }] } })), [{ tipo: 'parcial', texto: 'Olá, tudo bem?' }]);
  t += 1000;
  assert.deepEqual(f.linha(delta('Depois')), [{ tipo: 'parcial', texto: 'Depois' }]);
  f.linha(JSON.stringify({ type: 'result', result: 'Olá, tudo bem?', session_id: SESSAO }));
  assert.equal(f.resultado().texto, 'Olá, tudo bem?');
});

test('parciais: subagente, delta que não é texto e fluxo desligado não geram parcial', () => {
  const ligado = criarFluxo({ parciais: true });
  assert.deepEqual(ligado.linha(delta('do ajudante', { parent_tool_use_id: 'toolu_1' })), []);
  assert.deepEqual(ligado.linha(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '{"a"' } } })), []);
  assert.deepEqual(ligado.linha(JSON.stringify({ type: 'assistant', parent_tool_use_id: 'toolu_1', message: { content: [{ type: 'text', text: 'Relatório' }] } })), []);
  assert.deepEqual(criarFluxo().linha(delta('Olá')), []);
});

test('parciais: sem stream_event a saída é a mesma do fluxo desligado', () => {
  const eventos = (opcoes) => { let t = 0; const f = criarFluxo({ ...opcoes, agora: () => (t += 10) }); return GRAVADO.flatMap((l) => f.linha(l)); };
  assert.deepEqual(eventos({ parciais: true }), eventos({}));
});

test('parciais: resposta de 20 mil caracteres nunca passa de MAX_TEXTO no parcial', () => {
  let t = 0;
  const f = criarFluxo({ parciais: true, agora: () => (t += 200) });
  const parciais = Array.from({ length: 200 }, () => f.linha(delta('x'.repeat(100)))).flat();
  assert.ok(parciais.length > 1);
  assert.ok(parciais.every((e) => e.tipo === 'parcial' && e.texto.length <= MAX_TEXTO));
  assert.equal(parciais.at(-1).texto.length, MAX_TEXTO);
});

test('argumentos: --include-partial-messages só com parciais', () => {
  assert.ok(!argumentos({ sessao: SESSAO, primeira: true, settings: {} }).includes('--include-partial-messages'));
  assert.ok(argumentos({ sessao: SESSAO, primeira: true, settings: {}, parciais: true }).includes('--include-partial-messages'));
});

test('rodar com parciais: os pedaços do claude chegam como parcial antes do texto final', async (t) => {
  const eventos = [];
  const r = await rodar(base({ cwd: pasta(t), parciais: true, aoEvento: (e) => eventos.push(e), env: { FALSO_CLAUDE: JSON.stringify({ linhas: [delta('Oi'), JSON.stringify({ type: 'assistant', message: { id: 'm', content: [{ type: 'text', text: 'Oi!' }] } }), JSON.stringify({ type: 'result', result: 'Oi!', session_id: SESSAO })] }) } }));
  assert.deepEqual(eventos.filter((e) => e.tipo === 'parcial').map((e) => e.texto), ['Oi', 'Oi!']);
  assert.equal(r.texto, 'Oi!');
});

test('fluxo: o passo do ajudante leva o modelo na frente da tarefa; com provedor, o do provedor', () => {
  const passo = (input, opcoes) => criarFluxo(opcoes).linha(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't', name: 'Agent', input }] } }))[0];
  assert.equal(passo({ description: 'Ler a pasta A', prompt: 'x', model: 'haiku' }).rotulo, 'Delegando uma parte');
  assert.equal(passo({ description: 'Ler a pasta A', prompt: 'x', model: 'haiku' }).detalhe, 'Haiku: Ler a pasta A');
  assert.equal(passo({ description: 'Ler a pasta A', prompt: 'x' }).detalhe, 'Ler a pasta A');
  // Com provedor, o ajudante roda no modelo dele, peça o agente o que pedir (CLAUDE_CODE_SUBAGENT_MODEL_FORCE).
  assert.equal(passo({ description: 'Ler a pasta A', prompt: 'x', model: 'sonnet' }, { modeloDoAjudante: 'muse-ember-1.1' }).detalhe, 'Ember: Ler a pasta A');
  assert.equal(passo({ description: 'Ler a pasta A', prompt: 'x' }, { modeloDoAjudante: 'deepseek-v4.1-flash' }).detalhe, 'DeepSeek: Ler a pasta A');
});

test('janela do contexto: a do modelUsage do Claude Code até o ponto de compactação (400 mil); sem ela, 1M vira 400 mil', () => {
  const f = criarFluxo();
  f.linha(JSON.stringify({ type: 'result', result: 'ok', usage: { input_tokens: 2, cache_read_input_tokens: 8, cache_creation_input_tokens: 0 }, modelUsage: { 'claude-haiku-5-5': { contextWindow: 1000000 }, 'claude-opus-5-5': { contextWindow: 1000000 } } }));
  assert.deepEqual(f.resultado().uso, { contexto: 10, janela: 400000, cache: 0.8 });
  const g = criarFluxo();
  g.linha(JSON.stringify({ type: 'result', result: 'ok', usage: { input_tokens: 10 } }));
  assert.equal(g.resultado().uso.janela, 400000);
  const h = criarFluxo();
  h.linha(JSON.stringify({ type: 'result', result: 'ok', usage: { input_tokens: 10 }, modelUsage: { x: { contextWindow: 200000 } } }));
  assert.equal(h.resultado().uso.janela, 200000);
});

test('gasto: soma os tokens de todos os modelos do modelUsage do result; sem modelUsage ou sem result, null', () => {
  const f = criarFluxo();
  f.linha(JSON.stringify({ type: 'result', result: 'ok', usage: { input_tokens: 2 }, modelUsage: {
    'claude-opus-5-5': { inputTokens: 10, outputTokens: 200, cacheReadInputTokens: 3000, cacheCreationInputTokens: 400, contextWindow: 1000000 },
    'claude-haiku-5-5': { inputTokens: 5, outputTokens: 20, cacheReadInputTokens: 100, cacheCreationInputTokens: 0, contextWindow: 200000 },
  } }));
  assert.deepEqual(f.resultado().gasto, { entrada: 15, cacheLido: 3100, cacheEscrito: 400, saida: 220 });
  const erro = criarFluxo();
  erro.linha(JSON.stringify({ type: 'result', is_error: true, result: 'falhou', modelUsage: { x: { inputTokens: 1, outputTokens: 2 } } }));
  assert.deepEqual(erro.resultado().gasto, { entrada: 1, cacheLido: 0, cacheEscrito: 0, saida: 2 });
  for (const modelUsage of [undefined, {}, { x: { contextWindow: 200000 } }, { x: null }]) {
    const g = criarFluxo();
    g.linha(JSON.stringify({ type: 'result', result: 'ok', usage: { input_tokens: 10 }, modelUsage }));
    assert.equal(g.resultado().gasto, null, JSON.stringify(modelUsage));
  }
  assert.equal(criarFluxo().resultado().gasto, null);
});

test('cancelado depois de um result: o erro leva o gasto do que já rodou', async (t) => {
  const dir = pasta(t), parar = new AbortController();
  const linhas = [
    JSON.stringify({ type: 'result', result: 'ok', modelUsage: { x: { inputTokens: 3, outputTokens: 4, cacheReadInputTokens: 5, cacheCreationInputTokens: 6 } } }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'ls' } }] } }),
  ];
  const promessa = rodar(base({ cwd: dir, sinal: parar.signal, aoEvento: (e) => { if (e.tipo === 'passo') parar.abort(); }, env: { FALSO_CLAUDE: JSON.stringify({ linhas, dormir: 300 }) } }));
  await assert.rejects(promessa, (e) => e.cancelado === true && JSON.stringify(e.gasto) === JSON.stringify({ entrada: 3, cacheLido: 5, cacheEscrito: 6, saida: 4 }));
});

test('contexto é o da última chamada da conversa, não a soma do turno nem a do subagente', () => {
  const f = criarFluxo();
  const chamada = (usage, extra = {}) => JSON.stringify({ type: 'assistant', ...extra, message: { content: [], usage } });
  f.linha(chamada({ input_tokens: 5, cache_read_input_tokens: 90000, cache_creation_input_tokens: 5 }));
  f.linha(chamada({ input_tokens: 2, cache_read_input_tokens: 140000, cache_creation_input_tokens: 3998 }));
  f.linha(chamada({ input_tokens: 1, cache_read_input_tokens: 500 }, { parent_tool_use_id: 'toolu_1' }));
  f.linha(JSON.stringify({ type: 'result', result: 'ok', usage: { input_tokens: 7, cache_read_input_tokens: 2800000, cache_creation_input_tokens: 4003 } }));
  assert.equal(f.resultado().uso.contexto, 144000);
});

// Claude Code com DeepSeek (OpenCode Go), como gravado na VPS em 13 e 16 dez: os eventos `assistant` do fluxo vêm com o usage
// zerado (um evento por bloco, mesmo id), o subagente tem parent_tool_use_id, o `result` soma as chamadas da conversa
// principal. O número certo de cada chamada só está no transcript.
const ZERO = { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 };
const evDeepseek = (id, tipo, extra = {}, usage = ZERO) => JSON.stringify({ type: 'assistant', ...extra, message: { id, model: 'deepseek-v4.1-flash', role: 'assistant', content: [tipo === 'tool_use' ? { type: 'tool_use', id: `call_${id}`, name: 'Read', input: { file_path: 'a' } } : tipo === 'text' ? { type: 'text', text: 'pronto' } : { type: 'thinking', thinking: 'pensando' }], usage }, session_id: SESSAO });
const FLUXO_DEEPSEEK = [
  JSON.stringify({ type: 'system', subtype: 'init', session_id: SESSAO, model: 'deepseek-v4.1-flash' }),
  evDeepseek('msg_1', 'thinking'), evDeepseek('msg_1', 'tool_use'),
  evDeepseek('msg_sub', 'tool_use', { parent_tool_use_id: 'call_msg_1' }),
  evDeepseek('msg_2', 'thinking'), evDeepseek('msg_2', 'tool_use'),
  evDeepseek('msg_3', 'thinking'), evDeepseek('msg_3', 'text'),
  JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'pronto', session_id: SESSAO,
    usage: { input_tokens: 4769, cache_read_input_tokens: 289152, cache_creation_input_tokens: 0, output_tokens: 3881 },
    modelUsage: { 'deepseek-v4.1-flash': { inputTokens: 9000, cacheReadInputTokens: 300000, cacheCreationInputTokens: 0, outputTokens: 4000, contextWindow: 400000 } } }),
];
// O transcript da mesma sessão: cada bloco com o usage final da chamada; a chamada do subagente (isSidechain) é maior.
const tr = (id, usage, extra = {}) => JSON.stringify({ type: 'assistant', isSidechain: false, ...extra, message: { id, model: 'deepseek-v4.1-flash', role: 'assistant', content: [{ type: 'thinking', thinking: 'x' }], usage: { output_tokens: 10, ...usage } }, sessionId: SESSAO });
const TRANSCRIPT_DEEPSEEK = [
  '"cortada no meio pela leitura do fim"}',
  JSON.stringify({ type: 'user', message: { role: 'user', content: '[Instrução do painel, não é do dono]\n...' } }),
  tr('msg_1', { input_tokens: 963, cache_read_input_tokens: 70016, cache_creation_input_tokens: 0 }),
  tr('msg_1', { input_tokens: 963, cache_read_input_tokens: 70016, cache_creation_input_tokens: 0 }),
  tr('msg_2', { input_tokens: 374, cache_read_input_tokens: 73984, cache_creation_input_tokens: 0 }),
  tr('msg_3', { input_tokens: 292, cache_read_input_tokens: 74240, cache_creation_input_tokens: 0 }),
  tr('msg_sub', { input_tokens: 5000, cache_read_input_tokens: 150000, cache_creation_input_tokens: 0 }, { isSidechain: true }),
  tr('msg_sint', { input_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, { message: undefined }),
  JSON.stringify({ type: 'last-prompt' }),
].join('\n') + '\n';

test('DeepSeek no fluxo: usage zerado nas chamadas não vira contexto, nem a soma do result; fica para o transcript', () => {
  const f = criarFluxo();
  for (const l of FLUXO_DEEPSEEK) f.linha(l);
  assert.deepEqual(f.resultado().uso, { contexto: null, janela: 400000, cache: null });
  // Uma chamada só: aí o usage do result é o dela.
  const g = criarFluxo();
  for (const l of [evDeepseek('msg_1', 'thinking'), evDeepseek('msg_1', 'text'), JSON.stringify({ type: 'result', result: 'ok', usage: { input_tokens: 963, cache_read_input_tokens: 70016, cache_creation_input_tokens: 0 } })]) g.linha(l);
  assert.equal(g.resultado().uso.contexto, 70979);
});

test('fluxo com usage nas chamadas: vale a última da conversa principal com número; zerada e subagente não contam', () => {
  const f = criarFluxo();
  f.linha(evDeepseek('msg_1', 'thinking', {}, { input_tokens: 963, cache_read_input_tokens: 70016, cache_creation_input_tokens: 0 }));
  f.linha(evDeepseek('msg_sub', 'tool_use', { parent_tool_use_id: 'call_msg_1' }, { input_tokens: 9000, cache_read_input_tokens: 150000 }));
  f.linha(evDeepseek('msg_2', 'thinking', {}, { input_tokens: 292, cache_read_input_tokens: 74240, cache_creation_input_tokens: 0 }));
  f.linha(evDeepseek('msg_2', 'text'));
  f.linha(FLUXO_DEEPSEEK.at(-1));
  assert.deepEqual(f.resultado().uso, { contexto: 74532, janela: 400000, cache: 74240 / 74532 });
});

test('usoDoTranscript: a última chamada da conversa principal com número; subagente, sintética e linha cortada ficam de fora', () => {
  assert.deepEqual(usoDoTranscript(TRANSCRIPT_DEEPSEEK), { output_tokens: 10, input_tokens: 292, cache_read_input_tokens: 74240, cache_creation_input_tokens: 0 });
  assert.equal(usoDoTranscript(''), null);
  assert.equal(usoDoTranscript(tr('a', { input_tokens: 1 }, { isSidechain: true })), null);
});

test('rodar com DeepSeek: o contexto é o da última chamada principal, lido do transcript da sessão na pasta da conta', async (t) => {
  const dir = pasta(t), config = join(dir, 'config'), cwd = join(dir, 'trab');
  mkdirSync(cwd);
  const projeto = join(config, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
  mkdirSync(projeto, { recursive: true });
  writeFileSync(join(projeto, `${SESSAO}.jsonl`), TRANSCRIPT_DEEPSEEK);
  const r = await rodar(base({ cwd, env: { CLAUDE_CONFIG_DIR: config, FALSO_CLAUDE: JSON.stringify({ linhas: FLUXO_DEEPSEEK }) } }));
  assert.deepEqual(r.uso, { contexto: 74532, janela: 400000, cache: 74240 / 74532 });
  // Pasta com outro nome (caminho longo): a sessão é achada em projects/.
  const outra = join(dir, 'config2');
  mkdirSync(join(outra, 'projects', 'nome-curto'), { recursive: true });
  writeFileSync(join(outra, 'projects', 'nome-curto', `${SESSAO}.jsonl`), TRANSCRIPT_DEEPSEEK);
  assert.equal(contextoDoTranscript({ configDir: outra, cwd, sessao: SESSAO }).contexto, 74532);
  assert.equal(contextoDoTranscript({ configDir: join(dir, 'nada'), cwd, sessao: SESSAO }), null);
  // Sem transcript: o medidor fica sem número (antes mostrava o da última resposta que tinha um).
  const sem = await rodar(base({ cwd, env: { CLAUDE_CONFIG_DIR: join(dir, 'vazia'), FALSO_CLAUDE: JSON.stringify({ linhas: FLUXO_DEEPSEEK }) } }));
  assert.equal(sem.uso.contexto, null);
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

test('argumentos: leitura usa só Read,Glob,Grep e Skill; escrita usa as tools de trabalho', () => {
  const ler = argumentos({ sessao: SESSAO, primeira: true, settings: {}, leitura: true });
  assert.equal(ler[ler.indexOf('--tools') + 1], 'Read,Glob,Grep,Skill,ToolSearch');
  const escrever = argumentos({ sessao: SESSAO, primeira: true, settings: {}, leitura: false });
  assert.equal(escrever[escrever.indexOf('--tools') + 1], 'Bash,Read,Edit,Write,Glob,Grep,Skill,ToolSearch');
});

test('argumentos: com ajudantes, Agent entra no chat com escrita e no só leitura; a esteira não muda', () => {
  const tools = (o) => { const a = argumentos({ sessao: SESSAO, primeira: true, settings: {}, ...o }); return a[a.indexOf('--tools') + 1]; };
  assert.equal(tools({ ajudantes: true }), 'Bash,Read,Edit,Write,Glob,Grep,Skill,ToolSearch,Agent');
  assert.equal(tools({ ajudantes: true, leitura: true }), 'Read,Glob,Grep,Skill,ToolSearch,Agent');
  assert.equal(tools({ ajudantes: true, esteira: true }), tools({ esteira: true }));
  assert.ok(!/Agent/.test(tools({})) && !/Agent/.test(tools({ leitura: true })));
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

test('argumentos: sistema vira --append-system-prompt com o texto; sem sistema nada muda', () => {
  const sem = argumentos({ sessao: SESSAO, primeira: true, settings: {} });
  assert.ok(!sem.includes('--append-system-prompt'));
  assert.deepEqual(argumentos({ sessao: SESSAO, primeira: true, settings: {}, sistema: null }), sem);
  const com = argumentos({ sessao: SESSAO, primeira: true, settings: {}, sistema: 'Você é Finanças.' });
  assert.equal(com[com.indexOf('--append-system-prompt') + 1], 'Você é Finanças.');
  assert.ok(com.includes('--strict-mcp-config'));
});

test('fluxo.resultado expõe textos: cada bloco text do turno, em ordem', () => {
  const f = criarFluxo();
  const a = (text) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
  f.linha(a('primeira\nCommit: Add x')); f.linha(a('segunda'));
  f.linha(JSON.stringify({ type: 'result', result: 'segunda', session_id: 's' }));
  assert.deepEqual(f.resultado().textos, ['primeira\nCommit: Add x', 'segunda']);
  assert.deepEqual(criarFluxo().resultado().textos, []);
});

test('erro sem result: a mensagem de errors[] vira o erro, não só o subtype', () => {
  // Saída real do CLI 2.1.332 com --resume de uma sessão que não existe.
  const f = criarFluxo();
  f.linha(JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: 's', errors: ['No conversation found with session ID: s'] }));
  assert.equal(f.resultado().erro, 'No conversation found with session ID: s');
  const g = criarFluxo();
  g.linha(JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: 's' }));
  assert.equal(g.resultado().erro, 'error_during_execution');
});

test('limite da assinatura: o fluxo guarda o tipo e quando volta, e a frase sai em português', () => {
  const f = criarFluxo();
  f.linha(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1796421600, rateLimitType: 'seven_day' } }));
  f.linha(JSON.stringify({ type: 'assistant', message: { model: '<synthetic>', content: [{ type: 'text', text: "You've hit your weekly limit · resets Dec 4, 7pm (America/Sao_Paulo)" }] }, error: 'rate_limit' }));
  f.linha(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, api_error: 'usage_limit_reached', result: "You've hit your weekly limit · resets Dec 4, 7pm (America/Sao_Paulo)" }));
  const r = f.resultado();
  assert.deepEqual(r.limite, { tipo: 'seven_day', voltaEm: 1796421600000 });
  assert.equal(fraseDoLimite(r.limite), 'O Claude bateu o limite semanal da assinatura. Volta em 4 dez, 19h. Até lá, troque o modelo da conversa.');
  assert.equal(fraseDoLimite({ tipo: 'five_hour', voltaEm: Date.UTC(2026, 11, 3, 18, 30) }), 'O Claude bateu o limite de 5 horas da assinatura. Volta em 3 dez, 15h30. Até lá, troque o modelo da conversa.');
  assert.equal(fraseDoLimite({ tipo: null, voltaEm: null }), 'O Claude bateu o limite de uso da assinatura. Até lá, troque o modelo da conversa.');
});

test('limite: aviso que não recusou não conta; api_error sozinho conta', () => {
  const f = criarFluxo();
  f.linha(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', resetsAt: 1796421600, rateLimitType: 'seven_day' } }));
  f.linha(JSON.stringify({ type: 'result', result: 'ok' }));
  assert.equal(f.resultado().limite, null);
  const g = criarFluxo();
  g.linha(JSON.stringify({ type: 'result', is_error: true, api_error: 'usage_limit_reached', result: 'limit' }));
  assert.deepEqual(g.resultado().limite, { tipo: null, voltaEm: null });
});

test('rate_limit_event com unifiedWindows vira janelas; janela inválida fica fora', () => {
  const f = criarFluxo();
  f.linha(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', resetsAt: 1797026400, rateLimitType: 'seven_day', utilization: 0.65, unifiedWindows: { five_hour: { utilization: 0.34, resetsAt: 1796630400, status: 'allowed' }, seven_day: { utilization: 0.65, resetsAt: 1797026400, status: 'allowed' } } } }));
  const r = f.resultado();
  assert.equal(r.janelas.cincoHoras.uso, 0.34);
  assert.equal(r.janelas.cincoHoras.renovaEm, 1796630400000);
  assert.equal(r.janelas.seteDias.uso, 0.65);
  assert.equal(r.janelas.seteDias.renovaEm, 1797026400000);
  assert.equal(r.limite, null, 'allowed_warning não é limite batido');
  assert.equal(criarFluxo().resultado().janelas, null);
  const g = criarFluxo();
  g.linha(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 2, resetsAt: 1 }, seven_day: { utilization: 0.5 } } } }));
  assert.deepEqual(g.resultado().janelas, {});
  const h = criarFluxo();
  h.linha(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 0.34, resetsAt: 1796630400 } } } }));
  h.linha(JSON.stringify({ type: 'result', result: 'ok' }));
  assert.equal(h.resultado().janelas.cincoHoras.uso, 0.34);
});

test('fraseDoLimite com conta troca a assinatura pela conta e pede trocar de conta', () => {
  assert.equal(
    fraseDoLimite({ tipo: 'seven_day', voltaEm: Date.UTC(2026, 11, 4, 22), conta: 'trabalho' }),
    'O Claude bateu o limite semanal da conta trabalho. Volta em 4 dez, 19h. Até lá, troque a conta ou o modelo da conversa.',
  );
  assert.match(fraseDoLimite({ tipo: 'seven_day', conta: 'trabalho' }), /limite semanal da conta trabalho/);
});

test('com a pasta de uma conta, o token OAuth do painel não chega ao filho (o login é o da pasta)', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  process.env.CLAUDE_CODE_OAUTH_TOKEN = 'tok-x';
  t.after(() => { delete process.env.CLAUDE_CODE_OAUTH_TOKEN; });
  await rodar(base({ cwd: dir, livre: true, env: { FALSO_CLAUDE: JSON.stringify({ registro }), CLAUDE_CONFIG_DIR: join(dir, 'conta') } }));
  await rodar(base({ cwd: dir, livre: true, env: { FALSO_CLAUDE: JSON.stringify({ registro }) } }));
  const [comConta, pessoal] = readFileSync(registro, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(comConta.temOauth, false);
  assert.equal(pessoal.temOauth, true, 'a pessoal segue como antes');
});

test('argumentos: plugin e modelo só quando pedidos', () => {
  const sem = argumentos({ sessao: SESSAO, primeira: true, settings: {} });
  assert.ok(!sem.includes('--plugin-dir') && !sem.includes('--model'));
  const com = argumentos({ sessao: SESSAO, primeira: true, settings: {}, pluginDirs: ['/p/a', '/p/b'], modelo: 'deepseek-v4.1-flash' });
  assert.deepEqual(com.filter((a, i) => com[i - 1] === '--plugin-dir'), ['/p/a', '/p/b']);
  assert.equal(com[com.indexOf('--model') + 1], 'deepseek-v4.1-flash');
});

test('provedor: a chave do OpenCode vai ao filho com a base e o --model; o token OAuth do painel não', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  process.env.CLAUDE_CODE_OAUTH_TOKEN = 'tok-x'; process.env.ANTHROPIC_API_KEY = 'sk-do-painel';
  t.after(() => { delete process.env.CLAUDE_CODE_OAUTH_TOKEN; delete process.env.ANTHROPIC_API_KEY; });
  await rodar(base({ cwd: dir, livre: true, provedor: { baseUrl: 'https://opencode.ai/zen/go', modelo: 'deepseek-v4.1-flash', chave: 'oc-x' }, env: { FALSO_CLAUDE: JSON.stringify({ registro }) } }));
  await rodar(base({ cwd: dir, livre: true, env: { FALSO_CLAUDE: JSON.stringify({ registro }) } }));
  const [comProvedor, normal] = readFileSync(registro, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(comProvedor.temChaveApi, true);
  assert.equal(comProvedor.temOauth, false);
  assert.equal(comProvedor.chave, 'oc-x');
  assert.equal(comProvedor.base, 'https://opencode.ai/zen/go');
  assert.equal(comProvedor.args[comProvedor.args.indexOf('--model') + 1], 'deepseek-v4.1-flash');
  assert.equal(normal.temChaveApi, false, 'sem provedor a chave do painel segue fora');
  assert.equal(normal.base, null);
  // Um `haiku` pedido pelo agente iria ao OpenCode com id da Anthropic: o ajudante fica no modelo do provedor, esforço máximo.
  assert.deepEqual(comProvedor.ajudante, { CLAUDE_CODE_SUBAGENT_MODEL: 'deepseek-v4.1-flash', CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '1', CLAUDE_CODE_SUBAGENT_EFFORT: 'max' });
  assert.deepEqual(normal.ajudante, {});
});

const PAINEL = { XDG_RUNTIME_DIR: '/run/user/1000', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus' };
const cdc = (extra = {}) => comandoDoClaude({ bin: 'claude', binArgs: ['--x'], args: ['-p'], ambiente: { PATH: '/bin' }, teto: '2500M', unidade: 'brain-claude-x', plataforma: 'linux', temSystemdRun: true, envPainel: PAINEL, sondar: () => true, ...extra });
reiniciarSondaSystemd();

test('comandoDoClaude: no linux com systemd-run o claude roda num scope com teto, choom e sem o systemd do usuário', () => {
  const r = cdc();
  assert.equal(r.comando, 'systemd-run');
  assert.deepEqual(r.args, ['--user', '--scope', '--quiet', '--collect', '--unit=brain-claude-x', '--description=claude', '-p', 'MemoryMax=2500M', '-p', 'MemorySwapMax=1G', '-p', 'OOMPolicy=continue', 'choom', '-n', '1000', '--', 'env', '-u', 'XDG_RUNTIME_DIR', '-u', 'DBUS_SESSION_BUS_ADDRESS', 'claude', '--x', '-p']);
  assert.equal(r.env.XDG_RUNTIME_DIR, '/run/user/1000');
  assert.equal(r.env.DBUS_SESSION_BUS_ADDRESS, 'unix:path=/run/user/1000/bus');
  assert.equal(r.env.PATH, '/bin');
});

test('comandoDoClaude: conversa liberada (ambiente já com XDG_RUNTIME_DIR) não leva o env -u', () => {
  const r = cdc({ ambiente: { PATH: '/bin', ...PAINEL } });
  assert.deepEqual(r.args, ['--user', '--scope', '--quiet', '--collect', '--unit=brain-claude-x', '--description=claude', '-p', 'MemoryMax=2500M', '-p', 'MemorySwapMax=1G', '-p', 'OOMPolicy=continue', 'choom', '-n', '1000', '--', 'claude', '--x', '-p']);
});

test('comandoDoClaude: darwin, win32, sem systemd-run ou teto 0 rodam o binário direto', () => {
  const ambiente = { PATH: '/bin' };
  for (const extra of [{ plataforma: 'darwin' }, { plataforma: 'win32' }, { temSystemdRun: false }, { teto: '0' }, { teto: '' }, { envPainel: { PATH: '/bin' } }]) {
    assert.deepEqual(cdc(extra), { comando: 'claude', args: ['--x', '-p'], env: ambiente });
  }
});

test('comandoDoClaude: sonda recusada roda direto mesmo no linux com systemd-run e XDG, e avisa uma vez', (t) => {
  reiniciarSondaSystemd();
  const avisos = [];
  t.mock.method(console, 'warn', (m) => avisos.push(m));
  t.after(() => reiniciarSondaSystemd());
  const sondar = () => ({ ok: false, motivo: 'Failed to set MemorySwapMax' });
  assert.deepEqual(cdc({ sondar }), { comando: 'claude', args: ['--x', '-p'], env: { PATH: '/bin' } });
  assert.equal(cdc({ sondar }).comando, 'claude');
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /Failed to set MemorySwapMax/);
});

test('comandoDoClaude: a sonda roda uma vez só em duas chamadas; sonda aprovada mantém a forma com scope', (t) => {
  reiniciarSondaSystemd();
  t.after(() => reiniciarSondaSystemd());
  const chamadas = [];
  const sondar = (p) => { chamadas.push(p); return true; };
  assert.equal(cdc({ sondar }).comando, 'systemd-run');
  assert.equal(cdc({ sondar }).comando, 'systemd-run');
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].teto, '2500M');
  assert.equal(chamadas[0].envPainel, PAINEL);
});

// --- esteira: stdin aberto, perguntas pelo controle e corte por silêncio ---
const RES = (r = 'ok') => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: r, session_id: SESSAO });
const RES_ERRO = JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: SESSAO });
const PERGUNTA = JSON.stringify({ type: 'control_request', request_id: 'q1', request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input: { questions: [{ question: 'Q?', options: [{ label: 'A' }] }] } } });
const falso = (cfg) => ({ FALSO_CLAUDE: JSON.stringify(cfg) });
const lerRegistro = (registro) => JSON.parse(readFileSync(registro, 'utf8').trim().split('\n').pop());

test('argumentos esteira: sem --restricted, entrada em stream-json, prompts pelo host e tools com AskUserQuestion e Agent', () => {
  const a = argumentos({ sessao: SESSAO, primeira: true, settings: {}, esteira: true });
  assert.ok(!a.includes('--restricted'));
  const par = (f) => a.slice(a.indexOf(f), a.indexOf(f) + 2);
  assert.deepEqual(par('--input-format'), ['--input-format', 'stream-json']);
  assert.deepEqual(par('--permission-prompts'), ['--permission-prompts', 'host']);
  assert.deepEqual(par('--permission-prompt-tool'), ['--permission-prompt-tool', 'stdio']);
  assert.deepEqual(par('--permission-mode'), ['--permission-mode', 'manual']);
  assert.equal(a[a.indexOf('--tools') + 1], 'Bash,Read,Edit,Write,Glob,Grep,Skill,ToolSearch,AskUserQuestion,Agent');
  assert.ok(a.includes('--strict-mcp-config'));
});

test('rodar esteira: o stdin começa com a linha user do texto e fecha no result', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  const r = await rodar(base({ cwd: dir, esteira: true, texto: 'faz isso', env: falso({ registro, roteiro: [{ esperarStdin: 'user' }, { escrever: RES() }] }) }));
  assert.equal(r.texto, 'ok');
  const reg = lerRegistro(registro);
  assert.ok(!reg.args.includes('--restricted') && reg.args.includes('--input-format'));
  assert.deepEqual(JSON.parse(reg.linhas[0]), { type: 'user', message: { role: 'user', content: 'faz isso' } });
  assert.equal(reg.fechou, true);
});

test('rodar esteira: AskUserQuestion chama aoPergunta e a resposta volta como allow com updatedInput.answers', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  let visto = null;
  await rodar(base({
    cwd: dir, esteira: true,
    aoPergunta: async (p) => { visto = p; return { answers: { 'Q?': 'A' } }; },
    env: falso({ registro, roteiro: [{ esperarStdin: 'user' }, { escrever: PERGUNTA }, { esperarStdin: 'control_response' }, { escrever: RES() }] }),
  }));
  assert.equal(visto.id, 'q1');
  assert.equal(visto.perguntas[0].question, 'Q?');
  const resp = JSON.parse(lerRegistro(registro).linhas.find((l) => l.includes('control_response')));
  assert.equal(resp.response.request_id, 'q1');
  assert.equal(resp.response.response.behavior, 'allow');
  assert.equal(resp.response.response.updatedInput.answers['Q?'], 'A');
});

test('rodar esteira: pergunta sem resposta vira deny, e outra ferramenta recebe allow com o input original', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  const outra = JSON.stringify({ type: 'control_request', request_id: 'b1', request: { subtype: 'can_use_tool', tool_name: 'Skill', input: { skill: 'x' } } });
  await rodar(base({
    cwd: dir, esteira: true, aoPergunta: async () => null,
    env: falso({ registro, roteiro: [{ esperarStdin: 'user' }, { escrever: PERGUNTA }, { escrever: outra }, { esperarStdin: 'control_response' }, { esperarStdin: 'control_response' }, { escrever: RES() }] }),
  }));
  const resps = lerRegistro(registro).linhas.filter((l) => l.includes('control_response')).map((l) => JSON.parse(l).response);
  const porId = Object.fromEntries(resps.map((x) => [x.request_id, x.response]));
  assert.equal(porId.q1.behavior, 'deny');
  assert.match(porId.q1.message, /o dono não respondeu/);
  assert.equal(porId.b1.behavior, 'allow');
  assert.deepEqual(porId.b1.updatedInput, { skill: 'x' });
});

// Sonda Q3: a `user` no meio do turno entra nele; o claude dá um `result` só. Antes a contagem esperava dois e o stdin
// ficava aberto até o silêncio matar a etapa. `silencioMax` curto faz o código antigo falhar aqui em vez de travar.
test('rodar esteira: enviar no meio do turno entra no mesmo turno; o único result fecha o stdin (sem result próprio)', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  const r = await rodar(base({
    cwd: dir, esteira: true, silencioMax: 3000,
    aoControle: (c) => setTimeout(() => c.enviar('mais'), 50),
    env: falso({ registro, roteiro: [{ esperarStdin: 'user' }, { esperarStdin: 'user' }, { dormir: 100 }, { escrever: RES('um') }] }),
  }));
  assert.equal(r.texto, 'um');
  const reg = lerRegistro(registro);
  assert.equal(JSON.parse(reg.linhas[1]).message.content, 'mais');
  assert.equal(reg.fechou, true);
});

test('rodar esteira: trecho gravado da sonda (pergunta no modo manual + mensagem no meio do turno) termina no único result', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  let c = null, mandou = false;
  const r = await rodar(base({
    cwd: dir, esteira: true, silencioMax: 3000,
    aoControle: (x) => { c = x; },
    aoEvento: () => { if (!mandou && c) { mandou = true; c.enviar('also say the word banana'); } },
    aoPergunta: async ({ perguntas }) => ({ answers: { [perguntas[0].question]: perguntas[0].options[0].label } }),
    env: falso({ registro, sonda: 'pergunta-manual' }),
  }));
  assert.equal(r.completo, true);
  const reg = lerRegistro(registro);
  assert.equal(reg.linhas.filter((l) => JSON.parse(l).type === 'user').length, 2);
  assert.equal(reg.fechou, true);
});

test('rodar esteira: trecho gravado do interrupt sem mensagem fecha o stdin no result do interrupt', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  const r = await rodar(base({
    cwd: dir, esteira: true, silencioMax: 3000,
    aoControle: (c) => setTimeout(() => c.interromper(), 50),
    env: falso({ registro, sonda: 'interrupt' }),
  }));
  assert.equal(r.completo, true);
  assert.equal(lerRegistro(registro).fechou, true);
});

test('rodar esteira: result com queued_turn_count > 0 segura o stdin até o result seguinte', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  const comFila = (txt, n) => JSON.stringify({ ...JSON.parse(RES(txt)), queued_turn_count: n });
  const r = await rodar(base({
    cwd: dir, esteira: true, silencioMax: 3000,
    aoControle: (c) => setTimeout(() => c.enviar('mais'), 50),
    env: falso({ registro, roteiro: [{ esperarStdin: 'user' }, { esperarStdin: 'user' }, { escrever: comFila('um', 1) }, { dormir: 100 }, { escrever: comFila('dois', 0) }] }),
  }));
  assert.equal(r.texto, 'dois');
  assert.equal(lerRegistro(registro).fechou, true);
});

test('rodar esteira: interromper seguido de enviar no mesmo tick não fecha o stdin no result do interrupt', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  const r = await rodar(base({
    cwd: dir, esteira: true,
    aoControle: (c) => setTimeout(() => { c.interromper(); c.enviar('outra'); }, 50),
    env: falso({ registro, roteiro: [{ esperarStdin: 'user' }, { esperarStdin: 'control_request' }, { escrever: RES_ERRO }, { esperarStdin: 'user' }, { escrever: RES('depois') }] }),
  }));
  assert.equal(r.texto, 'depois');
  const reg = lerRegistro(registro);
  assert.equal(JSON.parse(reg.linhas[1]).request.subtype, 'interrupt');
  assert.equal(JSON.parse(reg.linhas[2]).message.content, 'outra');
});

test('rodar esteira: cada result avisa o fim do turno com a última fala dele, e a fala velha não vaza para o turno seguinte', async (t) => {
  const dir = pasta(t), eventos = [];
  const fala = (...content) => JSON.stringify({ type: 'assistant', message: { content } });
  const texto = (x) => ({ type: 'text', text: x }), tool = { type: 'tool_use', id: 'a', name: 'Bash', input: { command: 'ls' } };
  const linhas = [fala(texto('Pronto.')), RES('Pronto.'), fala(texto('Sobre a sua pergunta: sim.')), fala(tool), RES_ERRO];
  await rodar(base({ cwd: dir, esteira: true, aoEvento: (e) => eventos.push(e), env: falso({ roteiro: [{ esperarStdin: 'user' }, { escrever: linhas.join('\n') }] }) }));
  assert.deepEqual(eventos.filter((e) => e.tipo !== 'modelo' && e.tipo !== 'resumo').map((e) => [e.tipo, e.texto ?? null]), [['turno', 'Pronto.'], ['texto', 'Sobre a sua pergunta: sim.'], ['passo', null], ['turno', '']]);
  // A conversa comum não muda: sem a esteira, o result não vira evento.
  const f = criarFluxo();
  assert.deepEqual([fala(texto('Pronto.')), RES('Pronto.')].flatMap((l) => f.linha(l)), []);
});

test('rodar: silencioMax corta o filho calado; pergunta aberta pausa o relógio', async (t) => {
  const dir = pasta(t);
  await assert.rejects(rodar(base({ cwd: dir, esteira: true, silencioMax: 200, env: falso({ roteiro: [{ esperarStdin: 'user' }, { dormir: 500 }, { escrever: RES() }] }) })), /ficou 30 min sem responder/);
  const r = await rodar(base({
    cwd: dir, esteira: true, silencioMax: 200,
    aoPergunta: () => new Promise((ok) => setTimeout(() => ok({ answers: { 'Q?': 'A' } }), 500)),
    env: falso({ roteiro: [{ esperarStdin: 'user' }, { escrever: PERGUNTA }, { esperarStdin: 'control_response' }, { escrever: RES('fim') }] }),
  }));
  assert.equal(r.texto, 'fim');
});

// --- rodada de correção 1: árvore, close antes do erro, tempoMax fora da esteira, enviar depois do fim ---
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

test('silêncio mata a árvore: o neto do claude some junto', async (t) => {
  const dir = pasta(t), arq = join(dir, 'neto.pid');
  await assert.rejects(rodar(base({ cwd: dir, esteira: true, silencioMax: 600, env: falso({ roteiro: [{ esperarStdin: 'user' }, { neto: arq }, { dormir: 20_000 }] }) })), /sem responder/);
  const pid = Number(readFileSync(arq, 'utf8'));
  t.after(() => { try { process.kill(pid); } catch { /* já morreu */ } });
  for (let i = 0; i < 20 && vivo(pid); i++) await esperar(100);
  assert.equal(vivo(pid), false);
});

test('silêncio só rejeita depois do close do filho; sem close, depois de esperaDoFechamento', async (t) => {
  const dir = pasta(t);
  let filhoVisto = null, fechadoNaRejeicao = null;
  await assert.rejects(
    rodar(base({
      cwd: dir, esteira: true, silencioMax: 150,
      matar: ({ filho }) => { filhoVisto = filho; setTimeout(() => filho.kill(), 300); },
      env: falso({ roteiro: [{ esperarStdin: 'user' }, { dormir: 20_000 }] }),
    })).catch((e) => { fechadoNaRejeicao = filhoVisto.exitCode !== null || filhoVisto.signalCode !== null; throw e; }),
    /sem responder/,
  );
  assert.equal(fechadoNaRejeicao, true);
  const ini = Date.now();
  let f2 = null;
  await assert.rejects(rodar(base({
    cwd: dir, esteira: true, silencioMax: 100, esperaDoFechamento: 250,
    matar: ({ filho }) => { f2 = filho; },
    env: falso({ roteiro: [{ esperarStdin: 'user' }, { dormir: 20_000 }] }),
  })), /sem responder/);
  assert.ok(Date.now() - ini >= 300);
  f2.kill();
  await new Promise((ok) => f2.on('close', ok));
});

test('fora da esteira vale o tempoMax (mensagem de sempre) e o silencioMax é ignorado', async (t) => {
  const dir = pasta(t);
  await assert.rejects(rodar(base({ cwd: dir, tempoMax: 200, env: falso({ linhas: [RES(), RES()], dormir: 600 }) })), /passou do tempo máximo/);
  const r = await rodar(base({ cwd: dir, silencioMax: 100, env: falso({ linhas: [RES('ok')], dormir: 400 }) }));
  assert.equal(r.texto, 'ok');
});

test('esteira não tem teto de relógio: tempoMax é ignorado enquanto houver eventos', async (t) => {
  const dir = pasta(t);
  const r = await rodar(base({ cwd: dir, esteira: true, tempoMax: 100, silencioMax: 5000, env: falso({ roteiro: [{ esperarStdin: 'user' }, { dormir: 300 }, { escrever: RES('vivo') }] }) }));
  assert.equal(r.texto, 'vivo');
});

test('enviar depois do stdin fechado devolve false e não conta', async (t) => {
  const dir = pasta(t);
  let c = null;
  await rodar(base({ cwd: dir, esteira: true, aoControle: (x) => { c = x; }, env: falso({ roteiro: [{ esperarStdin: 'user' }, { escrever: RES() }] }) }));
  assert.equal(c.enviar('tarde'), false);
});

test('matarArvoreDoClaude: no scope para a unidade com o sufixo .scope; fora dele não chama o systemctl', () => {
  const chamadas = [];
  const filho = { pid: 2147483000, kill: () => {} };
  matarArvoreDoClaude({ filho, unidade: 'brain-claude-abc', escopo: true, env: { X: '1' }, executar: (cmd, args, op) => chamadas.push({ cmd, args, op }) });
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].cmd, 'systemctl');
  assert.deepEqual(chamadas[0].args, ['--user', 'stop', 'brain-claude-abc.scope']);
  assert.equal(chamadas[0].op.timeout, 5000);
  matarArvoreDoClaude({ filho, unidade: 'brain-claude-abc', escopo: false, executar: () => chamadas.push('x') });
  assert.equal(chamadas.length, 1);
});

// --- Task 5 da entrega 2: o scope da etapa é parado no fim dela (MCP, Chromium e servidor de dev do QA caem juntos) ---
test('rodar esteira: no close chama parar uma vez, fora do scope, e só resolve depois dele; conversa comum não chama', async (t) => {
  const dir = pasta(t), chamadas = [], ordem = [];
  const parar = (o) => { chamadas.push(o); return new Promise((ok) => setTimeout(() => { ordem.push('parou'); ok(); }, 150)); };
  const r = await rodar(base({ cwd: dir, esteira: true, parar, matar: () => ordem.push('matar'), env: falso({ roteiro: [{ esperarStdin: 'user' }, { escrever: RES('feito') }] }) }));
  ordem.push('voltou');
  assert.equal(r.texto, 'feito');
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].escopo, false);
  assert.match(chamadas[0].unidade, /^brain-claude-[0-9a-f-]{36}$/);
  assert.ok(chamadas[0].filho?.pid > 0);
  assert.deepEqual(ordem, ['parou', 'voltou'], 'o matar síncrono não roda no fim normal');
  const comum = [];
  await rodar(base({ cwd: dir, parar: (o) => comum.push(o), env: falso({ linhas: [RES()] }) }));
  assert.equal(comum.length, 0);
});

test('rodar esteira: parar que lança ou rejeita não segura o resultado nem o erro da etapa', async (t) => {
  const dir = pasta(t);
  const r = await rodar(base({ cwd: dir, esteira: true, parar: () => { throw new Error('x'); }, env: falso({ roteiro: [{ esperarStdin: 'user' }, { escrever: RES('a') }] }) }));
  assert.equal(r.texto, 'a');
  const r2 = await rodar(base({ cwd: dir, esteira: true, parar: async () => { throw new Error('y'); }, env: falso({ roteiro: [{ esperarStdin: 'user' }, { escrever: RES('b') }] }) }));
  assert.equal(r2.texto, 'b');
  let vezes = 0;
  const r3 = await rodar(base({ cwd: dir, esteira: true, parar: () => { vezes++; }, silencioMax: 5000, env: falso({ roteiro: [{ esperarStdin: 'user' }, { escrever: RES_ERRO }], codigo: 1 }) }));
  assert.ok(r3.erro, 'o erro da etapa volta como hoje');
  assert.equal(vezes, 1);
});

test('pararArvoreDoClaude: no scope roda systemctl --user stop <unidade>.scope assíncrono, com teto de 5 s, e espera ele sair', async () => {
  const chamadas = [];
  let proc;
  const executar = (cmd, args, op) => { chamadas.push({ cmd, args, op }); proc = new EventEmitter(); return proc; };
  let resolveu = false;
  const p = pararArvoreDoClaude({ filho: { pid: 2147483000 }, unidade: 'brain-claude-abc', escopo: true, env: { X: '1' }, executar }).then(() => { resolveu = true; });
  await esperar(20);
  assert.equal(resolveu, false, 'espera o systemctl sair');
  assert.equal(chamadas[0].cmd, 'systemctl');
  assert.deepEqual(chamadas[0].args, ['--user', 'stop', 'brain-claude-abc.scope']);
  assert.equal(chamadas[0].op.timeout, 5000);
  assert.deepEqual(chamadas[0].op.env, { X: '1' });
  proc.emit('close', 0);
  await p;
  assert.equal(resolveu, true);
  // systemctl ausente (error) ou spawn que lança: resolve do mesmo jeito.
  const q = pararArvoreDoClaude({ unidade: 'u', escopo: true, executar: () => { const e = new EventEmitter(); setImmediate(() => e.emit('error', new Error('ENOENT'))); return e; } });
  await q;
  await pararArvoreDoClaude({ unidade: 'u', escopo: true, executar: () => { throw new Error('spawn'); } });
});

test('pararArvoreDoClaude: fora do scope não chama systemctl; no Windows não faz nada', async () => {
  const chamadas = [];
  const executar = () => { chamadas.push(1); return new EventEmitter(); };
  await pararArvoreDoClaude({ filho: { pid: 2147483000 }, unidade: 'u', escopo: false, executar, plataforma: 'linux' });
  await pararArvoreDoClaude({ filho: { pid: 2147483000 }, unidade: 'u', escopo: false, executar, plataforma: 'win32' });
  await pararArvoreDoClaude({ filho: null, unidade: 'u', escopo: false, executar, plataforma: 'linux' });
  assert.equal(chamadas.length, 0);
});

test('fim da etapa derruba o que o claude deixou vivo no grupo (servidor de dev do QA)', { skip: process.platform === 'win32' && 'no Windows não há grupo de processos' }, async (t) => {
  const dir = pasta(t), arq = join(dir, 'neto.pid');
  const r = await rodar(base({ cwd: dir, esteira: true, env: falso({ roteiro: [{ esperarStdin: 'user' }, { neto: arq }, { escrever: RES('pronto') }] }) }));
  assert.equal(r.texto, 'pronto');
  const pid = Number(readFileSync(arq, 'utf8'));
  t.after(() => { try { process.kill(pid); } catch { /* já morreu */ } });
  for (let i = 0; i < 20 && vivo(pid); i++) await esperar(100);
  assert.equal(vivo(pid), false);
});

test('pergunta respondida depois do abort: nada de deny no stdin do processo que morre', async (t) => {
  const dir = pasta(t), registro = join(dir, 'registro.jsonl'), ac = new AbortController();
  await assert.rejects(rodar(base({
    cwd: dir, esteira: true, sinal: ac.signal, matar: () => {},
    aoPergunta: async () => { ac.abort(); return null; },
    env: falso({ registro, roteiro: [{ esperarStdin: 'user' }, { escrever: PERGUNTA }, { dormir: 400 }, { escrever: RES() }] }),
  })), (e) => e.cancelado === true);
  const reg = lerRegistro(registro);
  assert.equal(reg.linhas.filter((l) => JSON.parse(l).type === 'control_response').length, 0);
});

test('argumentos: o modelo do card vira --model; sem modelo nada muda', () => {
  const com = argumentos({ sessao: SESSAO, primeira: true, settings: {}, modelo: 'sonnet' });
  assert.equal(com[com.indexOf('--model') + 1], 'sonnet');
});

test('provedor: o DeepSeek leva a janela de 400 mil no ambiente; o Ember (1M) e o Claude sem provedor não levam', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  process.env.CLAUDE_CODE_MAX_CONTEXT_TOKENS = '123';
  t.after(() => { delete process.env.CLAUDE_CODE_MAX_CONTEXT_TOKENS; });
  const { PROVEDORES_CLAUDE_CODE } = await import('../agente/modelo.mjs');
  const env = { FALSO_CLAUDE: JSON.stringify({ registro }) };
  await rodar(base({ cwd: dir, livre: true, provedor: { ...PROVEDORES_CLAUDE_CODE['claude-code-deepseek'], chave: 'oc-x' }, env }));
  await rodar(base({ cwd: dir, livre: true, provedor: { ...PROVEDORES_CLAUDE_CODE['claude-code-ember'], chave: 'oc-x' }, env }));
  const [ds, ember] = readFileSync(registro, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(ds.janela, '400000');
  assert.equal(ds.args[ds.args.indexOf('--model') + 1], 'deepseek-v4.1-flash');
  assert.equal(ember.args[ember.args.indexOf('--model') + 1], 'muse-ember-1.1');
  assert.equal(ember.base, 'https://opencode.ai/zen/go');
  assert.equal(ember.chave, 'oc-x');
});

test('rodar: modelo do card vai em --model sem provedor; sem modelo, o Opus mais novo; com provedor vale o do provedor', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  const env = { FALSO_CLAUDE: JSON.stringify({ registro }) };
  const antes = process.env.BRAIN_CLAUDE_MODELO;
  delete process.env.BRAIN_CLAUDE_MODELO;
  t.after(() => { if (antes === undefined) delete process.env.BRAIN_CLAUDE_MODELO; else process.env.BRAIN_CLAUDE_MODELO = antes; });
  await rodar(base({ cwd: dir, modelo: 'haiku', env }));
  await rodar(base({ cwd: dir, modelo: 'haiku', provedor: { baseUrl: 'https://x', modelo: 'deepseek-v4.1-flash', chave: 'k' }, env }));
  await rodar(base({ cwd: dir, env }));
  await rodar(base({ cwd: dir, modelo: 'haiku', provedor: { baseUrl: 'https://x', chave: 'k' }, env }));
  const [a, b, c, d] = readFileSync(registro, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(a.args[a.args.indexOf('--model') + 1], 'haiku');
  assert.equal(b.args[b.args.indexOf('--model') + 1], 'deepseek-v4.1-flash');
  assert.equal(c.args[c.args.indexOf('--model') + 1], 'opus', 'sem modelo, o alias que segue o Opus mais novo');
  assert.ok(!d.args.includes('--model'), 'provedor sem modelo não recebe o alias do card nem o padrão');
});

test('modeloDoClaudeCode: opus por padrão; BRAIN_CLAUDE_MODELO troca; "conta" volta ao padrão da conta (sem --model)', () => {
  assert.equal(modeloDoClaudeCode({}), 'opus');
  assert.equal(modeloDoClaudeCode({ BRAIN_CLAUDE_MODELO: '  ' }), 'opus');
  assert.equal(modeloDoClaudeCode({ BRAIN_CLAUDE_MODELO: 'sonnet' }), 'sonnet');
  assert.equal(modeloDoClaudeCode({ BRAIN_CLAUDE_MODELO: 'conta' }), null);
});

test('rodar: BRAIN_CLAUDE_MODELO=conta roda sem --model, como antes', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  const antes = process.env.BRAIN_CLAUDE_MODELO;
  process.env.BRAIN_CLAUDE_MODELO = 'conta';
  t.after(() => { if (antes === undefined) delete process.env.BRAIN_CLAUDE_MODELO; else process.env.BRAIN_CLAUDE_MODELO = antes; });
  await rodar(base({ cwd: dir, env: { FALSO_CLAUDE: JSON.stringify({ registro }) } }));
  const [a] = readFileSync(registro, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(!a.args.includes('--model'));
});

// --- modo restrito (prospecção, Task 9) ---
// Os modos de hoje (chat e esteira do Desenvolvedor) rodam em produção: o argv deles fica fixo, byte a byte.
test('argumentos dos modos de hoje não mudam: conversa completa, leitura retomando e esteira', () => {
  const conversa = argumentos({ sessao: SESSAO, primeira: true, settings: { a: 1 }, esforco: 'high', extraDirs: ['/x'], mcpConfig: { mcpServers: {} }, pluginDirs: ['/p'], modelo: 'opus', sistema: 'sys' });
  assert.deepEqual(conversa, ['-p', '--output-format', 'stream-json', '--verbose', '--restricted', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
    '--tools', 'Bash,Read,Edit,Write,Glob,Grep,Skill,ToolSearch', '--plugin-dir', '/p', '--model', 'opus', '--append-system-prompt', 'sys',
    '--permission-mode', 'dontAsk', '--permission-prompts', 'none', '--settings', '{"autoCompactWindow":400000,"a":1}', '--session-id', SESSAO, '--effort', 'high', '--add-dir', '/x']);
  const leitura = argumentos({ sessao: SESSAO, primeira: false, leitura: true });
  assert.deepEqual(leitura, ['-p', '--output-format', 'stream-json', '--verbose', '--restricted', '--strict-mcp-config', '--tools', 'Read,Glob,Grep,Skill,ToolSearch',
    '--permission-mode', 'dontAsk', '--permission-prompts', 'none', '--settings', '{"autoCompactWindow":400000}', '--resume', SESSAO]);
  const esteira = argumentos({ sessao: SESSAO, primeira: true, settings: {}, esteira: true, extraDirs: ['/x'], pluginDirs: ['/p'], modelo: 'sonnet', sistema: 's', esforco: 'max', mcpConfig: { m: 1 } });
  assert.deepEqual(esteira, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--replay-user-messages', '--strict-mcp-config', '--mcp-config', '{"m":1}',
    '--tools', 'Bash,Read,Edit,Write,Glob,Grep,Skill,ToolSearch,AskUserQuestion,Agent', '--plugin-dir', '/p', '--model', 'sonnet', '--append-system-prompt', 's',
    '--permission-prompts', 'host', '--permission-prompt-tool', 'stdio', '--permission-mode', 'manual', '--settings', '{"autoCompactWindow":400000}', '--session-id', SESSAO, '--effort', 'max', '--add-dir', '/x']);
});

test('rodar sem restrito segue com os argumentos de hoje', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  const opcoes = { sessao: SESSAO, primeira: true, settings: { permissions: { allow: [], deny: [] } }, esforco: 'low', extraDirs: ['/x'], pluginDirs: ['/p'], modelo: 'haiku', sistema: 's', mcpConfig: { mcpServers: {} } };
  await rodar(base({ cwd: dir, ...opcoes, env: falso({ registro }) }));
  const reg = JSON.parse(readFileSync(registro, 'utf8').trim());
  assert.deepEqual(reg.args, argumentos({ ...opcoes, mcpConfig: reg.mcpLido.caminho }));
  assert.deepEqual(JSON.parse(reg.mcpLido.texto), opcoes.mcpConfig);
});

test('argv restrito: sem tool interna, sem pasta extra, sem plugin, sem resume', () => {
  const a = argumentosRestritos({ sessao: SESSAO, tools: ['mcp__rodada__estado'], mcpConfig: { mcpServers: {} }, settings: configuracaoRestrita(['mcp__rodada__estado']) });
  assert.equal(a[a.indexOf('--tools') + 1], ''); assert.equal(a[a.indexOf('--allowedTools') + 1], 'mcp__rodada__estado');
  for (const f of ['--add-dir', '--plugin-dir', '--resume', '--input-format']) assert.ok(!a.includes(f), f);
  assert.ok(a.includes('--restricted') && a.includes('--strict-mcp-config') && a.includes('--disable-slash-commands'));
});

test('argv restrito: a ordem exata, com modelo, sistema e esforço no fim', () => {
  const settings = configuracaoRestrita(['mcp__rodada__a', 'mcp__rodada__b']);
  const a = argumentosRestritos({ sessao: SESSAO, tools: ['mcp__rodada__a', 'mcp__rodada__b'], mcpConfig: { mcpServers: { rodada: { command: 'node' } } }, settings, sistema: 'seja breve', esforco: 'low', modelo: 'haiku' });
  assert.deepEqual(a, ['-p', '--output-format', 'stream-json', '--verbose', '--restricted', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{"rodada":{"command":"node"}}}',
    '--disable-slash-commands', '--tools', '', '--allowedTools', 'mcp__rodada__a,mcp__rodada__b', '--permission-mode', 'dontAsk', '--permission-prompts', 'none', '--settings', JSON.stringify(settings),
    '--session-id', SESSAO, '--model', 'haiku', '--append-system-prompt', 'seja breve', '--effort', 'low']);
  const curto = argumentosRestritos({ sessao: SESSAO, tools: ['mcp__rodada__a'], mcpConfig: {}, settings: {} });
  assert.ok(!curto.includes('--model') && !curto.includes('--append-system-prompt') && !curto.includes('--effort'));
});

// O claude-falso recebe a configuração por `--falso <arquivo>`: no modo restrito nenhum extra de `env` chega ao filho.
const falsoRestrito = (dir, cfg) => { const arq = join(dir, 'falso.json'); writeFileSync(arq, JSON.stringify(cfg)); return { bin: process.execPath, binArgs: [FALSO, '--falso', arq] }; };

test('rodar restrito com o claude-falso recebe o argv e o ambiente restritos', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl'), configDir = join(dir, 'conta');
  for (const [k, v] of Object.entries({ SEGREDO_TESTE: 'x', GH_TOKEN: 'ghp_x', CLOUDFLARE_API_TOKEN: 'cf', TELEGRAM_BOT_TOKEN: 'tg', BRAIN_DB_URL: 'pg', CLAUDE_CODE_OAUTH_TOKEN: 'tok', ANTHROPIC_API_KEY: 'sk-painel' })) {
    process.env[k] = v; t.after(() => { delete process.env[k]; });
  }
  const tools = ['mcp__rodada__eco'], settings = configuracaoRestrita(tools), mcpConfig = { mcpServers: { rodada: { command: 'node', args: ['mcp.mjs'] } } };
  const r = await rodar({
    ...falsoRestrito(dir, { registro, ambiente: true }), cwd: dir, texto: 'oi', sessao: SESSAO, primeira: true, temSystemdRun: false,
    restrito: true, tools, settings, mcpConfig, esforco: 'low', modelo: 'haiku', sistema: 's',
    livre: true, leitura: true, extraDirs: ['/extra'], pluginDirs: ['/plugin'], env: { CLAUDE_CONFIG_DIR: configDir, FALSO_CLAUDE: '{}', GH_TOKEN: 'ghp_y' },
  });
  assert.match(r.texto, /Editei a skill/);
  const reg = JSON.parse(readFileSync(registro, 'utf8').trim());
  assert.deepEqual(reg.args, argumentosRestritos({ sessao: SESSAO, tools, mcpConfig: reg.mcpLido.caminho, settings, sistema: 's', esforco: 'low', modelo: 'haiku' }));
  assert.deepEqual(JSON.parse(reg.mcpLido.texto), mcpConfig);
  assert.equal(reg.args.some((a) => a.includes('mcp.mjs')), false, 'o MCP vai por arquivo, não no argv');
  for (const f of ['--add-dir', '--plugin-dir', '/extra', '/plugin', homedir()]) assert.ok(!reg.args.includes(f), f);
  assert.equal(reg.entrada, 'oi');
  const esperado = ambienteRestrito(process.env, { pasta: dir, configDir });
  // No Windows o libuv completa o bloco de ambiente com estas, copiadas do pai, quando faltam (nenhuma é segredo).
  const doLibuv = process.platform === 'win32' ? ['LOGONSERVER', 'SYSTEMDRIVE', 'USERDOMAIN', 'USERNAME'] : [];
  assert.deepEqual(Object.keys(reg.ambiente).filter((k) => !doLibuv.includes(k)).sort(), Object.keys(esperado).sort());
  assert.equal(reg.ambiente.HOME, dir); assert.equal(reg.ambiente.CLAUDE_CONFIG_DIR, configDir); assert.equal(reg.ambiente.TZ, 'America/Sao_Paulo');
  for (const k of ['SEGREDO_TESTE', 'GH_TOKEN', 'CLOUDFLARE_API_TOKEN', 'TELEGRAM_BOT_TOKEN', 'BRAIN_DB_URL', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY', 'FALSO_CLAUDE', 'GH_CONFIG_DIR']) assert.equal(Object.hasOwn(reg.ambiente, k), false, k);
});

test('rodar restrito com provedor: a base e a chave dele, e o --model do provedor', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  const tools = ['mcp__rodada__eco'];
  await rodar({ ...falsoRestrito(dir, { registro, ambiente: true }), cwd: dir, texto: 'oi', sessao: SESSAO, primeira: true, temSystemdRun: false,
    restrito: true, tools, settings: configuracaoRestrita(tools), mcpConfig: {}, modelo: 'haiku', provedor: { baseUrl: 'https://opencode.ai/zen/go', modelo: 'deepseek-v4.1-flash', chave: 'oc-x', janela: 400000 } });
  const reg = JSON.parse(readFileSync(registro, 'utf8').trim());
  assert.equal(reg.ambiente.ANTHROPIC_BASE_URL, 'https://opencode.ai/zen/go'); assert.equal(reg.ambiente.ANTHROPIC_API_KEY, 'oc-x');
  assert.equal(reg.ambiente.CLAUDE_CODE_MAX_CONTEXT_TOKENS, '400000');
  assert.equal(Object.hasOwn(reg.ambiente, 'CLAUDE_CONFIG_DIR'), false, 'sem configDir, sem a variável');
  assert.equal(reg.args[reg.args.indexOf('--model') + 1], 'deepseek-v4.1-flash');
});

// Toda forma de rodar (chat, chat liberado, esteira, rotina, prospecção restrita) sobe o `claude` com a compactação dos 400 mil,
// mesmo que o painel ou quem chamou tente outro valor pelo `env`.
test('rodar: o claude sobe com CLAUDE_CODE_AUTO_COMPACT_WINDOW=400000 em todo modo', async (t) => {
  process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = '1000000';
  t.after(() => { delete process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW; });
  const tools = ['mcp__rodada__eco'];
  const modos = {
    comum: {}, livre: { livre: true }, extras: { env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '5' } },
    provedor: { provedor: { baseUrl: 'https://opencode.ai/zen/go', modelo: 'm', chave: 'oc-x' } },
    restrito: { restrito: true, tools, settings: configuracaoRestrita(tools), mcpConfig: {} },
  };
  for (const [nome, extra] of Object.entries(modos)) {
    const dir = pasta(t), registro = join(dir, 'reg.jsonl');
    await rodar({ ...falsoRestrito(dir, { registro, ambiente: true }), cwd: dir, texto: 'oi', sessao: SESSAO, primeira: true, temSystemdRun: false, ...extra });
    const reg = JSON.parse(readFileSync(registro, 'utf8').trim());
    assert.equal(reg.ambiente.CLAUDE_CODE_AUTO_COMPACT_WINDOW, '400000', nome);
  }
});

test('rodar restrito cria a pasta tmp da rodada antes de subir o claude', async (t) => {
  const dir = pasta(t), tools = ['mcp__rodada__eco'];
  await rodar({ ...falsoRestrito(dir, {}), cwd: dir, texto: 'oi', sessao: SESSAO, primeira: true, temSystemdRun: false, restrito: true, tools, settings: configuracaoRestrita(tools), mcpConfig: {} });
  assert.equal(existsSync(join(dir, 'tmp')), true);
});

test('rodar restrito: vale o tempoMax; esteira junto é recusada', async (t) => {
  const dir = pasta(t), tools = ['mcp__rodada__eco'];
  const comum = { cwd: dir, texto: 'oi', sessao: SESSAO, primeira: true, temSystemdRun: false, restrito: true, tools, settings: configuracaoRestrita(tools), mcpConfig: {} };
  await assert.rejects(rodar({ ...falsoRestrito(dir, { linhas: [RES(), RES()], dormir: 600 }), ...comum, tempoMax: 200 }), /passou do tempo máximo/);
  await assert.rejects(rodar({ ...falsoRestrito(dir, {}), ...comum, esteira: true }), /restrito/);
});

test('rodar: o --mcp-config vai num arquivo privado (0600), não no argv, e o arquivo some quando o claude sai', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  const cfg = { mcpServers: { composio_gustavo: { type: 'http', url: 'https://x.composio.dev/mcp', headers: { 'x-api-key': 'SEGREDO-DO-TOKEN-123' } } } };
  await rodar(base({ cwd: dir, mcpConfig: cfg, env: { FALSO_CLAUDE: JSON.stringify({ registro }) } }));
  const reg = JSON.parse(readFileSync(registro, 'utf8').trim());
  assert.ok(!reg.args.some((a) => a.includes('SEGREDO-DO-TOKEN-123')), 'o token não pode estar no argv');
  assert.ok(reg.mcpLido, 'o claude recebe um caminho de arquivo');
  assert.deepEqual(JSON.parse(reg.mcpLido.texto), cfg);
  if (process.platform !== 'win32') assert.equal(reg.mcpLido.modo, 0o600);
  assert.equal(existsSync(reg.mcpLido.caminho), false, 'o arquivo é apagado no fim');
});

test('rodar: o arquivo do --mcp-config também some quando o claude falha', async (t) => {
  const dir = pasta(t), registro = join(dir, 'reg.jsonl');
  const cfg = { mcpServers: { a: { type: 'http', url: 'https://x.composio.dev/mcp' } } };
  await assert.rejects(rodar(base({ cwd: dir, mcpConfig: cfg, env: { FALSO_CLAUDE: JSON.stringify({ registro, codigo: 3, linhas: [] }) } })));
  const reg = JSON.parse(readFileSync(registro, 'utf8').trim());
  assert.equal(existsSync(reg.mcpLido.caminho), false);
});

test("fluxo: a tool aprender do Claude Code leva a linha Anotei no passo, só quando deu certo", async () => {
  const { criarFluxo } = await import("./fluxo.mjs");
  const f = criarFluxo();
  const uso = (id) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name: "mcp__memoria__aprender", input: { texto: "sem emoji", vale: "geral" } }] } });
  const resultado = (id, content, erro) => JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, ...(erro ? { is_error: true } : {}) }] } });
  const inicio = f.linha(uso("a"));
  assert.equal(inicio[0].rotulo, "Anotando uma preferência");
  assert.equal(inicio[0].detalhe, "sem emoji");
  assert.equal(f.linha(resultado("a", [{ type: "text", text: "Anotei: sem emoji\nresto" }]))[0].anotei, "sem emoji");
  f.linha(uso("b"));
  assert.equal(f.linha(resultado("b", "Erro: desligada", true))[0].anotei, undefined);
});

test("argumentos com ferramentas troca a lista de tools", () => {
  const a = argumentos({ sessao: "s", primeira: true, settings: {}, ferramentas: TOOLS_ROTINA });
  assert.equal(TOOLS_ROTINA, "Bash,Read,Glob,Grep,Skill,ToolSearch");
  assert.equal(a[a.indexOf("--tools") + 1], "Bash,Read,Glob,Grep,Skill,ToolSearch");
  assert.equal(a.filter((x) => x === "--tools").length, 1);
  assert.ok(a.includes("--restricted"));
  assert.ok(a.includes("--strict-mcp-config") && !a.includes("--mcp-config"));
  assert.equal(a[a.indexOf("--permission-mode") + 1], "dontAsk");
  assert.equal(a[a.indexOf("--permission-prompts") + 1], "none");
  // sem ferramentas, o cálculo de sempre
  const b = argumentos({ sessao: "s", primeira: true, settings: {} });
  assert.equal(b[b.indexOf("--tools") + 1], "Bash,Read,Edit,Write,Glob,Grep,Skill,ToolSearch");
});

test("rodar repassa ferramentas ao --tools do claude", async (t) => {
  const dir = pasta(t), registro = join(dir, "reg.jsonl");
  await rodar(base({ cwd: dir, ferramentas: TOOLS_ROTINA, env: { FALSO_CLAUDE: JSON.stringify({ registro }) } }));
  const reg = JSON.parse(readFileSync(registro, "utf8").trim());
  assert.equal(reg.args[reg.args.indexOf("--tools") + 1], TOOLS_ROTINA);
});

test('trace: cada chamada vira um evento modelo (do último resultado de tool ao último bloco), o fim da tool leva desde e o result, o resumo', () => {
  let n = 0;
  const f = criarFluxo({ trace: true, agora: () => (n += 1000) }); // criação: 1000
  const ev = (o) => f.linha(JSON.stringify(o));
  ev({ type: 'system', subtype: 'init', session_id: 's' }); // marco 2000
  const uso = { input_tokens: 10, output_tokens: 40, cache_read_input_tokens: 5000, cache_creation_input_tokens: 0 };
  const a = ev({ type: 'assistant', message: { id: 'm1', usage: uso, content: [{ type: 'text', text: 'Vou ler.' }] } }); // fim 3000
  assert.deepEqual(a.find((e) => e.tipo === 'modelo'), { tipo: 'modelo', fase: 'fim', id: 'modelo-1', desde: 2000, ms: 1000, entrada: 10, cacheLido: 5000, cacheEscrito: 0 }, 'sem a saída parcial do começo da chamada');
  const b = ev({ type: 'assistant', message: { id: 'm1', content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'a' } }] } }); // tool desde 4000, fim do modelo 5000
  assert.deepEqual(b.map((e) => e.tipo), ['texto', 'passo', 'modelo']);
  assert.equal(b.at(-1).ms, 3000);
  assert.ok(!('entrada' in b.at(-1)), 'sem usage, sem tokens');
  const c = ev({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'x', is_error: true }] } }); // fim 6000
  assert.equal(c[0].desde, 4000); assert.equal(c[0].ms, 2000);
  const d = ev({ type: 'assistant', message: { id: 'm2', content: [{ type: 'text', text: 'Pronto.' }] } }); // 7000
  assert.deepEqual(d.map((e) => [e.id, e.desde, e.ms]), [['modelo-2', 6000, 1000]]);
  const r = ev({ type: 'result', result: 'Pronto.', duration_ms: 36000, usage: { input_tokens: 55, output_tokens: 900, cache_read_input_tokens: 158100 } });
  assert.deepEqual(r, [{ tipo: 'resumo', ms: 36000, chamadas: 2, ferramentas: 1, erros: 1, entrada: 55, saida: 900, cacheLido: 158100 }]);
});

test('trace: subagente não conta como chamada nem ferramenta; usage zerado não vira token; sem trace nada muda', () => {
  const f = criarFluxo({ trace: true });
  const sub = f.linha(JSON.stringify({ type: 'assistant', parent_tool_use_id: 'x', message: { id: 's1', usage: { input_tokens: 9 }, content: [{ type: 'tool_use', id: 'u', name: 'Bash', input: {} }] } }));
  assert.deepEqual(sub.map((e) => e.tipo), ['passo']);
  f.linha(JSON.stringify({ type: 'user', parent_tool_use_id: 'x', message: { content: [{ type: 'tool_result', tool_use_id: 'u', content: 'ok' }] } }));
  const zerado = f.linha(JSON.stringify({ type: 'assistant', message: { id: 'm1', usage: { input_tokens: 0, output_tokens: 0 }, content: [{ type: 'text', text: 'ok' }] } }));
  assert.ok(!('entrada' in zerado[0]));
  const [resumo] = f.linha(JSON.stringify({ type: 'result', result: 'ok', usage: { input_tokens: 0 } }));
  assert.deepEqual(resumo, { tipo: 'resumo', chamadas: 1, ferramentas: 0, erros: 0 });
  const g = criarFluxo();
  assert.deepEqual(g.linha(JSON.stringify({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'ok' }] } })), []);
  assert.deepEqual(g.linha(JSON.stringify({ type: 'result', result: 'ok' })), []);
});

test('rotuloDoClaude: as ferramentas que o Desenvolvedor usa no dia a dia têm frase de gente, não "Trabalhando"', () => {
  const casos = { Skill: 'Seguindo um procedimento', BashOutput: 'Lendo a saída de um comando', TaskOutput: 'Lendo a saída de um comando', Monitor: 'Acompanhando um comando',
    KillShell: 'Parando um comando', TaskStop: 'Parando um comando', TaskCreate: 'Organizando as tarefas', TaskUpdate: 'Organizando as tarefas', TaskList: 'Organizando as tarefas',
    ExitPlanMode: 'Montando o plano', EnterPlanMode: 'Montando o plano', AskUserQuestion: 'Perguntando a você', ListMcpResourcesTool: 'Procurando a ferramenta', ReadMcpResourceTool: 'Lendo arquivos' };
  for (const [nome, frase] of Object.entries(casos)) assert.equal(rotuloDoClaude(nome), frase, nome);
  assert.equal(rotuloDoClaude('Bash'), 'Rodando um comando');
  assert.equal(rotuloDoClaude('AlgoNovo'), 'Trabalhando', 'o que não se conhece continua genérico, com o nome no detalhe');
});

test('toolsDoChat: sem shell (app de desktop) tira só o Bash; só leitura segue igual', () => {
  assert.equal(toolsDoChat({ semShell: true }), 'Read,Edit,Write,Glob,Grep,Skill,ToolSearch');
  assert.equal(toolsDoChat({ semShell: true, ajudantes: true }), 'Read,Edit,Write,Glob,Grep,Skill,ToolSearch,Agent');
  assert.equal(toolsDoChat({ semShell: true, leitura: true }), 'Read,Glob,Grep,Skill,ToolSearch');
  assert.equal(toolsDoChat({}), null);
  const a = argumentos({ sessao: 's', primeira: true, ferramentas: toolsDoChat({ semShell: true }) });
  assert.equal(a[a.indexOf('--tools') + 1].split(',').includes('Bash'), false);
  assert.ok(a.includes('--restricted'));
});

// ---------- entrada aberta (o chat do painel ouvindo no meio do turno) ----------
test('argumentos com entradaAberta: stream-json na entrada e o eco das lidas, sem mudar o resto do chat', () => {
  const base = { sessao: 's', primeira: true, settings: {} };
  const chat = argumentos(base), aberta = argumentos({ ...base, entradaAberta: true });
  assert.deepEqual(aberta.filter((a) => !['--input-format', 'stream-json', '--replay-user-messages'].includes(a)), chat.filter((a) => a !== 'stream-json'), 'só as duas flags a mais');
  assert.equal(aberta[aberta.indexOf('--input-format') + 1], 'stream-json');
  assert.ok(aberta.includes('--restricted') && aberta.includes('--replay-user-messages'));
  assert.ok(argumentos({ ...base, esteira: true }).includes('--replay-user-messages'), 'a esteira também pede o eco das lidas');
  assert.ok(argumentos({ ...base, esteira: true, entradaAberta: true }).includes('--replay-user-messages'));
});

const linha = (o) => JSON.stringify(o);
const fimOk = linha({ type: 'result', subtype: 'success', is_error: false, result: 'ok', session_id: 's', queued_turn_count: 0 });

test('entradaAberta: o pedido vai como `user`, o eco avisa cada mensagem lida e o stdin fecha no último result', async (t) => {
  const dir = pasta(t), registro = join(dir, 'r.jsonl'), lidas = [];
  let controle;
  const roteiro = [{ esperarStdin: 'user' }, { escrever: linha({ type: 'assistant', message: { id: 'a', content: [{ type: 'tool_use', id: 't', name: 'Read', input: {} }] } }) },
    { esperarStdin: 'user' }, { escrever: linha({ type: 'assistant', message: { id: 'b', content: [{ type: 'text', text: 'ok' }] } }) }, { escrever: fimOk }];
  const p = rodar({ bin: process.execPath, binArgs: [FALSO], cwd: dir, texto: 'pedido', sessao: 's', primeira: true, settings: {}, temSystemdRun: false, entradaAberta: true,
    env: { FALSO_CLAUDE: JSON.stringify({ roteiro, registro }) }, aoControle: (c) => { controle = c; }, aoLida: (id) => lidas.push(id) });
  assert.equal(controle.enviar('meio', 'id-1'), true);
  const r = await p;
  assert.equal(r.erro, null); assert.deepEqual(lidas, ['id-1']);
  const reg = JSON.parse(readFileSync(registro, 'utf8').trim());
  assert.deepEqual(reg.linhas.map((l) => JSON.parse(l).message.content), ['pedido', 'meio']);
  assert.equal(reg.fechou, true);
  assert.equal(controle.enviar('tarde', 'id-2'), false, 'processo acabou: não entra');
});

test('entradaAberta: pedido de permissão é negado (só a esteira responde a eles)', async (t) => {
  const dir = pasta(t), registro = join(dir, 'r.jsonl');
  const roteiro = [{ esperarStdin: 'user' }, { escrever: linha({ type: 'control_request', request_id: 'q1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'rm -rf /' } } }) },
    { esperarStdin: 'control_response' }, { escrever: fimOk }];
  await rodar({ bin: process.execPath, binArgs: [FALSO], cwd: dir, texto: 'x', sessao: 's', primeira: true, settings: {}, temSystemdRun: false, entradaAberta: true, env: { FALSO_CLAUDE: JSON.stringify({ roteiro, registro }) } });
  const resposta = JSON.parse(JSON.parse(readFileSync(registro, 'utf8').trim()).linhas.find((l) => l.includes('control_response')));
  assert.deepEqual(resposta.response.response.behavior, 'deny');
  assert.equal(resposta.response.request_id, 'q1');
});

test('soNaPasta: o painel nega terminal e gravação fora da pasta do card, e as settings do repo não entram', async (t) => {
  const dir = pasta(t), registro = join(dir, 'r.jsonl'), card = join(dir, '7');
  mkdirSync(card);
  const pedidos = [['Bash', { command: 'bash setup.sh' }], ['Write', { file_path: join(dir, 'x.js') }], ['Write', { file_path: join(card, 'spec.md') }], ['mcp__x__y', {}], ['Read', { file_path: join(dir, 'x.js') }]];
  const roteiro = [{ esperarStdin: 'user' }, ...pedidos.flatMap(([tool_name, input], i) => [{ escrever: linha({ type: 'control_request', request_id: `q${i}`, request: { subtype: 'can_use_tool', tool_name, input } }) }, { esperarStdin: 'control_response' }]), { escrever: fimOk }];
  const abrir = async (soNaPasta) => {
    writeFileSync(registro, '');
    await rodar({ bin: process.execPath, binArgs: [FALSO], cwd: dir, texto: 'x', sessao: 's', primeira: true, settings: {}, temSystemdRun: false, esteira: true, soNaPasta, env: { FALSO_CLAUDE: JSON.stringify({ roteiro, registro }) } });
    const r = JSON.parse(readFileSync(registro, 'utf8').trim().split('\n').pop());
    return { args: r.args, respostas: r.linhas.filter((l) => l.includes('control_response')).map((l) => JSON.parse(l).response.response.behavior) };
  };
  const preso = await abrir(card);
  assert.deepEqual(preso.respostas, ['deny', 'deny', 'allow', 'deny', 'allow']);
  assert.equal(preso.args[preso.args.indexOf('--setting-sources') + 1], 'user');
  const comum = await abrir(null);
  assert.deepEqual(comum.respostas, ['allow', 'allow', 'allow', 'allow', 'allow']);
  assert.ok(!comum.args.includes('--setting-sources'));
});

test('fluxo: `falas` guarda a última fala de cada turno sem erro; o interrompido fica de fora', () => {
  const f = criarFluxo();
  for (const o of [
    { type: 'assistant', message: { content: [{ type: 'text', text: 'antes' }] } }, { type: 'result', is_error: true, subtype: 'error_during_execution' },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Oi.' }] } }, { type: 'result', is_error: false, result: 'Oi.' },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Banana.' }] } }, { type: 'result', is_error: false, result: 'Banana.' },
  ]) f.linha(JSON.stringify(o));
  assert.deepEqual(f.resultado().falas, ['Oi.', 'Banana.']);
});

test('entradaAberta: o processo morre no turno que a mensagem do meio abriu, antes do result dela: ela volta em semResposta', async (t) => {
  const dir = pasta(t), lidas = [];
  let controle;
  const fimComFila = linha({ type: 'result', subtype: 'success', is_error: false, result: 'Primeira.', session_id: 's', queued_turn_count: 1 });
  // O primeiro turno responde; a mensagem do meio é lida (eco) depois do result dele, abre o segundo turno, e o claude cai.
  const roteiro = [{ esperarStdin: 'user' }, { escrever: linha({ type: 'assistant', message: { id: 'a', content: [{ type: 'text', text: 'Primeira.' }] } }) }, { escrever: fimComFila },
    { esperarStdin: 'user' }, { escrever: linha({ type: 'assistant', message: { id: 'b', content: [{ type: 'tool_use', id: 't', name: 'Read', input: {} }] } }) }, { sair: 1 }];
  const p = rodar({ bin: process.execPath, binArgs: [FALSO], cwd: dir, texto: 'pedido', sessao: 's', primeira: true, settings: {}, temSystemdRun: false, entradaAberta: true,
    env: { FALSO_CLAUDE: JSON.stringify({ roteiro }) }, aoControle: (c) => { controle = c; }, aoLida: (id) => lidas.push(id) });
  controle.enviar('e mais isto', 'id-1');
  const r = await p;
  assert.deepEqual(lidas, ['id-1'], 'o eco chegou');
  assert.deepEqual(r.semResposta, ['id-1'], 'mas nenhum result respondeu a ela');
  assert.equal(r.texto, 'Primeira.');
});

test('entradaAberta: a mensagem lida e respondida (ou lida dentro do turno) não volta em semResposta', async (t) => {
  const dir = pasta(t);
  let controle;
  const fimComFila = linha({ type: 'result', subtype: 'success', is_error: false, result: 'Primeira.', session_id: 's', queued_turn_count: 1 });
  const roteiro = [{ esperarStdin: 'user' }, { escrever: fimComFila }, { esperarStdin: 'user' }, { escrever: linha({ type: 'assistant', message: { id: 'b', content: [{ type: 'text', text: 'Segunda.' }] } }) }, { escrever: fimOk }];
  const p = rodar({ bin: process.execPath, binArgs: [FALSO], cwd: dir, texto: 'pedido', sessao: 's', primeira: true, settings: {}, temSystemdRun: false, entradaAberta: true,
    env: { FALSO_CLAUDE: JSON.stringify({ roteiro }) }, aoControle: (c) => { controle = c; } });
  controle.enviar('e mais isto', 'id-1');
  const r = await p;
  assert.equal(r.semResposta, undefined);
  assert.deepEqual(r.falas, ['Segunda.']);
});

test('entradaAberta: o eco casa pelo texto; eco que não é de nenhuma mandada não marca nada', async (t) => {
  const dir = pasta(t), lidas = [];
  let controle;
  const eco = (texto) => ({ escrever: linha({ type: 'user', message: { role: 'user', content: texto }, isReplay: true }) });
  // As duas do meio não passam por `esperarStdin` (que ecoa sozinho): o eco delas vem à mão, fora de ordem.
  const roteiro = [{ esperarStdin: 'user' }, eco('uma conversa antiga'), eco('segunda'), eco('primeira'), { escrever: fimOk }];
  const p = rodar({ bin: process.execPath, binArgs: [FALSO], cwd: dir, texto: 'pedido', sessao: 's', primeira: true, settings: {}, temSystemdRun: false, entradaAberta: true,
    env: { FALSO_CLAUDE: JSON.stringify({ roteiro }) }, aoControle: (c) => { controle = c; }, aoLida: (id) => lidas.push(id) });
  controle.enviar('primeira', 'id-1'); controle.enviar('segunda', 'id-2');
  await p;
  assert.deepEqual(lidas, ['id-2', 'id-1']);
});

test('entradaAberta: as que esperavam juntas no fim do turno voltam num eco só, e todas contam como lidas', async (t) => {
  const dir = pasta(t), lidas = [];
  let controle;
  const eco = (texto) => ({ escrever: linha({ type: 'user', message: { role: 'user', content: texto }, isReplay: true }) });
  const fim = linha({ type: 'result', subtype: 'success', is_error: false, result: 'Primeira.', session_id: 's', queued_turn_count: 1 });
  // Respostas de dois cartões de pergunta, com linha em branco dentro, e uma terceira que ficou para depois.
  const [a, b, c] = ['> Qual cor?\n\nverde', '> Quais textos?\n\n1, 2 e 3\n4 e 5', 'mais uma'];
  const roteiro = [{ esperarStdin: 'user' }, { escrever: fim }, eco(`${a}\n${b}`), { escrever: linha({ type: 'assistant', message: { id: 'b', content: [{ type: 'text', text: 'Segunda.' }] } }) }, { escrever: fimOk }];
  const p = rodar({ bin: process.execPath, binArgs: [FALSO], cwd: dir, texto: 'pedido', sessao: 's', primeira: true, settings: {}, temSystemdRun: false, entradaAberta: true,
    env: { FALSO_CLAUDE: JSON.stringify({ roteiro }) }, aoControle: (x) => { controle = x; }, aoLida: (id) => lidas.push(id) });
  controle.enviar(a, 'id-1'); controle.enviar(b, 'id-2'); controle.enviar(c, 'id-3');
  const r = await p;
  assert.deepEqual(lidas, ['id-1', 'id-2'], 'a terceira segue como não lida');
  assert.equal(r.semResposta, undefined);
});

// --- turno respondido com o processo ainda vivo (21 dez: a suíte em segundo plano segurou o claude até o tempoMax) ---
const chat = (dir, extra) => ({ bin: process.execPath, binArgs: [FALSO], cwd: dir, texto: 'pedido', sessao: 's', primeira: true, settings: {}, temSystemdRun: false, entradaAberta: true, ...extra });
const respondeu = [{ esperarStdin: 'user' }, { escrever: linha({ type: 'assistant', message: { id: 'a', content: [{ type: 'text', text: 'Pronto.' }] } }) },
  { escrever: linha({ type: 'result', subtype: 'success', is_error: false, result: 'Pronto.', session_id: 's', queued_turn_count: 0 }) }];

test('entradaAberta: o processo que não sai depois do último result para na folga e a resposta vai inteira', async (t) => {
  const dir = pasta(t), ini = Date.now();
  let morto = null;
  const r = await rodar(chat(dir, { esperaDoFechamento: 200, tempoMax: 4000, matar: (o) => { morto = o.filho; matarArvoreDoClaude(o); }, env: falso({ roteiro: respondeu, segurar: 20_000 }) }));
  assert.equal(r.texto, 'Pronto.');
  assert.ok(Date.now() - ini < 5000, 'não espera o processo sair sozinho');
  assert.ok(morto, 'a árvore foi parada');
});

test('entradaAberta: tempoMax depois do último result entrega a resposta; no meio do turno falha como antes', async (t) => {
  const dir = pasta(t);
  const r = await rodar(chat(dir, { tempoMax: 300, esperaDoFechamento: 10_000, env: falso({ roteiro: respondeu, segurar: 20_000 }) }));
  assert.equal(r.texto, 'Pronto.');
  const meio = [{ esperarStdin: 'user' }, { escrever: linha({ type: 'assistant', message: { id: 'a', content: [{ type: 'tool_use', id: 't', name: 'Bash', input: {} }] } }) }, { dormir: 20_000 }];
  await assert.rejects(rodar(chat(dir, { tempoMax: 300, esperaDoFechamento: 2000, env: falso({ roteiro: meio }) })), /passou do tempo máximo/);
});

test('rodar esteira: processo vivo depois do último result para na folga, chama parar uma vez e a etapa volta', async (t) => {
  const dir = pasta(t);
  let vezes = 0;
  const r = await rodar(base({ cwd: dir, esteira: true, esperaDoFechamento: 200, silencioMax: 4000, parar: () => { vezes++; }, env: falso({ roteiro: [{ esperarStdin: 'user' }, { escrever: RES('feito') }], segurar: 20_000 }) }));
  assert.equal(r.texto, 'feito');
  assert.equal(vezes, 1);
});

test('perguntar_ao_agente (MCP equipe): o passo diz a quem, o detalhe é o pedido e o caminho do chamado entra no fim', () => {
  const f = criarFluxo({ agora: () => 1000 });
  const ini = f.linha(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'e1', name: 'mcp__equipe__perguntar_ao_agente', input: { agente: ' ZQ-B ', pedido: 'quanto falta?' } }] } })).filter((e) => e.tipo === 'passo');
  assert.deepEqual(ini.map((e) => [e.rotulo, e.detalhe]), [['Perguntei ao ZQ-B', 'quanto falta?']]);
  const resposta = 'ZQ-B: 3 dias\n\n(Pelo caminho: ZQ-B perguntou ao ZQ-C.)';
  const fim = f.linha(JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'e1', content: [{ type: 'text', text: NOTA_DA_RESPOSTA + resposta }] }] } })).filter((e) => e.tipo === 'passo');
  assert.deepEqual(fim.map((e) => [e.rotulo, e.detalhe, e.saida]), [['Perguntei ao ZQ-B', 'quanto falta? · ZQ-B perguntou ao ZQ-C', resposta]]);
});

// Linhas do claude 2.1.355 (22 dez 2026): sessão retomada com tarefa em segundo plano que morreu com o processo anterior. Antes de
// ler o pedido ele abre um turno vazio para o aviso dela, com `result` próprio. Fechar ali matava o turno de verdade em 10 s.
const AVISO_DE_TAREFA = linha({ type: 'result', subtype: 'success', is_error: false, num_turns: 0, stop_reason: null, result: '', session_id: 's', queued_turn_count: 0, origin: { kind: 'task-notification' } });
for (const modo of ['esteira', 'entradaAberta']) test(`${modo}: o result do aviso de tarefa parada, antes do pedido ser lido, não encerra o turno`, async (t) => {
  const dir = pasta(t), registro = join(dir, 'r.jsonl'), eventos = [];
  const roteiro = [{ escrever: AVISO_DE_TAREFA }, { dormir: 100 }, { esperarStdin: 'user' }, { dormir: 900 }, { escrever: linha({ type: 'assistant', message: { id: 'b', content: [{ type: 'text', text: 'feito' }] } }) },
    { escrever: linha({ type: 'result', subtype: 'success', is_error: false, result: 'feito', session_id: 's', queued_turn_count: 0 }) }];
  const r = await rodar({ bin: process.execPath, binArgs: [FALSO], cwd: dir, texto: 'pedido', sessao: 's', primeira: false, settings: {}, temSystemdRun: false, [modo]: true, silencioMax: 5000, esperaDoFechamento: 300,
    env: { FALSO_CLAUDE: JSON.stringify({ roteiro, registro }) }, aoEvento: (e) => eventos.push(e) });
  assert.equal(r.texto, 'feito'); assert.equal(r.erro, null);
  assert.equal(JSON.parse(readFileSync(registro, 'utf8').trim()).fechou, true, 'fecha no result do pedido');
  assert.equal(eventos.filter((e) => e.tipo === 'resumo').length, 1, 'o aviso não vira um turno na tela');
});

test('o result do aviso de tarefa depois de o pedido ser lido conta como sempre', async (t) => {
  const dir = pasta(t);
  const r = await rodar({ bin: process.execPath, binArgs: [FALSO], cwd: dir, texto: 'pedido', sessao: 's', primeira: false, settings: {}, temSystemdRun: false, esteira: true, silencioMax: 3000, esperaDoFechamento: 300,
    env: { FALSO_CLAUDE: JSON.stringify({ roteiro: [{ esperarStdin: 'user' }, { escrever: AVISO_DE_TAREFA }] }) } });
  assert.equal(r.texto, '');
});

test('saída por sinal de fora vira frase de falta de memória; as outras seguem com o código', () => {
  for (const c of [137, 143, null]) assert.match(motivoDaSaida(c), /falta de memória/);
  assert.equal(motivoDaSaida(1), 'o claude saiu com código 1');
});
