import { test } from "node:test";
import assert from "node:assert/strict";
import { configDoTelegram, consultarBot, donoDoTelegram, enviarTelegram, lerBot, sugestaoDeBot, markdownParaHtml, partirTexto } from "./telegram.mjs";

const pessoas = {
  gustavo: { dono: true, telegram: { id: 555, grupo: -100123, topicos: { rotinas: 7, alertas: 9 } } },
};
const cfg = { token: "123:SEGREDO", dono: 555, grupo: -100123, topicos: { rotinas: 7, alertas: 9 } };

// buscar falso: guarda os pedidos e responde ok com message_id sequencial.
function falso(pedidos) {
  return async (url, init) => {
    pedidos.push({ url, ...init });
    return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: 100 + pedidos.length } }) };
  };
}

test("partirTexto respeita 4096 e não corta palavra", () => {
  const partes = partirTexto("palavra ".repeat(1000));
  assert.ok(partes.length > 1);
  assert.ok(partes.every((p) => p.length <= 4096));
  assert.equal(partes.join(" ").replace(/\s+/g, " ").trim(), "palavra ".repeat(1000).trim());
});

test("partirTexto: texto curto volta inteiro e vazio não gera parte", () => {
  assert.deepEqual(partirTexto("oi"), ["oi"]);
  assert.deepEqual(partirTexto(""), []);
});

test("partirTexto corta no último espaço ou quebra de linha antes do limite", () => {
  assert.deepEqual(partirTexto("aaa bbb\nccc ddd", 9), ["aaa bbb", "ccc ddd"]);
});

test("partirTexto: palavra maior que o limite é cortada à força", () => {
  assert.deepEqual(partirTexto("x".repeat(25), 10), ["x".repeat(10), "x".repeat(10), "x".repeat(5)]);
});

test("partirTexto não separa um par substituto (emoji)", () => {
  const partes = partirTexto("😀".repeat(6), 5);
  assert.ok(partes.every((p) => p.length <= 5 && !/[\ud800-\udbff]$/.test(p)));
  assert.equal(partes.join(""), "😀".repeat(6));
});

test("rotinas vai para o grupo com message_thread_id", async () => {
  const pedidos = [];
  await enviarTelegram(cfg, { para: "rotinas", texto: "oi" }, { buscar: falso(pedidos) });
  assert.deepEqual(JSON.parse(pedidos[0].body), { chat_id: -100123, message_thread_id: 7, text: "oi" });
  assert.equal(pedidos[0].url, "https://api.telegram.org/bot123:SEGREDO/sendMessage");
  assert.equal(pedidos[0].method, "POST");
});

test("alertas vai para o tópico de alertas", async () => {
  const pedidos = [];
  await enviarTelegram(cfg, { para: "alertas", texto: "fogo" }, { buscar: falso(pedidos) });
  assert.deepEqual(JSON.parse(pedidos[0].body), { chat_id: -100123, message_thread_id: 9, text: "fogo" });
});

test("dono vai para o privado sem thread", async () => {
  const pedidos = [];
  await enviarTelegram(cfg, { para: "dono", texto: "oi" }, { buscar: falso(pedidos) });
  assert.deepEqual(JSON.parse(pedidos[0].body), { chat_id: 555, text: "oi" });
});

test("markdownParaHtml: negrito, link e código viram HTML do Telegram; o resto é escapado", () => {
  assert.equal(
    markdownParaHtml("☀️ **Trabalho · seg**\n• [UTI-186](https://linear.app/x/issue/UTI-186/a) (migrar DNS) a<b & `x<y`"),
    '☀️ <b>Trabalho · seg</b>\n• <a href="https://linear.app/x/issue/UTI-186/a">UTI-186</a> (migrar DNS) a&lt;b &amp; <code>x&lt;y</code>',
  );
  assert.equal(markdownParaHtml('[a"b](https://x.com/?q="1"&r=2)'), '<a href="https://x.com/?q=&quot;1&quot;&amp;r=2">a&quot;b</a>');
  // link sem https não vira link
  assert.equal(markdownParaHtml("[x](javascript:alert(1))"), "[x](javascript:alert(1))");
});

