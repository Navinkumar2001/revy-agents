// Regras do modo B que não dependem do Electron, para testar com node --test.
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, posix, win32 } from "node:path";
import { bashDoMinGit } from "./caminhos.mjs";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// O formulário da primeira abertura. Devolve { ok, erros: { campo: frase } }.
export function conferirPrimeiraAbertura({ nome, email, pasta } = {}) {
  const erros = {};
  if (!String(nome ?? "").trim()) erros.nome = "Diga seu nome: ele vai nos registros do Revy Agents.";
  if (!EMAIL.test(String(email ?? "").trim())) erros.email = "Confira o e-mail.";
  const p = String(pasta ?? "").trim();
  if (!p || !(isAbsolute(p) || win32.isAbsolute(p))) erros.pasta = "Escolha uma pasta do computador.";
  return { ok: Object.keys(erros).length === 0, erros };
}

// `base`: Documentos no Windows. No Mac, a pasta da pessoa: Documentos pede permissão do macOS (que volta a cada versão, sem
// assinatura paga) e costuma ir para o iCloud, que não combina com um repositório git em uso.
export const pastaPadrao = (base) => join(base, "Revy");

export function trocarPortaDaUrl(url, porta) {
  const u = new URL(url);
  u.port = String(porta);
  return u.toString();
}

// As portas do .env, conferidas a cada abertura: outro programa pode ter pegado uma desde a última vez.
export async function portasParaSubir(env, { livre }) {
  const usadas = [];
  const mudancas = {};
  const escolher = async (variavel, padrao) => {
    let porta = Number(env[variavel]) || padrao;
    const original = porta;
    while (usadas.includes(porta) || !(await livre(porta))) porta++;
    usadas.push(porta);
    if (porta !== original || !env[variavel]) mudancas[variavel] = String(porta);
    return porta;
  };
  const portas = { painel: await escolher("PAINEL_PORT", 8787), gateway: await escolher("BRAIN_GATEWAY_PORTA", 18800), banco: await escolher("BRAIN_DB_PORTA", 5434) };
  // A porta dos apps (site/servidor/porta-dos-apps.mjs) é a do painel + 1 e só vai ao .env quando essa já tem dono.
  const apps = Number(env.PAINEL_APPS_PORT) || portas.painel + 1;
  let livreParaApps = apps;
  while (usadas.includes(livreParaApps) || !(await livre(livreParaApps))) livreParaApps++;
  if (livreParaApps !== apps) mudancas.PAINEL_APPS_PORT = String(livreParaApps);
  if (mudancas.BRAIN_DB_PORTA && env.BRAIN_DB_URL) mudancas.BRAIN_DB_URL = trocarPortaDaUrl(env.BRAIN_DB_URL, portas.banco);
  return { portas, mudancas };
}

// A mesma linha que a tarefa agendada roda: assim o `servico.mjs parar/reiniciar` do painel acha o processo.
export function comandoDoServico(nome, { node, motor, workspace }) {
  return [node, [join(motor, "ops", "operacao", "servico.mjs"), "rodar", nome, "--raiz", workspace]];
}

// O PATH sem as pastas de outro Unix para Windows (o Git com "Unix tools", MSYS2, Cygwin). As ferramentas de lá usam outra versão
// da mesma DLL e morrem quando o bash do app as chama: o cygpath de fora calava o gateway inteiro (24 dez 2026).
const DLL_DO_UNIX = ["msys-2.0.dll", "cygwin1.dll"];
export const semOutroUnix = (path, existe = existsSync) => path.split(";").filter((p) => !DLL_DO_UNIX.some((d) => existe(win32.join(p.replaceAll('"', ""), d)))).join(";");

