import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { acaoDaTarefa, acharBash, acharCloudflared, ehDoServico, ehGatewayOrfao, estado, gerarPlists, comandosLaunchd, plistDoServico, instalar, unitDoServico, gerarUnits, comandosSystemd, montarTarefas, reiniciar, remover, rodar, subir, xmlDaTarefa, PEDIDOS_DO_APP } from "./servico.mjs";

const RAIZ = "C:\\brain";
const NODE = "C:\\Program Files\\nodejs\\node.exe";
const CONHOST = "C:\\Windows\\System32\\conhost.exe";
const AMBIENTE = { SystemRoot: "C:\\Windows", ProgramFiles: "C:\\Program Files" };
const tarefa = (nome, horarios) => montarTarefas(horarios).find((t) => t.nome === nome);

// Um schtasks de mentira: guarda as chamadas e responde o que `resposta(comando, args)` mandar.
function sistema(resposta = () => ({})) {
  const chamadas = [];
  const executar = (comando, args) => {
    chamadas.push([comando, ...args]);
    return { status: 0, stdout: comando === "whoami" ? "maquina\\dono\r\n" : "", stderr: "", ...resposta(comando, args) };
  };
  return { chamadas, executar };
}

test("oito tarefas: gateway, painel e timer rápido a cada minuto, timer lento a cada 15, vigia a cada 5, resumo e backup diários, e o WhatsApp pessoal sem gatilho", () => {
  const t = montarTarefas();
  assert.deepEqual(t.map((x) => x.nome), ["gateway", "painel", "timer", "timer-lento", "vigia", "resumo", "backup", "whatsapp-pessoal", "prospeccao"]);
  assert.deepEqual([t[7].noLogon, t[7].aCadaMin, t[7].diarioAs], [undefined, undefined, undefined]);
  assert.deepEqual([t[0].noLogon, t[0].aCadaMin, t[0].limiteMin], [true, 1, undefined]);
  assert.deepEqual([t[1].noLogon, t[1].aCadaMin, t[1].limiteMin], [true, 1, undefined]);
  assert.deepEqual([t[2].aCadaMin, t[3].aCadaMin, t[4].aCadaMin], [1, 15, 5]);
  assert.deepEqual([t[5].diarioAs, t[6].diarioAs], ["08:00", "02:30"]);
  assert.equal(tarefa("backup", { backup: "23:15" }).diarioAs, "23:15");
  assert.throws(() => montarTarefas({ backup: "25:00" }), /horário inválido/);
  assert.throws(() => montarTarefas({ resumo: "8h" }), /horário inválido/);
});

test("comResumo: false tira o resumo da agenda", () => {
  assert.deepEqual(montarTarefas({ comResumo: false }).map((x) => x.nome), ["gateway", "painel", "timer", "timer-lento", "vigia", "backup", "whatsapp-pessoal", "prospeccao"]);
});

test("o túnel só entra quando pedido, logo depois do painel e com o mesmo ritmo", () => {
  const t = montarTarefas({ tunel: true });
  assert.deepEqual(t.map((x) => x.nome), ["gateway", "painel", "tunel", "timer", "timer-lento", "vigia", "resumo", "backup", "whatsapp-pessoal", "prospeccao"]);
  assert.deepEqual([t[2].noLogon, t[2].aCadaMin, t[2].limiteMin], [true, 1, undefined]);
});

test("a tarefa roda o próprio servico.mjs pelo conhost sem janela, com os caminhos entre aspas", () => {
  const a = acaoDaTarefa("timer", { raiz: RAIZ, motor: RAIZ, node: NODE, conhost: CONHOST });
  assert.equal(a.comando, CONHOST);
  assert.equal(a.argumentos, `--headless "${NODE}" "${join(RAIZ, "ops", "operacao", "servico.mjs")}" rodar timer --raiz "${RAIZ}"`);
  assert.equal(a.pasta, RAIZ);
});

test("XML do gateway: logon mais repetição de um minuto, sem limite de tempo, uma instância só", () => {
  const x = xmlDaTarefa(tarefa("gateway"), { raiz: RAIZ, node: NODE, conhost: CONHOST, usuario: "maquina\\dono" });
  assert.match(x, /^<\?xml version="1\.0" encoding="UTF-16"\?>/);
  assert.match(x, /<LogonTrigger>\s*<Enabled>true<\/Enabled>\s*<UserId>maquina\\dono<\/UserId>/);
  assert.match(x, /<Interval>PT1M<\/Interval>/);
  assert.match(x, /<ExecutionTimeLimit>PT0S<\/ExecutionTimeLimit>/);
  assert.match(x, /<MultipleInstancesPolicy>IgnoreNew<\/MultipleInstancesPolicy>/);
  assert.match(x, /<LogonType>InteractiveToken<\/LogonType>/);
  assert.match(x, /<Arguments>--headless &quot;C:\\Program Files\\nodejs\\node\.exe&quot; .* rodar gateway /);
});

test("XML do timer e do backup: intervalo ou horário do dia, com limite, sem gatilho de logon", () => {
  const opcoes = { raiz: RAIZ, node: NODE, conhost: CONHOST, usuario: "maquina\\dono" };
  const timer = xmlDaTarefa(tarefa("timer"), opcoes);
  assert.match(timer, /<Interval>PT1M<\/Interval>/);
  assert.match(timer, /<ExecutionTimeLimit>PT70M<\/ExecutionTimeLimit>/);
  assert.match(xmlDaTarefa(tarefa("timer-lento"), opcoes), /<Interval>PT15M<\/Interval>/);
  assert.doesNotMatch(timer, /LogonTrigger|CalendarTrigger/);
  const backup = xmlDaTarefa(tarefa("backup"), opcoes);
  assert.match(backup, /<CalendarTrigger>\s*<StartBoundary>2026-01-01T02:30:00<\/StartBoundary>/);
  assert.match(backup, /<StartWhenAvailable>true<\/StartWhenAvailable>/);
  assert.doesNotMatch(backup, /LogonTrigger|TimeTrigger/);
});

test("caminho com & ou < não quebra o XML", () => {
  const x = xmlDaTarefa(tarefa("vigia"), { raiz: "C:\\a&b<c", node: NODE, conhost: CONHOST, usuario: "m\\u" });
  assert.match(x, /<WorkingDirectory>C:\\a&amp;b&lt;c<\/WorkingDirectory>/);
  assert.doesNotMatch(x, /a&b/);
});

