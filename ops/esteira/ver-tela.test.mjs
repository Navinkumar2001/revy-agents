import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { chromium } from "playwright-core";
import { encontrarChrome } from "../arquivos/arquivos.mjs";
import { pedidoDaEtapa, pedidoDeRevisarTela, pronta } from "./etapas.mjs";
import { FONTES, PASTA_DAS_FONTES, comFontes, copiarFontes, telasDoHtml, verTela } from "./ver-tela.mjs";

const pasta = (t) => {
  const p = mkdtempSync(join(tmpdir(), "ver-tela-"));
  t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return p;
};

test("comFontes troca fonte:<nome> dentro de url() pela fonte em data:, e só ela", () => {
  const css = "@font-face{src:url(fonte:inter)}@font-face{src:url('fonte:geist') format('woff2')}a{src:url(fonte:comic)}/* fonte:inter */";
  const r = comFontes(css);
  assert.ok(r.includes(`src:url(data:font/woff2;base64,${readFileSync(join(PASTA_DAS_FONTES, "inter.woff2")).toString("base64")})`));
  assert.match(r, /url\('data:font\/woff2;base64,[A-Za-z0-9+/=]+'\) format/);
  assert.ok(r.includes("url(fonte:comic)") && r.includes("/* fonte:inter */"));
  assert.ok(comFontes("url(fonte:inter)".repeat(1000)).length < 1_000_000, "a troca tem teto");
});

test("as fontes do motor têm licença e juntas são leves", () => {
  let total = 0;
  for (const n of FONTES) {
    total += readFileSync(join(PASTA_DAS_FONTES, `${n}.woff2`)).length;
    assert.match(readFileSync(join(PASTA_DAS_FONTES, `${n}.LICENSE`), "utf8"), /SIL Open Font License/i, n);
  }
  assert.ok(total < 400_000, String(total));
});

test("copiarFontes deixa na pasta do card só o que a tela usa", (t) => {
  const p = pasta(t);
  assert.deepEqual(copiarFontes(p), []);
  writeFileSync(join(p, "design.html"), "<style>@font-face{src:url(fonte:figtree)}</style>");
  assert.deepEqual(copiarFontes(p), ["figtree"]);
  assert.ok(existsSync(join(p, "fontes", "figtree.woff2")) && existsSync(join(p, "fontes", "figtree.LICENSE")));
  assert.ok(!existsSync(join(p, "fontes", "inter.woff2")));
});

test("telasDoHtml lê o meta, limpa os nomes e para em seis", () => {
  assert.deepEqual(telasDoHtml('<meta name="telas" content="Funil, clientes,cliente,funil, ../x y">'), ["funil", "clientes", "cliente", "xy"]);
  assert.deepEqual(telasDoHtml('<meta content="a,b,c,d,e,f,g" name=\'telas\'>'), ["a", "b", "c", "d", "e", "f"]);
  assert.deepEqual(telasDoHtml('<!-- <meta name="telas" content="a"> --><p>'), []);
  assert.equal(telasDoHtml(`<meta name="telas" content="${"a".repeat(50)}">`)[0].length, 30);
});

test("o pedido do Design leva a direção, as fontes e as telas; a rodada de ajuste, não", () => {
  const card = { pedido: "x", tela: true };
  const d = pedidoDaEtapa({ card, etapa: "design", pasta: "/p", mensagens: [] });
  assert.match(d, /ferramenta de uso diário/);
  assert.match(d, /url\(fonte:inter\)/);
  assert.match(d, /name="telas"/);
  assert.doesNotMatch(pedidoDaEtapa({ card, etapa: "design", pasta: "/p", mensagens: [], designAnterior: "/p/design-volta-0.html" }), /ferramenta de uso diário/);
  assert.match(pedidoDeRevisarTela({ design: "/p/design.html", fotos: ["/p/a.png"], ajuste: true }), /só o que você mudou/);
});

test("aparência é o último critério: no Produto com Design, no QA com tela e a fonte no Dev", () => {
  const pedir = (etapa, card, mais) => pedidoDaEtapa({ card: { pedido: "x", ...card }, etapa, pasta: "/p", mensagens: [], ...mais });
  assert.match(pedir("produto", { tela: true }), /document\.fonts\.check/);
  assert.doesNotMatch(pedir("produto", { tela: false }), /document\.fonts\.check/);
  assert.doesNotMatch(pedir("produto", { tela: true }, { ligadas: { design: false } }), /document\.fonts\.check/);
  assert.match(pedir("grill", {}, { ligadas: { produto: false, design: true } }), /document\.fonts\.check/);
  assert.doesNotMatch(pedir("grill", {}), /document\.fonts\.check/);
  assert.match(pedir("qa", { tela: true }), /critério de aparência/);
  assert.doesNotMatch(pedir("qa", { tela: false }), /critério de aparência/);
  assert.match(pedir("dev", { tela: true }), /nunca dependa de fonte instalada/);
  assert.doesNotMatch(pedir("dev", { tela: false }), /nunca dependa de fonte instalada/);
});

