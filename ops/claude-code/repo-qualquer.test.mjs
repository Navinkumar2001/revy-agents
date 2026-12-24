// Git de verdade em pasta temporária, com o origin num repo bare local; o `gh` é falso. Nenhum repo do GitHub entra aqui.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { criarCiclo } from "./ciclo.mjs";
import { executar } from "./proc.mjs";
import { criarRepoPrivado, pastasParaIgnorar } from "./repo-qualquer.mjs";
import { garantirClone } from "./repos.mjs";

const CONVERSA = "7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f";
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, stdio: ["ignore", "pipe", "pipe"] }).trim();
const autor = (dir) => { for (const [k, v] of [["user.email", "g@x.invalid"], ["user.name", "g"], ["commit.gpgsign", "false"]]) git(dir, "config", k, v); };
const gravar = (dir, arquivos) => { for (const [n, c] of Object.entries(arquivos)) { mkdirSync(dirname(join(dir, n)), { recursive: true }); writeFileSync(join(dir, n), c); } };
const commit = (dir, arquivos, msg = "base") => { gravar(dir, arquivos); git(dir, "add", "-A"); git(dir, "commit", "-qm", msg); };

function mundo(t, { arquivos = null, padrao = "main", destino = null } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), "qualquer-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const raiz = join(tmp, "brain"), reposDir = join(tmp, "repos"), origem = join(tmp, "origem.git"), dir = join(reposDir, "acme--app"), autorDir = join(tmp, "autor");
  for (const p of [raiz, reposDir, origem]) mkdirSync(p);
  git(raiz, "init", "-qb", "main"); autor(raiz);
  commit(raiz, { ".gitignore": "estado/\n", "config/identidade-git.json": JSON.stringify({ padrao: { nome: "dona", email: "dona@x.invalid" } }), "config/cliente.json": "{}" });
  git(origem, "init", "-q", "--bare", "-b", padrao);
  if (arquivos) { git(tmp, "init", "-qb", padrao, autorDir); autor(autorDir); commit(autorDir, arquivos); git(autorDir, "remote", "add", "origin", origem); git(autorDir, "push", "-q", "origin", padrao); }
  git(tmp, "clone", "-q", origem, dir);
  const gh = [], libera = {};
  const ciclo = criarCiclo({ raiz, reposDir, pausaTrava: 0, tentativasTrava: 1,
    executar: async (cmd, args, o) => (cmd === "gh" ? (gh.push(args), { status: 0, stdout: args[1] === "list" ? "" : "https://github.com/acme/app/pull/1\n", stderr: "" }) : executar(cmd, args, { ...o, ambiente: { ...o?.ambiente, ...libera } })),
    verificarDestino: destino ?? (async () => ({ ok: true, slug: "acme/app" })) });
  const preparar = () => ciclo.preparar({ conversa: CONVERSA, repo: { nome: "acme--app", slug: "acme/app" }, titulo: "comeca", card: 1 });
  return { tmp, raiz, origem, dir, autorDir, ciclo, preparar, gh, libera };
}

test("repo vazio: o servidor cria o primeiro commit na branch padrão e o card chega à PR numa branch", async (t) => {
  const m = mundo(t, { padrao: "trunk" });
  const p = await m.preparar();
  assert.equal(git(m.origem, "log", "--format=%s|%an", "trunk"), "Initial commit|dona");
  assert.equal(git(m.origem, "show", "trunk:README.md"), "# app");
  gravar(p.cwd, { "index.js": "1\n" });
  const r = await m.ciclo.entregarCard({ conversa: CONVERSA, titulo: "Add index", corpo: "x" });
  assert.equal(r.pr, "https://github.com/acme/app/pull/1");
  const criar = m.gh.find((a) => a[1] === "create");
  assert.equal(criar[criar.indexOf("--base") + 1], "trunk");
  assert.equal(git(m.origem, "rev-list", "--count", `trunk..${p.branch}`), "1");
  assert.equal(git(m.origem, "rev-list", "--count", "trunk"), "1", "o trabalho não foi para a padrão");
});
test("repo vazio sem permissão de escrita: nada é enviado e o erro diz por quê", async (t) => {
  const m = mundo(t, { destino: async () => ({ ok: false, erro: "Sem permissão." }) });
  await assert.rejects(m.preparar(), /está vazio e não posso criar o primeiro commit nele\. Sem permissão\./);
  assert.equal(git(m.origem, "for-each-ref"), "");
});
test("repo vazio que ganhou commit antes do nosso: vale o de lá, sem forçar", async (t) => {
  let m;
  const chegarAntes = async () => { const o = join(m.tmp, "outro"); git(m.tmp, "clone", "-q", m.origem, o); autor(o); commit(o, { "dela.txt": "x" }, "primeiro dela"); git(o, "push", "-q", "origin", "HEAD:main"); return { ok: true, slug: "acme/app" }; };
  m = mundo(t, { destino: chegarAntes });
  const p = await m.preparar();
  assert.equal(git(m.origem, "log", "--format=%s", "main"), "primeiro dela"); assert.ok(existsSync(join(p.cwd, "dela.txt")));
});