test("--dry-run não grava nem registra: só pergunta o usuário e devolve os comandos", () => {
  const s = sistema();
  const r = instalar({ raiz: RAIZ, seco: true, node: NODE, ambiente: AMBIENTE, plataforma: "win32", existe: () => true, executar: s.executar });
  assert.deepEqual(s.chamadas, [["whoami"]]);
  assert.equal(r.usuario, "maquina\\dono");
  assert.equal(r.passos.length, 13);
  assert.match(r.passos[0].linha, /^schtasks \/Create \/TN brain-gateway \/XML .*gateway\.xml" \/F$/);
  assert.equal(r.passos[10].linha, "schtasks /Run /TN brain-gateway");
  assert.equal(r.passos[11].linha, "schtasks /Run /TN brain-painel");
  assert.equal(r.passos[12].linha, "schtasks /Run /TN brain-tunel");
  assert.deepEqual(Object.keys(r.xmls), ["gateway", "painel", "tunel", "timer", "timer-lento", "vigia", "resumo", "backup", "whatsapp-pessoal", "prospeccao"]);
  assert.deepEqual(r.avisos, []);
});

test("instalar grava cada XML em UTF-16 com BOM, registra as oito e sobe gateway, painel e túnel", () => {
  const pasta = mkdtempSync(join(tmpdir(), "servico-"));
  const s = sistema();
  instalar({ raiz: RAIZ, node: NODE, ambiente: AMBIENTE, plataforma: "win32", existe: () => true, executar: s.executar, pastaDosXml: pasta, horarios: { backup: "03:00" } });
  assert.deepEqual(readdirSync(pasta).sort(), ["backup.xml", "gateway.xml", "painel.xml", "prospeccao.xml", "resumo.xml", "timer-lento.xml", "timer.xml", "tunel.xml", "vigia.xml", "whatsapp-pessoal.xml"]);
  // Sem gatilho: só o painel e o timer a disparam.
  assert.match(readFileSync(join(pasta, "whatsapp-pessoal.xml")).toString("utf16le"), /<Triggers>\s*<\/Triggers>/);
  const bytes = readFileSync(join(pasta, "backup.xml"));
  assert.deepEqual([bytes[0], bytes[1]], [0xff, 0xfe]);
  assert.match(bytes.toString("utf16le"), /T03:00:00/);
  assert.deepEqual(s.chamadas.map((c) => c.slice(0, 4).join(" ")), [
    "whoami",
    "schtasks /Create /TN brain-gateway",
    "schtasks /Create /TN brain-painel",
    "schtasks /Create /TN brain-tunel",
    "schtasks /Create /TN brain-timer",
    "schtasks /Create /TN brain-timer-lento",
    "schtasks /Create /TN brain-vigia",
    "schtasks /Create /TN brain-resumo",
    "schtasks /Create /TN brain-backup",
    "schtasks /Create /TN brain-whatsapp-pessoal",
    "schtasks /Create /TN brain-prospeccao",
    "schtasks /Run /TN brain-gateway",
    "schtasks /Run /TN brain-painel",
    "schtasks /Run /TN brain-tunel",
  ]);
  assert.deepEqual(s.chamadas[1].slice(4), ["/XML", join(pasta, "gateway.xml"), "/F"]);
});

test("sem o config.yml do cloudflared o túnel fica de fora", () => {
  const casa = "C:\\Users\\dono";
  const existe = (p) => p !== join(casa, ".cloudflared", "config.yml");
  const r = instalar({ raiz: RAIZ, seco: true, node: NODE, ambiente: AMBIENTE, plataforma: "win32", existe, executar: sistema().executar, casa });
  assert.deepEqual(Object.keys(r.xmls), ["gateway", "painel", "timer", "timer-lento", "vigia", "resumo", "backup", "whatsapp-pessoal", "prospeccao"]);
  assert.equal(r.passos.at(-1).linha, "schtasks /Run /TN brain-painel");
});

test("acha o cloudflared do instalador ou do PATH", () => {
  const ambiente = { "ProgramFiles(x86)": "C:\\x86", ProgramFiles: "C:\\pf", PATH: ["C:\\bin", "C:\\outro"].join(";") };
  const msi = join("C:\\x86", "cloudflared", "cloudflared.exe");
  assert.equal(acharCloudflared({ ambiente, existe: (p) => p === msi, plataforma: "win32" }), msi);
  const solto = join("C:\\outro", "cloudflared.exe");
  assert.equal(acharCloudflared({ ambiente, existe: (p) => p === solto, plataforma: "win32" }), solto);
  assert.equal(acharCloudflared({ ambiente, existe: () => false, plataforma: "win32" }), null);
});

test("acharCloudflared no linux divide o PATH por ':'", { skip: process.platform === "win32" && "caminhos e permissões POSIX: roda na VPS e no Mac" }, () => {
  const achado = acharCloudflared({ plataforma: "linux", ambiente: { PATH: "/usr/bin:/opt/cf" }, existe: (c) => c === "/opt/cf/cloudflared" });
  assert.equal(achado, "/opt/cf/cloudflared");
});

test("schtasks que recusa uma tarefa para a instalação e diz qual", () => {
  const pasta = mkdtempSync(join(tmpdir(), "servico-"));
  const s = sistema((comando, args) => (args.includes("brain-timer") ? { status: 1, stderr: "Acesso negado.\r\n" } : {}));
  assert.throws(() => instalar({ raiz: RAIZ, node: NODE, ambiente: AMBIENTE, plataforma: "win32", existe: () => true, executar: s.executar, pastaDosXml: pasta }), /schtasks recusou brain-timer \(código 1\): Acesso negado\./);
  assert.equal(s.chamadas.length, 5);
});

test("avisa quando falta o .env ou o Git Bash, e recusa fora do Windows", () => {
  const r = instalar({ raiz: RAIZ, seco: true, node: NODE, ambiente: AMBIENTE, plataforma: "win32", existe: () => false, executar: sistema().executar });
  assert.equal(r.avisos.length, 2);
  assert.match(r.avisos[0], /falta o \.env/);
  assert.match(r.avisos[1], /Git Bash não encontrado/);
  const s = sistema();
  assert.throws(() => instalar({ raiz: "/brain", seco: true, plataforma: "linux", executar: s.executar }), /só o Windows tem instalador/);
  assert.throws(() => remover({ raiz: RAIZ, plataforma: "darwin", executar: s.executar }), /só o Windows tem instalador/);
  assert.deepEqual(s.chamadas, []);
});

test("remover para e apaga cada tarefa; com --dry-run só lista", () => {
  const s = sistema((comando, args) => (args.includes("brain-resumo") ? { status: 1 } : {}));
  const r = remover({ raiz: RAIZ, plataforma: "win32", executar: s.executar });
  assert.equal(s.chamadas.length, 20);
  assert.deepEqual(s.chamadas[0], ["schtasks", "/End", "/TN", "brain-gateway"]);
  assert.deepEqual(s.chamadas[1], ["schtasks", "/Delete", "/TN", "brain-gateway", "/F"]);
  assert.equal(r.passos.find((p) => p.nome === "resumo").status, 1);
  const seco = sistema();
  assert.equal(remover({ raiz: RAIZ, seco: true, plataforma: "win32", executar: seco.executar }).passos.length, 20);
  assert.deepEqual(seco.chamadas, []);
});

test("estado lê a linha do schtasks e marca a tarefa que não existe", () => {
  const s = sistema((comando, args) => (args.includes("brain-backup") ? { status: 1 } : { stdout: `"\\${args[2]}","11/10/2026 02:30:00","Pronto"\r\n` }));
  const e = estado({ raiz: RAIZ, plataforma: "win32", executar: s.executar });
  assert.deepEqual(e[0], { nome: "gateway", instalada: true, proxima: "11/10/2026 02:30:00", situacao: "Pronto" });
  assert.deepEqual(e[7], { nome: "backup", instalada: false });
  assert.deepEqual(s.chamadas[0], ["schtasks", "/Query", "/TN", "brain-gateway", "/FO", "CSV", "/NH"]);
});

test("acha o bash do Git, nunca o do PATH: pasta padrão, ou ao lado do git.exe", () => {
  const padrao = join("C:\\Program Files", "Git", "bin", "bash.exe");
  assert.equal(acharBash({ ambiente: AMBIENTE, existe: (c) => c === padrao, plataforma: "win32" }), padrao);
  const outro = { Path: "C:\\Windows\\System32;D:\\ferramentas\\Git\\cmd" };
  const existe = (c) => [join("D:\\ferramentas\\Git\\cmd", "git.exe"), resolve("D:\\ferramentas\\Git\\cmd", "..", "bin", "bash.exe")].includes(c);
  assert.equal(acharBash({ ambiente: outro, existe, plataforma: "win32" }), resolve("D:\\ferramentas\\Git\\cmd", "..", "bin", "bash.exe"));
  assert.equal(acharBash({ ambiente: { Path: "C:\\Windows\\System32" }, existe: () => false, plataforma: "win32" }), null);
  assert.equal(acharBash({ ambiente: {}, existe: () => false, plataforma: "linux" }), "bash");
});

// Uma pasta com git: o log de cada serviço fica no git-dir.
function raizComGit() {
  const r = mkdtempSync(join(tmpdir(), "servico-"));
  execFileSync("git", ["init", "-q", r]);
  return r;
}

test("rodar: o gateway vai pelo bash do Git, o resto pelo node com o .env, e o código de saída volta", () => {
  const r = raizComGit();
  const bash = join(r, "Git", "bin", "bash.exe");
  const chamadas = [];
  const executar = (comando, args, opcoes) => {
    chamadas.push({ comando, args, opcoes });
    return { status: comando === NODE ? 2 : 0 };
  };
  const motor = join(r, "motor");
  const opcoes = { raiz: r, motor, node: NODE, bash, ambiente: { PATH: "C:\\duplicado", Path: "C:\\Windows\\System32" }, executar };
  assert.equal(rodar("gateway", opcoes), 0);
  assert.equal(rodar("painel", opcoes), 2);
  assert.equal(rodar("timer", opcoes), 2);
  rodar("resumo", opcoes);
  rodar("backup", opcoes);
  assert.deepEqual(chamadas.map((c) => [c.comando, ...c.args]), [
    [bash, "-c", "exec bash \"$@\" >>\"$BRAIN_SERVICO_LOG\" 2>&1", "gateway", join(motor, "ops", "agente", "gateway.sh").split("\\").join("/")],
    [NODE, "--env-file=.env", join(motor, "site", "servidor", "server.mjs")],
    [NODE, "--env-file=.env", join(motor, "ops", "operacao", "timer.mjs"), "--parte", "rapida"],
    [NODE, "--env-file=.env", join(motor, "ops", "operacao", "vigia.mjs"), "resumo"],
    [NODE, "--env-file=.env", join(motor, "ops", "operacao", "backup.mjs")],
  ]);
  // O cwd é o workspace (o .env e os dados); o script vem do motor, e o filho recebe as duas raízes.
  assert.equal(chamadas[0].opcoes.cwd, r);
  assert.equal(chamadas[1].opcoes.env.BRAIN_MOTOR, motor);
  assert.equal(chamadas[1].opcoes.env.BRAIN_WORKSPACE, r);
  // O bash do Git entra na frente do PATH que o Windows deu, sem criar uma segunda chave.
  const caminhos = [dirname(bash), resolve(dirname(bash), "..", "usr", "bin"), "C:\\Windows\\System32"].join(delimiter);
  assert.equal(chamadas[1].opcoes.env.Path, caminhos);
  assert.equal(chamadas[1].opcoes.env.PATH, undefined);
});

test("rodar: o túnel chama o cloudflared com o config.yml dele; sem cloudflared não chama nada", () => {
  const r = raizComGit();
  const chamadas = [];
  const executar = (comando, args) => (chamadas.push([comando, ...args]), { status: 0 });
  const cloudflared = "C:\\cf\\cloudflared.exe";
  assert.equal(rodar("tunel", { raiz: r, node: NODE, bash: "bash", cloudflared, ambiente: {}, executar }), 0);
  assert.deepEqual(chamadas, [[cloudflared, "tunnel", "--no-autoupdate", "run"]]);
  const nunca = () => assert.fail("não devia rodar");
  assert.equal(rodar("tunel", { raiz: r, node: NODE, bash: "bash", cloudflared: null, ambiente: {}, executar: nunca }), 1);
  assert.match(readFileSync(join(r, ".git", "brain-servico-tunel.log"), "utf8"), /cloudflared não encontrado/);
});

test("rodar: a saída vai para o log no git-dir, e serviço desconhecido ou sem bash não chama nada", () => {
  const r = raizComGit();
  const executar = (comando, args, opcoes) => {
    writeFileSync(opcoes.stdio[1], "saída do serviço\n");
    return { status: 0 };
  };
  rodar("vigia", { raiz: r, node: NODE, bash: "bash", ambiente: {}, agora: Date.parse("2026-10-10T15:00:00Z"), executar });
  assert.equal(readFileSync(join(r, ".git", "brain-servico-vigia.log"), "utf8"), "--- 2026-10-10T15:00:00.000Z vigia\nsaída do serviço\n");

  const nunca = () => assert.fail("não devia rodar");
  assert.throws(() => rodar("outro", { raiz: r, executar: nunca }), /serviço desconhecido: outro/);
  assert.equal(rodar("gateway", { raiz: r, node: NODE, bash: null, ambiente: {}, executar: nunca }), 1);
  assert.match(readFileSync(join(r, ".git", "brain-servico-gateway.log"), "utf8"), /Git Bash não encontrado/);
});

// Uma lista de processos de mentira no formato do ConvertTo-Json do PowerShell.
const PROCESSOS = [
  { ProcessId: 10, CommandLine: '"C:\WINDOWS\System32\conhost.exe" --headless "C:\node.exe" "C:\brain\ops\servico.mjs" rodar painel --raiz "C:\brain"' },
  { ProcessId: 11, CommandLine: "C:\node.exe C:\brain\ops\servico.mjs rodar painel --raiz C:\brain" },
  { ProcessId: 20, CommandLine: "C:\node.exe C:\brain\ops\servico.mjs rodar gateway --raiz C:\brain" },
  { ProcessId: 21, CommandLine: "C:\node.exe C:\.tools\openclaw/node_modules/openclaw/openclaw.mjs --profile vanusa gateway" },
  { ProcessId: 22, CommandLine: "C:\node.exe C:\.tools\openclaw/node_modules/openclaw/openclaw.mjs --profile vanusa-teste-x gateway" },
  { ProcessId: 30, CommandLine: "C:\node.exe C:\brain\ops\servico.mjs rodar tunel --raiz C:\brain" },
  { ProcessId: 40, CommandLine: "C:\node.exe C:\brain\ops\servico.mjs rodar timer --raiz C:\brain" },
];
const comProcessos = (lista = PROCESSOS) => sistema((comando) => (comando === "powershell" ? { stdout: JSON.stringify(lista) } : {}));
const pidsMortos = (s) => s.chamadas.filter((c) => c[0] === "taskkill").map((c) => c[2]);

test("reiniciar sem nome: gateway, painel e túnel, nessa ordem, e nunca o timer", () => {
  const s = comProcessos();
  const r = reiniciar([], { raiz: RAIZ, plataforma: "win32", ambiente: {}, executar: s.executar, pidProprio: 1 });
  assert.deepEqual(r.map((x) => x.nome), ["gateway", "painel", "tunel"]);
  assert.ok(!pidsMortos(s).includes("40"));
  assert.deepEqual(s.chamadas.filter((c) => c[0] === "schtasks").map((c) => c[3]), ["brain-gateway", "brain-painel", "brain-tunel"]);
});

test("reiniciar com nomes: só esses; nome desconhecido dá erro antes de matar qualquer coisa", () => {
  const s = comProcessos();
  const r = reiniciar(["painel"], { raiz: RAIZ, plataforma: "win32", ambiente: {}, executar: s.executar, pidProprio: 1 });
  assert.deepEqual(r, [{ nome: "painel", mortos: [10, 11], subiu: true }]);
  assert.deepEqual(s.chamadas.find((c) => c[0] === "taskkill"), ["taskkill", "/PID", "10", "/T", "/F"]);
  const n = comProcessos();
  assert.throws(() => reiniciar(["painel", "nada"], { raiz: RAIZ, plataforma: "win32", executar: n.executar }), /serviço desconhecido: nada/);
  assert.equal(n.chamadas.length, 0);
});

test("reiniciar o gateway mata também o órfão do perfil, e só o dele", () => {
  const s = comProcessos();
  const r = reiniciar(["gateway"], { raiz: RAIZ, plataforma: "win32", ambiente: { BRAIN_PERFIL: "vanusa" }, executar: s.executar, pidProprio: 1 });
  assert.deepEqual(r[0].mortos, [20, 21]);
  const outro = comProcessos();
  const r2 = reiniciar(["gateway"], { raiz: RAIZ, plataforma: "win32", ambiente: { BRAIN_PERFIL: "vanusa-teste-x" }, executar: outro.executar, pidProprio: 1 });
  assert.deepEqual(r2[0].mortos, [20, 22]);
});

test("o casamento do perfil e do serviço não vaza para nomes parecidos", () => {
  assert.equal(ehGatewayOrfao("vanusa", "node openclaw.mjs --profile vanusa-teste gateway"), false);
  assert.equal(ehGatewayOrfao("vanusa", "node openclaw.mjs --profile vanusa gateway"), true);
  assert.equal(ehGatewayOrfao("vanusa", "node openclaw.mjs --profile vanusa status"), false);
  assert.equal(ehGatewayOrfao("vanusa", "node outra.mjs --profile vanusa gateway"), false);
  // Perfil vazio é o padrão do OpenClaw: gateway sem --profile vale; com --profile de outro perfil, não.
  assert.equal(ehGatewayOrfao("", "node openclaw.mjs gateway"), true);
  assert.equal(ehGatewayOrfao("", "node openclaw.mjs --profile vanusa gateway"), false);
  assert.equal(ehDoServico("painel", "servico.mjs rodar painel2"), false);
  assert.equal(ehDoServico("painel", "servico.mjs rodar painel"), true);
});

test("reiniciar: mata antes de rodar a tarefa, e conta quando ela não sobe", () => {
  const s = comProcessos();
  const falha = (comando, args) => (comando === "schtasks" ? { ...s.executar(comando, args), status: 1 } : s.executar(comando, args));
  const r = reiniciar(["painel"], { raiz: RAIZ, plataforma: "win32", ambiente: {}, executar: falha, pidProprio: 1 });
  assert.equal(r[0].subiu, false);
  const ordem = s.chamadas.map((c) => c[0]);
  assert.deepEqual(ordem, ["powershell", "taskkill", "taskkill", "schtasks"]);
});

test("reiniciar aceita um processo só (o PowerShell não faz array) e recusa fora do Windows", () => {
  const s = comProcessos(PROCESSOS[1]);
  assert.deepEqual(reiniciar(["painel"], { raiz: RAIZ, plataforma: "win32", executar: s.executar, pidProprio: 1 })[0].mortos, [11]);
  assert.throws(() => reiniciar([], { raiz: RAIZ, plataforma: "freebsd", executar: s.executar }), /só o Windows tem instalador/);
  assert.throws(() => reiniciar([], { raiz: RAIZ, plataforma: "darwin", executar: s.executar }), /só o Windows tem instalador/);
});

test("plists do macOS: rótulo, comando rodar, PATH com o node, logs e agenda de cada serviço", { skip: process.platform === "win32" && "caminhos e permissões POSIX: roda na VPS e no Mac" }, () => {
  const raiz = "/Users/g/brain";
  const node = "/Users/g/.nvm/v24/bin/node";
  const p = (n, o) => plistDoServico(n, { raiz, motor: raiz, node, ...o });
  for (const [nome, rodarNome] of [["gateway", "gateway"], ["painel", "painel"], ["timer", "timer"], ["timer-lento", "timer-lento"], ["vigia", "vigia"], ["vigia-resumo", "resumo"]]) {
    const x = p(nome);
    assert.match(x, new RegExp(`<string>dev\\.brain\\.${nome}</string>`));
    assert.match(x, new RegExp(`<string>${node}</string>\\s*<string>--env-file=${raiz}/\\.env</string>\\s*<string>${raiz}/ops/operacao/servico\\.mjs</string>\\s*<string>rodar</string>\\s*<string>${rodarNome}</string>`));
    assert.match(x, new RegExp(`<key>WorkingDirectory</key>\\s*<string>${raiz}</string>`));
    assert.match(x, new RegExp(`<key>PATH</key>\\s*<string>/Users/g/\\.nvm/v24/bin:`));
    assert.match(x, new RegExp(`<string>${raiz}/estado/logs/${nome}\\.log</string>`));
  }
  assert.match(p("gateway"), /<key>KeepAlive<\/key>\s*<true\/>/);
  assert.match(p("painel"), /<key>KeepAlive<\/key>\s*<true\/>/);
  assert.match(p("timer"), /<key>StartInterval<\/key>\s*<integer>60<\/integer>/);
  assert.doesNotMatch(p("timer"), /KeepAlive/);
  assert.match(p("timer-lento"), /<key>StartInterval<\/key>\s*<integer>900<\/integer>/);
  assert.doesNotMatch(p("timer-lento"), /KeepAlive/);
  assert.match(p("vigia"), /<key>StartInterval<\/key>\s*<integer>300<\/integer>/);
  assert.match(p("vigia-resumo"), /<key>Hour<\/key>\s*<integer>21<\/integer>\s*<key>Minute<\/key>\s*<integer>0<\/integer>/);
  assert.match(p("vigia-resumo", { diarioAs: "08:30" }), /<integer>8<\/integer>\s*<key>Minute<\/key>\s*<integer>30<\/integer>/);
  assert.match(plistDoServico("gateway", { raiz: "/a&b", motor: "/a&b", node }), /\/a&amp;b/);
  assert.throws(() => p("tunel"), /desconhecido/);
});

test("plists do macOS: gerarPlists escreve os arquivos e os comandos tiram o gateway antigo primeiro", () => {
  const raiz = mkdtempSync(join(tmpdir(), "brain-plists-"));
  const feitos = gerarPlists({ raiz, motor: raiz, node: "/n/node" });
  assert.deepEqual(readdirSync(join(raiz, "estado", "launchd")).sort(), feitos.map((f) => `${f.label}.plist`).sort());
  assert.equal(feitos.length, 9);
  assert.match(readFileSync(feitos[0].arquivo, "utf8"), /dev\.brain\.gateway/);
  const cmds = comandosLaunchd(feitos, { uid: 501 });
  assert.equal(cmds[0], "launchctl bootout gui/501/ai.openclaw.gateway");
  assert.equal(cmds.filter((c) => c.startsWith("launchctl bootstrap gui/501")).length, 9);
  // O do WhatsApp pessoal não sobe ao carregar nem volta sozinho: quem liga é o painel ou o timer.
  const wpp = readFileSync(feitos.find((f) => f.nome === "whatsapp-pessoal").arquivo, "utf8");
  assert.match(wpp, /<key>RunAtLoad<\/key>\n\t<false\/>/);
  assert.doesNotMatch(wpp, /KeepAlive|StartInterval|StartCalendarInterval/);
  assert.ok(cmds.includes("launchctl bootout gui/501/dev.brain.painel"));
});

const UNIT = { motor: "/m", workspace: "/w", node: "/n" };

test("unit: env do workspace, script do motor, cwd no workspace", () => {
  const { service } = unitDoServico("painel", { motor: "/m", workspace: "/w", node: "/n/node", casa: "/h" });
  assert.match(service, /--env-file=\/w\/\.env/);
  assert.match(service, /\/m\/ops\/operacao\/servico\.mjs rodar painel/);
  assert.match(service, /WorkingDirectory=\/w\n/);
  assert.match(service, /Environment=BRAIN_MOTOR=\/m\n/);
  assert.match(service, /Environment=BRAIN_WORKSPACE=\/w\n/);
});

test("lacerda avisa pelo avisar.mjs do motor", () => {
  assert.match(unitDoServico("lacerda-prospeccao", { motor: "/m", workspace: "/w", node: "/n/node", casa: "/h" }).service, /\/m\/ops\/canal\/avisar\.mjs/);
});

test("units do systemd: o que fica de pé reinicia sempre, a cada 10 s, e liga no login", () => {
  for (const nome of ["gateway", "painel", "tunel", "xvfb", "novnc", "navegador"]) {
    const u = unitDoServico(nome, UNIT);
    assert.match(u.service, /Restart=always\nRestartSec=10\n/);
    assert.match(u.service, /WantedBy=default\.target/);
    assert.equal(u.timer, null);
  }
  assert.match(unitDoServico("novnc", UNIT).service, /After=brain-xvfb\.service/);
  assert.match(unitDoServico("navegador", UNIT).service, /After=brain-xvfb\.service/);
});

test("units do systemd: comando, pasta e fuso de todo serviço", () => {
  for (const nome of ["gateway", "timer", "backup"]) {
    const { service } = unitDoServico(nome, UNIT);
    assert.match(service, /Environment=TZ=America\/Sao_Paulo/);
    assert.match(service, /WorkingDirectory=\/w\n/);
    assert.match(service, new RegExp(`ExecStart=/n --env-file=/w/\\.env /m/ops/operacao/servico\\.mjs rodar ${nome}\\n`));
  }
  assert.match(unitDoServico("gateway", UNIT).service, /^\[Unit\]\nDescription=/);
  assert.throws(() => unitDoServico("outro", UNIT), /serviço desconhecido: outro/);
});

test("units do systemd: PATH com a pasta do node primeiro (o node vem do nvm e o gateway.sh, o openclaw e os MCPs o chamam pelo PATH)", () => {
  for (const nome of ["gateway", "painel", "tunel", "xvfb", "novnc", "navegador", "timer", "vigia", "backup"]) {
    const { service } = unitDoServico(nome, { motor: "/r", workspace: "/r", node: "/home/g/.nvm/versions/node/v24/bin/node" });
    assert.match(service, /\nEnvironment=PATH=\/home\/g\/\.nvm\/versions\/node\/v24\/bin:\/usr\/local\/bin:\/usr\/bin:\/bin\n/);
  }
  assert.match(unitDoServico("gateway", { motor: "/r", workspace: "/r", node: "/n/bin/node" }).service, /\nEnvironment=PATH=\/n\/bin:\/usr\/local\/bin:\/usr\/bin:\/bin\n/);
  assert.match(unitDoServico("gateway", { motor: "/r", workspace: "/r", node: "/meu 100%/bin/node" }).service, /\nEnvironment="PATH=\/meu 100%%\/bin:\/usr\/local\/bin:\/usr\/bin:\/bin"\n/);
});

test("units do systemd: caminho com espaço vai entre aspas e % e $ são escapados", () => {
  const { service } = unitDoServico("gateway", { motor: "/meu brain/100%", workspace: "/meu brain/100%", node: "/n" });
  assert.match(service, /ExecStart=\/n "--env-file=\/meu brain\/100%%\/\.env" "\/meu brain\/100%%\/ops\/operacao\/servico\.mjs" rodar gateway\n/);
  assert.match(unitDoServico("gateway", { motor: "/a$b", workspace: "/a$b", node: "/n" }).service, /--env-file=\/a\$\$b\/\.env/);
});

test("units do systemd: timers com o ritmo de cada rodada, todos Persistent, as diárias no horário", () => {
  const t = (nome) => unitDoServico(nome, UNIT).timer;
  assert.match(t("timer"), /OnUnitActiveSec=1min/);
  assert.match(t("timer-lento"), /OnUnitActiveSec=15min/);
  assert.match(t("vigia"), /OnUnitActiveSec=5min/);
  assert.match(t("resumo"), /OnCalendar=\*-\*-\* 08:00 America\/Sao_Paulo\n/);
  assert.match(t("backup"), /OnCalendar=\*-\*-\* 02:30 America\/Sao_Paulo\n/);
  for (const nome of ["timer", "timer-lento", "vigia", "resumo", "backup"]) {
    assert.match(t(nome), /Persistent=true/);
    assert.match(t(nome), /WantedBy=timers\.target/);
    assert.match(unitDoServico(nome, UNIT).service, /Type=oneshot/);
    assert.doesNotMatch(unitDoServico(nome, UNIT).service, /Restart=/);
  }
  assert.match(unitDoServico("timer-lento", UNIT).service, /TimeoutStartSec=60min/);
});

test("gerarUnits escreve os arquivos; o túnel só entra com TUNNEL_TOKEN no .env", { skip: process.platform === "win32" && "caminhos e permissões POSIX: roda na VPS e no Mac" }, () => {
  const raiz = mkdtempSync(join(tmpdir(), "brain-units-"));
  const nomes = (feitos) => feitos.map((f) => f.nome);
  const sem = gerarUnits({ workspace: raiz, motor: "/m", node: "/n/node", lacerda: join(raiz, "sem-clone") });
  assert.deepEqual(nomes(sem), ["gateway", "painel", "xvfb", "novnc", "navegador", "timer", "timer-lento", "vigia", "resumo", "backup", "deploy", "whatsapp-pessoal", "prospeccao"]);
  writeFileSync(join(raiz, ".env"), "TUNNEL_TOKEN=\nOUTRA=1\n");
  assert.ok(!nomes(gerarUnits({ workspace: raiz, motor: "/m", node: "/n/node", lacerda: join(raiz, "sem-clone") })).includes("tunel"));
  writeFileSync(join(raiz, ".env"), "TUNNEL_TOKEN=segredo\n");
  const com = gerarUnits({ workspace: raiz, motor: "/m", node: "/n/node", lacerda: join(raiz, "sem-clone") });
  assert.deepEqual(nomes(com).slice(0, 3), ["gateway", "painel", "tunel"]);
  assert.deepEqual(readdirSync(join(raiz, "estado", "systemd")).sort(), [
    ...["gateway", "painel", "tunel", "xvfb", "novnc", "navegador", "whatsapp-pessoal", "prospeccao"].map((n) => `brain-${n}.service`),
    ...["timer", "timer-lento", "vigia", "resumo", "backup", "deploy"].flatMap((n) => [`brain-${n}.service`, `brain-${n}.timer`]),
  ].sort());
  const timer = com.find((f) => f.nome === "timer");
  assert.deepEqual(timer.arquivos.map((a) => a.slice(a.lastIndexOf("/") + 1)), ["brain-timer.service", "brain-timer.timer"]);
  assert.match(readFileSync(com[0].arquivos[0], "utf8"), /ExecStart=\/n\/node /);
  const saida = join(raiz, "outra");
  assert.equal(gerarUnits({ workspace: raiz, motor: "/m", saida, node: "/n/node", lacerda: join(raiz, "sem-clone") })[0].arquivos[0], join(saida, "brain-gateway.service"));
  assert.ok(!nomes(gerarUnits({ workspace: raiz, motor: "/m", node: "/n/node", comResumo: false, lacerda: join(raiz, "sem-clone") })).includes("resumo"));
});

// No Windows o join usa barra invertida (e a unit a escapa); a unit é de Linux, então comparo só com "/".
const barras = (texto) => texto.replace(/\\+/g, "/");
const LACERDA = { motor: "/r", workspace: "/w", node: "/home/g/.nvm/versions/node/v24/bin/node", lacerda: "/home/g/servicos/lacerda-tech", casa: "/home/g" };

test("unit da Lacerda: roda o servidor da prospecção no clone, com as variáveis e o claude no PATH, sem segredo", () => {
  const { timer, service: bruto } = unitDoServico("lacerda-prospeccao", LACERDA);
  const service = barras(bruto);
  assert.equal(timer, null);
  assert.match(service, /WorkingDirectory=\/home\/g\/servicos\/lacerda-tech\n/);
  assert.match(service, /ExecStart=\/home\/g\/\.nvm\/versions\/node\/v24\/bin\/node prospeccao\/servidor\.mjs\n/);
  assert.match(service, /Environment=PROSPECCAO_PAINEL=nenhum\n/);
  assert.match(service, /Environment=PROSPECCAO_AGENTE=openclaw\n/);
  assert.match(service, /Environment=PROSPECCAO_CONSTRUTOR=claude\n/);
  // O segredo e a sessão do WhatsApp ficam fora do clone (virada do DeepSeek, 02/12): sem estas linhas o servidor
  // sobe sem PROSPECCAO_TOKEN e com a sessão vazia do clone.
  assert.match(service, /EnvironmentFile=\/home\/g\/\.config\/lacerda-prospeccao\/env\n/);
  assert.match(service, /Environment="?PROSPECCAO_SESSAO=\/home\/g\/\.local\/share\/lacerda-prospeccao\/wa-sessao"?\n/);
  assert.match(service, /Environment="PROSPECCAO_AVISO_CMD=\/home\/g\/\.nvm\/versions\/node\/v24\/bin\/node \/r\/ops\/canal\/avisar\.mjs"\n/);
  assert.match(service, /Environment="?PATH=\/home\/g\/\.nvm\/versions\/node\/v24\/bin:\/home\/g\/\.local\/bin:\/usr\/local\/bin:\/usr\/bin:\/bin"?\n/);
  assert.match(service, /Environment=TZ=America\/Sao_Paulo/);
  assert.match(service, /Restart=always\nRestartSec=10\n/);
  assert.match(service, /WantedBy=default\.target/);
  assert.doesNotMatch(service, /--env-file|PROSPECCAO_TOKEN/);
});

test("unit da Lacerda: sem a pasta informada, o padrão é ~/servicos/lacerda-tech", () => {
  const service = barras(unitDoServico("lacerda-prospeccao", { motor: "/r", workspace: "/w", node: "/n/node", casa: "/home/g" }).service);
  assert.match(service, /WorkingDirectory=\/home\/g\/servicos\/lacerda-tech\n/);
});

test("gerarUnits: a unit da Lacerda só sai com o clone (prospeccao/servidor.mjs) e sem o prefixo brain-", () => {
  const raiz = mkdtempSync(join(tmpdir(), "brain-units-"));
  const clone = mkdtempSync(join(tmpdir(), "lacerda-"));
  const nomes = (feitos) => feitos.map((f) => f.nome);
  assert.ok(!nomes(gerarUnits({ workspace: raiz, motor: "/m", node: "/n/node", lacerda: clone })).includes("lacerda-prospeccao"));
  mkdirSync(join(clone, "prospeccao"));
  writeFileSync(join(clone, "prospeccao", "servidor.mjs"), "");
  const feitos = gerarUnits({ workspace: raiz, motor: "/m", node: "/n/node", lacerda: clone });
  const f = feitos.find((x) => x.nome === "lacerda-prospeccao");
  assert.deepEqual(f.arquivos.map((a) => basename(a)), ["lacerda-prospeccao.service"]);
  assert.ok(readFileSync(f.arquivos[0], "utf8").includes(`WorkingDirectory=${clone}\n`));
  const cmds = comandosSystemd(feitos);
  assert.ok(cmds.some((c) => c.startsWith("cp ") && c.includes("lacerda-prospeccao.service")));
  assert.ok(cmds.includes("systemctl --user enable --now lacerda-prospeccao.service"));
  assert.ok(cmds.includes("systemctl --user disable --now lacerda-prospeccao.service"));
});

test("comandosSystemd: copia, recarrega, liga o timer quando há e mantém de pé sem login", () => {
  const raiz = mkdtempSync(join(tmpdir(), "brain-units-"));
  const cmds = comandosSystemd(gerarUnits({ workspace: raiz, motor: "/m", node: "/n/node", lacerda: join(raiz, "sem-clone") }));
  const i = (c) => cmds.indexOf(c);
  assert.equal(cmds[0], "mkdir -p ~/.config/systemd/user");
  assert.ok(cmds.some((c) => c === `cp "${join(raiz, "estado", "systemd", "brain-vigia.timer")}" ~/.config/systemd/user/`));
  assert.ok(i("systemctl --user daemon-reload") > cmds.findIndex((c) => c.startsWith("cp ")));
  assert.ok(i("systemctl --user enable --now brain-gateway.service") > i("systemctl --user daemon-reload"));
  assert.ok(i("systemctl --user enable --now brain-vigia.timer") > 0);
  assert.equal(i("systemctl --user enable --now brain-vigia.service"), -1);
  assert.ok(i("loginctl enable-linger $USER") > i("systemctl --user enable --now brain-backup.timer"));
});

test("reiniciar no linux chama systemctl --user restart, sem caçar processo", () => {
  const s = sistema();
  const r = reiniciar(["gateway", "painel"], { raiz: RAIZ, plataforma: "linux", executar: s.executar });
  assert.deepEqual(s.chamadas, [
    ["systemctl", "--user", "restart", "brain-gateway.service"],
    ["systemctl", "--user", "restart", "brain-painel.service"],
  ]);
  assert.deepEqual(r, [{ nome: "gateway", mortos: [], subiu: true }, { nome: "painel", mortos: [], subiu: true }]);
  const falha = sistema(() => ({ status: 5 }));
  assert.equal(reiniciar(["gateway"], { raiz: RAIZ, plataforma: "linux", executar: falha.executar })[0].subiu, false);
  const nunca = () => assert.fail("não devia rodar");
  assert.throws(() => reiniciar(["outro"], { raiz: RAIZ, plataforma: "linux", executar: nunca }), /serviço desconhecido: outro/);
});

test("estado no linux lê o systemctl --user list-units e marca o que não está instalado", () => {
  const saida = [
    "brain-gateway.service loaded active running Gateway do OpenClaw",
    "brain-vigia.service loaded inactive dead Vigia",
    "brain-vigia.timer loaded active waiting Vigia (agenda)",
    "brain-painel.service not-found inactive dead brain-painel.service",
  ].join("\n");
  const s = sistema(() => ({ stdout: saida }));
  const e = estado({ raiz: RAIZ, plataforma: "linux", executar: s.executar });
  assert.deepEqual(s.chamadas[0].slice(0, 4), ["systemctl", "--user", "list-units", "brain-*"]);
  assert.deepEqual(e.find((x) => x.nome === "gateway"), { nome: "gateway", rotulo: "brain-gateway", instalada: true, proxima: "", situacao: "active/running" });
  assert.equal(e.find((x) => x.nome === "vigia").situacao, "active/waiting");
  assert.equal(e.find((x) => x.nome === "painel").instalada, false);
  assert.equal(e.find((x) => x.nome === "backup").instalada, false);
});

test("novnc.sh é executável e liga o x11vnc na tela :99 ao noVNC em 127.0.0.1:6080", { skip: process.platform === "win32" && "caminhos e permissões POSIX: roda na VPS e no Mac" }, () => {
  const arquivo = resolve(import.meta.dirname, "novnc.sh");
  assert.ok(statSync(arquivo).mode & 0o100);
  const texto = readFileSync(arquivo, "utf8");
  assert.match(texto, /x11vnc -display :99 -localhost -forever -nopw/);
  assert.match(texto, /websockify --web \/usr\/share\/novnc 127\.0\.0\.1:6080 localhost:5900/);
});

test("rodar: xvfb chama o Xvfb na tela :99 e o novnc, o novnc.sh pelo bash", () => {
  const r = raizComGit();
  const chamadas = [];
  const executar = (comando, args) => (chamadas.push([comando, ...args]), { status: 0 });
  const opcoes = { raiz: r, motor: "/m", node: "/n", bash: "bash", cloudflared: null, ambiente: {}, executar };
  rodar("xvfb", opcoes);
  rodar("novnc", opcoes);
  assert.deepEqual(chamadas, [
    ["Xvfb", ":99", "-screen", "0", "1440x900x24"],
    ["bash", "-c", "exec bash \"$@\" >>\"$BRAIN_SERVICO_LOG\" 2>&1", "novnc", join("/m", "ops", "operacao", "novnc.sh").split("\\").join("/")],
  ]);
});

test("rodar: o TUNNEL_TOKEN do .env chega ao cloudflared pelo ambiente", () => {
  const r = raizComGit();
  let env;
  const executar = (comando, args, opcoes) => ((env = opcoes.env), { status: 0 });
  rodar("tunel", { raiz: r, node: "/n", bash: "bash", cloudflared: "/cf", ambiente: { TUNNEL_TOKEN: "t" }, executar });
  assert.equal(env.TUNNEL_TOKEN, "t");
});

test("Windows: as tarefas levam o prefixo do cliente (config/cliente.json > prefixoUnits), como as units", () => {
  const raiz = mkdtempSync(join(tmpdir(), "servico-cliente-"));
  mkdirSync(join(raiz, "config"));
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ prefixoUnits: "elio-" }));
  const s = sistema();
  const r = instalar({ raiz, seco: true, node: NODE, ambiente: AMBIENTE, plataforma: "win32", existe: () => true, executar: s.executar });
  assert.match(r.passos[0].linha, /^schtasks \/Create \/TN elio-gateway /);
  assert.ok(r.passos.every((p) => !/\/TN brain-/.test(p.linha)));
  assert.deepEqual(remover({ raiz, seco: true, plataforma: "win32", executar: s.executar }).passos[0].linha, "schtasks /End /TN elio-gateway");
});

