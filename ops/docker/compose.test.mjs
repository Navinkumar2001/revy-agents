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

test("só abrem a porta do painel e a dos apps, e só para o próprio computador", () => {
  assert.deepEqual(Object.keys(servicos), ["preparar", "banco", "revy"]);
  assert.equal(compose.match(/^\s+ports:/gm).length, 1);
  const portas = servicos.revy.split("ports:\n")[1].split("volumes:")[0].match(/- "[^"]+"/g);
  assert.deepEqual(portas, ['- "127.0.0.1:${REVY_PORTA:-8787}:8787"', '- "127.0.0.1:${REVY_PORTA_APPS:-8788}:8788"']);
});

// O painel e os apps têm cada um a sua porta: com uma só, o Docker recusa a subida. O README ficou assim na 0.4.0.
test("nos guias, a demo sobe com duas portas só dela, diferentes das da Revy da pessoa", () => {
  const guias = ["README.md", "README.pt.md", "docs/docker.md", "docs/en/docker.md"];
  for (const guia of guias) {
    const linhas = ler(guia).split(/\r?\n/).filter((l) => /REVY_DEMO="?1/.test(l) && l.includes("docker compose"));
    assert.equal(linhas.length, 2, `${guia}: o comando do bash e o do PowerShell`);
    for (const l of linhas) {
      const porta = (nome) => new RegExp(`${nome}="?(\\d+)`).exec(l)?.[1];
      const portas = [porta("REVY_PORTA"), porta("REVY_PORTA_APPS")];
      assert.equal(new Set([...portas, "8787", "8788", undefined]).size, 5, `${guia}: ${l}`);
    }
  }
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
  // O endereço dos apps é outro site, e sem ele o arquivo continua valendo.
  assert.match(caddy, /^\{\$PAINEL_APPS_DOMINIO:http:\/\/apps\.invalid\} \{\n\treverse_proxy 127\.0\.0\.1:8788\n\}$/m);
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

test("os comandos da imagem executam mesmo se o commit perdeu a permissão (feito no Windows)", () => {
  for (const linha of ler("Dockerfile").match(/^COPY .* \/usr\/local\/bin\/$/gm)) assert.match(linha, /--chmod=755/);
});

test("o root do container não roda nada que um agente possa mudar", () => {
  const imagem = ler("Dockerfile"), comando = ler("ops/docker/revy");
  assert.match(imagem, /^COPY ops\/docker\/entrar\.mjs \/var\/lib\/revy\/$/m); assert.doesNotMatch(imagem, /chown[^\n]*\/var\/lib\/revy/);
  assert.match(comando, /if \[ "\$1" = entrar \]; then shift; exec node \/var\/lib\/revy\/entrar\.mjs "\$@"; fi/);
  // Só módulos do Node: um import de /app traria código que o usuário dos agentes grava.
  for (const [, de] of ler("ops/docker/entrar.mjs").matchAll(/^import .* from "([^"]+)";$/gm)) assert.match(de, /^node:/);
});

test("segredos e testes ficam fora da imagem", () => {
  const fora = ler(".dockerignore").split("\n");
  for (const p of [".git", "**/.env", "**/.env.*", "estado", "**/*.pem", "**/*.key", "**/*.test.mjs"]) assert.ok(fora.includes(p), p);
});

test("sem escolher nada a imagem é montada aqui; com REVY_IMAGEM, os dois serviços usam a publicada", () => {
  for (const s of ["preparar", "revy"]) assert.match(servicos[s], /^    image: \$\{REVY_IMAGEM:-revy:local\}$/m, s);
});

// O workflow que publica a imagem. Também conferido como texto.
const imagem = ler(".github/workflows/imagem.yml");
// { job: texto do bloco }
const jobs = Object.fromEntries(imagem.split(/^jobs:$/m)[1].split(/^  (?=[a-z]+:$)/m).slice(1).map((b) => [b.slice(0, b.indexOf(":")), b]));
const SO_ABERTO = "github.ref == 'refs/heads/main' && !github.event.repository.private && vars.PUBLICAR_IMAGEM == 'sim'";

test("a imagem só é publicada a partir da main, com o repositório aberto e a variável ligada", () => {
  assert.ok(imagem.includes(`PUBLICAR: \${{ ${SO_ABERTO} }}`));
  assert.ok(jobs.juntar.includes(`if: ${SO_ABERTO}`));
  const passos = jobs.montar.split(/^      - /m);
  for (const p of passos.filter((x) => /docker (login|push)/.test(x))) assert.match(p, /if: env\.PUBLICAR == 'true'/);
  assert.equal(passos.filter((x) => x.includes("docker push")).length, 1);
});

test("nada vai para o registro sem ter subido antes, nas duas arquiteturas", () => {
  assert.ok(jobs.montar.indexOf("ops/docker/conferir.sh") > 0);
  assert.ok(jobs.montar.indexOf("ops/docker/conferir.sh") < jobs.montar.indexOf("docker push"));
  for (const m of ["ubuntu-24.04", "ubuntu-24.04-arm"]) assert.ok(jobs.montar.includes(`maquina: ${m} `), m);
  assert.match(jobs.juntar, /needs: montar/);
});

test("o workflow não guarda credencial no checkout nem usa segredo além do token do run", () => {
  assert.match(jobs.montar, /persist-credentials: false/);
  assert.doesNotMatch(imagem, /secrets\./);
});

test("a conferência usa um projeto só dela: apagar os volumes no fim não alcança a Revy da pessoa", () => {
  const conferir = ler("ops/docker/conferir.sh");
  assert.match(conferir, /export COMPOSE_PROJECT_NAME=revy-conferencia$/m);
  assert.doesNotMatch(conferir, /docker compose (-p|--project-name)/);
});
