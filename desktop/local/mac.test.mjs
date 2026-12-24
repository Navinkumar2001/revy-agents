// O modo local no Mac: as regras que dependem da plataforma, testadas em qualquer sistema.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { argumentosDeSubir, bancoEmbutido } from "./banco.mjs";
import { gitDoMinGit, recursos } from "./caminhos.mjs";
import { GH, GH_MAC, ambienteDoGh, ghDaPasta, ghDaPlataforma } from "./desenvolvedor.mjs";
import { ambienteDosServicos, atalhosDoNpm, donoDaPorta, processosDoApp } from "./logica-local.mjs";
import { garantirNode } from "./modo-local.mjs";
import { tarDoSistema } from "./openclaw-pronto.mjs";
import { descendentes, lerExecutaveis, lerPs } from "./processos-mac.mjs";

const APP = "/Applications/Minha Pasta/Revy.app/Contents", DADOS = "/Users/ana/Library/Application Support/Revy", WS = "/Users/ana/Revy";
const NODE = `${APP}/MacOS/node`, MOTOR = `${APP}/Resources/motor`;

test("recursos: a pasta é git no Mac e mingit no Windows", () => {
  const de = (plataforma) => recursos({ resourcesPath: "R", existe: () => true, plataforma });
  assert.equal(de("darwin").mingit, join("R", "git"));
  assert.equal(de("win32").mingit, join("R", "mingit"));
  assert.equal(gitDoMinGit("G", "darwin"), join("G", "bin", "git"));
  assert.equal(gitDoMinGit("G", "win32"), join("G", "cmd", "git.exe"));
});

test("ambiente dos serviços: PATH do Mac com o que o app traz na frente e o Homebrew no fim, sem nada do Git Bash", () => {
  const opcoes = { node: NODE, motor: MOTOR, workspace: WS, mingit: `${APP}/Resources/git`, runtime: `${DADOS}/openclaw`, claude: `${DADOS}/claude`, bin: `${DADOS}/bin`, gh: `${DADOS}/gh/bin`, pgDump: "/p/pg_dump" };
  const e = ambienteDosServicos({ PATH: "/usr/bin:/bin", HOME: "/Users/ana", BRAIN_PERFIL: "outro" }, opcoes, "darwin");
  assert.equal(e.PATH, [`${APP}/MacOS`, `${DADOS}/bin`, `${DADOS}/gh/bin`, `${APP}/Resources/git/bin`, "/usr/bin", "/bin", "/opt/homebrew/bin", "/usr/local/bin"].join(":"));
  assert.equal(e.Path, undefined);
  assert.equal(e.BRAIN_BASH, undefined);
  assert.equal(e.CLAUDE_CODE_GIT_BASH_PATH, undefined);
  assert.equal(e.BRAIN_PERFIL, undefined);
  assert.equal(e.LANG, "en_US.UTF-8");
  assert.equal(e.OPENCLAW_DISABLE_BONJOUR, "1");
  assert.deepEqual([e.ELECTRON_RUN_AS_NODE, e.BRAIN_SUPERVISOR, e.BRAIN_PG_DUMP], ["1", "desktop", "/p/pg_dump"]);
  assert.equal(ambienteDosServicos({ PATH: "/bin", LANG: "pt_BR.UTF-8" }, opcoes, "darwin").LANG, "pt_BR.UTF-8");
  assert.match(ambienteDosServicos({}, opcoes, "darwin").PATH, /:\/usr\/bin:\/bin:/, "sem PATH nenhum ainda acha o bash");
});

test("npm e npx: sh com aspas que aguentam espaço e apóstrofo, e sempre no modo Node", () => {
  const a = atalhosDoNpm({ node: "/Users/ana d'or/node", npm: "/R r/npm/bin/npm-cli.js" }, "darwin");
  assert.deepEqual(Object.keys(a), ["npm", "npx"]);
  assert.equal(a.npm, `#!/bin/sh\nexport ELECTRON_RUN_AS_NODE=1\nexec '/Users/ana d'\\''or/node' '/R r/npm/bin/npm-cli.js' "$@"\n`);
  assert.match(a.npx, /'\/R r\/npm\/bin\/npx-cli\.js'/);
});

test("ps e lsof: pid, pai e linha com espaço; o executável é o primeiro arquivo de cada processo", () => {
  assert.deepEqual(lerPs(`  10     1 ${NODE} ${MOTOR}/ops/x.mjs\n\n 11 10 openclaw-gateway\nlixo\n`), [
    { ProcessId: 10, ParentProcessId: 1, CommandLine: `${NODE} ${MOTOR}/ops/x.mjs` }, { ProcessId: 11, ParentProcessId: 10, CommandLine: "openclaw-gateway" },
  ]);
  const m = lerExecutaveis(`p10\nftxt\nn${NODE}\nftxt\nn/usr/lib/dyld\np11\nftxt\nn/bin/bash\n`);
  assert.deepEqual([...m], [[10, NODE], [11, "/bin/bash"]]);
});