test("Prospecção: unit com MemoryMax e sem [Install], só volta se cair com erro; subir não mata o que já roda", () => {
  const { service, timer } = unitDoServico("prospeccao", { ...UNIT, casa: "/h" });
  assert.equal(timer, null);
  assert.match(service, /ops\/operacao\/servico\.mjs rodar prospeccao/);
  assert.match(service, /MemoryMax=700M\n/);
  assert.match(service, /Restart=on-failure\n/);
  assert.doesNotMatch(service, /\[Install\]|Restart=always/);
  assert.doesNotMatch(unitDoServico("whatsapp-pessoal", { ...UNIT, casa: "/h" }).service, /MemoryMax/);
  assert.doesNotMatch(unitDoServico("gateway", { ...UNIT, casa: "/h" }).service, /MemoryMax/);
  const chamadas = [];
  const executar = (c, a) => (chamadas.push([c, ...a].join(" ")), { status: 0 });
  for (const plataforma of ["linux", "darwin", "win32"]) assert.equal(subir("prospeccao", { raiz: RAIZ, plataforma, executar, uid: 501 }), true);
  assert.deepEqual(chamadas, ["systemctl --user start brain-prospeccao.service", "launchctl kickstart gui/501/dev.brain.prospeccao", "schtasks /Run /TN brain-prospeccao"]);
});

