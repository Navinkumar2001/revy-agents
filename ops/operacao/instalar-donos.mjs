// De quem são os nomes de uma instalação local: a pasta ~/.openclaw-<perfil>, os serviços e o banco. Os workspaces saem do
// mesmo modelo, com os mesmos nomes, e duas instalações no mesmo computador usariam a mesma pasta, os mesmos serviços e o
// mesmo volume: uma derrubaria a outra, e desinstalar uma apagaria os dados da outra. Aqui só se lê, e só é daqui o que se
// prova: dono que não dá para saber não é daqui nem de outra, e quem apaga deixa no lugar.
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { containerDoBanco, lerCliente } from "../comum/cliente.mjs";
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { lerInstalacao } from "../comum/raizes.mjs";
import { lerJson } from "../comum/util.mjs";
import { ABRA_O_DOCKER, ultimaLinha } from "./instalar-comum.mjs";
import { NOMES_DA_INSTALACAO, NOMES_PROPRIOS, nomesEscritos } from "./instalar-workspace.mjs";

const TETO_DOCKER_MS = 15_000;
const DESINSTALE_POR_LA = "Desinstale por lá";
const COMO_INSTALAR = `Use ${NOMES_PROPRIOS} neste workspace, ou desinstale a outra e apague os dados dela: node ops/operacao/instalar.mjs --desinstalar --apagar-dados, na pasta do motor dela`;

// O caminho sem link, junção nem nome curto do Windows. Do que ainda não existe, vale o da pasta de cima que existe.
export function caminhoReal(p) {
  const inteiro = resolve(p);
  try { return realpathSync.native(inteiro); } catch { return dirname(inteiro) === inteiro ? inteiro : join(caminhoReal(dirname(inteiro)), basename(inteiro)); }
}
const dobrarCaixa = (p) => (process.platform === "linux" ? p : p.toLowerCase());

// `filho` é `pai` ou está dentro dele, pelo caminho real.
export function contem(pai, filho) {
  const rel = relative(dobrarCaixa(caminhoReal(pai)), dobrarCaixa(caminhoReal(filho)));
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}
const mesmaPasta = (a, b) => dobrarCaixa(caminhoReal(a)) === dobrarCaixa(caminhoReal(b));

// ~/.openclaw-<perfil>. Nunca outra pasta, seja qual for o texto do perfil.
export function pastaDoPerfil(casa, perfil) {
  const nome = `.openclaw-${perfil}`;
  const pasta = join(resolve(casa), nome);
  if (dirname(pasta) !== resolve(casa) || basename(pasta) !== nome) throw new Error(`perfil inválido: ${perfil}`);
  return pasta;
}

// Lança se a pasta do perfil está dentro do workspace ou do motor, ou um deles dentro dela: apagar uma levaria a outra.
export function exigirPastasSeparadas(pasta, { motor, ws, instalando = false }) {
  for (const [oQue, outra, saida] of [["o workspace", ws, "Use outra pasta de workspace (--workspace <pasta>)"], ["o motor", motor, "Ponha o motor em outra pasta"]]) {
    if (!contem(pasta, outra) && !contem(outra, pasta)) continue;
    throw new Error(`${oQue} (${outra}) e a pasta do OpenClaw (${pasta}) estão um dentro do outro: desinstalar apagaria os dois. Não mexi em nada. ${instalando ? saida : "Apague à mão o que for do brain"}`);
  }
}

// Onde o macOS e o Linux montam disco externo e de rede.
const MONTAGEM = /^(\/Volumes\/[^/]+|\/mnt\/[^/]+|\/media\/[^/]+\/[^/]+|\/run\/media\/[^/]+\/[^/]+)/;

// Disco desligado ou de rede fora do ar, ou pasta que o sistema não deixa olhar: não dá para dizer se a pasta existe.
export function foraDeAlcance(pasta) {
  try {
    statSync(pasta);
    return false;
  } catch (e) {
    if (e.code !== "ENOENT" && e.code !== "ENOTDIR") return true;
    return !existsSync(resolve(pasta).match(MONTAGEM)?.[1] ?? parse(resolve(pasta)).root);
  }
}

// De quem é o caminho que uma config, um serviço ou um container aponta: "daqui", "outra", "sumiu" (o motor ou o workspace
// mudou de lugar ou foi apagado), "fora" (fora de alcance) ou null sem caminho.
function deQuem(pasta, daqui) {
  if (!pasta) return null;
  if (mesmaPasta(pasta, daqui)) return "daqui";
  if (existsSync(pasta)) return "outra";
  return foraDeAlcance(pasta) ? "fora" : "sumiu";
}

