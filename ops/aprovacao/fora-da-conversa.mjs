// Mensagem do agente fora da conversa (o "Não fiz" depois de 30 min e a pergunta de uma rotina): por qual canal e para quem. No Telegram, o dono do bot segue pelo privado de sempre. Com telegramMultipessoa (peça 4), cada pessoa recebe no próprio chat, conferido contra o registro. O WhatsApp segue a peça 3.
import { alvoDaConversa, alvoDaPessoa, enviarAPessoaNoTelegram } from "../canal/telegram-pessoas.mjs";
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

export async function enviarForaDaConversa(raiz, { canal, pessoa, destino }, texto, { enviarAoDono, enviarPeloZap, enviarAPessoa = (alvo, t) => enviarAPessoaNoTelegram(raiz, alvo, t) }) {
  if (canal === "whatsapp") return enviarPeloZap(destino, texto);
  if (canal !== "telegram") return;
  const alvo = alvoDaConversa(raiz, pessoa, destino?.chat);
  if (alvo?.chat) return enviarAPessoa(alvo, texto);
  if (alvo) return enviarAoDono(texto);
  throw new Error("conversa do Telegram fora do cadastro");
}

// O destino de uma conversa é da própria pessoa? Telegram: o chat cadastrado dela (o do dono só vale para o dono); WhatsApp:
// o número cadastrado, em qualquer das duas formas. A chave de uma conversa pode vir de um arquivo ou de um agente: sem esta
// conferência, uma chave forjada levaria a resposta de um agente a outro número.
export function destinoEhDaPessoa(raiz, pessoa, { canal, destino }) {
  const perfil = lerPessoas(raiz)[pessoa];
  if (!perfil) return false;
  if (canal === "whatsapp") return typeof perfil.numero === "string" && formasDoNumero(perfil.numero).includes(String(destino));
  if (canal !== "telegram") return false;
  const alvo = alvoDaConversa(raiz, pessoa, destino);
  return Boolean(alvo && (alvo.chat != null || (alvo.para === "dono" && perfil.dono === true)));
}
