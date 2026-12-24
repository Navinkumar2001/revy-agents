// Descobre, pelos arquivos do repo, como instalar e testar cada parte dele (JavaScript, Python, Go, Rust, PHP, Ruby, Java/Kotlin,
// .NET, Elixir, Deno). Todo comando sai daqui, de uma lista fixa: do repo entram só nome de script, nome de pacote e caminho, e só
// os que passam nas expressões abaixo. O CI (.github/workflows) serve de pista para escolher entre comandos daqui; nada dele roda.
//
// Uma `unidade` é uma pasta com o manifesto de uma linguagem e com testes. Repo de uma unidade só roda sempre ela; com mais de
// uma, só as que o diff toca. Ordem em cada unidade: script do repo (package.json, composer.json, deno.json, Makefile, justfile),
// depois a convenção da linguagem. A linha Checagem do projeto e o comando do spec vêm antes disto tudo (comandos.mjs).
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";
import { spawnSync } from "node:child_process";

// Vai entre aspas duplas para o sh e para o cmd.exe: letra (com acento), número, espaço e estes sinais, nunca " $ ` % ! \.
const CAMINHO = /^[\p{L}\p{N}@+., _/-]+$/u;
const caminhoOk = (c) => c === "" || (CAMINHO.test(c) && !c.startsWith("-") && !c.split("/").includes(".."));
// Pastas que não são o projeto: dependências, exemplos e o que os testes usam de amostra.
const FORA = /(?:^|\/)(?:node_modules|vendor|third_party|(?:__)?fixtures(?:__)?|testdata|examples?|samples?|docs?|templates?|dist|build|target|\.[^/]+)(?:\/|$)/i;
const FUNDO = 4, MAX_UNIDADES = 12, MAX_ARQUIVOS = 60_000;
// Mudança que nenhum teste olha.
const SEM_TESTE = /(?:^|\/)(?:LICENSE|CODEOWNERS|\.gitignore)$|^\.github\/|\.(?:md|mdx|txt|rst|png|jpe?g|gif|webp|svg|ico|pdf)$/i;

const pastaDe = (f) => { const d = posix.dirname(f); return d === "." ? "" : d; };
const nomeDe = (f) => posix.basename(f);
const dentro = (f, dir) => dir === "" || f.startsWith(`${dir}/`);
const fundo = (dir) => (dir === "" ? 0 : dir.split("/").length);

function andar(pasta) {
  const achados = [];
  const entrar = (dir, nivel) => {
    let itens = [];
    try { itens = readdirSync(join(pasta, dir), { withFileTypes: true }); } catch { return; }
    for (const i of itens) {
      const rel = dir ? `${dir}/${i.name}` : i.name;
      if (i.isDirectory()) { if (nivel < 8 && !/^(?:\.git|node_modules|\.venv)$/.test(i.name)) entrar(rel, nivel + 1); }
      else if (i.isFile() && achados.length < MAX_ARQUIVOS) achados.push(rel);
    }
  };
  entrar("", 0);
  return achados;
}
// Os arquivos do repo (os ignorados pelo git ficam de fora). Fora de um repo git, os da pasta.
export function arquivosDoRepo(pasta) {
  const r = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: pasta, encoding: "utf8", timeout: 20_000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.split("\0").filter(Boolean) : andar(pasta);
}

function leitor(pasta) {
  const lidos = new Map();
  return (f) => {
    if (!lidos.has(f)) {
      let t = "";
      // Só arquivo comum e de tamanho de texto: um link do repo não leva a ler o que está fora dele.
      try { const s = lstatSync(join(pasta, f)); if (s.isFile() && s.size < 4_000_000) t = readFileSync(join(pasta, f), "utf8"); } catch { /* sem o arquivo */ }
      lidos.set(f, t);
    }
    return lidos.get(f);
  };
}
const json = (t) => { try { const j = JSON.parse(t); return j && typeof j === "object" && !Array.isArray(j) ? j : null; } catch { return null; } };
// JSON com comentário e vírgula sobrando (deno.jsonc).
const jsonc = (t) => json(t) ?? json(t.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/,(\s*[}\]])/g, "$1"));

