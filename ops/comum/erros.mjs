#!/usr/bin/env node
// O registro de erros do agente: um arquivo por mês, estado/erros-AAAA-MM.log, uma
// linha JSON por erro. Fica fora do git (*.log) e fora do alcance dos agentes
// (ops/ não está na lista do que ops/empresa/brain.mjs deixa ler). Não guarda o texto
// de resposta nem dado de integração: frases controladas nas fontes de produção.
// Importa só node:* e git-sync.mjs: brain, pessoa e crons é que importam este.
//
// Uso:
//   node ops/comum/erros.mjs listar [--mes AAAA-MM] [--pessoa <slug>] [--origem <origem>]
//   node ops/comum/erros.mjs resumo [--mes AAAA-MM]      [--raiz <dir>]
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { acharSegredos } from "../empresa/git-sync.mjs";
import { arquivoErros } from "./caminhos.mjs";
import { raizDoWorkspace } from "./raizes.mjs";

const FUSO = "America/Sao_Paulo";
const ORIGENS = ["tool", "cron", "timer", "agente", "mcps"];
const SLUG = /^[a-z][a-z0-9-]*$/;
// Os mesmos controles que ops/empresa/brain.mjs recusa: C0, C1, separadores de linha e direção do texto.
const CONTROLE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
const MAX_TIPO = 40;
const MAX_FRASE = 200;
const OMITIDA = "(omitida: parecia conter segredo)";

const FORMATO = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" });
// "AAAA-MM-DD" do instante, no dia de São Paulo.
export const diaDe = (ms) => FORMATO.format(new Date(ms));
const mesDe = (ms) => diaDe(ms).slice(0, 7);

export function limparFrase(frase) {
  const unica = String(frase ?? "").replace(/\r\n|[\r\n]/g, " ").replace(CONTROLE, "").replace(/\s+/g, " ").trim();
  return acharSegredos(unica).length ? OMITIDA : unica.slice(0, MAX_FRASE);
}

function limparTipo(tipo) {
  const t = String(tipo ?? "").toLowerCase().replace(/[^a-z0-9_.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, MAX_TIPO);
  return t || "outro";
}

export function lerErros(raiz, { mes = mesDe(Date.now()), pessoa, origem } = {}) {
  const arquivo = arquivoErros(raiz, mes);
  let texto;
  try { texto = readFileSync(arquivo, "utf8"); }
  catch (err) { if (err.code === "ENOENT") return []; throw err; }
  const erros = [];
  for (const l of texto.split("\n")) {
    try {
      const e = JSON.parse(l);
      if (e && !Array.isArray(e) && typeof e.quando === "string" && Number.isFinite(Date.parse(e.quando))
        && (e.pessoa === null || typeof e.pessoa === "string" && SLUG.test(e.pessoa))
        && ORIGENS.includes(e.origem) && typeof e.tipo === "string" && /^[a-z0-9_.-]{1,40}$/.test(e.tipo)
        && typeof e.frase === "string") erros.push(e);
    } catch {
      // linha cortada ou editada à mão: ignorada
    }
  }
  return erros.filter((e) => (pessoa === undefined || e.pessoa === pessoa) && (origem === undefined || e.origem === origem));
}

const mesmoDia = (e, agora) => typeof e.quando === "string" && diaDe(Date.parse(e.quando)) === diaDe(agora);

// Quantos erros dessa pessoa, origem e tipo já foram registrados no dia de `agora`.
export function contarDoDia(raiz, { pessoa, origem, tipo, agora = Date.now() }) {
  return lerErros(raiz, { mes: mesDe(agora), pessoa, origem }).filter((e) => e.tipo === tipo && mesmoDia(e, agora)).length;
}

// Devolve true se gravou. Argumento inválido lança; falha de disco, não: registrar erro não derruba quem chamou.
export function registrarErro(raiz, { pessoa = null, origem, tipo, frase, agora = Date.now(), unico = false }) {
  if (!ORIGENS.includes(origem)) throw new Error(`origem inválida: use ${ORIGENS.join(", ")}`);
  if (pessoa !== null && !(typeof pessoa === "string" && SLUG.test(pessoa))) throw new Error("pessoa inválida");
  const linha = { quando: new Date(agora).toISOString(), pessoa, origem, tipo: limparTipo(tipo), frase: limparFrase(frase) };
  try {
    if (unico && lerErros(raiz, { mes: mesDe(agora), pessoa: linha.pessoa, origem }).some((e) => e.tipo === linha.tipo && e.frase === linha.frase && mesmoDia(e, agora))) return false;
    const arquivo = arquivoErros(raiz, mesDe(agora));
    mkdirSync(dirname(arquivo), { recursive: true });
    appendFileSync(arquivo, JSON.stringify(linha) + "\n");
    return true;
  } catch {
    return false;
  }
}

function contar(lista) {
  const c = {};
  for (const x of lista) Object.defineProperty(c, x, { value: (Object.hasOwn(c, x) ? c[x] : 0) + 1, enumerable: true, configurable: true });
  return c;
}

export function resumir(erros) {
  const frases = Object.entries(contar(erros.map((e) => e.frase))).filter(([, n]) => n > 1);
  return {
    total: erros.length,
    porOrigem: contar(erros.map((e) => e.origem)),
    porTipo: contar(erros.map((e) => e.tipo)),
    porPessoa: contar(erros.map((e) => e.pessoa ?? "(ninguém)")),
    repetidos: frases.sort((a, b) => b[1] - a[1]).slice(0, 10).map(([frase, vezes]) => ({ frase, vezes })),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const opcao = (nome) => {
    const i = args.indexOf(nome);
    if (i < 0) return undefined;
    return args.splice(i, 2)[1];
  };
  const raiz = resolve(opcao("--raiz") ?? raizDoWorkspace());
  const filtros = { mes: opcao("--mes"), pessoa: opcao("--pessoa"), origem: opcao("--origem") };
  for (const k of Object.keys(filtros)) if (filtros[k] === undefined) delete filtros[k];
  const [comando] = args;
  if (comando === "listar") {
    // A linha vai ao terminal: a frase já saiu limpa na gravação, mas o arquivo pode ter sido editado.
    for (const e of lerErros(raiz, filtros)) console.log([e.quando, e.pessoa ?? "-", e.origem, e.tipo, e.frase].map((c) => String(c).replace(CONTROLE, "?")).join("\t"));
  } else if (comando === "resumo") {
    console.log(JSON.stringify(resumir(lerErros(raiz, { mes: filtros.mes })), null, 2));
  } else {
    console.error("uso: erros.mjs listar [--mes AAAA-MM] [--pessoa <slug>] [--origem <origem>] | resumo [--mes AAAA-MM]  [--raiz <dir>]");
    process.exit(1);
  }
}