// Lança se o cliente.json em `nomesDe` não tem os nomes anotados na instalação: com outro nome, o que foi instalado ficaria
// para trás e o que é de outro brain seria atingido. Instalação sem nomes anotados passa, e nada dela se prova por eles.
export function exigirNomesGravados(instalacao, nomesDe, { ws, campos = NOMES_DA_INSTALACAO, depois = "rode de novo" }) {
  if (!temNomesGravados(instalacao)) return;
  const agora = nomesEscritos(nomesDe);
  const mudaram = campos.filter((campo) => instalacao[campo] !== agora[campo]);
  if (!mudaram.length) return;
  const diferencas = mudaram.map((campo) => `${campo} era ${JSON.stringify(instalacao[campo]) ?? "vazio"} e agora ${agora[campo] === undefined ? "falta ou não vale" : `é ${JSON.stringify(agora[campo])}`}`);
  const conserto = mudaram.map((campo) => (instalacao[campo] === undefined ? `tire "${campo}"` : `ponha "${campo}": ${JSON.stringify(instalacao[campo])}`));
  throw new Error(`os nomes em ${join(ws, "config", "cliente.json")} não são os desta instalação: ${diferencas.join("; ")}. Não mexi em nada. Nesse arquivo, ${conserto.join(", ")} e ${depois}`);
}

export const temNomesGravados = (instalacao) => NOMES_DA_INSTALACAO.some((campo) => instalacao?.[campo] !== undefined);

function recusar(oQue, { motor, workspace }, saida) {
  const ws = workspace ?? lerInstalacao({ motor })?.workspace;
  throw new Error(`${oQue} é de outra instalação deste computador (${[ws && `workspace ${ws}`, motor && `motor ${resolve(motor)}`].filter(Boolean).join(", ")}). Não mexi em nada. ${saida}`);
}

const recusarFora = (oQue, pasta) => {
  throw new Error(`${oQue} aponta para ${pasta}, num disco que não responde: não dá para saber de quem é. Não mexi em nada. Ligue o disco e rode de novo`);
};

// A pasta do perfil e de quem ela é: null se não existe, senão { dono, motor, config }. `dono` é o do deQuem, ou
// "desconhecido" se a config não aponta o motor de um brain. O gateway.sh grava nela o caminho do plugin, que fica no motor
// de quem usa o perfil.
export function donoDoPerfil(pasta, { motor }) {
  if (!existsSync(pasta)) return null;
  const FIM = "/ops/agente/plugin";
  const arquivo = join(pasta, "openclaw.json");
  const dado = lerJson(arquivo);
  const caminhos = dado?.plugins?.load?.paths;
  const doPerfil = (Array.isArray(caminhos) ? caminhos : []).find((p) => typeof p === "string" && p.endsWith(FIM))?.slice(0, -FIM.length) ?? null;
  return { dono: deQuem(doPerfil, motor) ?? "desconhecido", motor: doPerfil, config: dado ? "lida" : existsSync(arquivo) ? "ilegível" : "falta" };
}

// Instalar grava a config na pasta do perfil: a que já tem uma só serve se for daqui, ou de um motor que não existe mais.
// Config estragada de perfil que esta instalação já anotou também: o gateway a refaz.
function exigirPerfilLivre(pasta, achado, anotado) {
  if (achado.config === "falta" || ["daqui", "sumiu"].includes(achado.dono) || (anotado && achado.config === "ilegível")) return;
  if (achado.dono === "fora") recusarFora(pasta, achado.motor);
  throw new Error(`${pasta} já existe e não é desta instalação: pode ser de outro OpenClaw seu. Não mexi em nada. Use outro "perfil" no config/cliente.json deste workspace ou, se essa pasta não serve mais, mude o nome dela`);
}

// Lança se a pasta do perfil ou um serviço com os nomes de `nomesDe` (a pasta que tem o config/cliente.json) é de outra
// instalação. `registros` é o do servico.mjs. `instalando` troca o conselho do fim da frase e não aceita perfil sem dono.
export function exigirNomesDaqui(nomesDe, { motor, ws, casa, registros, instalando = false }) {
  const saida = instalando ? COMO_INSTALAR : DESINSTALE_POR_LA;
  const { perfil } = lerCliente(nomesDe);
  const pasta = perfil && pastaDoPerfil(casa, perfil);
  const achado = pasta && donoDoPerfil(pasta, { motor });
  if (pasta && instalando) exigirPastasSeparadas(pasta, { motor, ws, instalando });
  if (achado?.dono === "outra") recusar(pasta, { motor: achado.motor }, saida);
  if (achado && instalando) exigirPerfilLivre(pasta, achado, lerInstalacao({ motor })?.perfil === perfil);
  for (const r of registros({ raiz: nomesDe, casa })) {
    if (!r.motor && !r.workspace) throw new Error(`o serviço ${r.rotulo} já existe e não é de um brain. Não mexi em nada. ${saida}`);
    const donos = [[r.motor, deQuem(r.motor, motor)], [r.workspace, deQuem(r.workspace, ws)]];
    if (donos.some(([, dono]) => dono === "outra")) recusar(`o serviço ${r.rotulo}`, r, saida);
    const fora = donos.find(([, dono]) => dono === "fora");
    if (fora) recusarFora(`o serviço ${r.rotulo}`, fora[0]);
  }
}

