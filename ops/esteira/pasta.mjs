// Pasta de cada card. O trabalho acontece em estado/esteira/<numero>/ (fora do git); as decisões e a spec
// são publicadas no workspace, em Projects/<projeto>/esteira/<numero>-<título>/ (nunca no repo do card).
// Os comandos de checagem e preparo moram no INSTRUCOES.md do projeto. `sincronizar` é o commit do brain
// ({ raiz, mensagem, apenas }), injetado para os testes não tocarem num git de verdade.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { slugDoNome } from "../agente/agentes.mjs";
import { pastaEsteira } from "../comum/caminhos.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { evento, mudar, vencidosParaLimpar } from "./cards.mjs";
import { repoValido } from "./config.mjs";
import { conferirDesign } from "./etapas.mjs";
import { indexar, tirarDoIndice } from "../empresa/indices.mjs";
import { ARQUIVOS_DO_PLANO, PASTA_DOS_ANEXOS, anexosDaPasta } from "./plano.mjs";
import { comFontes } from "./ver-tela.mjs";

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

// Anexos do dono (prints, PDFs): cópias em anexos/, dentro da pasta que toda etapa já pode ler. Devolve os caminhos das cópias.
const pastaDosAnexos = (raiz, numero) => join(pastaEsteira(raiz), String(exigirNumero(numero)), PASTA_DOS_ANEXOS);
export function guardarAnexos(raiz, numero, arquivos = []) {
  if (!arquivos?.length) return [];
  const pasta = pastaDosAnexos(raiz, numero);
  mkdirSync(pasta, { recursive: true });
  return arquivos.map((de) => { const para = join(pasta, basename(de)); copyFileSync(de, para); return para; });
}
export const anexosDoCard = (raiz, numero) => anexosDaPasta(join(pastaEsteira(raiz), String(exigirNumero(numero))));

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

// Card sem projeto no brain (repo que nenhum Projects/<slug> cita): não há onde publicar.
export const pastaNoBrain = (card) => (card.projeto == null ? null : `Projects/${exigirProjeto(card.projeto)}/esteira/${exigirNumero(card.numero)}-${slugDoNome(card.titulo)}`);

const commit = (r) => (r?.status === "ocupado" ? "pendente" : r?.status === "limpo" ? "sem-mudanca" : "feito");

