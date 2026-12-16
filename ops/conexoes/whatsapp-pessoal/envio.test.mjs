import test from "node:test";
import assert from "node:assert/strict";
import { alvoDoSim, conferir, decidir, perguntaDoTelegram, precisaDeSim, publica, registroEmMemoria, registroNoBanco } from "../../aprovacao/aprovacao.mjs";
import { decidirNaRotina } from "../../aprovacao/rotinas.mjs";
import { esperarAprovacao } from "../../claude-code/aprovacao-espera.mjs";
import { bancoDeTeste, semBanco } from "../../testes/banco-teste.mjs";
import { ENVIOS_POR_HORA } from "./comum.mjs";
import { autorizarEnvio, FOLGA_DO_SIM_MS } from "./envio.mjs";
import { guardaDe } from "./guarda.mjs";

const ANA = "5511988881234@s.whatsapp.net", BIA = "5511977775678@s.whatsapp.net", LID = "111222333444@lid", DESCONHECIDO = "5511966660000@s.whatsapp.net";
const CONTA = "5511900000001", TOOL = "whatsapp_caio__acao_enviar_mensagem", ENTRADA = "caio--recados";
const par = (id) => ({ id, lid: null });
const podeUsar = () => true;

async function cenario(t) {
  const banco = await bancoDeTeste(t, { migrado: true }), agora = Date.now();
  const g = guardaDe(banco, "caio");
  await g.ligar(CONTA);
  await g.guardarContatos(CONTA, [{ par: par(ANA), nome: "Ana Prado" }, { par: par(BIA), nome: "Bia Reis" }]);
  await g.guardarMensagens(CONTA, [ANA, BIA, LID].map((id, i) => ({ conversa: par(id), grupo: false, id: `M${i}`, deMim: false, autor: par(id), quando: agora - 60_000, tipo: "texto", texto: "oi" })));
  const registro = registroNoBanco(async () => banco);
  const chamar = (params, extra = {}) => conferir(registro, { agente: ENTRADA, chave: "agent:caio--recados:explicit:1", sessao: "1", toolName: TOOL, params, ...extra });
  const aceitar = (id) => decidir(registro, { id, pessoa: "caio", decisao: "aceitar" });
  // O caminho inteiro até o sim ser gasto no gateway.
  const comSim = async (params) => { const r = await chamar(params); assert.equal(r.passa, false); await aceitar(r.aprovacao.id); assert.equal((await chamar(params)).passa, true); return r.aprovacao.id; };
  const enviar = (conversa, texto, extra = {}) => autorizarEnvio({ banco, pessoa: "caio", conversa, texto, podeUsar, ...extra }, extra.agora);
  return { banco, g, registro, chamar, aceitar, comSim, enviar };
}

test("o cartão mostra nome, número e o texto inteiro, vindos do banco", { skip: semBanco }, async (t) => {
  const { chamar } = await cenario(t);
  const texto = `${"linha comprida ".repeat(60)}\nfim`;
  const { aprovacao } = await chamar({ conversa: ANA, texto, nome: "Bia Reis" });
  assert.deepEqual(aprovacao.detalhes, [["Para", "Ana Prado, +55 11 98888-1234"], ["Mensagem", texto]]);
  assert.doesNotMatch(aprovacao.titulo, /Ana|linha/);
  assert.equal("envio" in publica(aprovacao), false);
  assert.match(perguntaDoTelegram(aprovacao), /fim\nResponda sim ou não/);
});

test("um sim manda uma mensagem, e só aquela", { skip: semBanco }, async (t) => {
  const { comSim, enviar } = await cenario(t);
  const id = await comSim({ conversa: ANA, texto: "chego às 10" });
  const negada = /não tem o sim/;
  await assert.rejects(enviar(ANA, "chego às 11"), negada);
  await assert.rejects(enviar(BIA, "chego às 10"), negada);
  const r = await enviar(ANA, "chego às 10");
  assert.deepEqual([r.aprovacao, r.conversa.id, r.texto], [id, ANA, "chego às 10"]);
  await assert.rejects(enviar(ANA, "chego às 10"), negada);
});

