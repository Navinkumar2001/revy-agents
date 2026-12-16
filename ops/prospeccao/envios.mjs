// A fila de envio (prospeccao_envios). Só grava linhas: quem manda de verdade é o serviço (despacho.mjs).
import { erro } from "../comum/util.mjs";
import { TIPOS_ENVIO } from "./etapas.mjs";

const iso = (d) => (d == null ? null : new Date(d).toISOString());
const CAMPOS = {
  estado: "estado", motivo: "motivo", data: "data", texto: "texto", modelo: "modelo", confirmado: "confirmado",
  enviadoEm: "enviado_em", pendencia: "pendencia", imagem: "imagem", variacao: "variacao", msgId: "msg_id",
  aprovado: "aprovado", ate: "ate", rodada: "rodada", ateMensagem: "ate_mensagem",
};

const lido = (r) => ({
  id: Number(r.id), agente: r.agente, canal: r.canal, lead: r.lead === null ? null : Number(r.lead), tipo: r.tipo,
  modelo: r.modelo, texto: r.texto, nicho: r.nicho, rodada: r.rodada === null ? null : Number(r.rodada),
  ateMensagem: r.ate_mensagem === null ? null : Number(r.ate_mensagem), estado: r.estado, motivo: r.motivo,
  data: r.data, confirmado: r.confirmado, criado: iso(r.criado), enviadoEm: iso(r.enviado_em),
  pendencia: r.pendencia === null ? null : Number(r.pendencia), imagem: r.imagem, variacao: r.variacao,
  msgId: r.msg_id, aprovado: r.aprovado, ate: iso(r.ate),
});

export async function enfileirar(banco, { agente, canal, lead, tipo, modelo = null, texto = null, nicho = null, rodada = null, ateMensagem = null, imagem = null, ate = null }) {
  if (!TIPOS_ENVIO.includes(tipo)) throw erro(400, "O tipo do envio é inválido.");
  try {
    const { rows } = await banco.consultar(
      `insert into prospeccao_envios (agente, canal, lead, tipo, modelo, texto, nicho, rodada, ate_mensagem, imagem, ate)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
      [agente, canal, lead, tipo, modelo, texto, nicho, rodada, ateMensagem, imagem, ate],
    );
    return Number(rows[0].id);
  } catch (e) {
    // O índice único parcial (lead, tipo) é a trava: o segundo de dois pedidos juntos cai aqui.
    if (e.code === "23505") throw erro(409, "Esse envio já está na fila.");
    throw e;
  }
}

/** O próximo da fila: resposta, depois segunda, depois o resto por `criado`. Só o que a espera já liberou.
 *  `soRespostas` (agente pausado) devolve apenas resposta e segunda. O frio de lead cujo nicho não está ativo
 *  fica na fila, parado, até o nicho voltar: resposta e segunda passam sempre. */
export async function proximoNaFila(banco, agente, { soRespostas = false, agora = new Date() } = {}) {
  const { rows } = await banco.consultar(
    `select * from prospeccao_envios
     where agente = $1 and estado = 'na-fila' and (ate is null or ate <= $2)
       and (not $3 or tipo in ('resposta', 'segunda'))
       and (tipo in ('resposta', 'segunda') or not exists (
         select 1 from prospeccao_leads l join prospeccao_nichos n on n.agente = l.agente and n.slug = l.nicho
         where l.id = prospeccao_envios.lead and n.estado <> 'ativo'))
     order by case tipo when 'resposta' then 0 when 'segunda' then 1 else 2 end, criado, id
     limit 1`,
    [agente, agora, soRespostas],
  );
  return rows[0] ? lido(rows[0]) : null;
}

export async function marcarEnvio(banco, id, campos) {
  const sets = [];
  const valores = [id];
  for (const [campo, v] of Object.entries(campos)) {
    if (!CAMPOS[campo]) throw erro(400, "Campo de envio desconhecido.");
    valores.push(v);
    sets.push(`${CAMPOS[campo]} = $${valores.length}`);
  }
  if (!sets.length) return;
  const { rowCount } = await banco.consultar(`update prospeccao_envios set ${sets.join(", ")} where id = $1`, valores);
  if (!rowCount) throw erro(404, "Envio não encontrado.");
}

/** Os `na-fila` e `ensaio` do lead viram `recusado`; as pendências de ensaio deles fecham. Não toca `enviado`. */
export async function cancelarDoLead(banco, lead, motivo) {
  const { rows } = await banco.consultar(
    `update prospeccao_envios set estado = 'recusado', motivo = $2 where lead = $1 and estado in ('na-fila', 'ensaio')
     returning id, pendencia`, [lead, motivo]);
  const pendencias = rows.map((r) => r.pendencia).filter((p) => p !== null);
  if (pendencias.length) {
    await banco.consultar(
      "update prospeccao_pendencias set estado = 'recusada', decidida = now(), decidida_por = 'sistema' where id = any($1::bigint[]) and estado = 'aberta'",
      [pendencias]);
  }
  return rows.length;
}
