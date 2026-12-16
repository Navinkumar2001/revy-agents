import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { arquivoAgentes, arquivoPessoas } from "../comum/caminhos.mjs";
import { avisarNoTelegram } from "./aviso-telegram.mjs";

function raizCom(t, { bot = true, telegram = true } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "aviso-tg-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  mkdirSync(dirname(arquivoAgentes(raiz)), { recursive: true });
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true, ...(telegram && { telegram: { id: 4242 } }) } }));
  writeFileSync(arquivoAgentes(raiz), JSON.stringify({ agentes: { vendas: { nome: "Vendas", personagem: "prospeccao", faz: "", instrucoes: "", contas: [], prospeccao: {}, ...(bot && { telegram: { usuario: "vendas_bot", id: 777 } }) } } }));
  return raiz;
}
const dep = (enviadas, falha) => ({ variaveis: () => ({ TELEGRAM_BOT_TOKEN_VENDAS: "tok" }), enviar: async (cfg, msg) => { if (falha) throw new Error("rede"); enviadas.push([cfg, msg]); } });

test("avisarNoTelegram: manda pelo bot do agente ao chat do dono, sem telefone nem texto de lead", async (t) => {
  const enviadas = [];
  assert.equal(await avisarNoTelegram({ raiz: raizCom(t), agente: "vendas", dono: "ana", link: "/prospeccao?agente=vendas" }, dep(enviadas)), true);
  assert.deepEqual([enviadas[0][0], enviadas[0][1].para], [{ token: "tok", dono: 4242 }, "dono"]);
  assert.match(enviadas[0][1].texto, /Vendas está esperando você/);
});

test("avisarNoTelegram: sem bot, sem Telegram do dono ou sem token não faz nada; falha de envio não lança", async (t) => {
  const enviadas = [];
  assert.equal(await avisarNoTelegram({ raiz: raizCom(t, { bot: false }), agente: "vendas", dono: "ana", link: "/x" }, dep(enviadas)), false);
  assert.equal(await avisarNoTelegram({ raiz: raizCom(t, { telegram: false }), agente: "vendas", dono: "ana", link: "/x" }, dep(enviadas)), false);
  assert.equal(await avisarNoTelegram({ raiz: raizCom(t), agente: "vendas", dono: "ana", link: "/x" }, { ...dep(enviadas), variaveis: () => ({}) }), false);
  assert.equal(enviadas.length, 0);
  assert.equal(await avisarNoTelegram({ raiz: raizCom(t), agente: "vendas", dono: "ana", link: "/x" }, dep(enviadas, true)), false);
});
