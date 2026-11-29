import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NOME_DUMP, configDoBackup, despejarBanco, fazerBackup, listarBackups, rodadaDoBackup, ultimoBackup } from "./backup.mjs";

const AGORA = Date.parse("2026-10-10T15:00:00Z");
const DIA = 24 * 60 * 60 * 1000;

// Raiz com git (o alerta guarda estado lá), pasta de estado com o que o OpenClaw cria e um destino vazio.
function cenario() {
  const base = mkdtempSync(join(tmpdir(), "backup-"));
  const raiz = join(base, "repo");
  execFileSync("git", ["init", "-q", raiz]);
  const estado = join(base, ".openclaw");
  for (const pasta of ["credentials", "agents", "cache", "tmp", "npm"]) mkdirSync(join(estado, pasta), { recursive: true });
  writeFileSync(join(estado, "credentials", "creds.json"), "SEGREDO-DO-WHATSAPP");
  writeFileSync(join(estado, "openclaw.json"), "{}");
  const destino = join(base, "destino");
  mkdirSync(destino);
  return { base, raiz, estado, destino };
}

// Um tar de mentira: grava o arquivo pedido em -czf e lista duas entradas em -tzf.
function tarFalso({ criar = 0, listar = 0, entradas = "./openclaw.json\n./credentials/creds.json\n" } = {}) {
  const chamadas = [];
  const executar = (args) => {
    chamadas.push(args);
    if (args[0] === "-czf") {
      writeFileSync(args[1], "tgz");
      return { status: criar, stdout: "" };
    }
    return { status: listar, stdout: entradas };
  };
  return { chamadas, executar };
}

test("grava um arquivo com a data do dia e deixa cache, tmp e npm de fora", () => {
  const c = cenario();
  const tar = tarFalso();
  const r = fazerBackup({ ...c, agora: AGORA, executar: tar.executar });
  assert.equal(r.arquivo, join(c.destino, "openclaw-2026-10-10.tgz"));
  assert.equal(r.entradas, 2);
  assert.deepEqual(readdirSync(c.destino), ["openclaw-2026-10-10.tgz"]);
  const [criar, conferir] = tar.chamadas;
  assert.deepEqual(criar.slice(0, 4), ["-czf", r.arquivo + ".parcial", "-C", c.estado]);
  assert.deepEqual(criar.slice(4).filter((a) => !a.startsWith("--exclude=")).sort(), ["./agents", "./credentials", "./openclaw.json"]);
  assert.deepEqual(conferir, ["-tzf", r.arquivo + ".parcial"]);
});

test("tar que falha não deixa arquivo com o nome final nem pela metade, e o backup anterior fica", () => {
  const c = cenario();
  writeFileSync(join(c.destino, "openclaw-2026-10-09.tgz"), "ontem");
  assert.throws(() => fazerBackup({ ...c, agora: AGORA, executar: tarFalso({ criar: 1 }).executar }), /^Error: tar saiu com código 1$/);
  assert.deepEqual(readdirSync(c.destino), ["openclaw-2026-10-09.tgz"]);
  assert.throws(() => fazerBackup({ ...c, agora: AGORA, executar: tarFalso({ listar: 1 }).executar }), /o arquivo gerado não abre/);
  assert.throws(() => fazerBackup({ ...c, agora: AGORA, executar: tarFalso({ entradas: "" }).executar }), /o arquivo gerado não abre/);
  assert.deepEqual(readdirSync(c.destino), ["openclaw-2026-10-09.tgz"]);
});

test("rodar duas vezes no mesmo dia troca o arquivo do dia", () => {
  const c = cenario();
  fazerBackup({ ...c, agora: AGORA, executar: tarFalso().executar });
  fazerBackup({ ...c, agora: AGORA + 60_000, executar: tarFalso().executar });
  assert.deepEqual(readdirSync(c.destino), ["openclaw-2026-10-10.tgz"]);
});

test("guarda só as noites pedidas e não mexe no que não é backup deste perfil", () => {
  const c = cenario();
  for (let d = 1; d <= 9; d++) writeFileSync(join(c.destino, `openclaw-2026-10-0${d}.tgz`), "x");
  writeFileSync(join(c.destino, "openclaw-outro-2026-01-01.tgz"), "x");
  writeFileSync(join(c.destino, "fotos.zip"), "x");
  const r = fazerBackup({ ...c, manter: 3, agora: AGORA, executar: tarFalso().executar });
  assert.equal(r.removidos, 7);
  assert.deepEqual(readdirSync(c.destino).sort(), ["fotos.zip", "openclaw-2026-10-08.tgz", "openclaw-2026-10-09.tgz", "openclaw-2026-10-10.tgz", "openclaw-outro-2026-01-01.tgz"]);
  assert.deepEqual(listarBackups(c.destino, "")[0], "openclaw-2026-10-10.tgz");
});

