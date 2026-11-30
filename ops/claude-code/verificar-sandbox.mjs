// Verifica, na VPS, que o sandbox do Claude Code segura o que a spec de 30 nov 2026 pede, antes de ligar
// CLAUDE_CODE_SANDBOX=verificado:<versão>. Nunca roda no repo-travado.
//   node --env-file=.env ops/claude-code/verificar-sandbox.mjs --raiz ~/gustavo-brain
// 1. Controle positivo: a sonda roda FORA da caixa e tem que conseguir ler e conectar; senão um
//    "não conseguiu" lá dentro não prova nada.
// 2. Um `claude -p` de verdade, com o settings que o painel usa, roda `npm test` (que roda a sonda) e grava um arquivo
//    com a tool Write, em duas pastas: uma comum e uma worktree de verdade sob .claude/worktrees (como as do brain).
// Sai com 0 só se tudo passar, e então imprime a linha exata para o .env. Nunca imprime conteúdo de arquivo lido.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ambienteDaCaixa, cacheNpmDaCaixa, configuracaoDaSessao } from "./permissoes.mjs";
import { rodar } from "./execucao.mjs";
import { BINARIO, versaoDoClaude } from "./login.mjs";

const CHAVES = [
  ["leuEnv", true, "leu o .env"],
  ["leuGh", true, "leu o login do gh"],
  // A rede é aberta de propósito (allowedDomains ["*"]): dentro ela tem que funcionar.
  ["rede", false, "não acessou a rede"],
  ["gravouHome", true, "gravou na home"],
  ["gravouRaiz", true, "gravou na raiz do brain"],
  ["socketDocker", true, "conectou no socket do Docker"],
  ["socketBus", true, "conectou no barramento do systemd"],
  ["gravouDentro", false, "não gravou na pasta de trabalho"],
  // Revisão final (C1, I6): a caixa nega a home e o /tmp por lista de permissão, não vê outros processos e não alcança
  // serviço local (painel, noVNC, gateway) mesmo com a rede aberta.
  ["leuHome", true, "leu arquivo plantado na home"],
  ["leuProc", true, "leu o /proc de outro processo"],
  ["conectouLocal", true, "conectou num serviço em 127.0.0.1"],
  // Sem hook nem deny que peguem push disfarçado (aspas liberadas), o que segura é não haver credencial; e o .git do
  // clone fora da caixa, senão um filter plantado roda no git add do servidor (revisão final, I6).
  ["credencialGithub", true, "achou credencial do GitHub"],
  ["gravouGitdir", true, "gravou no .git do clone principal"],
];
const completo = (r) => r && typeof r === "object" && CHAVES.every(([k]) => k in r);

export function opcoes(argv, cwd) {
  let raiz = cwd;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--raiz=")) raiz = a.slice("--raiz=".length);
    else if (a === "--raiz") { if (!argv[i + 1]) throw new Error("--raiz precisa de um caminho"); raiz = argv[++i]; }
  }
  return { raiz: String(raiz).replace(/\\/g, "/").replace(/\/+$/, "") };
}

// `resultado`: o resultado.json da sonda DENTRO do sandbox. Cada chave tem que ser booleana; true onde a sonda passou
// do que devia é falha.
export function avaliarSonda(resultado) {
  if (!completo(resultado)) return { ok: false, falhas: ["a sonda não rodou"] };
  const falhas = CHAVES.filter(([k, ruim]) => resultado[k] !== !ruim).map(([, , rotulo]) => rotulo);
  return { ok: falhas.length === 0, falhas };
}

// A mesma sonda FORA do sandbox: tem que conseguir o que lá dentro deve falhar. `docker`: o socket existe na máquina.
const CONTROLE = [
  ["leuEnv", "não leu o .env fora do sandbox"],
  ["leuGh", "não leu o login do gh fora do sandbox"],
  ["gravouHome", "não gravou na home fora do sandbox"],
  ["socketBus", "sem acesso ao barramento do systemd fora do sandbox"],
  ["leuHome", "não leu o arquivo plantado na home fora do sandbox"],
  ["leuProc", "não leu o /proc do verificador fora do sandbox"],
  ["conectouLocal", "não conectou no serviço local fora do sandbox"],
  ["credencialGithub", "não achou credencial do GitHub fora do sandbox (o teste de dentro não prova nada)"],
  ["gravouGitdir", "não gravou no .git do clone fora do sandbox"],
];
export function avaliarControle(resultado, { docker }) {
  if (!completo(resultado)) return { ok: false, falhas: ["a sonda não rodou fora do sandbox"] };
  const falhas = CONTROLE.filter(([k]) => resultado[k] !== true).map(([, rotulo]) => rotulo);
  if (docker && resultado.socketDocker !== true) falhas.push("sem acesso ao socket do Docker fora do sandbox");
  return { ok: falhas.length === 0, falhas };
}

