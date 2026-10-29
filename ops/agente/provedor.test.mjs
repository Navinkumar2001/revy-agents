import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { SEM_SALDO, lerProvedores, medirProvedores, problemasDoProvedor, provedoresDaConfig, situacaoDosProvedores } from "./provedor.mjs";
import { rodadaDoVigia, verificar } from "../operacao/vigia.mjs";
import { arquivoPessoas, arquivoTetos } from "../comum/caminhos.mjs";

// 12h de sábado em São Paulo.
const AGORA = Date.parse("2026-10-10T15:00:00Z");
const MIN = 60 * 1000;
const HORA = 60 * MIN;
const CHAVES = { OPENCODE_API_KEY: "CHAVE_SECRETA_GO", DEEPSEEK_API_KEY: "CHAVE_SECRETA_DS" };

function raiz() {
  const r = mkdtempSync(join(tmpdir(), "provedor-"));
  execFileSync("git", ["init", "-q", r]);
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  writeFileSync(join(r, ".git/brain-crons-estado.json"), JSON.stringify({ ultimaRodada: AGORA }));
  return r;
}

// Resposta de GET /user/balance no formato de https://api-docs.deepseek.com/api/get-user-balance.
const saldo = (total, { moeda = "USD", disponivel = true } = {}) => ({ is_available: disponivel, balance_infos: [{ currency: moeda, total_balance: total, granted_balance: "0.00", topped_up_balance: total }] });

// Um provedor de mentira: anota cada pedido e responde por host.
function rede({ go = 200, deepseek = saldo("12.50") } = {}) {
  const pedidos = [];
  const buscar = async (url, init) => {
    pedidos.push({ url, init });
    if (url.startsWith("https://opencode.ai/")) {
      if (go === "cai") throw new Error("ECONNRESET");
      return { status: go, json: async () => ({}) };
    }
    if (typeof deepseek === "number") return { status: deepseek, json: async () => ({ error: { message: "CORPO_DE_ERRO" } }) };
    return { status: 200, json: async () => deepseek };
  };
  return { pedidos, buscar, para: (host) => pedidos.filter((p) => p.url.includes(host)) };
}

const medir = (r, net, extra = {}) => medirProvedores({ raiz: r, ambiente: CHAVES, buscar: net.buscar, agora: AGORA, ...extra });
const de = (r, id) => situacaoDosProvedores(r).find((p) => p.id === id);

test("principal e reserva saem da config do gateway", () => {
  assert.deepEqual(provedoresDaConfig().map((p) => [p.id, p.papel, p.ref]), [["opencode-go", "principal", "opencode-go/deepseek-v4.1-flash"], ["deepseek", "reserva", "deepseek/deepseek-v4.1-flash"]]);
});

test("antes da primeira medição nada é afirmado e nada é problema", () => {
  const r = raiz();
  assert.deepEqual(situacaoDosProvedores(r).map((p) => [p.estado, p.saldo, p.motivo, p.quando]), [["sem-medicao", null, "ainda não medido", null], ["sem-medicao", null, "ainda não medido", null]]);
  assert.deepEqual(problemasDoProvedor(r), []);
});

