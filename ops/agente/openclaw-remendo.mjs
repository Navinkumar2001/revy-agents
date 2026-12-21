// Remendos no dist do OpenClaw instalado, reaplicados a cada subida do gateway. Reinstalar o OpenClaw desfaz os remendos;
// por isso o gateway.sh chama este script. Cada remendo troca um trecho exato; versão sem o trecho fica como está.
//
// - deepseek-v4.1-flash: o OpenClaw só devolve o reasoning_content do DeepSeek ao opencode-go quando o id é exatamente
//   deepseek-v4-flash ou deepseek-v4-pro. O nosso deepseek-v4.1-flash fica de fora e a API responde 400 "reasoning_content
//   ... must be passed back" no pedido seguinte a uma tool (medido em 22 out 2026, igual até a 2026.10.10-beta.3).
// - 410 definitivo: o OpenClaw lê o HTTP 410 como "timeout" e repete o mesmo modelo até 8 vezes (~75 s) dizendo "This is
//   usually temporary". O 410 do provedor é o modelo que saiu do ar ("Model muse-ember-1.1-free has been deprecated", 20 dez
//   2026, 2026.9.6): passa a valer como o 404 (model_not_found), que não repete. 429 e 5xx seguem repetindo; 400, 401, 403
//   e 404 já não repetiam.
//
//   node ops/agente/openclaw-remendo.mjs <pasta do binário openclaw>
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const REMENDOS = [
  {
    nome: "deepseek-v4.1-flash",
    original: 'model.provider === "opencode-go" && model.id === "deepseek-v4-flash"',
    remendado: 'model.provider === "opencode-go" && (model.id === "deepseek-v4-flash" || model.id === "deepseek-v4.1-flash")',
  },
  {
    nome: "410 definitivo",
    original: 'if (status === 410) {\n\t\tif (messageReason === "session_expired" || messageReason === "billing" || messageReason === "auth_permanent" || messageReason === "auth") return messageClassification;\n\t\treturn toReasonClassification("timeout");',
    remendado: 'if (status === 410) {\n\t\tif (messageReason === "session_expired" || messageReason === "billing" || messageReason === "auth_permanent" || messageReason === "auth") return messageClassification;\n\t\treturn toReasonClassification("model_not_found");',
  },
];

// npm com --prefix põe o binário ao lado de node_modules; o runtime do perfil, em node_modules/.bin. No npm global (nvm, /usr)
// o binário é um link para lib/node_modules/openclaw/openclaw.mjs: o dist fica ao lado do alvo do link.
export function pastaDist(pastaBin) {
  const candidatos = [join(pastaBin, "node_modules/openclaw/dist"), join(pastaBin, "../openclaw/dist")];
  try { candidatos.push(join(dirname(realpathSync(join(pastaBin, "openclaw"))), "dist")); } catch { /* sem o binário aqui */ }
  for (const p of candidatos) {
    if (existsSync(p)) return p;
  }
  return null;
}

// `{ aplicado, jaEstava }` de cada remendo, pelo nome: em quantos arquivos ele entrou agora e em quantos já estava.
export function remendar(dist, remendos = REMENDOS) {
  const conta = Object.fromEntries(remendos.map((r) => [r.nome, { aplicado: 0, jaEstava: 0 }]));
  for (const nome of readdirSync(dist)) {
    if (!nome.endsWith(".mjs")) continue;
    const arq = join(dist, nome);
    let texto = readFileSync(arq, "utf8");
    let mudou = false;
    for (const r of remendos) {
      if (texto.includes(r.remendado)) conta[r.nome].jaEstava++;
      if (!texto.includes(r.original)) continue;
      texto = texto.replaceAll(r.original, r.remendado);
      conta[r.nome].aplicado++;
      mudou = true;
    }
    if (mudou) writeFileSync(arq, texto);
  }
  return conta;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = pastaDist(process.argv[2] ?? dirname(process.execPath));
  if (!dist) {
    console.error("aviso: dist do OpenClaw não encontrado, remendos não aplicados");
  } else {
    for (const [nome, { aplicado, jaEstava }] of Object.entries(remendar(dist))) {
      if (aplicado) console.error(`remendo ${nome} aplicado em ${aplicado} arquivo(s) de ${dist}`);
      else if (!jaEstava) console.error(`aviso: trecho do remendo ${nome} não encontrado no OpenClaw (versão nova? ver Resources/opencode-go-limites.md)`);
    }
  }
}
