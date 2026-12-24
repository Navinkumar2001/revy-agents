import test from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gerarPrint, moldeDe } from "./print.mjs";
import { buscarFotoRemota, criarServidor, caminhoDoChromium, fotoRemotaPermitida, urlPermitida } from "./print-processo.mjs";

const semChromium = !existsSync(caminhoDoChromium()) && "sem Chromium";
const MOLDE = { nomes: ["Frontão"], cidadeMolde: "Porto Alegre" };
const DADOS = { nome: "Loja Teste", nota: 4.8, avaliacoes: 30, cidade: "Canoas", foto: null };

function temporario(t) {
  const d = mkdtempSync(join(tmpdir(), "printp-"));
  t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  return d;
}
function moldeCom(dir, html) {
  const pasta = join(dir, "config", "prospeccao", "moldes", "teste");
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, "index.html"), html);
  writeFileSync(join(pasta, "molde.json"), JSON.stringify(MOLDE));
  return pasta;
}
function pedir(porta, caminho) {
  return new Promise((ok, falha) => {
    const r = request({ host: "127.0.0.1", port: porta, path: caminho, method: "GET" }, (res) => { res.resume(); res.on("end", () => ok(res.statusCode)); });
    r.on("error", falha);
    r.end();
  });
}
function largura(png) { return [png.readUInt32BE(16), png.readUInt32BE(20)]; }

test("o servidor serve os extras da memória pelo caminho exato", async (t) => {
  const dir = temporario(t);
  const pasta = moldeCom(dir, "<html></html>");
  const srv = await criarServidor(pasta, "<html>montado</html>", new Map([["/_vitrine/pc.png", { tipo: "image/png", corpo: Buffer.from("x") }]]));
  t.after(() => srv.close());
  const p = srv.address().port;
  assert.equal(await pedir(p, "/_vitrine/pc.png"), 200);
  assert.equal(await pedir(p, "/_vitrine/cel.png"), 404);
  assert.equal(await pedir(p, "/_vitrine/pc.png/.."), 404);
});

test("o servidor do molde recusa .. e symlink e serve o que está dentro", async (t) => {
  const dir = temporario(t);
  const pasta = moldeCom(dir, "<html><body>oi</body></html>");
  writeFileSync(join(dir, "segredo.txt"), "s");
  writeFileSync(join(pasta, "ok.txt"), "ok");
  try { symlinkSync(join(dir, "segredo.txt"), join(pasta, "ligado.txt")); } catch { /* sem permissão de symlink */ }
  const srv = await criarServidor(pasta, "<html>montado</html>");
  t.after(() => srv.close());
  const p = srv.address().port;
  assert.equal(await pedir(p, "/"), 200);
  assert.equal(await pedir(p, "/ok.txt"), 200);
  assert.equal(await pedir(p, "/%2e%2e/segredo.txt"), 404);
  assert.equal(await pedir(p, "/..%2fsegredo.txt"), 404);
  assert.equal(await pedir(p, "/%2e%2e%5csegredo.txt"), 404);
  assert.equal(await pedir(p, "/ligado.txt"), 404);
  assert.equal(await pedir(p, "/index.html%00"), 404);
});

test("moldeDe recusa symlink e ../ (junção no Windows)", (t) => {
  const dir = temporario(t);
  moldeCom(dir, "<html></html>");
  assert.throws(() => moldeDe(dir, "../teste"), /molde/i);
  assert.equal(moldeDe(dir, "teste"), realpathSync(join(dir, "config", "prospeccao", "moldes", "teste")));
});

test("JavaScript desligado e rede fechada: o servidor de teste não recebe nenhum acesso", { skip: semChromium, timeout: 90_000 }, async (t) => {
  const dir = temporario(t);
  const acessos = [];
  const espiao = createServer((req, res) => { acessos.push(req.url); res.writeHead(200, { "content-type": "image/png" }); res.end(); });
  await new Promise((ok) => espiao.listen(0, "127.0.0.1", ok));
  t.after(() => espiao.close());
  const porta = espiao.address().port;
  const html = `<html><head><link rel="stylesheet" href="http://127.0.0.1:${porta}/css"><script>fetch("http://127.0.0.1:${porta}/x")</script></head><body>` +
    `<img src="http://127.0.0.1:${porta}/y"><span class="brand__name">Frontão</span><p class="hero__lead">Pedra em Porto Alegre.</p>` +
    `<div data-hero-media><img src="http://127.0.0.1:${porta}/z"></div><div class="hero__actions"></div></body></html>`;
  const pasta = moldeCom(dir, html);
  const saida = join(dir, "p.png");
  const r = await gerarPrint({ pastaMolde: pasta, dados: DADOS, saida });
  // a imagem da hero é externa e bloqueada: sem foto carregada o filho avisa "foto"
  assert.deepEqual(r, { ok: false, motivo: "foto" });
  assert.deepEqual(acessos, []);
});

