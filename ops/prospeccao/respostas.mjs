// O lado do serviço da rodada de respostas: acha os leads prontos (despertador), grava a rodada `respostas` na fila com o lote
// (pedirRespostas, que também dá o NOTIFY ao painel) e acompanha o fim dela pelo banco. Quem RODA o claude é o painel
// (executor.mjs). Portado de antigo:servidor.mjs `vigiarUmaVez`, com o silêncio de 15 s.
//
// O estado vive em `controle.despertador`; o jid é a chave dos pendentes. Nada de texto de lead sai daqui: o lote leva ids e ts.
import { avisar, avisarNoTelegram, textoDoAviso } from "./avisos.mjs";
import { nomeSeguro } from "./chegada.mjs";
import { abandonou, comecou, ligar, mudarDespertador, prontas, respondida, SILENCIO_MS, terminou } from "./despertador.mjs";
import { lerLead } from "./leads.mjs";
import { lerListas } from "./nichos.mjs";
import { lerRodada, pedirRespostas } from "./rodadas.mjs";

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
   * Devolve `esperando` quando a rodada segue aberta.
   */
  async function acompanhar(agente) {
    let lote = [], fim = null, aberta = false;
    await mudarDespertador(banco, agente, async (d) => {
      if (!d.rodando) return;
      const rodada = d.rodando.rodada ? await lerRodada(banco, d.rodando.rodada) : null;
      lote = rodada?.lote ?? [];
      if (rodada && ["na-fila", "rodando"].includes(rodada.estado)) { aberta = true; return; }
      if (rodada?.estado === "pronta") fim = terminou(d, { ok: true });
      else if (rodada?.estado === "falhou") fim = terminou(d, { ok: false });
      else abandonou(d);
    });
    if (aberta) return "esperando";
    for (const jid of fim?.desistiu ?? []) await desistiu(agente, jid, lote);
    return "livre";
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
      if ((await acompanhar(agente)) === "esperando") return { motivo: "esperando" };
      // Rodada aberta que o despertador não conhece (a gravação do controle falhou depois do pedido): espera ela fechar.
      const { rows: [aberta] } = await banco.consultar("select 1 from prospeccao_rodadas where agente = $1 and tipo = 'respostas' and estado in ('na-fila', 'rodando') limit 1", [agente]);
      if (aberta) return { motivo: "esperando" };
      const ligado = cfg.respostasLigadas === true && Boolean(cfg.modelo);
      const agoraData = new Date(agora());
      let saida = { motivo: "ninguem" };
      await mudarDespertador(banco, agente, async (d) => {
        ligar(d, ligado, cfg.modelo ?? null);
        const lote = [];
        for (const jid of prontas(d, agoraData, { silencioMs })) {
          const { rows: [c] } = await banco.consultar("select id, lead from prospeccao_conversas where agente = $1 and jid = $2", [agente, jid]);
          const lead = c?.lead ? await lerLead(banco, Number(c.lead)) : null;
          if (foraDoLote(lead, agente)) { respondida(d, jid); continue; }
          const { rows: [m] } = await banco.consultar("select max(ts)::float8 as ts from prospeccao_mensagens where conversa = $1 and not de_mim", [c.id]);
          if (m?.ts == null) { respondida(d, jid); continue; }
          lote.push({ lead: lead.id, jid, ateMensagem: m.ts });
        }
        if (!lote.length) return;
        const { rodada: id } = await pedirRespostas(banco, { agente, lote });
        comecou(d, lote.map((l) => l.jid), agoraData, id);
        saida = { rodada: id, leads: lote.map((l) => l.lead) };
      });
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
