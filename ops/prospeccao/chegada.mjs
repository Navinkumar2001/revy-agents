// O que acontece quando chega uma mensagem de lead: o `conferir` roda sobre as 30 últimas da conversa, "pediu para parar"
// cancela o que está na fila sem avisar ninguém, o dono que escreveu pelo celular assume a conversa, o aviso vai ao sino e
// ao Telegram (uma vez) e quem respondeu ao passo 1 ganha o passo 2 na fila na hora. Portado de antigo:lib/chegada.mjs
// e da parte de conferir de antigo:servidor.mjs. O texto dela só passa pelo `conferir`; nada dele sai daqui.
import { lerAgentes } from "../agente/agentes.mjs";
import { donoDe as donoDaInstalacao, lerPessoas } from "../pessoas/pessoa.mjs";
import { avisar, avisarDoAgente, textoDoAviso } from "./avisos.mjs";
import { chegouNoBanco, respondidaNoBanco } from "./despertador.mjs";
import { conferir } from "./etapas.mjs";
import { cancelarDoLead, enfileirar } from "./envios.mjs";
import { lerLead, mensagensDoLead, mudarLead, paraLeitura } from "./leads.mjs";
import { nomeDeExibicao, validarNomeExibicao } from "./modelos.mjs";
import { lerListas, lerNicho } from "./nichos.mjs";

const NADA = Object.freeze({ pediuParaParar: false, assumida: false, passo2: false });
const ULTIMAS = 30;

/**
 * D7: quem avisa o dono de que o lead respondeu. Na fase 2a o agente ainda não responde sozinho: sempre avisa.
 * Na 2b só avisa quando o agente não vai responder: respostas desligadas, conversa assumida ou à espera do dono.
 */
export function regraDoAviso({ lead, respostasLigadas = true, fase = "2a" }) {
  if (fase !== "2b") return true;
  return respostasLigadas !== true || lead.assumida === true || Boolean(lead.aguardandoDono);
}

// O nome que vai ao aviso: o de exibição ou o do Maps limpo, sempre dentro do alfabeto de `validarNomeExibicao`.
export const nomeSeguro = (lead, listas) => {
  for (const candidato of [lead.nomeExibicao, lead.nome && nomeDeExibicao(lead.nome, { regiao: listas?.regiao ?? [] })]) {
    try { if (candidato) return validarNomeExibicao(candidato); } catch { /* tenta o próximo */ }
  }
  return null;
};

export const caminhoDoPrint = (print) => (typeof print === "string" ? print : print?.caminho ?? null);

