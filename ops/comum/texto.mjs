// Os textos que o motor manda para fora do painel (Telegram, push, sino) no idioma do dono: a escolha dele em Ajustes ou o
// idioma da instalação. Como no painel, a frase em português é a chave: tx`Abri o card #${n}.` procura "Abri o card #{0}." no
// inglês do servidor (site/servidor/idioma-en.mjs). Relido no máximo a cada 2 s, para valer sem reiniciar nada.
// Mensagem para outra pessoa: noIdiomaDe(pessoa, () => ...) faz tudo o que está dentro sair no idioma dela.
// O que fica gravado para a tela desenhar (linha do card, passo do agente) não passa por aqui: segue em português.
import { AsyncLocalStorage } from "node:async_hooks";
import { idiomaDaPessoa } from "../agente/idioma.mjs";
import { criarTxDado, traduzirCom, LOCALES } from "../../site/publico/idioma.mjs";
import textosDoAgente, { partes, perguntas } from "../../site/publico/idiomas/en-agente.mjs";
import textosEn from "../../site/servidor/idioma-en.mjs";
import { traduzirFrase, traduzirMotivo } from "../../site/servidor/idioma.mjs";
import { arquivoPessoas } from "./caminhos.mjs";
import { raizDoWorkspace } from "./raizes.mjs";
import { lerJson } from "./util.mjs";

const VALE_MS = 2000;
let lido = null;
export function idiomaDoDono() {
  const chave = `${process.env.BRAIN_RAIZ ?? ""}|${process.env.BRAIN_WORKSPACE ?? ""}`, t = performance.now();
  if (lido?.chave !== chave || t - lido.em > VALE_MS) {
    let idioma = "pt";
    try {
      const raiz = raizDoWorkspace(), pessoas = lerJson(arquivoPessoas(raiz), {});
      idioma = idiomaDaPessoa(raiz, Object.keys(pessoas).sort().find((p) => pessoas[p]?.dono === true));
    } catch { /* sem cadastro: português */ }
    lido = { chave, em: t, idioma };
  }
  return lido.idioma;
}
export const esquecerIdioma = () => { lido = null; };
// Quem vai ler: a pessoa, ou a entrada dela no gateway (pessoa--agente). Sem ninguém, vale quem já estava valendo: o dono.
const leitor = new AsyncLocalStorage();
export const noIdiomaDe = (quem, fn) => {
  const pessoa = typeof quem === "string" ? quem.split("--")[0] : "";
  if (!pessoa) return fn();
  let idioma;
  try { idioma = idiomaDaPessoa(raizDoWorkspace(), pessoa); } catch { return fn(); }
  return leitor.run(idioma, fn);
};
const idiomaAgora = () => leitor.getStore() ?? idiomaDoDono();
export const tx = (partes, ...valores) => traduzirCom(idiomaAgora() === "en" ? textosEn : null, partes, ...valores);
/** Uma frase pronta, já com os valores dentro ("Mandar email para ana@x.com"): acha o padrão dela. Sem inglês, fica como está. */
const doAgente = criarTxDado(textosDoAgente, partes), doPainel = criarTxDado(perguntas);
export const txFrase = (frase) => fraseEm(idiomaAgora(), frase);
/** A mesma coisa no idioma de outra pessoa (idiomaDaPessoa). */
export const fraseEm = (idioma, frase) => {
  if (idioma !== "en") return frase;
  const t = doAgente(frase);
  return t !== frase ? t : traduzirFrase("en", frase);
};
/** A pergunta que o painel faz no card, e as opções dela. A do agente passa como ele a escreveu. */
export const perguntaEm = (idioma, frase) => (idioma === "en" ? doPainel(frase) : frase);
export const txPergunta = (frase) => perguntaEm(idiomaAgora(), frase);
/** O motivo de um card travado: a frase do painel e o que faltou, dentro dela. */
export const motivoEm = (idioma, motivo) => (idioma === "en" && typeof motivo === "string" ? traduzirMotivo("en", motivo) : motivo);
export const txMotivo = (motivo) => motivoEm(idiomaAgora(), motivo);
export const locale = () => LOCALES[idiomaAgora()];
