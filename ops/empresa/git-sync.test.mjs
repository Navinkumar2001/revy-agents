import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { acharSegredos, brainNoGithub, donoDoCaminho, sync } from "./git-sync.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(AQUI, "git-sync.mjs");
const GITATTRIBUTES = readFileSync(resolve(AQUI, "../../.gitattributes"), "utf8");
// A identidade do dono (config/identidade-git.json): todo commit do sync sai com ela, como autor e como committer.
const DONO = { nome: "dono-teste", email: "dono@exemplo.invalid" };
const COMO_DONO = `${DONO.nome} <${DONO.email}>|${DONO.nome} <${DONO.email}>`;
// Montado em pedaços para o arquivo de teste não parecer conter um segredo.
const TOKEN_FALSO = "gh" + "p_" + "a1B2".repeat(9);

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function escrever(raiz, caminho, conteudo) {
  const alvo = join(raiz, caminho);
  mkdirSync(dirname(alvo), { recursive: true });
  writeFileSync(alvo, conteudo);
}

function clonar(remoto, destino) {
  git(dirname(destino), "clone", "-q", remoto, destino);
  git(destino, "config", "user.name", "teste");
  git(destino, "config", "user.email", "teste@exemplo.invalid");
  return destino;
}

// Um remoto vazio, o clone do PC do brain e um segundo clone para simular
// alguém mexendo no repo por fora.
function montar({ comIdentidade = true } = {}) {
  const base = mkdtempSync(join(tmpdir(), "sync-"));
  const remoto = join(base, "remoto.git");
  git(base, "init", "-q", "--bare", "-b", "main", remoto);
  const pc = clonar(remoto, join(base, "pc"));
  git(pc, "checkout", "-q", "-b", "main");
  escrever(pc, ".gitattributes", GITATTRIBUTES);
  escrever(pc, "RULES.md", "# RULES.md\n\n1. Regra um.\n");
  escrever(pc, "MEMORY.md", "# MEMORY.md\n\n- 2026-10-01: fato inicial.\n");
  if (comIdentidade) escrever(pc, "config/identidade-git.json", JSON.stringify({ padrao: DONO }));
  git(pc, "add", "-A");
  git(pc, "commit", "-q", "-m", "inicial");
  git(pc, "push", "-q", "-u", "origin", "main");
  const fora = clonar(remoto, join(base, "fora"));
  return { base, remoto, pc, fora };
}

function log(raiz, ref = "HEAD") {
  const saida = git(raiz, "log", "--format=%an|%s", ref);
  return saida ? saida.split("\n") : [];
}

function autoria(raiz, ref = "HEAD") {
  return git(raiz, "log", "-1", "--format=%an <%ae>|%cn <%ce>", ref);
}

function arquivosDoCommit(raiz, ref) {
  return git(raiz, "show", "--name-only", "--format=", ref).split("\n").filter(Boolean);
}

function limpo(raiz) {
  return git(raiz, "status", "--porcelain") === "";
}

test("donoDoCaminho: o que está na área privada é da pessoa; o resto não tem dono", () => {
  assert.equal(donoDoCaminho("privado/ana/MEMORY.md"), "ana");
  assert.equal(donoDoCaminho("privado/bia/memory/2026-10-09.md"), "bia");
  assert.equal(donoDoCaminho("privado/ana.md"), null);
  assert.equal(donoDoCaminho("privado/_modelo/x.md"), null);
  assert.equal(donoDoCaminho("fila/pendentes/x.json"), null);
  assert.equal(donoDoCaminho("MEMORY.md"), null);
  assert.equal(donoDoCaminho("Spaces/acme/MEMORY.md"), null);
});

test("acharSegredos acha token, chave privada e endereço iCal, com a linha e sem o valor", () => {
  const texto = ["linha normal", `token do github: ${TOKEN_FALSO}`, "-----BEGIN RSA " + "PRIVATE KEY-----",
    "https://calendar.google.com/calendar/ical/x%40y/" + "private-0123456789abcdef/basic.ics",
    "senha" + ": Abc12345defg678"].join("\n");
  const achados = acharSegredos(texto);
  assert.deepEqual(achados.map((a) => a.linha), [2, 3, 4, 5]);
  assert.ok(achados.every((a) => a.tipo && !JSON.stringify(a).includes("a1B2")));
});

