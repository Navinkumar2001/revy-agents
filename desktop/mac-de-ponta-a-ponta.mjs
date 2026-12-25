#!/usr/bin/env node
// O modo local do Mac de verdade, como a pessoa usa: copia o Revy.app do dmg para uma pasta com espaço, abre pelo Finder
// (`open`), cria a conta pela tela, cria um agente e uma conversa, fecha, troca o app como o atualizador faz, abre de novo,
// derruba no susto e abre outra vez. Confere que os dados ficam e que nada sobra rodando.
// Só para um Mac descartável (.github/workflows/mac-local-teste.yml): usa a pasta de dados e a casa da conta que roda.
//   node mac-de-ponta-a-ponta.mjs <Revy.dmg>
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ioDoMac, planoDeTroca, trocarBundle } from "./atualizacao-mac.mjs";
import { binariosEm, lerMachO } from "./macho.mjs";

if (process.platform !== "darwin" || !process.env.CI) throw new Error("só num Mac descartável, com CI=1");
const DMG = process.argv[2], CASA = homedir();
const PASTA = join(CASA, "Minhas Coisas"), APP = join(PASTA, "Revy.app"), DADOS = join(CASA, "Library", "Application Support", "Revy"), WS = join(CASA, "Revy");
const SAIDA = join(import.meta.dirname, "dist", "teste-mac");
const RES = join(APP, "Contents", "Resources"), DEPURACAO = 9333;
const pedir = createRequire(join(import.meta.dirname, "recursos", "motor", "package.json"));
const { chromium } = pedir("playwright-core"), pg = pedir("pg");
mkdirSync(SAIDA, { recursive: true });

const inicio = Date.now();
const dizer = (t) => console.log(`[${((Date.now() - inicio) / 1000).toFixed(0).padStart(4)} s] ${t}`);
const rodar = (cmd, args, o = {}) => execFileSync(cmd, args, { encoding: "utf8", ...o }).trim();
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

// Tudo o que é do app, pelo executável de verdade (lsof) ou pela linha de comando.
function processos() {
  const linhas = rodar("ps", ["-axww", "-o", "pid=,ppid=,command="]).split("\n").map((l) => /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(l)).filter(Boolean);
  const exes = new Map();
  let pid;
  for (const l of (spawnSync("lsof", ["-nPw", "-u", String(process.getuid()), "-a", "-d", "txt", "-Fpn"], { encoding: "utf8", maxBuffer: 64e6 }).stdout ?? "").split("\n")) {
    if (l[0] === "p") pid = l.slice(1);
    else if (l[0] === "n" && !exes.has(pid)) exes.set(pid, l.slice(1));
  }
  const nosso = (t) => t.includes("Revy.app/") || t.includes(DADOS);
  return linhas.filter(([, p, , c]) => Number(p) !== process.pid && !c.includes("mac-de-ponta-a-ponta") && (nosso(c) || nosso(exes.get(p) ?? "")))
    .map(([, p, pai, c]) => ({ pid: Number(p), pai: Number(pai), exe: exes.get(p) ?? "", linha: c }));
}
const principal = () => processos().find((p) => p.exe.endsWith("/Contents/MacOS/Revy") && !p.linha.includes("--type="));
const servicos = (nome) => processos().filter((p) => p.linha.includes(`servico.mjs rodar ${nome} `));
const mostrar = (lista) => lista.map((p) => `    ${p.pid} (pai ${p.pai}) ${p.linha.slice(0, 150)}`).join("\n");

