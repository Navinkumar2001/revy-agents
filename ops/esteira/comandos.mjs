import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { spawnSync } from "node:child_process";
import { ehOBrain } from "./config.mjs";
import { lerComandos } from "./pasta.mjs";

const TESTE_PADRAO = /no test specified/i;

// Repo em que `npm test` é só `node --test`: a checagem roda os testes ligados ao que a branch mudou, não a suíte. No motor
// são 250 arquivos: estourava os 20 min e já derrubou a VPS por memória. Ligado = o teste que mudou, o que importa ou cita o
// arquivo mudado e o que tem o mesmo começo de nome (equipe.css -> equipe-layout.test.mjs). Sem teste ligado, ou sem conseguir
// comparar com a branch padrão, vale o `npm test`.
const SO_NODE_TEST = /^node --test$/;
const EH_TESTE = /\.test\.[cm]?js$/;
const CAMINHO_SEGURO = /^[\w@./-]+$/;
export const MAX_TESTES = 25;
// Arquivo citado por mais testes que isto é o centro do repo (o servidor): dele valem só os testes de mesmo nome.
const MAX_CITADO = 12;
const semFinal = (f) => basename(f).replace(/\.[^.]+$/, "");
const doGit = (cwd, args) => { const r = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 20_000, windowsHide: true }); return r.status === 0 ? r.stdout.split(/\r?\n/).filter(Boolean) : null; };
// `desde`: o commit da última checagem verde do card. Com ele, só o que mudou depois dela; fora da história do HEAD (ou sem ele),
// desde a branch padrão. null: o git não deu a comparação. []: comparou e nada liga a teste.
export function testesDaMudanca(cwd, { git = doGit, desde = null } = {}) {
  const valeODesde = typeof desde === "string" && /^[0-9a-f]{7,64}$/i.test(desde) && git(cwd, ["merge-base", "--is-ancestor", desde, "HEAD"]) !== null;
  let base = valeODesde ? desde : null;
  if (!base) {
    const padrao = git(cwd, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"])?.[0] ?? "origin/main";
    base = git(cwd, ["merge-base", "HEAD", padrao])?.[0];
  }
  const mudados = base ? git(cwd, ["diff", "--name-only", "--diff-filter=d", base]) : null;
  const testes = git(cwd, ["ls-files", "--cached", "--others", "--exclude-standard"])?.filter((f) => EH_TESTE.test(f) && CAMINHO_SEGURO.test(f) && !f.startsWith("-"));
  if (!mudados || !testes) return null;
  if (!mudados.length || !testes.length) return [];
  const mudou = new Set(mudados), codigo = mudados.filter((f) => !EH_TESTE.test(f) && /\.(?:[cm]?js|css|html|json)$/.test(f));
  const textos = new Map(testes.map((t) => { try { return [t, readFileSync(join(cwd, t), "utf8")]; } catch { return [t, ""]; } }));
  const cita = (t, f) => ["\"", "'", "`"].some((aspa) => textos.get(t).includes(`/${basename(f)}${aspa}`));
  const citados = codigo.filter((f) => testes.filter((t) => cita(t, f)).length <= MAX_CITADO);
  // Nota: 0 o teste que mudou, 1 o de mesmo nome, 2 o que só importa ou cita. O teto corta pelos de nota maior.
  const nota = (t) => {
    if (mudou.has(t)) return 0;
    const nome = basename(t).replace(EH_TESTE, "");
    if (codigo.some((f) => nome === semFinal(f) || nome.startsWith(`${semFinal(f)}-`))) return 1;
    return citados.some((f) => cita(t, f)) ? 2 : 9;
  };
  return testes.map((t) => ({ t, n: nota(t) })).filter((x) => x.n < 9).sort((a, b) => a.n - b.n || a.t.localeCompare(b.t)).slice(0, MAX_TESTES).map((x) => x.t);
}

// A resposta fica guardada por binário enquanto o processo vive: o spawnSync trava o event loop (até 10 s) e a checagem
// pergunta a cada volta do Dev. Um binário instalado depois só aparece depois de reiniciar o serviço.
const binarios = new Map();
export function binarioExiste(nome, { rodar = spawnSync } = {}) {
  if (binarios.has(nome)) return binarios.get(nome);
  let tem = false;
  try {
    const r = rodar(nome, ["--version"], { stdio: "ignore", timeout: 10000, shell: process.platform === "win32" });
    tem = !r.error && r.status === 0;
  } catch { /* sem o binário */ }
  binarios.set(nome, tem);
  return tem;
}

function lerPackage(pasta) {
  try {
    const j = JSON.parse(readFileSync(join(pasta, "package.json"), "utf8"));
    return j && typeof j === "object" && !Array.isArray(j) ? j : null;
  } catch { return null; }
}

const temMakeTest = (pasta) => {
  try { return /^test[ \t]*:/m.test(readFileSync(join(pasta, "Makefile"), "utf8")); } catch { return false; }
};

// Quantos arquivos de teste a checagem roda juntos: os de tela abrem um Chrome cada um. `ESTEIRA_TESTES_JUNTOS` no .env do
// painel (inteiro de 1 a 8) troca o padrão de 2, que cabe na VPS de 8 GB; vazio ou fora disso vale o padrão.
export const TESTES_JUNTOS = 2;
const MAX_TESTES_JUNTOS = 8;
export function testesJuntos(env = process.env) {
  const v = String(env?.ESTEIRA_TESTES_JUNTOS ?? "").trim();
  const n = /^\d+$/.test(v) ? Number(v) : NaN;
  return n >= 1 && n <= MAX_TESTES_JUNTOS ? n : TESTES_JUNTOS;
}

// Só os testes ligados ao que mudou em relação à main (com `desde`, depois da última checagem verde). Comparou e nada liga a
// teste: `nadaLigado`, e nada roda.
export function detectarComandos(pasta, { tem = binarioExiste, ligados = testesDaMudanca, desde = null, env = process.env } = {}) {
  const pkg = lerPackage(pasta);
  const teste = pkg?.scripts?.test;
  if (typeof teste === "string" && teste.trim() && !TESTE_PADRAO.test(teste)) {
    const tem_ = (f) => existsSync(join(pasta, f));
    const gerenciador = tem_("pnpm-lock.yaml") ? "pnpm" : tem_("yarn.lock") ? "yarn" : "npm";
    if (!tem(gerenciador)) return { erro: `O repo usa ${gerenciador}, que a VPS não tem.` };
    let preparo = "";
    if (tem_("package-lock.json") || tem_("npm-shrinkwrap.json")) preparo = "npm ci";
    else if (gerenciador === "pnpm") preparo = "pnpm install --frozen-lockfile";
    else if (gerenciador === "yarn") preparo = "yarn install --frozen-lockfile";
    else if (Object.keys(pkg.dependencies ?? {}).length || Object.keys(pkg.devDependencies ?? {}).length) preparo = "npm install";
    const soNode = SO_NODE_TEST.test(teste.trim());
    const area = soNode ? ligados(pasta, desde ? { desde } : {}) : null;
    if (area?.length) return { checagem: `node --test --test-concurrency=${testesJuntos(env)} ${area.join(" ")}`, preparo, origem: "package.json" };
    // A suíte inteira de `node --test` nunca roda na VPS: passa do teto de tempo e já derrubou a máquina por memória.
    // Só sem git para comparar (pasta que não é repo) ela é o que resta.
    if (Array.isArray(area)) return { nadaLigado: true, preparo, origem: "package.json" };
    return { checagem: `${gerenciador} test`, preparo, origem: "package.json" };
  }
  if (temMakeTest(pasta)) {
    if (!tem("make")) return { erro: "O repo usa make, que a VPS não tem." };
    return { checagem: "make test", preparo: "", origem: "Makefile" };
  }
  return { semTestes: true };
}

// `desde`: o commit da última checagem verde, para a checagem de um ticket que não é o último (detectarComandos).
export function comandosDoCard({ raiz, card, worktree, detectar = detectarComandos, brain, desde = null }) {
  if (ehOBrain(card?.repo, brain === undefined ? {} : { brain })) return null;
  const cmds = lerComandos(raiz, card?.projeto);
  if (cmds.checagem) return { checagem: cmds.checagem, preparo: cmds.preparo, origem: "projeto" };
  if (!worktree) return null;
  return desde ? detectar(worktree, { desde }) : detectar(worktree);
}
