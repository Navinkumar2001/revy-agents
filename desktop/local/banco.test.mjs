// Postgres embutido do modo B com os binários de verdade: sobe, atende, para limpo e se recupera de um app que caiu.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { argumentosDoInitdb, argumentosDeSubir, bancoEmbutido, pastaDosBinarios } from "./banco.mjs";

const BIN = pastaDosBinarios();
const SEM_BINARIOS = !existsSync(join(BIN, process.platform === "darwin" ? "pg_ctl" : "pg_ctl.exe")) ? "só no Windows, com @embedded-postgres/windows-x64, e no Mac, com recursos/" : false;
// No Mac do GitHub só o motor montado em recursos/ tem as dependências.
const REPO = join(import.meta.dirname, "..", "..");
const motor = existsSync(join(REPO, "node_modules", "pg")) ? REPO : join(import.meta.dirname, "..", "recursos", "motor");
const comPg = async () => (await import(pathToFileURL(createRequire(join(motor, "package.json")).resolve("pg")).href)).default;

test("initdb: UTF-8 com ICU em português, senha por arquivo e nunca na linha de comando", () => {
  const a = argumentosDoInitdb({ dados: "D:\\d", usuario: "brain", arquivoSenha: "D:\\s" });
  assert.deepEqual(a, ["-D", "D:\\d", "-U", "brain", "--pwfile=D:\\s", "-A", "scram-sha-256", "-E", "UTF8", "--locale-provider=icu", "--icu-locale=pt-BR", "--locale=C"]);
});

test("pg_ctl start: só 127.0.0.1, na porta dada, log em arquivo", () => {
  const a = argumentosDeSubir({ dados: "D:\\d", porta: 5555, log: "D:\\l", plataforma: "win32" });
  assert.deepEqual(a, ["start", "-D", "D:\\d", "-l", "D:\\l", "-o", "-p 5555 -c listen_addresses=127.0.0.1", "-w", "-t", "60"]);
});

async function consultar(porta, senha, sql) {
  const pg = await comPg();
  const c = new pg.Client({ connectionString: `postgres://brain:${senha}@127.0.0.1:${porta}/postgres` });
  await c.connect();
  try { return (await c.query(sql)).rows; } finally { await c.end(); }
}

const portaDeTeste = () => 55000 + Math.floor(Math.random() * 900);

test("sobe, atende, e o parar desliga limpo (checkpoint de desligamento, sem postmaster.pid)", { skip: SEM_BINARIOS, timeout: 120_000 }, async (t) => {
  const dados = join(mkdtempSync(join(tmpdir(), "banco-")), "pg");
  const porta = portaDeTeste();
  const banco = bancoEmbutido({ bin: BIN, dados, porta, senha: "s3nha-de-teste" });
  t.after(() => banco.parar()); // teste que falha no meio não deixa servidor de pé
  assert.equal(await banco.criarSeFalta(), true);
  assert.equal(await banco.criarSeFalta(), false);
  await banco.subir();
  assert.equal((await consultar(porta, "s3nha-de-teste", "select 1 as um"))[0].um, 1);
  // Uma conexão aberta não pode segurar o desligamento.
  const pg = await comPg();
  const presa = new pg.Client({ connectionString: `postgres://brain:s3nha-de-teste@127.0.0.1:${porta}/postgres` });
  presa.on("error", () => {});
  await presa.connect();
  const r = await banco.parar();
  assert.equal(r.modo, "fast");
  assert.equal(existsSync(join(dados, "postmaster.pid")), false);
  assert.match(readFileSync(banco.arquivoDeLog, "utf8"), /database system is shut down/);
  assert.equal(await banco.rodando(), false);
  assert.deepEqual(await banco.parar(), { modo: "parado" });
});

test("o app caiu com o banco de pé: o próximo subir para o antigo e sobe de novo, sem recuperação de crash", { skip: SEM_BINARIOS, timeout: 120_000 }, async (t) => {
  const dados = join(mkdtempSync(join(tmpdir(), "banco-")), "pg");
  const porta = portaDeTeste();
  const primeiro = bancoEmbutido({ bin: BIN, dados, porta, senha: "outra-senha-1" });
  t.after(() => primeiro.parar());
  await primeiro.criarSeFalta();
  await primeiro.subir();
  // Outro objeto (o app aberto de novo), outra porta: o banco que ficou de pé sai antes.
  const outraPorta = porta + 1;
  const segundo = bancoEmbutido({ bin: BIN, dados, porta: outraPorta, senha: "outra-senha-1" });
  assert.equal(await segundo.rodando(), true);
  await segundo.subir();
  assert.equal((await consultar(outraPorta, "outra-senha-1", "select 2 as dois"))[0].dois, 2);
  const log = readFileSync(segundo.arquivoDeLog, "utf8");
  assert.doesNotMatch(log, /was interrupted|automatic recovery/);
  assert.equal((await segundo.parar()).modo, "fast");
});
