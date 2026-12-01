import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { argumentosChromium } from "./navegador-vps.mjs";

test("argumentosChromium: CDP só em loopback, perfil próprio e janela cheia na tela :99", () => {
  assert.deepEqual(argumentosChromium({ home: "/home/g", porta: 9333 }), [
    "--no-sandbox", "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=9333",
    `--user-data-dir=${join("/home/g", ".local", "share", "gustavo-brain", "navegador-claude-code")}`,
    "--no-first-run", "--no-default-browser-check",
    "--window-position=0,0", "--window-size=1440,900", "--start-maximized", "about:blank",
  ]);
});
