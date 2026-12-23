// Checagem contra a base: teste que já falha na main não devolve o card ao Dev.
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { falhaDaLinha } from "./ferramentas.mjs";

const git = promisify(execFile);
const cache = new Map();
const TEMPO_ESGOTADO = "tempo esgotado";
// A checagem não chegou ao fim (o teto de tempo, ou o sistema a matou por memória): a saída parcial não prova nada.
const naoTerminou = (r) => r?.assinatura === TEMPO_ESGOTADO || r?.semMemoria === true;
export const TETO_DA_BASE_MS = 10 * 60_000;
const TETO_DO_FETCH_MS = 60_000;
const ARQUIVO_DE_TESTE = /\.test\.[cm]?js$/;
// Resultados por arquivo de teste guardados no máximo: cada um leva até 8 kB de saída.
const MAX_NO_CACHE = 300;

// O mesmo arquivo de teste visto de duas pastas (o worktree do card e o da base): o caminho relativo igual, um terminando no
// outro (absoluto e relativo) ou, os dois absolutos, a pasta e o nome iguais.
const barras = (f) => String(f).replace(/\\/g, "/");
export function mesmoArquivo(a, b) {
  if (!a || !b) return true;
  const x = barras(a), y = barras(b);
  if (x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`)) return true;
  const fim = (f) => f.split("/").slice(-2).join("/");
  return fim(x) === fim(y);
}

// Falhas da saída do `node --test`: `{ arquivo, nome }`. TAP: `not ok N - nome`, com o arquivo do `# Subtest: <arquivo>` de
// topo quando há; spec: `✖ nome (12ms)`, com o arquivo da linha `test at <arquivo>:l:c` do resumo. Sem duplicata.
// pytest, go, cargo, vitest e jest: falhaDaLinha (ferramentas.mjs).
function falhasBrutas(saida) {
  const itens = [];
  let arquivo = null;
  for (const linha of String(saida ?? "").split(/\r?\n/)) {
    const sub = /^# Subtest: (\S+\.[cm]?js)\s*$/.exec(linha);
    if (sub) { arquivo = sub[1]; continue; }
    const em = /^test at (.+?):\d+:\d+\s*$/.exec(linha.trim());
    if (em) { arquivo = em[1]; continue; }
    const t = linha.trim();
    const m = /^not ok \d+ - (.+)$/.exec(t) ?? /^✖ (.+?)(?: \(\d+(?:\.\d+)?m?s\))?$/.exec(t);
    const nome = m?.[1]?.trim();
    if (nome && !/^failing tests:?$/.test(nome)) itens.push({ arquivo, nome });
    const outra = nome ? null : falhaDaLinha(t);
    if (outra?.nome) itens.push(outra);
  }
  const comArquivo = new Set(itens.filter((i) => i.arquivo).map((i) => i.nome));
  const vistos = new Set();
  return itens.filter((i) => {
    if (!i.arquivo && comArquivo.has(i.nome)) return false;
    const k = `${i.arquivo ?? ""}|${i.nome}`;
    return vistos.has(k) ? false : (vistos.add(k), true);
  });
}
// Sem a linha do arquivo inteiro (`not ok 1 - a.test.mjs` do TAP) quando há falha de teste dentro dele: ela só repete as de
// dentro. Arquivo que falha sem nenhum teste dentro (não carregou) fica.
export function falhasDaSaida(saida) {
  const itens = falhasBrutas(saida);
  return itens.filter((i) => !ARQUIVO_DE_TESTE.test(i.nome) || !itens.some((o) => o !== i && !ARQUIVO_DE_TESTE.test(o.nome) && o.arquivo && mesmoArquivo(o.arquivo, i.nome)));
}

export function testesQueFalharam(saida) {
  return [...new Set(falhasDaSaida(saida).map((i) => i.nome))];
}

const resumoDeFalhas = (saida) => {
  const m = /^(?:#|ℹ) fail (\d+)\s*$/m.exec(String(saida ?? ""));
  return m ? Number(m[1]) : null;
};

// A base falhou e tudo que falhou no card já falhava nela, pelo nome do teste (e o arquivo, quando os dois lados o dizem). Só
// vale com nomes de teste: sem eles, falha do preparo, crash, saída incompleta ou "tempo esgotado" não é desculpada (a base que
// estoura o teto nem chega aqui: vira null). `linhasDeFalha`: as linhas de falha da saída inteira (a `saida` guarda só o fim).
export function falhaSoDaBase(card, base) {
  if (!base || base.ok !== false) return false;
  if (naoTerminou(card) || card?.fase === "preparo" || base.fase === "preparo") return false;
  const doTexto = (r) => r?.linhasDeFalha ?? r?.saida;
  const doCard = falhasDaSaida(doTexto(card));
  const daBase = falhasDaSaida(doTexto(base));
  if (!doCard.length || !daBase.length) return false;
  if (doCard.some((i) => ARQUIVO_DE_TESTE.test(i.nome)) || String(doTexto(card)).split(/\r?\n/).some((l) => falhaDaLinha(l)?.inteiro)) return false; // o arquivo inteiro quebrou
  const n = resumoDeFalhas(doTexto(card));
  if (n != null && n > falhasBrutas(doTexto(card)).length) return false;
  return doCard.every((c) => daBase.some((b) => b.nome === c.nome && mesmoArquivo(b.arquivo, c.arquivo)));
}

// Os arquivos de teste do comando em que o card teve falha, como o comando os escreve. Vazio: o comando não é `node --test`
// com arquivos, ou nenhuma falha diz o arquivo.
export function arquivosQueFalharam(saida, comando) {
  const doComando = String(comando ?? "").split(/\s+/).filter((p) => ARQUIVO_DE_TESTE.test(p));
  if (!/^node --test\b/.test(String(comando ?? "").trim()) || !doComando.length) return [];
  const falhas = falhasDaSaida(saida);
  return doComando.filter((a) => falhas.some((f) => (f.arquivo && mesmoArquivo(f.arquivo, a)) || (ARQUIVO_DE_TESTE.test(f.nome) && mesmoArquivo(f.nome, a))));
}

// Teste que falha às vezes: poucos testes caíram (até MAX_PARA_REPETIR), todos com nome e arquivo. Devolve o comando que roda só
// eles, ou null quando a falha é outra coisa (arquivo que não carrega, crash, muitas falhas, saída incompleta): essa não se repete.
// O nome vai no filtro com letras, números e espaços; o resto vira `.`, que casa com qualquer caractere e não diz nada ao shell.
export const MAX_PARA_REPETIR = 3;
export function comandoParaRepetir(r) {
  if (r?.ok !== false || r.fase === "preparo" || r.interrompida || naoTerminou(r)) return null;
  const texto = r.linhasDeFalha ?? r.saida, falhas = falhasDaSaida(texto);
  if (!falhas.length || falhas.length > MAX_PARA_REPETIR || falhas.some((f) => !f.arquivo || ARQUIVO_DE_TESTE.test(f.nome))) return null;
  const n = resumoDeFalhas(texto);
  if (n == null || n > falhasBrutas(texto).length) return null;
  const arquivos = arquivosQueFalharam(texto, r.comando);
  if (!falhas.every((f) => arquivos.some((a) => mesmoArquivo(f.arquivo, a)))) return null;
  const nomes = [...new Set(falhas.map((f) => f.nome))];
  const filtro = nomes.map((nome) => `^${nome.replace(/[^\p{L}\p{N} ]/gu, ".")}$`).join("|");
  return { comando: `node --test --test-name-pattern="${filtro}" ${arquivos.join(" ")}`, nomes };
}
// Passou na repetição: verde e com cada teste que tinha caído na saída, como passado. O filtro que não acha nenhum teste também
// sai verde (o node conta o arquivo), e isso não é prova.
export function passouNaRepeticao(r, nomes) {
  if (r?.ok !== true || !nomes?.length) return false;
  const passaram = new Set();
  for (const linha of String(r.saida ?? "").split(/\r?\n/)) {
    const m = /^ok \d+ - (.+)$/.exec(linha.trim()) ?? /^✔ (.+?)(?: \(\d+(?:\.\d+)?m?s\))?$/.exec(linha.trim());
    if (m) passaram.add(m[1].trim());
  }
  return nomes.every((n) => passaram.has(n));
}

// Tira do comando os `*.test.mjs` que não existem na base (teste novo do card). Sem nenhum arquivo de teste sobrando, null:
// `node --test` sem argumento rodaria a suíte inteira.
function comandoDaBase(comando, pasta) {
  const partes = String(comando).split(/(\s+)/);
  const tinha = partes.some((p) => ARQUIVO_DE_TESTE.test(p));
  const ficou = partes.filter((p) => !ARQUIVO_DE_TESTE.test(p) || existsSync(join(pasta, p)));
  if (tinha && !ficou.some((p) => ARQUIVO_DE_TESTE.test(p))) return null;
  return ficou.join("").replace(/\s+$/, "");
}

// A execução é compartilhada entre cards: leva o sinal dela (`sinal`), que só aborta quando nenhum card espera mais (esperar).
async function montarEMedir({ repoDir, sha, comando, preparo, rodar, sinal }) {
  let pasta = null;
  try {
    pasta = join(mkdtempSync(join(tmpdir(), "base-")), "wt");
    await git("git", ["worktree", "add", "--detach", pasta, sha], { cwd: repoDir });
    const da = comandoDaBase(comando, pasta);
    if (da == null || sinal?.aborted) return null;
    const r = await rodar({ cwd: pasta, preparo, checagem: da, tempoMs: TETO_DA_BASE_MS, sinal });
    if (sinal?.aborted) return null; // parada: não é resultado, não fica no cache
    if (naoTerminou(r)) return null; // sem resultado, sem desculpa
    return { ok: r.ok, saida: r.saida, assinatura: r.assinatura, fase: r.fase, ...(r.linhasDeFalha && { linhasDeFalha: r.linhasDeFalha }) };
  } catch {
    return null;
  } finally {
    if (pasta) await tirarWorktree(repoDir, pasta);
  }
}

async function tirarWorktree(repoDir, pasta) {
  await git("git", ["worktree", "remove", "--force", pasta], { cwd: repoDir }).catch(() => {});
  try { rmSync(join(pasta, ".."), { recursive: true, force: true }); } catch { /* já foi */ }
}

// Cada arquivo de teste sozinho na base, um depois do outro, numa worktree só; o preparo roda uma vez. Devolve, por arquivo, o
// resultado, `{ ausente: true }` (o arquivo não existe na base) ou nada (não rodou: erro, teto, preparo quebrado antes dele).
async function medirArquivos({ repoDir, sha, prefixo, arquivos, preparo, rodar, sinal }) {
  const medidos = new Map();
  let pasta = null;
  try {
    pasta = join(mkdtempSync(join(tmpdir(), "base-")), "wt");
    await git("git", ["worktree", "add", "--detach", pasta, sha], { cwd: repoDir });
    const fim = Date.now() + TETO_DA_BASE_MS;
    let preparado = !preparo;
    for (const arquivo of arquivos) {
      if (!existsSync(join(pasta, arquivo))) { medidos.set(arquivo, { ausente: true }); continue; }
      const tempoMs = fim - Date.now();
      if (tempoMs <= 0 || sinal?.aborted) break;
      const r = await rodar({ cwd: pasta, preparo: preparado ? "" : preparo, checagem: `${prefixo} ${arquivo}`, tempoMs, sinal });
      if (sinal?.aborted || naoTerminou(r)) break;
      medidos.set(arquivo, { ok: r.ok, saida: r.saida, fase: r.fase, ...(r.linhasDeFalha && { linhasDeFalha: r.linhasDeFalha }) });
      if (r.fase === "preparo") break;
      preparado = true;
    }
  } catch { /* o que não mediu fica sem resultado */ }
  finally { if (pasta) await tirarWorktree(repoDir, pasta); }
  return medidos;
}

// Os resultados por arquivo viram um só, como o do comando inteiro. Algum sem resultado, ou nenhum que exista na base: null.
function juntar(resultados) {
  if (resultados.some((r) => r == null)) return null;
  const presentes = resultados.filter((r) => !r.ausente);
  if (!presentes.length) return null;
  const texto = (r) => r.linhasDeFalha ?? r.saida ?? "";
  return {
    ok: presentes.every((r) => r.ok),
    saida: presentes.map((r) => r.saida ?? "").join("\n"),
    linhasDeFalha: presentes.map(texto).join("\n"),
    fase: presentes.some((r) => r.fase === "preparo") ? "preparo" : "checagem",
  };
}

// Cada execução compartilhada (a promessa do cache) -> { parar, esperando }: quantos cards com sinal ainda a esperam. Quem espera
// sem sinal conta para sempre. O último que desiste (Parar, cancelar) aborta a execução: a árvore dos testes morre e a worktree
// da base sai (21 dez 2026: a base seguiu 20 min, 600 MB, depois de ninguém mais querer o resultado).
const execucoes = new WeakMap();
function compartilhar(fazer) {
  const parar = new AbortController();
  const p = fazer(parar.signal);
  execucoes.set(p, { parar, esperando: 0 });
  return p;
}
function esperar(promessas, sinal) {
  const regs = [...new Set(promessas.map((p) => execucoes.get(p)).filter(Boolean))];
  for (const r of regs) r.esperando += 1;
  if (!sinal) return;
  const desistir = () => {
    for (const r of regs) {
      if (--r.esperando > 0) continue;
      r.parar.abort();
      // Já sai do cache: quem falhar logo depois roda a base de novo, em vez de receber o null da que está parando.
      for (const [chave, p] of cache) if (execucoes.get(p) === r) cache.delete(chave);
    }
  };
  if (sinal.aborted) desistir(); else sinal.addEventListener("abort", desistir, { once: true });
}

const guardar = (chave, p) => {
  cache.set(chave, p);
  // Resultado nulo (cancelado, estourou) não fica; o mais velho sai quando o cache enche.
  p.then((r) => { if (r == null) cache.delete(chave); }, () => cache.delete(chave));
  while (cache.size > MAX_NO_CACHE) cache.delete(cache.keys().next().value);
};

// `buscar`: faz o `git fetch origin <branch>` do `ref` (origin/<branch padrão>) antes (teto de 60 s, respeita o `sinal`). `arquivos`: os arquivos de teste em que o
// card falhou (arquivosQueFalharam); com eles, num `node --test`, a base roda só esses, um por vez, e guarda o resultado de cada
// um por commit da base enquanto o processo vive: a mesma falha velha não roda de novo a cada volta.
export async function rodarNaBase({ repoDir, ref, comando, preparo, sinal, rodar, buscar = false, arquivos = [] }) {
  let sha;
  try {
    if (buscar) await git("git", ["fetch", "origin", ref.replace(/^origin\//, "")], { cwd: repoDir, timeout: TETO_DO_FETCH_MS, ...(sinal && { signal: sinal }) }).catch(() => {});
    sha = (await git("git", ["rev-parse", ref], { cwd: repoDir })).stdout.trim();
  } catch { return null; }
  if (sinal?.aborted) return null;
  // Duas falhas iguais ao mesmo tempo esperam a mesma execução.
  let execucao;
  const prefixo = String(comando).split(/\s+/).filter((p) => !ARQUIVO_DE_TESTE.test(p)).join(" ");
  if (arquivos.length && /^node --test\b/.test(prefixo)) {
    const chaveDe = (a) => `${sha}|${preparo ?? ""}|${prefixo}|${a}`;
    const faltam = arquivos.filter((a) => !cache.has(chaveDe(a)));
    if (faltam.length) {
      const parar = new AbortController();
      const lote = medirArquivos({ repoDir, sha, prefixo, arquivos: faltam, preparo, rodar, sinal: parar.signal });
      const reg = { parar, esperando: 0 };
      for (const a of faltam) { const p = lote.then((m) => m.get(a) ?? null); execucoes.set(p, reg); guardar(chaveDe(a), p); }
    }
    const daqui = arquivos.map((a) => cache.get(chaveDe(a)) ?? null);
    esperar(daqui.filter(Boolean), sinal);
    execucao = Promise.all(daqui).then(juntar, () => null);
  } else {
    const chave = `${sha}|${comando}`;
    if (!cache.has(chave)) guardar(chave, compartilhar((s) => montarEMedir({ repoDir, sha, comando, preparo, rodar, sinal: s })));
    execucao = cache.get(chave);
    esperar([execucao], sinal);
  }
  // Cada card espera com o próprio sinal: cancelar solta só ele; a execução segue para quem ainda espera.
  if (!sinal) return execucao;
  let aoAbortar;
  const cancelado = new Promise((fim) => { aoAbortar = () => fim(null); sinal.addEventListener("abort", aoAbortar, { once: true }); });
  try { return await Promise.race([execucao, cancelado]); } finally { sinal.removeEventListener("abort", aoAbortar); }
}
