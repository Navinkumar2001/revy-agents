import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { retomarPedido, avisarVencidos } from "./retomar-pedido.mjs";
import { conferir, decidir, registroEmMemoria, VALIDADE_MS } from "./aprovacao.mjs";
import { enviosDoMotor } from "./envios-do-motor.mjs";

const SESSAO = "0f3a9c1e-1111-4222-8333-444455556666";
const CHAVE_ANA = "agent:ana:telegram:direct:123";
const CHAVE_GUSTAVO = "agent:gustavo:telegram:direct:555";
const envio = { toolName: "composio__GMAIL_SEND_EMAIL", params: { recipient_email: "joao@x.com", subject: "Oi", body: "x" } };

function montar() {
  const raiz = mkdtempSync(join(tmpdir(), "retomar-"));
  mkdirSync(join(raiz, "config"), { recursive: true });
  // O destino da conversa tem de ser o do cadastro: Telegram pelo id (módulo de várias pessoas ligado) e WhatsApp pelo número.
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { telegramMultipessoa: true } }));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ gustavo: { dono: true, telegram: { id: 555 } }, ana: { agentes: ["financas"], telegram: { id: 123 }, numero: "+5511999999999" } }));
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { financas: { nome: "Finanças", personagem: "revy", faz: "x", instrucoes: "", modelo: "openclaw", contas: "todas" } } }));
  const pasta = join(raiz, "estado", "delegacoes", "ana", "agentes", "financas", "sessoes");
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, `${SESSAO}.chave`), CHAVE_ANA);
  const dele = join(raiz, "estado", "delegacoes", "gustavo", "agentes", "financas", "sessoes");
  mkdirSync(dele, { recursive: true });
  writeFileSync(join(dele, `${SESSAO}.chave`), CHAVE_GUSTAVO);
  return raiz;
}
const aprovacaoDe = (extra) => ({ id: "a1", agente: "ana--financas", chave: SESSAO, sessao: SESSAO, titulo: "Você quer mandar um e-mail para joao@x.com?", estado: "aceito", aprovador: "gustavo", ...extra });
const juntos = (argv) => argv.join(" ");

test("aprovado, agente delegado: roda o gateway na Revy de ana, com a chave e o destino da conversa dela", async () => {
  const raiz = montar(), chamadas = [];
  await retomarPedido({ raiz, aprovacao: aprovacaoDe(), decisao: "aceitar", rodar: async (argv) => { chamadas.push(argv); } });
  assert.equal(chamadas.length, 1);
  const argv = chamadas[0];
  const val = (opcao) => argv[argv.indexOf(opcao) + 1];
  assert.equal(argv[1], "agent");
  assert.equal(val("--agent"), "ana");
  assert.equal(val("--session-key"), CHAVE_ANA);
  assert.equal(val("--reply-channel"), "telegram");
  assert.equal(val("--reply-to"), "123");
  assert.ok(argv.includes("--deliver"));
  assert.equal(val("--message"), 'O gustavo aprovou "mandar um e-mail para joao@x.com". Peça de novo a Finanças com perguntar_ao_agente para fazer agora, e mande à pessoa: "O gustavo aprovou. Finanças vai fazer agora."');
});

test("aprovado, Revy da própria ana no canal: a chave do pedido já é a da conversa", async () => {
  const raiz = montar(), chamadas = [];
  await retomarPedido({ raiz, aprovacao: aprovacaoDe({ agente: "ana", chave: "agent:ana:whatsapp:direct:+5511999999999", sessao: "x" }), decisao: "aceitar", estado: {}, rodar: async (argv) => { chamadas.push(argv); } });
  const argv = chamadas[0];
  assert.equal(argv[argv.indexOf("--session-key") + 1], "agent:ana:whatsapp:direct:+5511999999999");
  assert.equal(argv[argv.indexOf("--reply-channel") + 1], "whatsapp");
  assert.equal(argv[argv.indexOf("--reply-to") + 1], "+5511999999999");
  assert.equal(argv[argv.indexOf("--message") + 1], 'O gustavo aprovou "mandar um e-mail para joao@x.com". Pode fazer agora.');
});

