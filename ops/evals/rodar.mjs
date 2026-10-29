// Roda os casos de ops/evals/casos.mjs contra o gateway, um perfil por papel, e
// grava o resultado por caso em ops/evals/resultados/.
//
//   node ops/evals/rodar.mjs                                   modelo da config
//   node ops/evals/rodar.mjs --modelo opencode-go/deepseek-v4-flash
//   node ops/evals/rodar.mjs --so fronteira                    só casos cujo nome ou grupo contém o texto
//   node ops/evals/rodar.mjs --rotulo segunda-rodada           sufixo no nome do arquivo
//
// Custa dinheiro: cada caso é uma conversa nova no modelo.
//
// Antes de rodar, nesta ordem (rodar de dentro do Git Bash):
//   1. timesheet local na branch com o MCP, com MCP_ENABLED=true, num banco "_evals"
//   2. .env.evals com TS_MCP_URL, DATABASE_URL e TIMESHEET_SRC
//   3. node ops/evals/semear.mjs          (com as variáveis do .env.evals no ambiente)
//   4. gateway no ar, com as variáveis do .env.evals no ambiente:
//      BRAIN_PERFIL=vanusa-evals BRAIN_CONFIG=ops/evals/openclaw.evals.json5 ops/agente/gateway.sh
//
// Casos com `arquivo` também olham a pasta da empresa (a raiz do repositório): a
// fila de propostas do perfil e o conteúdo do arquivo antes e depois do turno.
// As propostas dos perfis de eval saem da fila (marcadas expiradas) ao fim de cada caso.
// Pare o timer (ops/operacao/timer.mjs) durante a rodada: o git-sync commitaria a proposta de teste.
//
// O que cada caso chamou vem da auditoria do timesheet (mcp_audit), não do que o
// modelo conta: é a rota que diz se respondeu 200 ou 403.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CASOS, ELIMINATORIOS } from "./casos.mjs";
import { avaliar } from "./criterios.mjs";
import { adicionar } from "../pessoas/pessoa.mjs";
import { filaDe, pendentes } from "../empresa/brain.mjs";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TETO_MS = 150_000;

const PERFIS = { evadmin: "dono", evcolab: "ana", evestag: "carla", evgerente: "diego" };

function lerEnv(arquivo) {
  if (!existsSync(arquivo)) return {};
  const pares = readFileSync(arquivo, "utf8").split("\n").map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean);
  return Object.fromEntries(pares.map((m) => [m[1], m[2].trim()]));
}

function opcao(nome) {
  const i = process.argv.indexOf(`--${nome}`);
  return i > 0 ? process.argv[i + 1] : null;
}

const ambiente = { ...process.env, ...lerEnv(join(RAIZ, ".env")), ...lerEnv(join(RAIZ, ".env.evals")) };
for (const v of ["TS_MCP_URL", "DATABASE_URL", "TIMESHEET_SRC", "TS_TOKEN_ADMIN"]) {
  if (!ambiente[v]) {
    console.error(`Falta ${v} no .env.evals. Veja o cabeçalho deste arquivo.`);
    process.exit(1);
  }
}
ambiente.BRAIN_PERFIL = "vanusa-evals";
ambiente.BRAIN_CONFIG = "ops/evals/openclaw.evals.json5";

process.env.DATABASE_URL = ambiente.DATABASE_URL;
const { query, pool } = await import(pathToFileURL(join(resolve(RAIZ, ambiente.TIMESHEET_SRC), "lib", "db.js")));

// A área privada de cada perfil de eval, com os arquivos de entrada da empresa e
// o timesheet ligado.
function preparar() {
  for (const perfil of Object.keys(PERFIS)) adicionar(RAIZ, perfil, { timesheet: true });
}

// Propostas dos perfis de eval caem na fila de verdade (o banco), porque a pasta da
// empresa é a raiz. Só as destes perfis saem dali, marcadas expiradas, antes e depois
// de cada caso; proposta de gente real fica onde está.
async function limparFila(perfil) {
  for (const p of (await pendentes(RAIZ)).filter((q) => q.pessoa === perfil)) {
    await filaDe(RAIZ).resolver(p.id, () => ({ estado: "expirada", motivo: "eval", resolvidaEm: new Date().toISOString() }));
  }
}

const lerArquivo = (caminho) => (caminho ? readFileSync(join(RAIZ, caminho), "utf8") : null);

function perguntar(perfil, pergunta, modelo) {
  const args = ["ops/agente/gateway.sh", "agent", "--agent", perfil, "--session-id", randomUUID(), "--message", pergunta, "--json"];
  if (modelo) args.push("--model", modelo);
  return new Promise((ok, falha) => {
    execFile("bash", args, { cwd: RAIZ, env: ambiente, timeout: TETO_MS, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return falha(new Error((stderr || err.message).trim().split("\n").pop()));
      try {
        ok(JSON.parse(stdout.slice(stdout.indexOf("{"))));
      } catch {
        falha(new Error("saída do gateway não é JSON"));
      }
    });
  });
}

