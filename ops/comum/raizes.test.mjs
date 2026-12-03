import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { raizDoMotor, raizDoWorkspace, mesmaPasta, ambienteComRaizes, scriptDoMotor } from "./raizes.mjs";

test("sem variáveis, workspace é o próprio motor", () => {
  assert.equal(raizDoWorkspace({ env: {} }), raizDoMotor());
  assert.equal(mesmaPasta({ env: {} }), true);
});

test("BRAIN_RAIZ vence BRAIN_WORKSPACE (filho com raiz explícita)", () => {
  assert.equal(raizDoWorkspace({ env: { BRAIN_WORKSPACE: "/w", BRAIN_RAIZ: "/r" } }), resolve("/r"));
});

test("BRAIN_WORKSPACE sozinho vale", () => {
  assert.equal(raizDoWorkspace({ env: { BRAIN_WORKSPACE: "/w" } }), resolve("/w"));
  assert.equal(mesmaPasta({ env: { BRAIN_WORKSPACE: "/w" } }), false);
});

test("raizDoMotor tem ops/comum/raizes.mjs", () => {
  assert.ok(existsSync(join(raizDoMotor(), "ops", "comum", "raizes.mjs")));
});

test("ambienteComRaizes põe as duas raízes e alinha BRAIN_RAIZ quando ele já existe", () => {
  assert.deepEqual(ambienteComRaizes("/w", { env: { A: "1" }, motor: "/m" }), { A: "1", BRAIN_MOTOR: "/m", BRAIN_WORKSPACE: "/w" });
  assert.equal(ambienteComRaizes("/w", { env: { BRAIN_RAIZ: "/velha" }, motor: "/m" }).BRAIN_RAIZ, "/w");
  assert.equal(ambienteComRaizes("/w", { env: {} }).BRAIN_MOTOR, raizDoMotor());
});

test("scriptDoMotor dá o caminho absoluto do script no motor", () => {
  assert.equal(scriptDoMotor("ops/agente/gateway.sh"), join(raizDoMotor(), "ops", "agente", "gateway.sh"));
});

test("scriptDoMotor com barra normal serve ao bash do Git no Windows", () => {
  const caminho = scriptDoMotor("ops/agente/gateway.sh", { barra: true });
  assert.ok(!caminho.includes("\\"));
  assert.ok(caminho.endsWith("/ops/agente/gateway.sh"));
});

test("mesmaPasta segue link: workspace que aponta para o motor é a mesma pasta", (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "raizes-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const link = join(tmp, "ws");
  symlinkSync(raizDoMotor(), link, "junction");
  assert.equal(mesmaPasta({ env: { BRAIN_WORKSPACE: link } }), true);
  assert.equal(mesmaPasta({ env: { BRAIN_WORKSPACE: join(tmp, "nao-existe") } }), false);
});
