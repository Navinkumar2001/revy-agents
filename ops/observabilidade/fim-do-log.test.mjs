import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linhasDesde } from "./fim-do-log.mjs";

test("linhasDesde: lê do fim até cobrir o instante, sem linha partida, e não para numa linha solta com hora antiga", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "fim-do-log-")); t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const arquivo = join(pasta, "x.log"), T = Date.parse("2026-12-01T00:00:00Z"), n = 5000;
  const linha = (i, quando = T + i * 60_000) => JSON.stringify({ quando: new Date(quando).toISOString(), i, texto: "ação" });
  writeFileSync(arquivo, Array.from({ length: n }, (_, i) => (i === 4500 ? linha(i, T) : linha(i))).join("\n") + "\n");
  const desde = T + 4000 * 60_000, r = linhasDesde(arquivo, desde, { bloco: 4096 }).map((l) => JSON.parse(l));
  assert.deepEqual(r.slice(-1)[0].i, n - 1);
  assert.ok(r[0].i <= 4000 && r[0].i > 3000, `começou em ${r[0].i}`);
  assert.deepEqual(r.map((x) => x.i), Array.from({ length: n - r[0].i }, (_, i) => r[0].i + i));
  assert.equal(linhasDesde(arquivo, 0, { bloco: 4096 }).length, n, "tudo");
  assert.ok(linhasDesde(arquivo, 0, { bloco: 4096, maxBytes: 8192 }).length < 300, "arquivo enorme tem teto");
  assert.deepEqual(linhasDesde(join(pasta, "nao-existe"), 0), []);
});
