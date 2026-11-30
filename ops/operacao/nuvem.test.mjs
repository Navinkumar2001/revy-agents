import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apagarObjeto, assinar, configDaNuvem, enviarArquivo, listarObjetos, podarNuvem } from "./nuvem.mjs";

const VAZIO = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const CHAVES = { chave: "AKIAIOSFODNN7EXAMPLE", segredo: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", regiao: "us-east-1" };
const QUANDO = Date.parse("2013-05-24T00:00:00Z");

// Exemplos da documentação da AWS ("Signature Calculations for the Authorization Header", S3).
test("assina como os exemplos da AWS: GET com Range e listagem com query", () => {
  const get = assinar({ ...CHAVES, metodo: "GET", url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"), cabecalhos: { range: "bytes=0-9" }, hashCorpo: VAZIO, agora: QUANDO });
  assert.match(get.authorization, /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
  const lista = assinar({ ...CHAVES, metodo: "GET", url: new URL("https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J"), hashCorpo: VAZIO, agora: QUANDO });
  assert.match(lista.authorization, /Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7$/);
  assert.equal(get["x-amz-date"], "20130524T000000Z");
});

test("config vem do ambiente: sem as quatro variáveis é null, região padrão auto, endpoint sem barra no fim", () => {
  assert.equal(configDaNuvem({}), null);
  assert.equal(configDaNuvem({ BACKUP_S3_ENDPOINT: "https://x", BACKUP_S3_BUCKET: "b", BACKUP_S3_CHAVE: "k" }), null);
  assert.deepEqual(configDaNuvem({ BACKUP_S3_ENDPOINT: " https://fly.storage.tigris.dev/ ", BACKUP_S3_BUCKET: "brain-backup", BACKUP_S3_CHAVE: "k", BACKUP_S3_SEGREDO: "s" }), {
    endpoint: "https://fly.storage.tigris.dev", bucket: "brain-backup", chave: "k", segredo: "s", regiao: "auto",
  });
  assert.equal(configDaNuvem({ BACKUP_S3_ENDPOINT: "http://x", BACKUP_S3_BUCKET: "b", BACKUP_S3_CHAVE: "k", BACKUP_S3_SEGREDO: "s" }), null, "só https");
});

const CFG = { endpoint: "https://s3.exemplo", bucket: "brain-backup", chave: "k", segredo: "s", regiao: "auto" };

// Um S3 de mentira em memória: PUT guarda, HEAD diz o tamanho, GET lista, DELETE apaga.
function s3Falso({ falharPut = false, tamanhoErrado = false } = {}) {
  const objetos = new Map();
  const pedidos = [];
  const buscar = async (url, op) => {
    const u = new URL(url);
    pedidos.push({ metodo: op.method, caminho: u.pathname, query: u.search, auth: op.headers.authorization });
    const chave = decodeURIComponent(u.pathname.split("/").slice(2).join("/"));
    if (op.method === "PUT") {
      if (falharPut) return new Response("<Error/>", { status: 403 });
      objetos.set(chave, Buffer.from(op.body));
      return new Response("", { status: 200 });
    }
    if (op.method === "HEAD") return objetos.has(chave) ? new Response(null, { status: 200, headers: { "content-length": String(objetos.get(chave).length + (tamanhoErrado ? 1 : 0)) } }) : new Response(null, { status: 404 });
    if (op.method === "DELETE") { objetos.delete(chave); return new Response(null, { status: 204 }); }
    const prefixo = u.searchParams.get("prefix") ?? "";
    const chaves = [...objetos.keys()].filter((k) => k.startsWith(prefixo)).map((k) => `<Contents><Key>${k}</Key></Contents>`).join("");
    return new Response(`<ListBucketResult>${chaves}</ListBucketResult>`, { status: 200 });
  };
  return { objetos, pedidos, buscar };
}

test("envia o arquivo com o nome dele, assinado, e confere o tamanho que ficou lá", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "nuvem-"));
  const arquivo = join(pasta, "openclaw-vanusa-2026-10-26.tgz");
  writeFileSync(arquivo, "conteudo-do-backup");
  const s3 = s3Falso();
  const r = await enviarArquivo(CFG, arquivo, { buscar: s3.buscar });
  assert.deepEqual(r, { chave: "openclaw-vanusa-2026-10-26.tgz", bytes: 18 });
  assert.equal(s3.objetos.get("openclaw-vanusa-2026-10-26.tgz").toString(), "conteudo-do-backup");
  assert.deepEqual(s3.pedidos.map((p) => [p.metodo, p.caminho]), [["PUT", "/brain-backup/openclaw-vanusa-2026-10-26.tgz"], ["HEAD", "/brain-backup/openclaw-vanusa-2026-10-26.tgz"]]);
  assert.ok(s3.pedidos.every((p) => p.auth.startsWith("AWS4-HMAC-SHA256 Credential=k/")));
});

test("envio recusado ou com tamanho diferente vira falha com causa fixa, sem segredo na mensagem", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "nuvem-"));
  const arquivo = join(pasta, "openclaw-vanusa-2026-10-26.tgz");
  writeFileSync(arquivo, "x");
  await assert.rejects(enviarArquivo({ ...CFG, segredo: "SEGREDO" }, arquivo, { buscar: s3Falso({ falharPut: true }).buscar }), (e) => e.causaFixa && e.message === "envio para a nuvem recusado (HTTP 403)" && !/SEGREDO/.test(e.message));
  await assert.rejects(enviarArquivo(CFG, arquivo, { buscar: s3Falso({ tamanhoErrado: true }).buscar }), { message: "o arquivo na nuvem não tem o tamanho do local" });
  await assert.rejects(enviarArquivo(CFG, arquivo, { buscar: async () => { throw new Error("ENOTFOUND s3.exemplo"); } }), { message: "nuvem fora do alcance" });
});

