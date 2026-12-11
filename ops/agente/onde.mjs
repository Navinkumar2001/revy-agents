// Onde o gateway.sh roda: o workspace, o perfil do OpenClaw e se a instalação é local (PC do cliente).
// Instalação local (cliente.json `local: true`) ou motor com estado/instalacao.json não roda no perfil padrão
// (~/.openclaw): sem perfil, recusa. O motor de sempre, sem nenhum dos dois, segue no perfil padrão como antes.
//
//   node ops/agente/onde.mjs     três linhas: workspace (com /), perfil, 1|0; recusa no stderr e código 3
import { resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { lerCliente, perfilDoOpenClaw } from "../comum/cliente.mjs";
import { lerInstalacao, raizDoMotor, raizDoWorkspace } from "../comum/raizes.mjs";

export const RECUSA_PERFIL_PADRAO = 'instalação local sem perfil: recuso o perfil padrão do OpenClaw (~/.openclaw). Ponha "perfil" no config/cliente.json do workspace.';

export function ondeRodar({ env = process.env, motor = raizDoMotor() } = {}) {
  const workspace = raizDoWorkspace({ env, motor });
  const cliente = lerCliente(workspace);
  const local = cliente.local === true;
  // Local ignora o BRAIN_PERFIL do shell, que pode ser de outro brain do mesmo PC: o gateway.sh gravaria na config dele. Com
  // BRAIN_CONFIG junto, é quem chama (o portão de skills, os evals) pedindo um perfil descartável com a config pronta: sem
  // ele, essa config iria para o perfil do brain.
  const descartavel = local && env.BRAIN_CONFIG && env.BRAIN_PERFIL;
  const perfil = descartavel || (local ? (cliente.perfil ?? "") : perfilDoOpenClaw({ env, raiz: workspace }));
  if (!perfil && (local || lerInstalacao({ motor }))) throw new Error(RECUSA_PERFIL_PADRAO);
  return { workspace, perfil, local };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let onde;
  try {
    onde = ondeRodar();
  } catch (err) {
    if (err.message !== RECUSA_PERFIL_PADRAO) throw err;
    console.error(err.message);
    process.exit(3);
  }
  process.stdout.write(`${onde.workspace.split(sep).join("/")}\n${onde.perfil}\n${onde.local ? 1 : 0}\n`);
}
