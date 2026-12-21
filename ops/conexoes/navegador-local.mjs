// Navegador do PC no app de desktop (modo local, BRAIN_SUPERVISOR=desktop). Na VPS o Chromium é o do serviço
// <prefixo>navegador (ops/operacao/navegador-vps.mjs); no PC da pessoa esse serviço não existe. Aqui o Chromium do
// Playwright abre na tela dela, com perfil persistente na pasta de dados do app (BRAIN_NAVEGADOR_PERFIL): ela entra numa
// conta uma vez (o LinkedIn, por exemplo) e os agentes usam a mesma sessão. Claude Code e OpenClaw usam o mesmo Chromium.
//
// O Playwright MCP liga por --cdp-endpoint num porteiro deste processo (loopback, porta livre). O porteiro só age quando o
// MCP conecta, isto é, na primeira ação de navegador do turno: baixa o Chromium se falta (uma vez só), abre o Chromium se
// está fechado e devolve o websocket dele. Nada abre na tela de quem não pediu navegador, e a janela que a pessoa fechou
// abre de novo na próxima ação. O Chromium sai destacado e sobrevive ao fim do turno; o app o fecha ao desligar (é um
// programa da pasta de dados dele: processosDoApp, desktop/local/logica-local.mjs).
//
// Rodado como script é o MCP `navegador` do Claude Code no app (configMcp, ops/claude-code/navegadores.mjs): sobe o porteiro
// e o cli.js do Playwright MCP com os argumentos recebidos. O do OpenClaw é ops/conexoes/navegador-mcp.mjs (BRAIN_NAVEGADOR=local).
import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../comum/raizes.mjs";

// O motor roda dentro do app de desktop (o app põe isto no ambiente de todo serviço: ambienteDosServicos).
export const noApp = (env = process.env) => env.BRAIN_SUPERVISOR === "desktop";

// O OpenClaw corta a chamada de MCP em 60 s (PRAZO_MCP_MS): esperar o download mais abrir o Chromium cabe nisso.
export const ESPERA_DOWNLOAD_MS = 35_000;
export const ESPERA_ABRIR_MS = 20_000;
export const PRAZO_CDP_MS = ESPERA_DOWNLOAD_MS + ESPERA_ABRIR_MS + 5_000;

export const AVISO_BAIXANDO = "Baixando o navegador, uma vez só (uns 150 MB). Ainda não terminou: tente de novo em um minuto.";
export const AVISO_SEM_DOWNLOAD = "Não consegui baixar o navegador. Confira a internet e peça de novo; se continuar, feche e abra o app.";
export const AVISO_NAO_ABRIU = "O navegador não abriu. Feche a janela dele, se estiver aberta, e peça de novo; se continuar, feche e abra o app.";

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Porta 0: o Chromium escolhe uma livre e a grava em DevToolsActivePort, na pasta do perfil. Assim a porta é sempre a deste
// perfil, nunca a de outro programa (um Chrome com depuração na 9222, por exemplo).
export function argsDoChromium(perfil) {
  return [`--user-data-dir=${perfil}`, "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check", "about:blank"];
}

// Os argumentos do Playwright MCP para ligar no porteiro.
export const argsDoCdp = (url) => ["--cdp-endpoint", url, "--cdp-timeout", String(PRAZO_CDP_MS)];

// DevToolsActivePort: porta na linha 1, caminho do websocket do browser na linha 2. Arquivo ausente ou estranho: null.
export function portaAtiva(perfil) {
  try {
    const [porta, caminho = ""] = readFileSync(join(perfil, "DevToolsActivePort"), "utf8").split(/\r?\n/);
    const n = Number(porta);
    return /^\d+$/.test(porta) && n > 0 && n < 65536 && /^\/devtools\/browser\/[\w-]+$/.test(caminho) ? { porta: n, caminho } : null;
  } catch { return null; }
}

