// Máscara de segredo para o que vai à tela e ao banco (passos ao vivo). Dois filtros: os valores do
// .env do workspace (8+ caracteres) e o que acharSegredos (ops/empresa/git-sync.mjs) reconhece.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { acharSegredos } from "../empresa/git-sync.mjs";

export const MASCARA = "•••";
const MINIMO = 8;
// Nome de variável com cara de segredo. AUTH não pega AUTHOR (GIT_AUTHOR_NAME é nome de gente, não segredo).
const NOME_SECRETO = /KEY|TOKEN|SECRET|SEGREDO|PASS|SENHA|CHAVE|AUTH(?!OR)|COOKIE|CREDENTIAL/i;
const nomeEhSegredo = (nome) => NOME_SECRETO.test(nome) || /_URL$/i.test(nome); // URL pode embutir usuário e senha
const cache = new Map(); // caminho -> { mtime, valores }

function valoresDe(texto) {
  const valores = [];
  for (const linha of texto.split(/\r?\n/)) {
    const m = linha.match(/^\s*(?:export\s+)?([A-Za-z_][\w.-]*)\s*=\s*(.*)$/);
    if (!m || !nomeEhSegredo(m[1]) || linha.trimStart().startsWith("#")) continue;
    let v = m[2].trim();
    if (/^(".*"|'.*')$/.test(v)) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, "").trim(); // comentário no fim da linha, só em valor sem aspas
    if (v.length >= MINIMO) valores.push(v);
  }
  return [...new Set(valores)];
}

// Valores do .env com 8+ caracteres, só de chave com nome de segredo (ou _URL), sem aspas. Arquivo ausente: []. Relido quando o mtime muda.
export function segredosDoEnv(caminho) {
  try {
    const mtime = statSync(caminho).mtimeMs;
    const guardado = cache.get(caminho);
    if (guardado?.mtime === mtime) return guardado.valores;
    const valores = valoresDe(readFileSync(caminho, "utf8"));
    cache.set(caminho, { mtime, valores });
    return valores;
  } catch {
    cache.delete(caminho);
    return [];
  }
}

// Valores (8+ caracteres) das variáveis de ambiente do processo cujo nome parece segredo.
export function segredosDoProcesso(ambiente = process.env) {
  return [...new Set(Object.entries(ambiente).filter(([k, v]) => nomeEhSegredo(k) && typeof v === "string" && v.length >= MINIMO).map(([, v]) => v))];
}

const envDoWorkspace = () => join(process.env.BRAIN_WORKSPACE || process.env.BRAIN_RAIZ || process.cwd(), ".env");

// Lista padrão de quem registra passo ou devolve resposta: .env do workspace + ambiente do processo.
export function segredosPadrao() {
  return [...new Set([...segredosDoEnv(envDoWorkspace()), ...segredosDoProcesso()])];
}

const CHAVE_PRIVADA = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;

// acharSegredos só diz a linha e o tipo, não a posição: a linha inteira acusada vira •••.
export function mascarar(texto, segredos = []) {
  let saida = String(texto ?? "").replace(CHAVE_PRIVADA, MASCARA);
  // Cada segredo também na forma escapada de JSON (aspas e barras), como sai de um JSON.stringify.
  const formas = new Set();
  for (const s of segredos) {
    if (typeof s !== "string" || s.length < MINIMO) continue;
    formas.add(s);
    const json = JSON.stringify(s).slice(1, -1);
    if (json !== s) formas.add(json);
  }
  // Mais longos primeiro: um segredo que contém outro não deixa resto.
  for (const s of [...formas].sort((a, b) => b.length - a.length)) saida = saida.split(s).join(MASCARA);
  const achadas = new Set(acharSegredos(saida).map((a) => a.linha));
  if (!achadas.size) return saida;
  return saida.split(/(\r?\n)/).map((parte, i) => (i % 2 === 0 && achadas.has(i / 2 + 1) ? MASCARA : parte)).join("");
}
