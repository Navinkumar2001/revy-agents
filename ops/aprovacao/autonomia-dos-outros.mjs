// Um agente não manda em outro que age sozinho (autonomia.mjs). A rotina, a skill e a instrução que um agente ligado segue são ordens
// para ele: escritas por outro agente, vão para a fila e esperam o dono, mesmo na conversa do dono. Pela pergunta entre agentes não é
// preciso: quem é chamado vale o mais restrito da corrente (ops/agente/delegacao.mjs). Rotina por evento e script já vão para a fila.
// Memória, aprendizado e log ficam de fora: são o dia a dia de todos, e o que está escrito lá é fato, não ordem.
import { posix } from "node:path";
import { lerAgentes, REVY } from "../agente/agentes.mjs";
import { urlDoBanco } from "../comum/banco.mjs";
import { chaveDoAgente } from "./autonomia-banco.mjs";

const ANOTACAO = /(^|\/)(MEMORY|USER|LEARNINGS|LOGS)\.md$/i;
/** O arquivo diz a um agente o que fazer? Skill, documento da raiz do brain (RULES.md, AGENTS.md) e instruções de projeto. */
export function ehOrdem(caminho) {
  const c = posix.normalize(String(caminho ?? "").replace(/\\/g, "/").trim()).replace(/^\/+/, "");
  return !ANOTACAO.test(c) && (/^skills\//i.test(c) || !c.includes("/") || /(^|\/)(INSTRUCOES|AGENTE|AGENTS|CLAUDE)\.md$/i.test(c));
}

/**
 * Há agente ligado, além de `quem`? `quem`: o agente que escreve, ou null (não deu para saber: conta como outro). `so`: olha um
 * agente só. true, false, ou null com o banco fora.
 */
export async function outroAgeSozinho({ raiz, banco, quem, so = null }) {
  if (!urlDoBanco({ raiz })) return false; // instalação sem banco: ninguém consegue ligar
  try {
    const todos = lerAgentes(raiz), ids = (so ? [so] : Object.keys(todos)).filter((id) => id !== quem && Object.hasOwn(todos, id));
    if (!ids.length) return false;
    const lista = ids.map((id) => ({ agente: id, nascido: String(todos[id].criadoEm ?? "") })), { ligados } = await banco.estado(lista);
    return lista.some((q) => ligados.has(chaveDoAgente(q)));
  } catch { return null; }
}

/** A mudança de uma rotina: de quem ela é agora, contra quem pede. Com o banco fora, espera o dono. */
export async function rotinaDeOutroLigado({ raiz, banco, quem, rotina }) {
  if (!rotina) return false;
  const dela = rotina.agente ?? REVY;
  return dela !== quem && (await outroAgeSozinho({ raiz, banco, quem, so: dela })) !== false;
}