// O banco que já existe com este nome: null se o Docker diz que não há, senão de qual motor e workspace o container subiu.
// Os dois são null só com o volume, sem container, e quando o Docker não responde (`semResposta`, com o que ele disse).
export function donoDoBancoNoDocker(projeto, { executar = spawnSync } = {}) {
  const docker = (args) => executar("docker", args, { encoding: "utf8", timeout: TETO_DOCKER_MS, windowsHide: true });
  const naoHa = (r) => r.status !== null && /no such (object|container|volume)/i.test(String(r.stderr ?? ""));
  const r = docker(["inspect", "--type", "container", "-f", "{{json .Config.Labels}}", containerDoBanco({ projetoBanco: projeto })]);
  if (r.status !== 0) {
    const volume = naoHa(r) ? docker(["volume", "inspect", `${projeto}_dados`]) : r;
    if (volume.status === 0) return { motor: null, workspace: null };
    return naoHa(volume) ? null : { motor: null, workspace: null, semResposta: ultimaLinha(volume) };
  }
  let rotulos = {};
  try { rotulos = JSON.parse(r.stdout) ?? {}; } catch { /* sem rótulo que sirva: dono desconhecido */ }
  const arquivo = (nome) => String(rotulos[`com.docker.compose.project.${nome}`] ?? "").split(",")[0];
  const motor = arquivo("config_files").match(/^(.+)[\\/]ops[\\/]comum[\\/]banco[\\/]compose\.yml$/)?.[1] ?? null;
  const env = arquivo("environment_file");
  return { motor, workspace: env ? dirname(env) : null };
}

// De quem é o banco que o `donoDoBanco` achou, como o deQuem, ou "desconhecido". Ele é de quem tem a senha, que fica no .env
// do workspace: com o workspace igual, o motor pode ser outro.
export function situacaoDoBanco(achado, { motor, ws }) {
  if (!achado) return null;
  const peloWs = deQuem(achado.workspace, ws);
  if (peloWs && peloWs !== "sumiu") return peloWs;
  const peloMotor = deQuem(achado.motor, motor);
  return peloMotor && peloMotor !== "sumiu" ? peloMotor : "desconhecido";
}

// Lança se o banco com o nome de `nomesDe` é de outra instalação ou, instalando, se não dá para saber de quem é ou este
// workspace não tem a senha dele. Devolve o que o `donoDoBanco` achou.
export function exigirBancoDaqui(nomesDe, { motor, ws, donoDoBanco, instalando = false }) {
  const { projetoBanco } = lerCliente(nomesDe);
  const achado = donoDoBanco(projetoBanco);
  if (!achado) return null;
  const dono = situacaoDoBanco(achado, { motor, ws });
  if (dono === "outra") recusar(`o banco ${projetoBanco}`, achado, instalando ? COMO_INSTALAR : DESINSTALE_POR_LA);
  if (!instalando) return achado;
  if (achado.semResposta) throw new Error(`não deu para ver se já existe um banco ${projetoBanco}: ${achado.semResposta}. Não mexi em nada; ${ABRA_O_DOCKER}`);
  if (dono === "fora") recusarFora(`o banco ${projetoBanco}`, achado.workspace ?? achado.motor);
  const { BRAIN_DB_SENHA, BRAIN_DB_URL } = lerVariaveis(ws);
  if (!BRAIN_DB_SENHA && !BRAIN_DB_URL) {
    throw new Error(`já existe um banco ${projetoBanco}, de uma instalação anterior, e este workspace não tem a senha dele. Não mexi em nada. Instale no workspace de antes (--workspace <pasta>) ou, se não precisa mais desses dados, apague com ${apagarBancoNaMao(projetoBanco)}`);
  }
  return achado;
}

export const apagarBancoNaMao = (projeto) => `docker rm -f ${containerDoBanco({ projetoBanco: projeto })} e docker volume rm ${projeto}_dados`;
