import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, renameSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, sep, win32 } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";
import { versaoFixa, pastaDoRuntime, runtimeEmDia, versaoDoRuntime, acharNpm, rodarNpm, instalarRuntime, instalarDoPacote } from "./instalar-runtime.mjs";

function motorTemporario(fixa = "2026.9.6", instalada = null) {
  const motor = mkdtempSync(join(tmpdir(), "runtime-"));
  writeFileSync(join(motor, "package.json"), JSON.stringify({ brain: { openclaw: fixa } }));
  if (instalada) {
    mkdirSync(join(motor, "runtime", "node_modules", "openclaw"), { recursive: true });
    writeFileSync(join(motor, "runtime", "node_modules", "openclaw", "package.json"), JSON.stringify({ version: instalada }));
    writeFileSync(join(motor, "runtime", ".completo"), `${instalada}\n`);
  }
  return motor;
}

test("versão fixa do OpenClaw e do Node lidas do package.json do motor", () => {
  assert.equal(versaoFixa(), "2026.9.6");
  const pkg = JSON.parse(readFileSync(join(raizDoMotor(), "package.json"), "utf8"));
  assert.equal(pkg.engines.node, ">=24.16 <25");
  assert.equal(readFileSync(join(raizDoMotor(), ".nvmrc"), "utf8").trim(), "24");
});

test("runtime/ e estado/ ficam fora do git do motor (R4)", () => {
  const linhas = readFileSync(join(raizDoMotor(), ".gitignore"), "utf8").split(/\r?\n/);
  assert.ok(["runtime/", "runtime.novo/", "runtime.velho/", "estado/"].every((l) => linhas.includes(l)));
});

test("pastaDoRuntime e versaoDoRuntime leem do disco a cada chamada", () => {
  const motor = motorTemporario();
  assert.equal(pastaDoRuntime(motor), join(motor, "runtime"));
  assert.equal(versaoDoRuntime(motor), null);
  mkdirSync(join(motor, "runtime", "node_modules", "openclaw"), { recursive: true });
  writeFileSync(join(motor, "runtime", "node_modules", "openclaw", "package.json"), JSON.stringify({ version: "1.2.3" }));
  assert.equal(versaoDoRuntime(motor), "1.2.3");
  writeFileSync(join(motor, "runtime", "node_modules", "openclaw", "package.json"), "{ruim");
  assert.equal(versaoDoRuntime(motor), null);
});

test("pastaDoRuntime: BRAIN_RUNTIME (app de desktop) manda; sem ele, runtime/ do motor", () => {
  const motor = motorTemporario();
  const fora = mkdtempSync(join(tmpdir(), "runtime-app-"));
  assert.equal(pastaDoRuntime(motor, { env: { BRAIN_RUNTIME: fora } }), fora);
  assert.equal(pastaDoRuntime(motor, { env: {} }), join(motor, "runtime"));
});

test("acharNpm: ao lado do node no Windows, em lib/node_modules nos outros", () => {
  const sempre = () => true;
  assert.equal(acharNpm({ node: "C:\\n\\node.exe", plataforma: "win32", existe: sempre }), win32.join("C:\\n", "node_modules", "npm", "bin", "npm-cli.js"));
  assert.equal(acharNpm({ node: "/u/bin/node", plataforma: "linux", existe: sempre }), posix.join("/u/bin", "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"));
  assert.equal(acharNpm({ node: "/u/bin/node", plataforma: "linux", existe: () => false }), null);
});

test("rodarNpm roda node npm-cli.js sem shell e lança sem npm", () => {
  const chamadas = [];
  const executar = (...a) => { chamadas.push(a); return { status: 0, stderr: "" }; };
  rodarNpm(["ls"], { cwd: "/x", node: "/n/node", npm: "/n/npm-cli.js", executar });
  assert.equal(chamadas[0][0], "/n/node");
  assert.deepEqual(chamadas[0][1], ["/n/npm-cli.js", "ls"]);
  assert.equal(chamadas[0][2].cwd, "/x");
  assert.notEqual(chamadas[0][2].shell, true);
  assert.throws(() => rodarNpm(["ls"], { cwd: "/x", npm: null, executar }), /npm não encontrado ao lado do Node/);
});

