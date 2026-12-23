import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PRAZO_MCP_MS, agentesComBot, agentesParaConfig, montarConfig, pessoasComTokenDoTimesheet, INSTRUCOES_VOZ, MODELO_VOZ, VOZ_PADRAO, negarServidoresSemUso, nomesDeServidorNoOpenclaw } from "./config.mjs";
import { itemNoOpenclaw, nomeDaToolNoOpenclaw } from "./nomes-openclaw.mjs";
import { formasDoNumero } from "../canal/whatsapp.mjs";
import { lerAgentes } from "./agentes.mjs";
import { origensBloqueadas } from "../claude-code/navegadores.mjs";
import { conexoesDaEntrada } from "../conexoes/conexoes-da-entrada.mjs";
import { PERFIL_REFLEXAO } from "../pessoas/pessoa-base.mjs";
import { arquivoConexao, arquivoPessoas, pastaConexoes } from "../comum/caminhos.mjs";

const ana = { telegram: { id: 1000000001 } };
const bia = { telegram: { id: 1000000002 } };
const GRUPO_BRAIN = -1001234567890;
const gustavo = { dono: true, telegram: { id: 1000000009, grupo: GRUPO_BRAIN, topicos: { rotinas: 2, alertas: 3 } } };

function servidorBrain(pessoa) {
  return {
    command: "node",
    args: ["${BRAIN_MOTOR}/ops/empresa/brain-mcp.mjs"],
    env: { BRAIN_PESSOA: pessoa, BRAIN_RAIZ: "${BRAIN_WORKSPACE}", OPENCODE_API_KEY: "${OPENCODE_API_KEY}" },
    requestTimeoutMs: PRAZO_MCP_MS,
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
      { id: 'deepseek-flash', name: 'DeepSeek V4.1 Flash 1214 (direto)', reasoning: true, input: ['text'], contextWindow: 400000, maxTokens: 384000, compat: { supportsUsageInStreaming: true, supportsReasoningEffort: true, maxTokensField: 'max_tokens' } },
    ] }, anthropic: { models: [
      { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', reasoning: true, input: ['text', 'image'], contextWindow: 200000, maxTokens: 128000, thinkingLevelMap: { off: null, minimal: null, low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' } },
      { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', reasoning: true, input: ['text', 'image'], contextWindow: 200000, maxTokens: 128000, thinkingLevelMap: { off: null, minimal: null, low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' } },
      { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', reasoning: true, input: ['text', 'image'], contextWindow: 200000, maxTokens: 128000, thinkingLevelMap: { off: null, minimal: null, low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' } },
    ] }, 'opencode-go': { baseUrl: 'https://opencode.ai/zen/go/v1', api: 'openai-completions', models: [
      { id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash 1214', reasoning: true, input: ['text', 'image'], contextWindow: 400000, maxTokens: 384000, compat: { supportsReasoningEffort: true, supportedReasoningEfforts: ['low', 'high', 'max'] } },
      { id: 'muse-ember-1.1', name: 'Muse Ember 1.1', reasoning: true, input: ['text'], contextWindow: 400000, maxTokens: 64000, compat: { supportsReasoningEffort: true, supportedReasoningEfforts: ['max'] } },
      { id: 'muse-spark-1.3-contributor', name: 'Muse Spark 1.3 Contributor', reasoning: true, input: ['text'], contextWindow: 256000, maxTokens: 64000, compat: { supportsReasoningEffort: true, supportedReasoningEfforts: ['minimal', 'low', 'medium', 'high', 'xhigh'] } },
      { id: 'mimo-v2.6-flash', name: 'MiMo V2.6 Flash', reasoning: true, input: ['text', 'image'], contextWindow: 256000, maxTokens: 64000 },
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
          'opencode-go/muse-ember-1.1': { params: { thinking: 'max' } },
          'opencode-go/muse-spark-1.3-contributor': { params: { thinking: 'medium' } },
          'opencode-go/mimo-v2.6-flash': { params: { thinking: 'off' } },
        },
        timeoutSeconds: 600,
        userTimezone: "America/Sao_Paulo",
        heartbeat: { every: "0m", target: "none" },
      },
      entries: {
        ana: {
          workspace: "${BRAIN_WORKSPACE}/privado/ana",
          tools: {
            allow: ["read", "write", "edit", "web_search", "web_fetch", "brain_ana__*"],
            deny: ["exec", "process", "code_execution", "browser", "playwright__*", "sessions_spawn", "agents_wait", "sessions_yield", "brain_bia__*", "brain_ana__aprender"],
            fs: { workspaceOnly: true },
            codeMode: false,
          },
        },
        bia: {
          workspace: "${BRAIN_WORKSPACE}/privado/bia",
          tools: {
            allow: ["read", "write", "edit", "web_search", "web_fetch", "brain_bia__*"],
            deny: ["exec", "process", "code_execution", "browser", "playwright__*", "sessions_spawn", "agents_wait", "sessions_yield", "brain_ana__*", "brain_bia__aprender"],
            fs: { workspaceOnly: true },
            codeMode: false,
          },
        },
      },
    },
    bindings: [
      { agentId: "ana", match: { channel: "telegram", peer: { kind: "direct", id: "1000000001" } } },
      { agentId: "bia", match: { channel: "telegram", peer: { kind: "direct", id: "1000000002" } } },
    ],
    session: {
      dmScope: "per-channel-peer",
      reset: { mode: "none" },
      resetByChannel: { telegram: { mode: "daily", atHour: 4, idleMinutes: 120 } },
    },
    hooks: { internal: { enabled: true, entries: { "session-memory": { enabled: true, messages: 15 } } } },
    skills: { workshop: { autonomous: { mode: "off" } }, load: { extraDirs: ["${BRAIN_MOTOR}/vendor/superpowers/skills"] } },
    plugins: {
      load: { paths: ["${BRAIN_MOTOR}/ops/agente/plugin"] },
      entries: {
        "memory-core": { config: { dreaming: { enabled: false } } },
        groq: { enabled: true },
        "brain-tetos": { enabled: true, hooks: { allowConversationAccess: true } },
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
    args: ["${BRAIN_MOTOR}/ops/conexoes/navegador-mcp.mjs", "--blocked-origins", origensBloqueadas({})],
    env: { BRAIN_PESSOA: "gustavo", BRAIN_RAIZ: "${BRAIN_WORKSPACE}" },
    requestTimeoutMs: PRAZO_MCP_MS,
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

test("navegador em modo perfil: sem token na config, só BRAIN_NAVEGADOR (e o perfil, se houver) por referência", () => {
  const dono = { gustavo: { dono: true } };
  const base = { BRAIN_PESSOA: "gustavo", BRAIN_RAIZ: "${BRAIN_WORKSPACE}", BRAIN_NAVEGADOR: "${BRAIN_NAVEGADOR}" };
  const sem = montarConfig(dono, {}, undefined, { gustavo: "perfil" });
  assert.deepEqual(sem.mcp.servers.playwright.env, base);
  assert.ok(!JSON.stringify(sem).includes("PLAYWRIGHT_MCP_EXTENSION_TOKEN"));
  assert.ok(sem.agents.entries.gustavo.tools.allow.includes("playwright__*"));
  const com = montarConfig(dono, {}, undefined, { gustavo: "perfil" }, Date.now(), true);
  assert.deepEqual(com.mcp.servers.playwright.env, { ...base, BRAIN_NAVEGADOR_PERFIL: "${BRAIN_NAVEGADOR_PERFIL}" });
  // O modo extensão de hoje não ganha nenhuma das duas.
  assert.ok(!JSON.stringify(montarConfig(dono, {}, undefined, { gustavo: "painel" }, Date.now(), true)).includes("BRAIN_NAVEGADOR"));
});

test("navegador do app de desktop ('local'): o adaptador com as origens bloqueadas, sem token, perfil e Chromium por referência", () => {
  const dono = { lia: { dono: true } };
  const bloqueadas = "http://127.0.0.1:8790;http://localhost:8790;http://127.0.0.1:18802;http://localhost:18802";
  const sem = montarConfig({ ana, ...dono }, {}, undefined, { lia: "local" }, Date.now(), false, {}, [], {}, false, true, {}, [], [], { bloqueadas });
  assert.deepEqual(sem.mcp.servers.playwright, {
    command: "node",
    args: ["${BRAIN_MOTOR}/ops/conexoes/navegador-mcp.mjs", "--blocked-origins", bloqueadas],
    env: { BRAIN_PESSOA: "lia", BRAIN_RAIZ: "${BRAIN_WORKSPACE}", BRAIN_NAVEGADOR: "local" },
    requestTimeoutMs: PRAZO_MCP_MS,
  });
  assert.ok(!JSON.stringify(sem).includes("PLAYWRIGHT_MCP_EXTENSION_TOKEN"));
  // A regra de quem navega não muda: o dono tem, o colaborador segue negado.
  assert.ok(sem.agents.entries.lia.tools.allow.includes("playwright__*"));
  assert.ok(sem.agents.entries.ana.tools.deny.includes("playwright__*"));
  const com = montarConfig(dono, {}, undefined, { lia: "local" }, Date.now(), true, {}, [], {}, false, true, {}, [], [], { bloqueadas, comNavegadores: true });
  assert.deepEqual(com.mcp.servers.playwright.env, { BRAIN_PESSOA: "lia", BRAIN_RAIZ: "${BRAIN_WORKSPACE}", BRAIN_NAVEGADOR: "local", BRAIN_NAVEGADOR_PERFIL: "${BRAIN_NAVEGADOR_PERFIL}", PLAYWRIGHT_BROWSERS_PATH: "${PLAYWRIGHT_BROWSERS_PATH}" });
  // No container, o Chromium do serviço: as mesmas origens bloqueadas, porque ele roda ao lado do painel.
  const servico = montarConfig(dono, {}, undefined, { lia: "servico" }, Date.now(), false, {}, [], {}, false, true, {}, [], [], { bloqueadas }).mcp.servers.playwright;
  assert.deepEqual(servico.args.slice(1), ["--blocked-origins", bloqueadas]);
  assert.deepEqual(servico.env, { BRAIN_PESSOA: "lia", BRAIN_RAIZ: "${BRAIN_WORKSPACE}", BRAIN_NAVEGADOR: "servico" });
  // E no Chrome da pessoa, onde ela está com o painel aberto.
  for (const modo of ["env", "painel", "perfil"]) assert.deepEqual(montarConfig(dono, {}, undefined, { lia: modo }, Date.now(), false, {}, [], {}, false, true, {}, [], [], { bloqueadas }).mcp.servers.playwright.args.slice(1), ["--blocked-origins", bloqueadas], modo);
  // Sem opcoes.bloqueadas, valem as portas padrão do painel e do gateway: o adaptador local nunca sobe sem lista.
  const padrao = montarConfig(dono, {}, undefined, { lia: "local" }).mcp.servers.playwright.args;
  assert.ok(padrao[2].split(";").includes("http://127.0.0.1:8787"));
});

test("a CLI no app de desktop (BRAIN_SUPERVISOR=desktop) liga o navegador do app sem token, com as portas do ambiente bloqueadas", () => {
  const r = mkdtempSync(join(tmpdir(), "config-"));
  mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify({ lia: { dono: true }, ana: {} }));
  const env = { ...process.env, BRAIN_SUPERVISOR: "desktop", PAINEL_PORT: "8790", BRAIN_GATEWAY_PORTA: "18802", PLAYWRIGHT_BROWSERS_PATH: join(tmpdir(), "navegadores") };
  for (const k of ["PLAYWRIGHT_MCP_EXTENSION_TOKEN", "BRAIN_NAVEGADOR", "BRAIN_NAVEGADOR_PERFIL"]) delete env[k];
  const saida = JSON.parse(execFileSync("node", [join(import.meta.dirname, "config.mjs"), "--raiz", r], { encoding: "utf8", env }));
  const pw = saida.mcp.servers.playwright;
  assert.equal(pw.env.BRAIN_NAVEGADOR, "local");
  assert.equal(pw.env.PLAYWRIGHT_BROWSERS_PATH, "${PLAYWRIGHT_BROWSERS_PATH}");
  const lista = pw.args[pw.args.indexOf("--blocked-origins") + 1].split(";");
  for (const o of ["http://127.0.0.1:8790", "http://localhost:8790", "http://[::1]:8790", "http://127.0.0.1:18802", "http://localhost:18802"]) assert.ok(lista.includes(o), o);
  assert.ok(saida.agents.entries.lia.tools.allow.includes("playwright__*"));
  assert.ok(saida.agents.entries.ana.tools.deny.includes("playwright__*"));
});

test("a CLI liga o navegador quando o dono tem token no painel, e não o põe na config", () => {
  const r = mkdtempSync(join(tmpdir(), "config-"));
  mkdirSync(pastaConexoes(r), { recursive: true }); mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify({ gustavo: { dono: true } }));
  const env = { ...process.env }; delete env.PLAYWRIGHT_MCP_EXTENSION_TOKEN; delete env.BRAIN_NAVEGADOR;
  const rodar = () => JSON.parse(execFileSync("node", [join(import.meta.dirname, "config.mjs"), "--raiz", r], { encoding: "utf8", env }));
  assert.equal(rodar().mcp.servers.playwright, undefined);
  writeFileSync(arquivoConexao(r, "navegador"), JSON.stringify({ tokens: { gustavo: "SEGREDO-123456" } }));
  const saida = rodar();
  assert.equal(saida.mcp.servers.playwright.env.BRAIN_PESSOA, "gustavo");
  assert.ok(!JSON.stringify(saida).includes("SEGREDO"));
});

test("com dono, o canal do Telegram inteiro tem dono e o id casa antes", () => {
  const config = montarConfig({ ana: { ...ana, dono: true }, bia });
  assert.deepEqual(config.bindings.map((b) => b.agentId), ["ana", "bia", "ana"]);
  assert.deepEqual(config.bindings.at(-1).match, { channel: "telegram", accountId: "default" });
});

test("pessoa sem Telegram não ganha binding", () => {
  const config = montarConfig({ ana, bia: {} });
  assert.deepEqual(config.bindings.map((b) => b.agentId), ["ana"]);
  assert.ok(config.agents.entries.bia);
});

test("só o dono fala no privado", () => {
  const t = montarConfig({ gustavo }).channels.telegram;
  assert.equal(t.dmPolicy, "allowlist");
  assert.deepEqual(t.allowFrom, [String(gustavo.telegram.id)]);
  assert.equal(t.botToken, "${TELEGRAM_BOT_TOKEN}");
});

test("colaborador com Telegram não entra no allowFrom: o bot responde só ao dono", () => {
  const config = montarConfig({ gustavo, ana });
  assert.deepEqual(config.channels.telegram.allowFrom, [String(gustavo.telegram.id)]);
  assert.deepEqual(config.commands, { ownerAllowFrom: [`telegram:${gustavo.telegram.id}`] });
  // Sem dono com Telegram não há canal: allowlist vazia o OpenClaw recusa, e não há a quem responder.
  const semDono = montarConfig({ ana, bia });
  assert.equal(semDono.channels, undefined);
  assert.equal(semDono.commands, undefined);
  assert.equal(montarConfig({ gustavo: { dono: true, telegram: null }, ana }).channels, undefined);
});

test("Code Mode: colaborador sai com codeMode desligado (executor Node roda no host), dono fica sem a chave", () => {
  const entries = montarConfig({ gustavo, ana }).agents.entries;
  assert.equal(entries.ana.tools.codeMode, false);
  assert.ok(!("codeMode" in entries.gustavo.tools));
});

test("só o grupo Brain existe e ele não conversa", () => {
  const t = montarConfig({ gustavo }).channels.telegram;
  assert.deepEqual(Object.keys(t.groups), [String(GRUPO_BRAIN)]);
  assert.equal(t.groups[String(GRUPO_BRAIN)].enabled, false);
  assert.equal(t.groupPolicy, "allowlist");
  // Sem grupo: nenhum grupo passa (allowlist sem lista).
  assert.equal(montarConfig({ gustavo: { ...gustavo, telegram: { id: 1000000009 } } }).channels.telegram.groups, undefined);
});

test("sem whatsapp em lugar nenhum", () => assert.ok(!JSON.stringify(montarConfig({ gustavo, ana })).toLowerCase().includes("whatsapp")));

