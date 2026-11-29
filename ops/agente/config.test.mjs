import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { formasDoNumero, montarConfig } from "./config.mjs";
import { arquivoConexao, arquivoPessoas, pastaConexoes } from "../comum/caminhos.mjs";

const ana = { numero: "+5551300000001" };
const bia = { numero: "+5551300000002" };

function servidorBrain(pessoa) {
  return {
    command: "node",
    args: ["${BRAIN_WORKSPACE}/ops/empresa/brain-mcp.mjs"],
    env: { BRAIN_PESSOA: pessoa, BRAIN_RAIZ: "${BRAIN_WORKSPACE}", OPENCODE_API_KEY: "${OPENCODE_API_KEY}" },
  };
}

test("com ana e bia, a config é a que o modelo escrito à mão descrevia", () => {
  assert.deepEqual(montarConfig({ ana, bia }), {
    gateway: {
      mode: "local",
      bind: "loopback",
      port: 18789,
      auth: { mode: "token", token: "${OPENCLAW_GATEWAY_TOKEN}" },
    },
    models: { providers: { deepseek: { baseUrl: 'https://api.deepseek.com', api: 'openai-completions', models: [
      { id: 'deepseek-flash', name: 'DeepSeek V4.1 Flash (direto)', reasoning: true, input: ['text'], contextWindow: 400000, maxTokens: 384000, compat: { supportsUsageInStreaming: true, supportsReasoningEffort: true, maxTokensField: 'max_tokens' } },
    ] }, anthropic: { models: [
      { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', reasoning: true, input: ['text', 'image'], contextWindow: 200000, maxTokens: 128000, thinkingLevelMap: { off: null, minimal: null, low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' } },
      { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', reasoning: true, input: ['text', 'image'], contextWindow: 200000, maxTokens: 128000, thinkingLevelMap: { off: null, minimal: null, low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' } },
      { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', reasoning: true, input: ['text', 'image'], contextWindow: 200000, maxTokens: 128000, thinkingLevelMap: { off: null, minimal: null, low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' } },
    ] }, 'opencode-go': { baseUrl: 'https://opencode.ai/zen/go/v1', api: 'openai-completions', models: [
      { id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', reasoning: true, input: ['text'], contextWindow: 400000, maxTokens: 384000, compat: { supportsReasoningEffort: true, supportedReasoningEfforts: ['low', 'high', 'max'] } },
      { id: 'muse-spark-1.3-contributor', name: 'Muse Spark 1.3 Contributor', reasoning: true, input: ['text'], contextWindow: 256000, maxTokens: 64000, compat: { supportsReasoningEffort: true, supportedReasoningEfforts: ['minimal', 'low', 'medium', 'high', 'xhigh'] } },
      { id: 'mimo-v2.6-flash', name: 'MiMo V2.6 Flash', reasoning: true, input: ['text'], contextWindow: 256000, maxTokens: 64000 },
    ] } } },
    mcp: { sessionIdleTtlMs: 3_600_000, servers: { brain_ana: servidorBrain("ana"), brain_bia: servidorBrain("bia") } },
    tools: {
      toolSearch: { enabled: true, mode: "directory" },
      loopDetection: { enabled: true },
      web: {
        search: { enabled: true, provider: "parallel-free" },
        fetch: { enabled: true, ssrfPolicy: { dangerouslyAllowPrivateNetwork: false } },
      },
      media: {
        models: [{ provider: "groq", model: "whisper-large-v3-turbo", capabilities: ["audio"] }],
        audio: { enabled: true, language: "pt" },
      },
    },
    agents: {
      ownership: "explicit",
      defaults: {
        skills: [],
        model: {
          primary: "opencode-go/deepseek-v4.1-flash",
          fallbacks: ["deepseek/deepseek-flash"],
        },
        models: {
          'opencode-go/deepseek-v4.1-flash': { params: { thinking: 'max' } },
          'deepseek/deepseek-flash': { params: { thinking: 'max' } },
          'anthropic/claude-opus-5-5': { params: { thinking: 'medium' } },
          'anthropic/claude-sonnet-5-5': { params: { thinking: 'high' } },
          'anthropic/claude-haiku-5-5': { params: { thinking: 'medium' } },
          'opencode-go/muse-spark-1.3-contributor': { params: { thinking: 'medium' } },
          'opencode-go/mimo-v2.6-flash': { params: { thinking: 'off' } },
        },
        timeoutSeconds: 600,
        userTimezone: "America/Sao_Paulo",
        heartbeat: { every: "0m" },
      },
      entries: {
        ana: {
          workspace: "${BRAIN_WORKSPACE}/privado/ana",
          tools: {
            allow: ["read", "write", "edit", "web_search", "web_fetch", "brain_ana__*"],
            deny: ["exec", "process", "code_execution", "browser", "playwright__*", "brain_bia__*"],
            fs: { workspaceOnly: true },
          },
        },
        bia: {
          workspace: "${BRAIN_WORKSPACE}/privado/bia",
          tools: {
            allow: ["read", "write", "edit", "web_search", "web_fetch", "brain_bia__*"],
            deny: ["exec", "process", "code_execution", "browser", "playwright__*", "brain_ana__*"],
            fs: { workspaceOnly: true },
          },
        },
      },
    },
    bindings: [
      { agentId: "ana", match: { channel: "whatsapp", peer: { kind: "direct", id: "+5551300000001" } } },
      { agentId: "bia", match: { channel: "whatsapp", peer: { kind: "direct", id: "+5551300000002" } } },
    ],
    channels: {
      whatsapp: {
        dmPolicy: "allowlist",
        allowFrom: ["+5551300000001", "+5551300000002"],
        groupPolicy: "allowlist",
        mediaMaxMb: 50,
      },
    },
    session: {
      dmScope: "per-channel-peer",
      reset: { mode: "none" },
      resetByChannel: { whatsapp: { mode: "daily", atHour: 4, idleMinutes: 120 } },
    },
    hooks: { internal: { enabled: true, entries: { "session-memory": { enabled: true, messages: 15 } } } },
    skills: { workshop: { autonomous: { mode: "off" } } },
    plugins: {
      load: { paths: ["${BRAIN_WORKSPACE}/ops/agente/plugin"] },
      entries: {
        "memory-core": { config: { dreaming: { enabled: false } } },
        groq: { enabled: true },
        "brain-tetos": { enabled: true, hooks: { allowConversationAccess: true } },
        whatsapp: { enabled: true },
      },
    },
  });
});

