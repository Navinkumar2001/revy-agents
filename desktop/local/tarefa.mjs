// Os passos pesados do modo B, num processo à parte (o próprio app rodando como Node), para a janela não travar.
// Usa as mesmas funções do instalador por terminal (ops/operacao/instalar-*.mjs): nada de lógica de workspace duplicada.
//
//   <node> tarefa.mjs workspace   cria ou completa o workspace (modelo, git, dono, .env, primeiro commit, senha)
//   <node> tarefa.mjs baixar      OpenClaw na versão fixa do motor e Claude Code na versão fixa do app, na pasta de dados
//   <node> tarefa.mjs migrar      cria a base `brain` se falta e roda as migrações
//   <node> tarefa.mjs parar       mata serviços deste workspace (para o app subir de novo)
//
// O pedido chega em JSON pelo stdin (a senha nunca vai na linha de comando). Cada linha do stdout é um JSON:
// { passo, texto } para o progresso, { ok: true, ... } no fim, ou { erro } (sem segredo).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dizer = (objeto) => process.stdout.write(`${JSON.stringify(objeto)}\n`);
const progresso = (passo, texto) => dizer({ passo, texto });

async function lerPedido() {
  let texto = "";
  for await (const parte of process.stdin) texto += parte;
  return JSON.parse(texto || "{}");
}

const doMotor = (motor, rel) => import(pathToFileURL(join(motor, ...rel.split("/"))).href);

async function workspace({ motor, workspace: ws, nome, email, senha }) {
  const W = await doMotor(motor, "ops/operacao/instalar-workspace.mjs");
  const { definirSenha } = await doMotor(motor, "ops/pessoas/senha.mjs");
  const { gravarAtomico } = await doMotor(motor, "ops/comum/util.mjs");
  const ehWorkspace = existsSync(join(ws, "config", "cliente.json"));
  if (!ehWorkspace && W.temOutrasCoisas(ws)) {
    throw new Error("Essa pasta já tem outras coisas. Escolha uma pasta vazia (ou a de uma Revy que já existia).");
  }
  mkdirSync(ws, { recursive: true });
  progresso("workspace", "Criando a pasta da Revy");
  W.copiarModelo(ws);
  W.garantirGit(ws);
  // Nome e e-mail vêm da tela: valem mais que o git config que a pessoa tiver (o identidadeDoGit lê este arquivo antes).
  if (nome && email) gravarAtomico(join(ws, "config", "identidade-git.json"), JSON.stringify({ padrao: { nome, email }, repos: {} }, null, 2) + "\n");
  const identidade = await W.identidadeDoGit(ws, { terminal: false });
  const { donoDe, lerPessoas } = await doMotor(motor, "ops/pessoas/pessoa.mjs");
  const donoDeAntes = donoDe(lerPessoas(ws)); // abrir de novo numa pasta que já era da Revy mantém o dono dela
  const dono = W.registrarDono(ws, donoDeAntes ?? W.donoDaInstalacao({ dono: nome, nomeGit: identidade.nome }));
  const { portas } = await W.prepararEnv(ws);
  W.primeiroCommit(ws, { identidade });
  if (senha) definirSenha(ws, dono, senha);
  dizer({ ok: true, dono, portas });
}

async function baixar({ motor, runtime, claude, claudeCode, node, npm }) {
  const R = await doMotor(motor, "ops/operacao/instalar-runtime.mjs");
  const fixa = R.versaoFixa(motor);
  if (R.runtimeEmDia(motor)) progresso("openclaw", `OpenClaw ${fixa} já está aqui`);
  else {
    progresso("openclaw", `Baixando o OpenClaw ${fixa} (uns minutos na primeira vez)`);
    R.instalarRuntime({ motor, node, npm, executar: spawnSync });
  }
  const exe = join(claude, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
  const versao = (() => { try { return JSON.parse(readFileSync(join(claude, "node_modules", "@anthropic-ai", "claude-code", "package.json"), "utf8")).version; } catch { return null; } })();
  if (versao === claudeCode && existsSync(exe)) progresso("claude", `Claude Code ${claudeCode} já está aqui`);
  else {
    progresso("claude", `Baixando o Claude Code ${claudeCode}`);
    mkdirSync(claude, { recursive: true });
    const r = R.rodarNpm(["install", "--prefix", claude, "--no-fund", "--no-audit", "--save-exact", `@anthropic-ai/claude-code@${claudeCode}`], { cwd: claude, node, npm });
    if (r.status !== 0 || !existsSync(exe)) throw new Error(`o Claude Code não foi baixado: ${r.stderr.split(/\r?\n/).filter((l) => l.trim()).pop() ?? "sem detalhe"}`);
  }
  dizer({ ok: true, runtime, claude: exe });
}

async function migrar({ motor, url }) {
  const B = await doMotor(motor, "ops/comum/banco.mjs");
  progresso("banco", "Preparando o banco");
  const u = new URL(url);
  const base = decodeURIComponent(u.pathname.slice(1));
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const adm = B.abrir(admin.toString());
  try {
    const { rows } = await adm.consultar("select 1 from pg_database where datname = $1", [base]);
    if (!rows.length) await adm.consultar(`create database "${base.replace(/"/g, "")}"`);
  } finally {
    await adm.fechar().catch(() => {});
  }
  const banco = B.abrir(url);
  try {
    await B.migrar(banco);
  } finally {
    await banco.fechar().catch(() => {});
  }
  dizer({ ok: true });
}

// Para serviços deste workspace pela caça do `servico.mjs parar` (a linha de comando com --raiz, e o gateway órfão do
// perfil, que o taskkill /T não alcança: o `exec` do bash do MinGit solta o processo da árvore). Quem os sobe de novo é o app.
async function parar({ motor, workspace: ws, nomes }) {
  const S = await doMotor(motor, "ops/operacao/servico.mjs");
  const mortos = S.parar(nomes, { raiz: ws }).flatMap((r) => r.mortos);
  dizer({ ok: true, mortos });
}

const PASSOS = { workspace, baixar, migrar, parar };
try {
  const passo = PASSOS[process.argv[2]];
  if (!passo) throw new Error(`passo desconhecido: ${process.argv[2]}`);
  await passo(await lerPedido());
  process.exitCode = 0;
} catch (e) {
  dizer({ erro: String(e?.message ?? e) });
  process.exitCode = 1;
}
