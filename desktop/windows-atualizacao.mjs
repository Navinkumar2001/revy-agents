#!/usr/bin/env node
// A atualização do Windows de verdade, como quem já usa a recebe: instala a versão publicada, cria a conta pela tela, um
// agente e uma conversa, deixa o próprio atualizador baixar a versão nova de um servidor local, clica em Reiniciar e confere
// que a nova abriu sozinha com os dados. Depois derruba o app no susto e abre de novo.
// Só para um Windows descartável (.github/workflows/windows-atualizacao-teste.yml): usa as pastas da conta que roda.
//   node windows-atualizacao.mjs <instalador antigo> <pasta com o instalador novo e o latest.yml> <pasta com playwright-core e pg>
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { createReadStream, existsSync, globSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

if (process.platform !== "win32" || !process.env.CI) throw new Error("só num Windows descartável, com CI=1");
const [ANTIGO, NOVA, LIBS] = process.argv.slice(2).map((p) => resolve(p));
const { chromium } = createRequire(join(LIBS, "x.js"))("playwright-core"), pg = createRequire(join(LIBS, "x.js"))("pg");
const SAIDA = join(import.meta.dirname, "dist", "teste-windows"), DEPURACAO = 9333;
mkdirSync(SAIDA, { recursive: true });
const VERSAO = /^version:\s*(\S+)/m.exec(readFileSync(join(NOVA, "latest.yml"), "utf8"))[1];

const inicio = Date.now();
const dizer = (t) => console.log(`[${((Date.now() - inicio) / 1000).toFixed(0).padStart(4)} s] ${t}`);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function ate(frase, conferir, limiteS, passoMs = 1000) {
  const fim = Date.now() + limiteS * 1000;
  let ultimo;
  while (Date.now() < fim) {
    try { const v = await conferir(); if (v) return v; } catch (e) { if (e.fatal) throw e; ultimo = e; }
    await dormir(passoMs);
  }
  throw new Error(`${frase}: não aconteceu em ${limiteS} s${ultimo ? ` (${ultimo.message})` : ""}`);
}
const ps = (comando) => execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", comando], { encoding: "utf8", maxBuffer: 64e6 }).trim();
const achar = (padrao, raiz) => globSync(padrao, { cwd: raiz }).map((p) => join(raiz, p))[0];
const exe = () => achar("*/Revy.exe", join(process.env.LOCALAPPDATA, "Programs"));
const versaoInstalada = () => ps(`(Get-Item -LiteralPath '${exe()}').VersionInfo.ProductVersion`).replace(/\.0$/, (z, i, s) => (s.split(".").length > 3 ? "" : z));
const doApp = () => JSON.parse(ps(`ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '*\\Programs\\*' -and $_.Name -eq 'Revy.exe' } | Select-Object ProcessId,ParentProcessId,CommandLine)`) || "[]");
const principal = () => doApp().find((p) => !/--type=|\.mjs/.test(p.CommandLine ?? ""));

// O ambiente de quem abre o app pelo menu Iniciar, sem o que o Git Bash da máquina de teste põe. PATH_DO_GIT=1 deixa as
// ferramentas do Git de fora no caminho (a opção "Unix tools" do instalador dele): outra versão das que vão no app.
const AMBIENTE = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(MSYS|MSYSTEM|MINGW|SHELL|EXEPATH|HOME|PLINK|SSH_ASKPASS|TERM|PWD|OLDPWD|SHLVL|_$|path$)/i.test(k)));
const doUnix = (p) => /msys|mingw|cygwin|\\Git\\usr|\\Git\\bin|strawberry/i.test(p);
AMBIENTE.Path = process.env.PATH.split(";").filter((p) => p && !doUnix(p)).concat(process.env.PATH_DO_GIT ? ["C:\\Program Files\\Git\\usr\\bin"] : []).join(";");

