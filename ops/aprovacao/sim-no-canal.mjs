// O que o plugin faz com a mensagem do dono antes de o modelo lê-la (gancho before_agent_reply): "sim"/"não",
// "1"/"2" depois de "Qual?", pedido de "texto inteiro" da skill e "1, 3" da colheita. O plugin só monta as
// dependências (fontes, escolhas, colheita) e chama aqui; assim o fluxo é testado com fakes (ops/aprovacao/sim-no-canal.test.mjs).
//
//   tratarMensagem({ quem, canal, texto, decisao, chave, fontes, escolhas, desde, textoDaSkill, colheita, responder })
//     -> { handled: true, reply: { text } }  responder sem o modelo
//     -> undefined                           o modelo segue (com ou sem pedido já decidido)
//
// `quem` é a entrada de quem escreveu (pessoa ou pessoa--agente): toda resposta pronta sai no idioma dela.
// `desde` (ms, opcional): a pergunta mais recente do bot foi a oferta de skill feita nesse instante, então o "sim"/"não" é dela
// e nenhuma fonte entrega pedido que já esperava antes (`criado < desde`).
// `textoDaSkill()` e `colheita()` são preguiçosos: só rodam no Telegram (e `textoDaSkill` só se o plugin o passa,
// isto é, com o módulo guardarSkill ligado). Sem ele, o caminho é o de antes do módulo.
import { noIdiomaDe } from "../comum/texto.mjs";
import { responderNoCanal } from "./escolha-do-sim.mjs";

const responde = (text) => ({ handled: true, reply: { text } });

export const tratarMensagem = ({ quem, ...m }) => noIdiomaDe(quem, () => tratar(m));
async function tratar({ canal, texto, decisao, chave, fontes, escolhas, desde = null, textoDaSkill = null, pedeTextoInteiro = () => false, colheita = async () => undefined, responder = responderNoCanal }) {
  // Primeiro a escolha guardada e o sim/não: qualquer mensagem que não seja a resposta a "Qual?" gasta a escolha,
  // então um "texto inteiro" com uma lista falsa não chega logo antes do "1" do dono.
  const recentes = Number.isFinite(desde) ? fontes.map((f) => ({ ...f, candidatos: async () => (await f.candidatos()).filter((c) => !(c.criado < desde)) })) : fontes;
  const r = await responder({ texto, decisao, chave, fontes: recentes, escolhas });
  if (r?.resposta) return responde(r.resposta);
  if (r) return undefined;
  if (canal !== "telegram") return undefined;
  if (textoDaSkill && pedeTextoInteiro(texto)) {
    const t = await textoDaSkill();
    if (t) return responde(t);
  }
  return decisao ? undefined : await colheita();
}
