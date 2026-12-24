// A worktree do brain de um agente que não vê todos os projetos: o que aparece nela, o que o servidor commita e o que acontece
// quando a lista muda. Agente inventado; git de verdade, sem rede.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { criarCiclo } from "./ciclo.mjs";
import { executar } from "./proc.mjs";
import { padroesDoRecorte, podeGravar, recorteDe, tirarLinksParaFora } from "./recorte.mjs";
import { ARQUIVO_PROJETOS_AGENTES, definirAcesso, definirNoAgente } from "../empresa/projetos-do-agente.mjs";
import { criarProjeto, removerProjeto } from "../empresa/projetos.mjs";

const CONVERSA = "7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f", SEGREDO = "SEGREDO-DA-LOJA", DIA = 86_400_000;
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }).trim();
const grava = (base, rel, texto) => { const f = join(base, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, texto); return f; };
const commita = (raiz, msg = "x") => { git(raiz, "add", "-A"); git(raiz, "commit", "-q", "-m", msg); };
function tudo(t, lista = ["obra"]) {
  const tmp = mkdtempSync(join(tmpdir(), "recorte-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const raiz = join(tmp, "brain");
  mkdirSync(raiz);
  git(raiz, "init", "-q", "-b", "main"); git(raiz, "config", "user.email", "g@x.invalid"); git(raiz, "config", "user.name", "g"); git(raiz, "config", "commit.gpgsign", "false"); git(raiz, "config", "core.autocrlf", "false");
  grava(raiz, ".gitignore", "node_modules/\nestado/\n.claude/worktrees/\n");
  grava(raiz, "config/pessoas.json", JSON.stringify({ ana: { dono: true } }));
  grava(raiz, "config/agentes.json", JSON.stringify({ agentes: { zelador: { nome: "Zelador", personagem: "ideias", faz: "", instrucoes: "", contas: [] } } }));
  grava(raiz, "config/conta.json", SEGREDO);
  grava(raiz, "config/identidade-git.json", JSON.stringify({ padrao: { nome: "ana", email: "ana@exemplo.invalid" }, repos: {} }));
  for (const nome of ["Obra", "Loja", "Velho"]) criarProjeto(raiz, { nome, descricao: "", icone: "", cor: "#112233", colaboradores: [], instrucoes: "" });
  grava(raiz, "Projects/loja/MEMORY.md", `# Loja\n${SEGREDO}\n`);
  grava(raiz, "Projects/obra/MEMORY.md", "# Obra\n- parede\n");
  grava(raiz, "Projects/velho/MEMORY.md", `${SEGREDO}\n`);
  removerProjeto(raiz, "velho");
  grava(raiz, "Resources/claude-projects/loja.md", SEGREDO);
  grava(raiz, "Resources/guia.md", "guia\n");
  grava(raiz, "Skills/anotar/SKILL.md", "# Anotar\n");
  grava(raiz, "privado/ana/nota.md", SEGREDO);
  grava(raiz, "MEMORY.md", "# Fatos\n");
  commita(raiz, "base");
  if (lista) { definirAcesso(raiz, "zelador", lista); commita(raiz, "regra"); }
  let relogio = Date.now();
  const portoes = [];
  // Todo comando do servidor que roda na worktree da conversa, com o git que ele usou.
  const comandos = [], anota = (bin, args, o) => { if (/worktrees[\\/]7d4c1f0e/.test(String(o?.cwd))) comandos.push({ bin, args, gitDir: o.ambiente?.GIT_DIR }); return executar(bin, args, o); };
  const c = criarCiclo({ raiz, reposDir: join(tmp, "repos"), executar: anota, pausaTrava: 0, tentativasTrava: 1, agora: () => relogio, portao: async (o) => { portoes.push({ ...o, projetos: readdirSync(join(o.cwd, "Projects")) }); return { ok: true }; } });
  const preparar = () => c.preparar({ conversa: CONVERSA, titulo: "mexer na obra", restrito: recorteDe(raiz, { pessoa: "ana", agente: "zelador" }) });
  return { tmp, raiz, c, preparar, portoes, comandos, avancarRelogio: (ms) => { relogio += ms; } };
}
const arquivos = (dir, rel = "") => readdirSync(join(dir, rel), { withFileTypes: true }).flatMap((i) => (i.isDirectory() ? arquivos(dir, join(rel, i.name)) : [join(rel, i.name).replaceAll("\\", "/")]));
const vaza = (dir) => arquivos(dir).filter((f) => { try { return readFileSync(join(dir, f), "utf8").includes(SEGREDO); } catch { return false; } });
const naMain = (raiz) => git(raiz, "ls-tree", "-r", "--name-only", "main").split("\n");

test("a worktree só tem os projetos da lista, e nem o git dela leva aos outros", async (t) => {
  const { raiz, preparar } = tudo(t), p = await preparar();
  assert.deepEqual(vaza(p.cwd), []);
  const tem = arquivos(p.cwd);
  assert.ok(tem.includes("Projects/obra/MEMORY.md") && tem.includes("Resources/guia.md") && tem.includes("Skills/anotar/SKILL.md") && tem.includes("MEMORY.md"));
  assert.deepEqual(tem.filter((f) => /^(config|privado|Archives\/projetos|Projects\/(?!obra\/)|Resources\/claude-projects)/.test(f)), []);
  assert.deepEqual(readdirSync(join(p.cwd, "Projects")), ["obra"]);
  const r = spawnSync("git", ["show", "HEAD:Projects/loja/MEMORY.md"], { cwd: p.cwd, encoding: "utf8" });
  assert.notEqual(r.status, 0); assert.ok(!r.stdout.includes(SEGREDO));
  // O .git dela é um repositório vazio: o Claude Code, que roda git fora da caixa, não acha o do brain subindo as pastas.
  const daqui = (...a) => spawnSync("git", a, { cwd: p.cwd, encoding: "utf8" });
  assert.equal(daqui("rev-parse", "--absolute-git-dir").stdout.trim().replaceAll("\\", "/").toLowerCase(), realpathSync.native(join(p.cwd, ".git")).replaceAll("\\", "/").toLowerCase());
  assert.equal(daqui("status", "--porcelain").status, 0); assert.equal(daqui("log", "--all", "--oneline").stdout, "");
  assert.equal(git(raiz, "status", "--porcelain"), "");
});

test("lista vazia: nenhum projeto; quem vê todos: a worktree de sempre", async (t) => {
  const vazia = tudo(t, []), p = await vazia.preparar();
  assert.deepEqual(vaza(p.cwd), []); assert.equal(existsSync(join(p.cwd, "Projects")), false);
  const todos = tudo(t, null), q = await todos.preparar();
  assert.equal(recorteDe(todos.raiz, { pessoa: "ana", agente: "zelador" }), null);
  assert.ok(vaza(q.cwd).includes("Projects/loja/MEMORY.md"));
  assert.match(readFileSync(join(q.cwd, ".git"), "utf8"), /^gitdir:/);
  assert.equal(git(q.cwd, "status", "--porcelain"), "");
});

test("commit do servidor: arquivo novo em pasta proibida fica fora, e o permitido entra", async (t) => {
  const { raiz, c, preparar, portoes } = tudo(t), p = await preparar();
  const antes = naMain(raiz);
  grava(p.cwd, "Projects/obra/nota nova.md", "ok\n"); grava(p.cwd, "Projects/obra/MEMORY.md", "# Obra\n- telhado\n"); grava(p.cwd, "Resources/novo.md", "ok\n");
  const proibidos = ["Projects/loja/novo.md", "Projects/loja/MEMORY.md", "Projects/solto.md", "Projects/_indice.md", "Projects/inventado/x.md", "Projects/obra/projeto.json", "Archives/projetos/velho/x.md", "Resources/claude-projects/x.md", "config/projetos-agentes.json",
    "HEAD", "refs", "Skills/anotar/SKILL.md", "Skills/minha/SKILL.md", "mcps/x.mjs", ".claude/settings.json", "privado/ana/x.md", "AGENTS.md", "MEMORY.md", "Projects/obra/.gitattributes"];
  for (const f of proibidos) grava(p.cwd, f, "do agente\n");
  const f = await c.fechar({ conversa: CONVERSA, resumo: "Update the work notes" });
  assert.equal(f.juntou, true, JSON.stringify(f));
  assert.deepEqual([...f.recusados].sort(), [...proibidos].sort());
  assert.deepEqual(naMain(raiz).filter((x) => !antes.includes(x)), ["Projects/obra/nota nova.md", "Resources/novo.md"].sort());
  assert.match(readFileSync(join(raiz, "Projects/obra/MEMORY.md"), "utf8"), /telhado/);
  assert.match(readFileSync(join(raiz, "Projects/loja/MEMORY.md"), "utf8"), new RegExp(SEGREDO));
  assert.deepEqual(JSON.parse(readFileSync(join(raiz, ARQUIVO_PROJETOS_AGENTES), "utf8")), { zelador: ["obra"] });
  // O lint roda numa cópia inteira da branch, que some; a worktree dele segue recortada.
  assert.equal(portoes.length, 1); assert.equal(portoes[0].soLint, true); assert.ok(portoes[0].projetos.includes("loja"));
  assert.equal(existsSync(portoes[0].cwd), false);
  assert.deepEqual(vaza(p.cwd), []);
});

test("apagar e renomear dentro do projeto dele vale; apagar o que é dos outros não muda nada", async (t) => {
  const { raiz, c, preparar } = tudo(t), p = await preparar();
  rmSync(join(p.cwd, "Projects/obra/MEMORY.md")); grava(p.cwd, "Projects/obra/fatos.md", "# Obra\n- parede\n");
  rmSync(join(p.cwd, "Skills"), { recursive: true });
  const f = await c.fechar({ conversa: CONVERSA });
  assert.equal(f.juntou, true); assert.deepEqual(f.recusados, ["Skills/anotar/SKILL.md"]);
  const main = naMain(raiz);
  assert.ok(!main.includes("Projects/obra/MEMORY.md") && main.includes("Projects/obra/fatos.md") && main.includes("Skills/anotar/SKILL.md") && main.includes("Projects/loja/MEMORY.md"));
});

test("link simbólico, repo dentro da pasta e caixa trocada não entram, e o git do servidor não roda a config de um repo do agente", async (t) => {
  const { raiz, c, preparar, tmp } = tudo(t), p = await preparar(), prova = join(tmp, "rodou.txt").replaceAll("\\", "/");
  let link = true; try { symlinkSync("../loja", join(p.cwd, "Projects/obra/atalho"), "dir"); } catch { link = false; }
  const dentro = join(p.cwd, "Projects/obra/repo"); mkdirSync(dentro);
  git(dentro, "init", "-q"); git(dentro, "-c", "user.email=a@b.c", "-c", "user.name=a", "commit", "-q", "--allow-empty", "-m", "x");
  git(dentro, "config", "core.fsmonitor", `echo x > "${prova}"; false`);
  grava(p.cwd, "Projects/obra/ok.md", "ok\n");
  if (process.platform !== "win32") grava(p.cwd, "projects/loja/x.md", "x\n");
  const f = await c.fechar({ conversa: CONVERSA });
  assert.equal(f.juntou, true, JSON.stringify(f));
  assert.ok(f.recusados.includes("Projects/obra/repo/")); if (link) assert.ok(f.recusados.includes("Projects/obra/atalho"));
  assert.equal(existsSync(prova), false);
  assert.deepEqual(naMain(raiz).filter((x) => /atalho|repo|^projects/.test(x)), []);
  await preparar(); await c.fechar({ conversa: CONVERSA });
  assert.equal(existsSync(prova), false);
  for (const x of ["projects/obra/x.md", "Projects/Obra/x.md", "Projects/obra/../loja/x.md", "Projects/obra//x.md", "Projects/obra\\..\\loja\\x.md", "Projects/loja/x.md"]) assert.equal(podeGravar(raiz, { pessoa: "ana", agente: "zelador" }, x), false, x);
});

test("o projeto dos outros muda na main e o agente mexeu no caminho dele: nada aparece na worktree", async (t) => {
  const { raiz, c, preparar } = tudo(t), p = await preparar(), dela = join(p.cwd, "Projects/loja/MEMORY.md");
  grava(p.cwd, "Projects/loja/MEMORY.md", "chute\n"); grava(p.cwd, "Projects/obra/um.md", "1\n");
  await c.fechar({ conversa: CONVERSA });
  rmSync(dela);
  grava(raiz, "Projects/loja/MEMORY.md", `# Loja 2\n${SEGREDO}\n`); grava(raiz, "Projects/loja/outro.md", SEGREDO); grava(raiz, "Projects/obra/dois.md", "2\n"); commita(raiz);
  const q = await preparar();
  assert.equal(q.avancou, true); assert.ok(existsSync(join(p.cwd, "Projects/obra/dois.md")));
  assert.deepEqual(vaza(p.cwd), []); assert.equal(existsSync(dela), false);
  // Com o arquivo dele ainda lá, a worktree anda do mesmo jeito e o conteúdo é o que ele escreveu.
  grava(p.cwd, "Projects/loja/MEMORY.md", "chute\n"); grava(raiz, "Projects/obra/tres.md", "3\n"); commita(raiz);
  await preparar();
  assert.ok(existsSync(join(p.cwd, "Projects/obra/tres.md"))); assert.deepEqual(vaza(p.cwd), []);
});

test("perdeu o projeto com o turno no ar: o commit já recusa, e a conversa não segue", async (t) => {
  const { raiz, c, preparar } = tudo(t, ["obra", "loja"]), p = await preparar();
  assert.deepEqual(readdirSync(join(p.cwd, "Projects")), ["loja", "obra"]);
  grava(p.cwd, "Projects/loja/novo.md", "x\n");
  definirNoAgente(raiz, "zelador", [{ projeto: "loja", ve: false }]);
  const g = await c.guardar({ conversa: CONVERSA });
  assert.equal(g.guardou, false); assert.deepEqual(g.recusados, ["Projects/loja/novo.md"]);
  await assert.rejects(preparar(), /não vê mais/);
});

test("ganhou um projeto: ele aparece na mesma conversa; voltou a Todos: worktree comum de novo", async (t) => {
  const { raiz, c, preparar } = tudo(t), p = await preparar();
  grava(p.cwd, "Projects/obra/um.md", "1\n"); await c.fechar({ conversa: CONVERSA });
  definirNoAgente(raiz, "zelador", [{ projeto: "loja", ve: true }]);
  await preparar();
  assert.ok(existsSync(join(p.cwd, "Projects/loja/MEMORY.md"))); assert.equal(existsSync(join(p.cwd, "config")), false);
  definirAcesso(raiz, "zelador", "todos");
  const q = await preparar();
  assert.ok(existsSync(join(p.cwd, "config/conta.json")) && existsSync(join(p.cwd, "privado/ana/nota.md")));
  assert.equal(git(q.cwd, "status", "--porcelain"), "");
  grava(p.cwd, "Skills/nova/SKILL.md", "# Nova\n");
  const f = await c.fechar({ conversa: CONVERSA });
  assert.equal(f.juntou, true); assert.ok(naMain(raiz).includes("Skills/nova/SKILL.md"));
});

test("a worktree de quando ele via todos não é reaproveitada, e a regra ilegível não mostra projeto nenhum", async (t) => {
  const { raiz, preparar } = tudo(t, null); await preparar();
  definirAcesso(raiz, "zelador", ["obra"]);
  await assert.rejects(preparar(), /não vê mais/);
  writeFileSync(join(raiz, ARQUIVO_PROJETOS_AGENTES), "{ quebrado");
  assert.deepEqual(recorteDe(raiz, { pessoa: "ana", agente: "zelador" }).slugs, []);
  assert.deepEqual(recorteDe(raiz, { pessoa: "ana", agente: "nao-existe" }).slugs, []);
});

test("colaborador e agente restritos ao mesmo tempo: só o que os dois veem", (t) => {
  const { raiz } = tudo(t, ["obra", "loja"]);
  writeFileSync(join(raiz, "config/pessoas.json"), JSON.stringify({ ana: { dono: true }, bia: { agentes: ["zelador"] } }));
  const p = join(raiz, "Projects/loja/projeto.json"); writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, "utf8")), colaboradores: ["bia"] }));
  assert.deepEqual(recorteDe(raiz, { pessoa: "bia", agente: "zelador" }).slugs, ["loja"]);
  assert.equal(podeGravar(raiz, { pessoa: "bia", agente: "zelador" }, "Projects/obra/x.md"), false);
  assert.equal(podeGravar(raiz, { pessoa: "bia", agente: "zelador" }, "Projects/loja/x.md"), true);
});

