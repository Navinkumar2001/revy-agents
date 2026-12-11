import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { CATALOGO_MODELOS, MODELO_PADRAO, lerModelo, salvarModelo, validarModelo } from './modelo.mjs';
import { montarConfig } from './config.mjs';
import { arquivoModelo, arquivoPessoas } from '../comum/caminhos.mjs';
import { raizDoWorkspace } from "../comum/raizes.mjs";

test('a escolha do painel permanece na config após uma nova geração', t => {
  const raiz = mkdtempSync(join(tmpdir(), 'modelo-'));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  mkdirSync(dirname(arquivoPessoas(raiz)), { recursive: true });
  assert.equal(lerModelo(raiz).primary, 'opencode-go/deepseek-v4.1-flash');
  salvarModelo(raiz, { primary: 'anthropic/claude-sonnet-5-5', fallbacks: [] });
  assert.deepEqual(montarConfig({}, {}, lerModelo(raiz)).agents.defaults.model, { primary: 'anthropic/claude-sonnet-5-5', fallbacks: [] });
  assert.equal(readFileSync(arquivoModelo(raiz), 'utf8').includes('API_KEY'), false);
  writeFileSync(arquivoModelo(raiz), '{');
  assert.throws(() => lerModelo(raiz), /modelo/);
});

test('referências inválidas e campos de credenciais são recusados', () => {
  for (const v of [null, [], { primary: '../segredo', fallbacks: [] }, { primary: 'anthropic/a;touch x' }, { primary: 'anthropic/ok', apiKey: 'segredo' }, { primary: 'anthropic/ok', fallbacks: ['anthropic/ok'] }]) assert.throws(() => validarModelo(v));
  assert.deepEqual(validarModelo({ primary: 'anthropic/claude-sonnet-5-5', fallbacks: ['opencode-go/deepseek-v4.1-flash'] }), { primary: 'anthropic/claude-sonnet-5-5', fallbacks: ['opencode-go/deepseek-v4.1-flash'] });
});


test('só os seis modelos aprovados e seus esforços são aceitos', () => {
  for (const ref of ['deepseek/deepseek-v4.1-flash', 'anthropic/claude-haiku-4-5', 'opencode-go/qwen3.8-max']) assert.throws(() => validarModelo({ primary: ref, fallbacks: [] }));
  assert.throws(() => validarModelo({ primary: 'opencode-go/deepseek-v4.1-flash', fallbacks: ['anthropic/claude-haiku-4-5'] }));
  for (const thinking of [{ 'opencode-go/deepseek-v4.1-flash': 'medium' }, { 'opencode-go/mimo-v2.6-flash': 'high' }, { 'anthropic/claude-sonnet-5-5': 'ultra' }]) assert.throws(() => validarModelo({ primary: Object.keys(thinking)[0], fallbacks: [], thinking }));
});

test('esforço do principal e da reserva persistem fora do objeto nativo model', t => {
  const raiz = mkdtempSync(join(tmpdir(), 'modelo-esforco-'));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  mkdirSync(dirname(arquivoPessoas(raiz)), { recursive: true });
  salvarModelo(raiz, { primary: 'opencode-go/deepseek-v4.1-flash', fallbacks: ['anthropic/claude-sonnet-5-5'], thinking: { 'opencode-go/deepseek-v4.1-flash': 'max', 'anthropic/claude-sonnet-5-5': 'xhigh' } });
  const config = montarConfig({}, {}, lerModelo(raiz));
  assert.deepEqual(config.agents.defaults.model, { primary: 'opencode-go/deepseek-v4.1-flash', fallbacks: ['anthropic/claude-sonnet-5-5'] });
  assert.equal(config.agents.defaults.models['opencode-go/deepseek-v4.1-flash'].params.thinking, 'max');
  assert.equal(config.agents.defaults.models['anthropic/claude-sonnet-5-5'].params.thinking, 'xhigh');
  assert.ok(config.models.providers.anthropic.models.some(m => m.id === 'claude-sonnet-5-5'));
  assert.ok(config.models.providers.anthropic.models.some(m => m.id === 'claude-haiku-5-5'));
  const go = config.models.providers['opencode-go'];
  assert.ok(go.models.some(m => m.id === 'deepseek-v4.1-flash'));
  assert.equal(JSON.stringify(go).match(/apiKey|OPENCODE_API_KEY/), null);
});

test("os modelos do opencode-go declaram os esforços que o painel oferece; sem eles o OpenClaw troca o esforço por off e some o pensamento", () => {
  const go = CATALOGO_MODELOS.providers['opencode-go'].models;
  const deepseek = go.find(m => m.id === 'deepseek-v4.1-flash');
  assert.deepEqual(deepseek.compat, { supportsReasoningEffort: true, supportedReasoningEfforts: ['low', 'high', 'max'] });
  assert.deepEqual(go.find(m => m.id === 'muse-spark-1.3-contributor').compat.supportedReasoningEfforts, ['minimal', 'low', 'medium', 'high', 'xhigh']);
  // Raciocínio sempre ativo e sem ajuste: fica como o provedor manda.
  assert.equal(go.find(m => m.id === 'mimo-v2.6-flash').compat, undefined);
});

