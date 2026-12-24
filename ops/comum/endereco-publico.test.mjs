import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { buscaPublica, ehEnderecoPublico, lookupPublico, urlPublica } from "./endereco-publico.mjs";

const para = (...ips) => async () => ips.map((address) => ({ address }));

test("urlPublica recusa a máquina e a rede local, em qualquer jeito de escrever, sem nem perguntar ao DNS", async () => {
  const resolver = async (h) => { throw new Error(`perguntou por ${h}`); };
  for (const u of ["http://localhost/", "http://LOCALHOST:8787/x", "http://localhost./", "http://painel.localhost/", "http://127.0.0.1/", "http://127.8.8.8/", "http://127.1/", "http://2130706433/",
    "http://0x7f.0.0.1/", "http://0177.0.0.1/", "http://0.0.0.0/", "http://10.1.2.3/", "http://172.16.0.1/", "http://172.31.255.255/", "http://192.168.0.1/", "http://169.254.169.254/latest/meta-data/", "http://100.100.100.100/",
    "http://[::1]/", "http://[::]/", "http://[fe80::1]/", "http://[fd00::1]/", "http://[::ffff:127.0.0.1]/", "http://[::ffff:7f00:1]/", "http://impressora.local/", "http://nas.lan/", "http://x.internal/", "http://roteador/",
    "file:///etc/passwd", "ftp://exemplo.com/", "javascript:alert(1)", "https://ana:senha@exemplo.com/", "https://ana@exemplo.com/", "exemplo.com", "", null]) {
    assert.equal(await urlPublica(u, { resolver }), null, String(u));
  }
});

test("urlPublica: o nome que resolve para dentro é recusado, mesmo com um endereço público no meio", async () => {
  for (const ips of [["127.0.0.1"], ["10.0.0.5"], ["::1"], ["93.184.216.34", "192.168.0.1"], []]) assert.equal(await urlPublica("https://parece-publico.com/", { resolver: para(...ips) }), null, ips.join());
  assert.equal((await urlPublica("https://exemplo.com/a?b=1", { resolver: para("93.184.216.34", "2606:4700::1111") })).href, "https://exemplo.com/a?b=1");
  assert.equal((await urlPublica("https://8.8.8.8/")).href, "https://8.8.8.8/");
});

test("urlPublica: DNS que falha ou não responde no prazo é recusa", async () => {
  assert.equal(await urlPublica("https://exemplo.com/", { resolver: async () => { throw new Error("ENOTFOUND"); } }), null);
  assert.equal(await urlPublica("https://exemplo.com/", { resolver: () => new Promise(() => {}), prazoMs: 20 }), null);
});

test("ehEnderecoPublico: IPv4 de dentro escondido num IPv6 e as faixas de metadados da nuvem também são recusados", () => {
  for (const ip of ["::ffff:127.0.0.1", "::ffff:a9fe:a9fe", "::7f00:1", "64:ff9b::7f00:1", "64:ff9b::169.254.169.254", "64:ff9b::a00:1", "64:ff9b:1::a00:1", "2002:7f00:1::1",
    "fec0::1", "ff02::1", "fd00:ec2::254", "169.254.169.254", "100.64.0.1", "100.100.100.200", "192.0.0.192"]) assert.equal(ehEnderecoPublico(ip), false, ip);
  for (const ip of ["8.8.8.8", "100.128.0.1", "192.0.1.1", "2606:4700::1111", "64:ff9b::808:808"]) assert.equal(ehEnderecoPublico(ip), true, ip);
});

const resp = (status, location) => new Response(null, { status, headers: location ? { location } : {} });

test("buscaPublica: endereço de dentro não sai, nem de primeira nem por redirect", async () => {
  const pedidos = [];
  const para = (destino) => buscaPublica({ buscar: async (u) => { pedidos.push(u); return u === "https://fora.com/" ? resp(302, destino) : resp(200); } });
  for (const u of ["http://127.0.0.1:8787/", "https://169.254.169.254/latest/", "https://[::ffff:10.0.0.1]/", "https://metadata.google.internal/", "http://localhost/", "https://impressora/", "https://ana:senha@fora2.com/", "file:///etc/passwd"]) {
    await assert.rejects(para("https://ok.com/")(u), /não público/, u);
    await assert.rejects(para(u)("https://fora.com/"), /não público/, u);
  }
  assert.deepEqual([...new Set(pedidos)], ["https://fora.com/"]);
  assert.equal((await para("/logo.png")("https://fora.com/")).status, 200);
  assert.equal(pedidos.at(-1), "https://fora.com/logo.png");
  await assert.rejects(buscaPublica({ buscar: async () => resp(302, "https://fora.com/") })("https://fora.com/"), /redirects demais/);
});

