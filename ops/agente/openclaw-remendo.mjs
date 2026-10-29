// Remendo no dist do OpenClaw instalado, reaplicado a cada subida do gateway.
// O OpenClaw só devolve o reasoning_content do DeepSeek ao opencode-go quando o id é
// exatamente deepseek-v4-flash ou deepseek-v4-pro. O nosso deepseek-v4.1-flash fica de
// fora e a API responde 400 "reasoning_content ... must be passed back" no pedido
// seguinte a uma tool (medido em 22 out 2026, igual até a 2026.10.10-beta.3).
// Reinstalar o OpenClaw desfaz o remendo; por isso o gateway.sh chama este script.
//
//   node ops/agente/openclaw-remendo.mjs <pasta do binário openclaw>
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ORIGINAL = 'model.provider === "opencode-go" && model.id === "deepseek-v4-flash"';
const REMENDADO = 'model.provider === "opencode-go" && (model.id === "deepseek-v4-flash" || model.id === "deepseek-v4.1-flash")';

// npm com --prefix põe o binário ao lado de node_modules; o runtime do perfil, em node_modules/.bin.
export function pastaDist(pastaBin) {
  for (const p of [join(pastaBin, "node_modules/openclaw/dist"), join(pastaBin, "../openclaw/dist")]) {
    if (existsSync(p)) return p;
  }
  return null;
}

export function remendar(dist) {
  let aplicado = 0, jaEstava = 0;
  for (const nome of readdirSync(dist)) {
    if (!nome.endsWith(".mjs")) continue;
    const arq = join(dist, nome);
    const texto = readFileSync(arq, "utf8");
    if (texto.includes(REMENDADO)) jaEstava++;
    if (!texto.includes(ORIGINAL)) continue;
    writeFileSync(arq, texto.replaceAll(ORIGINAL, REMENDADO));
    aplicado++;
  }
  return { aplicado, jaEstava };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = pastaDist(process.argv[2] ?? dirname(process.execPath));
  if (!dist) {
    console.error("aviso: dist do OpenClaw não encontrado, remendo do deepseek-v4.1-flash não aplicado");
  } else {
    const { aplicado, jaEstava } = remendar(dist);
    if (aplicado) console.error(`remendo do deepseek-v4.1-flash aplicado em ${aplicado} arquivo(s) de ${dist}`);
    else if (!jaEstava) console.error("aviso: trecho do opencode-go não encontrado no OpenClaw, remendo do deepseek-v4.1-flash não aplicado (versão nova? ver Resources/opencode-go-limites.md)");
  }
}
