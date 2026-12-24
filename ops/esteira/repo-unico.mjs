// O pedido sem repo escolhido quando só há um repo possível: o card começa nele, sem perguntar. Qualquer dúvida devolve null e a
// pergunta do repo vale como sempre: errar aqui é mexer no projeto errado.
import { normalizar } from "./fala-do-dono.mjs";
import { pedeProjetoNovo } from "./repo-novo.mjs";

const COISA = "(?:repo|repositorio|repository|projeto|project)", NOME = "[\"'`“]?([a-z0-9][\\w.-]*)[\"'`”]?";
const DEPOIS = new RegExp(`(?:([\\w.-]+)["'\`”]?\\s+)?\\b${COISA}\\b[\\s:]+(?:chamado\\s+|called\\s+|named\\s+)?${NOME}`, "g"), ANTES = new RegExp(`${NOME}\\s+${COISA}\\b`, "g");
// O que aparece ao lado de "projeto" ou "repo" sem ser nome dele.
const SOLTAS = new Set(("o a os as um uma do da de dos das no na nos nas em ao e ou que com para pra por este esse esta essa neste nesse deste desse meu nosso seu mesmo inteiro todo tem precisa deve "
  + "the a an my our your this that same whole entire of in on at to for from and or with is has needs should must so where when because").split(" "));
const OUTRO_SERVIDOR = /\b(?:gitlab|bitbucket|codeberg)\b|\bgit@/, DONO_E_NOME = /(?<![\w./-])([a-z0-9-]+\/[\w.-]*\w)(?![\w/-])/g;
const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const cita = (texto, nome) => new RegExp(`(?<![\\w-])${escapar(nome)}(?![\\w-])`).test(texto);

/**
 * `usados`: os repos dos cards. `candidatos`: os que o pedido nomeia (reposDoPedido). `recentes`: os do GitHub da conta, [] também quando
 * ele não respondeu. `projetos`: [{ nome, repos }] do workspace. Devolve o "dono/nome" ou null.
 */
export function repoUnico({ pedido, usados = [], candidatos = [], recentes = [], projetos = [] }) {
  if (pedeProjetoNovo(pedido)) return null;
  const todos = new Map([...recentes, ...usados, ...candidatos, ...projetos.flatMap((p) => p.repos)].map((r) => [r.toLowerCase(), r]));
  if (todos.size !== 1) return null;
  const [[chave, slug]] = todos, texto = normalizar(pedido);
  const dele = (p) => p.repos.some((r) => r.toLowerCase() === chave);
  const nomes = new Set([chave, chave.split("/")[1], ...projetos.filter(dele).map((p) => normalizar(p.nome))]);
  if (OUTRO_SERVIDOR.test(texto) || projetos.some((p) => !dele(p) && cita(texto, normalizar(p.nome)))) return null;
  for (const [, x] of texto.matchAll(DONO_E_NOME)) if (x !== chave) return null;
  const outro = (n) => { const x = n?.replace(/[.-]+$/, ""); return Boolean(x) && !nomes.has(x) && !SOLTAS.has(x); };
  for (const [, x] of texto.matchAll(ANTES)) if (outro(x)) return null;
  // "The store project needs…": o nome já veio antes; o que vem depois é o resto da frase.
  for (const [, antes, x] of texto.matchAll(DEPOIS)) if (!nomes.has(antes) && outro(x)) return null;
  // Sem o GitHub para dizer que não há outro, só o que o pedido chama pelo nome.
  return recentes.length || [...nomes].some((n) => cita(texto, n)) ? slug : null;
}
