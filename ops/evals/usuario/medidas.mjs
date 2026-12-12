// Medidas de uma conversa, a partir dos passos que o plugin brain-tetos grava (ops/agente/passos.mjs).
// (A falha do envelope logo depois da falha da tool de dentro é eco e não entra.)
// O plugin vê `tool_call` (o envelope) e de novo a tool de dentro: o envelope só conta quando falhou sem chegar à de dentro.
const PROCURAS = new Set(["tool_search", "tool_describe"]);

export function medir(eventos, inicioMs) {
  const passos = eventos.filter((e) => e?.tipo === "passo");
  const fins = passos.filter((e) => e.fase === "fim");
  // Falha da tool de dentro vem seguida da falha do envelope: é um erro só. O envelope falha sozinho quando o nome nem existe.
  const eco = (e, i) => e.tool === "tool_call" && e.ok === false && fins[i - 1]?.ok === false && fins[i - 1]?.tool !== "tool_call" && !PROCURAS.has(fins[i - 1]?.tool);
  const proprios = fins.filter((e, i) => !eco(e, i));
  const contam = proprios.filter((e) => e.tool !== "tool_call" || e.ok === false);
  const tentadas = [...new Set(passos.map((e) => e.tool).filter((t) => t && t !== "tool_call"))];
  const primeiro = passos[0]?.t;
  return {
    chamadas: contam.length,
    procuras: fins.filter((e) => PROCURAS.has(e.tool)).length,
    erros: proprios.filter((e) => e.ok === false).length,
    desconhecidas: fins.filter((e) => /Unknown tool id/i.test(String(e.saida ?? ""))).length,
    primeiroPassoMs: Number.isFinite(primeiro) ? primeiro - inicioMs : null,
    tentadas,
  };
}
