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
export function ambienteDosServicos(base, { node, motor, workspace, mingit, runtime, claude }) {
  const env = Object.fromEntries(Object.entries(base).filter(([k]) => !["BRAIN_RAIZ", "BRAIN_PERFIL", "BRAIN_CONFIG", "BRAIN_CONFIG_GERAR", "ELECTRON_NO_ATTACH_CONSOLE"].includes(k)));
  const chaves = Object.keys(env).filter((k) => k.toUpperCase() === "PATH");
  const atual = chaves.map((k) => env[k]).find(Boolean) ?? "";
  for (const k of chaves) delete env[k];
  const bash = bashDoMinGit(mingit);
  env.Path = [dirname(node), join(mingit, "cmd"), join(mingit, "usr", "bin"), atual].filter(Boolean).join(";");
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
  };
}
