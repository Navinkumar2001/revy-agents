import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { opcoesDoSocket } from "./baileys.mjs";
import { criarSessao, ESPERAS_MS } from "./sessao.mjs";

const ANA = "5511988881234@s.whatsapp.net", LID = "111222333444@lid", EU = "5511900000001:7@s.whatsapp.net";
const queda = (statusCode) => ({ connection: "close", lastDisconnect: { error: { output: { statusCode } } } });
const texto = (id, t, extra = {}) => ({ key: { remoteJid: ANA, id, fromMe: false }, messageTimestamp: 1_760_000_000, message: { conversation: t }, ...extra });

function montar({ user = { id: EU }, falha = {} } = {}) {
  const acks = [], sockets = [], esperas = [], chamadas = [], estados = [], apagou = [], falhas = [];
  const anotar = (nome) => async (...args) => { chamadas.push([nome, ...args]); await falha[nome]?.(); };
  const guarda = Object.fromEntries(["ligar", "desligar", "guardarContatos", "guardarConversa", "guardarMensagens", "mudarMensagem", "apagarMensagens", "juntar"].map((n) => [n, anotar(n)]));
  const abrirSocket = async () => {
    const s = { ev: new EventEmitter(), user, fim: 0, saiu: 0, mandou: [], presencas: [], async sendPresenceUpdate(...a) { s.presencas.push(a); }, end() { s.fim++; }, async logout() { s.saiu++; s.ev.emit("connection.update", queda(401)); }, async sendMessage(...a) { s.mandou.push(a); return { key: { remoteJid: a[0], id: "ENVIO", fromMe: true }, messageTimestamp: 1_760_000_100, message: { extendedTextMessage: { text: a[1].text ?? a[1].caption } } }; } };
    sockets.push(s);
    return s;
  };
  const sessao = criarSessao({ pessoa: "caio", guarda, abrirSocket, apagarSessao: async () => apagou.push(1), aoMudar: (e) => estados.push(e.estado), aoFalhar: (f) => falhas.push(f), aoAck: (a) => acks.push(a), agendar: (f, ms) => { const e = { f, ms, viva: true }; esperas.push(e); return () => { e.viva = false; }; }, sorte: () => 0 });
  const emitir = async (nome, dado) => { sockets.at(-1).ev.emit(nome, dado); await new Promise((r) => setTimeout(r, 5)); await sessao.assentar(); };
  return { acks, sessao, sockets, esperas, chamadas, estados, apagou, falhas, emitir, de: (n) => chamadas.filter(([x]) => x === n) };
}

test("parear: QR na tela, 515 reabre na hora e fica ligada com o número da pessoa", async () => {
  const c = montar();
  await c.sessao.parear();
  await c.emitir("connection.update", { qr: "QR1" });
  assert.deepEqual([c.sessao.estado().estado, c.sessao.estado().qr], ["qr", "QR1"]);
  await c.emitir("connection.update", queda(515));
  assert.equal(c.sockets.length, 2);
  assert.equal(c.esperas.length, 0);
  await c.emitir("connection.update", { connection: "open" });
  assert.deepEqual(c.sessao.estado(), { estado: "ligada", qr: null, numero: "5511900000001" });
  assert.deepEqual(c.de("ligar"), [["ligar", "5511900000001"]]);
});

test("ninguém leu o QR: para, apaga o começo de sessão e não tenta de novo", async () => {
  const c = montar();
  await c.sessao.parear();
  await c.emitir("connection.update", { qr: "QR1" });
  await c.emitir("connection.update", queda(408));
  assert.equal(c.sessao.estado().estado, "qr-venceu");
  assert.equal(c.sessao.estado().qr, null);
  assert.equal(c.esperas.length, 0);
  assert.equal(c.sockets.length, 1);
});

