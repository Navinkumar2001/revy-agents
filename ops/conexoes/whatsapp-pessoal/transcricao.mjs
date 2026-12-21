// Um áudio guardado vira texto no Groq, com o mesmo modelo e idioma da config de áudio do gateway (whisper-large-v3-turbo,
// pt). Tudo em memória: nada vai para disco. A chave vem só do ambiente do processo (GROQ_API_KEY). O corpo de erro do Groq
// e a chave nunca saem daqui: os erros levam só `status` e uma frase fixa para o agente.
// Módulo próprio (não o do painel, site/servidor/transcricao.mjs) porque este card só mexe nesta pasta.
import { erro } from "../../comum/util.mjs";

const URL_GROQ = "https://api.groq.com/openai/v1/audio/transcriptions";
const MODELO = "whisper-large-v3-turbo";
const EXTENSAO = { ogg: "ogg", opus: "ogg", mp4: "m4a", m4a: "m4a", "x-m4a": "m4a", mpeg: "mp3", mp3: "mp3", wav: "wav", "x-wav": "wav", webm: "webm" };
export const PRAZO_DA_TRANSCRICAO_MS = 35_000;
const MAX_TEXTO = 8000;

export const SEM_CHAVE = "A transcrição de áudio não está ligada nesta instalação (falta a chave do Groq). Não dá para saber o que foi falado.";
const NAO_TRANSCREVEU = "Não consegui transcrever esse áudio agora. Não sei o que foi falado; tente de novo mais tarde.";

export const chaveDoGroq = (ambiente = process.env) => ambiente.GROQ_API_KEY?.trim() || null;

// `fazer(sinal)` corre contra o relógio: estourou, rejeita com `aoEstourar` e aborta o sinal. Sempre aborta no fim,
// para não sobrar download ou conexão pendurada.
export async function comPrazo(ms, aoEstourar, fazer) {
  const controle = new AbortController();
  let relogio;
  try {
    return await Promise.race([fazer(controle.signal), new Promise((_, nao) => { relogio = setTimeout(() => nao(aoEstourar), ms); })]);
  } finally { clearTimeout(relogio); controle.abort(); }
}

// Devolve o texto falado; lança erro com `status` (503 sem chave, 415 formato, 502 falha ou vazio, 504 prazo).
export async function transcreverAudio(bytes, mimetype, { ambiente = process.env, buscar = fetch, prazoMs = PRAZO_DA_TRANSCRICAO_MS } = {}) {
  const chave = chaveDoGroq(ambiente);
  if (!chave) throw erro(503, SEM_CHAVE);
  const mime = String(mimetype ?? "").split(";")[0].trim().toLowerCase();
  const sub = mime.startsWith("audio/") ? mime.slice(6) : "";
  if (!Object.hasOwn(EXTENSAO, sub)) throw erro(415, "Esse áudio está num formato que a transcrição não aceita.");

  const formulario = new FormData();
  formulario.set("file", new Blob([bytes], { type: mime }), `audio.${EXTENSAO[sub]}`);
  formulario.set("model", MODELO);
  formulario.set("language", "pt");
  formulario.set("response_format", "json");
  const texto = await comPrazo(prazoMs, erro(504, "A transcrição demorou demais. Tente de novo daqui a pouco."), async (signal) => {
    try {
      const resposta = await buscar(URL_GROQ, { method: "POST", headers: { Authorization: `Bearer ${chave}` }, body: formulario, signal });
      if (!resposta.ok) return null;
      const { text } = await resposta.json();
      return typeof text === "string" ? text : null;
    } catch { return null; }
  });
  const limpo = String(texto ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXTO);
  if (!limpo) throw erro(502, NAO_TRANSCREVEU);
  return limpo;
}
