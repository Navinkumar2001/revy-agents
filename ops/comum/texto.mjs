// Os textos que o motor manda para fora do painel (Telegram, push, sino) no idioma do dono: a escolha dele em Meu perfil ou o
// idioma da instalação. Como no painel, a frase em português é a chave: tx`Abri o card #${n}.` procura "Abri o card #{0}." no
// inglês do servidor (site/servidor/idioma-en.mjs). Relido no máximo a cada 2 s, para valer sem reiniciar nada.
// O que fica gravado para a tela desenhar (linha do card, passo do agente) não passa por aqui: segue em português.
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
export const tx = (partes, ...valores) => traduzirCom(idiomaDoDono() === "en" ? textosEn : null, partes, ...valores);
/** Uma frase pronta, já com os valores dentro ("Mandar email para ana@x.com"): acha o padrão dela. Sem inglês, fica como está. */
const doAgente = criarTxDado(textosDoAgente, partes), doPainel = criarTxDado(perguntas);
export const txFrase = (frase) => fraseEm(idiomaDoDono(), frase);
/** A mesma coisa no idioma de outra pessoa (idiomaDaPessoa). */
export const fraseEm = (idioma, frase) => {
  if (idioma !== "en") return frase;
  const t = doAgente(frase);
  return t !== frase ? t : traduzirFrase("en", frase);
};
/** A pergunta que o painel faz no card, e as opções dela. A do agente passa como ele a escreveu. */
export const perguntaEm = (idioma, frase) => (idioma === "en" ? doPainel(frase) : frase);
export const txPergunta = (frase) => perguntaEm(idiomaDoDono(), frase);
/** O motivo de um card travado: a frase do painel e o que faltou, dentro dela. */
export const motivoEm = (idioma, motivo) => (idioma === "en" && typeof motivo === "string" ? traduzirMotivo("en", motivo) : motivo);
export const txMotivo = (motivo) => motivoEm(idiomaDoDono(), motivo);
export const locale = () => LOCALES[idiomaDoDono()];
