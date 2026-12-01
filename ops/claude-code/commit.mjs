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

export function mensagemDeCommit(resumo) {
  const r = typeof resumo === "string" ? resumo.trim() : "";
  if (!r || r.length > 72 || /[\r\n]/.test(r) || PROIBIDO.test(r)) return GENERICA;
  return r;
}
