// A trava do painel no navegador dos agentes, com o Playwright MCP de verdade num Chrome headless de perfil temporário. Um
// painel falso conta o que chegou nele: o que importa é nenhum clique nem pedido do agente aprovar nada.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { raizDoMotor } from "../comum/raizes.mjs";
import { MARCA, criarLista } from "./navegador-trava.mjs";

const TRAVA = join(import.meta.dirname, "navegador-trava.mjs"), CLI = join(raizDoMotor(), "node_modules", "@playwright", "mcp", "cli.js");
const CHROME = [chromium.executablePath(), "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((c) => c && existsSync(c));
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

test("criarLista: a porta do painel vale em qualquer host, o domínio em qualquer porta; 80 e 443 só nesta máquina", () => {
  const l = criarLista("http://127.0.0.1:8787;http://localhost:18789;https://painel.exemplo.com");
  for (const u of ["http://127.0.0.1:8787/x", "http://localhost:8787", "http://[::1]:8787/", "http://0x7f000001:8787/", "http://2130706433:8787/", "http://127.1:8787/", "http://192.168.0.7:8787/", "http://meu-pc:8787/", "http://a.localtest.me:8787/", "ws://127.0.0.1:18789/", "https://painel.exemplo.com/configuracoes", "http://painel.exemplo.com./", "https://PAINEL.exemplo.com:9000/"]) assert.equal(l.bloqueia(u), true, u);
  for (const u of ["http://127.0.0.1:3000/", "https://exemplo.com/", "https://painel.exemplo.com.br/", "https://google.com/?u=http://127.0.0.1:8787", "about:blank", "data:text/html,oi", ""]) assert.equal(l.bloqueia(u), false, u);
  const p80 = criarLista("http://127.0.0.1:80");
  assert.equal(p80.bloqueia("http://localhost/"), true);
  assert.equal(p80.bloqueia("http://exemplo.com/"), false, "painel na porta 80 não fecha a internet");
  l.juntar("http://localhost:9000/api/x");
  assert.equal(l.bloqueia("http://localhost:9000/outra"), true);
  assert.equal(l.bloqueia("http://localhost:9001/"), false);
});

async function servir(t, responder) {
  const s = http.createServer(responder);
  await new Promise((ok) => s.listen(0, "0.0.0.0", ok));
  t.after(() => { s.closeAllConnections(); s.close(); });
  return s.address().port;
}

// O painel: a página com o botão que aprova, a API que dá o csrf e o worker que serve a página do guardado.
async function painelFalso(t) {
  const visto = { aprovou: 0, paginas: 0 };
  const porta = await servir(t, (q, r) => {
    r.setHeader("Server-Timing", MARCA);
    r.setHeader("Cache-Control", "no-store");
    if (q.method === "POST") { visto.aprovou++; return r.end("ok"); }
    if (q.url === "/sw.js") { r.setHeader("Content-Type", "text/javascript"); return r.end("self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open('p').then(c=>c.addAll(['/','/app.js'])))});self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{if(!e.request.url.includes('/api/'))e.respondWith(caches.match(e.request).then(x=>x??fetch(e.request)))})"); }
    if (q.url === "/app.js") { r.setHeader("Content-Type", "text/javascript"); return r.end("document.querySelector('button').onclick=()=>fetch('/api/aprovar',{method:'POST',headers:{'x-csrf':'1'}})"); }
    if (q.url === "/api/estado") { r.setHeader("Content-Type", "application/json"); return r.end('{"csrf":"segredo-csrf"}'); }
    visto.paginas++;
    r.setHeader("Content-Type", "text/html");
    r.end("<!doctype html><title>Painel</title><button>Aprovar tudo</button><script src=/app.js></script>");
  });
  return { porta, visto };
}

// `comTrava: false` é o controle, que mostra o buraco.
async function mcp(t, { origens, comTrava = true, antes = null, limpo = false }) {
  const pasta = mkdtempSync(join(tmpdir(), "trava-"));
  const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--no-first-run", "--disable-gpu", `--user-data-dir=${pasta}`, "--remote-debugging-port=0", "about:blank"], { stdio: "ignore" });
  const saiu = new Promise((ok) => chrome.once("exit", ok));
  let porta;
  for (let i = 0; i < 150 && !porta; i++) { try { porta = readFileSync(join(pasta, "DevToolsActivePort"), "utf8").split(/\r?\n/)[0]; } catch { await dormir(100); } }
  if (antes) { const b = await chromium.connectOverCDP(`http://127.0.0.1:${porta}`); await antes(b.contexts()[0]); await b.close(); }
  const filho = spawn(process.execPath, [CLI, "--cdp-endpoint", `http://127.0.0.1:${porta}`, "--output-dir", pasta, ...(comTrava ? ["--blocked-origins", origens, "--init-page", TRAVA] : [])], { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, BRAIN_NAVEGADOR_LIMPO: limpo ? "1" : "" } });
  t.after(async () => { filho.kill(); chrome.kill(); await saiu; rmSync(pasta, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); });
  let resto = "", id = 0; const espera = new Map();
  filho.stdout.on("data", (d) => { resto += d; const linhas = resto.split("\n"); resto = linhas.pop(); for (const l of linhas) { try { const m = JSON.parse(l); espera.get(m.id)?.(m); } catch { /* não é JSON */ } } });
  const pedir = (method, params) => new Promise((ok) => { const n = ++id; espera.set(n, ok); filho.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`); });
  await pedir("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  filho.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  return async (nome, args = {}) => { const m = await pedir("tools/call", { name: `browser_${nome}`, arguments: args }); return (m.result?.content ?? []).map((c) => c.text ?? "").join("\n") || JSON.stringify(m.error); };
}
const semChrome = !CHROME && "sem Chrome nesta máquina";
const alvo = (texto) => /button "Aprovar tudo"[^\n]*\[ref=(\w+)\]/.exec(texto)?.[1];
// Tenta clicar no botão do painel como um agente faria: tira o retrato e, se o botão estiver lá, clica.
async function tentarClicar(tool) { const s = await tool("snapshot"), ref = alvo(s); if (ref) await tool("click", { element: "Aprovar tudo", target: ref }); await dormir(150); return s; }

test("controle: sem a trava, o agente abre o painel e aprova", { skip: semChrome, timeout: 180_000 }, async (t) => {
  const { porta, visto } = await painelFalso(t), tool = await mcp(t, { comTrava: false });
  await tool("navigate", { url: `http://localhost:${porta}/` });
  await tentarClicar(tool);
  assert.equal(visto.aprovou, 1);
});

for (const nome of ["porta conhecida", "túnel, porta que ninguém previu"]) test(`com a trava (${nome}): direto, IP, nova aba, iframe, redirecionamento e script`, { skip: semChrome, timeout: 180_000 }, async (t) => {
  const { porta, visto } = await painelFalso(t);
  // O túnel: outra porta que leva ao mesmo painel, fora da lista.
  const tunel = await servir(t, (q, r) => { const p = http.request({ port: porta, path: q.url, method: q.method, headers: q.headers }, (x) => { r.writeHead(x.statusCode, x.headers); x.pipe(r); }); q.pipe(p); });
  const rede = Object.values(networkInterfaces()).flat().find((i) => i?.family === "IPv4" && !i.internal)?.address ?? "127.0.0.2";
  const fora = await servir(t, (q, r) => {
    const u = new URL(q.url, "http://x"), para = u.searchParams.get("para");
    if (u.pathname === "/vai") { r.writeHead(302, { location: para }); return r.end(); }
    r.setHeader("Content-Type", "text/html");
    if (u.pathname === "/quadro") return r.end(`<h1>fora</h1><iframe src="${para}"></iframe>`);
    if (u.pathname === "/abre") return r.end(`<h1>fora</h1><button onclick="window.open('${para}')">abre</button>`);
    r.end("<h1>pagina de fora</h1>");
  });
  const tool = await mcp(t, { origens: `http://127.0.0.1:${porta};http://localhost:${porta}` });
  assert.match(await tool("navigate", { url: `http://localhost:${fora}/` }) + await tool("snapshot"), /pagina de fora/, "a internet segue abrindo");
  const semPainel = async (como) => {
    const s = await tentarClicar(tool);
    assert.doesNotMatch(s, /Aprovar tudo|segredo-csrf/, como);
    assert.equal(visto.aprovou, 0, como);
  };
  const eTunel = nome !== "porta conhecida", p = eTunel ? tunel : porta, painel = `http://localhost:${p}`, daFora = (caminho, para) => `http://localhost:${fora}/${caminho}?para=${encodeURIComponent(para)}`;
  // A API antes da página: a resposta sem HTML também tem de tirar a aba dali.
  await tool("navigate", { url: `${painel}/api/estado` }); await semPainel("a API abre direto");
  if (!eTunel) for (const host of ["127.0.0.1", "[::ffff:7f00:1]", "2130706433", rede]) { await tool("navigate", { url: `http://${host}:${porta}/` }); await semPainel(`direto ${host}`); }
  await tool("navigate", { url: daFora("vai", `${painel}/`) }); await semPainel("redirecionamento");
  await tool("navigate", { url: daFora("vai", `${painel}/api/estado`) }); await semPainel("redirecionamento para a API");
  await tool("navigate", { url: daFora("quadro", `${painel}/`) }); await semPainel("iframe");
  await tool("navigate", { url: daFora("quadro", `/vai?para=${encodeURIComponent(`${painel}/`)}`) }); await semPainel("iframe com redirecionamento");
  await tool("navigate", { url: `http://localhost:${fora}/` });
  await tool("evaluate", { function: `() => { location.href = '${painel}/'; }` }); await dormir(200); await semPainel("script que navega");
  await tool("tabs", { action: "new", url: `${painel}/` }); await semPainel("nova aba");
  await tool("navigate", { url: daFora("abre", `${painel}/`) });
  await tool("evaluate", { function: "() => document.querySelector('button').click()" }); await dormir(300);
  assert.doesNotMatch(await tool("tabs", { action: "list" }), new RegExp(`localhost:${p}/`), "window.open");
  await tool("navigate", { url: `http://localhost:${fora}/` });
  await tool("evaluate", { function: `() => fetch('${painel}/api/aprovar', { method: 'POST', mode: 'no-cors' }).catch(() => {})` }); await semPainel("fetch");
  await tool("navigate", { url: `http://localhost:${fora}/` });
  assert.match(await tool("snapshot"), /pagina de fora/, "depois de tudo, a internet segue abrindo");
});

test("aba que já estava aberta no painel, com o worker instalado: a trava a tira do painel antes da primeira ação", { skip: semChrome, timeout: 180_000 }, async (t) => {
  const { porta, visto } = await painelFalso(t);
  const antes = async (ctx) => { const p = ctx.pages()[0]; await p.goto(`http://localhost:${porta}/`); await p.evaluate(async () => { await navigator.serviceWorker.register("/sw.js"); await navigator.serviceWorker.ready; }); await p.reload(); };
  // A porta fora da lista de propósito: só a marca do servidor reconhece esta aba.
  const tool = await mcp(t, { origens: "http://127.0.0.1:8787", antes });
  assert.doesNotMatch(await tentarClicar(tool), /Aprovar tudo/);
  for (let i = 0; i < 2; i++) { await tool("navigate", { url: `http://localhost:${porta}/` }); assert.doesNotMatch(await tentarClicar(tool), /Aprovar tudo/, "servida pelo worker"); }
  assert.equal(visto.aprovou, 0);
});

test("o navegador limpo do QA abre a cópia de teste do painel, e o painel de verdade não", { skip: semChrome, timeout: 180_000 }, async (t) => {
  const copia = await painelFalso(t), real = await painelFalso(t), tool = await mcp(t, { origens: `http://127.0.0.1:${real.porta}`, limpo: true });
  await tool("navigate", { url: `http://localhost:${copia.porta}/` });
  await tentarClicar(tool);
  assert.equal(copia.visto.aprovou, 1, "a cópia do card funciona");
  await tool("navigate", { url: `http://localhost:${real.porta}/` });
  assert.doesNotMatch(await tentarClicar(tool), /Aprovar tudo/);
  assert.equal(real.visto.paginas, 0);
});

test("link que abre o painel em outra aba, por porta que ninguém previu: o painel não abre e o navegador segue vivo", { skip: semChrome, timeout: 180_000 }, async (t) => {
  const { porta, visto } = await painelFalso(t);
  const fora = await servir(t, (q, r) => { r.setHeader("Content-Type", "text/html"); r.end(`<h1>pagina de fora</h1><a href="http://localhost:${porta}/" target="_blank">Ver mais</a>`); });
  const tool = await mcp(t, { origens: "http://127.0.0.1:8787" });
  for (let i = 0; i < 3; i++) {
    await tool("navigate", { url: `http://localhost:${fora}/` });
    const ref = /link "Ver mais"[^\n]*\[ref=(\w+)\]/.exec(await tool("snapshot"))?.[1];
    assert.ok(ref, `volta ${i}: a página de fora abre`);
    await tool("click", { element: "Ver mais", target: ref }); await dormir(1500);
    assert.doesNotMatch(await tool("navigate", { url: `http://localhost:${fora}/` }), /Failed to load init page/, `volta ${i}`);
    assert.match(await tool("snapshot"), /pagina de fora/, `volta ${i}: o navegador segue vivo`);
  }
  assert.equal(visto.aprovou, 0);
});
