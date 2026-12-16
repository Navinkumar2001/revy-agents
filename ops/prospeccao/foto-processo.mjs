#!/usr/bin/env node
// Filho da foto: decodifica uma imagem baixada (fotos.mjs) num Chromium travado (JavaScript desligado, rede só para o servidor
// local) e a regrava como JPEG de até 1920 px de largura. O que sai é o que o navegador desenhou, nunca os bytes que vieram de fora.
// Fala por uma linha JSON no stdout: { ok, largura, altura } ou { ok: false, motivo: "pequena" | "grande" | "falha" }.
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { caminhoDoChromium, criarServidor } from "./print-processo.mjs";

const MAX_LARGURA = 1920;
const MIN_LARGURA = 800;
const MAX_PIXELS = 50_000_000;

async function regravar(entrada, saida) {
  const ext = extname(entrada).toLowerCase();
  if (![".jpg", ".png", ".webp"].includes(ext)) return { ok: false, motivo: "falha" };
  const pasta = mkdtempSync(join(tmpdir(), "foto-serve-"));
  copyFileSync(entrada, join(pasta, `foto${ext}`));
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>*{margin:0}html,body{background:#fff;overflow:hidden}img{display:block;width:100vw;height:auto}</style></head><body><img src="/foto${ext}" alt=""></body></html>`;
  const srv = await criarServidor(pasta, html);
  const local = `http://127.0.0.1:${srv.address().port}`;
  const navegador = await chromium.launch({ executablePath: caminhoDoChromium(), args: ["--no-sandbox", "--disable-extensions", "--disable-background-networking"] });
  try {
    const ctx = await navegador.newContext({ javaScriptEnabled: false, serviceWorkers: "block", viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.route("**/*", (rota) => (rota.request().url().startsWith(`${local}/`) ? rota.continue() : rota.abort("blockedbyclient")).catch(() => {}));
    await page.goto(`${local}/`, { waitUntil: "load", timeout: 30_000 });
    const dim = await page.evaluate(() => { const i = document.images[0]; return i && i.complete ? [i.naturalWidth, i.naturalHeight] : [0, 0]; });
    const [w, h] = dim.map(Number);
    if (!w || !h) return { ok: false, motivo: "falha" };
    if (w * h > MAX_PIXELS) return { ok: false, motivo: "grande" };
    if (w < MIN_LARGURA) return { ok: false, motivo: "pequena" };
    const largura = Math.min(w, MAX_LARGURA), altura = Math.round((h * largura) / w);
    if (altura < 1 || altura > 4000) return { ok: false, motivo: "grande" };
    await page.setViewportSize({ width: largura, height: altura });
    await page.waitForTimeout(150);
    mkdirSync(dirname(saida), { recursive: true });
    await page.screenshot({ path: saida, type: "jpeg", quality: 84, clip: { x: 0, y: 0, width: largura, height: altura } });
    return { ok: true, largura, altura };
  } finally {
    await navegador.close().catch(() => {});
    srv.close();
    rmSync(pasta, { recursive: true, force: true });
  }
}

async function principal() {
  const a = process.argv.slice(2);
  const pega = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
  const entrada = pega("--entrada"), saida = pega("--saida");
  if (!entrada || !saida) { console.log(JSON.stringify({ ok: false, motivo: "uso" })); process.exit(2); }
  try {
    const r = await regravar(entrada, saida);
    console.log(JSON.stringify(r));
    if (!r.ok) process.exit(1);
  } catch {
    console.log(JSON.stringify({ ok: false, motivo: "falha" }));
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) principal();
