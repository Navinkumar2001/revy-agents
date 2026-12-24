// Estado do `claude` na VPS para a bolinha do seletor: logado / login expirou / binário ausente.
// Fonte: `claude auth status` (JSON com loggedIn e loginExpiresAt, conferido no --help 2.1.332). Qualquer dúvida vale "expirou".
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// CLAUDE_BIN manda. Sem ele, o instalador oficial (~/.local/bin/claude) antes do PATH: a unit do painel no systemd
// não tem ~/.local/bin no PATH (visto na VPS em 30 nov 2026), e o painel acharia o Claude Code "ausente".
export const BINARIO = (env = process.env, { home = homedir(), existe = existsSync } = {}) => {
  const fixo = env.CLAUDE_BIN?.trim();
  if (fixo) return fixo;
  const oficial = join(home, ".local", "bin", "claude").replace(/\\/g, "/");
  return existe(oficial) ? oficial : "claude";
};
const DICA_LOGIN_VPS = "Login expirou: rode /login na VPS.";
const DICA_AUSENTE_VPS = "O binário claude não está instalado na VPS (instale o Claude Code oficial).";
// App de desktop (BRAIN_SUPERVISOR=desktop): não há VPS nem terminal; o login e o Claude Code vêm do próprio app.
export const DICA_LOGIN_APP = 'Entre no Claude: clique no ícone do Revy Agents perto do relógio, escolha "Conectar contas" e depois a aba Claude.';
const DICA_AUSENTE_APP = "O Claude Code ainda não foi baixado: feche o Revy Agents pelo ícone perto do relógio (Sair) e abra de novo.";
// No container (docs/docker.md) o Claude Code é baixado a cada subida em que falta, e o login é pelo painel.
const DICA_LOGIN_DOCKER = "Entre na sua conta do Claude em Configurações.";
const DICA_AUSENTE_DOCKER = "O Claude ainda está sendo baixado. Se não chegar em alguns minutos: docker compose restart revy.";
const doApp = (ambiente) => ambiente.BRAIN_SUPERVISOR === "desktop";
const TEMPO = 8000;

// Roda o binário e junta stdout; nunca lança por status diferente de 0, só por não conseguir iniciar.
// `env` é só o extra de quem chamou (a pasta da conta), por cima do ambiente do painel. `ambiente`, quando vem, é o
// ambiente inteiro do filho, sem nada do painel (a chamada que gasta modelo usa a lista de permitidas).
export function executarSimples(bin, args, { tempo = TEMPO, env, ambiente, cwd } = {}) {
  return new Promise((ok, falha) => {
    let filho, saida = "", venceu = false;
    // Com a pasta de uma conta, um CLAUDE_CODE_OAUTH_TOKEN do painel ganharia da pasta: `auth status` diria logada sem estar.
    const comPainel = env && { ...process.env, ...env };
    if (comPainel?.CLAUDE_CONFIG_DIR && !Object.hasOwn(env, "CLAUDE_CODE_OAUTH_TOKEN")) delete comPainel.CLAUDE_CODE_OAUTH_TOKEN;
    try { filho = spawn(bin, args, { stdio: ["ignore", "pipe", "ignore"], windowsHide: true, shell: false, ...(cwd && { cwd }), ...(ambiente ? { env: ambiente } : comPainel && { env: comPainel }) }); } catch (e) { return falha(e); }
    const relogio = setTimeout(() => { venceu = true; filho.kill(); }, tempo);
    filho.stdout.on("data", (p) => { if (saida.length < 65536) saida += p; });
    filho.on("error", (e) => { clearTimeout(relogio); falha(e); });
    filho.on("close", (status) => { clearTimeout(relogio); ok({ status, stdout: saida, ...(venceu && { timeout: true }) }); });
  });
}

// A versão que está rodando ("2.1.332 (Claude Code)" -> "2.1.332"). O sandbox só vale para a versão verificada:
// o claude da VPS se atualiza sozinho, e uma versão que ignore uma chave do settings ligaria os testes sem caixa.
export async function versaoDoClaude({ executar = executarSimples, bin = BINARIO() } = {}) {
  try {
    const r = await executar(bin, ["--version"]);
    if (r.status !== 0) return null;
    return /^(\d+\.\d+\.\d+)\b/.exec(String(r.stdout).trim())?.[1] ?? null;
  } catch {
    return null;
  }
}

export async function estadoDoClaude({ executar = executarSimples, bin = BINARIO(), agora = Date.now(), env, ambiente = process.env, home = homedir(), existe = existsSync } = {}) {
  const [DICA_LOGIN, DICA_AUSENTE] = doApp(ambiente) ? [DICA_LOGIN_APP, DICA_AUSENTE_APP]
    : ambiente.BRAIN_SUPERVISOR === "docker" ? [DICA_LOGIN_DOCKER, DICA_AUSENTE_DOCKER]
      : [DICA_LOGIN_VPS, DICA_AUSENTE_VPS];
  let r;
  try { r = await executar(bin, ["auth", "status", "--json"], { env }); }
  catch (e) { return e?.code === "ENOENT" ? { estado: "ausente", dica: DICA_AUSENTE } : { estado: "expirou", dica: DICA_LOGIN }; }
  let info;
  try { info = JSON.parse(r.stdout); } catch { return { estado: "expirou", dica: DICA_LOGIN }; }
  if (info?.loggedIn !== true) {
    // `nunca`: sem o arquivo do login, não há o que ter expirado; a tela diz "ainda não entrou". O estado segue "expirou",
    // que é o que todo mundo lê para saber que esta conta não responde.
    const pasta = env?.CLAUDE_CONFIG_DIR || ambiente.CLAUDE_CONFIG_DIR || join(home, ".claude");
    const nunca = info?.loggedIn === false && !existe(join(pasta, ".credentials.json"));
    return { estado: "expirou", dica: DICA_LOGIN, ...(nunca && { nunca }) };
  }
  if (info.loginExpiresAt !== undefined) {
    const vence = Date.parse(info.loginExpiresAt);
    if (!Number.isFinite(vence) || vence <= agora) return { estado: "expirou", dica: DICA_LOGIN };
  }
  return { estado: "logado", dica: "" };
}
