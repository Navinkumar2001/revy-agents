// Envio pela Bot API do Telegram (rotinas, alertas e perguntas de aprovação do dono)
// e mensagens ao privado de cada pessoa (peça 4).
// Pura: sem rede própria, o `buscar` (fetch) entra por injeção. O token nunca aparece em erro.
import { randomBytes } from "node:crypto";

const API = "https://api.telegram.org";
export const LIMITE_TELEGRAM = 4096;

// O primeiro dono na ordem do registro (o dono do bot), com o slug e o perfil; undefined se não houver.
export function donoDoTelegram(pessoas) {
  return Object.entries(pessoas ?? {}).find(([, p]) => p?.dono);
}

// Config do dono (a pessoa com `dono: true` em config/pessoas.json). null se faltar token ou `telegram`.
// `grupo` e `topicos` são opcionais: sem eles, só "dono" envia.
export function configDoTelegram(ambiente = process.env, pessoas = {}) {
  const token = ambiente.TELEGRAM_BOT_TOKEN;
  if (!token) return null;
  const [, dono] = donoDoTelegram(pessoas) ?? [];
  const tg = dono?.telegram;
  if (!tg) return null;
  return { token, dono: tg.id, grupo: tg.grupo, topicos: { ...tg.topicos } };
}

// Parte o texto no último espaço/quebra de linha antes do limite; palavra maior que o limite é cortada à força.
export function partirTexto(texto, max = LIMITE_TELEGRAM) {
  if (texto.length <= max) return texto ? [texto] : [];
  const partes = [];
  let resto = texto.trimStart();
  while (resto.length > max) {
    const janela = resto.slice(0, max + 1);
    const espaco = janela.search(/\s\S*$/);
    let corte = espaco > 0 ? espaco : max;
    if (espaco <= 0 && /[\ud800-\udbff]/.test(resto[corte - 1])) corte -= 1; // não separa par substituto
    partes.push(resto.slice(0, corte).trimEnd());
    resto = resto.slice(corte).trimStart();
  }
  if (resto) partes.push(resto);
  return partes;
}

// O agente escreve Markdown (a conversa direta passa pelo OpenClaw, que já converte). Aqui, na entrega dos crons,
// só o pedaço que as rotinas usam: **negrito**, [texto](https://…) e `código`. Todo o resto é escapado.
const PECA_MD = /(\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|`[^`\n]+`)/;
const escapar = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export function markdownParaHtml(texto) {
  return texto.split(new RegExp(PECA_MD.source, "g")).map((p, i) => {
    if (i % 2 === 0) return escapar(p);
    if (p.startsWith("**")) return `<b>${escapar(p.slice(2, -2))}</b>`;
    if (p.startsWith("`")) return `<code>${escapar(p.slice(1, -1))}</code>`;
    const [, rotulo, url] = /^\[([^\]]+)\]\((.+)\)$/.exec(p);
    return `<a href="${escapar(url)}">${escapar(rotulo)}</a>`;
  }).join("");
}
// Parte com folga quando vai como HTML: as tags somam caracteres depois do corte.
const LIMITE_MD = 3500;

function destino(cfg, para, chat) {
  if (para === "dono") return { chat_id: cfg.dono };
  if (para === "pessoa") {
    if (!Number.isSafeInteger(chat) || chat <= 0) throw new Error("destino do Telegram sem chat válido");
    return { chat_id: chat };
  }
  if (para !== "rotinas" && para !== "alertas") throw new Error(`destino do Telegram desconhecido: ${para}`);
  const thread = cfg.topicos?.[para];
  if (cfg.grupo == null || thread == null) throw new Error("grupo do Telegram não configurado");
  return { chat_id: cfg.grupo, message_thread_id: thread };
}

