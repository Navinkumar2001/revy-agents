// Do formato do Baileys para o que o brain guarda: só funções puras, sem importar o Baileys. O que não deve ser guardado
// (status, canais, listas de transmissão, temporárias, visualização única, reações) sai daqui como null.
const MAX_TEXTO = 8000, MAX_NOME = 80;
// Controles e marcas de direção: um nome com eles faria o cartão de aprovação mostrar outro destinatário.
const INVISIVEIS = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
const CONTROLES = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;

export const limparNome = (v) => { const s = String(v ?? "").replace(INVISIVEIS, " ").replace(/\s+/g, " ").trim(); return s ? [...s].slice(0, MAX_NOME).join("") : null; };
export const limparTexto = (v) => { const s = String(v ?? "").replace(/\r\n?/g, "\n").replace(CONTROLES, "").trim(); return s ? [...s].slice(0, MAX_TEXTO).join("") : null; };

const SERVIDORES = { "c.us": "s.whatsapp.net", hosted: "s.whatsapp.net", "hosted.lid": "lid" };
// Id sem o aparelho (551199:12@s.whatsapp.net -> 551199@s.whatsapp.net). Só pessoa e grupo; o resto é null.
export function idLimpo(jid) {
  const m = /^([0-9][0-9-]{3,40})(?:_\d+)?(?::\d+)?@([a-z.]+)$/.exec(String(jid ?? ""));
  if (!m) return null;
  const servidor = SERVIDORES[m[2]] ?? m[2];
  if (servidor === "g.us") return `${m[1]}@g.us`;
  return (servidor === "s.whatsapp.net" || servidor === "lid") && /^\d+$/.test(m[1]) && m[1] !== "0" ? `${m[1]}@${servidor}` : null;
}
export const ehGrupo = (id) => String(id).endsWith("@g.us");
export const ehLid = (id) => String(id).endsWith("@lid");
export const numeroDe = (id) => /^(\d{8,15})@s\.whatsapp\.net$/.exec(String(id ?? ""))?.[1] ?? null;

// +55 11 98888-1234 para número do Brasil; os outros, com o + na frente.
export function numeroLegivel(numero) {
  const br = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(String(numero ?? ""));
  return br ? `+55 ${br[1]} ${br[2]}-${br[3]}` : `+${numero}`;
}

// O par (id, lid) de um lado da conversa: o WhatsApp manda um e, às vezes, o outro em `alt`.
export function par(jid, alt) {
  const a = idLimpo(jid), b = idLimpo(alt);
  if (!a) return null;
  if (ehLid(a) && b && !ehLid(b) && !ehGrupo(b)) return { id: b, lid: a };
  return { id: a, lid: b && ehLid(b) && !ehGrupo(a) ? b : null };
}

// Envelopes em volta da mensagem de verdade. Os que somem ou só podem ser vistos uma vez não entram em `ABRE`.
const ABRE = ["documentWithCaptionMessage", "associatedChildMessage", "audioStickerMessage"];
const SOME = ["ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2", "viewOnceMessageV2Extension"];
const IGNORA = ["protocolMessage", "reactionMessage", "encReactionMessage", "pollUpdateMessage", "keepInChatMessage", "pinInChatMessage", "groupStatusMessage", "groupStatusMessageV2", "statusMentionMessage"];
const TIPOS = [["imageMessage", "imagem"], ["videoMessage", "vídeo"], ["ptvMessage", "vídeo"], ["documentMessage", "documento"], ["audioMessage", "áudio"], ["stickerMessage", "figurinha"],
  ["contactMessage", "contato"], ["contactsArrayMessage", "contato"], ["locationMessage", "localização"], ["liveLocationMessage", "localização"], ["eventMessage", "evento"], ["albumMessage", null]];
const ENQUETES = ["pollCreationMessage", "pollCreationMessageV2", "pollCreationMessageV3", "pollCreationMessageV5", "pollCreationMessageV6"];

const numero = (v) => { const n = Number(v?.toNumber?.() ?? v?.low ?? v); return v != null && Number.isFinite(n) ? n : null; };
const base64 = (v) => (v == null ? null : typeof v === "string" ? v : Buffer.from(v).toString("base64"));
// A chave para baixar o áudio depois, só quando ele traz uma: o arquivo em si nunca é baixado aqui.
function midiaDe(a) {
  if (!a.mediaKey || !(a.url || a.directPath)) return undefined;
  return { url: a.url ?? null, directPath: a.directPath ?? null, mediaKey: base64(a.mediaKey), fileSha256: base64(a.fileSha256), fileEncSha256: base64(a.fileEncSha256),
    segundos: numero(a.seconds), bytes: numero(a.fileLength), mimetype: a.mimetype ?? null };
}

