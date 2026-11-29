// Áudio do painel vira texto: Groq, whisper-large-v3-turbo (decisão de 10 out 2026, ver README).
// O áudio sai da máquina para o Groq e não é gravado em disco nem em log. A chave vem do
// ambiente do processo do painel (GROQ_API_KEY) e nunca chega ao navegador. Sem reserva:
// se o Groq falha, a pessoa é avisada para escrever.
const URL_GROQ = 'https://api.groq.com/openai/v1/audio/transcriptions';
const MODELO = 'whisper-large-v3-turbo';
// O que o MediaRecorder dos navegadores grava, e a extensão que o Groq espera no nome do arquivo.
const TIPOS = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' };
// 2 minutos de Opus ficam bem abaixo disto; o gateway usa 1024 bytes como piso para áudio de mensagem.
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const MIN_AUDIO_BYTES = 1024;
const MAX_TEXTO = 4000;
const TEMPO_MS = 30_000;

function recusa(mensagem, status = 400) {
  return Object.assign(new Error(mensagem), { status });
}

export function audioLigado(ambiente = process.env) {
  return Boolean(ambiente.GROQ_API_KEY?.trim());
}

// `base64` e `tipo` vêm do navegador. Devolve o texto; lança erro com `status` e frase que pode ir para a tela.
export async function transcrever({ base64, tipo }, { ambiente = process.env, buscar = fetch } = {}) {
  const chave = ambiente.GROQ_API_KEY?.trim();
  if (!chave) throw recusa('A conversa por áudio ainda não foi ligada.', 503);
  const mime = typeof tipo === 'string' ? tipo.split(';')[0].trim().toLowerCase() : '';
  if (!Object.hasOwn(TIPOS, mime)) throw recusa('Formato de áudio não aceito.');
  if (typeof base64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw recusa('Áudio inválido.');
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length < MIN_AUDIO_BYTES) throw recusa('Áudio curto demais. Grave de novo.');
  if (bytes.length > MAX_AUDIO_BYTES) throw recusa('Áudio longo demais. Grave até 2 minutos.', 413);

  const formulario = new FormData();
  formulario.set('file', new Blob([bytes], { type: mime }), `audio.${TIPOS[mime]}`);
  formulario.set('model', MODELO);
  formulario.set('language', 'pt');
  formulario.set('response_format', 'json');
  let resposta;
  try {
    resposta = await buscar(URL_GROQ, { method: 'POST', headers: { Authorization: `Bearer ${chave}` }, body: formulario, signal: AbortSignal.timeout(TEMPO_MS) });
  } catch {
    throw recusa('Não foi possível transcrever agora. Escreva a mensagem.', 502);
  }
  // O corpo do erro do Groq não sai daqui: pode repetir dados do pedido.
  if (!resposta.ok) throw recusa('Não foi possível transcrever agora. Escreva a mensagem.', 502);
  let texto;
  try {
    texto = (await resposta.json()).text;
  } catch {
    texto = undefined;
  }
  if (typeof texto !== 'string') throw recusa('Não foi possível transcrever agora. Escreva a mensagem.', 502);
  texto = texto.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXTO);
  if (!texto) throw recusa('Não entendi o áudio. Grave de novo ou escreva.', 422);
  return texto;
}
