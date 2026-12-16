// Os eventos do "Trabalho" que não têm hora em outra tabela (prospeccao_eventos): a troca de etapa do lead (gravada por
// `mudarLead`, na mesma transação), o envio que o despacho recusou e a fila parada por horário ou teto. Sem import de
// outro módulo da prospecção: leads.mjs e despacho.mjs chamam daqui sem ciclo. `dados` nunca leva telefone nem texto de lead.
import { erro } from "../comum/util.mjs";

export const TIPOS_DE_EVENTO = ["etapa", "recusado", "parado"];

/**
 * Grava um evento. `unico`: lista de chaves de `dados`; com ela, um evento do mesmo agente e tipo com os mesmos valores
 * nessas chaves já basta (a fila que para às 18h com 8 envios vira um evento só).
 */
export async function registrarEvento(banco, { agente, lead = null, tipo, dados = {}, unico = null }) {
  if (!TIPOS_DE_EVENTO.includes(tipo)) throw erro(400, "O tipo do evento é inválido.");
  if (typeof agente !== "string" || !agente) throw erro(400, "Falta o agente do evento.");
  const valores = [agente, lead, tipo, JSON.stringify(dados)];
  const iguais = (unico ?? []).map((chave) => {
    valores.push(chave, dados[chave] == null ? null : String(dados[chave]));
    return `dados->>$${valores.length - 1}::text is not distinct from $${valores.length}::text`;
  });
  const filtro = iguais.length
    ? `where not exists (select 1 from prospeccao_eventos where agente = $1 and tipo = $3 and ${iguais.join(" and ")})` : "";
  await banco.consultar(
    `insert into prospeccao_eventos (agente, lead, tipo, dados) select $1, $2::bigint, $3, $4::jsonb ${filtro}`, valores);
}
