// De quem são os nomes de uma instalação local: a pasta ~/.openclaw-<perfil>, os serviços e o banco. Os workspaces saem do
// mesmo modelo, com os mesmos nomes, e duas instalações no mesmo computador usariam a mesma pasta, os mesmos serviços e o
// mesmo volume: uma derrubaria a outra, e desinstalar uma apagaria os dados da outra. Aqui só se lê.
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { containerDoBanco, lerCliente } from "../comum/cliente.mjs";
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { lerInstalacao } from "../comum/raizes.mjs";
import { lerJson } from "../comum/util.mjs";
import { NOMES_PROPRIOS } from "./instalar-workspace.mjs";

const TETO_DOCKER_MS = 15_000;
const DESINSTALE_POR_LA = "Desinstale por lá";
const COMO_INSTALAR = `Use ${NOMES_PROPRIOS} neste workspace, ou desinstale a outra e apague os dados dela: node ops/operacao/instalar.mjs --desinstalar --apagar-dados, na pasta do motor dela`;

export const caminhoReal = (p) => { try { return realpathSync.native(p); } catch { return resolve(p); } };
export const dobrarCaixa = (p) => (process.platform === "linux" ? p : p.toLowerCase());
const mesmaPasta = (a, b) => dobrarCaixa(caminhoReal(a)) === dobrarCaixa(caminhoReal(b));

// ~/.openclaw-<perfil>. Nunca outra pasta, seja qual for o texto do perfil.
export function pastaDoPerfil(casa, perfil) {
  const nome = `.openclaw-${perfil}`;
  const pasta = join(resolve(casa), nome);
  if (dirname(pasta) !== resolve(casa) || basename(pasta) !== nome) throw new Error(`perfil inválido: ${perfil}`);
  return pasta;
}

// Pasta que não é a daqui. A que não existe mais não é de ninguém: o motor ou o workspace mudou de lugar, ou foi apagado.
const deOutro = (pasta, daqui) => Boolean(pasta) && existsSync(pasta) && !mesmaPasta(pasta, daqui);

function recusar(oQue, { motor, workspace }, saida) {
  const ws = workspace ?? lerInstalacao({ motor })?.workspace;
  throw new Error(`${oQue} é de outra instalação deste computador (${[ws && `workspace ${ws}`, motor && `motor ${resolve(motor)}`].filter(Boolean).join(", ")}). Não mexi em nada. ${saida}`);
}

// O gateway.sh grava na config do perfil o caminho do plugin, que fica no motor de quem usa o perfil.
function motorDoPerfil(pasta) {
  const FIM = "/ops/agente/plugin";
  const caminhos = lerJson(join(pasta, "openclaw.json"))?.plugins?.load?.paths;
  return (Array.isArray(caminhos) ? caminhos : []).find((p) => typeof p === "string" && p.endsWith(FIM))?.slice(0, -FIM.length) ?? null;
}

// Lança se a pasta do perfil ou um serviço com os nomes de `nomesDe` (a pasta que tem o config/cliente.json) é de outra
// instalação. `registros` é o do servico.mjs. `instalando` troca o conselho do fim da frase.
export function exigirNomesDaqui(nomesDe, { motor, ws, casa, registros, instalando = false }) {
  const saida = instalando ? COMO_INSTALAR : DESINSTALE_POR_LA;
  const { perfil } = lerCliente(nomesDe);
  const pasta = perfil && pastaDoPerfil(casa, perfil);
  const doPerfil = pasta && motorDoPerfil(pasta);
  if (deOutro(doPerfil, motor)) recusar(pasta, { motor: doPerfil }, saida);
  for (const r of registros({ raiz: nomesDe, casa })) {
    if (!r.motor && !r.workspace) throw new Error(`o serviço ${r.rotulo} já existe e não é de um brain. Não mexi em nada. ${saida}`);
    if (deOutro(r.motor, motor) || deOutro(r.workspace, ws)) recusar(`o serviço ${r.rotulo}`, r, saida);
  }
}

// O banco que já existe com este nome: null se não há (ou o Docker não responde), senão de qual motor e workspace o
// container subiu. Só com o volume, sem container, os dois são null.
export function donoDoBancoNoDocker(projeto, { executar = spawnSync } = {}) {
  const docker = (args) => executar("docker", args, { encoding: "utf8", timeout: TETO_DOCKER_MS, windowsHide: true });
  const r = docker(["inspect", "--type", "container", "-f", "{{json .Config.Labels}}", containerDoBanco({ projetoBanco: projeto })]);
  if (r.status !== 0) return docker(["volume", "inspect", `${projeto}_dados`]).status === 0 ? { motor: null, workspace: null } : null;
  let rotulos = {};
  try { rotulos = JSON.parse(r.stdout) ?? {}; } catch { /* sem rótulo que sirva: dono desconhecido */ }
  const arquivo = (nome) => String(rotulos[`com.docker.compose.project.${nome}`] ?? "").split(",")[0];
  const motor = arquivo("config_files").match(/^(.+)[\\/]ops[\\/]comum[\\/]banco[\\/]compose\.yml$/)?.[1] ?? null;
  const env = arquivo("environment_file");
  return { motor, workspace: env ? dirname(env) : null };
}

// O banco é de quem tem a senha, que fica no .env do workspace: com o workspace igual, o motor pode ser outro.
const bancoDeOutro = (dono, { motor, ws }) => (dono.workspace && existsSync(dono.workspace) ? !mesmaPasta(dono.workspace, ws) : deOutro(dono.motor, motor));

// Lança se o banco com o nome de `nomesDe` é de outra instalação ou, instalando, se este workspace não tem a senha dele.
export function exigirBancoDaqui(nomesDe, { motor, ws, donoDoBanco, instalando = false }) {
  const { projetoBanco } = lerCliente(nomesDe);
  const dono = donoDoBanco(projetoBanco);
  if (!dono) return;
  if (bancoDeOutro(dono, { motor, ws })) recusar(`o banco ${projetoBanco}`, dono, instalando ? COMO_INSTALAR : DESINSTALE_POR_LA);
  const { BRAIN_DB_SENHA, BRAIN_DB_URL } = lerVariaveis(ws);
  if (instalando && !BRAIN_DB_SENHA && !BRAIN_DB_URL) {
    throw new Error(`já existe um banco ${projetoBanco}, de uma instalação anterior, e este workspace não tem a senha dele. Não mexi em nada. Instale no workspace de antes (--workspace <pasta>) ou, se não precisa mais desses dados, apague com docker rm -f ${containerDoBanco({ projetoBanco })} e docker volume rm ${projetoBanco}_dados`);
  }
}
