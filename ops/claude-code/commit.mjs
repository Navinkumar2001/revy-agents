// Mensagem de commit das conversas do Claude Code. O Claude termina a resposta com "Commit: <resumo em inglês>"; o servidor
// tira essa linha do que vai ao Chat e usa o resumo como mensagem. Nada de marca de IA: Claude, assistente, Co-Authored-By,
// "Generated with", painel (spec de 30 nov 2026). A palavra agente/agent sozinha é assunto legítimo ("Add the sales agent");
// só cai quando assina o commit: "agent:" ou "[agent]" no começo, "made by agent", "AI agent", ou o título é só "Agent update".
const GENERICA = "Update files";
const PROIBIDO = /claude(?!\.md)|\bpainel\b|\bpanel\b|assistant|co-authored|\bgenerated\s+(?:with|by)\b|\bgerad[oa]\s+(?:com|por|pel[oa])\b/i;
const AGENTE = String.raw`(?:ai\s+|ia\s+)?agent[e]?(?:\s+(?:de\s+)?ia)?`;
const ASSINATURA_DE_AGENTE = new RegExp([
  String.raw`^\W*\[?${AGENTE}(?:\s*[:\]]|\s+-\s)`, // "agent: ...", "[agente] ...", "Agent - ..."
  String.raw`\b(?:made|written|done|created|committed|generated|feit[oa]s?|escrit[oa]s?|criad[oa]s?|gerad[oa]s?)\s+(?:by|via|pel[oa]|por)\s+(?:an?\s+|the\s+|o\s+|a\s+|um\s+|uma\s+)?${AGENTE}\b`, // "made by agent", "feito pelo agente"
  String.raw`\b(?:ai|ia)\s+agent[e]?\b|\bagent[e]?\s+(?:de\s+)?ia\b`, // "AI agent", "agente de IA"
  String.raw`^\W*${AGENTE}\W*(?:updates?|changes?|edits?|commit|work|files?|arquivos?|alteraç(?:ão|ões)|mudanças?)?\W*$`, // "Agent update"
].join("|"), "i");

export function separarResumo(texto) {
  const linhas = String(texto ?? "").replace(/\r\n/g, "\n").replace(/\s+$/, "").split("\n");
  const m = /^Commit:\s*(.*?)\s*$/.exec(linhas.at(-1) ?? "");
  if (!m) return { resposta: linhas.join("\n"), resumo: "" };
  return { resposta: linhas.slice(0, -1).join("\n").replace(/\s+$/, ""), resumo: m[1] };
}

// O Claude pode dar o "Commit:" numa fala do meio do turno e fechar com outro aviso. O resumo é o da última linha Commit:
// achada de trás para frente; a resposta é a última fala, sem a linha Commit: dela.
export function resumoDoTurno(textos) {
  const falas = (Array.isArray(textos) ? textos : []).filter((t) => typeof t === "string" && t.trim());
  if (!falas.length) return { resposta: "", resumo: "" };
  const resposta = separarResumo(falas.at(-1)).resposta;
  for (let i = falas.length - 1; i >= 0; i--) {
    const { resumo } = separarResumo(falas[i]);
    if (resumo) return { resposta, resumo };
  }
  return { resposta, resumo: "" };
}

const SOLTAS = /\s+(?:the|a|an|of|in|to|for|from|on|with)$/i;

// Resumo com palavra proibida não é aproveitado (tirar a palavra deixa frase sem sentido): vai para a reserva (título do card)
// e, sem ela, para a genérica. Resumo limpo é cortado em palavra inteira a 72 caracteres, sem palavra solta no fim.
function limpar(texto) {
  const todo = String(texto ?? "");
  let r = todo.split(/\r?\n/)[0].trim();
  if (/co-authored/i.test(todo) || PROIBIDO.test(r) || ASSINATURA_DE_AGENTE.test(r)) return "";
  if (r.length > 72) {
    r = r.slice(0, 73);
    const corte = r.lastIndexOf(" ");
    r = corte > 0 ? r.slice(0, corte) : "";
    while (SOLTAS.test(r)) r = r.replace(SOLTAS, "");
  }
  return r.replace(/\s+/g, " ").trim();
}

export function mensagemDeCommit(resumo, reserva = "") {
  const r = limpar(resumo);
  if (r) return r;
  return limpar(reserva) || GENERICA;
}