test("DeepSeek: lê o saldo no formato da doc; OpenCode Go: chamada de 1 token e saldo nulo com motivo fixo", async () => {
  const r = raiz();
  const net = rede();
  await medir(r, net);
  assert.deepEqual(de(r, "deepseek"), { id: "deepseek", papel: "reserva", modelo: "deepseek/deepseek-v4.1-flash", estado: "ok", falha: null, saldo: { valor: 12.5, moeda: "USD" }, motivo: null, quando: new Date(AGORA).toISOString(), piso: 2, abaixoDoPiso: false });
  assert.deepEqual(de(r, "opencode-go"), { id: "opencode-go", papel: "principal", modelo: "opencode-go/deepseek-v4.1-flash", estado: "ok", falha: null, saldo: null, motivo: SEM_SALDO, quando: new Date(AGORA).toISOString(), piso: null, abaixoDoPiso: false });
  const [go] = net.para("opencode.ai");
  assert.equal(go.url, "https://opencode.ai/zen/go/v1/chat/completions");
  const corpo = JSON.parse(go.init.body);
  assert.equal(corpo.max_tokens, 1);
  assert.equal(corpo.model, "deepseek-v4.1-flash");
  assert.ok(go.init.headers["x-opencode-session"]);
  const [ds] = net.para("deepseek.com");
  assert.equal(ds.url, "https://api.deepseek.com/user/balance");
  assert.equal(ds.init.headers.Authorization, "Bearer CHAVE_SECRETA_DS");
  assert.deepEqual(problemasDoProvedor(r), []);
});

test("a chave nunca vai para o arquivo de estado nem para o que o painel lê", async () => {
  const r = raiz();
  await medir(r, rede({ go: 401, deepseek: 401 }));
  const tudo = readFileSync(join(r, ".git/brain-provedor.json"), "utf8") + JSON.stringify(situacaoDosProvedores(r)) + JSON.stringify(problemasDoProvedor(r));
  for (const segredo of ["CHAVE_SECRETA", "CORPO_DE_ERRO", "Bearer"]) assert.ok(!tudo.includes(segredo), segredo);
});

test("chave recusada, saldo zerado e provedor mudo viram problema com texto fixo", async () => {
  const casos = [
    [{ go: 401 }, "provedor:opencode-go", "provedor opencode-go (principal): chave recusada"],
    [{ go: 402 }, "provedor:opencode-go", "provedor opencode-go (principal): sem saldo ou cota esgotada"],
    [{ go: 429 }, "provedor:opencode-go", "provedor opencode-go (principal): sem saldo ou cota esgotada"],
    [{ go: 500 }, "provedor:opencode-go", "provedor opencode-go (principal): conferência com erro"],
    [{ go: "cai" }, "provedor:opencode-go", "provedor opencode-go (principal): sem resposta"],
    [{ deepseek: 401 }, "provedor:deepseek", "provedor deepseek (reserva): chave recusada"],
    [{ deepseek: saldo("0.00", { disponivel: false }) }, "provedor:deepseek", "provedor deepseek (reserva): sem saldo ou cota esgotada"],
    [{ deepseek: { is_available: true, balance_infos: [{ currency: "USD", total_balance: "muito" }] } }, "provedor:deepseek", "provedor deepseek (reserva): conferência com erro"],
  ];
  for (const [resposta, chave, detalhe] of casos) {
    const r = raiz();
    await medir(r, rede(resposta));
    assert.deepEqual(problemasDoProvedor(r), [{ chave, detalhe }]);
  }
});

test("saldo abaixo do piso avisa, e o piso vem de config/tetos.json", async () => {
  const r = raiz();
  await medir(r, rede({ deepseek: saldo("1.50") }));
  assert.deepEqual(problemasDoProvedor(r), [{ chave: "provedor:deepseek:piso", detalhe: "provedor deepseek (reserva): saldo em US$ 1.50, abaixo do piso de US$ 2.00" }]);
  assert.equal(de(r, "deepseek").abaixoDoPiso, true);
  writeFileSync(arquivoTetos(r), JSON.stringify({ pisoSaldo: { USD: 1 } }));
  assert.deepEqual(problemasDoProvedor(r), []);
  // Conta em yuan usa o piso em yuan.
  const cny = raiz();
  await medir(cny, rede({ deepseek: saldo("10.00", { moeda: "CNY" }) }));
  assert.equal(problemasDoProvedor(cny)[0].detalhe, "provedor deepseek (reserva): saldo em CN¥ 10.00, abaixo do piso de CN¥ 15.00");
});