test("a vitrine sai com 1620x2025 (1080x1350 a 1,5)", { skip: semChromium, timeout: 90_000 }, async (t) => {
  const dir = temporario(t);
  const pasta = moldeCom(dir, `<html><head></head><body><span class="brand__name">Frontão</span><p class="hero__lead">Pedra em Porto Alegre.</p><div data-hero-media><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></div><div class="hero__actions"></div></body></html>`);
  const saida = join(dir, "p.png");
  const r = await gerarPrint({ pastaMolde: pasta, dados: DADOS, saida });
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(largura(readFileSync(saida)), [1620, 2025]);
});

test("os três moldes copiados mostram a hero sem JavaScript", { skip: semChromium || !existsSync(join(process.env.BRAIN_RAIZ_MOLDES ?? "C:/Users/dono/Documents/codigo/gustavo-brain", "config/prospeccao/moldes/moveis")) && "sem os moldes no workspace", timeout: 180_000 }, async (t) => {
  const raiz = process.env.BRAIN_RAIZ_MOLDES ?? "C:/Users/dono/Documents/codigo/gustavo-brain";
  const saidas = process.env.BRAIN_SAIDA_PRINTS || temporario(t);
  for (const nome of ["moveis", "marmoraria", "vidracaria"]) {
    const saida = join(saidas, `${nome}.png`);
    const r = await gerarPrint({ pastaMolde: moldeDe(raiz, nome), dados: { ...DADOS, nome: "Pedra Nobre", cidade: "Canoas" }, saida });
    assert.deepEqual(r, { ok: true }, nome);
    assert.deepEqual(largura(readFileSync(saida)), [1620, 2025], nome);
  }
});

const FOTO_U = "https://images.unsplash.com/photo-1517841905240?ixid=M3w&w=1920&q=80&fm=jpg&fit=max";
const pedidoFalso = ({ url = FOTO_U, metodo = "GET", tipo = "image" } = {}) => ({ url: () => url, method: () => metodo, resourceType: () => tipo });
const respostaFalsa = ({ status = 200, cab = { "content-type": "image/jpeg" }, corpo = Buffer.from([0xff, 0xd8, 0xff]) } = {}) => ({ status: () => status, headers: () => cab, body: async () => corpo });

test("a exceção do Unsplash no navegador travado: só https://images.unsplash.com, e urlPermitida continua sem ele", () => {
  assert.ok(fotoRemotaPermitida(FOTO_U));
  for (const ruim of ["http://images.unsplash.com/p", "https://images.unsplash.com:444/p", "https://u:p@images.unsplash.com/p", "https://images.unsplash.com.evil.com/p",
    "https://plus.unsplash.com/p", "https://unsplash.com/p", "https://api.unsplash.com/photos", "nada"]) assert.equal(fotoRemotaPermitida(ruim), false, ruim);
  assert.equal(urlPermitida(FOTO_U, "http://127.0.0.1:1"), false, "fora do caminho da foto, o host segue fechado");
});

test("buscarFotoRemota: só GET de imagem, sem redirecionamento, tipo de imagem e até 10 MB", async () => {
  const opcoes = [];
  const busca = (r) => async (o) => { opcoes.push(o); return respostaFalsa(r); };
  const ok = await buscarFotoRemota(pedidoFalso(), busca());
  assert.deepEqual({ ...ok, body: ok.body.length }, { status: 200, contentType: "image/jpeg", body: 3 });
  assert.deepEqual(opcoes[0], { timeout: 8000, maxRedirects: 0 });
  const nunca = async () => assert.fail("não busca");
  assert.equal(await buscarFotoRemota(pedidoFalso({ tipo: "stylesheet" }), nunca), null);
  assert.equal(await buscarFotoRemota(pedidoFalso({ tipo: "document" }), nunca), null);
  assert.equal(await buscarFotoRemota(pedidoFalso({ metodo: "POST" }), nunca), null);
  assert.equal(await buscarFotoRemota(pedidoFalso({ url: "https://evil.com/x.jpg" }), nunca), null);
  for (const status of [301, 302, 307, 404, 500]) assert.equal(await buscarFotoRemota(pedidoFalso(), busca({ status, cab: { location: "https://evil.com/x" } })), null, String(status));
  assert.equal(await buscarFotoRemota(pedidoFalso(), busca({ cab: { "content-type": "text/html" } })), null);
  assert.equal(await buscarFotoRemota(pedidoFalso(), busca({ cab: { "content-type": "image/svg+xml" } })), null);
  assert.equal(await buscarFotoRemota(pedidoFalso(), busca({ cab: { "content-type": "image/jpeg", "content-length": String(11 * 1024 * 1024) } })), null);
  assert.equal(await buscarFotoRemota(pedidoFalso(), busca({ corpo: Buffer.alloc(10 * 1024 * 1024 + 1) })), null);
});
