// O Postgres do brain (Projects/2026-10-19-spec-banco-e-aprendizado.md): estado de operação que não é
// conhecimento da empresa. Sobe por ops/comum/banco/compose.yml, só em 127.0.0.1.
//
// A URL vem de BRAIN_DB_URL no ambiente ou, se faltar, só dessa linha do .env da raiz: o painel não
// carrega o .env inteiro de propósito, e nenhuma outra variável é lida daqui.
// Banco fora do ar vira erro com status 503 e frase fixa: quem chama mostra e não grava em outro lugar.
//
// Uso (com BRAIN_WORKSPACE apontando o workspace):
//   node ops/comum/banco.mjs subir      docker compose up -d com o projeto de config/cliente.json (projetoBanco)
//   node ops/comum/banco.mjs migrar     aplica as migrações pendentes
//   node ops/comum/banco.mjs saude      sai com 0 se o banco responde
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const PASTA = dirname(fileURLToPath(import.meta.url));
export const MIGRACOES = join(PASTA, "banco", "migracoes");
export const FORA_DO_AR = "Banco fora do ar. Avise o dono.";
export const MIGRACAO_FALHOU = "O banco não terminou de atualizar. Avise o dono.";
const SEM_URL = "Banco não configurado: falta BRAIN_DB_URL no .env.";
// Trava de migração entre processos (painel, timer e MCP sobem juntos).
const TRAVA = 4_207_190;

// Trava de teste: sob o runner do Node (NODE_TEST_CONTEXT) nenhum processo pode herdar o banco de verdade.
// Em 21/12/2026 um `npm test` rodou na VPS com BRAIN_DB_URL do painel no ambiente e gravou conversas falsas em produção.
// O primeiro processo da corrida (o que ainda não tem a marca) apaga a BRAIN_DB_URL herdada, a menos que seja a do banco de teste,
// e deixa a marca no ambiente: os filhos herdam a marca, então a URL que o teste põe de propósito no env deles vale.
// Testes que querem banco usam BRAIN_DB_URL_TESTE; URL passada em `env` explícito continua valendo.
export const naCorridaDeTestes = (env = process.env) => Boolean(env.NODE_TEST_CONTEXT);
if (naCorridaDeTestes() && !process.env.BRAIN_TESTE_ISOLADO) {
  process.env.BRAIN_TESTE_ISOLADO = "1";
  if (process.env.BRAIN_DB_URL?.trim() !== process.env.BRAIN_DB_URL_TESTE?.trim()) delete process.env.BRAIN_DB_URL;
}
// O .env da raiz também não vale nos testes, a não ser numa raiz temporária que o próprio teste criou.
const raizTemporaria = (raiz) => { const r = resolve(raiz).toLowerCase(), t = resolve(tmpdir()).toLowerCase(); return r === t || r.startsWith(t + (r.includes("\\") ? "\\" : "/")); };