test("instalarRuntime em dia não chama o npm; diferente instala a versão fixa no runtime do motor", () => {
  const chamadas = [];
  const executar = (...a) => { chamadas.push(a); return { status: 0, stderr: "" }; };
  const npm = "/n/npm-cli.js";
  assert.equal(instalarRuntime({ motor: motorTemporario("2026.9.6", "2026.9.6"), node: "/n/node", npm, executar }), "em-dia");
  assert.equal(chamadas.length, 0);
  const motor = motorTemporario("2026.9.6", "2026.1.1");
  assert.equal(instalarRuntime({ motor, node: "/n/node", npm, executar }), "instalado");
  assert.deepEqual(chamadas[0].slice(1)[0], [npm, "install", "--prefix", join(motor, "runtime.novo"), "--no-fund", "--no-audit", "--save-exact", "openclaw@2026.9.6"]);
});

// npm falso: com status 0, deixa no --prefix o openclaw da versão pedida, cortado ou não; com outro, só um pedaço.
const npmQue = (status, visto = []) => (node, args) => {
  const prefixo = args[args.indexOf("--prefix") + 1];
  visto.push(prefixo);
  const pasta = join(prefixo, "node_modules", "openclaw");
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, "package.json"), JSON.stringify({ version: args.at(-1).split("@")[1] }));
  return { status, stderr: "cortado" };
};

test("npm que falha, uma vez ou duas: o runtime que funcionava fica inteiro, e não sobra pasta da tentativa", () => {
  const motor = motorTemporario("2026.9.6", "2026.1.1");
  const opcoes = { motor, node: "/n/node", npm: "/n/npm-cli.js" };
  for (let vez = 0; vez < 2; vez++) {
    assert.throws(() => instalarRuntime({ ...opcoes, executar: npmQue(1) }), /npm não instalou o OpenClaw 2026\.9\.6: cortado/);
    assert.equal(versaoDoRuntime(motor), "2026.1.1");
    assert.equal(readFileSync(join(motor, "runtime", ".completo"), "utf8"), "2026.1.1\n");
    assert.equal(existsSync(join(motor, "runtime.novo")), false);
  }
  // Forçado em dia, a mesma coisa.
  const emDia = motorTemporario("2026.9.6", "2026.9.6");
  assert.throws(() => instalarRuntime({ motor: emDia, node: "/n/node", npm: "/n/npm-cli.js", forcar: true, executar: npmQue(1) }), /cortado/);
  assert.equal(runtimeEmDia(emDia), true);
});

test("runtime novo vai numa pasta ao lado e só troca de lugar com o velho depois do npm; a marca vem junto", () => {
  const motor = motorTemporario("2026.9.6", "2026.9.6");
  writeFileSync(join(motor, "runtime", ".completo"), ""); // pela metade
  const visto = [];
  assert.equal(instalarRuntime({ motor, node: "/n/node", npm: "/n/npm-cli.js", executar: npmQue(0, visto) }), "instalado");
  assert.deepEqual(visto, [join(motor, "runtime.novo")]);
  assert.equal(runtimeEmDia(motor), true);
  for (const p of ["runtime.novo", "runtime.velho"]) assert.equal(existsSync(join(motor, p)), false);
});

test("troca cortada entre os dois nomes: o velho volta para o lugar antes de qualquer outra coisa", () => {
  const motor = motorTemporario("2026.9.6", "2026.9.6");
  renameSync(join(motor, "runtime"), join(motor, "runtime.velho"));
  mkdirSync(join(motor, "runtime.novo"));
  assert.equal(instalarRuntime({ motor, node: "/n/node", npm: "/n/npm-cli.js", executar: () => assert.fail("o velho estava em dia") }), "em-dia");
  for (const p of ["runtime.novo", "runtime.velho"]) assert.equal(existsSync(join(motor, p)), false);
});

test("npm que falha: lança com a última linha, nada de 'em-dia'", () => {
  const executar = () => ({ status: 1, stderr: "a\nERR 404\n" });
  assert.throws(() => instalarRuntime({ motor: motorTemporario(), node: "/n/node", npm: "/n/npm-cli.js", executar }), /npm não instalou o OpenClaw 2026\.9\.6: ERR 404/);
});

