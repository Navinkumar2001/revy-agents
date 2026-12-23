import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { criarPorteiro, decidirPermissao, hojeEmSaoPaulo, liberacoesVencidas, modoDaTool, toolsLiberadas, vigente } from "./permissoes.mjs";

// 19 out 2026, 12h em São Paulo.
const AGORA = Date.parse("2026-10-19T15:00:00Z");
const pessoas = {
  gustavo: { dono: true },
  ana: {
    liberado: [
      { tool: "composio__GMAIL_SEND_EMAIL", modo: "escrita", ate: "2026-12-31" },
      { tool: "composio__GMAIL_FETCH_EMAILS", modo: "leitura" },
      { tool: "composio__GOOGLEDRIVE_UPLOAD_FILE", modo: "leitura" },
      { tool: "composio__GMAIL_CREATE_EMAIL_DRAFT", modo: "escrita", ate: "2026-10-18" },
    ],
  },
  bia: {},
};
const decidir = (agente, toolName, params = {}, agora = AGORA) => decidirPermissao({ pessoas, agente, toolName, params, agora });

test("hoje em São Paulo vira o dia às 3h UTC", () => {
  assert.equal(hojeEmSaoPaulo(Date.parse("2026-10-20T02:59:00Z")), "2026-10-19");
  assert.equal(hojeEmSaoPaulo(Date.parse("2026-10-20T03:00:00Z")), "2026-10-20");
});

test("a validade vale até o fim do dia; sem validade, sempre vale", () => {
  assert.equal(vigente({ ate: "2026-10-19" }, AGORA), true);
  assert.equal(vigente({ ate: "2026-10-18" }, AGORA), false);
  assert.equal(vigente({}, AGORA), true);
});

test("modo da tool: verbo de escrita, propor do brain, write e edit e clique arriscado do navegador são escrita", () => {
  assert.equal(modoDaTool("composio__GMAIL_SEND_EMAIL"), "escrita");
  assert.equal(modoDaTool("composio__GMAIL_FETCH_EMAILS"), "leitura");
  assert.equal(modoDaTool("brain_ana__propor"), "escrita");
  assert.equal(modoDaTool("brain_ana__ler"), "leitura");
  assert.equal(modoDaTool("write"), "escrita");
  assert.equal(modoDaTool("read"), "leitura");
  assert.equal(modoDaTool("playwright__browser_click", { element: "botão Enviar" }), "escrita");
  assert.equal(modoDaTool("playwright__browser_snapshot"), "leitura");
});

test("dono passa em tudo; tools próprias e as do OpenClaw passam para todos", () => {
  assert.equal(decidir("gustavo", "composio__GMAIL_SEND_EMAIL").passa, true);
  assert.equal(decidir("gustavo", "playwright__browser_click", { element: "Enviar" }).passa, true);
  for (const tool of ["read", "write", "web_search", "brain_bia__ler", "brain_bia__propor"]) assert.equal(decidir("bia", tool).passa, true, tool);
});

test("perfil fora do registro (reflexão, testes) passa: quem limita é a config", () => {
  assert.equal(decidir("reflexao", "composio__GMAIL_SEND_EMAIL").passa, true);
  assert.equal(decidir(undefined, "composio__GMAIL_SEND_EMAIL").passa, true);
});

test("colaborador sem exceção não usa integração nem navegador", () => {
  const r = decidir("bia", "composio__GMAIL_FETCH_EMAILS");
  assert.equal(r.passa, false);
  assert.match(r.motivo, /não tem liberação/);
  assert.equal(r.modo, "leitura");
  assert.equal(decidir("bia", "playwright__browser_snapshot").passa, false);
});

