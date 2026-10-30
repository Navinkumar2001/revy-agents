// Escrita no GitHub direto, sem Composio (Projects/2026-10-29-plano-paridade-vanusa.md, Fase 6).
// Servidor MCP de stdio, sem dependência: três tools (criar_branch, gravar_arquivo, abrir_pr_draft) pela API REST
// com GITHUB_TOKEN do ambiente. O token é fine-grained (Contents e Pull requests, só os repos do Gustavo).
//
// Limites no código, além do token e do branch protection:
//   - só repos de dono da lista GITHUB_DONOS (padrão "gacherubini");
//   - nunca grava no branch padrão do repo nem em main/master;
//   - o PR sempre sai draft; não existe tool de merge, de push forçado nem de apagar.
// Cada tool pede o "sim" antes: ops/aprovacao/aprovacao.mjs (precisaDeSim) trata o servidor `github_escrita` inteiro como escrita.
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const SERVIDOR = 'github_escrita';
const API = 'https://api.github.com';
const PARTE = /^[A-Za-z0-9._-]{1,100}$/;
const PROTEGIDOS = new Set(['main', 'master']);
const objeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const texto = (v, max = 200_000) => typeof v === 'string' && v.length > 0 && v.length <= max;

export const donosPermitidos = (env = process.env) => (env.GITHUB_DONOS?.trim() || 'gacherubini').split(',').map(d => d.trim().toLowerCase()).filter(Boolean);

function repo(args, env) {
  const [dono, nome, ...resto] = String(args.repo ?? '').split('/');
  if (resto.length || !PARTE.test(dono ?? '') || !PARTE.test(nome ?? '') || nome === '.' || nome === '..') throw new Error('repo deve ser dono/nome');
  if (!donosPermitidos(env).includes(dono.toLowerCase())) throw new Error(`dono ${dono} fora da lista permitida`);
  return `${dono}/${nome}`;
}
function ramo(valor, campo = 'branch') {
  if (typeof valor !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(valor) || valor.includes('..') || valor.endsWith('/') || valor.endsWith('.lock')) throw new Error(`${campo} inválido`);
  return valor;
}
const caminho = p => {
  if (typeof p !== 'string' || !p || p.length > 300 || p.startsWith('/') || p.split('/').some(s => !s || s === '.' || s === '..' || s === '.git')) throw new Error('caminho inválido');
  return p;
};

