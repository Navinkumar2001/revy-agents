#!/usr/bin/env node
// A primeira subida do gateway cortada no meio (o PC desligou, o app caiu) e o app aberto de novo: o gateway tem de voltar
// sozinho. Corta em vários instantes da subida, sempre com o estado do OpenClaw do zero, e mede quanto a seguinte demora.
// Quando demora, mostra por quê: processos, travas no banco de estado, o que o gateway estava fazendo.
// Só para um Windows descartável (.github/workflows/windows-atualizacao-teste.yml): usa as pastas da conta que roda.
//   node windows-gateway-interrompido.mjs <pasta com o instalador> <pasta com playwright-core> [atraso do 1º corte, em ms]
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, globSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

if (process.platform !== "win32" || !process.env.CI) throw new Error("só num Windows descartável, com CI=1");
const [NOVA, LIBS] = process.argv.slice(2, 4).map((p) => resolve(p)), ATRASO = Number(process.argv[4] ?? 0);
const { chromium } = createRequire(join(LIBS, "x.js"))("playwright-core");
const CORTES = Array.from({ length: 15 }, (_, i) => 2500 + 500 * i + ATRASO), RAPIDO_S = 60, LIMITE_S = 330, DEPURACAO = 9333;

const inicio = Date.now();
const dizer = (t) => console.log(`[${((Date.now() - inicio) / 1000).toFixed(0).padStart(4)} s] ${t}`);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function ate(frase, conferir, limiteS, passoMs = 500) {
  const fim = Date.now() + limiteS * 1000;
  while (Date.now() < fim) {
    try { const v = await conferir(); if (v) return v; } catch { /* ainda não */ }
    await dormir(passoMs);
  }
  throw new Error(`${frase}: não aconteceu em ${limiteS} s`);
}
const ps = (comando) => execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", comando], { encoding: "utf8", maxBuffer: 64e6 }).trim();
const processos = () => JSON.parse(ps("ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,CommandLine,@{n='Desde';e={$_.CreationDate.ToUniversalTime().ToString('o')}})"));
const DO_APP = /\\Programs\\revy-desktop\\|\\Roaming\\Revy\\/i;
const doApp = () => processos().filter((p) => DO_APP.test(p.ExecutablePath ?? "") && !/^(postgres|pg_ctl)\.exe$/i.test(p.Name));
const exe = () => globSync("*/Revy.exe", { cwd: join(process.env.LOCALAPPDATA, "Programs") }).map((p) => join(process.env.LOCALAPPDATA, "Programs", p))[0];
const REGISTRO = join(process.env.APPDATA, "Revy", "logs", "revy.log"), ESTADO = join(homedir(), ".openclaw-revy");
const ler = (f) => { try { return readFileSync(f, "utf8"); } catch { return ""; } };
let WS;
const env = () => Object.fromEntries(ler(join(WS, ".env")).split(/\r?\n/).map((l) => /^([A-Z_]+)=["']?(.*?)["']?$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
const escuta = () => new Promise((r) => { const s = connect(Number(env().BRAIN_GATEWAY_PORTA), "127.0.0.1", () => { s.destroy(); r(true); }); s.on("error", () => r(false)); });
const doGateway = () => ler(join(WS, ".git", "brain-servico-gateway.log"));
const semCor = (t) => t.replace(/\x1b\[[0-9;]*m/g, "");

const AMBIENTE = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(MSYS|MSYSTEM|MINGW|SHELL|EXEPATH|HOME|TERM|PWD|OLDPWD|SHLVL|_$)/i.test(k)));
const abrir = (...args) => spawn(exe(), args, { detached: true, stdio: "ignore", env: AMBIENTE }).unref();
// O corte: tudo do app de uma vez, sem aviso, como numa queda de luz. O Postgres fica (o app sabe reabrir).
async function cortar() {
  for (let i = 0; i < 5; i++) {
    const vivos = doApp();
    if (!vivos.length) return;
    spawnSync("taskkill", ["/F", ...vivos.flatMap((p) => ["/PID", String(p.ProcessId)])], { stdio: "ignore" });
    await dormir(300);
  }
}
// O gateway subiu de novo no registro do app desde `antes`.
const subiu = (antes) => ate("o app abrir o gateway", () => /servico gateway: subiu/.test(ler(REGISTRO).slice(antes)), 120, 100);

function travas() {
  const banco = join(ESTADO, "state", "openclaw.sqlite");
  if (!existsSync(banco)) return "sem banco de estado";
  const pasta = mkdtempSync(join(tmpdir(), "estado-"));
  for (const s of ["", "-wal"]) if (existsSync(banco + s)) copyFileSync(banco + s, join(pasta, `e.sqlite${s}`));
  const db = new DatabaseSync(join(pasta, "e.sqlite"));
  try { return JSON.stringify(db.prepare("select scope, lease_key, owner, expires_at, heartbeat_at, payload_json from state_leases").all()); }
  catch (e) { return `não li: ${e.message}`; } finally { db.close(); }
}

// Três segundos de perfil do processo: os nomes das funções dizem o que ele repete enquanto espera.
async function perfil(pid) {
  spawnSync(process.execPath, ["-e", `process._debugProcess(${pid})`], { timeout: 10_000 });
  await dormir(1500);
  const [alvo] = await (await fetch("http://127.0.0.1:9229/json/list", { signal: AbortSignal.timeout(3000) })).json();
  const ws = new WebSocket(alvo.webSocketDebuggerUrl), espera = new Map();
  await new Promise((ok, falha) => { ws.onopen = ok; ws.onerror = falha; });
  ws.onmessage = (m) => { const d = JSON.parse(m.data); espera.get(d.id)?.(d.result ?? d.error); };
  let n = 0;
  const pedir = (method, params = {}) => new Promise((ok) => { espera.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params })); setTimeout(ok, 15_000); });
  await pedir("Profiler.enable");
  await pedir("Profiler.start");
  await dormir(3000);
  const { profile } = await pedir("Profiler.stop") ?? {};
  const recursos = await pedir("Runtime.evaluate", { expression: "JSON.stringify([process.argv, process.getActiveResourcesInfo()])", returnByValue: true });
  ws.close();
  const nos = new Map(profile.nodes.map((x) => [x.id, x])), pai = new Map(profile.nodes.flatMap((x) => (x.children ?? []).map((c) => [c, x.id])));
  const pilha = (id) => { const p = []; for (let i = id; i !== undefined && p.length < 14; i = pai.get(i)) p.push(nos.get(i).callFrame.functionName || "?"); return p.join(" < "); };
  return [recursos?.result?.value, ...profile.nodes.filter((x) => x.hitCount && !/^\((idle|program|garbage)/.test(x.callFrame.functionName)).sort((a, b) => b.hitCount - a.hitCount).slice(0, 12).map((x) => `${x.hitCount}× ${pilha(x.id)}`)].join("\n    ");
}
async function porQue(desde) {
  const todos = processos(), meus = todos.filter((p) => DO_APP.test(p.ExecutablePath ?? ""));
  console.log(meus.filter((p) => !/--type=/.test(p.CommandLine ?? "")).map((p) => `  ${p.ProcessId} < ${p.ParentProcessId} ${p.Desde} ${p.CommandLine?.slice(0, 260)}`).join("\n"));
  const presas = travas();
  console.log("  travas:", presas, "agora:", Date.now());
  for (const [, pid] of presas.matchAll(/\\"pid\\":(\d+)/g)) console.log(`  dono ${pid}:`, JSON.stringify(todos.find((p) => p.ProcessId === Number(pid)) ?? "não existe"));
  console.log("  estado:", globSync("{*,state/*,locks/*}", { cwd: ESTADO }).map((f) => { const s = statSync(join(ESTADO, f)); return `${f} ${s.size} ${s.mtime.toISOString().slice(11, 19)}`; }).join(" | "));
  console.log(`  registro do gateway:\n${semCor(doGateway().slice(desde)).split("\n").slice(-25).map((l) => `    ${l.slice(0, 260)}`).join("\n")}`);
  for (const f of globSync("openclaw*/openclaw*.log", { cwd: tmpdir() })) console.log(`  ${f}:\n${ler(join(tmpdir(), f)).split("\n").slice(-15).map((l) => `    ${l.slice(0, 400)}`).join("\n")}`);
  for (const p of meus.filter((x) => /openclaw/i.test(x.CommandLine ?? "") && /node\.exe$/i.test(x.ExecutablePath ?? "")).slice(-3)) {
    try { console.log(`  perfil do ${p.ProcessId}:\n    ${await perfil(p.ProcessId)}`); } catch (e) { console.log(`  sem perfil do ${p.ProcessId}: ${e.message ?? e.type}`); }
  }
}

