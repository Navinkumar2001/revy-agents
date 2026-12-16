// Execuções do agente de Prospecção (prospeccao_rodadas), só a parte do token. Uma execução nasce `rodando` e leva um token
// que o MCP usa na rota de loopback; o banco guarda só o hash, e o token morre quando a execução fecha. A fila e os outros
// tipos vêm na entrega 2a.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { erro } from "../comum/util.mjs";

const TIPOS = ["pedido", "respostas", "construtor"];
const FINS = ["pronta", "interrompida", "falhou"];
// O `claude` do chat morre aos 30 min (tempoMax de execucao.mjs `rodar`); o token não vale além disso, com 1 min de folga.
export const VALIDADE_DO_TOKEN_MS = 31 * 60_000;

export const novoToken = () => randomBytes(32).toString("base64url");
const hashDe = (token) => createHash("sha256").update(token).digest("hex");

/** Abre uma execução já `rodando`. Segundo pedido do mesmo agente: 409 (índice único prospeccao_rodadas_um_pedido). */
export async function abrirExecucao(banco, { agente, conversa = null, tipo = "pedido", pessoa = null }) {
  if (!TIPOS.includes(tipo)) throw erro(400, "O tipo da execução é inválido.");
  const token = novoToken();
  // Execução do agente que passou do teto de idade e continua `rodando` (o fechamento falhou): fecha antes, senão o 409 não sai nunca.
  await banco.consultar(
    "update prospeccao_rodadas set estado = 'interrompida', fim = now(), token_hash = null where agente = $1 and estado = 'rodando' and inicio <= now() - ($2::bigint * interval '1 millisecond')",
    [agente, VALIDADE_DO_TOKEN_MS]);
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

/** Fecha a execução e apaga o hash: dali em diante o token não vale mais. Estado fora da lista fecha como `interrompida`
 *  (num `finally` lançar deixaria a execução aberta). Devolve se fechou. */
export async function fecharExecucao(banco, id, estado = "pronta") {
  const fim = FINS.includes(estado) ? estado : "interrompida";
  const { rowCount } = await banco.consultar(
    "update prospeccao_rodadas set estado = $2, fim = now(), token_hash = null where id = $1 and estado = 'rodando'", [id, fim]);
  return rowCount > 0;
}

/** Na subida do painel: o que ficou `rodando` morreu com o processo anterior. Fecha como `interrompida` e apaga o hash. */
export async function recuperarExecucoes(banco) {
  const { rowCount } = await banco.consultar(
    "update prospeccao_rodadas set estado = 'interrompida', fim = now(), token_hash = null where estado = 'rodando'");
  return rowCount;
}

/** A execução do token, `{ id, agente, tipo, pessoa }`, ou null: id torto, token errado ou execução que não está `rodando`. */
export async function conferirToken(banco, id, token) {
  if (typeof token !== "string" || token === "" || token.length > 200 || !/^\d{1,15}$/.test(String(id))) return null;
  const { rows: [r] } = await banco.consultar(
    "select id, agente, tipo, pessoa, token_hash from prospeccao_rodadas where id = $1 and estado = 'rodando' and token_hash is not null and inicio > now() - ($2::bigint * interval '1 millisecond')", [Number(id), VALIDADE_DO_TOKEN_MS]);
  if (!r) return null;
  const certo = Buffer.from(r.token_hash, "hex"), dado = Buffer.from(hashDe(token), "hex");
  if (certo.length !== dado.length || !timingSafeEqual(certo, dado)) return null;
  return { id: Number(r.id), agente: r.agente, tipo: r.tipo, pessoa: r.pessoa };
}
