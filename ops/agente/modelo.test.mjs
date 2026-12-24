import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { CATALOGO_MODELOS, MODELO_PADRAO, lerModelo, salvarModelo, validarModelo } from './modelo.mjs';
import { montarConfig } from './config.mjs';
import { arquivoModelo, arquivoPessoas } from '../comum/caminhos.mjs';

test('a escolha do painel permanece na config após uma nova geração', t => {
  const raiz = mkdtempSync(join(tmpdir(), 'modelo-'));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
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
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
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
  assert.deepEqual(de('anthropic/claude-sonnet-5-5'), { contexto: 200000, entrada: 2 }); // sem terminal, o Claude da chave da Anthropic
  // Fora do seletor: continuam no catálogo, mas não são oferecidos para escolher.
  const refs = opcoes.map((m) => m.ref);
  assert.ok(!refs.includes('opencode-go/muse-spark-1.3-contributor'));
  assert.ok(!refs.includes('opencode-go/mimo-v2.6-flash'));
  // Sem preço na tabela: o aviso de troca sai sem valor em dólar.
  assert.equal(opcoesDaConversa({ OPENCODE_API_KEY: 'x' }, {}).find((m) => m.ref === 'opencode-go/deepseek-v4.1-flash').entrada, null);
});

test('o seletor da conversa mostra só modelos (DeepSeek, Ember, Claude), sem MiMo, Muse Spark nem nome de motor', async () => {
  const { opcoesDaConversa, EMBER_ID } = await import('./modelo.mjs');
  const opcoes = opcoesDaConversa({ OPENCODE_API_KEY: 'x' }, {}, { claudeCode: true });
  assert.deepEqual(opcoes.map((m) => [m.ref, m.nome]), [['opencode-go/deepseek-v4.1-flash', 'DeepSeek'], [`opencode-go/${EMBER_ID}`, 'Ember'], ['claude-code', 'Claude']]);
  assert.ok(!/claude code|openclaw|motor/i.test(JSON.stringify(opcoes.map((m) => m.nome))));
  // O Ember sem chave do OpenCode some; o Claude sem terminal e sem chave da Anthropic também.
  assert.deepEqual(opcoesDaConversa({}, {}, { claudeCode: true }).map((m) => m.nome), ['Claude']);
  assert.deepEqual(opcoesDaConversa({ OPENCODE_API_KEY: ' ' }, {}).map((m) => m.nome), []);
  assert.deepEqual(opcoesDaConversa({ OPENCODE_API_KEY: 'x' }, {}).map((m) => m.nome), ['DeepSeek', 'Ember']);
});

test('Ember: id num lugar só, no catálogo do gateway como modelo próprio com janela de 400 mil (compacta lá) e só o esforço máximo', async () => {
  const { EMBER_ID, MODELOS, PROVEDOR_CLAUDE_CODE_EMBER } = await import('./modelo.mjs');
  assert.equal(PROVEDOR_CLAUDE_CODE_EMBER.modelo, EMBER_ID);
  assert.equal(MODELOS.find(m => m.ref === `opencode-go/${EMBER_ID}`).contexto, 400000);
  const ember = CATALOGO_MODELOS.providers['opencode-go'].models.find(m => m.id === EMBER_ID);
  assert.equal(ember.contextWindow, 400000);
  assert.deepEqual(ember.compat.supportedReasoningEfforts, ['max']);
  assert.doesNotThrow(() => validarModelo({ primary: `opencode-go/${EMBER_ID}`, fallbacks: [], thinking: { [`opencode-go/${EMBER_ID}`]: 'max' } }));
});