test("a ordem não depende da ordem do registro", () => {
  const config = montarConfig({ bia, ana });
  assert.deepEqual(Object.keys(config.mcp.servers), ["brain_ana", "brain_bia"]);
  assert.deepEqual(Object.keys(config.agents.entries), ["ana", "bia"]);
  assert.deepEqual(config.bindings.map((b) => b.agentId), ["ana", "bia"]);
});

test("o navegador (Playwright) é do dono com token; sem token não entra, e os outros seguem negados", () => {
  assert.equal(montarConfig({ ana, bia }).mcp.servers.playwright, undefined);
  // Dono sem token: nada de servidor nem de placeholder vazio, que deixaria a config inválida.
  const sem = montarConfig({ ana, gustavo: { dono: true } });
  assert.equal(sem.mcp.servers.playwright, undefined);
  assert.ok(!JSON.stringify(sem).includes("PLAYWRIGHT_MCP_EXTENSION_TOKEN"));
  assert.ok(!sem.agents.entries.gustavo.tools.allow.includes("playwright__*"));
  assert.ok(sem.agents.entries.ana.tools.deny.includes("playwright__*"));
  // Token colado no painel: o adaptador lê o token do perfil; a config não carrega segredo.
  const config = montarConfig({ ana, gustavo: { dono: true } }, {}, undefined, { gustavo: "painel" });
  assert.deepEqual(config.mcp.servers.playwright, {
    command: "node",
    args: ["${BRAIN_WORKSPACE}/ops/conexoes/navegador-mcp.mjs"],
    env: { BRAIN_PESSOA: "gustavo", BRAIN_RAIZ: "${BRAIN_WORKSPACE}" },
  });
  assert.ok(config.agents.entries.gustavo.tools.allow.includes("playwright__*"));
  assert.ok(!config.agents.entries.gustavo.tools.deny.includes("playwright__*"));
  assert.ok(config.agents.entries.ana.tools.deny.includes("playwright__*"));
  // Token só no .env (reserva): a variável entra por referência, porque existe.
  assert.deepEqual(montarConfig({ gustavo: { dono: true } }, {}, undefined, { gustavo: "env" }).mcp.servers.playwright.env,
    { BRAIN_PESSOA: "gustavo", BRAIN_RAIZ: "${BRAIN_WORKSPACE}", PLAYWRIGHT_MCP_EXTENSION_TOKEN: "${PLAYWRIGHT_MCP_EXTENSION_TOKEN}" });
  // Token de quem não é dono não liga nada.
  assert.equal(montarConfig({ ana, gustavo: { dono: true } }, {}, undefined, { ana: "painel" }).mcp.servers.playwright, undefined);
});

