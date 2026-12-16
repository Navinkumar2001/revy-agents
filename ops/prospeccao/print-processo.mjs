#!/usr/bin/env node
// Filho do print: serve o molde em 127.0.0.1 e, num Chromium travado (sem JavaScript, rede só para o servidor local, fontes
// do Google, a foto do Maps e, só como imagem, as fotos do Unsplash em images.unsplash.com), renderiza o site no notebook (1440×900 @1,5) e no celular (390×844 @3) e compõe a vitrine
// 1080×1350 @1,5 com os dois renders servidos pelo mesmo servidor local. Fala por uma linha JSON no stdout; nunca imprime
// texto de lead.
import { createServer } from "node:http";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { lerMolde, montarHtmlSite } from "./print.mjs";
import { ALTURA, LARGURA, montarHtmlVitrine } from "./vitrine.mjs";

const TIPOS = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".avif": "image/avif", ".woff2": "font/woff2", ".woff": "font/woff",
};
const HOSTS_EXATOS = new Set(["fonts.googleapis.com", "fonts.gstatic.com"]);
const SUFIXOS = [".googleusercontent.com", ".ggpht.com"];

export function caminhoDoChromium(env = process.env) {
  return env.BRAIN_PRINT_CHROMIUM || chromium.executablePath();
}

const HOST_UNSPLASH = "images.unsplash.com";
const MAX_FOTO_REMOTA = 10 * 1024 * 1024;
const TIPOS_FOTO_REMOTA = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);

/** Foto do Unsplash (hotlink do molde): https em images.unsplash.com, sem porta nem usuário. Outro host: false. */
export function fotoRemotaPermitida(href) {
  let u;
  try { u = new URL(href); } catch { return false; }
  return u.protocol === "https:" && u.hostname === HOST_UNSPLASH && !u.port && !u.username && !u.password;
}

/**
 * Busca a foto do Unsplash para a página: só GET de imagem, sem seguir redirecionamento (3xx ou qualquer não-200 é recusado),
 * tipo de imagem conferido e até 10 MB. Devolve { status, contentType, body } para o fulfill, ou null (a rota aborta).
 */
