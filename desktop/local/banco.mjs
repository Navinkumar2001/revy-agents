// O Postgres do modo B, sem Docker: os binários do embedded-postgres, governados pelo pg_ctl.
//
// Por que pg_ctl e não o embedded-postgres: ele sobe o postgres.exe como filho direto, com a saída num pipe do node.
// No Windows, quando esse node sai, o postmaster morre sem desligar e deixa filhos órfãos (visto em 19 dez: sobrou um
// postgres --forkavlauncher), o postmaster.pid fica apontando para um pid morto e o `pg_ctl stop` seguinte falha
// ("could not send stop signal" ou "server does not shut down"). Com o `pg_ctl start -l <log>` o servidor não depende do
// app: sobrevive a uma queda dele, e o `pg_ctl stop` acha o postmaster pelo pid certo e desliga com checkpoint.
//
// No Mac vale o mesmo caminho (o pg_ctl põe o postmaster na sessão dele). Lá o banco também não abre o socket Unix: o painel
// fala por TCP, e o caminho do socket tem limite de 104 letras. E LC_ALL=C: app aberto pelo Finder não tem LANG, e sem ela o
// macOS cria threads ao descobrir o idioma e o postmaster se recusa a subir ("became multithreaded during startup").
//
// A saída do pg_ctl vai para arquivo, nunca para pipe: o postmaster herda os handles e o node esperaria o pipe fechar.
import { spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { recursos } from "./caminhos.mjs";

export const pastaDosBinarios = () => recursos().postgres;

export function argumentosDoInitdb({ dados, usuario, arquivoSenha }) {
  // ICU pt-BR: lower(), ilike e a ordenação acertam acento; a busca usa a config 'portuguese' de qualquer jeito.
  return ["-D", dados, "-U", usuario, `--pwfile=${arquivoSenha}`, "-A", "scram-sha-256", "-E", "UTF8", "--locale-provider=icu", "--icu-locale=pt-BR", "--locale=C"];
}

export function argumentosDeSubir({ dados, porta, log, plataforma = process.platform }) {
  return ["start", "-D", dados, "-l", log, "-o", `-p ${porta} -c listen_addresses=127.0.0.1${plataforma === "darwin" ? " -c unix_socket_directories=" : ""}`, "-w", "-t", "60"];
}

// Roda e espera, com a saída num arquivo. Devolve { status, saida }.
function rodar(comando, args, { saida, env = process.env }) {
  return new Promise((ok) => {
    mkdirSync(dirname(saida), { recursive: true });
    const fd = openSync(saida, "w");
    let filho;
    const fim = (status) => {
      try { closeSync(fd); } catch { /* já fechado */ }
      let texto = "";
      try { texto = readFileSync(saida, "utf8"); } catch { /* sem saída */ }
      ok({ status, saida: texto.trim() });
    };
    try {
      filho = spawn(comando, args, { stdio: ["ignore", fd, fd], windowsHide: true, env: { ...env, LC_MESSAGES: "C", ...(process.platform === "darwin" && { LC_ALL: "C" }) } });
    } catch (e) {
      return fim(e.code ?? 1);
    }
    filho.on("error", (e) => fim(e.code ?? 1));
    filho.on("exit", (status) => fim(status ?? 1));
  });
}

const PARADO = 3; // pg_ctl status: "no server running"

// O pid é de um Postgres? Depois de uma queda de energia o postmaster.pid fica, e o número pode ser agora de outro programa
// da pessoa: no Mac o `pg_ctl stop` mandaria o sinal para ele (no Windows vai por um pipe que só o Postgres tem).
const ehPostgresNoMac = (pid, dados) => {
  const linha = spawnSync("/bin/ps", ["-ww", "-p", String(pid), "-o", "command="], { encoding: "utf8" }).stdout ?? "";
  return linha.includes("postgres") && linha.includes(dados);
};

export function bancoEmbutido({ bin = pastaDosBinarios(), dados, porta, usuario = "brain", senha, log = () => {}, plataforma = process.platform, ehPostgres = ehPostgresNoMac }) {
  const mac = plataforma === "darwin";
  const exe = (nome) => join(bin, mac ? nome : `${nome}.exe`);
  const arquivoDeLog = join(dirname(dados), "postgres.log");
  const saidaDoPgCtl = join(dirname(dados), "pg_ctl.saida");
  const pgCtl = (args) => rodar(exe("pg_ctl"), args, { saida: saidaDoPgCtl });

  async function rodando() {
    if (!existsSync(join(dados, "PG_VERSION"))) return false;
    if (mac) {
      const pid = pidDoPostmaster();
      if (!pid) return false;
      if (!ehPostgres(pid, dados)) { rmSync(join(dados, "postmaster.pid"), { force: true }); return false; }
    }
    return (await pgCtl(["status", "-D", dados])).status !== PARADO;
  }

  // O pid do postmaster, da primeira linha do postmaster.pid; null sem arquivo.
  function pidDoPostmaster() {
    try { return Number(readFileSync(join(dados, "postmaster.pid"), "utf8").split(/\r?\n/)[0]) || null; } catch { return null; }
  }

  return {
    arquivoDeLog,
    rodando,
    // initdb na primeira vez. A senha vai por um arquivo temporário que sai logo em seguida.
    async criarSeFalta() {
      if (existsSync(join(dados, "PG_VERSION"))) return false;
      rmSync(dados, { recursive: true, force: true }); // initdb cortado no meio deixa a pasta pela metade
      mkdirSync(dirname(dados), { recursive: true });
      const arquivoSenha = join(tmpdir(), `revy-pg-${randomBytes(6).toString("hex")}`);
      writeFileSync(arquivoSenha, `${senha}\n`, { mode: 0o600 });
      try {
        const r = await rodar(exe("initdb"), argumentosDoInitdb({ dados, usuario, arquivoSenha }), { saida: join(dirname(dados), "initdb.saida") });
        if (r.status !== 0) throw new Error(`o banco não foi criado (initdb ${r.status}): ${r.saida.split(/\r?\n/).pop()}`);
      } finally {
        rmSync(arquivoSenha, { force: true });
      }
      log("banco: criado");
      return true;
    },
    // Um banco de pé de antes (o app caiu) sai primeiro: a porta pode ter mudado e o .env manda.
    async subir() {
      if (await rodando()) {
        log("banco: havia um de pé de antes; desligando");
        await this.parar();
      }
      const r = await pgCtl(argumentosDeSubir({ dados, porta, log: arquivoDeLog, plataforma }));
      if (r.status !== 0) throw new Error(`o banco não subiu (pg_ctl ${r.status}); veja ${arquivoDeLog}`);
      log(`banco: de pé na porta ${porta}`);
    },
    // fast: derruba as conexões e faz o checkpoint. Se não sair em 30 s, immediate (recupera pelo WAL na próxima
    // subida, sem perder o que foi confirmado). Só por último mata a árvore do postmaster.
    async parar() {
      if (!(await rodando())) return { modo: "parado" };
      for (const [modo, prazo] of [["fast", "30"], ["immediate", "15"]]) {
        const r = await pgCtl(["stop", "-D", dados, "-m", modo, "-w", "-t", prazo]);
        if (r.status === 0 && !(await rodando())) {
          log(`banco: desligado (${modo})`);
          return { modo };
        }
        log(`banco: o stop ${modo} não bastou: ${r.saida.split(/\r?\n/).pop()}`);
      }
      const pid = pidDoPostmaster();
      if (pid && mac) { try { process.kill(pid, "SIGKILL"); } catch { /* já saiu */ } }
      else if (pid) await rodar("taskkill", ["/PID", String(pid), "/T", "/F"], { saida: saidaDoPgCtl });
      rmSync(join(dados, "postmaster.pid"), { force: true });
      log("banco: morto à força");
      return { modo: "morto" };
    },
  };
}