test("backup que falha não apaga os antigos", () => {
  const c = cenario();
  for (let d = 1; d <= 5; d++) writeFileSync(join(c.destino, `openclaw-2026-10-0${d}.tgz`), "x");
  assert.throws(() => fazerBackup({ ...c, manter: 2, agora: AGORA, executar: tarFalso({ criar: 2 }).executar }));
  assert.equal(readdirSync(c.destino).length, 5);
});

test("recusa destino que não existe, dentro do repositório ou dentro do estado, sem chamar o tar", () => {
  const c = cenario();
  const tar = tarFalso();
  const tentar = (extra) => () => fazerBackup({ ...c, agora: AGORA, executar: tar.executar, ...extra });
  assert.throws(tentar({ destino: join(c.base, "sumiu") }), /destino do backup não existe ou não é pasta/);
  assert.equal(existsSync(join(c.base, "sumiu")), false);
  mkdirSync(join(c.raiz, "backups"));
  assert.throws(tentar({ destino: join(c.raiz, "backups") }), /dentro do repositório/);
  assert.throws(tentar({ destino: join(c.estado, "agents") }), /dentro da pasta de estado/);
  assert.throws(tentar({ estado: join(c.base, "nao-ha") }), /pasta de estado do OpenClaw não existe/);
  assert.deepEqual(tar.chamadas, []);
});

test("config vem do ambiente: sem destino é null, sem perfil é ~/.openclaw, retenção inválida volta ao padrão", () => {
  assert.equal(configDoBackup({}, "/casa"), null);
  assert.equal(configDoBackup({ BACKUP_DESTINO: "  " }, "/casa"), null);
  const padrao = configDoBackup({ BACKUP_DESTINO: "/mnt/nuvem" }, "/casa");
  assert.equal(padrao.perfil, "");
  assert.equal(padrao.estado, join("/casa", ".openclaw"));
  assert.equal(configDoBackup({ BACKUP_DESTINO: "/mnt/nuvem", BRAIN_PERFIL: "  " }, "/casa").estado, join("/casa", ".openclaw"));
  const cfg = configDoBackup({ BACKUP_DESTINO: "/mnt/nuvem", BRAIN_PERFIL: "teste", BACKUP_MANTER: "7" }, "/casa");
  assert.equal(cfg.perfil, "teste");
  assert.equal(cfg.manter, 7);
  assert.equal(cfg.estado, join("/casa", ".openclaw-teste"));
  assert.equal(configDoBackup({ BACKUP_DESTINO: "/mnt/nuvem", BACKUP_MANTER: "muitos" }, "/casa").manter, 14);
  assert.equal(configDoBackup({ BACKUP_DESTINO: "/mnt/nuvem", BACKUP_MANTER: "0" }, "/casa").manter, 14);
});

test("com BRAIN_PERFIL, a pasta e o nome do arquivo levam o perfil e não pegam os backups do padrão", () => {
  const c = cenario();
  writeFileSync(join(c.destino, "openclaw-2026-10-09.tgz"), "padrao");
  const r = fazerBackup({ ...c, perfil: "teste", agora: AGORA, executar: tarFalso().executar });
  assert.equal(r.arquivo, join(c.destino, "openclaw-teste-2026-10-10.tgz"));
  assert.deepEqual(listarBackups(c.destino, "teste"), ["openclaw-teste-2026-10-10.tgz"]);
  assert.deepEqual(listarBackups(c.destino, ""), ["openclaw-2026-10-09.tgz"]);
  assert.equal(configDoBackup({ BACKUP_DESTINO: c.destino, BRAIN_PERFIL: "teste" }, "/casa").estado, join("/casa", ".openclaw-teste"));
});

test("ultimoBackup devolve a hora do arquivo mais novo, ou null", () => {
  const c = cenario();
  assert.equal(ultimoBackup(c.destino, ""), null);
  writeFileSync(join(c.destino, "openclaw-2026-10-08.tgz"), "x");
  writeFileSync(join(c.destino, "openclaw-2026-10-09.tgz"), "x");
  utimesSync(join(c.destino, "openclaw-2026-10-09.tgz"), new Date(AGORA - DIA), new Date(AGORA - DIA));
  assert.equal(ultimoBackup(c.destino, ""), AGORA - DIA);
  assert.throws(() => ultimoBackup(join(c.base, "sumiu"), ""));
});