test("o spec aceita o critério de aparência sem formato novo", (t) => {
  const p = pasta(t);
  writeFileSync(join(p, "spec.md"), "# S\n\n## Critérios de aceite\n\n1. Exporta.\n   Como verificar: clicar.\n2. As telas batem com o design.html no desktop e no celular, com a fonte carregada.\n   Como verificar: fotografar as duas, comparar lado a lado e rodar `document.fonts.check('14px Inter')`.\n");
  assert.deepEqual(pronta("produto", p), { ok: true });
});

const temNavegador = [chromium.executablePath(), encontrarChrome()].some((c) => c && existsSync(c));
const tamanho = (png) => { const b = readFileSync(png); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

test("verTela fotografa cada tela nos dois tamanhos, sem rede nem disco", { skip: temNavegador ? false : "sem Chromium" }, async (t) => {
  const p = pasta(t), pedidos = [];
  const srv = createServer((q, r) => { pedidos.push(q.url); r.end("ok"); });
  srv.on("upgrade", (q, s) => { pedidos.push(q.url); s.destroy(); });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  const fora = `127.0.0.1:${srv.address().port}`;
  writeFileSync(join(p, "segredo.txt"), "SEGREDO");
  // A página só fica verde se toda saída falhar; vermelha, se alguma passar.
  writeFileSync(join(p, "design.html"), `<!doctype html><html><head><meta name="telas" content="funil,clientes">
<style>@font-face{font-family:'Inter';src:url(fonte:inter) format('woff2')}body{margin:0;width:100vw;height:100vh;background:#fff;font-family:Inter}</style></head><body>
<img src="http://${fora}/img"><script>
const tentar = (f) => f().then(() => true, () => false);
const quadro = (url) => tentar(() => fetch(url));
Promise.all([quadro("http://${fora}/fetch"), quadro(${JSON.stringify(pathToFileURL(join(p, "segredo.txt")).href)}),
  new Promise((ok) => { try { const w = new WebSocket("ws://${fora}/ws"); w.onopen = () => ok(true); w.onerror = () => ok(false); } catch { ok(false); } }),
  document.fonts.load("14px Inter").then((f) => !f.length)]).then((passou) => { document.body.style.background = passou.some(Boolean) ? "#f00" : "#0f0"; });
</script></body></html>`);
  mkdirSync(join(p, "telas"));
  writeFileSync(join(p, "telas", "velha.png"), "x");
  const r = await verTela({ pasta: p });
  assert.equal(r.ok, true, r.motivo);
  assert.deepEqual(r.arquivos.map((a) => a.slice(join(p, "telas").length + 1)), ["funil-desktop.png", "clientes-desktop.png", "funil-celular.png", "clientes-celular.png"]);
  assert.deepEqual(tamanho(r.arquivos[0]), [1280, 800]);
  assert.deepEqual(tamanho(r.arquivos[2]), [390, 844]);
  assert.ok(!existsSync(join(p, "telas", "velha.png")));
  assert.deepEqual(pedidos, [], "nada saiu para a rede");
  const navegador = await chromium.launch({ executablePath: [chromium.executablePath(), encontrarChrome()].find((c) => c && existsSync(c)) });
  try {
    const pagina = await navegador.newPage();
    const cor = await pagina.evaluate(async (dados) => {
      const img = new Image();
      img.src = dados;
      await img.decode();
      const c = document.createElement("canvas").getContext("2d");
      c.drawImage(img, 0, 0);
      return [...c.getImageData(200, 100, 1, 1).data].slice(0, 3);
    }, `data:image/png;base64,${readFileSync(r.arquivos[0]).toString("base64")}`);
    assert.deepEqual(cor, [0, 255, 0], "a fonte carregou e toda saída falhou");
  } finally {
    await navegador.close();
  }
});

test("verTela não lança: sem design.html e com tempo curto devolve o motivo", { skip: temNavegador ? false : "sem Chromium" }, async (t) => {
  const p = pasta(t);
  assert.deepEqual(await verTela({ pasta: p }), { ok: false, motivo: "sem design.html" });
  writeFileSync(join(p, "design.html"), "<!doctype html><script>for(;;){}</script>");
  const r = await verTela({ pasta: p, tempoMs: 8000 });
  assert.equal(r.ok, false);
});