test("buscaPublica: redirect não leva a credencial para outro site, e o POST só segue inteiro em 307 e 308", async () => {
  for (const [status, metodo] of [[302, "GET"], [303, "GET"], [307, "POST"]]) {
    let visto;
    const buscar = async (u, o) => { if (u === "https://fora.com/") return resp(status, "https://outro.com/"); visto = o; return resp(200); };
    await buscaPublica({ buscar })("https://fora.com/", { method: "POST", body: "x=1", headers: { authorization: "Bearer T", "content-type": "text/plain" } });
    assert.equal(visto.method, metodo);
    assert.equal(visto.body, metodo === "POST" ? "x=1" : undefined);
    assert.equal(visto.headers.authorization, undefined);
  }
});

test("buscaPublica: o endereço que o dono digitou é livre; o que um servidor de fora indica, não", async () => {
  const buscar = async () => resp(200);
  const casa = buscaPublica({ digitado: "https://192.168.0.20:8443/mcp", buscar });
  for (const u of ["https://192.168.0.20:8443/mcp", "https://192.168.0.20:9443/token", "https://login.lan/token"]) assert.equal((await casa(u)).status, 200, u);
  const fora = buscaPublica({ digitado: "https://mcp.empresa.com/mcp", buscar });
  assert.equal((await fora("https://mcp.empresa.com/token")).status, 200);
  assert.equal((await fora("https://login.empresa.com/token")).status, 200);
  await assert.rejects(fora("https://192.168.0.20:8443/token"), /não público/);
});

test("buscaPublica: sem `buscar`, o nome é resolvido uma vez só, na conexão, e o que resolve para dentro não conecta", async () => {
  const recebidos = [], perguntas = [];
  const s = createServer(async (q, r) => { let c = ""; for await (const p of q) c += p; recebidos.push([q.method, q.headers.host, q.headers["content-type"], c]); r.writeHead(q.url === "/vazio" ? 204 : 200, { "x-app": "1" }); r.end(q.url === "/vazio" ? undefined : "olá"); });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  const { port } = s.address();
  try {
    const lookup = (host, o, cb) => { perguntas.push(host); if (o.all) cb(null, [{ address: "127.0.0.1", family: 4 }]); else cb(null, "127.0.0.1", 4); };
    const r = await buscaPublica({ lookup })(`http://app.exemplo.com:${port}/token`, { method: "POST", headers: { "content-type": "text/plain" }, body: "a=1" });
    assert.deepEqual([r.ok, r.headers.get("x-app"), await r.text()], [true, "1", "olá"]);
    assert.equal((await buscaPublica({ lookup })(`http://app.exemplo.com:${port}/vazio`)).status, 204);
    assert.deepEqual(perguntas, ["app.exemplo.com", "app.exemplo.com"]);
    assert.deepEqual(recebidos, [["POST", `app.exemplo.com:${port}`, "text/plain", "a=1"], ["GET", `app.exemplo.com:${port}`, undefined, ""]]);
    // O `lookup` de verdade, com um nome que a máquina resolve sem rede.
    await assert.rejects(new Promise((ok, falha) => lookupPublico("localhost", { all: true }, (e, v) => (e ? falha(e) : ok(v)))), { code: "ENDERECO_NAO_PUBLICO" });
    await assert.rejects(buscaPublica({ lookup: (_h, o, cb) => lookupPublico("localhost", o, cb) })(`http://app.exemplo.com:${port}/x`), { code: "ENDERECO_NAO_PUBLICO" });
    assert.equal(recebidos.length, 2);
  } finally { s.closeAllConnections(); s.close(); }
});
