// Telegram das pessoas do registro (peça 4 da fase 2). Só vale com `telegramMultipessoaLigado(raiz)`, menos o bot de um agente (`enviarPeloBotDoAgente`), que depende só do módulo telegramAgentes. O dono do bot segue pelo caminho de sempre (`para: "dono"`). Mensagem fora da conversa para outra pessoa passa por `enviarAPessoaNoTelegram`, que relê o registro. `BRAIN_TELEGRAM_SAIDA` é o transporte falso dos testes: só dentro de estado/ e nunca num .env.
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { agenteDaEntrada, contaDoBot, lerAgentes, pessoaDaEntrada, REVY, variavelDoBot } from "../agente/agentes.mjs";
import { agentesComBot } from "../agente/config.mjs";
import { moduloLigado } from "../comum/cliente.mjs";
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { dentroDeEstado } from "../comum/util.mjs";
import { agentesDaPessoa, lerPessoas } from "../pessoas/pessoa.mjs";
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

// Transporte falso dos testes: grava a linha e devolve true. Sem a variável, devolve false e o envio segue pela API.
function gravarNaSaida(raiz, ambiente, linha) {
  const saida = ambiente.BRAIN_TELEGRAM_SAIDA;
  if (!saida) return false;
  const caminho = resolve(saida);
  if (!dentroDeEstado(raiz, caminho)) throw new Error("BRAIN_TELEGRAM_SAIDA fora de estado/");
  mkdirSync(dirname(caminho), { recursive: true });
  appendFileSync(caminho, JSON.stringify({ quando: new Date().toISOString(), ...linha }) + "\n");
  return true;
}

// Envio à pessoa: relê o registro e só manda se o módulo está ligado, o id cadastrado dela é o `chat`
// e esse chat não é o do dono do bot. Quem chama nunca passa um id livre.
export async function enviarAPessoaNoTelegram(raiz, { pessoa, chat }, texto, { ambiente = process.env, buscar } = {}) {
  const pessoas = lerRegistro(raiz);
  if (!pessoas || !telegramMultipessoaLigado(raiz)) throw new Error("destino do Telegram fora do cadastro");
  const idPessoa = idValido(pessoas[pessoa]?.telegram?.id);
  if (idPessoa == null || idPessoa !== chat || chat === idDoDono(pessoas)) throw new Error("destino do Telegram fora do cadastro");
  if (gravarNaSaida(raiz, ambiente, { pessoa, chat, texto })) return;
  const cfg = configDoTelegram(ambiente, pessoas);
  if (!cfg) throw new Error("Telegram não configurado");
  await enviarTelegram(cfg, { para: "pessoa", chat, texto }, buscar ? { buscar } : undefined);
}

// A conta do gateway (agente-<id>) do bot do agente da entrada, para a resposta fora do turno sair pelo mesmo bot da conversa.
// Segue montarConfig (ops/agente/config.mjs): a conta e o binding da entrada só existem com o módulo telegramAgentes, um dono
// com Telegram, o agente em agentesComBot (bot no registro, token no .env, sem bot repetido) e a pessoa da entrada com Telegram e
// acesso ao agente. Fora disso, null: nunca nomeia uma conta que o gateway não tem. A Revy também é null (conta padrão).
export function contaDaEntrada(raiz, entrada) {
  if (typeof entrada !== "string" || !entrada.includes("--")) return null;
  const agente = agenteDaEntrada(entrada), pessoa = pessoaDaEntrada(entrada);
  if (agente === REVY) return null;
  try {
    if (!moduloLigado("telegramAgentes", raiz)) return null;
    const pessoas = lerPessoas(raiz);
    const dono = Object.keys(pessoas).sort().find((p) => pessoas[p]?.dono === true);
    if (!dono || !pessoas[dono].telegram || !Object.hasOwn(pessoas, pessoa) || !pessoas[pessoa]?.telegram) return null;
    const agentes = lerAgentes(raiz);
    if (!agentesDaPessoa(pessoas[pessoa], agentes).includes(agente)) return null;
    return agentesComBot(agentes, lerVariaveis(raiz), () => {}).includes(agente) ? contaDoBot(agente) : null;
  } catch {
    return null;
  }
}

// Envio pelo bot do agente da entrada (conversa com o bot dele). Relê o registro e só manda ao id cadastrado da pessoa da
// entrada, com o token do bot no .env: nunca pelo da Revy. Vale com telegramMultipessoa desligado, porque o bot do agente
// fala com quem usa o agente sem ele. O dono também conversa com o bot, então o chat dele vale para a entrada dele.
export async function enviarPeloBotDoAgente(raiz, { entrada, chat }, texto, { ambiente = process.env, buscar, cru = false, botoes = null } = {}) {
  if (!contaDaEntrada(raiz, entrada)) throw new Error("bot do agente desligado");
  const pessoas = lerRegistro(raiz);
  const pessoa = pessoaDaEntrada(entrada);
  const idPessoa = idValido(pessoas?.[pessoa]?.telegram?.id);
  if (idPessoa == null || String(chat) !== String(idPessoa)) throw new Error("destino do Telegram fora do cadastro");
  if (gravarNaSaida(raiz, ambiente, { pessoa, entrada, chat: idPessoa, texto, ...(botoes && { botoes }) })) return;
  let token;
  try { token = lerVariaveis(raiz)[variavelDoBot(agenteDaEntrada(entrada))]?.trim(); } catch { token = undefined; }
  if (!token) throw new Error("bot do agente sem token no .env");
  await enviarTelegram({ token }, { para: "pessoa", chat: idPessoa, texto, ...(cru && { cru }), ...(botoes && { botoes }) }, buscar ? { buscar } : undefined);
}
