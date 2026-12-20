// A passagem ao dono avisa também pelo bot do agente, no privado do dono. Sem bot do agente, sem token ou sem o chat do dono
// no Telegram, não faz nada. A mensagem não leva telefone nem texto de lead: nome do agente e o link do Quadro.
import { botDoAgente, lerAgentes, variavelDoBot } from "../agente/agentes.mjs";
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { enviarTelegram } from "../canal/telegram.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";
import { avisoDoAmbiente } from "../operacao/aviso-de-agente.mjs";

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

// Só o caminho do painel ("/prospeccao?agente=…"): o link do Telegram vem absoluto quando há domínio.
const caminhoDoLink = (link) => { try { const u = new URL(String(link ?? ""), "http://painel.invalid"); return `${u.pathname}${u.search}`; } catch { return null; } };
// O lead do link ("&lead=7"), para o push de um lead não trocar o de outro na tela bloqueada.
const leadDoLink = (link) => { try { const n = new URL(String(link ?? ""), "http://painel.invalid").searchParams.get("lead"); return /^\d{1,15}$/.test(n ?? "") ? `lead-${n}` : null; } catch { return null; } };
// Os avisos de lead que só informam (o lead respondeu): no agrupamento, o que pede o dono (quer fechar, esperando você,
// não consegui responder) vem antes deles e não é trocado por eles na tela bloqueada.
export const AVISOS_INFORMATIVOS = Object.freeze(["respondeu"]);

/**
 * O aviso da Prospecção a quem manda, igual ao de qualquer agente (ops/operacao/aviso-de-agente.mjs): o Telegram de sempre,
 * pelo bot do agente, e o push com o nome do agente e o link do Quadro. O sino da Prospecção já é a tabela prospeccao_avisos.
 * `tipo` (opcional, o de prospeccao_avisos): os de AVISOS_INFORMATIVOS não pedem o dono; sem ele, o aviso pede.
 * Sem banco (testes): só o Telegram. @returns {Promise<boolean>} se o Telegram mandou, como avisarNoTelegram. Nunca lança.
 */
export async function avisarDoAgente(aviso, { avisar = avisoDoAmbiente(aviso?.raiz), ...deps } = {}) {
  const telegram = () => avisarNoTelegram(aviso, deps);
  if (!avisar) return telegram();
  try {
    const s = await avisar({ pessoa: aviso.dono ?? null, agente: aviso.agente, evento: "lead", titulo: aviso.texto ?? "Um lead quer fechar.", link: caminhoDoLink(aviso.link),
      pedeODono: !AVISOS_INFORMATIVOS.includes(aviso.tipo), assunto: leadDoLink(aviso.link), telegram });
    return s.telegram === true;
  } catch { return false; }
}
