import test from "node:test";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { abrir, bancoPreguicoso, FORA_DO_AR, MIGRACAO_FALHOU, migracoesPendentes, migrar, saude, urlDoBanco } from "./banco.mjs";
import { comandoDeParar, comandoDeSubir } from "./banco-compose.mjs";
import { bancoDeTeste, semBanco, URL_TESTE } from "../testes/banco-teste.mjs";

test("URL: ambiente primeiro; senão só a linha BRAIN_DB_URL do .env", (t) => {
  const raiz = mkdtempSync(join(tmpdir(), "banco-")); t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  assert.equal(urlDoBanco({ raiz, env: {} }), null);
  writeFileSync(join(raiz, ".env"), 'OUTRA=x\r\nBRAIN_DB_URL="postgres://a@b/c"\r\n');
  assert.equal(urlDoBanco({ raiz, env: {} }), "postgres://a@b/c");
  assert.equal(urlDoBanco({ raiz, env: { BRAIN_DB_URL: " postgres://amb " } }), "postgres://amb");
});

test("sem URL e banco desligado respondem 503 com a frase fixa", async () => {
  assert.throws(() => abrir(null), (e) => e.status === 503);
  const banco = abrir("postgres://brain:x@127.0.0.1:1/brain");
  await assert.rejects(banco.consultar("select 1"), (e) => e.status === 503 && e.message === FORA_DO_AR);
  assert.equal(await saude(banco), false);
  await banco.fechar();
});

test("migrar aplica uma vez, em ordem, e a segunda rodada não faz nada", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t);
  const pasta = mkdtempSync(join(tmpdir(), "migr-")); t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  writeFileSync(join(pasta, "002-b.sql"), "insert into a values (2);");
  writeFileSync(join(pasta, "001-a.sql"), "create table a (n int);");
  writeFileSync(join(pasta, "leia-me.txt"), "ignorado");
  assert.deepEqual(await migrar(banco, pasta), ["001-a.sql", "002-b.sql"]);
  assert.deepEqual(await migrar(banco, pasta), []);
  assert.deepEqual((await banco.consultar("select n from a")).rows, [{ n: 2 }]);
  assert.equal(await saude(banco), true);
});

test("código anterior num banco com migração mais nova: abre e não aplica nada (é o que deixa o deploy voltar sozinho)", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t), novo = mkdtempSync(join(tmpdir(), "migracoes-")), velho = mkdtempSync(join(tmpdir(), "migracoes-"));
  t.after(() => { for (const p of [novo, velho]) rmSync(p, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); });
  for (const p of [novo, velho]) writeFileSync(join(p, "001-a.sql"), "create table a (n int);");
  writeFileSync(join(novo, "002-b.sql"), "alter table a add column m int;");
  await migrar(banco, novo);
  assert.deepEqual(await migrar(banco, velho), []);
  assert.deepEqual(await migracoesPendentes(banco, velho), []);
});

test("migração com erro não deixa nada pela metade", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t);
  const pasta = mkdtempSync(join(tmpdir(), "migr-")); t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  writeFileSync(join(pasta, "001-a.sql"), "create table a (n int);");
  writeFileSync(join(pasta, "002-b.sql"), "isto não é sql;");
  await assert.rejects(migrar(banco, pasta));
  assert.equal((await banco.consultar("select count(*)::int n from information_schema.tables where table_schema = current_schema() and table_name = 'a'")).rows[0].n, 0);
});

test("as migrações do repositório aplicam num schema vazio", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t);
  assert.ok((await migrar(banco)).includes("001-conversas.sql"));
});

// O gateway roda o plugin de uma cópia (~/.openclaw/tmp/plugin-captures) que leva os .mjs mas não
// os .sql: com `motor`, as migrações vêm do motor e não da pasta do arquivo (falha vista em 24 out 2026).
// Quem não passa `motor` vale pelo BRAIN_MOTOR: o Monitor esqueceu e, em 25 dez 2026, nenhuma resposta do gateway foi registrada.
test("bancoPreguicoso acha as migrações pelo motor quando o banco.mjs roda de uma cópia", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t);
  const raiz = join(import.meta.dirname, "..", "..");
  const copia = mkdtempSync(join(raiz, ".copia-plugin-")); t.after(() => rmSync(copia, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  copyFileSync(join(import.meta.dirname, "banco.mjs"), join(copia, "banco.mjs"));
  const { bancoPreguicoso } = await import(pathToFileURL(join(copia, "banco.mjs")).href);
  const env = { BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema };
  for (const opcoes of [{ motor: raiz, env }, { env: { ...env, BRAIN_MOTOR: raiz } }]) {
    const aberto = await bancoPreguicoso({ raiz, ...opcoes })();
    t.after(() => aberto.fechar());
    assert.ok((await aberto.consultar("select nome from migracoes")).rows.some((r) => r.nome === "001-conversas.sql"));
  }
  await assert.rejects(bancoPreguicoso({ raiz, env })(), { status: 503 });
});

