// Pasta de estado do OpenClaw e o perfil dela. Sem efeito colateral, para o plugin e o teste
// importarem sem carregar o resto. O perfil padrão do OpenClaw é ~/.openclaw (perfil ""); só
// BRAIN_PERFIL pede outro, nunca assume um nome.
import { join } from "node:path";

export function pastaDoEstado(env, casa) {
  if (env.OPENCLAW_STATE_DIR) return env.OPENCLAW_STATE_DIR;
  return join(casa, env.BRAIN_PERFIL ? `.openclaw-${env.BRAIN_PERFIL}` : ".openclaw");
}

export function perfilDoEstado(pasta) {
  const nome = pasta.split(/[\\/]/).filter(Boolean).pop() || "";
  return nome.replace(/^\.openclaw-?/, "");
}