test("acharSegredos não acusa texto comum sobre segredo", () => {
  const texto = "Segredo nunca vai para arquivo. Senha, token, chave: recuso.\nO token: vem do cofre.\n- 2026-10-09: fato.";
  assert.deepEqual(acharSegredos(texto), []);
});

test("nada pendente: limpo, sem commit", () => {
  const { pc } = montar();
  const r = sync({ raiz: pc });
  assert.equal(r.status, "limpo");
  assert.equal(log(pc).length, 1);
});

test("pausado: a rodada automática não commita; a da aprovação (apenas) segue", () => {
  const { pc } = montar();
  writeFileSync(join(pc, ".git", "brain-sync-pausado"), "refactor\n");
  escrever(pc, "ops/novo.mjs", "export const x = 1;\n");
  escrever(pc, "MEMORY.md", "# MEMORY.md\n\n- 2026-10-01: fato inicial.\n- 2026-10-24: outro.\n");
  const r = sync({ raiz: pc });
  assert.equal(r.status, "pausado");
  assert.equal(log(pc).length, 1);
  const aprovacao = sync({ raiz: pc, apenas: ["MEMORY.md"] });
  assert.equal(aprovacao.commits.length, 1);
  assert.deepEqual(arquivosDoCommit(pc, "HEAD"), ["MEMORY.md"]);
  rmSync(join(pc, ".git", "brain-sync-pausado"));
  assert.equal(sync({ raiz: pc }).commits.length, 1);
});

test("duas pessoas: um commit por pasta privada, como o dono, e os dois no remoto", () => {
  const { pc, remoto } = montar();
  escrever(pc, "privado/ana/MEMORY.md", "- 2026-10-09: prefere resposta curta.\n");
  escrever(pc, "privado/bia/MEMORY.md", "- 2026-10-09: me chama de Bia.\n");
  const r = sync({ raiz: pc });
  assert.equal(r.status, "ok");
  assert.deepEqual(log(pc).slice(0, 2).sort(), ["dono-teste|Add privado/ana/MEMORY.md", "dono-teste|Add privado/bia/MEMORY.md"]);
  for (const c of r.commits) assert.equal(autoria(pc, c.sha), COMO_DONO);
  assert.deepEqual(log(remoto, "main"), log(pc));
  assert.ok(limpo(pc));
  for (const c of r.commits) assert.equal(arquivosDoCommit(pc, c.sha).length, 1);
});

test("arquivo compartilhado sai como o dono, com mensagem normal sobre o que mudou", () => {
  const { pc } = montar();
  escrever(pc, "Skills/x/SKILL.md", "---\nname: x\n---\n");
  appendFileSync(join(pc, "MEMORY.md"), "- 2026-10-09: outro fato.\n");
  sync({ raiz: pc });
  assert.equal(log(pc)[0], "dono-teste|Update MEMORY.md, Skills/x/SKILL.md");
  assert.equal(autoria(pc), COMO_DONO);
  assert.equal(git(pc, "log", "-1", "--format=%B").trim(), "Update MEMORY.md, Skills/x/SKILL.md");
});

test("mensagem pelo que mudou: só novos é Add, só apagados é Delete, o resto é Update; mais de 3 resume", () => {
  const { pc } = montar();
  escrever(pc, "Skills/x/SKILL.md", "x\n");
  sync({ raiz: pc });
  assert.equal(log(pc)[0], "dono-teste|Add Skills/x/SKILL.md");
  rmSync(join(pc, "Skills/x/SKILL.md"));
  sync({ raiz: pc });
  assert.equal(log(pc)[0], "dono-teste|Delete Skills/x/SKILL.md");
  for (const n of ["a", "b", "c", "d"]) escrever(pc, `Skills/${n}.md`, "n\n");
  sync({ raiz: pc });
  assert.equal(log(pc)[0], "dono-teste|Add Skills/a.md, Skills/b.md, Skills/c.md (+1)");
});

test("commit do sync ignora commit.gpgsign do usuário: nenhuma janela de senha em segundo plano", () => {
  const { pc } = montar();
  git(pc, "config", "commit.gpgsign", "true");
  git(pc, "config", "gpg.program", join(pc, "nao-existe-gpg"));
  escrever(pc, "privado/ana/MEMORY.md", "ana\n");
  assert.equal(sync({ raiz: pc }).commits.length, 1);
});