test("sem sim, com sim recusado ou só aceito e não gasto, o serviço nega", { skip: semBanco }, async (t) => {
  const { chamar, aceitar, enviar, registro } = await cenario(t);
  await assert.rejects(enviar(ANA, "oi"), { status: 403 });
  const { aprovacao } = await chamar({ conversa: ANA, texto: "oi" });
  await assert.rejects(enviar(ANA, "oi"), { status: 403 });
  await aceitar(aprovacao.id);
  await assert.rejects(enviar(ANA, "oi"), { status: 403 });
  const b = (await chamar({ conversa: BIA, texto: "oi" })).aprovacao;
  await decidir(registro, { id: b.id, pessoa: "caio", decisao: "recusar" });
  assert.equal((await chamar({ conversa: BIA, texto: "oi" })).passa, false);
  await assert.rejects(enviar(BIA, "oi"), { status: 403 });
});

test("dois pedidos iguais ao mesmo tempo gastam o sim uma vez só", { skip: semBanco }, async (t) => {
  const { comSim, enviar } = await cenario(t);
  await comSim({ conversa: ANA, texto: "oi" });
  const r = await Promise.allSettled([enviar(ANA, "oi"), enviar(ANA, "oi"), enviar(ANA, "oi")]);
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
});

test("o sim vence: usado há mais de dois minutos não manda", { skip: semBanco }, async (t) => {
  const { comSim, enviar } = await cenario(t);
  await comSim({ conversa: ANA, texto: "oi" });
  await assert.rejects(enviar(ANA, "oi", { agora: Date.now() + FOLGA_DO_SIM_MS + 5000 }), { status: 403 });
});

test("o sim de uma pessoa não serve para o WhatsApp de outra, nem para agente desmarcado", { skip: semBanco }, async (t) => {
  const { banco, comSim, enviar, chamar } = await cenario(t);
  const dela = guardaDe(banco, "dora");
  await dela.ligar("5511900000009");
  await dela.guardarMensagens("5511900000009", [{ conversa: par(ANA), grupo: false, id: "Z", deMim: false, autor: par(ANA), quando: Date.now() - 1000, tipo: "texto", texto: "oi" }]);
  await comSim({ conversa: ANA, texto: "oi" });
  await assert.rejects(enviar(ANA, "oi", { pessoa: "dora" }), { status: 403 });
  await assert.rejects(enviar(ANA, "oi", { podeUsar: (entrada) => entrada !== ENTRADA }), { status: 403 });
  // Agente de uma pessoa com o servidor de outra: nem abre pedido.
  assert.match((await chamar({ conversa: ANA, texto: "oi" }, { agente: "dora--recados" })).recusa, /outra pessoa/);
});

test("número que nunca conversou, contato sem número e texto ruim nem abrem pedido", { skip: semBanco }, async (t) => {
  const { chamar, registro, enviar } = await cenario(t);
  for (const [params, motivo] of [
    [{ conversa: DESCONHECIDO, texto: "oi" }, /já conversou/], [{ conversa: "+55 11 96666-0000", texto: "oi" }, /já conversou/], [{ conversa: "", texto: "oi" }, /já conversou/],
    [{ texto: "oi" }, /já conversou/], [{ conversa: [ANA, BIA], texto: "oi" }, /já conversou/], [{ conversa: LID, texto: "oi" }, /número deste contato/],
    [{ conversa: ANA, texto: "  " }, /escreva/], [{ conversa: ANA, texto: "a".repeat(2001) }, /até 2000/], [{ conversa: ANA }, /escreva/],
  ]) { const r = await chamar(params); assert.equal(r.passa, false); assert.match(r.recusa, motivo); }
  assert.deepEqual(await registro.listar(0), []);
  await assert.rejects(enviar(DESCONHECIDO, "oi"), { status: 400 });
});

test("teto por hora: barra no cartão e no envio", { skip: semBanco }, async (t) => {
  const { banco, comSim, enviar, chamar } = await cenario(t);
  for (let i = 0; i < ENVIOS_POR_HORA - 1; i++) await banco.consultar("insert into whatsapp_pessoal_envios (aprovacao, pessoa, conta, conversa) values ($1, 'caio', $2, $3)", [`a${i}`, CONTA, ANA]);
  await comSim({ conversa: ANA, texto: "a última" });
  // Outro envio entrou entre o sim e a vez desta: o serviço conta de novo.
  await banco.consultar("insert into whatsapp_pessoal_envios (aprovacao, pessoa, conta, conversa) values ('x', 'caio', $1, $2)", [CONTA, ANA]);
  await assert.rejects(enviar(ANA, "a última"), { status: 429 });
  assert.match((await chamar({ conversa: BIA, texto: "oi" })).recusa, /na última hora/);
});