test("a CLI liga o navegador quando o dono tem token no painel, e não o põe na config", () => {
  const r = mkdtempSync(join(tmpdir(), "config-"));
  mkdirSync(pastaConexoes(r), { recursive: true }); mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify({ gustavo: { dono: true } }));
  const env = { ...process.env }; delete env.PLAYWRIGHT_MCP_EXTENSION_TOKEN;
  const rodar = () => JSON.parse(execFileSync("node", [join(import.meta.dirname, "config.mjs"), "--raiz", r], { encoding: "utf8", env }));
  assert.equal(rodar().mcp.servers.playwright, undefined);
  writeFileSync(arquivoConexao(r, "navegador"), JSON.stringify({ tokens: { gustavo: "SEGREDO-123456" } }));
  const saida = rodar();
  assert.equal(saida.mcp.servers.playwright.env.BRAIN_PESSOA, "gustavo");
  assert.ok(!JSON.stringify(saida).includes("SEGREDO"));
});

test("com dono, o canal do WhatsApp inteiro tem dono e o número casa antes", () => {
  const config = montarConfig({ ana: { ...ana, dono: true }, bia: { numero: "+5511888888888" } });
  assert.deepEqual(config.bindings.map((b) => b.agentId), ["ana", "bia", "ana"]);
  assert.deepEqual(config.bindings.at(-1).match, { channel: "whatsapp", accountId: "default" });
});

test("pessoa sem número não ganha binding", () => {
  const config = montarConfig({ ana, bia: {} });
  assert.deepEqual(config.bindings.map((b) => b.agentId), ["ana"]);
  assert.ok(config.agents.entries.bia);
});

test("o WhatsApp só aceita os números do registro e nenhum grupo", () => {
  const config = montarConfig({ bia, ana, carla: {} });
  assert.deepEqual(config.channels, {
    whatsapp: { dmPolicy: "allowlist", allowFrom: [ana.numero, bia.numero], groupPolicy: "allowlist", mediaMaxMb: 50 },
  });
  // Lista de grupo ausente: com groupPolicy allowlist, nenhum grupo passa.
  assert.equal(config.channels.whatsapp.groupAllowFrom, undefined);
  assert.equal(config.channels.whatsapp.groups, undefined);
});

test("dono com número liga self-chat; grupos do dono viram groups e groupAllowFrom", () => {
  const jid = "120363000000000099@g.us";
  const dono = { numero: "+5551900000099", dono: true, grupos: [jid] };
  assert.deepEqual(montarConfig({ gustavo: dono }).channels, { whatsapp: {
    dmPolicy: "allowlist", allowFrom: ["+5551900000099", "+5551900000099"], groupPolicy: "allowlist", selfChatMode: true,
    groupAllowFrom: ["+5551900000099", "+5551900000099"], groups: { [jid]: { requireMention: false } }, mediaMaxMb: 50,
  } });
  const sem = montarConfig({ gustavo: { ...dono, grupos: undefined } }).channels.whatsapp;
  assert.equal(sem.selfChatMode, true);
  assert.equal(sem.groups, undefined);
  assert.equal(sem.groupAllowFrom, undefined);
  assert.equal(montarConfig({ ana }).channels.whatsapp.selfChatMode, undefined);
  assert.throws(() => montarConfig({ gustavo: { ...dono, grupos: ["abc"] } }), /grupos inválidos/);
  assert.throws(() => montarConfig({ gustavo: dono, ana: { ...ana, grupos: [jid] } }), /grupos só para o dono/);
});

test("sem ninguém com número, a config não declara o canal", () => {
  assert.equal("channels" in montarConfig({ ana: {}, gustavo: { dono: true } }), false);
  assert.equal("channels" in montarConfig({}), false);
});

test("número inválido, número repetido e slug inválido lançam", () => {
  assert.throws(() => montarConfig({ ana: { numero: "5551300000001" } }), /número/);
  assert.throws(() => montarConfig({ ana: { numero: "+0551900000001" } }), /número/);
  assert.throws(() => montarConfig({ ana: { numero: "+123" } }), /número/);
  assert.throws(() => montarConfig({ ana, bia: { numero: ana.numero } }), /número repetido: \+5551300000001/);
  assert.throws(() => montarConfig({ Ana: {} }), /nome inválido/);
  assert.throws(() => montarConfig({ ana: { ...ana, desenvolvedor: "sim" } }), /desenvolvedor deve ser booleano/);
  assert.doesNotThrow(() => montarConfig({ ana: { ...ana, desenvolvedor: true } }));
  assert.throws(() => montarConfig({ "1ana": {} }), /nome inválido/);
});

