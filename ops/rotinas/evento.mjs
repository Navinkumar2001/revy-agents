// Rotina de evento: o gatilho no lugar do horário. Aqui só a forma do gatilho e do executor; quem consulta
// a fonte e roda os itens são os outros arquivos desta pasta.
import { ehLeituraComposio } from "../aprovacao/aprovacao.mjs";
import { ID_CONTA } from "../comum/util.mjs";

const objeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const CAMINHO = /^[A-Za-z_][\w.]{0,80}$/;
const TOOLKIT = /^[A-Z][A-Z0-9_]{1,40}$/;
const ALVOS_GITHUB = ["prs", "issues"];
const CAMPOS = {
  github: ["tipo", "alvo", "consulta"],
  composio: ["tipo", "toolkit", "tool", "args", "lista", "campoId", "resumo", "conta"],
};

export const ehDeEvento = (cron) => objeto(cron?.gatilho);

function soCampos(obj, permitidos, nome) {
  for (const k of Object.keys(obj)) if (!permitidos.includes(k)) throw new Error(`${nome}: campo "${k}" não existe`);
}

// Devolve o gatilho normalizado ou lança Error com a causa em português.
export function validarGatilho(gatilho) {
  if (!objeto(gatilho)) throw new Error("o gatilho precisa ser um objeto");
  const campos = CAMPOS[gatilho.tipo];
  if (!campos) throw new Error('o tipo do gatilho precisa ser "github" ou "composio"');
  soCampos(gatilho, campos, "gatilho");
  if (gatilho.tipo === "github") {
    if (!ALVOS_GITHUB.includes(gatilho.alvo)) throw new Error('o alvo do gatilho do GitHub precisa ser "prs" ou "issues"');
    const c = gatilho.consulta;
    if (typeof c !== "string" || c.length < 1 || c.length > 256) throw new Error("a consulta do GitHub precisa ter de 1 a 256 caracteres");
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(c)) throw new Error("a consulta do GitHub não pode ter caractere de controle");
    if (c.startsWith("-")) throw new Error('a consulta do GitHub não pode começar por "-"');
    return { tipo: "github", alvo: gatilho.alvo, consulta: c };
  }
  const { toolkit, tool, args, lista, campoId, resumo, conta } = gatilho;
  if (typeof toolkit !== "string" || !TOOLKIT.test(toolkit)) throw new Error("o toolkit da Composio é inválido");
  if (!ehLeituraComposio(tool, toolkit)) throw new Error("a fonte da Composio precisa ser uma leitura");
  if (!objeto(args)) throw new Error("os argumentos da fonte precisam ser um objeto");
  if (JSON.stringify(args).length > 2048) throw new Error("os argumentos da fonte passam de 2 KB");
  if (typeof lista !== "string" || (lista !== "" && !CAMINHO.test(lista))) throw new Error("o caminho da lista é inválido");
  if (typeof campoId !== "string" || !CAMINHO.test(campoId)) throw new Error("o campo do id é inválido");
  if (!Array.isArray(resumo) || resumo.length > 5 || !resumo.every((r) => typeof r === "string" && CAMINHO.test(r)) || new Set(resumo).size !== resumo.length) {
    throw new Error("o resumo precisa ter até 5 caminhos, sem repetir");
  }
  if (typeof conta !== "string" || !ID_CONTA.test(conta)) throw new Error("a conta da Composio é inválida");
  return { tipo: "composio", toolkit, tool, args, lista, campoId, resumo, conta };
}

// Nesta entrega só o agente; a 2.1 acrescenta o claude-code.
export function validarExecutor(raiz, executor, pessoa) {
  if (executor === undefined || executor === null) return { tipo: "agente" };
  if (!objeto(executor) || executor.tipo !== "agente") throw new Error('o executor precisa ser "agente"');
  soCampos(executor, ["tipo"], "executor");
  return { tipo: "agente" };
}

export function executorDe(cron) {
  const e = cron?.executor;
  if (objeto(e) && e.tipo === "claude-code") return { tipo: "claude-code", conta: e.conta, repo: e.repo };
  return { tipo: "agente" };
}
