// MCPs que o workspace declara em config/mcps.json: código do cliente (ex.: mcps/pluggy-mcp.mjs), fora do motor.
//   { "<nome>": { "arquivo": "mcps/x.mjs", "env": ["VAR", ...], "quem": "dono" | "todos" | ["id", ...] } }
// Só entra o que é válido; o inválido fica de fora e vira erro no log do mês (origem "mcps"). Ler nunca lança: um
// mcps.json ruim não pode derrubar a geração da config do gateway.
import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { arquivoPessoas } from "../comum/caminhos.mjs";
import { registrarErro } from "../comum/erros.mjs";

const NOME = /^[a-z][a-z0-9_]{1,30}$/;
// Nomes que o motor usa para os próprios servidores.
const RESERVADO = (nome) => /^brain(_|$)/.test(nome) || /^whatsapp(_|$)/.test(nome) || nome === "playwright" || nome === "github_escrita";

function idsDePessoas(raiz) {
  try {
    const pessoas = JSON.parse(readFileSync(arquivoPessoas(raiz), "utf8"));
    return pessoas && typeof pessoas === "object" ? new Set(Object.keys(pessoas)) : new Set();
  } catch {
    return new Set();
  }
}

function motivo(raiz, nome, m, env, pessoas) {
  if (!NOME.test(nome)) return "nome inválido";
  if (RESERVADO(nome)) return "nome reservado do motor";
  if (!m || typeof m !== "object" || Array.isArray(m)) return "não é um objeto";
  if (typeof m.arquivo !== "string" || !m.arquivo.trim() || isAbsolute(m.arquivo)) return "arquivo inválido";
  const caminho = resolve(raiz, m.arquivo);
  const rel = relative(resolve(raiz), caminho);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return "arquivo fora do workspace";
  if (!existsSync(caminho) || !statSync(caminho).isFile()) return `arquivo ${m.arquivo} não existe`;
  if (!Array.isArray(m.env) || m.env.some((v) => typeof v !== "string" || !/^[A-Z][A-Z0-9_]*$/.test(v))) return "env inválido";
  const faltando = m.env.filter((v) => !String(env[v] ?? "").trim());
  if (faltando.length) return `variável faltando no .env: ${faltando.join(", ")}`;
  const quem = m.quem;
  if (quem !== "dono" && quem !== "todos") {
    if (!Array.isArray(quem) || !quem.length || quem.some((p) => typeof p !== "string")) return "quem inválido";
    const desconhecidos = quem.filter((p) => !pessoas.has(p));
    if (desconhecidos.length) return `quem desconhecido: ${desconhecidos.join(", ")}`;
  }
  return null;
}

export function lerMcpsDoWorkspace(raiz, { env = process.env, registrar = registrarErro } = {}) {
  const avisar = (frase) => {
    try { registrar(raiz, { origem: "mcps", tipo: "mcp-invalido", frase, unico: true }); } catch { /* log indisponível */ }
  };
  let dado;
  try {
    dado = JSON.parse(readFileSync(join(raiz, "config", "mcps.json"), "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") avisar(`config/mcps.json não é JSON válido: ${e.message}`);
    return {};
  }
  if (!dado || typeof dado !== "object" || Array.isArray(dado)) {
    avisar("config/mcps.json não é um objeto");
    return {};
  }
  const pessoas = idsDePessoas(raiz);
  const mcps = {};
  for (const [nome, m] of Object.entries(dado)) {
    const ruim = motivo(raiz, nome, m, env, pessoas);
    if (ruim) { avisar(`${nome}: ${ruim}`); continue; }
    mcps[nome] = { arquivo: m.arquivo.split("\\").join("/"), env: [...m.env], quem: Array.isArray(m.quem) ? [...m.quem] : m.quem };
  }
  return mcps;
}