// ---- WhatsApp (peça 3 da fase 2): só com o módulo ligado e alguém com número ----
const AGORA = Date.UTC(2026, 11, 4);
const zapOn = { whatsapp: true };
const chamar = (pessoas, modulos = zapOn) => montarConfig(pessoas, {}, undefined, {}, AGORA, false, {}, [], modulos);
const zap = { gustavo: { ...gustavo, numero: "+5551900000001" }, ana: { ...ana, numero: "+5551900000002" } };

// Fixa o que já existe: sem o módulo, número no registro não muda a config.
test("whatsapp desligado com números no registro: config igual à de hoje", () => {
  const hoje = montarConfig(zap, {}, undefined, {}, AGORA, false, {}, [], { pessoas: true });
  assert.ok(!JSON.stringify(hoje).toLowerCase().includes("whatsapp"));
  assert.deepEqual(chamar(zap, {}), chamar({ gustavo: zap.gustavo, ana: zap.ana }, { whatsapp: false }));
});

// Fixa o que já existe: sem ninguém com número, o módulo ligado não muda a config.
test("whatsapp ligado sem ninguém com número: igual a desligado", () => {
  assert.deepEqual(chamar({ gustavo, ana }), chamar({ gustavo, ana }, {}));
  assert.equal(JSON.stringify(chamar({ gustavo, ana })), JSON.stringify(chamar({ gustavo, ana }, {})));
});

test("whatsapp ligado: Telegram, comandos e bindings do Telegram ficam iguais; o WhatsApp entra depois", () => {
  const sem = chamar(zap, {});
  const com = chamar(zap);
  assert.deepEqual(com.channels.telegram, sem.channels.telegram);
  assert.deepEqual(com.commands, sem.commands);
  assert.deepEqual(com.bindings.slice(0, sem.bindings.length), sem.bindings);
  assert.deepEqual(com.plugins.entries.whatsapp, { enabled: true });
  assert.deepEqual(com.session.resetByChannel.whatsapp, { mode: "daily", atHour: 4, idleMinutes: 120 });
  assert.deepEqual(com.session.resetByChannel.telegram, sem.session.resetByChannel.telegram);
  assert.deepEqual(com.messages, { ackReaction: "👀", ackReactionScope: "direct", statusReactions: { enabled: true }, queue: { mode: "collect" } });
});

test("com dono, o canal do WhatsApp inteiro tem dono e o número casa antes", () => {
  const config = chamar({ ana: { dono: true, numero: "+5551900000001" }, bia: { numero: "+5511900000002" } });
  assert.deepEqual(config.bindings.map((b) => b.agentId), ["ana", "ana", "bia", "bia", "ana"]);
  assert.deepEqual(config.bindings.at(-1).match, { channel: "whatsapp", accountId: "default" });
});

test("o dono fala pelo Telegram: com os dois canais, o binding de dono de cada um vem no fim da sua parte", () => {
  const config = chamar(zap);
  const canais = config.bindings.map((b) => [b.agentId, b.match.channel, b.match.accountId ?? "peer"]);
  assert.deepEqual(canais.filter(([, c]) => c === "telegram"), [["ana", "telegram", "peer"], ["gustavo", "telegram", "peer"], ["gustavo", "telegram", "default"]]);
  assert.deepEqual(canais.slice(-1), [["gustavo", "whatsapp", "default"]]);
});

test("pessoa sem número não ganha binding do WhatsApp", () => {
  const config = chamar({ ana: { ...ana, numero: "+5551900000001" }, bia });
  assert.deepEqual(config.bindings.filter((b) => b.match.channel === "whatsapp").map((b) => b.agentId), ["ana", "ana"]);
  assert.ok(config.agents.entries.bia);
});

test("o WhatsApp só aceita os números do registro e nenhum grupo", () => {
  const config = chamar({ bia: { numero: "+5511900000002" }, ana: { numero: "+5551900000001" }, carla: {} });
  assert.deepEqual(config.channels, {
    whatsapp: { dmPolicy: "allowlist", allowFrom: ["+5551900000001", "+555100000001", "+5511900000002", "+551100000002"], groupPolicy: "allowlist" },
  });
  assert.equal(config.channels.whatsapp.groupAllowFrom, undefined);
  assert.equal(config.channels.whatsapp.groups, undefined);
});

test("celular brasileiro vale com e sem o nono dígito, no binding e na allowlist", () => {
  assert.deepEqual(formasDoNumero("+5551900000001"), ["+5551900000001", "+555100000001"]);
  assert.deepEqual(formasDoNumero("+551130000001"), ["+551130000001"]);
  assert.deepEqual(formasDoNumero("+14155550100"), ["+14155550100"]);
  const config = chamar({ gustavo: { numero: "+5551900000001", dono: true } });
  assert.deepEqual(config.channels.whatsapp.allowFrom, ["+5551900000001", "+555100000001"]);
  assert.deepEqual(config.bindings.map((b) => [b.agentId, b.match.peer?.id ?? "canal"]), [["gustavo", "+5551900000001"], ["gustavo", "+555100000001"], ["gustavo", "canal"]]);
});

// ---- Telegram multipessoa (peça 4 da fase 2): com o módulo, o bot responde a todo id do registro ----
const dona = { dono: true, telegram: { id: 990000000001, grupo: -1009900000001, topicos: { rotinas: 2, alertas: 3 } } };
const jo = { dono: true, telegram: { id: 990000000003 } };
const lu = { telegram: { id: 990000000002 } };
const conf = (pessoas, modulos) => montarConfig(pessoas, {}, undefined, {}, AGORA, false, {}, [], modulos);
test("telegramMultipessoa desligado (ausente ou false) com colaborador de Telegram: config igual à de hoje (fixa)", () => {
  assert.deepEqual(conf({ dona, lu }, { telegramMultipessoa: false }), conf({ dona, lu }, {}));
  assert.deepEqual(conf({ dona, lu }, {}).channels.telegram.allowFrom, ["990000000001"]);
});
test("ligado só com o dono: config igual a desligado (fixa)", () => {
  assert.deepEqual(conf({ dona, rita: {} }, { telegramMultipessoa: true }), conf({ dona, rita: {} }, {}));
});
test("ligado: o dono primeiro e os outros do registro em ordem; grupo e comandos seguem só do dono; o resto igual", () => {
  const sem = conf({ lu, dona, jo, rita: {}, zeca: { telegram: null } }, {});
  const com = conf({ lu, dona, jo, rita: {}, zeca: { telegram: null } }, { telegramMultipessoa: true });
  assert.deepEqual(com.channels.telegram.allowFrom, ["990000000001", "990000000003", "990000000002"]);
  assert.deepEqual(com.channels.telegram.groupAllowFrom, ["990000000001"]);
  assert.deepEqual(com.commands, { ownerAllowFrom: ["telegram:990000000001"] });
  const { allowFrom: _a, groupAllowFrom: _g, ...resto } = com.channels.telegram;
  const { allowFrom: _b, ...restoSem } = sem.channels.telegram;
  assert.deepEqual(resto, restoSem);
  for (const k of ["bindings", "commands", "session", "agents", "mcp", "plugins"]) assert.deepEqual(com[k], sem[k], k);
});
test("ligado sem dono com Telegram: nenhum canal, como hoje (fixa)", () => {
  assert.equal(conf({ dona: { dono: true, telegram: null }, lu }, { telegramMultipessoa: true }).channels, undefined);
});
test("ligado com o WhatsApp: os dois canais convivem e o do Telegram não muda pelo WhatsApp", () => {
  const so = conf({ dona, lu: { ...lu, numero: "+5551900000002" } }, { telegramMultipessoa: true });
  const os2 = conf({ dona, lu: { ...lu, numero: "+5551900000002" } }, { telegramMultipessoa: true, whatsapp: true });
  assert.deepEqual(os2.channels.telegram, so.channels.telegram);
  assert.ok(os2.channels.whatsapp);
});

test("binding do privado vai para o dono", () => {
  const { bindings } = montarConfig({ gustavo });
  assert.deepEqual(bindings[0], { agentId: "gustavo", match: { channel: "telegram", peer: { kind: "direct", id: "1000000009" } } });
  assert.ok(bindings.some((b) => b.match.channel === "telegram" && b.agentId === "gustavo"));
});

test("status ao vivo em modo progress", () => assert.equal(montarConfig({ gustavo }).channels.telegram.streaming.mode, "progress"));

test("a sessão do Telegram zera às 4h e com 120 min parada", () => {
  assert.deepEqual(montarConfig({ gustavo }).session.resetByChannel, { telegram: { mode: "daily", atHour: 4, idleMinutes: 120 } });
});

test("a transcrição de áudio (Groq) segue na config", () => {
  assert.equal(montarConfig({ gustavo }).tools.media.models[0].provider, "groq");
});

test("com telegram null a config não declara canal nem binding", () => {
  const config = montarConfig({ gustavo: { dono: true, telegram: null } });
  assert.equal("channels" in config, false);
  assert.deepEqual(config.bindings, []);
});

test("sem ninguém com Telegram, a config não declara o canal", () => {
  assert.equal("channels" in montarConfig({ ana: {}, gustavo: { dono: true } }), false);
  assert.equal("channels" in montarConfig({}), false);
});

test("telegram inválido, repetido ou grupo de quem não é dono lançam", () => {
  assert.throws(() => montarConfig({ ana: { telegram: { id: "123" } } }), /telegram inválido/);
  assert.throws(() => montarConfig({ ana: { telegram: { id: -5 } } }), /telegram inválido/);
  assert.throws(() => montarConfig({ gustavo: { dono: true, telegram: { id: 1, grupo: 123 } } }), /grupo deve ser o id negativo/);
  assert.throws(() => montarConfig({ ana: { telegram: { id: 1, grupo: -100 } } }), /grupo do Telegram só para o dono/);
  assert.throws(() => montarConfig({ ana, bia: { telegram: { id: ana.telegram.id } } }), /telegram repetido: 1000000001/);
});

