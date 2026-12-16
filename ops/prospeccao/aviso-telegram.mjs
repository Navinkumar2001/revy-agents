// A passagem ao dono avisa também pelo bot do agente, no privado do dono. Sem bot do agente, sem token ou sem o chat do dono
// no Telegram, não faz nada. A mensagem não leva telefone nem texto de lead: nome do agente e o link do Quadro.
import { botDoAgente, lerAgentes, variavelDoBot } from "../agente/agentes.mjs";
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { enviarTelegram } from "../canal/telegram.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";

/** @returns {Promise<boolean>} se mandou. Nunca lança. */
export async function avisarNoTelegram({ raiz, agente, dono, link, texto = null }, { enviar = enviarTelegram, variaveis = () => lerVariaveis(raiz) } = {}) {
  try {
    const registro = lerAgentes(raiz)[agente];
    if (!registro || !botDoAgente(registro)) return false;
    const token = variaveis()[variavelDoBot(agente)]?.trim();
    const chat = lerPessoas(raiz)[dono]?.telegram?.id;
    if (!token || !Number.isSafeInteger(chat) || chat <= 0) return false;
    await enviar({ token, dono: chat }, { para: "dono", texto: `${texto ?? `${registro.nome} está esperando você: um lead quer fechar.`}\n${link}`, cru: true });
    return true;
  } catch {
    return false;
  }
}
