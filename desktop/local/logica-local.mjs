// Regras do modo B que não dependem do Electron nem do disco, para testar com node --test.
import { dirname, isAbsolute, join, win32 } from "node:path";
import { bashDoMinGit } from "./caminhos.mjs";

export const MIN_SENHA = 10; // o mesmo do painel (ops/pessoas/senha.mjs)
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// O formulário da primeira abertura. Devolve { ok, erros: { campo: frase } }.
export function conferirPrimeiraAbertura({ nome, email, senha, confirmacao, pasta } = {}) {
  const erros = {};
  if (!String(nome ?? "").trim()) erros.nome = "Diga seu nome: ele vai nos registros da Revy.";
  if (!EMAIL.test(String(email ?? "").trim())) erros.email = "Confira o e-mail.";
  if (String(senha ?? "").length < MIN_SENHA) erros.senha = `A senha precisa de pelo menos ${MIN_SENHA} caracteres.`;
  else if (senha !== confirmacao) erros.confirmacao = "As duas senhas não batem.";
  const p = String(pasta ?? "").trim();
  if (!p || !(isAbsolute(p) || win32.isAbsolute(p))) erros.pasta = "Escolha uma pasta do computador.";
  return { ok: Object.keys(erros).length === 0, erros };
}

export const pastaPadrao = (documentos) => join(documentos, "Revy");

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
  if (mudancas.BRAIN_DB_PORTA && env.BRAIN_DB_URL) mudancas.BRAIN_DB_URL = trocarPortaDaUrl(env.BRAIN_DB_URL, portas.banco);
  return { portas, mudancas };
}

// A mesma linha que a tarefa agendada roda: assim o `servico.mjs parar/reiniciar` do painel acha o processo.
export function comandoDoServico(nome, { node, motor, workspace }) {
  return [node, [join(motor, "ops", "operacao", "servico.mjs"), "rodar", nome, "--raiz", workspace]];
}

// O ambiente dos filhos. O app roda como Node (ELECTRON_RUN_AS_NODE) e a cópia dele chamada node.exe vem antes de
// tudo no PATH, junto com o git e o bash do MinGit. Nada de BRAIN_RAIZ/BRAIN_PERFIL de fora: o workspace é o do app.
// `gh`, `ghConfig`, `navegadores` (Desenvolvedor): o gh que o app baixa, o login dele e o Chromium do QA, na pasta de dados.
export function ambienteDosServicos(base, { node, motor, workspace, mingit, runtime, claude, bin, gh, ghConfig, navegadores }) {
  const env = Object.fromEntries(Object.entries(base).filter(([k]) => !["BRAIN_RAIZ", "BRAIN_PERFIL", "BRAIN_CONFIG", "BRAIN_CONFIG_GERAR", "ELECTRON_NO_ATTACH_CONSOLE"].includes(k)));
  const chaves = Object.keys(env).filter((k) => k.toUpperCase() === "PATH");
  const atual = chaves.map((k) => env[k]).find(Boolean) ?? "";
  for (const k of chaves) delete env[k];
  const bash = bashDoMinGit(mingit);
  env.Path = [dirname(node), bin, gh, join(mingit, "cmd"), join(mingit, "usr", "bin"), atual].filter(Boolean).join(";");
  return {
    ...env,
    ELECTRON_RUN_AS_NODE: "1",
    BRAIN_SUPERVISOR: "desktop",
    BRAIN_MOTOR: motor,
    BRAIN_WORKSPACE: workspace,
    BRAIN_RUNTIME: runtime,
    BRAIN_BASH: bash,
    CLAUDE_CODE_GIT_BASH_PATH: bash,
    CLAUDE_BIN: claude,
    ...(ghConfig && { GH_CONFIG_DIR: ghConfig }),
    ...(navegadores && { PLAYWRIGHT_BROWSERS_PATH: navegadores }),
  };
}

// Os processos que o app abriu, pela lista do Win32_Process ({ ProcessId, ExecutablePath }): o node.exe dele, o bash e o
// git do MinGit dele e o que roda da pasta de dados (Claude Code). A varredura pega o que o taskkill /T perde. O Postgres
// fica de fora (desliga pelo pg_ctl). Sem `node` (testes com o node do sistema), nenhum node entra: seria o do computador todo.
export function processosDoApp(lista, { node, mingit, dados }) {
  const norm = (p) => String(p ?? "").replaceAll("/", "\\").toLowerCase();
  const dentro = (caminho, pasta) => pasta && caminho.startsWith(norm(pasta).replace(/\\?$/, "\\"));
  return lista.filter((p) => {
    const exe = norm(p.ExecutablePath);
    if (!exe || /\\(postgres|pg_ctl)\.exe$/.test(exe)) return false;
    return (node && exe === norm(node)) || dentro(exe, mingit) || dentro(exe, dados);
  }).map((p) => p.ProcessId);
}

// npm e npx para quem os chama pelo nome (o gateway do OpenClaw instala plugins com `npm.cmd`; o bash, com `npm`): o
// node do app rodando o npm que vem dentro dele. Devolve { arquivo: conteúdo } para a pasta bin/ dos dados.
export function atalhosDoNpm({ node, npm }) {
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