test("texto com Markdown vai como HTML e sem prévia de link; texto puro segue igual", async () => {
  const pedidos = [];
  await enviarTelegram(cfg, { para: "dono", texto: "**Oi** [#480](https://github.com/o/r/pull/480)" }, { buscar: falso(pedidos) });
  assert.deepEqual(JSON.parse(pedidos[0].body), { chat_id: 555, text: '<b>Oi</b> <a href="https://github.com/o/r/pull/480">#480</a>', parse_mode: "HTML", link_preview_options: { is_disabled: true } });
});

test("cru: texto de terceiro vai sem parse_mode e sem prévia de link, mesmo com Markdown", async () => {
  const pedidos = [];
  await enviarTelegram(cfg, { para: "dono", texto: "**Oi** [aqui](https://x.example/a) <b>", cru: true }, { buscar: falso(pedidos) });
  assert.deepEqual(JSON.parse(pedidos[0].body), { chat_id: 555, text: "**Oi** [aqui](https://x.example/a) <b>", link_preview_options: { is_disabled: true } });
  // longo: todas as partes cruas
  pedidos.length = 0;
  const deBotoes = [];
  await enviarTelegram(cfg, { para: "dono", texto: "x ".repeat(3000), cru: true, botoes: [{ texto: "Sim", dado: "a:sim" }, { texto: "Não", dado: "a:nao" }] }, { buscar: falso(deBotoes) });
  const teclados = deBotoes.map((p) => JSON.parse(p.body).reply_markup);
  assert.ok(teclados.length > 1);
  assert.deepEqual(teclados.at(-1), { inline_keyboard: [[{ text: "Sim", callback_data: "a:sim" }, { text: "Não", callback_data: "a:nao" }]] }, "só no último pedaço");
  assert.ok(teclados.slice(0, -1).every((t) => t === undefined));
  await enviarTelegram(cfg, { para: "dono", texto: `**a** ${"x ".repeat(3000)}`, cru: true }, { buscar: falso(pedidos) });
  assert.equal(pedidos.length, 2);
  for (const ped of pedidos) assert.equal(JSON.parse(ped.body).parse_mode, undefined);
});

test("HTML recusado pelo Telegram volta em texto puro, sem perder a mensagem", async () => {
  const pedidos = [];
  const buscar = async (url, init) => {
    pedidos.push(JSON.parse(init.body));
    if (pedidos.length === 1) return { ok: false, status: 400, json: async () => ({ description: "Bad Request: can't parse entities" }) };
    return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: 7 } }) };
  };
  const r = await enviarTelegram(cfg, { para: "dono", texto: "**Oi**" }, { buscar });
  assert.deepEqual(r.ids, [7]);
  assert.deepEqual(pedidos[1], { chat_id: 555, text: "**Oi**" });
});

test("texto longo vai em partes, em sequência, e ids junta os message_id", async () => {
  const pedidos = [];
  const r = await enviarTelegram(cfg, { para: "dono", texto: "palavra ".repeat(1000) }, { buscar: falso(pedidos) });
  assert.equal(pedidos.length, 2);
  assert.deepEqual(r.ids, [101, 102]);
});

test("erro não vaza o token", async () => {
  const buscar = async () => ({ ok: false, status: 429, json: async () => ({ description: "Too Many Requests" }) });
  await assert.rejects(
    enviarTelegram(cfg, { para: "dono", texto: "x" }, { buscar }),
    (e) => !e.message.includes(cfg.token) && e.message === "Telegram 429: Too Many Requests",
  );
});

test("falha de rede também não vaza o token nem a URL", async () => {
  const buscar = async (url) => { throw new TypeError(`fetch failed ${url}`); };
  await assert.rejects(
    enviarTelegram(cfg, { para: "dono", texto: "x" }, { buscar }),
    (e) => !e.message.includes(cfg.token) && !e.message.includes("api.telegram.org"),
  );
});

test("resposta de erro sem JSON não quebra a mensagem", async () => {
  const buscar = async () => ({ ok: false, status: 502, json: async () => { throw new Error("html"); } });
  await assert.rejects(enviarTelegram(cfg, { para: "dono", texto: "x" }, { buscar }), /Telegram 502/);
});