test("a rodada avisa por email quando falha, uma vez por dia, sem caminho nem saída do tar", async () => {
  const c = cenario();
  const ambiente = { BACKUP_DESTINO: c.destino };
  const emails = [];
  const enviar = async (m) => emails.push(m);
  const r = await rodadaDoBackup({ raiz: c.raiz, ambiente, casa: c.base, agora: AGORA, executar: tarFalso({ criar: 1 }).executar, enviar });
  assert.deepEqual(r, { status: "falhou", causa: "tar saiu com código 1", email: "enviado" });
  assert.equal(emails[0].assunto, "[brain] backup noturno falhou: tar saiu com código 1");
  assert.doesNotMatch(emails[0].texto, /SEGREDO|destino[\\/]|openclaw-\d{4}-/);
  const de_novo = await rodadaDoBackup({ raiz: c.raiz, ambiente, casa: c.base, agora: AGORA + 60_000, executar: tarFalso({ criar: 1 }).executar, enviar });
  assert.equal(de_novo.email, "repetido");
  assert.equal(emails.length, 1);
});

test("a rodada sem BACKUP_DESTINO não faz nada, e a que dá certo não manda email", async () => {
  const c = cenario();
  const emails = [];
  const enviar = async (m) => emails.push(m);
  assert.deepEqual(await rodadaDoBackup({ raiz: c.raiz, ambiente: {}, casa: c.base, enviar }), { status: "sem-destino" });
  const r = await rodadaDoBackup({ raiz: c.raiz, ambiente: { BACKUP_DESTINO: c.destino }, casa: c.base, agora: AGORA, executar: tarFalso().executar, enviar });
  assert.equal(r.status, "ok");
  assert.deepEqual(emails, []);
});

test("com BACKUP_S3_* a rodada sobe o arquivo; nuvem que recusa vira email próprio e o backup local fica", async () => {
  const c = cenario();
  const ambiente = { BACKUP_DESTINO: c.destino, BACKUP_S3_ENDPOINT: "https://s3.exemplo", BACKUP_S3_BUCKET: "brain-backup", BACKUP_S3_CHAVE: "k", BACKUP_S3_SEGREDO: "SEGREDO-S3" };
  const subidos = new Map();
  const buscar = async (url, op) => {
    const chave = new URL(url).pathname.split("/").slice(2).join("/");
    if (op.method === "PUT") { subidos.set(chave, op.body.length); return new Response("", { status: 200 }); }
    if (op.method === "HEAD") return new Response(null, { status: 200, headers: { "content-length": String(subidos.get(chave)) } });
    return new Response("<ListBucketResult></ListBucketResult>", { status: 200 });
  };
  const emails = [];
  const enviar = async (m) => emails.push(m);
  const r = await rodadaDoBackup({ raiz: c.raiz, ambiente, casa: c.base, agora: AGORA, executar: tarFalso().executar, enviar, buscar });
  assert.equal(r.status, "ok");
  assert.equal(r.nuvem, "enviado");
  assert.deepEqual([...subidos.keys()], ["openclaw-2026-10-10.tgz"]);
  assert.deepEqual(emails, []);

  const recusa = async () => new Response("<Error><Message>SEGREDO-S3</Message></Error>", { status: 403 });
  const f = await rodadaDoBackup({ raiz: c.raiz, ambiente, casa: c.base, agora: AGORA, executar: tarFalso().executar, enviar, buscar: recusa });
  assert.equal(f.status, "ok");
  assert.deepEqual([f.nuvem, f.causaNuvem, f.emailNuvem], ["falhou", "envio para a nuvem recusado (HTTP 403)", "enviado"]);
  assert.ok(existsSync(join(c.destino, "openclaw-2026-10-10.tgz")));
  assert.equal(emails[0].assunto, "[brain] cópia do backup na nuvem falhou: envio para a nuvem recusado (HTTP 403)");
  assert.doesNotMatch(emails[0].texto, /SEGREDO/);
});