test("recusado: avisa a pessoa fora da conversa e não roda o agente", async () => {
  const raiz = montar(), rodou = [], enviados = [];
  await retomarPedido({ raiz, aprovacao: aprovacaoDe({ estado: "recusado" }), decisao: "recusar", rodar: async (a) => { rodou.push(a); }, enviar: { enviarAoDono: async (t) => enviados.push(["dono", t]), enviarPeloZap: async (d, t) => enviados.push([d, t]), enviarAPessoa: async (a, t) => enviados.push(["pessoa", a.pessoa, a.chat, t]) } });
  assert.equal(rodou.length, 0);
  assert.deepEqual(enviados, [["pessoa", "ana", 123, "O gustavo não aprovou: mandar um e-mail para joao@x.com."]]);
});

test("sem chave nem destino: não faz nada", async () => {
  const raiz = montar(), rodou = [], enviados = [];
  const enviar = { enviarAoDono: async (t) => enviados.push(t), enviarPeloZap: async (d, t) => enviados.push(t) };
  for (const decisao of ["aceitar", "recusar"]) {
    await retomarPedido({ raiz, aprovacao: aprovacaoDe({ sessao: "ffffffff-0000-4000-8000-000000000000", chave: "sem-destino" }), decisao, rodar: async (a) => { rodou.push(a); }, enviar });
  }
  assert.deepEqual([rodou.length, enviados.length], [0, 0]);
});

test("avisarVencidos: pedido vencido do colaborador avisa uma vez e some da lista", async () => {
  const raiz = montar(), registro = registroEmMemoria(), agora = 50_000_000, enviados = [];
  const a = (await conferir(registro, { agente: "ana--financas", chave: SESSAO, sessao: SESSAO, ...envio, aprovador: "gustavo" }, agora)).aprovacao;
  const dono = (await conferir(registro, { agente: "gustavo", chave: "k", sessao: "s", ...envio }, agora)).aprovacao;
  const enviar = { enviarAoDono: async (t) => enviados.push(t), enviarPeloZap: async (d, t) => enviados.push(t), enviarAPessoa: async (a, t) => enviados.push(t) };
  assert.deepEqual(await avisarVencidos({ registro, raiz, enviar, agora: agora + 1000 }), []);
  assert.equal(enviados.length, 0);
  const depois = agora + VALIDADE_MS + 1000;
  const [feito, ...resto] = await avisarVencidos({ registro, raiz, enviar, agora: depois });
  assert.equal(feito, a.id);
  assert.equal(resto.length, 0);
  assert.deepEqual(enviados, ['O pedido "mandar um e-mail para joao@x.com" venceu antes da aprovação. Peça de novo se ainda precisar.']);
  assert.deepEqual(await avisarVencidos({ registro, raiz, enviar, agora: depois + 1000 }), []);
  assert.equal(enviados.length, 1);
  assert.equal((await registro.ler(dono.id)).avisado, undefined);
  assert.ok((await registro.ler(a.id)).avisado);
  // decidir depois de vencido continua dizendo que expirou
  assert.equal((await decidir(registro, { id: a.id, pessoa: "gustavo", decisao: "aceitar" }, depois + 2000)).erro, "O pedido expirou.");
});

test("chave de outra pessoa na conversa: nada é retomado", async () => {
  const raiz = montar(), rodou = [];
  await retomarPedido({ raiz, aprovacao: aprovacaoDe({ chave: "agent:bia:telegram:direct:999", sessao: "x" }), decisao: "aceitar", rodar: async (a) => { rodou.push(a); } });
  assert.equal(rodou.length, 0);
});

// ---- Fix wave: o dono e o agente dele (I1) e o destino do cadastro (I4) ----

const doDono = (extra) => ({ id: "d1", agente: "gustavo--financas", chave: SESSAO, sessao: SESSAO, conversa: CHAVE_GUSTAVO, canal: "telegram", destino: { chat: "555" }, titulo: "Você quer mandar um e-mail para joao@x.com?", estado: "aceito", ...extra });