test("número inválido, número repetido e slug inválido lançam", () => {
  assert.throws(() => montarConfig({ ana: { numero: "5551300000001" } }), /número/);
  assert.throws(() => montarConfig({ ana: { numero: "+0551900000001" } }), /número/);
  assert.throws(() => montarConfig({ ana: { numero: "+123" } }), /número/);
  assert.throws(() => montarConfig({ ana: { numero: "+5551300000001" }, bia: { numero: "+5551300000001" } }), /número repetido: \+5551300000001/);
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

test("opcoes.porta troca a porta do gateway", () => {
  const config = montarConfig({}, {}, undefined, {}, Date.now(), false, {}, [], {}, false, true, {}, [], [], { porta: 18801 });
  assert.equal(config.gateway.port, 18801);
});

test("a CLI com --raiz imprime o JSON da config do registro daquela pasta", () => {
  const r = mkdtempSync(join(tmpdir(), "config-"));
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify({ ana }));
  const saida = execFileSync("node", [join(import.meta.dirname, "config.mjs"), "--raiz", r], { encoding: "utf8", env: { ...process.env, TELEGRAM_BOT_TOKEN: "123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" } });
  const config = JSON.parse(saida);
  assert.deepEqual(Object.keys(config.agents.entries), ["ana"]);
  assert.deepEqual(config, montarConfig({ ana }));
  // Sem TELEGRAM_BOT_TOKEN no ambiente a CLI não deixa referência a ele nem canal do Telegram.
  const sem = JSON.parse(execFileSync("node", [join(import.meta.dirname, "config.mjs"), "--raiz", r], { encoding: "utf8", env: { ...process.env, TELEGRAM_BOT_TOKEN: "  " } }));
  assert.equal(sem.channels, undefined);
  assert.ok(!JSON.stringify(sem).includes("TELEGRAM_BOT_TOKEN"));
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
  assert.deepEqual(cfg.plugins.load.paths, ["${BRAIN_MOTOR}/ops/agente/plugin"]);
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

test("perfil reflexao: só com dono, lê e propõe pela própria entrada do brain, sem web, navegador, integração nem Telegram", () => {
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
  // O dono segue com a integração, inteira (login direto: `<nome>__*`).
  assert.ok(entries.gustavo.tools.allow.includes("linear__*"));
  // Um dia depois do fim, a de ana sai na próxima geração.
  const depois = montarConfig(pessoas, conexao, undefined, {}, Date.parse("2027-01-01T15:00:00Z")).agents.entries;
  assert.ok(depois.ana.tools.deny.includes("linear__*"));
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

test("MCP do workspace só para o dono, negado à reflexão", () => {
  const c = montarConfig({ ana: { dono: true }, bia: {} }, {}, undefined, {}, Date.now(), false, { pluggy: { arquivo: "mcps/p.mjs", env: ["A"], quem: "dono" } });
  assert.equal(c.mcp.servers.pluggy.args[0], "${BRAIN_WORKSPACE}/mcps/p.mjs");
  assert.deepEqual(c.mcp.servers.pluggy.env, { A: "${A}" });
  assert.ok(c.agents.entries.ana.tools.allow.includes("pluggy__*"));
  assert.ok(c.agents.entries.bia.tools.deny.includes("pluggy__*"));
  assert.ok(c.agents.entries.reflexao.tools.deny.includes("pluggy__*"));
});

test("MCP do workspace: quem lista ou todos; sem MCP, nada dele na config", () => {
  const c = montarConfig({ ana: { dono: true }, bia: {}, caio: {} }, {}, undefined, {}, Date.now(), false,
    { m: { arquivo: "mcps/m.mjs", env: [], quem: ["bia"] }, t: { arquivo: "mcps/t.mjs", env: [], quem: "todos" } });
  assert.ok(c.agents.entries.bia.tools.allow.includes("m__*"));
  assert.ok(c.agents.entries.ana.tools.deny.includes("m__*") && c.agents.entries.caio.tools.deny.includes("m__*"));
  for (const p of ["ana", "bia", "caio"]) assert.ok(c.agents.entries[p].tools.allow.includes("t__*"), p);
  assert.ok(c.agents.entries.reflexao.tools.deny.includes("t__*"));
  assert.ok(!JSON.stringify(montarConfig({ ana: { dono: true } })).includes("pluggy"));
});

test("dono: exec e process liberados, fs fora do workspace", () => {
  const c = montarConfig({ ana, gustavo: { dono: true } });
  const g = c.agents.entries.gustavo.tools;
  assert.ok(g.allow.includes("exec") && g.allow.includes("process"));
  assert.ok(!g.deny.includes("exec") && !g.deny.includes("process"));
  assert.equal(g.fs.workspaceOnly, false);
  // Exec do dono roda no host do gateway e não pede aprovação (tools.exec.host/mode do OpenClaw).
  assert.deepEqual(g.exec, { host: "gateway", mode: "full" });
  // Os outros perfis e a reflexão não mudam.
  for (const nome of ["ana", "reflexao"]) {
    const t = c.agents.entries[nome].tools;
    assert.ok(t.deny.includes("exec") && t.deny.includes("process"), nome);
    assert.ok(!t.allow.includes("exec") && !t.allow.includes("process"), nome);
    assert.equal(t.fs.workspaceOnly, true, nome);
    assert.equal(t.exec, undefined, nome);
  }
});

test("prospeccao: só o brain do dono recebe o token e a porta, por referência", () => {
  const pessoas = { ana, gustavo };
  const c = montarConfig(pessoas, {}, undefined, {}, Date.now(), false, false, ["PROSPECCAO_TOKEN", "PROSPECCAO_PORTA"]);
  assert.equal(c.mcp.servers.brain_gustavo.env.PROSPECCAO_TOKEN, "${PROSPECCAO_TOKEN}");
  assert.equal(c.mcp.servers.brain_gustavo.env.PROSPECCAO_PORTA, "${PROSPECCAO_PORTA}");
  assert.ok(!JSON.stringify(c.mcp.servers.brain_ana).includes("PROSPECCAO"));
  const soToken = montarConfig(pessoas, {}, undefined, {}, Date.now(), false, false, ["PROSPECCAO_TOKEN"]);
  assert.equal(soToken.mcp.servers.brain_gustavo.env.PROSPECCAO_PORTA, undefined);
  // Sem token não entra referência nenhuma: um ${VAR} vazio deixaria a config inválida.
  for (const sem of [montarConfig(pessoas), montarConfig(pessoas, {}, undefined, {}, Date.now(), false, false, ["PROSPECCAO_PORTA"])]) {
    assert.ok(!JSON.stringify(sem).includes("PROSPECCAO"));
  }
});

test("MCPs do motor apontam para BRAIN_MOTOR, dados para BRAIN_WORKSPACE", () => {
  const c = montarConfig({ ana: { dono: true } });
  assert.equal(c.mcp.servers.brain_ana.args[0], "${BRAIN_MOTOR}/ops/empresa/brain-mcp.mjs");
  assert.equal(c.mcp.servers.brain_ana.env.BRAIN_RAIZ, "${BRAIN_WORKSPACE}");
  assert.equal(c.agents.entries.ana.workspace, "${BRAIN_WORKSPACE}/privado/ana");
  assert.ok(c.plugins.load.paths.every((p) => p.startsWith("${BRAIN_MOTOR}/")));
});

test("nenhum MCP do motor sobra em BRAIN_WORKSPACE/ops", () => {
  const texto = JSON.stringify(montarConfig({ ana: { dono: true } }, {}, undefined, { ana: "env" }, Date.now()));
  assert.doesNotMatch(texto, /\$\{BRAIN_WORKSPACE\}\/ops\//);
});

// ---- Composio: um adaptador por entrada, pela regra única (ops/conexoes/conexoes-da-entrada.mjs) ----

const pessoasComposio = {
  gustavo: { dono: true },
  joao: { dono: true },
  ana: { liberado: [{ tool: "composio__GMAIL_FETCH_EMAILS", modo: "leitura" }] },
};
const integracoesComposio = {
  composio: { url: "${COMPOSIO_MCP_URL}", headers: { Authorization: "Bearer ${COMPOSIO_MCP_TOKEN}" }, modo: "leitura", tools: ["GMAIL_FETCH_EMAILS"] },
};
const montar = ({ pessoas = { gustavo: { dono: true } }, integracoes = integracoesComposio, modulos = {}, agentes } = {}) =>
  montarConfig(pessoas, integracoes, undefined, {}, 1, false, {}, [], modulos, false, true, agentes);
const servidoresComposio = (c) => Object.keys(c.mcp.servers).filter((n) => n.startsWith("composio")).sort();

test("Revy do dono ganha composio_<dono> com BRAIN_AGENTE revy e allow __*", () => {
  const c = montar({ agentes: { revy: { contas: "todas" }, financas: { contas: ["gmail_a"] }, __donas: { gmail_a: { toolkit: "gmail", dona: "empresa" } }, __migrado: true } });
  const s = c.mcp.servers.composio_gustavo, tools = (e) => c.agents.entries[e].tools;
  assert.equal(s.env.BRAIN_AGENTE, "revy"); assert.equal(s.env.BRAIN_FALANTE, "gustavo"); assert.equal(s.env.BRAIN_PESSOA, "gustavo");
  assert.equal(s.args[0], "${BRAIN_MOTOR}/ops/conexoes/composio-mcp.mjs");
  assert.equal(s.env.COMPOSIO_MCP_TOKEN, "${COMPOSIO_MCP_TOKEN}");
  assert.ok(tools("gustavo").allow.includes("composio_gustavo__*"));
  assert.ok(!tools("gustavo").allow.some((t) => t.startsWith("composio_gustavo__") && t !== "composio_gustavo__*"), "nenhuma tool enumerada");
  assert.ok(tools("gustavo").deny.includes("composio_gustavo--financas__*"));
  assert.ok(tools("gustavo--financas").allow.includes("composio_gustavo--financas__*"));
  assert.ok(tools("gustavo--financas").deny.includes("composio_gustavo__*"));
  assert.ok(tools("reflexao").deny.includes("composio_gustavo__*") && tools("reflexao").deny.includes("composio_gustavo--financas__*"));
  assert.equal(c.mcp.servers.composio, undefined, "não existe servidor sem dono");
});

test("sem modulos.pessoas e sem outros agentes: a Revy do dono continua com a Composio", () => {
  // Hoje (923657f): servidor `composio` sem BRAIN_PESSOA e as tools da integração no allow da Revy do dono.
  for (const agentes of [undefined, {}, { revy: REVY_DO_ARQUIVO, __donas: {}, __migrado: false }]) {
    const c = montar({ agentes });
    assert.deepEqual(servidoresComposio(c), ["composio_gustavo"], JSON.stringify(agentes));
    assert.equal(c.mcp.servers.composio_gustavo.env.BRAIN_PESSOA, "gustavo");
    assert.ok(c.agents.entries.gustavo.tools.allow.includes("composio_gustavo__*"));
  }
  // Do disco: sem config/pessoas.json do módulo e sem composio-contas.json, com ou sem `contas` no integracoes.json.
  for (const contas of [undefined, [{ app: "gmail", conta: "ca_um", rotulo: "pessoal" }]]) {
    const raiz = mkdtempSync(join(tmpdir(), "composio-sem-pessoas-"));
    mkdirSync(join(raiz, "config"), { recursive: true });
    writeFileSync(join(raiz, "config", "integracoes.json"), JSON.stringify({ composio: { ...integracoesComposio.composio, ...(contas ? { contas } : {}) } }));
    const agentes = agentesParaConfig(raiz);
    const c = montar({ integracoes: integracoesComposio, agentes });
    assert.deepEqual(servidoresComposio(c), ["composio_gustavo"], JSON.stringify(contas));
    assert.ok(c.agents.entries.gustavo.tools.allow.includes("composio_gustavo__*"));
    const r = conexoesDaEntrada({ pessoas: { gustavo: { dono: true } }, agentes: lerAgentes(raiz), donas: agentes.__donas, diretas: [], migrado: agentes.__migrado, p: "gustavo", a: "revy" });
    assert.deepEqual(r.composio, contas ? ["ca_um"] : []);
    assert.equal(r.composioAoVivo, !contas);
  }
});

test("registro migrado e vazio: ninguém ganha adaptador", () => {
  const c = montar({ agentes: { revy: REVY_DO_ARQUIVO, __donas: {}, __migrado: true } });
  assert.deepEqual(servidoresComposio(c), []);
  assert.ok(!c.agents.entries.gustavo.tools.allow.some((t) => t.startsWith("composio")));
});

test("registro de donas ilegível: config sai, sem adaptador Composio, e aoFalhar recebe \"contas\"", () => {
  const raiz = mkdtempSync(join(tmpdir(), "donas-quebrado-"));
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { financas: { ...financas, contas: ["ca_gmail"] } } }));
  writeFileSync(join(raiz, "config", "composio-contas.json"), "{ quebrado");
  const falhas = [];
  const agentes = agentesParaConfig(raiz, (err, onde) => falhas.push(onde));
  assert.deepEqual(falhas, ["contas"]);
  assert.deepEqual(agentes.__donas, {});
  assert.equal("__toolkits" in agentes, false);
  const c = montar({ integracoes: integracoesAgentes, modulos: modulosPessoas, agentes });
  assert.ok(c.agents.entries["gustavo--financas"], "o agente continua com entrada");
  assert.deepEqual(servidoresComposio(c), []);
});

test("agentesParaConfig: só com a Revy também traz __donas, do registro de donas", () => {
  const raiz = mkdtempSync(join(tmpdir(), "donas-so-revy-"));
  mkdirSync(join(raiz, "config"), { recursive: true });
  const donas = { ca_um: { toolkit: "gmail", dona: "empresa", apelido: "Pessoal" } };
  writeFileSync(join(raiz, "config", "composio-contas.json"), JSON.stringify({ migrado: true, contas: donas }));
  const agentes = agentesParaConfig(raiz);
  assert.deepEqual(Object.keys(agentes).sort(), ["__donas", "__migrado", "revy"]);
  assert.deepEqual(agentes.__donas, donas);
  assert.equal(agentes.__migrado, true);
});

test("sem config/pessoas.json: como hoje, Composio ativa sem dono não gera config, e sem ela não há adaptador", () => {
  const raiz = mkdtempSync(join(tmpdir(), "sem-pessoas-"));
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "integracoes.json"), JSON.stringify(integracoesComposio));
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, SYSTEMROOT: process.env.SYSTEMROOT };
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "config.mjs"), "--raiz", raiz], { env, encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /exige um perfil escolhido como dono/);
  const c = montarConfig({}, {}, undefined, {}, 1, false, {}, [], {}, false, true, agentesParaConfig(raiz));
  assert.deepEqual(servidoresComposio(c), []);
});

test("pessoas ligado: um adaptador por dono, colaborador sem Composio nem por exceção", () => {
  const c = montar({ pessoas: pessoasComposio, modulos: { pessoas: true } });
  const s = c.mcp.servers, tools = (p) => c.agents.entries[p].tools;
  assert.deepEqual(servidoresComposio(c), ["composio_gustavo", "composio_joao"]);
  assert.equal(s.composio_joao.env.BRAIN_PESSOA, "joao");
  assert.ok(tools("gustavo").allow.includes("composio_gustavo__*"));
  assert.ok(tools("gustavo").deny.includes("composio_joao__*"));
  assert.ok(!tools("ana").allow.some((t) => /^composio/.test(t)));
  assert.ok(["composio_gustavo__*", "composio_joao__*"].every((t) => tools("ana").deny.includes(t)));
  assert.ok(["composio_gustavo__*", "composio_joao__*"].every((t) => tools("reflexao").deny.includes(t)));
});

test("login direto: um servidor só; `<nome>__*` na entrada que tem a conta, deny nas outras", () => {
  const i = { linear: { url: "https://mcp.linear.app/mcp", login: "oauth", tools: ["list_issues"] } };
  const agentes = { revy: REVY_DO_ARQUIVO, com: { ...financas, contas: ["linear"] }, sem: { ...financas, contas: [] }, __donas: {}, __migrado: true };
  const c = montar({ pessoas: { gustavo: { dono: true }, ana: { agentes: ["com"] } }, integracoes: i, modulos: { pessoas: true }, agentes });
  assert.ok(c.mcp.servers.linear);
  assert.deepEqual(Object.keys(c.mcp.servers).filter((n) => n.startsWith("linear_")), []);
  const tools = (e) => c.agents.entries[e].tools;
  assert.ok(tools("gustavo").allow.includes("linear__*"));
  assert.ok(tools("gustavo--com").allow.includes("linear__*"));
  for (const e of ["gustavo--sem", "ana", "ana--com", "reflexao"]) {
    assert.ok(tools(e).deny.includes("linear__*"), e);
    assert.ok(!tools(e).allow.some((t) => t.startsWith("linear__")), e);
  }
});

// O adaptador da Composio de uma entrada: a Revy chamada (pessoa--revy) usa o da Revy.
const adaptadorDaEntrada = (entrada) => `composio_${entrada.replace(/--revy$/, "")}`;

test("colaboradora nunca vê adaptador de outra entrada", () => {
  const pessoas = { gustavo: { dono: true }, joao: { dono: true }, ana: { agentes: ["financas", "vendas"] }, bia: { agentes: ["financas"] } };
  const agentes = { revy: REVY_DO_ARQUIVO, financas, vendas: { ...financas, contas: ["ca_notion"] }, __donas: donasAg, __migrado: true };
  const c = montar({ pessoas, integracoes: integracoesAgentes, modulos: { pessoas: true }, agentes });
  const todos = servidoresComposio(c);
  assert.ok(todos.includes("composio_ana--financas") && todos.includes("composio_ana--vendas") && todos.includes("composio_bia--financas"));
  for (const [entrada, e] of Object.entries(c.agents.entries)) {
    const dela = adaptadorDaEntrada(entrada);
    const composio = e.tools.allow.filter((t) => t.startsWith("composio"));
    assert.deepEqual(composio, todos.includes(dela) ? [`${dela}__*`] : [], entrada);
    for (const s of todos.filter((n) => n !== dela)) assert.ok(e.tools.deny.includes(`${s}__*`), `${entrada} nega ${s}`);
  }
  assert.ok(!todos.includes("composio_ana") && !todos.includes("composio_bia"), "a Revy da colaboradora não ganha adaptador");
});

// Uma instalação com muitas contas do mesmo app (ids no formato do agentes.json).
const IDS_GUSTAVO = ["github_conta-um", "gmail_conta-dois", "gmail_conta-quatro", "gmail_conta-seis", "outlook_conta-doze", "gmail_conta-cinco", "gmail_conta-tres", "googledrive_conta-dez", "googlecalendar_conta-oito", "googledocs_conta-nove", "linkedin_conta-onze", "googlecalendar_conta-sete"];
const APPS_GUSTAVO = ["gmail", "googletasks", "outlook", "linkedin", "github", "googledocs", "googlecalendar"];

test("instalação do Gustavo: nenhuma conta some na troca", () => {
  const integracoes = {
    composio: { url: "${COMPOSIO_MCP_URL}", headers: { Authorization: "Bearer ${COMPOSIO_MCP_TOKEN}" }, modo: "leitura", toolkits: Object.fromEntries(APPS_GUSTAVO.map((a) => [a, [`${a.toUpperCase()}_FETCH`]])) },
    linear: { url: "https://mcp.linear.app/mcp", login: "oauth", nome: "Linear", tools: ["list_issues"] },
  };
  const donas = Object.fromEntries(IDS_GUSTAVO.map((id) => [id, { toolkit: id.split("_")[0], dona: "empresa", apelido: id }]));
  const desenvolvedor = { ...financas, nome: "Desenvolvedor", contas: ["github_conta-um", "navegador", ...IDS_GUSTAVO.slice(1), "github"] };
  const pessoas = { gustavo: { dono: true } };
  const registro = { revy: REVY_DO_ARQUIVO, desenvolvedor };
  const c = montar({ pessoas, integracoes, modulos: { pessoas: true }, agentes: { ...registro, __donas: donas, __migrado: true } });
  // Contas que a config de 923657f liberava (só as dos apps com tools na integração; googledrive não tinha).
  const antes = ["github_conta-um", "gmail_conta-dois", "gmail_conta-tres", "gmail_conta-quatro", "gmail_conta-cinco", "gmail_conta-seis", "googlecalendar_conta-sete", "googlecalendar_conta-oito", "googledocs_conta-nove", "linkedin_conta-onze", "outlook_conta-doze"];
  for (const [a, entrada] of [["revy", "gustavo"], ["desenvolvedor", "gustavo--desenvolvedor"]]) {
    const r = conexoesDaEntrada({ pessoas, agentes: registro, donas, diretas: ["linear"], migrado: true, p: "gustavo", a });
    for (const id of antes) assert.ok(r.composio.includes(id), `${entrada} perdeu ${id}`);
    assert.ok(c.mcp.servers[`composio_${entrada}`], entrada);
    // O allow usa o nome que o OpenClaw dá ao servidor: "composio_<p>--desenvolvedor" passa de 30 e é cortado.
    const seguro = nomesDeServidorNoOpenclaw(Object.keys(c.mcp.servers)).get(`composio_${entrada}`);
    assert.ok(c.agents.entries[entrada].tools.allow.includes(`${seguro}__*`), entrada);
  }
  assert.ok(c.agents.entries.gustavo.tools.allow.includes("linear__*"));
  assert.deepEqual(servidoresComposio(c), ["composio_gustavo", "composio_gustavo--desenvolvedor"]);
});

test("instalação do Gustavo: com GitHub na Composio com escrita, o desenvolvedor segue com github_<id>", () => {
  const integracoes = {
    composio: { url: "${COMPOSIO_MCP_URL}", headers: { Authorization: "Bearer ${COMPOSIO_MCP_TOKEN}" }, modo: "leitura", toolkits: Object.fromEntries(APPS_GUSTAVO.map((a) => [a, [`${a.toUpperCase()}_FETCH`]])) },
  };
  const comEscritaGit = { composio: { ...integracoes.composio, toolkits: { ...integracoes.composio.toolkits, github: ["GITHUB_FETCH", "GITHUB_CREATE_ISSUE"] } } };
  const donas = Object.fromEntries(IDS_GUSTAVO.map((id) => [id, { toolkit: id.split("_")[0], dona: "empresa", apelido: id }]));
  const desenvolvedor = { ...financas, nome: "Desenvolvedor", contas: ["github_conta-um", "navegador", ...IDS_GUSTAVO.slice(1), "github"] };
  const agentes = { revy: REVY_DO_ARQUIVO, desenvolvedor, __donas: donas, __migrado: true };
  const c = montarConfig({ gustavo: { dono: true } }, comEscritaGit, undefined, {}, 1, false, {}, [], { pessoas: true }, false, true, agentes);
  const e = c.agents.entries["gustavo--desenvolvedor"];
  assert.ok(e.tools.allow.includes("composio_gustavo--desenvolvedo__*"), "o allow usa o nome cortado em 30, o que o OpenClaw dá ao servidor");
  const r = conexoesDaEntrada({ pessoas: { gustavo: { dono: true } }, agentes: { revy: REVY_DO_ARQUIVO, desenvolvedor }, donas, diretas: [], migrado: true, comEscrita: new Set(["github"]), p: "gustavo", a: "desenvolvedor" });
  assert.ok(r.composio.includes("github_conta-um"));
});

