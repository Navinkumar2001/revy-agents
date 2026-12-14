// Checagem contra a base: teste que já falha na main não devolve o card ao Dev.
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const git = promisify(execFile);
const cache = new Map();
const TEMPO_ESGOTADO = "tempo esgotado";
export const TETO_DA_BASE_MS = 10 * 60_000;
const TETO_DO_FETCH_MS = 60_000;
const ARQUIVO_DE_TESTE = /\.test\.[cm]?js$/;

// Falhas da saída do `node --test`: `{ arquivo, nome }`. TAP: `not ok N - nome`, com o arquivo do `# Subtest: <arquivo>` de
// topo quando há; spec: `✖ nome (12ms)`, com o arquivo da linha `test at <arquivo>:l:c` do resumo. Sem duplicata.
export function falhasDaSaida(saida) {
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
  }
  const comArquivo = new Set(itens.filter((i) => i.arquivo).map((i) => i.nome));
  const vistos = new Set();
  return itens.filter((i) => {
    if (!i.arquivo && comArquivo.has(i.nome)) return false;
    const k = `${i.arquivo ?? ""}|${i.nome}`;
    return vistos.has(k) ? false : (vistos.add(k), true);
  });
}

export function testesQueFalharam(saida) {
  return [...new Set(falhasDaSaida(saida).map((i) => i.nome))];
}

const resumoDeFalhas = (saida) => {
  const m = /^(?:#|ℹ) fail (\d+)\s*$/m.exec(String(saida ?? ""));
  return m ? Number(m[1]) : null;
};

// A base falhou e tudo que falhou no card já falhava nela. Só vale com nomes de teste: sem eles, falha do preparo,
// crash, saída incompleta ou "tempo esgotado" não é desculpada (a base que estoura o teto nem chega aqui: vira null).
export function falhaSoDaBase(card, base) {
  if (!base || base.ok !== false) return false;
  if (card?.fase === "preparo" || base.fase === "preparo") return false;
  const doCard = falhasDaSaida(card?.saida);
  const daBase = falhasDaSaida(base.saida);
  if (!doCard.length || !daBase.length) return false;
  if (doCard.some((i) => ARQUIVO_DE_TESTE.test(i.nome))) return false; // o arquivo inteiro quebrou
  const n = resumoDeFalhas(card.saida);
  if (n != null && n > doCard.length) return false;
  return doCard.every((c) => daBase.some((b) => b.nome === c.nome && (!b.arquivo || !c.arquivo || b.arquivo === c.arquivo)));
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

// A execução é compartilhada entre cards: não leva o sinal de nenhum deles, só o teto da base.
async function montarEMedir({ repoDir, sha, comando, preparo, rodar }) {
  let pasta = null;
  try {
    pasta = join(mkdtempSync(join(tmpdir(), "base-")), "wt");
    await git("git", ["worktree", "add", "--detach", pasta, sha], { cwd: repoDir });
    const da = comandoDaBase(comando, pasta);
    if (da == null) return null;
    const r = await rodar({ cwd: pasta, preparo, checagem: da, tempoMs: TETO_DA_BASE_MS });
    if (r.assinatura === TEMPO_ESGOTADO) return null; // não terminou no teto: sem desculpa
    return { ok: r.ok, saida: r.saida, assinatura: r.assinatura, fase: r.fase };
  } catch {
    return null;
  } finally {
    if (pasta) {
      await git("git", ["worktree", "remove", "--force", pasta], { cwd: repoDir }).catch(() => {});
      try { rmSync(join(pasta, ".."), { recursive: true, force: true }); } catch { /* já foi */ }
    }
  }
}

// `buscar`: faz o `git fetch origin main` da base (teto de 60 s, respeita o `sinal`).
export async function rodarNaBase({ repoDir, ref, comando, preparo, sinal, rodar, buscar = false }) {
  let sha;
  try {
    if (buscar) await git("git", ["fetch", "origin", "main"], { cwd: repoDir, timeout: TETO_DO_FETCH_MS, ...(sinal && { signal: sinal }) }).catch(() => {});
    sha = (await git("git", ["rev-parse", ref], { cwd: repoDir })).stdout.trim();
  } catch { return null; }
  if (sinal?.aborted) return null;
  const chave = `${sha}|${comando}`;
  // Duas falhas iguais ao mesmo tempo esperam a mesma execução; resultado nulo (cancelada, estourou) não fica no cache.
  if (!cache.has(chave)) {
    const p = montarEMedir({ repoDir, sha, comando, preparo, rodar });
    cache.set(chave, p);
    p.then((r) => { if (r == null) cache.delete(chave); }, () => cache.delete(chave));
  }
  // Cada card espera com o próprio sinal: cancelar solta só ele; a execução segue para quem ainda espera.
  const execucao = cache.get(chave);
  if (!sinal) return execucao;
  let aoAbortar;
  const cancelado = new Promise((fim) => { aoAbortar = () => fim(null); sinal.addEventListener("abort", aoAbortar, { once: true }); });
  try { return await Promise.race([execucao, cancelado]); } finally { sinal.removeEventListener("abort", aoAbortar); }
}