// Sem `raiz`, só o ambiente: este arquivo não importa ops/comum/raizes.mjs porque o gateway o roda de uma cópia.
export function urlDoBanco({ raiz, env = process.env } = {}) {
  const doAmbiente = String(env.BRAIN_DB_URL ?? "").trim();
  if (doAmbiente) return doAmbiente;
  if (!raiz) return null;
  if (naCorridaDeTestes() && !raizTemporaria(raiz)) return null;
  const arquivo = join(raiz, ".env");
  if (!existsSync(arquivo)) return null;
  const linha = readFileSync(arquivo, "utf8").split(/\r?\n/).find((l) => l.startsWith("BRAIN_DB_URL="));
  const valor = linha?.slice("BRAIN_DB_URL=".length).trim().replace(/^["']|["']$/g, "");
  return valor || null;
}

// O pg só carrega quando há banco para abrir: quem importa este módulo só para o aviso, o painel ou a rotina sobe sem ele.
const pg = { get Pool() { return createRequire(import.meta.url)("pg").Pool; } };
const foraDoAr = (causa) => Object.assign(new Error(FORA_DO_AR, causa ? { cause: causa } : undefined), { status: 503 });
// Falha de conexão (recusada, sem rota, tempo, autenticação) é "fora do ar"; erro de SQL segue como é.
const deConexao = (e) => !e?.migracao && (["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EHOSTUNREACH", "57P01", "57P03", "28P01", "3D000"].includes(e?.code)
  || /timeout|Connection terminated|connect/i.test(String(e?.message ?? "")));

// Prazo de uma consulta: tabela travada ou banco congelado prendia as 5 conexões para sempre. Quem corta é o servidor
// (statement_timeout); PRAZO_FOLGA_MS depois, o cliente, para o servidor que nem responde. pg_dump e LISTEN têm conexão própria.
const PRAZO_MS = 30_000, PRAZO_FOLGA_MS = 5_000, SEM_PRAZO_MS = 2 ** 31 - 1;

// `esquema` isola os testes: cada um ganha o próprio search_path.
export function abrir(url, { esquema, prazoMs = PRAZO_MS } = {}) {
  if (!url) throw Object.assign(new Error(SEM_URL), { status: 503 });
  const pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 3000, idleTimeoutMillis: 10_000, keepAlive: true, statement_timeout: prazoMs, query_timeout: prazoMs + PRAZO_FOLGA_MS, ...(esquema && { options: `-c search_path=${esquema}` }) });
  // Conexão parada que cai (banco reiniciou) não pode derrubar o processo.
  pool.on("error", () => {});
  const consultar = async (sql, valores) => {
    try { return await pool.query(sql, valores); } catch (e) { throw deConexao(e) ? foraDoAr(e) : e; }
  };
  // Transação: `fazer` recebe um `q(sql, valores)` preso à mesma conexão. `semPrazo`: a migração, que pode levar minutos.
  const transacao = async (fazer, { semPrazo = false } = {}) => {
    let cliente, caiu = null;
    try { cliente = await pool.connect(); } catch (e) { throw deConexao(e) ? foraDoAr(e) : e; }
    // O pool só ouve a conexão parada: a emprestada que cai (banco reiniciou) sem ouvinte derrubaria o processo.
    const aoCair = (e) => { caiu = e; };
    cliente.on("error", aoCair);
    try {
      await cliente.query("begin");
      if (semPrazo) await cliente.query("set local statement_timeout = 0");
      const r = await fazer((sql, valores) => cliente.query(semPrazo ? { text: sql, values: valores, query_timeout: SEM_PRAZO_MS } : sql, valores));
      await cliente.query("commit");
      return r;
    } catch (e) {
      // Prazo do cliente vencido: a consulta ainda roda no servidor, e o rollback esperaria atrás dela. A conexão é descartada.
      if (e?.message === "Query read timeout") caiu ??= e;
      else await cliente.query("rollback").catch((x) => { caiu ??= x; });
      throw deConexao(e) ? foraDoAr(e) : e;
    } finally {
      // A que caiu sai do pool; só a boa perde o ouvinte (a morta ainda pode emitir outro erro).
      if (!caiu) cliente.off("error", aoCair);
      cliente.release(caiu ?? undefined);
    }
  };
  return { consultar, transacao, fechar: () => pool.end() };
}

const arquivosDe = (pasta) => readdirSync(pasta).filter((n) => /^\d{3}-[\w-]+\.sql$/.test(n)).sort();
// Aplica em ordem os NNN-nome.sql que faltam, todos numa transação só (um que falha desfaz os outros), e devolve os aplicados.
export async function migrar(banco, pasta = MIGRACOES) {
  const arquivos = arquivosDe(pasta);
  return banco.transacao(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [TRAVA]);
    await q("create table if not exists migracoes (nome text primary key, aplicada timestamptz not null default now())");
    const feitas = new Set((await q("select nome from migracoes")).rows.map((r) => r.nome));
    const novas = [];
    for (const nome of arquivos) {
      if (feitas.has(nome)) continue;
      try { await q(readFileSync(join(pasta, nome), "utf8")); } catch (e) { throw deConexao(e) ? e : Object.assign(new Error(`${nome}: ${e.message}`, { cause: e }), { migracao: nome }); }
      await q("insert into migracoes (nome) values ($1)", [nome]);
      novas.push(nome);
    }
    return novas;
  }, { semPrazo: true });
}

