// Em que idioma o agente responde. A escolha da pessoa (Meu perfil, config/perfis/<pessoa>.json) vence o idioma da
// instalação (config/cliente.json > idioma). Em português não há regra: as instruções já são em português.
// Um texto só para os dois motores: o plugin do OpenClaw e o painel no Claude Code põem o mesmo no prompt.
import { join } from "node:path";
import { lerCliente } from "../comum/cliente.mjs";
import { pastaPerfis } from "../comum/caminhos.mjs";
import { lerJson } from "../comum/util.mjs";

const VALIDOS = ["pt", "en"];
const REGRAS = {
  en: [
    "## Language",
    "My instructions and files are written in Portuguese, but that does not decide the language I answer in.",
    "I reply in the language the person is writing in. When it is not clear (a routine, a title, a first message), I use English.",
    "The same goes for everything the person will read: questions, summaries, routine messages, card and document titles.",
    "Names of files, tools, skills, commands and fixed markers stay exactly as they are, in Portuguese.",
  ].join("\n"),
};

export function idiomaDaPessoa(raiz, pessoa) {
  try {
    const v = /^[a-z][a-z0-9-]*$/.test(String(pessoa ?? "")) ? lerJson(join(pastaPerfis(raiz), `${pessoa}.json`), {})?.idioma : null;
    return VALIDOS.includes(v) ? v : lerCliente(raiz).idioma;
  } catch { return "pt"; }
}

export const regraDeIdioma = (raiz, pessoa) => REGRAS[idiomaDaPessoa(raiz, pessoa)] ?? "";