test("rede caiu: espera cada vez mais, e recomeça do zero depois de firmar", async () => {
  const c = montar();
  await c.sessao.ligar();
  for (let i = 0; i < ESPERAS_MS.length + 2; i++) {
    await c.emitir("connection.update", queda(428));
    assert.equal(c.sessao.estado().estado, "esperando");
    assert.equal(c.esperas.at(-1).ms, ESPERAS_MS[Math.min(i, ESPERAS_MS.length - 1)]);
    c.esperas.at(-1).f();
    await new Promise((r) => setTimeout(r, 2));
  }
  assert.equal(c.apagou.length, 0);
});

for (const [codigo, estado, apaga] of [[401, "deslogada", 1], [403, "recusada", 1], [440, "substituida", 0]]) {
  test(`queda ${codigo}: vira ${estado} e para de vez`, async () => {
    const c = montar();
    await c.sessao.ligar();
    await c.emitir("connection.update", { connection: "open" });
    await c.emitir("connection.update", queda(codigo));
    assert.equal(c.sessao.estado().estado, estado);
    assert.equal(c.esperas.length, 0);
    assert.equal(c.sockets.length, 1);
    assert.equal(c.apagou.length, apaga);
    assert.equal(c.de("desligar").length, apaga);
    await assert.rejects(c.sessao.enviar({ conversa: ANA, texto: "oi" }), { status: 503 });
  });
}

test("desconectar avisa o WhatsApp, apaga a sessão e o que chegar depois é ignorado", async () => {
  const c = montar();
  await c.sessao.ligar();
  await c.emitir("connection.update", { connection: "open" });
  assert.deepEqual(await c.sessao.desconectar(), { avisou: true });
  assert.equal(c.sockets[0].saiu, 1);
  assert.equal(c.sessao.estado().estado, "parada");
  assert.ok(c.apagou.length >= 1);
  const antes = c.chamadas.length;
  await c.emitir("messages.upsert", { messages: [texto("A", "tarde demais")], type: "notify" });
  assert.equal(c.chamadas.length, antes);
  assert.equal(c.estados.includes("deslogada"), false);
});

test("guarda o histórico, as novas e as apagadas, na ordem", async () => {
  const c = montar();
  await c.sessao.ligar();
  await c.emitir("messaging-history.set", { chats: [{ id: LID, pnJid: ANA, name: "Ana Prado", ephemeralExpiration: 0 }], contacts: [{ id: LID, phoneNumber: ANA, name: "pode ser apelido", notify: "aninha" }], messages: [texto("H", "antiga"), texto("S", "story", { key: { remoteJid: "status@broadcast", id: "S" } })], lidPnMappings: [{ lid: LID, pn: ANA }] });
  await c.emitir("messages.upsert", { messages: [texto("A", "nova")], type: "notify" });
  await c.emitir("messages.update", [{ key: { remoteJid: ANA, id: "A", fromMe: false }, update: { message: null, messageStubType: 1 } }]);
  await c.emitir("messages.delete", { keys: [{ remoteJid: ANA, id: "H" }] });
  assert.deepEqual(c.de("juntar")[0], ["juntar", "5511900000001", ANA, LID]);
  assert.deepEqual(c.de("guardarContatos")[0][2].map((x) => [x.par.id, x.nome, x.apelido]), [[ANA, null, "aninha"], [ANA, "Ana Prado", null]]);
  assert.deepEqual(c.de("guardarMensagens").map(([, , l]) => l.map((m) => m.texto)), [["antiga"], ["nova"]]);
  assert.equal(c.de("mudarMensagem")[0][2].acao, "apagar");
  assert.deepEqual(c.de("apagarMensagens")[0].slice(2), [{ id: ANA, lid: null }, ["H"]]);
});

test("banco fora do ar segura a fila e tenta de novo; outro erro só conta, sem o conteúdo", async () => {
  let vezes = 0;
  const c = montar({ falha: { guardarMensagens: () => { if (vezes++ < 2) throw Object.assign(new Error("Banco fora do ar"), { status: 503 }); } } });
  await c.sessao.ligar();
  c.sockets[0].ev.emit("messages.upsert", { messages: [texto("A", "oi")] });
  for (let i = 0; i < 2; i++) { await new Promise((r) => setTimeout(r, 5)); c.esperas.at(-1).f(); }
  await c.sessao.assentar();
  assert.equal(vezes, 3);
  assert.deepEqual(c.falhas, []);
  const d = montar({ falha: { guardarMensagens: () => { throw new Error("erro com o texto da mensagem"); } } });
  await d.sessao.ligar();
  await d.emitir("messages.upsert", { messages: [texto("A", "oi")] });
  assert.deepEqual(d.falhas, ["guardar"]);
});

