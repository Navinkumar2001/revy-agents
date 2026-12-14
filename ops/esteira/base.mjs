// Checagem contra a base: teste que já falha na main não devolve o card ao Dev.
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const git = promisify(execFile);
const cache = new Map();

// Nomes dos testes que falharam: `not ok N - nome` (TAP) e `✖ nome (12ms)` (spec). Sem duplicata, na ordem.
export function testesQueFalharam(saida) {
  const nomes = [];
  for (const linha of String(saida ?? "").split(/\r?\n/)) {
    const t = linha.trim();
    const m = /^not ok \d+ - (.+)$/.exec(t) ?? /^✖ (.+?)(?: \(\d+(?:\.\d+)?m?s\))?$/.exec(t);
    const nome = m?.[1]?.trim();
    if (nome && !nomes.includes(nome)) nomes.push(nome);
  }
  return nomes;
}

// A base falhou e tudo que falhou no card já falhava nela. Sem nomes nos dois lados, compara a assinatura.
export function falhaSoDaBase(card, base) {
  if (!base || base.ok !== false) return false;
  const doCard = testesQueFalharam(card?.saida);
  const daBase = testesQueFalharam(base.saida);
  if (doCard.length && daBase.length) return doCard.every((n) => daBase.includes(n));
  if (doCard.length || daBase.length) return false;
  return Boolean(card?.assinatura) && card.assinatura === base.assinatura;
}

// Tira do comando os `*.test.mjs` que não existem na base (teste novo do card).
function comandoDaBase(comando, pasta) {
  return String(comando).split(/(\s+)/).filter((p) => !/\.test\.mjs$/.test(p) || existsSync(join(pasta, p))).join("").replace(/\s+$/, "");
}

export async function rodarNaBase({ repoDir, ref, comando, preparo, sinal, rodar }) {
  let pasta = null;
  try {
    const sha = (await git("git", ["rev-parse", ref], { cwd: repoDir })).stdout.trim();
    const chave = `${sha}|${comando}`;
    if (cache.has(chave)) return cache.get(chave);
    pasta = join(mkdtempSync(join(tmpdir(), "base-")), "wt");
    await git("git", ["worktree", "add", "--detach", pasta, sha], { cwd: repoDir });
    const r = await rodar({ cwd: pasta, preparo, checagem: comandoDaBase(comando, pasta), sinal });
    const base = { ok: r.ok, saida: r.saida, assinatura: r.assinatura };
    if (!sinal?.aborted) cache.set(chave, base);
    return base;
  } catch {
    return null;
  } finally {
    if (pasta) {
      await git("git", ["worktree", "remove", "--force", pasta], { cwd: repoDir }).catch(() => {});
      try { rmSync(join(pasta, ".."), { recursive: true, force: true }); } catch { /* já foi */ }
    }
  }
}