let navegador, pagina, WS;
const env = () => Object.fromEntries(readFileSync(join(WS, ".env"), "utf8").split(/\r?\n/).map((l) => /^([A-Z_]+)=["']?(.*?)["']?$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
async function abrir(extra = {}) {
  spawn(exe(), [`--remote-debugging-port=${DEPURACAO}`], { detached: true, stdio: "ignore", env: { ...AMBIENTE, ...extra } }).unref();
  navegador = await ate("o app abrir", () => chromium.connectOverCDP(`http://127.0.0.1:${DEPURACAO}`), 60);
  pagina = await ate("a janela", () => navegador.contexts()[0]?.pages()[0], 30);
}
const noPainel = () => ate("o painel na janela", async () => {
  const erro = await pagina.evaluate(() => (location.protocol === "file:" ? document.body.innerText : "")).catch(() => "");
  if (/Something stopped|Algo parou/.test(erro)) { console.log(erro); throw Object.assign(new Error("a tela mostrou erro"), { fatal: true }); }
  // Sem conta, a primeira abertura pergunta como a pessoa quer entrar: o teste segue sem conta.
  if (/\/entrar\/comecar/.test(pagina.url())) { dizer("a tela de entrada apareceu: Agora não"); await pagina.click("#agora-nao", { timeout: 10_000 }).catch(() => {}); }
  return /^http:\/\/127\.0\.0\.1:\d+\/(?!entrar)/.test(pagina.url()) && pagina.url();
}, 600);
const api = (caminho, corpo) => pagina.evaluate(async ({ caminho, corpo }) => {
  const { csrf } = corpo ? await (await fetch("/api/agentes")).json() : {};
  const r = await fetch(caminho, corpo ? { method: "POST", headers: { "Content-Type": "application/json", "X-Painel-CSRF": csrf }, body: JSON.stringify(corpo) } : undefined);
  return { status: r.status, corpo: await r.json() };
}, { caminho, corpo });
async function consultar(sql, valores) {
  const c = new pg.Client({ connectionString: env().BRAIN_DB_URL });
  await c.connect();
  try { return (await c.query(sql, valores)).rows; } finally { await c.end(); }
}
const mensagens = async (conversa) => (await consultar("select count(*)::int as n from mensagens where conversa = $1", [conversa]))[0].n;
const saude = async () => (await (await fetch(`http://127.0.0.1:${env().PAINEL_PORT}/saude`)).json()).painel === "ok";
async function gatewayDePe() {
  const porta = Number(env().BRAIN_GATEWAY_PORTA);
  await ate(`o gateway escutar na ${porta}`, () => new Promise((r) => { const s = connect(porta, "127.0.0.1", () => { s.destroy(); r(true); }); s.on("error", () => r(false)); }), 240, 2000);
}
async function conferirDados({ agente, conversa }) {
  const a = await api("/api/agentes");
  assert.ok(a.corpo.agentes?.some((x) => x.id === agente), `o agente sumiu: ${JSON.stringify(a).slice(0, 300)}`);
  assert.ok(JSON.stringify((await api(`/api/conversas?agente=${agente}`)).corpo).includes("Guarde esta frase"), "a conversa sumiu");
  assert.equal(await mensagens(conversa), 2);
}

// Só o latest.yml e o instalador, como o release: o que o app pede fica anotado.
const pedidos = [];
const servidor = createServer((q, r) => {
  const nome = basename(new URL(q.url, "http://x").pathname), arquivo = join(NOVA, nome);
  pedidos.push(nome);
  if (!/^(latest\.yml|Revy-[\d.]+-instalador\.exe)$/.test(nome) || !existsSync(arquivo)) return r.writeHead(404).end();
  r.writeHead(200, { "Content-Length": statSync(arquivo).size });
  createReadStream(arquivo).pipe(r);
});

try {
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
  const REVY_ATUALIZACAO_URL = `http://127.0.0.1:${servidor.address().port}`;
  execFileSync(ANTIGO, ["/S"], { timeout: 600_000 });
  await ate("o instalador terminar", () => exe() && existsSync(join(dirname(exe()), "resources", "app-update.yml")), 120);
  const antiga = versaoInstalada();
  assert.notEqual(antiga, VERSAO);
  dizer(`instalada a ${antiga}, sem perguntar nada`);
  if (principal()) { spawnSync("taskkill", ["/F", "/T", "/PID", String(principal().ProcessId)]); await dormir(2000); }

  // 1. A versão antiga em uso: conta com senha, um agente e uma conversa
  await abrir({ REVY_ATUALIZACAO_URL });
  await pagina.click('[data-modo="local"]', { timeout: 60_000 });
  await pagina.waitForSelector("#nome");
  WS = await ate("a pasta padrão", () => pagina.inputValue("#pasta"), 10);
  const senha = randomBytes(12).toString("hex");
  await pagina.fill("#nome", "Pessoa de Teste");
  await pagina.fill("#email", "teste@example.com");
  for (const campo of ["#senha", "#confirmacao"]) if (await pagina.$(campo)) await pagina.fill(campo, senha);
  await pagina.click("#criar");
  dizer(`painel da ${antiga} em ${new URL(await noPainel()).pathname}; pasta ${basename(WS)}`);
  await pagina.waitForLoadState("networkidle").catch(() => {});
  await pagina.screenshot({ path: join(SAIDA, "1-antiga.png") });
  // Até a 0.3.9, as ferramentas de outro Git no PATH calavam o gateway: sem ele não se cria agente, e a nova tem de consertar.
  const ids = { agente: "revy", conversa: randomUUID() };
  if (!process.env.PATH_DO_GIT) {
    await gatewayDePe();
    const { PERSONAGENS } = await import(pathToFileURL(join(dirname(exe()), "resources", "motor", "ops", "agente", "agentes.mjs")).href);
    const criado = await api("/api/agentes/criar", { dados: { nome: "Agente de antes", personagem: PERSONAGENS[0], faz: "Testa", instrucoes: "Responda curto.", contas: [] } });
    assert.equal(criado.status, 200, JSON.stringify(criado));
    ids.agente = criado.corpo.id;
  }
  const salva = await api("/api/conversas/salvar", { id: ids.conversa, titulo: "Teste", agente: ids.agente, mensagens: [{ role: "user", texto: "Guarde esta frase" }, { role: "assistant", texto: "Guardada" }] });
  assert.equal(salva.status, 200, JSON.stringify(salva));
  await conferirDados(ids);
  dizer(`${ids.agente === "revy" ? "conversa gravada" : "agente e conversa gravados"} na versão antiga`);

  // 2. O atualizador dela acha, baixa e avisa; o Reiniciar da pílula instala e abre a nova
  const [versao, acao] = await ate("o aviso de atualização", () => pagina.evaluate(() => new Promise((r) => window.revyApp.atualizacao.aoPronto((v, a) => r([v, a])))), 420);
  assert.deepEqual([versao, acao], [VERSAO, "reiniciar"]);
  dizer(`baixou a ${versao} (${[...new Set(pedidos)].join(", ")})`);
  await dormir(1500);
  await pagina.screenshot({ path: join(SAIDA, "2-aviso.png") });
  const velho = principal().ProcessId, t = Date.now();
  pagina.evaluate(() => window.revyApp.atualizacao.reiniciar()).catch(() => {});
  await ate("o app antigo sair", () => principal()?.ProcessId !== velho, 120);
  await navegador.close().catch(() => {});
  await ate("a versão nova instalada", () => versaoInstalada() === VERSAO, 420, 3000);
  await ate("o app novo abrir sozinho", () => principal(), 120);
  await ate("o painel novo responder", saude, 600, 3000);
  dizer(`da pílula ao painel da ${VERSAO}: ${((Date.now() - t) / 1000).toFixed(0)} s; abriu sozinho`);
  assert.equal(await mensagens(ids.conversa), 2, "a conversa sumiu do banco");

  // 3. Derrubado no susto e aberto de novo: agora com a janela à vista, para olhar a tela
  spawnSync("taskkill", ["/F", "/PID", String(principal().ProcessId)]);
  await ate("o app cair", () => !principal(), 30);
  await dormir(3000);
  await abrir();
  dizer(`aberta de novo em ${new URL(await noPainel()).pathname}, sem pedir senha`);
  await pagina.waitForLoadState("networkidle").catch(() => {});
  await conferirDados(ids);
  await gatewayDePe();
  dizer("gateway de pé");
  await ate("o nome como a pessoa digitou", async () => /Pessoa de Teste/.test(await pagina.textContent("#nome-agente")), 30);
  await pagina.screenshot({ path: join(SAIDA, "3-nova.png") });
  await pagina.goto(`${new URL(pagina.url()).origin}/projetos`);
  await pagina.waitForLoadState("networkidle").catch(() => {});
  await pagina.screenshot({ path: join(SAIDA, "4-projetos.png") });
  dizer("agente e conversa no lugar");
  dizer("PASSOU");
} catch (e) {
  console.error(`FALHOU: ${e.stack ?? e.message}`);
  try { await pagina?.screenshot({ path: join(SAIDA, "falha.png"), timeout: 5000 }); console.log(await pagina.evaluate(() => document.body.innerText.slice(0, 1500))); } catch { /* sem página */ }
  console.log(JSON.stringify(doApp().map((p) => ({ ...p, CommandLine: p.CommandLine?.slice(0, 160) })), null, 1), [...new Set(pedidos)]);
  const fim = (arquivo) => { if (existsSync(arquivo)) console.log(`\n--- ${arquivo}\n${readFileSync(arquivo, "utf8").split("\n").slice(-60).join("\n")}`); };
  for (const f of globSync("{Revy,revy-desktop}/{logs/revy.log,banco/postgres.log}", { cwd: process.env.APPDATA })) fim(join(process.env.APPDATA, f));
  if (WS && existsSync(join(WS, ".git"))) for (const f of readdirSync(join(WS, ".git")).filter((f) => /^brain-servico-.*\.log$/.test(f))) fim(join(WS, ".git", f));
  if (WS && existsSync(join(WS, ".env"))) {
    // O gateway linha a linha, com o ambiente que o app dá aos serviços.
    const { ambienteDosServicos } = await import("./local/logica-local.mjs"), { pastasDeDados } = await import("./local/caminhos.mjs");
    const r = join(dirname(exe()), "resources"), dados = globSync("{Revy,revy-desktop}", { cwd: process.env.APPDATA }).map((d) => join(process.env.APPDATA, d))[0];
    console.log("dados:", readdirSync(dados).join(" "), "| recursos:", readdirSync(r).join(" "));
    const p = pastasDeDados(dados), ambiente = ambienteDosServicos(AMBIENTE, { ...p, node: achar("**/node.exe", dados) ?? exe(), motor: join(r, "motor"), workspace: WS, mingit: join(r, "mingit") });
    const x = spawnSync(join(r, "mingit", "usr", "bin", "bash.exe"), ["-x", join(r, "motor", "ops", "agente", "gateway.sh").replaceAll("\\", "/")], { env: { ...ambiente, BRAIN_RAIZ: WS }, encoding: "utf8", timeout: 60_000 });
    console.log(`gateway.sh à mão (com o do app ainda de pé, a recusa por gateway-lifecycle é esperada): saiu com ${x.status}\n${(x.stdout + x.stderr).split("\n").filter((l) => !/KEY|SENHA|TOKEN|SEGREDO|DB_URL/i.test(l)).slice(-60).map((l) => l.slice(0, 220)).join("\n")}`);
  }
  process.exitCode = 1;
}
process.exit();
