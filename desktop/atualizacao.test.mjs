import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { A_CADA_MS, PRIMEIRA_EM_MS, criarAtualizacao, fonteDaAtualizacao } from "./atualizacao.mjs";

function relogio() {
  let agora = 0, seq = 0; const fila = new Map();
  return {
    setTimeout: (fn, ms) => { const id = ++seq; fila.set(id, { fn, quando: agora + ms }); return id; },
    clearTimeout: (id) => fila.delete(id),
    async avancar(ms) {
      const fim = agora + ms;
      for (;;) {
        const p = [...fila.entries()].sort((a, b) => a[1].quando - b[1].quando)[0];
        if (!p || p[1].quando > fim) break;
        fila.delete(p[0]); agora = p[1].quando; await p[1].fn();
      }
      agora = fim;
    },
  };
}
const falso = (aoConferir = () => {}) => Object.assign(new EventEmitter(), { conferidas: 0, feed: null, setFeedURL(f) { this.feed = f; }, async checkForUpdates() { this.conferidas++; aoConferir(this); }, quitAndInstall(...a) { this.instalou = a; } });

test("fonte: o pacote por padrão; REVY_ATUALIZACAO_URL vira servidor genérico", () => {
  assert.equal(fonteDaAtualizacao({}), null);
  assert.equal(fonteDaAtualizacao({ REVY_ATUALIZACAO_URL: "file:///c:/x" }), null);
  assert.deepEqual(fonteDaAtualizacao({ REVY_ATUALIZACAO_URL: "http://127.0.0.1:8080/" }), { provider: "generic", url: "http://127.0.0.1:8080/" });
});

test("publicação: GitHub Releases do repo público de instaladores, sem token", () => {
  const { build } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
  assert.deepEqual(build.publish, [{ provider: "github", owner: "gacherubini", repo: "revy-releases", releaseType: "release" }]);
});

test("confere 30 s depois de abrir e a cada 4 h; baixada, avisa uma vez e para de conferir", async () => {
  const r = relogio(), prontos = [];
  const a = falso();
  const at = criarAtualizacao({ atualizador: a, env: { REVY_ATUALIZACAO_URL: "http://127.0.0.1:9/" }, relogio: r, aoPronto: (v) => prontos.push(v) });
  assert.deepEqual(a.feed, { provider: "generic", url: "http://127.0.0.1:9/" });
  assert.equal(a.autoDownload, true);
  at.ligar();
  await r.avancar(PRIMEIRA_EM_MS - 1); assert.equal(a.conferidas, 0);
  await r.avancar(1); assert.equal(a.conferidas, 1);
  await r.avancar(A_CADA_MS); assert.equal(a.conferidas, 2);
  a.emit("update-downloaded", { version: "0.3.1" });
  a.emit("update-downloaded", { version: "0.3.1" });
  assert.deepEqual(prontos, ["0.3.1"]);
  assert.equal(at.pronta, "0.3.1");
  assert.equal(at.acao, "reiniciar", "o electron-updater não tem acao: sempre reiniciar");
  await r.avancar(A_CADA_MS); assert.equal(a.conferidas, 2);
  at.instalar();
  assert.deepEqual(a.instalou, [true, true]);
});

test("erro ao conferir não derruba: vai para o log e a próxima segue", async () => {
  const r = relogio(), linhas = [];
  const a = falso(() => { throw new Error("sem rede"); });
  const at = criarAtualizacao({ atualizador: a, env: {}, relogio: r, log: (l) => linhas.push(l) });
  assert.equal(a.feed, null);
  at.ligar();
  await r.avancar(PRIMEIRA_EM_MS + A_CADA_MS);
  assert.equal(a.conferidas, 2);
  assert.ok(linhas.some((l) => /sem rede/.test(l)));
});

test("acao vem do atualizador (o do Mac diz baixar quando não pode trocar o app)", () => {
  const a = Object.assign(falso(), { acao: "baixar" });
  assert.equal(criarAtualizacao({ atualizador: a, env: {} }).acao, "baixar");
});

test("procurar na hora: diz se achou, se já está na última ou se deu erro, e avisa as mudanças", async () => {
  let mudou = 0;
  const ultima = criarAtualizacao({ atualizador: falso((a) => a.emit("update-not-available", {})), relogio: relogio(), aoMudar: () => mudou++ });
  assert.equal(await ultima.conferir(), "ultima");
  assert.ok(mudou >= 2);
  assert.equal(ultima.conferindo, false);

  const nova = criarAtualizacao({ atualizador: falso((a) => a.emit("update-available", { version: "9.9.9" })), relogio: relogio() });
  assert.equal(await nova.conferir(), "nova");
  assert.equal(nova.baixando, "9.9.9");
  assert.equal(await nova.conferir(), "ocupada", "baixando: não confere de novo");

  const erro = criarAtualizacao({ atualizador: Object.assign(falso(), { async checkForUpdates() { throw new Error("sem rede"); } }), relogio: relogio() });
  assert.equal(await erro.conferir(), "erro");

  const a = falso((x) => x.emit("update-available", { version: "2.0.0" }));
  const baixada = criarAtualizacao({ atualizador: a, relogio: relogio() });
  await baixada.conferir();
  a.emit("update-downloaded", { version: "2.0.0" });
  assert.equal(baixada.baixando, null);
  assert.equal(await baixada.conferir(), "nova");
});
