import test from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { arquivoDaFoto, baixarFoto, buscarFotos, buscarSeguro, fichaDaFoto, tipoPelosBytes, urlPermitida } from "./fotos.mjs";

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]);
const resp = (corpo, { status = 200, tipo = "application/json", cabecalhos = {} } = {}) => new Response(
  status >= 300 && status < 400 ? null : typeof corpo === "string" || Buffer.isBuffer(corpo) ? corpo : JSON.stringify(corpo),
  { status, headers: { "content-type": tipo, ...cabecalhos } });
function falso(rotas) {
  const chamadas = [];
  const f = async (url, opcoes) => {
    chamadas.push({ url, opcoes });
    assert.equal(opcoes.redirect, "manual", "o fetch nunca segue redirecionamento sozinho");
    const r = rotas(url, opcoes);
    if (!r) throw new Error(`rota inesperada: ${url}`);
    return r;
  };
  f.chamadas = chamadas;
  return f;
}
const pasta = (t) => { const p = mkdtempSync(join(tmpdir(), "fotos-")); t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); return p; };
const ENV = { UNSPLASH_ACCESS_KEY: "chave-u", PEXELS_API_KEY: "chave-p" };

test("a lista fixa: só https nos três hosts, sem porta nem usuário; a foto do Unsplash nunca é baixada", () => {
  for (const ok of ["https://api.unsplash.com/x", "https://api.pexels.com/v1/x", "https://images.pexels.com/a.jpg"]) assert.ok(urlPermitida(ok), ok);
  for (const ruim of ["https://images.unsplash.com/p?w=1", "http://images.pexels.com/x", "https://images.pexels.com:8443/x", "https://u:p@images.pexels.com/x", "https://evil.com/images.pexels.com",
    "https://images.pexels.com.evil.com/x", "https://127.0.0.1/x", "file:///etc/passwd", "nada"]) assert.ok(!urlPermitida(ruim), ruim);
});

test("redirecionamento para fora da lista é recusado; dentro dela, a chave não vai para outro host", async () => {
  const fora = falso((url) => (url.startsWith("https://images.pexels.com/") ? resp(null, { status: 302, cabecalhos: { location: "http://169.254.169.254/latest" } }) : null));
  await assert.rejects(buscarSeguro("https://images.pexels.com/a", { fetch: fora }), (e) => e.status === 400);
  assert.equal(fora.chamadas.length, 1);
  const dentro = falso((url, o) => {
    if (url === "https://api.pexels.com/a") return resp(null, { status: 301, cabecalhos: { location: "https://images.pexels.com/b" } });
    if (url === "https://images.pexels.com/b") { assert.equal(o.headers.Authorization, undefined); return resp("ok", { tipo: "text/plain" }); }
    return null;
  });
  assert.equal(await (await buscarSeguro("https://api.pexels.com/a", { fetch: dentro, cabecalhos: { Authorization: "chave" } })).text(), "ok");
  const laco = falso(() => resp(null, { status: 302, cabecalhos: { location: "https://images.pexels.com/x" } }));
  await assert.rejects(buscarSeguro("https://images.pexels.com/x", { fetch: laco }), (e) => e.status === 502);
});

test("sem chave nenhuma: erro claro com os nomes das variáveis, sem pedido de rede", async () => {
  const f = falso(() => null);
  await assert.rejects(buscarFotos({ termo: "estética facial", env: {}, fetch: f }), (e) => e.status === 400 && /UNSPLASH_ACCESS_KEY/.test(e.message) && /PEXELS_API_KEY/.test(e.message));
  await assert.rejects(baixarFoto({ foto: "pexels-123", pasta: "/nada", env: {}, fetch: f }), /PEXELS_API_KEY/);
  assert.equal(f.chamadas.length, 0);
});

test("buscarFotos junta as duas fontes com o id da API; texto de terceiro vai cortado e marcado como dado", async () => {
  const f = falso((url, o) => {
    if (url.startsWith("https://api.unsplash.com/search/photos?")) { assert.equal(o.headers.Authorization, "Client-ID chave-u"); return resp({ results: [{ id: "AbC_12-x", alt_description: "rosto ".repeat(80), user: { name: "Ana" }, width: 4000, height: 3000 }, { id: "../mau" }] }); }
    if (url.startsWith("https://api.pexels.com/v1/search?")) { assert.equal(o.headers.Authorization, "chave-p"); return resp({ photos: [{ id: 42, alt: "spa", photographer: "Leo", width: 3000, height: 2000 }] }); }
    return null;
  });
  const { fotos } = await buscarFotos({ termo: "facial spa", env: ENV, fetch: f });
  assert.deepEqual(fotos.map((x) => x.foto), ["unsplash-AbC_12-x", "pexels-42"]);
  assert.equal(fotos[0].descricao.dado.length, 160);
  assert.deepEqual(fotos[1].autor, { dado: "Leo" });
});

