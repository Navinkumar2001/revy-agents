// A proposta de card do Desenvolvedor na conversa solta pelo Telegram. Quando a mensagem do dono não aponta um card
// (site/servidor/telegram-painel.mjs devolve "não é daqui"), ela vai ao gateway e o Dev conversa normalmente. Se ele
// perceber um pedido de trabalho no repo, escreve no fim da resposta o bloco
//
//   ```card
//   {"pedido": "o pedido, como o dono escreveria no Novo pedido"}
//   ```
//
// O plugin (ops/agente/plugin/index.js) tira o bloco da resposta, põe no lugar a pergunta fixa e guarda a proposta
// na memória do processo, por conversa. A próxima mensagem do dono a leva junto ao painel: "sim" (ou "pode", "abre")
// cria o card pela mesma rota do Novo pedido; qualquer outra coisa a descarta. Ela vale por 30 min e para uma mensagem só.
// Nada aqui cria card: sem a confirmação do dono, a proposta some.
export const VALIDADE_PROPOSTA_MS = 30 * 60_000;
const MAX_PEDIDO = 4000;
const BLOCO = /```card[ \t]*\n([\s\S]*?)\n?```/g;
const normal = (t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
const CONFIRMA = new Set(["sim", "s", "pode", "pode sim", "sim pode", "pode abrir", "abre", "abrir", "abre sim", "abre o card", "abra", "abra o card",
  "pode criar", "cria", "criar", "cria o card", "ok", "okay", "beleza", "manda", "manda ver", "bora", "claro", "isso", "fechado", "sim abre", "sim pode abrir", "yes"]);

/** O pedido válido da proposta, ou null. */
export function pedidoValido(p) {
  const pedido = typeof p?.pedido === "string" ? p.pedido.trim() : "";
  return pedido && pedido.length <= MAX_PEDIDO ? pedido : null;
}

/** { texto sem os blocos de card, pedido do último bloco válido ou null }. Bloco malformado sai do texto e não vale. */
export function lerPropostaDeCard(fala) {
  const original = typeof fala === "string" ? fala : "";
  let pedido = null, achou = false;
  const texto = original.replace(BLOCO, (_, corpo) => {
    achou = true;
    try { pedido = pedidoValido(JSON.parse(corpo)) ?? pedido; } catch { /* malformado: some do texto */ }
    return "";
  });
  return achou ? { texto: texto.replace(/\n{3,}/g, "\n\n").trim(), pedido } : { texto: original, pedido: null };
}

/** A resposta que chega ao dono: a fala sem o bloco e a pergunta fixa com o pedido. */
export function textoComProposta(texto, pedido) {
  const resumo = pedido.length > 300 ? `${pedido.slice(0, 299).trimEnd()}…` : pedido;
  return [texto, `Posso abrir um card com este pedido:\n"${resumo}"\n\nResponda "sim" para abrir.`].filter(Boolean).join("\n\n");
}

export const ehConfirmacao = (texto) => CONFIRMA.has(normal(texto));

/** A proposta guardada ainda vale (até 30 min)? */
export const propostaViva = (p, agora = Date.now()) => Boolean(p && pedidoValido(p) && Number.isFinite(p.em) && agora - p.em < VALIDADE_PROPOSTA_MS);

// A regra para o prompt do Dev quando o dono fala com ele pelo Telegram.
export const REGRA_DA_PROPOSTA = `Conversa pelo Telegram com o dono. O trabalho de código (card, spec, PR) roda na esteira do painel, não aqui: você não mexe no repo por esta conversa.
Converse normalmente. Quando a mensagem for um pedido de trabalho num repo (corrigir, criar, mudar algo no código), não faça: proponha abrir um card. Para isso, termine a resposta com o bloco abaixo, com o pedido escrito como o dono escreveria (o repo ou a URL dele no texto, se você souber), e não pergunte você mesmo: o sistema mostra a pergunta e abre o card só se o dono disser sim.
\`\`\`card
{"pedido": "..."}
\`\`\`
Um bloco por resposta, só para pedido de trabalho. Para falar de um card que já existe, o dono começa a mensagem com # e o número (ex.: #12 muda a cor).`;
