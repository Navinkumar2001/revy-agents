// Rotina de evento: o gatilho no lugar do horário. Aqui só a forma do gatilho e do executor; quem consulta
// a fonte e roda os itens são os outros arquivos desta pasta.
import { ehLeituraComposio } from "../aprovacao/aprovacao.mjs";
import { ID_CONTA } from "../comum/util.mjs";
import { lerContas, NOME as NOME_CONTA } from "../claude-code/contas.mjs";
import { repoValido } from "../esteira/config.mjs";
import { ehDono } from "../conexoes/composio-donas.mjs";

const objeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const CAMINHO = /^[A-Za-z_][\w.]{0,80}$/;
const TOOLKIT = /^[A-Z][A-Z0-9_]{1,40}$/;
const ALVOS_GITHUB = ["prs", "issues"];
const CAMPOS = {
  github: ["tipo", "alvo", "consulta", "semRascunho", "semBot"],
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
    const filtros = {};
    for (const k of ["semRascunho", "semBot"]) {
      if (gatilho[k] === undefined) continue;
      if (typeof gatilho[k] !== "boolean") throw new Error(`o campo ${k} do gatilho precisa ser verdadeiro ou falso`);
      if (gatilho[k]) filtros[k] = true;
    }
    return { tipo: "github", alvo: gatilho.alvo, consulta: c, ...filtros };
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

// O executor da rotina: o agente (padrão) ou o Claude Code numa conta e num repo, só para o dono.
export function validarExecutor(raiz, executor, pessoa) {
  if (executor === undefined || executor === null) return { tipo: "agente" };
  if (!objeto(executor)) throw new Error('o executor precisa ser "agente" ou "claude-code"');
  if (executor.tipo === "agente") {
    soCampos(executor, ["tipo"], "executor");
    return { tipo: "agente" };
  }
  if (executor.tipo !== "claude-code") throw new Error('o executor precisa ser "agente" ou "claude-code"');
  soCampos(executor, ["tipo", "conta", "repo"], "executor");
  if (!ehDono(raiz, pessoa)) throw new Error("o Claude Code numa rotina é só o dono");
  const { conta } = executor;
  if (typeof conta !== "string" || !NOME_CONTA.test(conta) || !lerContas(raiz).contas.some((c) => c.nome === conta)) {
    throw new Error("a conta do Claude Code não existe");
  }
  const repo = repoValido(executor.repo);
  if (!repo) throw new Error("o repo precisa ser dono/nome do GitHub");
  return { tipo: "claude-code", conta, repo };
}

// A entrega da rotina: nenhuma (o texto final vai ao dono) ou "review", que só existe para PRs do GitHub rodadas pelo
// Claude Code. Lança fora dessa combinação: a rotina fica parada como inválida.
export function validarEntrega({ entrega, gatilho, executor }) {
  if (entrega === undefined || entrega === null) return null;
  if (entrega !== "review") throw new Error('a entrega precisa ser "review" ou nenhuma');
  if (!objeto(gatilho) || gatilho.tipo !== "github" || gatilho.alvo !== "prs" || !objeto(executor) || executor.tipo !== "claude-code") {
    throw new Error("a entrega review é só para PRs do GitHub com o Claude Code");
  }
  return "review";
}

// Forma do executor já gravado. Tudo que não é ausente, agente válido ou claude-code válido vira "invalido": nem agente nem
// claude-code, para nenhum executor pegar a rotina.
export function executorDe(cron) {
  const e = cron?.executor;
  if (e === undefined || e === null) return { tipo: "agente" };
  if (!objeto(e)) return { tipo: "invalido" };
  const chaves = Object.keys(e);
  if (e.tipo === "agente" && chaves.length === 1) return { tipo: "agente" };
  if (e.tipo === "claude-code" && chaves.every((k) => ["tipo", "conta", "repo"].includes(k))
    && typeof e.conta === "string" && NOME_CONTA.test(e.conta) && repoValido(e.repo) === e.repo) {
    return { tipo: "claude-code", conta: e.conta, repo: e.repo };
  }
  return { tipo: "invalido" };
}
