import { createHash } from "node:crypto";
import { assinaturaDaFalha } from "./checagem.mjs";

// Decide, depois de cada volta (Dev+checagem, QA ou revisão), se o card segue, passa ou trava. Ordem dos freios: mesma falha, sem progresso, voltas.
// origem "checagem": ok passa (contarProgresso só vale com ok; vermelha sempre conta); sem diff soma semProgresso (se contarProgresso), com diff zera.
// origem "qa"/"review"/"ci"/"comentario": sempre uma volta devolvida; soma volta e falhas, não mexe em semProgresso.
// `assinatura`: uma, ou a lista de quem reprovou junto (Review e Segurança). É uma volta só, e cada falha conta a dela.
export function avaliarVolta(card, { ok, mudou, assinatura, origem = "checagem", contarProgresso = true }, freios) {
  const volta = card.volta ?? 0;
  const semProgresso = card.semProgresso ?? 0;
  const falhas = { ...(card.falhas ?? {}) };
  const assinaturas = [...new Set([assinatura].flat())];
  const comEstas = () => ({ ...falhas, ...Object.fromEntries(assinaturas.map((a) => [a, (falhas[a] ?? 0) + 1])) });
  const etapa = { checagem: "checagem", qa: "QA", review: "review", ci: "CI", comentario: "comentários na PR", conflito: "conflito com a main" }[origem] ?? "review";
  let campos;
  if (origem === "checagem") {
    const sp = mudou ? 0 : ok && !contarProgresso ? semProgresso : semProgresso + 1;
    if (ok) {
      campos = { volta, semProgresso: sp, falhas };
      if (!mudou && sp >= freios.semProgresso) return { estado: "travou", motivo: `${freios.semProgresso} voltas sem mudar nada`, campos };
      return { estado: "passou", campos };
    }
    campos = { volta: volta + 1, semProgresso: sp, falhas: comEstas() };
  } else {
    campos = { volta: volta + 1, semProgresso, falhas: comEstas() };
  }
  let motivo = null;
  if (assinaturas.some((a) => campos.falhas[a] >= freios.mesmaFalha)) motivo = `a mesma falha ${freios.mesmaFalha} vezes`;
  else if (origem === "checagem" && campos.semProgresso >= freios.semProgresso) motivo = `${freios.semProgresso} voltas sem mudar nada`;
  else if (campos.volta >= freios.voltas) {
    motivo = origem === "comentario" ? `${freios.voltas} voltas com ${etapa}` : `${freios.voltas} voltas sem passar ${origem === "checagem" ? "na" : "no"} ${etapa}`;
  }
  return motivo ? { estado: "travou", motivo, campos } : { estado: "dev", campos };
}

// qa: "qa:" + números dos critérios que falharam, em ordem. review: sha1 (12 hex) dos arquivos (sem a linha, em ordem e sem repetir) dos achados bloqueantes.
// seguranca: "seguranca:" + a mesma conta, para um achado dela nunca somar com o do Review no mesmo arquivo.
export function assinaturaDaEtapa(origem, itens = []) {
  if (origem === "qa") return `qa:${itens.map((i) => Number(i.numero)).sort((a, b) => a - b).join(",")}`;
  if (origem === "seguranca") return `seguranca:${assinaturaDaEtapa("review", itens)}`;
  if (origem === "review") {
    const arquivos = [...new Set(itens.map((i) => String(i.local ?? "").replace(/:\d+(-\d+)?$/, "")))].sort();
    return createHash("sha1").update(arquivos.join("\n")).digest("hex").slice(0, 12);
  }
  // ci: assinaturaDaFalha dos logs. comentario: "comentario:" + ids em ordem.
  if (origem === "ci") return assinaturaDaFalha(itens.join("\n"));
  if (origem === "comentario") return `comentario:${itens.join(",")}`;
  if (origem === "conflito") return "conflito";
  throw new Error(`origem sem assinatura: ${origem}`);
}
