import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarLeitorDoDeploy, situacaoDoDeploy } from "./estado-do-deploy.mjs";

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
  t.after(() => rmSync(dir, { recursive: true, force: true }));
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
