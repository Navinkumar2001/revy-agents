// O modo B inteiro no processo principal: prepara na primeira vez, sobe banco e serviços, desliga limpo.
// Não depende do Electron: recebe os caminhos e o executável que roda como Node, para dar para testar com o node comum.
// Windows e Mac seguem os mesmos passos; muda como se listam e matam processos (no Mac, processos-mac.mjs).
//
// Ordem de subida: varrer sobras de uma queda → baixar (OpenClaw e Claude Code, só se faltam) → portas livres → banco →
// migrações → serviços. Ordem de descida: serviços (e os soltos da árvore) → banco, sempre por último: os serviços escrevem
// nele até sair.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bancoEmbutido } from "./banco.mjs";
import { pastasDeDados, recursos as recursosPadrao } from "./caminhos.mjs";
import { ambienteDosServicos, atalhosDoNpm, comandoDoServico, donoDaPorta, portasParaSubir, processosDoApp } from "./logica-local.mjs";
import { criarSupervisor } from "./supervisor.mjs";
import { baixarGh, baixarNavegador, entrarNoGithub, estadoDoGithub, ghDaPasta, navegadorPronto } from "./desenvolvedor.mjs";
import { gitDoMinGit } from "./caminhos.mjs";
import { listarProcessosDoMac, matarArvoreNoMac, quemEscutaNoMac } from "./processos-mac.mjs";

const MAC = process.platform === "darwin";
const TAREFA = join(dirname(fileURLToPath(import.meta.url)), "tarefa.mjs");

