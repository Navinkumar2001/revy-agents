// Mensagem de commit das conversas do Claude Code. O Claude termina a resposta com "Commit: <resumo em inglês>"; o servidor
// tira essa linha do que vai ao Chat e usa o resumo como mensagem. Nada que cite Claude, agente ou painel (spec de 30 nov 2026).
const GENERICA = "Update files";
const PROIBIDO = /claude(?!\.md)|\bagent[e]?\b|\bpainel\b|\bpanel\b|assistant|co-authored/i;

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

const PROIBIDO_GLOBAL = new RegExp(PROIBIDO.source, "gi");
const SOLTAS = /\s+(?:the|a|an|of|in|to|for|from|on|with)$/i;

// Resumo torto não vira "Update files" de cara: corta no fim de palavra, tira as palavras proibidas e, se sobrar menos de
// 3 palavras, usa a reserva (título do card). Só sem nada aproveitável cai na genérica.
function limpar(texto) {
  let r = String(texto ?? "").split(/\r?\n/)[0].trim();
  if (/co-authored/i.test(String(texto ?? ""))) return "";
  if (r.length > 72) {
    r = r.slice(0, 73);
    const corte = r.lastIndexOf(" ");
    r = corte > 0 ? r.slice(0, corte) : "";
    while (SOLTAS.test(r)) r = r.replace(SOLTAS, "");
  }
  const tinha = PROIBIDO.test(r);
  if (tinha) {
    r = r.replace(PROIBIDO_GLOBAL, " ").replace(/\s+/g, " ").trim();
    while (SOLTAS.test(r)) r = r.replace(SOLTAS, "");
    if (r.split(" ").filter(Boolean).length < 3) return "";
  }
  return r.replace(/\s+/g, " ").trim();
}

export function mensagemDeCommit(resumo, reserva = "") {
  const r = limpar(resumo);
  if (r) return r;
  return limpar(reserva) || GENERICA;
}