test("exceção vigente libera; escrita sobre exceção de leitura é barrada; vencida é barrada com a data", () => {
  assert.deepEqual(decidir("ana", "composio__GMAIL_SEND_EMAIL"), { passa: true, modo: "escrita" });
  assert.deepEqual(decidir("ana", "composio__gmail_fetch_emails"), { passa: true, modo: "leitura" });
  const soLeitura = decidir("ana", "composio__GOOGLEDRIVE_UPLOAD_FILE");
  assert.equal(soLeitura.passa, false);
  assert.match(soLeitura.motivo, /só de leitura/);
  const vencida = decidir("ana", "composio__GMAIL_CREATE_EMAIL_DRAFT");
  assert.equal(vencida.passa, false);
  assert.match(vencida.motivo, /venceu em 18\/10\/2026/);
  // No dia seguinte ao fim, a de 31/12 também vence.
  assert.equal(decidir("ana", "composio__GMAIL_SEND_EMAIL", {}, Date.parse("2027-01-01T12:00:00Z")).passa, false);
});

test("toolsLiberadas: só as vigentes e com modo que cobre a tool, para a config", () => {
  assert.deepEqual(toolsLiberadas(pessoas.ana, AGORA), ["composio__GMAIL_SEND_EMAIL", "composio__GMAIL_FETCH_EMAILS"]);
  assert.deepEqual(toolsLiberadas(pessoas.bia, AGORA), []);
});

function porteiroDeTeste({ ler = () => pessoas, falhar = false } = {}) {
  const gravados = [];
  const uso = { registrar: async (e) => { if (falhar) throw new Error("banco fora"); gravados.push(e); } };
  return { p: criarPorteiro({ pessoas: ler, uso, agora: () => AGORA }), gravados };
}

test("porteiro barra sem liberação e registra o barrado com os argumentos, que o registro reduz a hash", async () => {
  const { p, gravados } = porteiroDeTeste();
  const r = await p.antes({ agente: "bia", toolName: "composio__GMAIL_SEND_EMAIL", params: { to: "x@y" } });
  assert.equal(r.block, true);
  assert.match(r.blockReason, /não tem liberação/);
  assert.deepEqual(gravados, [{ pessoa: "bia", tipo: "tool", alvo: "composio__GMAIL_SEND_EMAIL", modo: "escrita", resultado: "barrado", args: { to: "x@y" }, destino: "x@y" }]);
  assert.equal(await p.antes({ agente: "ana", toolName: "composio__GMAIL_SEND_EMAIL", params: {} }), undefined);
  assert.equal(gravados.length, 1);
});

test("porteiro registra o fim da tool como ok ou erro, só das tools que contam", async () => {
  const { p, gravados } = porteiroDeTeste();
  await p.depois({ agente: "ana", toolName: "brain_ana__ler", params: { caminho: "MEMORY.md" } });
  await p.depois({ agente: "ana", toolName: "composio__GMAIL_SEND_EMAIL", params: {}, error: "falhou" });
  await p.depois({ agente: "ana", toolName: "read", params: {} });
  await p.depois({ toolName: "brain_ana__ler", params: {} });
  assert.deepEqual(gravados.map((g) => [g.alvo, g.modo, g.resultado]), [["brain_ana__ler", "leitura", "ok"], ["composio__GMAIL_SEND_EMAIL", "escrita", "erro"]]);
});

test("porteiro usa a marca do gancho de aprovação: bloqueio vira barrado, não erro, e a marca vale uma vez", async () => {
  const gravados = [];
  const barrados = new Set(["run-1:composio__GMAIL_SEND_EMAIL"]);
  const p = criarPorteiro({ pessoas: () => pessoas, uso: { registrar: async (e) => gravados.push(e) }, barrados, agora: () => AGORA });
  await p.depois({ agente: "ana", toolName: "composio__GMAIL_SEND_EMAIL", params: {}, error: "barrada", runId: "run-1" });
  await p.depois({ agente: "ana", toolName: "composio__GMAIL_SEND_EMAIL", params: {}, error: "falhou de verdade", runId: "run-1" });
  assert.deepEqual(gravados.map((g) => g.resultado), ["barrado", "erro"]);
  assert.equal(barrados.size, 0);
});