export const temAlvoTest = (makefile) => /^test[ \t]*:(?!=)/m.test(makefile);

// O texto dos comandos do CI, só para perguntar "o CI cita X?".
function pistas(arquivos, ler) {
  return arquivos.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f)).slice(0, 20).map(ler).join("\n");
}

// ---- JavaScript
const SCRIPT_VAZIO = /no test specified/i;
const FICA_OLHANDO = /--watch(?:All)?(?!=false)\b/;
const SCRIPTS = ["test", "test:ci", "test:run", "test:unit"];
export function scriptDeTeste(pkg) {
  const valem = SCRIPTS.filter((s) => typeof pkg?.scripts?.[s] === "string" && pkg.scripts[s].trim() && !SCRIPT_VAZIO.test(pkg.scripts[s]));
  return valem.find((s) => !FICA_OLHANDO.test(pkg.scripts[s])) ?? valem[0] ?? null;
}
const LOCKS_JS = [["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"], ["bun.lock", "bun"], ["bun.lockb", "bun"], ["package-lock.json", "npm"], ["npm-shrinkwrap.json", "npm"]];
const ehEspaco = (r, dir, pkg) => Boolean(pkg?.workspaces) || r.tem(dir, "pnpm-workspace.yaml");
function gerenciadorJs(r, dir, pkg) {
  const declarado = /^(npm|pnpm|yarn|bun)@/.exec(String(pkg?.packageManager ?? ""))?.[1];
  return declarado ?? LOCKS_JS.find(([f]) => r.tem(dir, f))?.[1] ?? (r.tem(dir, "pnpm-workspace.yaml") ? "pnpm" : "npm");
}
// Sem lockfile no repo, o servidor não cria um: ele entraria no próximo commit do card.
const SEM_LOCK = { npm: "npm install --no-package-lock", pnpm: "pnpm install --no-lockfile", bun: "bun install --no-save", yarn: "yarn install --no-lockfile" };
function preparoJs(r, dir, pkg, g) {
  if (g === "npm") {
    if (r.tem(dir, "package-lock.json") || r.tem(dir, "npm-shrinkwrap.json")) return "npm ci";
    return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length || ehEspaco(r, dir, pkg) ? SEM_LOCK.npm : "";
  }
  if (g === "yarn") {
    const berry = r.tem(dir, ".yarnrc.yml") || /^yarn@(?:[2-9]|\d\d)/.test(String(pkg.packageManager ?? ""));
    if (berry) return r.tem(dir, "yarn.lock") ? "yarn install --immutable" : "yarn install";
    return r.tem(dir, "yarn.lock") ? "yarn install --frozen-lockfile" : SEM_LOCK.yarn;
  }
  const comLock = LOCKS_JS.some(([f, x]) => x === g && r.tem(dir, f));
  return comLock ? `${g} install --frozen-lockfile` : SEM_LOCK[g];
}
/** Quem instala e roda o package.json da raiz, e com que comando instala ("" se não há o que instalar). */
export function preparoDoPacote(pasta, pkg) {
  const r = { tem: (dir, f) => existsSync(join(pasta, dir, f)) }, gerenciador = gerenciadorJs(r, "", pkg);
  return { gerenciador, preparo: preparoJs(r, "", pkg, gerenciador) };
}
const EXEC_JS = { npm: "npx --no-install", pnpm: "pnpm exec", yarn: "yarn run", bun: "bunx --no-install" };
const TESTE_JS = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
function testarJs(r, dir, pkg, g, arquivos) {
  const script = scriptDeTeste(pkg);
  if (script) return script === "test" && g !== "bun" ? `${g} test` : `${g} run ${script}`;
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }, testes = arquivos.filter((f) => TESTE_JS.test(f));
  if (!testes.length) return null;
  if (deps.vitest) return `${EXEC_JS[g]} vitest run`;
  if (deps.jest) return `${EXEC_JS[g]} jest`;
  if (g === "bun") return "bun test";
  return testes.some((f) => /["']node:test["']/.test(r.ler(f))) ? "node --test" : null;
}
function unidadesJs(r) {
  const dirs = r.pastasCom(/^package\.json$/), saida = [];
  const pacotes = new Map(dirs.map((d) => [d, json(r.ler(r.em(d, "package.json")))]));
  const espacos = dirs.filter((d) => pacotes.get(d) && ehEspaco(r, d, pacotes.get(d)));
  // `node --test` na raiz já roda os testes de todas as pastas do repo.
  const raizRodaTudo = /^node --test$/.test(String(pacotes.get("")?.scripts?.test ?? "").trim());
  for (const dir of dirs) {
    const pkg = pacotes.get(dir);
    if (!pkg || (dir !== "" && raizRodaTudo)) continue;
    const espaco = espacos.find((e) => e !== dir && dentro(`${dir}/`, e));
    // O script de teste da raiz do workspace (turbo, nx, npm test -ws) responde por todos os pacotes dela.
    if (espaco !== undefined && scriptDeTeste(pacotes.get(espaco))) continue;
    const casa = espaco ?? dir, g = gerenciadorJs(r, casa, pacotes.get(casa));
    const checagem = testarJs(r, dir, pkg, g, r.proprios(dir, dirs));
    saida.push({ dir, declarado: Boolean(scriptDeTeste(pkg)), checagem, soNode: dir === "" && /^node --test$/.test(String(pkg.scripts?.test ?? "").trim()),
      preparo: preparoJs(r, casa, pacotes.get(casa), g), dirDoPreparo: casa, precisa: [[g, g]], origem: "package.json" });
  }
  return saida;
}

// ---- Python
// Uma seção de TOML, do título até o próximo. Basta para saber se a chave existe e ler lista de texto simples.
function secao(toml, nome) {
  const linhas = toml.split(/\r?\n/), i = linhas.findIndex((l) => l.trim() === `[${nome}]`);
  if (i < 0) return "";
  const resto = linhas.slice(i + 1), fim = resto.findIndex((l) => /^\s*\[[A-Za-z"]/.test(l));
  return (fim < 0 ? resto : resto.slice(0, fim)).join("\n");
}
const temSecao = (toml, nome) => new RegExp(`^\\s*\\[\\[?${nome.replace(/\./g, "\\.")}[\\].]`, "m").test(toml);
const GRUPOS = ["dev", "test", "tests", "testing"];
const chaves = (texto) => GRUPOS.filter((g) => new RegExp(`^\\s*"?${g}"?\\s*=`, "m").test(texto));
const PACOTE = /^[A-Za-z0-9][A-Za-z0-9._\[\],<>=!~ -]*$/;
function listaDaChave(texto, chave) {
  const m = new RegExp(`^\\s*"?${chave}"?\\s*=\\s*\\[((?:[^\\]"']|"[^"]*"|'[^']*')*)\\]`, "m").exec(texto);
  return m ? [...m[1].matchAll(/"([^"]*)"|'([^']*)'/g)].map((x) => x[1] ?? x[2]).filter((p) => PACOTE.test(p)) : [];
}
const MANIFESTO_PY = /^(?:pyproject\.toml|setup\.py|setup\.cfg|Pipfile|(?:dev-|test-)?requirements(?:[-_.]\w+)*\.txt|tox\.ini|noxfile\.py|uv\.lock|poetry\.lock)$/;
const TESTE_PY = /(?:^|\/)(?:test_[^/]*|[^/]*_test|conftest)\.py$/;
const REQUISITOS = ["requirements.txt", "requirements-dev.txt", "requirements_dev.txt", "dev-requirements.txt", "requirements-test.txt", "requirements_test.txt", "test-requirements.txt",
  "requirements/dev.txt", "requirements/test.txt", "requirements/tests.txt"];
const PYTHON_DO_VENV = (win) => (win ? ".venv\\Scripts\\python" : ".venv/bin/python");
export const pythonDaqui = (tem) => ["python3", "python"].find((b) => tem(b)) ?? null;
// Pasta sem manifesto nenhum (só test_*.py): o que o repo usa não está escrito, então o ambiente enxerga o que a máquina já tem.
export function pytestSolto({ tem, win }) {
  const py = pythonDaqui(tem), v = PYTHON_DO_VENV(win);
  return py && { preparo: `${py} -m venv --system-site-packages .venv && ${v} -m pip install pytest`, checagem: `${v} -m pytest` };
}
function unidadesPy(r) {
  const dirs = r.pastasCom(MANIFESTO_PY).filter((d) => nomeDe(d) !== "requirements"), saida = [];
  for (const dir of dirs) {
    const ler = (f) => r.ler(r.em(dir, f)), toml = ler("pyproject.toml"), arquivos = r.proprios(dir, dirs);
    if (dir !== "" && dirs.includes("") && temSecao(r.ler("pyproject.toml"), "tool.uv.workspace") && toml) continue;
    const declaraPytest = /\[tool\.pytest/.test(toml) || /\[tool:pytest\]|\[pytest\]/.test(ler("setup.cfg") + ler("tox.ini")) || r.tem(dir, "pytest.ini");
    const django = r.tem(dir, "manage.py") && !declaraPytest;
    const temTeste = declaraPytest || arquivos.some((f) => TESTE_PY.test(f) || (django && /(?:^|\/)tests(?:\.py|\/)/.test(f)));
    const tox = /^\[testenv/m.test(ler("tox.ini")), nox = r.tem(dir, "noxfile.py");
    const requisitos = REQUISITOS.filter((f) => r.tem(dir, f)), textoDosRequisitos = requisitos.map(ler).join("\n");
    const lock = ler("uv.lock") || ler("poetry.lock");
    const declara = (p) => new RegExp(`(?:^|["'\\s])${p}(?=$|["'\\s\\[<>=!~;,])`, "m").test(`${toml}\n${textoDosRequisitos}\n${ler("Pipfile")}`) || lock.includes(`name = "${p}"`);
    const comRuff = (/^\s*\[tool\.ruff/m.test(toml) || r.tem(dir, "ruff.toml") || r.tem(dir, ".ruff.toml")) && declara("ruff") && (!temTeste || /\bruff\b/.test(r.ci));
    const uv = r.tem(dir, "uv.lock") || /^\s*\[tool\.uv\b/m.test(toml), poetry = r.tem(dir, "poetry.lock") || /^\s*\[tool\.poetry\b/m.test(toml);
    const base = { dir, lingua: "Python", origem: "pytest" };
    // `no` põe um comando dentro do ambiente do projeto; `extra` instala o que falta para testar.
    const montar = ({ no, ativar, preparo, precisa }) => {
      const partes = [comRuff && no("ruff check"), temTeste && no(django ? "manage.py test" : "pytest")].filter(Boolean);
      saida.push({ ...base, checagem: partes.join(" && ") || null, preparo, ativar, precisa });
    };
    const modulo = (c) => (c.startsWith("manage.py") ? c : `-m ${c}`);
    if (uv) {
      const opcionais = chaves(secao(toml, "project.optional-dependencies")).map((x) => ` --extra ${x}`).join(""), grupos = chaves(secao(toml, "dependency-groups")).filter((g) => g !== "dev").map((x) => ` --group ${x}`).join("");
      const comPytest = declara("pytest") ? "" : " --with pytest";
      montar({ no: (c) => `uv run --no-sync${c === "pytest" ? comPytest : ""} python ${modulo(c)}`, ativar: (c) => `uv run --no-sync ${c}`,
        preparo: `uv sync${r.tem(dir, "uv.lock") ? " --frozen" : ""}${temSecao(toml, "tool.uv.workspace") ? " --all-packages" : ""}${opcionais}${grupos}`, precisa: [["uv", "uv"]] });
    } else if (poetry) {
      montar({ no: (c) => `poetry run python ${modulo(c)}`, ativar: (c) => `poetry run ${c}`, preparo: "poetry install --no-interaction", precisa: [["poetry", "Poetry"]] });
    } else if (r.tem(dir, "Pipfile")) {
      montar({ no: (c) => `pipenv run python ${modulo(c)}`, ativar: (c) => `pipenv run ${c}`, preparo: r.tem(dir, "Pipfile.lock") ? "pipenv sync --dev" : "pipenv install --dev --skip-lock", precisa: [["pipenv", "Pipenv"]] });
    } else {
      const py = pythonDaqui(r.temBin), v = PYTHON_DO_VENV(r.win);
      const venv = (pacotes) => `${py ?? "python3"} -m venv .venv && ${v} -m pip install ${pacotes}`;
      const ativar = (c) => (r.win ? `call .venv\\Scripts\\activate.bat && ${c}` : `. .venv/bin/activate && ${c}`);
      const precisa = [["python", "Python"]];
      if (tox || nox) {
        const sessao = nox && !tox ? ["tests", "test", "pytest", "unit"].find((s) => new RegExp(`def ${s}\\(`).test(ler("noxfile.py"))) : null;
        saida.push({ ...base, preparo: venv(tox ? "tox" : "nox"), ativar, precisa,
          checagem: tox ? `${v} -m tox run -e py` : `${v} -m nox --no-error-on-missing-interpreters${sessao ? ` -s ${sessao}` : ""}` });
        continue;
      }
      const extras = chaves(secao(toml, "project.optional-dependencies")), grupos = secao(toml, "dependency-groups");
      const instalavel = temSecao(toml, "project") || temSecao(toml, "build-system") || r.tem(dir, "setup.py");
      const pacotes = [...requisitos.map((f) => `-r ${f}`), ...(instalavel ? [`-e ".${extras.length ? `[${extras.join(",")}]` : ""}"`] : []),
        ...chaves(grupos).flatMap((g) => listaDaChave(grupos, g)).map((p) => `"${p}"`), ...(django ? [] : ["pytest"])];
      if (!pacotes.length) pacotes.push("django");
      montar({ no: (c) => `${v} ${modulo(c)}`, ativar, preparo: venv(pacotes.join(" ")), precisa });
    }
  }
  return saida;
}

// ---- As outras linguagens
function unidadesGo(r) {
  const dirs = r.pastasCom(/^go\.mod$/);
  return dirs.map((dir) => ({ dir, checagem: r.proprios(dir, dirs).some((f) => /_test\.go$/.test(f)) ? "go test ./..." : null, preparo: "go mod download", precisa: [["go", "Go"]], origem: "go" }));
}
function unidadesRust(r) {
  const dirs = r.pastasCom(/^Cargo\.toml$/), espaco = (d) => temSecao(r.ler(r.em(d, "Cargo.toml")), "workspace"), donos = dirs.filter(espaco);
  const soltos = dirs.filter((d) => espaco(d) || !donos.some((e) => e !== d && dentro(`${d}/`, e)));
  return soltos.map((dir) => {
    const rs = r.proprios(dir, soltos).filter((f) => f.endsWith(".rs"));
    const testes = rs.some((f) => /(?:^|\/)tests\//.test(f)) || rs.slice(0, 2000).some((f) => /#\[(?:cfg\(test\)|(?:\w+::)*test\b)/.test(r.ler(f)));
    const tudo = /cargo (?:test|nextest)[^\n]*--all-features/.test(r.ci) ? " --all-features" : "";
    return { dir, checagem: testes ? `cargo test --no-fail-fast${espaco(dir) ? " --workspace" : ""}${tudo}` : null, preparo: "cargo fetch", precisa: [["cargo", "Rust"]], origem: "rust" };
  });
}
function unidadesPhp(r) {
  return r.pastasCom(/^composer\.json$/).map((dir) => {
    const j = json(r.ler(r.em(dir, "composer.json"))) ?? {}, dev = { ...j.require, ...j["require-dev"] };
    const phpunit = r.tem(dir, "phpunit.xml") || r.tem(dir, "phpunit.xml.dist") || dev["phpunit/phpunit"];
    const checagem = j.scripts?.test ? "composer run-script test" : dev["pestphp/pest"] ? "php vendor/bin/pest" : phpunit ? "php vendor/bin/phpunit" : null;
    return { dir, declarado: Boolean(j.scripts?.test), checagem, preparo: "composer install --no-interaction --prefer-dist --no-progress", precisa: [["php", "PHP"], ["composer", "Composer"]], origem: "php" };
  });
}
function unidadesRuby(r) {
  const dirs = r.pastasCom(/^Gemfile$/);
  return dirs.map((dir) => {
    const fs = r.proprios(dir, dirs), spec = fs.some((f) => /_spec\.rb$/.test(f)), teste = fs.some((f) => /(?:^|\/)test\/.*(?:_test|test_[^/]*)\.rb$/.test(f));
    const checagem = spec ? "bundle exec rspec" : !teste ? null : r.tem(dir, "bin/rails") ? "bundle exec rails test" : "bundle exec rake test";
    return { dir, checagem, preparo: "bundle install", precisa: [["ruby", "Ruby"], ["bundle", "Bundler"]], origem: "ruby" };
  });
}
function unidadesJava(r) {
  const dirs = r.pastasCom(/^(?:(?:build|settings)\.gradle(?:\.kts)?|pom\.xml)$/), topos = dirs.filter((d) => !dirs.some((e) => e !== d && dentro(`${d}/`, e)));
  return topos.map((dir) => {
    const testes = r.proprios(dir, topos).some((f) => /(?:^|\/)src\/[^/]*[tT]est[^/]*\//.test(f) && /\.(?:java|kt|groovy|scala)$/.test(f));
    const maven = r.tem(dir, "pom.xml") && !r.tem(dir, "gradlew"), wrapper = maven ? "mvnw" : "gradlew", tem = r.tem(dir, wrapper);
    const bin = tem ? (r.win ? `.\\${wrapper}${maven ? ".cmd" : ".bat"}` : `sh ./${wrapper}`) : maven ? "mvn" : "gradle";
    return { dir, checagem: testes ? (maven ? `${bin} -B test` : `${bin} test --no-daemon --console=plain`) : null, preparo: "",
      precisa: [["java", "Java"], ...(tem ? [] : [[bin, maven ? "Maven" : "Gradle"]])], origem: "java" };
  });
}
function unidadesDotnet(r) {
  const projetos = r.validos.filter((f) => /\.(?:cs|fs|vb)proj$/.test(f)), solucoes = r.validos.filter((f) => /\.slnx?$/.test(f));
  if (!projetos.length) return [];
  const deTeste = projetos.filter((f) => /Microsoft\.NET\.Test\.Sdk|MSTest\.Sdk|<IsTestProject>\s*true/i.test(r.ler(f)));
  const topo = (fs) => fs.map(pastaDe).sort((a, b) => fundo(a) - fundo(b))[0];
  // Solução na pasta mais alta: ela junta os projetos. Sem solução, os projetos de teste, a partir da raiz (eles puxam os outros).
  const dir = solucoes.length ? topo(solucoes) : "", aqui = solucoes.filter((f) => pastaDe(f) === dir);
  const alvos = aqui.length === 1 && deTeste.every((f) => dentro(f, dir)) ? [nomeDe(aqui[0])] : deTeste.map((f) => (dir ? posix.relative(dir, f) : f)).filter((f) => !f.startsWith(".."));
  return [{ dir, checagem: deTeste.length ? alvos.map((a) => `dotnet test "${a}" --no-restore --nologo`).join(" && ") : null, preparo: alvos.map((a) => `dotnet restore "${a}"`).join(" && "), precisa: [["dotnet", ".NET"]], origem: "dotnet" }];
}
function unidadesElixir(r) {
  const dirs = r.pastasCom(/^mix\.exs$/), topos = dirs.filter((d) => !dirs.some((e) => e !== d && dentro(`${d}/`, e) && /apps_path/.test(r.ler(r.em(e, "mix.exs")))));
  return topos.map((dir) => ({ dir, checagem: r.proprios(dir, topos).some((f) => /_test\.exs$/.test(f)) ? "mix test" : null, preparo: "mix deps.get", precisa: [["mix", "Elixir"]], origem: "elixir" }));
}
function unidadesDeno(r) {
  const dirs = r.pastasCom(/^deno\.jsonc?$/);
  return dirs.flatMap((dir) => {
    if (scriptDeTeste(json(r.ler(r.em(dir, "package.json"))))) return []; // o package.json já diz como testar
    const j = jsonc(r.ler(r.em(dir, r.tem(dir, "deno.json") ? "deno.json" : "deno.jsonc"))) ?? {};
    const testes = r.proprios(dir, dirs).some((f) => /(?:[._]test|(?:^|\/)test)\.[mc]?[jt]sx?$/.test(f));
    return [{ dir, declarado: Boolean(j.tasks?.test), checagem: j.tasks?.test ? "deno task test" : testes ? "deno test --allow-all" : null, preparo: "", precisa: [["deno", "Deno"]], origem: "deno" }];
  });
}

// Linguagem -> como achar as unidades dela e que arquivos são dela no diff.
const LINGUAGENS = [
  ["JavaScript", unidadesJs, /\.(?:[cm]?[jt]sx?|vue|svelte|astro|s?css|less)$|(?:^|\/)(?:package(?:-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|tsconfig[^/]*\.json)$/],
  ["Python", unidadesPy, /\.(?:pyi?|ipynb)$|(?:^|\/)(?:pyproject\.toml|setup\.cfg|Pipfile(?:\.lock)?|requirements[^/]*\.txt|uv\.lock|poetry\.lock|tox\.ini|pytest\.ini)$/],
  ["Go", unidadesGo, /\.go$|(?:^|\/)go\.(?:mod|sum|work)$/],
  ["Rust", unidadesRust, /\.rs$|(?:^|\/)Cargo\.(?:toml|lock)$/],
  ["PHP", unidadesPhp, /\.php$|(?:^|\/)composer\.(?:json|lock)$/],
  ["Ruby", unidadesRuby, /\.(?:rb|rake|erb)$|(?:^|\/)(?:Gemfile(?:\.lock)?|Rakefile)$/],
  ["Java", unidadesJava, /\.(?:java|kts?|groovy|scala|gradle)$|(?:^|\/)pom\.xml$/],
  [".NET", unidadesDotnet, /\.(?:cs|fs|vb|razor|cshtml|slnx?|(?:cs|fs|vb)proj)$/],
  ["Elixir", unidadesElixir, /\.(?:exs?|heex|eex)$|(?:^|\/)mix\.lock$/],
  ["Deno", unidadesDeno, /\.(?:[cm]?[jt]sx?)$|(?:^|\/)deno\.(?:jsonc?|lock)$/],
];

// Makefile ou justfile da unidade com o alvo `test`: é como o repo diz que se testa. Sem a ferramenta aqui, vale a convenção.
function scriptDaPasta(r, dir) {
  if (temAlvoTest(r.ler(r.em(dir, "Makefile"))) && r.temBin("make")) return "make test";
  if (["justfile", "Justfile"].some((f) => /^@?test\b[^\n=]*:(?!=)/m.test(r.ler(r.em(dir, f)))) && r.temBin("just")) return "just test";
  return null;
}

export function acharUnidades(pasta, { tem, win = process.platform === "win32", arquivos = arquivosDoRepo(pasta) } = {}) {
  const validos = arquivos.filter((f) => caminhoOk(f) && !FORA.test(f)), todos = new Set(arquivos), ler = leitor(pasta);
  const em = (dir, f) => (dir ? `${dir}/${f}` : f);
  const r = {
    validos, ler, em, win, temBin: tem, tem: (dir, f) => todos.has(em(dir, f)), ci: pistas(arquivos, ler),
    pastasCom: (re) => [...new Set(validos.filter((f) => re.test(nomeDe(f))).map(pastaDe))].filter((d) => fundo(d) <= FUNDO).sort((a, b) => fundo(a) - fundo(b) || a.localeCompare(b)),
    // Os arquivos da pasta que não são de outra unidade da mesma linguagem, mais funda.
    proprios: (dir, dirs) => { const outras = dirs.filter((d) => d !== dir && dentro(`${d}/`, dir)); return validos.filter((f) => dentro(f, dir) && !outras.some((d) => dentro(f, d))); },
  };
  const todas = LINGUAGENS.flatMap(([lingua, achar, dela]) => achar(r).map((u) => ({ dirDoPreparo: u.dir, ...u, lingua, dela })));
  return todas.map((u) => {
    if (u.declarado) return u;
    // O `make test` da pasta fala por uma linguagem só: a que tem testes ali, ou a primeira, se nenhuma tem. Com duas, cada uma no seu.
    const vizinhas = todas.filter((o) => o.dir === u.dir && !o.declarado), comTeste = vizinhas.filter((o) => o.checagem);
    if (comTeste.length > 1 || (comTeste[0] ?? vizinhas[0]) !== u) return u;
    const script = scriptDaPasta(r, u.dir);
    return script ? { ...u, checagem: u.ativar?.(script) ?? script, origem: script === "make test" ? "Makefile" : "justfile" } : u;
  }).filter((u) => u.checagem).slice(0, MAX_UNIDADES);
}

// As unidades que os arquivos mudados tocam: o arquivo de uma linguagem, a unidade dela mais funda que o contém; arquivo sem
// linguagem (yaml, sql, html), as mais fundas que o contêm. `mudados` null (o git não comparou): todas.
export function tocadas(unidades, mudados) {
  if (!mudados) return unidades;
  const saida = new Set();
  for (const f of mudados) {
    if (SEM_TESTE.test(f) && !unidades.some((u) => u.dela.test(f))) continue;
    const contem = unidades.filter((u) => dentro(f, u.dir)), daLingua = contem.filter((u) => u.dela.test(f)), entre = daLingua.length ? daLingua : contem;
    const maior = Math.max(...entre.map((u) => fundo(u.dir)));
    for (const u of entre) if (fundo(u.dir) === maior) saida.add(u);
  }
  return unidades.filter((u) => saida.has(u));
}

export const naPasta = (dir, comando, win) => (!dir || !comando ? comando : win ? `pushd "${dir}" && ${comando} && popd` : `(cd "${dir}" && ${comando})`);
// O que falta na máquina para rodar a unidade: o nome que o dono lê, ou null.
const oQueFalta = (u, tem) => u.precisa.find(([bin]) => (bin === "python" ? !pythonDaqui(tem) : !tem(bin)))?.[1] ?? null;

// `null`: nenhuma linguagem com testes. `nadaLigado`: há testes, e o diff não toca nenhum. `semFerramenta`: havia o que rodar, e
// nada pôde. `avisos`: [{ lingua, ferramenta }] do que ficou de fora. `area(u)`: os testes ligados de um `node --test` na raiz.
export function comandosDasLinguagens(pasta, { tem, win = process.platform === "win32", mudados = () => null, area = () => null, arquivos } = {}) {
  const todas = acharUnidades(pasta, { tem, win, ...(arquivos && { arquivos }) });
  if (!todas.length) return null;
  const varias = todas.length > 1, unidades = varias ? tocadas(todas, mudados()) : todas;
  if (!unidades.length) return { nadaLigado: true, preparo: "", origem: "linguagens" };
  const preparos = new Set(), checagens = [], avisos = [];
  let parado = null;
  for (const u of unidades) {
    const ferramenta = oQueFalta(u, tem);
    if (ferramenta) { if (!avisos.some((a) => a.lingua === u.lingua && a.ferramenta === ferramenta)) avisos.push({ lingua: u.lingua, ferramenta }); continue; }
    const doNode = u.soNode ? area() : null;
    if (doNode?.nadaLigado) { parado = { nadaLigado: true, preparo: u.preparo, origem: varias ? "linguagens" : u.origem }; continue; }
    if (u.preparo) preparos.add(naPasta(u.dirDoPreparo, u.preparo, win));
    checagens.push(naPasta(u.dir, doNode?.checagem ?? u.checagem, win));
  }
  const comAvisos = avisos.length ? { avisos } : {};
  if (!checagens.length) return avisos.length ? { semFerramenta: true, preparo: "", origem: "linguagens", avisos } : parado;
  return { checagem: checagens.join(" && "), preparo: [...preparos].join(" && "), origem: varias ? "linguagens" : unidades[0].origem, ...comAvisos };
}
