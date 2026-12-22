// O que o gateway fez com um turno do chat do painel que o reinício do painel cortou (site/servidor/retomar-chat.mjs).
// O gateway grava cada sessão em <estado>/agents/<entrada>/agent/openclaw-agent.sqlite (OpenClaw 2026.9.6): a conversa do
// painel é a sessão `agent:<entrada>:explicit:<conversa>`, e a linha dela em session_windows diz se a última rodada ainda
// corre (`running`), acabou bem (`done`) ou não (`failed`, `killed`, `timeout`), e quando começou (started_at, ms).
// A resposta é a última fala do modelo em transcript_events depois do começo do turno; fala que chamou tool, abortada ou
// com erro não é resposta. Só leitura: o gateway segue dono do arquivo.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { textoDe } from "../canal/historico.mjs";
import { custoDaChamada } from "../operacao/consumo.mjs";

const ENTRADA = /^[a-z0-9][a-z0-9-]{0,80}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOME_DE_MODELO = /^[a-z0-9._-]{1,60}$/i;
// O relógio é o mesmo (painel e gateway na mesma máquina); a folga cobre só o arredondamento.
const FOLGA_MS = 2000;
const NAO_E_RESPOSTA = new Set(["toolUse", "aborted", "error"]);

// `desde`: quando o painel mandou o turno (ms). Devolve { estado } com:
//   'rodando'      o gateway ainda trabalha nele;
//   'pronto'       acabou bem: { texto, modelo };
//   'perdido'      começou e não terminou bem (cortado, erro, sem fala final);
//   'nao-comecou'  a sessão não tem rodada depois de `desde` (o CLI morreu antes de entregar);
//   'sem-registro' o perfil não tem o banco do gateway (fora do OpenClaw, ou nunca conversou).
export function lerTurnoNoGateway({ estado, entrada, conversa, desde, abrir, descomprimir }) {
  if (!ENTRADA.test(String(entrada ?? "")) || !UUID.test(String(conversa ?? "")) || !Number.isFinite(desde)) return { estado: "sem-registro" };
  const arquivo = join(estado, "agents", entrada, "agent", "openclaw-agent.sqlite");
  if (!existsSync(arquivo)) return { estado: "sem-registro" };
  const db = abrir(arquivo);
  try {
    const janela = db.prepare(
      "select session_id, status, started_at from session_windows where session_key = ? order by coalesce(started_at, created_at) desc, updated_at desc limit 1",
    ).get(`agent:${entrada}:explicit:${String(conversa).toLowerCase()}`);
    if (!janela || !(Number(janela.started_at) >= desde - FOLGA_MS)) return { estado: "nao-comecou" };
    if (janela.status === "running") return { estado: "rodando" };
    if (janela.status !== "done") return { estado: "perdido", status: janela.status ?? null };
    const linhas = db.prepare(
      "select event_json, event_zstd from transcript_events where session_id = ? and created_at >= ? order by seq desc limit 200",
    ).all(janela.session_id, desde - FOLGA_MS);
    for (const l of linhas) {
      let ev;
      try { ev = JSON.parse(l.event_json ?? descomprimir(l.event_zstd).toString("utf8")); } catch { continue; }
      const m = ev?.message;
      if (m?.role !== "assistant") continue;
      // A última fala do modelo decide: se ela não fecha o turno, a resposta final não existe.
      const texto = textoDe(m);
      if (NAO_E_RESPOSTA.has(m.stopReason) || !texto) return { estado: "perdido", status: m.stopReason ?? null };
      const modelo = NOME_DE_MODELO.test(m.provider ?? "") && NOME_DE_MODELO.test(m.model ?? "") ? `${m.provider}/${m.model}` : null;
      return { estado: "pronto", texto, modelo };
    }
    return { estado: "perdido", status: "sem-fala" };
  } finally {
    db.close();
  }
}

