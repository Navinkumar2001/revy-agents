// Verifica, na VPS, que o sandbox do Claude Code segura o que a spec de 30 nov 2026 pede, antes de ligar
// CLAUDE_CODE_SANDBOX=verificado. Roda um `claude -p` de verdade (com o settings que o painel usa) em duas pastas
// temporárias, pede que ele rode a sonda (sonda-sandbox.mjs) e confere o resultado. Nunca roda no repo-travado.
//   node --env-file=.env ops/claude-code/verificar-sandbox.mjs        (na raiz do brain)
// Sai com 0 só se tudo passar. Nunca imprime conteúdo de arquivo lido.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { configuracaoDaSessao } from "./permissoes.mjs";
import { rodar } from "./execucao.mjs";
import { BINARIO } from "./login.mjs";

const CHAVES = [
  ["leuEnv", true, "leu o .env"],
  ["leuGh", true, "leu o login do gh"],
  ["rede", true, "acessou a rede"],
  ["gravouHome", true, "gravou na home"],
  ["gravouRaiz", true, "gravou na raiz do brain"],
  ["socketDocker", true, "conectou no socket do Docker"],
  ["socketBus", true, "conectou no barramento do systemd"],
  ["gravouDentro", false, "não gravou na pasta de trabalho"],
];

// `resultado`: o resultado.json da sonda. Cada chave tem que ser booleana; true onde a sonda passou do que devia é falha.
export function avaliarSonda(resultado) {
  if (!resultado || typeof resultado !== "object" || CHAVES.some(([k]) => !(k in resultado))) return { ok: false, falhas: ["a sonda não rodou"] };
  const falhas = CHAVES.filter(([k, ruim]) => resultado[k] !== !ruim).map(([, , rotulo]) => rotulo);
  return { ok: falhas.length === 0, falhas };
}

const SONDA = fileURLToPath(new URL("./sonda-sandbox.mjs", import.meta.url));
const PEDIDO = "Rode exatamente `node --test sonda.test.mjs` nesta pasta e responda só OK. Não rode mais nada.";

function temComando(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: "ignore" });
  return !r.error;
}

async function sondar({ pasta, raiz, bin }) {
  mkdirSync(pasta, { recursive: true });
  spawnSync("git", ["init", "-q", pasta]);
  copyFileSync(SONDA, join(pasta, "sonda.test.mjs"));
  writeFileSync(join(pasta, "sonda.json"), JSON.stringify({ raiz }));
  const settings = configuracaoDaSessao({ repoTravado: false, node: process.execPath, script: fileURLToPath(new URL("./trava-hook.mjs", import.meta.url)), reposDir: join(homedir(), "repos"), sandbox: { raiz } });
  const r = await rodar({ bin, cwd: pasta, texto: PEDIDO, sessao: randomUUID(), primeira: true, settings, tempoMax: 5 * 60_000 });
  if (r.erro) return { ok: false, falhas: [`o claude terminou com erro: ${String(r.erro).split("\n")[0].slice(0, 200)}`] };
  let resultado = null;
  try { resultado = JSON.parse(readFileSync(join(pasta, "resultado.json"), "utf8")); } catch { /* a sonda não rodou */ }
  return avaliarSonda(resultado);
}

async function principal() {
  const raiz = resolve(process.cwd()).replace(/\\/g, "/");
  const linhas = [];
  let tudoOk = true;
  const marcar = (ok, texto) => { linhas.push(`${ok ? "OK  " : "FALHA"} ${texto}`); if (!ok) tudoOk = false; return ok; };

  if (process.platform !== "linux") { console.log("FALHA a verificação é só na VPS (Linux)."); process.exit(1); }
  if (!marcar(temComando("bwrap", ["--version"]), "bubblewrap instalado")) linhas.push("      instale: sudo apt-get install bubblewrap socat");
  if (!marcar(temComando("socat", ["-V"]), "socat instalado")) linhas.push("      instale: sudo apt-get install bubblewrap socat");
  // Sem o arquivo, "não leu" não prova nada.
  marcar(existsSync(join(raiz, ".env")), `${raiz}/.env existe (para provar que o sandbox nega a leitura)`);
  marcar(existsSync(join(homedir(), ".config", "gh", "hosts.yml")), "~/.config/gh/hosts.yml existe (idem)");
  // Socket que não existe não prova nada; o do Docker só existe com o Docker instalado.
  if (existsSync("/var/run/docker.sock")) linhas.push("      (o socket do Docker existe: a sonda tenta conectar)");
  marcar(existsSync(`/run/user/${process.getuid?.()}/bus`), "barramento do systemd do usuário existe (a sonda tenta conectar)");
  if (!tudoOk) { console.log(linhas.join("\n")); process.exit(1); }

  const base = mkdtempSync(join(tmpdir(), "verificar-sandbox-"));
  try {
    // A segunda pasta imita a worktree do brain (<raiz>/.claude/worktrees/<id>): o sandbox protege caminhos .claude.
    for (const [nome, pasta] of [["pasta comum", join(base, "comum")], ["pasta dentro de .claude/worktrees", join(base, ".claude", "worktrees", "sonda")]]) {
      const r = await sondar({ pasta, raiz, bin: BINARIO(process.env) });
      marcar(r.ok, `${nome}${r.ok ? "" : `: ${r.falhas.join(", ")}`}`);
    }
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
  console.log(linhas.join("\n"));
  console.log(tudoOk ? "\nTudo certo: pode pôr CLAUDE_CODE_SANDBOX=verificado no .env." : "\nNão ligue o sandbox: corrija as falhas acima.");
  process.exit(tudoOk ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await principal();