test("DeepSeek e MiMo do opencode-go recebem imagem; o Muse e o DeepSeek direto ficam só com texto", () => {
  const go = CATALOGO_MODELOS.providers['opencode-go'].models;
  const entrada = id => go.find(m => m.id === id).input;
  assert.deepEqual(entrada('deepseek-v4.1-flash'), ['text', 'image']);
  assert.deepEqual(entrada('mimo-v2.6-flash'), ['text', 'image']);
  assert.deepEqual(entrada('muse-spark-1.3-contributor'), ['text']);
  assert.deepEqual(CATALOGO_MODELOS.providers.deepseek.models.find(m => m.id === 'deepseek-flash').input, ['text']);
});

test('janela por modelo no catálogo (é o "quando compacta") e preço de entrada nas opções do painel, para o aviso de troca', async () => {
  const { opcoesDaConversa } = await import('./modelo.mjs'); const { PRECOS } = await import('../operacao/consumo.mjs');
  const todos = Object.values(CATALOGO_MODELOS.providers).flatMap(p => p.models);
  const janela = id => todos.find(m => m.id === id).contextWindow;
  assert.equal(janela('deepseek-v4.1-flash'), 400000);
  for (const id of ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']) assert.equal(janela(id), 200000);
  const opcoes = opcoesDaConversa({ OPENCODE_API_KEY: 'x', ANTHROPIC_API_KEY: 'y' }, PRECOS);
  const de = ref => { const { contexto, entrada } = opcoes.find(m => m.ref === ref); return { contexto, entrada }; };
  assert.deepEqual(de('opencode-go/deepseek-v4.1-flash'), { contexto: 400000, entrada: 0.15 });
  assert.deepEqual(de('anthropic/claude-sonnet-5-5'), { contexto: 200000, entrada: 2 });
  // Fora do seletor: continuam no catálogo, mas não são oferecidos para escolher.
  const refs = opcoes.map((m) => m.ref);
  assert.ok(!refs.includes('opencode-go/muse-spark-1.3-contributor'));
  assert.ok(!refs.includes('opencode-go/mimo-v2.6-flash'));
  // Sem preço na tabela: o aviso de troca sai sem valor em dólar.
  assert.equal(opcoesDaConversa({ OPENCODE_API_KEY: 'x' }, {}).find((m) => m.ref === 'opencode-go/deepseek-v4.1-flash').entrada, null);
});

test('o seletor da conversa esconde MiMo e Muse Spark e mantém DeepSeek e Claude Code', async () => {
  const { opcoesDaConversa } = await import('./modelo.mjs');
  const opcoes = opcoesDaConversa({ OPENCODE_API_KEY: 'x' }, {}, { claudeCode: true });
  assert.deepEqual(opcoes.map((m) => m.ref), ['opencode-go/deepseek-v4.1-flash', 'claude-code', 'claude-code-deepseek']);
});

test("a reserva padrão é o DeepSeek direto: a API dele chama o modelo de deepseek-flash e recusa o nome antigo", t => {
  const raiz = mkdtempSync(join(tmpdir(), "modelo-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  assert.deepEqual(MODELO_PADRAO.fallbacks, ["deepseek/deepseek-flash"]);
  assert.ok(!MODELO_PADRAO.fallbacks.includes("deepseek/deepseek-v4.1-flash"));
  assert.equal(lerModelo(raiz).primary, "opencode-go/deepseek-v4.1-flash");
  const arq = JSON.parse(readFileSync(join(raizDoWorkspace(), "config", "modelo.json"), "utf8"));
  assert.deepEqual(validarModelo(arq).fallbacks, [], "a VPS roda sem reserva: o DeepSeek direto saiu da config");
  const ds = CATALOGO_MODELOS.providers.deepseek.models.find(m => m.id === "deepseek-flash");
  assert.equal(ds.contextWindow, 400000);
});

test("Claude Code: opção só com claudeCode, fora de MODELOS e recusada pelo caminho do agente", async () => {
  const { opcoesDaConversa, escolhaDaConversa, CLAUDE_CODE, ehClaudeCode, MODELOS } = await import("./modelo.mjs");
  const env = { OPENCODE_API_KEY: "x" };
  assert.ok(!opcoesDaConversa(env, {}).some(m => m.ref === "claude-code"));
  const com = opcoesDaConversa(env, {}, { claudeCode: true });
  const cc = com.find(m => m.ref === "claude-code");
  assert.ok(cc.esforcos.includes("medium"));
  assert.ok(ehClaudeCode("claude-code") && !ehClaudeCode("anthropic/claude-opus-5-5"));
  assert.ok(!MODELOS.some(m => m.ref === CLAUDE_CODE.ref));
  assert.throws(() => escolhaDaConversa({ modelo: "claude-code" }, { ...env, CLAUDE_API_KEY: "k" }), /indispon/i);
});

test("Claude Code (DeepSeek): só com claudeCode e a chave do OpenCode, depois do Claude Code, sem expor base nem chave", async () => {
  const { opcoesDaConversa, escolhaDaConversa, CLAUDE_CODE_DEEPSEEK, PROVEDOR_CLAUDE_CODE_DEEPSEEK, ehClaudeCode, MODELOS } = await import("./modelo.mjs");
  const com = opcoesDaConversa({ OPENCODE_API_KEY: "x" }, { "opencode-go/deepseek-v4.1-flash": { entrada: 0.2 } }, { claudeCode: true });
  assert.deepEqual(com.slice(-2).map(m => m.ref), ["claude-code", "claude-code-deepseek"]);
  assert.equal(com.at(-1).nome, "Claude Code (DeepSeek)");
  assert.equal(com.at(-1).entrada, 0.2);
  assert.ok(!JSON.stringify(com).includes(PROVEDOR_CLAUDE_CODE_DEEPSEEK.baseUrl));
  assert.ok(!opcoesDaConversa({ OPENCODE_API_KEY: "  " }, {}, { claudeCode: true }).some(m => m.ref === CLAUDE_CODE_DEEPSEEK.ref));
  assert.ok(!opcoesDaConversa({ OPENCODE_API_KEY: "x" }, {}).some(m => m.ref === CLAUDE_CODE_DEEPSEEK.ref));
  assert.ok(ehClaudeCode("claude-code-deepseek"));
  assert.ok(!MODELOS.some(m => m.ref === CLAUDE_CODE_DEEPSEEK.ref));
  assert.throws(() => escolhaDaConversa({ modelo: "claude-code-deepseek" }, { OPENCODE_API_KEY: "x" }), /indispon/i);
});

test("modelo pelo conectado: um por provedor, na ordem da preferência", async () => {
  const { modeloDoConectado } = await import('./modelo.mjs');
  assert.equal(modeloDoConectado({}), null);
  assert.deepEqual(modeloDoConectado({ OPENCODE_API_KEY: 'x' }), { primary: 'opencode-go/deepseek-v4.1-flash', fallbacks: [] });
  assert.deepEqual(modeloDoConectado({ CLAUDE_API_KEY: 'x' }), { primary: 'anthropic/claude-sonnet-5-5', fallbacks: [] });
  assert.deepEqual(modeloDoConectado({ OPENCODE_API_KEY: 'x', ANTHROPIC_API_KEY: 'y', DEEPSEEK_API_KEY: 'z' }),
    { primary: 'opencode-go/deepseek-v4.1-flash', fallbacks: ['deepseek/deepseek-flash', 'anthropic/claude-sonnet-5-5'] });
  assert.doesNotThrow(() => validarModelo(modeloDoConectado({ OPENCODE_API_KEY: 'x', ANTHROPIC_API_KEY: 'y', DEEPSEEK_API_KEY: 'z' })));
});
test("padrão da conversa: o primeiro conectado; nenhum conectado pede para conectar", async () => {
  const { padraoDaConversa, escolhaDaConversa, CONECTE_UM_MODELO, PADRAO_CONVERSA } = await import('./modelo.mjs');
  assert.deepEqual(padraoDaConversa({ OPENCODE_API_KEY: 'x' }), PADRAO_CONVERSA);
  assert.deepEqual(padraoDaConversa({ ANTHROPIC_API_KEY: 'y' }), { modelo: 'anthropic/claude-sonnet-5-5', esforco: 'high' });
  assert.equal(padraoDaConversa({ ANTHROPIC_API_KEY: 'y' }, { semClaude: true }), null);
  assert.throws(() => escolhaDaConversa({}, {}), (e) => e.status === 503 && e.message === CONECTE_UM_MODELO);
});
test("credencial do primário: ok, nenhuma (o gateway sobe) ou falta a variável do escolhido", async (t) => {
  const { credencialDoPrimario } = await import('./modelo.mjs');
  const raiz = mkdtempSync(join(tmpdir(), 'cred-')); t.after(() => rmSync(raiz, { recursive: true, force: true }));
  assert.deepEqual(credencialDoPrimario(raiz, {}), { estado: 'nenhuma' });
  assert.deepEqual(credencialDoPrimario(raiz, { OPENCODE_API_KEY: 'x' }), { estado: 'ok' });
  salvarModelo(raiz, { primary: 'anthropic/claude-sonnet-5-5', fallbacks: [] });
  assert.deepEqual(credencialDoPrimario(raiz, { OPENCODE_API_KEY: 'x' }), { estado: 'falta', variavel: 'ANTHROPIC_API_KEY' });
  assert.deepEqual(credencialDoPrimario(raiz, { CLAUDE_API_KEY: 'x' }), { estado: 'ok' });
});
