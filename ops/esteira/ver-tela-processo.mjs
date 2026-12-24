#!/usr/bin/env node
// Filho do ver-tela: abre o design.html num Chromium sem rede e grava uma foto por tela. O JavaScript da página é do modelo: roda
// ligado, numa origem opaca (a CSP do painel), e só o próprio documento e data:/blob: carregam. Fala por uma linha JSON no stdout.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { encontrarChrome } from "../arquivos/arquivos.mjs";
import { CSP_DA_TELA, comFontes, telasDoHtml } from "./ver-tela.mjs";

const [arquivo, saida, prazo] = process.argv.slice(2);
const DOCUMENTO = "https://tela.invalid/design.html";
const TAMANHOS = [
  { nome: "desktop", viewport: { width: 1280, height: 800 }, max: 6 },
  { nome: "celular", viewport: { width: 390, height: 844 }, max: 3 },
];
const feitas = [];
let avisou = false;
function responder(motivo) {
  if (avisou) return;
  avisou = true;
  process.stdout.write(`${JSON.stringify(feitas.length ? { ok: true, arquivos: feitas } : { ok: false, motivo })}\n`, () => process.exit(0));
}

async function abrirNavegador() {
  const executavel = [process.env.BRAIN_PRINT_CHROMIUM, chromium.executablePath(), encontrarChrome()].find((p) => p && existsSync(p));
  return chromium.launch({
    ...(executavel && { executablePath: executavel }),
    chromiumSandbox: process.platform !== "linux",
    // Cinto e suspensório: o que escapar da rota (WebSocket, WebRTC) bate num proxy morto.
    proxy: { server: "http://127.0.0.1:9" },
    args: ["--disable-extensions", "--disable-background-networking", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
  });
}

async function fotografar(navegador, html, viewport, tela, destino) {
  const contexto = await navegador.newContext({ viewport, serviceWorkers: "block", reducedMotion: "reduce", acceptDownloads: false });
  try {
    await contexto.route("**/*", (rota) => {
      const url = rota.request().url();
      if (url.split("#")[0] === DOCUMENTO) return rota.fulfill({ status: 200, contentType: "text/html; charset=utf-8", headers: { "content-security-policy": CSP_DA_TELA }, body: html });
      if (/^(?:data|blob):/i.test(url)) return rota.continue();
      return rota.abort("blockedbyclient");
    });
    const pagina = await contexto.newPage();
    await pagina.goto(tela ? `${DOCUMENTO}#${tela}` : DOCUMENTO, { waitUntil: "load", timeout: 8000 });
    await Promise.race([pagina.evaluate(() => document.fonts.ready.then(() => true)), new Promise((ok) => setTimeout(ok, 3000))]).catch(() => {});
    await pagina.waitForTimeout(300);
    await pagina.screenshot({ path: destino, timeout: 8000 });
  } finally {
    await contexto.close().catch(() => {});
  }
}

async function principal() {
  setTimeout(() => responder("tempo"), Number(prazo) || 35_000);
  const html = comFontes(readFileSync(arquivo, "utf8"));
  const nomes = telasDoHtml(html);
  const navegador = await abrirNavegador();
  let ultimo = "nenhuma tela abriu";
  try {
    for (const { nome, viewport, max } of TAMANHOS) {
      for (const tela of (nomes.length ? nomes : [""]).slice(0, max)) {
        const foto = `${tela || "inicio"}-${nome}.png`;
        try { await fotografar(navegador, html, viewport, tela, join(saida, foto)); feitas.push(foto); }
        catch (e) { ultimo = String(e?.message ?? e).split("\n")[0]; }
      }
    }
  } finally {
    await navegador.close().catch(() => {});
  }
  responder(ultimo);
}

principal().catch((e) => responder(String(e?.message ?? e).split("\n")[0]));
