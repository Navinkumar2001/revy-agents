// Canal WhatsApp das pessoas do registro (peça 3 da fase 2). Só vale com `whatsappAtivo(raiz)`. Todo envio do motor pelo WhatsApp passa por `enviarWhatsapp`. `BRAIN_WHATSAPP_SAIDA` é o transporte falso dos testes: só dentro de estado/ e nunca num .env.
// A forma do número que o WhatsApp usa para cada pessoa. Conta antiga de celular brasileiro segue
// identificada sem o nono dígito (+55 51 0000-0001), e o envio para a forma com 9 é aceito e não
// chega a ninguém (medido em 24 out 2026). O WhatsApp não diz qual forma existe, então o plugin
// anota a que chegou numa mensagem e o envio usa essa. Mora no estado do perfil, fora do repo.
import { execFile } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { moduloLigado } from "../comum/cliente.mjs";
import { ambienteComRaizes, scriptDoMotor } from "../comum/raizes.mjs";
import { dentroDeEstado, gravarAtomico } from "../comum/util.mjs";
import { agentesDaPessoa, lerPessoas } from "../pessoas/pessoa.mjs";
import { REVY, lerAgentes, tipoDoAgente } from "../agente/agentes.mjs";

export function formasDoNumero(numero) {
  const m = /^\+55(\d{2})9(\d{8})$/.exec(numero);
  return m ? [numero, `+55${m[1]}${m[2]}`] : [numero];
}

// ---- Forma do número ----

const arquivoDe = (estado) => join(estado, "whatsapp-numeros.json");

function ler(estado) {
  try { const d = JSON.parse(readFileSync(arquivoDe(estado), "utf8")); return d && typeof d === "object" ? d : {}; } catch { return {}; }
}

// Anota a forma de `remetente` se ela é uma das formas do número de alguém do cadastro. Devolve se mudou.
export function anotarNumero(estado, pessoas, remetente) {
  const r = String(remetente ?? "");
  if (!/^\+\d{10,15}$/.test(r)) return false;
  const numero = Object.values(pessoas ?? {}).map((p) => p?.numero).find((n) => typeof n === "string" && formasDoNumero(n).includes(r));
  if (!numero) return false;
  const atual = ler(estado);
  if ((atual[numero] ?? numero) === r) return false;
  const novo = { ...atual };
  if (r === numero) delete novo[numero]; else novo[numero] = r;
  gravarAtomico(arquivoDe(estado), JSON.stringify(novo, null, 2) + "\n");
  return true;
}

export function numeroParaEnvio(estado, numero) {
  return ler(estado)[numero] ?? numero;
}

// ---- Predicado e envio ----

const NUMERO = /^\+[1-9]\d{7,14}$/;

// Slugs com número no cadastro, na ordem do registro.
export function pessoasComWhatsapp(pessoas) {
  return Object.entries(pessoas ?? {})
    .filter(([, p]) => typeof p?.numero === "string" && NUMERO.test(p.numero))
    .map(([pessoa]) => pessoa);
}

// O canal da Revy (a conta padrão do gateway). Lido a cada chamada: ligar o módulo ou cadastrar um número vale sem
// reiniciar o motor. Todo envio do motor sem conta sai por ela, então quem manda sem conta confere este, não o de agente.
export function whatsappAtivo(raiz) {
  try {
    return moduloLigado("whatsapp", raiz) && pessoasComWhatsapp(lerPessoas(raiz)).length > 0;
  } catch {
    return false;
  }
}

// ---- Um número por agente ----
// A Revy fica na conta padrão ("default", a pasta de sessão de sempre). Outro agente ganha a conta agente-<id>, ligada por
// `whatsapp: true` na ficha dele. Agente de esteira ou de prospecção não entra: pelo WhatsApp ele não trabalha.
export const CONTA_PADRAO = "default";
export const contaDoZap = (agente) => (agente === REVY ? CONTA_PADRAO : `agente-${agente}`);
export const zapNaFicha = (ficha) => ficha?.whatsapp === true && tipoDoAgente(ficha) === "comum";

// Pura. As contas de agente que entram no gateway: ficha com o WhatsApp ligado, um dono no registro e alguém com número
// entre quem usa o agente (o dono primeiro). `usam` é a lista de quem pode escrever, como no bot do agente no Telegram.
export function contasDeAgente(pessoas, agentes) {
  const nomes = Object.keys(pessoas ?? {}).sort();
  const dono = nomes.find((p) => pessoas[p]?.dono === true);
  if (!dono) return [];
  const registro = Object.fromEntries(Object.entries(agentes ?? {}).filter(([id]) => !id.startsWith("__")));
  const comNumero = new Set(pessoasComWhatsapp(pessoas));
  return Object.keys(registro).sort().filter((a) => a !== REVY && zapNaFicha(registro[a])).flatMap((agente) => {
    const usam = [dono, ...nomes.filter((p) => p !== dono)].filter((p) => comNumero.has(p) && agentesDaPessoa(pessoas[p], registro).includes(agente));
    return usam.length ? [{ agente, conta: contaDoZap(agente), usam }] : [];
  });
}

// O WhatsApp de um agente está no gateway? A Revy é o canal de sempre; os outros, `contasDeAgente`.
export function whatsappDoAgente(raiz, agente) {
  if (agente === REVY) return whatsappAtivo(raiz);
  try { return contasDeAgente(lerPessoas(raiz), lerAgentes(raiz)).some((c) => c.agente === agente); } catch { return false; }
}

// Algum WhatsApp no gateway, da Revy ou de agente: histórico, sessões e o campo de cada pessoa.
export function whatsappLigado(raiz) {
  if (whatsappAtivo(raiz)) return true;
  try { return contasDeAgente(lerPessoas(raiz), lerAgentes(raiz)).length > 0; } catch { return false; }
}

// A conta de uma entrada pessoa--agente cujo WhatsApp está no gateway e que a pessoa usa; null para a Revy (conta padrão,
// sem --account, como sempre) e para agente fora do gateway. Quem recebe null numa conversa de agente não envia nada:
// nunca pelo número da Revy.
export function contaDoZapDaEntrada(raiz, entrada) {
  const i = typeof entrada === "string" ? entrada.indexOf("--") : -1;
  if (i < 0) return null;
  const pessoa = entrada.slice(0, i), agente = entrada.slice(i + 2);
  try { return contasDeAgente(lerPessoas(raiz), lerAgentes(raiz)).find((c) => c.agente === agente && c.usam.includes(pessoa))?.conta ?? null; } catch { return null; }
}

export async function enviarWhatsapp({ chat, conta }, texto, { raiz, env = process.env, executar = execFile } = {}) {
  const saida = env.BRAIN_WHATSAPP_SAIDA;
  if (saida) {
    const caminho = resolve(saida);
    if (!dentroDeEstado(raiz, caminho)) throw new Error("BRAIN_WHATSAPP_SAIDA fora de estado/");
    mkdirSync(dirname(caminho), { recursive: true });
    appendFileSync(caminho, JSON.stringify({ quando: new Date().toISOString(), chat, texto }) + "\n");
    return;
  }
  await new Promise((ok, falha) => {
    executar("bash", [scriptDoMotor("ops/agente/gateway.sh", { barra: true }), "message", "send", "--channel", "whatsapp", "--target", chat, "--message", texto, ...(conta ? ["--account", conta] : [])], { cwd: raiz, env: { ...ambienteComRaizes(raiz), BRAIN_CONFIG_GERAR: "0" }, timeout: 180_000 }, (err) => (err ? falha(err) : ok()));
  });
}
