import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";
import { daParte, rodarParte } from "./partes.mjs";

test("cada caso cai em uma parte, e em uma só", () => {
  for (let i = 0; i < 41; i++) assert.equal([1, 2, 3, 4].filter((p) => daParte(i, p, 4)).length, 1);
});
test("parte que não existe é erro, para nenhum caso sumir calado", async () => {
  await assert.rejects(rodarParte(5, 4, "x"), /não existe/); await assert.rejects(rodarParte(0, 4, "x"), /não existe/);
});
test("todo módulo de casos tem todas as partes no disco", () => {
  const pasta = join(raizDoMotor(), "site", "servidor"), vistas = new Map();
  for (const f of readdirSync(pasta).filter((x) => x.endsWith(".test.mjs"))) {
    const m = /rodarParte\((\d+), (\d+), new URL\('\.\/([\w-]+\.mjs)'/.exec(readFileSync(join(pasta, f), "utf8"));
    if (m) vistas.set(m[3], [...(vistas.get(m[3]) ?? []), [Number(m[1]), Number(m[2])]]);
  }
  const casos = readdirSync(pasta).filter((f) => f.endsWith("-casos.mjs"));
  assert.ok(casos.length);
  for (const c of casos) { const v = vistas.get(c) ?? [], total = v[0]?.[1]; assert.deepEqual(v.map(([p]) => p).sort(), Array.from({ length: total }, (_, i) => i + 1), c); }
});