test("branch padrão que não é main, também quando ela mudou depois do clone", async (t) => {
  const m = mundo(t, { arquivos: { a: "1" }, padrao: "master" });
  git(m.dir, "remote", "set-head", "origin", "--delete");
  git(m.autorDir, "checkout", "-qb", "develop"); commit(m.autorDir, { b: "1" }); git(m.autorDir, "push", "-q", "origin", "develop"); git(m.origem, "symbolic-ref", "HEAD", "refs/heads/develop");
  const p = await m.preparar();
  assert.equal(p.estado.base, "origin/develop"); assert.ok(existsSync(join(p.cwd, "b")));
});

test("pasta de instalação e de build nunca entra no commit do card, mesmo sem .gitignore; vendor guardado no repo segue", async (t) => {
  const m = mundo(t, { arquivos: { "go/go.mod": "", "go/vendor/x/x.go": "1", "README.md": "" } });
  const p = await m.preparar();
  gravar(p.cwd, { "Cargo.toml": "", "target/lixo": "", ".venv/lib/x": "", "web/node_modules/x/i.js": "", "php/composer.json": "{}", "php/vendor/a.php": "", "go/vendor/x/y.go": "2", "src/target/meu.txt": "", "T/T.csproj": "", "T/obj/x": "" });
  await m.ciclo.commitarCard({ conversa: CONVERSA, resumo: "Add" });
  assert.deepEqual(git(p.cwd, "show", "--name-only", "--format=", "HEAD").split("\n").sort(), ["Cargo.toml", "T/T.csproj", "go/vendor/x/y.go", "php/composer.json", "src/target/meu.txt"]);
  assert.equal(git(p.cwd, "status", "--porcelain"), "");
});
test("pastasParaIgnorar: nome estranho no caminho não vira regra", () => {
  const r = pastasParaIgnorar(["a[b]*/Cargo.toml", "!x/pom.xml", "ok/Cargo.toml", "node_modules/a.js"]);
  assert.ok(r.includes("/ok/target") && !r.includes("node_modules") && !r.some((l) => /[[\]!*]/.test(l) && l !== "*.egg-info"));
});

test("submódulo: vem com a worktree; o que não baixa vira aviso e o card segue", async (t) => {
  const m = mundo(t, { arquivos: { a: "1" } });
  const lib = join(m.tmp, "lib"); mkdirSync(lib); git(lib, "init", "-qb", "main"); autor(lib); commit(lib, { "lib.txt": "oi" });
  git(m.autorDir, "-c", "protocol.file.allow=always", "submodule", "add", "-q", lib, "libs/lib"); git(m.autorDir, "commit", "-qm", "sub"); git(m.autorDir, "push", "-q", "origin", "main");
  // Arquivo local como submódulo é recusado pelo git: faz o papel do submódulo sem acesso.
  const p = await m.preparar();
  assert.equal(p.estado.faltas.length, 1); assert.match(p.estado.faltas[0].texto, /submódulos/); assert.equal(m.ciclo.estadoDe(CONVERSA).faltas.length, 1);
  m.libera.GIT_ALLOW_PROTOCOL = "file";
  const q = await m.preparar();
  assert.equal(q.estado.faltas, undefined, "a volta seguinte tenta de novo"); assert.equal(readFileSync(join(q.cwd, "libs/lib/lib.txt"), "utf8"), "oi");
  assert.equal(git(q.cwd, "status", "--porcelain"), "");
});