// O app chamado de node.exe, ao lado dele (a pasta tem as DLLs e os .pak de que ele precisa). Link físico: não ocupa
// espaço; se o disco não deixa, cópia. Depois de instalar uma versão nova por cima, o node.exe pode ser ainda o
// executável velho: tamanho ou data diferentes, ele é refeito. O node comum (testes) já se chama node.exe.
// No Mac o `node` já vem ao lado do app (depois-de-empacotar.cjs): criar um aqui quebraria a assinatura. Só no
// desenvolvimento, com o Electron do node_modules, ele é copiado.
export function garantirNode(exe, plataforma = process.platform) {
  if (/^node(\.exe)?$/i.test(basename(exe))) return exe;
  if (plataforma === "darwin") {
    const node = join(dirname(exe), "node");
    if (!existsSync(node)) {
      if (basename(exe) !== "Electron") throw new Error("a Revy está incompleta; baixe e instale de novo");
      copyFileSync(exe, node);
    }
    return node;
  }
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
export function matarArvore(p) {
  return new Promise((ok) => {
    if (p.exitCode !== null || p.signalCode) return ok();
    if (MAC) return matarArvoreNoMac(p.pid).then(ok, ok);
    const t = spawn("taskkill", ["/PID", String(p.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    t.on("exit", () => ok());
    t.on("error", () => { try { p.kill(); } catch { /* já saiu */ } ok(); });
  });
}

// Um serviço do motor como filho do app. O painel fica com a entrada padrão aberta: é por ela que recebe os bilhetes.
export function abrirServico(nome, { node, motor, workspace, env }) {
  const [cmd, args] = comandoDoServico(nome, { node, motor, workspace });
  const filho = spawn(cmd, args, { cwd: workspace, env, stdio: [nome === "painel" ? "pipe" : "ignore", "ignore", "ignore"], windowsHide: true });
  filho.stdin?.on("error", () => {}); // caiu com uma linha no caminho: o próximo bilhete vai para o painel novo
  return filho;
}
export function novoBilhete(supervisor) {
  const bilhete = randomBytes(32).toString("base64url");
  supervisor?.enviar("painel", JSON.stringify({ bilhete: createHash("sha256").update(bilhete).digest("hex") }));
  return bilhete;
}

const taskkill = (pid) => MAC ? matarArvoreNoMac(pid) : new Promise((r) => spawn("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("exit", r).on("error", r));

// A lista do Win32_Process (pid, executável, linha de comando), pelo PowerShell. `filtro`: o -Filter do CIM.
function listarProcessos(filtro = "") {
  if (MAC) return listarProcessosDoMac();
  if (process.platform !== "win32") return Promise.resolve([]);
  return new Promise((ok) => {
    const onde = filtro ? ` -Filter "${filtro}"` : "";
    const ps = spawn("powershell", ["-NoProfile", "-NonInteractive", "-Command", `Get-CimInstance Win32_Process${onde} | Select-Object ProcessId,Name,ExecutablePath,CommandLine | ConvertTo-Json -Compress`], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    let saida = "";
    ps.stdout.on("data", (p) => { saida += p; });
    ps.on("error", () => ok([]));
    ps.on("exit", () => {
      try { const d = JSON.parse(saida || "[]"); ok(Array.isArray(d) ? d : [d]); } catch { ok([]); }
    });
  });
}

// Mata tudo o que é do app (processosDoApp: node.exe dele, MinGit, pasta de dados, scripts do motor com a raiz dele),
// menos o Postgres e o próprio app.
async function varrer({ log, ...identidade }) {
  const pids = processosDoApp(await listarProcessos(), identidade).filter((pid) => pid !== process.pid);
  for (const pid of pids) await taskkill(pid);
  if (pids.length) log(`varredura: ${pids.length} processo(s) do app parado(s)`);
  return pids;
}

// Quem escuta na porta (Get-NetTCPConnection; lsof no Mac), com executável e linha de comando; null se ninguém.
async function quemEscuta(porta) {
  if (MAC) return quemEscutaNoMac(porta);
  if (process.platform !== "win32") return null;
  const pid = await new Promise((ok) => {
    const ps = spawn("powershell", ["-NoProfile", "-NonInteractive", "-Command", `(Get-NetTCPConnection -LocalPort ${Number(porta)} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess`], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    let saida = "";
    ps.stdout.on("data", (p) => { saida += p; });
    ps.on("error", () => ok(null));
    ps.on("exit", () => ok(Number(saida.trim()) || null));
  });
  if (!pid) return null;
  return (await listarProcessos(`ProcessId=${pid}`))[0] ?? { ProcessId: pid };
}

// Antes de subir o painel: a porta dele tem de estar livre. Um painel órfão do próprio app morre; outro programa vira
// erro com o nome dele (nunca é morto).
async function liberarPorta(porta, { livre, log, ...identidade }) {
  if (await livre(porta)) return;
  const dono = await quemEscuta(porta);
  const quem = donoDaPorta(dono, identidade);
  if (quem === "outro") {
    throw new Error(`A porta ${porta} do painel está ocupada por outro programa (${dono.Name ?? "sem nome"}, pid ${dono.ProcessId}). Feche esse programa e tente de novo.`);
  }
  if (quem === "app") {
    log(`porta ${porta}: painel órfão do app (pid ${dono.ProcessId}); encerrando`);
    await taskkill(dono.ProcessId);
  }
  if (!(await esperar(() => livre(porta), { limiteMs: 10_000, passoMs: 250 }))) throw new Error(`A porta ${porta} do painel não ficou livre.`);
}

// Sobras do modo local com o app em outro modo (troca que não desligou, queda): serviços e, por último, o banco.
// `workspace`: o da última vez no modo local (config.json), para achar os scripts do motor com essa raiz.
export async function limparSobrasDoLocal({ dados, exe = process.execPath, recursos = recursosPadrao(), workspace, log = () => {} }) {
  if (process.platform !== "win32" && !MAC) return [];
  if (MAC && !existsSync(pastasDeDados(dados).bin)) return []; // nunca foi local: não há o que procurar
  const node = /^node(\.exe)?$/i.test(basename(exe)) ? null : join(dirname(exe), MAC ? "node" : "node.exe");
  const pids = await varrer({ node, mingit: recursos.mingit, dados, motor: recursos.motor, workspace, log });
  const banco = bancoEmbutido({ bin: recursos.postgres, dados: join(pastasDeDados(dados).banco, "pg"), log });
  if (await banco.rodando()) { await banco.parar(); log("sobras do modo local: banco desligado"); }
  return pids;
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
  // Cada ligar e cada desligar abre uma geração nova: um ligar que ficou para trás (desligado no meio, ou chamado de
  // novo pelo "Tentar de novo") para no próximo passo e não cria supervisor.
  let geracao = 0, fila = Promise.resolve();

  // Serviços primeiro (o supervisor, que não religa mais nada, e a caça do que se soltou da árvore), banco por último.
  async function pararTudo() {
    clearInterval(pedidos);
    pedidos = null;
    const s = supervisor;
    supervisor = null;
    if (s) { await s.desligar(); log("serviços desligados"); }
    // O gateway que o `exec` do bash soltou da árvore: a caça do motor (pelo perfil) e a varredura do que é do app.
    if (node && workspace) await tarefa("parar", { workspace, nomes: ["gateway", "painel", "timer", "timer-lento", "vigia", "whatsapp-pessoal"] }).catch((e) => log(`parar: ${e.message}`));
    if (node) await varrer(daVarredura());
    const b = banco;
    banco = null;
    if (b) await b.parar();
  }

  // Baixado pelo navegador, o app traz a marca de quarentena em cada arquivo, e o macOS pode recusar o Postgres e o git de
  // dentro dele mesmo depois do "Abrir Mesmo Assim" da pessoa, que vale para o app. Já aberto por ela, a marca sai.
  function tirarQuarentena() {
    const pasta = resolve(dirname(exe), "..");
    if (!MAC || basename(pasta) !== "Contents") return;
    const marcado = (f) => spawnSync("/usr/bin/xattr", ["-p", "com.apple.quarantine", f], { stdio: "ignore" }).status === 0;
    if (!marcado(join(recursos.postgres, "postgres")) && !marcado(node)) return;
    const r = spawnSync("/usr/bin/xattr", ["-dr", "com.apple.quarantine", dirname(pasta)], { encoding: "utf8" });
    log(r.status === 0 ? "quarentena: marca retirada" : `quarentena: não saiu: ${String(r.stderr).trim().split("\n").pop()}`);
  }

  // node.exe ao lado do app e os atalhos do npm na pasta de dados; a cada abertura (o app pode ter mudado de lugar).
  function prepararNode() {
    node = garantirNode(exe);
    mkdirSync(pastas.bin, { recursive: true });
    for (const [nome, texto] of Object.entries(atalhosDoNpm({ node, npm }))) writeFileSync(join(pastas.bin, nome), texto, { mode: 0o755 });
    tirarQuarentena();
  }

  function ambiente() {
    const base = { ...process.env, ...(casa ? { HOME: casa, USERPROFILE: casa } : {}) };
    return ambienteDosServicos(base, { node, motor, workspace, mingit, runtime: pastas.runtime, claude: claudeExe, bin: pastas.bin, gh: join(pastas.gh, "bin"), ghConfig: pastas.ghConfig, navegadores: pastas.navegadores, perfilNavegador: pastas.perfilNavegador, pgDump: join(recursos.postgres, MAC ? "pg_dump" : "pg_dump.exe") });
  }
  const tarefa = (passo, pedido, aoProgresso) => rodarTarefa(passo, { motor, ...pedido }, { node, env: ambiente(), aoProgresso });
  // O node.exe só entra na varredura quando é a cópia do app (no teste com o node do sistema seria o do computador todo).
  const daVarredura = () => ({ node: node && node !== exe ? node : null, mingit, dados, motor, workspace, log });
  // Reinício pedido pelo app (chave nova, Composio): a caça do motor, que pega o gateway solto da árvore; o supervisor sobe de novo.
  const reiniciarServicos = async (nomes) => { await tarefa("parar", { workspace, nomes }); return nomes.map((nome) => ({ nome, subiu: true })); };

  // `ativo()`: false quando um desligar (ou outro ligar) passou na frente; aí para no próximo passo.
  async function subir(ws, aoProgresso, ativo) {
    const seguir = () => { if (!ativo()) throw new Error("ligar cancelado: o modo local foi desligado"); };
    prepararNode();
    workspace = ws;
    mkdirSync(pastas.logs, { recursive: true });
    await varrer(daVarredura()); // o que sobrou de uma queda do app
    const baixado = await tarefa("baixar", { runtime: pastas.runtime, claude: pastas.claude, claudeCode, node, npm, openclawPronto: recursos.openclaw }, aoProgresso);
    if (baixado.openclaw !== "em-dia") log(`OpenClaw: ${baixado.openclaw === "instalador" ? "o do instalador" : `pelo npm (${baixado.semInstalador})`}`);
    seguir();

    const { lerVariaveis, definirVariavel } = await doMotor(motor, "ops/comum/env-arquivo.mjs");
    const { portaLivre } = await doMotor(motor, "ops/comum/portas.mjs");
    const env = lerVariaveis(ws);
    // O banco de pé de uma queda ainda segura a porta dele: ela conta como livre para ele mesmo.
    banco = bancoEmbutido({ dados: join(pastas.banco, "pg"), porta: Number(env.BRAIN_DB_PORTA), senha: env.BRAIN_DB_SENHA, log });
    if (await banco.rodando()) await banco.parar();
    const { portas, mudancas } = await portasParaSubir(env, { livre: (p) => portaLivre(p) });
    for (const [nome, valor] of Object.entries(mudancas)) definirVariavel(ws, nome, valor);
    if (Object.keys(mudancas).length) log(`portas trocadas: ${Object.keys(mudancas).join(", ")}`);

    aoProgresso({ passo: "banco", texto: "Abrindo seus dados", fracao: 0, teto: 0.4 });
    banco = bancoEmbutido({ dados: join(pastas.banco, "pg"), porta: portas.banco, senha: env.BRAIN_DB_SENHA, log });
    await banco.criarSeFalta();
    aoProgresso({ passo: "banco", texto: "Abrindo seus dados", fracao: 0.4, teto: 0.6 });
    await banco.subir();
    await tarefa("migrar", { url: lerVariaveis(ws).BRAIN_DB_URL }, aoProgresso);
    aoProgresso({ passo: "banco", texto: "Arrumando seus dados", fracao: 1, teto: 1 });
    seguir();
    // A porta do painel: um painel órfão do app (de um supervisor que ficou solto) a seguraria, e o novo cairia com
    // "não foi possível abrir a porta local".
    await liberarPorta(portas.painel, { livre: (p) => portaLivre(p), ...daVarredura() });
    seguir();

    aoProgresso({ passo: "servicos", texto: "Abrindo o painel" });
    const envDosFilhos = ambiente();
    supervisor = criarSupervisor({
      iniciar: (nome) => abrirServico(nome, { node, motor, workspace: ws, env: envDosFilhos }),
      matar: matarArvore,
      log: (l) => log(`servico ${l}`),
    });
    supervisor.ligar();
    // O WhatsApp pessoal e outros sob demanda: o motor pede por arquivo; o app confere a cada 2 s.
    clearInterval(pedidos);
    pedidos = setInterval(() => { try { const s = atenderPedidos(ws, supervisor); if (s.length) log(`sob demanda: ${s.join(", ")}`); } catch (e) { log(`pedidos: ${e.message}`); } }, 2000);
    const origem = `http://127.0.0.1:${portas.painel}`;
    const pronto = await esperar(async () => !ativo() || (await fetch(`${origem}/saude`, { signal: AbortSignal.timeout(3000) })).status === 200, { limiteMs: 90_000 });
    seguir();
    if (!pronto) throw new Error(`o painel não respondeu em 90 s; veja ${join(ws, ".git", "brain-servico-painel.log")}`);
    log(`painel de pé em ${origem}`);
    aoProgresso({ passo: "pronto", texto: "Pronto" }); // a barra só chega a 100% aqui, com o painel respondendo
    return { portas, origem };
  }

  return {
    pastas,
    claudeExe,
    get supervisor() { return supervisor; },
    ambiente,

    // Um bilhete de entrada (site/servidor/bilhete.mjs): abre o painel uma vez, por 60 s. O painel recebe só o hash.
    bilhete: () => novoBilhete(supervisor),

    // Primeira abertura: o workspace com dono e identidade do git, sem senha. Pode rodar de novo (completa o que falta).
    // `acessoCompleto`: a escolha da tela (terminal no cliente.json); pode mudar depois pelo menu (acesso).
    async preparar({ workspace: ws, nome, email, acessoCompleto = false }, aoProgresso) {
      prepararNode();
      workspace = ws;
      const r = await tarefa("workspace", { workspace: ws, nome, email }, aoProgresso);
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

    // Sobe tudo. Devolve { portas, origem } quando o painel responde. Chamado de novo (o "Tentar de novo" depois de uma
    // falha), desliga antes o que a vez anterior deixou: dois supervisores brigariam pelas portas e o de trás ficaria
    // solto, religando os serviços para sempre. Se falha, desliga tudo: nada fica caindo e voltando sem ninguém olhar.
    async ligar({ workspace: ws }, aoProgresso = () => {}) {
      const minha = ++geracao;
      const ativo = () => minha === geracao;
      aoProgresso({ passo: "workspace", texto: "Conferindo a pasta da Revy" });
      // Um ligar por vez: o de trás para no próximo passo e limpa o que subiu antes de este começar.
      const vez = fila.then(async () => {
        try {
          await pararTudo();
          return await subir(ws, aoProgresso, ativo);
        } catch (e) {
          await pararTudo().catch((erro) => log(`desligar depois da falha: ${erro.message}`));
          throw e;
        }
      });
      fila = vez.catch(() => {});
      return vez;
    },

    // Serviços primeiro, banco por último. Pode ser chamado mais de uma vez, e no meio de um ligar (que para).
    async desligar() {
      geracao++;
      await pararTudo();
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
  };
}