test("baixarFoto: a URL sai da API, o tipo e os bytes são conferidos, a foto é regravada e a ficha fica ao lado", async (t) => {
  const p = pasta(t);
  const f = falso((url) => {
    if (url === "https://api.pexels.com/v1/photos/42") return resp({ id: 42, photographer: "Leo", url: "https://www.pexels.com/photo/42/", src: { large2x: "https://images.pexels.com/photos/42/a.jpeg?w=1880" } });
    if (url.startsWith("https://images.pexels.com/photos/42/")) return resp(JPEG, { tipo: "image/jpeg" });
    return null;
  });
  const regravarFoto = async ({ entrada, saida }) => { assert.ok(entrada.endsWith(".jpg")); copyFileSync(entrada, saida); return { ok: true, largura: 1880, altura: 1253 }; };
  const r = await baixarFoto({ foto: "pexels-42", pasta: p, env: ENV, fetch: f, regravarFoto, agora: () => 0 });
  assert.deepEqual(r, { foto: "pexels-42", largura: 1880, altura: 1253, autor: "Leo", licenca: "Pexels License (https://www.pexels.com/license/)" });
  const ficha = fichaDaFoto(p, "pexels-42");
  assert.equal(ficha.pagina, "https://www.pexels.com/photo/42/");
  assert.ok(existsSync(join(p, "pexels-42.jpg")));
  // Já baixada: não vai à rede de novo.
  const n = f.chamadas.length;
  await baixarFoto({ foto: "pexels-42", pasta: p, env: ENV, fetch: f, regravarFoto });
  assert.equal(f.chamadas.length, n);
  assert.match(arquivoDaFoto("pexels-42"), /^foto-[0-9a-f]{12}\.jpg$/);
  assert.equal(fichaDaFoto(p, "../x"), null);
});

test("baixarFoto recusa id fora do formato, URL da API fora da lista, tipo errado, bytes que não são imagem e arquivo grande", async (t) => {
  const p = pasta(t);
  const regravarFoto = async () => assert.fail("não chega a regravar");
  for (const foto of ["unsplash-../../x", "flickr-1", "pexels-abc", "unsplash-a b"]) await assert.rejects(baixarFoto({ foto, pasta: p, env: ENV, fetch: falso(() => null), regravarFoto }), (e) => e.status === 400, foto);
  const api = (src) => (url) => (url === "https://api.pexels.com/v1/photos/1" ? resp({ src: { large2x: src } }) : null);
  await assert.rejects(baixarFoto({ foto: "pexels-1", pasta: p, env: ENV, fetch: falso(api("https://evil.com/a.jpg")), regravarFoto }), (e) => e.status === 502);
  const comCorpo = (corpo, tipo, cab = {}) => falso((url) => api("https://images.pexels.com/a.jpg")(url) ?? (url === "https://images.pexels.com/a.jpg" ? resp(corpo, { tipo, cabecalhos: cab }) : null));
  await assert.rejects(baixarFoto({ foto: "pexels-1", pasta: p, env: ENV, fetch: comCorpo(JPEG, "text/html"), regravarFoto }), /não é uma foto/);
  await assert.rejects(baixarFoto({ foto: "pexels-1", pasta: p, env: ENV, fetch: comCorpo(Buffer.from("<svg onload=x>"), "image/jpeg"), regravarFoto }), /não é uma foto/);
  await assert.rejects(baixarFoto({ foto: "pexels-1", pasta: p, env: ENV, fetch: comCorpo(JPEG, "image/jpeg", { "content-length": String(100 * 1024 * 1024) }), regravarFoto }), /grande demais/);
  assert.equal(existsSync(join(p, "pexels-1.jpg")), false);
});

const RAW = "https://images.unsplash.com/photo-1517841905240?ixid=M3wxfDB8MXxhbGx8&ixlib=rb-4.0.3";
const fotoUnsplash = (extra = {}) => ({ id: "AbC123", width: 4000, height: 3000, urls: { raw: RAW }, user: { name: "Ana <b>Souza</b>", username: "ana_s" },
  links: { html: "https://unsplash.com/photos/x-AbC123", download_location: "https://api.unsplash.com/photos/AbC123/download?ixid=M3wxfDB8MXxhbGx8" }, ...extra });

