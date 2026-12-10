// Binário falso do `claude` para os testes: nunca fala com a Anthropic. Imprime stream-json gravado.
// Controle por FALSO_CLAUDE (JSON): { linhas?: string[], arquivo?: caminho do .jsonl, escrever?: { "rel": "texto" },
//   dormir?: ms, codigo?: n, stderr?: texto, login?: objeto do `auth status`, registro?: caminho onde gravar argv/stdin/env,
//   roteiro?: passos { escrever: linha } | { esperarStdin: "user"|"control_response"|"control_request" } | { dormir: ms } | { neto: arquivo } (sobe um neto que dorme e grava o pid no arquivo) }.
// Com `roteiro` o stdin é lido linha a linha; no fim dos passos espera o stdin fechar e sai. `esperarStdin` que
// encontra o stdin já fechado sai com código 3 (é assim que um teste vê um fechamento cedo demais).
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, appendFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const cfg = JSON.parse(process.env.FALSO_CLAUDE || "{}");
const args = process.argv.slice(2);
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
  const gravar = () => { if (cfg.registro) appendFileSync(cfg.registro, JSON.stringify({ args, entrada: recebidas.map((l) => l + "\n").join(""), linhas: recebidas, fechou: fechado, cwd: process.cwd() }) + "\n"); };
  (async () => {
    for (const passo of cfg.roteiro) {
      if (passo.escrever !== undefined) process.stdout.write(passo.escrever + "\n");
      else if (passo.neto) { const n = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", windowsHide: true }); writeFileSync(passo.neto, String(n.pid)); }
      else if (passo.dormir) await new Promise((r) => setTimeout(r, passo.dormir));
      else if (passo.esperarStdin) { const l = await proxima(passo.esperarStdin); if (l === null) { gravar(); process.stderr.write(`stdin fechou esperando ${passo.esperarStdin}`); process.exit(3); } }
    }
    while (!fechado) await new Promise((r) => { acordar = r; });
    gravar();
    process.exit(cfg.codigo ?? 0);
  })();
} else {
let entrada = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (p) => { entrada += p; });
process.stdin.on("end", async () => {
  if (cfg.registro) appendFileSync(cfg.registro, JSON.stringify({ args, entrada, cwd: process.cwd(), temOauth: Boolean(process.env.CLAUDE_CODE_OAUTH_TOKEN), temChaveApi: Boolean(process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY), temGh: Boolean(process.env.GH_TOKEN || process.env.GITHUB_TOKEN), temSegredo: Boolean(process.env.SEGREDO_TESTE), ghConfig: process.env.GH_CONFIG_DIR ?? null, base: process.env.ANTHROPIC_BASE_URL ?? null, chave: process.env.ANTHROPIC_API_KEY ?? null }) + "\n");
  for (const [rel, texto] of Object.entries(cfg.escrever ?? {})) { mkdirSync(dirname(rel) === "." ? "." : dirname(rel), { recursive: true }); writeFileSync(rel, texto); }
  const linhas = cfg.linhas ?? readFileSync(cfg.arquivo ?? fileURLToPath(new URL("./fluxo-gravado.jsonl", import.meta.url)), "utf8").split("\n").filter(Boolean);
  for (const l of linhas) { process.stdout.write(l + "\n"); if (cfg.dormir) await new Promise((r) => setTimeout(r, cfg.dormir)); }
  if (cfg.stderr) process.stderr.write(cfg.stderr);
  process.exit(cfg.codigo ?? 0);
});
}