// As que este código traz e o banco ainda não tem. Banco nunca migrado: todas.
export async function migracoesPendentes(banco, pasta = MIGRACOES) {
  const { rows: [{ existe }] } = await banco.consultar("select to_regclass('migracoes') is not null as existe");
  const feitas = new Set(existe ? (await banco.consultar("select nome from migracoes")).rows.map((r) => r.nome) : []);
  return arquivosDe(pasta).filter((n) => !feitas.has(n));
}

export async function saude(banco) {
  try { await banco.consultar("select 1"); return true; } catch { return false; }
}

// "ok", "fora" (configurado e sem responder) ou "sem" (instalação sem banco), para o aviso do painel. `abrirBanco` é a função preguiçosa.
export async function estadoDoBanco(abrirBanco) {
  try { await (await abrirBanco()).consultar("select 1"); return "ok"; } catch (e) { return e?.message === SEM_URL ? "sem" : "fora"; }
}

// Um banco por processo, aberto e migrado no primeiro uso. Sem URL, cada uso responde 503.
// BRAIN_DB_ESQUEMA só existe nos testes: o processo filho (MCP) usa o schema do teste que o subiu.
// No gateway este arquivo roda de uma cópia que leva os .mjs e não os .sql: sem a pasta ao lado,
// as migrações vêm de `motor` (a raiz do código; `raiz` é a do workspace, que não tem ops/) ou, se ninguém o disse, de BRAIN_MOTOR,
// que todo gateway tem: quem esquecia de passar `motor` ficava sem banco só lá, e só em produção.
export function bancoPreguicoso(opcoes = {}) {
  let pronto = null, dita = null;
  const ambiente = opcoes.env ?? process.env, esquema = String(ambiente.BRAIN_DB_ESQUEMA ?? ""), motor = opcoes.motor ?? ambiente.BRAIN_MOTOR;
  const pasta = opcoes.pasta ?? (existsSync(MIGRACOES) || !motor ? MIGRACOES : join(motor, "ops", "comum", "banco", "migracoes"));
  // A falha de migração é defeito do código novo, não do banco: a causa vai ao log uma vez, e não a cada chamada.
  const daMigracao = (e) => {
    if (dita !== e.message) { dita = e.message; console.error(`Banco: a migração falhou e nada foi aplicado: ${e.message}`); }
    return Object.assign(new Error(MIGRACAO_FALHOU, { cause: e }), { status: 503 });
  };
  return async () => {
    if (!pronto) {
      const banco = abrir(urlDoBanco(opcoes), /^t_[a-z0-9_]+$/.test(esquema) ? { esquema } : {});
      pronto = migrar(banco, pasta).then(() => banco, (e) => { pronto = null; banco.fechar().catch(() => {}); throw e?.migracao ? daMigracao(e) : e?.status ? e : foraDoAr(e); });
    }
    return pronto;
  };
}

async function principal(argv) {
  const [comando] = argv;
  if (!["subir", "migrar", "saude"].includes(comando)) { console.error("Uso: node ops/comum/banco.mjs subir|migrar|saude"); return 2; }
  let banco;
  const { raizDoWorkspace } = await import("./raizes.mjs");
  if (comando === "subir") {
    const { lerCliente } = await import("./cliente.mjs");
    const { comandoDeSubir } = await import("./banco-compose.mjs");
    const { args, env } = comandoDeSubir({ workspace: raizDoWorkspace(), projeto: lerCliente().projetoBanco });
    console.log(`docker ${args.join(" ")} (projeto ${env.BRAIN_DB_PROJETO})`);
    return spawnSync("docker", args, { stdio: "inherit", env: { ...process.env, ...env } }).status ?? 1;
  }
  try { banco = abrir(urlDoBanco({ raiz: raizDoWorkspace() })); } catch (e) { console.error(e.message); return 2; }
  try {
    if (comando === "saude") { const ok = await saude(banco); console.log(ok ? "banco: ok" : FORA_DO_AR); return ok ? 0 : 1; }
    const novas = await migrar(banco);
    console.log(novas.length ? `aplicadas: ${novas.join(", ")}` : "nada a aplicar");
    return 0;
  } catch (e) { console.error(e.status ? e.message : `migração falhou: ${e.message}`); return 1; }
  finally { await banco.fechar().catch(() => {}); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await principal(process.argv.slice(2));
