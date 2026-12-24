// Binário falso do `claude` para os testes: nunca fala com a Anthropic. Imprime stream-json gravado.
// Controle por FALSO_CLAUDE (JSON): { linhas?: string[], arquivo?: caminho do .jsonl, escrever?: { "rel": "texto" },
//   dormir?: ms, codigo?: n, stderr?: texto, login?: objeto do `auth status`, registro?: caminho onde gravar argv/stdin/env,
//   roteiro?: passos { escrever: linha } | { esperarStdin: "user"|"control_response"|"control_request" } | { dormir: ms } | { neto: arquivo } (sobe um neto que dorme e grava o pid no arquivo)
//   | { sair: código } (morre ali, sem esperar o stdin fechar: o processo que cai no meio do turno), sessoes?: true (grava e procura a
//   sessão em projects/ como o claude de verdade: --resume sem o arquivo dá "No conversation found") }.
// Com `roteiro` o stdin é lido linha a linha; no fim dos passos espera o stdin fechar e sai. `esperarStdin` que
// encontra o stdin já fechado sai com código 3 (é assim que um teste vê um fechamento cedo demais).
// `sonda: "nome"` monta o roteiro a partir do trecho gravado pela sonda real (teste/fluxo-entrada.jsonl, ou `arquivo`):
// cada linha do stdout vira `escrever` e cada `sonda_stdin` vira `esperarStdin` do mesmo tipo. Assim o falso dá
// os mesmos `result` que o claude de verdade deu (ex.: uma `user` no meio do turno não ganha result próprio).
// `--replay-user-messages` (o chat com a entrada aberta): cada `user` lida volta no stdout com `isReplay`, como no claude de
// verdade; no roteiro, quando o `esperarStdin: "user"` a consome. Sem roteiro e com `--input-format stream-json`, o falso lê a
// primeira `user` (o `entrada` do registro é o texto dela), imprime as linhas e, se elas trazem um `result`, espera o stdin fechar.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, appendFileSync, statSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// `--falso <arquivo.json>` antes dos argumentos troca o FALSO_CLAUDE (o modo restrito não deixa extra de ambiente chegar
// ao filho); o par sai de `args`. `ambiente: true` grava o ambiente inteiro do filho no registro.
const argv = process.argv.slice(2);
const viaArquivo = argv[0] === "--falso";
const cfg = JSON.parse(viaArquivo ? readFileSync(argv[1], "utf8") : (process.env.FALSO_CLAUDE || "{}"));
if (cfg.sonda) cfg.roteiro = roteiroDaSonda(cfg.sonda, cfg.arquivo ?? fileURLToPath(new URL("./fluxo-entrada.jsonl", import.meta.url)));
function roteiroDaSonda(nome, arquivo) {
  const passos = [];
  let dentro = false;
  for (const l of readFileSync(arquivo, "utf8").split("\n")) {
    if (!l.trim()) continue;
    let o = null; try { o = JSON.parse(l); } catch { /* linha solta vai como está */ }
    if (o?.sonda) { if (dentro) break; dentro = o.sonda === nome; continue; }
    // `fechou_stdin` (marca da sonda) não é linha do stdin: o roteiro já espera o stdin fechar no fim.
    if (!dentro || o?.sonda_stderr || (o?.sonda_stdin && !o.sonda_stdin.type)) continue;
    if (o?.sonda_stdin) passos.push({ esperarStdin: o.sonda_stdin.type === "control_request" ? `control_request/${o.sonda_stdin.request?.subtype}` : o.sonda_stdin.type });
    else passos.push({ escrever: l });
  }
  if (!dentro && !passos.length) throw new Error(`sonda sem trecho gravado: ${nome}`);
  // A primeira `user` é o pedido inicial: o roteiro começa esperando por ela, como os roteiros escritos à mão.
  return passos;
}
const args = viaArquivo ? argv.slice(2) : argv;
const eco = args.includes("--replay-user-messages");
const emFluxo = args.includes("--input-format") && args[args.indexOf("--input-format") + 1] === "stream-json";
const replay = (l) => { let o = null; try { o = JSON.parse(l); } catch { return; } process.stdout.write(JSON.stringify({ type: "user", message: o.message, session_id: "sess-falsa", isReplay: true }) + "\n"); };
const textoDa = (l) => { try { const c = JSON.parse(l).message?.content; return typeof c === "string" ? c : JSON.stringify(c); } catch { return l; } };
// O --mcp-config chega como caminho de arquivo (que o painel apaga no fim): o registro guarda o que havia nele.
const iMcp = args.indexOf("--mcp-config"), mcpArg = iMcp >= 0 ? args[iMcp + 1] : null;
let mcpLido = null; try { if (mcpArg && !mcpArg.startsWith("{")) mcpLido = { caminho: mcpArg, texto: readFileSync(mcpArg, "utf8"), modo: statSync(mcpArg).mode & 0o777 }; } catch { /* sem arquivo */ }
if (args[0] === "auth") {
  if (cfg.semBinario) process.exit(127);
  process.stdout.write(JSON.stringify(cfg.login ?? { loggedIn: true }));
  process.exit(0);
}
if (cfg.roteiro) {
  const recebidas = [];
  const fila = [];
  let fechado = false, acordar = null;
  let resto = "";
  const avisar = () => { const a = acordar; acordar = null; a?.(); };
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (p) => { resto += p; let i; while ((i = resto.indexOf("\n")) >= 0) { const l = resto.slice(0, i); resto = resto.slice(i + 1); if (l) { recebidas.push(l); fila.push(l); } } avisar(); });
  process.stdin.on("end", () => { fechado = true; avisar(); });
  const proxima = async (tipo) => {
    for (;;) {
      while (fila.length) { const l = fila.shift(); let o = {}; try { o = JSON.parse(l); } catch { /* linha solta */ } const t = o.type === "control_request" ? `control_request/${o.request?.subtype}` : o.type; if (t === tipo || t.startsWith(`${tipo}/`)) return l; }
      if (fechado) return null;
      await new Promise((r) => { acordar = r; });
    }
  };
  const gravar = () => { if (cfg.registro) appendFileSync(cfg.registro, JSON.stringify({ args, mcpLido, entrada: recebidas.map((l) => l + "\n").join(""), linhas: recebidas, fechou: fechado, cwd: process.cwd(), ...(cfg.ambiente && { ambiente: process.env }) }) + "\n"); };
  (async () => {
    for (const passo of cfg.roteiro) {
      if (passo.escrever !== undefined) process.stdout.write(passo.escrever + "\n");
      else if (passo.neto) { const n = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", windowsHide: true }); writeFileSync(passo.neto, String(n.pid)); }
      else if (passo.dormir) await new Promise((r) => setTimeout(r, passo.dormir));
      else if (passo.sair !== undefined) { gravar(); process.exit(passo.sair); }
      else if (passo.esperarStdin) { const l = await proxima(passo.esperarStdin); if (l === null) { gravar(); process.stderr.write(`stdin fechou esperando ${passo.esperarStdin}`); process.exit(3); } if (eco && passo.esperarStdin === "user") replay(l); }
    }
    while (!fechado) await new Promise((r) => { acordar = r; });
    gravar();
    // `segurar: ms`: o stdin fechou e o processo não sai, como o claude esperando uma tarefa em segundo plano.
    if (cfg.segurar) await new Promise((r) => setTimeout(r, cfg.segurar));
    process.exit(cfg.codigo ?? 0);
  })();
} else {
let entrada = "", bruta = "", comecou = false;
process.stdin.setEncoding("utf8");
// Em stream-json o turno começa na primeira linha `user`, com o stdin ainda aberto; o texto dela é a `entrada` do registro.
process.stdin.on("data", (p) => {
  if (!emFluxo) { entrada += p; return; }
  bruta += p;
  const i = bruta.indexOf("\n");
  if (comecou || i < 0) return;
  comecou = true;
  const l = bruta.slice(0, i);
  entrada = textoDa(l);
  if (eco) replay(l);
  turno();
});
process.stdin.on("end", () => { if (!emFluxo) turno(); else if (!comecou) process.exit(cfg.codigo ?? 0); });
async function turno() {
  if (cfg.registro) appendFileSync(cfg.registro, JSON.stringify({ args, entrada, mcpLido, cwd: process.cwd(), temOauth: Boolean(process.env.CLAUDE_CODE_OAUTH_TOKEN), temChaveApi: Boolean(process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY), temGh: Boolean(process.env.GH_TOKEN || process.env.GITHUB_TOKEN), ghToken: process.env.GH_TOKEN ?? null, gitConfig: Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("GIT_CONFIG_"))), configDir: process.env.CLAUDE_CONFIG_DIR ?? null, temSegredo: Boolean(process.env.SEGREDO_TESTE), ghConfig: process.env.GH_CONFIG_DIR ?? null, base: process.env.ANTHROPIC_BASE_URL ?? null, chave: process.env.ANTHROPIC_API_KEY ?? null, janela: process.env.CLAUDE_CODE_MAX_CONTEXT_TOKENS ?? null, ajudante: Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("CLAUDE_CODE_SUBAGENT_"))), ...(cfg.ambiente && { ambiente: { ...process.env } }) }) + "\n");
  for (const [rel, texto] of Object.entries(cfg.escrever ?? {})) { mkdirSync(dirname(rel) === "." ? "." : dirname(rel), { recursive: true }); writeFileSync(rel, texto); }
  let linhas = cfg.linhas ?? readFileSync(cfg.arquivo ?? fileURLToPath(new URL("./fluxo-gravado.jsonl", import.meta.url)), "utf8").split("\n").filter(Boolean);
  // `sessoes: true`: guarda a sessão como o claude de verdade, em <CLAUDE_CONFIG_DIR ou ~/.claude>/projects/<cwd>/<sessão>.jsonl.
  // --session-id grava; --resume de uma sessão que não está lá devolve o "No conversation found" do claude, e nada mais.
  if (cfg.sessoes) {
    const iNova = args.indexOf("--session-id"), iVolta = args.indexOf("--resume");
    const sessao = iNova >= 0 ? args[iNova + 1] : iVolta >= 0 ? args[iVolta + 1] : null;
    const pastaDoCwd = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects", process.cwd().replace(/[^a-zA-Z0-9]/g, "-"));
    const arquivo = join(pastaDoCwd, `${sessao}.jsonl`);
    if (iVolta >= 0 && !existsSync(arquivo)) linhas = [JSON.stringify({ type: "result", subtype: "error_during_execution", is_error: true, errors: [`No conversation found with session ID: ${sessao}`], session_id: sessao })];
    else if (sessao) { mkdirSync(pastaDoCwd, { recursive: true }); appendFileSync(arquivo, JSON.stringify({ type: "user", sessionId: sessao, cwd: process.cwd(), message: { role: "user", content: entrada } }) + "\n"); }
  }
  for (const l of linhas) { process.stdout.write(l + "\n"); if (cfg.dormir) await new Promise((r) => setTimeout(r, cfg.dormir)); }
  if (cfg.stderr) process.stderr.write(cfg.stderr);
  // Com `result` o claude de verdade espera o stdin fechar (quem chamou fecha depois do último); sem ele, caiu e sai já.
  if (emFluxo && linhas.some((l) => { try { return JSON.parse(l).type === "result"; } catch { return false; } }) && !process.stdin.readableEnded) await new Promise((r) => process.stdin.once("end", r));
  process.exit(cfg.codigo ?? 0);
}
}
