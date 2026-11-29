// O Connect MCP tem executor e shell remotos. Aqui o agente só vê as tools escolhidas do app: leituras e escritas.
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { lerIntegracoes, validarIntegracoes, ehLeituraComposio, ehEscritaComposio } from './integracoes.mjs';

const objeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);
function resultado(r) {
  if (r?.isError) throw new Error('Composio recusou a leitura');
  const valor = r?.structuredContent ?? r?.content?.find(c => c.type === 'text')?.text;
  return typeof valor === 'string' ? JSON.parse(valor) : valor;
}

export const expandir = (texto, env = process.env) => texto.replace(/\$\{([A-Z][A-Z0-9_]*)\}/g, (_, nome) => {
  if (!env[nome]) throw new Error('Credencial Composio ausente');
  return env[nome];
});

export function clienteComposio({ url, headers, buscar = fetch }) {
  let sessao, inicializado = false, id = 0;
  async function rpc(method, params) {
    const r = await buscar(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers, ...(sessao ? { 'mcp-session-id': sessao } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }), signal: AbortSignal.timeout(45_000) });
    if (!r.ok) throw new Error('Não foi possível acessar a Composio');
    sessao = r.headers.get('mcp-session-id') ?? sessao;
    const s = await r.text();
    let j;
    try { j = JSON.parse(s); } catch { j = JSON.parse(s.split('\n').filter(l => l.startsWith('data: ')).at(-1).slice(6)); }
    if (j.error) throw new Error('Composio recusou o pedido');
    return j.result;
  }
  return async (name, args) => {
    if (!inicializado) {
      await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'gustavo-brain-leitura', version: '1' } });
      inicializado = true;
    }
    return rpc('tools/call', { name, arguments: args });
  };
}

export function criarLeituras({ tools, chamar }) {
  if (!Array.isArray(tools) || !tools.length || tools.some(t => !ehLeituraComposio(t) && !ehEscritaComposio(t))) throw new Error('Somente tools explícitas do app');
  const permitidas = new Set(tools);
  let schemas;
  async function listar() {
    if (!schemas) {
      const r = resultado(await chamar('COMPOSIO_GET_TOOL_SCHEMAS', { tool_slugs: tools }));
      const lista = r?.data?.tool_schemas;
      if (!objeto(lista)) throw new Error('Composio não retornou as definições das leituras');
      schemas = tools.map(name => {
        const t = lista[name];
        if (!objeto(t?.input_schema)) throw new Error('Definição de leitura indisponível');
        // Escrita vai marcada: o gancho do gateway pede "sim" antes (ops/aprovacao/aprovacao.mjs, precisaDeSim).
        return ehLeituraComposio(name)
          ? { name, description: `Somente leitura. ${t.description ?? name}`, inputSchema: t.input_schema, annotations: { readOnlyHint: true, destructiveHint: false } }
          : { name, description: `Ação com efeito: pede o "sim" da pessoa antes. ${t.description ?? name}`, inputSchema: t.input_schema, annotations: { readOnlyHint: false, destructiveHint: true } };
      });
    }
    return schemas;
  }
  async function executar(name, args) {
    if (!permitidas.has(name) || !objeto(args)) throw new Error('Leitura não permitida');
    return chamar('COMPOSIO_MULTI_EXECUTE_TOOL', { tools: [{ tool_slug: name, arguments: args }], sync_response_to_workbench: false });
  }
  return { listar, executar };
}

async function iniciar() {
  const raiz = resolve(process.env.BRAIN_RAIZ || resolve(import.meta.dirname, '..', '..'));
  const i = validarIntegracoes(lerIntegracoes(raiz)).composio;
  if (!i || i.modo !== 'leitura') throw new Error('Composio de leitura não configurada');
  const leituras = criarLeituras({ tools: i.tools, chamar: clienteComposio({ url: expandir(i.url), headers: Object.fromEntries(Object.entries(i.headers ?? {}).map(([k, v]) => [k, expandir(v)])) }) });
  for await (const linha of createInterface({ input: process.stdin })) {
    let msg;
    try { msg = JSON.parse(linha); } catch { continue; }
    if (msg.id === undefined) continue;
    let result, error;
    try {
      if (msg.method === 'initialize') result = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'composio-leitura', version: '1' } };
      else if (msg.method === 'tools/list') result = { tools: await leituras.listar() };
      else if (msg.method === 'tools/call') {
        try { result = await leituras.executar(msg.params?.name, msg.params?.arguments ?? {}); }
        catch { result = { isError: true, content: [{ type: 'text', text: 'Não foi possível concluir esta leitura. Confira a conexão da conta na Composio.' }] }; }
      } else error = { code: -32601, message: 'Método não disponível' };
    } catch { error = { code: -32603, message: 'Não foi possível consultar as leituras da Composio' }; }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...(error ? { error } : { result }) }) + '\n');
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) iniciar().catch(() => { console.error('Composio de leitura indisponível'); process.exitCode = 1; });
