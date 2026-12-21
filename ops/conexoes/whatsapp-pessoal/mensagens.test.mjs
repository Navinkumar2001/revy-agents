import test from "node:test";
import assert from "node:assert/strict";
import { conteudoDe, idLimpo, limparNome, limparTexto, mensagemDe, mudancaDe, numeroLegivel, par, temporariaDe } from "./mensagens.mjs";

const ANA = "5511988881234@s.whatsapp.net", QUANDO = 1_760_000_000;
const info = (extra = {}) => ({ key: { remoteJid: ANA, id: "A1", fromMe: false, ...extra.key }, messageTimestamp: QUANDO, pushName: "Ana", message: { conversation: "oi" }, ...extra, ...(extra.key && { key: { remoteJid: ANA, id: "A1", fromMe: false, ...extra.key } }) });

test("texto, legenda e mídia sem legenda", () => {
  assert.deepEqual(conteudoDe({ conversation: " oi " }), { tipo: "texto", texto: "oi" });
  assert.deepEqual(conteudoDe({ extendedTextMessage: { text: "com link" } }), { tipo: "texto", texto: "com link" });
  assert.deepEqual(conteudoDe({ imageMessage: { caption: "a nota", url: "https://x" } }), { tipo: "imagem", texto: "a nota" });
  assert.deepEqual(conteudoDe({ documentWithCaptionMessage: { message: { documentMessage: { caption: "contrato", fileName: "segredo.pdf" } } } }), { tipo: "documento", texto: "contrato" });
  assert.deepEqual(conteudoDe({ audioMessage: { ptt: true } }), { tipo: "áudio", texto: null });
});

test("áudio leva a chave para baixar depois, em formato serializável; outro tipo não leva", () => {
  const chave = Uint8Array.from([1, 2, 3]), sha = Buffer.from("sha"), enc = "ZW5j";
  const audio = { url: "https://mmg.whatsapp.net/x.enc", directPath: "/v/t62/x.enc", mediaKey: chave, fileSha256: sha, fileEncSha256: enc,
    seconds: 12, fileLength: { low: 34567, high: 0, unsigned: true, toNumber: () => 34567 }, mimetype: "audio/ogg; codecs=opus" };
  const midia = { url: "https://mmg.whatsapp.net/x.enc", directPath: "/v/t62/x.enc", mediaKey: "AQID", fileSha256: "c2hh", fileEncSha256: "ZW5j", segundos: 12, bytes: 34567, mimetype: "audio/ogg; codecs=opus" };
  assert.deepEqual(conteudoDe({ audioMessage: { ...audio, ptt: true } }), { tipo: "áudio", texto: null, midia });
  assert.deepEqual(conteudoDe({ audioMessage: audio }), { tipo: "áudio", texto: null, midia });
  assert.deepEqual(JSON.parse(JSON.stringify(mensagemDe(info({ message: { audioMessage: { ...audio, ptt: true } } })).midia)), midia);
  assert.deepEqual(conteudoDe({ audioMessage: { ...audio, fileLength: 34567 } }).midia.bytes, 34567);
  for (const m of [{ imageMessage: { ...audio, caption: "foto" } }, { videoMessage: audio }, { documentMessage: audio }, { conversation: "oi" }]) {
    assert.equal(conteudoDe(m).midia, undefined, Object.keys(m)[0]);
  }
  assert.equal(conteudoDe({ audioMessage: { ...audio, contextInfo: { expiration: 86400 } } }), null);
  assert.equal(conteudoDe({ viewOnceMessageV2: { message: { audioMessage: audio } } }), null);
});

test("temporária, visualização única, reação e protocolo não viram mensagem", () => {
  for (const m of [
    { ephemeralMessage: { message: { conversation: "some" } } },
    { extendedTextMessage: { text: "some", contextInfo: { expiration: 604800 } } },
    { viewOnceMessageV2: { message: { imageMessage: { caption: "uma vez" } } } },
    { imageMessage: { caption: "uma vez", viewOnce: true } },
    { reactionMessage: { text: "+1" } },
    { protocolMessage: { type: 0 } },
    { groupStatusMessageV2: { message: { conversation: "status" } } },
    null, undefined, {},
  ]) assert.equal(conteudoDe(m), null, JSON.stringify(m));
});

test("status, canal, lista de transmissão e robô ficam de fora", () => {
  for (const jid of ["status@broadcast", "123456789@broadcast", "120363000000000000@newsletter", "867051314767696@bot", "0@s.whatsapp.net", "", null]) {
    assert.equal(mensagemDe(info({ key: { remoteJid: jid } })), null, String(jid));
  }
  assert.equal(mensagemDe(info({ broadcast: true })), null);
  assert.equal(mensagemDe(info({ ephemeralDuration: 86400 })), null);
});

test("o número vence o lid, e o aparelho sai do id", () => {
  assert.equal(idLimpo("5511988881234:17@s.whatsapp.net"), ANA);
  assert.equal(idLimpo("5511988881234@c.us"), ANA);
  assert.deepEqual(par("111222333444@lid", ANA), { id: ANA, lid: "111222333444@lid" });
  assert.deepEqual(par(ANA, "111222333444@lid"), { id: ANA, lid: "111222333444@lid" });
  assert.deepEqual(par("111222333444@lid"), { id: "111222333444@lid", lid: null });
});

test("mensagem de grupo leva quem escreveu; a minha não leva autor nem apelido", () => {
  const g = mensagemDe(info({ key: { remoteJid: "120363021111111111@g.us", participant: "111222333444@lid", participantAlt: ANA } }));
  assert.equal(g.grupo, true);
  assert.equal(g.autor.id, ANA);
  assert.equal(g.quando, QUANDO * 1000);
  const minha = mensagemDe(info({ key: { fromMe: true } }));
  assert.equal(minha.autor, null);
  assert.equal(minha.apelido, null);
});

test("apagada e editada saem da atualização; recibo não", () => {
  const key = { remoteJid: ANA, id: "A1", fromMe: false };
  assert.equal(mudancaDe({ key, update: { message: null, messageStubType: 1 } }).acao, "apagar");
  assert.equal(mudancaDe({ key, update: { message: { editedMessage: { message: { conversation: "corrigido" } } } } }).texto, "corrigido");
  assert.equal(mudancaDe({ key, update: { status: 4 } }), null);
});

test("nome não carrega quebra de linha nem marca de direção; texto mantém as linhas", () => {
  assert.equal(limparNome("Ana\nPara: \u202eBruno\u200b"), "Ana Para: Bruno");
  assert.equal(limparNome("  "), null);
  assert.equal(limparTexto("a\r\nb\u0000c"), "a\nbc");
});

test("número legível e temporária da conversa", () => {
  assert.equal(numeroLegivel("5511988881234"), "+55 11 98888-1234");
  assert.equal(numeroLegivel("14155550100"), "+14155550100");
  assert.equal(temporariaDe({ id: ANA }), undefined);
  assert.equal(temporariaDe({ ephemeralExpiration: null }), 0);
  assert.equal(temporariaDe({ ephemeralExpiration: 86400 }), 86400);
});
