// O lado do serviço da rodada de respostas: acha os leads prontos (despertador), grava a rodada `respostas` na fila com o lote
// (pedirRespostas, que também dá o NOTIFY ao painel) e acompanha o fim dela pelo banco. Quem RODA o claude é o painel
// (executor.mjs). Portado de antigo:servidor.mjs `vigiarUmaVez`, com o silêncio de 15 s.
//
// O estado vive em `controle.despertador`; o jid é a chave dos pendentes. Nada de texto de lead sai daqui: o lote leva ids e ts.
import { avisar, avisarNoTelegram, textoDoAviso } from "./avisos.mjs";
import { nomeSeguro } from "./chegada.mjs";
import { ehClaudeCodeOpencode } from "../agente/modelo.mjs";
import { abandonou, comecou, lerDespertador, ligar, mudarDespertador, prontas, respondida, SILENCIO_MS, terminou } from "./despertador.mjs";
import { lerControle } from "./controle.mjs";
import { lerLead } from "./leads.mjs";
import { lerListas } from "./nichos.mjs";
import { VALIDADE_DO_TOKEN_MS, lerRodada, pedirRespostas } from "./rodadas.mjs";

const NA_FILA_MAX_MS = 10 * 60_000;

/** O lead que o agente não deve responder agora: assumido, perdido (inclui "pediu para parar"), esperando o dono ou fora da fila. */
const foraDoLote = (lead, agente) => !lead || lead.agente !== agente || lead.assumida === true || lead.etapa === "perdido" || lead.etapa === "fila" || Boolean(lead.aguardandoDono);