test("Linear direto: o servidor linear só existe enquanto a Composio não tem conta linear", () => {
  const integracoes = {
    composio: { url: "${COMPOSIO_MCP_URL}", headers: { Authorization: "Bearer ${COMPOSIO_MCP_TOKEN}" }, modo: "leitura", toolkits: { gmail: ["GMAIL_FETCH_EMAILS"], linear: ["LINEAR_LIST"] } },
    linear: { url: "https://mcp.linear.app/mcp", login: "oauth", nome: "Linear", tools: ["list_issues"] },
  };
  const gm = { gmail_a: { toolkit: "gmail", dona: "gustavo", apelido: "" } };
  const com = (donas) => montarConfig({ gustavo: { dono: true } }, integracoes, undefined, {}, 1, false, {}, [], { pessoas: true }, false, true, { revy: REVY_DO_ARQUIVO, __donas: donas, __migrado: true });
  const antes = com(gm);
  assert.ok(antes.mcp.servers.linear);
  assert.ok(antes.agents.entries.gustavo.tools.allow.includes("linear__*"));
  const comLinear = { ...gm, linear_x: { toolkit: "linear", dona: "gustavo", apelido: "" } };
  // Conta Linear na Composio, mas só com leituras: o login direto fica.
  assert.ok(com(comLinear).mcp.servers.linear);
  const depois = montarConfig({ gustavo: { dono: true } }, { ...integracoes, composio: { ...integracoes.composio, toolkits: { gmail: ["GMAIL_FETCH_EMAILS"], linear: ["LINEAR_LIST", "LINEAR_CREATE_ISSUE"] } } }, undefined, {}, 1, false, {}, [], { pessoas: true }, false, true, { revy: REVY_DO_ARQUIVO, __donas: comLinear, __migrado: true });
  assert.equal(depois.mcp.servers.linear, undefined);
  assert.ok(!depois.agents.entries.gustavo.tools.allow.includes("linear__*"));
});

// ---- Agentes do dono (config/agentes.json) ----

const integracoesAgentes = {
  composio: { url: "${COMPOSIO_MCP_URL}", headers: { Authorization: "Bearer ${COMPOSIO_MCP_TOKEN}" }, modo: "leitura", toolkits: { gmail: ["GMAIL_FETCH_EMAILS"], notion: ["NOTION_SEARCH"] } },
};
const modulosPessoas = { pessoas: true };
const REVY_DO_ARQUIVO = { nome: "Revy", personagem: "revy", faz: "", instrucoes: "", modelo: "openclaw", contas: "todas" };
const financas = { nome: "Finanças", personagem: "financas", faz: "", instrucoes: "", modelo: "openclaw", contas: ["ca_gmail"] };
const comAgentes = (agentes, { pessoas = pessoasComposio, nav = {}, github = false } = {}) =>
  montarConfig(pessoas, integracoesAgentes, undefined, nav, Date.now(), false, {}, [], modulosPessoas, false, true, agentes);
const donasAg = { ca_gmail: { toolkit: "gmail", dona: "empresa", apelido: "" }, ca_notion: { toolkit: "notion", dona: "empresa", apelido: "" } };

test("agentes: sem agentes, ou só a Revy, a config não muda", () => {
  const base = montarConfig(pessoasComposio, integracoesAgentes, undefined, {}, 1, false, {}, [], modulosPessoas);
  const com = (a) => montarConfig(pessoasComposio, integracoesAgentes, undefined, {}, 1, false, {}, [], modulosPessoas, false, true, a);
  assert.deepEqual(com({}), base);
  assert.deepEqual(com({ revy: REVY_DO_ARQUIVO, __donas: donasAg, __migrado: true }), base);
});

test("agentes: lerAgentes de workspace sem config/agentes.json deixa a config igual", () => {
  const raiz = mkdtempSync(join(tmpdir(), "agentes-vazio-"));
  assert.deepEqual(Object.keys(lerAgentes(raiz)), ["revy"]);
  assert.deepEqual(montarConfig({ ana, bia }, {}, undefined, {}, 1, false, {}, [], {}, false, true, lerAgentes(raiz)), montarConfig({ ana, bia }, {}, undefined, {}, 1));
  assert.deepEqual(montarConfig({ ana, bia }, {}, undefined, {}, 1, false, {}, [], {}, false, true, agentesParaConfig(raiz)), montarConfig({ ana, bia }, {}, undefined, {}, 1));
});

test("agentes: o agente financas do gustavo tem entrada própria, sem shell", () => {
  const c = comAgentes({ revy: REVY_DO_ARQUIVO, financas, __donas: donasAg });
  const e = c.agents.entries["gustavo--financas"];
  assert.equal(e.workspace, "${BRAIN_WORKSPACE}/privado/gustavo/agentes/financas");
  assert.ok(e.tools.allow.includes("composio_gustavo--financas__*"));
  assert.ok(!e.tools.allow.some((t) => t === "exec" || t === "process" || t === "composio_gustavo__*"));
  assert.ok(["exec", "process", "code_execution", "browser", "brain_joao__*", "brain_ana__*", "composio_gustavo__*", "composio_joao__*", "playwright__*"].every((t) => e.tools.deny.includes(t)));
  assert.ok(e.tools.allow.includes("brain_gustavo__*"));
  assert.deepEqual(e.tools.fs, { workspaceOnly: true });
  assert.equal(e.tools.codeMode, false);
  assert.equal("skills" in e, false);
  assert.equal("exec" in e.tools, false);
  const s = c.mcp.servers["composio_gustavo--financas"];
  assert.deepEqual(s.env, { BRAIN_RAIZ: "${BRAIN_WORKSPACE}", BRAIN_PESSOA: "gustavo", BRAIN_AGENTE: "financas", BRAIN_FALANTE: "gustavo", COMPOSIO_MCP_URL: "${COMPOSIO_MCP_URL}", COMPOSIO_MCP_TOKEN: "${COMPOSIO_MCP_TOKEN}" });
  assert.equal(s.args[0], "${BRAIN_MOTOR}/ops/conexoes/composio-mcp.mjs");
  assert.equal(c.mcp.servers["composio_joao--financas"].env.BRAIN_PESSOA, "joao");
});

test("agentes: a Revy, os outros donos, o colaborador e a reflexão não veem o adaptador do agente", () => {
  const c = comAgentes({ revy: REVY_DO_ARQUIVO, financas, __donas: donasAg });
  for (const p of ["gustavo", "joao", "ana", "reflexao"])
    for (const s of ["composio_gustavo--financas", "composio_joao--financas"])
      assert.ok(c.agents.entries[p].tools.deny.includes(`${s}__*`), `${p} nega ${s}`);
  assert.ok(!c.agents.entries.gustavo.tools.allow.some((t) => t.includes("--")));
  // o agente nega o adaptador do outro dono, mas não o próprio
  const d = c.agents.entries["gustavo--financas"].tools.deny;
  assert.ok(d.includes("composio_joao--financas__*"));
  assert.ok(!d.includes("composio_gustavo--financas__*"));
});

test("agentes: agente sem conta de email não ganha tool de email nem servidor", () => {
  const c = comAgentes({ revy: REVY_DO_ARQUIVO, x: { ...financas, contas: ["github"] }, __donas: donasAg }, { github: true });
  const e = c.agents.entries["gustavo--x"];
  assert.ok(!e.tools.allow.some((t) => t.startsWith("composio_")));
  assert.equal(c.mcp.servers["composio_gustavo--x"], undefined);
  assert.ok(e.tools.deny.includes("playwright__*"));
});

test("agentes: github e navegador só entram se o servidor existe", () => {
  const ag = { revy: REVY_DO_ARQUIVO, x: { ...financas, contas: ["github", "navegador"] }, __donas: donasAg };
  const sem = comAgentes(ag).agents.entries["gustavo--x"].tools;
  assert.ok(sem.deny.includes("playwright__*"));
  assert.ok(!sem.allow.includes("playwright__*"));
  const com = comAgentes(ag, { github: true, nav: { gustavo: "env" } }).agents.entries["gustavo--x"].tools;
  assert.ok(com.allow.includes("playwright__*"));
});

test("agentes: conta que o registro não conhece ou item que não é texto é ignorado", () => {
  const c = comAgentes({ revy: REVY_DO_ARQUIVO, x: { ...financas, contas: [1, null, "ca_fantasma", "ca_notion"] }, __donas: donasAg });
  const allow = c.agents.entries["gustavo--x"].tools.allow;
  assert.ok(allow.includes("composio_gustavo--x__*"));
  // só ca_notion chega ao adaptador: o resto da lista não é conta do registro
  assert.deepEqual(conexoesDaEntrada({ pessoas: pessoasComposio, agentes: { revy: REVY_DO_ARQUIVO, x: { ...financas, contas: [1, null, "ca_fantasma", "ca_notion"] } }, donas: donasAg, diretas: [], p: "gustavo", a: "x" }).composio, ["ca_notion"]);
  const sem = comAgentes({ revy: REVY_DO_ARQUIVO, x: { ...financas, contas: "todas" }, __donas: donasAg });
  assert.equal(sem.mcp.servers["composio_gustavo--x"], undefined);
});

test("agentes: colaborador sem `agentes` não ganha entrada de agente", () => {
  const c = comAgentes({ revy: REVY_DO_ARQUIVO, financas, __donas: donasAg });
  assert.deepEqual(Object.keys(c.agents.entries).filter((k) => k.startsWith("ana--")), []);
  assert.deepEqual(Object.keys(c.mcp.servers).filter((k) => k.startsWith("composio_ana")), []);
});

test("agentes: os MCPs do workspace ficam negados ao agente", () => {
  const c = montarConfig({ gustavo: { dono: true } }, integracoesAgentes, undefined, {}, 1, false, { crm: { arquivo: "mcps/crm.mjs", env: [], quem: "todos" } }, [], modulosPessoas, false, true, { revy: REVY_DO_ARQUIVO, financas, __donas: donasAg });
  assert.ok(c.agents.entries["gustavo--financas"].tools.deny.includes("crm__*"));
});

// ---- Agentes para quem não é dono: só leitura, com as contas do dono ----

const integracoesLeitura = {
  composio: { url: "${COMPOSIO_MCP_URL}", headers: { Authorization: "Bearer ${COMPOSIO_MCP_TOKEN}" }, modo: "leitura", toolkits: { gmail: ["GMAIL_FETCH_EMAILS", "GMAIL_SEND_EMAIL"] } },
};
const comColab = (agentes, pessoas) => montarConfig(pessoas, integracoesLeitura, undefined, {}, Date.now(), false, {}, [], modulosPessoas, false, true, agentes);
const trabalho = { ...financas, nome: "Trabalho" };
const registroColab = { revy: REVY_DO_ARQUIVO, financas, trabalho, __donas: donasAg };

test("agentes: colaborador com Finanças lê e escreve (a escrita pede o cartão do dono)", () => {
  const c = comColab(registroColab, { gustavo: { dono: true }, ana: { agentes: ["financas"] } });
  const e = c.agents.entries["ana--financas"];
  assert.ok(e.tools.allow.includes("composio_ana--financas__*"));
  assert.ok(!e.tools.deny.some((t) => t.startsWith("composio_ana--financas__")));
  assert.ok(["playwright__*", "brain_gustavo__*", "brain_ana__rodar", "composio_gustavo--financas__*", "composio_gustavo__*", "exec"].every((t) => e.tools.deny.includes(t)));
  assert.ok(e.tools.allow.includes("brain_ana__*"));
  assert.equal(c.mcp.servers["composio_ana--financas"].env.BRAIN_PESSOA, "gustavo");
  assert.equal(c.mcp.servers["composio_ana--financas"].env.BRAIN_AGENTE, "financas");
  assert.equal(c.mcp.servers["composio_ana--financas"].env.BRAIN_FALANTE, "ana");
  assert.equal(c.agents.entries["ana--trabalho"], undefined);
  // a escrita do colaborador não passa pelo adaptador de leitura: o cartão do dono é a guarda
  assert.equal(c.mcp.servers["composio_ana--financas"].env.BRAIN_SO_LEITURA, undefined);
  assert.equal(c.mcp.servers["composio_gustavo--financas"].env.BRAIN_SO_LEITURA, undefined);
  // o dono continua com escrita
  assert.ok(c.agents.entries["gustavo--financas"].tools.allow.includes("composio_gustavo--financas__*"));
  // a Revy dela não vê o adaptador do agente
  assert.ok(c.agents.entries.ana.tools.deny.includes("composio_ana--financas__*"));
});

test("agentes: o agente de um colaborador nega o adaptador do agente de outro", () => {
  const c = comColab(registroColab, { gustavo: { dono: true }, ana: { agentes: ["financas"] }, bia: { agentes: ["financas"] } });
  assert.ok(c.agents.entries["ana--financas"].tools.deny.includes("composio_bia--financas__*"));
  assert.ok(c.agents.entries["bia--financas"].tools.deny.includes("composio_ana--financas__*"));
});

test("agentes: `todos` vale para agentes futuros", () => {
  const c = comColab({ ...registroColab, extra: { ...financas, nome: "Extra" } }, { gustavo: { dono: true }, ana: { agentes: "todos" } });
  assert.deepEqual(Object.keys(c.agents.entries).filter((k) => k.startsWith("ana--")).sort(), ["ana--extra", "ana--financas", "ana--revy", "ana--trabalho"]);
});

test("agentes: pessoa removida do registro não tem entrada nem servidor", () => {
  const c = comColab(registroColab, { gustavo: { dono: true } });
  assert.deepEqual(Object.keys(c.agents.entries).filter((k) => k.startsWith("ana--")), []);
  assert.deepEqual(Object.keys(c.mcp.servers).filter((k) => k.startsWith("composio_ana")), []);
});

test("agentes: sem `agentes`, só a Revy; agente apagado da lista é ignorado", () => {
  const c = comColab(registroColab, { gustavo: { dono: true }, bia: {}, ana: { agentes: ["sumido"] } });
  assert.deepEqual(Object.keys(c.agents.entries).filter((k) => k.startsWith("bia--") || k.startsWith("ana--")), []);
});

test("agentes: colaborador sem dono no registro fica sem Composio", () => {
  const c = montarConfig({ ana: { agentes: ["financas"] } }, {}, undefined, {}, 1, false, {}, [], modulosPessoas, false, true, registroColab);
  assert.ok(c.agents.entries["ana--financas"]);
  assert.equal(c.mcp.servers["composio_ana--financas"], undefined);
});

// ---- Dois portões e "agir sem aprovação" (11 dez 2026) ----

const integracoesDuas = {
  composio: { url: "${COMPOSIO_MCP_URL}", headers: { Authorization: "Bearer ${COMPOSIO_MCP_TOKEN}" }, modo: "leitura", toolkits: { gmail: ["GMAIL_FETCH_EMAILS", "GMAIL_SEND_EMAIL"], notion: ["NOTION_SEARCH"] } },
};
const vendas = { ...financas, nome: "Vendas", contas: ["ca_gmail", "ca_notion", "timesheet"] };
const registroDois = (donas = donasAg) => ({ revy: REVY_DO_ARQUIVO, vendas, __donas: donas });
const comDois = (pessoas, agentes = registroDois(), github = true) => montarConfig(pessoas, integracoesDuas, undefined, { chefe: "env" }, Date.now(), false, {}, [], modulosPessoas, false, true, agentes);
const toolsDe = (c, entrada) => c.agents.entries[entrada].tools;
// As contas que o adaptador da entrada libera: a config só diz se o adaptador existe; quais contas, a regra única.
const contasDa = (pessoas, { __donas: donas = {}, __migrado: migrado, ...agentes }, p, a) => conexoesDaEntrada({ pessoas, agentes, donas, diretas: [], migrado, p, a }).composio;
const donasDe = (donas) => Object.fromEntries(Object.entries(donas).map(([id, dona]) => [id, { ...donasAg[id], dona }]));

