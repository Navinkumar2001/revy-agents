// Execuções do agente de Prospecção (prospeccao_rodadas), só a parte do token. Uma execução nasce `rodando` e leva um token
// que o MCP usa na rota de loopback; o banco guarda só o hash, e o token morre quando a execução fecha. A fila e os outros
// tipos vêm na entrega 2a.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { erro } from "../comum/util.mjs";
import { TEMPO_MAX_DO_TURNO_MS } from "../claude-code/tempo-do-turno.mjs";

const TIPOS = ["pedido", "respostas", "construtor"];
const FINS = ["pronta", "interrompida", "falhou"];
// O token não vale além da vida do `claude` que o leva, com 1 min de folga. Rodada (respostas): o executor corta aos 25 min.
// Chat do dono (`pedido`): o teto do turno do chat (tempo-do-turno.mjs, o tempoMax de `rodar`).
export const VALIDADE_DO_TOKEN_MS = 31 * 60_000;
export const VALIDADE_DO_CHAT_MS = TEMPO_MAX_DO_TURNO_MS + 60_000;
const VALIDADE_SQL = "(case when tipo = 'pedido' then $3 else $2 end)::bigint * interval '1 millisecond'";

export const novoToken = () => randomBytes(32).toString("base64url");
const hashDe = (token) => createHash("sha256").update(token).digest("hex");

/** Abre uma execução já `rodando`. Segundo pedido do mesmo agente: 409 (índice único prospeccao_rodadas_um_pedido). */
export async function abrirExecucao(banco, { agente, conversa = null, tipo = "pedido", pessoa = null }) {
  if (!TIPOS.includes(tipo)) throw erro(400, "O tipo da execução é inválido.");
  const token = novoToken();
  // Execução do agente que passou do teto de idade e continua `rodando` (o fechamento falhou): fecha antes, senão o 409 não sai nunca.
  await banco.consultar(
    `update prospeccao_rodadas set estado = 'interrompida', fim = now(), token_hash = null where agente = $1 and estado = 'rodando' and inicio <= now() - ${VALIDADE_SQL}`,
    [agente, VALIDADE_DO_TOKEN_MS, VALIDADE_DO_CHAT_MS]);
  try {
    const { rows } = await banco.consultar(
      "insert into prospeccao_rodadas (agente, pessoa, tipo, estado, conversa, token_hash, inicio) values ($1, $2, $3, 'rodando', $4, $5, now()) returning id",
      [agente, pessoa, tipo, conversa, hashDe(token)]);
    return { id: Number(rows[0].id), token };
  } catch (e) {
    if (e.code === "23505") throw erro(409, "Este agente está ocupado com outra conversa. Espere ele terminar e mande de novo.");
    throw e;
  }
}

/** Fecha a execução e apaga o hash: dali em diante o token não vale mais. Estado fora da lista fecha como `interrompida`
 *  (num `finally` lançar deixaria a execução aberta). Devolve se fechou. */
export async function fecharExecucao(banco, id, estado = "pronta", motivo = null) {
  const fim = FINS.includes(estado) ? estado : "interrompida";
  const { rowCount } = await banco.consultar(
    "update prospeccao_rodadas set estado = $2, fim = now(), token_hash = null, erro = coalesce($3, erro) where id = $1 and estado = 'rodando'", [id, fim, motivo]);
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
    `select id, agente, tipo, pessoa, token_hash from prospeccao_rodadas where id = $1 and estado = 'rodando' and token_hash is not null and inicio > now() - ${VALIDADE_SQL}`, [Number(id), VALIDADE_DO_TOKEN_MS, VALIDADE_DO_CHAT_MS]);
  if (!r) return null;
  const certo = Buffer.from(r.token_hash, "hex"), dado = Buffer.from(hashDe(token), "hex");
  if (certo.length !== dado.length || !timingSafeEqual(certo, dado)) return null;
  return { id: Number(r.id), agente: r.agente, tipo: r.tipo, pessoa: r.pessoa };
}

export const CANAL_DA_RODADA = "prospeccao_rodada";
const MAX_LOTE = 50;

/** O lote da rodada de respostas: `[{ lead, jid, ateMensagem }]`. Só o que o executor e o prompt precisam; nenhum texto de lead. */
function validarLote(lote) {
  if (!Array.isArray(lote) || lote.length < 1 || lote.length > MAX_LOTE) throw erro(400, "O lote da rodada deve ter de 1 a 50 leads.");
  return lote.map((l) => {
    if (!Number.isSafeInteger(l?.lead) || l.lead < 1 || typeof l.jid !== "string" || l.jid === "" || l.jid.length > 100 || !Number.isFinite(l.ateMensagem)) throw erro(400, "Item inválido no lote da rodada.");
    return { lead: l.lead, jid: l.jid, ateMensagem: l.ateMensagem };
  });
}

/**
 * Grava a rodada `respostas` na fila (o lote vai em `jids`) e acorda o painel com NOTIFY, na mesma transação do insert.
 * Uma só aberta (`na-fila` ou `rodando`) por agente: a segunda dá 409.
 */
export async function pedirRespostas(banco, { agente, lote }) {
  const itens = validarLote(lote);
  const trabalho = async (q) => {
    let rows;
    try {
      ({ rows } = await q(
      `insert into prospeccao_rodadas (agente, tipo, estado, jids) select $1, 'respostas', 'na-fila', $2::jsonb
       where not exists (select 1 from prospeccao_rodadas where agente = $1 and tipo = 'respostas' and estado in ('na-fila', 'rodando')) returning id`,
      [agente, JSON.stringify(itens)]));
    } catch (e) { if (e.code === "23505") throw erro(409, "Já há uma rodada de respostas aberta."); throw e; }
    if (!rows[0]) throw erro(409, "Já há uma rodada de respostas aberta.");
    await q("select pg_notify($1, $2)", [CANAL_DA_RODADA, String(rows[0].id)]);
    return { rodada: Number(rows[0].id) };
  };
  return banco.transacao ? banco.transacao(trabalho) : trabalho((sql, v) => banco.consultar(sql, v));
}

/**
 * Pega a rodada `respostas` mais antiga na fila (`for update skip locked`: dois painéis não pegam a mesma) e a põe `rodando` com
 * token novo. `{ id, agente, lote, token }` ou null. Quem chama já tem a vaga do claude: sem rodada, solta.
 */
export async function pegarRodada(banco) {
  const token = novoToken();
  const pegou = await banco.transacao(async (q) => {
    const { rows: [r] } = await q("select id, agente, jids from prospeccao_rodadas where tipo = 'respostas' and estado = 'na-fila' order by id for update skip locked limit 1");
    if (!r) return null;
    await q("update prospeccao_rodadas set estado = 'rodando', inicio = now(), token_hash = $2 where id = $1", [r.id, hashDe(token)]);
    return r;
  });
  return pegou ? { id: Number(pegou.id), agente: pegou.agente, lote: pegou.jids ?? [], token } : null;
}

/** A rodada como o serviço acompanha: estado e lote. null se não existe. */
export async function lerRodada(banco, id) {
  const { rows: [r] } = await banco.consultar("select id, agente, tipo, estado, jids from prospeccao_rodadas where id = $1", [id]);
  return r ? { id: Number(r.id), agente: r.agente, tipo: r.tipo, estado: r.estado, lote: r.jids ?? [] } : null;
}
