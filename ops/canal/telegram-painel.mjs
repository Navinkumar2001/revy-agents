// O Telegram dos agentes que trabalham no painel. O chat do Desenvolvedor (esteira) e o da Prospecção rodam no Claude Code do
// painel, não no gateway (a mesma regra de ops/rotinas/no-chat.mjs). Quando o dono escreve ao bot de um deles, o gancho do plugin
// (ops/agente/plugin/index.js) entrega a mensagem ao painel por esta ponte, antes do modelo do gateway: o painel cria ou toca o
// card pelas mesmas rotas da tela (site/servidor/telegram-painel.mjs) ou roda o turno da Prospecção com as mesmas ferramentas.
// Quem não é o dono (colaborador) segue pelo gateway, como sempre. Com o painel fora do ar, a ponte devolve null e o gateway
// responde como antes.
//
// A ponte é uma rota de loopback do painel (/api/canal/telegram) com um token. O painel grava { porta, token } em
// estado/canal-interno.json (0600) quando abre a porta; o plugin lê a cada mensagem. estado/ fica fora do git e o agente não a lê.
import { randomBytes } from "node:crypto";
import { chmodSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REVY, agenteDaEntrada, lerAgentes, pessoaDaEntrada, tipoDoAgente } from "../agente/agentes.mjs";
import { moduloLigado } from "../comum/cliente.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";

export const ROTA_CANAL_TELEGRAM = "/api/canal/telegram";
export const LIMITE_CANAL = 16 * 1024;
const arquivoCanal = (raiz) => join(raiz, "estado", "canal-interno.json");

// O tipo de agente que trabalha no painel pelo Telegram, com o módulo dele ligado: "desenvolvedor", "prospeccao" ou null.
export function tipoNoPainel(raiz, agente) {
  const tipo = tipoDoAgente(agente);
  if (tipo === "desenvolvedor") return moduloLigado("desenvolvedor", raiz) ? tipo : null;
  if (tipo === "prospeccao") return moduloLigado("prospeccao", raiz) ? tipo : null;
  return null;
}

// A entrada do gateway (`pessoa--agente`) que vai ao painel: a pessoa é o dono e o agente trabalha no painel. Senão null.
// Lê o registro a cada chamada: trocar o tipo do agente ou o dono vale sem reiniciar.
export function entradaDoPainel(raiz, entrada) {
  if (typeof entrada !== "string" || !entrada.includes("--")) return null;
  const pessoa = pessoaDaEntrada(entrada), agente = agenteDaEntrada(entrada);
  if (agente === REVY) return null;
  try {
    if (lerPessoas(raiz)[pessoa]?.dono !== true) return null;
    const agentes = lerAgentes(raiz);
    if (!Object.hasOwn(agentes, agente)) return null;
    const tipo = tipoNoPainel(raiz, agentes[agente]);
    return tipo ? { pessoa, agente, tipo } : null;
  } catch {
    return null;
  }
}

/** O painel, ao abrir a porta: um token novo a cada subida. `host`: o endereço em que ele escuta (::1 vale; o resto, 127.0.0.1). */
export function abrirCanalInterno(raiz, porta, token = randomBytes(32).toString("base64url"), host = "127.0.0.1") {
  const arquivo = arquivoCanal(raiz);
  gravarAtomico(arquivo, JSON.stringify({ porta, token, ...(host === "::1" && { host: "::1" }) }) + "\n");
  if (process.platform !== "win32") { try { chmodSync(arquivo, 0o600); } catch { /* o arquivo ficou; só o modo não */ } }
  return token;
}

export function lerCanalInterno(raiz) {
  try {
    const d = JSON.parse(readFileSync(arquivoCanal(raiz), "utf8"));
    return Number.isInteger(d?.porta) && d.porta > 0 && d.porta < 65536 && typeof d.token === "string" && d.token.length >= 32 ? d : null;
  } catch {
    return null;
  }
}

const chamarPainel = async (canal, corpo, buscar, tempoMs) => {
  const r = await buscar(`http://${canal.host === "::1" ? "[::1]" : "127.0.0.1"}:${canal.porta}${ROTA_CANAL_TELEGRAM}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${canal.token}` },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(tempoMs),
  });
  return r.ok ? r.json().catch(() => null) : null;
};

/**
 * O lado do plugin: entrega a mensagem ao painel. Devolve { tratada, resposta?, manterProposta? } ou null (painel fora, token
 * velho, erro, ou a mensagem não é do painel): com null o gateway segue como antes. `proposta`: a proposta de card que o Dev fez
 * na resposta anterior (ops/canal/proposta-de-card.mjs); `manterProposta`: o painel perguntou qual card o "sim" quer dizer, e a
 * proposta vale para a próxima mensagem. Nunca lança.
 */
export async function entregarAoPainel({ raiz, entrada, texto, proposta = null, buscar = fetch, tempoMs = 25_000 }) {
  const canal = lerCanalInterno(raiz);
  if (!canal || typeof texto !== "string" || !texto.trim()) return null;
  try {
    const d = await chamarPainel(canal, { entrada, texto, ...(proposta && { proposta }) }, buscar, tempoMs);
    if (d?.tratada !== true) return null;
    return { tratada: true, ...(typeof d.resposta === "string" && d.resposta.trim() && { resposta: d.resposta }), ...(d.manterProposta === true && { manterProposta: true }) };
  } catch {
    return null;
  }
}

/** A nota do painel para o prompt do Dev na conversa solta (os cards andando). "" se o painel não responder. Nunca lança. */
export async function contextoDoPainel({ raiz, entrada, buscar = fetch, tempoMs = 3000 }) {
  const canal = lerCanalInterno(raiz);
  if (!canal) return "";
  try {
    const d = await chamarPainel(canal, { entrada, contexto: true }, buscar, tempoMs);
    return typeof d?.nota === "string" ? d.nota : "";
  } catch {
    return "";
  }
}
