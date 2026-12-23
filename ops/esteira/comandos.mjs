import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { spawnSync } from "node:child_process";
import { ehOBrain } from "./config.mjs";
import { comandosDasLinguagens, pytestSolto, temAlvoTest } from "./linguagens.mjs";
import { lerComandos } from "./pasta.mjs";

// Repo em que `npm test` é só `node --test`: a checagem roda os testes ligados ao que a branch mudou, não a suíte. No motor
// são 250 arquivos: estourava os 20 min e já derrubou a VPS por memória. Ligado = o teste que mudou, o que importa ou cita o
// arquivo mudado e o que tem o mesmo começo de nome (equipe.css -> equipe-layout.test.mjs). Sem teste ligado, ou sem conseguir
// comparar com a branch padrão, vale o `npm test`.
const EH_TESTE = /\.test\.[cm]?js$/;
// O que o `node --test` sem arquivos também roda: a pasta test/ e os outros nomes de teste, e TypeScript.
const OUTRO_TESTE = /(?:^|\/)(?:test\/.*|test-[^/]*|(?:[^/]*[._-])?test)\.[cm]?[jt]s$/;
const CAMINHO_SEGURO = /^[\w@./-]+$/;
export const MAX_TESTES = 25;
// Arquivo citado por mais testes que isto é o centro do repo (o servidor): dele valem só os testes de mesmo nome.
const MAX_CITADO = 12;
const semFinal = (f) => basename(f).replace(/\.[^.]+$/, "");
const doGit = (cwd, args) => { const r = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 20_000, windowsHide: true }); return r.status === 0 ? r.stdout.split(args.includes("-z") ? "\0" : /\r?\n/).filter(Boolean) : null; };
// `desde`: o commit da última checagem verde do card. Com ele, só o que mudou depois dela; fora da história do HEAD (ou sem ele),
// desde a branch padrão. null: o git não deu a comparação, ou o teste em jogo não cabe na linha de comando (nome com espaço ou acento) ou
// não é `*.test.js`: vale o `npm test`. []: comparou e nada liga a teste. O `-z` traz os nomes sem aspas nem escape.
// `apagados`: também o que o card tirou (para saber que linguagem ele tocou).
export function arquivosDaMudanca(cwd, { git = doGit, desde = null, apagados = false } = {}) {
  const valeODesde = typeof desde === "string" && /^[0-9a-f]{7,64}$/i.test(desde) && git(cwd, ["merge-base", "--is-ancestor", desde, "HEAD"]) !== null;
  let base = valeODesde ? desde : null;
  if (!base) {
    const padrao = git(cwd, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"])?.[0] ?? "origin/main";
    base = git(cwd, ["merge-base", "HEAD", padrao])?.[0];
  }
  return base ? git(cwd, ["diff", "-z", "--name-only", ...(apagados ? ["--no-renames"] : ["--diff-filter=d"]), base]) : null;
}
export function testesDaMudanca(cwd, { git = doGit, desde = null } = {}) {
  const mudados = arquivosDaMudanca(cwd, { git, desde });
  const arquivos = git(cwd, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  if (!mudados || !arquivos) return null;
  const naLinha = (f) => EH_TESTE.test(f) && CAMINHO_SEGURO.test(f) && !f.startsWith("-");
  const testes = arquivos.filter(naLinha);
  const fora = new Set(arquivos.filter((f) => !naLinha(f) && (EH_TESTE.test(f) || OUTRO_TESTE.test(f))));
  if (!mudados.length) return [];
  if (mudados.some((f) => fora.has(f))) return null;
  if (!testes.length) return fora.size ? null : [];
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
  const ligados = testes.map((t) => ({ t, n: nota(t) })).filter((x) => x.n < 9).sort((a, b) => a.n - b.n || a.t.localeCompare(b.t)).slice(0, MAX_TESTES).map((x) => x.t);
  return !ligados.length && fora.size ? null : ligados;
}

// A resposta fica guardada por binário enquanto o processo vive: o spawnSync trava o event loop (até 10 s) e a checagem
// pergunta a cada volta do Dev. O "não tem" vale 1 min: o dono lê o aviso, instala e a próxima volta já acha, sem reiniciar nada.
const binarios = new Map();
const VALE_O_NAO_MS = 60_000;
const COMO_PERGUNTAR = { go: ["version"], java: ["-version"] };
export function binarioExiste(nome, { rodar = spawnSync, agora = Date.now } = {}) {
  const lido = binarios.get(nome);
  if (lido && (lido.tem || agora() < lido.ate)) return lido.tem;
  let tem = false;
  try {
    const r = rodar(nome, COMO_PERGUNTAR[nome] ?? ["--version"], { stdio: "ignore", timeout: 10000, shell: process.platform === "win32" });
    tem = !r.error && r.status === 0;
  } catch { /* sem o binário */ }
  binarios.set(nome, { tem, ate: agora() + VALE_O_NAO_MS });
  return tem;
}

// Teste em shell ou pytest, quando o repo não tem `test` no package.json nem no Makefile. Só entra arquivo do próprio repo:
// nome seguro, pasta de testes conhecida, arquivo comum (link simbólico fica de fora, porque pode apontar para fora do repo).
const EH_SH = /^(?:test[\w.-]*|[\w.-]*[_-]test)\.sh$/i;
const arquivoComum = (caminho) => { try { return lstatSync(caminho).isFile(); } catch { return false; } };
export function testesShell(pasta) {
  const achados = [];
  for (const dir of ["", "tests", "test"]) {
    let nomes = [];
    try { nomes = readdirSync(join(pasta, dir)).sort(); } catch { continue; }
    for (const n of nomes) {
      const rel = dir ? `${dir}/${n}` : n;
      const ok = dir ? /\.sh$/i.test(n) : EH_SH.test(n);
      if (ok && CAMINHO_SEGURO.test(rel) && !rel.startsWith("-") && arquivoComum(join(pasta, rel))) achados.push(rel);
    }
  }
  return achados.slice(0, MAX_TESTES);
}
function temPytest(pasta) {
  const le = (f) => { try { return readFileSync(join(pasta, f), "utf8"); } catch { return ""; } };
  if (existsSync(join(pasta, "pytest.ini")) || /\[tool\.pytest/.test(le("pyproject.toml")) || /\[tool:pytest\]|\[pytest\]/.test(le("setup.cfg")) || /\[pytest\]/.test(le("tox.ini"))) return true;
  for (const dir of ["", "tests", "test"]) {
    try { if (readdirSync(join(pasta, dir)).some((n) => /^(?:test_.*|.*_test)\.py$/.test(n) || n === "conftest.py")) return true; } catch { /* sem a pasta */ }
  }
  return false;
}

// O comando de teste que o spec do card indica (linha "Testes: `...`", "Como testar: `...`"). O spec é texto que o Dev escreve a
// partir do card, então só vale comando de uma lista curta, rodando arquivo do próprio repo: bash/sh num .sh que existe, pytest,
// `make test` e `node --test` com arquivos. Nada com ;, &&, |, $, crase, redirecionamento, caminho absoluto ou "..".
// Fora disso devolve null e a checagem cai na detecção do repo.
const LINHA_DO_SPEC = /^\s*[-*]?\s*(?:testes?|como testar|rodar os testes|comando de teste|test command|how to test)\s*:\s*`([^`\n]+)`/im;
const ARQ_SEGURO = (a) => CAMINHO_SEGURO.test(a) && !a.startsWith("-") && !a.startsWith("/") && !a.split("/").includes("..");
export function comandoDoSpec(spec, pasta) {
  const cmd = String(spec ?? "").match(LINHA_DO_SPEC)?.[1]?.trim().replace(/\s+/g, " ");
  if (!cmd) return null;
  const partes = cmd.split(" ");
  const existe = (a) => ARQ_SEGURO(a) && arquivoComum(join(pasta, a));
  if (cmd === "make test") return temMakeTest(pasta) ? { cmd, bin: "make" } : null;
  if (/^(?:bash|sh)$/.test(partes[0]) && partes.length >= 2 && partes.length <= MAX_TESTES + 1 && partes.slice(1).every((a) => /\.sh$/i.test(a) && existe(a))) return { cmd, bin: partes[0] };
  if (partes[0] === "node" && partes[1] === "--test" && partes.length >= 3 && partes.slice(2).every((a) => EH_TESTE.test(a) && existe(a))) return { cmd, bin: "node" };
  const m = cmd.match(/^(pytest|python3?) ?(?:-m pytest)? ?(.*)$/);
  if (m && (m[1] === "pytest" || /^python3? -m pytest/.test(cmd))) {
    const args = m[2].split(" ").filter(Boolean);
    if (args.every((a) => /^-[qvx]+$/.test(a) || (ARQ_SEGURO(a) && existsSync(join(pasta, a.split("::")[0]))))) return { cmd, bin: m[1] };
  }
  return null;
}

const temMakeTest = (pasta) => {
  try { return temAlvoTest(readFileSync(join(pasta, "Makefile"), "utf8")); } catch { return false; }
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

// O que faltou na máquina nunca é falha de teste nem volta ao Dev: `semFerramenta` (nada rodou) ou `avisos` junto do que rodou,
// [{ lingua, ferramenta }]. Quem diz isso ao dono e à PR é o ferramentas.mjs.
const falta = (lingua, ferramenta, origem) => ({ semFerramenta: true, preparo: "", origem, avisos: [{ lingua, ferramenta }] });

// Na ordem: o comando do spec, as linguagens do repo (linguagens.mjs), o Makefile da raiz, teste em shell e pytest solto.
// Num `node --test`, só os testes ligados ao que mudou em relação à main (com `desde`, depois da última checagem verde).
// Comparou e nada liga a teste: `nadaLigado`, e nada roda.
export function detectarComandos(pasta, { tem = binarioExiste, ligados = testesDaMudanca, mudados = arquivosDaMudanca, desde = null, env = process.env, spec = "", win = process.platform === "win32" } = {}) {
  const doSpec = comandoDoSpec(spec, pasta);
  if (doSpec) return tem(doSpec.bin) ? { checagem: doSpec.cmd, preparo: "", origem: "spec" } : falta(null, doSpec.bin, "spec");
  // A suíte inteira de `node --test` nunca roda na VPS: passa do teto de tempo e já derrubou a máquina por memória.
  // Só sem git para comparar (pasta que não é repo) ela é o que resta.
  const area = () => {
    const testes = ligados(pasta, desde ? { desde } : {});
    if (testes?.length) return { checagem: `node --test --test-concurrency=${testesJuntos(env)} ${testes.join(" ")}` };
    return Array.isArray(testes) ? { nadaLigado: true } : null;
  };
  const dasLinguagens = comandosDasLinguagens(pasta, { tem, win, area, mudados: () => mudados(pasta, { desde, apagados: true }) });
  if (dasLinguagens) return dasLinguagens;
  if (temMakeTest(pasta)) return tem("make") ? { checagem: "make test", preparo: "", origem: "Makefile" } : falta(null, "make", "Makefile");
  const shells = testesShell(pasta);
  if (shells.length) return tem("bash") ? { checagem: shells.map((f) => `bash ${f}`).join(" && "), preparo: "", origem: "shell" } : falta("shell", "bash", "shell");
  if (temPytest(pasta)) { const py = pytestSolto({ tem, win }); return py ? { ...py, origem: "pytest" } : falta("Python", "Python", "pytest"); }
  return { semTestes: true };
}

// `desde`: o commit da última checagem verde, para a checagem de um ticket que não é o último (detectarComandos).
export function comandosDoCard({ raiz, card, worktree, detectar = detectarComandos, brain, desde = null, spec = "", instrucoes = undefined }) {
  if (ehOBrain(card?.repo, brain === undefined ? {} : { brain })) return null;
  const cmds = lerComandos(raiz, card?.projeto, instrucoes);
  if (cmds.checagem) return { checagem: cmds.checagem, preparo: cmds.preparo, origem: "projeto" };
  if (!worktree) return null;
  const extra = { ...(desde && { desde }), ...(spec && LINHA_DO_SPEC.test(spec) && { spec }) };
  return Object.keys(extra).length ? detectar(worktree, extra) : detectar(worktree);
}
