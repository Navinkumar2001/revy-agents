import test from "node:test";
import assert from "node:assert/strict";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { avisar, avisarNoTelegram, listarAvisos, marcarVisto, textoDoAviso } from "./avisos.mjs";
import { inserirLead } from "./leads.mjs";

const lead = (b) => inserirLead(b, { agente: "vendas", canal: "whatsapp", nome: "Zuki", telefone: "+5551999990001", chaveTelefone: "5199990001" });

test("dois avisos do mesmo lead e tipo são um só; visto e nova chegada abrem outro", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const l = await lead(b);
  const a = await avisar(b, { agente: "vendas", lead: l, tipo: "respondeu" });
  const c = await avisar(b, { agente: "vendas", lead: l, tipo: "respondeu" });
  assert.deepEqual([a.novo, c.novo, c.id], [true, false, a.id]);
  assert.equal((await listarAvisos(b, { agente: "vendas" })).length, 1);
  await marcarVisto(b, a.id, "dono");
  const d = await avisar(b, { agente: "vendas", lead: l, tipo: "respondeu" });
  assert.equal(d.novo, true);
  assert.notEqual(d.id, a.id);
});

test("o aviso do agente (sem lead) também não duplica", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const a = await avisar(b, { agente: "vendas", tipo: "desconectado" });
  assert.equal((await avisar(b, { agente: "vendas", tipo: "desconectado" })).novo, false);
  assert.equal(a.novo, true);
});

test("o texto enviado ao Telegram não leva o telefone", async () => {
  const SENTINELA = "+5551999900077";
  const enviadas = [];
  const texto = textoDoAviso("respondeu", { nomeExibicao: "Zuki" });
  assert.equal(texto, "Zuki respondeu.");
  const mod = await import("node:fs");
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = mod;
  const { tmpdir } = await import("node:os");
  const { join, dirname } = await import("node:path");
  const { arquivoAgentes, arquivoPessoas } = await import("../comum/caminhos.mjs");
  const raiz = mkdtempSync(join(tmpdir(), "avisos-"));
  try {
    mkdirSync(dirname(arquivoAgentes(raiz)), { recursive: true });
    writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true, telegram: { id: 4242 } } }));
    writeFileSync(arquivoAgentes(raiz), JSON.stringify({ agentes: { vendas: { nome: "Vendas", personagem: "prospeccao", faz: "", instrucoes: "", contas: [], prospeccao: {}, telegram: { usuario: "vendas_bot", id: 777 } } } }));
    const ok = await avisarNoTelegram({ raiz, agente: "vendas", dono: "ana", texto, link: "/prospeccao?agente=vendas&lead=1" },
      { variaveis: () => ({ TELEGRAM_BOT_TOKEN_VENDAS: "tok" }), enviar: async (_c, m) => { enviadas.push(m.texto); } });
    assert.equal(ok, true);
    assert.match(enviadas[0], /Zuki respondeu\./);
    assert.ok(!enviadas[0].includes(SENTINELA) && !/\d{8}/.test(enviadas[0]));
  } finally { rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); }
});
