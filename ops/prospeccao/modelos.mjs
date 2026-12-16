// Os modelos de texto da abertura em passos e o render. Um modelo é um texto com marcadores `{{nome}}`; variações
// ficam separadas por uma linha só com `---`. O render roda na hora de despachar, não de enfileirar.
//   abertura      passo 1: curto e natural, sem link; rodízio sem repetir a vizinha.
//   apresentacao  passo 2: quem é, o que faz, a prévia. Com print é a legenda (1ª variação para nota >= 4,5, 2ª
//                 para o resto); sem print usa a 3ª variação (se houver) com `{{link}}` do nicho. Sai como
//                 `segunda` quando ela responde ao passo 1 e como `lembrete` quando não responde.
//   follow-up     um só, depois do link.
// Marcador desconhecido, `{{pix}}` ou marcador sem valor lança `falha("modelo", ...)`.
import { erro } from "../comum/util.mjs";
import { falha } from "./etapas.mjs";
import { FUSO, normalizar } from "./regras.mjs";

export const MARCADORES = Object.freeze(["saudacao", "persona", "nome", "artigo", "cidade", "link", "busca", "publico", "nota", "avaliacoes", "qualidade"]);

const NOTA_ALTA = 4.5;
const AVALIACOES_CONHECIDA = 100;
const RE_MARCADOR = /\{\{\s*([^{}]*?)\s*\}\}/g;
const RE_NOME = /^[\p{L}\p{N} &'.,-]+$/u;
const RE_SUFIXO = /[\s,]+(?:ltda\.?|me|eireli|s\/a|s\.a\.)\s*$/i;

/** As variações de um modelo: pedaços separados por uma linha só com `---`, sem os vazios. */
export function variacoes(texto) {
  return String(texto ?? "").split(/^[ \t]*---[ \t]*$/m).map((v) => v.trim()).filter(Boolean);
}

/** 1-40 caracteres de letra, número, espaço e `& ' . , -`; nunca `{{`. O nome vai para dentro do texto enviado. */
export function validarNomeExibicao(v) {
  const s = typeof v === "string" ? v.trim() : "";
  if (s.length < 1 || s.length > 40 || !RE_NOME.test(s)) throw erro(400, "O nome de exibição deve ter de 1 a 40 letras, números, espaços e & ' . , -.");
  return s;
}

const reEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Nome como a gente fala da loja: sem slogan, cidade nem sufixo de empresa. `regiao`: as cidades que se tiram do fim. */
export function nomeDeExibicao(nome, { regiao = [] } = {}) {
  const cidades = regiao.filter((c) => typeof c === "string" && c.trim()).map((c) => reEsc(c.trim()));
  const reCidade = cidades.length ? new RegExp(`[\\s,]+(?:em\\s+)?(?:${cidades.join("|")})\\s*$`, "i") : null;
  let n = String(nome).split(/ \| | - /)[0].trim();
  for (let ant = null; ant !== n;) {
    ant = n;
    if (reCidade) n = n.replace(reCidade, "");
    n = n.replace(RE_SUFIXO, "").trim();
  }
  return n || String(nome).trim();
}

export function fraseNota(nota, avaliacoes) {
  if (nota >= NOTA_ALTA) return `nota ${nota.toFixed(1).replace(".", ",")} em ${avaliacoes} avaliações`;
  return `${avaliacoes} avaliações`;
}

/** "Bom dia" antes das 12h de SP, "Boa tarde" depois. */
export function saudacao(agora) {
  const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: FUSO, hour: "numeric", hour12: false }).format(agora)) % 24;
  return hora < 12 ? "Bom dia" : "Boa tarde";
}

// "da Arpa", "do Reino da Madeira": palpite pela primeira palavra quando o lead não traz o artigo.
function artigoDe(nome) {
  const w = normalizar(nome).split(" ")[0];
  if (w.endsWith("as")) return "das";
  if (w.endsWith("os")) return "dos";
  return w.endsWith("a") ? "da" : "do";
}

function valores({ chave, lead, nicho, listas, agora }) {
  const nome = lead.nomeExibicao || (lead.nome ? nomeDeExibicao(lead.nome, { regiao: listas?.regiao ?? [] }) : null);
  const nota = typeof lead.nota === "number" ? lead.nota : null;
  const avaliacoes = Number.isFinite(lead.avaliacoes) ? lead.avaliacoes : null;
  return {
    saudacao: saudacao(agora),
    persona: listas?.persona ?? null,
    nome,
    artigo: lead.artigo || (nome ? artigoDe(nome) : null),
    cidade: lead.cidade ?? null,
    link: nicho?.link ?? null,
    busca: nicho?.trechos?.busca ?? null,
    publico: nicho?.trechos?.publico ?? null,
    nota: nota == null ? null : nota.toFixed(1).replace(".", ","),
    avaliacoes: avaliacoes == null ? null : String(avaliacoes),
    qualidade: avaliacoes == null ? null : avaliacoes >= AVALIACOES_CONHECIDA ? "conhecida" : "avaliada",
  };
}

// Qual variação sai. Apresentação: pelo print e pela nota; o resto: a seguinte à última usada, nunca a mesma.
function escolher({ chave, lista, lead, nicho, rodizio }) {
  if (chave === "apresentacao") {
    if (!lead.print) {
      if (!nicho?.link) throw falha("modelo", "sem print e sem link do nicho: a apresentação não tem o que mostrar");
      const i = lista.length >= 3 ? 2 : 0;
      if (!/\{\{\s*link\s*\}\}/.test(lista[i])) throw falha("modelo", "sem print, a apresentação precisa da variação com {{link}}");
      return i;
    }
    return lead.nota >= NOTA_ALTA || lista.length < 2 ? 0 : 1;
  }
  const ultima = typeof rodizio === "object" && rodizio !== null ? rodizio[chave] : rodizio;
  return Number.isInteger(ultima) ? (ultima + 1) % lista.length : 0;
}

/**
 * Monta o texto de um passo. `rodizio`: o índice da última variação usada (ou o objeto `controle.rodizio`).
 * → `{ texto, variacao }`, `variacao` = índice usado (o despacho guarda para o próximo rodízio).
 */
export function render({ chave, modelo, lead, nicho = null, listas = null, rodizio = null, agora = new Date() }) {
  const lista = variacoes(modelo);
  if (!lista.length) throw falha("modelo", `o modelo ${chave} está vazio`);
  const variacao = escolher({ chave, lista, lead, nicho, rodizio });
  const v = valores({ chave, lead, nicho, listas, agora });
  const texto = lista[variacao].replace(RE_MARCADOR, (_, m) => {
    if (!MARCADORES.includes(m)) throw falha("modelo", `o modelo ${chave} usa o marcador desconhecido {{${m.slice(0, 20)}}}`);
    if (v[m] == null || v[m] === "") throw falha("modelo", `o modelo ${chave} precisa de {{${m}}} e este lead não tem`);
    return v[m];
  });
  return { texto, variacao };
}