test("I1c: aprovado pelo dono, o pedido do agente dele (sem aprovador) retoma a Revy na conversa guardada, sem 'O undefined'", async () => {
  const raiz = montar(), chamadas = [];
  await retomarPedido({ raiz, aprovacao: doDono({ chave: "outra", sessao: "sem-arquivo" }), decisao: "aceitar", rodar: async (argv) => { chamadas.push(argv); } });
  assert.equal(chamadas.length, 1);
  const argv = chamadas[0], val = (o) => argv[argv.indexOf(o) + 1];
  assert.equal(val("--agent"), "gustavo");
  assert.equal(val("--session-key"), CHAVE_GUSTAVO);
  assert.equal(val("--reply-to"), "555");
  assert.match(val("--message"), /^Você aprovou "mandar um e-mail para joao@x.com". Peça de novo a Finanças com perguntar_ao_agente/);
  assert.doesNotMatch(val("--message"), /undefined/);
});

test("I1c: recusado pelo dono, ele recebe o aviso fora da conversa", async () => {
  const raiz = montar(), rodou = [], enviados = [];
  await retomarPedido({ raiz, aprovacao: doDono({ estado: "recusado" }), decisao: "recusar", rodar: async (a) => { rodou.push(a); }, enviar: { enviarAoDono: async (t) => enviados.push(t), enviarPeloZap: async () => {} } });
  assert.equal(rodou.length, 0);
  assert.deepEqual(enviados, ["Você não aprovou: mandar um e-mail para joao@x.com."]);
});

test("I1f: pedido do agente do dono que venceu avisa o dono pelo canal da conversa, uma vez", async () => {
  const raiz = montar(), registro = registroEmMemoria(), agora = 60_000_000, enviados = [];
  const r = (await conferir(registro, { agente: "gustavo--financas", chave: SESSAO, sessao: SESSAO, ...envio, conversa: CHAVE_GUSTAVO, canal: "telegram", destino: { chat: "555" } }, agora)).aprovacao;
  const enviar = { enviarAoDono: async (t) => enviados.push(t), enviarPeloZap: async () => {} };
  assert.deepEqual(await avisarVencidos({ registro, raiz, enviar, agora: agora + VALIDADE_MS + 1000 }), [r.id]);
  assert.deepEqual(enviados, ['O pedido "mandar um e-mail para joao@x.com" venceu antes da aprovação. Peça de novo se ainda precisar.']);
  assert.deepEqual(await avisarVencidos({ registro, raiz, enviar, agora: agora + VALIDADE_MS + 2000 }), []);
});

test("I4: conversa do Telegram com chat que não é o cadastrado da pessoa não é retomada nem avisada", async () => {
  const raiz = montar(), rodou = [], enviados = [];
  const enviar = { enviarAoDono: async (t) => enviados.push(t), enviarPeloZap: async (d, t) => enviados.push(t), enviarAPessoa: async (a, t) => enviados.push(t) };
  for (const decisao of ["aceitar", "recusar"])
    await retomarPedido({ raiz, aprovacao: aprovacaoDe({ conversa: "agent:ana:telegram:direct:999", chave: "x", sessao: "y" }), decisao, rodar: async (a) => { rodou.push(a); }, enviar });
  // o chat do dono não vale para ana
  await retomarPedido({ raiz, aprovacao: aprovacaoDe({ chave: "agent:ana:telegram:direct:555", sessao: "y" }), decisao: "aceitar", rodar: async (a) => { rodou.push(a); }, enviar });
  assert.deepEqual([rodou.length, enviados.length], [0, 0]);
});