test("sem a identidade do dono configurada: não commita e lança; sem nada a commitar segue limpo", () => {
  const { pc } = montar({ comIdentidade: false });
  assert.equal(sync({ raiz: pc }).status, "limpo");
  escrever(pc, "privado/ana/MEMORY.md", "ana\n");
  assert.throws(() => sync({ raiz: pc }), /identidade do git não configurada/);
  assert.equal(log(pc).length, 1);
  assert.equal(existsSync(join(pc, ".git/brain-sync.lock")), false);
});

test("reverter o commit de uma pessoa não mexe no da outra", () => {
  const { pc } = montar();
  escrever(pc, "privado/ana/MEMORY.md", "ana\n");
  escrever(pc, "privado/bia/MEMORY.md", "bia\n");
  const r = sync({ raiz: pc });
  const daAna = r.commits.find((c) => c.arquivos.includes("privado/ana/MEMORY.md")).sha;
  git(pc, "revert", "--no-edit", daAna);
  assert.equal(existsSync(join(pc, "privado/ana/MEMORY.md")), false);
  assert.equal(readFileSync(join(pc, "privado/bia/MEMORY.md"), "utf8"), "bia\n");
});

test("arquivo apagado também vira commit", () => {
  const { pc, remoto } = montar();
  escrever(pc, "privado/ana/MEMORY.md", "ana\n");
  sync({ raiz: pc });
  rmSync(join(pc, "privado/ana/MEMORY.md"));
  const r = sync({ raiz: pc });
  assert.equal(r.status, "ok");
  assert.ok(limpo(pc));
  assert.equal(git(remoto, "ls-tree", "-r", "--name-only", "main").includes("privado/ana/MEMORY.md"), false);
});

test("sem rede: o commit fica local e sobe na rodada seguinte", () => {
  const { pc, remoto } = montar();
  git(pc, "remote", "set-url", "origin", join(remoto, "..", "nao-existe.git"));
  escrever(pc, "privado/ana/MEMORY.md", "ana\n");
  const fora = sync({ raiz: pc });
  assert.equal(fora.status, "offline");
  assert.equal(log(pc).length, 2);
  assert.equal(log(remoto, "main").length, 1);

  git(pc, "remote", "set-url", "origin", remoto);
  const voltou = sync({ raiz: pc });
  assert.equal(voltou.status, "ok");
  assert.deepEqual(log(remoto, "main"), log(pc));
});

test("offline por mais que o limite vira alerta de push parado", () => {
  const { pc, remoto } = montar();
  git(pc, "remote", "set-url", "origin", join(remoto, "..", "nao-existe.git"));
  escrever(pc, "privado/ana/MEMORY.md", "ana\n");
  const t0 = Date.parse("2026-10-09T12:00:00Z");
  assert.deepEqual(sync({ raiz: pc, agora: t0 }).alertas, []);
  const depois = sync({ raiz: pc, agora: t0 + 2 * 60 * 60 * 1000 });
  assert.equal(depois.alertas[0].tipo, "sem-push");
});

test("segredo fica fora do commit e gera alerta; o resto entra", () => {
  const { pc, remoto } = montar();
  escrever(pc, "privado/ana/MEMORY.md", `ok\ntoken: ${TOKEN_FALSO}\n`);
  escrever(pc, "privado/bia/MEMORY.md", "bia\n");
  const r = sync({ raiz: pc });
  assert.deepEqual(r.retidos.map((x) => `${x.arquivo}:${x.linha}`), ["privado/ana/MEMORY.md:2"]);
  assert.equal(r.alertas[0].tipo, "segredo");
  assert.ok(!JSON.stringify(r).includes(TOKEN_FALSO));
  assert.deepEqual(log(pc).slice(0, 1), ["dono-teste|Add privado/bia/MEMORY.md"]);
  assert.equal(git(remoto, "ls-tree", "-r", "--name-only", "main").includes("privado/ana/MEMORY.md"), false);
  assert.equal(readFileSync(join(pc, "privado/ana/MEMORY.md"), "utf8").includes(TOKEN_FALSO), true);
});

test("segredo acrescentado em arquivo já versionado: só a linha nova é examinada", () => {
  const { pc } = montar();
  appendFileSync(join(pc, "MEMORY.md"), `- 2026-10-09: a chave é ${TOKEN_FALSO}\n`);
  const r = sync({ raiz: pc });
  assert.deepEqual(r.retidos.map((x) => `${x.arquivo}:${x.linha}`), ["MEMORY.md:4"]);
  assert.equal(log(pc).length, 1);
});

