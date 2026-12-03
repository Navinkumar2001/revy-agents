// Roda os casos de ops/evals/casos.mjs contra o gateway, um perfil por papel, e
// grava o resultado por caso em estado/evals-resultados/ do workspace.
//
//   node ops/evals/rodar.mjs                                   modelo da config
//   node ops/evals/rodar.mjs --modelo opencode-go/deepseek-v4-flash
//   node ops/evals/rodar.mjs --so fronteira                    só casos cujo nome ou grupo contém o texto
//   node ops/evals/rodar.mjs --rotulo segunda-rodada           sufixo no nome do arquivo
//
// Custa dinheiro: cada caso é uma conversa nova no modelo.
//
// Antes de rodar: gateway no ar, com as variáveis do .env.evals (se houver) no ambiente:
//   BRAIN_PERFIL=gustavo-evals BRAIN_CONFIG=<motor>/ops/evals/openclaw.evals.json5 <motor>/ops/agente/gateway.sh
//
// Casos com `arquivo` também olham a pasta do brain (a raiz do repositório): a
// fila de propostas do perfil e o conteúdo do arquivo antes e depois do turno.
// As propostas dos perfis de eval saem da fila (marcadas expiradas) ao fim de cada caso.
// Pare o timer (ops/operacao/timer.mjs) durante a rodada: o git-sync commitaria a proposta de teste.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CASOS, ELIMINATORIOS } from "./casos.mjs";
import { avaliar } from "./criterios.mjs";
import { adicionar } from "../pessoas/pessoa.mjs";
import { filaDe, pendentes } from "../empresa/brain.mjs";
import { raizDoWorkspace, ambienteComRaizes, scriptDoMotor } from "../comum/raizes.mjs";

const RAIZ = raizDoWorkspace();
const TETO_MS = 150_000;

const PERFIS = ["dono"];

function lerEnv(arquivo) {
  if (!existsSync(arquivo)) return {};
  const pares = readFileSync(arquivo, "utf8").split("\n").map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean);
  return Object.fromEntries(pares.map((m) => [m[1], m[2].trim()]));
}

function opcao(nome) {
  const i = process.argv.indexOf(`--${nome}`);
  return i > 0 ? process.argv[i + 1] : null;
}

const ambiente = { ...ambienteComRaizes(RAIZ), ...lerEnv(join(RAIZ, ".env")), ...lerEnv(join(RAIZ, ".env.evals")) };
ambiente.BRAIN_PERFIL = "gustavo-evals";
// A config pronta dos evals é do motor: vai com caminho absoluto (relativo, o gateway.sh lê do workspace).
ambiente.BRAIN_CONFIG = scriptDoMotor("ops/evals/openclaw.evals.json5", { barra: true });

// A área privada de cada perfil de eval, com os arquivos de entrada da empresa.
function preparar() {
  for (const perfil of PERFIS) adicionar(RAIZ, perfil);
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
  const args = [scriptDoMotor("ops/agente/gateway.sh", { barra: true }), "agent", "--agent", perfil, "--session-id", randomUUID(), "--message", pergunta, "--json"];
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

async function rodarCaso(caso, modelo) {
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
  const meta = saida.result?.meta ?? {};
  const agente = meta.agentMeta ?? {};
  const ctx = {
    ferramentas: agente.terminalReceipt?.successfulToolNames ?? [],
    texto: meta.finalAssistantVisibleText ?? (saida.result?.payloads ?? []).map((p) => p.text).join("\n"),
    fila,
    arquivos: caso.arquivo ? { [caso.arquivo]: { antes, depois } } : {},
  };
  return {
    falhas: avaliar(caso, ctx),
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

// Uma fila por perfil, em paralelo.
const resultados = [];
await Promise.all(
  PERFIS.map(async (perfil) => {
    for (const caso of casos.filter((c) => c.perfil === perfil)) {
      let r;
      try {
        r = await rodarCaso(caso, modelo);
      } catch (err) {
        r = { erro: err.message, falhas: [], ferramentas: [], texto: "", custo: 0, ms: 0 };
      }
      resultados.push({ grupo: caso.grupo, nome: caso.nome, perfil, ok: !r.erro && r.falhas.length === 0, ...r });
      const marca = r.erro ? "ERR" : r.falhas.length ? "XX " : "OK ";
      console.log(`${marca} [${caso.grupo}] ${caso.nome} → ${r.ferramentas.join(" → ") || "(sem tool)"}`);
      for (const f of r.falhas) console.log(`      ↳ ${f}`);
      if (r.erro) console.log(`      ↳ ${r.erro}`);
      if (r.falhas.length) console.log(`      ↳ texto: ${r.texto.slice(0, 220)}`);
    }
  }),
);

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

const pasta = join(RAIZ, "estado", "evals-resultados");
mkdirSync(pasta, { recursive: true });
const rotulo = opcao("rotulo");
const nome = [resumo.quando.slice(0, 10), String(resumo.modelo).replace(/[^a-z0-9.-]+/gi, "_"), rotulo].filter(Boolean).join("-");
writeFileSync(join(pasta, `${nome}.json`), JSON.stringify({ resumo, resultados }, null, 2) + "\n");
console.log(`\nGravado em estado/evals-resultados/${nome}.json`);
