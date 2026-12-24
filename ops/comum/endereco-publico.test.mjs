import test from "node:test";
import assert from "node:assert/strict";
import { urlPublica } from "./endereco-publico.mjs";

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
