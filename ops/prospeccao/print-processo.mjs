#!/usr/bin/env node
// Filho do print: serve o molde em 127.0.0.1 e tira o PNG num Chromium travado (sem JavaScript, rede só para o
// servidor local, fontes do Google e a foto do Maps). Fala por uma linha JSON no stdout; nunca imprime texto de lead.
import { createServer } from "node:http";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { lerMolde, montarHtmlPrint } from "./print.mjs";

const TIPOS = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".avif": "image/avif", ".woff2": "font/woff2", ".woff": "font/woff",
};
const HOSTS_EXATOS = new Set(["fonts.googleapis.com", "fonts.gstatic.com"]);
const SUFIXOS = [".googleusercontent.com", ".ggpht.com"];

export function caminhoDoChromium(env = process.env) {
  return env.BRAIN_PRINT_CHROMIUM || chromium.executablePath();
}

/** Quem pode sair do navegador: o servidor local (mesma origem) e, em https, fontes e foto do Maps. */
export function urlPermitida(href, origemLocal) {
  let u;
  try { u = new URL(href); } catch { return false; }
  if (u.origin === origemLocal) return true;
  if (u.protocol !== "https:" || u.port) return false;
  return HOSTS_EXATOS.has(u.hostname) || SUFIXOS.some((s) => u.hostname.endsWith(s));
}

/** Serve `html` em / e os arquivos da pasta. Cada pedido: realpath dentro da pasta e igual ao caminho pedido (sem symlink). */
export function criarServidor(pasta, html) {
  const base = realpathSync(pasta);
  const srv = createServer((req, res) => {
    const negar = () => { res.writeHead(404); res.end(); };
    let url;
    try { url = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { return negar(); }
    if (url === "/" || url === "/index.html") {
      res.writeHead(200, { "content-type": TIPOS[".html"] });
      return res.end(html);
    }
    if (url.includes("\0") || url.includes("\\")) return negar();
    try {
      const pedido = resolve(base, "." + url);
      const rel = relative(base, pedido);
      if (!rel || rel.startsWith("..") || isAbsolute(rel)) return negar();
      if (lstatSync(pedido).isSymbolicLink() || !lstatSync(pedido).isFile()) return negar();
      const real = realpathSync(pedido);
      if (real !== pedido) return negar();
      res.writeHead(200, { "content-type": TIPOS[extname(real).toLowerCase()] ?? "application/octet-stream" });
      res.end(readFileSync(real));
    } catch { negar(); }
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv)));
}

async function tirar({ pasta, dados, saida, comFoto }) {
  const molde = lerMolde(pasta);
  const html = montarHtmlPrint(readFileSync(join(pasta, "index.html"), "utf8"), { ...dados, foto: comFoto ? dados.foto : null }, molde);
  const srv = await criarServidor(pasta, html);
  const local = `http://127.0.0.1:${srv.address().port}`;
  const navegador = await chromium.launch({
    executablePath: caminhoDoChromium(),
    args: ["--no-sandbox", "--disable-extensions", "--disable-background-networking"],
  });
  try {
    const ctx = await navegador.newContext({ javaScriptEnabled: false, serviceWorkers: "block", viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    let fotoFalhou = false;
    await page.route("**/*", async (rota) => {
      const href = rota.request().url();
      if (!urlPermitida(href, local)) return rota.abort("blockedbyclient").catch(() => {});
      if (href.startsWith(local)) return rota.continue().catch(() => {});
      try {
        // sem seguir redirecionamento: o 3xx volta ao navegador e o destino passa pela mesma regra
        const r = await rota.fetch({ timeout: 8000, maxRedirects: 0 });
        await rota.fulfill({ response: r });
      } catch {
        if (rota.request().resourceType() === "image") fotoFalhou = true;
        await rota.abort().catch(() => {});
      }
    });
    await page.goto(`${local}/`, { waitUntil: "load", timeout: 30_000 });
    await page.waitForTimeout(500);
    const hero = await page.evaluate(() => {
      const img = document.querySelector("[data-hero-media] img");
      return !img || (img.complete && img.naturalWidth > 0);
    }).catch(() => null);
    if (hero === false || fotoFalhou && hero !== true) return false;
    mkdirSync(dirname(saida), { recursive: true });
    await page.screenshot({ path: saida });
    return true;
  } finally {
    await navegador.close().catch(() => {});
    srv.close();
  }
}

async function principal() {
  const a = process.argv.slice(2);
  const pega = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
  const pasta = pega("--molde");
  const saida = pega("--saida");
  const dadosArq = pega("--dados");
  if (!pasta || !saida || !dadosArq) { console.log(JSON.stringify({ ok: false, motivo: "uso" })); process.exit(2); }
  try {
    const dados = JSON.parse(readFileSync(dadosArq, "utf8"));
    let ok = await tirar({ pasta, dados, saida, comFoto: Boolean(dados.foto) });
    if (!ok) { console.log(JSON.stringify({ ok: false, motivo: "foto" })); return; }
    console.log(JSON.stringify({ ok: true }));
  } catch {
    console.log(JSON.stringify({ ok: false, motivo: "falha" }));
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) principal();
