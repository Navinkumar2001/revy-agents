// Portas locais do brain: a do gateway do OpenClaw vem de BRAIN_GATEWAY_PORTA; vazio ou inválido = 18789.
import { createServer } from "node:net";

export const PORTA_GATEWAY_PADRAO = 18789;

// Inteiro entre 1024 e 65535; qualquer outra coisa volta ao padrão.
export function portaDoGateway(env = process.env) {
  const bruto = String(env.BRAIN_GATEWAY_PORTA ?? "").trim();
  if (!/^\d+$/.test(bruto)) return PORTA_GATEWAY_PADRAO;
  const n = Number(bruto);
  return n >= 1024 && n <= 65535 ? n : PORTA_GATEWAY_PADRAO;
}

// Onde o painel responde nesta máquina (PAINEL_PORT e PAINEL_HOST, como em site/servidor/server.mjs). Aberto para a rede: loopback.
export function urlDoPainel(env = process.env) {
  const host = String(env.PAINEL_HOST ?? "").trim();
  const aqui = !host || host === "0.0.0.0" ? "127.0.0.1" : host === "::" ? "::1" : host;
  return `http://${aqui.includes(":") ? `[${aqui}]` : aqui}:${Number(env.PAINEL_PORT) || 8787}/`;
}

// Abre e fecha um servidor na porta: true se conseguiu abrir.
export function portaLivre(porta, { host = "127.0.0.1" } = {}) {
  return new Promise((resolver) => {
    const s = createServer();
    s.once("error", () => resolver(false));
    s.listen(porta, host, () => s.close(() => resolver(true)));
  });
}

// Primeira porta livre em inicio..inicio+limite-1, pulando as de `evitar`.
export async function primeiraLivre(inicio, { livre = portaLivre, limite = 100, evitar = [] } = {}) {
  for (let p = inicio; p < inicio + limite; p++) {
    if (evitar.includes(p)) continue;
    if (await livre(p)) return p;
  }
  throw new Error(`sem porta livre de ${inicio} a ${inicio + limite - 1}`);
}