test("sem grupo configurado, rotinas e alertas falham sem enviar", async () => {
  const pedidos = [];
  const semGrupo = { token: "t", dono: 555 };
  for (const para of ["rotinas", "alertas"]) {
    await assert.rejects(enviarTelegram(semGrupo, { para, texto: "x" }, { buscar: falso(pedidos) }), /grupo do Telegram não configurado/);
  }
  assert.equal(pedidos.length, 0);
});

test("destino desconhecido falha sem enviar", async () => {
  const pedidos = [];
  await assert.rejects(enviarTelegram(cfg, { para: "outro", texto: "x" }, { buscar: falso(pedidos) }), /destino/);
  assert.equal(pedidos.length, 0);
});

test("donoDoTelegram: o primeiro dono na ordem do registro; sem dono, undefined", () => {
  const p = { ana: { telegram: { id: 990000000002 } }, bia: { dono: true, telegram: { id: 990000000001 } }, caio: { dono: true } };
  assert.deepEqual(donoDoTelegram(p), ["bia", p.bia]);
  assert.equal(donoDoTelegram({ ana: {} }), undefined);
});

test("enviarTelegram para uma pessoa: chat_id é o chat dado; chat inválido lança sem chamar a API", async () => {
  const corpos = [];
  const buscar = async (_u, i) => { corpos.push(JSON.parse(i.body)); return { ok: true, json: async () => ({ result: { message_id: 1 } }) }; };
  await enviarTelegram({ token: "t", dono: 990000000001 }, { para: "pessoa", chat: 990000000002, texto: "oi" }, { buscar });
  assert.deepEqual(corpos, [{ chat_id: 990000000002, text: "oi" }]);
  for (const chat of [undefined, 0, -5, "990000000002", 1.5]) {
    await assert.rejects(enviarTelegram({ token: "t", dono: 1 }, { para: "pessoa", chat, texto: "x" }, { buscar }), /sem chat válido/);
  }
  assert.equal(corpos.length, 1);
});

test("configDoTelegram monta a config do dono", () => {
  assert.deepEqual(configDoTelegram({ TELEGRAM_BOT_TOKEN: "123:SEGREDO" }, pessoas), cfg);
});

test("configDoTelegram: grupo e tópicos são opcionais", () => {
  const p = { gustavo: { dono: true, telegram: { id: 555 } } };
  assert.deepEqual(configDoTelegram({ TELEGRAM_BOT_TOKEN: "t" }, p), { token: "t", dono: 555, grupo: undefined, topicos: {} });
});

test("sem token devolve null", () => {
  assert.equal(configDoTelegram({}, pessoas), null);
  assert.equal(configDoTelegram({ TELEGRAM_BOT_TOKEN: "" }, pessoas), null);
});

test("dono sem telegram (ausente ou null) devolve null", () => {
  const env = { TELEGRAM_BOT_TOKEN: "t" };
  assert.equal(configDoTelegram(env, { gustavo: { dono: true } }), null);
  assert.equal(configDoTelegram(env, { gustavo: { dono: true, telegram: null } }), null);
  assert.equal(configDoTelegram(env, { outro: { telegram: { id: 1 } } }), null);
});

test("pedido que não responde vira tempo esgotado, sem token nem URL", async () => {
  const buscar = (url, init) => new Promise((_, rejeita) => init.signal.addEventListener("abort", () => rejeita(init.signal.reason)));
  await assert.rejects(
    enviarTelegram(cfg, { para: "dono", texto: "x" }, { buscar, tempoMs: 20 }),
    (e) => e.message === "Telegram: tempo esgotado",
  );
});

test("2xx sem result.message_id vira resposta inesperada, não TypeError", async () => {
  const buscar = async () => ({ ok: true, json: async () => ({ ok: true }) });
  await assert.rejects(enviarTelegram(cfg, { para: "dono", texto: "x" }, { buscar }), (e) => e.message === "Telegram: resposta inesperada");
});