export function criarChegada({
  banco, raiz, agora = Date.now, fase = "2a", base = "", acordar = () => {}, acordarRespostas = () => {}, ocupados = new Set(), reconferir = new Set(),
  telegram = (aviso) => avisarDoAgente({ raiz, ...aviso }),
  donoDe = () => donoDaInstalacao(lerPessoas(raiz)),
  configDe = (agente) => lerAgentes(raiz)[agente]?.prospeccao ?? {},
}) {
  /** Confere a conversa do lead e cancela o que precisa. `{ lead, r }` ou null (nada a fazer). */
  async function conferirLead({ agente, lead: id }) {
    if (id === null || id === undefined) return null;
    const antes = await lerLead(banco, id);
    if (!antes || antes.agente !== agente || antes.etapa === "fila") return null;
    const mensagens = (await mensagensDoLead(banco, id, { ultimas: ULTIMAS })).map(paraLeitura);
    let r;
    const lead = await mudarLead(banco, id, (l) => { r = conferir(l, mensagens, new Date(agora())); });
    if (r.pediuParaParar) await cancelarDoLead(banco, id, "pediu para parar");
    else if (r.assumida) await cancelarDoLead(banco, id, "o dono assumiu");
    return { lead, r };
  }

  async function avisarODono(agente, lead) {
    const { novo } = await avisar(banco, { agente, lead: lead.id, tipo: "respondeu", agora: new Date(agora()) });
    if (!novo) return;
    const dono = donoDe(agente);
    if (!dono) return;
    const nomeExibicao = nomeSeguro(lead, await lerListas(banco, agente));
    await telegram({ agente, dono, tipo: "respondeu", texto: textoDoAviso("respondeu", { nomeExibicao }), link: `${base}/prospeccao?agente=${encodeURIComponent(agente)}&lead=${lead.id}` });
  }

  // Quem respondeu ao passo 1 recebe o passo 2 (a apresentação com a prévia) na hora, sem esperar o lembrete.
  async function passo2(agente, lead) {
    if (lead.etapa !== "abordada" || lead.assumida || lead.aguardandoDono) return false;
    const { rows } = await banco.consultar(
      "select 1 from prospeccao_envios where lead = $1 and tipo = 'segunda' and estado in ('na-fila', 'enviando', 'ensaio', 'enviado') limit 1", [lead.id]);
    if (rows[0]) return false;
    const imagem = caminhoDoPrint(lead.print);
    // Sem print e sem link do nicho a apresentação não tem o que mostrar: fica para a rodada de respostas.
    if (!imagem && !(lead.nicho && (await lerNicho(banco, agente, lead.nicho))?.link)) return false;
    try {
      await enfileirar(banco, { agente, canal: lead.canal, lead: lead.id, tipo: "segunda", modelo: "apresentacao", nicho: lead.nicho, imagem });
    } catch (e) {
      if (e.status === 409) return false;
      throw e;
    }
    acordar(agente);
    return true;
  }

  return {
    /** Mensagem dela. Devolve `{ pediuParaParar, assumida, passo2 }`. */
    async aoChegar({ agente, lead, conversa = null }) {
      // O eco do nosso envio ainda sem a marca do servidor viraria "o dono escreveu": o despacho chama de novo ao terminar.
      if (ocupados.has(Number(lead))) { reconferir.add(Number(lead)); return { ...NADA }; }
      const feito = await conferirLead({ agente, lead });
      if (!feito) return { ...NADA };
      const { lead: atual, r } = feito;
      if (r.pediuParaParar) return { pediuParaParar: true, assumida: false, passo2: false };
      if (regraDoAviso({ lead: atual, respostasLigadas: configDe(agente).respostasLigadas, fase })) await avisarODono(agente, atual);
      if (r.assumida) return { pediuParaParar: false, assumida: true, passo2: false };
      const foiPasso2 = await passo2(agente, atual);
      // Fase 2b: a mensagem entra no despertador e acorda a rodada de respostas, a não ser que o agente não vá responder
      // (respostas desligadas, esperando o dono) ou que a própria mensagem já tenha ganhado o passo 2 (a apresentação é a resposta).
      if (fase === "2b" && !foiPasso2 && configDe(agente).respostasLigadas === true && !atual.aguardandoDono && atual.etapa !== "perdido") {
        if (await chegouNoBanco(banco, { agente, conversa, lead: atual.id, agora: agora() })) acordarRespostas(agente);
      }
      return { pediuParaParar: false, assumida: false, passo2: foiPasso2 };
    },
    /** Mensagem do dono, escrita pelo celular. O eco de um envio do servidor (lead em `ocupados`) não conta. */
    async aoMeu({ agente, lead, ts }) {
      if (ocupados.has(Number(lead))) return { ...NADA };
      const feito = await conferirLead({ agente, lead });
      // O dono respondeu pelo celular: o lead sai da fila do despertador (se ela não escreveu depois).
      if (feito && fase === "2b" && lead !== null && lead !== undefined) await respondidaNoBanco(banco, { agente, lead: Number(lead), ts: Number.isFinite(ts) ? ts : Infinity });
      return feito ? { pediuParaParar: false, assumida: feito.r.assumida, passo2: false } : { ...NADA };
    },
    /** Leads que o despacho está enviando agora: o eco do envio não pode virar "o dono escreveu". */
    ocupados,
    /** Leads que escreveram durante o envio: o despacho chama `aoChegar` deles de novo no fim. */
    reconferir,
  };
}
