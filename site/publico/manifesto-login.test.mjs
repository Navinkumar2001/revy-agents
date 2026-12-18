import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

// Na VPS o painel fica atrás do login da Cloudflare. O navegador busca o manifesto sem cookie,
// a não ser que o link peça; sem cookie a Cloudflare devolve a tela de login e o "Instalar app" vira atalho.
test("toda página com manifesto pede o cookie do login ao buscá-lo", async () => {
  const pasta = new URL("./", import.meta.url);
  const paginas = (await readdir(pasta)).filter((n) => n.endsWith(".html"));
  const comManifesto = [];
  for (const nome of paginas) {
    const html = await readFile(new URL(nome, pasta), "utf8");
    const link = html.match(/<link[^>]*rel="manifest"[^>]*>/);
    if (!link) continue;
    comManifesto.push(nome);
    assert.match(link[0], /crossorigin="use-credentials"/, nome);
  }
  assert.ok(comManifesto.length > 10, "achou as páginas do painel");
});
