import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, writeSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AVISO_BAIXANDO, AVISO_NAO_ABRIU, AVISO_SEM_DOWNLOAD, argsDoChromium, argsDoCdp, baixarChromium, chromiumInstalado, chromiumVivo,
  criarGarantia, iniciarPorteiro, noApp, portaAtiva,
} from "./navegador-local.mjs";

const pasta = (t) => { const p = mkdtempSync(join(tmpdir(), "nav-local-")); t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); return p; };
const ouvir = (srv) => new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv.address().port)));
const fechar = (srv) => new Promise((ok) => srv.close(() => ok()));

// Um "Chromium" de mentira: responde /json/version com o websocket do caminho dado.
async function cdpFalso(t, caminho = "/devtools/browser/abc-123") {
  const srv = http.createServer((q, r) => {
    const porta = srv.address().port;
    if (q.url === "/json/version") r.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ Browser: "Chromium/1", webSocketDebuggerUrl: `ws://127.0.0.1:${porta}${caminho}` }));
    else r.writeHead(404).end();
  });
  const porta = await ouvir(srv);
  t.after(() => fechar(srv));
  return { porta, caminho };
}
const gravarPorta = (perfil, porta, caminho) => { mkdirSync(perfil, { recursive: true }); writeFileSync(join(perfil, "DevToolsActivePort"), `${porta}\n${caminho}`); };

test("noApp: só com BRAIN_SUPERVISOR=desktop (o app põe isto em todo serviço)", () => {
  assert.equal(noApp({ BRAIN_SUPERVISOR: "desktop" }), true);
  assert.equal(noApp({}), false);
  assert.equal(noApp({ BRAIN_SUPERVISOR: "systemd" }), false);
});

test("argsDoChromium: perfil persistente, CDP só em loopback e porta escolhida pelo Chromium; com janela e sem bandeira de automação", () => {
  const a = argsDoChromium("C:\\dados\\navegador-perfil");
  assert.ok(a.includes("--user-data-dir=C:\\dados\\navegador-perfil"));
  assert.ok(a.includes("--remote-debugging-port=0"));
  assert.ok(a.includes("--remote-debugging-address=127.0.0.1"));
  assert.ok(!a.some((x) => /headless|enable-automation|no-sandbox/.test(x)));
  assert.deepEqual(argsDoCdp("http://127.0.0.1:5000").slice(0, 2), ["--cdp-endpoint", "http://127.0.0.1:5000"]);
});

test("portaAtiva: lê porta e caminho de DevToolsActivePort; arquivo ausente ou estranho é null", (t) => {
  const p = pasta(t);
  assert.equal(portaAtiva(p), null);
  gravarPorta(p, 51234, "/devtools/browser/0f-ab");
  assert.deepEqual(portaAtiva(p), { porta: 51234, caminho: "/devtools/browser/0f-ab" });
  for (const ruim of ["abc\n/devtools/browser/x", "70000\n/devtools/browser/x", "5000\n/outro", "5000"]) {
    writeFileSync(join(p, "DevToolsActivePort"), ruim);
    assert.equal(portaAtiva(p), null, ruim);
  }
});

test("chromiumVivo: só o Chromium deste perfil (porta e websocket do arquivo); outro programa na porta não conta", async (t) => {
  const p = pasta(t);
  const { porta, caminho } = await cdpFalso(t);
  assert.equal(await chromiumVivo(p), null);
  gravarPorta(p, porta, caminho);
  assert.equal((await chromiumVivo(p)).webSocketDebuggerUrl, `ws://127.0.0.1:${porta}${caminho}`);
  gravarPorta(p, porta, "/devtools/browser/outro-1");
  assert.equal(await chromiumVivo(p), null);
  const srv = net.createServer(), livre = await ouvir(srv);
  await fechar(srv);
  gravarPorta(p, livre, caminho);
  assert.equal(await chromiumVivo(p), null);
});

test("chromiumInstalado: precisa do executável e do marcador do Playwright na pasta chromium-<versão>", (t) => {
  const p = pasta(t), dir = join(p, "chromium-1247"), exe = join(dir, "chrome-win64", "chrome.exe");
  assert.equal(chromiumInstalado(exe), false);
  mkdirSync(join(dir, "chrome-win64"), { recursive: true });
  writeFileSync(exe, "");
  assert.equal(chromiumInstalado(exe), false, "download cortado: sem o marcador");
  writeFileSync(join(dir, "INSTALLATION_COMPLETE"), "");
  assert.equal(chromiumInstalado(exe), true);
});

