import { test } from "node:test";
import assert from "node:assert/strict";
import { ehLoopbackDireto } from "./loopback.mjs";

test("ehLoopbackDireto: loopback sem cabeçalho de proxy", () => {
  const p = (remoteAddress, headers = {}) => ({ socket: { remoteAddress }, headers });
  assert.equal(ehLoopbackDireto(p("127.0.0.1")), true);
  assert.equal(ehLoopbackDireto(p("::ffff:127.0.0.1")), true);
  assert.equal(ehLoopbackDireto(p("192.168.0.9")), false);
  assert.equal(ehLoopbackDireto(p("127.0.0.1", { "cf-connecting-ip": "1.1.1.1" })), false);
});
