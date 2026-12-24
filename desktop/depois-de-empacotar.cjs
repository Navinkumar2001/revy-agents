// Põe desktop/recursos/ (motor, git, Postgres, npm, OpenClaw) em resources/ do app. Não é extraResources porque o
// electron-builder tira toda pasta node_modules dali, e o motor e o npm precisam das deles. Roda antes da assinatura.
const { execFileSync } = require("node:child_process");
const { copyFileSync, cpSync, existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

const PASTAS = { win32: ["motor", "mingit", "postgres", "npm", "openclaw"], darwin: ["motor", "git", "postgres", "npm", "openclaw"] };
const ARQUITETURA = { 1: "x64", 3: "arm64" }; // o enum Arch do electron-builder

exports.default = async function depoisDeEmpacotar({ appOutDir, electronPlatformName, arch, packager }) {
  const pastas = PASTAS[electronPlatformName];
  if (!pastas) return;
  const origem = join(__dirname, "recursos");
  const mac = electronPlatformName === "darwin";
  const conteudo = mac ? join(appOutDir, `${packager.appInfo.productFilename}.app`, "Contents") : appOutDir;
  if (mac) {
    // O recursos/ é de uma arquitetura só: dmg de Intel com binário de chip Apple não abriria nada.
    const de = existsSync(join(origem, "arquitetura")) ? readFileSync(join(origem, "arquitetura"), "utf8").trim() : "nenhuma";
    if (de !== ARQUITETURA[arch]) throw new Error(`recursos/ é de ${de} e o app é ${ARQUITETURA[arch]}: rode npm run recursos num Mac dessa arquitetura`);
  }
  for (const pasta of pastas) {
    const de = join(origem, pasta);
    if (!existsSync(de)) throw new Error(`falta recursos/${pasta}: rode npm run recursos`);
    // No Mac há links simbólicos (bibliotecas, .bin): sem o verbatim o Node os trocaria pelo caminho absoluto desta máquina.
    cpSync(de, join(conteudo, mac ? "Resources" : "resources", pasta), { recursive: true, ...(mac && { verbatimSymlinks: true }) });
  }
  if (!mac) return;
  // O executável do app com o nome `node`, ao lado dele: com ELECTRON_RUN_AS_NODE ele é o Node dos serviços (no Windows o
  // app cria o node.exe ao abrir; aqui um arquivo novo depois da assinatura a quebraria). Tem uns 50 KB: o resto é o Framework.
  const node = join(conteudo, "MacOS", "node");
  copyFileSync(join(conteudo, "MacOS", packager.appInfo.productFilename), node);
  // O Electron de Intel vem sem assinatura, e o codesign recusa o app com um programa sem assinatura ao lado do principal.
  execFileSync("codesign", ["--force", "--sign", "-", "--timestamp=none", node], { stdio: "inherit" });
};
