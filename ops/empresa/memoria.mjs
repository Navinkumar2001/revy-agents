// Memória que envelhece (spec do agente da empresa, seção 5). Cada fato de MEMORY.md (empresa,
// Spaces/, Projects/) tem a data da última confirmação: "(conf. AAAA-MM-DD)" no fim da linha.
// Linha sem "(conf. ...)" vale como confirmada no dia do último commit que a tocou (git blame);
// sem git, vale a data que abre a linha. A data que abre a linha ("- AAAA-MM-DD: fato", que o lint
// exige) é a de quando o fato entrou e não muda: só o "(conf. ...)" é renovado.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { erro, gravarAtomico } from "../comum/util.mjs";
import { escreverFato, fatosDe, lerFato, UNICOS } from "./fatos.mjs";

export const PRAZO_DIAS = 60;
const DIA_MS = 24 * 60 * 60 * 1000;
const CONF = /\s*\(conf\. (\d{4}-\d{2}-\d{2})\)\s*$/;
const DATA_DA_LINHA = /^- (\d{4}-\d{2}-\d{2}): \S/;
const FUSO = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });

export const diaDe = (ms) => FUSO.format(new Date(ms));
export const ehMemoria = (rel) => rel === "MEMORY.md" || /^(Spaces|Projects)\/[^/]+\/MEMORY\.md$/.test(rel);

export const comConf = (linha, dia) => `${linha.replace(CONF, "")} (conf. ${dia})`;

// O dia do commit de cada linha (índice 0 = linha 1). Arquivo fora do git ou git ausente: null.
export function blameDasLinhas(raiz, rel) {
  try {
    const saida = execFileSync("git", ["blame", "--line-porcelain", "--", rel], { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 16 * 1024 * 1024 });
    return saida.split(/\r?\n/).filter((l) => l.startsWith("committer-time ")).map((l) => diaDe(Number(l.slice(15)) * 1000));
  } catch {
    return null;
  }
}

function arquivosDeMemoria(raiz) {
  const achados = existsSync(join(raiz, "MEMORY.md")) ? ["MEMORY.md"] : [];
  for (const pasta of ["Spaces", "Projects"]) {
    if (!existsSync(join(raiz, pasta))) continue;
    for (const e of readdirSync(join(raiz, pasta), { withFileTypes: true })) {
      if (e.isDirectory() && existsSync(join(raiz, pasta, e.name, "MEMORY.md"))) achados.push(`${pasta}/${e.name}/MEMORY.md`);
    }
  }
  return achados;
}

// Todos os fatos ("- AAAA-MM-DD: ...") com o dia da última confirmação.
// `blame(rel)` pode ser trocado nos testes.
export function fatosComConfirmacao(raiz, { blame = (rel) => blameDasLinhas(raiz, rel) } = {}) {
  const fatos = [];
  for (const rel of arquivosDeMemoria(raiz)) {
    const linhas = readFileSync(join(raiz, rel), "utf8").split(/\r?\n/);
    let datas;
    linhas.forEach((texto, i) => {
      const m = DATA_DA_LINHA.exec(texto);
      if (!m) return;
      let confirmadoEm = CONF.exec(texto)?.[1];
      if (!confirmadoEm) {
        datas ??= blame(rel) ?? [];
        confirmadoEm = datas[i] ?? m[1];
      }
      fatos.push({ rel, linha: i + 1, texto, confirmadoEm });
    });
  }
  return fatos;
}

export function vencidos(raiz, agora = Date.now(), { prazoDias = PRAZO_DIAS, blame } = {}) {
  const limite = Date.parse(diaDe(agora)) - prazoDias * DIA_MS;
  return fatosComConfirmacao(raiz, blame ? { blame } : undefined).filter((f) => Date.parse(f.confirmadoEm) < limite);
}

// Trocam ou tiram uma linha pelo texto exato. Linha que mudou desde a proposta: null.
function mexer(conteudo, texto, fazer) {
  const linhas = conteudo.split("\n");
  const i = linhas.findIndex((l) => l.replace(/\r$/, "") === texto);
  if (i < 0) return null;
  const novo = fazer(linhas[i].replace(/\r$/, ""));
  if (novo === null) linhas.splice(i, 1); else linhas[i] = novo;
  return linhas.join("\n");
}
export const renovarLinha = (conteudo, texto, dia) => mexer(conteudo, texto, (l) => comConf(l, dia));
export const removerLinha = (conteudo, texto) => mexer(conteudo, texto, () => null);

// Fato tipado (ver fatos.mjs): gravar acrescenta no fim; agir (conferir, resolver, adiar, apagar) reescreve a linha no lugar.
const lerArquivo = (raiz, caminho) => { const abs = join(raiz, caminho); return existsSync(abs) ? readFileSync(abs, "utf8") : ""; };
const maisDias = (dia, n) => new Date(Date.parse(dia) + n * DIA_MS).toISOString().slice(0, 10);

// MEMORY.md com fim de linha CRLF: lerFato não lê linha terminada em CR, então o texto é normalizado antes.
export const fatosDoArquivo = (raiz, caminho) => fatosDe(lerArquivo(raiz, caminho).split(/\r?\n/).join("\n"));

// Tipo único (responsável, etapa, contrato): o vivo anterior ganha "substituído <hoje>".
export function gravarFato(raiz, caminho, fato, { hoje }) {
  const f = { data: hoje, ...fato };
  const linhas = lerArquivo(raiz, caminho).split(/\r?\n/);
  if (linhas.at(-1) === "") linhas.pop();
  if (UNICOS.includes(f.tipo)) {
    linhas.forEach((l, i) => {
      const v = lerFato(l);
      if (v && v.tipo === f.tipo && !v.substituido && !v.resolvido) linhas[i] = escreverFato({ ...v, substituido: hoje });
    });
  }
  const linha = escreverFato(f);
  gravarAtomico(join(raiz, caminho), [...linhas, linha].join("\n") + "\n");
  return { mexidos: [caminho], linha };
}

const ACOES = ["conferir", "resolver", "adiar", "apagar"];
export function agirFato(raiz, caminho, { linha, acao }, { hoje }) {
  const linhas = lerArquivo(raiz, caminho).split("\n");
  const i = linhas.findIndex((l) => l.replace(/\r$/, "") === linha);
  if (i < 0) throw erro(409, "a linha mudou ou não existe mais");
  if (!ACOES.includes(acao)) throw erro(400, `ação desconhecida: ${acao}`);
  if (acao === "apagar") linhas.splice(i, 1);
  else {
    const f = lerFato(linha);
    if (!f) throw erro(409, "a linha não é um fato");
    // Nota (linha sem tipo): conferir renova o "(conf. ...)", como o "ainda vale?"; em fato tipado só tira o "não conferido".
    if (acao === "conferir" && f.tipo === "nota") linhas[i] = comConf(linha, hoje);
    else {
      if (acao === "conferir") f.conferido = true;
      else if (acao === "resolver") f.resolvido = hoje;
      else f.ate = maisDias(hoje, 7);
      linhas[i] = escreverFato(f);
    }
  }
  gravarAtomico(join(raiz, caminho), linhas.join("\n"));
  return { mexidos: [caminho] };
}
