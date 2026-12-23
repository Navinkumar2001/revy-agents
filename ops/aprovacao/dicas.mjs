// O que o app diz da própria ferramenta: { descricao, destrutiva }, ou null. O gancho só recebe nome e parâmetros, então a dica vem
// dos arquivos que os adaptadores já deixam em disco: as definições da Composio e, no login direto, a lista do servidor (gravarDicas).
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { gravarAtomico, lerJson } from "../comum/util.mjs";

const noCache = (raiz, arquivo) => join(raiz, "estado", "cache", arquivo);
const arquivoDe = (raiz, nome) => noCache(raiz, `dicas-${String(nome).replace(/[^A-Za-z0-9_-]/g, "_")}.json`);

export function gravarDicas(raiz, nome, tools) {
  const dicas = Object.fromEntries(tools.map((t) => [t.name, { descricao: String(t.description ?? "").slice(0, 600), destrutiva: t.annotations?.destructiveHint === true }]));
  try { mkdirSync(join(raiz, "estado", "cache"), { recursive: true }); gravarAtomico(arquivoDe(raiz, nome), JSON.stringify(dicas)); } catch { /* sem dica, valem o nome e os parâmetros */ }
}

export const dicaDaTool = (raiz) => (toolName) => {
  const [, servidor, tool] = /^(.+?)__(?:acao_)?(.+)$/i.exec(String(toolName ?? "")) ?? [];
  if (!servidor) return null;
  try {
    if (/^composio(_|$)/i.test(servidor)) {
      const d = lerJson(noCache(raiz, "composio-definicoes.json"))?.definicoes?.[tool.toUpperCase()];
      return d ? { descricao: String(d.description ?? "").slice(0, 600), destrutiva: false } : null;
    }
    const d = lerJson(arquivoDe(raiz, servidor));
    return Object.entries(d ?? {}).find(([n]) => n.toLowerCase() === tool.toLowerCase())?.[1] ?? null;
  } catch { return null; }
};