// Sem `fixarProjeto` é o comando de sempre, o do servidor: nenhum -p.
test("subir: projeto do cliente.json no ambiente, .env do workspace, compose do motor", () => {
  const { args, env } = comandoDeSubir({ workspace: join("/w"), projeto: "gustavo-banco" });
  assert.deepEqual(env, { BRAIN_DB_PROJETO: "gustavo-banco" });
  assert.deepEqual(args.slice(0, 3), ["compose", "--env-file", join("/w", ".env")]);
  assert.equal(args[4], join(import.meta.dirname, "banco", "compose.yml"));
  assert.deepEqual(args.slice(5), ["up", "-d"]);
});

test("parar: stop por padrão, down -v só ao apagar o volume, com o projeto do cliente.json", () => {
  const subir = comandoDeSubir({ workspace: "/w", projeto: "p" });
  const { args, env } = comandoDeParar({ workspace: "/w", projeto: "p" });
  // O -p vence um COMPOSE_PROJECT_NAME do .env, que venceria o BRAIN_DB_PROJETO.
  const comProjeto = ["compose", "-p", "p", ...subir.args.slice(1, -2)];
  assert.deepEqual(args, [...comProjeto, "stop"]);
  assert.deepEqual(env, { BRAIN_DB_PROJETO: "p" });
  const apagar = comandoDeParar({ workspace: "/w", projeto: "p", apagarVolume: true });
  assert.deepEqual(apagar.args, [...comProjeto, "down", "-v"]);
  assert.deepEqual(comandoDeSubir({ workspace: "/w", projeto: "p", fixarProjeto: true }).args, [...comProjeto, "up", "-d"]);
  assert.deepEqual(apagar.env, { BRAIN_DB_PROJETO: "p" });
});