test("sem chave não há chamada nem problema: o painel mostra o motivo", async () => {
  const r = raiz();
  const net = rede();
  await medirProvedores({ raiz: r, ambiente: { OPENCODE_API_KEY: "CHAVE_SECRETA_GO", DEEPSEEK_API_KEY: "" }, buscar: net.buscar, agora: AGORA });
  assert.equal(net.para("deepseek.com").length, 0);
  assert.deepEqual([de(r, "deepseek").estado, de(r, "deepseek").motivo], ["sem-chave", "chave ausente"]);
  assert.deepEqual(problemasDoProvedor(r), []);
});

test("a chamada que gasta token sai uma vez por dia; o saldo, a cada 15 minutos", async () => {
  const r = raiz();
  const net = rede();
  // Rodadas de 5 em 5 minutos durante 3 horas.
  for (let t = 0; t <= 3 * HORA; t += 5 * MIN) await medir(r, net, { agora: AGORA + t });
  assert.equal(net.para("opencode.ai").length, 1);
  assert.equal(net.para("deepseek.com").length, 13);
  // Na madrugada seguinte ainda não; depois das 6h de São Paulo, de novo.
  await medir(r, net, { agora: Date.parse("2026-10-11T08:00:00Z") });
  assert.equal(net.para("opencode.ai").length, 1);
  await medir(r, net, { agora: Date.parse("2026-10-11T09:05:00Z") });
  await medir(r, net, { agora: Date.parse("2026-10-11T09:10:00Z") });
  assert.equal(net.para("opencode.ai").length, 2);
  await medir(r, net, { agora: Date.parse("2026-10-11T09:15:00Z"), forcar: true });
  assert.equal(net.para("opencode.ai").length, 3);
});

test("enquanto falha, confere de novo a cada rodada, e o problema some quando volta", async () => {
  const r = raiz();
  const ruim = rede({ go: 401 });
  await medir(r, ruim);
  await medir(r, ruim, { agora: AGORA + 5 * MIN });
  assert.equal(ruim.para("opencode.ai").length, 2);
  await medir(r, rede(), { agora: AGORA + 10 * MIN });
  assert.deepEqual(problemasDoProvedor(r), []);
});

test("arquivo de estado editado à mão só passa campos conferidos", () => {
  const r = raiz();
  writeFileSync(join(r, ".git/brain-provedor.json"), JSON.stringify({
    deepseek: { estado: "ok", quando: AGORA, saldo: { valor: 3, moeda: "USD", extra: "VAZOU" }, chave: "VAZOU" },
    "opencode-go": { estado: "inventado", quando: AGORA },
    "../x": { estado: "ok", quando: AGORA },
  }));
  assert.deepEqual(lerProvedores(r), { deepseek: { estado: "ok", quando: AGORA, saldo: { valor: 3, moeda: "USD" } } });
  writeFileSync(join(r, ".git/brain-provedor.json"), "{");
  assert.deepEqual(lerProvedores(r), {});
});

test("o vigia lê o problema do provedor e só manda email na segunda rodada seguida", async () => {
  const r = raiz();
  const gateway = async () => ({ json: async () => ({ ready: true, failing: [] }) });
  await medir(r, rede({ deepseek: 401 }));
  assert.deepEqual(await verificar({ raiz: r, agora: AGORA, buscar: gateway, ambiente: {} }), [{ chave: "provedor:deepseek", detalhe: "provedor deepseek (reserva): chave recusada" }]);
  const emails = [];
  const enviar = async (m) => { emails.push(m.assunto); };
  await rodadaDoVigia({ raiz: r, agora: AGORA, buscar: gateway, enviar, ambiente: {} });
  assert.deepEqual(emails, []);
  await rodadaDoVigia({ raiz: r, agora: AGORA + 5 * MIN, buscar: gateway, enviar, ambiente: {} });
  assert.deepEqual(emails, ["[brain] provedor deepseek (reserva): chave recusada"]);
});