export function criarGithub({ token, env = process.env, buscar = fetch }) {
  if (!token) throw new Error('GITHUB_TOKEN ausente');
  async function api(metodo, rota, corpo) {
    const r = await buscar(`${API}${rota}`, {
      method: metodo,
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'gustavo-brain', ...(corpo ? { 'content-type': 'application/json' } : {}) },
      ...(corpo ? { body: JSON.stringify(corpo) } : {}),
      signal: AbortSignal.timeout(30_000),
    });
    if (r.status === 404 && metodo === 'GET') return null;
    if (!r.ok) throw new Error(`GitHub recusou (${r.status})`);
    return r.json();
  }
  // Recusa o branch padrão (consultado no repo) e main/master, mesmo que o repo use outro padrão.
  async function ramoDeTrabalho(r, valor) {
    const b = ramo(valor);
    const info = await api('GET', `/repos/${r}`);
    if (!info) throw new Error('repo não encontrado');
    if (PROTEGIDOS.has(b.toLowerCase()) || b === info.default_branch) throw new Error('branch padrão ou main/master: escrita recusada');
    return { b, padrao: info.default_branch };
  }
  const enc = s => s.split('/').map(encodeURIComponent).join('/');
  return {
    async criar_branch(args) {
      const r = repo(args, env);
      const { b, padrao } = await ramoDeTrabalho(r, args.branch);
      const base = ramo(args.base ?? padrao, 'base');
      const ref = await api('GET', `/repos/${r}/git/ref/heads/${enc(base)}`);
      if (!ref?.object?.sha) throw new Error('base não encontrada');
      const novo = await api('POST', `/repos/${r}/git/refs`, { ref: `refs/heads/${b}`, sha: ref.object.sha });
      return { repo: r, branch: b, sha: novo?.object?.sha ?? ref.object.sha };
    },
    async gravar_arquivo(args) {
      const r = repo(args, env);
      const { b } = await ramoDeTrabalho(r, args.branch);
      const path = caminho(args.caminho);
      if (!texto(args.conteudo) || !texto(args.mensagem, 300)) throw new Error('conteudo e mensagem são obrigatórios');
      const atual = await api('GET', `/repos/${r}/contents/${enc(path)}?ref=${encodeURIComponent(b)}`);
      const res = await api('PUT', `/repos/${r}/contents/${enc(path)}`, { message: args.mensagem, content: Buffer.from(args.conteudo, 'utf8').toString('base64'), branch: b, ...(atual?.sha ? { sha: atual.sha } : {}) });
      return { repo: r, branch: b, caminho: path, criado: !atual?.sha, commit: res?.commit?.sha ?? null };
    },
    async abrir_pr_draft(args) {
      const r = repo(args, env);
      const { b, padrao } = await ramoDeTrabalho(r, args.branch);
      if (!texto(args.titulo, 256)) throw new Error('titulo é obrigatório');
      const base = ramo(args.base ?? padrao, 'base');
      const pr = await api('POST', `/repos/${r}/pulls`, { title: args.titulo, body: typeof args.descricao === 'string' ? args.descricao.slice(0, 60_000) : '', head: b, base, draft: true });
      return { repo: r, numero: pr?.number ?? null, url: pr?.html_url ?? null, draft: true };
    },
  };
}

const DEF = (descricao, props, required) => ({ description: `Ação com efeito: pede o "sim" da pessoa antes. ${descricao}`, inputSchema: { type: 'object', properties: props, required, additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true } });
const S = { type: 'string' };
export const TOOLS = {
  criar_branch: DEF('Cria um branch novo a partir do padrão do repo (nunca main/master).', { repo: S, branch: S, base: S }, ['repo', 'branch']),
  gravar_arquivo: DEF('Cria ou atualiza um arquivo num branch que não é o padrão.', { repo: S, branch: S, caminho: S, conteudo: S, mensagem: S }, ['repo', 'branch', 'caminho', 'conteudo', 'mensagem']),
  abrir_pr_draft: DEF('Abre um pull request draft. Merge é só do Gustavo, no GitHub.', { repo: S, branch: S, titulo: S, descricao: S, base: S }, ['repo', 'branch', 'titulo']),
};

export function criarServidor(github) {
  return {
    listar: () => Object.entries(TOOLS).map(([name, d]) => ({ name, ...d })),
    async executar(name, args) {
      if (!Object.hasOwn(TOOLS, name) || !objeto(args)) throw new Error('Tool não permitida');
      return github[name](args);
    },
  };
}

async function iniciar() {
  const servidor = criarServidor(criarGithub({ token: process.env.GITHUB_TOKEN?.trim() }));
  for await (const linha of createInterface({ input: process.stdin })) {
    let msg;
    try { msg = JSON.parse(linha); } catch { continue; }
    if (msg.id === undefined) continue;
    let result, error;
    if (msg.method === 'initialize') result = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: SERVIDOR, version: '1' } };
    else if (msg.method === 'tools/list') result = { tools: servidor.listar() };
    else if (msg.method === 'tools/call') {
      try { result = { content: [{ type: 'text', text: JSON.stringify(await servidor.executar(msg.params?.name, msg.params?.arguments ?? {})) }] }; }
      catch (e) { result = { isError: true, content: [{ type: 'text', text: `Não foi feito: ${e.message}` }] }; }
    } else error = { code: -32601, message: 'Método não disponível' };
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...(error ? { error } : { result }) }) + '\n');
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) iniciar().catch(() => { console.error('GitHub escrita indisponível'); process.exitCode = 1; });