export function criarRespostas({
  banco, raiz, agora = Date.now, silencioMs = SILENCIO_MS, base = "", dizer = () => {},
  configDe, donoDe = () => null,
  telegram = (aviso) => avisarNoTelegram({ raiz, ...aviso }),
}) {
  const emCurso = new Set(), timers = new Map();
  let parado = false;
  const link = (agente, lead) => `${base}/prospeccao?agente=${encodeURIComponent(agente)}&lead=${lead}`;

  async function desistiu(agente, jid, lote) {
    const alvo = lote.find((l) => l.jid === jid);
    if (!alvo) return;
    const lead = await lerLead(banco, alvo.lead);
    if (!lead) return;
    const { novo } = await avisar(banco, { agente, lead: lead.id, tipo: "desistiu", agora: new Date(agora()) });
    const dono = novo ? donoDe(agente) : null;
    if (dono) await telegram({ agente, dono, texto: textoDoAviso("desistiu", { nomeExibicao: nomeSeguro(lead, await lerListas(banco, agente)) }), link: link(agente, lead.id) });
  }

  /**
   * Olha a rodada que o despertador diz estar rodando. `pronta` -> terminou ok; `falhou` -> terminou com falha (duas tentativas:
   * aviso `desistiu`); `interrompida` (ou sumida) -> abandonou, sem contar tentativa. `na-fila`/`rodando`: ainda não terminou.
   * Devolve `esperando` quando a rodada segue aberta. A rodada é lida ANTES do lock do controle: dentro dele só o re-check.
   */
  async function acompanhar(agente) {
    const antes = lerDespertador((await lerControle(banco, agente)).despertador).rodando;
    if (!antes) return "livre";
    const rodada = antes.rodada ? await lerRodada(banco, antes.rodada) : null;
    if (rodada && ["na-fila", "rodando"].includes(rodada.estado)) return "esperando";
    const lote = rodada?.lote ?? [];
    let fim = null;
    await mudarDespertador(banco, agente, (d) => {
      if (!d.rodando || d.rodando.rodada !== antes.rodada) return;
      if (rodada?.estado === "pronta") fim = terminou(d, { ok: true });
      else if (rodada?.estado === "falhou") fim = terminou(d, { ok: false });
      else abandonou(d);
    });
    for (const jid of fim?.desistiu ?? []) await desistiu(agente, jid, lote);
    return "livre";
  }

  /** Aviso do agente (sem lead), uma vez enquanto aberto: o dono vê no sino e, só na primeira vez, no Telegram. */
  async function avisarAgente(agente, tipo) {
    const { novo } = await avisar(banco, { agente, tipo, agora: new Date(agora()) });
    const dono = novo ? donoDe(agente) : null;
    if (dono) await telegram({ agente, dono, texto: textoDoAviso(tipo), link: `${base}/prospeccao?agente=${encodeURIComponent(agente)}` });
  }

  /** Rodada que travou: `rodando` além da validade do token (o fechamento falhou) vira `interrompida`; `na-fila` há mais de 10 min (painel fora) avisa o dono. */
  async function desatolar(agente) {
    await banco.consultar(
      "update prospeccao_rodadas set estado = 'interrompida', fim = now(), token_hash = null where agente = $1 and tipo = 'respostas' and estado = 'rodando' and inicio <= now() - ($2::bigint * interval '1 millisecond')",
      [agente, VALIDADE_DO_TOKEN_MS]);
    const { rows: [velha] } = await banco.consultar(
      "select 1 from prospeccao_rodadas where agente = $1 and tipo = 'respostas' and estado = 'na-fila' and criada <= now() - ($2::bigint * interval '1 millisecond') limit 1", [agente, NA_FILA_MAX_MS]);
    if (velha) await avisarAgente(agente, "respostas-paradas");
  }

  /** Monta o lote FORA do lock do controle (as consultas usam outras conexões do pool). `{ lote, descartar }`; cada item leva o `ultima` visto. */
  async function montarLote(agente, d, agoraData) {
    const lote = [], descartar = [];
    for (const jid of prontas(d, agoraData, { silencioMs })) {
      const ultima = d.pendentes[jid].ultima;
      const { rows: [c] } = await banco.consultar("select id, lead from prospeccao_conversas where agente = $1 and jid = $2", [agente, jid]);
      const lead = c?.lead ? await lerLead(banco, Number(c.lead)) : null;
      if (foraDoLote(lead, agente)) { descartar.push({ jid, ultima }); continue; }
      const { rows: [m] } = await banco.consultar("select max(ts)::float8 as ts from prospeccao_mensagens where conversa = $1 and not de_mim", [c.id]);
      if (m?.ts == null) { descartar.push({ jid, ultima }); continue; }
      lote.push({ lead: lead.id, jid, ateMensagem: m.ts, ultima });
    }
    return { lote, descartar };
  }

  /**
   * Um passo do relógio (ou da acordada) para um agente: acompanha o fim da rodada anterior e, se houver leads prontos, grava
   * a próxima. Devolve `{ rodada, leads }`, ou `{ motivo }` quando não grava (`desligado`, `esperando`, `ninguem`).
   */
  async function rodada(agente) {
    if (parado || emCurso.has(agente)) return { motivo: "ocupado" };
    emCurso.add(agente);
    try {
      const cfg = configDe(agente);
      if (!cfg) return { motivo: "desligado" };
      await desatolar(agente);
      if ((await acompanhar(agente)) === "esperando") return { motivo: "esperando" };
      // Rodada aberta que o despertador não conhece (a gravação do controle falhou depois do pedido): espera ela fechar.
      const { rows: [aberta] } = await banco.consultar("select 1 from prospeccao_rodadas where agente = $1 and tipo = 'respostas' and estado in ('na-fila', 'rodando') limit 1", [agente]);
      if (aberta) return { motivo: "esperando" };
      // Modelo que não roda pelo OpenCode: respostas desligadas e UM aviso por agente (nunca escolhe Claude sozinho).
      const semProvedor = Boolean(cfg.modelo) && !ehClaudeCodeOpencode(cfg.modelo);
      if (semProvedor) await avisarAgente(agente, "respostas-sem-modelo");
      const ligado = cfg.respostasLigadas === true && Boolean(cfg.modelo) && !semProvedor;
      const agoraData = new Date(agora());
      // Sem lock: lê o estado, liga/desliga e monta o lote.
      const atual = lerDespertador((await lerControle(banco, agente)).despertador);
      ligar(atual, ligado, cfg.modelo ?? null);
      const { lote, descartar } = await montarLote(agente, atual, agoraData);
      let saida = { motivo: "ninguem" };
      // Com o lock: só o re-check (quem escreveu de novo no meio fica para o próximo passo), o insert + NOTIFY na MESMA transação e o `comecou`.
      try {
        await mudarDespertador(banco, agente, async (d, tx) => {
          ligar(d, ligado, cfg.modelo ?? null);
          for (const x of descartar) respondida(d, x.jid, x.ultima);
          const vale = lote.filter((x) => d.pendentes[x.jid]?.ultima === x.ultima);
          if (!ligado || d.rodando || !vale.length) return;
          const itens = vale.map(({ lead, jid, ateMensagem }) => ({ lead, jid, ateMensagem }));
          const { rodada: id } = await pedirRespostas(tx, { agente, lote: itens });
          comecou(d, itens.map((l) => l.jid), agoraData, id);
          saida = { rodada: id, leads: itens.map((l) => l.lead) };
        });
      } catch (e) {
        if (e?.status !== 409) throw e;
        return { motivo: "esperando" };
      }
      return saida;
    } finally { emCurso.delete(agente); }
  }

  /**
   * Chegou mensagem (ou a recusa dela escrever de novo): roda um passo quando o silêncio acabar. Outra mensagem antes disso
   * adia o passo, então uma rajada acorda uma rodada só.
   */
  function acordar(agente) {
    if (parado) return;
    clearTimeout(timers.get(agente));
    const t = setTimeout(() => { timers.delete(agente); rodada(agente).catch(() => dizer("falha: respostas")); }, silencioMs + 100);
    t.unref?.();
    timers.set(agente, t);
  }

  function parar() {
    parado = true;
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
  }

  return { rodada, acompanhar, acordar, parar };
}