test("mudança de fora sem conflito: rebase sozinho, tudo no remoto", () => {
  const { pc, fora, remoto } = montar();
  escrever(fora, "Skills/nova/SKILL.md", "nova\n");
  git(fora, "add", "-A");
  git(fora, "commit", "-q", "-m", "de fora");
  git(fora, "push", "-q");
  escrever(pc, "privado/ana/MEMORY.md", "ana\n");
  const r = sync({ raiz: pc });
  assert.equal(r.status, "ok");
  assert.ok(existsSync(join(pc, "Skills/nova/SKILL.md")));
  assert.deepEqual(log(remoto, "main"), log(pc));
  assert.equal(log(pc).length, 3);
});

test("nada local, mas alguém empurrou de fora: a mudança chega ao PC", () => {
  const { pc, fora } = montar();
  escrever(fora, "Skills/nova/SKILL.md", "nova\n");
  git(fora, "add", "-A");
  git(fora, "commit", "-q", "-m", "de fora");
  git(fora, "push", "-q");
  const r = sync({ raiz: pc });
  assert.equal(r.status, "ok");
  assert.ok(existsSync(join(pc, "Skills/nova/SKILL.md")));
});

test("dois acréscimos na mesma memória, um de fora e um local, ficam os dois", () => {
  const { pc, fora, remoto } = montar();
  appendFileSync(join(fora, "MEMORY.md"), "- 2026-10-09: fato de fora.\n");
  git(fora, "commit", "-q", "-am", "de fora");
  git(fora, "push", "-q");
  appendFileSync(join(pc, "MEMORY.md"), "- 2026-10-09: fato local.\n");
  const r = sync({ raiz: pc });
  assert.equal(r.status, "ok");
  const memoria = git(remoto, "show", "main:MEMORY.md");
  assert.match(memoria, /fato de fora/);
  assert.match(memoria, /fato local/);
  assert.match(memoria, /fato inicial/);
});

test("conflito: trabalho local preservado, alerta, e o timer segue funcionando", () => {
  const { pc, fora, remoto } = montar();
  escrever(fora, "RULES.md", "# RULES.md\n\n1. Regra de fora.\n");
  git(fora, "commit", "-q", "-am", "de fora");
  git(fora, "push", "-q");
  escrever(pc, "RULES.md", "# RULES.md\n\n1. Regra local.\n");

  const r = sync({ raiz: pc });
  assert.equal(r.status, "conflito");
  assert.equal(r.alertas[0].tipo, "conflito");
  assert.equal(r.alertas[0].novo, true);
  assert.match(readFileSync(join(pc, "RULES.md"), "utf8"), /Regra local/);
  assert.equal(log(pc)[0], "dono-teste|Update RULES.md");
  assert.ok(limpo(pc));
  assert.equal(existsSync(join(pc, ".git/rebase-merge")), false);
  assert.match(git(remoto, "show", "main:RULES.md"), /Regra de fora/);

  // Rodada seguinte: mesmo conflito, mas o trabalho novo ainda é commitado.
  escrever(pc, "privado/ana/MEMORY.md", "ana\n");
  const r2 = sync({ raiz: pc });
  assert.equal(r2.status, "conflito");
  assert.equal(r2.alertas[0].novo, false);
  assert.equal(log(pc)[0], "dono-teste|Add privado/ana/MEMORY.md");
  assert.ok(limpo(pc));
});

test("conflito resolvido por fora: volta ao normal e o alerta some", () => {
  const { pc, fora } = montar();
  escrever(fora, "RULES.md", "# RULES.md\n\n1. Regra de fora.\n");
  git(fora, "commit", "-q", "-am", "de fora");
  git(fora, "push", "-q");
  escrever(pc, "RULES.md", "# RULES.md\n\n1. Regra local.\n");
  assert.equal(sync({ raiz: pc }).status, "conflito");

  git(pc, "fetch", "-q");
  execFileSync("git", ["rebase", "-q", "-X", "theirs", "origin/main"], { cwd: pc, stdio: "ignore" });
  const r = sync({ raiz: pc });
  assert.equal(r.status, "ok");
  assert.deepEqual(r.alertas, []);
});

