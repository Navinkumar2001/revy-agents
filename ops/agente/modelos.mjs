// Conecta a chave de um modelo pelo terminal da pessoa e reinicia o que lê o .env na subida.
//   node ops/agente/modelos.mjs chave <opencode-go|deepseek|anthropic>   pede a chave sem eco
// Saída: 0 ok; 1 erro; 2 uso errado ou sem terminal (a mensagem diz qual); 130 Ctrl-C. A chave nunca vai para a saída.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { lerVariaveis, definirVariavel } from "../comum/env-arquivo.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { SAIDA_CANCELADO, SAIDA_SEM_TERMINAL, lerEscondido } from "../comum/terminal.mjs";
import { reiniciar as reiniciarServicos } from "../operacao/servico.mjs";
import { CHAVES_MODELO, modeloDoConectado, salvarModelo } from "./modelo.mjs";

export const PROVEDORES = Object.freeze({ "opencode-go": "DeepSeek (OpenCode Go)", deepseek: "DeepSeek (direto)", anthropic: "Claude (chave da API)" });
const USO = "uso: node ops/agente/modelos.mjs chave <opencode-go|deepseek|anthropic>";
const FORMATO = /^[A-Za-z0-9._+/=:-]{8,512}$/;

// Só o que o `source` do bash lê sem expandir nem quebrar; devolve null para o resto.
export function limparChave(texto) {
  const chave = String(texto ?? "").trim();
  return FORMATO.test(chave) ? chave : null;
}

export async function conectarChave(provedor, { raiz = raizDoWorkspace(), ler = lerEscondido, reiniciar = (nomes) => reiniciarServicos(nomes, { raiz }), log = console.log } = {}) {
  if (!Object.hasOwn(PROVEDORES, provedor)) throw new Error("provedor desconhecido: use opencode-go, deepseek ou anthropic");
  const chave = limparChave(await ler(`Chave de ${PROVEDORES[provedor]} (não aparece na tela): `));
  if (!chave) throw new Error("a chave tem caracteres que não esperava; confira e cole de novo");
  const variavel = CHAVES_MODELO[provedor];
  definirVariavel(raiz, variavel, chave);
  const modelo = salvarModelo(raiz, modeloDoConectado(lerVariaveis(raiz)));
  const servicos = ["gateway", "painel"];
  const salvo = `chave gravada no .env (${variavel}); modelo padrão: ${modelo.primary}`;
  let falharam;
  let causa = "";
  try {
    const feitos = await reiniciar(servicos);
    falharam = Array.isArray(feitos) ? feitos.filter((f) => f?.subiu === false).map((f) => f.nome) : [];
  } catch (e) {
    falharam = servicos;
    causa = `. ${e.message}`;
  }
  if (falharam.length) {
    log(salvo);
    throw new Error(`a chave está salva, mas não reiniciou: ${falharam.join(", ")}. Rode: node ops/operacao/servico.mjs reiniciar ${falharam.join(" ")}${causa}`);
  }
  log(`${salvo}; gateway e painel reiniciados`);
  return { modelo };
}

export async function principal(argv, { erro = console.error, ...dep } = {}) {
  if (argv.length !== 2 || argv[0] !== "chave") { erro(USO); return 2; }
  const provedor = argv[1];
  if (!Object.hasOwn(PROVEDORES, provedor)) { erro("provedor desconhecido: use opencode-go, deepseek ou anthropic"); erro(USO); return 2; }
  try {
    await conectarChave(provedor, dep);
    return 0;
  } catch (e) {
    if (e.codigo === "SEM_TERMINAL") {
      erro(`sem terminal: rode \`node ops/agente/modelos.mjs chave ${provedor}\` no seu terminal; a chave é pedida sem eco`);
      return SAIDA_SEM_TERMINAL;
    }
    erro(e.message);
    return e.codigo === "CANCELADO" ? SAIDA_CANCELADO : 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { idiomaDoInstalador, terminalNoIdioma } = await import("../operacao/instalar-idioma.mjs");
  const { log, erro, ler } = terminalNoIdioma(idiomaDoInstalador(raizDoWorkspace()));
  process.exitCode = await principal(process.argv.slice(2), { log, erro, ler });
}