test("listar devolve as chaves do prefixo; podar apaga só as mais velhas além das que ficam", async () => {
  const s3 = s3Falso();
  for (const d of ["2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23"]) s3.objetos.set(`openclaw-vanusa-${d}.tgz`, Buffer.from("x"));
  s3.objetos.set("openclaw-outro-2026-10-01.tgz", Buffer.from("x"));
  s3.objetos.set("openclaw-vanusa-nota.txt", Buffer.from("x"));
  assert.equal((await listarObjetos(CFG, "openclaw-vanusa-", { buscar: s3.buscar })).length, 5);
  const removidos = await podarNuvem(CFG, "vanusa", 2, { buscar: s3.buscar });
  assert.equal(removidos, 2);
  assert.deepEqual([...s3.objetos.keys()].sort(), ["openclaw-outro-2026-10-01.tgz", "openclaw-vanusa-2026-10-22.tgz", "openclaw-vanusa-2026-10-23.tgz", "openclaw-vanusa-nota.txt"]);
  await apagarObjeto(CFG, "nao-existe.tgz", { buscar: s3.buscar });
});

test("podar reconhece o backup cifrado (.tgz.gbb) junto do .tgz antigo", async () => {
  const s3 = s3Falso();
  for (const n of ["2026-10-20.tgz", "2026-10-21.tgz.gbb", "2026-10-22.tgz.gbb", "2026-10-23.tgz.gbb"]) s3.objetos.set(`openclaw-vanusa-${n}`, Buffer.from("x"));
  assert.equal(await podarNuvem(CFG, "vanusa", 2, { buscar: s3.buscar }), 2);
  assert.deepEqual([...s3.objetos.keys()].sort(), ["openclaw-vanusa-2026-10-22.tgz.gbb", "openclaw-vanusa-2026-10-23.tgz.gbb"]);
});

test("podar com o perfil padrão (vazio) acha openclaw-AAAA-MM-DD, sem o traço duplo", async () => {
  const s3 = s3Falso();
  for (const n of ["2026-10-20.tgz", "2026-10-21.tgz.gbb", "2026-10-22.tgz.gbb", "2026-10-23.tgz.gbb"]) s3.objetos.set(`openclaw-${n}`, Buffer.from("x"));
  s3.objetos.set("openclaw-vanusa-2026-10-01.tgz.gbb", Buffer.from("x"));
  assert.equal(await podarNuvem(CFG, "", 2, { buscar: s3.buscar }), 2);
  assert.deepEqual([...s3.objetos.keys()].sort(), ["openclaw-2026-10-22.tgz.gbb", "openclaw-2026-10-23.tgz.gbb", "openclaw-vanusa-2026-10-01.tgz.gbb"]);
});
