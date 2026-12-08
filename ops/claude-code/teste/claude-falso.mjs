// Binário falso do `claude` para os testes: nunca fala com a Anthropic. Imprime stream-json gravado.
// Controle por FALSO_CLAUDE (JSON): { linhas?: string[], arquivo?: caminho do .jsonl, escrever?: { "rel": "texto" },
//   dormir?: ms, codigo?: n, stderr?: texto, login?: objeto do `auth status`, registro?: caminho onde gravar argv/stdin/env }.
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
