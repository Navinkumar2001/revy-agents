// Ambiente dos processos de uma instalação local. Nela o .env do workspace é a única fonte de credencial de modelo e de
// caminho do OpenClaw: no PC da pessoa, o shell e as variáveis de usuário do Windows podem trazer os de outra
// instalação, e tanto o gateway.sh quanto o docker compose dão razão ao ambiente contra o .env.
import { existsSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { parseEnv } from "node:util";
import { ehCredencialDeModelo } from "../agente/modelo.mjs";

const deFora = (nome) => nome.startsWith("OPENCLAW_") || nome.startsWith("COMPOSE_") || ehCredencialDeModelo(nome);
// O serviço põe estes por conta própria; o .env só os dá quando faltam.
const DO_SERVICO = ["PATH", "TZ", "BRAIN_SUPERVISOR", "REVY_BILHETE_INICIAL", "REVY_CODIGO_INICIAL"];

// Lido como o `node --env-file` lê (aspas, comentário no fim da linha), para o valor ser o mesmo em todo serviço.
function valoresDoEnv(workspace) {
  const arquivo = join(workspace, ".env");
  return existsSync(arquivo) ? parseEnv(readFileSync(arquivo, "utf8")) : {};
}

// Cópia de `ambiente` sem o que é de outra instalação e com os valores do .env por cima. No Windows os nomes não
// diferenciam caixa.
export function ambienteLocal(workspace, { ambiente = process.env, plataforma = process.platform } = {}) {
  const chaveDe = (nome) => (plataforma === "win32" ? nome.toUpperCase() : nome);
  const env = Object.fromEntries(Object.entries(ambiente).filter(([nome]) => !deFora(chaveDe(nome))));
  for (const [nome, valor] of Object.entries(valoresDoEnv(workspace))) {
    const iguais = Object.keys(env).filter((k) => chaveDe(k) === chaveDe(nome));
    if (iguais.length && DO_SERVICO.includes(chaveDe(nome))) continue;
    for (const k of iguais) delete env[k];
    env[nome] = valor;
  }
  return env;
}

// No Windows alguns hosts entregam PATH e Path ao mesmo tempo. O spawn preserva só uma das duas sem garantir qual;
// se a antiga vencer, o Git Bash perde /usr/bin. Aqui sobra uma chave, com as `pastas` na frente.
export function comNaFrenteDoPath(env, pastas) {
  const chaves = Object.keys(env).filter((k) => k.toUpperCase() === "PATH");
  const atual = env.Path ?? env.PATH ?? env[chaves[0]];
  const chave = chaves.includes("Path") ? "Path" : (chaves[0] ?? "PATH");
  const novo = Object.fromEntries(Object.entries(env).filter(([k]) => !chaves.includes(k)));
  novo[chave] = [...pastas, atual].filter(Boolean).join(delimiter);
  return novo;
}