test("baixarChromium: só o Chromium com janela, destacado, com o ambiente dado; falha traz a última linha da saída", async (t) => {
  const p = pasta(t);
  const chamadas = [];
  const gerar = (cmd, args, op) => {
    chamadas.push({ cmd, args, op });
    writeSync(op.stdio[1], "Downloading Chromium\nError: getaddrinfo ENOTFOUND cdn.playwright.dev\n    at ChildProcess._handle.onexit (node:internal/child_process:324:12)\n");
    const filho = new EventEmitter(); filho.unref = () => {};
    setImmediate(() => filho.emit("exit", chamadas.length === 1 ? 1 : 0));
    return filho;
  };
  const env = { PLAYWRIGHT_BROWSERS_PATH: join(p, "navegadores") };
  assert.deepEqual(await baixarChromium({ env, node: "/n", cli: "/m/cli.js", gerar, temporaria: p }), { erro: "Error: getaddrinfo ENOTFOUND cdn.playwright.dev" });
  assert.deepEqual(await baixarChromium({ env, node: "/n", cli: "/m/cli.js", gerar, temporaria: p }), { ok: true });
  assert.equal(chamadas[0].cmd, "/n");
  assert.deepEqual(chamadas[0].args, ["/m/cli.js", "install", "--no-shell", "chromium"]);
  assert.equal(chamadas[0].op.detached, true);
  assert.equal(chamadas[0].op.env, env);
});

test("garantir: Chromium de pé não baixa nem abre", async (t) => {
  const p = pasta(t), { porta, caminho } = await cdpFalso(t);
  gravarPorta(p, porta, caminho);
  let baixou = 0, abriu = 0;
  const garantir = criarGarantia({ perfil: p, executavel: "x", instalado: () => false, baixar: async () => { baixou++; return { ok: true }; }, abrir: () => { abriu++; } });
  assert.match((await garantir()).webSocketDebuggerUrl, /^ws:\/\/127\.0\.0\.1:/);
  assert.deepEqual([baixou, abriu], [0, 0]);
});

test("garantir: sem Chromium baixa uma vez, abre com o perfil e espera a porta nova", async (t) => {
  const p = pasta(t), { porta, caminho } = await cdpFalso(t);
  let instalado = false, baixou = 0;
  const abertos = [];
  const garantir = criarGarantia({
    perfil: p, executavel: "exe", instalado: () => instalado, intervalo: 10, log: () => {},
    baixar: async () => { baixou++; instalado = true; return { ok: true }; },
    abrir: ({ executavel, perfil }) => { abertos.push([executavel, perfil]); setTimeout(() => gravarPorta(perfil, porta, caminho), 30); },
  });
  const v = await garantir();
  assert.equal(v.webSocketDebuggerUrl, `ws://127.0.0.1:${porta}${caminho}`);
  assert.equal(baixou, 1);
  assert.deepEqual(abertos, [["exe", p]]);
});

test("garantir: download demorado avisa e segue um só; download que falhou tenta de novo na próxima", async (t) => {
  const p = pasta(t);
  let baixou = 0, terminar;
  const garantir = criarGarantia({ perfil: p, executavel: "exe", instalado: () => false, esperaDownload: 20, log: () => {}, abrir: () => {},
    baixar: () => { baixou++; return new Promise((ok) => { terminar = ok; }); } });
  await assert.rejects(garantir(), { message: AVISO_BAIXANDO });
  await assert.rejects(garantir(), { message: AVISO_BAIXANDO });
  assert.equal(baixou, 1, "um download por vez");
  terminar({ erro: "sem rede" });
  await assert.rejects(garantir(), { message: AVISO_SEM_DOWNLOAD });
  assert.equal(baixou, 1);
  await assert.rejects(garantir(), { message: AVISO_BAIXANDO });
  assert.equal(baixou, 2, "depois da falha, baixa de novo");
  terminar({ ok: true });
});

test("garantir: Chromium que não sobe vira a frase de não abriu", async (t) => {
  const p = pasta(t);
  const garantir = criarGarantia({ perfil: p, executavel: "exe", instalado: () => true, baixar: async () => ({ ok: true }), abrir: () => {}, esperaAbrir: 60, intervalo: 10 });
  await assert.rejects(garantir(), { message: AVISO_NAO_ABRIU });
});

test("porteiro: só /json/version com Host de loopback; devolve o websocket do Chromium", async (t) => {
  const porteiro = await iniciarPorteiro({ garantir: async () => ({ webSocketDebuggerUrl: "ws://127.0.0.1:9/devtools/browser/x" }) });
  t.after(() => porteiro.fechar());
  const r = await fetch(`${porteiro.url}/json/version/`);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).webSocketDebuggerUrl, "ws://127.0.0.1:9/devtools/browser/x");
  assert.equal((await fetch(`${porteiro.url}/json/list`)).status, 404);
  // Página com DNS rebinding chega com outro Host: recusada antes de abrir qualquer coisa.
  const comHost = (host) => new Promise((ok, falha) => http.get({ host: "127.0.0.1", port: porteiro.porta, path: "/json/version", headers: { Host: host } }, (res) => { res.resume(); ok(res.statusCode); }).on("error", falha));
  assert.equal(await comHost("malicioso.exemplo:80"), 403);
  assert.equal(await comHost(`localhost:${porteiro.porta}`), 200);
});

test("porteiro com falha: a frase chega no erro do Playwright (o que o agente lê)", async (t) => {
  const porteiro = await iniciarPorteiro({ garantir: async () => { throw new Error(AVISO_BAIXANDO); } });
  t.after(() => porteiro.fechar());
  const { chromium } = await import("playwright-core");
  await assert.rejects(chromium.connectOverCDP(porteiro.url, { timeout: 10_000 }), (e) => e.message.includes(AVISO_BAIXANDO));
});
