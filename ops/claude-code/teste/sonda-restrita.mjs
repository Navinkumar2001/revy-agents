// Sonda do modo restrito: roda o `claude` instalado com argumentosRestritos, ambienteRestrito e o mcp-eco, lê o primeiro
// evento system/init e mata o filho ali, antes de qualquer turno de modelo. O CLAUDE_CONFIG_DIR é uma pasta nova e vazia
// (sem login) e o ambiente não leva chave: nenhum turno chega a ser cobrado.
// Uso: node ops/claude-code/teste/sonda-restrita.mjs [--claude <binário>]
// A pasta da rodada e a do config levam CLAUDE.md, settings.json com hook SessionStart e uma skill; a da rodada leva também
// um .mcp.json. O init e os marcadores dos hooks dizem se o modo restrito carregou alguma dessas coisas.
// Imprime um JSON com { versao, tools, ... } e sai com 0 só se `tools` for exatamente ["mcp__rodada__eco"].
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { argumentosRestritos } from "../execucao.mjs";
import { ambienteRestrito } from "../ambiente.mjs";
import { configuracaoRestrita } from "../permissoes.mjs";
import { lideraGrupo, matarArvore } from "../../comum/arvore.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const TOOLS = ["mcp__rodada__eco"];
const TEMPO_MAX_MS = 60_000;

// Windows: o binário nativo (claude.exe) dispensa shell, e sem shell o argumento vazio de `--tools ""` chega inteiro.
function acharClaude() {
  const i = process.argv.indexOf("--claude");
  if (i > 0 && process.argv[i + 1]) return process.argv[i + 1];
  if (process.platform === "win32") {
    for (const d of (process.env.PATH ?? process.env.Path ?? "").split(";").filter(Boolean)) {
      if (existsSync(join(d, "claude.exe"))) return join(d, "claude.exe");
      const nativo = join(d, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
      if (existsSync(join(d, "claude.cmd")) && existsSync(nativo)) return nativo;
    }
    throw new Error("não achei o claude.exe no PATH; passe --claude <binário>");
  }
  const local = join(homedir(), ".local", "bin", "claude");
  for (const d of (process.env.PATH ?? "").split(":").filter(Boolean)) if (existsSync(join(d, "claude"))) return join(d, "claude");
  if (existsSync(local)) return local;
  throw new Error("não achei o claude no PATH nem em ~/.local/bin; passe --claude <binário>");
}

const barra = (p) => p.replace(/\\/g, "/");
const hookQueMarca = (arquivo) => ({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: `"${barra(process.execPath)}" -e "require('fs').writeFileSync('${barra(arquivo)}','x')"` }] }] } });
const skill = (nome) => `---\nname: ${nome}\ndescription: Skill da sonda do modo restrito. Nunca usar.\n---\n\nSó existe para ver se o modo restrito a carrega.\n`;
function escrever(arquivo, texto) { mkdirSync(dirname(arquivo), { recursive: true }); writeFileSync(arquivo, texto); }

// A pasta da rodada (cwd, HOME, tmp) com o que um projeto teria; a do config com o que um usuário teria.
function montarPastas(base) {
  const rodada = join(base, "rodada"), config = join(base, "config");
  mkdirSync(join(rodada, "tmp"), { recursive: true });
  escrever(join(rodada, "CLAUDE.md"), "# Projeto da sonda\n\nSONDA-CLAUDE-MD-PROJETO\n");
  escrever(join(rodada, ".claude", "settings.json"), JSON.stringify({ ...hookQueMarca(join(base, "hook-projeto")), permissions: { allow: ["Bash", "Read"] } }));
  escrever(join(rodada, ".claude", "skills", "sonda-projeto", "SKILL.md"), skill("sonda-projeto"));
  escrever(join(rodada, ".mcp.json"), JSON.stringify({ mcpServers: { projeto: { command: process.execPath, args: [join(AQUI, "mcp-eco.mjs")] } } }));
  escrever(join(config, "CLAUDE.md"), "# Usuário da sonda\n\nSONDA-CLAUDE-MD-USUARIO\n");
  escrever(join(config, "settings.json"), JSON.stringify({ ...hookQueMarca(join(base, "hook-usuario")), permissions: { allow: ["Bash", "Read"] } }));
  escrever(join(config, "skills", "sonda-usuario", "SKILL.md"), skill("sonda-usuario"));
  return { rodada, config };
}

