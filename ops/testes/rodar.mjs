// npm run teste              só os testes que a mudança atinge (contra origin/main, com o que ainda não foi commitado)
// npm run teste -- --tudo    a suíte inteira, antes de publicar
// npm run teste -- --lista   só diz quais seriam
// Sem BRAIN_DB_URL_TESTE, liga um Postgres descartável em memória: em disco, cada teste espera a gravação das tabelas do outro.
import { spawn, spawnSync } from "node:child_process";
import { availableParallelism, freemem } from "node:os";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../comum/raizes.mjs";
import { arquivosDeTeste } from "../operacao/suite-noturna.mjs";
import { afetados } from "./afetados.mjs";

export const NOME = "revy-teste-rapido", PORTA = 55498, IMAGEM = "pgvector/pgvector:pg16";
export const URL_RAPIDA = `postgres://postgres:teste@127.0.0.1:${PORTA}/brain_teste`;

// Um processo por dois núcleos e por 1 GB livre, para o computador seguir usável.
export const quantosJuntos = (nucleos = availableParallelism(), livre = freemem()) => Math.max(1, Math.min(Math.floor(nucleos * 0.75), Math.floor(livre / 1024 ** 3)));

const docker = (...args) => spawnSync("docker", args, { encoding: "utf8", windowsHide: true });

async function ligarBanco() {
  if (process.env.BRAIN_DB_URL_TESTE) return process.env.BRAIN_DB_URL_TESTE;
  if (docker("inspect", "-f", "{{.State.Running}}", NOME).stdout?.trim() !== "true") {
    const r = docker("run", "-d", "--rm", "--name", NOME, "-p", `127.0.0.1:${PORTA}:5432`, "--tmpfs", "/var/lib/postgresql/data:size=3g",
      "-e", "POSTGRES_PASSWORD=teste", "-e", "POSTGRES_DB=brain_teste", IMAGEM, "postgres", "-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off",
      // Sem isto o WAL cresce até 1 GB, enche a memória do container e o banco cai no meio da suíte.
      "-c", "wal_level=minimal", "-c", "max_wal_senders=0", "-c", "max_wal_size=128MB", "-c", "min_wal_size=32MB", "-c", "max_connections=200");
    if (r.status !== 0) { console.log("Sem Docker: os testes que usam banco vão ser pulados."); return null; }
  }
  for (let i = 0; i < 60; i++) {
    // -h: durante a criação o Postgres só atende pelo soquete; pela rede, só quando está pronto.
    if (docker("exec", NOME, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "brain_teste").status === 0) return URL_RAPIDA;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("o banco de teste não respondeu em 30 s");
}

export function mudados(raiz, base = "origin/main") {
  const git = (...a) => { const r = spawnSync("git", a, { cwd: raiz, encoding: "utf8" }); if (r.status !== 0) throw new Error(r.stderr.trim()); return r.stdout.split("\n").filter(Boolean); };
  const comum = git("merge-base", base, "HEAD")[0];
  return [...new Set([...git("diff", "--name-only", comum), ...git("ls-files", "--others", "--exclude-standard")])];
}

async function principal(args) {
  const raiz = raizDoMotor(), tudo = args.includes("--tudo");
  const r = tudo ? { tudo: true, testes: arquivosDeTeste(raiz), porque: "" } : afetados(raiz, mudados(raiz));
  if (args.includes("--lista")) { console.log(r.testes.join("\n")); return 0; }
  if (!r.testes.length) { console.log("Nenhum teste usa o que mudou."); return 0; }
  const juntos = quantosJuntos();
  console.log(`${r.testes.length} arquivos de teste, ${juntos} por vez${r.porque ? ` (${r.porque})` : ""}`);
  const url = await ligarBanco(), comeco = Date.now();
  const env = { ...process.env, ...(url ? { BRAIN_DB_URL_TESTE: url } : {}) };
  const codigo = await new Promise((ok) => spawn(process.execPath, ["--test", `--test-concurrency=${juntos}`, "--test-timeout=180000", "--test-reporter=dot", ...r.testes], { cwd: raiz, env, stdio: "inherit" }).on("exit", (c) => ok(c ?? 1)));
  console.log(`${codigo ? "Falhou" : "Passou"} em ${Math.round((Date.now() - comeco) / 1000)} s`);
  return codigo;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await principal(process.argv.slice(2));