test("árvore: filhos e netos, sem os de fora e sem laço", () => {
  const p = (ProcessId, ParentProcessId) => ({ ProcessId, ParentProcessId });
  assert.deepEqual(descendentes([p(2, 1), p(3, 2), p(4, 3), p(5, 1), p(6, 2)], 2), [3, 6, 4]);
  assert.deepEqual(descendentes([p(2, 3), p(3, 2)], 2), [3]);
});

test("varredura: o node do app (mesmo com outro título), o git dele, a pasta de dados e o serviço desta raiz; nunca o app nem o Postgres", () => {
  const lista = [
    { ProcessId: 1, ExecutablePath: `${APP}/MacOS/Revy`, CommandLine: `${APP}/MacOS/Revy` },
    { ProcessId: 2, ExecutablePath: NODE, CommandLine: "openclaw-gateway" },
    { ProcessId: 3, ExecutablePath: `${APP}/Resources/postgres/bin/postgres`, CommandLine: `${APP}/Resources/postgres/bin/postgres -D ${DADOS}/banco/pg` },
    { ProcessId: 4, ExecutablePath: `${APP}/Resources/git/libexec/git-core/git`, CommandLine: "git status" },
    { ProcessId: 5, ExecutablePath: `${DADOS}/claude-code/node_modules/@anthropic-ai/claude-code/bin/claude.exe`, CommandLine: "claude" },
    { ProcessId: 6, ExecutablePath: "/opt/homebrew/bin/node", CommandLine: "node outra.mjs" },
    { ProcessId: 7, ExecutablePath: null, CommandLine: `/velho/node ${MOTOR}/ops/operacao/servico.mjs rodar painel --raiz ${WS}` },
    { ProcessId: 8, ExecutablePath: null, CommandLine: `/velho/node ${MOTOR}/ops/operacao/servico.mjs rodar painel --raiz ${WS} 2` },
    { ProcessId: 9, ExecutablePath: `${APP}/Frameworks/Revy Helper.app/Contents/MacOS/Revy Helper`, CommandLine: `Revy Helper --user-data-dir=${DADOS}` },
  ];
  const identidade = { node: NODE, mingit: `${APP}/Resources/git`, dados: DADOS, motor: MOTOR, workspace: WS };
  assert.deepEqual(processosDoApp(lista, identidade), [2, 4, 5, 7]);
  assert.equal(donoDaPorta(lista[1], identidade), "app");
  assert.equal(donoDaPorta(lista[5], identidade), "outro");
});

test("node ao lado do app: já vem no pacote; faltando, é erro (criar quebraria a assinatura), menos no desenvolvimento", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "mac-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  writeFileSync(join(pasta, "Revy"), "app");
  assert.throws(() => garantirNode(join(pasta, "Revy"), "darwin"), /incompleta/);
  writeFileSync(join(pasta, "node"), "node assinado, de outro tamanho");
  assert.equal(garantirNode(join(pasta, "Revy"), "darwin"), join(pasta, "node"));
  rmSync(join(pasta, "node"));
  writeFileSync(join(pasta, "Electron"), "electron");
  garantirNode(join(pasta, "Electron"), "darwin");
  assert.equal(existsSync(join(pasta, "node")), true);
});

test("banco: sem socket Unix no Mac; postmaster.pid que hoje é de outro programa sai sem ninguém receber sinal", async (t) => {
  assert.equal(argumentosDeSubir({ dados: "/d", porta: 5555, log: "/l", plataforma: "darwin" })[6], "-p 5555 -c listen_addresses=127.0.0.1 -c unix_socket_directories=");
  assert.equal(argumentosDeSubir({ dados: "/d", porta: 5555, log: "/l", plataforma: "win32" })[6], "-p 5555 -c listen_addresses=127.0.0.1");
  const dados = join(mkdtempSync(join(tmpdir(), "mac-")), "pg");
  t.after(() => rmSync(dados, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(dados);
  writeFileSync(join(dados, "PG_VERSION"), "16\n");
  writeFileSync(join(dados, "postmaster.pid"), "4321\n/x\n");
  const perguntados = [];
  const banco = bancoEmbutido({ bin: "/nao/existe", dados, porta: 1, senha: "x", plataforma: "darwin", ehPostgres: (pid) => { perguntados.push(pid); return false; } });
  assert.equal(await banco.rodando(), false);
  assert.deepEqual(perguntados, [4321]);
  assert.equal(existsSync(join(dados, "postmaster.pid")), false);
  assert.deepEqual(await banco.parar(), { modo: "parado" });
});

test("gh e tar por plataforma: zip da arquitetura do Mac, sem a pasta da versão", () => {
  assert.equal(ghDaPlataforma("darwin", "arm64"), GH_MAC.arm64);
  assert.match(ghDaPlataforma("darwin", "x64").url, /macOS_amd64\.zip$/);
  assert.equal(ghDaPlataforma("win32", "x64"), GH);
  assert.equal(ghDaPasta("g", "darwin"), join("g", "bin", "gh"));
  assert.equal(ghDaPasta("g", "win32"), join("g", "bin", "gh.exe"));
  assert.equal(ambienteDoGh({}, "darwin").GH_BROWSER, "true");
  assert.equal(tarDoSistema("darwin"), "/usr/bin/tar");
  assert.match(tarDoSistema("win32"), /tar\.exe$/);
});
