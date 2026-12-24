// O agente conta o que está fazendo no WhatsApp, com as palavras dele. Turno longo (um PPTX levou 5 min em
// 11 nov 2026) deixava quem pediu sem saber se o agente seguia vivo, e o WhatsApp do OpenClaw não edita
// mensagem ("Message action edit not supported for channel whatsapp"). O SOUL.md pede, em tarefa longa, uma
// linha curta antes de cada etapa ("Vou puxar as horas de novembro."); o modelo a escreve junto da chamada de
// tool, e o plugin (ops/agente/plugin/index.js, gancho llm_output) a manda na hora. A resposta final do OpenClaw
// traz só a última mensagem do modelo (medido em 11 nov 2026), então a narração não se repete no fim.
// Sem block streaming: a troca da resposta final pela pergunta de aprovação (ops/aprovacao/troca.mjs) segue igual.

// Só a regra do SOUL.md não bastou: num teste de 11 nov o DeepSeek fez 3 chamadas sem escrever nada; com o
// pedido no próprio turno, narrou cada etapa. Vai no contexto de sistema de todo turno do WhatsApp.
export const NOTA_NARRACAO = "Conversa pelo WhatsApp: quem pediu não vê as etapas. Se a tarefa tiver mais de uma consulta ou gerar arquivo, escreva junto de cada chamada de ferramenta uma linha curta do que vai fazer, em português simples (\"Vou puxar as horas de novembro.\", \"Tenho os dados, agora monto os slides.\"); ela chega na hora. Pergunta de uma consulta só: sem essa linha.";
// A mesma nota pedindo a linha no idioma de quem lê.
export const notaDaNarracao = (idioma) => (idioma !== "en" ? NOTA_NARRACAO : NOTA_NARRACAO
  .replace("em português simples", "em inglês simples")
  .replace("Vou puxar as horas de novembro.", "I'll pull the hours for November.").replace("Tenho os dados, agora monto os slides.", "I have the data, now I'll build the slides."));

export const INTERVALO_MS = 10_000;
export const MAXIMO = 5;
const MAX_TEXTO = 300;

// O texto que o modelo escreveu junto de uma chamada de tool. Mensagem sem tool é a resposta final: não é narração.
export function narracaoDe(ultima) {
  const blocos = Array.isArray(ultima?.content) ? ultima.content : [];
  if (!blocos.some((b) => b && /^(toolCall|tool_use|functionCall)$/.test(b.type))) return null;
  const texto = blocos.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n")
    .split("\n").filter((l) => !/^\s*MEDIA:/.test(l)).join("\n").trim();
  if (!texto) return null;
  return texto.length > MAX_TEXTO ? `${texto.slice(0, MAX_TEXTO - 1).trimEnd()}…` : texto;
}

// Uma conversa por chave. Pelo menos 10 s entre duas linhas e no máximo 5 por turno: rodadas rápidas de tool
// não viram rajada de mensagens. Linha igual à anterior não sai de novo.
export function criarNarrador({ enviar, agora = () => Date.now() } = {}) {
  const turnos = new Map();
  return {
    comecar(chave, destino) {
      if (!chave || !destino?.chat || turnos.has(chave)) return;
      turnos.set(chave, { destino, vezes: 0, ultima: 0, texto: null });
    },
    async narrar(chave, texto) {
      const t = turnos.get(chave);
      if (!t || !texto || t.vezes >= MAXIMO || texto === t.texto) return false;
      if (t.vezes > 0 && agora() - t.ultima < INTERVALO_MS) return false;
      t.vezes++; t.ultima = agora(); t.texto = texto;
      try { await enviar(t.destino, texto); return true; } catch { return false; }
    },
    fim(chave) { turnos.delete(chave); },
    ativo: (chave) => turnos.has(chave),
  };
}