test("WhatsApp pessoal: unit sem [Install] e que só volta se cair com erro; subir não mata o que já roda", () => {
  const { service, timer } = unitDoServico("whatsapp-pessoal", { ...UNIT, casa: "/h" });
  assert.equal(timer, null);
  assert.match(service, /ops\/operacao\/servico\.mjs rodar whatsapp-pessoal/);
  assert.match(service, /Restart=on-failure\n/);
  assert.doesNotMatch(service, /\[Install\]|Restart=always/);
  const chamadas = [];
  const executar = (c, a) => (chamadas.push([c, ...a].join(" ")), { status: 0 });
  for (const plataforma of ["linux", "darwin", "win32"]) assert.equal(subir("whatsapp-pessoal", { raiz: RAIZ, plataforma, executar, uid: 501 }), true);
  assert.deepEqual(chamadas, ["systemctl --user start brain-whatsapp-pessoal.service", "launchctl kickstart gui/501/dev.brain.whatsapp-pessoal", "schtasks /Run /TN brain-whatsapp-pessoal"]);
  assert.throws(() => subir("outro", { raiz: RAIZ, executar }), /serviço desconhecido/);
});

test("app de desktop: BRAIN_BASH vence o Git instalado; reiniciar só mata (o app sobe de novo) e subir não chama o agendador", () => {
  const meu = "C:\\Revy\\mingit\\usr\\bin\\bash.exe";
  const padrao = join(AMBIENTE.ProgramFiles, "Git", "bin", "bash.exe");
  assert.equal(acharBash({ ambiente: { ...AMBIENTE, BRAIN_BASH: meu }, existe: () => true, plataforma: "win32" }), meu);
  assert.equal(acharBash({ ambiente: { ...AMBIENTE, BRAIN_BASH: meu }, existe: (c) => c === padrao, plataforma: "win32" }), padrao);
  const s = comProcessos();
  const r = reiniciar(["painel"], { raiz: RAIZ, plataforma: "win32", ambiente: { BRAIN_SUPERVISOR: "desktop" }, executar: s.executar, pidProprio: 1 });
  assert.deepEqual(r, [{ nome: "painel", mortos: [10, 11], subiu: true }]);
  assert.equal(s.chamadas.filter((c) => c[0] === "schtasks").length, 0);
});

