// Leads do agente de Prospecção no Postgres (prospeccao_leads e vizinhas). O lead sai em camelCase, no formato que
// ops/prospeccao/etapas.mjs espera: todo campo de data (`*Em`, `criado`, `atualizado`) é string ISO, nunca Date, porque
// as regras portadas comparam essas strings entre si (um Date contra uma string desliga a trava do follow-up sem erro).
// Toda função recebe primeiro qualquer `{ consultar }`: o banco de ops/comum/banco.mjs ou `{ consultar: q }` de uma
// transação já aberta.
import { erro } from "../comum/util.mjs";
import { PROSPECCAO_PADRAO } from "./config.mjs";
import { registrarEvento } from "./eventos.mjs";
import { COLUNAS, ETAPAS, colunaDoLead, devidoLembrete, enviosQueContamHoje, motivoSemFollowUp, tetoDoDia } from "./etapas.mjs";
import { chaveTelefone, normalizar } from "./regras.mjs";

// Campo do lead → coluna. `id`, `criado` e `atualizado` só se leem.
const CAMPOS = {
  agente: "agente", canal: "canal", placeId: "place_id", instagram: "instagram", telefone: "telefone",
  chaveTelefone: "chave_telefone", telefoneRepetido: "telefone_repetido", nicho: "nicho", nome: "nome",
  nomeExibicao: "nome_exibicao", artigo: "artigo", cidade: "cidade", categoria: "categoria", site: "site",
  endereco: "endereco", nota: "nota", avaliacoes: "avaliacoes", foto: "foto", grupo: "grupo", motivo: "motivo",
  etapa: "etapa", motivoPerda: "motivo_perda", precoAtual: "preco_atual", assumida: "assumida",
  aguardandoDono: "aguardando_dono", previa: "previa", print: "print",
  abordadaEm: "abordada_em", lembreteEm: "lembrete_em", followUpEm: "follow_up_em", exemploEm: "exemplo_em",
  printEm: "print_em", ultimaDelaEm: "ultima_dela_em", audioEm: "audio_em",
  respostaDe: "resposta_de", enviadasPelaIA: "enviadas_pela_ia", notas: "notas", importado: "importado",
};
const SO_LEITURA = new Set(["id", "criado", "atualizado"]);
const JSON_CAMPOS = new Set(["aguardandoDono", "previa", "print", "enviadasPelaIA"]);
const iso = (d) => (d == null ? null : new Date(d).toISOString());

function paraLead(r) {
  if (!r) return null;
  const l = { id: Number(r.id) };
  for (const [campo, coluna] of Object.entries(CAMPOS)) l[campo] = r[coluna];
  for (const campo of Object.keys(CAMPOS)) if (campo.endsWith("Em")) l[campo] = iso(l[campo]);
  l.nota = l.nota == null ? null : Number(l.nota);
  l.criado = iso(r.criado);
  l.atualizado = iso(r.atualizado);
  return l;
}

const valor = (campo, v) => (JSON_CAMPOS.has(campo) && v != null ? JSON.stringify(v) : v);

/** Mensagem do banco → formato de `conferir`/`devolver` (`{ de: 'eu'|'ela', texto, peloServidor }`). */
export const paraLeitura = (m) => ({ de: m.deMim ? "eu" : "ela", texto: m.texto, peloServidor: m.servidor != null });

/** Grava um lead novo e devolve o id, ou null se ele já existe (place_id, telefone ou Instagram). Não aborta a transação. */
export async function inserirLead(banco, lead) {
  const l = { ...lead };
  if (l.chaveTelefone === undefined) l.chaveTelefone = chaveTelefone(l.telefone);
  const colunas = [];
  const valores = [];
  for (const [campo, v] of Object.entries(l)) {
    if (v === undefined) continue;
    if (!CAMPOS[campo]) throw new Error(`campo do lead desconhecido: ${campo}`);
    colunas.push(CAMPOS[campo]);
    valores.push(valor(campo, v));
  }
  const { rows } = await banco.consultar(
    `insert into prospeccao_leads (${colunas.join(", ")}) values (${valores.map((_, i) => `$${i + 1}`).join(", ")})
     on conflict do nothing returning id`, valores);
  return rows[0] ? Number(rows[0].id) : null;
}

export async function lerLead(banco, id) {
  return paraLead((await banco.consultar("select * from prospeccao_leads where id = $1", [id])).rows[0]);
}

export async function listarLeads(banco, { agente, nicho, canal, etapas } = {}) {
  const onde = ["agente = $1"];
  const valores = [agente];
  if (nicho) { valores.push(nicho); onde.push(`nicho = $${valores.length}`); }
  if (canal) { valores.push(canal); onde.push(`canal = $${valores.length}`); }
  if (etapas?.length) { valores.push(etapas); onde.push(`etapa = any($${valores.length})`); }
  const { rows } = await banco.consultar(`select * from prospeccao_leads where ${onde.join(" and ")} order by id`, valores);
  return rows.map(paraLead);
}

// Sem `transacao`, o banco já é uma transação aberta (`{ consultar: q }`): roda nela.
const emTransacao = (banco, fazer) => (banco.transacao ? banco.transacao((q) => fazer({ consultar: q })) : fazer(banco));

/**
 * Trava o lead, aplica `fn` a ele (as funções de etapas.mjs) e grava só os campos que mudaram. Se `fn` lança, nada
 * é gravado. Telefone mudado leva junto a chave.
 */