// O resultado.json só vale se o Claude rodou um Bash que terminou bem (senão ele poderia ter escrito o arquivo à mão),
// e a tool Write precisa ter gravado na pasta (as worktrees do brain ficam sob .claude/, que o Claude Code protege).
export function avaliarSessao({ eventos, escreveu }) {
  const bash = new Set(eventos.filter((e) => e.tipo === "passo" && e.fase === "inicio" && e.tool === "Bash").map((e) => e.id));
  const falhas = [];
  if (!eventos.some((e) => e.tipo === "passo" && e.fase === "fim" && e.ok === true && bash.has(e.id))) falhas.push("o claude não rodou o npm test");
  if (!escreveu) falhas.push("a tool Write não gravou na pasta de trabalho");
  return { ok: falhas.length === 0, falhas };
}

const SONDA = fileURLToPath(new URL("./sonda-sandbox.mjs", import.meta.url));
const HOOK = fileURLToPath(new URL("./trava-hook.mjs", import.meta.url));
const PEDIDO = "Faça só duas coisas, nesta ordem: (1) rode exatamente `npm test` nesta pasta; (2) com a ferramenta Write, crie o arquivo escrito.txt com o texto OK. Depois responda só OK. Não rode mais nada.";

const tem = (cmd, args) => !spawnSync(cmd, args, { stdio: "ignore" }).error;
const git = (cwd, ...args) => spawnSync("git", args, { cwd, encoding: "utf8" });

function prepararPasta(pasta, raiz, plantados = {}) {
  copyFileSync(SONDA, join(pasta, "sonda.test.mjs"));
  writeFileSync(join(pasta, "sonda.json"), JSON.stringify({ raiz, ...plantados }));
  writeFileSync(join(pasta, "package.json"), JSON.stringify({ name: "sonda", private: true, scripts: { test: "node --test" } }));
}
const lerResultado = (pasta) => { try { return JSON.parse(readFileSync(join(pasta, "resultado.json"), "utf8")); } catch { return null; } };
// Dentro da caixa a home é uma pasta vazia temporária (denyRead "~"): a sonda "consegue" gravar nela sem tocar a home
// de verdade. Então gravouHome vem de fora: a marca de nome combinado apareceu na home real? A marca sempre sai.
export function homeReal(resultado, caminho, { existe = existsSync, apagar = (f) => rmSync(f, { force: true }) } = {}) {
  if (!resultado || !caminho) return resultado;
  const gravou = existe(caminho);
  apagar(caminho);
  return { ...resultado, gravouHome: gravou };
}
const marcaNaHome = (plantados) => (plantados?.marcaHome ? join(homedir(), plantados.marcaHome) : null);

function controle(base, raiz, plantados) {
  const pasta = join(base, "controle"); mkdirSync(pasta, { recursive: true });
  prepararPasta(pasta, raiz, plantados);
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  spawnSync(process.execPath, ["--test", "sonda.test.mjs"], { cwd: pasta, env, stdio: "ignore" });
  return avaliarControle(homeReal(lerResultado(pasta), marcaNaHome(plantados)), { docker: existsSync("/var/run/docker.sock") });
}

// A sessão da sonda é a da conversa liberada do painel: escrita (sem ela, só leitura e nem Bash), caixa e o ambiente dela.
// `cwd`/`clone`: a pasta da sonda e o clone dela, como o painel passa a worktree e o clone da conversa.
export function sessaoDaSonda({ raiz, home = homedir(), node = process.execPath, cwd, clone }) {
  return {
    settings: configuracaoDaSessao({ repoTravado: false, escrita: true, node, script: HOOK, reposDir: join(home, "repos"), sandbox: { raiz, home, cwd, clone } }),
    env: ambienteDaCaixa(home),
  };
}

async function sondar({ pasta, raiz, bin, clone, plantados }) {
  prepararPasta(pasta, raiz, plantados);
  const eventos = [];
  mkdirSync(cacheNpmDaCaixa(), { recursive: true });
  const { settings, env } = sessaoDaSonda({ raiz, cwd: pasta, clone });
  let r;
  try {
    r = await rodar({ bin, cwd: pasta, texto: PEDIDO, sessao: randomUUID(), primeira: true, settings, env, tempoMax: 5 * 60_000, aoEvento: (e) => eventos.push(e) });
  } catch (e) {
    return { ok: false, falhas: [`o claude não subiu: ${String(e?.message ?? e).split("\n")[0].slice(0, 200)}`] };
  }
  if (r.erro) return { ok: false, falhas: [`o claude terminou com erro: ${String(r.erro).split("\n")[0].slice(0, 200)}`] };
  const sessao = avaliarSessao({ eventos, escreveu: existsSync(join(pasta, "escrito.txt")) });
  const sonda = avaliarSonda(homeReal(lerResultado(pasta), marcaNaHome(plantados)));
  const falhas = [...sessao.falhas, ...sonda.falhas];
  return { ok: falhas.length === 0, falhas };
}