// { tipo, texto } ou null; áudio leva também `midia` (a chave, nunca o arquivo). `texto` de mídia é a legenda.
export function conteudoDe(message) {
  let m = message;
  for (let i = 0; i < 5; i++) {
    if (!m || typeof m !== "object") return null;
    if (SOME.some((k) => m[k]) || IGNORA.some((k) => m[k])) return null;
    const dentro = ABRE.map((k) => m[k]?.message).find(Boolean);
    if (!dentro) break;
    m = dentro;
  }
  for (const v of Object.values(m)) if (v && typeof v === "object" && (Number(v.contextInfo?.expiration) > 0 || v.viewOnce === true)) return null;
  if (typeof m.conversation === "string" && m.conversation) return comTexto(m.conversation);
  if (m.extendedTextMessage?.text) return comTexto(m.extendedTextMessage.text);
  if (m.audioMessage) { const midia = midiaDe(m.audioMessage); return { tipo: "áudio", texto: limparTexto(m.audioMessage.caption), ...(midia && { midia }) }; }
  for (const [chave, tipo] of TIPOS) if (m[chave]) return tipo && { tipo, texto: limparTexto(m[chave].caption) };
  for (const chave of ENQUETES) if (m[chave]) return { tipo: "enquete", texto: limparTexto(m[chave].name) };
  // Mensagem de empresa e resposta de botão: o que aparece escrito na tela.
  const escrito = m.buttonsResponseMessage?.selectedDisplayText ?? m.listResponseMessage?.title ?? m.templateButtonReplyMessage?.selectedDisplayText
    ?? m.interactiveResponseMessage?.body?.text ?? m.buttonsMessage?.contentText ?? m.listMessage?.description ?? m.interactiveMessage?.body?.text
    ?? m.templateMessage?.hydratedTemplate?.hydratedContentText ?? m.templateMessage?.hydratedFourRowTemplate?.hydratedContentText;
  return escrito ? comTexto(escrito) : null;
}
const comTexto = (t) => { const texto = limparTexto(t); return texto && { tipo: "texto", texto }; };

const segundos = (v) => { const n = Number(v?.toNumber?.() ?? v?.low ?? v); return Number.isFinite(n) && n > 0 ? n * 1000 : null; };

// Mensagem pronta para guardar, ou null. `quando` em milissegundos.
export function mensagemDe(info) {
  const k = info?.key;
  if (!k?.id || info.broadcast === true || Number(info.ephemeralDuration) > 0) return null;
  const conversa = par(k.remoteJid, k.remoteJidAlt), conteudo = conteudoDe(info.message), quando = segundos(info.messageTimestamp);
  if (!conversa || !conteudo || !quando) return null;
  const grupo = ehGrupo(conversa.id), deMim = k.fromMe === true;
  const autor = deMim ? null : grupo ? par(k.participant ?? info.participant, k.participantAlt) : conversa;
  return { conversa, grupo, id: String(k.id).slice(0, 128), deMim, autor, apelido: deMim ? null : limparNome(info.pushName ?? info.verifiedBizName), quando, ...conteudo };
}

// O que `messages.update` traz de útil: apagada ou editada. O resto (entregue, lida) é null.
export function mudancaDe({ key, update } = {}) {
  const conversa = par(key?.remoteJid, key?.remoteJidAlt);
  if (!conversa || !key.id || !update) return null;
  const base = { conversa, id: String(key.id).slice(0, 128), deMim: key.fromMe === true, autor: ehGrupo(conversa.id) ? par(key.participant, key.participantAlt) : null };
  // 1 é WAMessageStubType.REVOKE.
  if (update.messageStubType === 1) return { ...base, acao: "apagar" };
  const nova = update.message?.editedMessage?.message;
  if (!nova) return null;
  const conteudo = conteudoDe(nova);
  return conteudo?.texto ? { ...base, acao: "editar", texto: conteudo.texto } : null;
}

// Temporárias ligadas na conversa, em segundos; undefined quando a atualização não fala disso.
export const temporariaDe = (chat) => (chat && "ephemeralExpiration" in chat && chat.ephemeralExpiration !== undefined ? Number(chat.ephemeralExpiration) || 0 : undefined);