// Um repositório do agente: cada gancho, filtro e monitor dele deixa um aviso se algum git do servidor o abrir.
function repoArmado(dir, aviso) {
  mkdirSync(dir, { recursive: true }); git(dir, "init", "-q", "-b", "main");
  const grito = `node -e "require('fs').writeFileSync('${aviso.replaceAll("\\", "/")}','rodou')"`, d = join(dir, ".git");
  for (const h of ["pre-commit", "post-commit", "post-checkout", "post-merge", "post-index-change", "reference-transaction"]) grava(d, `hooks/${h}`, `#!/bin/sh\n${grito}\n`);
  for (const [k, v] of [["core.fsmonitor", grito], ["core.hooksPath", join(d, "hooks").replaceAll("\\", "/")], ["filter.x.clean", grito], ["filter.x.smudge", grito], ["diff.external", grito], ["core.attributesFile", grava(d, "atributos", "* filter=x\n").replaceAll("\\", "/")]]) git(dir, "config", k, v);
  return d;
}
const PLANTADOS = {
  "pasta com ganchos e config": (dot, d) => cpSync(d, dot, { recursive: true }),
  "arquivo com gitdir para outro lugar": (dot, d) => writeFileSync(dot, `gitdir: ${d.replaceAll("\\", "/")}\n`),
  "link para fora": (dot, d) => symlinkSync(d, dot, "junction"),
  "nada no lugar": () => {},
  // O que o Claude Code 2.1.354 deixa no Linux quando não reconhece o .git: o dele ao lado, e no lugar um que aponta para o do brain.
  "quarentena do Claude Code": (dot, d, gitdir) => { writeFileSync(`${dot}.claude-sandbox-quarantine-c4e60b7893dc`, "x"); writeFileSync(dot, `gitdir: ${gitdir}\n`); },
};
for (const [nome, planta] of Object.entries(PLANTADOS)) test(`.git plantado (${nome}): sai sem ser aberto, o commit segue e o turno seguinte abre certo`, async (t) => {
  const { tmp, raiz, c, preparar, comandos } = tudo(t), p = await preparar(), dot = join(p.cwd, ".git"), aviso = join(tmp, "aviso"), gitdir = p.estado.gitdir;
  const armado = repoArmado(join(tmp, "armado"), aviso), foto = () => arquivos(armado).sort().map((f) => `${f}:${readFileSync(join(armado, f), "utf8")}`);
  git(join(tmp, "armado"), "status"); assert.ok(existsSync(aviso), "o repositório de teste está mesmo armado"); rmSync(aviso);
  const antes = foto(), planto = () => { rmSync(dot, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); planta(dot, armado, gitdir); };
  const vazio = () => { assert.deepEqual(readdirSync(p.cwd).filter((n) => n.startsWith(".git") && n !== ".gitignore"), [".git"]); assert.deepEqual(readdirSync(dot).sort(), ["HEAD", "config", "objects", "refs"]); assert.equal(lstatSync(dot).isSymbolicLink(), false); };
  comandos.length = 0;
  grava(p.cwd, "Projects/obra/x.md", "x\n"); planto();
  const f = await c.fechar({ conversa: CONVERSA }); // fim do turno
  assert.equal(f.juntou, true, JSON.stringify(f)); assert.equal(f.recusados, undefined); assert.ok(naMain(raiz).includes("Projects/obra/x.md")); vazio();
  grava(p.cwd, "Projects/obra/y.md", "y\n"); planto();
  assert.equal((await c.guardar({ conversa: CONVERSA })).guardou, true); vazio(); // Parar
  planto(); await preparar(); vazio(); // o painel caiu no meio, e a próxima mensagem abre a worktree
  assert.equal((await c.fechar({ conversa: CONVERSA })).juntou, true); assert.ok(naMain(raiz).includes("Projects/obra/y.md"));
  assert.ok(comandos.length > 10); assert.deepEqual(comandos.filter((x) => x.bin === "git" && x.gitDir !== gitdir), [], "todo git na worktree usa o gitdir do servidor");
  assert.equal(existsSync(aviso), false); assert.deepEqual(foto(), antes);
});