test("baixarFoto no Unsplash: nada é baixado; a ficha guarda o hotlink com o ixid e o crédito, e o aviso de download vai uma vez, com a chave", async (t) => {
  const p = pasta(t);
  const f = falso((url, o) => {
    if (url === "https://api.unsplash.com/photos/AbC123") return resp(fotoUnsplash());
    if (url.startsWith("https://api.unsplash.com/photos/AbC123/download")) { assert.equal(o.headers.Authorization, "Client-ID chave-u"); return resp({ url: "x" }); }
    return null;
  });
  const regravarFoto = async () => assert.fail("a foto do Unsplash não é regravada");
  const r = await baixarFoto({ foto: "unsplash-AbC123", pasta: p, env: ENV, fetch: f, regravarFoto, agora: () => 0 });
  const url = `${RAW}&w=1920&q=80&fm=jpg&fit=max`;
  assert.deepEqual(r, { foto: "unsplash-AbC123", url, largura: 1920, altura: 1440, autor: "Ana b Souza /b", licenca: "Unsplash License (https://unsplash.com/license)" });
  assert.equal(f.chamadas.filter((c) => c.url.includes("/download")).length, 1);
  assert.ok(f.chamadas.every((c) => !c.url.startsWith("https://images.unsplash.com/")), "nenhum pedido à imagem");
  assert.equal(existsSync(join(p, "unsplash-AbC123.jpg")), false);
  const ficha = fichaDaFoto(p, "unsplash-AbC123");
  assert.deepEqual({ url: ficha.url, perfil: ficha.perfil, pagina: ficha.pagina, fonte: ficha.fonte }, { url, perfil: "https://unsplash.com/@ana_s", pagina: "https://unsplash.com/photos/AbC123", fonte: "unsplash" });
  // Já escolhida: não vai à rede de novo (o aviso de download não repete).
  const n = f.chamadas.length;
  assert.equal((await baixarFoto({ foto: "unsplash-AbC123", pasta: p, env: ENV, fetch: f })).url, url);
  assert.equal(f.chamadas.length, n);
});

test("baixarFoto no Unsplash recusa endereço fora de images.unsplash.com, aviso de download fora da API e aviso que falhou, sem gravar ficha", async (t) => {
  const p = pasta(t);
  const com = (foto, ping = () => resp({})) => falso((url) => (url === "https://api.unsplash.com/photos/AbC123" ? resp(foto) : url.includes("/download") ? ping() : null));
  for (const raw of ["https://evil.com/photo-1?ixid=a", "http://images.unsplash.com/photo-1?ixid=a", "https://images.unsplash.com.evil.com/p?ixid=a", "https://images.unsplash.com:444/p?ixid=a"]) {
    await assert.rejects(baixarFoto({ foto: "unsplash-AbC123", pasta: p, env: ENV, fetch: com(fotoUnsplash({ urls: { raw } })) }), (e) => e.status === 502, raw);
  }
  await assert.rejects(baixarFoto({ foto: "unsplash-AbC123", pasta: p, env: ENV, fetch: com(fotoUnsplash({ links: { download_location: "https://images.pexels.com/photos/AbC123/download" } })) }), /aviso de download/);
  await assert.rejects(baixarFoto({ foto: "unsplash-AbC123", pasta: p, env: ENV, fetch: com(fotoUnsplash({ links: { download_location: "https://api.unsplash.com/photos/Outra/download" } })) }), /aviso de download/);
  await assert.rejects(baixarFoto({ foto: "unsplash-AbC123", pasta: p, env: ENV, fetch: com(fotoUnsplash({ user: { name: "Ana", username: "../x" } })) }), /fotógrafo/);
  await assert.rejects(baixarFoto({ foto: "unsplash-AbC123", pasta: p, env: ENV, fetch: com(fotoUnsplash(), () => resp({}, { status: 500 })) }), /tente de novo/);
  assert.equal(existsSync(join(p, "unsplash-AbC123.json")), false);
  assert.equal(fichaDaFoto(p, "unsplash-AbC123"), null);
});

test("tipoPelosBytes reconhece JPEG, PNG e WebP e nada mais", () => {
  assert.equal(tipoPelosBytes(JPEG), "jpg");
  assert.equal(tipoPelosBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), "png");
  assert.equal(tipoPelosBytes(Buffer.from("RIFF0000WEBPVP8 ", "latin1")), "webp");
  assert.equal(tipoPelosBytes(Buffer.from("GIF89a.........")), null);
});