test("I4: WhatsApp só no número cadastrado da pessoa, em qualquer das duas formas", async () => {
  const raiz = montar(), rodou = [];
  const rodar = async (a) => { rodou.push(a); };
  await retomarPedido({ raiz, aprovacao: aprovacaoDe({ conversa: "agent:ana:whatsapp:direct:+5511888888888", chave: "x" }), decisao: "aceitar", estado: {}, rodar });
  assert.equal(rodou.length, 0);
  await retomarPedido({ raiz, aprovacao: aprovacaoDe({ conversa: "agent:ana:whatsapp:direct:+551199999999", chave: "x" }), decisao: "aceitar", estado: {}, rodar });
  await retomarPedido({ raiz, aprovacao: aprovacaoDe({ conversa: "agent:ana:whatsapp:direct:+5511999999999", chave: "x" }), decisao: "aceitar", estado: {}, rodar });
  assert.equal(rodou.length, 2);
});

// ---- Agentes nos canais: a conversa com o bot do agente continua pelo mesmo bot ----

const CHAVE_BOT = "agent:ana--financas:telegram:direct:123";

// telegramMultipessoa desligado de propósito: o bot do agente fala com quem usa o agente sem ele.
function montarComBot({ ligado = true } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "retomar-bot-"));
  mkdirSync(join(raiz, "config"), { recursive: true });
  mkdirSync(join(raiz, "estado"), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { telegramAgentes: ligado } }));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ dono: { dono: true, telegram: { id: 555 } }, ana: { agentes: ["financas"], telegram: { id: 123 } }, bia: { agentes: ["financas"], telegram: { id: 777 } } }));
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { financas: { nome: "Finanças", personagem: "revy", faz: "x", instrucoes: "", modelo: "openclaw", contas: "todas", telegram: { usuario: "financas_bot", id: 7000000001 } } } }));
  writeFileSync(join(raiz, ".env"), "TELEGRAM_BOT_TOKEN_FINANCAS=123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n");
  return raiz;
}
const doBot = (extra) => ({ id: "b1", agente: "ana--financas", chave: CHAVE_BOT, sessao: "s-bot", canal: "telegram", titulo: "Você quer mandar um e-mail para joao@x.com?", estado: "aceito", aprovador: "dono", ...extra });

test("bot do agente, aprovado: roda a entrada do agente na conversa dele, pela conta do bot", async () => {
  const raiz = montarComBot(), chamadas = [];
  await retomarPedido({ raiz, aprovacao: doBot(), decisao: "aceitar", rodar: async (argv) => { chamadas.push(argv); } });
  assert.equal(chamadas.length, 1);
  const argv = chamadas[0], val = (o) => argv[argv.indexOf(o) + 1];
  assert.equal(val("--agent"), "ana--financas");
  assert.equal(val("--session-key"), CHAVE_BOT);
  assert.equal(val("--reply-channel"), "telegram");
  assert.equal(val("--reply-account"), "agente-financas");
  assert.equal(val("--reply-to"), "123");
  assert.ok(argv.includes("--deliver"));
  assert.equal(val("--message"), 'O dono aprovou "mandar um e-mail para joao@x.com". Pode fazer agora.');
});

test("bot do agente: chave de outra pessoa, de outro agente ou com chat que não é o dela não retoma nem avisa", async () => {
  const raiz = montarComBot(), rodou = [], enviados = [];
  const enviar = { enviarAoDono: async (t) => enviados.push(t), enviarPeloZap: async (d, t) => enviados.push(t), enviarAPessoa: async (a, t) => enviados.push(t), enviarPeloBot: async (a, t) => enviados.push(t) };
  const chaves = ["agent:bia--financas:telegram:direct:777", "agent:bia--financas:telegram:direct:123", "agent:ana--vendas:telegram:direct:123", "agent:ana--financas:telegram:direct:555", "agent:ana--financas:telegram:direct:777", "agent:ana--financas:whatsapp:direct:+5511999999999"];
  for (const chave of chaves) for (const decisao of ["aceitar", "recusar"]) {
    await retomarPedido({ raiz, aprovacao: doBot({ chave }), decisao, estado: {}, rodar: async (a) => { rodou.push([chave, a]); }, enviar });
    // Como origem gravada pela delegação, a conversa com o bot de outro agente da mesma pessoa vale (o teste abaixo); aqui o
    // vendas nem tem bot, e isso lança sem enviar nada (o teste "bot do agente desligado").
    if (chave.startsWith("agent:ana--vendas:")) continue;
    await retomarPedido({ raiz, aprovacao: doBot({ chave: "x", conversa: chave }), decisao, estado: {}, rodar: async (a) => { rodou.push([chave, a]); }, enviar });
  }
  assert.deepEqual([rodou, enviados], [[], []]);
});