test("registro vazio devolve config válida sem pessoas", () => {
  const config = montarConfig({});
  assert.deepEqual(config.mcp.servers, {});
  assert.deepEqual(config.agents.entries, {});
  assert.deepEqual(config.bindings, []);
  assert.equal(config.gateway.port, 18789);
});

test("a CLI com --raiz imprime o JSON da config do registro daquela pasta", () => {
  const r = mkdtempSync(join(tmpdir(), "config-"));
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify({ ana }));
  const saida = execFileSync("node", [join(import.meta.dirname, "config.mjs"), "--raiz", r], { encoding: "utf8" });
  const config = JSON.parse(saida);
  assert.deepEqual(Object.keys(config.agents.entries), ["ana"]);
  assert.deepEqual(config, montarConfig({ ana }));
});

test("a CLI com registro inválido falha com código 1 e a mensagem em stderr", () => {
  const r = mkdtempSync(join(tmpdir(), "config-"));
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify({ ana: { numero: "123" } }));
  const res = spawnSync("node", [join(import.meta.dirname, "config.mjs"), "--raiz", r], { encoding: "utf8" });
  assert.equal(res.status, 1);
  assert.equal(res.stdout, "");
  assert.match(res.stderr, /número/);
});

test("o plugin dos tetos entra pela pasta do repo, ligado e com acesso ao gancho de resposta", () => {
  const cfg = montarConfig({});
  assert.deepEqual(cfg.plugins.load.paths, ["${BRAIN_WORKSPACE}/ops/agente/plugin"]);
  assert.deepEqual(cfg.plugins.entries["brain-tetos"], { enabled: true, hooks: { allowConversationAccess: true } });
  // A pasta que a config aponta existe e o id do manifesto é o da entrada.
  const manifesto = JSON.parse(readFileSync(new URL("plugin/openclaw.plugin.json", import.meta.url), "utf8"));
  assert.equal(manifesto.id, "brain-tetos");
  assert.equal(manifesto.activation.onStartup, true);
});

test("BRAVE_API_KEY no ambiente troca a pesquisa para Brave; browser fica negado a todos", () => {
  const antes = process.env.BRAVE_API_KEY;
  process.env.BRAVE_API_KEY = "x";
  try {
    const c = montarConfig({ ana, bia });
    assert.equal(c.tools.web.search.provider, "brave");
    for (const e of Object.values(c.agents.entries)) {
      assert.ok(e.tools.allow.includes("web_search") && e.tools.allow.includes("web_fetch"));
      assert.ok(e.tools.deny.includes("browser") && e.tools.deny.includes("playwright__*"));
    }
  } finally { if (antes === undefined) delete process.env.BRAVE_API_KEY; else process.env.BRAVE_API_KEY = antes; }
});

test("perfil reflexao: só com dono, lê e propõe pela própria entrada do brain, sem web, navegador, integração nem WhatsApp", () => {
  assert.equal(montarConfig({ ana, bia }).agents.entries.reflexao, undefined);
  const config = montarConfig({ ana, gustavo: { dono: true } }, {}, undefined, { gustavo: "painel" });
  assert.deepEqual(config.mcp.servers.brain_reflexao.env, { BRAIN_PESSOA: "reflexao", BRAIN_RAIZ: "${BRAIN_WORKSPACE}" });
  const r = config.agents.entries.reflexao;
  assert.equal(r.workspace, "${BRAIN_WORKSPACE}/privado/reflexao");
  assert.deepEqual(r.tools.allow, ["read", "brain_reflexao__*"]);
  for (const negada of ["write", "edit", "web_fetch", "playwright__*", "brain_gustavo__*", "brain_ana__*"]) assert.ok(r.tools.deny.includes(negada), negada);
  assert.deepEqual(montarConfig({ ana, gustavo: { dono: true } }).agents.entries.reflexao.tools.allow, ["read", "brain_reflexao__*"]);
  assert.ok(!config.bindings.some((b) => b.agentId === "reflexao"));
  assert.throws(() => montarConfig({ reflexao: { dono: true } }), /nome reservado/);
});

test("com dono, a reflexão é o agente do sistema: o `openclaw message send` exige um com vários agentes", () => {
  assert.deepEqual(montarConfig({ ana, gustavo: { dono: true } }).agents.defaults.systemAgent, { agentId: "reflexao" });
  assert.equal(montarConfig({ ana, bia }).agents.defaults.systemAgent, undefined);
});

