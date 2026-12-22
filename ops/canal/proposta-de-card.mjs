// A proposta de card do Desenvolvedor na conversa solta pelo Telegram. Quando a mensagem do dono não aponta um card
// (site/servidor/telegram-painel.mjs devolve "não é daqui"), ela vai ao gateway e o Dev conversa normalmente. Se ele
// perceber um pedido de trabalho no repo, escreve no fim da resposta o bloco
//
//   ```card
//   {"pedido": "o pedido, como o dono escreveria no Novo pedido"}
//   ```
//
// O plugin (ops/agente/plugin/index.js) tira o bloco da resposta, põe no lugar a pergunta fixa e guarda a proposta
// na memória do processo, por conversa. A próxima mensagem do dono a leva junto ao painel: "sim" (ou "pode abrir", "abre o
// card") cria o card pela mesma rota do Novo pedido; qualquer outra coisa a descarta. Ela vale por 30 min e para uma mensagem só.
// Nada aqui cria card: sem a confirmação do dono, a proposta some.
// O dono vê tudo o que vira card: a pergunta mostra o pedido inteiro, e o pedido gravado é o mesmo texto mostrado. Por isso o
// pedido tem teto (o que passa dele não vira proposta) e perde os caracteres invisíveis, que esconderiam texto na tela.
import { tx } from "../comum/texto.mjs";
export const VALIDADE_PROPOSTA_MS = 30 * 60_000;
export const MAX_PEDIDO = 1500;
const BLOCO = /```card[ \t]*\n([\s\S]*?)\n?```/g;
// Controles (menos quebra de linha e tab) e formatação invisível (espaço de largura zero, troca de direção do texto).
const INVISIVEIS = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;
const normal = (t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
// "sim" e as variações que dizem sim. Palavra solta de conversa ("ok", "isso", "beleza") não abre card.
// O chat do painel aprova pedido com a mesma lista (site/publico/sim-do-chat.mjs; o teste de lá confere que são iguais), e o
// "sim" do Telegram e do WhatsApp a importa (ops/aprovacao/aprovacao.mjs, respostaDeTexto).
export const SIM = new Set(["sim", "s", "pode", "pode sim", "sim pode", "yes"]);
// As que dizem abrir o card: valem mesmo com outra coisa esperando o dono (site/servidor/telegram-painel.mjs).
const ABRIR = new Set(["pode abrir", "abre", "abrir", "abre sim", "abre o card", "abra", "abra o card", "pode criar", "cria o card", "criar o card",
  "pode abrir o card", "pode criar o card", "sim abre", "sim abre o card", "sim pode abrir", "sim pode abrir o card", "sim pode criar",
  "open", "open it", "open the card", "create it", "create the card", "yes open it", "yes open the card"]);

/** O pedido válido da proposta (sem caracteres invisíveis, sem linhas em branco a mais), ou null. Grande demais: null. */
export function pedidoValido(p) {
  if (typeof p?.pedido !== "string") return null;
  const pedido = p.pedido.replace(/\r\n?/g, "\n").replace(INVISIVEIS, (c) => (c === "\n" || c === "\t" ? c : "")).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return pedido && pedido.length <= MAX_PEDIDO ? pedido : null;
}

const longoDemais = () => tx`(O Dev quis propor um card, mas o pedido passou de ${MAX_PEDIDO} caracteres e não cabe inteiro aqui. Para abrir, escreva "novo pedido:" e o pedido.)`;

/** { texto sem os blocos de card, pedido do último bloco válido ou null }. Bloco malformado sai do texto e não vale; o longo demais avisa. */
export function lerPropostaDeCard(fala) {
  const original = typeof fala === "string" ? fala : "";
  let pedido = null, achou = false, longo = false;
  const texto = original.replace(BLOCO, (_, corpo) => {
    achou = true;
    try {
      const lido = JSON.parse(corpo), valido = pedidoValido(lido);
      if (valido) { pedido = valido; longo = false; } else if (typeof lido?.pedido === "string" && lido.pedido.trim()) longo = true;
    } catch { /* malformado: some do texto */ }
    return "";
  });
  if (!achou) return { texto: original, pedido: null };
  const limpo = texto.replace(/\n{3,}/g, "\n\n").trim();
  return { texto: !pedido && longo ? [limpo, longoDemais()].filter(Boolean).join("\n\n") : limpo, pedido };
}

/** A resposta que chega ao dono: a fala sem o bloco e a pergunta fixa com o pedido inteiro, como ele vai ficar no card. */
export function textoComProposta(texto, pedido) {
  return [texto, `${tx("Posso abrir um card com este pedido:")}\n"${pedido}"\n\n${tx('Responda "sim" para abrir.')}`].filter(Boolean).join("\n\n");
}

/** O dono disse sim à proposta ("sim", "pode abrir", "abre o card"...). */
export const ehConfirmacao = (texto) => { const n = normal(texto); return SIM.has(n) || ABRIR.has(n); };
/** O sim fala de abrir o card ("abre o card", "pode abrir"), e não é um "sim" que poderia responder a outra coisa. */
export const confirmaAbrir = (texto) => ABRIR.has(normal(texto));

/** A proposta guardada ainda vale (até 30 min)? */
export const propostaViva = (p, agora = Date.now()) => Boolean(p && pedidoValido(p) && Number.isFinite(p.em) && agora - p.em < VALIDADE_PROPOSTA_MS);

// A regra para o prompt do Dev quando o dono fala com ele pelo Telegram.
export const REGRA_DA_PROPOSTA = `Conversa pelo Telegram com o dono. O trabalho de código (card, spec, PR) roda na esteira do painel, não aqui: você não mexe no repo por esta conversa.
Converse normalmente. Quando a mensagem for um pedido de trabalho num repo (corrigir, criar, mudar algo no código), não faça: proponha abrir um card. Para isso, termine a resposta com o bloco abaixo, com o pedido escrito como o dono escreveria (o repo ou a URL dele no texto, se você souber), e não pergunte você mesmo: o sistema mostra a pergunta e abre o card só se o dono disser sim.
\`\`\`card
{"pedido": "..."}
\`\`\`
Um bloco por resposta, só para pedido de trabalho. Para falar de um card que já existe, o dono começa a mensagem com # e o número (ex.: #12 muda a cor).`;