test("enviar não busca prévia de link, guarda a cópia e respeita a temporária", async () => {
  const c = montar();
  await c.sessao.ligar();
  await c.emitir("connection.update", { connection: "open" });
  assert.deepEqual(await c.sessao.enviar({ conversa: ANA, texto: "veja https://x.com" }), { id: "ENVIO" });
  await c.sessao.assentar();
  assert.deepEqual(c.sockets[0].mandou[0], [ANA, { text: "veja https://x.com", linkPreview: null }, {}]);
  assert.equal(c.de("guardarMensagens")[0][2][0].deMim, true);
  await c.sessao.enviar({ conversa: ANA, texto: "some", temporaria: 86400 });
  assert.deepEqual(c.sockets[0].mandou[1][2], { ephemeralExpiration: 86400 });
  assert.equal(c.de("guardarMensagens").length, 1);
});

test("o socket não aparece online, não pede o histórico todo e ignora status e canais", () => {
  const o = opcoesDoSocket({ auth: {} });
  assert.deepEqual([o.markOnlineOnConnect, o.syncFullHistory, o.logger.child().level], [false, false, "silent"]);
  assert.deepEqual(["status@broadcast", "12@newsletter", "1@bot", ANA, "1@g.us"].map(o.shouldIgnoreJid), [true, true, true, false, false]);
});

test("enviar com imagem manda { image, caption } e devolve id e jid; o eco guardado leva aoVivo", async () => {
  const c = montar();
  await c.sessao.ligar();
  await c.emitir("connection.update", { connection: "open" });
  const imagem = Buffer.from("png");
  assert.deepEqual(await c.sessao.enviar({ conversa: ANA, texto: "olha o print", imagem }), { id: "ENVIO", jid: ANA });
  await c.sessao.assentar();
  assert.deepEqual(c.sockets[0].mandou[0], [ANA, { image: imagem, caption: "olha o print" }, {}]);
  assert.equal(c.de("guardarMensagens")[0][3].aoVivo, true);
});

test("ack de mensagem minha chega por aoAck, sem tocar a guarda; o de mensagem dela e o sem número não", async () => {
  const c = montar();
  await c.sessao.ligar();
  const antes = c.chamadas.length;
  await c.emitir("messages.update", [
    { key: { remoteJid: ANA, id: "E1", fromMe: true }, update: { status: 2 } },
    { key: { remoteJid: ANA, id: "E2", fromMe: false }, update: { status: 2 } },
    { key: { remoteJid: ANA, id: "E3", fromMe: true }, update: { pollUpdates: [] } },
  ]);
  assert.deepEqual(c.acks, [{ id: "E1", status: 2 }]);
  assert.equal(c.chamadas.length, antes);
});

test("histórico entra com aoVivo false e o que chega ao vivo com true", async () => {
  const c = montar();
  await c.sessao.ligar();
  await c.emitir("messaging-history.set", { messages: [texto("H", "antiga")] });
  await c.emitir("messages.upsert", { messages: [texto("A", "nova")], type: "notify" });
  assert.deepEqual(c.de("guardarMensagens").map(([, , , o]) => o.aoVivo), [false, true]);
});

test("digitando: manda composing e paused na conversa só com a sessão ligada", async () => {
  const c = montar();
  await c.sessao.digitando(ANA);
  assert.equal(c.sockets.length, 0, "desligada: nada");
  await c.sessao.ligar();
  await c.emitir("connection.update", { connection: "open" });
  await c.sessao.digitando(ANA, true);
  await c.sessao.digitando(ANA, false);
  assert.deepEqual(c.sockets.at(-1).presencas, [["composing", ANA], ["paused", ANA]]);
});
