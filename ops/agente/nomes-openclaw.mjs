// Os nomes que o OpenClaw dá às tools de MCP (agent-bundle-mcp-names, conferido no 2026.9.6): o modelo vê
// "<servidor seguro>__<tool segura>", e o tools.allow/deny de cada entrada casa contra esse nome, em minúsculas.
//   servidor: troca o que não é [A-Za-z0-9_-] por "-", põe "mcp-" se não começa com letra, corta em 30 e desempata
//             na ordem da declaração (mcp.servers) com -2, -3...
//   tool:     a mesma troca ("tool-" se não começa com letra), cortada para o nome inteiro caber em 64.
// "composio_<p>--desenvolvedor" passa de 30 e vira "composio_<p>--desenvolvedo": allow, deny e o guia têm de usar este.
const SEGURO = /[^A-Za-z0-9_-]/g;
const MAX_SERVIDOR = 30, MAX_TOTAL = 64;

const fragmento = (bruto, reserva) => {
  const t = String(bruto ?? "").trim().replace(SEGURO, "-") || reserva;
  return /^[A-Za-z]/.test(t) ? t : `${reserva}-${t}`;
};

export function nomesDeServidorNoOpenclaw(nomes) {
  const usados = new Set(), saida = new Map();
  for (const nome of nomes) {
    const base = fragmento(nome, "mcp").slice(0, MAX_SERVIDOR);
    let candidato = base;
    for (let n = 2; usados.has(candidato.toLowerCase()); n++) candidato = `${base.slice(0, Math.max(1, MAX_SERVIDOR - `-${n}`.length))}-${n}`;
    usados.add(candidato.toLowerCase());
    saida.set(nome, candidato);
  }
  return saida;
}

// Nome da tool como o modelo a vê, dado o nome seguro do servidor. Sem o desempate de duas tools que ficam iguais depois
// do corte (o OpenClaw põe -2 na segunda): aí este nome é o da primeira, na ordem do OpenClaw.
export const nomeDaToolNoOpenclaw = (servidorSeguro, tool) =>
  `${servidorSeguro}__${fragmento(tool, "tool").slice(0, Math.max(1, MAX_TOTAL - String(servidorSeguro).length - 2))}`;

// Um item do allow/deny escrito com o nome declarado do servidor ("<nome>__*", "<nome>__tool", "<nome>__acao_*") passa
// ao nome do OpenClaw. Vale o servidor de nome mais longo que é prefixo; item sem servidor conhecido fica como está. Curinga
// só troca o servidor; tool explícita também passa pelo corte da tool.
export function itemNoOpenclaw(item, seguros) {
  const t = String(item), baixo = t.toLowerCase();
  let nome = null;
  for (const n of seguros.keys()) if (baixo.startsWith(`${n.toLowerCase()}__`) && (!nome || n.length > nome.length)) nome = n;
  if (nome === null) return t;
  const seguro = seguros.get(nome), resto = t.slice(nome.length + 2);
  return resto.includes("*") ? `${seguro}__${resto}` : nomeDaToolNoOpenclaw(seguro, resto);
}
