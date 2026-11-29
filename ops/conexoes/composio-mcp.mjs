// O Connect MCP tem executor e shell remotos. Aqui o agente só vê as tools escolhidas do app: leituras e escritas.
import { createInterface } from 'node:readline';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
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

// O gateway sobe este adaptador e pede a lista em cada conversa nova; buscar as definições na Composio
// custava 2,7 s (9 nov 2026). Elas ficam em disco por 24 h; com a rede fora, vale a cópia velha.
export const VALIDADE_DEFINICOES = 24 * 3600_000;
const temTodas = (guardado, tools) => objeto(guardado?.definicoes) && tools.every(t => objeto(guardado.definicoes[t]?.input_schema));

export function cacheEmDisco(arquivo) {
  return {
    ler: () => { try { return JSON.parse(readFileSync(arquivo, 'utf8')); } catch { return null; } },
    gravar: (valor) => { try { mkdirSync(dirname(arquivo), { recursive: true }); writeFileSync(arquivo, JSON.stringify(valor)); } catch { /* sem cache, só fica mais lento */ } },
  };
}

// Erro que o agente pode ler como está (por exemplo "escolha a conta"); os outros viram a frase genérica.
export class ErroDeUso extends Error {}

const toolkitPeloNome = tool => String(tool).split('_')[0].toLowerCase();
const PARAMETRO_CONTA = 'conta';

// `contas` do config/integracoes.json ([{ app, conta, rotulo }]) vira a função que `criarLeituras` pede:
// app -> [{ id, apelido }], ou null quando o app não tem contas listadas (fica a conta única de sempre).
export function contasDaConfig(lista) {
  if (!Array.isArray(lista) || !lista.length) return null;
  return app => {
    const doApp = lista.filter(c => c.app === app).map(c => ({ id: c.conta, apelido: c.rotulo }));
    return doApp.length ? doApp : null;
  };
}

