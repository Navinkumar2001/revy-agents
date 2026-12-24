import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarLeitorDoDeploy, lerPedidoDePular, situacaoDoDeploy } from "./estado-do-deploy.mjs";

const AGORA = Date.parse("2026-12-13T17:00:00Z");
const MIN = 60_000;
const iso = (ms) => new Date(ms).toISOString();
// `contem` falso: o commit do card está em quem a lista disser.
const dentro = (...shas) => (sha) => shas.includes(sha);
const sit = (estado, extra = {}) => situacaoDoDeploy({ estado, contem: dentro("M1"), segurarMs: 10 * MIN, canal: "main", agora: AGORA, ...extra });

test("motor contém o commit: no ar; com caidos, caido", () => {
  const quando = iso(AGORA - 5 * MIN);
  const r = sit({ motor: "M1", quando });
  assert.equal(r.fase, "no-ar");
  assert.equal(r.quando.toISOString(), quando);
  assert.deepEqual(sit({ motor: "M1", quando, caidos: ["gateway"] }), { fase: "caido", servicos: ["gateway"] });
});

test("falhou cujo motor contém o commit: falhou com o motivo; chave composta vale pela parte do motor", () => {
  assert.deepEqual(sit({ motor: "M0", falhou: { sha: "M1+W9", motivo: "npm ci falhou" } }), { fase: "falhou", motivo: "npm ci falhou" });
  assert.equal(sit({ motor: "M0", falhou: { sha: "M7", motivo: "x" } }).fase, "na-main");
  // O conserto que já está a caminho vale mais que a falha de antes.
  assert.equal(sit({ motor: "M0", falhou: { sha: "M1", motivo: "x" }, segurando: { sha: "M1", desde: iso(AGORA - MIN) } }).fase, "segurando");
});

test("aplicando recente que contém o commit: subindo; velho de mais de 20 minutos é ignorado", () => {
  assert.equal(sit({ motor: "M0", aplicando: { sha: "M1+W1", desde: iso(AGORA - 3 * MIN) } }).fase, "subindo");
  assert.equal(sit({ motor: "M0", aplicando: { sha: "M1", desde: iso(AGORA - 21 * MIN) } }).fase, "na-main");
  assert.equal(sit({ motor: "M0", aplicando: { sha: "M2", desde: iso(AGORA - MIN) } }).fase, "na-main");
});

test("segurando com o prazo vencido: subindo; dentro do prazo: segurando com a hora", () => {
  const desde = iso(AGORA - 4 * MIN);
  const r = sit({ motor: "M0", segurando: { sha: "M1", desde } });
  assert.equal(r.fase, "segurando");
  assert.equal(r.sha, "M1");
  assert.equal(r.sobeAs.toISOString(), iso(AGORA + 6 * MIN));
  assert.equal(sit({ motor: "M0", segurando: { sha: "M1", desde: iso(AGORA - 10 * MIN) } }).fase, "subindo");
});

test("esperando que contém: esperando-conversa", () => {
  assert.equal(sit({ motor: "M0", esperando: { sha: "M1+W2", quando: iso(AGORA - MIN) } }).fase, "esperando-conversa");
  assert.equal(sit({ motor: "M0", esperando: { sha: "M2", quando: iso(AGORA) } }).fase, "na-main");
});

test("esperando tem vez sobre segurando; canal estavel só sobe por versão marcada", () => {
  const e = { motor: "M0", esperando: { sha: "M1", quando: iso(AGORA) }, segurando: { sha: "M1", desde: iso(AGORA - MIN) } };
  assert.equal(sit(e).fase, "esperando-conversa");
  assert.equal(sit({ motor: "M0" }, { canal: "estavel" }).fase, "proxima-versao");
  assert.equal(sit({ motor: "M0" }).fase, "na-main");
});

test("pedido de pular para o sha que segura: subindo; para outro sha: segurando com a hora", () => {
  const e = { motor: "M0", segurando: { sha: "M1", desde: iso(AGORA - MIN) } };
  assert.deepEqual(sit(e, { pular: { sha: "M1", quando: iso(AGORA) } }), { fase: "subindo" });
  const r = sit(e, { pular: { sha: "M9", quando: iso(AGORA) } });
  assert.equal(r.fase, "segurando");
  assert.equal(r.sobeAs.toISOString(), iso(AGORA + 9 * MIN));
  // Pedido velho não faz um commit já no ar ou sem espera parecer subindo.
  assert.equal(sit({ motor: "M0" }, { pular: { sha: "M1" } }).fase, "na-main");
});

test("esperando os testes, falharam e não rodaram têm fase própria, sem hora; o pedido de pular vale nas três", () => {
  for (const [estado, fase] of [["rodando", "esperando-testes"], ["falhou", "testes-falharam"], ["nao-rodou", "testes-nao-rodaram"]]) {
    // Passados os 10 min: com os testes na conta, o relógio não diz mais "subindo".
    const e = { motor: "M0", segurando: { sha: "M1", desde: iso(AGORA - 40 * MIN), testes: { estado } } };
    assert.deepEqual(sit(e), { fase, sha: "M1" });
    assert.deepEqual(sit(e, { pular: { sha: "M1", quando: iso(AGORA) } }), { fase: "subindo" });
  }
});

