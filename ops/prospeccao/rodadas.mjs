// Execuções do agente de Prospecção (prospeccao_rodadas), só a parte do token. Uma execução nasce `rodando` e leva um token
// que o MCP usa na rota de loopback; o banco guarda só o hash, e o token morre quando a execução fecha. A fila e os outros
// tipos vêm na entrega 2a.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { erro } from "../comum/util.mjs";

const TIPOS = ["pedido", "respostas", "construtor"];
const FINS = ["pronta", "interrompida", "falhou"];

export const novoToken = () => randomBytes(32).toString("base64url");
const hashDe = (token) => createHash("sha256").update(token).digest("hex");

/** Abre uma execução já `rodando`. Segundo pedido do mesmo agente: 409 (índice único prospeccao_rodadas_um_pedido). */
export async function abrirExecucao(banco, { agente, conversa = null, tipo = "pedido", pessoa = null }) {
  if (!TIPOS.includes(tipo)) throw erro(400, "O tipo da execução é inválido.");
  const token = novoToken();
  try {
    const { rows } = await banco.consultar(
      "insert into prospeccao_rodadas (agente, pessoa, tipo, estado, conversa, token_hash, inicio) values ($1, $2, $3, 'rodando', $4, $5, now()) returning id",
      [agente, pessoa, tipo, conversa, hashDe(token)]);
    return { id: Number(rows[0].id), token };
  } catch (e) {
    if (e.code === "23505") throw erro(409, "Espere a resposta anterior.");
    throw e;
  }
}

/** Fecha a execução e apaga o hash: dali em diante o token não vale mais. Devolve se fechou. */
export async function fecharExecucao(banco, id, estado = "pronta") {
  if (!FINS.includes(estado)) throw erro(400, "O estado final da execução é inválido.");
  const { rowCount } = await banco.consultar(
    "update prospeccao_rodadas set estado = $2, fim = now(), token_hash = null where id = $1 and estado = 'rodando'", [id, estado]);
  return rowCount > 0;
}

/** A execução do token, `{ id, agente, tipo, pessoa }`, ou null: id torto, token errado ou execução que não está `rodando`. */
export async function conferirToken(banco, id, token) {
  if (typeof token !== "string" || token === "" || token.length > 200 || !/^\d{1,15}$/.test(String(id))) return null;
  const { rows: [r] } = await banco.consultar(
    "select id, agente, tipo, pessoa, token_hash from prospeccao_rodadas where id = $1 and estado = 'rodando' and token_hash is not null", [Number(id)]);
  if (!r) return null;
  const certo = Buffer.from(r.token_hash, "hex"), dado = Buffer.from(hashDe(token), "hex");
  if (certo.length !== dado.length || !timingSafeEqual(certo, dado)) return null;
  return { id: Number(r.id), agente: r.agente, tipo: r.tipo, pessoa: r.pessoa };
}