// `pulados`: o design.html que o Design não aceitaria (reescrito depois por outra etapa) fica fora do brain, com o motivo.
export async function publicar(raiz, card, { sincronizar, tentativas = 3, pausaMs = 2000 }) {
  const origem = join(pastaEsteira(raiz), String(exigirNumero(card.numero)));
  const rel = pastaNoBrain(card);
  if (rel === null) return { commit: "sem-projeto", pulados: [] };
  const caminhos = [], pulados = [];
  for (const nome of Object.values(ARQUIVOS_DO_PLANO)) {
    const de = join(origem, nome);
    if (!existsSync(de)) continue;
    if (nome === "design.html") {
      const d = conferirDesign(de);
      if (!d.ok) { pulados.push({ arquivo: nome, motivo: d.motivo }); continue; }
    }
    // No brain a tela é lida fora do painel: as fontes vão dentro dela.
    gravarAtomico(join(raiz, rel, nome), nome === "design.html" ? comFontes(readFileSync(de, "utf8")) : readFileSync(de));
    caminhos.push(`${rel}/${nome}`);
  }
  if (!caminhos.length) return { commit: "sem-mudanca", pulados };
  // Toda pasta do brain tem índice: sem ele a pasta do card é um erro de lint na main, que aparecia para todo agente.
  caminhos.push(...indexar(raiz, caminhos));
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

// `arquivo`: as instruções que o dono aprovou, na tarefa do chat (plano-do-dono.mjs); null é sem instruções. Sem ele, valem as do projeto.
export function lerComandos(raiz, projeto, arquivo = undefined) {
  if (projeto == null || arquivo === null) return { checagem: "", preparo: "" };
  let texto = "";
  try { texto = readFileSync(arquivo ?? arquivoInstrucoes(raiz, projeto), "utf8"); } catch { /* sem arquivo: tudo vazio */ }
  return { checagem: texto.match(LINHA("Checagem"))?.[1] ?? "", preparo: texto.match(LINHA("Preparo"))?.[1] ?? "" };
}

export function instrucoesDoProjeto(raiz, projeto) {
  if (projeto == null || typeof projeto !== "string" || !PROJETO_VALIDO.test(projeto) || projeto.includes("..")) return null;
  const arquivo = arquivoInstrucoes(raiz, projeto);
  return existsSync(arquivo) ? arquivo : null;
}

const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LINHA_REPO = /^\s*[-*]?\s*Repos?:/i;

function lerTexto(arquivo) { try { return readFileSync(arquivo, "utf8"); } catch { return ""; } }

const nomesDosProjetos = (raiz) => {
  let nomes = [];
  try { nomes = readdirSync(join(raiz, "Projects"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { /* sem Projects */ }
  return nomes.filter((n) => n.toLowerCase() !== "repos" && PROJETO_VALIDO.test(n) && !n.includes("..")).sort();
};
function citaORepo(raiz, projeto, slug) {
  const pasta = join(raiz, "Projects", projeto);
  try {
    const j = JSON.parse(lerTexto(join(pasta, "projeto.json")));
    const lista = [j?.repo, ...(Array.isArray(j?.repos) ? j.repos : [])];
    if (lista.some((r) => typeof r === "string" && r.trim().toLowerCase() === slug)) return true;
  } catch { /* sem projeto.json ou ilegível: cai no INSTRUCOES.md */ }
  const palavra = new RegExp(`(^|[\\s\`(,/])${escapar(slug)}(?=$|[\\s\`),;:]|\\.(?:\\s|$))`, "i");
  return lerTexto(join(pasta, "INSTRUCOES.md")).split(/\r?\n/).some((l) => LINHA_REPO.test(l) && palavra.test(l));
}

// Os projetos do workspace com os repos que cada um nomeia (projeto.json ou a linha Repo:/Repos:); [] no que não diz nenhum.
export function projetosComRepos(raiz) {
  return nomesDosProjetos(raiz).map((nome) => {
    const pasta = join(raiz, "Projects", nome), achados = [];
    try { const j = JSON.parse(lerTexto(join(pasta, "projeto.json"))); achados.push(j?.repo, ...(Array.isArray(j?.repos) ? j.repos : [])); } catch { /* sem projeto.json */ }
    for (const l of lerTexto(join(pasta, "INSTRUCOES.md")).split(/\r?\n/)) if (LINHA_REPO.test(l)) achados.push(...l.replace(/https?:\/\/(?:www\.)?github\.com\//gi, "").split(/[\s`(),;:]+/).map((x) => x.replace(/\.git$|\.$/i, "")));
    return { nome, repos: [...new Map(achados.map((r) => (typeof r === "string" ? repoValido(r.trim()) : null)).filter(Boolean).map((r) => [r.toLowerCase(), r])).values()] };
  });
}

// Projects/<slug> cujo projeto.json ou linha Repo:/Repos: do INSTRUCOES.md nomeia o repo. O índice Projects/repos nunca casa.
export function projetoDoRepo(raiz, slug) {
  const alvo = String(slug ?? "").trim().toLowerCase();
  if (!alvo) return { projeto: null, outros: [] };
  const achados = nomesDosProjetos(raiz).filter((n) => citaORepo(raiz, n, alvo));
  return { projeto: achados[0] ?? null, outros: achados.slice(1) };
}

const real = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };

export async function limpar(raiz, banco, agora, { sincronizar }) {
  const base = real(pastaEsteira(raiz));
  let apagados = 0;
  const removidos = [];
  for (const card of await vencidosParaLimpar(banco, agora)) {
    try {
      const semProjeto = card.projeto == null;
      if (!semProjeto) exigirProjeto(card.projeto);
      const numero = exigirNumero(card.numero);
      const baseBrain = semProjeto ? null : real(join(raiz, "Projects", card.projeto, "esteira"));
      const trabalho = join(base, String(numero));
      // Só apaga dentro de Projects/<projeto>/esteira/ e de estado/esteira/ (caminhos reais).
      const alvos = [];
      let nomes = [];
      try { if (baseBrain) nomes = readdirSync(baseBrain); } catch { /* sem pasta */ }
      for (const n of nomes) if (n.startsWith(`${numero}-`) && dentro(baseBrain, join(baseBrain, n))) alvos.push(n);
      if (!dentro(base, trabalho)) throw new Error("pasta de trabalho fora de estado/esteira");
      for (const n of alvos) {
        rmSync(join(baseBrain, n), { recursive: true, force: true });
        const rel = `Projects/${card.projeto}/esteira/${n}`, indice = tirarDoIndice(raiz, rel);
        removidos.push(`${rel}/`, ...(indice && !removidos.includes(indice) ? [indice] : []));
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