test("trava: com outra execução em andamento, não roda git", () => {
  const { pc } = montar();
  writeFileSync(join(pc, ".git/brain-sync.lock"), "123");
  escrever(pc, "privado/ana/MEMORY.md", "ana\n");
  const r = sync({ raiz: pc });
  assert.equal(r.status, "ocupado");
  assert.equal(log(pc).length, 1);
});

test("trava esquecida por execução que morreu é tomada", () => {
  const { pc } = montar();
  const trava = join(pc, ".git/brain-sync.lock");
  writeFileSync(trava, "123");
  const velho = new Date(Date.now() - 60 * 60 * 1000);
  utimesSync(trava, velho, velho);
  escrever(pc, "privado/ana/MEMORY.md", "ana\n");
  assert.equal(sync({ raiz: pc }).status, "ok");
  assert.equal(existsSync(trava), false);
});

test("rebase largado pela metade é desfeito antes de começar", () => {
  const { pc, fora } = montar();
  escrever(fora, "RULES.md", "# RULES.md\n\n1. Regra de fora.\n");
  git(fora, "commit", "-q", "-am", "de fora");
  git(fora, "push", "-q");
  escrever(pc, "RULES.md", "# RULES.md\n\n1. Regra local.\n");
  git(pc, "commit", "-q", "-am", "local");
  git(pc, "fetch", "-q");
  assert.throws(() => execFileSync("git", ["rebase", "origin/main"], { cwd: pc, stdio: "ignore" }));
  assert.ok(existsSync(join(pc, ".git/rebase-merge")));

  const r = sync({ raiz: pc });
  assert.equal(existsSync(join(pc, ".git/rebase-merge")), false);
  assert.equal(r.status, "conflito");
  assert.match(readFileSync(join(pc, "RULES.md"), "utf8"), /Regra local/);
});

test("dois perfis gravando ao mesmo tempo, timer e hook juntos: dois commits íntegros", async () => {
  const { pc, remoto } = montar();
  escrever(pc, "privado/ana/MEMORY.md", "ana\n");
  escrever(pc, "privado/bia/MEMORY.md", "bia\n");
  const rodar = () => new Promise((ok) => {
    const p = spawn(process.execPath, [SCRIPT, "--raiz", pc], { stdio: "ignore" });
    p.on("exit", ok);
  });
  await Promise.all([rodar(), rodar(), rodar()]);
  sync({ raiz: pc });

  const commits = log(pc);
  assert.equal(commits.length, 3, commits.join("\n"));
  assert.deepEqual(commits.slice(0, 2).sort(), ["dono-teste|Add privado/ana/MEMORY.md", "dono-teste|Add privado/bia/MEMORY.md"]);
  assert.deepEqual(log(remoto, "main"), commits);
  assert.ok(limpo(pc));
  git(pc, "fsck", "--no-progress");
});

test("apenas: commita só os caminhos pedidos, como o dono, e deixa o resto pendente", () => {
  const { pc } = montar();
  appendFileSync(join(pc, "MEMORY.md"), "- 2026-10-09: fato aprovado (via @ana)\n");
  escrever(pc, "fila/resolvidas/abc.json", "{}\n");
  escrever(pc, "Skills/outra/SKILL.md", "sem relação\n");
  const r = sync({ raiz: pc, apenas: ["MEMORY.md", "fila/"] });
  assert.equal(r.status, "ok");
  assert.equal(log(pc)[0], "dono-teste|Update MEMORY.md, fila/resolvidas/abc.json");
  assert.equal(autoria(pc), COMO_DONO);
  assert.equal(git(pc, "status", "--porcelain", "--untracked-files=all"), "?? Skills/outra/SKILL.md");
});

test("mensagem dada: um commit só com ela, mesmo com arquivo privado e compartilhado juntos", () => {
  const { pc } = montar();
  escrever(pc, "privado/ana/MEMORY.md", "- 2026-10-09: fato (via @ana)\n");
  escrever(pc, "ops/evals/casos-aprendizado.json", "[]\n");
  const r = sync({ raiz: pc, mensagem: "Update privado/ana/MEMORY.md", apenas: ["privado/ana/MEMORY.md", "ops/evals/casos-aprendizado.json"] });
  assert.equal(r.commits.length, 1);
  assert.equal(log(pc)[0], "dono-teste|Update privado/ana/MEMORY.md");
  assert.deepEqual(arquivosDoCommit(pc, "HEAD").sort(), ["ops/evals/casos-aprendizado.json", "privado/ana/MEMORY.md"]);
  assert.equal(autoria(pc), COMO_DONO);
});