test("com o tar do sistema: o arquivo abre e traz a credencial, sem cache", () => {
  const c = cenario();
  writeFileSync(join(c.estado, "cache", "grande.bin"), "lixo");
  const r = fazerBackup({ ...c, agora: AGORA });
  assert.equal(r.arquivo, join(c.destino, "openclaw-2026-10-10.tgz"));
  assert.ok(r.bytes > 0);
  assert.deepEqual(readdirSync(c.destino), ["openclaw-2026-10-10.tgz"]);
  // Abre com o mesmo tar que gravou e confere o conteúdo de volta.
  const volta = join(c.base, "volta");
  mkdirSync(volta);
  const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
  execFileSync(tar, ["-xzf", r.arquivo, "-C", volta]);
  assert.equal(readFileSync(join(volta, "credentials", "creds.json"), "utf8"), "SEGREDO-DO-WHATSAPP");
  assert.equal(existsSync(join(volta, "cache")), false);
  assert.equal(existsSync(join(volta, "npm")), false);
});

test("node_modules de plugin e cópias de atualização ficam de fora; bancos, credenciais e creds.json.bak entram", () => {
  const c = cenario();
  const ext = join(c.estado, "extensions", "diagnostics-otel");
  mkdirSync(join(ext, "node_modules", "pkg"), { recursive: true });
  writeFileSync(join(ext, "node_modules", "pkg", "index.js"), "x");
  writeFileSync(join(ext, "package.json"), "{}");
  mkdirSync(join(c.estado, "extensions", ".openclaw-install-backups"));
  writeFileSync(join(c.estado, "extensions", ".openclaw-install-backups", "velho.txt"), "x");
  mkdirSync(join(c.estado, "state"));
  writeFileSync(join(c.estado, "state", "openclaw.sqlite"), "BANCO");
  writeFileSync(join(c.estado, "state", "openclaw.sqlite.pre-startup-migration-abc.bak"), "COPIA");
  mkdirSync(join(c.estado, "agents", "gustavo"), { recursive: true });
  writeFileSync(join(c.estado, "agents", "gustavo", "openclaw-agent.sqlite"), "AGENTE");
  writeFileSync(join(c.estado, "agents", "gustavo", "openclaw-agent.sqlite.pre-startup-migration-abc.bak"), "COPIA");
  mkdirSync(join(c.estado, "credentials", "whatsapp"), { recursive: true });
  writeFileSync(join(c.estado, "credentials", "whatsapp", "creds.json.bak"), "CREDBAK");
  const r = fazerBackup({ ...c, agora: AGORA });
  const volta = join(c.base, "volta");
  mkdirSync(volta);
  const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
  execFileSync(tar, ["-xzf", r.arquivo, "-C", volta]);
  assert.equal(existsSync(join(volta, "extensions", "diagnostics-otel", "node_modules")), false);
  assert.equal(readFileSync(join(volta, "extensions", "diagnostics-otel", "package.json"), "utf8"), "{}");
  assert.equal(existsSync(join(volta, "extensions", ".openclaw-install-backups")), false);
  assert.equal(existsSync(join(volta, "state", "openclaw.sqlite.pre-startup-migration-abc.bak")), false);
  assert.equal(existsSync(join(volta, "agents", "gustavo", "openclaw-agent.sqlite.pre-startup-migration-abc.bak")), false);
  assert.equal(readFileSync(join(volta, "state", "openclaw.sqlite"), "utf8"), "BANCO");
  assert.equal(readFileSync(join(volta, "agents", "gustavo", "openclaw-agent.sqlite"), "utf8"), "AGENTE");
  assert.equal(readFileSync(join(volta, "credentials", "whatsapp", "creds.json.bak"), "utf8"), "CREDBAK");
  assert.equal(readFileSync(join(volta, "credentials", "creds.json"), "utf8"), "SEGREDO-DO-WHATSAPP");
});

test("com o banco, o dump entra no mesmo arquivo e a pasta temporária some; dump que falha vira falha do backup", () => {
  const c = cenario();
  const tar = tarFalso();
  let pasta;
  const despejar = () => (pasta = despejarBanco({ rodar: () => ({ status: 0, stdout: Buffer.from("PGDMP") }) }));
  fazerBackup({ ...c, agora: AGORA, executar: tar.executar, despejar });
  assert.deepEqual(tar.chamadas[0].slice(-3), ["-C", pasta, NOME_DUMP]);
  assert.equal(existsSync(pasta), false);
  const ruim = () => despejarBanco({ rodar: () => ({ status: 1, stdout: Buffer.alloc(0) }) });
  assert.throws(() => fazerBackup({ ...c, agora: AGORA + DIA, executar: tar.executar, despejar: ruim }), /^Error: pg_dump do banco saiu com código 1$/);
  assert.deepEqual(readdirSync(c.destino), ["openclaw-2026-10-10.tgz"]);
});