// O ambiente dos filhos. O app roda como Node (ELECTRON_RUN_AS_NODE) e a cópia dele chamada node.exe vem antes de
// tudo no PATH, junto com o git e o bash do MinGit. Nada de BRAIN_RAIZ/BRAIN_PERFIL de fora: o workspace é o do app.
// `gh`, `ghConfig`, `navegadores` (Desenvolvedor): o gh que o app baixa, o login dele e o Chromium do QA, na pasta de dados.
// `pgDump`: o pg_dump do instalador, para o backup do dia (ops/operacao/backup.mjs).
// `perfilNavegador`: o perfil do Chromium que os agentes abrem na tela da pessoa (ops/conexoes/navegador-local.mjs), também lá.
// No Mac o bash é o do sistema, e o app aberto pelo Finder só herda o PATH mínimo: as pastas do Homebrew entram no fim.
export function ambienteDosServicos(base, { node, motor, workspace, mingit, runtime, claude, bin, gh, ghConfig, navegadores, perfilNavegador, pgDump }, plataforma = process.platform) {
  const mac = plataforma === "darwin";
  const env = Object.fromEntries(Object.entries(base).filter(([k]) => !["BRAIN_RAIZ", "BRAIN_PERFIL", "BRAIN_CONFIG", "BRAIN_CONFIG_GERAR", "ELECTRON_NO_ATTACH_CONSOLE"].includes(k)));
  const chaves = Object.keys(env).filter((k) => k.toUpperCase() === "PATH");
  const atual = chaves.map((k) => env[k]).find(Boolean) ?? "";
  for (const k of chaves) delete env[k];
  if (mac) {
    const pastas = [posix.dirname(node), bin, gh, posix.join(mingit, "bin"), ...(atual || "/usr/bin:/bin:/usr/sbin:/sbin").split(":"), "/opt/homebrew/bin", "/usr/local/bin"];
    env.PATH = [...new Set(pastas.filter(Boolean))].join(":");
    env.LANG ||= "en_US.UTF-8"; // sem ela os programas de terminal tratam acento como lixo
    env.OPENCLAW_DISABLE_BONJOUR = "1"; // anunciar o gateway na rede faria o macOS pedir acesso à rede local; aqui tudo é 127.0.0.1
  }
  const bash = mac ? null : bashDoMinGit(mingit);
  // O Path é do Windows (";"): a pasta do node.exe pelo dirname do Windows, que também entende "/".
  if (!mac) env.Path = [win32.dirname(node), bin, gh, join(mingit, "cmd"), join(mingit, "usr", "bin"), semOutroUnix(atual)].filter(Boolean).join(";");
  return {
    ...env,
    ELECTRON_RUN_AS_NODE: "1",
    BRAIN_SUPERVISOR: "desktop",
    BRAIN_MOTOR: motor,
    BRAIN_WORKSPACE: workspace,
    BRAIN_RUNTIME: runtime,
    ...(bash && { BRAIN_BASH: bash, CLAUDE_CODE_GIT_BASH_PATH: bash }),
    CLAUDE_BIN: claude,
    ...(ghConfig && { GH_CONFIG_DIR: ghConfig }),
    ...(navegadores && { PLAYWRIGHT_BROWSERS_PATH: navegadores }),
    ...(pgDump && { BRAIN_PG_DUMP: pgDump }),
    ...(perfilNavegador && { BRAIN_NAVEGADOR_PERFIL: perfilNavegador }),
  };
}