// Agentes conversam: a corrente começou na conversa com o bot de um agente (zq-a) e o pedido é de outro (zq-c, chamado pelo zq-b).
function montarCorrente() {
  const raiz = mkdtempSync(join(tmpdir(), "retomar-corrente-"));
  mkdirSync(join(raiz, "config"), { recursive: true });
  mkdirSync(join(raiz, "estado"), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { telegramAgentes: true } }));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ dono: { dono: true, telegram: { id: 555 } } }));
  const ag = (nome, extra = {}) => ({ nome, personagem: "ideias", faz: "x", instrucoes: "", contas: [], ...extra });
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { "zq-a": ag("ZQ-A", { telegram: { usuario: "zqa_bot", id: 7000000009 } }), "zq-b": ag("ZQ-B"), "zq-c": ag("ZQ-C") } }));
  writeFileSync(join(raiz, ".env"), "TELEGRAM_BOT_TOKEN_ZQ_A=123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n");
  return raiz;
}
const ORIGEM_BOT = "agent:dono--zq-a:telegram:direct:555";

test("corrente: aprovado o pedido do agente chamado, quem começou a corrente pede de novo ao primeiro elo, pelo bot dele", async () => {
  const raiz = montarCorrente(), chamadas = [];
  const r = { id: "c1", agente: "dono--zq-c", chave: "agent:dono--zq-c:explicit:s-c", sessao: "s-c", conversa: ORIGEM_BOT, via: "zq-b", canal: "telegram", titulo: "Você quer mandar um e-mail para joao@x.com?", estado: "aceito" };
  await retomarPedido({ raiz, aprovacao: r, decisao: "aceitar", rodar: async (argv) => { chamadas.push(argv); } });
  assert.equal(chamadas.length, 1);
  const argv = chamadas[0], val = (o) => argv[argv.indexOf(o) + 1];
  assert.equal(val("--agent"), "dono--zq-a");
  assert.equal(val("--session-key"), ORIGEM_BOT);
  assert.equal(val("--reply-account"), "agente-zq-a");
  assert.equal(val("--reply-to"), "555");
  assert.equal(val("--message"), 'Você aprovou "mandar um e-mail para joao@x.com". Peça de novo a ZQ-B com perguntar_ao_agente para fazer agora, e mande à pessoa: "Aprovado. ZQ-B vai fazer agora."');
  // Recusado: o aviso sai pelo bot do zq-a, nunca pelo da Revy.
  const enviados = [];
  const enviar = { enviarAoDono: async (t) => enviados.push(["dono", t]), enviarPeloZap: async () => {}, enviarAPessoa: async (a, t) => enviados.push(["pessoa", t]), enviarPeloBot: async (a, t) => enviados.push(["bot", a.entrada, t]) };
  await retomarPedido({ raiz, aprovacao: r, decisao: "recusar", rodar: async () => { throw new Error("não roda"); }, enviar });
  assert.deepEqual(enviados, [["bot", "dono--zq-a", "Você não aprovou: mandar um e-mail para joao@x.com."]]);
  // Sem `via` (pedido do próprio primeiro elo), pede de novo a ele.
  chamadas.length = 0;
  await retomarPedido({ raiz, aprovacao: { ...r, agente: "dono--zq-b", via: undefined }, decisao: "aceitar", rodar: async (argv) => { chamadas.push(argv); } });
  assert.match(chamadas[0][chamadas[0].indexOf("--message") + 1], /Peça de novo a ZQ-B com perguntar_ao_agente/);
  // O próprio agente do pedido na conversa (pedido da Revy chamada pelo zq-a numa conversa da Revy) continua sozinho.
  rmSync(raiz, { recursive: true, maxRetries: 9, retryDelay: 50 });
});

