import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { ambienteLocal, comNaFrenteDoPath } from "./ambiente-local.mjs";

function workspace(t, env) {
  const ws = mkdtempSync(join(tmpdir(), "ambiente-local-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  if (env !== undefined) writeFileSync(join(ws, ".env"), env);
  return ws;
}

// O que o shell de quem já usa outro brain, o OpenClaw ou uma chave de modelo costuma ter.
const DE_FORA = {
  ANTHROPIC_API_KEY: "de-fora", ANTHROPIC_API_KEYS: "de-fora", ANTHROPIC_API_KEY_2: "de-fora", ANTHROPIC_OAUTH_TOKEN: "de-fora", ANTHROPIC_ADMIN_KEY: "de-fora", ANTHROPIC_WORKSPACE_ID: "de-fora",
  CLAUDE_API_KEY: "de-fora", DEEPSEEK_API_KEY: "de-fora", OPENCODE_API_KEY: "de-fora", OPENCODE_ZEN_API_KEY: "de-fora",
  OPENCLAW_STATE_DIR: "/outro", OPENCLAW_CONFIG_PATH: "/outro/openclaw.json", OPENCLAW_HOME: "/outro", OPENCLAW_LIVE_ANTHROPIC_KEY: "de-fora",
  COMPOSE_PROJECT_NAME: "outro", COMPOSE_FILE: "outro.yml",
};

test("chave de modelo, OPENCLAW_* e COMPOSE_* de fora não passam; o resto do ambiente passa", (t) => {
  const ws = workspace(t);
  assert.deepEqual(ambienteLocal(ws, { ambiente: { ...DE_FORA, HOME: "/casa", BRAIN_PERFIL: "revy", ANTHROPIC_LOG: "x" } }), { HOME: "/casa", BRAIN_PERFIL: "revy", ANTHROPIC_LOG: "x" });
});

test("os valores do .env do workspace entram e vencem os de fora, lidos como o node --env-file lê", (t) => {
  const ws = workspace(t, "# nota\nOPENCODE_API_KEY=do-workspace # minha\nOPENCLAW_GATEWAY_TOKEN='abc'\nBRAIN_DB_PORTA=5999\nVAZIA=\n");
  assert.deepEqual(ambienteLocal(ws, { ambiente: { ...DE_FORA, BRAIN_DB_PORTA: "5434" } }), {
    OPENCODE_API_KEY: "do-workspace", OPENCLAW_GATEWAY_TOKEN: "abc", BRAIN_DB_PORTA: "5999", VAZIA: "",
  });
});

test("PATH e TZ do ambiente ficam, mesmo com outros no .env", (t) => {
  const ws = workspace(t, "PATH=/do-env\nTZ=UTC\n");
  assert.deepEqual(ambienteLocal(ws, { ambiente: { Path: "x", TZ: "America/Sao_Paulo" }, plataforma: "win32" }), { Path: "x", TZ: "America/Sao_Paulo" });
  assert.deepEqual(ambienteLocal(ws, { ambiente: {}, plataforma: "linux" }), { PATH: "/do-env", TZ: "UTC" });
});

test("no Windows o nome casa sem diferença de caixa, e o do .env não vira uma segunda chave; no Linux são nomes diferentes", (t) => {
  const ws = workspace(t, "BRAIN_DB_PORTA=5999\n");
  const ambiente = { Anthropic_Api_Key: "x", openclaw_home: "/outro", compose_project_name: "outro", brain_db_porta: "5434" };
  assert.deepEqual(ambienteLocal(ws, { ambiente, plataforma: "win32" }), { BRAIN_DB_PORTA: "5999" });
  assert.deepEqual(ambienteLocal(ws, { ambiente, plataforma: "linux" }), { ...ambiente, BRAIN_DB_PORTA: "5999" });
});

test("não mexe no ambiente recebido", (t) => {
  const ambiente = { ...DE_FORA };
  ambienteLocal(workspace(t), { ambiente });
  assert.deepEqual(ambiente, DE_FORA);
});

test("comNaFrenteDoPath: PATH e Path juntos viram uma chave só, com o valor do Path", () => {
  assert.deepEqual(comNaFrenteDoPath({ PATH: "velho", Path: "atual", A: "1" }, ["a", "b"]), { Path: ["a", "b", "atual"].join(delimiter), A: "1" });
  assert.deepEqual(comNaFrenteDoPath({ PATH: "/usr/bin" }, ["/node"]), { PATH: ["/node", "/usr/bin"].join(delimiter) });
  assert.deepEqual(comNaFrenteDoPath({}, ["/node"]), { PATH: "/node" });
});