// 21/12/2026: um `npm test` com a BRAIN_DB_URL de produção no ambiente gravou conversas falsas no banco de verdade.
test("sob o runner de testes, a BRAIN_DB_URL herdada de produção não é usada nem o .env de uma raiz real", async (t) => {
  const BANCO = pathToFileURL(new URL("./banco.mjs", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")).href;
  const real = mkdtempSync(join(process.cwd(), ".raiz-real-")); t.after(() => rmSync(real, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  writeFileSync(join(real, ".env"), "BRAIN_DB_URL=postgres://prod:x@127.0.0.1:1/producao\n");
  const temp = mkdtempSync(join(tmpdir(), "banco-")); t.after(() => rmSync(temp, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  writeFileSync(join(temp, ".env"), "BRAIN_DB_URL=postgres://tmp:x@127.0.0.1:1/tmp\n");
  const ler = (env, raiz) => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e",
    `import { urlDoBanco } from ${JSON.stringify(BANCO)}; console.log(JSON.stringify(urlDoBanco({ raiz: ${JSON.stringify(raiz)} })))`],
  { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot ?? "", ...env }, encoding: "utf8" }));
  const PROD = "postgres://prod:x@127.0.0.1:1/producao";
  // Primeiro processo da corrida (sem a marca): a URL herdada some.
  assert.equal(ler({ NODE_TEST_CONTEXT: "child-v8", BRAIN_DB_URL: PROD }, join(temp, "nao-existe")), null);
  assert.equal(ler({ NODE_TEST_CONTEXT: "child-v8", BRAIN_DB_URL: PROD }, real), null);
  // A do banco de teste passa.
  assert.equal(ler({ NODE_TEST_CONTEXT: "child-v8", BRAIN_DB_URL: PROD, BRAIN_DB_URL_TESTE: PROD }, real), PROD);
  // Filho de um teste (já com a marca): a URL que o teste pôs de propósito vale.
  assert.equal(ler({ NODE_TEST_CONTEXT: "child-v8", BRAIN_TESTE_ISOLADO: "1", BRAIN_DB_URL: "postgres://x:y@127.0.0.1:1/z" }, real), "postgres://x:y@127.0.0.1:1/z");
  // .env: raiz temporária vale, raiz real não.
  assert.equal(ler({ NODE_TEST_CONTEXT: "child-v8" }, temp), "postgres://tmp:x@127.0.0.1:1/tmp");
  // Fora do runner (produção) nada muda.
  assert.equal(ler({ BRAIN_DB_URL: PROD }, real), PROD);
  assert.equal(ler({}, real), "postgres://prod:x@127.0.0.1:1/producao");
});

// Postgres que reinicia (57P01) no meio de uma transação: o cliente emprestado emite `error`, e sem ouvinte o processo inteiro caía.
test("conexão que cai no meio da transação vira erro 503 e não derruba o processo", { skip: semBanco }, () => {
  const BANCO = pathToFileURL(join(import.meta.dirname, "banco.mjs")).href;
  const filho = (meio) => execFileSync(process.execPath, ["--input-type=module", "-e", `
    import { abrir } from ${JSON.stringify(BANCO)};
    const b = abrir(process.env.BRAIN_DB_URL_TESTE), adm = abrir(process.env.BRAIN_DB_URL_TESTE);
    const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const r = await b.transacao(async (q) => {
      const pid = (await q("select pg_backend_pid() p")).rows[0].p;
      setTimeout(() => adm.consultar("select pg_terminate_backend($1)", [pid]).catch(() => {}), 50);
      ${meio}
    }).catch((e) => e.status);
    console.log(r, (await b.consultar("select 1 as n")).rows[0].n);
    await b.fechar(); await adm.fechar();`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  assert.equal(filho('await dormir(400); await q("select 1");'), "503 1", "entre duas consultas");
  assert.equal(filho('await q("select pg_sleep(5)");'), "503 1", "com a consulta rodando");
});

test("consulta presa numa tabela travada tem prazo e devolve a conexão; as outras tabelas voltam a responder", { skip: semBanco }, async (t) => {
  const dono = await bancoDeTeste(t);
  await dono.consultar("create table presa (n int)");
  const banco = abrir(URL_TESTE, { esquema: dono.esquema, prazoMs: 300 }); t.after(() => banco.fechar());
  let soltar;
  const trava = dono.transacao(async (q) => { await q("lock table presa in access exclusive mode"); await new Promise((ok) => { soltar = ok; }); });
  while (!soltar) await new Promise((ok) => setTimeout(ok, 5));
  const presas = await Promise.allSettled(Array.from({ length: 5 }, () => banco.consultar("select n from presa")));
  assert.ok(presas.every((p) => p.status === "rejected" && p.reason.status === 503));
  assert.equal((await banco.consultar("select 1 as n")).rows[0].n, 1);
  soltar(); await trava;
});

test("o prazo das consultas não vale para a migração", { skip: semBanco }, async (t) => {
  const dono = await bancoDeTeste(t);
  const banco = abrir(URL_TESTE, { esquema: dono.esquema, prazoMs: 300 }); t.after(() => banco.fechar());
  const pasta = mkdtempSync(join(tmpdir(), "migr-")); t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  writeFileSync(join(pasta, "001-a.sql"), "create table a (n int); select pg_sleep(1); insert into a values (1);");
  assert.deepEqual(await migrar(banco, pasta), ["001-a.sql"]);
  // A conexão volta ao pool com o prazo de sempre.
  await assert.rejects(banco.consultar("select pg_sleep(1)"), (e) => e.status === 503);
});

test("migração com erro não se passa por banco fora do ar: diz qual foi, no log e na frase", { skip: semBanco }, async (t) => {
  const dono = await bancoDeTeste(t);
  const pasta = mkdtempSync(join(tmpdir(), "migr-")); t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  writeFileSync(join(pasta, "001-boa.sql"), "create table boa (n int);");
  writeFileSync(join(pasta, "002-ruim.sql"), "alter table nao_existe add column x int;");
  const log = t.mock.method(console, "error", () => {});
  const usar = bancoPreguicoso({ env: { BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: dono.esquema }, pasta });
  for (let i = 0; i < 2; i++) await assert.rejects(usar(), (e) => e.status === 503 && e.message === MIGRACAO_FALHOU);
  assert.equal(log.mock.callCount(), 1, "a mesma falha vai ao log uma vez");
  assert.match(log.mock.calls[0].arguments.join(" "), /002-ruim\.sql.*nao_existe/);
  assert.equal(await saude(dono), true);
  assert.deepEqual(await migracoesPendentes(dono, pasta), ["001-boa.sql", "002-ruim.sql"]);
  writeFileSync(join(pasta, "002-ruim.sql"), "create table outra (n int);");
  const banco = await usar(); t.after(() => banco.fechar());
  assert.deepEqual(await migracoesPendentes(dono, pasta), []);
});

test("banco fora do ar segue com a frase de sempre", async () => {
  await assert.rejects(bancoPreguicoso({ env: { BRAIN_DB_URL: "postgres://brain:x@127.0.0.1:1/brain" } })(), (e) => e.status === 503 && e.message === FORA_DO_AR);
});