test("exceção vigente dá a tool ao colaborador e tira o deny do servidor; vencida e de servidor desligado não entram", () => {
  const conexao = { linear: { url: "https://mcp.linear.app/mcp", login: "oauth", tools: ["list_issues"] } };
  const pessoas = {
    gustavo: { dono: true },
    ana: { liberado: [{ tool: "linear__create_issue", modo: "escrita", ate: "2026-12-31" }, { tool: "notion__search", modo: "leitura" }] },
    bia: { liberado: [{ tool: "linear__create_issue", modo: "escrita", ate: "2026-10-18" }] },
    caio: { liberado: [{ tool: "linear__create_issue", modo: "leitura" }] },
  };
  const agora = Date.parse("2026-10-19T15:00:00Z");
  const { entries } = montarConfig(pessoas, conexao, undefined, {}, agora).agents;
  assert.ok(entries.ana.tools.allow.includes("linear__create_issue"));
  assert.ok(!entries.ana.tools.deny.includes("linear__*"));
  // Servidor que não está ligado não ganha allow: a tool nem existe.
  assert.ok(!entries.ana.tools.allow.includes("notion__search"));
  // Vencida, ou de leitura sobre tool de escrita: o colaborador fica como sem exceção.
  for (const p of ["bia", "caio"]) {
    assert.ok(!entries[p].tools.allow.includes("linear__create_issue"), p);
    assert.ok(entries[p].tools.deny.includes("linear__*"), p);
  }
  // O dono segue com as tools da integração, sem mudança.
  assert.ok(entries.gustavo.tools.allow.includes("linear__list_issues"));
  // Um dia depois do fim, a de ana sai na próxima geração.
  const depois = montarConfig(pessoas, conexao, undefined, {}, Date.parse("2027-01-01T15:00:00Z")).agents.entries;
  assert.ok(depois.ana.tools.deny.includes("linear__*"));
});

test("celular brasileiro vale com e sem o nono dígito, no binding e na allowlist", () => {
  assert.deepEqual(formasDoNumero("+5551900000099"), ["+5551900000099", "+5551900000099"]);
  assert.deepEqual(formasDoNumero("+551130000001"), ["+551130000001"]);
  assert.deepEqual(formasDoNumero("+14155550100"), ["+14155550100"]);
  const config = montarConfig({ gustavo: { numero: "+5551900000099", dono: true } });
  assert.deepEqual(config.channels.whatsapp.allowFrom, ["+5551900000099", "+5551900000099"]);
  assert.deepEqual(config.bindings.map((b) => [b.agentId, b.match.peer?.id ?? "canal"]), [["gustavo", "+5551900000099"], ["gustavo", "+5551900000099"], ["gustavo", "canal"]]);
});

test("github_escrita: só entra com token e só para o dono; os outros e a reflexão ficam negados", () => {
  const ag = (g) => montarConfig({ ana, gustavo: { dono: true } }, {}, undefined, {}, Date.now(), g);
  assert.equal(ag(false).mcp.servers.github_escrita, undefined);
  assert.ok(!JSON.stringify(ag(false)).includes("github_escrita"));
  const c = ag(true);
  assert.deepEqual(c.mcp.servers.github_escrita, {
    command: "node",
    args: ["${BRAIN_WORKSPACE}/ops/conexoes/github-mcp.mjs"],
    env: { BRAIN_RAIZ: "${BRAIN_WORKSPACE}", GITHUB_TOKEN: "${GITHUB_TOKEN}" },
  });
  assert.ok(c.agents.entries.gustavo.tools.allow.includes("github_escrita__*"));
  assert.ok(c.agents.entries.ana.tools.deny.includes("github_escrita__*"));
  assert.ok(c.agents.entries.reflexao.tools.deny.includes("github_escrita__*"));
  assert.equal(montarConfig({ ana }, {}, undefined, {}, Date.now(), true).mcp.servers.github_escrita, undefined);
});

// Teto do turno: a chave que o OpenClaw lê é agents.defaults.timeoutSeconds.
const tetoDoTurno = (config) => config.agents.defaults.timeoutSeconds;

test("userTimezone é SP", () => assert.equal(montarConfig({ ana, bia }).agents.defaults.userTimezone, "America/Sao_Paulo"));
test("MCP parado fecha em 60 min", () => assert.equal(montarConfig({ ana, bia }).mcp.sessionIdleTtlMs, 3_600_000));
test("teto do turno 600 s", () => assert.equal(tetoDoTurno(montarConfig({ ana, bia })), 600));
test("a reserva é o DeepSeek direto, com o id que a API dele aceita", () => {
  const { model, models } = montarConfig({ ana, bia }).agents.defaults;
  assert.deepEqual(model.fallbacks, ["deepseek/deepseek-flash"]);
  assert.ok(models["deepseek/deepseek-flash"]);
});
