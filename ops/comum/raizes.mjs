// As duas raízes do brain. Motor: onde está o código (ops/, site/, package.json). Workspace: onde estão os dados
// do cliente (config/, estado/, .env, Skills/, privado/...). Sem variável, as duas são a mesma pasta (um repo só).
// Regra: lê ou grava dado → raizDoWorkspace(); acha código → raizDoMotor(). Este é o único arquivo que sobe pastas.
import { resolve } from "node:path";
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
