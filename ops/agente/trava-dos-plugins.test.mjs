import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { desfazerGravacaoPelaMetade, soltarTravaDosPlugins } from "./trava-dos-plugins.mjs";

const CRIADA = Date.parse("2026-12-24T22:27:19.696Z"), AGORA = CRIADA + 20_000, ANTES = CRIADA - 4000, DEPOIS = CRIADA + 15_000;
const NODE = "C:\\Revy\\node.exe", CLI = "C:/Users/a/AppData/Roaming/Revy/openclaw/node_modules/.bin/../openclaw/openclaw.mjs";

// O estado que o OpenClaw 2026.9.6 deixa: a trava sem o processo dono e, ao lado, a das migrações, que traz o dono.
function estado(t, { dono = null, vence = CRIADA + 300_000, criada = CRIADA, tabela = true, manutencao = null } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), "trava-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(pasta, "state"));
  const db = new DatabaseSync(join(pasta, "state", "openclaw.sqlite"));
  if (tabela) {
    db.exec("create table state_leases (scope text not null, lease_key text not null, owner text not null, expires_at integer, heartbeat_at integer, payload_json text, created_at integer not null, updated_at integer not null, primary key (scope, lease_key))");
    const por = db.prepare("insert into state_leases values (?, 'global', ?, ?, ?, ?, ?, ?)");
    por.run("core:plugin-lifecycle", "morto", vence, criada, dono, criada, criada);
    if (manutencao) por.run("core:agent-database-maintenance", "morto-2", manutencao + 60_000, manutencao, null, manutencao, manutencao);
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

test("trava da manutenção: nasce sem dono como a dos plugins e sai junto; quem é mais velho que a última segura as duas", (t) => {
  const pasta = estado(t, { manutencao: CRIADA + 5000 });
  assert.equal(soltar(pasta, noWindows([CRIADA + 2000, `${NODE} ${CLI} --profile revy gateway`])), false);
  assert.deepEqual(travas(pasta), ["core:agent-database-maintenance", ...AS_DUAS]);
  assert.equal(soltar(pasta, noWindows()), true);
  assert.deepEqual(travas(pasta), ["startup-migrations"]);
  const so = estado(t, { vence: AGORA - 1, manutencao: CRIADA });
  assert.equal(soltar(so, noWindows()), true, "sozinha, com a dos plugins já vencida");
  assert.deepEqual(travas(so), AS_DUAS);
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

// O banco com uma linha gravada de verdade e uma transação grande que não terminou, copiado no meio dela: é o que fica no disco
// de um processo morto. Em WAL, a linha só está no -wal.
function bancoCortado(t, { wal = false } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), "cortado-")), vivo = join(pasta, "vivo.sqlite"), arquivo = join(pasta, "state", "openclaw.sqlite");
  t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(pasta, "state"));
  const db = new DatabaseSync(vivo);
  if (wal) db.exec("pragma journal_mode = wal; pragma wal_autocheckpoint = 0");
  db.exec("create table certo (a); insert into certo values (7)");
  if (!wal) {
    db.exec("pragma cache_size = 1; begin immediate; create table metade (x)");
    const por = db.prepare("insert into metade values (zeroblob(3000))");
    for (let i = 0; i < 40; i++) por.run();
  }
  for (const s of ["", wal ? "-wal" : "-journal"]) copyFileSync(vivo + s, arquivo + s);
  if (!wal) db.exec("rollback");
  db.close();
  return { pasta, arquivo };
}
// Como o OpenClaw abre ao subir.
const soLeitura = (arquivo, sql) => { const db = new DatabaseSync(arquivo, { readOnly: true }); try { return db.prepare(sql).all().map((l) => Object.values(l)[0]); } finally { db.close(); } };
const TABELAS = "select name from sqlite_schema order by name";
const desfazer = (pasta, executar, extra = {}) => desfazerGravacaoPelaMetade({ estado: pasta, perfil: "revy", plataforma: "win32", executar, ...extra });
const gatewayDe = (ms) => noWindows([Date.now() + ms, `${NODE} ${CLI} --profile revy gateway`]);

test("gravação pela metade: a leitura do OpenClaw falha com 776; depois de desfeita abre, e o que estava gravado fica", (t) => {
  const { pasta, arquivo } = bancoCortado(t);
  assert.throws(() => soLeitura(arquivo, TABELAS), { errcode: 776 });
  assert.equal(desfazer(pasta, gatewayDe(60_000)), true, "quem nasceu depois da última gravação não a começou");
  assert.deepEqual(soLeitura(arquivo, TABELAS), ["certo"]);
  assert.deepEqual(soLeitura(arquivo, "select a from certo"), [7]);
  assert.equal(desfazer(pasta, () => assert.fail("banco são não lista processos")), false);
});

test("gravação pela metade: com um OpenClaw de pé desde antes, ou sem a lista de processos, nem o banco nem o diário mudam", (t) => {
  const { pasta, arquivo } = bancoCortado(t), bytes = () => ["", "-journal"].map((s) => readFileSync(arquivo + s));
  const antes = bytes();
  for (const lista of [gatewayDe(-60_000), () => ({ status: 1, stdout: "" })]) assert.throws(() => desfazer(pasta, lista), /pode estar de pé/);
  assert.deepEqual(bytes(), antes);
});

test("gravação pela metade: banco em WAL a leitura recupera sozinha; ele não é aberto para gravação", (t) => {
  const { pasta, arquivo } = bancoCortado(t, { wal: true }), wal = readFileSync(`${arquivo}-wal`);
  assert.equal(desfazer(pasta, () => assert.fail("não devia listar")), false);
  assert.deepEqual(readFileSync(`${arquivo}-wal`), wal);
  assert.deepEqual(soLeitura(arquivo, "select a from certo"), [7]);
});

test("gravação pela metade: banco que não abre por outro motivo lança e fica como estava; sem banco, nada", (t) => {
  const { pasta, arquivo } = bancoCortado(t, { wal: true });
  rmSync(`${arquivo}-wal`);
  writeFileSync(arquivo, "isto não é um banco".repeat(400));
  const antes = readFileSync(arquivo);
  assert.throws(() => desfazer(pasta, () => assert.fail("não devia listar")), /not a database/);
  assert.deepEqual(readFileSync(arquivo), antes);
  assert.equal(desfazer(join(pasta, "outra"), () => assert.fail("não devia listar")), false);
  assert.equal(existsSync(join(pasta, "outra")), false);
});

test("gravação pela metade: com a lista de processos desta máquina", (t) => {
  const { pasta, arquivo } = bancoCortado(t);
  assert.equal(desfazerGravacaoPelaMetade({ estado: pasta, perfil: "perfil-que-ninguem-usa" }), true);
  assert.deepEqual(soLeitura(arquivo, "select a from certo"), [7]);
});
