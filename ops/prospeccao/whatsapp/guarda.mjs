// A guarda da sessão do WhatsApp da prospecção. O número é o do dono e a conta é a pessoal dele: só conversa de lead
// entra no banco. O resto (inclusive o histórico que vem ao parear) é descartado antes de qualquer insert, e nome de
// agenda nunca é gravado. Portado de antigo:lib/guarda.mjs e antigo:lib/privacidade.mjs, com o banco no lugar do JSON.
// A interface é a que `criarSessao` (ops/conexoes/whatsapp-pessoal/sessao.mjs) espera.
import { ehGrupo, ehLid, limparTexto, numeroDe } from "../../conexoes/whatsapp-pessoal/mensagens.mjs";
import { chaveTelefone, normalizar } from "../regras.mjs";

const MAX_POR_CONVERSA = 500;
const CACHE_MS = 60_000;

/** O lead da mensagem, ou null. `m` = { jid, telefone, nome, deMim }; `leads` = linhas de prospeccao_leads do agente. */
export function leadDaMensagem(leads, m) {
  const lista = leads ?? [];
  const t = chaveTelefone(m.telefone);
  if (t) return lista.find((l) => l.chave_telefone === t) ?? null;
  // Só jid @lid cai no nome (número estrangeiro sem chave não casa por pushName): só o nome que a loja mostra serve, e só na mensagem dela.
  if (!ehLid(m.jid) || m.deMim || !m.nome) return null;
  const nome = normalizar(m.nome);
  return lista.find((l) => [l.nome, l.nome_exibicao].some((n) => n && normalizar(n) === nome)) ?? null;
}

/** (leads) → (mensagem) → true se é de lead. Telefone com e sem o 9 extra do RS. */
export function filtroDaProspeccao(leads) {
  return (m) => leadDaMensagem(leads, m) !== null;
}

const idNumero = (v) => (v === null || v === undefined ? null : Number(v));

