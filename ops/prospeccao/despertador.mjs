// Quando o serviço acorda o agente para responder aos leads. Funções puras sobre `controle.despertador` (uma por agente):
// `agora` vem de fora. Portado de antigo:lib/despertador.mjs; a chave dos pendentes é o jid da conversa.
// As funções `...NoBanco` do fim leem e gravam esse estado em `prospeccao_controle` (mudarControle trava a linha).
import { mudarControle } from "./controle.mjs";

export const MAX_TENTATIVAS = 2;
/** Silêncio que junta uma rajada e mesmo assim responde rápido (meta: resposta em até 2 min). */
export const SILENCIO_MS = 15_000;

/** `modelo` vem do bloco do agente (padrão DeepSeek); sem ele as respostas não ligam. */
export function novoDespertador() {
  return { pendentes: {}, rodando: null, trava: null, ligado: false, modelo: null };
}

/** A coluna nasce `{}` e pode faltar campo: completa sem perder o que existe. */
export function lerDespertador(guardado) {
  const base = novoDespertador();
  const g = guardado && typeof guardado === "object" && !Array.isArray(guardado) ? guardado : {};
  return { ...base, ...g, pendentes: g.pendentes ?? base.pendentes };
}

/** Interruptor das respostas: desligado não acorda ninguém; ao ligar, as acumuladas entram. `modelo` (se vier) é quem responde; sem ele fica o atual. */
export function ligar(d, ligado, modelo) {
  d.ligado = Boolean(ligado);
  if (modelo !== undefined) d.modelo = modelo;
}

/**
 * Ligar só com o modelo pronto (`pronto(modelo)`: o bloco do agente tem modelo): senão nada muda e volta
 * `agente-desligado`, em vez de um "ligado" que nunca acorda ninguém. Desligar só mexe no interruptor;
 * o modelo que vier junto é ignorado. → { ok: true } | { ok: false, erro: "agente-desligado" }
 */
export function ligarRespostas(d, { ligar: valor, modelo }, pronto) {
  if (!valor) {
    ligar(d, false);
    return { ok: true };
  }
  const quem = modelo ?? d.modelo;
  if (!quem || !pronto(quem)) return { ok: false, erro: "agente-desligado" };
  ligar(d, true, quem);
  return { ok: true };
}

/** Chegou mensagem de lead: (re)começa a contar o silêncio. */
export function chegou(d, jid, agora) {
  const p = (d.pendentes[jid] ??= { ultima: 0, tentativas: 0 });
  p.ultima = agora.getTime();
}

/**
 * Alguém já respondeu (o dono pelo celular, o agente, a rotina na mão). Com `ts` (ms da resposta),
 * só sai da fila se ela não escreveu depois disso.
 */
export function respondida(d, jid, ts = Infinity) {
  if (d.pendentes[jid] && d.pendentes[jid].ultima <= ts) delete d.pendentes[jid];
}

/** jids prontos para o agente: ligado, silêncio cumprido, sem agente rodando nem trava. Sem horário. */
export function prontas(d, agora, { silencioMs = SILENCIO_MS } = {}) {
  const t = agora.getTime();
  if (!d.ligado || d.rodando || (d.trava && d.trava.ate > t)) return [];
  return Object.entries(d.pendentes).filter(([, p]) => t - p.ultima >= silencioMs).map(([jid]) => jid);
}

export function comecou(d, jids, agora, rodada = null) {
  d.rodando = { jids, desde: agora.getTime(), rodada };
}

/**
 * Fim da execução. ok → sai dos pendentes quem não mandou nada depois do início (volta em
 * `respondidas`). Falha → soma tentativa; quem chegou a 2 sai e volta em `desistiu` (vira aviso).
 */
export function terminou(d, { ok }) {
  const { jids = [], desde = 0 } = d.rodando ?? {};
  d.rodando = null;
  const desistiu = [];
  const respondidas = [];
  for (const jid of jids) {
    const p = d.pendentes[jid];
    if (!p) continue;
    if (ok) {
      if (p.ultima <= desde) {
        delete d.pendentes[jid];
        respondidas.push(jid);
      }
      continue;
    }
    p.tentativas++;
    if (p.tentativas >= MAX_TENTATIVAS) {
      delete d.pendentes[jid];
      desistiu.push(jid);
    }
  }
  return { desistiu, respondidas };
}

/** O dono parou tudo no meio da rodada: ninguém sai dos pendentes e não conta tentativa. */
export function abandonou(d) {
  d.rodando = null;
}

/**
 * O dono vai responder na mão: segura o agente por `minutos` (renova a cada chamada).
 * Nunca encurta: uma trava de 30 min no meio de um pedido (600 min) não solta o agente antes da hora.
 * Com o agente no meio de uma rodada, recusa: responder junto daria duas respostas.
 */
export function travar(d, agora, minutos = 30) {
  if (d.rodando) return { ok: false, erro: "agente-rodando" };
  const ate = Math.max(d.trava?.ate ?? 0, agora.getTime() + minutos * 60_000);
  d.trava = { ate };
  return { ok: true, ate };
}

/** Solta a trava. Uso interno (fim do pedido); a soltura na mão passa por `soltarNaMao`. */
export function soltar(d) {
  d.trava = null;
}

/** Soltar na mão: só solta a pausa manual; o pedido não segura mais a trava. */
export function soltarNaMao(d) {
  soltar(d);
  return { ok: true };
}

// ---------- no banco ----------

/** Muda o despertador do agente numa transação (trava a linha do controle). `fn(d, tx)` (tx = a transação, para gravar junto) pode devolver um valor, que volta daqui. */
export async function mudarDespertador(banco, agente, fn) {
  let saida;
  await mudarControle(banco, agente, async (c, tx) => {
    const d = lerDespertador(c.despertador);
    saida = await fn(d, tx);
    return { ...c, despertador: d };
  });
  return saida;
}

/** O jid da conversa do lead (a primeira), ou null. */
export async function jidDoLead(banco, agente, lead) {
  const { rows: [c] } = await banco.consultar("select jid from prospeccao_conversas where agente = $1 and lead = $2 order by id limit 1", [agente, lead]);
  return c?.jid ?? null;
}

/** Chegou mensagem do lead (por conversa ou, sem ela, pelo lead). Devolve se entrou. */
export async function chegouNoBanco(banco, { agente, conversa = null, lead = null, agora = Date.now() }) {
  let jid = null;
  if (conversa !== null && conversa !== undefined) {
    const { rows: [c] } = await banco.consultar("select jid from prospeccao_conversas where id = $1 and agente = $2", [conversa, agente]);
    jid = c?.jid ?? null;
  }
  if (!jid && lead !== null && lead !== undefined) jid = await jidDoLead(banco, agente, lead);
  if (!jid) return false;
  await mudarDespertador(banco, agente, (d) => chegou(d, jid, new Date(agora)));
  return true;
}

/** Alguém respondeu o lead (com `ts` da resposta: só sai se ela não escreveu depois). */
export async function respondidaNoBanco(banco, { agente, lead, jid = null, ts = Infinity }) {
  const alvo = jid ?? await jidDoLead(banco, agente, lead);
  if (!alvo) return false;
  await mudarDespertador(banco, agente, (d) => respondida(d, alvo, ts));
  return true;
}