// O Chromium deste perfil, de pé: o /json/version da porta do arquivo, com o websocket do arquivo (outro programa que
// pegou a porta depois de o Chromium cair não conta). Devolve o JSON ou null.
export async function chromiumVivo(perfil, { buscar = fetch } = {}) {
  const a = portaAtiva(perfil);
  if (!a) return null;
  try {
    const r = await buscar(`http://127.0.0.1:${a.porta}/json/version`, { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return null;
    const json = await r.json();
    return json?.webSocketDebuggerUrl === `ws://127.0.0.1:${a.porta}${a.caminho}` ? json : null;
  } catch { return null; }
}

// Pronto = o executável e o marcador que o Playwright grava no fim da instalação, na pasta chromium-<versão> (um download
// cortado no meio deixa o executável sem o marcador).
export function chromiumInstalado(executavel) {
  if (!existsSync(executavel)) return false;
  for (let d = dirname(executavel); d !== dirname(d); d = dirname(d)) {
    if (/^chromium-\d+$/.test(basename(d))) return existsSync(join(d, "INSTALLATION_COMPLETE"));
  }
  return true;
}

// A última linha da saída que diz algo (as do rastro da pilha, "at ...", ficam de fora).
const ultimaLinha = (arquivo) => {
  try { return readFileSync(arquivo, "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^at\s/.test(l)).at(-1)?.slice(0, 200) ?? ""; } catch { return ""; }
};

// Baixa só o Chromium com janela (sem o headless shell do QA) com o Playwright do motor, na PLAYWRIGHT_BROWSERS_PATH do
// ambiente (a pasta de dados do app). Destacado e com a saída num arquivo: segue se o MCP sair no meio (fim do turno), e dois
// downloads ao mesmo tempo esperam um ao outro (trava do próprio Playwright). Devolve a promessa do fim: { ok } ou { erro }.
export function baixarChromium({ env = process.env, node = process.execPath, cli = join(raizDoMotor(), "node_modules", "playwright", "cli.js"), gerar = spawn, temporaria = tmpdir() } = {}) {
  const log = join(temporaria, `brain-navegador-download-${process.pid}.log`);
  const fd = openSync(log, "w");
  let filho;
  try { filho = gerar(node, [cli, "install", "--no-shell", "chromium"], { env, detached: true, stdio: ["ignore", fd, fd], windowsHide: true }); }
  finally { closeSync(fd); }
  filho.unref?.();
  return new Promise((ok) => {
    filho.on("error", (e) => ok({ erro: e.message }));
    filho.on("exit", (c) => {
      const erro = c === 0 ? null : ultimaLinha(log) || `saiu com ${c}`;
      rmSync(log, { force: true });
      ok(erro ? { erro } : { ok: true });
    });
  });
}

// Abre o Chromium destacado: não é filho preso ao MCP, que sai no fim do turno. O arquivo velho sai antes, para a espera
// só ver a porta nova.
export function abrirChromium({ executavel, perfil, gerar = spawn }) {
  mkdirSync(perfil, { recursive: true });
  rmSync(join(perfil, "DevToolsActivePort"), { force: true });
  const filho = gerar(executavel, argsDoChromium(perfil), { detached: true, stdio: "ignore" });
  filho.on("error", () => {});
  filho.unref?.();
}

// garantir(): o JSON do /json/version do Chromium do perfil, depois de baixar (se falta) e abrir (se fechado). Falha lança
// com a frase para a pessoa. Um download e uma abertura por vez neste processo. O download que falhou é avisado uma vez, na
// chamada seguinte ao fim dele; a outra depois baixa de novo.
export function criarGarantia({ perfil, executavel, instalado = chromiumInstalado, baixar, abrir = abrirChromium, buscar = fetch, esperaDownload = ESPERA_DOWNLOAD_MS, esperaAbrir = ESPERA_ABRIR_MS, intervalo = 250, log = (m) => console.error(m) }) {
  let download = null, abrindo = null;
  async function instalar() {
    if (instalado(executavel)) return;
    download ??= baixar();
    let relogio;
    const r = await Promise.race([download, new Promise((ok) => { relogio = setTimeout(() => ok(null), esperaDownload); })]).finally(() => clearTimeout(relogio));
    if (r === null) throw new Error(AVISO_BAIXANDO);
    if (!r?.ok || !instalado(executavel)) {
      download = null;
      log(`navegador: o download falhou: ${r?.erro ?? "sem o marcador de instalação"}`);
      throw new Error(AVISO_SEM_DOWNLOAD);
    }
  }
  return async function garantir() {
    const vivo = await chromiumVivo(perfil, { buscar });
    if (vivo) return vivo;
    await instalar();
    abrindo ??= (async () => {
      abrir({ executavel, perfil });
      for (const fim = Date.now() + esperaAbrir; Date.now() < fim;) {
        await dormir(intervalo);
        const v = await chromiumVivo(perfil, { buscar });
        if (v) return v;
      }
      throw new Error(AVISO_NAO_ABRIU);
    })().finally(() => { abrindo = null; });
    return abrindo;
  };
}

// O porteiro: só GET /json/version, só com Host de loopback (uma página não chega aqui por DNS rebinding). Falha vira um
// websocket para o próprio porteiro, que responde 503 com a frase: o Playwright põe o corpo da recusa no erro, e assim a
// frase chega ao agente. Devolve { url, porta, fechar }.
export function iniciarPorteiro({ garantir }) {
  const avisos = new Map();
  let n = 0;
  const servidor = createServer(async (req, res) => {
    const porta = servidor.address().port;
    if (![`127.0.0.1:${porta}`, `localhost:${porta}`].includes(req.headers.host ?? "")) return res.writeHead(403).end();
    if (req.method !== "GET" || !/^\/json\/version\/?$/.test(req.url ?? "")) return res.writeHead(404).end();
    let ws;
    try { ws = (await garantir()).webSocketDebuggerUrl; } catch (e) {
      const id = String(++n);
      avisos.set(id, e?.message || AVISO_NAO_ABRIU);
      ws = `ws://127.0.0.1:${porta}/aviso/${id}`;
    }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ webSocketDebuggerUrl: ws }));
  });
  servidor.on("upgrade", (req, socket) => {
    const id = /^\/aviso\/(\d+)$/.exec(req.url ?? "")?.[1];
    const corpo = Buffer.from((id && avisos.get(id)) || AVISO_NAO_ABRIU);
    if (id) avisos.delete(id);
    socket.end(Buffer.concat([Buffer.from(`HTTP/1.1 503 Service Unavailable\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${corpo.length}\r\nConnection: close\r\n\r\n`), corpo]));
  });
  return new Promise((ok, falha) => {
    servidor.once("error", falha);
    servidor.listen(0, "127.0.0.1", () => {
      const { port } = servidor.address();
      ok({ url: `http://127.0.0.1:${port}`, porta: port, fechar: () => new Promise((f) => servidor.close(() => f())) });
    });
  });
}

// O porteiro do perfil com o Chromium do Playwright do motor. O playwright-core lê PLAYWRIGHT_BROWSERS_PATH ao carregar: por
// isso o import é aqui dentro, com o ambiente do processo já pronto.
export async function porteiroDoPerfil({ perfil, env = process.env }) {
  if (typeof perfil !== "string" || !isAbsolute(perfil)) throw new Error("BRAIN_NAVEGADOR_PERFIL precisa ser um caminho absoluto");
  const { chromium } = await import("playwright-core");
  const garantir = criarGarantia({ perfil, executavel: chromium.executablePath(), baixar: () => baixarChromium({ env }) });
  return iniciarPorteiro({ garantir });
}

async function principal() {
  const perfil = process.env.BRAIN_NAVEGADOR_PERFIL?.trim();
  const { url } = await porteiroDoPerfil({ perfil });
  const cli = join(raizDoMotor(), "node_modules", "@playwright", "mcp", "cli.js");
  const filho = spawn(process.execPath, [cli, ...argsDoCdp(url), ...process.argv.slice(2)], { stdio: "inherit", env: process.env });
  filho.on("error", () => { console.error("Navegador indisponível"); process.exit(1); });
  filho.on("exit", (codigo, sinal) => process.exit(codigo ?? (sinal ? 1 : 0)));
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => filho.kill(s));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  principal().catch((e) => { console.error(`navegador local: ${e?.message ?? e}`); process.exit(1); });
}
