import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { CONJUNTO_LOCAL, ehDoServico, instalar, montarTarefas, parar, reiniciar, rodar } from "./servico.mjs";

const NODE = "C:\\Runtimes\\node24\\node.exe";
const AMBIENTE = { SystemRoot: "C:\\Windows", ProgramFiles: "C:\\Program Files" };

// Workspace de uma instalação local: git (o log do serviço fica no git-dir) e o cliente.json do modelo.
function workspaceLocal(cliente = { local: true, perfil: "revy", prefixoUnits: "revy-" }) {
  const ws = mkdtempSync(join(tmpdir(), "servico-local-"));
  execFileSync("git", ["init", "-q", ws]);
  mkdirSync(join(ws, "config"));
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify(cliente));
  return ws;
}

// Agendador e PowerShell de mentira: guarda as chamadas; o PowerShell devolve `processos` no formato do ConvertTo-Json.
function sistema(processos = []) {
  const chamadas = [];
  const executar = (comando, args) => {
    chamadas.push([comando, ...args]);
    if (comando === "whoami") return { status: 0, stdout: "maquina\\dono\r\n", stderr: "" };
    if (comando === "powershell") return { status: 0, stdout: JSON.stringify(processos), stderr: "" };
    return { status: 0, stdout: "", stderr: "" };
  };
  return { chamadas, executar };
}

const linhaDoServico = (nome, raiz) => `"C:\\WINDOWS\\System32\\conhost.exe" --headless "${NODE}" "C:\\motor\\ops\\operacao\\servico.mjs" rodar ${nome} --raiz "${raiz}"`;

test("montarTarefas local: só gateway, painel, timer, timer-lento e vigia", () => {
  assert.deepEqual(montarTarefas({ local: true, tunel: true }).map((t) => t.nome), ["gateway", "painel", "timer", "timer-lento", "vigia"]);
  assert.deepEqual([...CONJUNTO_LOCAL], ["gateway", "painel", "timer", "timer-lento", "vigia"]);
  assert.ok(Object.isFrozen(CONJUNTO_LOCAL));
});

test("instalar no Windows, local: registra as cinco com o prefixo do cliente e sobe gateway e painel, mesmo com cloudflared", () => {
  const ws = workspaceLocal();
  const s = sistema();
  // existe() diz sim a tudo, inclusive ao cloudflared e ao ~/.cloudflared/config.yml.
  instalar({ raiz: ws, node: NODE, ambiente: AMBIENTE, plataforma: "win32", existe: () => true, executar: s.executar, pastaDosXml: mkdtempSync(join(tmpdir(), "servico-xml-")), casa: "C:\\Users\\amigo" });
  const criadas = s.chamadas.filter((c) => c[0] === "schtasks" && c[1] === "/Create").map((c) => c[3]);
  const disparadas = s.chamadas.filter((c) => c[0] === "schtasks" && c[1] === "/Run").map((c) => c[3]);
  assert.deepEqual(criadas, ["revy-gateway", "revy-painel", "revy-timer", "revy-timer-lento", "revy-vigia"]);
  assert.deepEqual(disparadas, ["revy-gateway", "revy-painel"]);
});

test("rodar, local: exporta BRAIN_PERFIL do cliente.json e põe a pasta do node na frente do PATH", () => {
  const ws = workspaceLocal();
  const bash = "C:\\Program Files\\Git\\bin\\bash.exe";
  const motor = join(ws, "motor");
  let env;
  const executar = (comando, args, opcoes) => ((env = opcoes.env), { status: 0 });
  const opcoes = { raiz: ws, motor, node: NODE, bash, executar };
  rodar("gateway", { ...opcoes, ambiente: { Path: "C:\\Windows\\System32" } });
  assert.equal(env.BRAIN_PERFIL, "revy");
  // O node do serviço antes do Git Bash: o gateway.sh e o openclaw acham o mesmo node pelo PATH.
  assert.deepEqual(env.Path.split(delimiter), [dirname(NODE), dirname(bash), resolve(dirname(bash), "..", "usr", "bin"), "C:\\Windows\\System32"]);
  rodar("gateway", { ...opcoes, ambiente: { BRAIN_PERFIL: "outro", Path: "x" } });
  assert.equal(env.BRAIN_PERFIL, "outro");
  rodar("painel", { ...opcoes, ambiente: { Path: "x" } });
  assert.equal(env.BRAIN_PERFIL, "revy");
});

test("rodar fora do modo local: o perfil do cliente.json vai ao filho, mas o PATH não ganha a pasta do node", () => {
  const ws = workspaceLocal({ perfil: "revy" });
  const bash = "C:\\Program Files\\Git\\bin\\bash.exe";
  let env;
  const executar = (comando, args, opcoes) => ((env = opcoes.env), { status: 0 });
  rodar("gateway", { raiz: ws, motor: join(ws, "motor"), node: NODE, bash, ambiente: { Path: "C:\\Windows\\System32" }, executar });
  assert.equal(env.BRAIN_PERFIL, "revy");
  assert.equal(env.Path.split(delimiter)[0], dirname(bash));
  // Sem perfil em lugar nenhum, a variável nem aparece.
  const semPerfil = workspaceLocal({});
  rodar("gateway", { raiz: semPerfil, motor: join(semPerfil, "motor"), node: NODE, bash, ambiente: { Path: "x" }, executar });
  assert.equal("BRAIN_PERFIL" in env, false);
});