test("corrente: a Revy chamada por um agente pede o sim na conversa dele, e depois dele o agente pede de novo à Revy", async () => {
  const raiz = montarCorrente(), chamadas = [];
  // A Revy chamada roda na entrada dono--revy (perfil de agente): é dela o pedido.
  const r = { id: "c2", agente: "dono--revy", chave: "agent:dono--revy:explicit:s-r", sessao: "s-r", conversa: ORIGEM_BOT, canal: "telegram", titulo: "Você quer mandar um e-mail para joao@x.com?", estado: "aceito" };
  await retomarPedido({ raiz, aprovacao: r, decisao: "aceitar", rodar: async (argv) => { chamadas.push(argv); } });
  assert.equal(chamadas[0][chamadas[0].indexOf("--agent") + 1], "dono--zq-a");
  assert.match(chamadas[0][chamadas[0].indexOf("--message") + 1], /Peça de novo a Revy com perguntar_ao_agente/);
  rmSync(raiz, { recursive: true, maxRetries: 9, retryDelay: 50 });
});

test("bot do agente desligado: a conversa dele falha fechada, com erro, e nada sai pelo bot da Revy", async () => {
  const rodou = [], enviados = [];
  const enviar = { enviarAoDono: async (t) => enviados.push(t), enviarPeloZap: async (d, t) => enviados.push(t), enviarAPessoa: async (a, t) => enviados.push(t), enviarPeloBot: async (a, t) => enviados.push(t) };
  const semEnv = montarComBot(); rmSync(join(semEnv, ".env"));
  for (const raiz of [montarComBot({ ligado: false }), semEnv]) for (const decisao of ["aceitar", "recusar"]) {
    await assert.rejects(retomarPedido({ raiz, aprovacao: doBot(), decisao, rodar: async (a) => { rodou.push(a); }, enviar }), /não está no gateway: nada foi enviado/);
  }
  assert.deepEqual([rodou.length, enviados.length], [0, 0]);
});

test("bot do agente desligado, pedido vencido: avisarVencidos registra a falha, não envia e segue para os outros", async () => {
  const raiz = montarComBot({ ligado: false }), registro = registroEmMemoria(), agora = 80_000_000, enviados = [], erros = [];
  const r = (await conferir(registro, { agente: "ana--financas", chave: CHAVE_BOT, sessao: "s-bot", ...envio, aprovador: "dono" }, agora)).aprovacao;
  const enviar = { enviarAoDono: async (t) => enviados.push(["dono", t]), enviarPeloZap: async () => {}, enviarAPessoa: async (a, t) => enviados.push(["pessoa", t]), enviarPeloBot: async (a, t) => enviados.push(["bot", t]) };
  assert.deepEqual(await avisarVencidos({ registro, raiz, enviar, agora: agora + VALIDADE_MS + 1000, registrar: (m) => erros.push(m) }), [r.id]);
  assert.deepEqual(enviados, []);
  assert.equal(erros.length, 1);
  assert.match(erros[0], new RegExp(`^Aviso do pedido vencido ${r.id} não enviado: .*não está no gateway`));
});

