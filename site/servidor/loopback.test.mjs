import { test } from "node:test";
import assert from "node:assert/strict";
import { chegouPorIp, ehLoopbackDireto, ehNomeDaInstalacao } from "./loopback.mjs";

test("ehLoopbackDireto: loopback sem cabeçalho de proxy", () => {
  const p = (remoteAddress, headers = {}) => ({ socket: { remoteAddress }, headers });
  assert.equal(ehLoopbackDireto(p("127.0.0.1")), true);
  assert.equal(ehLoopbackDireto(p("::ffff:127.0.0.1")), true);
  assert.equal(ehLoopbackDireto(p("192.168.0.9")), false);
  assert.equal(ehLoopbackDireto(p("127.0.0.1", { "cf-connecting-ip": "1.1.1.1" })), false);
});

test("nomes da instalação: este computador, em qualquer porta, e o domínio dela", () => {
  const p = (host) => ({ headers: { host } }), dominio = "painel.exemplo.com";
  for (const host of ["localhost", "localhost:8787", "127.0.0.1:9000", "[::1]:8787", "LocalHost:1", dominio, "Painel.Exemplo.com"]) assert.equal(ehNomeDaInstalacao(p(host), dominio), true, host);
  for (const host of [undefined, "", "mau.com", "localhost.mau.com", "localhost:8787.mau.com", "127.0.0.1.nip.io", "127.0.0.2", "x@localhost", "localhost ", `${dominio}.mau.com`, `x.${dominio}`, `${dominio}:8443`]) assert.equal(ehNomeDaInstalacao(p(host), dominio), false, host);
  for (const semDominio of [null, undefined, ""]) for (const host of [undefined, "", "null", dominio]) assert.equal(ehNomeDaInstalacao(p(host), semDominio), false, String(host));
  for (const host of ["192.168.0.9:8787", "192.168.0.9", "[fe80::1]:8787", "[::1]"]) assert.equal(chegouPorIp(p(host)), true, host);
  for (const host of [undefined, "", "mau.com", "127.0.0.1.nip.io:8787", "pc.rede.ts.net"]) assert.equal(chegouPorIp(p(host)), false, String(host));
});
