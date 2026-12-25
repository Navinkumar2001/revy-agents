// A fala do agente de Prospecção no chat do dono, antes de gravar: a proposta (nicho, texto) só se aprova no botão Aprovar do
// cartão dela. Opção clicável que "aprova" pelo chat (bloco ```opcoes ou lista "1. Aprovo ...") só manda texto ao modelo, não
// decide nada e engana o dono: sai da fala, e uma linha aponta o cartão. O painel filtra de novo ao desenhar (falas antigas).

import { textoDaOpcao } from "../../site/publico/blocos.mjs";

export const APROVA_NO_CHAT = /^\s*(aprov|pode aprovar|posso aprovar)/i;
export const NOTA_DO_CARTAO = "_Para aprovar, use o botão Aprovar no cartão da proposta, aqui no chat._";
const BLOCO = /```opcoes[ \t]*\n([\s\S]*?)\n?```/g;
const ITEM = /^(\s*)(\d)([.)]\s+)(.+)$/;
// A opção como o painel a lê: também dentro de um objeto, com quebra de linha.
const ehAprovacao = (o) => APROVA_NO_CHAT.test(textoDaOpcao(o).replace(/\*+/g, ""));

/** `{ texto, tirou }`: a fala sem as opções de aprovar; `tirou` diz se alguma saiu (e então a nota do cartão vai no fim). */
export function semAprovacaoNaFala(entrada) {
  let tirou = false;
  let texto = String(entrada ?? "").replace(BLOCO, (inteiro, corpo) => {
    let j; try { j = JSON.parse(corpo); } catch { return inteiro; }
    if (!Array.isArray(j?.opcoes) || !j.opcoes.some(ehAprovacao)) return inteiro;
    tirou = true;
    const opcoes = j.opcoes.filter((o) => !ehAprovacao(o));
    // Com menos de duas não há o que escolher: a pergunta fica no texto, as opções não.
    return opcoes.length >= 2 ? `\`\`\`opcoes\n${JSON.stringify({ ...j, opcoes })}\n\`\`\`` : (typeof j.pergunta === "string" ? j.pergunta : "");
  });
  // Lista numerada que é pergunta (um "?" numa das duas linhas não vazias logo acima, como o painel lê): a linha de aprovar sai e
  // as seguintes da mesma lista voltam a contar de 1 em 1. Lista de passos, sem pergunta, fica como veio.
  const linhas = texto.split("\n"), saida = [];
  let n = 0, pergunta = false;
  for (const linha of linhas) {
    const m = linha.match(ITEM);
    if (!m) { n = 0; saida.push(linha); continue; }
    if (n === 0) pergunta = saida.filter((l) => l.trim()).slice(-2).some((l) => l.includes("?"));
    if (pergunta && ehAprovacao(m[4])) { tirou = true; continue; }
    n += 1;
    saida.push(pergunta ? `${m[1]}${n}${m[3]}${m[4]}` : linha);
  }
  texto = saida.join("\n");
  if (!tirou) return { texto: String(entrada ?? ""), tirou };
  return { texto: `${texto.replace(/\n{3,}/g, "\n\n").trimEnd()}\n\n${NOTA_DO_CARTAO}`, tirou };
}
