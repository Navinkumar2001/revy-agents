import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as dormir } from "node:timers/promises";
import { abrirGrupo, matarGrupo } from "./processos.mjs";

const pular = process.platform === "win32" ? "grupo de processos é do POSIX" : false;
const ate = async (conferir) => { for (let i = 0; i < 100 && !conferir(); i++) await dormir(50); assert.ok(conferir()); };

test("sair só vale quando a árvore inteira saiu: o neto que demora a fechar segura o aviso", { skip: pular }, async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "grupo-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const neto = join(pasta, "neto.sh"), pronto = join(pasta, "pronto"), fechou = join(pasta, "fechou");
  writeFileSync(neto, `trap 'sleep 0.6; touch "${fechou}"; exit 0' TERM\ntouch "${pronto}"\nwhile :; do sleep 0.05; done\n`);
  const p = abrirGrupo("bash", ["-c", `bash "${neto}" & wait`]);
  await ate(() => existsSync(pronto));
  let noAviso;
  p.once("exit", () => { noAviso = existsSync(fechou); });
  await matarGrupo(p);
  assert.equal(noAviso, true);
  assert.notEqual(p.exitCode, null);
});

test("quem ignora o pedido de sair morre no prazo", { skip: pular }, async () => {
  const p = abrirGrupo("bash", ["-c", "trap '' TERM; while :; do sleep 0.05; done"]);
  await dormir(200);
  const antes = Date.now();
  await matarGrupo(p, { prazoMs: 300 });
  assert.ok(Date.now() - antes < 3000);
});

test("programa que não existe avisa que saiu, sem derrubar quem chamou", { skip: pular }, async () => {
  const p = abrirGrupo("/nao/existe", []);
  await once(p, "exit");
  assert.equal(p.exitCode, -1);
});

test("o código de saída chega a quem espera", { skip: pular }, async () => {
  const [codigo] = await once(abrirGrupo("bash", ["-c", "exit 7"]), "exit");
  assert.equal(codigo, 7);
});
