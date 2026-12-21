// Põe desktop/recursos/ (motor, MinGit, Postgres, npm, OpenClaw) em resources/ do app, só no Windows. Não é extraResources porque
// o electron-builder tira toda pasta node_modules dali, e o motor e o npm precisam das deles.
const { cpSync, existsSync } = require("node:fs");
const { join } = require("node:path");

exports.default = async function depoisDeEmpacotar({ appOutDir, electronPlatformName }) {
  if (electronPlatformName !== "win32") return;
  const origem = join(__dirname, "recursos");
  for (const pasta of ["motor", "mingit", "postgres", "npm", "openclaw"]) {
    const de = join(origem, pasta);
    if (!existsSync(de)) throw new Error(`falta recursos/${pasta}: rode npm run recursos`);
    cpSync(de, join(appOutDir, "resources", pasta), { recursive: true });
  }
};
