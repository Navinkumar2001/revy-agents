#!/usr/bin/env node
// Hook PreToolUse do `claude` de uma rotina por evento (revisão de PR sem ninguém olhando): decide cada comando Bash com
// `classificar` (rotina-gh.mjs). Leitura passa; o que a regra nega sai com 2; o que ela manda pedir abre um pedido de rotina
// e espera o "sim" do dono no mesmo registro dos outros hooks.
// Uso: node rotina-hook.mjs --raiz <dir> --entrada <pessoa> --sessao <uuid> --cron <id> --cwd <dir> [--cabeca <dir>] [--repo <slug> --pr <n>]
// Tudo vem da linha de comando (montada por permissoes.mjs), nunca do JSON do hook: o alvo da PR e as pastas de leitura
// não podem ser escolhidos por texto de terceiro. Fail-closed: negar é sair com 2 e o motivo no stderr; exceção, entrada
// ilegível, banco fora ou argumento faltando também negam.
import { existsSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { ESPERA_MS, esperarAprovacao } from "./aprovacao-espera.mjs";
import { classificar, lerShell } from "./rotina-gh.mjs";
import { repoValido } from "../esteira/config.mjs";

const MAX_COMANDO = 500;
const MAX_ACAO = 80;
const GENERICO = "Você quer deixar a rotina rodar este comando?";

// O comando e a ação vêm de texto de terceiro (PR, comentário): sem controle, sem bidi, sem invisível, e curtos.
const SUJO_ESPACO = /[\p{Cc}\p{Zl}\p{Zp}]+/gu;
const SUJO_CALADO = /[\p{Cf}]/gu; // bidi, zero-width e afins
export const limpar = (s, max) => {
  const t = String(s ?? "").replace(SUJO_CALADO, "").replace(SUJO_ESPACO, " ").replace(/ {2,}/g, " ").trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
};

// Algum comando simples do texto é `gh`? Só então o cartão fala em GitHub.
function ehGh(comando) {
  try { return lerShell(comando).some((c) => c.palavras[0]?.valor === "gh"); } catch { return false; }
}

// O cartão do "sim": título, onde e o comando cru (cortado e limpo). `acao` vem do classificador.
export function cartaoDoComando(comando, { acao } = {}) {
  const gh = ehGh(comando);
  const a = limpar(acao, MAX_ACAO);
  return {
    titulo: gh && a ? `Você quer ${a} no GitHub?` : GENERICO,
    onde: gh ? "GitHub · rotina" : "Rotina · comando",
    detalhes: [["Comando", limpar(comando, MAX_COMANDO)]],
  };
}

// A decisão sobre um comando. `esperar` pede e espera o "sim" (injetável nos testes). Devolve { passa, motivo? }.
export async function decidirComando({ comando, alvo = null, pastas = [], cwd = null, cron, esperar }) {
  const c = classificar(comando, alvo, { pastas, cwd });
  if (c.decisao === "passa") return { passa: true };
  if (c.decisao === "negar") return { passa: false, motivo: `Negado: ${c.motivo}` };
  return esperar({ tool: "github__comando", params: { comando }, sim: cartaoDoComando(comando, c), cron });
}

// `--nome valor` aos pares, sem repetir e sem valor que pareça outra opção.
export function lerArgumentos(lista) {
  const r = {};
  for (let i = 0; i < lista.length; i += 2) {
    const k = /^--([a-z]+)$/.exec(lista[i])?.[1], v = lista[i + 1];
    if (!k) return { erro: "argumento do hook inesperado." };
    if (typeof v !== "string" || v === "" || v.startsWith("--")) return { erro: `falta o valor de --${k}.` };
    if (k in r) return { erro: `--${k} repetido.` };
    r[k] = v;
  }
  return { valores: r };
}

// Pasta de leitura: absoluta, existente e sem `..`.
const pastaValida = (p) => typeof p === "string" && isAbsolute(p) && !p.split(/[\\/]/).includes("..") && existsSync(p) && statSync(p).isDirectory();

// Alvo da PR: os dois ou nenhum; repo no formato de sempre e número inteiro maior que zero.
function alvoDe({ repo, pr }) {
  if (repo === undefined && pr === undefined) return { alvo: null };
  if (repo === undefined || pr === undefined) return { erro: "--repo e --pr vão juntos." };
  const slug = repoValido(repo);
  if (!slug || !/^[1-9]\d{0,9}$/.test(pr)) return { erro: "--repo ou --pr inválido." };
  return { alvo: { slug, numero: Number(pr) } };
}

async function principal() {
  const negar = (motivo) => { process.stderr.write(`${motivo}\n`); process.exit(2); };
  process.on("uncaughtException", (e) => negar(`rotina: erro inesperado (${e?.message ?? e}).`));
  process.on("unhandledRejection", (e) => negar(`rotina: erro inesperado (${e?.message ?? e}).`));
  // Limite duro dentro do processo: se o banco ou o disco travar, nega aqui, antes de o Claude Code matar o hook.
  setTimeout(() => negar("rotina: sem resposta a tempo. Não fiz."), ESPERA_MS + 60_000);

  let bruto = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (p) => { bruto += p; });
  process.stdin.on("end", async () => {
    try {
      let e;
      try { e = JSON.parse(bruto); } catch { return negar("rotina: entrada do hook ilegível."); }
      const tool = e?.tool_name;
      if (typeof tool !== "string") return negar("rotina: tool ilegível.");
      const { valores: a, erro } = lerArgumentos(process.argv.slice(2));
      if (erro) return negar(`rotina: ${erro}`);
      const { raiz, entrada, sessao, cron, cwd, cabeca } = a;
      if (!raiz || !entrada || !sessao || !cron || !cwd) return negar("rotina: faltam argumentos do hook.");
      if (!pastaValida(cwd) || (cabeca !== undefined && !pastaValida(cabeca))) return negar("rotina: --cwd ou --cabeca inválido.");
      const { alvo, erro: erroAlvo } = alvoDe(a);
      if (erroAlvo) return negar(`rotina: ${erroAlvo}`);
      if (tool !== "Bash") return process.exit(0); // nem é shell: as permissões da sessão cuidam
      const comando = e.tool_input?.command;
      if (typeof comando !== "string" || !comando.trim()) return negar("rotina: comando ilegível.");

      const [{ registroNoBanco }, { bancoPreguicoso }, { lerPessoas }, { lerAgentes }] = await Promise.all([
        import("../aprovacao/aprovacao.mjs"), import("../comum/banco.mjs"), import("../pessoas/pessoa.mjs"), import("../agente/agentes.mjs"),
      ]);
      // O registro só abre se precisar pedir: leitura e negação não tocam no banco.
      const esperar = (o) => esperarAprovacao({ registro: registroNoBanco(bancoPreguicoso({ raiz })), entrada, sessao, pessoas: lerPessoas(raiz), lerAgentes: () => lerAgentes(raiz), raiz, ...o });
      const r = await decidirComando({ comando, alvo, pastas: [cwd, ...(cabeca ? [cabeca] : [])], cwd, cron, esperar });
      if (!r.passa) return negar(r.motivo);
      process.exit(0);
    } catch (erro) { negar(`rotina: erro ao decidir o comando (${erro?.message ?? erro}).`); }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) principal();
