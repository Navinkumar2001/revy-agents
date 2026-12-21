import { test } from "node:test";
import assert from "node:assert/strict";
import { comPrazo, transcreverAudio } from "./transcricao.mjs";

const AMBIENTE = { GROQ_API_KEY: "chave-secreta-123" };
const AUDIO = Buffer.alloc(2048, 7);
const groq = (corpo, ok = true) => async () => ({ ok, json: async () => corpo });
const recusa = (status) => (e) => e.status === status && !/chave-secreta|segredo-do-groq/.test(e.message);

test("manda ao Groq com o modelo e o idioma do gateway, a chave do ambiente e a extensão do formato", async () => {
  const pedidos = [];
  const buscar = async (url, opcoes) => { pedidos.push({ url, opcoes }); return { ok: true, json: async () => ({ text: "  oi, chego\n às oito " }) }; };
  assert.equal(await transcreverAudio(AUDIO, "audio/ogg; codecs=opus", { ambiente: AMBIENTE, buscar }), "oi, chego às oito");
  const [{ url, opcoes }] = pedidos;
  assert.equal(url, "https://api.groq.com/openai/v1/audio/transcriptions");
  assert.equal(opcoes.headers.Authorization, "Bearer chave-secreta-123");
  assert.equal(opcoes.body.get("model"), "whisper-large-v3-turbo");
  assert.equal(opcoes.body.get("language"), "pt");
  assert.equal(opcoes.body.get("response_format"), "json");
  assert.equal(opcoes.body.get("file").name, "audio.ogg");
  assert.equal(opcoes.body.get("file").size, 2048);
  for (const [mime, nome] of [["audio/mp4", "audio.m4a"], ["audio/mpeg", "audio.mp3"], ["audio/wav", "audio.wav"], ["audio/webm", "audio.webm"]]) {
    await transcreverAudio(AUDIO, mime, { ambiente: AMBIENTE, buscar });
    assert.equal(pedidos.at(-1).opcoes.body.get("file").name, nome);
  }
});

test("sem chave ou formato fora da lista: erro claro sem chamar o Groq", async () => {
  let chamou = 0;
  const buscar = async () => { chamou++; };
  await assert.rejects(transcreverAudio(AUDIO, "audio/ogg", { ambiente: {}, buscar }), recusa(503));
  await assert.rejects(transcreverAudio(AUDIO, "audio/ogg", { ambiente: { GROQ_API_KEY: " " }, buscar }), recusa(503));
  await assert.rejects(transcreverAudio(AUDIO, "video/mp4", { ambiente: AMBIENTE, buscar }), recusa(415));
  await assert.rejects(transcreverAudio(AUDIO, null, { ambiente: AMBIENTE, buscar }), recusa(415));
  assert.equal(chamou, 0);
});

test("erro, resposta vazia ou corpo estranho do Groq viram 502 sem repetir o corpo; prazo estourado vira 504", async () => {
  const opcoes = (buscar) => ({ ambiente: AMBIENTE, buscar });
  await assert.rejects(transcreverAudio(AUDIO, "audio/ogg", opcoes(groq({ error: { message: "segredo-do-groq chave-secreta-123" } }, false))), recusa(502));
  await assert.rejects(transcreverAudio(AUDIO, "audio/ogg", opcoes(groq({ text: "" }))), recusa(502));
  await assert.rejects(transcreverAudio(AUDIO, "audio/ogg", opcoes(groq({ text: "   " }))), recusa(502));
  await assert.rejects(transcreverAudio(AUDIO, "audio/ogg", opcoes(groq({ nada: true }))), recusa(502));
  await assert.rejects(transcreverAudio(AUDIO, "audio/ogg", opcoes(async () => { throw new Error("ECONNRESET chave-secreta-123"); })), recusa(502));
  await assert.rejects(transcreverAudio(AUDIO, "audio/ogg", { ...opcoes(() => new Promise(() => {})), prazoMs: 20 }), recusa(504));
});

test("comPrazo devolve o resultado, repassa o erro e, no prazo, rejeita com o erro dado e aborta o sinal", async () => {
  assert.equal(await comPrazo(100, new Error("prazo"), async () => 7), 7);
  const falha = new Error("falha");
  await assert.rejects(comPrazo(100, new Error("prazo"), async () => { throw falha; }), (e) => e === falha);
  let sinal;
  const prazo = new Error("prazo");
  await assert.rejects(comPrazo(10, prazo, (s) => { sinal = s; return new Promise(() => {}); }), (e) => e === prazo);
  assert.equal(sinal.aborted, true);
});