// Os processos que o app abriu, pela lista do Win32_Process ou do Mac (processos-mac.mjs), nos mesmos campos ({ ProcessId, ExecutablePath, CommandLine }): o node.exe dele,
// o bash e o git do MinGit dele, o que roda da pasta de dados (Claude Code, OpenClaw) e o que roda um script do motor do
// app com `--raiz <workspace>` do app (o `servico.mjs rodar`, mesmo se o node.exe mudou de lugar numa atualização). A
// varredura pega o que o taskkill /T perde e o que sobrou de um modo local que não desligou. O Postgres fica de fora
// (desliga pelo pg_ctl). Sem `node` (testes com o node do sistema), nenhum node entra só pelo executável: seria o do
// computador todo. A linha de comando só conta com o motor E o workspace juntos: o motor do repo, no desenvolvimento, é
// o mesmo que outro painel de quem programa pode estar usando com outra raiz.
export function processosDoApp(lista, { node, mingit, dados, motor, workspace }) {
  const norm = (p) => String(p ?? "").replaceAll("/", "\\").replaceAll('"', "").toLowerCase();
  const dentro = (caminho, pasta) => pasta && caminho.startsWith(norm(pasta).replace(/\\?$/, "\\"));
  const doMotorDoApp = (linha) => {
    if (!motor || !workspace) return false;
    const raiz = /--raiz\s+(.+?)\s*$/.exec(linha)?.[1];
    return linha.includes(norm(motor).replace(/\\?$/, "\\")) && raiz !== undefined && raiz.replace(/\\$/, "") === norm(workspace).replace(/\\$/, "");
  };
  return lista.filter((p) => {
    const exe = norm(p.ExecutablePath);
    if (/\\(postgres|pg_ctl)(\.exe)?$/.test(exe)) return false;
    if (exe && ((node && exe === norm(node)) || dentro(exe, mingit) || dentro(exe, dados))) return true;
    return doMotorDoApp(norm(p.CommandLine));
  }).map((p) => p.ProcessId);
}

// Quem segura a porta do painel ({ ProcessId, Name, ExecutablePath, CommandLine } ou null): "livre", "app" (um painel
// órfão do próprio app, que pode morrer) ou "outro" (programa de fora: erro claro, nunca matar).
export function donoDaPorta(dono, identidade) {
  if (!dono?.ProcessId) return "livre";
  return processosDoApp([dono], identidade).length ? "app" : "outro";
}

// npm e npx para quem os chama pelo nome (o gateway do OpenClaw instala plugins com `npm.cmd`; o bash, com `npm`): o
// node do app rodando o npm que vem dentro dele. Devolve { arquivo: conteúdo } para a pasta bin/ dos dados.
export function atalhosDoNpm({ node, npm }, plataforma = process.platform) {
  if (plataforma === "darwin") {
    const aspas = (p) => `'${p.replaceAll("'", "'\\''")}'`;
    const texto = (cli) => `#!/bin/sh\nexport ELECTRON_RUN_AS_NODE=1\nexec ${aspas(node)} ${aspas(cli)} "$@"\n`;
    return { npm: texto(npm), npx: texto(posix.join(posix.dirname(npm), "npx-cli.js")) };
  }
  const npx = join(dirname(npm), "npx-cli.js");
  const barra = (p) => p.replaceAll("\\", "/");
  return {
    "npm.cmd": `@"${node}" "${npm}" %*\r\n`,
    "npx.cmd": `@"${node}" "${npx}" %*\r\n`,
    npm: `#!/bin/sh\nexec "${barra(node)}" "${barra(npm)}" "$@"\n`,
    npx: `#!/bin/sh\nexec "${barra(node)}" "${barra(npx)}" "$@"\n`,
  };
}

// "Trocar de modo…" do modo B: desliga serviços e banco (o mesmo desligar do Sair), grava `modo: null` e mostra a escolha
// de modo. O endereço local sai junto, para nada abrir uma porta que ninguém escuta; workspace e dono ficam.
export async function trocarDeModo({ desligar, gravar, abrirModo, log = () => {} }) {
  try { await desligar(); } catch (e) { log(`trocar de modo: ${e.message}`); }
  gravar({ modo: null, endereco: null });
  abrirModo();
}

// Escolheu "neste computador" de novo: com o workspace da última vez de pé (dono gravado, cliente.json e .env na pasta), religa
// sem preparar; senão, a tela da primeira abertura. `existe` é o existsSync (injetado nos testes).
export function voltaAoLocal({ workspace, dono } = {}, existe) {
  if (typeof workspace !== "string" || !workspace || typeof dono !== "string" || !dono) return "preparar";
  return existe(join(workspace, "config", "cliente.json")) && existe(join(workspace, ".env")) ? "religar" : "preparar";
}
