// Leitura da Pluggy (fatura do cartão Banco Exemplo e investimentos da XP) para a skill `financeiro`.
// Servidor MCP de stdio, sem dependência: duas tools sem argumento, só leitura. O POST /auth e os GET acontecem
// aqui dentro, com credenciais do ambiente; o agente nunca vê chave, itemId nem accountId, só totais.
// Não existe tool de pagamento, Pix ou transferência, e nenhum desses endpoints é mapeado.
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const SERVIDOR = 'pluggy';
const API = 'https://api.pluggy.ai';
const objeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const dia = v => (typeof v === 'string' ? v.slice(0, 10) : null);
const MAX_PAGINAS = 20;
const centavos = n => Math.round(n * 100) / 100;

export function criarPluggy({ env = process.env, buscar = fetch }) {
  const exigir = nome => {
    const v = env[nome]?.trim();
    if (!v) throw new Error(`falta ${nome} no .env`);
    return v;
  };
  async function chamar(metodo, rota, chave, corpo) {
    let r;
    try {
      r = await buscar(`${API}${rota}`, {
        method: metodo,
        headers: { accept: 'application/json', ...(corpo ? { 'content-type': 'application/json' } : {}), ...(chave ? { 'X-API-KEY': chave } : {}) },
        ...(corpo ? { body: JSON.stringify(corpo) } : {}),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (e) {
      throw new Error(e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'Pluggy demorou demais para responder, tente de novo em alguns minutos' : 'Pluggy fora do ar ou sem rede, tente de novo em alguns minutos');
    }
    if (r.status === 429) throw new Error('Pluggy: limite de pedidos atingido, tente de novo em alguns minutos');
    if (!r.ok) throw new Error(`Pluggy recusou (${r.status})${r.status === 401 || r.status === 403 ? ': credencial ou conexão do banco pode precisar de nova autorização' : ''}`);
    try { return await r.json(); } catch { throw new Error('Pluggy respondeu algo ilegível, tente de novo em alguns minutos'); }
  }
  // Confere tudo antes de sair: credencial faltando não gera chamada.
  async function chaveDeApi() {
    const j = await chamar('POST', '/auth', null, { clientId: exigir('PLUGGY_CLIENT_ID'), clientSecret: exigir('PLUGGY_CLIENT_SECRET') });
    if (typeof j?.apiKey !== 'string') throw new Error('Pluggy não devolveu chave');
    return j.apiKey;
  }
  // As listas da Pluggy vêm paginadas ({ page, totalPages, results }); percorre até o teto e avisa se cortou.
  async function paginar(rota, chave) {
    const sep = rota.includes('?') ? '&' : '?';
    const todos = [];
    let totalPaginas = 1;
    for (let p = 1; p <= Math.min(totalPaginas, MAX_PAGINAS); p++) {
      const j = await chamar('GET', `${rota}${sep}pageSize=500&page=${p}`, chave);
      todos.push(...lista(j));
      totalPaginas = Number.isInteger(j?.totalPages) ? j.totalPages : 1;
    }
    return { itens: todos, parcial: totalPaginas > MAX_PAGINAS };
  }
  const lista = j => (Array.isArray(j?.results) ? j.results.filter(objeto) : []);
  return {
    async fatura_Banco Exemplo() {
      const item = exigir('PLUGGY_ITEM_Banco Exemplo');
      exigir('PLUGGY_CLIENT_ID'); exigir('PLUGGY_CLIENT_SECRET');
      const chave = await chaveDeApi();
      const conta = lista(await chamar('GET', `/accounts?itemId=${encodeURIComponent(item)}`, chave)).find(c => c.type === 'CREDIT' || c.subtype === 'CREDIT_CARD');
      if (!conta?.id) throw new Error('o item do Banco Exemplo não tem conta de cartão');
      const { itens: bills, parcial } = await paginar(`/bills?accountId=${encodeURIComponent(conta.id)}`, chave);
      const faturas = bills
        .filter(b => typeof b.dueDate === 'string' && typeof b.totalAmount === 'number')
        .sort((a, b) => b.dueDate.localeCompare(a.dueDate))
        .slice(0, 2)
        .map(b => ({ vencimento: dia(b.dueDate), total: centavos(b.totalAmount), moeda: b.totalAmountCurrencyCode ?? 'BRL' }));
      return { faturas, fecha: dia(conta.creditData?.balanceCloseDate), ...(parcial ? { parcial: true } : {}) };
    },
    async investimentos_xp() {
      const item = exigir('PLUGGY_ITEM_XP');
      exigir('PLUGGY_CLIENT_ID'); exigir('PLUGGY_CLIENT_SECRET');
      const chave = await chaveDeApi();
      const porClasse = {};
      const { itens, parcial } = await paginar(`/investments?itemId=${encodeURIComponent(item)}`, chave);
      for (const i of itens) {
        if (typeof i.balance !== 'number') continue;
        const classe = typeof i.type === 'string' ? i.type : 'OUTROS';
        porClasse[classe] = centavos((porClasse[classe] ?? 0) + i.balance);
      }
      return { porClasse, total: centavos(Object.values(porClasse).reduce((a, b) => a + b, 0)), ...(parcial ? { parcial: true, aviso: 'lista cortada no teto de páginas: o total é parcial' } : {}) };
    },
  };
}

const DEF = descricao => ({ description: `Só leitura. ${descricao}`, inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, destructiveHint: false } });
export const TOOLS = {
  fatura_Banco Exemplo: DEF('Fatura do cartão Banco Exemplo: as 2 mais recentes (vencimento e total) e a data de fechamento.'),
  investimentos_xp: DEF('Posição dos investimentos na XP: total e total por classe de ativo.'),
};

export function criarServidor(pluggy) {
  return {
    listar: () => Object.entries(TOOLS).map(([name, d]) => ({ name, ...d })),
    async executar(name, args) {
      if (!Object.hasOwn(TOOLS, name) || !objeto(args)) throw new Error('Tool não permitida');
      return pluggy[name](args);
    },
  };
}

async function iniciar() {
  const servidor = criarServidor(criarPluggy({}));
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
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) iniciar().catch(() => { console.error('Pluggy indisponível'); process.exitCode = 1; });