// Duas instalações no mesmo PC: o gateway deste workspace, o de outro workspace (com nome parecido), os órfãos.
function processosDeDoisWorkspaces(ws) {
  return [
    { ProcessId: 20, CommandLine: linhaDoServico("gateway", ws) },
    { ProcessId: 21, CommandLine: linhaDoServico("gateway", "C:\\outro") },
    { ProcessId: 22, CommandLine: `"${NODE}" C:\\motor\\node_modules\\openclaw\\openclaw.mjs --profile revy gateway` },
    { ProcessId: 23, CommandLine: `"${NODE}" C:\\motor\\node_modules\\openclaw\\openclaw.mjs gateway` },
    { ProcessId: 24, CommandLine: linhaDoServico("gateway", `${ws}-teste`) },
    { ProcessId: 25, CommandLine: `"${NODE}" C:\\motor\\node_modules\\openclaw\\openclaw.mjs --profile revy-teste gateway` },
    { ProcessId: 30, CommandLine: linhaDoServico("painel", ws) },
  ];
}

test("reiniciar no Windows, local: mata só o gateway deste workspace e o órfão do perfil do cliente.json", () => {
  const ws = workspaceLocal();
  const s = sistema(processosDeDoisWorkspaces(ws));
  const r = reiniciar(["gateway"], { raiz: ws, plataforma: "win32", ambiente: {}, executar: s.executar, pidProprio: 1 });
  assert.deepEqual(r, [{ nome: "gateway", mortos: [20, 22], subiu: true }]);
  assert.deepEqual(s.chamadas.filter((c) => c[0] === "taskkill").map((c) => c[2]), ["20", "22"]);
  assert.deepEqual(s.chamadas.filter((c) => c[0] === "schtasks"), [["schtasks", "/Run", "/TN", "revy-gateway"]]);
});

test("parar mata a mesma árvore e não dispara a tarefa", () => {
  const ws = workspaceLocal();
  const s = sistema(processosDeDoisWorkspaces(ws));
  const r = parar(["gateway"], { raiz: ws, plataforma: "win32", ambiente: {}, executar: s.executar, pidProprio: 1 });
  assert.deepEqual(r, [{ nome: "gateway", mortos: [20, 22] }]);
  assert.ok(!s.chamadas.some((c) => c[0] === "schtasks" && c[1] === "/Run"));
  assert.deepEqual(parar(["painel"], { raiz: ws, plataforma: "win32", ambiente: {}, executar: sistema(processosDeDoisWorkspaces(ws)).executar, pidProprio: 1 })[0].mortos, [30]);
  assert.throws(() => parar(["gateway"], { raiz: ws, plataforma: "linux", executar: s.executar }), /só o Windows/);
  assert.throws(() => parar(["nada"], { raiz: ws, plataforma: "win32", executar: s.executar }), /serviço desconhecido: nada/);
});

test("reiniciar sem raiz (o vigia, dentro da tarefa): vale o BRAIN_WORKSPACE do ambiente, e só o deste workspace morre", () => {
  const ws = workspaceLocal();
  const s = sistema(processosDeDoisWorkspaces(ws));
  const r = reiniciar(["gateway"], { plataforma: "win32", ambiente: { BRAIN_WORKSPACE: ws }, executar: s.executar, pidProprio: 1 });
  assert.deepEqual(r, [{ nome: "gateway", mortos: [20, 22], subiu: true }]);
  assert.deepEqual(s.chamadas.filter((c) => c[0] === "schtasks"), [["schtasks", "/Run", "/TN", "revy-gateway"]]);
});

test("local sem perfil: nunca mata o gateway do perfil padrão do OpenClaw", () => {
  const ws = workspaceLocal({ local: true, prefixoUnits: "revy-" });
  const s = sistema(processosDeDoisWorkspaces(ws));
  assert.deepEqual(parar(["gateway"], { raiz: ws, plataforma: "win32", ambiente: {}, executar: s.executar, pidProprio: 1 })[0].mortos, [20]);
});

test("reiniciar local sem nome: só gateway e painel (não há tarefa do túnel)", () => {
  const ws = workspaceLocal();
  const s = sistema([]);
  assert.deepEqual(reiniciar([], { raiz: ws, plataforma: "win32", ambiente: {}, executar: s.executar, pidProprio: 1 }).map((x) => x.nome), ["gateway", "painel"]);
});

test("ehDoServico com raiz: --raiz igual sem diferença de caixa, com \\ ou /, com ou sem aspas; nome parecido não casa", () => {
  const raiz = "C:\\Users\\Amigo\\brain";
  const linha = (r) => `node C:\\motor\\ops\\operacao\\servico.mjs rodar gateway --raiz ${r}`;
  assert.equal(ehDoServico("gateway", linha('"C:\\Users\\Amigo\\brain"'), raiz), true);
  assert.equal(ehDoServico("gateway", linha("c:/users/amigo/brain"), raiz), true);
  assert.equal(ehDoServico("gateway", linha("C:\\Users\\Amigo\\brain"), "c:/users/amigo/brain"), true);
  assert.equal(ehDoServico("gateway", linha('"C:\\Users\\Amigo\\brain-teste"'), raiz), false);
  assert.equal(ehDoServico("gateway", linha("C:\\Users\\Amigo\\brain-teste"), raiz), false);
  assert.equal(ehDoServico("gateway", linha('"C:\\Users\\Amigo"'), raiz), false);
  assert.equal(ehDoServico("gateway", "node C:\\motor\\ops\\operacao\\servico.mjs rodar gateway", raiz), false);
  assert.equal(ehDoServico("painel", linha(raiz), raiz), false);
  // Sem raiz, como antes: qualquer workspace.
  assert.equal(ehDoServico("gateway", linha('"C:\\outro"')), true);
});
