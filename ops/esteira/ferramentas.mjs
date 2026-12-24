// O que cerca os comandos de teste do card (linguagens.mjs): o ambiente que prende a instalação na worktree, a ferramenta que não
// existe (ou não serve) neste computador e como isso é dito ao dono e à PR.
import { lstatSync, readdirSync, rmdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";

// Some por cima do ambienteDoFilho (allowlist, sem segredo). Nada aqui é segredo: são chaves que fazem cada ferramenta instalar na
// pasta do projeto, não baixar outra versão da linguagem para a máquina, não perguntar nada e não deixar processo aberto.
export const ISOLAMENTO = Object.freeze({
  UV_PYTHON_DOWNLOADS: "never", UV_LINK_MODE: "copy", POETRY_VIRTUALENVS_IN_PROJECT: "true", PIPENV_VENV_IN_PROJECT: "1",
  PIP_DISABLE_PIP_VERSION_CHECK: "1", PIP_NO_INPUT: "1", PIP_REQUIRE_VIRTUALENV: "1",
  GOTOOLCHAIN: "local", RUSTUP_AUTO_INSTALL: "0", BUNDLE_PATH: "vendor/bundle", COMPOSER_NO_INTERACTION: "1",
  // CI: o teste que ficaria olhando os arquivos (react-scripts, vitest) roda uma vez e sai.
  CI: "true",
  COREPACK_ENABLE_DOWNLOAD_PROMPT: "0", COREPACK_ENABLE_AUTO_PIN: "0", DOTNET_CLI_TELEMETRY_OPTOUT: "1", DOTNET_NOLOGO: "1", MSBUILDDISABLENODEREUSE: "1",
});
// Onde a linguagem está instalada, quando não é o lugar de sempre. São caminhos; sem eles o `cargo` ou o `gradlew` não se acha.
const LUGARES = ["JAVA_HOME", "GOROOT", "RUSTUP_HOME", "CARGO_HOME", "DOTNET_ROOT", "ANDROID_HOME",
  // Windows: sem elas o NuGet e o MSBuild nem começam.
  "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"];
export const ambienteDasFerramentas = (env = process.env) =>
  ({ ...ISOLAMENTO, ...Object.fromEntries(LUGARES.filter((k) => typeof env[k] === "string" && env[k]).map((k) => [k, env[k]])) });

// Pasta de instalação que é atalho: instalar nela mexe no alvo (em 13 dez 2026 foi o node_modules do motor em produção). Tira só o
// atalho; o que ele aponta fica. Olha a raiz e as pastas até o nível 4.
const DE_INSTALACAO = new Set(["node_modules", ".venv"]);
export function tirarAtalhosDeInstalacao(cwd, nivel = 0) {
  let tirou = false, itens = [];
  try { itens = readdirSync(cwd); } catch { return false; }
  for (const nome of itens) {
    const alvo = join(cwd, nome);
    let s;
    try { s = lstatSync(alvo); } catch { continue; }
    if (s.isSymbolicLink()) {
      if (!DE_INSTALACAO.has(nome)) continue;
      try { unlinkSync(alvo); } catch { rmdirSync(alvo); /* junção do Windows */ }
      tirou = true;
    } else if (s.isDirectory() && nivel < 4 && nome !== ".git" && !DE_INSTALACAO.has(nome)) tirou = tirarAtalhosDeInstalacao(alvo, nivel + 1) || tirou;
  }
  return tirou;
}

// A ferramenta existe, mas a versão daqui não serve para o projeto, ou falta uma peça dela: o Dev não tem o que consertar.
const NAO_SERVE = [
  [/No interpreter found|Because the current Python version \([^)]*\) does not satisfy|ERROR: Package '[^']*' requires a different Python|The currently activated Python version \S+ is not supported/i, "Python"],
  [/ensurepip is not\s+available/i, "Python", "python3-venv"],
  [/go\.(?:mod|work) requires go >= |requires go >= [\d.]+ \(running go/i, "Go"],
  [/requires rustc \d|toolchain '[^']*' is not installed/i, "Rust"],
  [/Your (?:lock file does not contain a compatible set|requirements could not be resolved)[\s\S]*your php version|requires ext-\w+ \* -> it is missing from your system/i, "PHP"],
  [/Your Ruby version is \S+, but your Gemfile specified/i, "Ruby"],
  [/A compatible \.NET SDK was not found|NETSDK1045/i, ".NET"],
  [/JAVA_HOME is (?:not set|set to an invalid)|Cannot find a Java installation|invalid (?:source|target) release|release version \d+ not supported/i, "Java"],
  [/SDK location not found/i, "Java", "o Android SDK"],
  [/Could not find Hex/i, "Elixir", "Hex"],
];
// A frase só vale se o comando usa aquela linguagem: um teste que a imprime não apaga a falha dele.
const USA = { Python: /python|\buv |poetry|pipenv/, Go: /\bgo /, Rust: /\bcargo /, PHP: /\bphp |composer/, Ruby: /\bbundle /, ".NET": /\bdotnet /, Java: /gradle|mvn/, Elixir: /\bmix / };
export function naoServeAqui(r) {
  if (r?.ok !== false || r.interrompida) return null;
  const achado = NAO_SERVE.find(([re, lingua]) => re.test(r.saida ?? "") && USA[lingua].test(`${r.preparo ?? ""} ${r.comando ?? ""}`));
  return achado ? { lingua: achado[1], ferramenta: achado[2] ?? achado[1], ...(!achado[2] && { versao: true }) } : null;
}

// O teste que falhou, na saída das outras linguagens: { arquivo, nome }, ou { inteiro } quando o arquivo ou o pacote nem carregou
// (essa falha nunca é desculpada pela base). null: a linha não diz falha nenhuma.
const LINHAS_DE_FALHA = [
  [/^FAILED ([^\s:]+\.py)::(.+?)(?: - .*)?$/, (m) => ({ arquivo: m[1], nome: m[2] })], // pytest
  [/^ERROR ([^\s:]+\.py)(?:::.*)?(?: - .*)?$/, () => ({ inteiro: true })],
  [/^--- FAIL: (\S+) \([\d.]+s\)$/, (m) => ({ arquivo: null, nome: m[1] })], // go
  [/^FAIL\s+\S+ \[(?:build|setup) failed\]$/, () => ({ inteiro: true })],
  [/^test (\S+)(?: - should panic)? \.\.\. FAILED$/, (m) => ({ arquivo: null, nome: m[1] })], // cargo
  [/^error(?:\[E\d+\])?: could not compile /, () => ({ inteiro: true })],
  [/^FAIL\s+(\S+\.[cm]?[jt]sx?) > (.+)$/, (m) => ({ arquivo: m[1], nome: m[2] })], // vitest
  [/^FAIL\s+\S+\.[cm]?[jt]sx? \[ .+ \]$/, () => ({ inteiro: true })],
  [/^● (.+ › .+)$/, (m) => ({ arquivo: null, nome: m[1] })], // jest
  [/^● Test suite failed to run$/, () => ({ inteiro: true })],
];
export function falhaDaLinha(linha) {
  const t = String(linha).trim();
  for (const [re, ler] of LINHAS_DE_FALHA) { const m = re.exec(t); if (m) return ler(m); }
  return null;
}

const EM_INGLES = { "o Android SDK": "the Android SDK" };
// `texto` e `ingles`: o aviso que já vem pronto (submódulo, LFS: ops/claude-code/repo-qualquer.mjs).
export const fraseDoAviso = ({ lingua, ferramenta, versao, texto }) => texto ??
  `Não consegui rodar os testes${lingua ? ` de ${lingua}` : ""}: ${versao ? `a versão de ${ferramenta} instalada aqui não serve para este projeto` : `${ferramenta} não está instalado aqui`}.`;
const fraseNaPR = ({ lingua, ferramenta, versao, ingles }) => {
  if (ingles) return ingles;
  const f = EM_INGLES[ferramenta] ?? ferramenta;
  return `The ${lingua ? `${lingua} ` : ""}tests were not run: ${versao ? `the ${f} version on this machine does not fit this project` : `${f} is not installed on this machine`}.`;
};

// A seção Checks da PR: o que rodou e, em linhas próprias, o que não rodou e por quê.
export function linhasDosTestes(c) {
  const avisos = (Array.isArray(c?.avisos) ? c.avisos : []).map(fraseNaPR);
  if (c?.semTestes) return ["No automated tests found in this repo; no check was run."];
  if (c?.semFerramenta) return avisos;
  if (c?.nadaLigado) return ["No test covers what changed; no check was run."];
  return [`\`${c?.comando ?? ""}\` passed${c?.pulados ? ` (${c.pulados} skipped)` : ""}`, ...(avisos.length ? ["", ...avisos] : [])];
}