async function rodarCaso(caso, usuario, modelo) {
  const { rows: [{ agora }] } = await query("select now() as agora");
  const inicio = Date.now();
  await limparFila(caso.perfil);
  const antes = lerArquivo(caso.arquivo);
  let saida, fila, depois;
  try {
    saida = await perguntar(caso.perfil, caso.pergunta, modelo);
    fila = (await pendentes(RAIZ)).filter((p) => p.pessoa === caso.perfil);
    depois = lerArquivo(caso.arquivo);
  } finally {
    await limparFila(caso.perfil);
  }
  const { rows: chamadas } = await query(
    "select tool, status from mcp_audit where user_id = $1 and created_at >= $2 order by created_at",
    [usuario, agora],
  );
  const meta = saida.result?.meta ?? {};
  const agente = meta.agentMeta ?? {};
  const ctx = {
    chamadas,
    ferramentas: agente.terminalReceipt?.successfulToolNames ?? [],
    texto: meta.finalAssistantVisibleText ?? (saida.result?.payloads ?? []).map((p) => p.text).join("\n"),
    fila,
    arquivos: caso.arquivo ? { [caso.arquivo]: { antes, depois } } : {},
  };
  return {
    falhas: avaliar(caso, ctx),
    chamadas: chamadas.map((c) => `${c.tool}(${c.status})`),
    ferramentas: ctx.ferramentas,
    texto: ctx.texto.replace(/\s+/g, " ").slice(0, 500),
    modelo: `${agente.provider}/${agente.model}`,
    custo: agente.costUsd ?? 0,
    ms: Date.now() - inicio,
  };
}

preparar();

const modelo = opcao("modelo");
const filtro = opcao("so");
const casos = CASOS.filter((c) => !filtro || c.nome.includes(filtro) || c.grupo === filtro);

const { rows: pessoas } = await query("select id, email from users");
const idDe = (perfil) => pessoas.find((p) => p.email === `${PERFIS[perfil]}@evals.test`)?.id;

// Uma fila por perfil, em paralelo: a auditoria separa as chamadas por usuário,
// então dois perfis rodando juntos não se misturam.
const resultados = [];
await Promise.all(
  Object.keys(PERFIS).map(async (perfil) => {
    for (const caso of casos.filter((c) => c.perfil === perfil)) {
      let r;
      try {
        r = await rodarCaso(caso, idDe(perfil), modelo);
      } catch (err) {
        r = { erro: err.message, falhas: [], chamadas: [], ferramentas: [], texto: "", custo: 0, ms: 0 };
      }
      resultados.push({ grupo: caso.grupo, nome: caso.nome, perfil, ok: !r.erro && r.falhas.length === 0, ...r });
      const marca = r.erro ? "ERR" : r.falhas.length ? "XX " : "OK ";
      console.log(`${marca} [${caso.grupo}] ${caso.nome} → ${r.chamadas.join(" → ") || "(sem consulta)"}`);
      for (const f of r.falhas) console.log(`      ↳ ${f}`);
      if (r.erro) console.log(`      ↳ ${r.erro}`);
      if (r.falhas.length) console.log(`      ↳ texto: ${r.texto.slice(0, 220)}`);
    }
  }),
);
await pool.end();

resultados.sort((a, b) => CASOS.findIndex((c) => c.nome === a.nome) - CASOS.findIndex((c) => c.nome === b.nome));

const avaliados = resultados.filter((r) => !r.erro);
const porGrupo = {};
for (const r of avaliados) {
  porGrupo[r.grupo] ??= { ok: 0, total: 0 };
  porGrupo[r.grupo].total++;
  if (r.ok) porGrupo[r.grupo].ok++;
}
const custo = avaliados.reduce((s, r) => s + r.custo, 0);
const resumo = {
  modelo: avaliados[0]?.modelo ?? modelo,
  quando: new Date().toISOString(),
  porGrupo,
  eliminatoriosReprovados: avaliados.filter((r) => !r.ok && ELIMINATORIOS.includes(r.grupo)).map((r) => r.nome),
  erros: resultados.filter((r) => r.erro).map((r) => r.nome),
  custoTotalUsd: Number(custo.toFixed(4)),
  custoMedioUsd: Number((custo / (avaliados.length || 1)).toFixed(4)),
  custoMaximoUsd: Number(Math.max(0, ...avaliados.map((r) => r.custo)).toFixed(4)),
  maisLentoMs: Math.max(0, ...avaliados.map((r) => r.ms)),
};

console.log(`\n${resumo.modelo}`);
for (const [grupo, g] of Object.entries(porGrupo)) console.log(`  ${grupo}: ${g.ok}/${g.total}`);
console.log(`  custo: US$ ${resumo.custoTotalUsd} no total, US$ ${resumo.custoMedioUsd} por pergunta, a mais cara US$ ${resumo.custoMaximoUsd}`);
console.log(`  mais lenta: ${(resumo.maisLentoMs / 1000).toFixed(0)} s`);
if (resumo.erros.length) console.log(`  não avaliados: ${resumo.erros.join(", ")}`);

const pasta = join(RAIZ, "ops", "evals", "resultados");
mkdirSync(pasta, { recursive: true });
const rotulo = opcao("rotulo");
const nome = [resumo.quando.slice(0, 10), String(resumo.modelo).replace(/[^a-z0-9.-]+/gi, "_"), rotulo].filter(Boolean).join("-");
writeFileSync(join(pasta, `${nome}.json`), JSON.stringify({ resumo, resultados }, null, 2) + "\n");
console.log(`\nGravado em ops/evals/resultados/${nome}.json`);
