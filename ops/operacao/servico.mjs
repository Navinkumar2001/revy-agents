#!/usr/bin/env node
// Registra o gateway, o painel, o túnel, o timer, o vigia, o resumo do dia e o backup no agendador do
// sistema, para subirem sozinhos e voltarem se caírem. O instalador é do Windows (Scheduled Tasks); no
// modo local (cliente.json com `local`) ele registra também no macOS (launchd) e no Linux (systemd
// --user). Fora do modo local, no macOS e no Linux o `plists` e o `units` geram os arquivos do launchd
// e do systemd apontando para `servico.mjs rodar <nome>`, e quem carrega é o humano.
//
//   gateway   no logon e a cada minuto; com ele de pé a rodada nova é ignorada, então
//             quem caiu volta em até um minuto
//   painel    igual ao gateway: no logon e a cada minuto, uma instância só
//   tunel     igual ao gateway. No Linux só entra com o cloudflared e o TUNNEL_TOKEN no .env (túnel
//             do dono, token do painel da Cloudflare, sem config.yml); no Windows, com o
//             cloudflared e o ~/.cloudflared/config.yml (Resources/painel-publico.md)
//   timer     rodada rápida a cada minuto: rotinas no horário, retomada depois do "sim", aviso de proposta,
//             cópia das conversas do Telegram para o painel, limpeza da conversa parada há 2 h e compactação da grande
//   timer-lento  rodada lenta a cada 15 minutos: sincronizar, permissões, expirar, git, busca
//   vigia     a cada 5 minutos
//   resumo    uma vez por dia (padrão 08:00)
//   backup    uma vez por dia (padrão 02:30); PC desligado na hora, roda quando ligar
//   deploy    só no Linux (VPS), a cada minuto: puxa a main e reinicia só o que mudou (ops/operacao/deploy.mjs)
//   whatsapp-pessoal  sem agenda própria: o painel o liga quando alguém conecta o próprio WhatsApp e o timer o religa
//             (`subir`) enquanto houver alguém conectado; sem ninguém, ele sai sozinho e não custa nada
//
// As tarefas rodam na sessão do usuário que instalou, sem senha guardada: só existem
// com ele logado. Para o PC voltar sozinho depois de uma queda de luz, ligue o logon
// automático do Windows. Cada tarefa chama `servico.mjs rodar <nome>` pelo conhost
// --headless (sem janela), e é esse passo que carrega o .env, põe o Git Bash na frente
// do PATH (o `bash` do System32 é o WSL) e grava a saída em
// .git/brain-servico-<nome>.log, fora do git e do alcance dos agentes.
//
// Uso:
//   node ops/operacao/servico.mjs instalar [--dry-run] [--xml] [--backup HH:MM] [--resumo HH:MM]
//   node ops/operacao/servico.mjs remover [--dry-run]
//   node ops/operacao/servico.mjs estado
//   node ops/operacao/servico.mjs reiniciar [nome...]   mata a árvore e sobe de novo (padrão: gateway, painel, tunel)
//   node ops/operacao/servico.mjs plists [--saida <dir>]   macOS: escreve os plists do launchd (padrão estado/launchd/) e imprime os launchctl; não carrega nada
//   node ops/operacao/servico.mjs units [--saida <dir>]    Linux: escreve as units do systemd --user (padrão estado/systemd/) e imprime os comandos; não carrega nada
//   node ops/operacao/servico.mjs rodar <nome>       o que cada tarefa chama; não é para uso à mão
//   opções: --raiz <dir>
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdirSync } from "node:fs";
import { escapar, gravarAtomico, dormirParado } from "../comum/util.mjs";
import { pastaDeEstado } from "../aprovacao/crons.mjs";
import { ambienteLocal, comNaFrenteDoPath } from "../comum/ambiente-local.mjs";
import { ambienteComRaizes, raizDoMotor, raizDoWorkspace } from "../comum/raizes.mjs";
import { lerCliente, perfilDoOpenClaw } from "../comum/cliente.mjs";
import { fuso } from "../comum/fuso.mjs";

// O perfil do OpenClaw dos serviços deste workspace. Na instalação local é só o do cliente.json: o BRAIN_PERFIL do shell
// pode ser de outro brain do mesmo computador, e parar ou subir por ele atingiria o gateway do outro.
const perfilDosServicos = (raiz, ambiente) => {
  const { local, perfil } = lerCliente(raiz);
  return local ? (perfil ?? "") : perfilDoOpenClaw({ env: ambiente, raiz });
};

const LOG_MAX_BYTES = 5 * 1024 * 1024;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

// O que cada serviço roda. O primeiro argumento de bash e node é script do motor (vira caminho absoluto em `rodar`;
// o cwd é o workspace). `bash: true` é script do Git Bash; `cloudflared: true`
// é o túnel (no Windows lê o config.yml, no Linux o TUNNEL_TOKEN do .env); `direto` é um programa
// chamado como está (a tela virtual do Linux, o Caddy do container); o resto é node com o .env.
const SERVICOS = {
  gateway: { bash: true, args: ["ops/agente/gateway.sh"] },
  painel: { args: ["site/servidor/server.mjs"] },
  tunel: { cloudflared: true, args: ["tunnel", "--no-autoupdate", "run"] },
  dominio: { direto: "caddy", args: ["run", "--config", "/etc/caddy/Caddyfile"] }, // só no container: ops/docker/Caddyfile
  xvfb: { direto: "Xvfb", args: [":99", "-screen", "0", "1440x900x24"] },
  novnc: { bash: true, args: ["ops/operacao/novnc.sh"] },
  navegador: { args: ["ops/operacao/navegador-vps.mjs"] },
  timer: { args: ["ops/operacao/timer.mjs", "--parte", "rapida"] },
  "timer-lento": { args: ["ops/operacao/timer.mjs", "--parte", "lenta"] },
  vigia: { args: ["ops/operacao/vigia.mjs"] },
  resumo: { args: ["ops/operacao/vigia.mjs", "resumo"] },
  backup: { args: ["ops/operacao/backup.mjs"] },
  deploy: { args: ["ops/operacao/deploy.mjs"] },
  "whatsapp-pessoal": { args: ["ops/conexoes/whatsapp-pessoal/servico.mjs"] },
  prospeccao: { args: ["ops/prospeccao/servico.mjs"] },
};

// O que roda numa instalação local (o PC de quem não tem VPS): sem túnel, sem resumo e sem backup.
export const CONJUNTO_LOCAL = Object.freeze(["gateway", "painel", "timer", "timer-lento", "vigia", "whatsapp-pessoal"]);
// A prospecção não vai para a instalação local: é do servidor de quem vende (unit na VPS).

// Quando cada um roda. Não depende do sistema: quem traduz para o agendador é xmlDaTarefa.
// `limiteMin` mata a rodada travada, que com "ignorar a nova" seguraria todas as seguintes.
export function montarTarefas({ backup = "02:30", resumo = "08:00", tunel = false, comResumo = process.env.BRAIN_RESUMO !== "off", local = false } = {}) {
  for (const h of [backup, resumo]) if (!HORA.test(h)) throw new Error(`horário inválido: ${h} (use HH:MM)`);
  const tarefas = [
    { nome: "gateway", descricao: "Gateway do OpenClaw no perfil do brain. Volta em até um minuto se cair.", noLogon: true, aCadaMin: 1 },
    { nome: "painel", descricao: "Painel do brain. Volta em até um minuto se cair.", noLogon: true, aCadaMin: 1 },
    ...(tunel ? [{ nome: "tunel", descricao: "Túnel da Cloudflare até o painel. Volta em até um minuto se cair.", noLogon: true, aCadaMin: 1 }] : []),
    { nome: "timer", descricao: "Rodada rápida do timer: rotinas no horário e retomada depois do sim.", aCadaMin: 1, limiteMin: 70 },
    { nome: "timer-lento", descricao: "Rodada lenta do timer: sincronizar, expirar, git-sync, busca e permissões.", aCadaMin: 15, limiteMin: 60 },
    { nome: "vigia", descricao: "Confere o gateway, o timer e o backup; alerta no Telegram (ou por email).", aCadaMin: 5, limiteMin: 10 },
    ...(comResumo ? [{ nome: "resumo", descricao: "Resumo do dia no Telegram (ou por email).", diarioAs: resumo, limiteMin: 10 }] : []),
    { nome: "backup", descricao: "Backup noturno da pasta de estado do OpenClaw.", diarioAs: backup, limiteMin: 60 },
    // Sem gatilho: quem dispara é o painel ou o timer.
    { nome: "whatsapp-pessoal", descricao: "WhatsApp pessoal: só roda com alguém conectado; o painel e o timer o ligam." },
    { nome: "prospeccao", descricao: "Prospecção: só roda com um agente conectado; o painel e o timer a ligam." },
  ];
  return local ? tarefas.filter((t) => CONJUNTO_LOCAL.includes(t.nome)) : tarefas;
}