test("linha de comando com --apenas e --mensagem commita só os caminhos pedidos, com a mensagem", () => {
  const { pc } = montar();
  appendFileSync(join(pc, "MEMORY.md"), "- 2026-10-09: fato aprovado (via @ana)\n");
  escrever(pc, "Skills/outra/SKILL.md", "sem relação\n");
  const saida = execFileSync(process.execPath, [SCRIPT, "--raiz", pc, "--mensagem", "Update MEMORY.md", "--apenas", "MEMORY.md,fila/"], { encoding: "utf8" });
  assert.equal(JSON.parse(saida).status, "ok");
  assert.equal(log(pc)[0], "dono-teste|Update MEMORY.md");
  assert.equal(autoria(pc), COMO_DONO);
  assert.equal(git(pc, "status", "--porcelain", "--untracked-files=all"), "?? Skills/outra/SKILL.md");
});

test("painel: o sync da aprovação roda num processo à parte e devolve o status", async () => {
  const { sincronizarEmFilho } = await import("../../site/servidor/server.mjs");
  const { pc, remoto } = montar();
  appendFileSync(join(pc, "MEMORY.md"), "- 2026-10-09: fato aprovado (via @ana)\n");
  escrever(pc, "Skills/outra/SKILL.md", "sem relação\n");
  const r = await sincronizarEmFilho({ raiz: pc, mensagem: "Update MEMORY.md", apenas: ["MEMORY.md", "fila/"] });
  assert.equal(r.status, "ok");
  assert.equal(log(pc)[0], "dono-teste|Update MEMORY.md");
  assert.equal(autoria(pc), COMO_DONO);
  assert.equal(log(remoto, "main")[0], log(pc)[0]);
  assert.equal(git(pc, "status", "--porcelain", "--untracked-files=all"), "?? Skills/outra/SKILL.md");
});

test("sem remoto (workspace local): commita, não busca nem empurra e não alerta, nem depois de 2 h", () => {
  const { pc } = montar();
  git(pc, "remote", "remove", "origin");
  escrever(pc, "privado/ana/MEMORY.md", "ana\n");
  const t0 = Date.parse("2026-10-09T12:00:00Z");
  const primeira = sync({ raiz: pc, agora: t0 });
  assert.equal(primeira.status, "local");
  assert.deepEqual(primeira.alertas, []);
  assert.equal(primeira.commits.length, 1);
  assert.equal(log(pc).length, 2);
  escrever(pc, "privado/ana/MEMORY.md", "ana 2\n");
  const depois = sync({ raiz: pc, agora: t0 + 2 * 60 * 60 * 1000 });
  assert.equal(depois.status, "local");
  assert.deepEqual(depois.alertas, []);
  assert.equal(log(pc).length, 3);
});

test("com remoto: busca e empurra como antes", () => {
  const { pc, remoto } = montar();
  escrever(pc, "privado/ana/MEMORY.md", "ana\n");
  assert.equal(sync({ raiz: pc }).status, "ok");
  assert.deepEqual(log(remoto, "main"), log(pc));
});

test("o brain tem cópia no GitHub? Na dúvida (apelido de ssh) vale que tem; pasta e outro servidor não", () => {
  const raiz = mkdtempSync(join(tmpdir(), "remoto-"));
  try {
    assert.equal(brainNoGithub(raiz), false, "sem git");
    git(raiz, "init", "-q");
    assert.equal(brainNoGithub(raiz), false, "sem remoto");
    for (const [url, tem] of [["https://github.com/a/b.git", true], ["https://x-access-token@github.com/a/b", true], ["git@github.com:a/b.git", true], ["ssh://git@github.com:22/a/b", true], ["git@pessoal:a/b.git", true], ["../outro.git", false], ["/srv/brain.git", false], ["C:/x/brain.git", false], ["https://gitlab.com/a/b.git", false], ["git@gitlab.com:github/b.git", false]]) {
      git(raiz, "remote", "add", "origin", url);
      assert.equal(brainNoGithub(raiz), tem, url);
      git(raiz, "remote", "remove", "origin");
    }
  } finally { rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
});
