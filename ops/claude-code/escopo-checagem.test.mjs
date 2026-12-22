// O scope da checagem e do portão (escopos.mjs), com sonda e spawn falsos: aqui só a montagem e a leitura do resultado.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { comandoNoEscopo, pararEscoposOrfaos } from "./escopos.mjs";
import { reiniciarSondaSystemd } from "./execucao.mjs";
import { portaoPadrao } from "./ciclo.mjs";

const LINUX = { plataforma: "linux", temSystemdRun: true, envPainel: { XDG_RUNTIME_DIR: "/run/user/1000" }, sondar: () => ({ ok: true }) };
const zerar = (t) => { reiniciarSondaSystemd(); t.after(() => reiniciarSondaSystemd()); };

test("comandoNoEscopo: scope próprio com teto e choom, e o nome que a subida do painel para", (t) => {
  zerar(t);
  const c = comandoNoEscopo({ bin: "npm", args: ["ci"], ambiente: { PATH: "/bin" }, teto: "2500M", ...LINUX });
  assert.equal(c.escopo, true); assert.equal(c.comando, "systemd-run");
  const linha = c.args.join(" ");
  assert.match(linha, /--scope .*-p MemoryMax=2500M -p MemorySwapMax=1G .*choom -n 1000/);
  assert.deepEqual(c.args.slice(-3), ["sh", "npm", "ci"], "o comando vai como argumento, sem o shell o ler");
  assert.ok(linha.includes("env -u XDG_RUNTIME_DIR"), "o filho não ganha o bus do painel");
  const parados = [];
  pararEscoposOrfaos({ plataforma: "linux", temSystemdRun: true, cgroup: () => "0::/user.slice/brain-painel.service",
    executar: (cmd, args) => { if (args.includes("stop")) parados.push(...args.slice(2)); return { status: 0, stdout: `${c.unidade}.scope loaded active running claude\n` }; } });
  assert.deepEqual(parados, [`${c.unidade}.scope`]);
});

test("comandoNoEscopo: fora do Linux com systemd, com o teto desligado ou a sonda recusada, o comando sai como era", (t) => {
  const pedido = { bin: "npm", args: ["ci"], ambiente: { PATH: "/bin" }, teto: "2500M", ...LINUX };
  for (const troca of [{ plataforma: "win32" }, { plataforma: "darwin" }, { temSystemdRun: false }, { envPainel: {} }, { teto: "0" }, { sondar: () => ({ ok: false }) }]) {
    zerar(t);
    const c = comandoNoEscopo({ ...pedido, ...troca });
    assert.deepEqual([c.comando, c.args, c.env, c.escopo], ["npm", ["ci"], { PATH: "/bin" }, false], JSON.stringify(troca));
    assert.equal(c.lerFim({ codigo: null, saida: "x" }).semMemoria, false);
  }
});

test("lerFim: a marca do cgroup ou o shell morto por sinal é falta de memória; código comum é falha de teste", (t) => {
  zerar(t);
  const c = comandoNoEscopo({ bin: "npm", args: ["test"], ambiente: {}, teto: "2500M", ...LINUX });
  const marca = c.args.find((a) => a.includes("oom_kill")).match(/echo (\S+)/)[1];
  assert.deepEqual(c.lerFim({ codigo: 1, saida: `not ok 1 - a\n${marca}\n` }), { semMemoria: true, saida: "not ok 1 - a\n" });
  assert.equal(c.lerFim({ codigo: null, saida: "" }).semMemoria, true);
  assert.deepEqual(c.lerFim({ codigo: 1, saida: "not ok 1 - a" }), { semMemoria: false, saida: "not ok 1 - a" });
  assert.deepEqual(c.lerFim({ codigo: 0, saida: `ok\n${marca}\n` }), { semMemoria: false, saida: "ok\n" }, "passou mesmo assim");
});

test("o shell do scope devolve a saída e o código do comando, com argumento de espaço e aspas inteiro", (t) => {
  zerar(t);
  if (spawnSync("sh", ["-c", "exit 0"]).status !== 0) return t.skip("sem sh");
  const c = comandoNoEscopo({ bin: "printf", args: ["%s|", 'a "b" $c'], ambiente: {}, teto: "2500M", ...LINUX });
  const i = c.args.indexOf("/bin/sh");
  const r = spawnSync("sh", c.args.slice(i + 1), { encoding: "utf8" });
  assert.equal(r.stdout, 'a "b" $c|'); assert.equal(r.status, 0);
  const f = comandoNoEscopo({ bin: "sh", args: ["-c", "exit 7"], ambiente: {}, teto: "2500M", ...LINUX });
  assert.equal(spawnSync("sh", f.args.slice(f.args.indexOf("/bin/sh") + 1)).status, 7);
});

// O spawn do systemctl.
const systemctl = (paradas) => (cmd, args) => { paradas.push([cmd, ...args].join(" ")); const p = new EventEmitter(); setImmediate(() => p.emit("close", 0)); return p; };

test("portão do brain: cada etapa no scope, parado no fim; falta de memória volta em palavras", async (t) => {
  zerar(t);
  const paradas = [], chamadas = [];
  const escopo = { teto: "2500M", ...LINUX, spawn: systemctl(paradas) };
  const r = await portaoPadrao({ cwd: process.cwd(), escopo, executar: async (cmd, args, o) => {
    chamadas.push([cmd, o]);
    if (chamadas.length < 3) return { status: 0, stdout: "", stderr: "" };
    return { status: 1, stdout: "not ok 1 - a", stderr: `${args.find((a) => a.includes("oom_kill")).match(/echo (\S+)/)[1]}\n` };
  } });
  assert.deepEqual(chamadas.map(([cmd]) => cmd), ["systemd-run", "systemd-run", "systemd-run"]);
  assert.ok(chamadas.every(([, o]) => o.sinal), "o tempo esgotado mata o grupo, não só o shell");
  assert.equal(paradas.length, 3); assert.match(paradas[0], /^systemctl --user stop brain-claude-checagem-\S+\.scope$/);
  assert.equal(r.ok, false); assert.equal(r.semMemoria, true); assert.match(r.erro, /memória/); assert.doesNotMatch(r.erro, /npm test falhou/);
});

test("portão do brain com o Parar: o scope em curso é parado na hora", async (t) => {
  zerar(t);
  const paradas = [], parar = new AbortController();
  let acabar;
  const p = portaoPadrao({ cwd: process.cwd(), sinal: parar.signal, escopo: { teto: "2500M", ...LINUX, spawn: systemctl(paradas) }, executar: () => new Promise((ok) => { acabar = ok; }) });
  await new Promise((ok) => setTimeout(ok, 20));
  parar.abort();
  assert.equal(paradas.length, 1);
  acabar({ status: null, stdout: "", stderr: "" });
  assert.equal((await p).parado, true); assert.equal(paradas.length, 1, "uma vez só");
});