test("app de desktop: subir deixa o pedido na pasta que o app vigia, sem chamar o agendador", () => {
  const raiz = mkdtempSync(join(tmpdir(), "subir-app-"));
  const n = sistema();
  assert.equal(subir("whatsapp-pessoal", { raiz, plataforma: "win32", executar: n.executar, ambiente: { BRAIN_SUPERVISOR: "desktop" } }), true);
  assert.equal(n.chamadas.length, 0);
  assert.deepEqual(readdirSync(join(raiz, PEDIDOS_DO_APP)), ["whatsapp-pessoal"]);
  rmSync(raiz, { recursive: true, force: true });
});

const DOCKER = { BRAIN_SUPERVISOR: "docker" };
const raizNoDocker = (t) => { const raiz = mkdtempSync(join(tmpdir(), "servico-docker-")); t.after(() => rmSync(raiz, { recursive: true, force: true })); return raiz; };

test("no Docker, reiniciar deixa o pedido, espera o supervisor atender e nunca chama o systemctl", (t) => {
  const raiz = raizNoDocker(t), n = sistema(), pedido = join(raiz, PEDIDOS_DO_APP, "gateway.reiniciar");
  let esperas = 0;
  const dormir = () => { assert.ok(existsSync(pedido)); if (++esperas === 3) rmSync(pedido); };
  assert.deepEqual(reiniciar(["gateway"], { raiz, plataforma: "linux", ambiente: DOCKER, executar: n.executar, dormir }), [{ nome: "gateway", mortos: [], subiu: true }]);
  assert.equal(esperas, 3);
  assert.equal(n.chamadas.length, 0);
});

