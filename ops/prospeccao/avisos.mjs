// Avisos do sino: um aberto por lead e tipo. O Telegram reaproveita ./aviso-telegram.mjs.
import { erro } from "../comum/util.mjs";

export { avisarDoAgente, avisarNoTelegram } from "./aviso-telegram.mjs";

export const TIPOS_DE_AVISO = ["respondeu", "esperando", "desistiu", "sem-print", "sem-link", "desconectado", "nao-enviado", "respostas-paradas", "respostas-sem-modelo", "molde-ruim"];

const FRASES = {
  respondeu: (n) => `${n} respondeu.`,
  esperando: (n) => `${n} está esperando você.`,
  desistiu: (n) => `Não consegui responder ${n} sozinho.`,
  "nao-enviado": (n) => `Não enviei a mensagem para ${n}.`,
  "sem-print": (n) => `${n} está sem print.`,
  "sem-link": (n) => `O nicho de ${n} está sem link.`,
  "respostas-paradas": () => "As respostas automáticas estão paradas. Confira o painel.",
  "respostas-sem-modelo": () => "As respostas automáticas precisam do modelo DeepSeek no Configurar.",
  "molde-ruim": () => "O molde de prévia de um nicho não passou na conferência. Confira o nicho no Configurar.",
  desconectado: () => "O WhatsApp da prospecção desconectou.",
};

/** Frase fixa por tipo. `nomeExibicao` já passou por `limparNome`; nada de telefone nem de texto de lead. */
export function textoDoAviso(tipo, { nomeExibicao } = {}) {
  if (!FRASES[tipo]) throw erro(400, "O tipo do aviso é inválido.");
  return FRASES[tipo](nomeExibicao || "O lead");
}

const lido = (r) => ({
  id: Number(r.id), agente: r.agente, lead: r.lead === null ? null : Number(r.lead), tipo: r.tipo,
  criado: r.criado.toISOString(), atualizado: r.atualizado.toISOString(),
  visto: r.visto?.toISOString() ?? null, vistoPor: r.visto_por,
});

// O aviso `esperando` vale enquanto o lead espera o dono. Lead atendido (saiu de "Esperando você") ou que voltou a esperar
// depois do aviso aberto (passagem nova) fecha o aviso velho: o sino tira o item sozinho, e a passagem nova abre outro e
// avisa de novo. `desde` ilegível (lead importado) conta como antigo: o aviso fica.
const DESDE = "case when l.aguardando_dono->>'desde' ~ '^\\d{4}-\\d{2}-\\d{2}T' then (l.aguardando_dono->>'desde')::timestamptz else '-infinity'::timestamptz end";
async function fecharAtendidos(banco, { agente = null, lead = null } = {}) {
  await banco.consultar(
    `update prospeccao_avisos a set visto = now(), visto_por = 'sistema'
     where a.tipo = 'esperando' and a.visto is null and a.lead is not null and ($1::text is null or a.agente = $1) and ($2::bigint is null or a.lead = $2)
       and not exists (select 1 from prospeccao_leads l where l.id = a.lead and l.aguardando_dono is not null and ${DESDE} <= a.criado)`,
    [agente, lead],
  );
}

/** Abre o aviso do lead e tipo, ou renova o que já está aberto. `novo` é true só quando abriu. */
export async function avisar(banco, { agente, lead = null, tipo, agora = new Date() }) {
  if (!TIPOS_DE_AVISO.includes(tipo)) throw erro(400, "O tipo do aviso é inválido.");
  if (tipo === "esperando" && lead !== null) await fecharAtendidos(banco, { lead });
  const alvo = lead === null ? "(agente, tipo) where visto is null and lead is null" : "(lead, tipo) where visto is null and lead is not null";
  const { rows } = await banco.consultar(
    `insert into prospeccao_avisos (agente, lead, tipo, criado, atualizado) values ($1, $2, $3, $4, $4)
     on conflict ${alvo} do update set atualizado = excluded.atualizado
     returning id, (xmax = 0) as novo`,
    [agente, lead, tipo, agora],
  );
  return { id: Number(rows[0].id), novo: rows[0].novo };
}

export async function listarAvisos(banco, { agente } = {}) {
  await fecharAtendidos(banco, { agente: agente ?? null });
  const { rows } = await banco.consultar(
    `select * from prospeccao_avisos where visto is null and ($1::text is null or agente = $1) order by atualizado desc, id desc`,
    [agente ?? null],
  );
  return rows.map(lido);
}

export async function marcarVisto(banco, id, por) {
  if (typeof por !== "string" || por === "") throw erro(400, "Falta dizer quem viu.");
  const { rowCount } = await banco.consultar(
    "update prospeccao_avisos set visto = now(), visto_por = $2 where id = $1 and visto is null", [id, por]);
  if (!rowCount) throw erro(404, "Aviso não encontrado.");
}