test("voltou: o commit que o deploy desfez; pedido mais novo que a volta é subindo, o velho não", () => {
  const e = { motor: "M0", voltou: { sha: "M1", quando: iso(AGORA - MIN) } };
  assert.deepEqual(sit(e), { fase: "voltou", sha: "M1" });
  assert.deepEqual(sit(e, { pular: { sha: "M1", quando: iso(AGORA) } }), { fase: "subindo" });
  assert.deepEqual(sit(e, { pular: { sha: "M1", quando: iso(AGORA - 2 * MIN) } }), { fase: "voltou", sha: "M1" });
  assert.deepEqual(sit({ ...e, caidos: ["painel"] }), { fase: "caido", servicos: ["painel"] }, "a volta também falhou");
  assert.equal(sit({ ...e, voltou: { sha: "M2", quando: iso(AGORA) } }).fase, "na-main");
  assert.equal(sit({ ...e, segurando: { sha: "M1", desde: iso(AGORA) } }).fase, "segurando", "o conserto a caminho vale mais");
});

test("lerPedidoDePular: ausente, vazio, quebrado ou sem sha é null; válido devolve sha e quando", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pular-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const arq = join(dir, "brain-deploy-pular.json");
  assert.equal(lerPedidoDePular(dir), null);
  for (const lixo of ["", "{quebrado", "null", "[]", '{"sha":3}', '{"quando":"x"}']) {
    writeFileSync(arq, lixo);
    assert.equal(lerPedidoDePular(dir), null, lixo);
  }
  writeFileSync(arq, JSON.stringify({ sha: "a".repeat(40), quando: iso(AGORA) }));
  assert.deepEqual(lerPedidoDePular(dir), { sha: "a".repeat(40), quando: iso(AGORA) });
});

test("commit desconhecido da VPS (contem null) conta como ainda não; estado ausente ou quebrado é na-main", () => {
  const nulo = () => null;
  assert.equal(sit({ motor: "M1", quando: iso(AGORA) }, { contem: nulo }).fase, "na-main");
  assert.equal(sit(null).fase, "na-main");
  assert.equal(sit("lixo").fase, "na-main");
  assert.equal(sit({}).fase, "na-main");
});

