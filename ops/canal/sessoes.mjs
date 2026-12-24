// Cuida das conversas do Telegram (e do WhatsApp, com o canal ligado) sem esperar a próxima mensagem (passo do timer rápido):
// limpa a parada há mais de 2 h (e avisa a pessoa), compacta a que passou de 400 mil tokens e recomeça a do agente que perdeu
// um projeto (o que ele já leu está nela).
// Lê o SQLite do OpenClaw só leitura; quem limpa e compacta é o gateway.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { arquivoSessoesGuarda } from "../comum/caminhos.mjs";
import { gravarAtomico, lerJson } from "../comum/util.mjs";
import { vencerDaConversa } from "../aprovacao/aprovacao.mjs";
import { agenteDaEntrada, entradasDasPessoas, pessoaDaEntrada } from "../agente/agentes.mjs";
import { JANELA_DE_COMPACTACAO } from "../agente/modelo.mjs";
import { anotarPerdas } from "../empresa/projeto-perdido.mjs";
import { deslocamento } from "../comum/fuso.mjs";
import { noIdiomaDe, tx } from "../comum/texto.mjs";

export const PARADA_MS = 2 * 3_600_000;
// O mesmo ponto de todo agente (modelo.mjs): acima de 400 mil tokens a conversa do canal é compactada.
export const LIMITE_TOKENS = JANELA_DE_COMPACTACAO;
export const AVISO = "Nossa conversa ficou parada por 2 horas, então comecei uma nova. Para começar do zero a qualquer hora, mande /new.";
export const AVISO_APROVACAO = 'O pedido que esperava o seu "sim" venceu; se ainda quiser, é só pedir de novo.';
const CHAVE_TELEGRAM = /^agent:([a-z0-9_-]+):telegram:direct:(\d+)$/;
const CHAVE_ZAP = /^agent:([a-z0-9_-]+):whatsapp:direct:(\+\d{10,15})$/;

// Pura: o que fazer com cada conversa. Limpar ganha de compactar. A guarda impede repetir a ação
// enquanto o lastInteractionAt for o mesmo (o totalTokens só muda na próxima chamada do modelo).
// `perdas`: { <agente>: quando perdeu um projeto }. A sessão que começou depois disso (o reset também a começa) segue.
export function decidir({ sessoes, guarda, agora, perdas = {} }) {
  const saida = [];
  for (const s of sessoes) {
    const tg = CHAVE_TELEGRAM.exec(s.chave);
    const m = tg ?? CHAVE_ZAP.exec(s.chave);
    if (!m || !Number.isFinite(s.lastInteractionAt)) continue;
    const feito = guarda[s.chave] ?? {};
    const destino = tg ? { canal: "telegram", chat: m[2] } : { canal: "whatsapp", numero: m[2] };
    const base = { chave: s.chave, pessoa: m[1], ...destino, sessionId: s.sessionId, lastInteractionAt: s.lastInteractionAt };
    const perdeu = perdas[agenteDaEntrada(m[1])];
    if (perdeu && !(s.comecou > perdeu)) {
      saida.push({ ...base, acao: "recomecar", avisar: false });
      continue;
    }
    if (agora - s.lastInteractionAt > PARADA_MS) {
      if (s.temMensagemDepoisDoReset && feito.limpaEm !== s.lastInteractionAt) {
        const hora = new Date(agora + deslocamento(agora)).getUTCHours();
        saida.push({ ...base, acao: "limpar", avisar: hora >= 8 && hora < 22 });
      }
      continue;
    }
    if (s.totalTokens > LIMITE_TOKENS && feito.compactadaEm !== s.lastInteractionAt) saida.push({ ...base, acao: "compactar", avisar: false });
  }
  return saida;
}

// As conversas de uma pessoa nos `canais` (padrão: só o Telegram). `temMensagemDepoisDoReset`: há mensagem user depois do último
// evento reset da sessão atual (sessão vazia depois de reset ou /new não tem o que limpar).
// A transcrição só cresce (o OpenClaw reaproveita o id da sessão a cada reset), então ela só é lida
// para a conversa candidata a limpar: parada há mais de 2 h e ainda não limpa nesse lastInteractionAt.
export function lerSessoes(arquivoSqlite, { abrir, descomprimir, guarda = {}, agora = Date.now(), canais = ["telegram"] }) {
  const db = abrir(arquivoSqlite);
  try {
    const filtro = canais.filter((c) => c === "telegram" || c === "whatsapp").map((c) => `session_key like 'agent:%:${c}:direct:%'`).join(" or ") || "0";
    const nos = db.prepare(`select session_key, current_session_id, entry_json, last_interaction_at from session_nodes where ${filtro}`).all();
    const eventos = db.prepare("select event_json, event_zstd from transcript_events where session_id = ? order by seq");
    const saida = [];
    for (const n of nos) {
      let entry = {};
      try { entry = JSON.parse(n.entry_json) ?? {}; } catch {}
      const sessionId = String(entry.sessionId ?? n.current_session_id ?? "");
      const ultima = Number(entry.lastInteractionAt ?? n.last_interaction_at);
      const candidata = agora - ultima > PARADA_MS && guarda[n.session_key]?.limpaEm !== ultima;
      let depois = false;
      for (const l of candidata ? eventos.all(sessionId) : []) {
        let e;
        try { e = JSON.parse(l.event_json ?? descomprimir(l.event_zstd).toString("utf8")); } catch { continue; }
        if (e?.type === "reset") depois = false;
        else if (e?.type === "message" && e.message?.role === "user") depois = true;
      }
      saida.push({ chave: n.session_key, sessionId, lastInteractionAt: ultima, totalTokens: Number(entry.totalTokens ?? 0), temMensagemDepoisDoReset: depois, ...(Number.isFinite(entry.sessionStartedAt) && { comecou: entry.sessionStartedAt }) });
    }
    return saida;
  } finally {
    db.close();
  }
}

