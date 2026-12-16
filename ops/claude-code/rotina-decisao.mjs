// Decisão do hook da rotina por evento (revisão de PR sem ninguém olhando), sem efeito ao ser importada: decide cada comando Bash com
// `classificar` (rotina-gh.mjs). Leitura passa; o que a regra nega sai com 2; o que ela manda pedir abre um pedido de rotina
// e espera o "sim" do dono no mesmo registro dos outros hooks.
// Uso: node rotina-hook.mjs --raiz <dir> --entrada <pessoa> --sessao <uuid> --cron <id> --cwd <dir> [--cabeca <dir>] [--repo <slug> --pr <n>]
// Tudo vem da linha de comando (montada por permissoes.mjs), nunca do JSON do hook: o alvo da PR e as pastas de leitura
// não podem ser escolhidos por texto de terceiro. Fail-closed: negar é sair com 2 e o motivo no stderr; exceção, entrada
// ilegível, banco fora ou argumento faltando também negam.
import { existsSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { ACAO_APROVAR, ACOES_DO_GH, classificar, lerShell } from "./rotina-gh.mjs";
import { repoValido } from "../esteira/config.mjs";

const MAX_COMANDO = 500;
const MAX_ACAO = 80;
const GENERICO = "Você quer deixar a rotina rodar este comando?";

// O comando e a ação vêm de texto de terceiro (PR, comentário): sem controle, sem bidi, sem invisível, e curtos.
const SUJO_ESPACO = /[\p{Cc}\p{Zl}\p{Zp}]+/gu;
const SUJO_CALADO = /[\p{Cf}]/gu; // bidi, zero-width e afins
export const limpar = (s, max) => {
  // Quebra de linha vira " ⏎ ": duas linhas do comando não podem parecer um comando só no cartão.
  const t = String(s ?? "").replace(/\r?\n/g, " ⏎ ").replace(SUJO_CALADO, "").replace(SUJO_ESPACO, " ").replace(/ {2,}/g, " ").trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
};

// Todo comando simples do texto é `gh`? Só então o cartão fala em GitHub.
function ehGh(comando) {
  try { const cs = lerShell(comando); return cs.length > 0 && cs.every((c) => c.palavras[0]?.valor === "gh"); } catch { return false; }
}

// O cartão do "sim": título, onde e o comando cru (cortado e limpo). `acao` vem do classificador.
export function cartaoDoComando(comando, { acao } = {}) {
  const gh = ehGh(comando);
  const a = limpar(acao, MAX_ACAO);
  return {
    // Aprovar ou pedir mudanças tem título fixo mesmo quando o comando não é só gh (bash -c "gh pr review ..."): o dono vê o tipo antes do comando.
    titulo: a === ACAO_APROVAR ? `Você quer ${a} no GitHub?` : gh && ACOES_DO_GH.has(a) ? `Você quer ${a} no GitHub?` : GENERICO,
    onde: gh || a === ACAO_APROVAR ? "GitHub · rotina" : "Rotina · comando",
    detalhes: [["Comando", limpar(comando, MAX_COMANDO)]],
  };
}

// A decisão sobre um comando. `esperar` pede e espera o "sim" (injetável nos testes). Devolve { passa, motivo? }.
export async function decidirComando({ comando, alvo = null, pastas = [], cwd = null, sessao = null, cron, esperar }) {
  const c = classificar(comando, alvo, { pastas, cwd });
  if (c.decisao === "passa") return { passa: true };
  if (c.decisao === "negar") return { passa: false, motivo: `Negado: ${c.motivo}` };
  // O cartão mostra o comando inteiro ou nada: o dono não aprova o que não viu.
  if (comando.length > MAX_COMANDO) return { passa: false, motivo: `Negado: comando longo demais para pedir o sim (mais de ${MAX_COMANDO} caracteres).` };
  // sessão e rotina entram no hash do pedido: o sim de uma execução não libera o mesmo comando em outra.
  return esperar({ tool: "github__comando", params: { comando, sessao, cron }, sim: cartaoDoComando(comando, c), cron });
}

// `--nome valor` aos pares, sem repetir e sem valor que pareça outra opção.
const CHAVES = new Set(["raiz", "entrada", "sessao", "cron", "cwd", "cabeca", "repo", "pr"]);
export function lerArgumentos(lista) {
  const r = {};
  for (let i = 0; i < lista.length; i += 2) {
    const k = /^--([a-z]+)$/.exec(lista[i])?.[1], v = lista[i + 1];
    if (!k || !CHAVES.has(k)) return { erro: "argumento do hook inesperado." };
    if (typeof v !== "string" || v === "" || v.startsWith("--")) return { erro: `falta o valor de --${k}.` };
    if (k in r) return { erro: `--${k} repetido.` };
    r[k] = v;
  }
  return { valores: r };
}

// Pasta de leitura: absoluta, existente e sem `..`.
export const pastaValida = (p) => typeof p === "string" && isAbsolute(p) && !p.split(/[\\/]/).includes("..") && existsSync(p) && statSync(p).isDirectory();

// Alvo da PR: os dois ou nenhum; repo no formato de sempre e número inteiro maior que zero.
export function alvoDe({ repo, pr }) {
  if (repo === undefined && pr === undefined) return { alvo: null };
  if (repo === undefined || pr === undefined) return { erro: "--repo e --pr vão juntos." };
  const slug = repoValido(repo);
  if (!slug || !/^[1-9]\d{0,9}$/.test(pr)) return { erro: "--repo ou --pr inválido." };
  return { alvo: { slug, numero: Number(pr) } };
}