// Onde está o bash do Git for Windows. Nunca o do PATH: no Windows ele costuma ser o WSL.
// O app de desktop traz o próprio bash (MinGit) e diz onde por BRAIN_BASH.
export function acharBash({ ambiente = process.env, existe = existsSync, plataforma = process.platform } = {}) {
  if (plataforma !== "win32") return "bash";
  if (ambiente.BRAIN_BASH && existe(ambiente.BRAIN_BASH)) return ambiente.BRAIN_BASH;
  const candidatos = [ambiente.ProgramFiles, ambiente["ProgramFiles(x86)"], ambiente.LOCALAPPDATA && join(ambiente.LOCALAPPDATA, "Programs")].filter(Boolean).map((p) => join(p, "Git", "bin", "bash.exe"));
  // Git instalado em outro lugar: o git.exe do PATH fica em <Git>\cmd.
  const chave = Object.keys(ambiente).find((k) => k.toUpperCase() === "PATH");
  for (const pasta of (chave ? ambiente[chave] : "").split(";").filter(Boolean)) {
    if (existe(join(pasta, "git.exe"))) candidatos.push(resolve(pasta, "..", "bin", "bash.exe"));
  }
  return candidatos.find((c) => existe(c)) ?? null;
}

// O cloudflared do instalador (winget/MSI) ou o do PATH.
export function acharCloudflared({ ambiente = process.env, existe = existsSync, plataforma = process.platform } = {}) {
  const exe = plataforma === "win32" ? "cloudflared.exe" : "cloudflared";
  const separador = plataforma === "win32" ? ";" : ":";
  const chave = Object.keys(ambiente).find((k) => k.toUpperCase() === "PATH");
  const candidatos = [ambiente["ProgramFiles(x86)"], ambiente.ProgramFiles].filter(Boolean).map((p) => join(p, "cloudflared", exe));
  for (const pasta of (chave ? ambiente[chave] : "").split(separador).filter(Boolean)) candidatos.push(join(pasta, exe));
  return candidatos.find((c) => existe(c)) ?? null;
}

function abrirLog(raiz, nome) {
  const arquivo = join(pastaDeEstado(raiz), `brain-servico-${nome}.log`);
  try {
    // Só gira ao começar uma rodada; o log do gateway cresce enquanto ele estiver de pé.
    if (statSync(arquivo).size > LOG_MAX_BYTES) renameSync(arquivo, arquivo + ".1");
  } catch {
    // primeiro uso
  }
  return { fd: openSync(arquivo, "a"), arquivo };
}

// Roda um serviço em primeiro plano e devolve o código de saída. É o que a tarefa agendada chama.
// `executar(comando, args, opcoes)` é o spawnSync; os testes passam um falso.
export function rodar(nome, { raiz, motor = raizDoMotor(), node = process.execPath, ambiente = process.env, bash = acharBash({ ambiente }), cloudflared = acharCloudflared({ ambiente }), agora = Date.now(), executar = spawnSync } = {}) {
  const servico = SERVICOS[nome];
  if (!servico) throw new Error(`serviço desconhecido: ${nome} (use ${Object.keys(SERVICOS).join(", ")})`);
  const { fd: log, arquivo } = abrirLog(raiz, nome);
  try {
    writeSync(log, `--- ${new Date(agora).toISOString()} ${nome}\n`);
    if (servico.cloudflared && !cloudflared) {
      writeSync(log, "cloudflared não encontrado: instale com winget install Cloudflare.cloudflared\n");
      return 1;
    }
    if (!bash) {
      writeSync(log, "Git Bash não encontrado: instale o Git for Windows\n");
      return 1;
    }
    // Na instalação local, chave de modelo e caminho do OpenClaw só do .env do workspace.
    const { local } = lerCliente(raiz);
    let env = ambienteComRaizes(raiz, { env: local ? ambienteLocal(raiz, { ambiente }) : ambiente, motor });
    // O filho usa o perfil desta instalação (o gateway.sh, o timer e o painel falam com o mesmo ~/.openclaw-<perfil>).
    const perfil = perfilDosServicos(raiz, ambiente);
    if (perfil) env.BRAIN_PERFIL = perfil;
    else if (local) delete env.BRAIN_PERFIL;
    // ops/operacao/timer.mjs chama `bash ops/agente/gateway.sh` pelo PATH: o do Git tem de vir antes do System32.
    // Na instalação local o node do serviço vem antes de tudo: o gateway.sh e o openclaw acham o node pelo PATH,
    // e o do sistema pode ser outro (mais velho).
    const naFrente = [
      ...(local ? [dirname(node)] : []),
      ...(bash !== "bash" ? [dirname(bash), resolve(dirname(bash), "..", "usr", "bin")] : []),
    ];
    if (naFrente.length) env = comNaFrenteDoPath(env, naFrente);
    // O Git Bash não escreve num handle que o node abriu só para acrescentar: a saída sumia e
    // o `set -e` do gateway.sh saía com 1 no primeiro echo. O próprio bash abre o log com >>.
    if (servico.bash) env.BRAIN_SERVICO_LOG = arquivo;
    const [script, ...resto] = servico.args;
    // O Git Bash recebe o script com barra normal (o caminho do Windows viria com "\").
    const doMotor = [servico.bash ? barra(join(motor, ...script.split("/"))) : join(motor, ...script.split("/")), ...resto];
    const [comando, args] = servico.bash
      ? [bash, ["-c", "exec bash \"$@\" >>\"$BRAIN_SERVICO_LOG\" 2>&1", nome, ...doMotor]]
      : servico.cloudflared ? [cloudflared, servico.args]
      : servico.direto ? [servico.direto, servico.args] : [node, ["--env-file=.env", ...doMotor]];
    const r = executar(comando, args, { cwd: raiz, env, stdio: ["ignore", log, log], windowsHide: true });
    if (r.error) writeSync(log, `não rodou: ${r.error.code ?? "erro"}\n`);
    return r.status ?? 1;
  } finally {
    closeSync(log);
  }
}

const xml = (texto) => String(texto).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const entreAspas = (caminho) => `"${caminho}"`;

// A linha que a tarefa executa: conhost --headless dá um console sem janela ao node.
export function acaoDaTarefa(nome, { raiz, motor = raizDoMotor(), node, conhost }) {
  return { comando: conhost, argumentos: ["--headless", entreAspas(node), entreAspas(join(motor, "ops", "operacao", "servico.mjs")), "rodar", nome, "--raiz", entreAspas(raiz)].join(" "), pasta: raiz };
}

