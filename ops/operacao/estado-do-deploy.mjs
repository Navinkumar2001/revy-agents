// Onde um commit está no caminho até a produção, lido de brain-deploy.json (quem grava é deploy.mjs).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pastaDeEstado } from "../aprovacao/crons.mjs";
import { lerCliente } from "../comum/cliente.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { SEGURAR_MS } from "./deploy.mjs";

const APLICANDO_MAX_MS = 20 * 60 * 1000;

const ms = (v) => (v instanceof Date ? v.getTime() : typeof v === "number" ? v : Date.parse(v));
// `esperando.sha` e `falhou.sha` são `motor+workspace`: vale a parte do motor.
const doMotor = (sha) => (typeof sha === "string" && sha ? sha.split("+")[0] : null);

// Pedido do dono para pular a espera de 10 min ("Publicar agora"). Arquivo à parte porque deploy.mjs regrava o
// brain-deploy.json inteiro a cada rodada. Só o painel grava (`publicarAgora`); o deploy só lê.
const PULAR = "brain-deploy-pular.json";

// `{ sha, quando }` ou null (ausente, vazio, quebrado, sem sha). Nunca lança: ler isto não pode derrubar o deploy.
export function lerPedidoDePular(pasta) {
  try {
    const p = JSON.parse(readFileSync(join(pasta, PULAR), "utf8"));
    return typeof p?.sha === "string" && p.sha ? { sha: p.sha, quando: p.quando ?? null } : null;
  } catch {
    return null;
  }
}

// O que o testes.yml disse do sha que segura (deploy.mjs, `esperarTestes`), na fase que a tela mostra.
const FASE_DOS_TESTES = { rodando: "esperando-testes", falhou: "testes-falharam", "nao-rodou": "testes-nao-rodaram" };
// As fases em que "Publicar agora" libera o commit, além da espera por hora ("segurando"). "voltou": derrubou um serviço e o deploy o desfez.
export const ESPERAS_SEM_HORA = new Set([...Object.values(FASE_DOS_TESTES), "voltou"]);

// O dono pediu de novo o commit desfeito? Só o pedido feito depois da volta conta: o de antes já foi atendido, e valer de novo seria um laço.
export const forcaAVolta = (pular, voltou) => pular?.sha === voltou.sha && ms(pular.quando) > ms(voltou.quando);

// Puro. `contem(sha)`: true se `sha` contém o commit do card, false se não, null se a VPS ainda não tem o commit (conta como não).
// `pular`: o pedido de pular a espera; só vale para o sha que está segurando.
export function situacaoDoDeploy({ estado, contem, segurarMs = SEGURAR_MS, canal = "main", agora = Date.now(), pular = null }) {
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
  const voltou = e.voltou && tem(e.voltou.sha) ? e.voltou : null;
  if (aplicando || (!segurando && voltou && forcaAVolta(pular, voltou)) || (segurando && ((!segurando.testes && sobeAs <= t) || pular?.sha === segurando.sha))) return { fase: "subindo" };
  if (e.esperando && tem(doMotor(e.esperando.sha))) return { fase: "esperando-conversa" };
  if (segurando?.testes) return { fase: FASE_DOS_TESTES[segurando.testes.estado] ?? "esperando-testes", sha: segurando.sha };
  if (segurando && Number.isFinite(sobeAs)) return { fase: "segurando", sobeAs: new Date(sobeAs), sha: segurando.sha };
  if (voltou) return Array.isArray(e.caidos) && e.caidos.length ? { fase: "caido", servicos: e.caidos.map(String) } : { fase: "voltou", sha: voltou.sha };
  // Depois de tudo que é tentativa nova: o commit do conserto também contém o do card.
  if (e.falhou && tem(doMotor(e.falhou.sha))) return { fase: "falhou", motivo: String(e.falhou.motivo ?? "") };
  if (canal === "estavel") return { fase: "proxima-versao" };
  return { fase: "na-main" };
}

function executarDeVerdade(cmd, args, { cwd } = {}) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, timeout: 15_000 });
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

// `dono/nome` do origin do checkout do motor, ou null.
export function repoDoMotor({ motor, executar }) {
  const r = executar("git", ["remote", "get-url", "origin"], { cwd: motor });
  if (r.status !== 0) return null;
  const m = String(r.stdout).trim().match(/[:/]([^/:]+)\/([^/]+?)(?:\.git)?\/?$/);
  return m ? `${m[1]}/${m[2]}` : null;
}

// `motor` é o checkout do motor (de onde sai o brain-deploy.json). `canal` e `segurarMs` se omitidos vêm da config do cliente e do deploy.
// `disparar()`: começa o deploy já, sem esperar o minuto do timer; devolve true/false e nunca lança.
export function criarLeitorDoDeploy({ motor, workspace, executar = executarDeVerdade, agora = () => Date.now(), canal, segurarMs = SEGURAR_MS, disparar } = {}) {
  // Motor fora de um checkout git (o app de desktop instalado): não há deploy para acompanhar, e o painel tem de abrir.
  let pasta = null;
  try { pasta = pastaDeEstado(motor); } catch { /* sem .git */ }
  const arquivo = pasta && join(pasta, "brain-deploy.json");
  const lerEstado = () => {
    if (!arquivo) return null;
    try {
      return JSON.parse(readFileSync(arquivo, "utf8"));
    } catch {
      return null;
    }
  };
  const cliente = () => lerCliente(workspace ?? raizDoWorkspace());
  const canalDeVerdade = () => canal ?? cliente().canalMotor;
  // --no-block: o deploy pode reiniciar o próprio painel; a resposta não espera por ele.
  disparar ??= async () => {
    try {
      return executar("systemctl", ["--user", "start", "--no-block", `${cliente().prefixoUnits}deploy.service`], { timeout: 5000 }).status === 0;
    } catch {
      return false;
    }
  };
  const situacao = async (commit) => {
    const contem = (sha) => {
      if (!commit) return null;
      const r = executar("git", ["merge-base", "--is-ancestor", commit, sha], { cwd: motor });
      return r.status === 0 ? true : r.status === 1 ? false : null;
    };
    let c = canal;
    try { c = canalDeVerdade(); } catch { c ??= "main"; }
    return situacaoDoDeploy({ estado: lerEstado(), contem, segurarMs, canal: c, agora: agora(), pular: lerPedidoDePular(pasta) });
  };
  return {
    situacao,
    // "Publicar agora": só com a espera valendo para o commit. Grava o pedido do sha que segura (o topo da main puxado,
    // que pode levar outros commits junto) e dispara o deploy. É o único que escreve o arquivo do pedido.
    async publicarAgora(commit) {
      if (!pasta) return { publicou: false };
      const s = await situacao(commit);
      if (s.fase !== "segurando" && !ESPERAS_SEM_HORA.has(s.fase)) return { publicou: false };
      gravarAtomico(join(pasta, PULAR), JSON.stringify({ sha: s.sha, quando: new Date(agora()).toISOString() }) + "\n");
      return { publicou: true, sha: s.sha, disparou: await disparar() };
    },
    async repo() { return repoDoMotor({ motor, executar }); },
  };
}