export function guardaDaProspeccao({ banco, agente, aoChegar = () => {}, aoMeu = () => {}, agora = Date.now }) {
  const q = (sql, v) => banco.consultar(sql, v);
  let cache = null;

  async function leads() {
    if (!cache || agora() - cache.em > CACHE_MS) {
      const { rows } = await q("select id, chave_telefone, nome, nome_exibicao from prospeccao_leads where agente = $1", [agente]);
      cache = { em: agora(), rows };
    }
    return cache.rows;
  }

  const conversaDe = async (jid) => (await q("select id, lead from prospeccao_conversas where agente = $1 and jid = $2", [agente, jid])).rows[0] ?? null;

  // A conversa de um lead guardada pelo lid passa para o número quando ele aparece. Conversa que não é de lead fica como está.
  async function juntar(_num, id, lid) {
    if (!lid || ehLid(id) || ehGrupo(id)) return;
    const velha = await conversaDe(lid);
    if (!velha || velha.lead === null) return;
    await banco.transacao(async (t) => {
      const nova = (await t("select id, lead from prospeccao_conversas where agente = $1 and jid = $2", [agente, id])).rows[0];
      if (!nova) {
        await t("update prospeccao_conversas set jid = $3, telefone = $4 where agente = $1 and jid = $2", [agente, lid, id, numeroDe(id)]);
        return;
      }
      await t(`insert into prospeccao_mensagens (conversa, msg_id, de_mim, texto, ts, ao_vivo, servidor)
        select $1, msg_id, de_mim, texto, ts, ao_vivo, servidor from prospeccao_mensagens where conversa = $2 on conflict do nothing`, [nova.id, velha.id]);
      await t("update prospeccao_conversas set lead = coalesce(lead, $2) where id = $1", [nova.id, velha.lead]);
      await t("delete from prospeccao_conversas where id = $1", [velha.id]);
    });
  }

  // Nome de agenda e de contato são do dono: nada daqui é gravado.
  const guardarContatos = async () => {};
  const guardarConversa = async () => {};

  async function guardarMensagens(num, lista, { aoVivo = false } = {}) {
    const lidos = await leads();
    const tocadas = new Set();
    for (const m of lista) {
      if (!m || m.grupo || ehGrupo(m.conversa?.id)) continue;
      const jid = m.conversa.id;
      if (m.conversa.lid) await juntar(num, jid, m.conversa.lid);
      let conversa = await conversaDe(jid), lead = conversa?.lead ?? null;
      if (!conversa) {
        lead = leadDaMensagem(lidos, { jid, telefone: ehLid(jid) ? null : numeroDe(jid), nome: m.apelido, deMim: m.deMim })?.id ?? null;
        if (lead === null) continue;
        await q(`insert into prospeccao_conversas (agente, jid, lead, telefone, nome) values ($1, $2, $3, $4, $5) on conflict (agente, jid) do nothing`,
          [agente, jid, lead, ehLid(jid) ? null : numeroDe(jid), m.deMim ? null : m.apelido ?? null]);
        conversa = await conversaDe(jid);
        lead = conversa.lead;
      }
      const { rowCount } = await q(`insert into prospeccao_mensagens (conversa, msg_id, de_mim, texto, ts, ao_vivo) values ($1, $2, $3, $4, $5, $6) on conflict (conversa, msg_id) do nothing`,
        [conversa.id, m.id, m.deMim, limparTexto(m.texto), m.quando, aoVivo]);
      if (!rowCount) continue;
      tocadas.add(conversa.id);
      if (!aoVivo) continue;
      const aviso = { conversa: idNumero(conversa.id), lead: idNumero(lead) };
      // Sem await: o despertar não pode segurar a fila de escrita da sessão. Falha some, sem texto nem telefone.
      try { Promise.resolve(m.deMim ? aoMeu({ ...aviso, ts: m.quando }) : aoChegar(aviso)).catch(() => {}); } catch { /* idem */ }
    }
    for (const id of tocadas) {
      await q(`delete from prospeccao_mensagens where conversa = $1 and id not in (select id from prospeccao_mensagens where conversa = $1 order by ts desc, id desc limit $2)`, [id, MAX_POR_CONVERSA]);
    }
  }

  // Editada do outro lado: troca o texto. Apagada não apaga: fica o registro do que ela mandou.
  async function mudarMensagem(_num, m) {
    if (m.acao !== "editar") return 0;
    const jids = [m.conversa?.id, m.conversa?.lid].filter(Boolean);
    return (await q(`update prospeccao_mensagens set texto = $4 where msg_id = $3 and de_mim = $5
      and conversa in (select id from prospeccao_conversas where agente = $1 and jid = any($2))`, [agente, jids, m.id, limparTexto(m.texto), m.deMim])).rowCount;
  }
  const apagarMensagens = async () => {};

  return {
    esquecerLeads: () => { cache = null; },
    ligar: async () => { cache = null; },
    desligar: async () => { cache = null; },
    juntar, guardarConversa, guardarContatos, guardarMensagens, mudarMensagem, apagarMensagens,
  };
}

/** Marca a mensagem que o servidor mandou, para o `ultimaNossa` não confundir com o dono no celular. */
export async function anotarEnvio(banco, { conversa, msgId, papel, rodada }) {
  await banco.consultar("update prospeccao_mensagens set servidor = $3 where conversa = $1 and msg_id = $2",
    [conversa, msgId, JSON.stringify({ papel: papel ?? null, rodada: rodada ?? null })]);
}

/** A última mensagem da conversa, se é nossa e saiu pelo servidor → { texto, ts, papel, rodada } | null. */
export async function ultimaNossa(banco, conversa) {
  const m = (await banco.consultar("select de_mim, texto, ts::float8 as ts, servidor from prospeccao_mensagens where conversa = $1 order by ts desc, id desc limit 1", [conversa])).rows[0];
  if (!m?.de_mim || !m.servidor) return null;
  return { texto: m.texto, ts: m.ts, papel: m.servidor.papel, rodada: m.servidor.rodada };
}
