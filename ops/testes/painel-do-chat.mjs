// O painel inteiro com o chat das tarefas, para os testes: servidor HTTP, banco, esteira e o MCP de verdade; quem pede (`rodar`) é do teste.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { criarConversas } from "../empresa/conversas.mjs";
import { definirSenha } from "../pessoas/senha.mjs";
import { criarClaudeCode } from "../../site/servidor/claude-code.mjs";
import { criarServidor } from "../../site/servidor/server.mjs";
import { montar, nunca } from "./esteira-de-teste.mjs";

// Uma chamada ao MCP, como o claude ou o gateway fariam: um processo, uma mensagem por linha.
export function pedirAoMcp({ command, args, env }, metodo, params = {}) {
  return new Promise((ok, falha) => {
    const p = spawn(command, args, { env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, ...env }, stdio: ["pipe", "pipe", "ignore"] });
    let lido = "";
    p.on("error", falha);
    p.stdout.on("data", (d) => { lido += d; if (lido.includes("\n")) { ok(JSON.parse(lido.split("\n")[0]).result); p.kill(); } });
    p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: metodo, params })}\n`);
  });
}

// O ciclo do git, de mentira: toda conversa é do repo acme/x e lê a pasta `cwd`.
function cicloFalso(cwd) {
  const estados = new Map();
  return {
    estadoDe: (c) => estados.get(c) ?? null, iniciou: (c) => { const e = estados.get(c); if (e) e.iniciada = true; },
    preparar: async ({ conversa }) => { const primeira = estados.get(conversa)?.iniciada !== true; estados.set(conversa, { nome: "x", slug: "acme/x", iniciada: !primeira }); return { cwd, primeira, ub: false, branch: "claude/teste" }; },
    parou: () => {}, consumirParado: () => false, guardar: async () => ({ guardou: false }), fechar: async () => ({ mudou: false }), limparParadas: async () => [], navegador: () => "nenhum",
  };
}

/** `rodar(o, usar)`: o turno. `usar(nome, args)` chama a ferramenta pelo MCP que o turno recebeu. `cwd`: a pasta que ele lê. */
export async function painelDoChat(t, banco, { chat = true, cwd, claude = {}, ...extra } = {}) {
  const m = montar(t, banco, { chat, rodar: { grill: nunca, produto: nunca, dev: nunca }, ciclo: { alcancaRepo: async (slug) => ({ ok: true, slug, permissao: "WRITE", arquivado: false }) }, ...extra });
  mkdirSync(join(m.raiz, "Projects", "x"), { recursive: true });
  mkdirSync(join(m.raiz, "estado"), { recursive: true });
  writeFileSync(join(m.raiz, "Projects", "x", "INSTRUCOES.md"), "# x\n\nRepo: acme/x\nChecagem: `npm test`\nPreparo: ``\n");
  writeFileSync(join(m.raiz, "config", "pessoas.json"), JSON.stringify({ ana: { dono: true, telegram: { id: 111 } } }));
  writeFileSync(join(m.raiz, "config", "cliente.json"), JSON.stringify({ terminal: true, modulos: { desenvolvedor: true }, repos: { donos: ["acme"], soLeitura: [] }, esteira: { donosMain: ["acme"], orgsBarradas: [], qaBarrado: [] } }));
  writeFileSync(join(m.raiz, ".env"), "");
  definirSenha(m.raiz, "ana", "senha-da-ana-123");
  const ciclo = cicloFalso(cwd ?? m.raiz), conversas = criarConversas(async () => banco), turnos = [];
  const roteiro = { rodar: async () => "ok" };
  const claudeCode = criarClaudeCode({ raiz: m.raiz, home: m.raiz, env: { PATH: process.env.PATH }, estadoPassos: () => join(m.raiz, "estado"), reposDir: join(m.raiz, "repos"), login: async () => ({ estado: "logado", dica: "" }), ciclo,
    clonar: async () => {}, historico: (p, c, o) => conversas.historico(p, c, o),
    rodar: async (o) => { turnos.push(o); const texto = await roteiro.rodar(o, async (nome, args = {}) => { const r = await pedirAoMcp(o.mcpConfig.mcpServers.tarefas, "tools/call", { name: `tarefa_${nome}`, arguments: args }); return { erro: r.isError, texto: r.content[0].text }; }); return { texto, textos: [texto], erro: null, sessao: o.sessao, custo: 0, uso: null }; },
    ...claude });
  const s = criarServidor({ raiz: m.raiz, senha: "x", env: {}, banco, esteira: m.esteira, claudeCode, conversas, sincronizar: () => ({ status: "ok" }), pausaSync: 0 });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => { s.closeAllConnections?.(); s.close(r); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(`${url}/entrar`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario: "ana", senha: "senha-da-ana-123" }) });
  const cookie = entrada.headers.get("set-cookie").split(";")[0];
  const { csrf } = await (await fetch(`${url}/api/agente`, { headers: { cookie } })).json();
  const get = async (r) => (await fetch(url + r, { headers: { cookie } })).json();
  const post = async (r, corpo) => { const x = await fetch(url + r, { method: "POST", headers: { cookie, "content-type": "application/json", "x-painel-csrf": csrf }, body: JSON.stringify(corpo) }); return { status: x.status, ...(await x.json()) }; };
  const dizer = (texto, conversa, rodar, mais = {}) => { if (rodar) roteiro.rodar = rodar; return post("/api/claude-code/mensagem", { texto, conversa, agente: "dev", modelo: "claude-code:haiku", ...mais }); };
  return { ...m, url, get, post, dizer, turnos, conversas, servidor: s, claudeCode };
}
