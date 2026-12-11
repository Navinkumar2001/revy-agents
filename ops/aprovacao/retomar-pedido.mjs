// Pedido de um colaborador (a Revy dele ou um agente dele) que o dono decide no painel: depois da decisão a conversa
// da pessoa continua. Aprovado, a Revy dela roda de novo no canal e o agente refaz a mesma chamada (que agora casa por
// entrada e hash, ops/aprovacao/aprovacao.mjs). Recusado ou vencido, a pessoa recebe o aviso fora da conversa.
import { chaveDaSessao, destinoDaChave, argvDeEntrega, rodarNoGateway } from "../agente/delegacao.mjs";
import { agenteDaEntrada, lerAgentes, pessoaDaEntrada, REVY } from "../agente/agentes.mjs";
import { contaDaEntrada } from "../canal/telegram-pessoas.mjs";
import { numeroParaEnvio } from "../canal/whatsapp.mjs";
import { estadoDoOpenClaw } from "../operacao/consumo.mjs";
import { acaoDoTitulo, marcarAvisado, vencidosSemAviso } from "./aprovacao.mjs";
import { enviosDoMotor } from "./envios-do-motor.mjs";
import { destinoEhDaPessoa, enviarForaDaConversa } from "./fora-da-conversa.mjs";

export { enviosDoMotor };

// A conversa da pessoa: a que o pedido do agente guardou (`conversa`), a chave do próprio pedido (Revy dela no canal ou bot do
// agente) ou a da sessão delegada. Só a conversa da própria pessoa, com o destino do cadastro dela: chave de outra pessoa ou
// número que não é o dela não é retomado nem recebe aviso. A conversa com o bot do agente (agent:<pessoa>--<agente>:telegram:
// direct:<id>) só vale na entrada do próprio pedido e com o bot ainda ligado; ela leva `entrada` e `conta` para sair pelo mesmo bot.
function conversaDe(raiz, r) {
  const entrada = r.agente ?? "", pessoa = pessoaDaEntrada(entrada);
  const chave = r.conversa ?? (destinoDaChave(r.chave) ? r.chave : chaveDaSessao(raiz, r.agente, r.sessao));
  const alvo = destinoDaChave(chave);
  if (!alvo) return null;
  if (entrada.includes("--") && chave === `agent:${entrada}:telegram:direct:${alvo.destino}`) {
    if (!destinoEhDaPessoa(raiz, pessoa, { ...alvo, entrada })) return null;
    return { chave, ...alvo, entrada, conta: contaDaEntrada(raiz, entrada) };
  }
  if (!String(chave).startsWith(`agent:${pessoa}:`) || !destinoEhDaPessoa(raiz, pessoa, alvo)) return null;
  return { chave, ...alvo };
}

async function avisarNoCanal(raiz, r, { canal, destino, entrada }, texto, enviar, estado) {
  const alvo = canal === "whatsapp" ? { chat: numeroParaEnvio(estado ?? estadoDoOpenClaw(), destino) } : { chat: destino };
  await enviarForaDaConversa(raiz, { canal, pessoa: pessoaDaEntrada(r.agente), destino: alvo, entrada }, texto, enviar);
}

export async function retomarPedido({ raiz, aprovacao: r, decisao, rodar = rodarNoGateway(raiz), enviar = enviosDoMotor(raiz), estado }) {
  const conversa = conversaDe(raiz, r);
  if (!conversa) return;
  // Sem `aprovador`, quem decidiu foi o próprio dono, sobre o pedido de um agente dele.
  const quem = r.aprovador ? `O ${r.aprovador}` : "Você", acao = acaoDoTitulo(r.titulo);
  if (decisao !== "aceitar") return avisarNoCanal(raiz, r, conversa, `${quem} não aprovou: ${acao}.`, enviar, estado);
  const pessoa = pessoaDaEntrada(r.agente), agente = agenteDaEntrada(r.agente);
  let aviso = `${quem} aprovou "${acao}". Pode fazer agora.`;
  // Na conversa com o bot do agente, é o próprio agente que continua; nas outras, a Revy pede de novo a ele.
  if (agente !== REVY && !conversa.entrada) {
    const nome = lerAgentes(raiz)[agente]?.nome ?? agente;
    aviso = `${quem} aprovou "${acao}". Peça de novo a ${nome} com perguntar_ao_agente para fazer agora, e mande à pessoa: "${r.aprovador ? `O ${r.aprovador} aprovou` : "Aprovado"}. ${nome} vai fazer agora."`;
  }
  await rodar(argvDeEntrega(raiz, { pessoa, entrada: conversa.entrada, conta: conversa.conta, chave: conversa.chave, canal: conversa.canal, destino: conversa.destino, aviso, estado }));
}

// Passo do timer: pedido de colaborador (ou de agente delegado, com conversa) que venceu sem o dono responder. A troca para `avisado` é o desempate: um só envia.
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