execFileSync(globSync("*-instalador.exe", { cwd: NOVA }).map((f) => join(NOVA, f))[0], ["/S"], { timeout: 600_000 });
await ate("o instalador terminar", exe, 120);
await dormir(5000);
await cortar();
abrir(`--remote-debugging-port=${DEPURACAO}`);
const navegador = await ate("o app abrir", () => chromium.connectOverCDP(`http://127.0.0.1:${DEPURACAO}`), 60);
const pagina = await ate("a janela", () => navegador.contexts()[0]?.pages()[0], 30);
await pagina.click('[data-modo="local"]', { timeout: 60_000 });
await pagina.waitForSelector("#nome");
WS = await ate("a pasta padrão", () => pagina.inputValue("#pasta"), 10);
await pagina.fill("#nome", "Pessoa de Teste");
await pagina.fill("#email", "teste@example.com");
await dormir(15_000); // a varredura da abertura mata o que é do app: quem digita o nome e o e-mail demora mais que ela
await pagina.click("#criar");
await subiu(0).catch(async (e) => {
  console.log(await pagina.evaluate(() => `${location.href}\n${document.body.innerText.slice(0, 1500)}`).catch((x) => x.message));
  console.log(ler(REGISTRO).split("\n").slice(-40).join("\n"), "\n", globSync("*", { cwd: process.env.APPDATA }).join(" "));
  console.log(doApp().map((p) => `${p.ProcessId} < ${p.ParentProcessId} ${p.CommandLine?.slice(0, 200)}`).join("\n"));
  throw e;
});
const t0 = Date.now();
await ate("o gateway escutar", escuta, 240);
dizer(`sem corte, o gateway sobe em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
await navegador.close().catch(() => {});
appendFileSync(join(WS, ".env"), "\nOPENCLAW_GATEWAY_STARTUP_TRACE=1\nOPENCLAW_LOG_LEVEL=debug\n");

const lentos = [];
let presos = 0;
for (const corte of CORTES) {
  await cortar();
  await ate("o estado zerado", () => { rmSync(ESTADO, { recursive: true, force: true }); return !existsSync(ESTADO); }, 30);
  let antes = ler(REGISTRO).length, log = doGateway().length;
  abrir();
  await subiu(antes);
  await dormir(corte);
  const chegou = await escuta();
  await cortar();
  const ultima = semCor(doGateway().slice(log)).trim().split("\n").at(-1).slice(0, 160), presas = travas();
  antes = ler(REGISTRO).length;
  log = doGateway().length;
  abrir();
  await subiu(antes);
  const t = Date.now(), tempo = () => ((Date.now() - t) / 1000).toFixed(1);
  let de = true;
  if (/core:plugin-lifecycle/.test(presas)) presos++;
  try { await ate("rápido", escuta, RAPIDO_S); } catch {
    de = false;
    dizer(`corte aos ${corte} ms: ${RAPIDO_S} s e nada. Antes do corte: ${ultima}; travas: ${presas}`);
    await porQue(log);
    try { await ate("no limite", escuta, LIMITE_S - RAPIDO_S); de = true; } catch { /* nem assim */ }
    lentos.push(corte);
  }
  dizer(`corte aos ${corte} ms${chegou ? " (já estava de pé)" : ""}: ${/trava de plugins .* foi solta/.test(doGateway().slice(log)) ? "trava solta, " : ""}${de ? `de pé em ${tempo()} s` : `não subiu em ${LIMITE_S} s`} | parou em: ${ultima} | travas: ${presas.length > 300 ? `${presas.slice(0, 300)}…` : presas}`);
}
await cortar();
if (lentos.length) { console.error(`FALHOU: o gateway demorou depois dos cortes aos ${lentos.join(", ")} ms`); process.exit(1); }
dizer(`PASSOU; ${presos} dos ${CORTES.length} cortes deixaram a trava de plugins presa`);
process.exit();