test("no Docker, reinício que ninguém atende diz que não subiu e não fica para depois", (t) => {
  const raiz = raizNoDocker(t);
  assert.deepEqual(reiniciar(["gateway", "painel"], { raiz, plataforma: "linux", ambiente: DOCKER, executar: sistema().executar, dormir: () => {} }).map((r) => r.subiu), [false, false]);
  assert.deepEqual(readdirSync(join(raiz, PEDIDOS_DO_APP)), []);
});

test("no Docker, subir deixa o pedido para o supervisor", (t) => {
  const raiz = raizNoDocker(t), n = sistema();
  assert.equal(subir("whatsapp-pessoal", { raiz, plataforma: "linux", executar: n.executar, ambiente: DOCKER }), true);
  assert.equal(n.chamadas.length, 0);
  assert.deepEqual(readdirSync(join(raiz, PEDIDOS_DO_APP)), ["whatsapp-pessoal"]);
});

test("rodar: o Caddy do container roda com o Caddyfile da imagem e o domínio do .env do workspace", (t) => {
  const r = mkdtempSync(join(tmpdir(), "servico-dominio-"));
  t.after(() => rmSync(r, { recursive: true, force: true }));
  mkdirSync(join(r, "config"), { recursive: true });
  execFileSync("git", ["init", "-q", r]);
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ local: true }));
  writeFileSync(join(r, ".env"), "PAINEL_DOMINIO=painel.exemplo.com.br\n");
  let visto;
  assert.equal(rodar("dominio", { raiz: r, ambiente: { PATH: "/usr/bin" }, executar: (cmd, args, o) => { visto = { cmd, args, env: o.env }; return { status: 0 }; } }), 0);
  assert.equal(visto.cmd, "caddy");
  assert.deepEqual(visto.args, ["run", "--config", "/etc/caddy/Caddyfile"]);
  assert.equal(visto.env.PAINEL_DOMINIO, "painel.exemplo.com.br");
});
