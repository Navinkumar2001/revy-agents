import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { raizDoMotor, raizDoWorkspace, mesmaPasta } from "./raizes.mjs";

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
