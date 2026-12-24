import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emSilencio, gravarSilencio, lerSilencio } from "./silencio.mjs";
import { criarPush } from "./push.mjs";

const pasta = async (t, fuso) => { const r = await mkdtemp(join(tmpdir(), "silencio-")); t.after(() => rm(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); await mkdir(join(r, "config")); await writeFile(join(r, "config", "cliente.json"), JSON.stringify({ fuso })); return r; };
const UTC = (h) => Date.UTC(2026, 11, 23, h, 30);

test("o intervalo vale no fuso da casa e atravessa a meia-noite, só para quem ligou", async (t) => {
  const raiz = await pasta(t, "America/Sao_Paulo"); // UTC-3
  assert.equal(emSilencio(raiz, "ana", UTC(5)), false);
  gravarSilencio(raiz, "ana", { ligado: true, de: 22, ate: 7 });
  for (const [h, calado] of [[1, true], [5, true], [9, true], [10, false], [15, false], [0, false]]) assert.equal(emSilencio(raiz, "ana", UTC(h)), calado, `${h} UTC`);
  assert.equal(emSilencio(raiz, "bia", UTC(5)), false);
  assert.throws(() => gravarSilencio(raiz, "ana", { ligado: true, de: 7, ate: 7 }), /diferentes/);
  assert.equal(lerSilencio(raiz, "ana").de, 22);
});

test("no silêncio o push não sai e o app do computador não recebe; o aviso fica guardado", async (t) => {
  const raiz = await pasta(t, "Etc/UTC");
  gravarSilencio(raiz, "ana", { ligado: true, de: 22, ate: 7 });
  const sqls = [], enviados = [];
  const banco = { consultar: async (sql) => { sqls.push(sql); if (/max\(id\)/.test(sql)) return { rows: [{ ultimo: "9" }] }; if (/from push_avisos/.test(sql) && /select id/.test(sql)) return { rows: [{ id: 9, aviso: { titulo: "x" } }] }; return { rows: [{ endpoint: "https://x/y", chaves: {} }] }; } };
  const push = criarPush({ raiz, abrirBanco: async () => banco, enviar: async (i) => enviados.push(i) });
  assert.equal(await push.avisar("ana", { titulo: "x" }, { agora: UTC(23) }), 0);
  assert.equal(enviados.length, 0);
  assert.ok(sqls.some((s) => /insert into push_avisos/.test(s)));
  assert.deepEqual(await push.avisosDesde("ana", "3", { agora: UTC(23) }), { ultimo: "9", avisos: [] });
  assert.equal((await push.avisosDesde("ana", "3", { agora: UTC(12) })).avisos.length, 1);
});
