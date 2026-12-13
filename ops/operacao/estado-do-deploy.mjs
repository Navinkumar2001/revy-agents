// Onde um commit está no caminho até a produção, lido de brain-deploy.json (quem grava é deploy.mjs).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pastaDeEstado } from "../aprovacao/crons.mjs";
import { lerCliente } from "../comum/cliente.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { SEGURAR_MS } from "./deploy.mjs";

const APLICANDO_MAX_MS = 20 * 60 * 1000;

const ms = (v) => (v instanceof Date ? v.getTime() : typeof v === "number" ? v : Date.parse(v));
// `esperando.sha` e `falhou.sha` são `motor+workspace`: vale a parte do motor.
const doMotor = (sha) => (typeof sha === "string" && sha ? sha.split("+")[0] : null);

// Puro. `contem(sha)`: true se `sha` contém o commit do card, false se não, null se a VPS ainda não tem o commit (conta como não).
export function situacaoDoDeploy({ estado, contem, segurarMs = SEGURAR_MS, canal = "main", agora = Date.now() }) {
  const e = estado && typeof estado === "object" && !Array.isArray(estado) ? estado : {};
  const t = ms(agora);
  const tem = (sha) => !!sha && contem(sha) === true;

  if (tem(e.motor)) {
    const quando = Number.isFinite(ms(e.quando)) ? new Date(ms(e.quando)) : null;
    return Array.isArray(e.caidos) && e.caidos.length ? { fase: "caido", servicos: e.caidos.map(String) } : { fase: "no-ar", quando };
  }
  const aplicando = e.aplicando && tem(doMotor(e.aplicando.sha)) && t - ms(e.aplicando.desde) < APLICANDO_MAX_MS;
  const segurando = e.segurando && tem(e.segurando.sha) ? e.segurando : null;
  const sobeAs = segurando ? ms(segurando.desde) + segurarMs : null;
  if (aplicando || (segurando && sobeAs <= t)) return { fase: "subindo" };
  if (e.esperando && tem(doMotor(e.esperando.sha))) return { fase: "esperando-conversa" };
  if (segurando && Number.isFinite(sobeAs)) return { fase: "segurando", sobeAs: new Date(sobeAs), sha: segurando.sha };
  // Depois de tudo que é tentativa nova: o commit do conserto também contém o do card.
  if (e.falhou && tem(doMotor(e.falhou.sha))) return { fase: "falhou", motivo: String(e.falhou.motivo ?? "") };
  if (canal === "estavel") return { fase: "proxima-versao" };
  return { fase: "na-main" };
}

function executarDeVerdade(cmd, args, { cwd } = {}) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, timeout: 15_000 });
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

// `motor` é o checkout do motor (de onde sai o brain-deploy.json). `canal` e `segurarMs` se omitidos vêm da config do cliente e do deploy.
export function criarLeitorDoDeploy({ motor, executar = executarDeVerdade, agora = () => Date.now(), canal, segurarMs = SEGURAR_MS } = {}) {
  const arquivo = join(pastaDeEstado(motor), "brain-deploy.json");
  const lerEstado = () => {
    try {
      return JSON.parse(readFileSync(arquivo, "utf8"));
    } catch {
      return null;
    }
  };
  const canalDeVerdade = () => canal ?? lerCliente(raizDoWorkspace()).canalMotor;
  return {
    async situacao(commit) {
      const contem = (sha) => {
        if (!commit) return null;
        const r = executar("git", ["merge-base", "--is-ancestor", commit, sha], { cwd: motor });
        return r.status === 0 ? true : r.status === 1 ? false : null;
      };
      let c = canal;
      try { c = canalDeVerdade(); } catch { c ??= "main"; }
      return situacaoDoDeploy({ estado: lerEstado(), contem, segurarMs, canal: c, agora: agora() });
    },
    // `dono/nome` do origin do checkout do motor, ou null.
    async repo() {
      const r = executar("git", ["remote", "get-url", "origin"], { cwd: motor });
      if (r.status !== 0) return null;
      const m = String(r.stdout).trim().match(/[:/]([^/:]+)\/([^/]+?)(?:\.git)?\/?$/);
      return m ? `${m[1]}/${m[2]}` : null;
    },
  };
}