// Lê, decide e executa. Falha numa conversa vai para `falhas` e não para as outras.
// `enviar` recebe `{ para: "dono", texto }` (forma de enviarTelegram, ops/canal/telegram.mjs) no Telegram e
// `{ canal: "whatsapp", numero, texto }` no WhatsApp: o aviso vai à conversa que foi limpa. Com `telegramPorPessoa`
// (telegramMultipessoa, peça 4) o do Telegram leva `{ canal: "telegram", pessoa, chat, texto }`. A conversa com o bot de um agente
// leva sempre `{ canal: "telegram", pessoa, entrada, chat, texto }`.
// Limpeza: reset primeiro (se falhar, nada mais), depois vence os pedidos, avisa e grava a guarda.
// `so`: só as decisões dessa ação (o painel recomeça as conversas na hora em que o dono tira um projeto).
export async function cuidarDasSessoes({ raiz, agora = Date.now(), pessoas, estado, abrir, descomprimir, chamar, enviar, registro, lerSessoes: ler = lerSessoes, canais = ["telegram"], telegramPorPessoa = false, so = null }) {
  const arquivo = arquivoSessoesGuarda(raiz);
  const guarda = lerJson(arquivo, {}) ?? {};
  const limpas = [], compactadas = [], falhas = [];
  const sessoes = [];
  for (const pessoa of entradasDasPessoas(pessoas, estado)) {
    const sqlite = join(estado, "agents", pessoa, "agent", "openclaw-agent.sqlite");
    if (!existsSync(sqlite)) continue;
    try { sessoes.push(...ler(sqlite, { abrir, descomprimir, guarda, agora, canais })); } catch (err) { falhas.push({ pessoa, causa: err.message }); }
  }
  let perdas = {};
  try { perdas = anotarPerdas(raiz, agora); } catch (err) { falhas.push({ causa: `projetos dos agentes: ${err.message}` }); }
  // d.pessoa é a entrada do gateway (agentId das chamadas); aprovação e aviso são da pessoa.
  for (const d of decidir({ sessoes: sessoes.filter((s) => pessoas.includes(pessoaDaEntrada(s.chave.split(":")[1]))), guarda, agora, perdas }).filter((x) => canais.includes(x.canal) && (!so || x.acao === so))) {
    try {
      if (d.acao === "compactar") {
        await chamar("sessions.compact", { key: d.chave, agentId: d.pessoa });
        compactadas.push(d.chave);
        guarda[d.chave] = { ...guarda[d.chave], compactadaEm: d.lastInteractionAt };
      } else {
        // O gateway só aceita reason "new" ou "reset" (SessionsResetParamsSchema, OpenClaw 2026.9.9).
        await chamar("sessions.reset", { key: d.chave, agentId: d.pessoa, reason: "reset", expectedSessionId: d.sessionId });
        limpas.push(d.chave);
        // Reset feito: daqui em diante qualquer falha ainda grava a guarda, para não limpar duas vezes.
        guarda[d.chave] = { ...guarda[d.chave], limpaEm: d.lastInteractionAt };
        const vencidos = registro ? await vencerDaConversa(registro, d.pessoa, d.chave, agora).catch(() => 0) : 0;
        if (d.avisar) {
          // Conversa com o bot de um agente (entrada pessoa--agente): o aviso leva a entrada e sai pelo mesmo bot, com ou sem
          // telegramPorPessoa. Nunca vai ao privado do dono pelo bot da Revy.
          const telegram = d.pessoa.includes("--") ? { canal: "telegram", pessoa: pessoaDaEntrada(d.pessoa), entrada: d.pessoa, chat: d.chat }
            : telegramPorPessoa ? { canal: "telegram", pessoa: pessoaDaEntrada(d.pessoa), chat: d.chat } : { para: "dono" };
          // No WhatsApp, a conversa com o número de um agente leva a entrada: o aviso sai pela conta dele.
          const zap = { canal: "whatsapp", numero: d.numero, ...(d.pessoa.includes("--") ? { pessoa: pessoaDaEntrada(d.pessoa), entrada: d.pessoa } : {}) };
          await enviar({ ...(d.canal === "whatsapp" ? zap : telegram), texto: noIdiomaDe(d.pessoa, () => (vencidos ? `${tx(AVISO)}\n${tx(AVISO_APROVACAO)}` : tx(AVISO))) }).catch((err) => { falhas.push({ chave: d.chave, causa: `aviso: ${err.message}` }); });
        }
      }
    } catch (err) {
      falhas.push({ chave: d.chave, causa: err.message });
    }
  }
  if (limpas.length || compactadas.length) gravarAtomico(arquivo, JSON.stringify(guarda, null, 2) + "\n");
  return { limpas, compactadas, falhas };
}
