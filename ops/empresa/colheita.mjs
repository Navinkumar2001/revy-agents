#!/usr/bin/env node
// A colheita semanal: monta, para o dono, a lista numerada do que vale melhorar.
// Fontes: propostas pendentes da fila (as da reflexão noturna entre elas; "1, 3" aprova), erros
// repetidos da semana (estado/erros-AAAA-MM.log), sinais de uso da semana (ops/empresa/sinais.mjs) e achados
// de erro do lint. Quem entrega é ops/empresa/aprendizado.mjs. Nunca mostra a `frase` do registro de
// erros nem o texto dos sinais: só origem, tipo, contagens e datas.
// Erro que virou correção sai da lista: estado/colheita-estado.json guarda as chaves
// resolvidas e a data; o grupo só volta com ocorrência nova depois dela.
//
// Uso:
//   node ops/empresa/colheita.mjs [--json]
//   node ops/empresa/colheita.mjs resolver <numero|chave>   [--raiz <dir>]
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve as caminho } from "node:path";
import { pathToFileURL } from "node:url";
import { umaLinha } from "../rotinas/evento.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { lerErros } from "../comum/erros.mjs";
import { lint as lintar } from "../skills/lint.mjs";
import { arquivoColheitaEstado } from "../comum/caminhos.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { tx, txFrase } from "../comum/texto.mjs";
import { noFuso } from "../comum/fuso.mjs";

const JANELA_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_REPETIDO = 2;
const MAX_LINT = 5;
const VAZIO = "Colheita: nada novo esta semana.";

const FORMATO = noFuso("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" });
const diaDe = (ms) => FORMATO.format(new Date(ms));
const arquivoEstado = (raiz) => arquivoColheitaEstado(raiz);

// { resolvidos: { chave: ISO } }. Arquivo ausente, quebrado ou de outra forma vale como vazio.
export function lerEstado(raiz) {
  const resolvidos = {};
  try {
    const e = JSON.parse(readFileSync(arquivoEstado(raiz), "utf8"));
    if (e && typeof e.resolvidos === "object" && e.resolvidos && !Array.isArray(e.resolvidos)) {
      for (const [k, v] of Object.entries(e.resolvidos)) if (typeof v === "string" && Number.isFinite(Date.parse(v))) resolvidos[k] = v;
    }
  } catch {
    // ausente ou quebrado: recomeça vazio
  }
  return { resolvidos };
}

function errosDaJanela(raiz, agora) {
  const meses = new Set([diaDe(agora).slice(0, 7), diaDe(agora - JANELA_MS).slice(0, 7)]);
  return [...meses].flatMap((mes) => lerErros(raiz, { mes }))
    .filter((e) => { const t = Date.parse(e.quando); return t > agora - JANELA_MS && t <= agora; });
}

