// Telegram das pessoas do registro (peça 4 da fase 2). Só vale com `telegramMultipessoaLigado(raiz)`. O dono do bot segue pelo caminho de sempre (`para: "dono"`). Mensagem fora da conversa para outra pessoa passa por `enviarAPessoaNoTelegram`, que relê o registro. `BRAIN_TELEGRAM_SAIDA` é o transporte falso dos testes: só dentro de estado/ e nunca num .env.
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { moduloLigado } from "../comum/cliente.mjs";
import { dentroDeEstado } from "../comum/util.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";
import { configDoTelegram, donoDoTelegram, enviarTelegram } from "./telegram.mjs";

const idValido = (id) => (Number.isSafeInteger(id) && id > 0 ? id : null);

// Lido a cada chamada: ligar o módulo vale sem reiniciar o motor.
export function telegramMultipessoaLigado(raiz) {
  try {
    return moduloLigado("telegramMultipessoa", raiz);
  } catch {
    return false;
  }
}

// O id do dono do bot: primeiro `dono: true` na ordem do registro, como `configDoTelegram`.
function idDoDono(pessoas) {
  const [, perfil] = donoDoTelegram(pessoas) ?? [];
  return idValido(perfil?.telegram?.id);
}

function lerRegistro(raiz) {
  try { return lerPessoas(raiz); } catch { return null; }
}

function idDoChat(chat) {
  const m = /(\d+)$/.exec(String(chat));
  return m ? idValido(Number(m[1])) : null;
}

// Para quem vai uma mensagem fora da conversa endereçada à pessoa.
export function alvoDaPessoa(raiz, pessoa) {
  const pessoas = lerRegistro(raiz);
  if (!pessoas) return null;
  const perfil = pessoas[pessoa];
  if (!perfil) return null;
  const id = idValido(perfil?.telegram?.id);
  if (telegramMultipessoaLigado(raiz) && id != null && id !== idDoDono(pessoas)) return { pessoa, chat: id };
  return perfil.dono && perfil.telegram ? { para: "dono" } : null;
}

// Para quem vai uma mensagem fora da conversa ligada a uma conversa do Telegram.
// O `chat` chega como número, texto de dígitos ou texto com prefixo.
export function alvoDaConversa(raiz, pessoa, chat) {
  if (!telegramMultipessoaLigado(raiz)) return { para: "dono" };
  const id = idDoChat(chat);
  if (id == null) return null;
  const pessoas = lerRegistro(raiz);
  if (!pessoas) return null;
  if (id === idDoDono(pessoas)) return { para: "dono" };
  const idPessoa = idValido(pessoas[pessoa]?.telegram?.id);
  return idPessoa != null && id === idPessoa ? { pessoa, chat: id } : null;
}

// Envio à pessoa: relê o registro e só manda se o módulo está ligado, o id cadastrado dela é o `chat`
// e esse chat não é o do dono do bot. Quem chama nunca passa um id livre.
export async function enviarAPessoaNoTelegram(raiz, { pessoa, chat }, texto, { ambiente = process.env, buscar } = {}) {
  const pessoas = lerRegistro(raiz);
  if (!pessoas || !telegramMultipessoaLigado(raiz)) throw new Error("destino do Telegram fora do cadastro");
  const idPessoa = idValido(pessoas[pessoa]?.telegram?.id);
  if (idPessoa == null || idPessoa !== chat || chat === idDoDono(pessoas)) throw new Error("destino do Telegram fora do cadastro");
  const saida = ambiente.BRAIN_TELEGRAM_SAIDA;
  if (saida) {
    const caminho = resolve(saida);
    if (!dentroDeEstado(raiz, caminho)) throw new Error("BRAIN_TELEGRAM_SAIDA fora de estado/");
    mkdirSync(dirname(caminho), { recursive: true });
    appendFileSync(caminho, JSON.stringify({ quando: new Date().toISOString(), pessoa, chat, texto }) + "\n");
    return;
  }
  const cfg = configDoTelegram(ambiente, pessoas);
  if (!cfg) throw new Error("Telegram não configurado");
  await enviarTelegram(cfg, { para: "pessoa", chat, texto }, buscar ? { buscar } : undefined);
}
