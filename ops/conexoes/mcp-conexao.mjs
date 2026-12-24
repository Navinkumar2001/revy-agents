// Adaptador stdio de um MCP remoto com login (OAuth ou token colado): usa os tokens guardados, renova quando
// vencem e expõe as tools que o dono confirmou (escritas como acao_<nome>). Generaliza o padrão de composio-mcp.mjs.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { lerIntegracoes, validarIntegracoes } from './integracoes.mjs';
import { buscaDoApp, lerConexao, gravarConexao, renovar } from './mcp-login.mjs';
import { comQueda } from './quedas.mjs';
import { gravarDicas } from "../aprovacao/dicas.mjs";
import { linhas } from "../comum/linhas.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { ehObjeto as objeto } from "../comum/util.mjs";

export function cabecalhoDaConexao({ raiz, nome, buscar, agora = Date.now }) {
  const dados = () => lerConexao(raiz, nome);
  const renovada = async () => { const nova = await renovar({ conexao: dados(), buscar, agora }); gravarConexao(raiz, nome, nova); return nova; };
  return {
    cabecalho: async () => {
      let c = dados();
      if (c.access && c.expira && c.expira - agora() < 30_000 && c.refresh) c = await renovada();
      return c.bearer ? { authorization: 'Bearer ' + c.bearer } : c.access ? { authorization: 'Bearer ' + c.access } : {};
    },
    renovar: async () => { if (!dados().refresh) return false; await renovada(); return true; },
    buscar: (url, opcoes) => buscaDoApp({ ...dados(), buscar })(url, opcoes),
  };
}

export function clienteMcp({ url, cabecalho = async () => ({}), renovar, buscar = fetch }) {
  let sessao, pronto = false, id = 0;
  async function enviar(corpo, tentou) {
    const r = await buscar(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18', ...await cabecalho(), ...(sessao ? { 'mcp-session-id': sessao } : {}) }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(45_000) });
    if (r.status === 401 && !tentou && renovar && await renovar()) return enviar(corpo, true);
    if (r.status === 401) throw new Error('Login expirado. Entre de novo pelo painel.');
    if (!r.ok) throw new Error('Não foi possível acessar o app');
    sessao = r.headers.get('mcp-session-id') ?? sessao;
    return r;
  }
  async function rpc(method, params) {
    if (!pronto && method !== 'initialize') {
      await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'brain-leitura', version: '1' } });
      pronto = true;
      await enviar({ jsonrpc: '2.0', method: 'notifications/initialized' }).catch(() => {});
    }
    const s = await (await enviar({ jsonrpc: '2.0', id: ++id, method, params })).text();
    let j;
    try { j = JSON.parse(s); } catch { j = JSON.parse(s.split('\n').filter(l => l.startsWith('data: ')).at(-1).slice(6)); }
    if (j.error) throw new Error('O app recusou o pedido');
    return j.result;
  }
  return rpc;
}

export async function listarTools(rpc) {
  const todas = [];
  let cursor;
  do { const r = await rpc('tools/list', cursor ? { cursor } : {}); todas.push(...(r?.tools ?? [])); cursor = r?.nextCursor; } while (cursor && todas.length < 500);
  return todas.filter(t => typeof t?.name === 'string');
}
export const soLeitura = tools => tools.filter(t => t.annotations?.readOnlyHint === true);

// Nome que o agente vê: leitura com o nome do app; o resto como acao_<nome>, que sempre pede o "sim" (precisaDeSim).
export const nomeExposto = t => t.annotations?.readOnlyHint === true ? t.name : 'acao_' + t.name;

// `aoListar(tools)`: a lista crua do app, com as dicas dele (ops/aprovacao/dicas.mjs).
export function criarLeituras({ tools, rpc, aoListar = () => {} }) {
  if (!Array.isArray(tools) || !tools.length) throw new Error('Nenhuma ferramenta permitida');
  const permitidas = new Set(tools);
  let lista;
  // Só entra o que o dono liberou, pelo nome exposto: registro antigo (só leituras) não ganha escritas sozinho.
  const doApp = async () => {
    if (lista) return lista;
    const doServidor = await listarTools(rpc);
    aoListar(doServidor);
    const todas = doServidor.filter(t => permitidas.has(nomeExposto(t)));
    if (new Set(todas.map(nomeExposto)).size !== todas.length) throw new Error('Nome de ferramenta repetido');
    return lista = todas;
  };
  const listar = async () => (await doApp()).map(t => {
    const { name, title, description, inputSchema, annotations } = t, leitura = annotations?.readOnlyHint === true;
    return { name: nomeExposto(t), ...(title ? { title } : {}), description: leitura ? `Somente leitura. ${description ?? name}` : `Ação com efeito: pede o "sim" da pessoa antes. ${description ?? name}`, inputSchema: objeto(inputSchema) ? inputSchema : { type: 'object' }, annotations: { ...annotations, readOnlyHint: leitura } };
  });
  async function executar(name, args) {
    // Mapa pelo nome exposto: acao_<leitura> e <escrita> sem acao_ não existem nele, então não há burla por renomear.
    const t = typeof name === 'string' && objeto(args) ? (await doApp()).find(x => nomeExposto(x) === name) : null;
    if (!t) throw new Error('Ferramenta não permitida');
    return rpc('tools/call', { name: t.name, arguments: args });
  }
  return { listar, executar };
}

async function iniciar() {
  const raiz = raizDoWorkspace(), nome = process.env.CONEXAO ?? '';
  const i = validarIntegracoes(lerIntegracoes(raiz))[nome];
  if (!i || i.login !== 'oauth') throw new Error('Conexão não configurada');
  const leituras = criarLeituras({ tools: i.tools, aoListar: tools => gravarDicas(raiz, nome, tools), rpc: comQueda(clienteMcp({ url: i.url, ...cabecalhoDaConexao({ raiz, nome }) }), { raiz, nome, apps: [nome] }) });
  for await (const linha of linhas(process.stdin)) {
    let msg;
    try { msg = JSON.parse(linha); } catch { continue; }
    if (msg.id === undefined) continue;
    let result, error;
    try {
      if (msg.method === 'initialize') result = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: nome, version: '1' } };
      else if (msg.method === 'tools/list') result = { tools: await leituras.listar() };
      else if (msg.method === 'tools/call') {
        try { result = await leituras.executar(msg.params?.name, msg.params?.arguments ?? {}); }
        catch { result = { isError: true, content: [{ type: 'text', text: 'Não foi possível concluir esta leitura. Confira o login deste app no painel.' }] }; }
      } else error = { code: -32601, message: 'Método não disponível' };
    } catch { error = { code: -32603, message: 'Não foi possível consultar as leituras' }; }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...(error ? { error } : { result }) }) + '\n');
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) iniciar().catch(() => { console.error('Conexão indisponível'); process.exitCode = 1; });