test("uma por vez: outro destinatário espera, texto novo para o mesmo vence o antigo", { skip: semBanco }, async (t) => {
  const { chamar, registro, aceitar } = await cenario(t);
  const a = (await chamar({ conversa: ANA, texto: "primeira versão" })).aprovacao;
  assert.match((await chamar({ conversa: BIA, texto: "oi" })).recusa, /uma mensagem por vez/);
  const b = (await chamar({ conversa: ANA, texto: "segunda versão" })).aprovacao;
  assert.equal((await registro.ler(a.id)).estado, "expirado");
  assert.match((await aceitar(a.id)).erro, /expirou/);
  assert.equal((await chamar({ conversa: ANA, texto: "segunda versão" })).aprovacao.id, b.id);
  // Chamadas juntas, como o modelo faz em paralelo: só uma abre pedido.
  await registro.trocar({ ...b, estado: "expirado" }, "pendente");
  const r = await Promise.all([chamar({ conversa: ANA, texto: "x" }), chamar({ conversa: BIA, texto: "y" })]);
  assert.deepEqual(r.map((x) => Boolean(x.recusa)), [false, true]);
});

test("rotina sempre pede, e o sim escrito não decide pedido de rotina nem com dois abertos", { skip: semBanco }, async (t) => {
  const { chamar, registro } = await cenario(t);
  assert.equal(decidirNaRotina({ id: "r", liberadas: ["whatsapp__acao_enviar_mensagem"], arriscadas: { whatsapp__acao_enviar_mensagem: 99 } }, TOOL, { conversa: ANA, texto: "oi" }), "pedir");
  const r = await chamar({ conversa: ANA, texto: "oi" }, { cron: "resumo", chave: "agent:caio:cron" });
  assert.match(perguntaDoTelegram(r.aprovacao), /Decida no painel/);
  assert.equal(await alvoDoSim(registro, "caio", "agent:caio:telegram:direct:1"), null);
  const chave = "agent:caio:telegram:direct:1", base = { agente: "caio", chave, sessao: null, hash: "h", tool: "x", titulo: "t", detalhes: [], estado: "pendente", expira: Date.now() + 60_000 };
  await registro.gravar({ ...base, id: "a".repeat(16), criado: Date.now() - 10 });
  await registro.gravar({ ...base, id: "b".repeat(16), criado: Date.now(), envio: { conversa: ANA } });
  assert.equal(await alvoDoSim(registro, "caio", chave), null);
});

test("no Claude Code o destino recusado volta como motivo, sem esperar ninguém", { skip: semBanco }, async (t) => {
  const { registro, aceitar, enviar } = await cenario(t);
  const pessoas = { caio: { nome: "Caio", dono: true } };
  const pedir = (input, aoPedido) => esperarAprovacao({ registro, entrada: "caio", sessao: "s1", tool: "mcp__whatsapp__acao_enviar_mensagem", params: input, pessoas, lerAgentes: () => ({}), raiz: ".", conexoes: ["whatsapp"], aoPedido, dormir: async () => {} });
  assert.match((await pedir({ conversa: DESCONHECIDO, texto: "oi" })).motivo, /já conversou/);
  assert.equal((await pedir({ conversa: ANA, texto: "oi" }, (p) => aceitar(p.id))).passa, true);
  assert.equal((await enviar(ANA, "oi")).conversa.id, ANA);
});

test("sem como conferir o destino, nada passa", async () => {
  assert.ok(precisaDeSim("mcp__whatsapp__acao_enviar_mensagem") && precisaDeSim("whatsapp__acao_enviar_mensagem"));
  const r = await conferir(registroEmMemoria(), { agente: "caio", chave: "c", toolName: TOOL, params: { conversa: ANA, texto: "oi" } });
  assert.deepEqual([r.passa, typeof r.recusa], [false, "string"]);
});