// rename falso: falha com `codigo` quando a origem é uma das pastas de `falhaDe` (runtime, runtime.novo, runtime.velho), `vezes`
// vezes cada (Infinity: sempre); o resto é o rename de verdade.
const renomearQue = (codigo, { falhaDe, vezes = Infinity }) => {
  const falhas = new Map();
  const pastas = [falhaDe].flat();
  return (de, para) => {
    const n = falhas.get(de) ?? 0;
    if (pastas.some((p) => de.endsWith(`${sep}${p}`)) && n < vezes) {
      falhas.set(de, n + 1);
      throw Object.assign(new Error(`${codigo}: operation not permitted, rename '${de}' -> '${para}'`), { code: codigo });
    }
    renameSync(de, para);
  };
};

test("EPERM e EBUSY na troca: tenta de novo com espera e troca (R7)", () => {
  for (const codigo of ["EPERM", "EBUSY"]) {
    const motor = motorTemporario("2026.9.6", "2026.1.1");
    const esperas = [];
    const renomear = renomearQue(codigo, { falhaDe: "runtime", vezes: 3 });
    assert.equal(instalarRuntime({ motor, node: "/n/node", npm: "/n/npm-cli.js", executar: npmQue(0), renomear, dormir: (ms) => esperas.push(ms) }), "instalado");
    assert.equal(esperas.length, 3, codigo);
    assert.ok(esperas.every((ms) => ms > 0 && ms <= 2_000));
    assert.equal(runtimeEmDia(motor), true);
  }
});

test("EPERM que não passa: o OpenClaw de antes fica no lugar e a frase diz por quê e o que fazer (R7)", () => {
  for (const falhaDe of ["runtime", "runtime.novo"]) {
    const motor = motorTemporario("2026.9.6", "2026.1.1");
    const esperas = [];
    const renomear = renomearQue("EPERM", { falhaDe });
    assert.throws(
      () => instalarRuntime({ motor, node: "/n/node", npm: "/n/npm-cli.js", executar: npmQue(0), renomear, dormir: (ms) => esperas.push(ms) }),
      (e) => {
        assert.doesNotMatch(e.message, /operation not permitted/);
        assert.match(e.message, /OpenClaw de antes continua no lugar e funcionando/);
        assert.match(e.message, /antivírus/);
        assert.match(e.message, /janela aberta na pasta/);
        assert.match(e.message, /rode o comando de novo/);
        return true;
      },
      falhaDe,
    );
    assert.ok(esperas.length >= 3, falhaDe);
    assert.equal(versaoDoRuntime(motor), "2026.1.1", falhaDe);
    assert.equal(readFileSync(join(motor, "runtime", ".completo"), "utf8"), "2026.1.1\n");
  }
});

test("EPERM na primeira instalação, sem OpenClaw de antes: não promete um que não existe (R7)", () => {
  const motor = motorTemporario("2026.9.6");
  const renomear = renomearQue("EPERM", { falhaDe: "runtime.novo" });
  assert.throws(
    () => instalarRuntime({ motor, node: "/n/node", npm: "/n/npm-cli.js", executar: npmQue(0), renomear, dormir: () => {} }),
    (e) => !/de antes/.test(e.message) && /antivírus/.test(e.message) && /rode o comando de novo/.test(e.message),
  );
});

test("EPERM também ao pôr o de antes de volta: a frase diz onde ele ficou, e a próxima rodada o devolve (R7)", () => {
  const motor = motorTemporario("2026.9.6", "2026.1.1");
  const renomear = renomearQue("EPERM", { falhaDe: ["runtime.novo", "runtime.velho"] });
  assert.throws(
    () => instalarRuntime({ motor, node: "/n/node", npm: "/n/npm-cli.js", executar: npmQue(0), renomear, dormir: () => {} }),
    (e) => e.message.includes(join(motor, "runtime.velho")) && /volta para o lugar/.test(e.message) && !/continua no lugar/.test(e.message),
  );
  // A próxima rodada põe o de antes no lugar antes do npm; com o npm falhando, é ele que fica.
  assert.throws(() => instalarRuntime({ motor, node: "/n/node", npm: "/n/npm-cli.js", executar: npmQue(1) }), /cortado/);
  assert.equal(versaoDoRuntime(motor), "2026.1.1");
});

