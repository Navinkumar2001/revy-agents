// O script que a pessoa põe no cron da máquina dela: git de verdade, com um `docker` de mentira que anota o que foi pedido.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";

const PUBLICADA = "ghcr.io/alguem/revy:latest";
const DOCKER = `#!/bin/sh
echo "$*" >> "$ANOTADO"
case "$*" in
  "compose ps -q revy") [ -z "$PARADA" ] && echo c1 ;;
  "compose config --images preparar") echo "$IMAGEM" ;;
  "inspect -f {{.Image}} c1") echo sha256:velha ;;
  "inspect -f {{.State.Health.Status}} c1") echo "$SAUDE" ;;
  "image inspect -f {{.Id}} $IMAGEM") echo "sha256:$BAIXADA" ;;
  *) case "$*" in *"$FALHA"*) [ -n "$FALHA" ] && exit 1 ;; esac ;;
esac
exit 0
`;

function cenario(t, { imagem = PUBLICADA, baixada = "nova", parada = "", falha = "", saude = "healthy", idioma = "pt" } = {}) {
  const base = mkdtempSync(join(tmpdir(), "atualizar-"));
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const origem = join(base, "origem"), motor = join(base, "motor da pessoa"), bin = join(base, "bin"), anotado = join(base, "anotado");
  const env = { PATH: `${bin}:${process.env.PATH}`, HOME: base, GIT_CONFIG_NOSYSTEM: "1", ANOTADO: anotado, IMAGEM: imagem, BAIXADA: baixada, PARADA: parada, FALHA: falha, SAUDE: saude };
  const git = (cwd, ...args) => { const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, env, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); };
  mkdirSync(join(origem, "ops", "docker"), { recursive: true });
  mkdirSync(bin);
  writeFileSync(join(bin, "docker"), DOCKER);
  chmodSync(join(bin, "docker"), 0o755);
  copyFileSync(join(raizDoMotor(), "ops", "docker", "atualizar.sh"), join(origem, "ops", "docker", "atualizar.sh"));
  writeFileSync(join(origem, "compose.yml"), "versao 1\n");
  git(origem, "init", "-q", "-b", "main"); git(origem, "add", "."); git(origem, "commit", "-qm", "um");
  git(base, "clone", "-q", origem, motor);
  if (idioma) writeFileSync(join(motor, ".env"), `REVY_IDIOMA=${idioma}\n`);
  writeFileSync(join(origem, "compose.yml"), "versao 2\n");
  git(origem, "commit", "-qam", "dois");
  return {
    motor,
    compose: () => readFileSync(join(motor, "compose.yml"), "utf8").trim(),
    rodar() {
      const r = spawnSync("sh", [join(motor, "ops", "docker", "atualizar.sh")], { cwd: base, env, encoding: "utf8" });
      const pedidos = existsSync(anotado) ? readFileSync(anotado, "utf8").trim().split("\n") : [];
      // Só o que muda alguma coisa, na ordem.
      return { status: r.status, saida: r.stdout + r.stderr, mudou: pedidos.filter((p) => !/^(inspect|image inspect|compose (ps|config))/.test(p)) };
    },
  };
}

test("sem REVY_IDIOMA no .env o script fala inglês", (t) => {
  assert.match(cenario(t, { idioma: null }).rodar().saida, /Revy Agents updated/);
  assert.match(cenario(t, { idioma: null, parada: "1" }).rodar().saida, /Revy Agents is stopped; nothing was changed/);
});

const SOBE = "compose up -d --wait --wait-timeout 600", BACKUP = "compose exec -T revy revy backup";

test("versão nova: traz o código e a imagem, guarda um backup, sobe e só então apaga a imagem velha", (t) => {
  const c = cenario(t), r = c.rodar();
  assert.equal(r.status, 0, r.saida);
  assert.equal(c.compose(), "versao 2");
  assert.deepEqual(r.mudou, ["compose pull -q", BACKUP, SOBE, "image rm sha256:velha"]);
  assert.match(r.saida, /atualizado/);
});

test("sem imagem nova: aplica o compose.yml, sem backup", (t) => {
  const r = cenario(t, { baixada: "velha" }).rodar();
  assert.equal(r.status, 0, r.saida);
  assert.deepEqual(r.mudou, ["compose pull -q", SOBE]);
});

test("imagem montada na máquina: monta de novo em vez de baixar", (t) => {
  const r = cenario(t, { imagem: "revy:local" }).rodar();
  assert.equal(r.status, 0, r.saida);
  assert.deepEqual(r.mudou, ["compose build -q", BACKUP, SOBE, "image rm sha256:velha"]);
});

test("a montagem sai sem atestação: com ela a imagem teria outra identidade a cada rodada, e a Revy reiniciaria à toa", () => {
  const texto = readFileSync(join(raizDoMotor(), "ops", "docker", "atualizar.sh"), "utf8");
  const [antes] = texto.split("docker compose build");
  assert.match(antes, /^export BUILDX_NO_DEFAULT_ATTESTATIONS=1$/m);
});

test("a Revy parada por quem manda nela continua parada", (t) => {
  const c = cenario(t, { parada: "1" }), r = c.rodar();
  assert.equal(r.status, 0, r.saida);
  assert.deepEqual(r.mudou, []);
  assert.equal(c.compose(), "versao 1");
  assert.match(r.saida, /parado/);
});

test("sem backup não atualiza", (t) => {
  const r = cenario(t, { falha: "revy backup" }).rodar();
  assert.notEqual(r.status, 0);
  assert.ok(!r.mudou.includes(SOBE), r.mudou.join("\n"));
  assert.match(r.saida, /backup/);
});

// Senão a versão quebrada barraria o próprio conserto, ou cobriria com o estado dela o backup bom do mesmo dia.
test("a Revy de pé está quebrada: instala a versão nova sem fazer backup por cima do último bom", (t) => {
  const r = cenario(t, { saude: "unhealthy", falha: "revy backup" }).rodar();
  assert.equal(r.status, 0, r.saida);
  assert.deepEqual(r.mudou, ["compose pull -q", SOBE, "image rm sha256:velha"]);
  assert.match(r.saida, /sem backup novo/);
});

test("download que falha não mexe na Revy de pé", (t) => {
  const r = cenario(t, { falha: "compose pull" }).rodar();
  assert.notEqual(r.status, 0);
  assert.deepEqual(r.mudou, ["compose pull -q"]);
});

test("arquivo do motor mudado à mão: para e diz, sem perder a mudança", (t) => {
  const c = cenario(t);
  writeFileSync(join(c.motor, "compose.yml"), "a minha versão\n");
  const r = c.rodar();
  assert.notEqual(r.status, 0);
  assert.deepEqual(r.mudou, []);
  assert.equal(c.compose(), "a minha versão");
  assert.match(r.saida, /git status/);
});

test("a versão nova não ficou de pé: avisa com erro e guarda a imagem velha", (t) => {
  const r = cenario(t, { falha: "compose up" }).rodar();
  assert.notEqual(r.status, 0);
  assert.ok(!r.mudou.some((p) => p.startsWith("image rm")));
  assert.match(r.saida, /docker compose logs/);
});
