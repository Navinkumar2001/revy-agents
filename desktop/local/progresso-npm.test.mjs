import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fracaoDoArquivo, leitorDoNpm, npmQueConta } from "./progresso-npm.mjs";

// Trecho no formato do log silly do npm 11 instalando o openclaw (gravado em 21 dez 2026, encurtado).
const LOG = [
  "npm verbose cli C:\\node.exe C:\\npm-cli.js",
  "npm http fetch GET 200 https://registry.npmjs.org/openclaw 1037ms (cache miss)",
  "npm silly placeDep ROOT openclaw@2026.9.6 OK for:  want: 2026.9.6",
  "npm silly placeDep ROOT ms@2.1.3 OK for: debug@4.4.1 want: ^2.1.3",
  "npm silly placeDep ROOT ws@8.18.0 OK for: openclaw@2026.9.6 want: ^8.18.0",
  "npm silly placeDep node_modules/x ms@2.0.0 OK for: x@1.0.0 want: 2.0.0",
  "npm silly reify moves {}",
  "npm http cache openclaw@https://registry.npmjs.org/openclaw/-/openclaw-2026.9.6.tgz 0ms (cache hit)",
  "npm silly tarball no local data for openclaw@https://registry.npmjs.org/openclaw/-/openclaw-2026.9.6.tgz. Extracting by manifest.",
  "npm http fetch GET 200 https://registry.npmjs.org/openclaw/-/openclaw-2026.9.6.tgz 21589ms (cache miss)",
  "npm silly tarball no local data for ms@https://registry.npmjs.org/ms/-/ms-2.1.3.tgz. Extracting by manifest.",
  "npm http fetch GET 200 https://registry.npmjs.org/ms/-/ms-2.1.3.tgz 40ms (cache miss)",
  "npm http fetch GET 200 https://registry.npmjs.org/ws/-/ws-8.18.0.tgz 40ms (cache miss)",
  "npm http fetch GET 200 https://registry.npmjs.org/ms/-/ms-2.0.0.tgz 40ms (cache miss)",
  "npm info run openclaw@2026.9.6 postinstall node_modules/openclaw node scripts/postinstall-bundled-plugins.mjs",
  "npm info ok",
];

test("leitorDoNpm: resolver, baixar (o pacote principal pesa mais) e scripts, sempre para frente e abaixo do teto", () => {
  const comecou = [];
  const ler = leitorDoNpm({ raiz: "openclaw", pesoDaRaiz: 0.45, aoComecarA: (n) => comecou.push(n) });
  const saidas = LOG.map((l) => ler(l));
  const dadas = saidas.filter(Boolean);
  assert.equal(saidas[0], null, "linha que não é de progresso");
  for (let i = 1; i < dadas.length; i++) assert.ok(dadas[i].fracao >= dadas[i - 1].fracao, "a fração não volta");
  for (const d of dadas) assert.ok(d.fracao <= d.teto && d.teto <= 0.99);
  // Resolvendo: abaixo de 0,12, sem total.
  assert.ok(saidas[2].fracao > 0 && saidas[5].fracao < 0.12 && saidas[5].teto === 0.12);
  // Baixando: antes do pacote principal o teto é a parte dele; depois dele, a fração passa da parte dele.
  assert.equal(saidas[6].fracao, 0.12);
  assert.ok(saidas[6].teto > 0.12 && saidas[6].teto < 0.6);
  assert.ok(saidas[9].fracao >= saidas[6].teto - 1e-9);
  assert.equal(saidas[9].teto, 0.95);
  // Os outros três de quatro escolhidos: 3/3 da parte deles.
  assert.equal(saidas[13].fracao, 0.95);
  assert.deepEqual(saidas[14], { fracao: 0.95, teto: 0.99 });
  assert.deepEqual(comecou, ["openclaw", "ms"]);
});

test("leitorDoNpm: pacote com escopo; o .tgz de outro pacote do mesmo escopo não conta como o principal", () => {
  const ler = leitorDoNpm({ raiz: "@anthropic-ai/claude-code", pesoDaRaiz: 0.05 });
  ler("npm silly placeDep ROOT @anthropic-ai/claude-code@2.1.353 OK for:  want: 2.1.353");
  ler("npm silly placeDep ROOT @anthropic-ai/claude-code-win32-x64@2.1.353 OK for: @anthropic-ai/claude-code@2.1.353 want: 2.1.353");
  ler("npm silly reify moves {}");
  const binario = ler("npm http fetch GET 200 https://registry.npmjs.org/@anthropic-ai/claude-code-win32-x64/-/claude-code-win32-x64-2.1.353.tgz 2854ms (cache miss)");
  assert.ok(binario.fracao > 0.9 && binario.fracao < 0.95, "o binário é o outro pacote, não o principal");
  const raiz = ler("npm http fetch GET 200 https://registry.npmjs.org/@anthropic-ai/claude-code/-/claude-code-2.1.353.tgz 75ms (cache miss)");
  assert.equal(raiz.fracao, 0.95);
});

test("npmQueConta: roda sem travar, passa cada linha, e o stderr que volta é só o que não é log", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "npm-falso-"));
  const falso = join(pasta, "npm-cli.js");
  writeFileSync(falso, [
    "const a = process.argv.slice(2);",
    "process.stderr.write('npm silly placeDep ROOT a@1.0.0 OK for: \\r\\n');",
    "process.stderr.write('npm http fetch GET 200 https://r/a/-/a-1.0.0.tgz 1ms\\n');",
    "process.stderr.write('npm error code E404\\nnpm error 404 Not Found - ' + a.join(' ') + '\\n');",
    "process.stdout.write('added 1 package\\n');",
    "process.exit(a.includes('falhar') ? 1 : 0);",
  ].join("\n"));
  const linhas = [];
  const executar = npmQueConta((l) => linhas.push(l));
  const r = await executar(process.execPath, [falso, "install", "falhar"], { cwd: pasta, encoding: "utf8", shell: false });
  assert.equal(r.status, 1);
  assert.deepEqual(linhas.slice(0, 2), ["npm silly placeDep ROOT a@1.0.0 OK for: ", "npm http fetch GET 200 https://r/a/-/a-1.0.0.tgz 1ms"]);
  assert.match(r.stderr, /npm error 404 Not Found - install falhar --loglevel=silly\n$/);
  assert.doesNotMatch(r.stderr, /placeDep|http fetch/);
  assert.equal((await executar(process.execPath, [falso, "install"], { cwd: pasta })).status, 0);
  // Quem lê a linha não derruba a instalação.
  assert.equal((await npmQueConta(() => { throw new Error("x"); })(process.execPath, [falso], { cwd: pasta })).status, 0);
  // Sem executável: status 1, sem lançar.
  assert.equal((await executar(join(pasta, "nao-existe.exe"), [falso], { cwd: pasta })).status, 1);
});

test("fracaoDoArquivo: tamanho contra o esperado, de 0 a 1; sem arquivo ou sem esperado, null", () => {
  assert.equal(fracaoDoArquivo("a", 200, { tamanho: () => 50 }), 0.25);
  assert.equal(fracaoDoArquivo("a", 200, { tamanho: () => 500 }), 1);
  assert.equal(fracaoDoArquivo("a", null, { tamanho: () => 50 }), null);
  assert.equal(fracaoDoArquivo("a", 200, { tamanho: () => { throw new Error("ENOENT"); } }), null);
});