test("porteiro: registro fora do ar não muda a decisão; registro de pessoas ilegível fecha só o que vem de fora", async () => {
  const { p } = porteiroDeTeste({ falhar: true });
  assert.equal((await p.antes({ agente: "bia", toolName: "composio__GMAIL_FETCH_EMAILS", params: {} })).block, true);
  await p.depois({ agente: "ana", toolName: "brain_ana__ler", params: {} });
  const ilegivel = porteiroDeTeste({ ler: () => { throw new Error("json quebrado"); } }).p;
  assert.equal((await ilegivel.antes({ agente: "gustavo", toolName: "composio__GMAIL_FETCH_EMAILS", params: {} })).block, true);
  assert.equal((await ilegivel.antes({ agente: "gustavo", toolName: "playwright__browser_snapshot", params: {} })).block, true);
  assert.equal(await ilegivel.antes({ agente: "gustavo", toolName: "brain_gustavo__ler", params: {} }), undefined);
  assert.equal(await ilegivel.antes({ agente: "gustavo", toolName: "web_search", params: {} }), undefined);
});

test("o plugin liga o porteiro antes do gancho de aprovação: barrado aqui não abre pedido de sim", () => {
  const plugin = readFileSync(new URL("../agente/plugin/index.js", import.meta.url), "utf8");
  const porteiro = plugin.indexOf("p.antes({ agente: p.pessoaDe(ctx)");
  const aprovacao = plugin.indexOf("a.precisaDeSim(ev.toolName, ev.params)");
  assert.ok(porteiro > 0 && aprovacao > porteiro);
  assert.ok(plugin.includes('api.on("after_tool_call", async'));
});

test("liberacoesVencidas lista pessoa, tool e data", () => {
  assert.deepEqual(liberacoesVencidas(pessoas, AGORA), [{ pessoa: "ana", tool: "composio__GMAIL_CREATE_EMAIL_DRAFT", ate: "2026-10-18" }]);
});

test("I5: o adaptador do agente da própria pessoa e o timesheet dela passam sem liberação; o de outra pessoa não", () => {
  for (const tool of ["composio_ana--financas__GMAIL_SEND_EMAIL", "composio_ana--financas__GMAIL_FETCH_EMAILS", "timesheet_ana__listar", "timesheet_ana__acao_lancar"])
    assert.equal(decidir("ana", tool).passa, true, tool);
  // a escrita segue sendo escrita: o "sim" do dono vem do gancho de aprovação
  assert.equal(decidir("ana", "composio_ana--financas__GMAIL_SEND_EMAIL").modo, "escrita");
  assert.equal(decidir("ana", "composio_ana--financas__GMAIL_FETCH_EMAILS").modo, "leitura");
  assert.equal(decidir("ana", "timesheet_ana__acao_lancar").modo, "escrita");
  for (const tool of ["composio_bia--financas__X", "composio_bia__GMAIL_FETCH_EMAILS", "timesheet_bia__listar", "composio_ana__GMAIL_FETCH_EMAILS", "composio_anabela--x__GMAIL_FETCH_EMAILS", "timesheet_gustavo__listar", "composio_ana--__X"])
    assert.equal(decidir("ana", tool).passa, false, tool);
});

test("I5: pelo porteiro, a tool do agente de ana passa e a de bia segue barrada", async () => {
  const porteiro = criarPorteiro({ pessoas: () => pessoas, uso: { registrar: async () => {} }, agora: () => AGORA });
  assert.equal(await porteiro.antes({ agente: "ana", toolName: "composio_ana--financas__GMAIL_SEND_EMAIL", params: {} }), undefined);
  assert.equal(await porteiro.antes({ agente: "ana", toolName: "timesheet_ana__listar", params: {} }), undefined);
  assert.equal((await porteiro.antes({ agente: "ana", toolName: "composio_bia--financas__X", params: {} })).block, true);
});