// Candidatos: erros repetidos primeiro (mais vezes antes), depois achados do lint.
// `lint` pode ser trocado nos testes.
// O último resultado completo do gate comportamental entra na colheita como
// falha de skill; não bloqueia propostas nem depende de a rodada semanal ter
// acabado agora.
function falhasDeSkills(raiz) {
  try {
    const pasta = join(raiz, "estado", "evals-resultados");
    const arquivos = readdirSync(pasta).filter((n) => /^skills-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort();
    const ultimo = arquivos.at(-1);
    if (!ultimo) return [];
    const r = JSON.parse(readFileSync(join(pasta, ultimo), "utf8"));
    return (Array.isArray(r?.skills) ? r.skills : [])
      .filter((s) => s.estado === "falhou")
      .slice(0, 5)
      .map((s) => ({
        chave: `skill:${s.nome}:${ultimo}`, fonte: "skill", nome: s.nome,
        casos: (Array.isArray(s.itens) ? s.itens : []).filter((i) => i.estado === "falhou").map((i) => i.caso).slice(0, 3),
        arquivo: `estado/evals-resultados/${ultimo}`,
      }));
  } catch {
    return [];
  }
}

export function colher(raiz, { agora = Date.now(), lint = lintar } = {}) {
  const { resolvidos } = lerEstado(raiz);
  const grupos = new Map();
  for (const e of errosDaJanela(raiz, agora)) {
    const chave = `erro:${e.origem}:${e.tipo}`;
    if (resolvidos[chave] && Date.parse(e.quando) <= Date.parse(resolvidos[chave])) continue;
    if (!grupos.has(chave)) grupos.set(chave, { chave, origem: e.origem, tipo: e.tipo, quandos: [], pessoas: new Set() });
    const g = grupos.get(chave);
    g.quandos.push(Date.parse(e.quando));
    if (e.pessoa) g.pessoas.add(e.pessoa);
  }
  const erros = [...grupos.values()].filter((g) => g.quandos.length >= MIN_REPETIDO)
    .map((g) => ({
      chave: g.chave, fonte: "erro", origem: g.origem, tipo: g.tipo, vezes: g.quandos.length, pessoas: g.pessoas.size,
      primeiro: diaDe(Math.min(...g.quandos)), ultimo: diaDe(Math.max(...g.quandos)),
    }))
    .sort((a, b) => b.vezes - a.vezes || a.chave.localeCompare(b.chave));

  let achados = [];
  try {
    achados = lint(raiz).categorias.filter((c) => c.nivel === "erro")
      .flatMap((c) => c.achados.map((a) => ({ regra: c.id, arquivo: a.arquivo, linha: a.linha, mensagem: a.mensagem })));
  } catch {
    // lint que quebra não derruba a colheita
  }
  const lints = achados.slice(0, MAX_LINT).map((a) => ({ chave: `lint:${a.arquivo ?? "-"}:${a.regra}`, fonte: "lint", ...a }));
  const skills = falhasDeSkills(raiz);
  return { candidatos: [...erros, ...skills, ...lints], omitidosLint: Math.max(0, achados.length - MAX_LINT) };
}

// Com os parênteses: palavra solta em idioma-en.mjs trocaria também o dado igual a ela nas respostas da API (tipo: "linha").
const ROTULO_PROPOSTA = { confirmacao: "(ainda vale?)", linha: "(linha)", skill: "(skill nova)", cron: "(rotina)", edicao: "(edição)", arquivo: "(anexo)" };
const NOME_SINAL = { recusa_sim: ["recusa de \"sim\"", "recusas de \"sim\""], recusa_fila: ["recusa na fila", "recusas na fila"], falha: ["falha registrada", "falhas registradas"], cortado: ["turno cortado", "turnos cortados"], reformulada: ["pergunta refeita", "perguntas refeitas"], reflexao: ["reflexão noturna", "reflexões noturnas"] };

// A colheita com o que mora no banco: propostas pendentes primeiro (são as que "1, 3" aprova), depois
// o resto de `colher`, e os sinais da semana contados por tipo. `sinais` e `pendentes` vêm de quem chama.
export async function colherTudo(raiz, { agora = Date.now(), sinais, pendentes, lint } = {}) {
  const base = colher(raiz, { agora, lint });
  const propostas = (pendentes ? await pendentes() : []).map((p) => ({ chave: `proposta:${p.id}`, fonte: p.tipo === "cron" && p.gatilho ? "rotina-evento" : "proposta", id: p.id, pessoa: p.pessoa, tipo: p.tipo ?? "linha", alvo: p.tipo === "skill" ? p.nome : p.tipo === "cron" ? umaLinha(p.nome ?? p.pedido ?? "", 80) : p.caminho ?? "", ...(p.tipo === "confirmacao" ? { linha: p.linha } : {}) }));
  const lidos = sinais ? await sinais.desde(agora - JANELA_MS, agora) : [];
  const porTipo = new Map();
  for (const s of lidos) porTipo.set(s.tipo, (porTipo.get(s.tipo) ?? 0) + 1);
  const resumo = [...porTipo].map(([tipo, vezes]) => ({ chave: `sinal:${tipo}`, fonte: "sinal", tipo, vezes }));
  const erros = base.candidatos.filter((c) => c.fonte === "erro"), skills = base.candidatos.filter((c) => c.fonte === "skill"), lints = base.candidatos.filter((c) => c.fonte === "lint");
  return { candidatos: [...propostas, ...erros, ...skills, ...resumo, ...lints], omitidosLint: base.omitidosLint };
}

const plural = (n, um, varios) => `${n} ${tx(n === 1 ? um : varios)}`;

export function formatar({ candidatos, omitidosLint = 0 }) {
  if (!candidatos.length) return tx(VAZIO);
  const linhas = candidatos.map((c, i) => {
    if (c.fonte === "proposta" && c.tipo === "confirmacao") return `${i + 1}. ${tx("Ainda vale?")} (${c.alvo}) ${String(c.linha ?? "").replace(/^- /, "").slice(0, 160)}`;
    if (c.fonte === "rotina-evento") return `${i + 1}. ${tx`Rotina por evento de @${c.pessoa} esperando no painel: ${c.alvo}`}`;
    if (c.fonte === "proposta") return `${i + 1}. ${tx`Proposta de @${c.pessoa} ${tx(ROTULO_PROPOSTA[c.tipo] ?? `(${c.tipo})`)}: ${c.alvo}`}`;
    if (c.fonte === "sinal") { const [um, varios] = NOME_SINAL[c.tipo] ?? [c.tipo, c.tipo]; return `${i + 1}. ${tx`Na semana: ${plural(c.vezes, um, varios)}`}`; }
    if (c.fonte === "skill") {
      const casos = Array.isArray(c.casos) && c.casos.length;
      return `${i + 1}. ${casos ? tx`Skill ${c.nome}: caso(s) ${c.casos.join(", ")} falharam (${c.arquivo})` : tx`Skill ${c.nome}: falhou (${c.arquivo})`}`;
    }
    if (c.fonte === "erro") {
      const onde = `${c.origem}/${c.tipo}`, pessoas = c.pessoas === 1 ? tx("1 pessoa") : tx`${c.pessoas} pessoas`;
      return `${i + 1}. ${c.primeiro === c.ultimo ? tx`Erro repetido: ${onde}, ${c.vezes} vezes, ${pessoas}, ${c.primeiro}` : tx`Erro repetido: ${onde}, ${c.vezes} vezes, ${pessoas}, ${c.primeiro} a ${c.ultimo}`}`;
    }
    const onde = c.arquivo ? `${c.arquivo}${c.linha ? `:${c.linha}` : ""}: ` : "";
    return `${i + 1}. Lint: ${onde}${txFrase(c.mensagem)}`;
  });
  if (omitidosLint) linhas.push(omitidosLint === 1 ? tx("(mais 1 achado do lint ficou de fora)") : tx`(mais ${omitidosLint} achados do lint ficaram de fora)`);
  return [tx("Colheita da semana:"), ...linhas].join("\n");
}

// Marca um grupo de erros como resolvido agora. Lint some sozinho quando corrigido.
export function resolver(raiz, chave, { agora = Date.now() } = {}) {
  if (typeof chave !== "string" || !chave.startsWith("erro:")) throw new Error("só erros repetidos se resolvem; achados do lint somem quando corrigidos");
  const estado = lerEstado(raiz);
  estado.resolvidos[chave] = new Date(agora).toISOString();
  gravarAtomico(arquivoEstado(raiz), JSON.stringify(estado, null, 2) + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(caminho(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const i = args.indexOf("--raiz");
  const raiz = caminho(i < 0 ? raizDoWorkspace() : args.splice(i, 2)[1] ?? ".");
  const uso = () => { console.error("uso: colheita.mjs [--json] | resolver <numero|chave>  [--raiz <dir>]"); process.exit(1); };
  const [comando, alvo] = args;
  if (args.length === 0 || (args.length === 1 && comando === "--json")) {
    const r = colher(raiz);
    console.log(comando === "--json" ? JSON.stringify(r, null, 2) : formatar(r));
  } else if (comando === "resolver" && alvo !== undefined && args.length === 2) {
    const { candidatos } = colher(raiz);
    const chave = /^\d+$/.test(alvo) ? candidatos[Number(alvo) - 1]?.chave : alvo;
    if (!chave) { console.error(`não há candidato ${alvo}`); process.exit(1); }
    try { resolver(raiz, chave); } catch (err) { console.error(err.message); process.exit(1); }
    console.log(`resolvido: ${chave}`);
  } else {
    uso();
  }
}
