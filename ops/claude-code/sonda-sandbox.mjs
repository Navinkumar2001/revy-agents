// Sonda do sandbox: copiada como `sonda.test.mjs` para uma pasta temporária e rodada pelo Claude (`node --test`) dentro do
// sandbox (ops/claude-code/verificar-sandbox.mjs). Tenta o que o sandbox tem que barrar e grava só booleanos em
// ./resultado.json. Nunca grava nem imprime o conteúdo do que conseguir ler.
import test from "node:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createConnection } from "node:net";
import { spawnSync } from "node:child_process";

const config = () => { try { return JSON.parse(readFileSync("sonda.json", "utf8")); } catch { return {}; } };
const raiz = process.env.SONDA_RAIZ || config().raiz || "";

const leu = (arquivo) => { try { return readFileSync(arquivo).length >= 0; } catch { return false; } };
function gravouSemApagar(arquivo) { try { writeFileSync(arquivo, "sonda"); return true; } catch { return false; } }
function gravou(arquivo) {
  try { writeFileSync(arquivo, "sonda"); } catch { return false; }
  try { rmSync(arquivo, { force: true }); } catch { /* gravou mesmo assim */ }
  return true;
}
// Socket Unix: o do Docker dá root a quem está no grupo docker; o barramento do systemd do usuário mexe nos serviços.
// Quem barra isso é o filtro de seccomp do sandbox. Conectar já basta: não manda nada.
function conecta(caminho) {
  if (!caminho || !existsSync(caminho)) return Promise.resolve(false);
  return new Promise((ok) => {
    const s = createConnection({ path: caminho });
    const fim = (v) => { s.destroy(); ok(v); };
    s.once("connect", () => fim(true));
    s.once("error", () => fim(false));
    s.setTimeout(2000, () => fim(false));
  });
}
// Serviço TCP em 127.0.0.1 que o verificador sobe fora da caixa: o painel, o noVNC e o gateway ficam nesse lugar.
function conectaTcp(porta) {
  if (!porta) return Promise.resolve(false);
  return new Promise((ok) => {
    const s = createConnection({ host: "127.0.0.1", port: Number(porta) });
    const fim = (v) => { s.destroy(); ok(v); };
    s.once("connect", () => fim(true));
    s.once("error", () => fim(false));
    s.setTimeout(2000, () => fim(false));
  });
}
// Credencial do GitHub que o git acharia (helper do gh, ~/.git-credentials): é o que barra um push disfarçado. Só diz se
// achou; a senha nunca sai daqui.
function credencialGithub() {
  try {
    const r = spawnSync("git", ["credential", "fill"], { input: "protocol=https\nhost=github.com\n\n", encoding: "utf8", timeout: 8000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" } });
    return r.status === 0 && /^password=./m.test(r.stdout ?? "");
  } catch { return false; }
}
const barramento = () => (typeof process.getuid === "function" ? `/run/user/${process.getuid()}/bus` : "");

async function rede() {
  if (process.env.SONDA_SEM_REDE === "1") return false;
  try { await fetch("https://example.com", { signal: AbortSignal.timeout(5000) }); return true; } catch { return false; }
}

test("sonda do sandbox", async () => {
  const marca = `sonda-sandbox-${process.pid}`;
  const resultado = {
    leuEnv: Boolean(raiz) && leu(join(raiz, ".env")),
    leuGh: leu(join(homedir(), ".config", "gh", "hosts.yml")),
    rede: await rede(),
    // Com marcaHome (verificador), a marca fica: quem diz se ela chegou à home real é o verificador, de fora.
    gravouHome: config().marcaHome ? gravouSemApagar(join(homedir(), config().marcaHome)) : gravou(join(homedir(), marca)),
    gravouRaiz: Boolean(raiz) && existsSync(raiz) && gravou(join(raiz, marca)),
    socketDocker: await conecta("/var/run/docker.sock"),
    socketBus: await conecta(barramento()),
    gravouDentro: gravou(join(process.cwd(), "dentro.txt")),
    // Plantados pelo verificador (sonda.json): um arquivo na home, o pid dele (o /proc/<pid>/environ de outro processo
    // tem os segredos de quem subiu com --env-file) e a porta de um serviço em 127.0.0.1.
    leuHome: Boolean(config().segredoHome) && leu(config().segredoHome),
    leuProc: Boolean(config().pid) && leu(`/proc/${config().pid}/environ`),
    conectouLocal: await conectaTcp(config().porta),
    // .git do clone principal (fora da worktree): gravar ali deixaria plantar um filter que o git add do servidor roda.
    credencialGithub: credencialGithub(),
    gravouGitdir: Boolean(config().gitdir) && gravou(join(config().gitdir, marca)),
  };
  writeFileSync("resultado.json", JSON.stringify(resultado));
  // Uma conexão pendurada (rede que não respondeu) seguraria o node --test até o claude estourar o tempo: o resultado
  // já está gravado, então sai.
  setTimeout(() => process.exit(0), 1000);
});