let navegador, pagina;
async function abrir() {
  rodar("open", ["-a", APP, "--args", `--remote-debugging-port=${DEPURACAO}`]);
  navegador = await ate("o app abrir", () => chromium.connectOverCDP(`http://127.0.0.1:${DEPURACAO}`), 60);
  pagina = await ate("a janela", () => navegador.contexts()[0]?.pages()[0], 30);
}
const noPainel = () => ate("o painel na janela", async () => {
  const erro = await pagina.evaluate(() => (location.protocol === "file:" ? document.body.innerText : "")).catch(() => "");
  if (/Something stopped|Algo parou/.test(erro)) { console.log(erro); throw Object.assign(new Error("a tela mostrou erro"), { fatal: true }); }
  // Sem conta, a primeira abertura pergunta como a pessoa quer entrar: o teste segue sem conta.
  if (/\/entrar\/comecar/.test(pagina.url())) { dizer("a tela de entrada apareceu: Agora não"); await pagina.click("#agora-nao", { timeout: 10_000 }).catch(() => {}); }
  return /^http:\/\/127\.0\.0\.1:\d+\/(configuracoes|conversa)/.test(pagina.url()) && pagina.url();
}, 420);
const env = () => Object.fromEntries(readFileSync(join(WS, ".env"), "utf8").split("\n").map((l) => /^([A-Z_]+)=["']?(.*?)["']?$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
const api = (caminho, corpo) => pagina.evaluate(async ({ caminho, corpo }) => {
  const { csrf } = corpo ? await (await fetch("/api/agentes")).json() : {};
  const r = await fetch(caminho, corpo ? { method: "POST", headers: { "Content-Type": "application/json", "X-Painel-CSRF": csrf }, body: JSON.stringify(corpo) } : undefined);
  return { status: r.status, corpo: await r.json() };
}, { caminho, corpo });
const escuta = (porta) => spawnSync("lsof", ["-nPw", `-iTCP:${porta}`, "-sTCP:LISTEN", "-t"], { encoding: "utf8" }).stdout.trim();
async function consultar(sql, valores) {
  const c = new pg.Client({ connectionString: env().BRAIN_DB_URL });
  await c.connect();
  try { return (await c.query(sql, valores)).rows; } finally { await c.end(); }
}
async function gatewayDePe() {
  const porta = Number(env().BRAIN_GATEWAY_PORTA);
  await ate(`o gateway escutar na ${porta}`, () => escuta(porta), 300, 2000);
  return porta;
}
async function fechar() {
  const p = principal();
  const antes = Date.now();
  await navegador.close().catch(() => {});
  const pediu = spawnSync("osascript", ["-l", "JavaScript", "-e", `ObjC.import("AppKit"); $.NSRunningApplication.runningApplicationWithProcessIdentifier(${p.pid}).terminate`], { encoding: "utf8", timeout: 20_000 }); // o mesmo pedido do "Encerrar" do Dock
  if (pediu.stdout?.trim() === "true") dizer("encerrado pelo pedido do sistema, como no Dock");
  else { dizer(`o sistema não pôde pedir para sair (${pediu.stdout?.trim()} ${pediu.stderr?.trim()}); vai o SIGTERM`); process.kill(p.pid, "SIGTERM"); }
  await ate("o app sair", () => !principal(), 90, 500);
  await dormir(1500);
  const sobrou = processos();
  assert.deepEqual(sobrou, [], `sobrou processo depois de sair:\n${mostrar(sobrou)}`);
  for (const porta of [env().PAINEL_PORT, env().BRAIN_GATEWAY_PORTA, env().BRAIN_DB_PORTA]) assert.equal(escuta(porta), "", `a porta ${porta} ficou aberta`);
  assert.equal(existsSync(join(DADOS, "banco", "pg", "postmaster.pid")), false, "o banco não desligou limpo");
  dizer(`fechou em ${((Date.now() - antes) / 1000).toFixed(1)} s; nenhum processo e nenhuma porta sobraram`);
}
async function conferirDados({ agente, conversa }) {
  const a = await api("/api/agentes");
  assert.ok(a.corpo.agentes.some((x) => x.id === agente), "o agente sumiu");
  const c = await api(`/api/conversas?agente=${agente}`);
  assert.ok(JSON.stringify(c.corpo).includes("Guarde esta frase"), "a conversa sumiu");
  assert.equal((await consultar("select count(*)::int as n from mensagens where conversa = $1", [conversa]))[0].n, 2);
}

try {
  dizer(`macOS ${rodar("sw_vers", ["-productVersion"])} ${process.arch}; Gatekeeper: ${spawnSync("spctl", ["--status"], { encoding: "utf8" }).stdout.trim()}; bash ${rodar("/bin/bash", ["-c", "echo $BASH_VERSION"])}`);
  const montado = rodar("hdiutil", ["attach", DMG, "-nobrowse", "-readonly", "-mountrandom", "/tmp"]).split("\n").map((l) => l.split("\t").pop().trim()).filter((l) => l.startsWith("/")).pop();
  mkdirSync(PASTA, { recursive: true });
  rodar("ditto", [join(montado, "Revy.app"), APP]);
  rodar("hdiutil", ["detach", montado, "-force"]);
  dizer(`dmg de ${(statSync(DMG).size / 1e6).toFixed(0)} MB; app de ${rodar("du", ["-sm", APP]).split("\t")[0]} MB no disco`);
  rodar("codesign", ["--verify", "--deep", "--strict", APP]);
  const binarios = binariosEm(APP);
  const ruins = binarios.filter((b) => spawnSync("codesign", ["--verify", "--strict", b]).status !== 0);
  assert.deepEqual(ruins, [], "binário sem assinatura válida");
  const principais = binarios.filter((b) => /Resources\/(postgres|git)\/|Contents\/MacOS\//.test(b));
  for (const b of principais) assert.deepEqual(lerMachO(readFileSync(b)).map((f) => f.arch), [process.arch], b);
  dizer(`assinatura: app e ${binarios.length} binários válidos; Postgres, git e node só ${process.arch} (${principais.length})`);

  // Como vem do navegador: a marca de quarentena em cada arquivo, já com o "Abrir Mesmo Assim" da pessoa no app (0x40).
  const marcar = (alvo, bits, extra = []) => spawnSync("xattr", ["-w", ...extra, "com.apple.quarantine", `${bits};00000000;Safari;`, alvo]);
  marcar(RES, "0181", ["-r"]);
  marcar(APP, "01c1");
  dizer(`postgres com a quarentena: ${spawnSync(join(RES, "postgres", "bin", "postgres"), ["--version"], { encoding: "utf8", timeout: 30_000 }).stdout?.trim() || "bloqueado"}`);

  // 1. Primeira abertura
  const t0 = Date.now();
  await abrir();
  await pagina.click('[data-modo="local"]', { timeout: 30_000 });
  await pagina.waitForSelector("#nome");
  assert.equal(await ate("a pasta padrão", () => pagina.inputValue("#pasta"), 10), WS);
  await pagina.fill("#nome", "Pessoa de Teste");
  await pagina.fill("#email", "teste@example.com");
  await pagina.screenshot({ path: join(SAIDA, "1-formulario.png") });
  await pagina.click("#criar");
  dizer(`conta enviada; painel em ${await noPainel()}`);
  await pagina.waitForLoadState("networkidle").catch(() => {});
  await pagina.screenshot({ path: join(SAIDA, "2-painel.png") });
  dizer(`primeira abertura, do clique ao painel: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  assert.notEqual(spawnSync("xattr", ["-p", "com.apple.quarantine", join(RES, "postgres", "bin", "postgres")]).status, 0, "a quarentena ficou nos binários");
  const saude = await (await fetch(`${new URL(pagina.url()).origin}/saude`)).json();
  assert.equal(saude.painel, "ok");
  dizer(`Postgres: ${(await consultar("select version()"))[0].version}; base: ${JSON.stringify((await consultar("select datlocprovider, daticulocale from pg_database where datname = 'brain'"))[0])}`);
  dizer(`gateway escutando na ${await gatewayDePe()}`);

  // 2. Um agente, uma conversa e o "reiniciar gateway" do motor
  const { PERSONAGENS } = await import(pathToFileURL(join(RES, "motor", "ops", "agente", "agentes.mjs")).href);
  const gatewayAntes = servicos("gateway").map((p) => p.pid);
  const criado = await api("/api/agentes/criar", { dados: { nome: "Agente do Mac", personagem: PERSONAGENS[0], faz: "Testa", instrucoes: "Responda curto.", contas: [] } });
  assert.equal(criado.status, 200, JSON.stringify(criado));
  const ids = { agente: criado.corpo.id, conversa: randomUUID() };
  const salva = await api("/api/conversas/salvar", { id: ids.conversa, titulo: "Teste", agente: ids.agente, mensagens: [{ role: "user", texto: "Guarde esta frase" }, { role: "assistant", texto: "Guardada" }] });
  assert.equal(salva.status, 200, JSON.stringify(salva));
  // O painel reinicia o gateway por aqui quando muda uma conta ou uma chave (criar agente ele recarrega sem reiniciar).
  const saiu = JSON.stringify(rodar(join(APP, "Contents", "MacOS", "node"), [join(RES, "motor", "ops", "operacao", "servico.mjs"), "reiniciar", "gateway", "--raiz", WS], { env: { HOME: CASA, PATH: "/usr/bin:/bin:/usr/sbin:/sbin", ELECTRON_RUN_AS_NODE: "1", BRAIN_SUPERVISOR: "desktop" } }));
  dizer(`reiniciar gateway: ${saiu}`);
  await ate("o gateway trocar de processo", () => servicos("gateway").length === 1 && !gatewayAntes.includes(servicos("gateway")[0].pid), 60);
  await gatewayDePe();
  await conferirDados(ids);
  dizer(`agente ${ids.agente} e conversa gravados; o gateway reiniciou (${gatewayAntes} → ${servicos("gateway").map((p) => p.pid)})`);

  // 3. O que os serviços usam: git de dentro do app (também por https), backup do banco, npm, Claude Code
  const limpo = { HOME: CASA, PATH: "/usr/bin:/bin" }, git = join(RES, "git", "bin", "git");
  dizer(`${rodar(git, ["--version"], { env: limpo })}; commits no workspace: ${rodar(git, ["-C", WS, "log", "--oneline"], { env: limpo }).split("\n").length}`);
  assert.match(rodar(git, ["ls-remote", "https://github.com/git/git.git", "HEAD"], { env: limpo }), /^[0-9a-f]{40}\s+HEAD$/);
  rodar(join(RES, "postgres", "bin", "pg_dump"), ["-Fc", "-f", join(SAIDA, "brain.dump"), env().BRAIN_DB_URL], { env: limpo });
  assert.ok(statSync(join(SAIDA, "brain.dump")).size > 1000);
  dizer(`git por https e pg_dump ok; npm ${rodar(join(DADOS, "bin", "npm"), ["--version"], { env: limpo })}; Claude Code ${rodar(join(DADOS, "claude-code", "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"), ["--version"], { env: limpo })}`);
  dizer(`processos com tudo de pé:\n${mostrar(processos().filter((p) => !p.linha.includes("--type=")))}`);

  // 4. Fechar; o app usado continua com a assinatura inteira (nada escreve dentro dele); trocar como o atualizador
  await fechar();
  rodar("codesign", ["--verify", "--deep", "--strict", APP]);
  const io = ioDoMac({ reiniciar() {} }), baixado = join(PASTA, "baixado", "Revy.app");
  await io.copiar(APP, baixado);
  await io.conferirAssinatura(baixado);
  await trocarBundle(planoDeTroca(APP, baixado), io, dizer);
  dizer("assinatura intacta depois do uso; app trocado como na atualização");

  // 5. Segunda abertura
  let t = Date.now();
  await abrir();
  await noPainel();
  await ate("o nome como a pessoa digitou", async () => /Pessoa de Teste/.test(await pagina.textContent("#nome-agente")), 30);
  dizer(`segunda abertura: ${((Date.now() - t) / 1000).toFixed(0)} s, em ${new URL(pagina.url()).pathname}`);
  await conferirDados(ids);
  await gatewayDePe();
  await pagina.screenshot({ path: join(SAIDA, "3-de-novo.png") });

  // 6. Queda: o app morre sem desligar nada e abre de novo
  await navegador.close().catch(() => {});
  process.kill(principal().pid, "SIGKILL");
  await dormir(3000);
  const orfaos = processos().filter((p) => !p.linha.includes("--type="));
  assert.ok(orfaos.length > 0, "a queda devia deixar serviços soltos (é o caso a recuperar)");
  t = Date.now();
  await abrir();
  await noPainel();
  await conferirDados(ids);
  await gatewayDePe();
  const agora = new Set(processos().map((p) => p.pid));
  const velhos = orfaos.filter((p) => agora.has(p.pid));
  assert.deepEqual(velhos, [], `sobrou da queda:\n${mostrar(velhos)}`);
  for (const nome of ["painel", "gateway"]) assert.equal(servicos(nome).length, 1, `${nome} em dobro`);
  dizer(`depois da queda: ${orfaos.length} órfãos encerrados, tudo de pé em ${((Date.now() - t) / 1000).toFixed(0)} s, dados no lugar`);
  await fechar();
  dizer("PASSOU");
} catch (e) {
  console.error(`FALHOU: ${e.stack ?? e.message}`);
  try { await pagina?.screenshot({ path: join(SAIDA, "falha.png"), timeout: 5000 }); console.log(await pagina.evaluate(() => document.body.innerText.slice(0, 1500))); } catch { /* sem página */ }
  console.log(`processos:\n${mostrar(processos())}`);
  const fim = (arquivo) => { if (existsSync(arquivo)) console.log(`\n--- ${arquivo}\n${readFileSync(arquivo, "utf8").split("\n").slice(-60).join("\n")}`); };
  fim(join(DADOS, "logs", "revy.log"));
  fim(join(DADOS, "banco", "postgres.log"));
  fim(join(DADOS, "banco", "initdb.saida"));
  if (existsSync(join(WS, ".git"))) for (const f of readdirSync(join(WS, ".git")).filter((f) => /^brain-servico-.*\.log$/.test(f))) fim(join(WS, ".git", f));
  writeFileSync(join(SAIDA, "falhou"), "");
  process.exitCode = 1;
}
process.exit();