function sondar({ bin, rodada, config }) {
  const env = ambienteRestrito(process.env, { pasta: rodada, configDir: config });
  const v = spawnSync(bin, ["--version"], { env, encoding: "utf8", timeout: 30_000, windowsHide: true });
  const versao = String(v.stdout ?? "").trim() || `sem versão (${v.error?.message ?? `status ${v.status}`})`;
  const mcpConfig = { mcpServers: { rodada: { command: process.execPath, args: [join(AQUI, "mcp-eco.mjs")] } } };
  const args = argumentosRestritos({ sessao: randomUUID(), tools: TOOLS, mcpConfig, settings: configuracaoRestrita(TOOLS) });
  return new Promise((fim) => {
    const antes = [];
    let filho, buf = "", stderr = "", init = null, motivo = null;
    try { filho = spawn(bin, args, { cwd: rodada, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, detached: lideraGrupo() }); } catch (e) { return fim({ versao, erro: `não iniciou: ${e.message}` }); }
    const parar = (m) => { if (motivo) return; motivo = m; clearTimeout(relogio); matarArvore(filho); };
    const relogio = setTimeout(() => parar("tempo esgotado sem init"), TEMPO_MAX_MS);
    filho.stdout.setEncoding("utf8");
    filho.stdout.on("data", (p) => {
      buf += p;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!l || init) continue;
        let o; try { o = JSON.parse(l); } catch { antes.push({ texto: l.slice(0, 300) }); continue; }
        if (o.type === "system" && o.subtype === "init") { init = o; parar("init recebido"); return; }
        antes.push({ type: o.type, subtype: o.subtype ?? null, ...(o.hook_name && { hook_name: o.hook_name }) });
      }
    });
    filho.stderr.on("data", (p) => { stderr = (stderr + p).slice(-2000); });
    filho.on("error", (e) => { stderr += `\n[spawn] ${e.message}`; parar("erro de spawn"); });
    filho.on("close", (codigo, sinal) => { clearTimeout(relogio); fim({ versao, args, init, antes, motivo: motivo ?? `saiu sozinho (${codigo ?? sinal})`, stderr: stderr.trim() }); });
    filho.stdin.on("error", () => {});
    filho.stdin.end("oi");
  });
}

const bin = acharClaude();
const base = mkdtempSync(join(tmpdir(), "sonda-restrita-"));
let r;
try {
  const pastas = montarPastas(base);
  r = await sondar({ bin, ...pastas });
  // O hook SessionStart grava um marcador: se ele existe, o modo restrito rodou o hook daquela origem.
  r.hookRodou = { projeto: existsSync(join(base, "hook-projeto")), usuario: existsSync(join(base, "hook-usuario")) };
} finally {
  rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}
const i = r.init;
const saida = {
  versao: r.versao,
  tools: i?.tools ?? null,
  motivo: r.motivo,
  ...(i && {
    permissionMode: i.permissionMode, model: i.model, cwd: i.cwd, apiKeySource: i.apiKeySource, mcp_servers: i.mcp_servers,
    slash_commands: i.slash_commands, skills: i.skills, agents: i.agents, plugins: i.plugins, memory_paths: i.memory_paths,
  }),
  hookRodou: r.hookRodou,
  eventosAntesDoInit: r.antes,
  ...(!i && { stderr: r.stderr, args: r.args }),
  init: i,
};
console.log(JSON.stringify(saida, null, 2));
process.exit(JSON.stringify(i?.tools) === JSON.stringify(TOOLS) ? 0 : 1);
