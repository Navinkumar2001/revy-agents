// O que a instalação local e a manutenção dela (atualizar, desinstalar) usam juntas: códigos de saída, ambiente dos
// processos filhos e o Postgres do workspace.
import { spawnSync } from "node:child_process";
import { ambienteLocal } from "../comum/ambiente-local.mjs";
import { comandoDeParar, comandoDeSubir } from "../comum/banco-compose.mjs";
import { containerDoBanco, lerCliente } from "../comum/cliente.mjs";
import { ambienteComRaizes, raizDoMotor } from "../comum/raizes.mjs";

export const SAIDA = Object.freeze({ ok: 0, erro: 1, uso: 2, faltaRequisito: 10, faltaSenha: 11, configInvalida: 12, semSaude: 13, faltaIdentidade: 14 });
export const MAX_SAIDA = 16 * 1024 * 1024; // o docker baixando a imagem passa do 1 MB padrão, e o spawnSync mataria o processo
const TETO_BANCO_MS = 60_000;
const TETO_PARAR_BANCO_MS = 120_000;

export const SEM_INSTALACAO = "nada instalado neste motor: rode node ops/operacao/instalar.mjs";
export const ABRA_O_DOCKER = "confira se o Docker está aberto";

// O fim do stderr de um processo, ou o que houver no lugar dele.
export const ultimaLinha = (r) => String(r.stderr ?? "").split(/\r?\n/).filter((l) => l.trim()).pop() ?? r.error?.code ?? "sem detalhe";

export const dormirDeVerdade = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Repete `conferir` até dar certo ou o prazo acabar. Confere ao menos uma vez e devolve a última resposta.
export async function ateDarCerto(conferir, { limiteMs, passoMs, dormir }) {
  const fim = Date.now() + limiteMs;
  for (;;) {
    const deu = await conferir();
    if (deu || Date.now() >= fim) return deu;
    await dormir(passoMs);
  }
}

// Ambiente dos filhos do instalador: o da instalação local, sem o perfil e a config que o shell apontar.
export function ambienteDaInstalacao(workspace, { motor, ambiente }) {
  const env = ambienteLocal(workspace, { ambiente });
  for (const nome of ["BRAIN_PERFIL", "BRAIN_RAIZ", "BRAIN_CONFIG", "BRAIN_CONFIG_GERAR"]) delete env[nome];
  return ambienteComRaizes(workspace, { env, motor });
}

// O banco.mjs importa o pg: só entra na hora de falar com o banco, porque os comandos da instalação têm de abrir sem o
// node_modules (um npm ci cortado no meio o deixa vazio).
const comPg = () => import("../comum/banco.mjs");

// O Postgres deste workspace, com a URL só do .env dele. `subir` volta quando o banco responde; `parar` guarda os dados, a
// não ser com `apagarVolume`.
export function bancoDoWorkspace(workspace, { motor = raizDoMotor(), executar = spawnSync, abrirBanco, dormir = dormirDeVerdade, limiteMs = TETO_BANCO_MS, ambiente = process.env } = {}) {
  const comBanco = async (fazer) => {
    const pg = await comPg();
    const banco = (abrirBanco ?? pg.abrir)(pg.urlDoBanco({ raiz: workspace, env: {} }));
    try { return await fazer(banco, pg); } finally { await banco.fechar().catch(() => {}); }
  };
  const responde = () => comBanco((banco, { saude }) => saude(banco));
  // Roda o compose deste workspace; se falha, lança `falhou` com o fim do que o docker disse.
  const compose = ({ args, env }, falhou, { timeout } = {}) => {
    const r = executar("docker", args, { cwd: workspace, env: { ...ambienteDaInstalacao(workspace, { motor, ambiente }), ...env }, encoding: "utf8", timeout, maxBuffer: MAX_SAIDA, windowsHide: true });
    if (r.status !== 0) throw new Error(`${falhou}: ${ultimaLinha(r)}`);
  };
  return {
    saude: responde,
    migrar: () => comBanco((banco, { migrar }) => migrar(banco)),
    async subir() {
      const cliente = lerCliente(workspace);
      compose(comandoDeSubir({ workspace, projeto: cliente.projetoBanco, fixarProjeto: true }), "o docker não subiu o banco");
      if (!(await ateDarCerto(responde, { limiteMs, passoMs: 2_000, dormir }))) {
        throw new Error(`o banco não respondeu em ${TETO_BANCO_MS / 1000} s: veja docker logs ${containerDoBanco(cliente)}`);
      }
    },
    parar({ apagarVolume = false } = {}) {
      const projeto = lerCliente(workspace).projetoBanco;
      const falhou = apagarVolume ? `o volume ${projeto}_dados não foi apagado` : "o banco não foi parado";
      try { compose(comandoDeParar({ workspace, projeto, apagarVolume }), falhou, { timeout: TETO_PARAR_BANCO_MS }); } catch (e) { throw new Error(`${e.message}; ${ABRA_O_DOCKER}`); }
    },
  };
}