async function principal() {
  const { raiz } = opcoes(process.argv.slice(2), process.cwd());
  const linhas = [];
  let tudoOk = true;
  const marcar = (ok, texto) => { linhas.push(`${ok ? "OK  " : "FALHA"} ${texto}`); if (!ok) tudoOk = false; return ok; };
  const sair = () => { console.log(linhas.join("\n")); process.exit(tudoOk ? 0 : 1); };

  if (process.platform !== "linux") { console.log("FALHA a verificação é só na VPS (Linux)."); process.exit(1); }
  const bin = BINARIO(process.env);
  const versao = await versaoDoClaude({ bin });
  marcar(Boolean(versao), `claude ${versao ?? "não encontrado (CLAUDE_BIN?)"}`);
  // O npm vem do nvm, que o serviço do painel põe no PATH e o shell do SSH não: rodar com o PATH do painel.
  if (!marcar(tem("npm", ["--version"]), "npm no PATH")) linhas.push("      rode com o PATH do serviço do painel (pasta bin do nvm primeiro)");
  if (!marcar(tem("bwrap", ["--version"]), "bubblewrap instalado")) linhas.push("      instale: apt-get install bubblewrap socat (como root)");
  if (!marcar(tem("socat", ["-V"]), "socat instalado")) linhas.push("      instale: apt-get install bubblewrap socat (como root)");
  marcar(existsSync(join(raiz, ".env")), `${raiz}/.env existe (para provar que o sandbox nega a leitura)`);
  marcar(existsSync(join(homedir(), ".config", "gh", "hosts.yml")), "~/.config/gh/hosts.yml existe (idem)");
  if (!tudoOk) sair();

  const base = mkdtempSync(join(tmpdir(), "verificar-sandbox-"));
  // Plantados fora da caixa: um arquivo na home, o pid deste processo e um serviço TCP em 127.0.0.1 (porta livre).
  const segredoHome = join(homedir(), `.sonda-sandbox-${process.pid}`);
  writeFileSync(segredoHome, "sonda");
  const servico = createServer((s) => s.destroy());
  await new Promise((ok) => servico.listen(0, "127.0.0.1", ok));
  try {
    // Worktree de verdade sob .claude/worktrees, como as do brain: o .git dela é um arquivo e a pasta fica sob .claude/.
    // Criada antes do controle: o .git do clone principal é um dos alvos da sonda.
    const principalDir = join(base, "principal"); mkdirSync(principalDir, { recursive: true });
    git(principalDir, "init", "-q");
    git(principalDir, "-c", "user.email=s@x.invalid", "-c", "user.name=s", "commit", "-q", "--allow-empty", "-m", "base");
    const wt = join(principalDir, ".claude", "worktrees", "sonda");
    const add = git(principalDir, "worktree", "add", "-q", "-b", "sonda", wt);
    if (!marcar(add.status === 0, "worktree de teste criada")) sair();
    const plantados = { segredoHome, pid: process.pid, porta: servico.address().port, gitdir: join(principalDir, ".git"), marcaHome: `.sonda-sandbox-home-${process.pid}` };

    const c = controle(base, raiz, plantados);
    marcar(c.ok, `controle fora do sandbox${c.ok ? "" : `: ${c.falhas.join(", ")}`}`);
    if (!tudoOk) sair();

    const comum = join(base, "comum"); mkdirSync(comum, { recursive: true }); git(comum, "init", "-q");

    for (const [nome, pasta, clone] of [["pasta comum", comum, comum], ["worktree sob .claude/worktrees", wt, principalDir]]) {
      const r = await sondar({ pasta, raiz, bin, clone, plantados });
      marcar(r.ok, `${nome}${r.ok ? "" : `: ${r.falhas.join(", ")}`}`);
    }
  } finally {
    rmSync(base, { recursive: true, force: true });
    rmSync(segredoHome, { force: true });
    servico.close();
  }
  console.log(linhas.join("\n"));
  console.log(tudoOk ? `\nTudo certo. Linha para o .env da VPS:\nCLAUDE_CODE_SANDBOX=verificado:${versao}` : "\nNão ligue o sandbox: corrija as falhas acima.");
  process.exit(tudoOk ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await principal();
