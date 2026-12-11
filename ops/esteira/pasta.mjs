// Pasta de cada card. O trabalho acontece em estado/esteira/<numero>/ (fora do git); as decisões e a spec
// são publicadas no gustavo-brain, em Projects/<projeto>/esteira/<numero>-<título>/ (nunca no repo do card).
// Os comandos de checagem e preparo moram no INSTRUCOES.md do projeto. `sincronizar` é o commit do brain
// ({ raiz, mensagem, apenas }), injetado para os testes não tocarem num git de verdade.
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { slugDoNome } from "../agente/agentes.mjs";
import { pastaEsteira } from "../comum/caminhos.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { evento, mudar, vencidosParaLimpar } from "./cards.mjs";
import { conferirDesign } from "./etapas.mjs";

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

// Navegador da etapa de QA (Chromium próprio): os prints ficam (o painel e a PR mostram); o perfil é temporário,
// apagado pelo rodarEtapa no fim da etapa. Só os caminhos: quem roda a etapa cria as pastas.
export function pastasDoNavegador(raiz, numero) {
  const base = join(pastaEsteira(raiz), String(exigirNumero(numero)));
  return { saida: join(base, "prints"), perfil: join(base, "navegador-perfil") };
}

// Perfil que sobrou de uma etapa interrompida (deploy, queda do painel): o recuperar apaga antes de retomar o card.
export function apagarPerfilQueSobrou(raiz, numero) {
  const { perfil } = pastasDoNavegador(raiz, numero);
  if (!existsSync(perfil)) return false;
  rmSync(perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return true;
}

export const pastaNoBrain = (card) => `Projects/${exigirProjeto(card.projeto)}/esteira/${exigirNumero(card.numero)}-${slugDoNome(card.titulo)}`;

const commit = (r) => (r?.status === "ocupado" ? "pendente" : r?.status === "limpo" ? "sem-mudanca" : "feito");

// `pulados`: o design.html que o Design não aceitaria (reescrito depois por outra etapa) fica fora do brain, com o motivo.
export async function publicar(raiz, card, { sincronizar, tentativas = 3, pausaMs = 2000 }) {
  const origem = join(pastaEsteira(raiz), String(exigirNumero(card.numero)));
  const rel = pastaNoBrain(card);
  const caminhos = [], pulados = [];
  for (const nome of ARQUIVOS) {
    const de = join(origem, nome);
    if (!existsSync(de)) continue;
    if (nome === "design.html") {
      const d = conferirDesign(de);
      if (!d.ok) { pulados.push({ arquivo: nome, motivo: d.motivo }); continue; }
    }
    gravarAtomico(join(raiz, rel, nome), readFileSync(de));
    caminhos.push(`${rel}/${nome}`);
  }
  if (!caminhos.length) return { commit: "sem-mudanca", pulados };
  let r;
  for (let i = 0; i < tentativas; i++) {
    if (i > 0) await dormir(pausaMs);
    r = await sincronizar({ raiz, mensagem: `Update card ${card.numero} decisions and spec`, apenas: caminhos });
    if (r?.status !== "ocupado") break;
  }
  return { commit: commit(r), pulados };
}

const LINHA = (campo) => new RegExp(`^${campo}:[ \\t]*\`(.*)\`[ \\t]*$`, "m");
const arquivoInstrucoes = (raiz, projeto) => join(raiz, "Projects", exigirProjeto(projeto), "INSTRUCOES.md");

export function lerComandos(raiz, projeto) {
  let texto = "";
  try { texto = readFileSync(arquivoInstrucoes(raiz, projeto), "utf8"); } catch { /* sem arquivo: tudo vazio */ }
  return { checagem: texto.match(LINHA("Checagem"))?.[1] ?? "", preparo: texto.match(LINHA("Preparo"))?.[1] ?? "" };
}

export async function gravarComandos(raiz, projeto, repo, { checagem, preparo }, { sincronizar }) {
  for (const c of [checagem, preparo, repo]) if (/[\r\n]/.test(String(c ?? ""))) throw new Error("comando e repo precisam caber numa linha");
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

const real = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };

export async function limpar(raiz, banco, agora, { sincronizar }) {
  const base = real(pastaEsteira(raiz));
  let apagados = 0;
  const removidos = [];
  for (const card of await vencidosParaLimpar(banco, agora)) {
    try {
      exigirProjeto(card.projeto);
      const numero = exigirNumero(card.numero);
      const baseBrain = real(join(raiz, "Projects", card.projeto, "esteira"));
      const trabalho = join(base, String(numero));
      // Só apaga dentro de Projects/<projeto>/esteira/ e de estado/esteira/ (caminhos reais).
      const alvos = [];
      let nomes = [];
      try { nomes = readdirSync(baseBrain); } catch { /* sem pasta */ }
      for (const n of nomes) if (n.startsWith(`${numero}-`) && dentro(baseBrain, join(baseBrain, n))) alvos.push(n);
      if (!dentro(base, trabalho)) throw new Error("pasta de trabalho fora de estado/esteira");
      for (const n of alvos) {
        rmSync(join(baseBrain, n), { recursive: true, force: true });
        removidos.push(`Projects/${card.projeto}/esteira/${n}/`);
      }
      rmSync(trabalho, { recursive: true, force: true });
      await evento(banco, card.numero, "limpo", { brain: alvos });
      await mudar(banco, card.numero, { limpoEm: agora });
      apagados++;
    } catch (e) {
      console.warn(`limpeza do card ${card.numero} falhou: ${e.message}`);
      await evento(banco, card.numero, "erro", { limpeza: e.message }).catch(() => {});
      await mudar(banco, card.numero, { limpoEm: agora }).catch(() => {});
    }
  }
  if (removidos.length) await sincronizar({ raiz, mensagem: "Remove pipeline folders of finished cards", apenas: removidos });
  return { apagados };
}
