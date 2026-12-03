// Nomes por VPS: o motor é o mesmo para todo cliente, e o que muda de máquina para máquina (prefixo dos serviços,
// projeto do banco, pasta de dados, prefixo das branches) vem de config/cliente.json no workspace. Sem o arquivo,
// valem os padrões genéricos. Campo inválido vale o padrão e vira erro no log do mês; ler nunca lança.
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { registrarErro } from "./erros.mjs";
import { raizDoWorkspace } from "./raizes.mjs";

export const PADRAO_CLIENTE = Object.freeze({
  nome: "Brain",
  prefixoUnits: "brain-",
  rotuloMac: "dev.brain.",
  projetoBanco: "brain-banco",
  pastaDados: ".local/share/brain",
  prefixoBranch: "claude",
  canalMotor: "estavel",
  usuarioSsh: null,
});

const texto = (v) => typeof v === "string" && v.trim() !== "";
const REGRAS = {
  nome: texto,
  prefixoUnits: (v) => typeof v === "string" && /^[a-z][a-z0-9-]*-$/.test(v),
  rotuloMac: (v) => typeof v === "string" && /^[a-z][a-z0-9.-]*\.$/.test(v),
  projetoBanco: (v) => typeof v === "string" && /^[a-z0-9][a-z0-9_-]*$/.test(v),
  pastaDados: (v) => texto(v) && !posix.isAbsolute(v) && !/^[A-Za-z]:/.test(v) && !v.split(/[\\/]/).includes(".."),
  prefixoBranch: (v) => typeof v === "string" && /^[a-z0-9][a-z0-9-]*$/.test(v),
  canalMotor: (v) => v === "estavel" || v === "main",
  usuarioSsh: (v) => v === null || (typeof v === "string" && /^[^@\s]+@[^@\s]+$/.test(v)),
};

export function lerCliente(raiz = raizDoWorkspace(), { registrar = registrarErro } = {}) {
  const avisar = (frase) => {
    try { registrar(raiz, { origem: "agente", tipo: "cliente-invalido", frase, unico: true }); } catch { /* log indisponível */ }
  };
  let dado = {};
  try {
    dado = JSON.parse(readFileSync(join(raiz, "config", "cliente.json"), "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") avisar(`config/cliente.json não é JSON válido: ${e.message}`);
    return { ...PADRAO_CLIENTE };
  }
  if (!dado || typeof dado !== "object" || Array.isArray(dado)) {
    avisar("config/cliente.json não é um objeto");
    return { ...PADRAO_CLIENTE };
  }
  const cliente = { ...PADRAO_CLIENTE };
  for (const [campo, valido] of Object.entries(REGRAS)) {
    if (!(campo in dado)) continue;
    if (valido(dado[campo])) cliente[campo] = dado[campo];
    else avisar(`config/cliente.json: ${campo} inválido (${JSON.stringify(dado[campo])}); vale ${JSON.stringify(PADRAO_CLIENTE[campo])}`);
  }
  return cliente;
}

export const containerDoBanco = (c) => `${c.projetoBanco}-banco-1`;
export const pastaNavegador = (c, casa) => posix.join(casa, c.pastaDados, "navegador");
export const pastaNavegadorClaudeCode = (c, casa) => posix.join(casa, c.pastaDados, "navegador-claude-code");
