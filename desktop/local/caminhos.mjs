// Onde estão as peças que vão dentro do app (motor, Postgres, git, npm, o OpenClaw empacotado) e as que ele põe na
// pasta de dados.
// Empacotado, tudo fica em resources/ (fora do asar: são programas e scripts que outro processo roda). No
// desenvolvimento, vêm do repo: o motor é a pasta acima de desktop/, e o git sai do `npm run recursos` (no Mac, o Postgres
// também). `mingit` é a pasta do git nos dois sistemas: o MinGit no Windows, o do GitHub Desktop no Mac.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DESKTOP = join(dirname(fileURLToPath(import.meta.url)), "..");

export function recursos({ resourcesPath = process.resourcesPath, existe = existsSync, plataforma = process.platform } = {}) {
  const mac = plataforma === "darwin";
  if (resourcesPath && existe(join(resourcesPath, "motor", "package.json"))) {
    return {
      motor: join(resourcesPath, "motor"),
      postgres: join(resourcesPath, "postgres", "bin"),
      mingit: join(resourcesPath, mac ? "git" : "mingit"),
      npm: join(resourcesPath, "npm", "bin", "npm-cli.js"),
      openclaw: join(resourcesPath, "openclaw"),
    };
  }
  return {
    motor: join(DESKTOP, ".."),
    postgres: mac ? join(DESKTOP, "recursos", "postgres", "bin") : join(DESKTOP, "node_modules", "@embedded-postgres", "windows-x64", "native", "bin"),
    mingit: join(DESKTOP, "recursos", mac ? "git" : "mingit"),
    npm: join(DESKTOP, "node_modules", "npm", "bin", "npm-cli.js"),
    openclaw: join(DESKTOP, "recursos", "openclaw"),
  };
}

// O que o app guarda na pasta de dados dele (userData, ou REVY_DADOS nos testes). O workspace da pessoa fica fora.
export function pastasDeDados(dados) {
  return {
    banco: join(dados, "banco"),
    runtime: join(dados, "openclaw"),
    claude: join(dados, "claude-code"),
    logs: join(dados, "logs"),
    bin: join(dados, "bin"), // npm e npx que chamam o node do app
    gh: join(dados, "gh"), // o GitHub CLI do Desenvolvedor (bin/gh), baixado quando a pessoa entra no GitHub
    ghConfig: join(dados, "gh-config"), // o login do gh (GH_CONFIG_DIR), só deste app
    navegadores: join(dados, "navegadores"), // o Chromium do QA e o dos agentes (PLAYWRIGHT_BROWSERS_PATH)
    perfilNavegador: join(dados, "navegador-perfil"), // os logins do navegador dos agentes (BRAIN_NAVEGADOR_PERFIL), só do dono
  };
}

// O bash do MinGit: o sh.exe dele é o bash 5; o empacotamento põe uma cópia com o nome bash.exe (o `exec bash` do serviço).
export const bashDoMinGit = (mingit) => join(mingit, "usr", "bin", "bash.exe");
export const gitDoMinGit = (mingit, plataforma = process.platform) => (plataforma === "darwin" ? join(mingit, "bin", "git") : join(mingit, "cmd", "git.exe"));
