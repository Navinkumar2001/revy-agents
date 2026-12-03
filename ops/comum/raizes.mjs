// As duas raízes do brain. Motor: onde está o código (ops/, site/, package.json). Workspace: onde estão os dados
// do cliente (config/, estado/, .env, Skills/, privado/...). Sem variável, as duas são a mesma pasta (um repo só).
// Regra: lê ou grava dado → raizDoWorkspace(); acha código → raizDoMotor(). Este é o único arquivo que sobe pastas.
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const MOTOR = resolve(fileURLToPath(new URL("../..", import.meta.url)));

export function raizDoMotor() {
  return MOTOR;
}

// BRAIN_RAIZ é o mais específico: processo filho e teste o passam explícito.
export function raizDoWorkspace({ env = process.env } = {}) {
  const escolhida = env.BRAIN_RAIZ || env.BRAIN_WORKSPACE;
  return escolhida ? resolve(escolhida) : MOTOR;
}

export function mesmaPasta({ env = process.env } = {}) {
  return raizDoWorkspace({ env }) === MOTOR;
}

// Caminho absoluto de um script do motor (`rel` com "/"): processo filho roda com cwd no workspace, que não tem ops/.
// `barra`: com "/" mesmo no Windows, para o bash do Git (C:/...).
export function scriptDoMotor(rel, { barra = false } = {}) {
  const caminho = join(MOTOR, ...rel.split("/"));
  return barra ? caminho.split(sep).join("/") : caminho;
}

// Ambiente de processo filho com as duas raízes explícitas. BRAIN_RAIZ vence BRAIN_WORKSPACE (raizDoWorkspace), então
// quando ele já vem no ambiente passa a apontar para o mesmo workspace.
export function ambienteComRaizes(workspace, { env = process.env, motor = MOTOR } = {}) {
  return { ...env, BRAIN_MOTOR: motor, BRAIN_WORKSPACE: workspace, ...(env.BRAIN_RAIZ ? { BRAIN_RAIZ: workspace } : {}) };
}