// Envia em sequência; devolve os message_id. O erro leva só o código HTTP e a description do Telegram.
// Cada parte tem `tempoMs` para responder: api.telegram.org pendurado não prende o alerta nem a entrega.
// `cru`: texto de terceiro (rotina por evento) vai sempre em texto puro e sem prévia de link: nada nele vira link ou negrito.
export async function enviarTelegram(cfg, { para, chat, texto, cru = false, botoes = null }, { buscar = fetch, tempoMs = 20_000 } = {}) {
  const base = { ...destino(cfg, para, chat), ...(cru && { link_preview_options: { is_disabled: true } }) };
  const ids = [];
  const comMarkdown = !cru && PECA_MD.test(texto);
  const mandar = async (corpoDoPedido) => {
    let resposta;
    try {
      resposta = await buscar(`${API}/bot${cfg.token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(corpoDoPedido),
        signal: AbortSignal.timeout(tempoMs),
      });
    } catch (err) {
      throw new Error(err?.name === "TimeoutError" || err?.name === "AbortError" ? "Telegram: tempo esgotado" : "Telegram: falha de rede");
    }
    return { resposta, corpo: await resposta.json().catch(() => ({})) };
  };
  // `botoes`: [{ texto, dado }] ou [{ texto, url }], numa linha, embaixo do último pedaço. O toque em `dado` volta pelo gateway como mensagem de quem tocou; `url` abre no navegador dele.
  const pedacos = partirTexto(texto, comMarkdown ? LIMITE_MD : LIMITE_TELEGRAM);
  for (const [i, parte] of pedacos.entries()) {
    if (botoes?.length && i === pedacos.length - 1) base.reply_markup = { inline_keyboard: [botoes.map((b) => ({ text: b.texto, ...(b.url ? { url: b.url } : { callback_data: b.dado }) }))] };
    let { resposta, corpo } = comMarkdown
      ? await mandar({ ...base, text: markdownParaHtml(parte), parse_mode: "HTML", link_preview_options: { is_disabled: true } })
      : await mandar({ ...base, text: parte });
    // HTML recusado (entidade que o Telegram não entende): a mensagem vai crua, mas vai.
    if (comMarkdown && resposta.status === 400) ({ resposta, corpo } = await mandar({ ...base, text: parte }));
    if (!resposta.ok) throw new Error(`Telegram ${resposta.status}: ${corpo.description ?? "sem descrição"}`);
    const id = corpo.result?.message_id;
    if (id == null) throw new Error("Telegram: resposta inesperada");
    ids.push(id);
  }
  return { ids };
}

// Pergunta ao Telegram quem é o bot (getMe): prova que o token vale e a API responde. Nunca lança; o token
// não sai daqui em nenhum caso. `bot` é o @usuário sem o arroba.
export async function consultarBot(token, { buscar = fetch, tempoMs = 5_000 } = {}) {
  if (!token) return { conectado: false, bot: null };
  try {
    const resposta = await buscar(`${API}/bot${token}/getMe`, { signal: AbortSignal.timeout(tempoMs) });
    const corpo = await resposta.json().catch(() => ({}));
    if (!resposta.ok || corpo.ok !== true) return { conectado: false, bot: null };
    return { conectado: true, bot: typeof corpo.result?.username === "string" ? corpo.result.username : null };
  } catch {
    return { conectado: false, bot: null };
  }
}

export const TOKEN_BOT = /^\d{5,15}:[A-Za-z0-9_-]{30,80}$/;

// Lê o bot por trás do token (getMe). Nunca lança e nunca devolve o token nem a URL (ela o contém).
// `motivo: "rede"` quer dizer que não deu para conferir (fetch que falha, 429 ou 5xx) e não diz nada do token; o resto é "recusado".
export async function lerBot(token, { buscar = fetch, tempoMs = 5_000 } = {}) {
  if (typeof token !== "string" || !TOKEN_BOT.test(token)) return { ok: false, motivo: "formato" };
  try {
    const resposta = await buscar(`${API}/bot${token}/getMe`, { signal: AbortSignal.timeout(tempoMs) });
    if (resposta.status === 429 || resposta.status >= 500) return { ok: false, motivo: "rede" };
    const corpo = await resposta.json().catch(() => ({}));
    const bot = corpo?.result;
    if (!resposta.ok || corpo?.ok !== true || bot?.is_bot !== true || String(bot.id) !== token.split(":")[0]) {
      return { ok: false, motivo: "recusado" };
    }
    return {
      ok: true,
      id: bot.id,
      usuario: typeof bot.username === "string" ? bot.username : null,
      podeCriarBots: bot.can_manage_bots === true,
    };
  } catch {
    return { ok: false, motivo: "rede" };
  }
}

// Sugere nome e @ para o bot de um agente: `<id>_<4 letras/dígitos>_bot`, no máximo 32 caracteres, começando por letra.
export function sugestaoDeBot({ id, nome }, aleatorio = randomBytes) {
  const alfabeto = "abcdefghijklmnopqrstuvwxyz0123456789";
  const sufixo = Array.from(aleatorio(4), (b) => alfabeto[b % alfabeto.length]).join("");
  const fim = `_${sufixo}_bot`;
  let base = String(id ?? "").toLowerCase().replace(/[^a-z0-9]/g, "_").replace(/^[^a-z]+/, "");
  if (!base) base = "agente";
  base = base.slice(0, 32 - fim.length);
  return { nome, usuario: `${base}${fim}` };
}

// Lê as mensagens pendentes do bot (getUpdates) para o pareamento da conta do dono. `offset` confirma tudo antes dele.
// Só mensagens: nada de edição, canal nem callback. Nunca devolve o token nem a URL (ela o contém). Erros por `motivo`:
// "conflito" (outro leitor no mesmo bot, 409), "recusado" (token), "rede" (o resto, inclusive o sinal cancelado).
export async function lerAtualizacoes(token, { offset, esperaS = 0, buscar = fetch, sinal } = {}) {
  if (typeof token !== "string" || !TOKEN_BOT.test(token)) return { ok: false, motivo: "recusado" };
  const parametros = new URLSearchParams({ timeout: String(Math.max(0, Math.min(50, Math.trunc(esperaS)))), limit: "100", allowed_updates: JSON.stringify(["message"]) });
  if (Number.isSafeInteger(offset)) parametros.set("offset", String(offset));
  try {
    const resposta = await buscar(`${API}/bot${token}/getUpdates?${parametros}`, { signal: sinal ? AbortSignal.any([sinal, AbortSignal.timeout(esperaS * 1000 + 15_000)]) : AbortSignal.timeout(esperaS * 1000 + 15_000) });
    if (resposta.status === 409) return { ok: false, motivo: "conflito" };
    if (resposta.status === 401 || resposta.status === 404) return { ok: false, motivo: "recusado" };
    const corpo = await resposta.json().catch(() => ({}));
    if (!resposta.ok || corpo?.ok !== true || !Array.isArray(corpo.result)) return { ok: false, motivo: "rede" };
    return { ok: true, atualizacoes: corpo.result };
  } catch {
    return { ok: false, motivo: "rede" };
  }
}
