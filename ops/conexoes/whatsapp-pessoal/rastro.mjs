// O que o agente leu no WhatsApp fica na conversa em que a pessoa perguntou, e só nela. Estes filtros tiram essas conversas
// da reflexão da noite (vira skill e commit) e da busca geral. Dois sinais, porque nenhum cobre tudo: o passo gravado na
// mensagem do painel e a hora da leitura, que o MCP anota (Telegram e delegação não gravam passo).
import { pessoaValida } from "./comum.mjs";

export const ROTULO_LER = "Olhando o seu WhatsApp";
export const ROTULO_ENVIAR = "Mandando a mensagem no WhatsApp";

export const anotarLeitura = (banco, pessoa, agora = Date.now()) => {
  if (!pessoaValida(pessoa)) throw new Error("pessoa inválida");
  return banco.consultar("insert into whatsapp_pessoal_leituras (pessoa, quando) values ($1, $2)", [pessoa, new Date(agora)]);
};

// Pedaços de SQL com os apelidos `c` (conversas) e `m` (mensagens) de quem chama. Sem valor de fora: só constantes daqui.
const COM_PASSO = (m) => `(${m}.dados->'passos' @> '[{"rotulo":"${ROTULO_LER}"}]'::jsonb or ${m}.dados->'passos' @> '[{"rotulo":"${ROTULO_ENVIAR}"}]'::jsonb)`;
const LEU_NA_CONVERSA = `exists (select 1 from whatsapp_pessoal_leituras l where l.pessoa = c.pessoa and l.quando between c.criada - interval '1 minute' and c.atualizada + interval '1 minute')`;
const HORA = "(case when jsonb_typeof(m.dados->'quando') = 'number' then to_timestamp((m.dados->>'quando')::numeric / 1000.0) end)";

// A conversa inteira, para a reflexão.
export const CONVERSA_COM_WHATSAPP = `(exists (select 1 from mensagens w where w.conversa = c.id and ${COM_PASSO("w")}) or ${LEU_NA_CONVERSA})`;
// Só a resposta, para a busca. Sem hora na mensagem, vale a conversa.
export const RESPOSTA_COM_WHATSAPP = `(m.papel = 'assistant' and (${COM_PASSO("m")} or case when ${HORA} is null then ${LEU_NA_CONVERSA}
  else exists (select 1 from whatsapp_pessoal_leituras l where l.pessoa = c.pessoa and l.quando between ${HORA} - interval '15 minutes' and ${HORA} + interval '1 minute') end))`;
