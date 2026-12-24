import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { RECUSA_PERFIL_PADRAO, ondeRodar } from "./onde.mjs";
import { scriptDoMotor } from "../comum/raizes.mjs";

const pastaTemp = (t, prefixo) => {
  const dir = mkdtempSync(join(tmpdir(), prefixo));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  return dir;
};
const workspace = (t, cliente) => {
  const ws = pastaTemp(t, "ws-");
  if (cliente) { mkdirSync(join(ws, "config")); writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify(cliente)); }
  return ws;
};
const motor = (t, instalacao) => {
  const m = pastaTemp(t, "motor-");
  if (instalacao) { mkdirSync(join(m, "estado")); writeFileSync(join(m, "estado", "instalacao.json"), JSON.stringify(instalacao)); }
  return m;
};

test("fora do modo local: BRAIN_PERFIL vence; sem ele, o perfil do cliente.json", (t) => {
  const ws = workspace(t, { perfil: "revy" });
  const m = motor(t);
  assert.equal(ondeRodar({ env: { BRAIN_WORKSPACE: ws, BRAIN_PERFIL: "x" }, motor: m }).perfil, "x");
  assert.deepEqual(ondeRodar({ env: { BRAIN_WORKSPACE: ws }, motor: m }), { workspace: ws, perfil: "revy", local: false });
});

test("local: o BRAIN_PERFIL sozinho, que pode ser de outro brain do shell, não vale; vale o do cliente.json", (t) => {
  const ws = workspace(t, { local: true, perfil: "revy" });
  assert.deepEqual(ondeRodar({ env: { BRAIN_WORKSPACE: ws, BRAIN_PERFIL: "outro" }, motor: motor(t) }), { workspace: ws, perfil: "revy", local: true });
});

test("local: BRAIN_PERFIL com BRAIN_CONFIG é um perfil descartável de quem chama (o portão de skills, os evals) e vale", (t) => {
  const ws = workspace(t, { local: true, perfil: "revy" });
  const env = { BRAIN_WORKSPACE: ws, BRAIN_PERFIL: "skills-dono-1a2b", BRAIN_CONFIG: "privado/evals/skills-skills-dono-1a2b.json5" };
  assert.deepEqual(ondeRodar({ env, motor: motor(t) }), { workspace: ws, perfil: "skills-dono-1a2b", local: true });
  // Sem BRAIN_PERFIL, a config pronta iria para o perfil do cliente.json, como sempre foi.
  assert.equal(ondeRodar({ env: { ...env, BRAIN_PERFIL: "" }, motor: motor(t) }).perfil, "revy");
});

test("workspace vem de instalacao.json quando BRAIN_WORKSPACE falta (R1)", (t) => {
  const ws = workspace(t, { local: true, perfil: "revy" });
  const m = motor(t, { workspace: ws, dono: "ana" });
  assert.deepEqual(ondeRodar({ env: {}, motor: m }), { workspace: ws, perfil: "revy", local: true });
});

test("local sem perfil: recusa o perfil padrão", (t) => {
  const wsLocalSemPerfil = workspace(t, { local: true });
  const motorVazio = motor(t);
  assert.throws(() => ondeRodar({ env: { BRAIN_WORKSPACE: wsLocalSemPerfil }, motor: motorVazio }), { message: RECUSA_PERFIL_PADRAO });
  // O do shell não serve no lugar dele.
  assert.throws(() => ondeRodar({ env: { BRAIN_WORKSPACE: wsLocalSemPerfil, BRAIN_PERFIL: "x" }, motor: motorVazio }), { message: RECUSA_PERFIL_PADRAO });
});

test("com instalacao.json e sem perfil: recusa mesmo sem local (R1)", (t) => {
  const ws = workspace(t);
  const m = motor(t, { workspace: ws, dono: "ana" });
  assert.throws(() => ondeRodar({ env: {}, motor: m }), { message: RECUSA_PERFIL_PADRAO });
  // A instalação conta mesmo quando o workspace vem da variável.
  assert.throws(() => ondeRodar({ env: { BRAIN_WORKSPACE: ws }, motor: m }), { message: RECUSA_PERFIL_PADRAO });
});

test("motor de sempre (sem instalação, sem local): perfil vazio vale, como hoje", (t) => {
  const m = motor(t);
  assert.deepEqual(ondeRodar({ env: {}, motor: m }), { workspace: m, perfil: "", local: false });
  const ws = workspace(t, { nome: "Escritório" });
  assert.deepEqual(ondeRodar({ env: { BRAIN_WORKSPACE: ws }, motor: m }), { workspace: ws, perfil: "", local: false });
});

test("CLI imprime três linhas com barra normal; recusa sai com 3", (t) => {
  const cli = scriptDoMotor("ops/agente/onde.mjs");
  const semRaizes = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("BRAIN_")));
  const ws = workspace(t, { local: true, perfil: "revy" });
  const r = spawnSync(process.execPath, [cli], { env: { ...semRaizes, BRAIN_WORKSPACE: ws }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${ws.replaceAll("\\", "/")}\nrevy\n1\n`);

  const recusa = spawnSync(process.execPath, [cli], { env: { ...semRaizes, BRAIN_WORKSPACE: workspace(t, { local: true }) }, encoding: "utf8" });
  assert.equal(recusa.status, 3);
  assert.equal(recusa.stdout, "");
  assert.equal(recusa.stderr.trim(), RECUSA_PERFIL_PADRAO);
});