test("consultarBot: getMe ok devolve conectado e o usuário do bot", async () => {
  const pedidos = [];
  const buscar = async (url, init) => { pedidos.push({ url, ...init }); return { ok: true, status: 200, json: async () => ({ ok: true, result: { username: "gustavo_brain_bot" } }) }; };
  assert.deepEqual(await consultarBot("123:SEGREDO", { buscar }), { conectado: true, bot: "gustavo_brain_bot" });
  assert.equal(pedidos[0].url, "https://api.telegram.org/bot123:SEGREDO/getMe");
});

test("consultarBot: token inválido, rede fora e tempo esgotado viram conectado:false sem lançar", async () => {
  assert.deepEqual(await consultarBot(undefined, { buscar: async () => assert.fail("sem token não há pedido") }), { conectado: false, bot: null });
  assert.deepEqual(await consultarBot("123:SEGREDO", { buscar: async () => ({ ok: false, status: 401, json: async () => ({ ok: false }) }) }), { conectado: false, bot: null });
  assert.deepEqual(await consultarBot("123:SEGREDO", { buscar: async () => { throw new Error("ECONNREFUSED 123:SEGREDO"); } }), { conectado: false, bot: null });
  const pendurado = (url, init) => new Promise((_, rejeita) => init.signal.addEventListener("abort", () => rejeita(init.signal.reason)));
  assert.deepEqual(await consultarBot("123:SEGREDO", { buscar: pendurado, tempoMs: 20 }), { conectado: false, bot: null });
});

const TOKEN_FALSO = "123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const resp = (status, corpo) => async () => ({ ok: status < 400, status, json: async () => corpo });

test("lerBot: formato ruim não chama buscar", async () => {
  let chamou = false;
  const r = await lerBot("abc", { buscar: async () => { chamou = true; } });
  assert.deepEqual(r, { ok: false, motivo: "formato" });
  assert.equal(chamou, false);
});

test("lerBot: lê o bot e nunca devolve o token", async () => {
  const r = await lerBot(TOKEN_FALSO, { buscar: resp(200, { ok: true, result: { id: 123456789, is_bot: true, username: "x_bot", can_manage_bots: true } }) });
  assert.deepEqual(r, { ok: true, id: 123456789, usuario: "x_bot", podeCriarBots: true });
  assert.ok(!JSON.stringify(r).includes(TOKEN_FALSO));
});

test("lerBot: 401, id diferente, não-bot e rede falham sem vazar o token", async () => {
  const casos = [
    [resp(401, { ok: false }), "recusado"],
    [resp(200, { ok: true, result: { id: 999999999, is_bot: true } }), "recusado"],
    [resp(200, { ok: true, result: { id: 123456789, is_bot: false } }), "recusado"],
    [async (url) => { throw new Error(`falhou ${url}`); }, "rede"],
  ];
  for (const [buscar, motivo] of casos) {
    const r = await lerBot(TOKEN_FALSO, { buscar });
    assert.deepEqual(r, { ok: false, motivo });
    assert.ok(!JSON.stringify(r).includes(TOKEN_FALSO));
  }
});

test("lerBot: 404 é recusado; 429 e 5xx não dizem nada do token e voltam como rede", async () => {
  const casos = [[404, "recusado"], [429, "rede"], [500, "rede"], [502, "rede"], [503, "rede"]];
  for (const [status, motivo] of casos) {
    const r = await lerBot(TOKEN_FALSO, { buscar: resp(status, { ok: false, error_code: status }) });
    assert.deepEqual(r, { ok: false, motivo }, String(status));
  }
});

test("sugestaoDeBot: @ válido, nome mantido e corte em 32", () => {
  const fixo = () => Buffer.from([1, 2, 3, 4]);
  const s = sugestaoDeBot({ id: "financas-pessoais", nome: "Finanças" }, fixo);
  assert.match(s.usuario, /^[a-z][a-z0-9_]{3,27}_bot$/);
  assert.equal(s.nome, "Finanças");
  const longo = sugestaoDeBot({ id: "a".repeat(40), nome: "X" }, fixo);
  assert.ok(longo.usuario.length <= 32);
  assert.ok(longo.usuario.endsWith("_bot"));
  assert.match(sugestaoDeBot({ id: "9-ana", nome: "A" }, fixo).usuario, /^[a-z]/);
});