test("bot do agente, recusado: o aviso sai pelo bot do agente (saída falsa com a entrada), sem o token da Revy", async () => {
  const raiz = montarComBot(), rodou = [], saida = join(raiz, "estado", "tg.jsonl");
  const enviar = enviosDoMotor(raiz, { ambiente: { BRAIN_TELEGRAM_SAIDA: saida } });
  await retomarPedido({ raiz, aprovacao: doBot({ estado: "recusado" }), decisao: "recusar", rodar: async (a) => { rodou.push(a); }, enviar });
  assert.equal(rodou.length, 0);
  const linhas = readFileSync(saida, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(linhas.map(({ entrada, chat, texto }) => ({ entrada, chat, texto })), [{ entrada: "ana--financas", chat: 123, texto: "O dono não aprovou: mandar um e-mail para joao@x.com." }]);
});

test("bot do agente, vencido: avisarVencidos manda pelo bot do agente, uma vez", async () => {
  const raiz = montarComBot(), registro = registroEmMemoria(), agora = 70_000_000, enviados = [];
  const r = (await conferir(registro, { agente: "ana--financas", chave: CHAVE_BOT, sessao: "s-bot", ...envio, aprovador: "dono" }, agora)).aprovacao;
  const enviar = { enviarAoDono: async (t) => enviados.push(["dono", t]), enviarPeloZap: async () => {}, enviarAPessoa: async (a, t) => enviados.push(["pessoa", t]), enviarPeloBot: async (a, t) => enviados.push(["bot", a.entrada, a.chat, t]) };
  assert.deepEqual(await avisarVencidos({ registro, raiz, enviar, agora: agora + VALIDADE_MS + 1000 }), [r.id]);
  assert.deepEqual(enviados, [["bot", "ana--financas", "123", 'O pedido "mandar um e-mail para joao@x.com" venceu antes da aprovação. Peça de novo se ainda precisar.']]);
});

// ---- Um número por agente: a conversa com o número do agente continua pela conta dele ----
const CHAVE_ZAP_AG = "agent:ana--zq-teste:whatsapp:direct:+5511900000002";
function montarComNumero({ ligado = true } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "retomar-zap-"));
  mkdirSync(join(raiz, "config"), { recursive: true }); mkdirSync(join(raiz, "estado"), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: {} }));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ dono: { dono: true, numero: "+5551900000001" }, ana: { agentes: ["zq-teste"], numero: "+5511900000002" } }));
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { "zq-teste": { nome: "Zq Teste", personagem: "ideias", faz: "", instrucoes: "", contas: [], ...(ligado ? { whatsapp: true } : {}) } } }));
  return raiz;
}
const doNumero = (extra) => ({ id: "z1", agente: "ana--zq-teste", chave: CHAVE_ZAP_AG, sessao: "s-zap", canal: "whatsapp", titulo: "Você quer mandar um e-mail para joao@x.com?", estado: "aceito", aprovador: "dono", ...extra });

test("número do agente, aprovado: roda a entrada do agente na conversa dele, pela conta dele; recusado: o aviso leva a conta", async () => {
  const raiz = montarComNumero(), chamadas = [], zaps = [];
  await retomarPedido({ raiz, aprovacao: doNumero(), decisao: "aceitar", estado: {}, rodar: async (argv) => { chamadas.push(argv); } });
  const argv = chamadas[0], val = (o) => argv[argv.indexOf(o) + 1];
  assert.equal(val("--agent"), "ana--zq-teste");
  assert.equal(val("--reply-channel"), "whatsapp");
  assert.equal(val("--reply-account"), "agente-zq-teste");
  assert.equal(val("--reply-to"), "+5511900000002");
  const enviar = { enviarAoDono: async () => { throw new Error("nunca"); }, enviarPeloZap: async (d, t) => zaps.push([d, t]) };
  await retomarPedido({ raiz, aprovacao: doNumero(), decisao: "recusar", estado: {}, enviar });
  assert.deepEqual(zaps, [[{ chat: "+5511900000002", conta: "agente-zq-teste" }, 'O dono não aprovou: mandar um e-mail para joao@x.com.']]);
});

test("número do agente fora do gateway: falha fechada, nada sai pelo número da Revy; número que não é o dela, nada", async () => {
  const zaps = [], rodou = [];
  const enviar = { enviarAoDono: async (t) => zaps.push(t), enviarPeloZap: async (d, t) => zaps.push(t) };
  for (const decisao of ["aceitar", "recusar"]) await assert.rejects(retomarPedido({ raiz: montarComNumero({ ligado: false }), aprovacao: doNumero(), decisao, estado: {}, rodar: async (a) => rodou.push(a), enviar }), /número do agente, que não está no gateway/);
  await retomarPedido({ raiz: montarComNumero(), aprovacao: doNumero({ chave: "agent:ana--zq-teste:whatsapp:direct:+5551900000001" }), decisao: "aceitar", estado: {}, rodar: async (a) => rodou.push(a), enviar });
  assert.deepEqual([rodou, zaps], [[], []]);
});
