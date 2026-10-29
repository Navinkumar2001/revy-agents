// A forma do número que o WhatsApp usa para cada pessoa. Conta antiga de celular brasileiro segue
// identificada sem o nono dígito (+55 51 900000099), e o envio para a forma com 9 é aceito e não
// chega a ninguém (medido em 24 out 2026). O WhatsApp não diz qual forma existe, então o plugin
// anota a que chegou numa mensagem e o envio usa essa. Mora no estado do perfil, fora do repo.

// Copia as conversas do WhatsApp para o histórico do banco (spec do banco, seção 2).
// O gateway grava cada turno em <estado>/agents/<pessoa>/agent/openclaw-agent.sqlite, tabela
// transcript_events; session_windows diz o canal de cada sessão. Painel (explicit:<uuid>) e rotinas
// (cron:) ficam de fora: o painel grava a própria conversa, e rotina não é conversa.
// O timer chama a cada rodada. O OpenClaw compacta e apaga transcrição, então o ponto até onde já
// copiou fica no banco (whatsapp_copiado) e só anda para a frente. Na mesma passada, pergunta refeita
// vira o sinal `reformulada`, como no painel (ops/empresa/sinais.mjs).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gravarAtomico } from "../comum/util.mjs";
import { formasDoNumero } from "../agente/config.mjs";
import { refeita } from "../empresa/sinais.mjs";
import { custoDaChamada } from "../operacao/consumo.mjs";
import { MODELOS } from "../agente/modelo.mjs";

// ---- Forma do número ----

const arquivoDe = (estado) => join(estado, "whatsapp-numeros.json");

function ler(estado) {
  try { const d = JSON.parse(readFileSync(arquivoDe(estado), "utf8")); return d && typeof d === "object" ? d : {}; } catch { return {}; }
}

// Anota a forma de `remetente` se ela é uma das formas do número de alguém do cadastro. Devolve se mudou.
export function anotarNumero(estado, pessoas, remetente) {
  const r = String(remetente ?? "");
  if (!/^\+\d{10,15}$/.test(r)) return false;
  const numero = Object.values(pessoas ?? {}).map((p) => p?.numero).find((n) => typeof n === "string" && formasDoNumero(n).includes(r));
  if (!numero) return false;
  const atual = ler(estado);
  if ((atual[numero] ?? numero) === r) return false;
  const novo = { ...atual };
  if (r === numero) delete novo[numero]; else novo[numero] = r;
  gravarAtomico(arquivoDe(estado), JSON.stringify(novo, null, 2) + "\n");
  return true;
}

export function numeroParaEnvio(estado, numero) {
  return ler(estado)[numero] ?? numero;
}

// ---- Cópia do histórico ----

const SLUG = /^[a-z][a-z0-9-]*$/;
const NOME_DE_MODELO = /^[a-z0-9._-]{1,60}$/i;
const MAX_TEXTO = 200_000;
const inteiro = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

// Números da barra de contexto (spec do agente da empresa, seção 1) a partir do `usage` da última
// chamada ao modelo: o contexto é a entrada inteira (nova + lida do cache + gravada no cache); a janela
// é a do catálogo (ops/agente/modelo.mjs), pelo ref ou só pelo nome do modelo (o fallback deepseek/...).
export function usoDaChamada(provedor, modelo, u) {
  if (!u || typeof u !== "object") return null;
  const lido = inteiro(u.cacheRead), contexto = inteiro(u.input) + lido + inteiro(u.cacheWrite);
  if (!contexto) return null;
  const m = MODELOS.find((x) => x.ref === `${provedor}/${modelo}`) ?? MODELOS.find((x) => x.ref.split("/")[1] === modelo);
  return { contexto, janela: m?.contexto ?? null, cache: lido / contexto };
}

