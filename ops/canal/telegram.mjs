// Envio pela Bot API do Telegram (rotinas, alertas e perguntas de aprovação do dono).
// Pura: sem rede própria, o `buscar` (fetch) entra por injeção. O token nunca aparece em erro.
const API = "https://api.telegram.org";
export const LIMITE_TELEGRAM = 4096;

// Config do dono (a pessoa com `dono: true` em config/pessoas.json). null se faltar token ou `telegram`.
// `grupo` e `topicos` são opcionais: sem eles, só "dono" envia.
export function configDoTelegram(ambiente = process.env, pessoas = {}) {
  const token = ambiente.TELEGRAM_BOT_TOKEN;
  if (!token) return null;
  const dono = Object.values(pessoas ?? {}).find((p) => p?.dono);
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

function destino(cfg, para) {
  if (para === "dono") return { chat_id: cfg.dono };
  if (para !== "rotinas" && para !== "alertas") throw new Error(`destino do Telegram desconhecido: ${para}`);
  const thread = cfg.topicos?.[para];
  if (cfg.grupo == null || thread == null) throw new Error("grupo do Telegram não configurado");
  return { chat_id: cfg.grupo, message_thread_id: thread };
}

// Envia em sequência; devolve os message_id. O erro leva só o código HTTP e a description do Telegram.
// Cada parte tem `tempoMs` para responder: api.telegram.org pendurado não prende o alerta nem a entrega.
export async function enviarTelegram(cfg, { para, texto }, { buscar = fetch, tempoMs = 20_000 } = {}) {
  const base = destino(cfg, para);
  const ids = [];
  for (const parte of partirTexto(texto)) {
    let resposta;
    try {
      resposta = await buscar(`${API}/bot${cfg.token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...base, text: parte }),
        signal: AbortSignal.timeout(tempoMs),
      });
    } catch (err) {
      throw new Error(err?.name === "TimeoutError" || err?.name === "AbortError" ? "Telegram: tempo esgotado" : "Telegram: falha de rede");
    }
    const corpo = await resposta.json().catch(() => ({}));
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