test("a reserva padrão é o DeepSeek direto: a API dele chama o modelo de deepseek-flash e recusa o nome antigo", t => {
  const raiz = mkdtempSync(join(tmpdir(), "modelo-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  assert.deepEqual(MODELO_PADRAO.fallbacks, ["deepseek/deepseek-flash"]);
  assert.ok(!MODELO_PADRAO.fallbacks.includes("deepseek/deepseek-v4.1-flash"));
  assert.equal(lerModelo(raiz).primary, "opencode-go/deepseek-v4.1-flash");
  // Config própria numa pasta temporária: o teste não lê o workspace de ninguém.
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "modelo.json"), JSON.stringify({ primary: "opencode-go/deepseek-v4.1-flash", fallbacks: [] }));
  assert.deepEqual(validarModelo(JSON.parse(readFileSync(join(raiz, "config", "modelo.json"), "utf8"))).fallbacks, [], "a VPS roda sem reserva: o DeepSeek direto saiu da config");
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

test("Claude Code com OpenCode Go (DeepSeek e Ember): refs só da esteira, fora do seletor da conversa, sem expor base nem chave", async () => {
  const { opcoesDaConversa, escolhaDaConversa, CLAUDE_CODE_DEEPSEEK, CLAUDE_CODE_EMBER, PROVEDORES_CLAUDE_CODE, PROVEDOR_CLAUDE_CODE_DEEPSEEK, ehClaudeCode, MODELOS } = await import("./modelo.mjs");
  const com = opcoesDaConversa({ OPENCODE_API_KEY: "x" }, { "opencode-go/deepseek-v4.1-flash": { entrada: 0.2 } }, { claudeCode: true });
  assert.equal(com[0].entrada, 0.2);
  assert.ok(!com.some(m => m.ref.startsWith("claude-code-")));
  assert.ok(!JSON.stringify(com).includes(PROVEDOR_CLAUDE_CODE_DEEPSEEK.baseUrl));
  assert.equal(PROVEDORES_CLAUDE_CODE[CLAUDE_CODE_DEEPSEEK.ref].janela, 400000);
  assert.ok(ehClaudeCode(CLAUDE_CODE_EMBER.ref));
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
test("no app de desktop o pedido para conectar um modelo aponta para o app, não para o terminal", async () => {
  const { escolhaDaConversa, conecteUmModelo, CONECTE_PELO_APP, CONECTE_UM_MODELO } = await import('./modelo.mjs');
  assert.equal(conecteUmModelo({ BRAIN_SUPERVISOR: 'desktop' }), CONECTE_PELO_APP);
  assert.equal(conecteUmModelo({}), CONECTE_UM_MODELO);
  assert.doesNotMatch(CONECTE_PELO_APP, /terminal|node /);
  assert.throws(() => escolhaDaConversa({}, { BRAIN_SUPERVISOR: 'desktop' }), (e) => e.message === CONECTE_PELO_APP);
});
test("credencial do primário: ok, nenhuma (o gateway sobe) ou falta a variável do escolhido", async (t) => {
  const { credencialDoPrimario } = await import('./modelo.mjs');
  const raiz = mkdtempSync(join(tmpdir(), 'cred-')); t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  assert.deepEqual(credencialDoPrimario(raiz, {}), { estado: 'nenhuma' });
  assert.deepEqual(credencialDoPrimario(raiz, { OPENCODE_API_KEY: 'x' }), { estado: 'ok' });
  salvarModelo(raiz, { primary: 'anthropic/claude-sonnet-5-5', fallbacks: [] });
  assert.deepEqual(credencialDoPrimario(raiz, { OPENCODE_API_KEY: 'x' }), { estado: 'falta', variavel: 'ANTHROPIC_API_KEY' });
  assert.deepEqual(credencialDoPrimario(raiz, { CLAUDE_API_KEY: 'x' }), { estado: 'ok' });
});

// O OpenClaw compacta perto do `contexto` declarado: nenhum modelo do catálogo passa do ponto único de compactação.
test('catálogo do OpenClaw: nenhuma janela declarada passa de JANELA_DE_COMPACTACAO (400 mil)', async () => {
  const { JANELA_DE_COMPACTACAO, MODELOS, janelaAteCompactar } = await import('./modelo.mjs');
  assert.equal(JANELA_DE_COMPACTACAO, 400000);
  for (const m of MODELOS) assert.ok(m.contexto <= JANELA_DE_COMPACTACAO, m.ref);
  for (const p of Object.values(CATALOGO_MODELOS.providers)) for (const m of p.models) assert.ok(m.contextWindow <= JANELA_DE_COMPACTACAO, m.id);
  assert.deepEqual([janelaAteCompactar(1000000), janelaAteCompactar(200000), janelaAteCompactar(null), janelaAteCompactar(0)], [400000, 200000, null, null]);
});
test("aviso do topo: só quando nenhum modelo do seletor roda; com o Claude Code logado não há aviso", async () => {
  const { avisoDeModelo, conecteUmModelo, CONECTE_PELO_APP, CONECTE_UM_MODELO, FALTA_CHAVE_PELO_APP, FALTA_CHAVE_DO_GATEWAY } = await import('./modelo.mjs');
  const desktop = { BRAIN_SUPERVISOR: 'desktop' };
  // Agente comum: qualquer chave do gateway ou o Claude Code logado bastam.
  assert.equal(avisoDeModelo(desktop), CONECTE_PELO_APP);
  assert.equal(avisoDeModelo({}), CONECTE_UM_MODELO);
  assert.equal(avisoDeModelo(desktop, { claudeCode: true }), null);
  assert.equal(avisoDeModelo({ ...desktop, OPENCODE_API_KEY: 'x' }), null);
  assert.equal(avisoDeModelo({ ANTHROPIC_API_KEY: 'x' }), null);
  // Desenvolvedor (só Claude Code): conta o login do Claude ou a chave do OpenCode; a do Claude pela API não roda nele.
  assert.equal(avisoDeModelo(desktop, { soClaudeCode: true }), CONECTE_PELO_APP);
  assert.equal(avisoDeModelo(desktop, { soClaudeCode: true, claudeCode: true }), null);
  assert.equal(avisoDeModelo({ ...desktop, OPENCODE_API_KEY: 'x' }, { soClaudeCode: true }), null);
  assert.equal(avisoDeModelo({ ANTHROPIC_API_KEY: 'x' }, { soClaudeCode: true }), CONECTE_UM_MODELO);
  // Turno do gateway sem chave com o Claude logado: o texto diz que falta só a chave do gateway.
  assert.equal(conecteUmModelo(desktop, { claudeCode: true }), FALTA_CHAVE_PELO_APP);
  assert.equal(conecteUmModelo({}, { claudeCode: true }), FALTA_CHAVE_DO_GATEWAY);
  assert.doesNotMatch(FALTA_CHAVE_PELO_APP, /terminal|node /);
});

// ---- um seletor só para todo agente (agentes iguais, decisão 6) ----
test('seletorDoTipo: todo tipo traz DeepSeek, Ember e Claude, nessa ordem, sem nome de motor; o que não roda vem avisado', async () => {
  const { seletorDoTipo, AVISO_SEM_CHAVE_DEEPSEEK, AVISO_SEM_CHAVE_DOS_DOIS, AVISO_SEM_CLAUDE } = await import('./modelo.mjs');
  for (const env of [{}, { OPENCODE_API_KEY: 'x' }, { DEEPSEEK_API_KEY: 'x' }, { ANTHROPIC_API_KEY: 'y' }]) for (const claudeCode of [true, false]) for (const tipo of ['comum', 'desenvolvedor', 'prospeccao']) {
    const { modelos } = seletorDoTipo(tipo, { env, claudeCode });
    assert.deepEqual(modelos.map((m) => m.nome), ['DeepSeek', 'Ember', 'Claude'], `${tipo} ${JSON.stringify(env)}`);
    assert.doesNotMatch(JSON.stringify(modelos.map(({ nome }) => nome)), /claude code|openclaw|opencode|gateway/i);
    // O aviso pode citar o OpenCode: é o nome do passo de Configurações onde a chave se liga.
    assert.doesNotMatch(JSON.stringify(modelos.map(({ aviso }) => aviso)), /claude code|openclaw|gateway/i);
    for (const m of modelos) {
      assert.equal(m.disponivel, !m.aviso, `${tipo} ${m.nome}: só quem não roda tem aviso`);
      assert.ok(m.esforcos.includes(m.padrao), 'o esforço padrão é um dos que ele aceita');
    }
  }
  // Sem chave nenhuma: DeepSeek e Ember levam o mesmo aviso, que diz que a chave é uma só (a tela o mostra uma vez), em todo
  // tipo; o Claude do comum sem Claude Code nem chave também avisa. Só o Ember sem chave: o aviso curto, só nele.
  for (const tipo of ['comum', 'desenvolvedor', 'prospeccao']) assert.deepEqual(seletorDoTipo(tipo, { env: {}, claudeCode: true }).modelos.slice(0, 2).map((m) => m.aviso), [AVISO_SEM_CHAVE_DOS_DOIS, AVISO_SEM_CHAVE_DOS_DOIS]);
  assert.deepEqual(seletorDoTipo('comum', { env: { DEEPSEEK_API_KEY: 'x' }, claudeCode: true }).modelos.slice(0, 2).map((m) => m.aviso), [null, AVISO_SEM_CHAVE_DEEPSEEK]);
  assert.match(AVISO_SEM_CHAVE_DOS_DOIS, /^DeepSeek e Ember usam a mesma chave\./);
  assert.equal(seletorDoTipo('comum', { env: {}, claudeCode: false }).modelos[2].aviso, AVISO_SEM_CLAUDE);
});

test('seletorDoTipo: os que rodam no comum são os de opcoesDaConversa; Desenvolvedor e Prospecção usam os refs da esteira e mudam só o marcado', async () => {
  const { seletorDoTipo, opcoesDaConversa, padraoDaConversa } = await import('./modelo.mjs');
  const { modelosDaEsteira } = await import('../esteira/config.mjs');
  for (const env of [{}, { OPENCODE_API_KEY: 'x' }, { DEEPSEEK_API_KEY: 'x', ANTHROPIC_API_KEY: 'y' }]) for (const claudeCode of [true, false]) {
    const comum = seletorDoTipo('comum', { env, claudeCode });
    assert.deepEqual(comum.modelos.filter((m) => m.disponivel).map((m) => m.ref), opcoesDaConversa(env, {}, { claudeCode }).map((m) => m.ref), 'a rota por modelo não muda');
    const primeiro = comum.modelos.find((m) => m.disponivel);
    assert.deepEqual(comum.padrao, padraoDaConversa(env) ?? (primeiro ? { modelo: primeiro.ref, esforco: primeiro.padrao } : null));
    const dev = seletorDoTipo('desenvolvedor', { env, claudeCode }), pro = seletorDoTipo('prospeccao', { env, claudeCode });
    assert.deepEqual(dev.modelos.map((m) => m.ref), ['claude-code-deepseek', 'claude-code-ember', 'claude-code']);
    assert.deepEqual(dev.modelos.filter((m) => m.disponivel).map(({ ref, nome, esforcos, padrao }) => ({ ref, nome, esforcos, padrao })), modelosDaEsteira(env), 'o Novo pedido grava o mesmo valor de antes');
    assert.deepEqual(pro.modelos, dev.modelos);
    assert.equal(dev.padrao.modelo, 'claude-code', 'o card abre no Claude, como a esteira');
    assert.equal(pro.padrao.modelo, env.OPENCODE_API_KEY ? 'claude-code-deepseek' : 'claude-code', 'a Prospecção abre no DeepSeek quando ele roda');
  }
});

test('seletoresDosTipos: um seletor por tipo, e tipo desconhecido não existe (a tela cai no comum)', async () => {
  const { seletoresDosTipos } = await import('./modelo.mjs');
  assert.deepEqual(Object.keys(seletoresDosTipos({ env: {}, claudeCode: true })), ['comum', 'desenvolvedor', 'prospeccao']);
});

test('versaoDoClaude: o Claude da assinatura com e sem versão; alias solto de card antigo, outro modelo e versão inventada são null', async () => {
  const { versaoDoClaude, ehClaudeCode } = await import('./modelo.mjs');
  assert.deepEqual(versaoDoClaude('claude-code'), { versao: null });
  for (const v of ['opus', 'sonnet', 'haiku', 'fable']) {
    assert.deepEqual(versaoDoClaude(`claude-code:${v}`), { versao: v });
    assert.ok(ehClaudeCode(`claude-code:${v}`), v);
    assert.equal(versaoDoClaude(v), null, 'card antigo');
  }
  for (const ref of ['claude-code:', 'claude-code:gpt-5', 'claude-code:Opus', 'claude-code:opus ', 'claude-code:--model', 'claude-code-deepseek', 'claude-code-ember', 'anthropic/claude-opus-5-5', null, undefined, 3, {}]) assert.equal(versaoDoClaude(ref), null, String(ref));
  assert.equal(ehClaudeCode('claude-code:gpt-5'), false);
});

test('seletorDoTipo: o Claude da assinatura leva as quatro versões e a de fábrica (BRAIN_CLAUDE_MODELO); os outros modelos e o Claude por chave, não', async () => {
  const { seletorDoTipo } = await import('./modelo.mjs');
  const VERSOES = [{ ref: 'claude-code:opus', nome: 'Opus' }, { ref: 'claude-code:sonnet', nome: 'Sonnet' }, { ref: 'claude-code:haiku', nome: 'Haiku' }, { ref: 'claude-code:fable', nome: 'Fable' }];
  for (const tipo of ['comum', 'desenvolvedor', 'prospeccao']) {
    const claudeCom = (env) => seletorDoTipo(tipo, { env: { OPENCODE_API_KEY: 'x', ...env }, claudeCode: true }).modelos;
    const [deepseek, ember, claude] = claudeCom({});
    assert.deepEqual(claude.versoes, VERSOES, tipo);
    assert.equal(claude.versaoPadrao, 'claude-code:opus');
    for (const m of [deepseek, ember]) assert.equal('versoes' in m, false, `${tipo} ${m.nome}`);
    assert.equal(claudeCom({ BRAIN_CLAUDE_MODELO: 'sonnet' })[2].versaoPadrao, 'claude-code:sonnet');
    for (const fora of ['conta', 'claude-opus-5-5']) assert.equal(claudeCom({ BRAIN_CLAUDE_MODELO: fora })[2].versaoPadrao, null, fora);
  }
  // Sem a assinatura, o Claude do agente comum roda pela chave: nada de versão.
  assert.equal('versoes' in seletorDoTipo('comum', { env: { ANTHROPIC_API_KEY: 'y' }, claudeCode: false }).modelos[2], false);
});
