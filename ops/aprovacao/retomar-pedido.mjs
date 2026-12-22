// Pedido de um colaborador (a Revy dele ou um agente dele) que o dono decide no painel: depois da decisão a conversa
// da pessoa continua. Aprovado, a Revy dela roda de novo no canal e o agente refaz a mesma chamada (que agora casa por
// entrada e hash, ops/aprovacao/aprovacao.mjs). Recusado ou vencido, a pessoa recebe o aviso fora da conversa.
import { chaveDaSessao, destinoDaChave, argvDeEntrega, rodarNoGateway } from "../agente/delegacao.mjs";
import { agenteDaEntrada, lerAgentes, pessoaDaEntrada } from "../agente/agentes.mjs";
import { contaDaEntrada } from "../canal/telegram-pessoas.mjs";
import { contaDoZapDaEntrada, numeroParaEnvio } from "../canal/whatsapp.mjs";
import { idiomaDaPessoa } from "../agente/idioma.mjs";
import { fraseEm } from "../comum/texto.mjs";
import { estadoDoOpenClaw } from "../operacao/consumo.mjs";
import { acaoDoTitulo, marcarAvisado, vencidosSemAviso } from "./aprovacao.mjs";
import { enviosDoMotor } from "./envios-do-motor.mjs";
import { destinoEhDaPessoa, enviarForaDaConversa } from "./fora-da-conversa.mjs";

export { enviosDoMotor };

// A conversa da pessoa: a que o pedido do agente guardou (`conversa`, a de quem começou a corrente), a chave do próprio pedido
// (Revy dela no canal ou bot do agente) ou a da sessão delegada. Só a conversa da própria pessoa, com o destino do cadastro
// dela: chave de outra pessoa ou número que não é o dela não é retomado nem recebe aviso. A conversa com o bot de um agente
// (agent:<pessoa>--<agente>:telegram:direct:<id>), seja o do pedido ou o que começou a corrente, leva `entrada` e `conta` para
// sair pelo mesmo bot. Se a conta do bot saiu do gateway, lança: nada sai, e nunca pelo bot da Revy.
function conversaDe(raiz, r) {
  const pessoa = pessoaDaEntrada(r.agente ?? "");
  const propria = !r.conversa && Boolean(destinoDaChave(r.chave));
  const chave = r.conversa ?? (propria ? r.chave : chaveDaSessao(raiz, r.agente, r.sessao));
  const alvo = destinoDaChave(chave);
  if (!alvo) return null;
  // A entrada dona da conversa (a Revy, `pessoa`, ou um agente, `pessoa--agente`): sempre da mesma pessoa do pedido. A conversa
  // com o bot de outro agente só vale quando é a origem gravada pela delegação; a chave da própria chamada é da entrada do pedido.
  const dona = /^agent:([^:]+):/.exec(String(chave))?.[1] ?? "";
  if (!pessoa || pessoaDaEntrada(dona) !== pessoa) return null;
  if (propria && dona.includes("--") && dona !== r.agente) return null;
  if (dona.includes("--") && chave === `agent:${dona}:telegram:direct:${alvo.destino}`) {
    const conta = contaDaEntrada(raiz, dona);
    if (!conta) throw new Error(`a conversa de ${dona} é com o bot do agente, que não está no gateway: nada foi enviado`);
    if (!destinoEhDaPessoa(raiz, pessoa, { ...alvo, entrada: dona })) return null;
    return { chave, ...alvo, entrada: dona, conta };
  }
  // A conversa com o número de um agente: a mesma regra, pela conta dele no gateway; sem ela nada sai, nunca pelo número da Revy.
  if (dona.includes("--") && alvo.canal === "whatsapp" && chave === `agent:${dona}:whatsapp:direct:${alvo.destino}`) {
    if (!destinoEhDaPessoa(raiz, pessoa, alvo)) return null;
    const conta = contaDoZapDaEntrada(raiz, dona);
    if (!conta) throw new Error(`a conversa de ${dona} é com o número do agente, que não está no gateway: nada foi enviado`);
    return { chave, ...alvo, entrada: dona, conta };
  }
  if (dona !== pessoa || !destinoEhDaPessoa(raiz, pessoa, alvo)) return null;
  return { chave, ...alvo };
}

