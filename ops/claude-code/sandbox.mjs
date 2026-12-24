// O sandbox do Claude Code (bubblewrap no Linux) existe aqui? Só o agente restrito a alguns projetos o usa
// (ops/empresa/projetos-do-agente.mjs): sem ele, o Bash leria o disco inteiro, então o restrito fica sem Bash.
import { spawnSync } from "node:child_process";
import { readdirSync, realpathSync, rmSync, rmdirSync, statSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, sep } from "node:path";

// Subir um bwrap de verdade, e não só achar o binário: contêiner e AppArmor deixam o programa instalado e recusam o namespace.
export function sondarSandbox({ plataforma = process.platform, rodar = spawnSync } = {}) {
  if (plataforma !== "linux") return false;
  const ok = (bin, args) => { try { const r = rodar(bin, args, { stdio: "ignore", timeout: 10_000 }); return r.status === 0 && !r.error; } catch { return false; } };
  return ok("socat", ["-V"]) && ok("bwrap", ["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--unshare-pid", "--unshare-net", "--tmpfs", "/tmp", "true"]);
}

// Uma sonda por processo: a máquina não ganha sandbox no meio do caminho.
let sabido = null;
export const temSandbox = () => (sabido ??= sondarSandbox());

// O node instalado dentro da home (nvm, fnm, asdf), que a caixa esconde: a pasta da versão, que só tem o node. Fora desse formato,
// nada: reabrir uma pasta maior da home abriria o que está nela.
export function nodeDaHome({ node = process.execPath, casa = homedir() } = {}) {
  try {
    const pasta = dirname(dirname(realpathSync(node))), dentro = pasta.startsWith(realpathSync(casa) + sep);
    return dentro && /^v?\d+(\.\d+)*$|^installation$/.test(basename(pasta)) ? pasta : null;
  } catch { return null; }
}

// Nomes que o Claude Code protege na pasta de trabalho. O que não existe ele cria vazio, para montar a trava por cima, e tira quando o
// comando acaba. O que sobrar (o turno pode ter sido morto no meio) entraria no commit do servidor.
export const DA_CAIXA = Object.freeze([".gitconfig", ".gitmodules", ".bashrc", ".bash_profile", ".zshrc", ".zprofile", ".profile", ".ripgreprc", ".mcp.json", ".vscode", ".idea", ".claude", "HEAD", "objects", "refs", "hooks", "config"]);
const QUARENTENA = /^\.git\.claude-sandbox-quarantine-[0-9a-f]+$/; // o .git que ele não reconhece vai para o lado
/** Tira de `cwd` as sobras da caixa. `rastreados`: os arquivos com esses nomes que o git já tem, e que ficam mesmo vazios. */
export function tirarSobrasDaCaixa(cwd, rastreados = []) {
  const itens = (pasta) => { try { return readdirSync(pasta, { withFileTypes: true }); } catch { return []; } };
  const tirarVazio = (i, rel) => {
    const f = join(cwd, rel);
    if (i.isDirectory()) { try { rmdirSync(f); } catch { /* tem coisa dentro: fica */ } }
    else if (i.isFile() && !rastreados.includes(rel) && statSync(f).size === 0) unlinkSync(f);
  };
  for (const i of itens(cwd)) {
    if (QUARENTENA.test(i.name)) { rmSync(join(cwd, i.name), { recursive: true, force: true }); continue; }
    if (!DA_CAIXA.includes(i.name)) continue;
    if (i.name === ".claude" && i.isDirectory()) {
      rmSync(join(cwd, ".claude", ".cc-writes"), { recursive: true, force: true }); // a pasta de rascunho dele
      for (const d of itens(join(cwd, ".claude"))) tirarVazio(d, `.claude/${d.name}`); // aqui a lista de nomes dele cresce a cada versão
    }
    tirarVazio(i, i.name);
  }
}
