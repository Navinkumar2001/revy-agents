// O instalador do servidor (instalar-vps.sh) e os guias que mandam colá-lo. A instalação em si se prova num Ubuntu limpo, com --ensaio.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { raizDoMotor } from "./comum/raizes.mjs";

const motor = raizDoMotor(), ler = (f) => readFileSync(join(motor, f), "utf8"), script = ler("ops/instalar-vps.sh");

test("o instalador cabe no campo de cloud-init, executa, e um download cortado não roda pela metade", () => {
  assert.match(script, /^#!\/bin\/bash\n/); assert.ok(Buffer.byteLength(script) < 16_384, "alguns provedores aceitam só 16 KB");
  assert.match(script, /\n# [^\n]*\nprincipal "\$@"\n$/);
  // Fora das funções só há ajustes e variáveis.
  for (const linha of script.replace(/^\w+\(\) \{\n[\s\S]*?^\}$/gm, "").split("\n").filter((l) => l && !l.startsWith("#"))) assert.match(linha, /^(set |umask |[A-Z]+=|idioma=|\w+\(\) \{.*\}( #.*)?$|principal "\$@"$)/, linha);
  assert.match(execFileSync("git", ["ls-files", "-s", "ops/instalar-vps.sh"], { cwd: motor, encoding: "utf8" }), /^100755/);
});

test("o firewall só abre o SSH, 80 e 443, e o código não vai para o registro", () => {
  assert.deepEqual([...script.matchAll(/ufw allow (\S+)/g)].map((m) => m[1]), ['"$porta/tcp";']); assert.match(script, /for porta in \$portas 80 443; do/);
  assert.doesNotMatch(script, /set -x|curl [^\n]*-k\b|--insecure|allow-unauthenticated/);
  for (const [linha] of script.matchAll(/^.*entrar --codigo.*$/gm)) assert.match(linha, /> "\$ENTRADA" 2>> "\$LOG"/);
  assert.match(script, /-u root revy revy entrar --codigo/); assert.match(script, /so_do_root "\$ENTRADA"\n/);
});

test("os guias mandam colar o endereço do próprio instalador, com opções que ele conhece", () => {
  const [, repo] = /^REPO=https:\/\/github\.com\/(\S+)\.git$/m.exec(script), url = `https://raw.githubusercontent.com/${repo}/main/ops/instalar-vps.sh`;
  assert.ok(script.includes(url));
  for (const guia of ["docs/instalar.md", "docs/en/instalar.md"]) {
    const texto = ler(guia), blocos = [...texto.matchAll(/^curl -fsSL (\S+) \| (?:sudo )?bash(?: -s --(.*))?$/gm)];
    assert.equal(blocos.length, 2, guia);
    for (const [, endereco, opcoes = ""] of blocos) { assert.equal(endereco, url); for (const o of opcoes.match(/--\w+/g) ?? []) assert.ok(script.includes(`\n      ${o})`), o); }
    assert.match(texto, /24 de dezembro de 2026|December 24, 2026/);
  }
});