// `contas(app)` devolve as contas configuradas do app ([{ id, apelido }]) ou null; sem ele, ou com null, o adaptador é o
// antigo, sem `account`. Cada tool de app com contas ganha o parâmetro `conta` (enum dos rótulos) que vira `account` no
// MULTI_EXECUTE. Sem `conta` e com uma só, usa ela. Com várias: a leitura consulta todas e marca a origem de cada
// resultado; a escrita exige a escolha.
export function criarLeituras({ tools, chamar, cache = null, agora = Date.now, contas = null, toolkitDe = toolkitPeloNome }) {
  if (!Array.isArray(tools) || !tools.length || tools.some(t => !ehLeituraComposio(t) && !ehEscritaComposio(t))) throw new Error('Somente tools explícitas do app');
  const permitidas = new Set(tools);
  let schemas;
  async function definicoes() {
    const guardado = cache?.ler();
    const serve = temTodas(guardado, tools);
    if (serve && agora() - guardado.quando < VALIDADE_DEFINICOES) return guardado.definicoes;
    let lista;
    try {
      lista = resultado(await chamar('COMPOSIO_GET_TOOL_SCHEMAS', { tool_slugs: tools }))?.data?.tool_schemas;
      if (!objeto(lista)) throw new Error('Composio não retornou as definições das leituras');
    } catch (e) { if (serve) return guardado.definicoes; throw e; }
    cache?.gravar({ quando: agora(), definicoes: { ...(objeto(guardado?.definicoes) ? guardado.definicoes : {}), ...Object.fromEntries(tools.filter(t => objeto(lista[t])).map(t => [t, lista[t]])) } });
    return lista;
  }
  async function base() {
    if (!schemas) {
      const lista = await definicoes();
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
  const contasDe = tool => contas?.(toolkitDe(tool)) ?? null;
  async function listar() {
    const lista = await base();
    if (!contas) return lista;
    return lista.map(t => {
      const cs = contasDe(t.name);
      if (!cs) return t;
      const escrita = t.annotations?.readOnlyHint === false;
      const dica = escrita ? 'Conta de onde sai a ação.' : cs.length > 1 ? 'Conta a consultar. Sem ela, leio de todas e marco a origem.' : 'Conta a consultar.';
      const esquema = { ...t.inputSchema, properties: { ...(t.inputSchema.properties ?? {}), [PARAMETRO_CONTA]: { type: 'string', enum: cs.map(c => c.apelido), description: dica } } };
      if (escrita && cs.length > 1) esquema.required = [...new Set([...(t.inputSchema.required ?? []), PARAMETRO_CONTA])];
      return { ...t, inputSchema: esquema };
    });
  }
  const multi = (name, args, account) => chamar('COMPOSIO_MULTI_EXECUTE_TOOL', { tools: [{ tool_slug: name, arguments: args, ...(account ? { account } : {}) }], sync_response_to_workbench: false });
  async function executar(name, args) {
    if (!permitidas.has(name) || !objeto(args)) throw new Error('Leitura não permitida');
    const cs = contasDe(name);
    if (!cs) return multi(name, args);
    const { [PARAMETRO_CONTA]: escolhida, ...resto } = args;
    const nomes = cs.map(c => c.apelido).join(', ');
    if (escolhida !== undefined) {
      const c = typeof escolhida === 'string' ? cs.find(x => x.apelido.toLowerCase() === escolhida.trim().toLowerCase() || x.id === escolhida) : null;
      if (!c) throw new ErroDeUso(`Conta não liberada. Use uma destas: ${nomes}.`);
      return multi(name, resto, c.id);
    }
    if (cs.length === 1) return multi(name, resto, cs[0].id);
    if (ehEscritaComposio(name)) throw new ErroDeUso(`Há mais de uma conta. Pergunte de qual sai a ação e passe em "conta": ${nomes}.`);
    const partes = await Promise.allSettled(cs.map(c => multi(name, resto, c.id).then(resultado)));
    if (partes.every(p => p.status === 'rejected')) throw new Error('Composio recusou a leitura');
    const corpo = { contas: cs.map((c, i) => partes[i].status === 'fulfilled' ? { conta: c.apelido, resultado: partes[i].value } : { conta: c.apelido, erro: 'Não foi possível ler esta conta.' }) };
    return { content: [{ type: 'text', text: JSON.stringify(corpo) }] };
  }
  return { listar, executar };
}

async function iniciar() {
  const raiz = resolve(process.env.BRAIN_RAIZ || resolve(import.meta.dirname, '..', '..'));
  const i = validarIntegracoes(lerIntegracoes(raiz)).composio;
  if (!i || i.modo !== 'leitura') throw new Error('Composio de leitura não configurada');
  const appDe = Object.fromEntries(Object.entries(i.toolkits ?? {}).flatMap(([app, ts]) => ts.map(t => [t, app])));
  const leituras = criarLeituras({ tools: i.tools, cache: cacheEmDisco(join(raiz, 'estado', 'cache', 'composio-definicoes.json')), contas: contasDaConfig(i.contas), toolkitDe: t => appDe[t] ?? toolkitPeloNome(t), chamar: clienteComposio({ url: expandir(i.url), headers: Object.fromEntries(Object.entries(i.headers ?? {}).map(([k, v]) => [k, expandir(v)])) }) });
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
        catch (e) { result = { isError: true, content: [{ type: 'text', text: e instanceof ErroDeUso ? e.message : 'Não foi possível concluir esta leitura. Confira a conexão da conta na Composio.' }] }; }
      } else error = { code: -32601, message: 'Método não disponível' };
    } catch { error = { code: -32603, message: 'Não foi possível consultar as leituras da Composio' }; }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...(error ? { error } : { result }) }) + '\n');
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) iniciar().catch(() => { console.error('Composio de leitura indisponível'); process.exitCode = 1; });