test("erro de troca que não é de arquivo preso não se repete (R7)", () => {
  const motor = motorTemporario("2026.9.6", "2026.1.1");
  const esperas = [];
  const renomear = renomearQue("ENOSPC", { falhaDe: "runtime" });
  assert.throws(() => instalarRuntime({ motor, node: "/n/node", npm: "/n/npm-cli.js", executar: npmQue(0), renomear, dormir: (ms) => esperas.push(ms) }), /ENOSPC/);
  assert.equal(esperas.length, 0);
  assert.equal(versaoDoRuntime(motor), "2026.1.1");
});

test("executar que devolve promessa (o app lê o log do npm): rodarNpm e instalarRuntime devolvem promessa, com o mesmo fim", async () => {
  const lento = (status) => (node, args) => Promise.resolve(npmQue(status)(node, args));
  const r = rodarNpm(["ls"], { cwd: "/x", node: "/n/node", npm: "/n/npm-cli.js", executar: async () => ({ status: 0, stderr: "cortado" }) });
  assert.equal(typeof r.then, "function");
  assert.deepEqual(await r, { status: 0, stderr: "cortado" });
  const motor = motorTemporario("2026.9.6", "2026.1.1");
  const opcoes = { motor, node: "/n/node", npm: "/n/npm-cli.js" };
  await assert.rejects(instalarRuntime({ ...opcoes, executar: lento(1) }), /npm não instalou o OpenClaw 2026\.9\.6: cortado/);
  assert.equal(versaoDoRuntime(motor), "2026.1.1");
  assert.equal(existsSync(join(motor, "runtime.novo")), false);
  assert.equal(await instalarRuntime({ ...opcoes, executar: lento(0) }), "instalado");
  assert.equal(runtimeEmDia(motor), true);
});

// Extrator falso: deixa em `destino` o openclaw da versão dada (com o .bin, ou não) e devolve o status.
const extrairQue = ({ versao = "2026.9.6", bin = true, status = 0, stderr = "" } = {}, visto = []) => async (arquivo, destino) => {
  visto.push([arquivo, destino]);
  mkdirSync(join(destino, "node_modules", "openclaw"), { recursive: true });
  writeFileSync(join(destino, "node_modules", "openclaw", "package.json"), JSON.stringify({ version: versao }));
  if (bin) {
    mkdirSync(join(destino, "node_modules", ".bin"), { recursive: true });
    writeFileSync(join(destino, "node_modules", ".bin", "openclaw"), "#!/bin/sh\n");
  }
  return { status, stderr };
};

test("instalarDoPacote: extrai o pacote numa pasta ao lado, marca completo e troca; em dia, não extrai", async () => {
  const visto = [];
  const motor = motorTemporario("2026.9.6", "2026.1.1");
  assert.equal(await instalarDoPacote({ motor, arquivo: "/r/openclaw-2026.9.6.tgz", extrair: extrairQue({}, visto) }), "instalado");
  assert.deepEqual(visto, [["/r/openclaw-2026.9.6.tgz", join(motor, "runtime.novo")]]);
  assert.equal(runtimeEmDia(motor), true);
  for (const p of ["runtime.novo", "runtime.velho"]) assert.equal(existsSync(join(motor, p)), false);
  assert.equal(await instalarDoPacote({ motor, arquivo: "/r/x.tgz", extrair: extrairQue({}, visto) }), "em-dia");
  assert.equal(visto.length, 1);
});

test("instalarDoPacote: pacote que falha, de outra versão ou sem o .bin lança e não toca no runtime que havia", async () => {
  const casos = [
    [extrairQue({ status: 1, stderr: "tar.exe: Error opening archive\n" }), /tar\.exe: Error opening archive/],
    [extrairQue({ versao: "2026.1.2" }), /veio a versão 2026\.1\.2/],
    [extrairQue({ bin: false }), /falta node_modules\/\.bin\/openclaw/],
    [async () => { throw new Error("spawn tar.exe ENOENT"); }, /ENOENT/],
  ];
  for (const [extrair, erro] of casos) {
    const motor = motorTemporario("2026.9.6", "2026.1.1");
    await assert.rejects(instalarDoPacote({ motor, arquivo: "/r/p.tgz", extrair }), erro);
    assert.equal(versaoDoRuntime(motor), "2026.1.1");
    assert.equal(readFileSync(join(motor, "runtime", ".completo"), "utf8"), "2026.1.1\n");
    assert.equal(existsSync(join(motor, "runtime.novo")), false);
  }
});