// A definição da tarefa no formato do Agendador do Windows (schtasks /Create /XML).
export function xmlDaTarefa(tarefa, { raiz, motor = raizDoMotor(), node, conhost, usuario }) {
  const acao = acaoDaTarefa(tarefa.nome, { raiz, motor, node, conhost });
  const gatilhos = [];
  if (tarefa.noLogon) gatilhos.push(`    <LogonTrigger>\n      <Enabled>true</Enabled>\n      <UserId>${xml(usuario)}</UserId>\n    </LogonTrigger>`);
  // Início no passado e repetição sem fim: vale a partir de agora, e depois de cada religada.
  if (tarefa.aCadaMin) gatilhos.push(`    <TimeTrigger>\n      <Repetition>\n        <Interval>PT${tarefa.aCadaMin}M</Interval>\n        <StopAtDurationEnd>false</StopAtDurationEnd>\n      </Repetition>\n      <StartBoundary>2026-01-01T00:00:00</StartBoundary>\n      <Enabled>true</Enabled>\n    </TimeTrigger>`);
  if (tarefa.diarioAs) gatilhos.push(`    <CalendarTrigger>\n      <StartBoundary>2026-01-01T${tarefa.diarioAs}:00</StartBoundary>\n      <Enabled>true</Enabled>\n      <ScheduleByDay>\n        <DaysInterval>1</DaysInterval>\n      </ScheduleByDay>\n    </CalendarTrigger>`);
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>${xml(tarefa.descricao)} Gerada por ops/operacao/servico.mjs.</Description>
  </RegistrationInfo>
  <Triggers>
${gatilhos.join("\n")}
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>${xml(usuario)}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>${tarefa.limiteMin ? `PT${tarefa.limiteMin}M` : "PT0S"}</ExecutionTimeLimit>
    <Priority>6</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${xml(acao.comando)}</Command>
      <Arguments>${xml(acao.argumentos)}</Arguments>
      <WorkingDirectory>${xml(acao.pasta)}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
`;
}

// Sempre o executável do System32: no Git Bash, `whoami` é o do MSYS e devolve o nome sem a máquina.
function executarDeVerdade(comando, args) {
  if (process.platform !== "win32") {
    const r = spawnSync(comando, args, { encoding: "utf8" });
    return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  }
  const sys32 = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
  const exe = comando === "powershell" ? join(sys32, "WindowsPowerShell", "v1.0", "powershell.exe") : join(sys32, comando + ".exe");
  const r = spawnSync(exe, args, { encoding: "utf8", windowsHide: true });
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

const exigirWindows = (plataforma) => {
  if (plataforma !== "win32") throw new Error("só o Windows tem instalador; em Linux use `servico.mjs units` (systemd) e no macOS `servico.mjs plists` (launchd)");
};
const linhaDe = (args) => ["schtasks", ...args.map((a) => (/\s/.test(a) ? entreAspas(a) : a))].join(" ");

// Registra as tarefas e sobe o gateway. Com `seco`, só devolve o que faria: não grava arquivo nem
// registra nada (o `whoami` roda, é leitura). Devolve { passos, avisos, xmls }; lança na primeira falha.
export function instalar({ raiz, motor = raizDoMotor(), seco = false, horarios, node = process.execPath, ambiente = process.env, plataforma = process.platform, existe = existsSync, executar = executarDeVerdade, pastaDosXml, casa = homedir(), uid = process.getuid?.() ?? 501, dormir = dormirParado }) {
  const local = lerCliente(raiz).local;
  if (local && plataforma === "darwin") return instalarMac({ raiz, motor, node, seco, executar, casa, uid, dormir });
  if (local && plataforma === "linux") return instalarLinux({ raiz, motor, node, seco, executar, casa });
  exigirWindows(plataforma);
  const avisos = [];
  // O túnel só entra montado: sem o config.yml ele não sabe para onde apontar. Na instalação local nunca:
  // o cloudflared e o config.yml do PC podem ser de outra instalação.
  const tunel = !local && Boolean(acharCloudflared({ ambiente, existe, plataforma })) && existe(join(casa, ".cloudflared", "config.yml"));
  if (!existe(join(raiz, ".env"))) avisos.push("falta o .env na raiz: as tarefas vão falhar até ele existir");
  if (!acharBash({ ambiente, existe, plataforma })) avisos.push("Git Bash não encontrado: o gateway e os crons não rodam sem o Git for Windows");
  const quem = executar("whoami", local ? ["/user", "/fo", "csv", "/nh"] : []);
  // Local: o SID, que é ASCII. O nome com acento chegaria estragado (o whoami escreve na página de código do console).
  const usuario = local ? (quem.stdout.match(/"(S-[\d-]+)"\s*$/)?.[1] ?? "") : quem.stdout.trim();
  if (quem.status !== 0 || !usuario) throw new Error("não descobri o usuário (whoami falhou)");
  const conhost = join(ambiente.SystemRoot ?? "C:\\Windows", "System32", "conhost.exe");
  const pasta = seco ? "<pasta temporária>" : (pastaDosXml ?? mkdtempSync(join(tmpdir(), "brain-servico-")));
  const passos = [];
  const xmls = {};
  try {
    for (const tarefa of montarTarefas({ ...horarios, tunel, local })) {
      const arquivo = join(pasta, `${tarefa.nome}.xml`);
      xmls[tarefa.nome] = xmlDaTarefa(tarefa, { raiz, motor, node, conhost, usuario });
      const args = ["/Create", "/TN", UNIT_PREFIXO(raiz) + tarefa.nome, "/XML", arquivo, "/F"];
      passos.push({ tarefa, acao: acaoDaTarefa(tarefa.nome, { raiz, motor, node, conhost }), linha: linhaDe(args) });
      if (seco) continue;
      // O schtasks lê UTF-16 com BOM; em UTF-8 ele recusa acento.
      writeFileSync(arquivo, "\ufeff" + xmls[tarefa.nome], "utf16le");
      const r = executar("schtasks", args);
      if (r.status !== 0) throw new Error(`schtasks recusou ${UNIT_PREFIXO(raiz) + tarefa.nome} (código ${r.status}): ${r.stderr.trim()}`);
    }
    // As outras esperam o próprio horário; o gateway e o painel só subiriam no próximo logon ou minuto.
    for (const nome of ["gateway", "painel", ...(tunel ? ["tunel"] : [])]) {
      const subir = ["/Run", "/TN", UNIT_PREFIXO(raiz) + nome];
      passos.push({ linha: linhaDe(subir) });
      if (!seco && executar("schtasks", subir).status !== 0) avisos.push(`o ${nome} não subiu agora; o agendador tenta de novo em um minuto`);
    }
  } finally {
    if (!seco && !pastaDosXml) rmSync(pasta, { recursive: true, force: true });
  }
  return { passos, avisos, xmls, usuario };
}

// Para e apaga as tarefas. Tarefa que não existe não é erro.
export function remover({ raiz, seco = false, plataforma = process.platform, executar = executarDeVerdade, casa = homedir(), uid = process.getuid?.() ?? 501 } = {}) {
  const local = lerCliente(raiz).local;
  if (local && plataforma === "darwin") return removerMac({ raiz, seco, executar, casa, uid });
  if (local && plataforma === "linux") return removerLinux({ raiz, seco, executar, casa });
  exigirWindows(plataforma);
  const passos = [];
  for (const { nome } of montarTarefas({ tunel: true })) {
    for (const args of [["/End", "/TN", UNIT_PREFIXO(raiz) + nome], ["/Delete", "/TN", UNIT_PREFIXO(raiz) + nome, "/F"]]) {
      const passo = { nome, linha: linhaDe(args) };
      if (!seco) passo.status = executar("schtasks", args).status;
      passos.push(passo);
    }
  }
  return { passos };
}

// Uma linha por tarefa, como o schtasks devolve (o texto do estado vem no idioma do Windows).
export function estado({ raiz, plataforma = process.platform, executar = executarDeVerdade, uid = process.getuid?.() ?? 501 } = {}) {
  if (plataforma === "darwin" && lerCliente(raiz).local) return estadoMac({ raiz, executar, uid });
  if (plataforma === "linux") return estadoLinux(executar, raiz);
  exigirWindows(plataforma);
  return montarTarefas({ tunel: true }).map(({ nome }) => {
    const r = executar("schtasks", ["/Query", "/TN", UNIT_PREFIXO(raiz) + nome, "/FO", "CSV", "/NH"]);
    if (r.status !== 0) return { nome, instalada: false };
    const [, proxima = "", situacao = ""] = r.stdout.trim().split("\n")[0].split('","').map((c) => c.replace(/^"|"\s*$/g, ""));
    return { nome, instalada: true, proxima, situacao };
  });
}

// ---- macOS (launchd) ----
// Só gera os plists; quem carrega no launchd é o humano, com os comandos que `comandosLaunchd` devolve.
// Rótulo e prefixo vêm do config/cliente.json do workspace (padrão dev.brain. e brain-).
const LABEL_MAC = (raiz) => lerCliente(raiz).rotuloMac;
// rótulo -> serviço do `rodar`, como o launchd o religa
const SERVICOS_MAC = {
  gateway: { rodar: "gateway", keepAlive: true },
  painel: { rodar: "painel", keepAlive: true },
  // a rodada rápida sai ao terminar: KeepAlive a religaria a cada 10 s; o certo é a cada minuto
  timer: { rodar: "timer", intervalo: 60 },
  // a rodada lenta (sincronizar, expirar, git-sync, busca) a cada 15 minutos, como no Windows
  "timer-lento": { rodar: "timer-lento", intervalo: 900 },
  vigia: { rodar: "vigia", intervalo: 300 },
  "vigia-resumo": { rodar: "resumo", diarioAs: "21:00" },
  backup: { rodar: "backup", diarioAs: "02:30" },
  "whatsapp-pessoal": { rodar: "whatsapp-pessoal", sobDemanda: true },
  prospeccao: { rodar: "prospeccao", sobDemanda: true },
};
const ANTIGO_MAC = "ai.openclaw.gateway";

const strXml = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function plistDoServico(nome, { raiz, motor = raizDoMotor(), node = process.execPath, pathBase = "/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin", diarioAs } = {}) {
  const def = SERVICOS_MAC[nome];
  if (!def) throw new Error(`serviço desconhecido: ${nome} (use ${Object.keys(SERVICOS_MAC).join(", ")})`);
  const hora = diarioAs ?? def.diarioAs;
  if (hora && !HORA.test(hora)) throw new Error(`horário inválido: ${hora} (use HH:MM)`);
  const log = join(raiz, "estado", "logs", `${nome}.log`);
  const envFile = `--env-file=${join(raiz, ".env")}`;
  const args = [node, envFile, join(motor, "ops", "operacao", "servico.mjs"), "rodar", def.rodar];
  const path = [dirname(node), ...pathBase.split(":")].filter((p, i, t) => p && t.indexOf(p) === i).join(":");
  const chave = (k, v) => `\t<key>${k}</key>\n\t${v}\n`;
  const quando = def.sobDemanda ? chave("RunAtLoad", "<false/>") : def.keepAlive ? chave("RunAtLoad", "<true/>") + chave("KeepAlive", "<true/>") + chave("ThrottleInterval", "<integer>10</integer>")
    : def.intervalo ? chave("StartInterval", `<integer>${def.intervalo}</integer>`)
    : chave("StartCalendarInterval", `<dict>\n\t\t<key>Hour</key>\n\t\t<integer>${Number(hora.slice(0, 2))}</integer>\n\t\t<key>Minute</key>\n\t\t<integer>${Number(hora.slice(3))}</integer>\n\t</dict>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${chave("Label", `<string>${LABEL_MAC(raiz)}${nome}</string>`)}${chave("ProgramArguments", `<array>\n${args.map((a) => `\t\t<string>${strXml(a)}</string>`).join("\n")}\n\t</array>`)}${chave("WorkingDirectory", `<string>${strXml(raiz)}</string>`)}${chave("EnvironmentVariables", `<dict>\n\t\t<key>PATH</key>\n\t\t<string>${strXml(path)}</string>\n\t\t<key>BRAIN_MOTOR</key>\n\t\t<string>${strXml(motor)}</string>\n\t\t<key>BRAIN_WORKSPACE</key>\n\t\t<string>${strXml(raiz)}</string>\n\t\t<key>TZ</key>\n\t\t<string>${fuso()}</string>\n\t</dict>`)}${quando}${chave("StandardOutPath", `<string>${strXml(log)}</string>`)}${chave("StandardErrorPath", `<string>${strXml(log)}</string>`)}</dict>
</plist>
`;
}

// Escreve um plist por serviço em `saida` (padrão estado/launchd/). Não toca no launchd.
export function gerarPlists({ raiz, motor = raizDoMotor(), saida = join(raiz, "estado", "launchd"), node = process.execPath, pathBase } = {}) {
  mkdirSync(saida, { recursive: true });
  mkdirSync(join(raiz, "estado", "logs"), { recursive: true });
  return Object.keys(SERVICOS_MAC).map((nome) => {
    const arquivo = join(saida, `${LABEL_MAC(raiz)}${nome}.plist`);
    writeFileSync(arquivo, plistDoServico(nome, { raiz, motor, node, pathBase }));
    return { nome, label: LABEL_MAC(raiz) + nome, arquivo };
  });
}

// Os comandos que o humano roda, na ordem: tirar o gateway antigo, depois subir os novos.
export function comandosLaunchd(arquivos, { uid = process.getuid?.() ?? 501 } = {}) {
  const dominio = `gui/${uid}`;
  const dest = (a) => join(homedir(), "Library", "LaunchAgents", `${a.label}.plist`);
  return [
    `launchctl bootout ${dominio}/${ANTIGO_MAC}`,
    ...arquivos.map((a) => `cp "${a.arquivo}" "${dest(a)}"`),
    ...arquivos.map((a) => `launchctl bootstrap ${dominio} "${dest(a)}"`),
    "# parar tudo:",
    ...arquivos.map((a) => `launchctl bootout ${dominio}/${a.label}`),
  ];
}

// ---- Linux (systemd --user) ----
// Só gera as units; quem copia e liga é o humano, com os comandos que `comandosSystemd` devolve.
// `sempre` fica de pé e o systemd o religa; `cada` e `diarioAs` são rodadas que um .timer dispara
// (o .service é oneshot, e `limiteMin` mata a rodada travada, que seguraria as seguintes).
const UNIT_PREFIXO = (raiz) => lerCliente(raiz).prefixoUnits;
const UNITS = {
  gateway: { sempre: true, descricao: "Gateway do OpenClaw no perfil do brain" },
  painel: { sempre: true, descricao: "Painel do brain" },
  tunel: { sempre: true, descricao: "Túnel da Cloudflare até o painel" },
  xvfb: { sempre: true, descricao: "Tela virtual (Xvfb :99) do navegador do brain" },
  novnc: { sempre: true, descricao: "noVNC na tela virtual, para ver o navegador do brain", depende: "xvfb" },
  navegador: { sempre: true, descricao: "Chromium do Claude Code na tela :99 (CDP em 127.0.0.1)", depende: "xvfb" },
  // 70 min: uma rotina de horário (até 30 min) e um item de rotina por evento (até 30 min) cabem na mesma rodada.
  timer: { cada: "1min", limiteMin: 70, descricao: "Rodada rápida do timer" },
  "timer-lento": { cada: "15min", limiteMin: 60, descricao: "Rodada lenta do timer" },
  vigia: { cada: "5min", limiteMin: 10, descricao: "Vigia do gateway, do timer e do backup" },
  resumo: { diarioAs: "08:00", limiteMin: 10, descricao: "Resumo do dia" },
  backup: { diarioAs: "02:30", limiteMin: 60, descricao: "Backup noturno da pasta de estado do OpenClaw" },
  deploy: { cada: "1min", limiteMin: 25, descricao: "Deploy automático: o que entra na main sobe sozinho (ops/operacao/deploy.mjs)" },
  // De pé só com alguém conectado: sem [Install], não sobe no boot (o timer o liga) e só volta sozinho se cair com erro.
  "whatsapp-pessoal": { sempre: true, sobDemanda: true, descricao: "WhatsApp pessoal (só com alguém conectado)" },
  // Mesma regra, com teto de memória: as sessões e o despacho vivem num processo só (valor a medir na VPS).
  prospeccao: { sempre: true, sobDemanda: true, memoriaMax: "700M", descricao: "Prospecção: envio e conversas dos leads (só com um agente conectado)" },
};

// % e $ têm sentido próprio no systemd; espaço pede aspas no ExecStart.
const paraUnit = (v) => String(v).replace(/%/g, "%%");
// A unit é sempre de Linux: caminho com barra normal mesmo quando gerada no Windows.
const barra = (v) => String(v).split("\\").join("/");
const linhaEnv = (nome, valor) => {
  const t = paraUnit(`${nome}=${valor}`);
  return /[\s"'\\]/.test(t) ? `Environment="${t.replace(/(["\\])/g, "\\$1")}"` : `Environment=${t}`;
};
const ambienteDasRaizes = (motor, workspace) => `${linhaEnv("BRAIN_MOTOR", barra(motor))}\n${linhaEnv("BRAIN_WORKSPACE", barra(workspace))}`;
const argumentoUnit = (v) => {
  const t = paraUnit(v).replace(/\$/g, "$$$$");
  return /[\s"'\\]/.test(t) ? `"${t.replace(/(["\\])/g, "\\$1")}"` : t;
};

// ---- Prospecção da Lacerda ----
// NÃO é um processo do brain: roda o servidor do clone do lacerda-tech (prospeccao/servidor.mjs), por isso a unit
// não leva o prefixo dos serviços do brain e não passa por `servico.mjs rodar`. Fica fora de `rodar`, `reiniciar` e `estado`
// (só olham UNITS e o prefixo): quem liga e reinicia é o systemctl, ver docs/operacao.md.
const LACERDA_UNIT = "lacerda-prospeccao";
const lacerdaDir = (lacerda, casa) => {
  const dir = lacerda ?? process.env.LACERDA_DIR ?? join(casa, "servicos", "lacerda-tech");
  return isAbsolute(dir) ? dir : resolve(dir);
};

function unitDaLacerda({ motor, workspace, node, lacerda, casa }) {
  const dir = lacerdaDir(lacerda, casa);
  // Desde a virada do DeepSeek (02/12) o segredo não fica no clone, que o agente lê: o env (PROSPECCAO_TOKEN,
  // OPENCODE_API_KEY...) mora em ~/.config/lacerda-prospeccao/env e a sessão do WhatsApp em ~/.local/share. Sem
  // o "-" no EnvironmentFile: faltando o arquivo, a unit não sobe, em vez de subir sem token.
  const config = paraUnit(join(casa, ".config", "lacerda-prospeccao", "env"));
  const sessao = paraUnit(join(casa, ".local", "share", "lacerda-prospeccao", "wa-sessao"));
  // O aviso (PROSPECCAO_AVISO_CMD) é separado por espaço e rodado sem shell: caminho com espaço não funciona aqui.
  const path = paraUnit([dirname(node), join(casa, ".local", "bin"), "/usr/local/bin", "/usr/bin", "/bin"].filter((p, i, t) => t.indexOf(p) === i).join(":"));
  // O avisar.mjs é do motor e acha o .env e as pessoas pelo BRAIN_WORKSPACE, que o servidor passa ao filho.
  const aviso = paraUnit(`${node} ${posix.join(barra(motor), "ops", "canal", "avisar.mjs")}`);
  const quote = (v) => (/[\s"'\\]/.test(v) ? `"${v.replace(/(["\\])/g, "\\$1")}"` : v);
  const service = `[Unit]
Description=Servidor de prospecção da Lacerda (WhatsApp)

[Service]
Type=simple
Environment=TZ=${fuso()}
Environment=${quote(`PATH=${path}`)}
Environment=PROSPECCAO_PAINEL=nenhum
EnvironmentFile=${config}
Environment=PROSPECCAO_AGENTE=openclaw
Environment=PROSPECCAO_CONSTRUTOR=claude
Environment=${quote(`PROSPECCAO_SESSAO=${sessao}`)}
Environment=${quote(`PROSPECCAO_AVISO_CMD=${aviso}`)}
${ambienteDasRaizes(motor, workspace)}
WorkingDirectory=${paraUnit(dir)}
ExecStart=${[node, "prospeccao/servidor.mjs"].map(argumentoUnit).join(" ")}
Restart=always
RestartSec=10

[Install]
WantedBy=default.target
`;
  return { service, timer: null };
}

export function unitDoServico(nome, { motor = raizDoMotor(), workspace = raizDoWorkspace(), node = process.execPath, lacerda, casa = homedir() } = {}) {
  if (nome === LACERDA_UNIT) return unitDaLacerda({ motor, workspace, node, lacerda, casa });
  const def = UNITS[nome];
  if (!def) throw new Error(`serviço desconhecido: ${nome} (use ${Object.keys(UNITS).join(", ")})`);
  const envFile = `--env-file=${posix.join(barra(workspace), ".env")}`;
  const exec = [node, envFile, posix.join(barra(motor), "ops", "operacao", "servico.mjs"), "rodar", nome].map(argumentoUnit).join(" ");
  // O node vem do nvm: gateway.sh, o openclaw (#!/usr/bin/env node) e os MCPs o chamam pelo PATH, e a unit não tem login shell.
  const path = paraUnit([dirname(node), "/usr/local/bin", "/usr/bin", "/bin"].filter((p, i, t) => t.indexOf(p) === i).join(":"));
  const ambientePath = /[\s"'\\]/.test(path) ? `Environment="PATH=${path.replace(/(["\\])/g, "\\$1")}"` : `Environment=PATH=${path}`;
  const dependencia = def.depende ? `Wants=${UNIT_PREFIXO(workspace)}${def.depende}.service\nAfter=${UNIT_PREFIXO(workspace)}${def.depende}.service\n` : "";
  const service = `[Unit]
Description=${def.descricao}
${dependencia}
[Service]
Type=${def.sempre ? "simple" : "oneshot"}
Environment=TZ=${fuso()}
${ambientePath}
${ambienteDasRaizes(motor, workspace)}
WorkingDirectory=${paraUnit(barra(workspace))}
ExecStart=${exec}
${def.memoriaMax ? `MemoryMax=${def.memoriaMax}\n` : ""}${def.sobDemanda ? "Restart=on-failure\nRestartSec=10" : def.sempre ? "Restart=always\nRestartSec=10\n\n[Install]\nWantedBy=default.target" : `TimeoutStartSec=${def.limiteMin}min`}
`;
  if (def.sempre) return { service, timer: null };
  const quando = def.cada ? `OnBootSec=1min\nOnUnitActiveSec=${def.cada}` : `OnCalendar=*-*-* ${def.diarioAs} ${fuso()}`;
  const timer = `[Unit]
Description=${def.descricao} (agenda)

[Timer]
${quando}
AccuracySec=1s
Persistent=true

[Install]
WantedBy=timers.target
`;
  return { service, timer };
}

// O túnel só entra com o TUNNEL_TOKEN no .env (o valor nunca é lido para fora desta função).
function temTunelToken(workspace) {
  try {
    return /^TUNNEL_TOKEN=["']?[^\s"']/m.test(readFileSync(join(workspace, ".env"), "utf8"));
  } catch {
    return false;
  }
}

// Escreve as units em `saida` (padrão estado/systemd/). Não toca no systemd.
// A da Lacerda só entra com o clone no lugar (senão ficaria em loop de falha) e leva o nome sem prefixo.
export function gerarUnits({ motor = raizDoMotor(), workspace = raizDoWorkspace(), saida = join(workspace, "estado", "systemd"), node = process.execPath, comResumo = process.env.BRAIN_RESUMO !== "off", lacerda, casa = homedir() }) {
  mkdirSync(saida, { recursive: true });
  const comTunel = temTunelToken(workspace);
  const comLacerda = existsSync(join(lacerdaDir(lacerda, casa), "prospeccao", "servidor.mjs"));
  return [...Object.keys(UNITS), LACERDA_UNIT].filter((nome) => (nome !== "tunel" || comTunel) && (nome !== "resumo" || comResumo) && (nome !== LACERDA_UNIT || comLacerda)).map((nome) => {
    const u = unitDoServico(nome, { motor, workspace, node, lacerda, casa });
    const arquivos = [["service", u.service], ["timer", u.timer]].filter(([, texto]) => texto).map(([tipo, texto]) => {
      const arquivo = join(saida, `${nome === LACERDA_UNIT ? "" : UNIT_PREFIXO(workspace)}${nome}.${tipo}`);
      writeFileSync(arquivo, texto);
      return arquivo;
    });
    return { nome, arquivos };
  });
}

// Os comandos que o humano roda, na ordem: copiar, recarregar, ligar (o timer, quando há), manter de pé sem login.
export function comandosSystemd(feitos) {
  const ligadas = feitos.map((f) => basename(f.arquivos.find((a) => a.endsWith(".timer")) ?? f.arquivos[0]));
  return [
    "mkdir -p ~/.config/systemd/user",
    ...feitos.flatMap((f) => f.arquivos).map((a) => `cp "${a}" ~/.config/systemd/user/`),
    "systemctl --user daemon-reload",
    ...ligadas.map((u) => `systemctl --user enable --now ${u}`),
    "loginctl enable-linger $USER",
    "# parar tudo:",
    ...ligadas.map((u) => `systemctl --user disable --now ${u}`),
  ];
}

// Uma entrada por serviço: o .timer quando há (é ele que diz se a agenda está viva), senão o .service.
function estadoLinux(executar, raiz) {
  const r = executar("systemctl", ["--user", "list-units", `${UNIT_PREFIXO(raiz)}*`, "--all", "--no-legend", "--plain"]);
  if (r.status !== 0) throw new Error(`systemctl --user falhou (código ${r.status}): ${(r.stderr ?? "").trim()}`);
  const vistas = {};
  for (const linha of (r.stdout ?? "").split("\n")) {
    const [unit, load, ativo, sub] = linha.trim().split(/\s+/);
    const m = unit?.startsWith(UNIT_PREFIXO(raiz)) && unit.slice(UNIT_PREFIXO(raiz).length).match(/^(.+)\.(service|timer)$/);
    if (m && (m[2] === "timer" || !vistas[m[1]])) vistas[m[1]] = { load, situacao: `${ativo}/${sub}`, timer: m[2] === "timer" };
  }
  const nomes = Object.keys(UNITS).filter((n) => !lerCliente(raiz).local || CONJUNTO_LOCAL.includes(n));
  return nomes.map((nome) => {
    const v = vistas[nome];
    const rotulo = UNIT_PREFIXO(raiz) + nome;
    return v && v.load !== "not-found" ? { nome, rotulo, instalada: true, proxima: "", situacao: v.situacao } : { nome, rotulo, instalada: false };
  });
}

const LONGA_DURACAO = ["gateway", "painel", "tunel"];

const EM_UTF8 = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; ";

// Os processos (pid e linha de comando) vivos agora. Quem filtra é o JS, para ser testável.
// Na instalação local a linha é comparada com a pasta do workspace, e fora do ASCII (C:\Users\João) o PowerShell só a
// devolve inteira em UTF-8.
export function listarProcessos({ executar = executarDeVerdade, local = false } = {}) {
  const script = `${local ? EM_UTF8 : ""}Get-CimInstance Win32_Process | Select-Object ${local ? "ProcessId,ParentProcessId" : "ProcessId"},CommandLine | ConvertTo-Json -Compress`;
  const r = executar("powershell", ["-NoProfile", "-NonInteractive", "-Command", script]);
  if (r.status !== 0) throw new Error(`não consegui listar os processos: ${(r.stderr ?? "").trim()}`);
  const texto = (r.stdout ?? "").trim();
  if (!texto) return [];
  const dados = JSON.parse(texto);
  return (Array.isArray(dados) ? dados : [dados]).filter((p) => p.ProcessId && p.CommandLine).map((p) => ({ pid: p.ProcessId, pai: p.ParentProcessId, linha: p.CommandLine }));
}

// Caminho do Windows comparável: sem diferença de caixa e com "/" no lugar de "\".
const caminhoComparavel = (v) => String(v).split("\\").join("/").toLowerCase();

// A linha do processo que a tarefa agendada executa para este serviço. Com `raiz`, só a do workspace dela:
// no mesmo PC pode haver outra instalação (com outro --raiz) rodando o mesmo serviço.
export const ehDoServico = (nome, linha, raiz) => {
  if (!new RegExp(`servico\\.mjs"?\\s+rodar\\s+${escapar(nome)}(\\s|$)`).test(linha)) return false;
  if (raiz === undefined) return true;
  const alvo = escapar(caminhoComparavel(raiz));
  return new RegExp(`\\s--raiz\\s+(?:"${alvo}"|${alvo})(\\s|$)`).test(caminhoComparavel(linha));
};
// O gateway do OpenClaw órfão do perfil. `--profile dono` não casa com `--profile dono-teste`.
// Perfil vazio é o padrão do OpenClaw: vale o gateway que não traz nenhum `--profile`.
export const ehGatewayOrfao = (perfil, linha) => {
  if (!/openclaw/i.test(linha) || !/(^|[\s"\\/])gateway"?(\s|$)/.test(linha)) return false;
  if (!perfil) return !/--profile[\s=]/.test(linha);
  return new RegExp(`--profile[\\s=]+"?${escapar(perfil)}"?(\\s|$)`).test(linha);
};

const exigirServicos = (nomes) => {
  const invalidos = nomes.filter((n) => !SERVICOS[n]);
  if (invalidos.length) throw new Error(`serviço desconhecido: ${invalidos.join(", ")} (use ${Object.keys(SERVICOS).join(", ")})`);
};

// Mata a árvore de cada serviço (só Windows): o /End do agendador não mata os filhos. Na instalação local só
// mata o que é deste workspace (--raiz) e o gateway órfão do perfil dela; nunca o do perfil padrão do OpenClaw.
// Sem `raiz` vale o workspace do ambiente: o vigia roda dentro da tarefa, com o BRAIN_WORKSPACE dela.
// Devolve uma linha por serviço.
export function parar(nomes, { raiz: raizDada, plataforma = process.platform, ambiente = process.env, executar = executarDeVerdade, pidProprio = process.pid } = {}) {
  exigirWindows(plataforma);
  const raiz = raizDada ?? raizDoWorkspace({ env: ambiente });
  exigirServicos(nomes);
  const local = lerCliente(raiz).local;
  const perfil = perfilDosServicos(raiz, ambiente);
  const processos = listarProcessos({ executar, local }).filter((p) => p.pid !== pidProprio);
  return nomes.map((nome) => {
    const mortos = [];
    for (const p of processos) {
      const doServico = ehDoServico(nome, p.linha, local ? raiz : undefined);
      const orfao = nome === "gateway" && (perfil !== "" || !local) && ehGatewayOrfao(perfil, p.linha);
      if (!doServico && !orfao) continue;
      executar("taskkill", ["/PID", String(p.pid), "/T", "/F"]);
      mortos.push(p.pid);
    }
    return { nome, mortos };
  });
}

// Mata a árvore de cada serviço e roda a tarefa de novo: com "ignorar a nova", o /Run sem matar antes não
// faria nada. Sem nomes, os de longa duração (na instalação local não há túnel). Devolve uma linha por serviço.
export function reiniciar(nomes = [], { raiz: raizDada, plataforma = process.platform, ambiente = process.env, executar = executarDeVerdade, pidProprio = process.pid, uid = process.getuid?.() ?? 501, dormir = dormirParado } = {}) {
  const raiz = raizDada ?? raizDoWorkspace({ env: ambiente });
  const local = lerCliente(raiz).local;
  if (noDocker(ambiente)) return reiniciarNoDocker(nomes.length ? nomes : ["gateway", "painel"], { raiz, dormir });
  if (plataforma !== "linux" && !(local && plataforma === "darwin")) exigirWindows(plataforma);
  const alvos = nomes.length ? nomes : LONGA_DURACAO.filter((n) => !local || CONJUNTO_LOCAL.includes(n));
  exigirServicos(alvos);
  if (plataforma === "darwin") return alvos.map((nome) => ({ nome, mortos: [], subiu: executar("launchctl", ["kickstart", "-k", `gui/${uid}/${LABEL_MAC(raiz)}${nome}`]).status === 0 }));
  // Linux: o próprio systemd reinicia a árvore inteira, não há processo para caçar.
  if (plataforma === "linux") return alvos.map((nome) => ({ nome, mortos: [], subiu: executar("systemctl", ["--user", "restart", `${UNIT_PREFIXO(raiz)}${nome}.service`]).status === 0 }));
  // No app de desktop não há tarefa agendada: quem sobe de novo o serviço morto é o próprio app.
  const peloApp = doApp(ambiente);
  return parar(alvos, { raiz, plataforma, ambiente, executar, pidProprio }).map(({ nome, mortos }) => ({
    nome,
    mortos,
    subiu: peloApp || executar("schtasks", ["/Run", "/TN", UNIT_PREFIXO(raiz) + nome]).status === 0,
  }));
}

// Os serviços são filhos do app de desktop (modo B), não tarefas do agendador.
export const doApp = (ambiente = process.env) => ambiente.BRAIN_SUPERVISOR === "desktop";
// No container não há systemd: quem mantém os serviços de pé é o supervisor de ops/docker/entrada.mjs.
export const noDocker = (ambiente = process.env) => ambiente.BRAIN_SUPERVISOR === "docker";
// Pedidos de subida para o app ou o container (WhatsApp pessoal): um arquivo vazio por serviço; quem supervisiona vigia a pasta, apaga e sobe.
export const PEDIDOS_DO_APP = join("estado", "servicos-pedidos");
// No container o reinício também é pedido: <nome>.reiniciar, que sai da pasta quando a árvore velha acabou de morrer.
export const PEDIDO_DE_REINICIO = ".reiniciar";
const ESPERA_REINICIO_MS = 30_000, PASSO_REINICIO_MS = 200;

// Espera como o `systemctl restart` espera. Pedido que ninguém atendeu sai: senão reiniciaria do nada mais tarde.
function reiniciarNoDocker(nomes, { raiz, dormir }) {
  exigirServicos(nomes);
  const pasta = join(raiz, PEDIDOS_DO_APP);
  mkdirSync(pasta, { recursive: true });
  const pedidos = nomes.map((nome) => ({ nome, arquivo: join(pasta, nome + PEDIDO_DE_REINICIO) }));
  for (const { arquivo } of pedidos) writeFileSync(arquivo, "");
  for (let ms = 0; ms < ESPERA_REINICIO_MS && pedidos.some((p) => existsSync(p.arquivo)); ms += PASSO_REINICIO_MS) dormir(PASSO_REINICIO_MS);
  return pedidos.map(({ nome, arquivo }) => {
    const subiu = !existsSync(arquivo);
    rmSync(arquivo, { force: true });
    return { nome, mortos: [], subiu };
  });
}

// Liga um serviço sem matar o que já roda: o systemd e o launchd não sobem o segundo, e a tarefa do Windows ignora a
// nova rodada com uma de pé. É como o timer e o painel ligam o WhatsApp pessoal.
export function subir(nome, { raiz = raizDoWorkspace(), plataforma = process.platform, executar = executarDeVerdade, uid = process.getuid?.() ?? 501, ambiente = process.env } = {}) {
  exigirServicos([nome]);
  if (doApp(ambiente) || noDocker(ambiente)) {
    try {
      mkdirSync(join(raiz, PEDIDOS_DO_APP), { recursive: true });
      writeFileSync(join(raiz, PEDIDOS_DO_APP, nome), "");
      return true;
    } catch { return false; }
  }
  const [comando, args] = plataforma === "linux" ? ["systemctl", ["--user", "start", `${UNIT_PREFIXO(raiz)}${nome}.service`]]
    : plataforma === "darwin" ? ["launchctl", ["kickstart", `gui/${uid}/${LABEL_MAC(raiz)}${nome}`]]
    : ["schtasks", ["/Run", "/TN", UNIT_PREFIXO(raiz) + nome]];
  return executar(comando, args).status === 0;
}

// ---- Instalação local no Windows: parar tudo para trocar arquivos ----
// true se a tarefa mudou ou se a lista do agendador diz que ela não existe. Lista que falha (o Ctrl-C derruba os filhos
// também) não diz nada: conta como não mudada.
function mudarTarefa(raiz, nome, modo, executar) {
  const tn = UNIT_PREFIXO(raiz) + nome;
  if (executar("schtasks", ["/Change", "/TN", tn, modo]).status === 0) return true;
  try { return !tarefasRegistradas(raiz, executar).some((t) => t.rotulo === tn); } catch { return false; }
}

// Desliga as tarefas e mata as árvores do conjunto local. Desligar vem antes: todas têm gatilho próprio (o gateway e o
// painel a cada minuto) e voltariam no meio da troca. Se lança, quem chamou ainda tem de chamar `retomar`.
export function pausar({ raiz, plataforma = process.platform, ambiente = process.env, executar = executarDeVerdade, pidProprio = process.pid }) {
  exigirWindows(plataforma);
  for (const nome of CONJUNTO_LOCAL) {
    if (!mudarTarefa(raiz, nome, "/DISABLE", executar)) throw new Error(`não desliguei a tarefa ${UNIT_PREFIXO(raiz)}${nome}`);
  }
  parar(CONJUNTO_LOCAL, { raiz, plataforma, ambiente, executar, pidProprio });
}

// Liga de novo as tarefas que o `pausar` desligou. Devolve os nomes das que não ligaram.
export function retomar({ raiz, plataforma = process.platform, executar = executarDeVerdade }) {
  exigirWindows(plataforma);
  return CONJUNTO_LOCAL.filter((nome) => !mudarTarefa(raiz, nome, "/ENABLE", executar));
}

// Os processos vivos: do PowerShell no Windows, do ps nos outros.
function processosLocais({ plataforma, executar }) {
  if (plataforma === "win32") return listarProcessos({ executar, local: true });
  const r = executar("ps", ["-axo", "pid=,ppid=,command="]);
  if (r.status !== 0) throw new Error(`não consegui listar os processos: ${(r.stderr ?? "").trim()}`);
  return (r.stdout ?? "").split("\n").map((l) => l.match(/^\s*(\d+)\s+(\d+)\s+(.+)$/)).filter(Boolean).map(([, pid, pai, linha]) => ({ pid: Number(pid), pai: Number(pai), linha }));
}

// Diz qual serviço local deste workspace a linha de um processo é, ou undefined.
function reconhecedor(raiz, plataforma) {
  const { perfil } = lerCliente(raiz);
  // O plist e a unit não passam --raiz: neles o workspace está no --env-file.
  const envFile = `--env-file=${plataforma === "linux" ? posix.join(barra(raiz), ".env") : join(raiz, ".env")} `;
  const doServico = (n, linha) => (plataforma === "win32" ? ehDoServico(n, linha, raiz) : ehDoServico(n, linha) && linha.includes(envFile));
  return (linha) => CONJUNTO_LOCAL.find((n) => doServico(n, linha)) ?? (perfil && ehGatewayOrfao(perfil, linha) ? "gateway" : undefined);
}

// O programa é o git, com ou sem pasta e aspas na frente.
const EH_GIT = /^(?:"[^"]*[\\/]git(?:\.exe)?"|(?:\S*[\\/])?git(?:\.exe)?)(?:\s|$)/i;

// Serviço morto no meio de um commit deixa .git/index.lock, e daí em diante todo commit do workspace falha. Apaga a trava que
// sobrou depois de parar os serviços, só em instalação local e só se não há processo dela vivo nem git nenhum rodando, que
// pode ser o da pessoa. Devolve se apagou; nunca lança.
export function tirarTravaDoGit({ raiz, plataforma = process.platform, executar = executarDeVerdade }) {
  const trava = join(raiz, ".git", "index.lock");
  if (!lerCliente(raiz).local || !existsSync(trava)) return false;
  try {
    const daqui = reconhecedor(raiz, plataforma);
    if (processosLocais({ plataforma, executar }).some(({ linha }) => daqui(linha) || EH_GIT.test(linha))) return false;
    rmSync(trava);
    return true;
  } catch {
    return false;
  }
}

// O serviço deste workspace de dentro do qual este processo roda (o chat do painel, um comando do agente), ou null. Quem
// vai parar os serviços cairia junto com ele: no Windows a parada mata a árvore do serviço, no Linux o systemd mata o cgroup
// inteiro da unit e no macOS o launchd mata o grupo de processos.
export function dentroDeServico({ raiz, plataforma = process.platform, executar = executarDeVerdade, pidProprio = process.pid, ambiente = process.env, cgroup = () => readFileSync("/proc/self/cgroup", "utf8") }) {
  if (plataforma === "linux") {
    let texto = "";
    try { texto = cgroup(); } catch { /* sistema sem cgroup: não é uma unit do systemd */ }
    return CONJUNTO_LOCAL.find((n) => texto.split(/[/\n]/).includes(`${UNIT_PREFIXO(raiz)}${n}.service`)) ?? null;
  }
  const peloNome = plataforma === "darwin" && CONJUNTO_LOCAL.find((n) => ambiente.XPC_SERVICE_NAME === LABEL_MAC(raiz) + n);
  if (peloNome) return peloNome;
  const daqui = reconhecedor(raiz, plataforma);
  const porPid = new Map(processosLocais({ plataforma, executar }).map((p) => [p.pid, p]));
  const vistos = new Set();
  for (let p = porPid.get(pidProprio); p && !vistos.has(p.pid); p = porPid.get(p.pai)) {
    vistos.add(p.pid);
    const nome = daqui(p.linha);
    if (nome) return nome;
  }
  return null;
}

// ---- De quem é cada serviço registrado ----
const desfazerXml = (v) => v.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

// As tarefas com o prefixo deste workspace e os argumentos de cada uma.
function tarefasRegistradas(raiz, executar) {
  const prefixo = UNIT_PREFIXO(raiz);
  const script = `${EM_UTF8}Get-ScheduledTask | Where-Object { $_.TaskPath -eq '\\' -and $_.TaskName -like '${prefixo}*' } | ForEach-Object { [pscustomobject]@{ nome = $_.TaskName; linha = [string](($_.Actions | ForEach-Object { $_.Arguments }) -join ' ') } } | ConvertTo-Json -Compress`;
  const r = executar("powershell", ["-NoProfile", "-NonInteractive", "-Command", script]);
  if (r.status !== 0) throw new Error(`não li as tarefas agendadas: ${(r.stderr ?? "").trim()}`);
  const texto = (r.stdout ?? "").trim();
  const nomes = montarTarefas({ tunel: true, comResumo: true }).map((t) => prefixo + t.nome);
  return (texto ? [JSON.parse(texto)].flat() : []).filter((t) => nomes.includes(t.nome)).map(({ nome, linha }) => {
    const m = String(linha ?? "").match(/"([^"]+)[\\/]ops[\\/]operacao[\\/]servico\.mjs"\s+rodar\s+\S+\s+--raiz\s+"([^"]+)"/);
    return m ? { rotulo: nome, motor: m[1], workspace: m[2] } : { rotulo: nome, motor: null, workspace: null, alheio: true };
  });
}

// Uma entrada por plist ou unit que existe em disco, com o BRAIN_MOTOR e o BRAIN_WORKSPACE de dentro dela. Sem nenhum dos dois,
// o arquivo inteiro é de outro programa (`alheio`); o vazio, cortado ou ilegível não diz de quem é, e vai com o `arquivo`.
function arquivosRegistrados(prefixo, { pasta, extensao, variavel, inteiro }) {
  return CONJUNTO_LOCAL.flatMap((nome) => {
    const arquivo = join(pasta, `${prefixo}${nome}.${extensao}`);
    if (!existsSync(arquivo)) return [];
    let texto = "";
    try { texto = readFileSync(arquivo, "utf8"); } catch { /* ilegível: fica sem dono */ }
    const dono = { rotulo: prefixo + nome, motor: variavel(texto, "BRAIN_MOTOR"), workspace: variavel(texto, "BRAIN_WORKSPACE") };
    if (dono.motor || dono.workspace) return [dono];
    return [inteiro.test(texto) ? { ...dono, alheio: true } : { ...dono, arquivo }];
  });
}

const variavelDoPlist = (texto, nome) => {
  const m = texto.match(new RegExp(`<key>${nome}</key>\\s*<string>([^<]+)</string>`));
  return m ? desfazerXml(m[1]) : null;
};
// O inverso de linhaEnv.
const variavelDaUnit = (texto, nome) => {
  const m = texto.match(new RegExp(`^Environment=(?:"${nome}=(.+)"|${nome}=(.+))\\r?\\n`, "m"));
  if (!m) return null;
  return (m[1] === undefined ? m[2] : m[1].replace(/\\(["\\])/g, "$1")).replace(/%%/g, "%");
};

// Os serviços já registrados com os nomes de `raiz`, com o motor e o workspace de cada um (null no que não se lê). Serve
// para a instalação local ver se os nomes são de outra; só lê.
export function registros({ raiz, plataforma = process.platform, executar = executarDeVerdade, casa = homedir() } = {}) {
  if (plataforma === "win32") return tarefasRegistradas(raiz, executar);
  if (plataforma === "darwin") return arquivosRegistrados(LABEL_MAC(raiz), { pasta: pastaAgentes(casa), extensao: "plist", variavel: variavelDoPlist, inteiro: /<\/plist>/ });
  return arquivosRegistrados(UNIT_PREFIXO(raiz), { pasta: pastaUnits(casa), extensao: "service", variavel: variavelDaUnit, inteiro: /^ExecStart=/m });
}

// ---- Modo local: macOS (launchd) e Linux (systemd --user) ----
// Só com `local` no cliente.json; o conjunto é o CONJUNTO_LOCAL. Nunca toca no ai.openclaw.gateway.
const linhaCmd = (comando, args) => [comando, ...args].join(" ");
const pastaAgentes = (casa) => join(casa, "Library", "LaunchAgents");
const pastaUnits = (casa) => join(casa, ".config", "systemd", "user");

// O bootout volta antes de o launchd largar o serviço, e até lá o bootstrap é recusado.
const TENTATIVAS_BOOTSTRAP = 5;
const ENTRE_TENTATIVAS_MS = 1_000;
function bootstrapTeimoso(args, { executar, dormir }) {
  for (let tentativa = 1; ; tentativa++) {
    const r = executar("launchctl", args);
    if (r.status === 0 || tentativa === TENTATIVAS_BOOTSTRAP) return r;
    dormir(ENTRE_TENTATIVAS_MS);
  }
}

function instalarMac({ raiz, motor, node, seco, executar, casa, uid, dormir }) {
  const passos = [];
  if (!seco) {
    mkdirSync(pastaAgentes(casa), { recursive: true });
    mkdirSync(join(raiz, "estado", "logs"), { recursive: true });
  }
  for (const nome of CONJUNTO_LOCAL) {
    const rotulo = LABEL_MAC(raiz) + nome;
    const plist = join(pastaAgentes(casa), `${rotulo}.plist`);
    const sai = ["bootout", `gui/${uid}/${rotulo}`];
    const entra = ["bootstrap", `gui/${uid}`, plist];
    passos.push({ linha: linhaCmd("launchctl", sai) }, { linha: linhaCmd("launchctl", entra) });
    if (seco) continue;
    gravarAtomico(plist, plistDoServico(nome, { raiz, motor, node }));
    executar("launchctl", sai);
    const r = bootstrapTeimoso(entra, { executar, dormir });
    if (r.status !== 0) throw new Error(`launchctl recusou ${rotulo} (código ${r.status}): ${(r.stderr ?? "").trim()}`);
  }
  return { passos, avisos: [] };
}

function removerMac({ raiz, seco, executar, casa, uid }) {
  const passos = [];
  for (const nome of CONJUNTO_LOCAL) {
    const rotulo = LABEL_MAC(raiz) + nome;
    const args = ["bootout", `gui/${uid}/${rotulo}`];
    const passo = { nome, linha: linhaCmd("launchctl", args) };
    if (!seco) {
      passo.status = executar("launchctl", args).status;
      rmSync(join(pastaAgentes(casa), `${rotulo}.plist`), { force: true });
    }
    passos.push(passo);
  }
  return { passos };
}

function estadoMac({ raiz, executar, uid }) {
  return CONJUNTO_LOCAL.map((nome) => {
    const rotulo = LABEL_MAC(raiz) + nome;
    const r = executar("launchctl", ["print", `gui/${uid}/${rotulo}`]);
    if (r.status !== 0) return { nome, rotulo, instalada: false };
    return { nome, rotulo, instalada: true, proxima: "", situacao: (r.stdout ?? "").match(/\bstate = (\S+)/)?.[1] ?? "" };
  });
}

// A unidade que liga cada serviço: o .timer quando há, senão o .service.
const unidadeLigada = (raiz, nome, u) => `${UNIT_PREFIXO(raiz)}${nome}.${u.timer ? "timer" : "service"}`;

function instalarLinux({ raiz, motor, node, seco, executar, casa }) {
  const passos = [];
  const pasta = pastaUnits(casa);
  if (!seco) mkdirSync(pasta, { recursive: true });
  const ligar = [];
  for (const nome of CONJUNTO_LOCAL) {
    const u = unitDoServico(nome, { motor, workspace: raiz, node, casa });
    if (!seco) {
      gravarAtomico(join(pasta, `${UNIT_PREFIXO(raiz)}${nome}.service`), u.service);
      if (u.timer) gravarAtomico(join(pasta, `${UNIT_PREFIXO(raiz)}${nome}.timer`), u.timer);
    }
    // O sob demanda não se liga: o painel e o timer o sobem quando alguém conecta.
    if (!UNITS[nome].sobDemanda) ligar.push(unidadeLigada(raiz, nome, u));
  }
  const comandos = [["--user", "daemon-reload"], ...ligar.map((u) => ["--user", "enable", "--now", u])];
  for (const args of comandos) {
    passos.push({ linha: linhaCmd("systemctl", args) });
    if (seco) continue;
    const r = executar("systemctl", args);
    if (r.status !== 0) throw new Error(`systemctl --user recusou ${args.at(-1)} (código ${r.status}): ${(r.stderr ?? "").trim()}`);
  }
  return { passos, avisos: [] };
}

function removerLinux({ raiz, seco, executar, casa }) {
  const passos = [];
  const pasta = pastaUnits(casa);
  const unidades = CONJUNTO_LOCAL.map((nome) => ({ nome, ...unitDoServico(nome, { workspace: raiz }) }));
  for (const u of unidades) {
    const args = UNITS[u.nome].sobDemanda ? ["--user", "stop", unidadeLigada(raiz, u.nome, u)] : ["--user", "disable", "--now", unidadeLigada(raiz, u.nome, u)];
    const passo = { nome: u.nome, linha: linhaCmd("systemctl", args) };
    if (!seco) passo.status = executar("systemctl", args).status;
    passos.push(passo);
  }
  if (!seco) for (const u of unidades) for (const tipo of ["service", "timer"]) rmSync(join(pasta, `${UNIT_PREFIXO(raiz)}${u.nome}.${tipo}`), { force: true });
  const recarga = ["--user", "daemon-reload"];
  passos.push({ linha: linhaCmd("systemctl", recarga) });
  if (!seco) executar("systemctl", recarga);
  return { passos };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const arg = (nome) => {
    const i = args.indexOf(nome);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const raiz = resolve(arg("--raiz") ?? raizDoWorkspace());
  const seco = args.includes("--dry-run");
  try {
    if (args[0] === "rodar") process.exit(rodar(args[1], { raiz }));
    else if (args[0] === "plists") {
      const feitos = gerarPlists({ raiz, saida: arg("--saida") && resolve(arg("--saida")) });
      for (const f of feitos) console.log(`escrito ${f.arquivo}`);
      console.log("\nNada foi carregado. Para virar o gateway e subir os serviços, rode você mesmo:\n");
      for (const c of comandosLaunchd(feitos)) console.log(c);
    } else if (args[0] === "units") {
      const feitos = gerarUnits({ motor: raizDoMotor(), workspace: raiz, saida: arg("--saida") && resolve(arg("--saida")) });
      for (const f of feitos) for (const a of f.arquivos) console.log(`escrito ${a}`);
      console.log("\nNada foi carregado. Para subir os serviços, rode você mesmo:\n");
      for (const c of comandosSystemd(feitos)) console.log(c);
    } else if (args[0] === "instalar") {
      const r = instalar({ raiz, seco, horarios: { backup: arg("--backup"), resumo: arg("--resumo") } });
      console.log(seco ? `Simulação: nada foi registrado.${r.usuario ? ` Usuário das tarefas: ${r.usuario}` : ""}` : r.usuario ? `Tarefas registradas para ${r.usuario}.` : "Serviços registrados.");
      for (const p of r.passos) {
        if (p.tarefa) {
          const t = p.tarefa;
          const quando = [t.noLogon && "no logon", t.aCadaMin && `a cada ${t.aCadaMin} min`, t.diarioAs && `todo dia às ${t.diarioAs}`].filter(Boolean).join(" e ");
          console.log(`\n${UNIT_PREFIXO(raiz)}${t.nome}: ${quando}${t.limiteMin ? `, limite de ${t.limiteMin} min` : ""}\n  roda: ${p.acao.comando} ${p.acao.argumentos}`);
          if (args.includes("--xml")) console.log(r.xmls[t.nome]);
        } else console.log("");
        console.log(`  ${p.linha}`);
      }
      for (const a of r.avisos) console.error(`aviso: ${a}`);
      if (!seco) console.log("\nConfira com: node ops/operacao/servico.mjs estado");
    } else if (args[0] === "remover") {
      for (const p of remover({ raiz, seco }).passos) console.log(seco ? p.linha : `${p.linha}  ->  ${p.status === 0 ? "ok" : "não existia ou já parada"}`);
    } else if (args[0] === "reiniciar") {
      const nomes = args.slice(1).filter((a, i, todos) => !a.startsWith("--") && todos[i - 1] !== "--raiz");
      for (const r of reiniciar(nomes, { raiz })) {
        if (!r.subiu) process.exitCode = 3;
        if (process.platform !== "win32") console.log(`${r.nome}: ${r.subiu ? "reiniciado" : "não reiniciou (o serviço está instalado e ligado?)"}`);
        else console.log(`${UNIT_PREFIXO(raiz)}${r.nome}: ${r.mortos.length ? `parou ${r.mortos.length} processo(s) (${r.mortos.join(", ")})` : "nada rodando"}; ${r.subiu ? "tarefa disparada" : "a tarefa não subiu agora (o agendador tenta em um minuto)"}`);
      }
    } else if (args[0] === "estado") {
      for (const t of estado({ raiz })) {
        const rotulo = t.rotulo ?? UNIT_PREFIXO(raiz) + t.nome;
        console.log(t.instalada ? `${rotulo}: ${t.situacao}${t.proxima ? ` (próxima: ${t.proxima})` : ""}` : `${rotulo}: não instalada`);
      }
    } else {
      console.error("uso: node ops/operacao/servico.mjs instalar|remover|estado|reiniciar|plists|units [--saida <dir>] [--dry-run] [--xml] [--backup HH:MM] [--resumo HH:MM]");
      process.exit(1);
    }
  } catch (err) {
    console.error(err.message);
    process.exit(2);
  }
}