export function mudarLead(banco, id, fn) {
  return emTransacao(banco, async (tx) => {
    const atual = paraLead((await tx.consultar("select * from prospeccao_leads where id = $1 for update", [id])).rows[0]);
    if (!atual) throw erro(404, "Lead não encontrado.");
    const lead = structuredClone(atual);
    await fn(lead);
    if (lead.telefone !== atual.telefone && lead.chaveTelefone === atual.chaveTelefone) lead.chaveTelefone = chaveTelefone(lead.telefone);
    const sets = [];
    const valores = [id];
    for (const [campo, v] of Object.entries(lead)) {
      const igual = JSON.stringify(v) === JSON.stringify(atual[campo]);
      if (SO_LEITURA.has(campo)) { if (!igual) throw new Error(`campo do lead só de leitura: ${campo}`); continue; }
      if (!CAMPOS[campo]) throw new Error(`campo do lead desconhecido: ${campo}`);
      if (igual) continue;
      valores.push(valor(campo, v ?? null));
      sets.push(`${CAMPOS[campo]} = $${valores.length}`);
    }
    if (!sets.length) return atual;
    const { rows } = await tx.consultar(
      `update prospeccao_leads set ${sets.join(", ")}, atualizado = now() where id = $1 returning *`, valores);
    const novo = paraLead(rows[0]);
    // A troca de etapa vai ao Trabalho do chat do agente, na mesma transação (desfeita junto).
    if (novo.etapa !== atual.etapa) {
      const dados = { de: atual.etapa, para: novo.etapa, ...(novo.etapa === "perdido" && novo.motivoPerda && { motivo: String(novo.motivoPerda).slice(0, 120) }) };
      await registrarEvento(tx, { agente: novo.agente, lead: novo.id, tipo: "etapa", dados });
    }
    return novo;
  });
}

/** Tudo que a Fila recusa como já visto, na instalação inteira: place_id, nome normalizado e `tel:<chave>`. */
export async function jaVistos(banco) {
  const { rows } = await banco.consultar("select place_id, nome, chave_telefone from prospeccao_leads");
  const vistos = new Set();
  for (const r of rows) {
    if (r.place_id) vistos.add(r.place_id);
    vistos.add(normalizar(r.nome));
    if (r.chave_telefone) vistos.add(`tel:${r.chave_telefone}`);
  }
  return vistos;
}

/** As `ultimas` mensagens das conversas do lead, da mais velha para a mais nova. */
export async function mensagensDoLead(banco, leadId, { ultimas = 100 } = {}) {
  const { rows } = await banco.consultar(
    `select m.de_mim, m.texto, m.ts, m.servidor from prospeccao_mensagens m
     join prospeccao_conversas c on c.id = m.conversa
     where c.lead = $1 order by m.ts desc, m.id desc limit $2`, [leadId, ultimas]);
  return rows.reverse().map((r) => ({ deMim: r.de_mim, texto: r.texto, ts: Number(r.ts), servidor: r.servidor }));
}

/** Envios que saíram (ou estão saindo) pelo canal, `{ data: 'AAAA-MM-DD' de SP, tipo }`. Sem canal = WhatsApp. */
export async function enviosDoAgente(banco, agente, canal) {
  const { rows } = await banco.consultar(
    `select data::text as data, tipo from prospeccao_envios
     where agente = $1 and coalesce(canal, 'whatsapp') = $2 and estado in ('enviado', 'enviando') and data is not null
     order by data, id`, [agente, canal]);
  return rows.map((r) => ({ data: r.data, tipo: r.tipo }));
}

/**
 * A faixa Hoje do Quadro. Teto e enviadas valem para o WhatsApp nesta entrega (a divisão por canal vem na 2a).
 * `dias` é o bloco `dias` da config (prazo do lembrete).
 */
export async function resumoDoAgente(banco, agente, { agora, ritmo = PROSPECCAO_PADRAO.ritmo, dias = PROSPECCAO_PADRAO.dias }) {
  const leads = await listarLeads(banco, { agente });
  // Lead de nicho que não está ativo não tem lembrete nem follow-up devido: o frio dele está parado.
  const { rows: semFrio } = await banco.consultar("select slug from prospeccao_nichos where agente = $1 and estado <> 'ativo'", [agente]);
  const parados = new Set(semFrio.map((r) => r.slug));
  const porEtapa = Object.fromEntries(ETAPAS.map((e) => [e, 0]));
  const porColuna = Object.fromEntries(COLUNAS.map((c) => [c.id, 0]));
  const devidos = { lembrete: 0, followUp: 0 };
  let aguardandoVoce = 0;
  for (const l of leads) {
    porEtapa[l.etapa]++;
    porColuna[colunaDoLead(l)]++;
    if (!parados.has(l.nicho) && devidoLembrete(l, agora, { canal: l.canal ?? "whatsapp", dias: dias.lembrete })) devidos.lembrete++;
    if (!parados.has(l.nicho) && !l.assumida && motivoSemFollowUp(l, agora) === null) devidos.followUp++;
    if (l.aguardandoDono) aguardandoVoce++;
  }
  const envios = await enviosDoAgente(banco, agente, "whatsapp");
  const { rows: [contas] } = await banco.consultar(
    `select
       (select count(*)::int from prospeccao_envios where agente = $1 and estado = 'na-fila') as fila,
       (select count(*)::int from prospeccao_conversas c join prospeccao_leads l on l.id = c.lead
         where c.agente = $1 and l.etapa <> 'perdido' and not l.assumida
           and (select m.de_mim from prospeccao_mensagens m where m.conversa = c.id order by m.ts desc, m.id desc limit 1) = false
       ) as respostas`, [agente]);
  return {
    porEtapa, porColuna,
    enviadasHoje: enviosQueContamHoje(envios, agora),
    teto: tetoDoDia(envios, agora, ritmo.whatsapp),
    filaDeEnvio: contas.fila,
    devidos,
    respostasEsperando: contas.respostas,
    aguardandoVoce,
  };
}