// As mensagens do meio que o gateway já pôs na conversa do turno (agente.mjs, o chat.send com queueMode steer). O OpenClaw
// 2026.9.6 grava cada mensagem do dono em transcript_events com `idempotencyKey` "<id do chat.send>:user"; a conduzida para
// dentro do turno em curso leva `__openclaw.steerTargetRunId`. Devolve um Map id -> { conduzida, antes }, só com os `ids` pedidos
// e só depois de `desde`. `antes`: a fala inteira que o modelo tinha acabado de fechar, sem tool, quando a mensagem entrou (a de
// antes de uma tool já é texto entre passos). O texto ao vivo não serve: ele é gravado a intervalos e perde o fim da fala. Só leitura, como lerTurnoNoGateway.
export function lerMeioNoGateway({ estado, entrada, conversa, desde, ids, abrir, descomprimir }) {
  const achadas = new Map();
  const procurados = new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === "string" && id));
  if (!procurados.size || !ENTRADA.test(String(entrada ?? "")) || !UUID.test(String(conversa ?? "")) || !Number.isFinite(desde)) return achadas;
  const arquivo = join(estado, "agents", entrada, "agent", "openclaw-agent.sqlite");
  if (!existsSync(arquivo)) return achadas;
  const db = abrir(arquivo);
  try {
    const janela = db.prepare("select session_id from session_windows where session_key = ? order by coalesce(started_at, created_at) desc, updated_at desc limit 1")
      .get(`agent:${entrada}:explicit:${String(conversa).toLowerCase()}`);
    if (!janela) return achadas;
    const linhas = db.prepare("select event_json, event_zstd from transcript_events where session_id = ? and created_at >= ? order by seq").all(janela.session_id, desde - FOLGA_MS);
    let antes = "";
    for (const l of linhas) {
      let ev;
      try { ev = JSON.parse(l.event_json ?? descomprimir(l.event_zstd).toString("utf8")); } catch { continue; }
      const m = ev?.message;
      if (!m) continue;
      const fala = antes;
      antes = m.role === "assistant" && !NAO_E_RESPOSTA.has(m.stopReason) ? textoDe(m) || "" : "";
      if (m.role !== "user" || typeof m.idempotencyKey !== "string") continue;
      const id = m.idempotencyKey.replace(/:user$/, "");
      if (procurados.has(id) && !achadas.has(id)) achadas.set(id, { conduzida: typeof m.__openclaw?.steerTargetRunId === "string", ...(fala && { antes: fala }) });
    }
    return achadas;
  } finally {
    db.close();
  }
}
export async function meioNoGateway(opcoes) {
  try {
    const sqlite = await import("node:sqlite");
    const zlib = await import("node:zlib");
    return lerMeioNoGateway({ ...opcoes, abrir: (a) => new sqlite.DatabaseSync(a, { readOnly: true }), descomprimir: zlib.zstdDecompressSync });
  } catch {
    return new Map();
  }
}

// O mesmo, com o node:sqlite e o zstd do Node. Falha de leitura (arquivo trancado, versão nova do esquema) vira 'sem-registro':
// quem chama roda o turno de novo em vez de esperar por um gateway que não consegue ler.
export async function turnoNoGateway({ estado, entrada, conversa, desde }) {
  try {
    const sqlite = await import("node:sqlite");
    const zlib = await import("node:zlib");
    return lerTurnoNoGateway({ estado, entrada, conversa, desde, abrir: (a) => new sqlite.DatabaseSync(a, { readOnly: true }), descomprimir: zlib.zstdDecompressSync });
  } catch {
    return { estado: "sem-registro" };
  }
}

// O gasto (US$) de uma conversa do painel desde `desde`: cada chamada ao modelo da transcrição, pela conta do Consumo
// (custoDaChamada: o custo real, ou a tabela quando o provedor cobra por assinatura e grava total 0). Soma todas as sessões da
// chave, porque a compactação troca de sessão no meio do turno. null sem nenhuma chamada com preço.
export function lerGastoNoGateway({ estado, entrada, conversa, desde, abrir, descomprimir }) {
  if (!ENTRADA.test(String(entrada ?? "")) || !UUID.test(String(conversa ?? "")) || !Number.isFinite(desde)) return null;
  const arquivo = join(estado, "agents", entrada, "agent", "openclaw-agent.sqlite");
  if (!existsSync(arquivo)) return null;
  const db = abrir(arquivo);
  try {
    const linhas = db.prepare("select event_json, event_zstd from transcript_events where created_at >= ? and session_id in (select session_id from session_windows where session_key = ?)")
      .all(desde, `agent:${entrada}:explicit:${String(conversa).toLowerCase()}`);
    let total = null;
    for (const l of linhas) {
      let ev;
      try { ev = JSON.parse(l.event_json ?? descomprimir(l.event_zstd).toString("utf8")); } catch { continue; }
      const m = ev?.message;
      if (m?.role !== "assistant" || !m.usage || typeof m.usage !== "object") continue;
      const custo = custoDaChamada(`${m.provider}/${m.model}`, m.usage);
      if (custo !== null) total = (total ?? 0) + custo;
    }
    return total;
  } finally {
    db.close();
  }
}
export async function gastoNoGateway(opcoes) {
  try {
    const sqlite = await import("node:sqlite");
    const zlib = await import("node:zlib");
    return lerGastoNoGateway({ ...opcoes, abrir: (a) => new sqlite.DatabaseSync(a, { readOnly: true }), descomprimir: zlib.zstdDecompressSync });
  } catch {
    return null;
  }
}