async function avisarNoCanal(raiz, r, { canal, destino, entrada, conta }, texto, enviar, estado) {
  const alvo = canal === "whatsapp" ? { chat: numeroParaEnvio(estado ?? estadoDoOpenClaw(), destino), ...(conta ? { conta } : {}) } : { chat: destino };
  await enviarForaDaConversa(raiz, { canal, pessoa: pessoaDaEntrada(r.agente), destino: alvo, entrada }, texto, enviar);
}

export async function retomarPedido({ raiz, aprovacao: r, decisao, rodar = rodarNoGateway(raiz), enviar = enviosDoMotor(raiz), estado }) {
  const conversa = conversaDe(raiz, r);
  if (!conversa) return;
  // Sem `aprovador`, quem decidiu foi o próprio dono, sobre o pedido de um agente dele.
  const quem = r.aprovador ? `O ${r.aprovador}` : "Você", acao = acaoDoTitulo(r.titulo);
  const pessoa = pessoaDaEntrada(r.agente), idioma = idiomaDaPessoa(raiz, pessoa);
  if (decisao !== "aceitar") return avisarNoCanal(raiz, r, conversa, fraseEm(idioma, `${quem} não aprovou: ${fraseEm(idioma, acao)}.`), enviar, estado);
  let aviso = `${quem} aprovou "${acao}". Pode fazer agora.`;
  // Quem está na conversa é o próprio agente do pedido: ele continua. Senão (a Revy ou o agente que começou a corrente), quem
  // está nela pede de novo ao agente a quem perguntou primeiro (`via`), que volta a pedir ao do pedido se for preciso.
  if ((conversa.entrada ?? pessoa) !== r.agente) {
    const agente = typeof r.via === "string" && r.via ? r.via : agenteDaEntrada(r.agente);
    const nome = lerAgentes(raiz)[agente]?.nome ?? agente;
    aviso = `${quem} aprovou "${acao}". Peça de novo a ${nome} com perguntar_ao_agente para fazer agora, e mande à pessoa: "${fraseEm(idioma, `${r.aprovador ? `O ${r.aprovador} aprovou` : "Aprovado"}. ${nome} vai fazer agora.`)}"`;
  }
  await rodar(argvDeEntrega(raiz, { pessoa, entrada: conversa.entrada, conta: conversa.conta, chave: conversa.chave, canal: conversa.canal, destino: conversa.destino, aviso, estado }));
}

// Passo do timer: pedido de colaborador (ou de agente delegado, com conversa) que venceu sem o dono responder. A troca para `avisado` é o desempate: um só envia.
// O aviso que não sai (conversa de um bot que saiu do gateway, envio recusado) vai para `registrar` e não para os outros.
export async function avisarVencidos({ registro, raiz, enviar = enviosDoMotor(raiz), agora = Date.now(), estado, registrar = console.error }) {
  const avisados = [];
  const falhou = (r) => (err) => registrar(`Aviso do pedido vencido ${r.id} não enviado: ${err?.message ?? err}`);
  for (const r of await vencidosSemAviso(registro, agora)) {
    if (!(await marcarAvisado(registro, r, agora))) continue;
    avisados.push(r.id);
    let conversa;
    try { conversa = conversaDe(raiz, r); } catch (err) { falhou(r)(err); continue; }
    if (!conversa) continue;
    await avisarNoCanal(raiz, r, conversa, `O pedido "${acaoDoTitulo(r.titulo)}" venceu antes da aprovação. Peça de novo se ainda precisar.`, enviar, estado).catch(falhou(r));
  }
  return avisados;
}
