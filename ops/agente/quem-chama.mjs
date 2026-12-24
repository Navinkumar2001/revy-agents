// Quem chamou uma tool do brain, no gateway. O MCP do brain é um processo por pessoa, dividido entre a Revy e os agentes dela,
// e só o plugin sabe de que entrada e de que sessão vem a chamada. Ele põe um selo nos params, por cima do que o modelo mandar,
// assinado com uma chave de estado/ que agente nenhum do gateway lê: com o plugin fora do ar, selo inventado não vale nada.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { quemEspera } from "./delegacao.mjs";
import { agenteDaEntrada, pessoaDaEntrada } from "./agentes.mjs";

export const CAMPO = "_quem";
const DO_BRAIN = /^brain(?:_[a-z0-9-]+)?__(.+)$/;
export const toolDoBrain = (toolName) => DO_BRAIN.exec(String(toolName ?? ""))?.[1] ?? null;

const arquivoDaChave = (raiz) => join(raiz, "estado", "quem-chama.chave");
function chaveDe(raiz, { criar = false } = {}) {
  const arquivo = arquivoDaChave(raiz);
  if (criar) {
    mkdirSync(dirname(arquivo), { recursive: true });
    try { writeFileSync(arquivo, randomBytes(32).toString("hex"), { flag: "wx", mode: 0o600 }); } catch (e) { if (e.code !== "EEXIST") throw e; }
  }
  const chave = readFileSync(arquivo, "utf8");
  if (!/^[0-9a-f]{64}$/.test(chave)) throw new Error("chave de quem chama pela metade");
  return chave;
}
const assinar = (chave, corpo) => createHmac("sha256", chave).update(corpo).digest("base64url");

// Sem hora: a mesma chamada repetida tem os mesmos params, e é assim que o gateway percebe o modelo em círculos.
export function selar(raiz, params, { entrada, sessao, tool }) {
  const corpo = Buffer.from(JSON.stringify([entrada ?? null, sessao ?? null, tool])).toString("base64url");
  return { ...params, [CAMPO]: `${corpo}.${assinar(chaveDe(raiz, { criar: true }), corpo)}` };
}

// A corrente inteira do pedido, de quem começou até quem chamou a tool. Selo torto, de outra pessoa, de outra tool, ou pedido
// de outro agente que já não dá para conferir: [] (ninguém), e quem recebe fecha.
export function quemChamou(raiz, selo, { pessoa, tool }) {
  try {
    const [corpo, assinatura] = String(selo ?? "").split("."), certa = assinar(chaveDe(raiz), corpo);
    if (!assinatura || assinatura.length !== certa.length || !timingSafeEqual(Buffer.from(assinatura), Buffer.from(certa))) return [];
    const [entrada, sessao, daTool] = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8"));
    if (typeof entrada !== "string" || pessoaDaEntrada(entrada) !== pessoa || daTool !== tool) return [];
    const esperando = quemEspera(raiz, entrada, sessao);
    return esperando ? [...esperando, agenteDaEntrada(entrada)] : [];
  } catch { return []; }
}