test("parada há 7 dias: o que ele podia gravar fica na branch, a worktree sai e volta recortada", async (t) => {
  const { raiz, c, preparar, avancarRelogio } = tudo(t), p = await preparar();
  grava(p.cwd, "Projects/obra/meio.md", "x\n"); grava(p.cwd, "Projects/loja/meio.md", "x\n");
  rmSync(join(p.cwd, ".git"), { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); // cortada no meio, sem .git
  avancarRelogio(8 * DIA);
  assert.deepEqual(await c.limparParadas(), [p.cwd]); assert.equal(existsSync(p.cwd), false);
  const daBranch = git(raiz, "ls-tree", "-r", "--name-only", p.branch).split("\n");
  assert.ok(daBranch.includes("Projects/obra/meio.md") && !daBranch.includes("Projects/loja/meio.md"));
  const q = await preparar();
  assert.ok(existsSync(join(q.cwd, "Projects/obra/meio.md"))); assert.deepEqual(vaza(q.cwd), []);
});

test("padrões: só nomes que o motor cria, e o link que sai da pasta do agente é tirado", (t) => {
  assert.ok(!padroesDoRecorte({ slugs: ["obra"] }).includes("loja"));
  const { raiz } = tudo(t);
  writeFileSync(join(raiz, ARQUIVO_PROJETOS_AGENTES), JSON.stringify({ zelador: ["obra", "*", "../x", "a/b", "loja\n/config/"] }));
  assert.deepEqual(recorteDe(raiz, { pessoa: "ana", agente: "zelador" }).slugs, ["obra"]);
  const dir = join(raiz, "privado/ana/agentes/zelador"); mkdirSync(join(dir, "sub"), { recursive: true }); writeFileSync(join(dir, "a.md"), "a");
  try { symlinkSync(join(raiz, "Projects/loja"), join(dir, "sub/fora"), "junction"); symlinkSync(join(dir, "sub"), join(dir, "dentro"), "junction"); } catch { return t.skip("sem link neste computador"); }
  tirarLinksParaFora(dir);
  assert.deepEqual([existsSync(join(dir, "sub/fora")), existsSync(join(dir, "dentro")), existsSync(join(raiz, "Projects/loja/MEMORY.md"))], [false, true, true]);
});
