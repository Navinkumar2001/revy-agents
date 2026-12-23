import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { NOME_DUMP, backupLocal, configDoBackup, despejarBanco, despejarPorUrl, extrasDoBackup, faltaBackupDeHoje, fazerBackup, listarBackups, pastaTemporaria, restaurarBackup, rodadaDoBackup, ultimoBackup } from "./backup.mjs";
import { decifrar } from "./cifra.mjs";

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
  const tmp = join(base, "tmp");
  mkdirSync(tmp);
  // casa de mentira: nenhum teste lê a casa de verdade. plataforma darwin: a regra "na VPS exige chave" não vale aqui.
  return { base, raiz, estado, destino, tmp, casa: base, plataforma: "darwin" };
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

test("grava um arquivo com a data do dia e deixa cache, tmp e npm de fora", async () => {
  const c = cenario();
  const tar = tarFalso();
  const r = await fazerBackup({ ...c, agora: AGORA, executar: tar.executar });
  assert.equal(r.arquivo, join(c.destino, "openclaw-2026-10-10.tgz"));
  assert.equal(r.entradas, 2);
  assert.deepEqual(readdirSync(c.destino), ["openclaw-2026-10-10.tgz"]);
  const [criar, conferir] = tar.chamadas;
  assert.deepEqual(criar.slice(0, 4), ["-czf", r.arquivo + ".parcial", "-C", c.estado]);
  assert.deepEqual(criar.slice(4).filter((a) => !a.startsWith("--exclude=")).sort(), ["./agents", "./credentials", "./openclaw.json"]);
  assert.deepEqual(conferir, ["-tzf", r.arquivo + ".parcial"]);
});

test("tar que falha não deixa arquivo com o nome final nem pela metade, e o backup anterior fica", async () => {
  const c = cenario();
  writeFileSync(join(c.destino, "openclaw-2026-10-09.tgz"), "ontem");
  await assert.rejects(fazerBackup({ ...c, agora: AGORA, executar: tarFalso({ criar: 1 }).executar }), /^Error: tar saiu com código 1$/);
  assert.deepEqual(readdirSync(c.destino), ["openclaw-2026-10-09.tgz"]);
  await assert.rejects(fazerBackup({ ...c, agora: AGORA, executar: tarFalso({ listar: 1 }).executar }), /o arquivo gerado não abre/);
  await assert.rejects(fazerBackup({ ...c, agora: AGORA, executar: tarFalso({ entradas: "" }).executar }), /o arquivo gerado não abre/);
  assert.deepEqual(readdirSync(c.destino), ["openclaw-2026-10-09.tgz"]);
});

test("rodar duas vezes no mesmo dia troca o arquivo do dia", async () => {
  const c = cenario();
  await fazerBackup({ ...c, agora: AGORA, executar: tarFalso().executar });
  await fazerBackup({ ...c, agora: AGORA + 60_000, executar: tarFalso().executar });
  assert.deepEqual(readdirSync(c.destino), ["openclaw-2026-10-10.tgz"]);
});

test("guarda só as noites pedidas e não mexe no que não é backup deste perfil", async () => {
  const c = cenario();
  for (let d = 1; d <= 9; d++) writeFileSync(join(c.destino, `openclaw-2026-10-0${d}.tgz`), "x");
  writeFileSync(join(c.destino, "openclaw-outro-2026-01-01.tgz"), "x");
  writeFileSync(join(c.destino, "fotos.zip"), "x");
  const r = await fazerBackup({ ...c, manter: 3, agora: AGORA, executar: tarFalso().executar });
  assert.equal(r.removidos, 7);
  assert.deepEqual(readdirSync(c.destino).sort(), ["fotos.zip", "openclaw-2026-10-08.tgz", "openclaw-2026-10-09.tgz", "openclaw-2026-10-10.tgz", "openclaw-outro-2026-01-01.tgz"]);
  assert.deepEqual(listarBackups(c.destino, "")[0], "openclaw-2026-10-10.tgz");
});

test("backup que falha não apaga os antigos", async () => {
  const c = cenario();
  for (let d = 1; d <= 5; d++) writeFileSync(join(c.destino, `openclaw-2026-10-0${d}.tgz`), "x");
  await assert.rejects(fazerBackup({ ...c, manter: 2, agora: AGORA, executar: tarFalso({ criar: 2 }).executar }));
  assert.equal(readdirSync(c.destino).length, 5);
});

test("recusa destino que não existe, dentro do repositório ou dentro do estado, sem chamar o tar", async () => {
  const c = cenario();
  const tar = tarFalso();
  const tentar = (extra) => fazerBackup({ ...c, agora: AGORA, executar: tar.executar, ...extra });
  await assert.rejects(tentar({ destino: join(c.base, "sumiu") }), /destino do backup não existe ou não é pasta/);
  assert.equal(existsSync(join(c.base, "sumiu")), false);
  mkdirSync(join(c.raiz, "backups"));
  await assert.rejects(tentar({ destino: join(c.raiz, "backups") }), /dentro do repositório/);
  await assert.rejects(tentar({ destino: join(c.estado, "agents") }), /dentro da pasta de estado/);
  await assert.rejects(tentar({ estado: join(c.base, "nao-ha") }), /pasta de estado do OpenClaw não existe/);
  assert.deepEqual(tar.chamadas, []);
});

