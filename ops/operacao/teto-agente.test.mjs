// Limite de gasto por dia de um agente (Ajustes, Agentes): grava, libera só hoje e a guarda do gateway para o agente.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarGuarda, definirTetoDoAgente, diarioEmMemoria, lerTetos, tetoDoAgente, FRASE_TETO_AGENTE } from "./consumo.mjs";
import { arquivoPessoas } from "../comum/caminhos.mjs";
import { diaDe } from "../comum/erros.mjs";

const AGORA = Date.parse("2026-12-23T15:00:00Z");

test("o agente para no limite, para o dono também, e volta com Liberar mais; os outros seguem", async (t) => {
  const raiz = await mkdtemp(join(tmpdir(), "teto-")); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, "config"), { recursive: true });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  assert.equal(tetoDoAgente(lerTetos(raiz), "horta", AGORA), null);
  definirTetoDoAgente(raiz, "horta", { usd: 1 }, AGORA);
  const diario = diarioEmMemoria();
  await diario.gravar({ dia: diaDe(AGORA), quando: AGORA, pessoas: { ana: { sessoes: { r: { custoUsd: 9 } } }, "ana--horta": { sessoes: { s: { custoUsd: 1.2 } } } } });
  const estado = join(raiz, "openclaw"); await mkdir(join(estado, "agents", "ana--horta"), { recursive: true });
  const guarda = criarGuarda({ raiz, estado, agora: () => AGORA, maxIdadeMs: 60_000, diario });
  assert.equal((await guarda.antesDaResposta({ agentId: "ana--horta", corpo: "oi" }))?.reply.text, FRASE_TETO_AGENTE);
  assert.equal(await guarda.antesDaResposta({ agentId: "ana", corpo: "oi" }), undefined);
  // No idioma de quem fala com o agente.
  await mkdir(join(raiz, "config", "perfis"), { recursive: true });
  await writeFile(join(raiz, "config", "perfis", "ana.json"), JSON.stringify({ idioma: "en" }));
  assert.match((await guarda.antesDaResposta({ agentId: "ana--horta", corpo: "oi" })).reply.text, /^I reached my spending limit/);
  definirTetoDoAgente(raiz, "horta", { usd: 0.5, liberar: true }, AGORA);
  assert.deepEqual(tetoDoAgente(lerTetos(raiz), "horta", AGORA), { usdPorDia: 1.5, base: 1, extraHoje: 0.5 });
  assert.equal(await guarda.antesDaResposta({ agentId: "ana--horta", corpo: "oi" }), undefined);
  definirTetoDoAgente(raiz, "horta", { usd: null }, AGORA);
  assert.equal(tetoDoAgente(lerTetos(raiz), "horta", AGORA), null);
  assert.throws(() => definirTetoDoAgente(raiz, "horta", { usd: -1 }, AGORA), /valor/);
});
