// O Connect MCP tem executor e shell remotos. Aqui o agente só vê as tools escolhidas do app: leituras e escritas.
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { lerIntegracoes, validarIntegracoes, ehLeituraComposio, ehEscritaComposio } from './integracoes.mjs';
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { REVY, lerAgentes } from '../agente/agentes.mjs';
import { contasDoColaborador, contasDoRegistro, ehDono, listarAtivas, podeUsar, sincronizarContas } from './composio-donas.mjs';
import { agentesDaPessoa, lerPessoas } from '../pessoas/pessoa.mjs';
import { gravarAtomico } from '../comum/util.mjs';
import { comQueda } from './quedas.mjs';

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
      await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'brain-leitura', version: '1' } });
      inicializado = true;
    }
    return rpc('tools/call', { name, arguments: args });
  };
}

// O gateway sobe este adaptador e pede a lista em cada conversa nova; buscar as definições na Composio
// custava 2,7 s (9 nov 2026). Elas ficam em disco; passadas 24 h o cache completo ainda responde na hora e a renovação
// roda em segundo plano. Só cache incompleto ou ausente espera a rede, até `prazoMs`. Com a rede fora, vale a cópia velha.
export const VALIDADE_DEFINICOES = 24 * 3600_000;
const temTodas = (guardado, tools) => objeto(guardado?.definicoes) && tools.every(t => objeto(guardado.definicoes[t]?.input_schema));