const lfs = spawnSync("git", ["lfs", "version"]).status === 0;
test("Git LFS: o arquivo grande vem inteiro, o novo sobe antes da PR e o commit guarda o ponteiro", { skip: !lfs && "sem git-lfs" }, async (t) => {
  const m = mundo(t, { arquivos: { a: "1" } });
  git(m.autorDir, "lfs", "install", "--local"); git(m.autorDir, "config", "lfs.locksverify", "false");
  commit(m.autorDir, { ".gitattributes": "*.bin filter=lfs diff=lfs merge=lfs -text\n", "g.bin": "conteudo grande" }, "lfs"); git(m.autorDir, "push", "-q", "origin", "main");
  const p = await m.preparar();
  assert.equal(p.estado.faltas, undefined, JSON.stringify(p.estado.faltas));
  assert.equal(readFileSync(join(p.cwd, "g.bin"), "utf8"), "conteudo grande"); assert.equal(git(p.cwd, "status", "--porcelain"), "");
  gravar(p.cwd, { "novo.bin": "outro grande" });
  assert.ok((await m.ciclo.entregarCard({ conversa: CONVERSA, titulo: "Add bin", corpo: "x" })).pr);
  assert.match(git(m.origem, "show", `${p.branch}:novo.bin`), /^version https:\/\/git-lfs/);
  const oid = /sha256:(\w+)/.exec(git(m.origem, "show", `${p.branch}:novo.bin`))[1];
  assert.ok(existsSync(join(m.origem, "lfs", "objects", oid.slice(0, 2), oid.slice(2, 4), oid)));
});

test("criarRepoPrivado: só --private, na conta do gh; existente não é tocado; na dúvida não cria", async () => {
  const falso = (respostas) => { const chamadas = []; const gh = async (a) => { chamadas.push(a); return { status: 0, stdout: "", stderr: "", ...respostas.shift() }; }; return { gh, chamadas }; };
  const naoHa = { status: 1, stderr: "GraphQL: Could not resolve to a Repository with the name 'acme/x'." };
  const visto = (isPrivate) => ({ stdout: JSON.stringify({ nameWithOwner: "acme/x", isPrivate }) });
  const a = falso([naoHa, {}, visto(true)]);
  assert.deepEqual(await criarRepoPrivado(a.gh, { conta: "acme", nome: "x" }), { ok: true, slug: "acme/x" });
  assert.deepEqual(a.chamadas[1], ["repo", "create", "acme/x", "--private"]);
  const b = falso([visto(false)]);
  assert.deepEqual(await criarRepoPrivado(b.gh, { conta: "acme", nome: "x" }), { existe: "acme/x" }); assert.equal(b.chamadas.length, 1);
  const c = falso([{ status: 1, stderr: "error connecting to api.github.com" }]);
  assert.match((await criarRepoPrivado(c.gh, { conta: "acme", nome: "x" })).erro, /Não consegui ver se/); assert.equal(c.chamadas.length, 1);
  assert.match((await criarRepoPrivado(falso([naoHa, {}, visto(false)]).gh, { conta: "acme", nome: "x" })).erro, /não está privado/);
  for (const nome of ["../x", "a/b", "--public", "x y", "x.git", ""]) { const f = falso([]); assert.ok((await criarRepoPrivado(f.gh, { conta: "acme", nome })).erro, nome); assert.equal(f.chamadas.length, 0); }
});
test("ciclo.criarRepo: se o gh trocou de conta depois do sim, nada nasce", async (t) => {
  const m = mundo(t), chamadas = [];
  const cl = criarCiclo({ raiz: m.raiz, reposDir: join(m.tmp, "repos"), executar: async (cmd, a) => { chamadas.push(a); return { status: 0, stdout: "outra\n", stderr: "" }; } });
  assert.match((await cl.criarRepo({ nome: "x", conta: "acme" })).erro, /conta outra, não acme/);
  assert.ok(!chamadas.some((a) => a.includes("create")));
});

test("dois cards clonando o mesmo repo: um clone só; clone que falha não deixa pasta pela metade", async (t) => {
  const reposDir = mkdtempSync(join(tmpdir(), "clones-")); t.after(() => rmSync(reposDir, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  let clones = 0, status = 0;
  const exe = async (cmd, a, o) => { if (cmd !== "gh") return { status: 0, stdout: "https://github.com/acme/a.git\n", stderr: "" }; clones++; assert.ok(o.tempo >= 600_000); mkdirSync(join(a[3], ".git"), { recursive: true }); await new Promise((r) => setTimeout(r, 30)); return { status, stdout: "", stderr: "" }; };
  const um = (nome) => garantirClone({ nome, repo: `acme/${nome}`, reposDir, executar: exe, card: true, donos: [], soLeitura: [] });
  await Promise.all([um("a"), um("a")]); assert.equal(clones, 1);
  status = 1; await assert.rejects(um("b"), /não consegui clonar/); assert.ok(!existsSync(join(reposDir, "b")));
});