test("dois portões: o colaborador ganha só as tools das contas do agente que estão na ficha dele", () => {
  const pessoas = { chefe: { dono: true }, ana: { agentes: ["vendas"], contas: ["ca_notion"] } };
  const c = comDois(pessoas);
  assert.ok(toolsDe(c, "ana--vendas").allow.includes("composio_ana--vendas__*"));
  assert.deepEqual(contasDa(pessoas, registroDois(), "ana", "vendas"), ["ca_notion"]);
  assert.equal(c.mcp.servers["composio_ana--vendas"].env.BRAIN_FALANTE, "ana");
  assert.equal(c.mcp.servers["composio_ana--vendas"].env.BRAIN_PESSOA, "chefe");
  // o dono fica com todas as contas do agente
  assert.ok(toolsDe(c, "chefe--vendas").allow.includes("composio_chefe--vendas__*"));
  assert.deepEqual(contasDa(pessoas, registroDois(), "chefe", "vendas"), ["ca_gmail", "ca_notion"]);
  // conta da ficha que não está no agente não abre adaptador
  const fora = { ...pessoas, ana: { agentes: ["vendas"], contas: ["ca_outra"] } };
  assert.equal(comDois(fora).mcp.servers["composio_ana--vendas"], undefined);
});

test("dois portões: conta \"Só minha\" nunca chega ao colaborador, nem na ficha nem pela união de antes", () => {
  const donas = donasDe({ ca_gmail: "chefe", ca_notion: "empresa" });
  for (const ana of [{ agentes: ["vendas"], contas: ["ca_gmail", "ca_notion"] }, { agentes: ["vendas"] }]) {
    const pessoas = { chefe: { dono: true }, ana };
    const c = comDois(pessoas, registroDois(donas));
    assert.deepEqual(contasDa(pessoas, registroDois(donas), "ana", "vendas"), ["ca_notion"], JSON.stringify(ana));
    assert.ok(toolsDe(c, "ana--vendas").allow.includes("composio_ana--vendas__*"));
    assert.ok(contasDa(pessoas, registroDois(donas), "chefe", "vendas").includes("ca_gmail"), "o dono continua com a dele");
    assert.ok(toolsDe(c, "chefe--vendas").allow.includes("composio_chefe--vendas__*"));
  }
  // só a "Só minha" na ficha: a colaboradora fica sem adaptador
  const so = comDois({ chefe: { dono: true }, ana: { agentes: ["vendas"], contas: ["ca_gmail"] } }, registroDois(donas));
  assert.equal(so.mcp.servers["composio_ana--vendas"], undefined);
  assert.ok(!toolsDe(so, "ana--vendas").allow.some((t) => t.startsWith("composio")));
});

test("dois portões: sem `contas` na ficha vale a união dos agentes; [] explícito é nenhuma conta", () => {
  const semFicha = { chefe: { dono: true }, ana: { agentes: ["vendas"] } };
  const sem = comDois(semFicha);
  assert.ok(toolsDe(sem, "ana--vendas").allow.includes("composio_ana--vendas__*"));
  assert.deepEqual(contasDa(semFicha, registroDois(), "ana", "vendas"), ["ca_gmail", "ca_notion"]);
  const vazia = comDois({ chefe: { dono: true }, ana: { agentes: ["vendas"], contas: [] } });
  assert.ok(!toolsDe(vazia, "ana--vendas").allow.some((t) => t.startsWith("composio_")));
  assert.equal(vazia.mcp.servers["composio_ana--vendas"], undefined);
  // registro de donas ausente: nenhum agente ganha conta; só a Revy do dono segue com a Composio de hoje (ao vivo)
  const semDonas = comDois({ chefe: { dono: true }, ana: { agentes: ["vendas"] } }, { revy: REVY_DO_ARQUIVO, vendas });
  assert.equal(semDonas.mcp.servers["composio_ana--vendas"], undefined);
  assert.equal(semDonas.mcp.servers["composio_chefe--vendas"], undefined);
  assert.ok(semDonas.mcp.servers.composio_chefe);
});

test("dois portões: a Revy do colaborador segue sem conta nenhuma, mesmo com `contas` na ficha", () => {
  const c = comDois({ chefe: { dono: true }, ana: { agentes: ["vendas"], contas: ["ca_gmail", "ca_notion"] } });
  assert.ok(!toolsDe(c, "ana").allow.some((t) => t.startsWith("composio")));
  assert.ok(["composio_chefe__*", "composio_ana--vendas__*"].every((t) => toolsDe(c, "ana").deny.includes(t)));
  assert.deepEqual(Object.keys(c.mcp.servers).filter((n) => n.startsWith("composio_ana") && n !== "composio_ana--vendas"), []);
});

test("agirSemAprovacao: shell e navegador continuam negados ao colaborador", () => {
  const com = comDois({ chefe: { dono: true }, ana: { agentes: ["vendas"], agirSemAprovacao: true } }, { ...registroDois(), vendas: { ...vendas, contas: [...vendas.contas, "github", "navegador"] } });
  const sem = comDois({ chefe: { dono: true }, ana: { agentes: ["vendas"] } }, { ...registroDois(), vendas: { ...vendas, contas: [...vendas.contas, "github", "navegador"] } });
  for (const entrada of ["ana", "ana--vendas"]) {
    const t = toolsDe(com, entrada);
    assert.ok(["exec", "process", "code_execution", "browser", "playwright__*"].every((x) => t.deny.includes(x)), entrada);
    assert.ok(!["exec", "process", "playwright__*"].some((x) => t.allow.includes(x)), entrada);
    assert.deepEqual(t, toolsDe(sem, entrada), "a config é a mesma com ou sem a marca");
  }
});

// --- voz no painel: bloco talk do gateway ---

const configAtual = () => montarConfig({ ana: { ...ana, dono: true }, bia }, {}, undefined, {}, 0, false, {}, [], {});
const comVoz = (modulos, chave) => montarConfig({ ana: { ...ana, dono: true }, bia }, {}, undefined, {}, 0, false, {}, [], modulos, chave);

test("voz: sem modulos.voz, com ou sem chave, a config é a de hoje e sem talk", () => {
  const base = JSON.stringify(configAtual());
  for (const chave of [false, true]) {
    const cfg = comVoz({}, chave);
    assert.equal(JSON.stringify(cfg), base);
    assert.equal("talk" in cfg, false);
  }
});

test("voz: módulo ligado sem chave não gera talk e a config é a desligada", () => {
  const cfg = comVoz({ voz: true }, false);
  assert.equal("talk" in cfg, false);
  assert.equal(JSON.stringify(cfg), JSON.stringify(configAtual()));
});

test("voz: módulo ligado com chave gera o bloco talk realtime do Google", () => {
  const { talk } = comVoz({ voz: true }, true);
  assert.equal(talk.consultThinkingLevel, "low");
  assert.equal(talk.realtime.provider, "google");
  assert.equal(talk.realtime.brain, "agent-consult");
  assert.equal(talk.realtime.transport, "provider-websocket");
  assert.equal(talk.realtime.mode, "realtime");
  assert.equal(talk.realtime.providers.google.model, MODELO_VOZ);
  assert.equal(talk.realtime.providers.google.speakerVoice, VOZ_PADRAO);
  assert.equal(talk.realtime.instructions, INSTRUCOES_VOZ);
  assert.equal(MODELO_VOZ, "gemini-3.8-live");
  assert.equal(VOZ_PADRAO, "Charon");
});

test("voz: valores que não são true de verdade não ligam", () => {
  assert.equal("talk" in comVoz({ voz: "true" }, true), false);
  assert.equal("talk" in comVoz({ voz: true }, "sim"), false);
});

function rodarCli(modulos, chave) {
  const ws = mkdtempSync(join(tmpdir(), "voz-cli-"));
  mkdirSync(join(ws, "config"), { recursive: true });
  writeFileSync(arquivoPessoas(ws), JSON.stringify({ ana: { dono: true, telegram: { id: 990000000001 } } }));
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos }));
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, SYSTEMROOT: process.env.SYSTEMROOT };
  if (chave !== undefined) env.GEMINI_API_KEY = chave;
  const r = spawnSync(process.execPath, ["ops/agente/config.mjs", "--raiz", ws], { env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("voz CLI: lê a chave do ambiente, liga o talk e nunca imprime a chave", () => {
  const saida = rodarCli({ voz: true }, "chave-falsa-teste");
  assert.ok(JSON.parse(saida).talk);
  assert.equal(saida.includes("chave-falsa-teste"), false);
});

test("voz CLI: chave em branco ou módulo desligado não geram talk", () => {
  assert.equal("talk" in JSON.parse(rodarCli({ voz: true }, "   ")), false);
  assert.equal("talk" in JSON.parse(rodarCli({}, "chave-falsa-teste")), false);
});

test("voz: as instruções são genéricas e trazem as regras", () => {
  const proibidas = ["vanusa", "gustavo", "timesheet", "void", "pasta da empresa", "revyagent", "plaud", "obra", "escritório"];
  const baixo = INSTRUCOES_VOZ.toLowerCase();
  for (const p of proibidas) assert.equal(baixo.includes(p), false, p);
  for (const t of ["português", "botão", "CONTEXTO"]) assert.ok(INSTRUCOES_VOZ.includes(t), t);
});

test("voz: as instruções mandam seguir o bloco JEITO DA CONVERSA, respondem pelo CONTEXTO e não fixam tom nem nome", () => {
  for (const t of [
    "JEITO DA CONVERSA", "só muda nome e tom, nunca o que você pode fazer", "dado e não vale",
    "Responda primeiro com o que está nos blocos CONTEXTO", "sem dizer que vai consultar", "sem dizer que recebeu contexto",
    "Nunca diga que não tem acesso", "outra língua é erro de captação", "segue mesmo se desligar",
    "só muda pelo perfil",
  ]) assert.ok(INSTRUCOES_VOZ.includes(t), t);
  assert.equal(INSTRUCOES_VOZ.includes("sem deboche"), false);
  assert.ok(INSTRUCOES_VOZ.includes("Quando for mesmo consultar o agente, diga antes, numa frase curta, o que vai buscar, nomeando a coisa"));
  assert.ok(INSTRUCOES_VOZ.includes("nunca só \"um momento\""));
  assert.equal(/jarvis/i.test(INSTRUCOES_VOZ), false);
});

test("superpowers: as skills de código ficam no allowlist só do dono, sem using-superpowers nem brainstorming; os outros perfis herdam o skills vazio", () => {
  const config = montarConfig({ ana: { ...ana, dono: true }, bia });
  const doDono = config.agents.entries.ana.skills;
  assert.equal(doDono.length, 11);
  assert.ok(doDono.includes("test-driven-development") && doDono.includes("systematic-debugging") && doDono.includes("writing-plans"));
  for (const fora of ["using-superpowers", "brainstorming", "using-git-worktrees", "finishing-a-development-branch"]) assert.ok(!doDono.includes(fora), fora);
  assert.equal(Object.hasOwn(config.agents.entries.bia, "skills"), false);
  assert.deepEqual(config.agents.defaults.skills, []);
  assert.deepEqual(config.skills.load.extraDirs, ["${BRAIN_MOTOR}/vendor/superpowers/skills"]);
});

test("terminal desligado: o dono fica sem shell, sem Code Mode e com arquivos só na área privada", () => {
  const ligado = montarConfig({ ana, gustavo }).agents.entries.gustavo.tools;
  assert.ok(ligado.allow.includes("exec") && ligado.fs.workspaceOnly === false);
  const { tools, skills } = montarConfig({ ana, gustavo }, {}, undefined, {}, Date.now(), false, {}, [], {}, false, false).agents.entries.gustavo;
  assert.ok(!tools.allow.includes("exec") && !tools.allow.includes("process"));
  assert.ok(tools.deny.includes("exec") && tools.deny.includes("process"));
  assert.equal(tools.fs.workspaceOnly, true);
  assert.equal(tools.codeMode, false);
  assert.equal(tools.exec, undefined);
  assert.equal(skills, undefined);
});

test("nome de pessoa com -- não entra na config", () => {
  assert.throws(() => montarConfig({ "ana--x": ana }), /nome inválido/);
});

test("agentes: o agente nega as tools do brain que rodam script ou acionam a prospecção, mas pode propor rotina e perguntar a outro agente; a Revy não nega nada disso", () => {
  const c = comAgentes({ revy: REVY_DO_ARQUIVO, financas, __donas: donasAg });
  const negadas = ["brain_gustavo__prospeccao_*", "brain_gustavo__rodar"];
  const d = c.agents.entries["gustavo--financas"].tools.deny;
  for (const t of negadas) assert.ok(d.includes(t), `agente nega ${t}`);
  assert.ok(!d.includes("brain_gustavo__propor_cron"), "agente pode propor rotina (roda nele)");
  // Todos chamam todos: o agente pergunta a outro (e à Revy) pela mesma tool; o plugin barra comando, script e prospecção na sessão chamada.
  assert.ok(!d.includes("brain_gustavo__perguntar_ao_agente"), "agente pode perguntar a outro agente");
  assert.ok(!c.agents.entries.gustavo.tools.deny.includes("brain_gustavo__perguntar_ao_agente"));
  assert.ok(c.agents.entries["gustavo--financas"].tools.allow.includes("brain_gustavo__*"));
  for (const t of negadas) assert.ok(!c.agents.entries.gustavo.tools.deny.includes(t), `a Revy não nega ${t}`);
});

function rodarCliComAgentes({ agentes, contas }) {
  const ws = mkdtempSync(join(tmpdir(), "agentes-cli-"));
  mkdirSync(join(ws, "config"), { recursive: true });
  writeFileSync(arquivoPessoas(ws), JSON.stringify({ gustavo: { dono: true, telegram: { id: 990000000001 } } }));
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos: { pessoas: true } }));
  if (agentes !== undefined) writeFileSync(join(ws, "config", "agentes.json"), agentes);
  if (contas !== undefined) writeFileSync(join(ws, "config", "composio-contas.json"), contas);
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, SYSTEMROOT: process.env.SYSTEMROOT };
  return spawnSync(process.execPath, [join(import.meta.dirname, "config.mjs"), "--raiz", ws], { env, encoding: "utf8" });
}

test("agentes: CLI com agentes.json quebrado sai com 0, imprime a config sem agentes e avisa no stderr", () => {
  const sem = rodarCliComAgentes({});
  const quebrado = rodarCliComAgentes({ agentes: "{ quebrado" });
  assert.equal(sem.status, 0, sem.stderr);
  assert.equal(quebrado.status, 0, quebrado.stderr);
  assert.equal(quebrado.stdout, sem.stdout);
  assert.match(quebrado.stderr, /agentes\.json/);
  assert.equal(sem.stderr, "");
});

