// Pasta de cada card. O trabalho acontece em estado/esteira/<numero>/ (fora do git); as decisões e a spec
// são publicadas no gustavo-brain, em Projects/<projeto>/esteira/<numero>-<título>/ (nunca no repo do card).
// Os comandos de checagem e preparo moram no INSTRUCOES.md do projeto. `sincronizar` é o commit do brain
// ({ raiz, mensagem, apenas }), injetado para os testes não tocarem num git de verdade.
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { slugDoNome } from "../agente/agentes.mjs";
import { pastaEsteira } from "../comum/caminhos.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { evento, mudar, vencidosParaLimpar } from "./cards.mjs";

const ARQUIVOS = ["decisoes.md", "spec.md", "design.html"];
const PROJETO_VALIDO = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

function exigirProjeto(projeto) {
  if (typeof projeto !== "string" || !PROJETO_VALIDO.test(projeto) || projeto.includes("..")) throw new Error(`projeto inválido: ${projeto}`);
  return projeto;
}
function exigirNumero(numero) {
  if (!Number.isInteger(Number(numero)) || Number(numero) <= 0) throw new Error(`número de card inválido: ${numero}`);
  return Number(numero);
}
const dentro = (base, alvo) => { const r = relative(resolve(base), resolve(alvo)); return r !== "" && r !== ".." && !r.startsWith(`..${sep}`) && !isAbsolute(r); };

export function pastaDeTrabalho(raiz, numero) {
  const pasta = join(pastaEsteira(raiz), String(exigirNumero(numero)));
  mkdirSync(pasta, { recursive: true });
  return pasta;
}

export const pastaNoBrain = (card) => `Projects/${exigirProjeto(card.projeto)}/esteira/${exigirNumero(card.numero)}-${slugDoNome(card.titulo)}`;

const commit = (r) => (r?.status === "ocupado" ? "pendente" : r?.status === "limpo" ? "sem-mudanca" : "feito");

export async function publicar(raiz, card, { sincronizar, tentativas = 3, pausaMs = 2000 }) {
  const origem = join(pastaEsteira(raiz), String(exigirNumero(card.numero)));
  const rel = pastaNoBrain(card);
  const caminhos = [];
  for (const nome of ARQUIVOS) {
    const de = join(origem, nome);
    if (!existsSync(de)) continue;
    gravarAtomico(join(raiz, rel, nome), readFileSync(de));
    caminhos.push(`${rel}/${nome}`);
  }
  if (!caminhos.length) return { commit: "sem-mudanca" };
  let r;
  for (let i = 0; i < tentativas; i++) {
    if (i > 0) await dormir(pausaMs);
    r = await sincronizar({ raiz, mensagem: `Update card ${card.numero} decisions and spec`, apenas: caminhos });
    if (r?.status !== "ocupado") break;
  }
  return { commit: commit(r) };
}

const LINHA = (campo) => new RegExp(`^${campo}:[ \\t]*\`(.*)\`[ \\t]*$`, "m");
const arquivoInstrucoes = (raiz, projeto) => join(raiz, "Projects", exigirProjeto(projeto), "INSTRUCOES.md");

export function lerComandos(raiz, projeto) {
  let texto = "";
  try { texto = readFileSync(arquivoInstrucoes(raiz, projeto), "utf8"); } catch { /* sem arquivo: tudo vazio */ }
  return { checagem: texto.match(LINHA("Checagem"))?.[1] ?? "", preparo: texto.match(LINHA("Preparo"))?.[1] ?? "" };
}

export async function gravarComandos(raiz, projeto, repo, { checagem, preparo }, { sincronizar }) {
  for (const c of [checagem, preparo]) if (/[\r\n]/.test(String(c ?? ""))) throw new Error("o comando precisa caber numa linha");
  const arquivo = arquivoInstrucoes(raiz, projeto);
  const linhas = { Checagem: `Checagem: \`${checagem ?? ""}\``, Preparo: `Preparo: \`${preparo ?? ""}\`` };
  let texto;
  if (!existsSync(arquivo)) {
    texto = `# ${projeto}\n\nRepo: ${repo}\n${linhas.Checagem}\n${linhas.Preparo}\n`;
  } else {
    texto = readFileSync(arquivo, "utf8");
    for (const [campo, linha] of Object.entries(linhas)) {
      const re = new RegExp(`^${campo}:.*$`, "m");
      texto = re.test(texto) ? texto.replace(re, () => linha) : `${texto.replace(/\s*$/, "")}\n${linha}\n`;
    }
  }
  gravarAtomico(arquivo, texto);
  return sincronizar({ raiz, mensagem: `Set check commands for ${projeto}`, apenas: [`Projects/${projeto}/INSTRUCOES.md`] });
}

export async function limpar(raiz, banco, agora, { sincronizar }) {
  const base = pastaEsteira(raiz);
  let apagados = 0;
  const removidos = [];
  for (const card of await vencidosParaLimpar(banco, agora)) {
    const rel = pastaNoBrain(card);
    const noBrain = join(raiz, rel);
    const trabalho = join(base, String(card.numero));
    // Só apaga dentro de Projects/<projeto>/esteira/ e de estado/esteira/.
    if (!dentro(join(raiz, "Projects", card.projeto, "esteira"), noBrain) || !dentro(base, trabalho)) continue;
    if (existsSync(noBrain)) { rmSync(noBrain, { recursive: true, force: true }); removidos.push(`${rel}/`); }
    rmSync(trabalho, { recursive: true, force: true });
    await evento(banco, card.numero, "limpo", { brain: rel });
    await mudar(banco, card.numero, { limpoEm: agora });
    apagados++;
  }
  if (removidos.length) await sincronizar({ raiz, mensagem: "Remove pipeline folders of finished cards", apenas: removidos });
  return { apagados };
}
