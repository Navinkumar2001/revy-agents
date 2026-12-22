// O que o compose promete a quem sobe a Revy sem ler: nada na internet, nada do Docker dentro do container, e os dados
// em volumes. O arquivo é conferido como texto: o motor não tem leitor de YAML.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";

const ler = (nome) => readFileSync(join(raizDoMotor(), nome), "utf8");
const compose = ler("compose.yml");
// { serviço: texto do bloco }
const servicos = Object.fromEntries(compose.split(/^services:$/m)[1].split(/^volumes:$/m)[0]
  .split(/^  (?=[a-z]+:$)/m).slice(1).map((b) => [b.slice(0, b.indexOf(":")), b]));

test("a única porta aberta é a do painel, e só para o próprio computador", () => {
  assert.deepEqual(Object.keys(servicos), ["preparar", "banco", "revy"]);
  assert.equal(compose.match(/^\s+ports:/gm).length, 1);
  const portas = servicos.revy.split("ports:\n")[1].split("volumes:")[0].match(/- "[^"]+"/g);
  assert.deepEqual(portas, ['- "127.0.0.1:${REVY_PORTA:-8787}:8787"']);
});

test("com domínio: só as portas do HTTPS a mais, e o Caddy diz ao painel o IP de quem acessa", () => {
  const dominio = ler("compose.dominio.yml");
  assert.deepEqual(dominio.match(/^\s+- .*$/gm).map((l) => l.trim()), ['- "80:80"', '- "443:443"']);
  assert.match(dominio, /REVY_CADDY: "1"/);
  const caddy = ler("ops/docker/Caddyfile");
  // Sem esta linha quem acessa mandaria o próprio cabeçalho e fugiria do bloqueio de senha errada.
  assert.match(caddy, /header_up CF-Connecting-IP \{remote_host\}/);
  assert.match(caddy, /reverse_proxy 127\.0\.0\.1:8787/);
  assert.match(caddy, /admin off/);
});

test("o container não alcança o Docker nem ganha privilégio", () => {
  for (const proibido of ["docker.sock", "privileged", "cap_add", "network_mode: host", "pid: host"]) assert.ok(!compose.includes(proibido), proibido);
  assert.match(servicos.revy, /cap_drop: \[ALL\]/);
  assert.match(servicos.revy, /no-new-privileges:true/);
});

test("os dados ficam em volumes com nome: um `down` não os leva", () => {
  const nomes = compose.split(/^volumes:$/m)[1].match(/^  [a-z]+(?=:$)/gm).map((n) => n.trim());
  assert.deepEqual(nomes.sort(), ["backups", "banco", "casa", "segredos"]);
  assert.match(servicos.banco, /- banco:\/var\/lib\/postgresql\/data/);
  for (const v of ["casa:/home/revy", "segredos:/segredos:ro", "backups:/backups"]) assert.ok(servicos.revy.includes(`- ${v}`), v);
});

test("o container tem nome fixo, que não é o do serviço: restaurar confere se http://revy está de pé", () => {
  assert.match(servicos.revy, /^    hostname: (?!revy$)[a-z-]+$/m);
});

test("nenhuma senha escrita no compose nem na imagem", () => {
  assert.doesNotMatch(compose, /POSTGRES_PASSWORD:/);
  assert.match(compose, /REVY_SENHA: \$\{REVY_SENHA:-\}/);
  assert.doesNotMatch(ler("Dockerfile"), /SENHA|TOKEN|CHAVE/);
});

test("segredos e testes ficam fora da imagem", () => {
  const fora = ler(".dockerignore").split("\n");
  for (const p of [".git", "**/.env", "**/.env.*", "estado", "**/*.pem", "**/*.key", "**/*.test.mjs"]) assert.ok(fora.includes(p), p);
});

test("sem escolher nada a imagem é montada aqui; com REVY_IMAGEM, os dois serviços usam a publicada", () => {
  for (const s of ["preparar", "revy"]) assert.match(servicos[s], /^    image: \$\{REVY_IMAGEM:-revy:local\}$/m, s);
});