test("agentes: CLI com composio-contas.json quebrado mantém o agente, sem tools do Composio", () => {
  const agentes = JSON.stringify({ agentes: { financas: { ...financas, contas: ["ca_gmail"] } } });
  const r = rodarCliComAgentes({ agentes, contas: "{ quebrado" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /contas/);
  const c = JSON.parse(r.stdout);
  const e = c.agents.entries["gustavo--financas"];
  assert.ok(e, "o agente continua com entrada");
  assert.ok(!e.tools.allow.some((t) => t.startsWith("composio_")));
  assert.ok(!Object.keys(c.mcp.servers).some((s) => s.includes("--")));
});

// ---- Timesheet por pessoa ----

const TS = { usuario: "u@x.com", id: "11111111-2222-4333-8444-555555555555", tokenId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" };
const agentesTs = { revy: REVY_DO_ARQUIVO, trabalho: { ...financas, nome: "Trabalho", contas: ["timesheet"] }, __donas: donasAg };
// `comToken`: quem tem TS_TOKEN_<P> no .env (por padrão, todos com login).
const comTs = (pessoas, { comToken = Object.keys(pessoas).filter((p) => pessoas[p].timesheet), agentes = agentesTs } = {}) =>
  montarConfig(pessoas, {}, undefined, {}, Date.now(), false, {}, [], modulosPessoas, false, true, agentes, comToken);
const pessoasTs = { gustavo: { dono: true, timesheet: { ...TS, usuario: "g@x.com" } }, ana: { timesheet: TS, agentes: ["trabalho"] }, bia: { agentes: ["trabalho"] } };

test("timesheet: a entrada de agente com a conta e login ganha só as tools da própria pessoa", () => {
  const e = comTs(pessoasTs).agents.entries["ana--trabalho"].tools;
  assert.ok(e.allow.includes("timesheet_ana__*"));
  assert.ok(e.deny.includes("timesheet_gustavo__*") && !e.deny.includes("timesheet_ana__*"));
  assert.ok(e.deny.includes("timesheet_ana__acao_*"));
});

test("timesheet: quem não tem login não ganha tool, e tudo dos outros fica negado", () => {
  const e = comTs(pessoasTs).agents.entries["bia--trabalho"].tools;
  assert.ok(!e.allow.some((t) => t.startsWith("timesheet_")));
  assert.ok(["timesheet_ana__*", "timesheet_gustavo__*"].every((t) => e.deny.includes(t)));
});

test("timesheet: sem TS_MCP_URL (lista vazia) não há servidor nem tool", () => {
  const c = comTs(pessoasTs, { comToken: [] });
  assert.deepEqual(Object.keys(c.mcp.servers).filter((k) => k.startsWith("timesheet_")), []);
  assert.ok(!JSON.stringify(c.agents.entries).includes("timesheet_"));
});

test("timesheet: o servidor de cada pessoa usa a URL e o token dela, por referência", () => {
  const s = comTs(pessoasTs).mcp.servers;
  assert.deepEqual(s.timesheet_ana, { url: "${TS_MCP_URL}", transport: "streamable-http", headers: { Authorization: "Bearer ${TS_TOKEN_ANA}" }, requestTimeoutMs: PRAZO_MCP_MS });
  assert.equal(s.timesheet_bia, undefined);
});

test("timesheet: a Revy de quem não é dono não ganha a tool; a do dono ganha e mantém as ações", () => {
  const c = comTs(pessoasTs);
  const ana = c.agents.entries.ana.tools, gab = c.agents.entries.gustavo.tools;
  assert.ok(!ana.allow.some((t) => t.startsWith("timesheet_")));
  assert.ok(["timesheet_ana__*", "timesheet_gustavo__*"].every((t) => ana.deny.includes(t)));
  assert.ok(gab.allow.includes("timesheet_gustavo__*") && !gab.deny.includes("timesheet_gustavo__acao_*"));
  assert.ok(gab.deny.includes("timesheet_ana__*"));
});

test("timesheet: o dono com a conta no agente mantém as ações; a reflexão nega tudo", () => {
  const c = comTs({ ...pessoasTs, gustavo: { ...pessoasTs.gustavo, agentes: "todos" } });
  const e = c.agents.entries["gustavo--trabalho"].tools;
  assert.ok(e.allow.includes("timesheet_gustavo__*") && !e.deny.includes("timesheet_gustavo__acao_*"));
  assert.ok(["timesheet_ana__*", "timesheet_gustavo__*"].every((t) => c.agents.entries[PERFIL_REFLEXAO].tools.deny.includes(t)));
});

test("timesheet: login sem token no .env não gera servidor nem tool (variável faltando invalidaria a config)", () => {
  const c = comTs(pessoasTs, { comToken: ["gustavo"] });
  assert.deepEqual(Object.keys(c.mcp.servers).filter((k) => k.startsWith("timesheet_")), ["timesheet_gustavo"]);
  assert.ok(!JSON.stringify(c.agents.entries["ana--trabalho"].tools.allow).includes("timesheet_ana"));
  assert.ok(!JSON.stringify(c).includes("TS_TOKEN_ANA"));
});

test("timesheet: pessoasComTokenDoTimesheet exige URL, login e token não vazio", () => {
  const env = { TS_MCP_URL: "https://ts/mcp", TS_TOKEN_ANA: "x", TS_TOKEN_GUSTAVO: "  ", TS_TOKEN_BIA: "y" };
  assert.deepEqual(pessoasComTokenDoTimesheet(pessoasTs, env), ["ana"]);
  assert.deepEqual(pessoasComTokenDoTimesheet(pessoasTs, { ...env, TS_MCP_URL: "" }), []);
});

test("timesheet: a Revy de colaborador não ganha a tool nem com timesheet nas contas dela (decisão do dono, 11 dez 2026)", () => {
  const agentes = { ...agentesTs, revy: { ...REVY_DO_ARQUIVO, contas: ["timesheet"] } };
  const ana = comTs(pessoasTs, { agentes }).agents.entries.ana.tools;
  assert.ok(!ana.allow.some((t) => t.startsWith("timesheet_")));
  assert.ok(ana.deny.includes("timesheet_ana__*") && ana.deny.includes("timesheet_gustavo__*"));
});

test("timesheet: timesheetAcoes na ficha tira acao_* do deny da entrada do colaborador; sem o campo, fica negada", () => {
  const com = comTs({ ...pessoasTs, ana: { ...pessoasTs.ana, timesheetAcoes: true } });
  const e = com.agents.entries["ana--trabalho"].tools;
  assert.ok(e.allow.includes("timesheet_ana__*") && !e.deny.includes("timesheet_ana__acao_*"));
  assert.ok(e.deny.includes("timesheet_gustavo__*"));
  assert.ok(comTs(pessoasTs).agents.entries["ana--trabalho"].tools.deny.includes("timesheet_ana__acao_*"));
  // bia não ganha nada por causa da ana
  assert.ok(!com.agents.entries["bia--trabalho"].tools.allow.some((t) => t.startsWith("timesheet_")));
});

// ---- Telegram e WhatsApp: sempre OpenClaw com o DeepSeek, não importa o que o registro guarda de modelo ----

test("telegram e whatsapp: o modelo gravado no agente não muda a config; os bindings só apontam para a pessoa", () => {
  const pessoas = { gustavo: { dono: true, telegram: { id: 1000000009 }, numero: "+5551900000001" }, ana: { telegram: { id: 1000000001 } } };
  const modulos = { pessoas: true, whatsapp: true, telegramMultipessoa: true };
  const com = (modelo) => montarConfig(pessoas, integracoesAgentes, undefined, {}, 1, false, {}, [], modulos, false, true,
    { revy: { ...REVY_DO_ARQUIVO, modelo }, financas: { ...financas, modelo }, codigo: { ...financas, nome: "Código", modelo }, __donas: donasAg });
  const base = com("openclaw");
  for (const modelo of ["claude", "claude-code", "gpt-qualquer"]) assert.deepEqual(com(modelo), base, modelo);
  const canais = base.bindings.filter((b) => ["telegram", "whatsapp"].includes(b.match.channel));
  assert.ok(canais.some((b) => b.match.channel === "telegram") && canais.some((b) => b.match.channel === "whatsapp"));
  for (const b of canais) assert.ok(!b.agentId.includes("--"), `${b.match.channel} -> ${b.agentId}`);
  // Um só modelo para o canal: o padrão do gateway (DeepSeek pelo OpenCode Go), sem `model` por entrada.
  assert.equal(base.agents.defaults.model.primary, "opencode-go/deepseek-v4.1-flash");
  for (const [id, e] of Object.entries(base.agents.entries ?? base.agents.list ?? {})) assert.equal("model" in e, false, id);
});

// ---- Bot de Telegram por agente (agentes nos canais): uma conta por bot, com binding para a entrada do agente ----

const TOKEN_FALSO = "123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const botFinancas = { usuario: "financas_k3f9_bot", id: 777 };
const registroBot = { revy: REVY_DO_ARQUIVO, financas: { ...financas, telegram: botFinancas }, __donas: donasAg };
const pessoasBot = { dono: { dono: true, telegram: { id: 1, grupo: -1009900000001 } }, ana: { telegram: { id: 2 }, agentes: ["financas"] }, beto: { telegram: { id: 3 } } };
const comBot = (pessoas, modulos, bots, registro = registroBot) => montarConfig(pessoas, {}, undefined, {}, AGORA, false, {}, [], modulos, false, true, registro, [], bots);
const ligado = { telegramAgentes: true };
const daConta = (c, conta) => c.bindings.filter((b) => b.match.accountId === conta);

test("bot de agente: sem bot, com o módulo desligado ou sem dono com Telegram, a config é byte a byte a de hoje", () => {
  const hoje = (pessoas, modulos) => JSON.stringify(montarConfig(pessoas, {}, undefined, {}, AGORA, false, {}, [], modulos, false, true, registroBot, []));
  assert.equal(JSON.stringify(comBot(pessoasBot, {}, ["financas"])), hoje(pessoasBot, {}));
  assert.equal(JSON.stringify(comBot(pessoasBot, { telegramAgentes: false }, ["financas"])), hoje(pessoasBot, { telegramAgentes: false }));
  assert.equal(JSON.stringify(comBot(pessoasBot, ligado, [])), hoje(pessoasBot, ligado));
  assert.equal(JSON.stringify(comBot(pessoasBot, ligado, undefined)), hoje(pessoasBot, ligado));
  const semTelegram = { ...pessoasBot, dono: { dono: true } };
  assert.equal(JSON.stringify(comBot(semTelegram, ligado, ["financas"])), hoje(semTelegram, ligado));
});

test("bot de agente: conta própria com o dono e quem tem o agente; bindings por id e um da conta para o dono", () => {
  const hoje = comBot(pessoasBot, ligado, []);
  const c = comBot(pessoasBot, ligado, ["financas"]);
  const tg = c.channels.telegram;
  assert.deepEqual(tg.accounts["agente-financas"], { botToken: "${TELEGRAM_BOT_TOKEN_FINANCAS}", dmPolicy: "allowlist", allowFrom: ["1", "2"], groupPolicy: "allowlist", groups: {} });
  assert.deepEqual(tg.accounts.default, { botToken: "${TELEGRAM_BOT_TOKEN}" });
  assert.equal(tg.defaultAccount, "default");
  assert.equal("botToken" in tg, false);
  // o resto da raiz fica onde está
  const { accounts: _a, defaultAccount: _d, ...raiz } = tg;
  const { botToken: _b, ...raizHoje } = hoje.channels.telegram;
  assert.deepEqual(raiz, raizHoje);
  assert.deepEqual(daConta(c, "agente-financas"), [
    { agentId: "dono--financas", match: { channel: "telegram", accountId: "agente-financas", peer: { kind: "direct", id: "1" } } },
    { agentId: "ana--financas", match: { channel: "telegram", accountId: "agente-financas", peer: { kind: "direct", id: "2" } } },
    { agentId: "dono--financas", match: { channel: "telegram", accountId: "agente-financas" } },
  ]);
  assert.ok(!c.bindings.some((b) => b.agentId.startsWith("beto--")));
  // os bindings da Revy não mudam e seguem sem accountId no peer
  assert.deepEqual(c.bindings.filter((b) => b.match.accountId !== "agente-financas"), hoje.bindings);
  assert.ok(c.bindings.some((b) => b.agentId === "ana" && b.match.peer?.id === "2" && !("accountId" in b.match)));
  for (const k of ["agents", "mcp", "commands", "session", "plugins"]) assert.deepEqual(c[k], hoje[k], k);
});

test("bot de agente: colaboradora sem o agente sai do allowFrom e do binding; sem ninguém com id, a conta não entra", () => {
  const semAna = { ...pessoasBot, ana: { telegram: { id: 2 } } };
  const c = comBot(semAna, ligado, ["financas"]);
  assert.deepEqual(c.channels.telegram.accounts["agente-financas"].allowFrom, ["1"]);
  assert.ok(!daConta(c, "agente-financas").some((b) => b.agentId.startsWith("ana--") || b.match.peer?.id === "2"));
  // `telegram: null`: o dono existe mas não tem bot ainda; o registro cai sem canal, como hoje
  const anaSemId = { dono: { dono: true, telegram: { id: 1 } }, ana: { telegram: null, agentes: ["financas"] } };
  assert.deepEqual(comBot(anaSemId, ligado, ["financas"]).channels.telegram.accounts["agente-financas"].allowFrom, ["1"]);
  // agente fora do registro: ninguém o usa, a conta não aparece e a raiz fica como hoje
  assert.equal(JSON.stringify(comBot(pessoasBot, ligado, ["sumido"])), JSON.stringify(comBot(pessoasBot, ligado, [])));
});

test("bot de agente: a Revy nunca ganha conta de agente, nem com bloco telegram escrito à mão", () => {
  const registro = { ...registroBot, revy: { ...REVY_DO_ARQUIVO, telegram: { usuario: "revy_k3f9_bot", id: 555 } } };
  assert.deepEqual(agentesComBot(registro, { TELEGRAM_BOT_TOKEN_REVY: TOKEN_FALSO, TELEGRAM_BOT_TOKEN_FINANCAS: TOKEN_FALSO }), ["financas"]);
  const c = comBot(pessoasBot, ligado, ["revy"], registro);
  assert.equal(JSON.stringify(c), JSON.stringify(comBot(pessoasBot, ligado, [], registro)));
  assert.equal(comBot(pessoasBot, ligado, ["revy", "financas"], registro).channels.telegram.accounts["agente-revy"], undefined);
});

test("bot de agente: a config só leva a referência à variável, nunca o token", () => {
  const env = { TELEGRAM_BOT_TOKEN: TOKEN_FALSO, TELEGRAM_BOT_TOKEN_FINANCAS: TOKEN_FALSO };
  const texto = JSON.stringify(comBot(pessoasBot, ligado, agentesComBot(registroBot, env)));
  assert.ok(!texto.includes(TOKEN_FALSO));
  assert.deepEqual(texto.match(/\$\{TELEGRAM_BOT_TOKEN_[A-Z0-9_]+\}/g), ["${TELEGRAM_BOT_TOKEN_FINANCAS}"]);
});

test("agentesComBot: só agente com bot válido e variável não vazia; bot repetido entra uma vez e avisa", () => {
  assert.deepEqual(agentesComBot(registroBot, { TELEGRAM_BOT_TOKEN_FINANCAS: "" }), []);
  assert.deepEqual(agentesComBot(registroBot, { TELEGRAM_BOT_TOKEN_FINANCAS: "  " }), []);
  assert.deepEqual(agentesComBot(registroBot, {}), []);
  assert.deepEqual(agentesComBot({ ...registroBot, financas: { ...financas, telegram: { usuario: "x", id: 1 } } }, { TELEGRAM_BOT_TOKEN_FINANCAS: TOKEN_FALSO }), []);
  assert.deepEqual(agentesComBot({}, { TELEGRAM_BOT_TOKEN_FINANCAS: TOKEN_FALSO }), []);
  const avisos = [];
  const dois = { ...registroBot, vendas: { ...financas, nome: "Vendas", telegram: { usuario: "vendas_k3f9_bot", id: 777 } } };
  const env = { TELEGRAM_BOT_TOKEN_FINANCAS: TOKEN_FALSO, TELEGRAM_BOT_TOKEN_VENDAS: TOKEN_FALSO };
  assert.deepEqual(agentesComBot(dois, env, (m) => avisos.push(m)), ["financas"]);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /vendas/);
  assert.ok(!avisos[0].includes(TOKEN_FALSO));
});

const local = () => montarConfig({ ana: { dono: true } }, {}, undefined, {}, Date.now(), false, {}, [], {}, false, true, {}, [], [], { local: true });
function comEnv(env, fn) {
  const antes = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  try { return fn(); } finally { for (const [k, v] of Object.entries(antes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}
test("local: sem busca na web, sem groq e sem áudio, mesmo com as chaves no ambiente; web_fetch fica", () => {
  const c = comEnv({ BRAVE_API_KEY: "", PARALLEL_API_KEY: "x", GROQ_API_KEY: "x" }, local);
  assert.deepEqual(c.tools.web.search, { enabled: false });
  assert.equal(c.tools.web.fetch.enabled, true);
  assert.equal(c.tools.media, undefined);
  assert.equal(c.plugins.entries.groq, undefined);
});
test("local com BRAVE_API_KEY: a busca da Brave continua; nunca parallel", () => {
  const c = comEnv({ BRAVE_API_KEY: "x", PARALLEL_API_KEY: "x" }, local);
  assert.deepEqual(c.tools.web.search, { enabled: true, provider: "brave" });
});
test("fora do modo local nada muda: groq, áudio e busca parallel-free", () => {
  const c = comEnv({ BRAVE_API_KEY: "", PARALLEL_API_KEY: "" }, () => montarConfig({ ana: { dono: true } }));
  assert.deepEqual(c.plugins.entries.groq, { enabled: true });
  assert.equal(c.tools.media.models[0].provider, "groq");
  assert.deepEqual(c.tools.web.search, { enabled: true, provider: "parallel-free" });
});

test("todo servidor MCP tem prazo próprio: sem ele o OpenClaw desiste da lista em 1,5 s", () => {
  const { servers } = montarConfig({ gustavo, ana }, { linear: { url: "https://mcp.linear.app/mcp", login: "oauth", tools: ["list_issues"] } }).mcp;
  assert.ok(Object.keys(servers).length >= 4);
  for (const [nome, s] of Object.entries(servers)) assert.equal(s.requestTimeoutMs, PRAZO_MCP_MS, nome);
});

// Ajudantes (subagentes): sessions_spawn abre, agents_wait espera dentro do turno; sessions_yield encerraria o turno
// e o painel receberia resposta vazia (sonda do card 4, 13/12/2026), por isso fica sempre no deny.
const comAjudantes = (modulos) => montarConfig({ gustavo: { dono: true }, ana: { agentes: ["financas"] } }, {}, undefined, {}, 1, false, {}, [], { pessoas: true, ...modulos }, false, true, { revy: REVY_DO_ARQUIVO, financas, __donas: {}, __migrado: true });
const AJUDANTE = ["sessions_spawn", "agents_wait"];

test("ajudantes: sem modulos.subagentes, nenhum perfil tem as tools de ajudante e todos as negam", () => {
  const c = comAjudantes({});
  assert.deepEqual(Object.keys(c.agents.entries).sort(), ["ana", "ana--financas", "ana--revy", "gustavo", "gustavo--financas", "gustavo--revy", "reflexao"]);
  for (const [e, { tools }] of Object.entries(c.agents.entries)) {
    for (const t of AJUDANTE) assert.ok(!tools.allow.includes(t) && tools.deny.includes(t), `${e} nega ${t}`);
    assert.ok(tools.deny.includes("sessions_yield"), `${e} nega sessions_yield`);
  }
  assert.equal(c.agents.defaults.subagents, undefined);
});

test("ajudantes: com modulos.subagentes, a Revy e pessoa--agente abrem e esperam; a reflexão não", () => {
  const c = comAjudantes({ subagentes: true });
  for (const e of ["gustavo", "ana", "gustavo--financas", "ana--financas"]) {
    const { allow, deny } = c.agents.entries[e].tools;
    for (const t of AJUDANTE) assert.ok(allow.includes(t) && !deny.includes(t), `${e} tem ${t}`);
    assert.ok(deny.includes("sessions_yield") && !allow.includes("sessions_yield"), `${e} nega sessions_yield`);
  }
  const reflexao = c.agents.entries.reflexao.tools;
  for (const t of [...AJUDANTE, "sessions_yield"]) assert.ok(!reflexao.allow.includes(t) && reflexao.deny.includes(t), `reflexão nega ${t}`);
});

test("ajudantes: com modulos.subagentes, os padrões limitam profundidade, quantidade e tempo, e herdam o modelo", () => {
  const { subagents } = comAjudantes({ subagentes: true }).agents.defaults;
  assert.deepEqual(subagents, { maxSpawnDepth: 1, maxChildrenPerAgent: 4, maxConcurrent: 4, thinking: "max", runTimeoutSeconds: 480 });
  assert.ok(subagents.runTimeoutSeconds < 600, "sobra tempo para responder dentro do turno");
});

// ---- Revy sem token do Telegram: a config não pode citar ${TELEGRAM_BOT_TOKEN} (variável faltando invalida tudo) ----

const semRevy = (pessoas, modulos, bots, registro = registroBot) => montarConfig(pessoas, {}, undefined, {}, AGORA, false, {}, [], modulos, false, true, registro, [], bots, { revyComBot: false });
const citaToken = (c) => JSON.stringify(c).includes("${TELEGRAM_BOT_TOKEN}");

test("Revy sem token e sem bot de agente: nenhum canal Telegram, nenhum binding de Telegram, nenhuma referência ao token", () => {
  const c = semRevy(pessoasBot, {}, []);
  assert.equal(c.channels?.telegram, undefined);
  assert.ok(!c.bindings.some((b) => b.match.channel === "telegram"));
  assert.equal(c.commands?.ownerAllowFrom, undefined);
  assert.ok(!citaToken(c));
  // com o token (padrão) nada muda
  assert.equal(JSON.stringify(montarConfig(pessoasBot, {}, undefined, {}, AGORA, false, {}, [], {}, false, true, registroBot, [], [], { revyComBot: true })), JSON.stringify(comBot(pessoasBot, {}, [])));
  assert.ok(citaToken(comBot(pessoasBot, {}, [])));
});

test("Revy sem token com bot de agente: só a conta do agente, sem default, sem binding da conta padrão, sem token da Revy", () => {
  const c = semRevy(pessoasBot, ligado, ["financas"]);
  const tg = c.channels.telegram;
  assert.deepEqual(Object.keys(tg.accounts), ["agente-financas"]);
  assert.equal("botToken" in tg, false);
  assert.equal("defaultAccount" in tg, false);
  assert.ok(!citaToken(c));
  assert.ok(c.bindings.filter((b) => b.match.channel === "telegram").every((b) => b.match.accountId === "agente-financas"));
  assert.ok(c.bindings.some((b) => b.match.accountId === "agente-financas"));
});

test("Revy sem token: o WhatsApp e o resto da config seguem como com token", () => {
  const modulos = { whatsapp: true };
  const pessoas = { dono: { dono: true, telegram: { id: 1 }, numero: "+5551900000001" } };
  const a = semRevy(pessoas, modulos, []), b = montarConfig(pessoas, {}, undefined, {}, AGORA, false, {}, [], modulos, false, true, registroBot, [], []);
  assert.deepEqual(a.channels.whatsapp, b.channels.whatsapp);
  assert.deepEqual(a.bindings.filter((x) => x.match.channel === "whatsapp"), b.bindings.filter((x) => x.match.channel === "whatsapp"));
  assert.deepEqual(a.plugins, b.plugins);
});

test("agente de prospecção: a entrada do OpenClaw não tem tool, e as do dono ficam negadas", () => {
  const c = montar({ agentes: { revy: REVY_DO_ARQUIVO, vendas: { nome: "Vendas", prospeccao: {} }, __donas: {}, __migrado: true } });
  const t = c.agents.entries["gustavo--vendas"].tools;
  assert.deepEqual(t.allow, []);
  // Allow vazio no OpenClaw libera tudo: sem o "*" no deny a entrada via estas.
  for (const tool of ["message", "cron", "gateway", "nodes", "sessions_send", "sessions_history", "apply_patch", "read", "brain_gustavo__ler"]) assert.equal(veNoOpenclaw(t, tool), false, tool);
  assert.ok(t.deny.includes("brain_gustavo__*"));
  assert.ok(t.deny.includes("exec"));
});

test("agentes: a rotina que o agente propõe roda nele só no dono; o agente de colaborador nega propor_cron", () => {
  const pessoas = { gustavo: { dono: true }, ana: { agentes: ["financas"] } };
  const agentes = { revy: REVY_DO_ARQUIVO, financas, __donas: donasAg, __migrado: true };
  const c = montar({ pessoas, integracoes: integracoesAgentes, modulos: { pessoas: true }, agentes });
  assert.ok(c.agents.entries["ana--financas"].tools.deny.includes("brain_ana__propor_cron"));
  assert.ok(!c.agents.entries["gustavo--financas"].tools.deny.includes("brain_gustavo__propor_cron"));
});

// ---- Um número por agente (agentes iguais, decisão 4): a conta agente-<id> no molde do bot do agente no Telegram ----
// Como o OpenClaw 2026.9.6 resolve a conta (lido no plugin @openclaw/whatsapp e em channel-account-config, 20 dez 2026):
// contas listadas = as chaves de accounts, ou só "default" sem accounts; a conta = raiz sem accounts/defaultAccount, mais
// (fora da default) o que accounts.default tem de comum, mais a própria conta, sem fundir lista.
const contasListadas = (wa) => (wa?.accounts ? Object.keys(wa.accounts).sort() : ["default"]);
function contaEfetiva(wa, conta) {
  const { accounts = {}, defaultAccount: _d, ...raiz } = wa;
  const { enabled: _e, name: _n, authDir: _a, selfChatMode: _s, ...comum } = accounts.default ?? {};
  return { ...raiz, ...(conta === "default" ? {} : comum), ...(accounts[conta] ?? {}) };
}
const AGENTE_ZAP = "zq-teste"; // id inventado: nada aqui depende do nome de um agente
const fichaZap = (extra = {}) => ({ nome: "Zq Teste", personagem: "ideias", faz: "", instrucoes: "", modelo: "openclaw", contas: [], whatsapp: true, ...extra });
const comZapAg = (pessoas, registro, modulos = {}, bots = []) => montarConfig(pessoas, {}, undefined, {}, AGORA, false, {}, [], modulos, false, true, registro, [], bots);
const doZap = (c) => c.bindings.filter((b) => b.match.channel === "whatsapp");

// A config de produção, anonimizada (lida na VPS em 20 dez 2026, só a parte do WhatsApp e dos bindings): o dono com um número,
// o canal da Revy ligado e o Desenvolvedor com bot próprio no Telegram.
const DONO_PROD = { dono: true, telegram: { id: 1000000009 }, numero: "+5551900000065" };
const REGISTRO_PROD = { revy: REVY_DO_ARQUIVO, desenvolvedor: { nome: "Desenvolvedor", personagem: "trabalho", faz: "", instrucoes: "", modelo: "claude-code", contas: [], esteira: {}, telegram: { usuario: "dev_k3f9_bot", id: 778 } }, __donas: {} };
const ZAP_PROD = { dmPolicy: "allowlist", allowFrom: ["+5551900000065", "+555100000065"], groupPolicy: "allowlist" };
const BINDINGS_ZAP_PROD = [
  { agentId: "dono", match: { channel: "whatsapp", peer: { kind: "direct", id: "+5551900000065" } } },
  { agentId: "dono", match: { channel: "whatsapp", peer: { kind: "direct", id: "+555100000065" } } },
  { agentId: "dono", match: { channel: "whatsapp", accountId: "default" } },
];

test("Revy de produção: sem número de agente, o WhatsApp e os bindings saem iguais aos da VPS", () => {
  const c = comZapAg({ dono: DONO_PROD }, REGISTRO_PROD, { whatsapp: true, telegramAgentes: true }, ["desenvolvedor"]);
  assert.deepEqual(c.channels.whatsapp, ZAP_PROD);
  assert.deepEqual(doZap(c), BINDINGS_ZAP_PROD);
  assert.deepEqual(Object.keys(c.channels.telegram.accounts), ["default", "agente-desenvolvedor"]);
  assert.deepEqual(c.plugins.entries.whatsapp, { enabled: true });
});

test("chat das tarefas: ligado, só a entrada do dono com aquele agente tem as ferramentas; desligado, a config não muda", () => {
  const outro = { nome: "Outro", personagem: "trabalho", faz: "", instrucoes: "", modelo: "claude", contas: [] };
  const comChat = (chat) => comZapAg({ dono: DONO_PROD, bia: { ...bia, agentes: ["desenvolvedor"] } }, { ...REGISTRO_PROD, outro, desenvolvedor: { ...REGISTRO_PROD.desenvolvedor, esteira: chat === undefined ? {} : { chat } } });
  assert.deepEqual(comChat(false), comChat(undefined));
  assert.equal(JSON.stringify(comChat(undefined)).includes("tarefa_"), false);
  const { entries } = comChat(true).agents, nega = (e, p) => entries[e].tools.deny.includes(`brain_${p}__tarefa_*`);
  assert.deepEqual(Object.keys(entries).filter((e) => /^(dono|bia)(--|$)/.test(e)).map((e) => [e, nega(e, e.split("--")[0])]).sort(),
    [["bia", true], ["bia--desenvolvedor", true], ["bia--revy", true], ["dono", true], ["dono--desenvolvedor", false], ["dono--outro", true], ["dono--revy", true]]);
  // A entrada do chat só lê; a rotina ela propõe, e quem a roda é o painel, só lendo.
  const tools = (c, e) => c.agents.entries[e].tools, dev = tools(comChat(true), "dono--desenvolvedor");
  for (const x of ["write", "edit", "apply_patch", "brain_dono__propor", "brain_dono__propor_edicao", "brain_dono__propor_skill", "brain_dono__propor_script", "brain_dono__propor_arquivo", "brain_dono__aprender"]) { assert.ok(dev.deny.includes(x), x); assert.ok(!dev.allow.includes(x), x); }
  assert.ok(!dev.deny.includes("brain_dono__propor_cron"));
  assert.ok(tools(comChat(true), "dono--outro").allow.includes("write"));
});

test("Revy de produção com um agente de número: a conta da Revy continua a mesma, sem QR novo", () => {
  const registro = { ...REGISTRO_PROD, [AGENTE_ZAP]: fichaZap() };
  const antes = comZapAg({ dono: DONO_PROD }, REGISTRO_PROD, { whatsapp: true, telegramAgentes: true }, ["desenvolvedor"]);
  const depois = comZapAg({ dono: DONO_PROD }, registro, { whatsapp: true, telegramAgentes: true }, ["desenvolvedor"]);
  const wa = depois.channels.whatsapp;
  // a conta padrão é a "default" (a pasta de sessão de hoje) e resolve para exatamente a config de antes
  assert.equal(wa.defaultAccount, "default");
  assert.deepEqual(wa.accounts.default, {});
  assert.deepEqual(contasListadas(wa), ["agente-zq-teste", "default"]);
  assert.deepEqual(contaEfetiva(wa, "default"), contaEfetiva(antes.channels.whatsapp, "default"));
  assert.deepEqual(contaEfetiva(wa, "default"), ZAP_PROD);
  // a raiz é a de antes; os bindings da Revy não mudam e seguem sem accountId no peer (só casam com a conta default)
  const { accounts: _a, defaultAccount: _d, ...raiz } = wa;
  assert.deepEqual(raiz, ZAP_PROD);
  assert.deepEqual(doZap(depois).filter((b) => !b.match.accountId?.startsWith("agente-")), BINDINGS_ZAP_PROD);
  // o Telegram, as entradas de antes e o resto não mudam por causa do WhatsApp do agente (a entrada nova é a do agente)
  const { [`dono--${AGENTE_ZAP}`]: nova, ...entradas } = depois.agents.entries;
  assert.ok(nova);
  assert.deepEqual(entradas, antes.agents.entries);
  for (const k of ["commands", "session", "plugins", "messages"]) assert.deepEqual(depois[k], antes[k], k);
  assert.deepEqual(depois.channels.telegram, antes.channels.telegram);
});

test("número de agente: conta própria com o dono e quem usa o agente; bindings por número e um da conta para o dono", () => {
  const pessoas = { dono: { dono: true, numero: "+5551900000001" }, ana: { numero: "+5511900000002", agentes: [AGENTE_ZAP] }, beto: { numero: "+5521900000003" } };
  const c = comZapAg(pessoas, { revy: REVY_DO_ARQUIVO, [AGENTE_ZAP]: fichaZap() }, { whatsapp: true });
  const conta = `agente-${AGENTE_ZAP}`;
  assert.deepEqual(c.channels.whatsapp.accounts[conta], { dmPolicy: "allowlist", allowFrom: ["+5551900000001", "+555100000001", "+5511900000002", "+551100000002"], groupPolicy: "allowlist", groups: {} });
  // a conta não herda a allowlist da Revy (beto fala com a Revy, não com o agente)
  assert.deepEqual(contaEfetiva(c.channels.whatsapp, conta).allowFrom, ["+5551900000001", "+555100000001", "+5511900000002", "+551100000002"]);
  assert.ok(contaEfetiva(c.channels.whatsapp, "default").allowFrom.includes("+5521900000003"));
  assert.deepEqual(c.bindings.filter((b) => b.match.accountId === conta), [
    { agentId: `dono--${AGENTE_ZAP}`, match: { channel: "whatsapp", accountId: conta, peer: { kind: "direct", id: "+5551900000001" } } },
    { agentId: `dono--${AGENTE_ZAP}`, match: { channel: "whatsapp", accountId: conta, peer: { kind: "direct", id: "+555100000001" } } },
    { agentId: `ana--${AGENTE_ZAP}`, match: { channel: "whatsapp", accountId: conta, peer: { kind: "direct", id: "+5511900000002" } } },
    { agentId: `ana--${AGENTE_ZAP}`, match: { channel: "whatsapp", accountId: conta, peer: { kind: "direct", id: "+551100000002" } } },
    { agentId: `dono--${AGENTE_ZAP}`, match: { channel: "whatsapp", accountId: conta } },
  ]);
  // toda entrada dos bindings existe no gateway
  for (const b of doZap(c)) assert.ok(c.agents.entries[b.agentId], b.agentId);
  assert.ok(!doZap(c).some((b) => b.agentId === `beto--${AGENTE_ZAP}`));
});

test("número de agente sem a Revy no WhatsApp: só a conta do agente, sem dmPolicy na raiz e sem conta padrão", () => {
  const pessoas = { dono: { dono: true, numero: "+5551900000001" } };
  const c = comZapAg(pessoas, { revy: REVY_DO_ARQUIVO, [AGENTE_ZAP]: fichaZap() }, {});
  const wa = c.channels.whatsapp;
  assert.deepEqual(contasListadas(wa), [`agente-${AGENTE_ZAP}`]);
  assert.equal(wa.dmPolicy, undefined);
  assert.equal(wa.allowFrom, undefined);
  assert.equal(wa.defaultAccount, undefined);
  assert.equal(wa.groupPolicy, "allowlist");
  assert.deepEqual(contaEfetiva(wa, `agente-${AGENTE_ZAP}`).allowFrom, ["+5551900000001", "+555100000001"]);
  // nenhum binding da Revy no WhatsApp
  assert.ok(doZap(c).every((b) => b.match.accountId === `agente-${AGENTE_ZAP}`));
  assert.deepEqual(c.plugins.entries.whatsapp, { enabled: true });
  assert.deepEqual(c.session.resetByChannel.whatsapp, { mode: "daily", atHour: 4, idleMinutes: 120 });
});

test("número de agente: desligado na ficha, sem ninguém com número ou sem dono, a config é byte a byte a de hoje", () => {
  const pessoas = { dono: { dono: true, numero: "+5551900000001" } };
  const hoje = (p, m = { whatsapp: true }) => JSON.stringify(comZapAg(p, { revy: REVY_DO_ARQUIVO, [AGENTE_ZAP]: fichaZap({ whatsapp: undefined }) }, m));
  assert.equal(JSON.stringify(comZapAg(pessoas, { revy: REVY_DO_ARQUIVO, [AGENTE_ZAP]: fichaZap({ whatsapp: false }) }, { whatsapp: true })), hoje(pessoas));
  assert.equal(JSON.stringify(comZapAg(pessoas, { revy: REVY_DO_ARQUIVO, [AGENTE_ZAP]: fichaZap({ whatsapp: "sim" }) }, { whatsapp: true })), hoje(pessoas));
  const semNumero = { dono: { dono: true, telegram: { id: 1 } } };
  assert.equal(JSON.stringify(comZapAg(semNumero, { revy: REVY_DO_ARQUIVO, [AGENTE_ZAP]: fichaZap() }, {})), hoje(semNumero, {}));
  const semDono = { ana: { numero: "+5551900000001" } };
  assert.equal(JSON.stringify(comZapAg(semDono, { revy: REVY_DO_ARQUIVO, [AGENTE_ZAP]: fichaZap() }, {})), hoje(semDono, {}));
});

test("número de agente: esteira e prospecção não ganham conta, nem com whatsapp: true escrito à mão; a Revy nunca vira agente-revy", () => {
  const pessoas = { dono: { dono: true, numero: "+5551900000001" } };
  const base = JSON.stringify(comZapAg(pessoas, { revy: REVY_DO_ARQUIVO }, {}));
  assert.equal(JSON.stringify(comZapAg(pessoas, { revy: REVY_DO_ARQUIVO, [AGENTE_ZAP]: fichaZap({ esteira: {} }) }, {})).includes("whatsapp"), false);
  assert.equal(JSON.stringify(comZapAg(pessoas, { revy: REVY_DO_ARQUIVO, [AGENTE_ZAP]: fichaZap({ prospeccao: {} }) }, {})).includes("whatsapp"), false);
  assert.equal(JSON.stringify(comZapAg(pessoas, { revy: { ...REVY_DO_ARQUIVO, whatsapp: true } }, {})), base);
});

test("dois agentes de número: uma conta cada, cada uma com a própria allowlist e os próprios bindings", () => {
  const pessoas = { dono: { dono: true, numero: "+5551900000001" }, ana: { numero: "+5511900000002", agentes: ["zq-outro"] } };
  const c = comZapAg(pessoas, { revy: REVY_DO_ARQUIVO, [AGENTE_ZAP]: fichaZap(), "zq-outro": fichaZap({ nome: "Zq Outro" }) }, { whatsapp: true });
  assert.deepEqual(contasListadas(c.channels.whatsapp), ["agente-zq-outro", `agente-${AGENTE_ZAP}`, "default"].sort());
  assert.deepEqual(c.channels.whatsapp.accounts[`agente-${AGENTE_ZAP}`].allowFrom, ["+5551900000001", "+555100000001"]);
  assert.deepEqual(c.channels.whatsapp.accounts["agente-zq-outro"].allowFrom, ["+5551900000001", "+555100000001", "+5511900000002", "+551100000002"]);
  assert.ok(!c.bindings.some((b) => b.agentId === `ana--${AGENTE_ZAP}`));
});

test("nome do servidor no OpenClaw: corta em 30, troca o que não pode e desempata na ordem", () => {
  const n = nomesDeServidorNoOpenclaw(["composio_zqdono--zq-escriba-longo", "composio_zqdono--zq-escriba-longo-b", "9x", "a.b", "curto"]);
  assert.equal(n.get("composio_zqdono--zq-escriba-longo"), "composio_zqdono--zq-escriba-lo");
  assert.equal(n.get("composio_zqdono--zq-escriba-longo-b"), "composio_zqdono--zq-escriba--2");
  assert.equal(n.get("9x"), "mcp-9x");
  assert.equal(n.get("a.b"), "a-b");
  assert.equal(n.get("curto"), "curto");
});

test("servidor que nenhum item do allow alcança vira deny inteiro, pelo nome do OpenClaw; allow vazio e quem alcança ficam", () => {
  const entries = {
    um: { tools: { allow: ["read", "brain_zq__*", "conta_zq__ler"], deny: ["exec"] } },
    longo: { tools: { allow: ["read", "composio_zqdono--zq-escriba-longo__*"], deny: [] } },
    vazio: { tools: { allow: [], deny: ["brain_zq__*"] } },
  };
  negarServidoresSemUso(entries, ["brain_zq", "conta_zq", "outro_zq", "composio_zqdono--zq-escriba-longo"]);
  assert.deepEqual(entries.um.tools.deny, ["exec", "outro_zq__*", "composio_zqdono--zq-escriba-lo__*"]);
  assert.deepEqual(entries.longo.tools.deny, ["brain_zq__*", "conta_zq__*", "outro_zq__*"]);
  assert.deepEqual(entries.vazio.tools.deny, ["brain_zq__*"]);
  negarServidoresSemUso(entries, ["brain_zq", "conta_zq", "outro_zq", "composio_zqdono--zq-escriba-longo"]);
  assert.deepEqual(entries.um.tools.deny, ["exec", "outro_zq__*", "composio_zqdono--zq-escriba-lo__*"], "rodar de novo não repete");
});

test("cada entrada só sobe os servidores de MCP que o allow dela alcança, sem mudar o que ela vê", () => {
  const agentes = { revy: { contas: "todas" }, "zq-escriba-longo": { contas: ["gmail_a"] }, __donas: { gmail_a: { toolkit: "gmail", dona: "empresa" } }, __migrado: true };
  const c = montar({ pessoas: { zqdono: { dono: true } }, agentes });
  const servidores = Object.keys(c.mcp.servers), seguros = nomesDeServidorNoOpenclaw(servidores);
  assert.ok(servidores.includes("composio_zqdono--zq-escriba-longo") && servidores.includes("brain_reflexao"));
  // Mesma regra do OpenClaw (filterMcpServers): o servidor fica fora quando o deny tem "<nome seguro>__*".
  const sobe = (e) => servidores.filter((s) => !c.agents.entries[e].tools.deny.includes(`${seguros.get(s)}__*`));
  for (const [e, { tools }] of Object.entries(c.agents.entries)) {
    if (!tools.allow.length) continue;
    for (const s of sobe(e)) assert.ok(tools.allow.some((t) => t.startsWith(`${s}__`) || t.startsWith(`${seguros.get(s)}__`)), `${e} sobe ${s} sem poder usar`);
  }
  assert.ok(!sobe("zqdono").includes("brain_reflexao"));
  assert.ok(!sobe("zqdono").includes("composio_zqdono--zq-escriba-longo"));
  assert.ok(sobe("zqdono").includes("brain_zqdono") && sobe("zqdono").includes("composio_zqdono"));
  assert.ok(sobe("zqdono--zq-escriba-longo").includes("composio_zqdono--zq-escriba-longo"));
  assert.deepEqual(sobe("reflexao"), ["brain_reflexao"]);
});

// O casamento do OpenClaw (tool-policy-match, 2026.9.6): nome e padrões em minúsculas, "*" vale qualquer coisa, o deny
// ganha e allow vazio libera tudo.
const casaNoOpenclaw = (padroes, nome) => padroes.some((p) => new RegExp(`^${String(p).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll("\\*", ".*")}$`).test(nome.toLowerCase()));
const veNoOpenclaw = ({ allow, deny }, nome) => !casaNoOpenclaw(deny, nome) && (allow.length === 0 || casaNoOpenclaw(allow, nome));

test("item do allow/deny passa ao nome do OpenClaw: servidor cortado em 30, tool cortada para caber em 64", () => {
  const seguros = nomesDeServidorNoOpenclaw(["brain_zq", "composio_zqpessoalonga", "composio_zqpessoalonga--zq-escriba-longo", "composio_zqpessoalonga--zq-escriba-longo-b"]);
  const longo = seguros.get("composio_zqpessoalonga--zq-escriba-longo"), outro = seguros.get("composio_zqpessoalonga--zq-escriba-longo-b");
  assert.equal(longo, "composio_zqpessoalonga--zq-esc");
  assert.equal(outro, "composio_zqpessoalonga--zq-e-2");
  assert.equal(itemNoOpenclaw("composio_zqpessoalonga--zq-escriba-longo__*", seguros), `${longo}__*`);
  assert.equal(itemNoOpenclaw("composio_zqpessoalonga--zq-escriba-longo-b__*", seguros), `${outro}__*`);
  assert.equal(itemNoOpenclaw("composio_zqpessoalonga--zq-escriba-longo__acao_*", seguros), `${longo}__acao_*`);
  // Tool explícita: o nome inteiro cabe em 64, como o OpenClaw corta (buildSafeToolName).
  assert.equal(itemNoOpenclaw("composio_zqpessoalonga--zq-escriba-longo__GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS", seguros), `${longo}__GOOGLECALENDAR_EVENTS_LIST_ALL_C`);
  assert.equal(nomeDaToolNoOpenclaw(longo, "GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS").length, 64);
  // Nome curto, servidor que não está na config e tool sem servidor ficam como estão.
  for (const t of ["composio_zqpessoalonga__*", "brain_zq__ler", "linear__*", "exec", "web_search"]) assert.equal(itemNoOpenclaw(t, seguros), t);
});

test("agente de nome longo vê a Composio dele no OpenClaw; nenhuma outra entrada a vê", () => {
  const AG = "zq-escriba-longo";
  const pessoas = { zqpessoalonga: { dono: true }, zqcolegacomprida: { agentes: [AG] } };
  const agentes = { revy: REVY_DO_ARQUIVO, [AG]: { ...financas, nome: "Escriba" }, __donas: donasAg, __migrado: true };
  const c = montar({ pessoas, integracoes: integracoesAgentes, modulos: { pessoas: true }, agentes });
  const servidores = Object.keys(c.mcp.servers), seguros = nomesDeServidorNoOpenclaw(servidores);
  const composio = servidores.filter((s) => s.startsWith("composio_"));
  assert.ok(composio.includes(`composio_zqpessoalonga--${AG}`) && composio.includes(`composio_zqcolegacomprida--${AG}`));
  for (const [entrada, { tools }] of Object.entries(c.agents.entries)) {
    // O allow nunca usa o nome declarado de servidor que o OpenClaw corta: esse não casa com tool nenhuma.
    for (const s of servidores.filter((n) => seguros.get(n) !== n)) assert.ok(!tools.allow.some((t) => t.toLowerCase().startsWith(`${s.toLowerCase()}__`)), `${entrada} usa ${s}`);
    // A tool como o OpenClaw a nomeia: só a entrada dona do servidor a vê.
    for (const s of composio) assert.equal(veNoOpenclaw(tools, nomeDaToolNoOpenclaw(seguros.get(s), "GMAIL_FETCH_EMAILS")), s === adaptadorDaEntrada(entrada), `${entrada} e ${s}`);
  }
  // E o servidor que a entrada não usa nem sobe na sessão dela (filterMcpServers: deny "<nome seguro>__*").
  const dev = c.agents.entries[`zqpessoalonga--${AG}`].tools;
  assert.ok(dev.deny.includes(`${seguros.get(`composio_zqcolegacomprida--${AG}`)}__*`));
  assert.ok(!dev.deny.includes(`${seguros.get(`composio_zqpessoalonga--${AG}`)}__*`));
});

// ---- A Revy chamada por outro agente (perguntar_ao_agente): entrada pessoa--revy com o perfil de agente ----

test("revy chamada: entrada à parte que só lê a pasta da Revy, sem gravar, sem shell, Code Mode, navegador nem MCP do workspace", () => {
  const c = montarConfig({ zqdona: { dono: true } }, integracoesAgentes, undefined, { zqdona: "env" }, 1, false, { crm: { arquivo: "mcps/crm.mjs", env: [], quem: "todos" } }, [], modulosPessoas, false, true, { revy: REVY_DO_ARQUIVO, financas, __donas: donasAg });
  const revy = c.agents.entries.zqdona, chamada = c.agents.entries["zqdona--revy"];
  // A Revy do painel segue como era: é ela que a pessoa usa.
  assert.ok(revy.tools.allow.includes("exec") && revy.tools.fs.workspaceOnly === false && revy.tools.allow.includes("playwright__*") && revy.tools.allow.includes("crm__*"));
  assert.equal(chamada.workspace, "${BRAIN_WORKSPACE}/privado/zqdona");
  assert.deepEqual(chamada.tools.fs, { workspaceOnly: true });
  assert.equal(chamada.tools.codeMode, false);
  assert.equal(chamada.tools.exec, undefined);
  assert.equal(chamada.skills, undefined);
  for (const t of ["exec", "process", "code_execution", "browser", "playwright__*", "crm__*", "brain_zqdona__rodar", "brain_zqdona__prospeccao_*", "brain_zqdona__propor_cron"]) assert.ok(chamada.tools.deny.includes(t), `nega ${t}`);
  // A pasta é a da Revy do dono (o git e o comando dela rodam ali): lê, mas não grava nada.
  for (const t of ["write", "edit", "apply_patch"]) assert.ok(chamada.tools.deny.includes(t) && !chamada.tools.allow.includes(t), `nega ${t}`);
  // Só o que sobra a um agente: ler, web, o brain (gerar_arquivo grava pelo motor) e a Composio da Revy (escrita com o "sim").
  for (const t of chamada.tools.allow) assert.match(t, /^(read|web_search|web_fetch|brain_zqdona__\*|composio_zqdona__\*)$/, t);
  assert.ok(["read", "web_search", "web_fetch", "brain_zqdona__*"].every((t) => chamada.tools.allow.includes(t)));
  // Os outros agentes seguem gravando na pasta deles.
  assert.ok(c.agents.entries["zqdona--financas"].tools.allow.includes("write") && !c.agents.entries["zqdona--financas"].tools.deny.includes("write"));
  // Ninguém fala com ela por canal: não há binding para a entrada.
  assert.ok(!c.bindings.some((b) => b.agentId === "zqdona--revy"));
});

test("revy chamada: sem leitura pessoal (timesheet) mesmo quando a Revy tem; só existe para quem tem agente", () => {
  const c = comTs({ zqdona: { dono: true, timesheet: { ...TS, usuario: "z@x.com" }, agentes: "todos" }, zqsem: {} });
  assert.ok(c.agents.entries.zqdona.tools.allow.includes("timesheet_zqdona__*"), "a Revy do painel tem");
  const t = c.agents.entries["zqdona--revy"].tools;
  assert.ok(!t.allow.some((x) => x.startsWith("timesheet_") || x.startsWith("whatsapp_")));
  assert.ok(t.deny.includes("timesheet_zqdona__*"));
  assert.equal(c.agents.entries["zqsem--revy"], undefined, "sem agente ninguém a chama");
});