// ---- git de verdade ----
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function repo(t) {
  const dir = mkdtempSync(join(tmpdir(), "estado-deploy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "g@x.invalid"); git(dir, "config", "user.name", "g"); git(dir, "config", "commit.gpgsign", "false");
  const commitar = (arq, texto, msg) => { writeFileSync(join(dir, arq), texto); git(dir, "add", "-A"); git(dir, "commit", "-q", "-m", msg); return git(dir, "rev-parse", "HEAD"); };
  mkdirSync(join(dir, ".git"), { recursive: true });
  return { dir, commitar, estado: (o) => writeFileSync(join(dir, ".git", "brain-deploy.json"), typeof o === "string" ? o : JSON.stringify(o)) };
}

test("leitor com git de verdade: squash na main, deploy atrasado, deploy feito, commit que a VPS não tem", async (t) => {
  const r = repo(t);
  const base = r.commitar("a.txt", "1", "base");
  git(r.dir, "checkout", "-q", "-b", "feature");
  r.commitar("b.txt", "f", "feature work");
  git(r.dir, "checkout", "-q", "main");
  // Squash: o commit que entra na main não tem o da feature como ancestral.
  git(r.dir, "merge", "-q", "--squash", "feature"); git(r.dir, "commit", "-q", "-m", "squash feature");
  const squash = git(r.dir, "rev-parse", "HEAD");
  const depois = r.commitar("c.txt", "c", "later");
  const leitor = criarLeitorDoDeploy({ motor: r.dir, canal: "main", agora: () => AGORA });

  r.estado({ motor: base, quando: iso(AGORA - MIN) });
  assert.equal((await leitor.situacao(squash)).fase, "na-main");
  r.estado({ motor: depois, quando: iso(AGORA - MIN) });
  assert.equal((await leitor.situacao(squash)).fase, "no-ar");
  assert.equal((await leitor.situacao("a".repeat(40))).fase, "na-main");
  r.estado("{quebrado");
  assert.equal((await leitor.situacao(squash)).fase, "na-main");
});

test("publicarAgora: só com a espera valendo grava o pedido do sha que segura e dispara; a fase passa a subindo", async (t) => {
  const r = repo(t);
  const base = r.commitar("a.txt", "1", "base");
  const card = r.commitar("b.txt", "2", "card");
  const topo = r.commitar("c.txt", "3", "depois do card");
  const disparos = [];
  const leitor = criarLeitorDoDeploy({ motor: r.dir, canal: "main", agora: () => AGORA, segurarMs: 10 * MIN, disparar: async () => { disparos.push(1); return true; } });
  const pedido = () => lerPedidoDePular(join(r.dir, ".git"));

  r.estado({ motor: base, quando: iso(AGORA - MIN) });
  assert.deepEqual(await leitor.publicarAgora(card), { publicou: false }, "sem espera, nada");
  assert.deepEqual(await leitor.publicarAgora(null), { publicou: false });
  assert.equal(pedido(), null);
  assert.equal(disparos.length, 0);

  r.estado({ motor: base, quando: iso(AGORA - 5 * MIN), segurando: { sha: topo, desde: iso(AGORA - MIN) } });
  assert.equal((await leitor.situacao(card)).fase, "segurando");
  assert.deepEqual(await leitor.publicarAgora(card), { publicou: true, sha: topo, disparou: true });
  assert.deepEqual(pedido(), { sha: topo, quando: iso(AGORA) }, "o sha do topo que segura, não o do card");
  assert.equal(disparos.length, 1);
  assert.equal((await leitor.situacao(card)).fase, "subindo");
  // Segundo clique: já não segura, nada a mais.
  assert.deepEqual(await leitor.publicarAgora(card), { publicou: false });
  assert.equal(disparos.length, 1);
});

test("publicarAgora libera o commit que espera os testes ou que ficou vermelho", async (t) => {
  for (const estado of ["rodando", "falhou", "nao-rodou"]) {
    const r = repo(t), base = r.commitar("a.txt", "1", "base"), card = r.commitar("b.txt", "2", "card");
    r.estado({ motor: base, segurando: { sha: card, desde: iso(AGORA - 40 * MIN), testes: { estado } } });
    const leitor = criarLeitorDoDeploy({ motor: r.dir, canal: "main", agora: () => AGORA, disparar: async () => true });
    assert.deepEqual(await leitor.publicarAgora(card), { publicou: true, sha: card, disparou: true }, estado);
  }
});

test("publicarAgora: disparo que falha devolve disparou false e o pedido fica gravado", async (t) => {
  const r = repo(t);
  const base = r.commitar("a.txt", "1", "base");
  const card = r.commitar("b.txt", "2", "card");
  r.estado({ motor: base, segurando: { sha: card, desde: iso(AGORA - MIN) } });
  const leitor = criarLeitorDoDeploy({ motor: r.dir, canal: "main", agora: () => AGORA, disparar: async () => false });
  assert.deepEqual(await leitor.publicarAgora(card), { publicou: true, sha: card, disparou: false });
  assert.equal(lerPedidoDePular(join(r.dir, ".git")).sha, card);
});

test("publicarAgora sem disparo injetado: systemctl --user start sem bloquear, com o prefixo das units do cliente", async (t) => {
  const r = repo(t);
  const base = r.commitar("a.txt", "1", "base");
  const card = r.commitar("b.txt", "2", "card");
  r.estado({ motor: base, segurando: { sha: card, desde: iso(AGORA - MIN) } });
  const ws = mkdtempSync(join(tmpdir(), "ws-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(ws, "config"));
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ prefixoUnits: "acme-", canalMotor: "main" }));
  const chamadas = [];
  const executar = (cmd, args, o) => {
    if (cmd === "git") return { status: spawnSync("git", args, { cwd: o.cwd }).status, stdout: "", stderr: "" };
    chamadas.push([cmd, ...args].join(" "));
    return { status: 0, stdout: "", stderr: "" };
  };
  const leitor = criarLeitorDoDeploy({ motor: r.dir, workspace: ws, executar, agora: () => AGORA });
  assert.deepEqual(await leitor.publicarAgora(card), { publicou: true, sha: card, disparou: true });
  assert.deepEqual(chamadas, ["systemctl --user start --no-block acme-deploy.service"]);
});

test("repo(): dono/nome do origin, de https e de ssh; sem origin, null", async (t) => {
  const r = repo(t);
  r.commitar("a.txt", "1", "base");
  const leitor = criarLeitorDoDeploy({ motor: r.dir });
  assert.equal(await leitor.repo(), null);
  git(r.dir, "remote", "add", "origin", "https://github.com/dono/nome.git");
  assert.equal(await leitor.repo(), "dono/nome");
  git(r.dir, "remote", "set-url", "origin", "git@github.com:outro/repo");
  assert.equal(await leitor.repo(), "outro/repo");
});

test("motor fora de um checkout git (app de desktop instalado): o leitor abre, não há deploy e Publicar agora recusa", async () => {
  const motor = mkdtempSync(join(tmpdir(), "motor-sem-git-"));
  try {
    const leitor = criarLeitorDoDeploy({ motor, canal: "main", disparar: async () => { throw new Error("não devia disparar"); } });
    const s = await leitor.situacao("abc1234");
    assert.notEqual(s.fase, "segurando");
    assert.deepEqual(await leitor.publicarAgora("abc1234"), { publicou: false });
  } finally {
    rmSync(motor, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
  }
});
