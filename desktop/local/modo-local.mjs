// O modo B inteiro no processo principal: prepara na primeira vez, sobe banco e serviços, desliga limpo.
// Não depende do Electron: recebe os caminhos e o executável que roda como Node, para dar para testar com o node comum.
//
// Ordem de subida: baixar (OpenClaw e Claude Code, só se faltam) → portas livres → banco → migrações → limpar sobras →
// serviços. Ordem de descida: serviços → banco (sempre por último: os serviços escrevem nele até sair).
import { spawn } from "node:child_process";
import { existsSync, linkSync, copyFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bancoEmbutido } from "./banco.mjs";
import { pastasDeDados, recursos as recursosPadrao } from "./caminhos.mjs";
import { ambienteDosServicos, comandoDoServico, portasParaSubir } from "./logica-local.mjs";
import { criarSupervisor } from "./supervisor.mjs";

const TAREFA = join(dirname(fileURLToPath(import.meta.url)), "tarefa.mjs");

// O app chamado de node.exe, ao lado dele (a pasta tem as DLLs e os .pak de que ele precisa). Link físico: não ocupa
// espaço; se o disco não deixa, cópia. O node comum (testes) já se chama node.exe.
export function garantirNode(exe) {
  if (/^node(\.exe)?$/i.test(basename(exe))) return exe;
  const node = join(dirname(exe), "node.exe");
  if (!existsSync(node)) {
    try { linkSync(exe, node); } catch { copyFileSync(exe, node); }
  }
  return node;
}