// O id da sessão do OpenClaw vira um uuid estável por pessoa: a mesma sessão cai sempre na mesma conversa.
// O OpenClaw reaproveita o session_id depois de um reset (inatividade, 4h, /new); `trecho` é o created_at
// do último reset e separa o que veio depois. Trecho 0 (sem reset) mantém o id das conversas já copiadas.
export function idDaConversa(pessoa, sessao, trecho = 0) {
  const h = createHash("sha1").update(`whatsapp:${pessoa}:${sessao}${trecho > 0 ? `:${trecho}` : ""}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// Só o texto que a pessoa e o agente trocaram: chamada e resultado de tool não entram.
export function textoDe(mensagem) {
  const c = mensagem?.content;
  const texto = typeof c === "string" ? c : Array.isArray(c) ? c.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n") : "";
  return texto.trim().slice(0, MAX_TEXTO);
}

const ehReset = (j) => j?.type === "reset";

// created_at do último reset da sessão até `desde` (inclusive), ou 0. O OpenClaw grava o evento em
// event_json ou, comprimido, em event_zstd. Primeiro o json_extract (barato, usa só o que está em json);
// depois só as linhas zstd mais novas que esse achado, da mais nova para a mais velha, parando no primeiro
// reset: o json_extract não enxerga dentro do zstd, e descomprimir tudo toda vez seria caro.
function resetAnterior(db, sessao, desde, descomprimir) {
  const j = db.prepare(
    `select max(created_at) as t from transcript_events where session_id = ? and created_at <= ? and event_json is not null and json_extract(event_json, '$.type') = 'reset'`,
  ).get(sessao, desde);
  const achado = Number.isFinite(j?.t) ? j.t : 0;
  const zstd = db.prepare(
    `select created_at, event_zstd from transcript_events where session_id = ? and created_at <= ? and created_at > ? and event_json is null and event_zstd is not null order by created_at desc, seq desc`,
  ).all(sessao, desde, achado);
  for (const l of zstd) {
    try { if (ehReset(JSON.parse(descomprimir(l.event_zstd).toString("utf8")))) return l.created_at; } catch { /* linha ilegível: segue */ }
  }
  return achado;
}

// Turnos novos de um perfil, por sessão do WhatsApp (e `trecho`, o início depois do último reset), a partir de `desde` (exclusivo).
export function lerTurnos(arquivo, desde, { abrir, descomprimir }) {
  const db = abrir(arquivo);
  try {
    const linhas = db.prepare(
      `select e.session_id, e.event_json, e.event_zstd, e.created_at from transcript_events e
       where e.created_at > ? and e.session_id in (select session_id from session_windows where channel = 'whatsapp' or session_key like 'agent:%:whatsapp:%')
       order by e.created_at, e.seq`,
    ).all(desde);
    // Início do trecho atual de cada sessão: o último reset já copiado, depois cada reset desta passada.
    const trechos = new Map();
    for (const sessao of new Set(linhas.map((l) => String(l.session_id)))) trechos.set(sessao, resetAnterior(db, sessao, desde, descomprimir));
    const turnos = [];
    // Custo das chamadas desde a última resposta copiada, por sessão: a chamada com tool não vira
    // mensagem, mas o custo dela entra na resposta que vem depois. Só dentro desta passada.
    const gasto = new Map();
    let ate = desde;
    for (const l of linhas) {
      if (!Number.isFinite(l.created_at)) continue;
      ate = Math.max(ate, l.created_at);
      let ev;
      try { ev = JSON.parse(l.event_json ?? descomprimir(l.event_zstd).toString("utf8")); } catch { continue; }
      const sessao = String(l.session_id);
      if (ehReset(ev)) { trechos.set(sessao, l.created_at); gasto.delete(sessao); continue; }
      const m = ev?.message;
      if (!m || !["user", "assistant"].includes(m.role)) continue;
      const texto = textoDe(m), trecho = trechos.get(sessao) ?? 0;
      if (m.role === "user") {
        if (texto) turnos.push({ sessao, trecho, papel: "user", texto, quando: l.created_at });
        continue;
      }
      const modelo = NOME_DE_MODELO.test(m.provider ?? "") && NOME_DE_MODELO.test(m.model ?? "") ? `${m.provider}/${m.model}` : null;
      const custo = m.usage && typeof m.usage === "object" ? custoDaChamada(modelo, m.usage) : null;
      if (custo !== null) gasto.set(sessao, (gasto.get(sessao) ?? 0) + custo);
      if (!texto) continue;
      const turno = { sessao, trecho, papel: "assistant", texto, quando: l.created_at };
      if (gasto.has(sessao)) turno.custo = gasto.get(sessao);
      if (modelo) turno.modelo = modelo;
      const uso = modelo ? usoDaChamada(m.provider, m.model, m.usage) : null;
      if (uso) turno.uso = uso;
      gasto.delete(sessao);
      turnos.push(turno);
    }
    return { turnos, ate };
  } finally {
    db.close();
  }
}

// Grava os turnos de uma pessoa e o novo ponto na mesma transação: se falhar, a próxima rodada refaz.
export async function gravarTurnos(banco, pessoa, { turnos, ate }) {
  return banco.transacao(async (q) => {
    const { rows } = await q("select ate from whatsapp_copiado where pessoa = $1 for update", [pessoa]);
    // Outra rodada já passou daqui: nada a fazer.
    if (rows[0] && Number(rows[0].ate) >= ate) return 0;
    const porTrecho = new Map();
    for (const t of turnos) {
      const chave = JSON.stringify([t.sessao, t.trecho ?? 0]);
      (porTrecho.get(chave) ?? porTrecho.set(chave, []).get(chave)).push(t);
    }
    for (const lista of porTrecho.values()) {
      const id = idDaConversa(pessoa, lista[0].sessao, lista[0].trecho ?? 0);
      const titulo = (lista.find((t) => t.papel === "user")?.texto ?? "WhatsApp").replace(/\s+/g, " ").slice(0, 80);
      await q(
        `insert into conversas (id, pessoa, canal, titulo, criada, atualizada) values ($1, $2, 'whatsapp', $3, to_timestamp($4 / 1000.0), to_timestamp($5 / 1000.0))
         on conflict (id) do update set atualizada = excluded.atualizada, oculta = false`,
        [id, pessoa, titulo, lista[0].quando, lista.at(-1).quando],
      );
      const { rows: [{ proxima }] } = await q("select coalesce(max(ordem) + 1, 0) as proxima from mensagens where conversa = $1", [id]);
      await q(
        // `dados` leva a hora e, na resposta, custo, modelo e uso: o painel desenha a barra de contexto com eles.
        "insert into mensagens (conversa, ordem, papel, texto, dados) select $1, $2 + x.i, x.papel, x.texto, x.dados from jsonb_to_recordset($3::jsonb) as x(i int, papel text, texto text, dados jsonb)",
        [id, proxima, JSON.stringify(lista.map(({ papel, texto, quando, custo, modelo, uso }, i) => ({ i, papel, texto, dados: { quando, ...(custo !== undefined && { custo }), ...(modelo && { modelo }), ...(uso && { uso }) } })))],
      );
    }
    await q("insert into whatsapp_copiado (pessoa, ate) values ($1, $2) on conflict (pessoa) do update set ate = excluded.ate", [pessoa, ate]);
    return turnos.length;
  });
}

// Cada mensagem da pessoa contra a anterior dela: no lote, ou, para a primeira, `anterior` (a última já copiada).
export function reformuladas(turnos, anterior = null) {
  const achadas = [];
  let antes = anterior;
  for (const t of turnos) {
    if (t.papel !== "user") continue;
    const r = refeita(antes, t.texto, t.quando);
    if (r) achadas.push({ sessao: t.sessao, trecho: t.trecho ?? 0, detalhe: { ...r, canal: "whatsapp" } });
    antes = { texto: t.texto, quando: t.quando };
  }
  return achadas;
}

async function ultimaPergunta(banco, pessoa) {
  const { rows } = await banco.consultar(
    `select m.texto, (m.dados->>'quando')::bigint as quando from mensagens m join conversas c on c.id = m.conversa
     where c.pessoa = $1 and c.canal = 'whatsapp' and m.papel = 'user' and m.dados ? 'quando'
     order by (m.dados->>'quando')::bigint desc limit 1`,
    [pessoa],
  );
  return rows[0] ? { texto: rows[0].texto, quando: Number(rows[0].quando) } : null;
}

// Uma passada por todas as pessoas. Perfil sem banco do OpenClaw ainda não conversou: pula.
// Devolve quantos turnos copiou por pessoa; falha de leitura de um perfil não para os outros.
// `sinais` (ops/empresa/sinais.mjs) é opcional: sem ele a cópia não procura pergunta refeita.
export async function copiarWhatsapp({ banco, estado, pessoas, sinais = null }) {
  const sqlite = await import("node:sqlite");
  const zlib = await import("node:zlib");
  const opcoes = { abrir: (a) => new sqlite.DatabaseSync(a, { readOnly: true }), descomprimir: zlib.zstdDecompressSync };
  const copiados = {}, falhas = [];
  for (const pessoa of pessoas.filter((p) => SLUG.test(p))) {
    const arquivo = join(estado, "agents", pessoa, "agent", "openclaw-agent.sqlite");
    if (!existsSync(arquivo)) continue;
    const { rows } = await banco.consultar("select ate from whatsapp_copiado where pessoa = $1", [pessoa]);
    let lido;
    try { lido = lerTurnos(arquivo, Number(rows[0]?.ate ?? 0), opcoes); } catch { falhas.push(pessoa); continue; }
    if (lido.ate <= Number(rows[0]?.ate ?? 0)) continue;
    const refeitas = sinais ? reformuladas(lido.turnos, await ultimaPergunta(banco, pessoa)) : [];
    copiados[pessoa] = await gravarTurnos(banco, pessoa, lido);
    // Só quem gravou sinaliza: outra rodada que já copiou estes turnos já sinalizou também.
    if (!copiados[pessoa]) continue;
    for (const r of refeitas) {
      await sinais.registrar({ pessoa, tipo: "reformulada", conversa: idDaConversa(pessoa, r.sessao, r.trecho), detalhe: r.detalhe }).catch(() => {});
    }
  }
  return { copiados, falhas };
}