test("config vem do ambiente: sem destino é null, sem perfil é ~/.openclaw, retenção inválida volta ao padrão", async () => {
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

test("com BRAIN_PERFIL, a pasta e o nome do arquivo levam o perfil e não pegam os backups do padrão", async () => {
  const c = cenario();
  writeFileSync(join(c.destino, "openclaw-2026-10-09.tgz"), "padrao");
  const r = await fazerBackup({ ...c, perfil: "teste", agora: AGORA, executar: tarFalso().executar });
  assert.equal(r.arquivo, join(c.destino, "openclaw-teste-2026-10-10.tgz"));
  assert.deepEqual(listarBackups(c.destino, "teste"), ["openclaw-teste-2026-10-10.tgz"]);
  assert.deepEqual(listarBackups(c.destino, ""), ["openclaw-2026-10-09.tgz"]);
  assert.equal(configDoBackup({ BACKUP_DESTINO: c.destino, BRAIN_PERFIL: "teste" }, "/casa").estado, join("/casa", ".openclaw-teste"));
});

test("ultimoBackup devolve a hora do arquivo mais novo, ou null", async () => {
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
  const r = await rodadaDoBackup({ raiz: c.raiz, ambiente, casa: c.base, plataforma: "darwin", agora: AGORA, executar: tarFalso({ criar: 1 }).executar, enviar });
  assert.deepEqual(r, { status: "falhou", causa: "tar saiu com código 1", email: "enviado" });
  assert.equal(emails[0].assunto, "[brain] backup noturno falhou: tar saiu com código 1");
  assert.doesNotMatch(emails[0].texto, /SEGREDO|destino[\\/]|openclaw-\d{4}-/);
  const de_novo = await rodadaDoBackup({ raiz: c.raiz, ambiente, casa: c.base, plataforma: "darwin", agora: AGORA + 60_000, executar: tarFalso({ criar: 1 }).executar, enviar });
  assert.equal(de_novo.email, "repetido");
  assert.equal(emails.length, 1);
});

test("a rodada sem BACKUP_DESTINO não faz nada, e a que dá certo não manda email", async () => {
  const c = cenario();
  const emails = [];
  const enviar = async (m) => emails.push(m);
  assert.deepEqual(await rodadaDoBackup({ raiz: c.raiz, ambiente: {}, casa: c.base, enviar }), { status: "sem-destino" });
  const r = await rodadaDoBackup({ raiz: c.raiz, ambiente: { BACKUP_DESTINO: c.destino }, casa: c.base, plataforma: "darwin", agora: AGORA, executar: tarFalso().executar, enviar });
  assert.equal(r.status, "ok");
  assert.deepEqual(emails, []);
});

test("com BACKUP_S3_* a rodada sobe o arquivo; nuvem que recusa vira email próprio e o backup local fica", async () => {
  const c = cenario();
  const ambiente = { BACKUP_DESTINO: c.destino, BACKUP_CHAVE: chaveNova(), BACKUP_S3_ENDPOINT: "https://s3.exemplo", BACKUP_S3_BUCKET: "brain-backup", BACKUP_S3_CHAVE: "k", BACKUP_S3_SEGREDO: "SEGREDO-S3" };
  const subidos = new Map();
  const buscar = async (url, op) => {
    const chave = new URL(url).pathname.split("/").slice(2).join("/");
    if (op.method === "PUT") { subidos.set(chave, op.body.length); return new Response("", { status: 200 }); }
    if (op.method === "HEAD") return new Response(null, { status: 200, headers: { "content-length": String(subidos.get(chave)) } });
    return new Response("<ListBucketResult></ListBucketResult>", { status: 200 });
  };
  const emails = [];
  const enviar = async (m) => emails.push(m);
  const r = await rodadaDoBackup({ raiz: c.raiz, ambiente, casa: c.base, plataforma: "darwin", agora: AGORA, executar: tarFalso().executar, enviar, buscar });
  assert.equal(r.status, "ok");
  assert.equal(r.nuvem, "enviado");
  assert.deepEqual([...subidos.keys()], ["openclaw-2026-10-10.tgz.gbb"]);
  assert.deepEqual(emails, []);

  const recusa = async () => new Response("<Error><Message>SEGREDO-S3</Message></Error>", { status: 403 });
  const f = await rodadaDoBackup({ raiz: c.raiz, ambiente, casa: c.base, plataforma: "darwin", agora: AGORA, executar: tarFalso().executar, enviar, buscar: recusa });
  assert.equal(f.status, "ok");
  assert.deepEqual([f.nuvem, f.causaNuvem, f.emailNuvem], ["falhou", "envio para a nuvem recusado (HTTP 403)", "enviado"]);
  assert.ok(existsSync(join(c.destino, "openclaw-2026-10-10.tgz.gbb")));
  assert.equal(emails[0].assunto, "[brain] cópia do backup na nuvem falhou: envio para a nuvem recusado (HTTP 403)");
  assert.doesNotMatch(emails[0].texto, /SEGREDO/);
});

test("com o tar do sistema: o arquivo abre e traz a credencial, sem cache", async () => {
  const c = cenario();
  writeFileSync(join(c.estado, "cache", "grande.bin"), "lixo");
  const r = await fazerBackup({ ...c, agora: AGORA });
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

test("node_modules de plugin e cópias de atualização ficam de fora; bancos, credenciais e creds.json.bak entram", async () => {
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
  const r = await fazerBackup({ ...c, agora: AGORA });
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

test("com o banco, o dump entra no mesmo arquivo e a pasta temporária some; dump que falha vira falha do backup", async () => {
  const c = cenario();
  const tar = tarFalso();
  let pasta;
  const despejar = () => (pasta = despejarBanco({ rodar: () => ({ status: 0, stdout: Buffer.from("PGDMP") }) }));
  await fazerBackup({ ...c, agora: AGORA, executar: tar.executar, despejar });
  assert.deepEqual(tar.chamadas[0].slice(-3), ["-C", pasta, NOME_DUMP]);
  assert.equal(existsSync(pasta), false);
  const ruim = () => despejarBanco({ rodar: () => ({ status: 1, stdout: Buffer.alloc(0) }) });
  await assert.rejects(fazerBackup({ ...c, agora: AGORA + DIA, executar: tar.executar, despejar: ruim }), /^Error: pg_dump do banco saiu com código 1$/);
  assert.deepEqual(readdirSync(c.destino), ["openclaw-2026-10-10.tgz"]);
});

const tarReal = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
const listaDo = (arquivo) => execFileSync(tarReal, ["-tzf", arquivo], { encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
const chaveNova = () => randomBytes(32).toString("base64");

// Tudo o que a VPS precisa para renascer: .env, estado/, logins do Claude e do gh, perfil do navegador. Casa de mentira.
function comSegredos(c) {
  writeFileSync(join(c.raiz, ".env"), "TELEGRAM_BOT_TOKEN=SEGREDO-ENV");
  mkdirSync(join(c.raiz, "estado", "conexoes"), { recursive: true });
  writeFileSync(join(c.raiz, "estado", "conexoes", "navegador.json"), "SEGREDO-ESTADO");
  mkdirSync(join(c.casa, ".claude"), { recursive: true });
  writeFileSync(join(c.casa, ".claude", ".credentials.json"), "SEGREDO-CLAUDE");
  writeFileSync(join(c.casa, ".claude", "historico.jsonl"), "NAO-ENTRA");
  mkdirSync(join(c.casa, ".config", "gh"), { recursive: true });
  writeFileSync(join(c.casa, ".config", "gh", "hosts.yml"), "SEGREDO-GH");
  const nav = join(c.casa, ".local", "share", "brain", "navegador");
  mkdirSync(join(nav, "Default", "Cache"), { recursive: true });
  mkdirSync(join(nav, "Default", "Code Cache"), { recursive: true });
  mkdirSync(join(nav, "GPUCache"), { recursive: true });
  writeFileSync(join(nav, "Default", "Cookies"), "SEGREDO-COOKIES");
  writeFileSync(join(nav, "Default", "Cache", "lixo"), "lixo");
  writeFileSync(join(nav, "Default", "Code Cache", "lixo"), "lixo");
  writeFileSync(join(nav, "GPUCache", "lixo"), "lixo");
  symlinkSync("maquina-123", join(nav, "SingletonLock")); // o Chromium aberto na hora do backup
  return nav;
}

test("o backup leva .env, estado/, logins do Claude e do gh e o perfil do navegador (sem cache); o resto da casa fica", async () => {
  const c = cenario();
  const nav = comSegredos(c);
  const r = await fazerBackup({ ...c, navegador: nav, agora: AGORA });
  const lista = listaDo(r.arquivo).map((n) => n.replace(/^\.\//, ""));
  assert.ok(lista.includes(".env"));
  assert.ok(lista.some((n) => n.startsWith("estado/conexoes/navegador.json")));
  assert.ok(lista.includes(".claude/.credentials.json"));
  assert.ok(lista.includes(".config/gh/hosts.yml"));
  assert.ok(lista.includes(".local/share/brain/navegador/Default/Cookies"));
  assert.ok(!lista.some((n) => n.includes("Singleton")), "com a trava de outra máquina o Chromium restaurado não abre");
  assert.ok(lista.includes("credentials/creds.json"));
  assert.ok(!lista.some((n) => /historico/.test(n) || /Cache/.test(n)));
  // Volta inteira com o tar do sistema.
  const volta = join(c.base, "volta");
  mkdirSync(volta);
  execFileSync(tarReal, ["-xzf", r.arquivo, "-C", volta]);
  assert.equal(readFileSync(join(volta, ".env"), "utf8"), "TELEGRAM_BOT_TOKEN=SEGREDO-ENV");
  assert.equal(readFileSync(join(volta, ".config", "gh", "hosts.yml"), "utf8"), "SEGREDO-GH");
});

test("sem nada disso (nem .env, nem logins), o backup sai como antes", async () => {
  const c = cenario();
  const tar = tarFalso();
  await fazerBackup({ ...c, navegador: join(c.casa, "sumiu"), agora: AGORA, executar: tar.executar });
  assert.deepEqual(tar.chamadas[0].filter((a) => a === "-C").length, 1);
});

test("com chave: sobe só o .tgz.gbb, o .tgz claro some, nada do claro fica no disco e o conteúdo volta com a chave", async () => {
  const c = cenario();
  const nav = comSegredos(c);
  const chave = chaveNova();
  const r = await fazerBackup({ ...c, navegador: nav, chave, agora: AGORA });
  assert.equal(r.arquivo, join(c.destino, "openclaw-2026-10-10.tgz.gbb"));
  assert.deepEqual(readdirSync(c.destino), ["openclaw-2026-10-10.tgz.gbb"]);
  if (process.platform !== "win32") assert.equal(statSync(r.arquivo).mode & 0o777, 0o600);
  const bruto = readFileSync(r.arquivo);
  assert.equal(bruto.subarray(0, 4).toString(), "GBB1");
  assert.ok(!bruto.includes("SEGREDO"));
  const claro = join(c.base, "volta.tgz");
  await decifrar(r.arquivo, claro, chave);
  assert.ok(listaDo(claro).some((n) => n.endsWith(".env")));
});

test("retenção e listagem reconhecem .tgz.gbb junto do .tgz antigo", async () => {
  const c = cenario();
  for (const d of ["01", "02"]) writeFileSync(join(c.destino, `openclaw-2026-10-${d}.tgz`), "x");
  for (const d of ["03", "04", "05"]) writeFileSync(join(c.destino, `openclaw-2026-10-${d}.tgz.gbb`), "x");
  assert.deepEqual(listarBackups(c.destino, ""), ["openclaw-2026-10-05.tgz.gbb", "openclaw-2026-10-04.tgz.gbb", "openclaw-2026-10-03.tgz.gbb", "openclaw-2026-10-02.tgz", "openclaw-2026-10-01.tgz"]);
  const r = await fazerBackup({ ...c, manter: 2, chave: chaveNova(), agora: AGORA, executar: tarFalso().executar });
  assert.equal(r.removidos, 4);
  assert.deepEqual(readdirSync(c.destino).sort(), ["openclaw-2026-10-05.tgz.gbb", "openclaw-2026-10-10.tgz.gbb"]);
  assert.equal(ultimoBackup(c.destino, "") > 0, true);
});

test("sem chave na VPS (linux) falha com BACKUP_CHAVE ausente, sem chamar o tar; chave de tamanho errado também falha", async () => {
  const c = cenario();
  const tar = tarFalso();
  await assert.rejects(fazerBackup({ ...c, plataforma: "linux", agora: AGORA, executar: tar.executar }), /^Error: BACKUP_CHAVE ausente$/);
  await assert.rejects(fazerBackup({ ...c, chave: Buffer.alloc(8).toString("base64"), agora: AGORA, executar: tar.executar }), /BACKUP_CHAVE inválida/);
  assert.deepEqual(tar.chamadas, []);
  assert.deepEqual(readdirSync(c.destino), []);
  // Fora da VPS, sem chave, o .tgz claro continua valendo.
  const ok = await fazerBackup({ ...c, plataforma: "darwin", agora: AGORA, executar: tar.executar });
  assert.ok(ok.arquivo.endsWith(".tgz"));
});

test("a rodada lê BACKUP_CHAVE e BRAIN_NAVEGADOR do ambiente; sem a chave na VPS alerta por email sem vazar a chave", async () => {
  const c = cenario();
  comSegredos(c);
  const chave = chaveNova();
  const emails = [];
  const enviar = async (m) => emails.push(m);
  const base = { raiz: c.raiz, casa: c.casa, tmp: c.tmp, plataforma: "darwin", agora: AGORA, enviar };
  const ok = await rodadaDoBackup({ ...base, ambiente: { BACKUP_DESTINO: c.destino, BACKUP_CHAVE: chave, BRAIN_NAVEGADOR: "perfil" } });
  assert.equal(ok.status, "ok");
  const claro = join(c.base, "volta.tgz");
  await decifrar(ok.arquivo, claro, chave);
  assert.ok(listaDo(claro).some((n) => n.includes("share/brain/navegador/Default/Cookies")));
  const sem = await rodadaDoBackup({ ...base, plataforma: "linux", agora: AGORA + DIA, ambiente: { BACKUP_DESTINO: c.destino } });
  assert.deepEqual([sem.status, sem.causa], ["falhou", "BACKUP_CHAVE ausente"]);
  assert.equal(emails[0].assunto, "[brain] backup noturno falhou: BACKUP_CHAVE ausente");
  assert.ok(!emails[0].texto.includes(chave));
  // No container o navegador é um só, o do serviço, em outra pasta.
  const doServico = join(c.casa, ".local", "share", "brain", "navegador-claude-code", "Default");
  mkdirSync(doServico, { recursive: true });
  writeFileSync(join(doServico, "Cookies"), "SEGREDO-COOKIES");
  const servico = await rodadaDoBackup({ ...base, agora: AGORA + 3 * DIA, ambiente: { BACKUP_DESTINO: c.destino, BACKUP_CHAVE: chave, BRAIN_NAVEGADOR: "servico" } });
  const claro3 = join(c.base, "volta3.tgz");
  await decifrar(servico.arquivo, claro3, chave);
  assert.ok(listaDo(claro3).includes(".local/share/brain/navegador-claude-code/Default/Cookies"));
  // Sem BRAIN_NAVEGADOR=perfil o perfil não entra.
  const semNav = await rodadaDoBackup({ ...base, agora: AGORA + 2 * DIA, ambiente: { BACKUP_DESTINO: c.destino, BACKUP_CHAVE: chave } });
  const claro2 = join(c.base, "volta2.tgz");
  await decifrar(semNav.arquivo, claro2, chave);
  assert.ok(!listaDo(claro2).some((n) => n.includes("share/brain/navegador")));
});

test("com chave e nuvem, o que sobe é o .tgz.gbb", async () => {
  const c = cenario();
  const ambiente = { BACKUP_DESTINO: c.destino, BACKUP_CHAVE: chaveNova(), BACKUP_S3_ENDPOINT: "https://conta.r2.cloudflarestorage.com", BACKUP_S3_BUCKET: "brain-backup", BACKUP_S3_CHAVE: "k", BACKUP_S3_SEGREDO: "s" };
  const subidos = new Map();
  const buscar = async (url, op) => {
    const chave = new URL(url).pathname.split("/").slice(2).join("/");
    if (op.method === "PUT") { subidos.set(chave, op.body.length); return new Response("", { status: 200 }); }
    if (op.method === "HEAD") return new Response(null, { status: 200, headers: { "content-length": String(subidos.get(chave)) } });
    return new Response("<ListBucketResult></ListBucketResult>", { status: 200 });
  };
  const r = await rodadaDoBackup({ raiz: c.raiz, ambiente, casa: c.casa, tmp: c.tmp, plataforma: "darwin", agora: AGORA, enviar: async () => {}, buscar });
  assert.equal(r.nuvem, "enviado");
  assert.deepEqual([...subidos.keys()], ["openclaw-2026-10-10.tgz.gbb"]);
});

test("restaurar: decifra e extrai numa pasta vazia; recusa pasta com conteúdo, chave errada e arquivo sumido", async () => {
  const c = cenario();
  comSegredos(c);
  const chave = chaveNova();
  const r = await fazerBackup({ ...c, chave, agora: AGORA });
  const pasta = join(c.base, "renascer");
  const feito = await restaurarBackup({ arquivo: r.arquivo, pasta, chave });
  assert.ok(feito.entradas > 0);
  assert.equal(readFileSync(join(pasta, ".env"), "utf8"), "TELEGRAM_BOT_TOKEN=SEGREDO-ENV");
  assert.equal(readFileSync(join(pasta, "credentials", "creds.json"), "utf8"), "SEGREDO-DO-WHATSAPP");
  assert.deepEqual(readdirSync(c.destino), ["openclaw-2026-10-10.tgz.gbb"]);
  assert.deepEqual(readdirSync(c.base).filter((n) => n.startsWith(".restaurar")), []);
  // pasta com conteúdo: recusa sem tocar em nada
  await assert.rejects(restaurarBackup({ arquivo: r.arquivo, pasta, chave }), /pasta de destino não está vazia/);
  // pasta vazia existente vale; chave errada deixa a pasta vazia
  const vazia = join(c.base, "vazia");
  mkdirSync(vazia);
  await assert.rejects(restaurarBackup({ arquivo: r.arquivo, pasta: vazia, chave: chaveNova() }), /chave errada ou arquivo corrompido/);
  assert.deepEqual(readdirSync(vazia), []);
  await assert.rejects(restaurarBackup({ arquivo: join(c.base, "nao-ha.gbb"), pasta: vazia, chave }), /arquivo de backup não existe/);
  await assert.rejects(restaurarBackup({ arquivo: r.arquivo, pasta: vazia, chave: undefined }), /BACKUP_CHAVE/);
});

test("o claro com chave é montado no tmp (não no destino), some no fim, e o tmp velho de uma noite que morreu é varrido", async () => {
  const c = cenario();
  const velho = join(c.tmp, "brain-claro-velho");
  const novo = join(c.tmp, "brain-claro-novo");
  const alheio = join(c.tmp, "outra-coisa");
  for (const d of [velho, novo, alheio]) { mkdirSync(d); writeFileSync(join(d, "backup.tgz"), "CLARO"); }
  utimesSync(velho, new Date(AGORA - 2 * DIA), new Date(AGORA - 2 * DIA));
  utimesSync(alheio, new Date(AGORA - 2 * DIA), new Date(AGORA - 2 * DIA));
  utimesSync(novo, new Date(AGORA - 60_000), new Date(AGORA - 60_000));
  const vistos = [];
  const tar = tarFalso();
  const executar = (args) => { if (args[0] === "-czf") vistos.push(args[1]); return tar.executar(args); };
  await fazerBackup({ ...c, chave: chaveNova(), agora: AGORA, executar });
  assert.ok(vistos[0].startsWith(c.tmp + "/") || vistos[0].startsWith(c.tmp + "\\"));
  assert.deepEqual(readdirSync(c.destino), ["openclaw-2026-10-10.tgz.gbb"]);
  assert.deepEqual(readdirSync(c.tmp).sort(), ["brain-claro-novo", "outra-coisa"]);
  // falha no tar também apaga o claro
  await assert.rejects(fazerBackup({ ...c, chave: chaveNova(), agora: AGORA + 60_000, executar: tarFalso({ criar: 1 }).executar }), /tar saiu/);
  assert.deepEqual(readdirSync(c.tmp).sort(), ["brain-claro-novo", "outra-coisa"]);
});

test("no linux o tar com arquivo mudando (status 1) vale, com os avisos desligados; no darwin continua estrito; status 2 falha sempre", async () => {
  const c = cenario();
  const linux = tarFalso({ criar: 1 });
  const r = await fazerBackup({ ...c, plataforma: "linux", chave: chaveNova(), agora: AGORA, executar: linux.executar });
  assert.ok(r.arquivo.endsWith(".tgz.gbb"));
  assert.ok(linux.chamadas[0].includes("--warning=no-file-changed") && linux.chamadas[0].includes("--warning=no-file-removed"));
  assert.deepEqual(linux.chamadas[1][0], "-tzf");
  const darwin = tarFalso({ criar: 1 });
  await assert.rejects(fazerBackup({ ...c, plataforma: "darwin", agora: AGORA + DIA, executar: darwin.executar }), /^Error: tar saiu com código 1$/);
  assert.ok(!darwin.chamadas[0].some((a) => a.startsWith("--warning")));
  await assert.rejects(fazerBackup({ ...c, plataforma: "linux", chave: chaveNova(), agora: AGORA + 2 * DIA, executar: tarFalso({ criar: 2 }).executar }), /^Error: tar saiu com código 2$/);
  // a conferência do arquivo continua valendo no linux
  await assert.rejects(fazerBackup({ ...c, plataforma: "linux", chave: chaveNova(), agora: AGORA + 3 * DIA, executar: tarFalso({ criar: 1, listar: 1 }).executar }), /o arquivo gerado não abre/);
});

test("nunca sobe arquivo sem cifra para a nuvem: sem .gbb vira falha com alerta e nada é enviado", async () => {
  const c = cenario();
  const ambiente = { BACKUP_DESTINO: c.destino, BACKUP_S3_ENDPOINT: "https://conta.r2.cloudflarestorage.com", BACKUP_S3_BUCKET: "b", BACKUP_S3_CHAVE: "k", BACKUP_S3_SEGREDO: "s" };
  const pedidos = [];
  const buscar = async (url, op) => { pedidos.push(op.method); return new Response("", { status: 200 }); };
  const emails = [];
  const r = await rodadaDoBackup({ raiz: c.raiz, ambiente, casa: c.casa, tmp: c.tmp, plataforma: "darwin", agora: AGORA, executar: tarFalso().executar, enviar: async (m) => emails.push(m), buscar });
  assert.equal(r.status, "ok");
  assert.deepEqual([r.nuvem, r.causaNuvem, r.emailNuvem], ["falhou", "BACKUP_CHAVE ausente", "enviado"]);
  assert.deepEqual(pedidos, []);
  assert.ok(existsSync(join(c.destino, "openclaw-2026-10-10.tgz")));
  assert.equal(emails[0].assunto, "[brain] cópia do backup na nuvem falhou: BACKUP_CHAVE ausente");
});

test("sem chave o .tgz claro nasce 0600 (o tar do sistema respeita o arquivo já criado)", async () => {
  if (process.platform === "win32") return;
  const c = cenario();
  const antes = process.umask(0o022);
  try {
    const r = await fazerBackup({ ...c, agora: AGORA });
    assert.equal(statSync(r.arquivo).mode & 0o777, 0o600);
  } finally { process.umask(antes); }
});

test("gravar o .tgz.gbb do dia apaga o .tgz claro do mesmo dia que sobrou", async () => {
  const c = cenario();
  writeFileSync(join(c.destino, "openclaw-2026-10-10.tgz"), "CLARO-DE-ANTES");
  writeFileSync(join(c.destino, "openclaw-2026-10-09.tgz"), "ontem");
  await fazerBackup({ ...c, chave: chaveNova(), agora: AGORA, executar: tarFalso().executar });
  assert.deepEqual(readdirSync(c.destino).sort(), ["openclaw-2026-10-09.tgz", "openclaw-2026-10-10.tgz.gbb"]);
});

test("restaurar: extração que falha não deixa a pasta que ela criou; pasta vazia que já existia fica", async () => {
  const c = cenario();
  const chave = chaveNova();
  const r = await fazerBackup({ ...c, chave, agora: AGORA, executar: tarFalso().executar });
  const nova = join(c.base, "nova");
  const ruim = (args) => ({ status: args[0] === "-xzf" ? 2 : 0, stdout: "./a\n" });
  await assert.rejects(restaurarBackup({ arquivo: r.arquivo, pasta: nova, chave, executar: ruim }), /^Error: tar saiu com código 2$/);
  assert.equal(existsSync(nova), false);
  const vazia = join(c.base, "vazia");
  mkdirSync(vazia);
  await assert.rejects(restaurarBackup({ arquivo: r.arquivo, pasta: vazia, chave, executar: ruim }), /tar saiu com código 2/);
  assert.ok(existsSync(vazia));
  const listaRuim = (args) => ({ status: args[0] === "-tzf" ? 1 : 0, stdout: "" });
  await assert.rejects(restaurarBackup({ arquivo: r.arquivo, pasta: nova, chave, executar: listaRuim }), /o arquivo restaurado não abre/);
  assert.equal(existsSync(nova), false);
});

test("o dump e o .tgz claro ficam na home, fora do /tmp que o sandbox do Claude Code lê e fora do que o backup empacota", () => {
  const casa = mkdtempSync(join(tmpdir(), "casa-"));
  const pasta = pastaTemporaria(casa);
  assert.equal(pasta.replace(/[\\/]+/g, "/"), join(casa, ".cache", "brain-backup").replace(/[\\/]+/g, "/"));
  assert.ok(existsSync(pasta), "criada");
  let pedido = null;
  const dump = despejarBanco({ tmp: pasta, rodar: (args) => { pedido = args; return { status: 0, stdout: Buffer.from("x") }; } });
  // As conversas do WhatsApp pessoal nunca entram no backup, só a estrutura das tabelas.
  assert.ok(pedido.includes("--exclude-table-data=whatsapp_pessoal_*"));
  assert.ok(dump.replace(/[\\/]+/g, "/").startsWith(pasta.replace(/[\\/]+/g, "/") + "/"), "o dump nasce na pasta da casa");
});

test("leva o login de cada conta do Claude em ~/.claude-contas, e só o .credentials.json", async () => {
  const { mkdtempSync: temp, mkdirSync: pasta, writeFileSync: escrever } = await import("node:fs");
  const { tmpdir: tmp } = await import("node:os");
  const { join: junto } = await import("node:path");
  const casa = temp(junto(tmp(), "casa-contas-")), raiz = temp(junto(tmp(), "raiz-contas-"));
  pasta(junto(casa, ".claude"), { recursive: true });
  escrever(junto(casa, ".claude", ".credentials.json"), "{}");
  pasta(junto(casa, ".claude-contas", "trabalho", "projects"), { recursive: true });
  escrever(junto(casa, ".claude-contas", "trabalho", ".credentials.json"), "{}");
  pasta(junto(casa, ".claude-contas", "sem-login"), { recursive: true });
  const args = extrasDoBackup({ raiz, casa });
  const caminhos = args.filter((_, i) => i % 3 === 2);
  assert.ok(caminhos.includes(junto(".claude", ".credentials.json")));
  assert.ok(caminhos.includes(junto(".claude-contas", "trabalho", ".credentials.json")));
  assert.ok(!caminhos.some((c) => c.includes("sem-login")));
  assert.ok(!caminhos.some((c) => c.includes("projects")));
});

test("no Docker o dump sai pela URL, com a senha no ambiente e nunca nos argumentos", () => {
  let args, env;
  const pasta = despejarPorUrl({ url: "postgres://brain:se%40gredo@banco:5432/brain", tmp: mkdtempSync(join(tmpdir(), "url-")), rodar: (a, e) => { args = a; env = e; return { status: 0, stdout: Buffer.from("PGDMP") }; } });
  assert.equal(readFileSync(join(pasta, NOME_DUMP), "utf8"), "PGDMP");
  assert.deepEqual(args.slice(0, 8), ["-h", "banco", "-p", "5432", "-U", "brain", "-d", "brain"]);
  assert.ok(args.includes("--exclude-table-data=whatsapp_pessoal_*"));
  assert.equal(env.PGPASSWORD, "se@gredo");
  assert.ok(!args.join(" ").includes("gredo"));
  assert.throws(() => despejarPorUrl({ url: "postgres://brain:x@banco/brain", rodar: () => ({ status: 1, stdout: Buffer.alloc(0) }) }), /pg_dump/);
});

test("no Docker o workspace vai inteiro: ele não tem cópia no GitHub", async () => {
  const c = cenario(), chave = randomBytes(32).toString("base64");
  writeFileSync(join(c.raiz, "MEMORY.md"), "a memória");
  writeFileSync(join(c.raiz, ".env"), "A=1\n");
  assert.deepEqual(extrasDoBackup({ raiz: c.raiz, casa: c.casa, workspaceInteiro: true }).slice(0, 3), ["-C", c.base, "repo"]);
  const ambiente = { BACKUP_DESTINO: c.destino, BACKUP_CHAVE: chave, BRAIN_SUPERVISOR: "docker" };
  const r = await rodadaDoBackup({ raiz: c.raiz, ambiente, casa: c.casa, tmp: c.tmp, agora: AGORA, enviar: async () => {} });
  assert.equal(r.status, "ok");
  const volta = join(c.base, "volta");
  await restaurarBackup({ arquivo: r.arquivo, pasta: volta, chave });
  assert.equal(readFileSync(join(volta, "repo", "MEMORY.md"), "utf8"), "a memória");
  assert.ok(existsSync(join(volta, "repo", ".env")) && !existsSync(join(volta, ".env")), "uma vez só");
});

test("faltaBackupDeHoje: só depois das 2h30 de São Paulo e sem o arquivo do dia, para o PC que estava desligado", () => {
  const { destino } = cenario(), falta = (hora) => faltaBackupDeHoje({ destino, perfil: "", agora: Date.parse(`2026-10-10T${hora}:00-03:00`) });
  assert.equal(falta("02:29"), false);
  assert.equal(falta("02:30"), true);
  assert.equal(falta("19:00"), true);
  writeFileSync(join(destino, "openclaw-2026-10-09.tgz.gbb"), "x");
  assert.equal(falta("19:00"), true);
  writeFileSync(join(destino, "openclaw-2026-10-10.tgz.gbb"), "x");
  assert.equal(falta("19:00"), false);
});

test("o que os agentes guardam (privado/<pessoa>/agentes, fora do git) vai no backup e volta; o resto do privado, não", async () => {
  const c = cenario(), chave = chaveNova(), diario = join("privado", "ana", "agentes", "zelador", "diario");
  mkdirSync(join(c.raiz, diario), { recursive: true });
  writeFileSync(join(c.raiz, diario, "2026-10-10.md"), "arroz, 130 kcal");
  writeFileSync(join(c.raiz, "privado", "ana", "MEMORY.md"), "no git");
  const r = await fazerBackup({ raiz: c.raiz, estado: c.estado, destino: c.destino, agora: AGORA, chave, casa: c.base, tmp: c.base });
  const volta = join(c.base, "volta");
  await restaurarBackup({ arquivo: r.arquivo, pasta: volta, chave });
  assert.equal(readFileSync(join(volta, diario, "2026-10-10.md"), "utf8"), "arroz, 130 kcal");
  assert.equal(existsSync(join(volta, "privado", "ana", "MEMORY.md")), false);
});

// Outro processo escrevendo sem parar, como o gateway às 2h30. A soma dos pares é sempre zero: cópia rasgada não fecha a conta.
test("banco SQLite em uso: a cópia abre inteira na restauração, sem -wal nem -shm de outra hora, e o resto da pasta vai igual", async (t) => {
  const c = cenario(), chave = randomBytes(32).toString("base64");
  mkdirSync(join(c.estado, "state")); mkdirSync(join(c.raiz, "estado", "sub"), { recursive: true });
  const bancos = [join(c.estado, "state", "openclaw.sqlite"), join(c.raiz, "estado", "sub", "fila [1].db")];
  // Mesmo final de caminho noutra pasta: a exclusão do original não pode levar este junto.
  mkdirSync(join(c.estado, "agents", "estado", "sub"), { recursive: true });
  writeFileSync(join(c.estado, "agents", "estado", "sub", "fila [1].db"), "não é banco");
  writeFileSync(join(c.estado, "agents", "x-lock.sqlite"), Buffer.concat([Buffer.from("SQLite format 3\0"), Buffer.alloc(84)]));
  const escritor = spawn(process.execPath, ["--input-type=module", "-e", `
    import { DatabaseSync } from "node:sqlite";
    const dbs = process.argv.slice(1).map((a) => { const d = new DatabaseSync(a); d.exec("pragma journal_mode=wal; pragma wal_autocheckpoint=20; create table t (id integer primary key, v int, lixo text)"); return d; });
    for (let i = 1; ; i++) { if (i === 50) console.log("pronto"); for (const d of dbs) { d.exec("begin"); const q = d.prepare("insert into t (v, lixo) values (?, ?)"); q.run(i, "x".repeat(3000)); q.run(-i, "y".repeat(3000)); if (i % 7 === 0) d.exec("delete from t where abs(v) < " + (i - 300)); d.exec("commit"); } }`, ...bancos], { stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => escritor.kill("SIGKILL"));
  await once(escritor.stdout, "data");
  const r = await fazerBackup({ ...c, chave, agora: AGORA });
  escritor.kill("SIGKILL"); await once(escritor, "exit");
  assert.deepEqual(readdirSync(c.tmp), [], "a cópia temporária sai");
  const volta = join(c.base, "volta");
  await restaurarBackup({ arquivo: r.arquivo, pasta: volta, chave });
  const voltaram = [join(volta, "state", "openclaw.sqlite"), join(volta, "estado", "sub", "fila [1].db")];
  for (const arquivo of voltaram) {
    assert.deepEqual(["-wal", "-shm"].filter((f) => existsSync(arquivo + f)), []);
    const db = new DatabaseSync(arquivo);
    assert.equal(db.prepare("pragma integrity_check").get().integrity_check, "ok");
    assert.equal(db.prepare("select coalesce(sum(v), 0) s from t").get().s, 0);
    assert.ok(db.prepare("select count(*) n from t").get().n > 0);
    db.close();
  }
  assert.equal(readFileSync(join(volta, "agents", "estado", "sub", "fila [1].db"), "utf8"), "não é banco");
  assert.ok(existsSync(join(volta, "agents", "x-lock.sqlite")));
  assert.equal(readFileSync(join(volta, "credentials", "creds.json"), "utf8"), "SEGREDO-DO-WHATSAPP");
});

test("cópia do SQLite que falha derruba o backup com a causa e deixa o da véspera", async () => {
  const c = cenario();
  mkdirSync(join(c.estado, "state"));
  // Cabeçalho de banco e o resto quebrado: não abre.
  writeFileSync(join(c.estado, "state", "openclaw.sqlite"), Buffer.concat([Buffer.from("SQLite format 3\0"), Buffer.alloc(4080, 7)]));
  writeFileSync(join(c.destino, "openclaw-2026-10-09.tgz"), "ontem");
  await assert.rejects(fazerBackup({ ...c, agora: AGORA }), /^Error: um banco SQLite não pôde ser copiado$/);
  assert.deepEqual(readdirSync(c.destino), ["openclaw-2026-10-09.tgz"]);
  assert.deepEqual(readdirSync(c.tmp), []);
});

test("instalação local: um backup por dia em ~/Revy-backups, com chave própria e o workspace inteiro", async () => {
  const c = cenario(), agora = Date.parse("2026-10-10T12:00:00-03:00"), pedidos = [];
  mkdirSync(join(c.raiz, "config"), { recursive: true });
  const rodada = async ({ ambiente }) => { pedidos.push(ambiente); writeFileSync(join(ambiente.BACKUP_DESTINO, "openclaw-revy-2026-10-10.tgz.gbb"), "x"); return { status: "ok" }; };
  const rodar = (extra = {}) => backupLocal({ raiz: c.raiz, casa: c.casa, ambiente: {}, agora, rodada, ...extra });
  writeFileSync(join(c.raiz, "config", "cliente.json"), JSON.stringify({ perfil: "revy" }));
  assert.equal(await rodar(), null, "fora do modo local nada muda");
  writeFileSync(join(c.raiz, "config", "cliente.json"), JSON.stringify({ local: true, perfil: "revy" }));
  assert.equal(await rodar({ ambiente: { BRAIN_SUPERVISOR: "docker" } }), null, "o container tem o dele");
  assert.equal(await rodar({ agora: Date.parse("2026-10-10T01:00:00-03:00") }), null, "antes das 2h30");
  assert.equal((await rodar()).status, "ok");
  assert.equal(pedidos[0].BACKUP_DESTINO, join(c.casa, "Revy-backups"));
  assert.equal(pedidos[0].BRAIN_PERFIL, "revy");
  const chave = /^BACKUP_CHAVE=(.+)$/m.exec(readFileSync(join(c.raiz, ".env"), "utf8"))[1].replace(/^"|"$/g, "");
  assert.equal(chave, pedidos[0].BACKUP_CHAVE);
  assert.equal(Buffer.from(chave, "base64").length, 32);
  assert.match(readFileSync(join(c.casa, "Revy-backups", "LEIA-ME.txt"), "utf8"), /BACKUP_CHAVE/);
  assert.equal(await rodar(), null, "o de hoje já existe");
  assert.equal((await rodar({ agora: agora + DIA })).status, "ok");
  assert.equal(pedidos[1].BACKUP_CHAVE, chave, "a chave não muda");
});

test("instalação local: depois de uma falha só tenta de novo em 3 horas, e a pasta escolhida que sumiu não é criada", async () => {
  const c = cenario(), agora = Date.now() - (Date.now() % DIA) + DIA * 2 + 15 * 3600_000;
  mkdirSync(join(c.raiz, "config"), { recursive: true });
  writeFileSync(join(c.raiz, "config", "cliente.json"), JSON.stringify({ local: true, perfil: "revy" }));
  const some = join(c.base, "pendrive");
  writeFileSync(join(c.raiz, ".env"), `BACKUP_DESTINO=${some.replaceAll("\\", "/")}\n`);
  let vezes = 0;
  const rodar = (quando) => backupLocal({ raiz: c.raiz, casa: c.casa, ambiente: {}, agora: quando, rodada: async () => { vezes++; return { status: "falhou", causa: "x" }; } });
  assert.equal((await rodar(agora)).status, "falhou");
  utimesSync(join(c.raiz, "estado", "backup-falhou"), agora / 1000, agora / 1000);
  assert.equal(await rodar(agora + 15 * 60_000), null);
  assert.equal((await rodar(agora + 3 * 3600_000 + 1)).status, "falhou");
  assert.equal(vezes, 2);
  assert.equal(existsSync(some), false);
});