export async function buscarFotoRemota(req, buscar) {
  if (req.method() !== "GET" || req.resourceType() !== "image" || !fotoRemotaPermitida(req.url())) return null;
  const r = await buscar({ timeout: 8000, maxRedirects: 0 });
  if (r.status() !== 200) return null;
  const cab = r.headers();
  const tipo = String(cab["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  if (!TIPOS_FOTO_REMOTA.has(tipo)) return null;
  const declarado = Number(cab["content-length"]);
  if (Number.isFinite(declarado) && declarado > MAX_FOTO_REMOTA) return null;
  const body = await r.body();
  if (body.length > MAX_FOTO_REMOTA) return null;
  return { status: 200, contentType: tipo, body };
}

/** Quem pode sair do navegador: o servidor local (mesma origem) e, em https, fontes e foto do Maps. */
export function urlPermitida(href, origemLocal) {
  let u;
  try { u = new URL(href); } catch { return false; }
  if (u.origin === origemLocal) return true;
  if (u.protocol !== "https:" || u.port) return false;
  return HOSTS_EXATOS.has(u.hostname) || SUFIXOS.some((s) => u.hostname.endsWith(s));
}

// Os caminhos da vitrine no servidor local: ficam fora da pasta do molde (só na memória do filho).
const VIRTUAIS = { vitrine: "/_vitrine/", pc: "/_vitrine/pc.png", cel: "/_vitrine/cel.png" };

/**
 * Serve `html` em / e os arquivos da pasta. Cada pedido: realpath dentro da pasta e igual ao caminho pedido (sem symlink).
 * `extras`: Map de caminho exato para { tipo, corpo } em memória (a vitrine e os renders), conferido antes da pasta.
 */
export function criarServidor(pasta, html, extras = new Map()) {
  const base = realpathSync(pasta);
  const srv = createServer((req, res) => {
    const negar = () => { res.writeHead(404); res.end(); };
    let url;
    try { url = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { return negar(); }
    if (url === "/" || url === "/index.html") {
      res.writeHead(200, { "content-type": TIPOS[".html"] });
      return res.end(html);
    }
    const extra = extras.get(url);
    if (extra) {
      res.writeHead(200, { "content-type": extra.tipo });
      return res.end(extra.corpo);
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

// Fecha a página: o que não é do servidor local vai pela regra de `urlPermitida`, sem seguir redirecionamento.
async function travar(page, local, aoFalharImagem) {
  await page.route("**/*", async (rota) => {
    const href = rota.request().url();
    if (fotoRemotaPermitida(href)) {
      try {
        const foto = await buscarFotoRemota(rota.request(), (o) => rota.fetch(o));
        if (foto) return await rota.fulfill(foto);
      } catch { /* cai no abort */ }
      if (rota.request().resourceType() === "image") aoFalharImagem();
      return rota.abort("blockedbyclient").catch(() => {});
    }
    if (!urlPermitida(href, local)) return rota.abort("blockedbyclient").catch(() => {});
    if (href.startsWith(local)) return rota.continue().catch(() => {});
    try {
      // sem seguir redirecionamento: o 3xx volta ao navegador e o destino passa pela mesma regra
      const r = await rota.fetch({ timeout: 8000, maxRedirects: 0 });
      await rota.fulfill({ response: r });
    } catch {
      if (rota.request().resourceType() === "image") aoFalharImagem();
      await rota.abort().catch(() => {});
    }
  });
}

const CONTEXTO = { javaScriptEnabled: false, serviceWorkers: "block", reducedMotion: "reduce" };

/** O render do site num tamanho. Devolve o PNG ou null quando a foto da hero não carregou. */
async function renderSite(navegador, local, viewport, deviceScaleFactor) {
  const ctx = await navegador.newContext({ ...CONTEXTO, viewport, deviceScaleFactor });
  try {
    const page = await ctx.newPage();
    let fotoFalhou = false;
    await travar(page, local, () => { fotoFalhou = true; });
    await page.goto(`${local}/`, { waitUntil: "load", timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready.then(() => true)).catch(() => {});
    await page.waitForTimeout(500);
    const hero = await page.evaluate(() => {
      const img = document.querySelector("[data-hero-media] img");
      return !img || (img.complete && img.naturalWidth > 0);
    }).catch(() => null);
    if (hero === false || fotoFalhou && hero !== true) return null;
    return await page.screenshot();
  } finally {
    await ctx.close().catch(() => {});
  }
}

async function tirar({ pasta, dados, saida, comFoto }) {
  const molde = lerMolde(pasta);
  const html = montarHtmlSite(readFileSync(join(pasta, "index.html"), "utf8"), { ...dados, foto: comFoto ? dados.foto : null }, molde);
  const extras = new Map();
  const srv = await criarServidor(pasta, html, extras);
  const local = `http://127.0.0.1:${srv.address().port}`;
  const navegador = await chromium.launch({
    executablePath: caminhoDoChromium(),
    args: ["--no-sandbox", "--disable-extensions", "--disable-background-networking"],
  });
  try {
    const pc = await renderSite(navegador, local, { width: 1440, height: 900 }, 1.5);
    if (!pc) return false;
    const cel = await renderSite(navegador, local, { width: 390, height: 844 }, 3);
    if (!cel) return false;
    extras.set(VIRTUAIS.pc, { tipo: "image/png", corpo: pc });
    extras.set(VIRTUAIS.cel, { tipo: "image/png", corpo: cel });
    extras.set(VIRTUAIS.vitrine, { tipo: "text/html; charset=utf-8", corpo: montarHtmlVitrine({ tokens: molde.vitrine, dados, pc: VIRTUAIS.pc, cel: VIRTUAIS.cel }) });

    const ctx = await navegador.newContext({ ...CONTEXTO, viewport: { width: LARGURA, height: ALTURA }, deviceScaleFactor: 1.5 });
    try {
      const page = await ctx.newPage();
      await travar(page, local, () => {});
      await page.goto(`${local}${VIRTUAIS.vitrine}`, { waitUntil: "load", timeout: 30_000 });
      await page.evaluate(() => document.fonts.ready.then(() => true)).catch(() => {});
      await page.waitForTimeout(300);
      const prontas = await page.evaluate(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0)).catch(() => false);
      if (!prontas) throw new Error("renders da vitrine não carregaram");
      mkdirSync(dirname(saida), { recursive: true });
      await page.screenshot({ path: saida });
    } finally {
      await ctx.close().catch(() => {});
    }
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