// Um passo do tarefa.mjs. Resolve com a última linha { ok, ... }; rejeita com a frase de { erro }.
export function rodarTarefa(passo, pedido, { node, env, aoProgresso = () => {} }) {
  return new Promise((ok, falha) => {
    const filho = spawn(node, [TAREFA, passo], { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let resto = "", fim = null, erros = "";
    filho.stdout.on("data", (p) => {
      resto += p;
      const linhas = resto.split(/\r?\n/);
      resto = linhas.pop();
      for (const l of linhas.filter(Boolean)) {
        let m;
        try { m = JSON.parse(l); } catch { continue; }
        if (m.passo) aoProgresso(m);
        else fim = m;
      }
    });
    filho.stderr.on("data", (p) => { if (erros.length < 4000) erros += p; });
    filho.on("error", (e) => falha(e));
    filho.on("exit", (status) => {
      if (fim?.ok && status === 0) return ok(fim);
      falha(new Error(fim?.erro ?? `o passo ${passo} parou (${status}): ${erros.trim().split(/\r?\n/).pop() ?? ""}`));
    });
    filho.stdin.end(JSON.stringify(pedido));
  });
}

const doMotor = (motor, rel) => import(pathToFileURL(join(motor, ...rel.split("/"))).href);

// Mata a árvore do processo (bash → openclaw → filhos): no Windows só o taskkill /T pega os netos.
function matarArvore(p) {
  return new Promise((ok) => {
    if (p.exitCode !== null) return ok();
    const t = spawn("taskkill", ["/PID", String(p.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    t.on("exit", () => ok());
    t.on("error", () => { try { p.kill(); } catch { /* já saiu */ } ok(); });
  });
}

async function esperar(conferir, { limiteMs, passoMs = 1000 }) {
  const fim = Date.now() + limiteMs;
  while (Date.now() < fim) {
    try { if (await conferir()) return true; } catch { /* ainda não */ }
    await new Promise((r) => setTimeout(r, passoMs));
  }
  return false;
}

// `dados`: pasta do app; `exe`: o executável que vira Node; `casa`: HOME dos filhos (os testes isolam).
export function criarModoLocal({ dados, exe = process.execPath, recursos = recursosPadrao(), claudeCode, casa, log = () => {} }) {
  const pastas = pastasDeDados(dados);
  const { motor, mingit, npm } = recursos;
  const claudeExe = join(pastas.claude, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
  let node = null, supervisor = null, banco = null, workspace = null;

  function ambiente() {
    const base = { ...process.env, ...(casa ? { HOME: casa, USERPROFILE: casa } : {}) };
    return ambienteDosServicos(base, { node, motor, workspace, mingit, runtime: pastas.runtime, claude: claudeExe });
  }
  const tarefa = (passo, pedido, aoProgresso) => rodarTarefa(passo, { motor, ...pedido }, { node, env: ambiente(), aoProgresso });

  return {
    pastas,
    claudeExe,
    get supervisor() { return supervisor; },
    ambiente,

    // Primeira abertura: o workspace com dono, senha e identidade do git. Pode rodar de novo (completa o que falta).
    async preparar({ workspace: ws, nome, email, senha }, aoProgresso) {
      node = garantirNode(exe);
      workspace = ws;
      return tarefa("workspace", { workspace: ws, nome, email, senha }, aoProgresso);
    },

    // Sobe tudo. Devolve { portas, origem } quando o painel responde.
    async ligar({ workspace: ws }, aoProgresso = () => {}) {
      node = garantirNode(exe);
      workspace = ws;
      mkdirSync(pastas.logs, { recursive: true });
      await tarefa("baixar", { runtime: pastas.runtime, claude: pastas.claude, claudeCode, node, npm }, aoProgresso);

      const { lerVariaveis, definirVariavel } = await doMotor(motor, "ops/comum/env-arquivo.mjs");
      const { portaLivre } = await doMotor(motor, "ops/comum/portas.mjs");
      const env = lerVariaveis(ws);
      // O banco de pé de uma queda ainda segura a porta dele: ela conta como livre para ele mesmo.
      banco = bancoEmbutido({ dados: join(pastas.banco, "pg"), porta: Number(env.BRAIN_DB_PORTA), senha: env.BRAIN_DB_SENHA, log });
      if (await banco.rodando()) await banco.parar();
      const { portas, mudancas } = await portasParaSubir(env, { livre: (p) => portaLivre(p) });
      for (const [nome, valor] of Object.entries(mudancas)) definirVariavel(ws, nome, valor);
      if (Object.keys(mudancas).length) log(`portas trocadas: ${Object.keys(mudancas).join(", ")}`);

      aoProgresso({ passo: "banco", texto: "Ligando o banco" });
      banco = bancoEmbutido({ dados: join(pastas.banco, "pg"), porta: portas.banco, senha: env.BRAIN_DB_SENHA, log });
      await banco.criarSeFalta();
      await banco.subir();
      await tarefa("migrar", { url: lerVariaveis(ws).BRAIN_DB_URL }, aoProgresso);
      await tarefa("limpar", { workspace: ws });

      aoProgresso({ passo: "servicos", texto: "Ligando a Revy" });
      const envDosFilhos = ambiente();
      supervisor = criarSupervisor({
        iniciar: (nome) => {
          const [cmd, args] = comandoDoServico(nome, { node, motor, workspace: ws });
          return spawn(cmd, args, { cwd: ws, env: envDosFilhos, stdio: "ignore", windowsHide: true });
        },
        matar: matarArvore,
        log: (l) => log(`servico ${l}`),
      });
      supervisor.ligar();
      const origem = `http://127.0.0.1:${portas.painel}`;
      const pronto = await esperar(async () => (await fetch(`${origem}/saude`, { signal: AbortSignal.timeout(3000) })).status === 200, { limiteMs: 90_000 });
      if (!pronto) throw new Error(`o painel não respondeu em 90 s; veja ${join(ws, ".git", "brain-servico-painel.log")}`);
      log(`painel de pé em ${origem}`);
      return { portas, origem };
    },

    // Serviços primeiro, banco por último. Pode ser chamado mais de uma vez.
    async desligar() {
      if (supervisor) { await supervisor.desligar(); log("serviços desligados"); }
      supervisor = null;
      if (banco) await banco.parar();
      banco = null;
    },

    // Grava a chave de um modelo (a da própria pessoa) e reinicia o gateway e o painel, que leem o .env na subida.
    async conectarChave(provedor, chave) {
      const { conectarChave } = await doMotor(motor, "ops/agente/modelos.mjs");
      return conectarChave(provedor, {
        raiz: workspace,
        ler: async () => chave,
        reiniciar: async (nomes) => { for (const n of nomes) await supervisor?.reiniciar(n); return nomes.map((nome) => ({ nome, subiu: true })); },
        log: () => {},
      });
    },

    // A Composio da própria pessoa: confere com a Composio, grava no .env dela e reinicia o gateway e o painel.
    async ligarComposio(url, chave) {
      const { ligarComposio } = await doMotor(motor, "site/servidor/composio-ligar.mjs");
      const env = {};
      return ligarComposio({
        raiz: workspace, env, url, chave,
        regenerar: async () => {}, // o gateway.sh gera a config de novo ao subir
        reiniciar: async () => { await supervisor?.reiniciar("gateway"); await supervisor?.reiniciar("painel"); },
      });
    },

    // Login do Claude da própria pessoa (a conta pessoal, ~/.claude), pelo mesmo fluxo da tela do painel.
    async loginClaude() {
      const { criarLoginClaude } = await doMotor(motor, "site/servidor/claude-login.mjs");
      return criarLoginClaude({ bin: claudeExe, home: casa ?? homedir(), env: ambiente() });
    },
  };
}
