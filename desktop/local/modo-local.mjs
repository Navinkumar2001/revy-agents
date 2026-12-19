// O modo B inteiro no processo principal: prepara na primeira vez, sobe banco e serviços, desliga limpo.
// Não depende do Electron: recebe os caminhos e o executável que roda como Node, para dar para testar com o node comum.
//
// Ordem de subida: varrer sobras de uma queda → baixar (OpenClaw e Claude Code, só se faltam) → portas livres → banco →
// migrações → serviços. Ordem de descida: serviços (e os soltos da árvore) → banco, sempre por último: os serviços escrevem
// nele até sair.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bancoEmbutido } from "./banco.mjs";
import { pastasDeDados, recursos as recursosPadrao } from "./caminhos.mjs";
import { ambienteDosServicos, atalhosDoNpm, comandoDoServico, portasParaSubir, processosDoApp } from "./logica-local.mjs";
import { criarSupervisor } from "./supervisor.mjs";
import { baixarGh, baixarNavegador, entrarNoGithub, estadoDoGithub, ghDaPasta, navegadorPronto } from "./desenvolvedor.mjs";
import { gitDoMinGit } from "./caminhos.mjs";

const TAREFA = join(dirname(fileURLToPath(import.meta.url)), "tarefa.mjs");

// O app chamado de node.exe, ao lado dele (a pasta tem as DLLs e os .pak de que ele precisa). Link físico: não ocupa
// espaço; se o disco não deixa, cópia. Depois de instalar uma versão nova por cima, o node.exe pode ser ainda o
// executável velho: tamanho ou data diferentes, ele é refeito. O node comum (testes) já se chama node.exe.
export function garantirNode(exe) {
  if (/^node(\.exe)?$/i.test(basename(exe))) return exe;
  const node = join(dirname(exe), "node.exe");
  if (existsSync(node)) {
    const [a, b] = [statSync(exe), statSync(node)];
    if (a.size === b.size && a.mtimeMs === b.mtimeMs) return node;
    rmSync(node, { force: true });
  }
  try { linkSync(exe, node); } catch { copyFileSync(exe, node); utimesSync(node, statSync(exe).atime, statSync(exe).mtime); }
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

// Mata tudo o que roda do node.exe do app, do MinGit e da pasta de dados (menos o Postgres). Só no Windows.
function varrer({ node, mingit, dados, log }) {
  if (process.platform !== "win32") return Promise.resolve([]);
  return new Promise((ok) => {
    const ps = spawn("powershell", ["-NoProfile", "-NonInteractive", "-Command", "Get-CimInstance Win32_Process | Select-Object ProcessId,ExecutablePath | ConvertTo-Json -Compress"], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    let saida = "";
    ps.stdout.on("data", (p) => { saida += p; });
    ps.on("error", () => ok([]));
    ps.on("exit", async () => {
      let lista = [];
      try { const d = JSON.parse(saida || "[]"); lista = Array.isArray(d) ? d : [d]; } catch { /* sem lista: nada a varrer */ }
      const pids = processosDoApp(lista, { node, mingit, dados }).filter((pid) => pid !== process.pid);
      for (const pid of pids) await new Promise((r) => spawn("taskkill", ["/PID", String(pid), "/F"], { stdio: "ignore", windowsHide: true }).on("exit", r).on("error", r));
      if (pids.length) log(`varredura: ${pids.length} processo(s) do app parado(s)`);
      ok(pids);
    });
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

// Pedidos de subida que o motor deixa em estado/servicos-pedidos/ (servico.mjs `subir` no app). Cada arquivo vira um
// `supervisor.subir` e sai da pasta. Devolve os nomes que ficaram de pé.
const PEDIDOS = join("estado", "servicos-pedidos");
export function atenderPedidos(ws, supervisor) {
  let nomes;
  try { nomes = readdirSync(join(ws, PEDIDOS)); } catch { return []; }
  const subiram = [];
  for (const nome of nomes) {
    try { rmSync(join(ws, PEDIDOS, nome), { force: true }); } catch { continue; }
    if (supervisor.subir(nome)) subiram.push(nome);
  }
  return subiram;
}

// Acesso completo (escolha da pessoa): `terminal` no config/cliente.json do workspace. O Claude do Chat fica ligado nos
// dois casos (claudeSemTerminal); sem terminal, ele roda sem Bash. Devolve true se o arquivo mudou.
export function gravarAcesso(ws, completo) {
  const arquivo = join(ws, "config", "cliente.json");
  const atual = JSON.parse(readFileSync(arquivo, "utf8"));
  if (atual.terminal === Boolean(completo) && atual.claudeSemTerminal === true) return false;
  const novo = { ...atual, terminal: Boolean(completo), claudeSemTerminal: true };
  writeFileSync(`${arquivo}.tmp`, JSON.stringify(novo, null, 2) + "\n");
  renameSync(`${arquivo}.tmp`, arquivo);
  return true;
}

// `dados`: pasta do app; `exe`: o executável que vira Node; `casa`: HOME dos filhos (os testes isolam).
export function criarModoLocal({ dados, exe = process.execPath, recursos = recursosPadrao(), claudeCode, casa, log = () => {} }) {
  const pastas = pastasDeDados(dados);
  const { motor, mingit, npm } = recursos;
  const claudeExe = join(pastas.claude, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
  let node = null, supervisor = null, banco = null, workspace = null, pedidos = null, loginGithub = null;

  // node.exe ao lado do app e os atalhos do npm na pasta de dados; a cada abertura (o app pode ter mudado de lugar).
  function prepararNode() {
    node = garantirNode(exe);
    mkdirSync(pastas.bin, { recursive: true });
    for (const [nome, texto] of Object.entries(atalhosDoNpm({ node, npm }))) writeFileSync(join(pastas.bin, nome), texto, { mode: 0o755 });
  }

  function ambiente() {
    const base = { ...process.env, ...(casa ? { HOME: casa, USERPROFILE: casa } : {}) };
    return ambienteDosServicos(base, { node, motor, workspace, mingit, runtime: pastas.runtime, claude: claudeExe, bin: pastas.bin, gh: join(pastas.gh, "bin"), ghConfig: pastas.ghConfig, navegadores: pastas.navegadores });
  }
  const tarefa = (passo, pedido, aoProgresso) => rodarTarefa(passo, { motor, ...pedido }, { node, env: ambiente(), aoProgresso });
  // O node.exe só entra na varredura quando é a cópia do app (no teste com o node do sistema seria o do computador todo).
  const daVarredura = () => ({ node: node && node !== exe ? node : null, mingit, dados, log });
  // Reinício pedido pelo app (chave nova, Composio): a caça do motor, que pega o gateway solto da árvore; o supervisor sobe de novo.
  const reiniciarServicos = async (nomes) => { await tarefa("parar", { workspace, nomes }); return nomes.map((nome) => ({ nome, subiu: true })); };

  return {
    pastas,
    claudeExe,
    get supervisor() { return supervisor; },
    ambiente,

    // Primeira abertura: o workspace com dono, senha e identidade do git. Pode rodar de novo (completa o que falta).
    // `acessoCompleto`: a escolha da tela (terminal no cliente.json); pode mudar depois pelo menu (acesso).
    async preparar({ workspace: ws, nome, email, senha, acessoCompleto = false }, aoProgresso) {
      prepararNode();
      workspace = ws;
      const r = await tarefa("workspace", { workspace: ws, nome, email, senha }, aoProgresso);
      gravarAcesso(ws, acessoCompleto);
      return r;
    },

    // Acesso completo: lido do cliente.json do workspace.
    acessoCompleto(ws = workspace) {
      try { return JSON.parse(readFileSync(join(ws, "config", "cliente.json"), "utf8")).terminal === true; } catch { return false; }
    },
    // Troca o Acesso completo. O painel lê o cliente.json a cada pedido; o gateway gera a config (shell do dono) ao subir.
    async trocarAcesso(completo) {
      if (!gravarAcesso(workspace, completo)) return { mudou: false };
      log(`acesso completo: ${completo ? "ligado" : "desligado"}`);
      if (supervisor) await reiniciarServicos(["gateway"]);
      return { mudou: true };
    },

    // Sobe tudo. Devolve { portas, origem } quando o painel responde.
    async ligar({ workspace: ws }, aoProgresso = () => {}) {
      prepararNode();
      workspace = ws;
      mkdirSync(pastas.logs, { recursive: true });
      await varrer(daVarredura()); // o que sobrou de uma queda do app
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
      // O WhatsApp pessoal e outros sob demanda: o motor pede por arquivo; o app confere a cada 2 s.
      clearInterval(pedidos);
      pedidos = setInterval(() => { try { const s = atenderPedidos(ws, supervisor); if (s.length) log(`sob demanda: ${s.join(", ")}`); } catch (e) { log(`pedidos: ${e.message}`); } }, 2000);
      const origem = `http://127.0.0.1:${portas.painel}`;
      const pronto = await esperar(async () => (await fetch(`${origem}/saude`, { signal: AbortSignal.timeout(3000) })).status === 200, { limiteMs: 90_000 });
      if (!pronto) throw new Error(`o painel não respondeu em 90 s; veja ${join(ws, ".git", "brain-servico-painel.log")}`);
      log(`painel de pé em ${origem}`);
      return { portas, origem };
    },

    // Serviços primeiro, banco por último. Pode ser chamado mais de uma vez.
    async desligar() {
      clearInterval(pedidos);
      pedidos = null;
      if (supervisor) { await supervisor.desligar(); log("serviços desligados"); }
      supervisor = null;
      // O gateway que o `exec` do bash soltou da árvore: a caça do motor (pelo perfil) e a varredura do que é do app.
      if (node && workspace) await tarefa("parar", { workspace, nomes: ["gateway", "painel", "timer", "timer-lento", "vigia", "whatsapp-pessoal"] }).catch((e) => log(`parar: ${e.message}`));
      if (node) await varrer(daVarredura());
      if (banco) await banco.parar();
      banco = null;
    },

    // Grava a chave de um modelo (a da própria pessoa) e reinicia o gateway e o painel, que leem o .env na subida.
    async conectarChave(provedor, chave) {
      const { conectarChave } = await doMotor(motor, "ops/agente/modelos.mjs");
      return conectarChave(provedor, {
        raiz: workspace,
        ler: async () => chave,
        reiniciar: reiniciarServicos,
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
        reiniciar: () => reiniciarServicos(["gateway", "painel"]),
      });
    },

    // Preparar o Desenvolvedor (desenvolvedor.mjs): o que já está aqui e o que falta.
    estadoDoDesenvolvedor() {
      if (!node) prepararNode();
      const env = ambiente();
      const versao = (cmd, args) => { try { return /(\d+\.\d+\.\d+)/.exec(spawnSync(cmd, args, { encoding: "utf8", windowsHide: true, timeout: 10_000 }).stdout)?.[1] ?? "?"; } catch { return "?"; } };
      let npmVersao = "?";
      try { npmVersao = JSON.parse(readFileSync(join(dirname(dirname(npm)), "package.json"), "utf8")).version; } catch { /* sem npm */ }
      return {
        acesso: this.acessoCompleto(),
        github: estadoDoGithub({ gh: ghDaPasta(pastas.gh), env }),
        navegador: navegadorPronto(pastas.navegadores),
        node: { versao: process.versions.node, npm: npmVersao, git: versao(gitDoMinGit(mingit), ["--version"]) },
      };
    },
    // Baixa o gh (se falta) e entra no GitHub da pessoa pelo código de aparelho. Um login por vez.
    async entrarNoGithub(aoCodigo) {
      if (!node) prepararNode();
      loginGithub?.cancelar();
      await baixarGh({ pasta: pastas.gh });
      mkdirSync(pastas.ghConfig, { recursive: true });
      loginGithub = entrarNoGithub({ gh: ghDaPasta(pastas.gh), env: ambiente(), aoCodigo });
      try { return await loginGithub.fim; } finally { loginGithub = null; }
    },
    cancelarGithub() { loginGithub?.cancelar(); },
    async baixarNavegador(aoLinha) {
      if (!node) prepararNode();
      mkdirSync(pastas.navegadores, { recursive: true });
      return baixarNavegador({ node, motor, pasta: pastas.navegadores, env: ambiente(), aoLinha });
    },

    // Login do Claude da própria pessoa (a conta pessoal, ~/.claude), pelo mesmo fluxo da tela do painel.
    async loginClaude() {
      const { criarLoginClaude } = await doMotor(motor, "site/servidor/claude-login.mjs");
      return criarLoginClaude({ bin: claudeExe, home: casa ?? homedir(), env: ambiente() });
    },
  };
}
