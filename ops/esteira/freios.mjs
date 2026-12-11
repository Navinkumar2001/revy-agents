import { createHash } from "node:crypto";

// Decide, depois de cada volta (Dev+checagem, QA ou Review), se o card segue, passa ou trava. Ordem dos freios: mesma falha, sem progresso, voltas.
// origem "checagem": ok passa (contarProgresso só vale com ok; vermelha sempre conta); sem diff soma semProgresso (se contarProgresso), com diff zera.
// origem "qa"/"review": sempre uma volta devolvida; soma volta e falhas, não mexe em semProgresso.
export function avaliarVolta(card, { ok, mudou, assinatura, origem = "checagem", contarProgresso = true }, freios) {
  const volta = card.volta ?? 0;
  const semProgresso = card.semProgresso ?? 0;
  const falhas = { ...(card.falhas ?? {}) };
  const etapa = origem === "checagem" ? "checagem" : origem === "qa" ? "QA" : "review";
  let campos;
  if (origem === "checagem") {
    const sp = mudou ? 0 : ok && !contarProgresso ? semProgresso : semProgresso + 1;
    if (ok) {
      campos = { volta, semProgresso: sp, falhas };
      if (!mudou && sp >= freios.semProgresso) return { estado: "travou", motivo: `${freios.semProgresso} voltas sem mudar nada`, campos };
      return { estado: "passou", campos };
    }
    campos = { volta: volta + 1, semProgresso: sp, falhas: { ...falhas, [assinatura]: (falhas[assinatura] ?? 0) + 1 } };
  } else {
    campos = { volta: volta + 1, semProgresso, falhas: { ...falhas, [assinatura]: (falhas[assinatura] ?? 0) + 1 } };
  }
  let motivo = null;
  if (campos.falhas[assinatura] >= freios.mesmaFalha) motivo = `a mesma falha ${freios.mesmaFalha} vezes`;
  else if (origem === "checagem" && campos.semProgresso >= freios.semProgresso) motivo = `${freios.semProgresso} voltas sem mudar nada`;
  else if (campos.volta >= freios.voltas) motivo = `${freios.voltas} voltas sem passar ${origem === "checagem" ? "na" : "no"} ${etapa}`;
  return motivo ? { estado: "travou", motivo, campos } : { estado: "dev", campos };
}

// qa: "qa:" + números dos critérios que falharam, em ordem. review: sha1 (12 hex) dos arquivos (sem a linha, em ordem e sem repetir) dos achados bloqueantes.
export function assinaturaDaEtapa(origem, itens = []) {
  if (origem === "qa") return `qa:${itens.map((i) => Number(i.numero)).sort((a, b) => a - b).join(",")}`;
  if (origem === "review") {
    const arquivos = [...new Set(itens.map((i) => String(i.local ?? "").replace(/:\d+(-\d+)?$/, "")))].sort();
    return createHash("sha1").update(arquivos.join("\n")).digest("hex").slice(0, 12);
  }
  throw new Error(`origem sem assinatura: ${origem}`);
}
