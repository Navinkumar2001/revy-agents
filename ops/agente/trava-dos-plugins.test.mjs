import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { soltarTravaDosPlugins } from "./trava-dos-plugins.mjs";

const CRIADA = Date.parse("2026-12-24T22:27:19.696Z"), AGORA = CRIADA + 20_000, ANTES = CRIADA - 4000, DEPOIS = CRIADA + 15_000;
const NODE = "C:\\Revy\\node.exe", CLI = "C:/Users/a/AppData/Roaming/Revy/openclaw/node_modules/.bin/../openclaw/openclaw.mjs";

// O estado que o OpenClaw 2026.9.6 deixa: a trava sem o processo dono e, ao lado, a das migrações, que traz o dono.
function estado(t, { dono = null, vence = CRIADA + 300_000, criada = CRIADA, tabela = true } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), "trava-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(pasta, "state"));
  const db = new DatabaseSync(join(pasta, "state", "openclaw.sqlite"));
  if (tabela) {
    db.exec("create table state_leases (scope text not null, lease_key text not null, owner text not null, expires_at integer, heartbeat_at integer, payload_json text, created_at integer not null, updated_at integer not null, primary key (scope, lease_key))");
    const por = db.prepare("insert into state_leases values (?, 'global', ?, ?, ?, ?, ?, ?)");
    por.run("core:plugin-lifecycle", "morto", vence, criada, dono, criada, criada);
    por.run("startup-migrations", "outro", vence, CRIADA, '{"owner":{"pid":1}}', CRIADA, CRIADA);
  }
  db.close();
  return pasta;
}
const travas = (pasta) => {
  const db = new DatabaseSync(join(pasta, "state", "openclaw.sqlite"));
  try { return db.prepare("select scope from state_leases order by scope").all().map((l) => l.scope); } finally { db.close(); }
};
const AS_DUAS = ["core:plugin-lifecycle", "startup-migrations"];
const noWindows = (...processos) => () => ({ status: 0, stdout: [[DEPOIS, "powershell -NoProfile -Command Get-CimInstance Win32_Process -Filter 'CommandLine LIKE ''%openclaw%'''"], ...processos].map(([d, l]) => `${d} ${l}`).join("\r\n") });
const soltar = (pasta, executar, extra = {}) => soltarTravaDosPlugins({ estado: pasta, perfil: "revy", plataforma: "win32", agora: AGORA, executar, ...extra });

test("trava dos plugins: sem quem a criou de pé, sai só ela", (t) => {
  const pasta = estado(t);
  assert.equal(soltar(pasta, noWindows()), true);
  assert.deepEqual(travas(pasta), ["startup-migrations"]);
  assert.equal(soltar(pasta, () => assert.fail("sem trava não lista processos")), false);
});

test("trava dos plugins: um OpenClaw de pé desde antes dela pode ser o dono, e ela fica", (t) => {
  for (const linha of [`${NODE} ${CLI} --profile revy gateway`, `"${NODE}" "${CLI}" plugins install x`, `sh.exe /c/x/node_modules/.bin/openclaw --profile revy doctor`]) {
    const pasta = estado(t);
    assert.equal(soltar(pasta, noWindows([ANTES, linha])), false, linha);
    assert.deepEqual(travas(pasta), AS_DUAS);
  }
});

test("trava dos plugins: quem nasceu depois, outro perfil e o validador do painel não a seguram", (t) => {
  const pasta = estado(t);
  const vivos = [
    [DEPOIS, `${NODE} ${CLI} --profile revy gateway call sessions.list`],
    [ANTES, `${NODE} ${CLI} --profile dono gateway`],
    [ANTES, `${NODE} C:\\M\\ops\\agente\\validador-config.mjs C:/D/openclaw/node_modules/.bin/openclaw C:/W/.env`],
    [ANTES, `${NODE} C:\\D\\openclaw\\node_modules\\openclaw\\dist\\infra\\sqlite-readonly-location.worker.js --openclaw-sqlite-readonly-child session`],
  ];
  assert.equal(soltar(pasta, noWindows(...vivos)), true);
});

test("trava dos plugins: com dono anotado, vencida ou sem a lista de processos, não mexe", (t) => {
  const naoLista = () => assert.fail("não devia listar processos");
  assert.equal(soltar(estado(t, { dono: '{"owner":{"pid":7,"host":"h","startedAt":1}}' }), naoLista), false);
  assert.equal(soltar(estado(t, { vence: AGORA - 1 }), naoLista), false);
  for (const falha of [{ status: 1, stdout: "" }, { status: 0, stdout: "" }, { status: null, error: new Error("ETIMEDOUT") }]) {
    const pasta = estado(t);
    assert.equal(soltar(pasta, () => falha), false);
    assert.deepEqual(travas(pasta), AS_DUAS);
  }
});

test("trava dos plugins: no Mac e no Linux a hora vem do ps, com folga para o segundo cortado", (t) => {
  const hora = (ms) => new Date(ms).toString().replace(/^(\w+ \w+) (\d+) (\d+) ([\d:]+).*/, (_, a, d, ano, h) => `${a} ${String(Number(d)).padStart(2)} ${h} ${ano}`);
  const ps = (...p) => () => ({ status: 0, stdout: [[AGORA, "ps -axwwo lstart=,command="], ...p].map(([d, l]) => `${hora(d)} ${l}`).join("\n") });
  assert.equal(soltar(estado(t), ps([ANTES, "openclaw-gateway"]), { plataforma: "darwin" }), false);
  assert.equal(soltar(estado(t), ps([CRIADA + 900, "openclaw"]), { plataforma: "linux" }), false);
  assert.equal(soltar(estado(t), ps([DEPOIS, "openclaw-gateway"], [ANTES, "/usr/bin/node /x/openclaw-remendo.mjs"]), { plataforma: "linux" }), true);
});

test("trava dos plugins: sem banco não faz nada; esquema novo lança, e o gateway.sh segue", (t) => {
  assert.equal(soltar(join(tmpdir(), "nao-existe-este-estado"), () => assert.fail("não devia listar")), false);
  assert.throws(() => soltar(estado(t, { tabela: false }), noWindows()));
});

test("trava dos plugins: a lista de processos desta máquina é lida de verdade", (t) => {
  // Nenhum processo é mais velho que uma trava de 1970: ela só fica se a leitura da lista falhou.
  assert.equal(soltarTravaDosPlugins({ estado: estado(t, { criada: 1000 }), perfil: "revy", agora: AGORA }), true);
});
