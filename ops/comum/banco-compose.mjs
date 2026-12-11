// O docker compose do Postgres do brain. Fora do banco.mjs, que importa o pg: o --atualizar e o --desinstalar precisam abrir
// com o node_modules vazio, depois de um npm ci cortado no meio.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const COMPOSE = join(dirname(fileURLToPath(import.meta.url)), "banco", "compose.yml");

// O nome do projeto do compose (e do container, <projeto>-banco-1) vem só de config/cliente.json. Ele vai como
// BRAIN_DB_PROJETO no ambiente, que vence o --env-file; o compose.yml recusa subir sem ele.
// Um COMPOSE_PROJECT_NAME no .env ainda venceria os dois: `fixarProjeto` põe o -p, que vence tudo. A instalação local usa.
const comandoDoCompose = ({ workspace, projeto, fixarProjeto = false }, fim) => ({
  args: ["compose", ...(fixarProjeto ? ["-p", projeto] : []), "--env-file", join(workspace, ".env"), "-f", COMPOSE, ...fim],
  env: { BRAIN_DB_PROJETO: projeto },
});

export const comandoDeSubir = ({ workspace, projeto, fixarProjeto }) => comandoDoCompose({ workspace, projeto, fixarProjeto }, ["up", "-d"]);

// Para o container e guarda os dados; com `apagarVolume`, tira o container e o volume com os dados.
export const comandoDeParar = ({ workspace, projeto, apagarVolume = false }) => comandoDoCompose({ workspace, projeto, fixarProjeto: true }, apagarVolume ? ["down", "-v"] : ["stop"]);
