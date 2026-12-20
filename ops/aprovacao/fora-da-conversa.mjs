// Mensagem do agente fora da conversa (o "Não fiz" depois de 30 min e a pergunta de uma rotina): por qual canal e para quem. No Telegram, o dono do bot segue pelo privado de sempre. Com telegramMultipessoa (peça 4), cada pessoa recebe no próprio chat, conferido contra o registro. O WhatsApp segue a peça 3.
import { pessoaDaEntrada } from "../agente/agentes.mjs";
import { alvoDaConversa, alvoDaPessoa, contaDaEntrada, enviarAPessoaNoTelegram, enviarPeloBotDoAgente } from "../canal/telegram-pessoas.mjs";
import { formasDoNumero, numeroParaEnvio, whatsappAtivo } from "../canal/whatsapp.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";

// Canal e destino da pergunta de uma rotina, para a pessoa dona dela.
export function destinoDaRotina(raiz, pessoa, { estado }) {
  const alvo = alvoDaPessoa(raiz, pessoa);
  const dona = lerPessoas(raiz)[pessoa];
  if (alvo?.chat) return { canal: "telegram", destino: { chat: String(alvo.chat) } };
  if (alvo) return { canal: "telegram", destino: { chat: String(dona.telegram.id) } };
  if (dona?.numero && whatsappAtivo(raiz)) return { canal: "whatsapp", destino: { chat: numeroParaEnvio(estado, dona.numero) } };
  return { canal: null, destino: null };
}

// Entrada de agente (`pessoa--agente`, só quando a conversa foi com o bot dele): a mensagem sai pelo mesmo bot, nunca pelo da Revy.
const doBotDoAgente = (entrada) => typeof entrada === "string" && entrada.includes("--");

// A entrada de uma conversa com o bot de um agente, pela chave da sessão (agent:<pessoa>--<agente>:telegram:direct:<id>);
// undefined em qualquer outra conversa. O plugin passa esta entrada no "Não fiz" para o aviso sair pelo mesmo bot.
export function entradaDoBotDaChave(chave) {
  return /^agent:([^:]+--[^:]+):telegram:direct:\d+$/.exec(String(chave ?? ""))?.[1];
}

export async function enviarForaDaConversa(raiz, { canal, pessoa, destino, entrada }, texto, { enviarAoDono, enviarPeloZap, enviarAPessoa = (alvo, t) => enviarAPessoaNoTelegram(raiz, alvo, t), enviarPeloBot = (alvo, t) => enviarPeloBotDoAgente(raiz, alvo, t) }) {
  if (canal === "whatsapp") {
    // Conversa com o número de um agente: só pela conta dele, nunca pelo número da Revy.
    if (doBotDoAgente(entrada) && !destino?.conta) throw new Error("conversa do WhatsApp de um agente sem a conta dele");
    return enviarPeloZap(destino, texto);
  }
  if (canal !== "telegram") return;
  if (doBotDoAgente(entrada)) {
    if (pessoaDaEntrada(entrada) !== pessoa) throw new Error("conversa do Telegram fora do cadastro");
    return enviarPeloBot({ entrada, chat: destino?.chat }, texto);
  }
  const alvo = alvoDaConversa(raiz, pessoa, destino?.chat);
  if (alvo?.chat) return enviarAPessoa(alvo, texto);
  if (alvo) return enviarAoDono(texto);
  throw new Error("conversa do Telegram fora do cadastro");
}

// O destino de uma conversa é da própria pessoa? Telegram: o chat cadastrado dela (o do dono só vale para o dono); WhatsApp:
// o número cadastrado, em qualquer das duas formas. A chave de uma conversa pode vir de um arquivo ou de um agente: sem esta
// conferência, uma chave forjada levaria a resposta de um agente a outro número. Com `entrada` de agente (conversa com o bot
// dele): a entrada é da pessoa, o bot está ligado e o chat é o id cadastrado dela, com ou sem telegramMultipessoa.
export function destinoEhDaPessoa(raiz, pessoa, { canal, destino, entrada }) {
  const perfil = lerPessoas(raiz)[pessoa];
  if (!perfil) return false;
  if (doBotDoAgente(entrada)) return canal === "telegram" && pessoaDaEntrada(entrada) === pessoa && contaDaEntrada(raiz, entrada) !== null && Number.isSafeInteger(perfil.telegram?.id) && String(destino) === String(perfil.telegram.id);
  if (canal === "whatsapp") return typeof perfil.numero === "string" && formasDoNumero(perfil.numero).includes(String(destino));
  if (canal !== "telegram") return false;
  const alvo = alvoDaConversa(raiz, pessoa, destino);
  return Boolean(alvo && (alvo.chat != null || (alvo.para === "dono" && perfil.dono === true)));
}
