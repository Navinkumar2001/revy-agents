// O produto se chama "Revy Agents"; "Revy" é o agente. Trava o que a pessoa vê e os nomes que não podem mudar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const RAIZ = join(import.meta.dirname, "..", "..");
const ler = (arquivo) => readFileSync(join(RAIZ, arquivo), "utf8");
const titulos = (pasta) => readdirSync(join(RAIZ, pasta)).filter((f) => f.endsWith(".html"))
  .flatMap((f) => [...ler(`${pasta}/${f}`).matchAll(/<title>([^<]*)<\/title>/g)].map((m) => [f, m[1]]));

test("os títulos de página levam o nome do produto", () => {
  for (const [pagina, titulo] of titulos("site/publico")) assert.match(titulo, /· Revy Agents$/, pagina);
  for (const [pagina, titulo] of titulos("desktop/paginas")) assert.equal(titulo, "Revy Agents", pagina);
  const app = JSON.parse(ler("site/publico/manifest.webmanifest"));
  assert.deepEqual([app.name, app.short_name], ["Revy Agents", "Revy Agents"]);
  for (const arquivo of ["site/publico/agente.js", "site/publico/editor.js", "site/publico/memoria-lista.js", "site/publico/rotinas.js"]) {
    assert.doesNotMatch(ler(arquivo), /· Revy(?! Agents)/, arquivo);
  }
});

// Trocar o productName muda a pasta de dados (%APPDATA%\Revy), o executável e o Revy.app de quem já instalou.
test("o app de desktop mostra o nome novo sem mudar a identidade da instalação", { skip: !existsSync(join(RAIZ, "desktop")) }, () => {
  const pacote = JSON.parse(ler("desktop/package.json"));
  assert.deepEqual([pacote.productName, pacote.build.productName, pacote.build.appId], ["Revy", "Revy", "com.revy.desktop"]);
  assert.equal(pacote.build.nsis.shortcutName, "Revy Agents");
  assert.match(pacote.build.nsis.uninstallDisplayName, /^Revy Agents /);
  assert.equal(pacote.build.mac.extendInfo.CFBundleDisplayName, "Revy Agents");
});
