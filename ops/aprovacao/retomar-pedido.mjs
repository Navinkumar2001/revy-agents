// Pedido de um colaborador (a Revy dele ou um agente dele) que o dono decide no painel: depois da decisão a conversa
// da pessoa continua. Aprovado, a Revy dela roda de novo no canal e o agente refaz a mesma chamada (que agora casa por
// entrada e hash, ops/aprovacao/aprovacao.mjs). Recusado ou vencido, a pessoa recebe o aviso fora da conversa.
import { chaveDaSessao, destinoDaChave, argvDeEntrega, rodarNoGateway } from "../agente/delegacao.mjs";
import { agenteDaEntrada, lerAgentes, pessoaDaEntrada, REVY } from "../agente/agentes.mjs";
import { configDoTelegram, enviarTelegram } from "../canal/telegram.mjs";
import { enviarWhatsapp, numeroParaEnvio } from "../canal/whatsapp.mjs";
import { estadoDoOpenClaw } from "../operacao/consumo.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";
import { acaoDoTitulo, marcarAvisado, vencidosSemAviso } from "./aprovacao.mjs";
import { enviarForaDaConversa } from "./fora-da-conversa.mjs";

// Os mesmos envios que o gancho do plugin entrega a enviarForaDaConversa, para quem roda fora do gateway (painel e timer).
export function enviosDoMotor(raiz, { ambiente = process.env } = {}) {
  return {
    enviarAoDono: async (texto) => {
      const cfg = configDoTelegram(ambiente, lerPessoas(raiz));
      if (!cfg) throw new Error("Telegram não configurado");
      await enviarTelegram(cfg, { para: "dono", texto });
    },
    enviarPeloZap: (destino, texto) => enviarWhatsapp(destino, texto, { raiz, env: ambiente }),
  };
}

// A conversa da pessoa: a chave do próprio pedido (Revy dela no canal) ou a da sessão delegada (agente dela).
function conversaDe(raiz, r) {
  const chave = destinoDaChave(r.chave) ? r.chave : chaveDaSessao(raiz, r.agente, r.sessao);
  const alvo = destinoDaChave(chave);
  // Só a conversa da própria pessoa: chave de outra pessoa não é retomada nem recebe aviso.
  return alvo && String(chave).startsWith(`agent:${pessoaDaEntrada(r.agente)}:`) ? { chave, ...alvo } : null;
}

async function avisarNoCanal(raiz, r, { canal, destino }, texto, enviar, estado) {
  const alvo = canal === "whatsapp" ? { chat: numeroParaEnvio(estado ?? estadoDoOpenClaw(), destino) } : { chat: destino };
  await enviarForaDaConversa(raiz, { canal, pessoa: pessoaDaEntrada(r.agente), destino: alvo }, texto, enviar);
}

export async function retomarPedido({ raiz, aprovacao: r, decisao, rodar = rodarNoGateway(raiz), enviar = enviosDoMotor(raiz), estado }) {
  const conversa = conversaDe(raiz, r);
  if (!conversa) return;
  const dono = r.aprovador, acao = acaoDoTitulo(r.titulo);
  if (decisao !== "aceitar") return avisarNoCanal(raiz, r, conversa, `O ${dono} não aprovou: ${acao}.`, enviar, estado);
  const pessoa = pessoaDaEntrada(r.agente), agente = agenteDaEntrada(r.agente);
  let aviso = `O ${dono} aprovou "${acao}". Pode fazer agora.`;
  if (agente !== REVY) {
    const nome = lerAgentes(raiz)[agente]?.nome ?? agente;
    aviso = `O ${dono} aprovou "${acao}". Peça de novo a ${nome} com perguntar_ao_agente para fazer agora, e mande à pessoa: "O ${dono} aprovou. ${nome} vai fazer agora."`;
  }
  await rodar(argvDeEntrega(raiz, { pessoa, chave: conversa.chave, canal: conversa.canal, destino: conversa.destino, aviso, estado }));
}

// Passo do timer: pedido de colaborador que venceu sem o dono responder. A troca para `avisado` é o desempate: um só envia.
export async function avisarVencidos({ registro, raiz, enviar = enviosDoMotor(raiz), agora = Date.now(), estado }) {
  const avisados = [];
  for (const r of await vencidosSemAviso(registro, agora)) {
    if (!(await marcarAvisado(registro, r, agora))) continue;
    const conversa = conversaDe(raiz, r);
    avisados.push(r.id);
    if (!conversa) continue;
    await avisarNoCanal(raiz, r, conversa, `O pedido "${acaoDoTitulo(r.titulo)}" venceu antes da aprovação. Peça de novo se ainda precisar.`, enviar, estado).catch(() => {});
  }
  return avisados;
}