export function cacheEmDisco(arquivo) {
  return {
    ler: () => { try { return JSON.parse(readFileSync(arquivo, 'utf8')); } catch { return null; } },
    gravar: (valor) => { try { gravarAtomico(arquivo, JSON.stringify(valor)); } catch { /* sem cache, só fica mais lento */ } },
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

// `contas(app)` devolve as contas que QUEM PERGUNTA pode usar ([{ id, apelido }]), ou null; pode ser valor direto ou Promise.
// Sem ele, ou com null, a tool fica como sempre foi, sem `account`. Com lista vazia, as tools do app somem. `conta` fixa uma
// conta só. Cada tool de app com contas ganha o parâmetro `conta` (enum dos apelidos) que vira `account` no MULTI_EXECUTE.
// Sem `conta` e com uma só permitida, usa ela, leitura ou escrita. Com várias: a leitura consulta todas e marca a origem de
// cada resultado; a escrita exige a escolha.
// Colaborador (BRAIN_SO_LEITURA=1) só recebe as tools de leitura da lista, mesmo que ela tenha escrita.
export const ferramentasDoAdaptador = (tools, soLeitura) => soLeitura ? tools.filter(t => ehLeituraComposio(t)) : tools;

export function criarLeituras({ tools, chamar, cache = null, agora = Date.now, contas = null, conta: contaFixa = null, toolkitDe = toolkitPeloNome, prazoMs = 10_000 }) {
  if (!Array.isArray(tools) || !tools.length || tools.some(t => !ehLeituraComposio(t) && !ehEscritaComposio(t))) throw new Error('Somente tools explícitas do app');
  const permitidas = new Set(tools);
  let schemas;
  const buscar = async () => {
    let timer;
    const prazo = new Promise((_, no) => { timer = setTimeout(() => no(new Error('Composio não respondeu a tempo')), prazoMs); });
    try {
      const lista = resultado(await Promise.race([chamar('COMPOSIO_GET_TOOL_SCHEMAS', { tool_slugs: tools }), prazo]))?.data?.tool_schemas;
      if (!objeto(lista)) throw new Error('Composio não retornou as definições das leituras');
      return lista;
    } finally { clearTimeout(timer); }
  };
  const guardar = (guardado, lista) => cache?.gravar({ quando: agora(), definicoes: { ...(objeto(guardado?.definicoes) ? guardado.definicoes : {}), ...Object.fromEntries(tools.filter(t => objeto(lista[t])).map(t => [t, lista[t]])) } });
  let emRenovacao = null;
  async function definicoes() {
    const guardado = cache?.ler();
    const serve = temTodas(guardado, tools);
    if (serve && agora() - guardado.quando < VALIDADE_DEFINICOES) return guardado.definicoes;
    if (serve) {
      emRenovacao ??= buscar().then(lista => guardar(guardado, lista)).catch(() => {}).finally(() => { emRenovacao = null; });
      return guardado.definicoes;
    }
    let lista;
    try { lista = await buscar(); } catch (e) { if (serve) return guardado.definicoes; throw e; }
    guardar(guardado, lista);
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
  // Apelidos únicos dentro do app: dois iguais ganham " (2)". A escolha do agente é por apelido; o `account` sai com o id.
  const nomear = lista => {
    if (!Array.isArray(lista)) return null;
    const vistos = new Map();
    return lista.map(c => { const k = String(c.apelido || c.id).toLowerCase(), n = (vistos.get(k) ?? 0) + 1; vistos.set(k, n); return { id: c.id, apelido: n > 1 ? `${c.apelido || c.id} (${n})` : (c.apelido || c.id) }; });
  };
  async function listar() {
    const lista = await base();
    if (!contas) return lista;
    const porApp = new Map();
    const saida = [];
    for (const t of lista) {
      const app = toolkitDe(t.name);
      if (!porApp.has(app)) porApp.set(app, Promise.resolve().then(() => contas(app)).then(nomear, () => null));
      const cs = await porApp.get(app);
      if (cs === null) { saida.push(t); continue; } // sem lista (ou não deu para conferir): a tool fica e a execução confere de novo
      if (!cs.length) continue; // nenhuma conta permitida a esta pessoa: a tool nem aparece
      const escrita = t.annotations?.readOnlyHint === false;
      const dica = escrita ? 'Conta de onde sai a ação.' : cs.length > 1 ? 'Conta a consultar. Sem ela, leio de todas e marco a origem.' : 'Conta a consultar.';
      const esquema = { ...t.inputSchema, properties: { ...(t.inputSchema.properties ?? {}), [PARAMETRO_CONTA]: { type: 'string', enum: cs.map(c => c.apelido), description: dica } } };
      if (escrita && cs.length > 1) esquema.required = [...new Set([...(t.inputSchema.required ?? []), PARAMETRO_CONTA])];
      saida.push({ ...t, inputSchema: esquema });
    }
    return saida;
  }
  const multi = (name, args, account) => chamar('COMPOSIO_MULTI_EXECUTE_TOOL', { tools: [{ tool_slug: name, arguments: args, ...(account ? { account } : {}) }], sync_response_to_workbench: false });
  async function executar(name, args) {
    if (!permitidas.has(name) || !objeto(args)) throw new Error('Leitura não permitida');
    if (contaFixa) { const { [PARAMETRO_CONTA]: _, ...resto } = args; return multi(name, resto, contaFixa); }
    const cs = contas ? nomear(await contas(toolkitDe(name))) : null;
    if (!cs) return multi(name, args);
    const { [PARAMETRO_CONTA]: escolhida, ...resto } = args;
    if (!cs.length) throw new ErroDeUso('Nenhuma conta liberada para esta pessoa neste app.');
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
  return { listar, executar, renovacao: async () => { await emRenovacao; } };
}

// `contas(app)` do adaptador de um dono: lê o registro em disco, confere na Composio em segundo plano (uma conferência de
// cada vez, no máximo uma por minuto) e devolve só as contas que a pessoa pode usar. Antes da migração não há registro: espera a
// Composio. Registro ilegível: não escreve nada e não libera conta nenhuma (as tools do app somem).
// Agente que não é a Revy: além de `podeUsar`, a conta tem de estar na lista `contas` dele no config/agentes.json (lido a
// cada chamada). Agente fora do registro, ou registro de agentes ilegível, não vê conta nenhuma.
// `falante` (BRAIN_FALANTE) é quem conversa. Se não é `pessoa` (colaborador num agente do dono), vale o segundo portão,
// conferido de novo aqui além da config: o agente tem de estar liberado a ele, e a conta, na ficha dele e ser da equipe
// (contasDoColaborador). A Revy de um colaborador, pessoa fora do registro ou registro ilegível: nenhuma conta.
// Sem `falante`, só a Revy do dono vê as contas dele: agente sem falante não vê nenhuma (falha fechada).
export function contasDoDono({ raiz, pessoa, agente = REVY, falante, apps, chamar, agora = Date.now }) {
  const quem = falante || (agente === REVY ? pessoa : '');
  const dono = ehDono(raiz, pessoa);
  let conferida = 0, emCurso = null;
  const conferir = () => emCurso ??= listarAtivas(chamar, apps).then(ativas => sincronizarContas({ raiz, ativas })).finally(() => { emCurso = null; });
  return async app => {
    try {
      let lista = contasDoRegistro(raiz);
      if (!lista) lista = await conferir();
      else if (agora() - conferida > 60_000) { conferida = agora(); conferir().catch(() => {}); }
      let liberadas = null;
      if (agente !== REVY) {
        try { const registro = lerAgentes(raiz); liberadas = Object.hasOwn(registro, agente) ? registro[agente]?.contas : null; } catch { return []; }
        if (!Array.isArray(liberadas)) return [];
      }
      if (!quem) return [];
      let doFalante = null;
      if (quem !== pessoa) {
        if (agente === REVY) return [];
        try {
          const perfil = lerPessoas(raiz)[quem], agentes = lerAgentes(raiz);
          if (!perfil || !agentesDaPessoa(perfil, agentes).includes(agente)) return [];
          doFalante = new Set(contasDoColaborador(perfil, agentes, Object.fromEntries(lista.map(c => [c.id, c.dona]))));
        } catch { return []; }
      }
      return lista.filter(c => c.toolkit === app && podeUsar(c, pessoa, dono) && (!liberadas || liberadas.includes(c.id)) && (!doFalante || doFalante.has(c.id))).map(c => ({ id: c.id, apelido: c.apelido }));
    } catch (e) { if (e?.status === 500) return []; throw e; }
  };
}

// Sem BRAIN_PESSOA valem as contas do config/integracoes.json, mas só para a Revy: agente com outro id e sem dono não vê conta nenhuma.
export function escolherContas({ raiz, pessoa, agente = REVY, falante, i, appDe, chamar }) {
  if (pessoa) return contasDoDono({ raiz, pessoa, agente, falante, apps: [...new Set(Object.values(appDe))], chamar });
  if (agente !== REVY) return async () => [];
  return contasDaConfig(i.contas);
}

async function iniciar() {
  const raiz = raizDoWorkspace();
  const i = validarIntegracoes(lerIntegracoes(raiz)).composio;
  if (!i || i.modo !== 'leitura') throw new Error('Composio de leitura não configurada');
  // A conferência de contas roda sozinha, a cada minuto: falha dela não é falha de uso e não conta como queda.
  const chamarSemQueda = clienteComposio({ url: expandir(i.url), headers: Object.fromEntries(Object.entries(i.headers ?? {}).map(([k, v]) => [k, expandir(v)])) });
  const chamar = comQueda(chamarSemQueda, { raiz, nome: 'composio', apps: Object.keys(i.toolkits ?? {}) });
  const appDe = Object.fromEntries(Object.entries(i.toolkits ?? {}).flatMap(([app, ts]) => ts.map(t => [t, app])));
  // Com BRAIN_PESSOA (um adaptador por dono, composio_<p>) as contas saem do registro em disco e só entram as que a
  // pessoa pode usar (ops/conexoes/composio-donas.mjs). Consultar a Composio app por app custava ~1 s cada; a conferência
  // (conta nova, apelido trocado) roda em segundo plano, uma vez por minuto, numa chamada só. Antes da migração não há
  // registro: aí espera a Composio. Sem BRAIN_PESSOA, valem as contas do config/integracoes.json, como sempre.
  const pessoa = process.env.BRAIN_PESSOA ?? '';
  const contas = escolherContas({ raiz, pessoa, agente: process.env.BRAIN_AGENTE || REVY, falante: process.env.BRAIN_FALANTE?.trim() || undefined, i, appDe, chamar: chamarSemQueda });
  // Colaborador (BRAIN_SO_LEITURA): só as tools de leitura, mesmo que a lista do dono tenha escrita.
  const soLeitura = process.env.BRAIN_SO_LEITURA === '1';
  const leituras = criarLeituras({ tools: ferramentasDoAdaptador(i.tools, soLeitura), cache: cacheEmDisco(join(raiz, 'estado', 'cache', 'composio-definicoes.json')), contas, toolkitDe: t => appDe[t] ?? toolkitPeloNome(t), chamar });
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
