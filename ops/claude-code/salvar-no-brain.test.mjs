// O trabalho da conversa chega ao brain mesmo com erro antigo na main; o que ela mesma quebrou barra, e a pessoa ouve uma frase que
// entende, uma vez. Git, lint e ciclo de verdade; só os testes do workspace (skills:teste e npm test) são falsos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { criarCiclo, portaoPadrao } from "./ciclo.mjs";
import { executar } from "./proc.mjs";
import { recorteDe } from "./recorte.mjs";
import { definirAcesso } from "../empresa/projetos-do-agente.mjs";
import { criarProjeto } from "../empresa/projetos.mjs";
import { lint } from "../skills/lint.mjs";
import { traduzirMotivo } from "../../site/servidor/idioma.mjs";

const CONVERSA = "7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f";
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }).trim();
const grava = (base, rel, texto) => { const f = join(base, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, texto); return f; };
const commita = (raiz, msg = "x") => { git(raiz, "add", "-A"); git(raiz, "commit", "-q", "-m", msg); };
const JARGAO = /lint|merge|brain|branch|commit|main|juntei|index/i;
const LER = ["RULES", "MEMORY"];

// Um workspace sem erro de lint, dois projetos (obra e loja) e um agente inventado que só vê a obra (`restrito: false`: vê tudo).
function brain(t, { restrito = true, velho = true } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), "salvar-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const raiz = join(tmp, "brain");
  mkdirSync(raiz);
  git(raiz, "init", "-q", "-b", "main"); git(raiz, "config", "user.email", "g@x.invalid"); git(raiz, "config", "user.name", "g"); git(raiz, "config", "commit.gpgsign", "false"); git(raiz, "config", "core.autocrlf", "false");
  grava(raiz, ".gitignore", "node_modules/\nestado/\n.claude/worktrees/\n");
  grava(raiz, "CLAUDE.md", "Leia @AGENTS.md antes de qualquer coisa.\n");
  grava(raiz, "AGENTS.md", `# AGENTS.md\n\n${LER.map((n, i) => `${i + 1}. \`${n}.md\``).join("\n")}\n`);
  grava(raiz, "RULES.md", "# Regras\n"); grava(raiz, "MEMORY.md", "# Fatos\n");
  for (const n of ["Spaces", "Resources", "Archives"]) grava(raiz, `${n}/_indice.md`, `# ${n}\n`);
  grava(raiz, "Projects/_indice.md", "# Projects\n\n## Ativos\n\n## Encerrados\n");
  grava(raiz, "config/pessoas.json", JSON.stringify({ ana: { dono: true } }));
  grava(raiz, "config/agentes.json", JSON.stringify({ agentes: { zelador: { nome: "Zelador", personagem: "ideias", faz: "", instrucoes: "", contas: [] } } }));
  grava(raiz, "config/identidade-git.json", JSON.stringify({ padrao: { nome: "ana", email: "ana@exemplo.invalid" }, repos: {} }));
  for (const nome of ["Obra", "Loja"]) criarProjeto(raiz, { nome, descricao: "", icone: "", cor: "#112233", colaboradores: [], instrucoes: "" });
  assert.equal(lint(raiz).contagem.erros, 0, "o workspace do teste nasce sem erro");
  // O caso de 23 dez: a pasta de um card, gravada pela esteira sem índice nenhum.
  if (velho) grava(raiz, "Projects/loja/esteira/27-botao/spec.md", "S\n");
  commita(raiz, "base");
  if (restrito) { definirAcesso(raiz, "zelador", ["obra"]); commita(raiz, "regra"); }
  const lints = [], etapas = [];
  let falhar = () => null;
  const falso = (bin, args, o) => {
    const f = falhar(args); if (f) return Promise.resolve(f);
    if (/lint\.mjs$/.test(args[0] ?? "")) lints.push(basename(o.cwd).split("-")[0]);
    else if (args.includes("--estatico") || args.includes("--test")) { etapas.push(args.includes("--test") ? "npm test" : "skills:teste"); return Promise.resolve({ status: 0, stdout: "", stderr: "" }); }
    return executar(bin, args, o);
  };
  const c = criarCiclo({ raiz, reposDir: join(tmp, "repos"), executar: falso, pausaTrava: 0, tentativasTrava: 1, portao: (o) => portaoPadrao({ ...o, escopo: { teto: "0" } }) });
  const preparar = () => c.preparar({ conversa: CONVERSA, titulo: "mexer na obra", restrito: restrito ? recorteDe(raiz, { pessoa: "ana", agente: "zelador" }) : null });
  const log = t.mock.method(console, "error", () => {});
  return { tmp, raiz, c, preparar, lints, etapas, fechar: () => c.fechar({ conversa: CONVERSA, resumo: "Update notes" }), falharCom: (fn) => { falhar = fn; }, logado: () => log.mock.calls.map((x) => x.arguments.join(" ")).join("\n") };
}
const ler = (raiz, rel) => readFileSync(join(raiz, rel), "utf8").replaceAll("\r\n", "\n");
const naMain = (raiz) => git(raiz, "ls-tree", "-r", "--name-only", "main").split("\n");
const entendida = (frase) => { assert.doesNotMatch(frase, JARGAO); const en = traduzirMotivo("en", frase); assert.match(en, /^What I wrote is kept, but it isn't in your files yet/); assert.doesNotMatch(en, JARGAO); assert.doesNotMatch(en, /[ãçéáõ]|arquivo|pasta|conversa/i); return en; };

for (const restrito of [true, false]) test(`o caso de 23 dez, agente ${restrito ? "de um projeto só" : "que vê tudo"}: erro antigo na main não barra, e a linha que falta no índice o servidor escreve`, async (t) => {
  const { raiz, preparar, fechar, lints, etapas, logado } = brain(t, { restrito }), p = await preparar();
  const antes = ler(raiz, "Projects/obra/_indice.md"), velhos = lint(raiz).contagem.erros;
  assert.ok(velhos >= 2, "a main já tem erro");
  grava(p.cwd, "Projects/obra/posts.md", "# Posts\n");
  const f = await fechar();
  assert.equal(f.juntou, true, JSON.stringify(f)); assert.equal(f.erro, undefined);
  assert.ok(naMain(raiz).includes("Projects/obra/posts.md"));
  assert.equal(ler(raiz, "Projects/obra/_indice.md"), `${antes}- \`posts.md\`\n`, "só entra a linha que falta");
  assert.equal(lint(raiz).contagem.erros, velhos, "os antigos ficam como estavam, e não nasce outro");
  assert.equal(naMain(raiz).includes("Projects/loja/esteira/_indice.md"), false, "a loja não é tocada");
  assert.match(logado(), /já tinha \d+ erro\(s\)[\s\S]*Projects\/loja/);
  assert.equal(lints.length, 3, "a conversa, a main de antes e o resultado consertado");
  assert.deepEqual(etapas, restrito ? [] : ["skills:teste", "npm test"], "o resto do portão roda igual");
  assert.ok(existsSync(join(p.cwd, "Projects/obra/_indice.md")) && ler(p.cwd, "Projects/obra/_indice.md").includes("posts.md"), "a worktree da conversa fica com a linha");
  assert.deepEqual(readdirSync(join(raiz, ".claude/worktrees")), ["7d4c1f0e"], "as cópias do servidor saem");
});

test("sem erro nenhum o lint roda uma vez, sem olhar a main", async (t) => {
  const { raiz, preparar, fechar, lints } = brain(t, { velho: false }), p = await preparar();
  grava(p.cwd, "Projects/obra/MEMORY.md", "# Obra\n- telhado\n");
  assert.equal((await fechar()).juntou, true); assert.deepEqual(lints, ["portao"]);
  assert.match(ler(raiz, "Projects/obra/MEMORY.md"), /telhado/);
});

test("pasta nova dentro de pasta nova: cada uma ganha o índice com o que tem, e a de cima ganha a linha", async (t) => {
  const { raiz, preparar, fechar } = brain(t), p = await preparar();
  grava(p.cwd, "Projects/obra/fotos/quarto/lista.md", "1\n"); grava(p.cwd, "Projects/obra/fotos/2026-12-24-nota.md", "nota\n"); grava(p.cwd, "Resources/guia.md", "g\n");
  assert.equal((await fechar()).juntou, true);
  assert.equal(ler(raiz, "Projects/obra/fotos/_indice.md"), "# fotos\n\n- `quarto/`\n"); assert.equal(ler(raiz, "Projects/obra/fotos/quarto/_indice.md"), "# quarto\n\n- `lista.md`\n");
  assert.match(ler(raiz, "Projects/obra/_indice.md"), /\n- `fotos\/`\n$/); assert.equal(ler(raiz, "Resources/_indice.md"), "# Resources\n- `guia.md`\n");
});

test("projeto novo feito à mão por quem vê tudo entra em Ativos com link, que é por onde o índice esconde o projeto de quem não o vê", async (t) => {
  const { raiz, preparar, fechar } = brain(t, { restrito: false }), p = await preparar();
  grava(p.cwd, "Projects/horta/INSTRUCOES.md", "# Horta\n");
  assert.equal((await fechar()).juntou, true);
  assert.match(ler(raiz, "Projects/_indice.md"), /- \[Loja\]\(loja\/INSTRUCOES\.md\):\n- \[horta\]\(horta\/INSTRUCOES\.md\)\n\n## Encerrados/);
});

test("erro que a conversa trouxe barra: a frase é de gente, sai uma vez, e o agente recebe o que consertar", async (t) => {
  const { raiz, preparar, fechar, logado } = brain(t); let p = await preparar();
  grava(p.cwd, "Projects/obra/plano.md", "Ver `Projects/obra/nao-ha.md`.\n");
  const f = await fechar();
  assert.equal(f.juntou, false);
  assert.equal(entendida(f.erro), "What I wrote is kept, but it isn't in your files yet: one of the texts points to a file that doesn't exist. I'll try again on the next message in this chat.");
  assert.match(f.tecnico, new RegExp(`lint: Projects/obra/plano\\.md:1.*branch ${p.branch}\\.$`)); assert.match(f.detalhe, /nao-ha\.md` não existe/);
  assert.doesNotMatch(`${f.tecnico}${f.detalhe}`, /loja/, "o erro antigo não entra no relato");
  assert.equal(naMain(raiz).includes("Projects/obra/plano.md"), false); assert.ok(!git(raiz, "show", `${p.branch}:Projects/obra/_indice.md`).includes("plano.md"), "com outro erro no meio, o índice fica para depois");
  // Turnos seguintes: tenta de novo calado, e o agente sabe o que falta.
  p = await preparar(); assert.match(p.aviso, /ainda não entrou no brain[\s\S]*Projects\/obra\/plano\.md:1: `Projects\/obra\/nao-ha\.md` não existe/);
  const g = await fechar(); assert.deepEqual([g.juntou, g.erro, g.tecnico], [false, undefined, undefined]); assert.ok(g.detalhe);
  // Outra coisa quebrou: fala de novo. Consertou uma das duas: não.
  grava(p.cwd, "Projects/obra/custos.md", "Ver `Projects/obra/sumiu.md`.\n"); assert.ok((await fechar()).erro);
  grava(p.cwd, "Projects/obra/custos.md", "Tudo certo.\n"); assert.equal((await fechar()).erro, undefined);
  // Consertado: entra tudo, com as linhas do índice, e a conversa esquece o aviso.
  grava(p.cwd, "Projects/obra/plano.md", "Plano.\n");
  assert.equal((await fechar()).juntou, true);
  assert.deepEqual(["Projects/obra/plano.md", "Projects/obra/custos.md"].filter((x) => !naMain(raiz).includes(x)), []);
  assert.match(ler(raiz, "Projects/obra/_indice.md"), /- `custos\.md`\n- `plano\.md`\n$/);
  assert.equal((await preparar()).aviso, null);
  assert.equal(logado().includes("nao-ha.md"), false, "o log do que não entrou é de quem chama");
});

test("parado por outra causa: quando ela some, a mensagem seguinte leva tudo, mesmo sem mudar nada", async (t) => {
  const { raiz, preparar, fechar, falharCom } = brain(t), p = await preparar();
  grava(p.cwd, "Projects/obra/posts.md", "# Posts\n");
  falharCom((args) => (/lint\.mjs$/.test(args[0] ?? "") ? { status: null, stdout: "", stderr: "", timeout: true } : null));
  const f = await fechar(); assert.equal(f.juntou, false); entendida(f.erro);
  await preparar(); assert.equal((await fechar()).erro, undefined, "a mesma causa não se repete");
  falharCom(() => null);
  // A main foi limpa à mão enquanto isso, e o agente pôs a linha dele no índice (o que houve em produção).
  for (const d of ["Projects/loja/esteira", "Projects/loja/esteira/27-botao"]) grava(raiz, `${d}/_indice.md`, `# x\n\n- \`${d.endsWith("botao") ? "spec.md" : "27-botao/"}\`\n`);
  writeFileSync(join(raiz, "Projects/loja/_indice.md"), `${ler(raiz, "Projects/loja/_indice.md")}- \`esteira/\`\n`); commita(raiz, "index");
  assert.equal(lint(raiz).contagem.erros, 0);
  await preparar(); const g = await fechar();
  assert.equal(g.juntou, true, JSON.stringify(g)); assert.ok(naMain(raiz).includes("Projects/obra/posts.md")); assert.equal(lint(raiz).contagem.erros, 0);
});

test("lint que quebra igual na main não prende ninguém", async (t) => {
  const { raiz, preparar, fechar, falharCom } = brain(t), p = await preparar();
  falharCom((args) => (/lint\.mjs$/.test(args[0] ?? "") ? { status: 1, stdout: "", stderr: "TypeError: x" } : null));
  grava(p.cwd, "Projects/obra/MEMORY.md", "# Obra\n- telhado\n");
  assert.equal((await fechar()).juntou, true); assert.match(ler(raiz, "Projects/obra/MEMORY.md"), /telhado/);
});

test("índice que as pessoas escreveram não se perde: apagado pela conversa, ele não renasce sem as linhas", async (t) => {
  const { raiz, preparar, fechar } = brain(t), p = await preparar(), antes = ler(raiz, "Projects/obra/_indice.md");
  rmSync(join(p.cwd, "Projects/obra/_indice.md")); grava(p.cwd, "Projects/obra/novo.md", "x\n");
  const f = await fechar();
  assert.equal(f.juntou, false); entendida(f.erro); assert.equal(ler(raiz, "Projects/obra/_indice.md"), antes);
});

test("agente de um projeto só apaga um arquivo que o projeto dos outros cita: barra, e o nome do outro não chega a ele", async (t) => {
  const { raiz, preparar, fechar } = brain(t);
  grava(raiz, "Projects/obra/medidas.md", "m\n"); writeFileSync(join(raiz, "Projects/obra/_indice.md"), `${ler(raiz, "Projects/obra/_indice.md")}- \`medidas.md\`\n`);
  grava(raiz, "Projects/loja/MEMORY.md", "# Loja\nVer `Projects/obra/medidas.md`.\n"); commita(raiz);
  const p = await preparar();
  rmSync(join(p.cwd, "Projects/obra/medidas.md")); writeFileSync(join(p.cwd, "Projects/obra/_indice.md"), ler(p.cwd, "Projects/obra/_indice.md").replace("- `medidas.md`\n", ""));
  const f = await fechar();
  assert.equal(f.juntou, false); entendida(f.erro); assert.doesNotMatch(f.tecnico, /loja/i); assert.match(f.detalhe, /Projects\/loja/, "o log diz tudo");
  const q = await preparar(); assert.doesNotMatch(q.aviso, /loja/i); assert.match(q.aviso, /fora do seu alcance/);
});

test("o conserto do servidor não segue link que o agente deixou no lugar do índice", async (t) => {
  const { tmp, raiz, preparar, fechar } = brain(t), p = await preparar(), fora = grava(tmp, "fora.md", "de fora\n");
  rmSync(join(p.cwd, "Projects/obra/_indice.md"));
  try { symlinkSync(fora, join(p.cwd, "Projects/obra/_indice.md"), "file"); } catch { return t.skip("sem permissão para criar link"); }
  grava(p.cwd, "Projects/obra/posts.md", "x\n");
  await fechar();
  assert.equal(readFileSync(fora, "utf8"), "de fora\n"); assert.match(ler(raiz, "Projects/obra/_indice.md"), /# Obra/);
});

test("conflito, git ocupado e checkout sem branch: a frase não tem termo técnico", async (t) => {
  const { raiz, preparar, fechar } = brain(t); await preparar(); const p = await preparar();
  const trava = grava(raiz, ".git/brain-sync.lock", "1");
  grava(p.cwd, "Projects/obra/MEMORY.md", "# da conversa\n");
  const ocupado = await fechar(); assert.equal(ocupado.juntou, false); assert.match(entendida(ocupado.erro), /your files were being saved at that moment/);
  assert.equal((await fechar()).erro, undefined); rmSync(trava);
  grava(raiz, "Projects/obra/MEMORY.md", "# da main\n"); commita(raiz);
  const conflito = await fechar(); assert.match(entendida(conflito.erro), /the same file was changed somewhere else/); assert.match(conflito.tecnico, /merge: Projects\/obra\/MEMORY\.md/);
  assert.equal(ler(raiz, "Projects/obra/MEMORY.md"), "# da main\n"); assert.equal(git(raiz, "status", "--porcelain"), "");
  git(raiz, "checkout", "-q", "--detach"); git(raiz, "reset", "-q", "--hard", "HEAD~1");
  assert.match(entendida((await fechar()).erro), /your files folder needs a fix first/);
});
