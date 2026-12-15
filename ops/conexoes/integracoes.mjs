// MCPs externos da empresa. O operador escolhe as tools de leitura; só os
// perfis marcados como dono recebem essa lista. Credenciais ficam no ambiente.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ehLeituraComposio, ehEscritaComposio } from "../aprovacao/aprovacao.mjs";
import { arquivoIntegracoes } from "../comum/caminhos.mjs";
import { lerCatalogo } from "./composio-catalogo.mjs";

// As regras de leitura e escrita da Composio moram em ops/aprovacao/aprovacao.mjs, junto da regra do "sim".
export { ehLeituraComposio, ehEscritaComposio };

const daComposio = (t, k) => ehLeituraComposio(t, k) || ehEscritaComposio(t, k);

const NOME = /^[a-z][a-z0-9_]{1,30}$/;
const URL_OAUTH = /^https:\/\/[a-z0-9.-]+(:\d+)?\/[^\s?#]*$/i;
const REFERENCIA = /^\$\{[A-Z][A-Z0-9_]*\}$/;
const HEADER = /^(?:Bearer )?\$\{[A-Z][A-Z0-9_]*\}$/;
const ID_CONTA = /^[A-Za-z0-9_-]{1,120}$/;
const objeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export function lerIntegracoes(raiz) {
  try {
    return JSON.parse(readFileSync(arquivoIntegracoes(raiz), "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return {};
    throw new Error("não foi possível ler config/integracoes.json");
  }
}

export function validarIntegracoes(integracoes) {
  const recusar = () => { throw new Error("integração inválida: use MCP conhecido, referências de ambiente e tools de leitura explícitas"); };
  if (!objeto(integracoes)) recusar();
  const ativas = {};
  for (const nome of Object.keys(integracoes).sort()) {
    let i = integracoes[nome];
    if (!NOME.test(nome) || /^(brain|timesheet|composio|whatsapp)_/.test(nome) || nome === "playwright" || nome === "whatsapp" || !objeto(i)) recusar();
    // Formato novo da Composio (sem lista de tools): `modo` é preenchido, é ele que o resto do motor usa para reconhecê-la.
    if (nome === "composio" && i.modo === undefined && i.login === undefined && i.tools === undefined && i.toolkits === undefined) i = { ...i, modo: "leitura" };
    if (Object.keys(i).some((k) => !["url", "headers", "tools", "toolkits", "contas", "ativa", "modo", "login", "nome"].includes(k))) recusar();
    if (i.login !== undefined && (i.login !== "oauth" || i.modo !== undefined || i.headers !== undefined || nome === "composio")) recusar();
    if (i.nome !== undefined && (i.login !== "oauth" || typeof i.nome !== "string" || !/^[^\n<>]{1,40}$/.test(i.nome))) recusar();
    if (i.modo !== undefined && (nome !== 'composio' || i.modo !== 'leitura')) recusar();
    if (i.ativa !== undefined && typeof i.ativa !== "boolean") recusar();
    if (typeof i.url !== "string" || !(i.login === "oauth" ? URL_OAUTH.test(i.url) : REFERENCIA.test(i.url))) recusar();
    if (i.headers !== undefined && (!objeto(i.headers) || Object.entries(i.headers).some(([k, v]) => !/^[A-Za-z0-9-]+$/.test(k) || typeof v !== "string" || !HEADER.test(v)))) recusar();
    // Composio: `toolkits` guarda a que app cada tool pertence; `tools` é derivado (e aceito sozinho, no formato antigo).
    // O nome `modo: "leitura"` ficou do piloto: hoje quer dizer "pelo adaptador filtrado", que expõe as leituras e,
    // desde 23 out 2026, as escritas do app (cada uma pede "sim" na conversa). Executor e shell nunca entram.
    let toolkits;
    if (i.toolkits !== undefined) {
      if (i.modo !== 'leitura' || i.tools !== undefined || !objeto(i.toolkits) || Object.entries(i.toolkits).some(([k, v]) => !NOME.test(k) || !Array.isArray(v) || v.some((t) => !daComposio(t, k)))) recusar();
      toolkits = Object.fromEntries(Object.entries(i.toolkits).filter(([, v]) => v.length).map(([k, v]) => [k, [...new Set(v)].sort()]));
    } else if (nome === "composio" && i.modo === "leitura" && i.tools === undefined) toolkits = {};
    else if (!Array.isArray(i.tools) || i.tools.some((t) => typeof t !== "string" || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(t))) recusar();
    else if (i.modo === 'leitura') {
      if (i.tools.some((t) => !daComposio(t))) recusar();
      toolkits = {};
      for (const t of i.tools) (toolkits[t.split('_')[0].toLowerCase()] ??= []).push(t);
    }
    // Composio com várias contas por app: cada uma é { app, conta, rotulo }. `conta` é o id da conexão na Composio e
    // `rotulo` é o nome que o agente enxerga ("pessoal1"). Sem a lista, o app usa a conta única de sempre.
    let contas;
    if (i.contas !== undefined) {
      if (i.modo !== 'leitura' || !Array.isArray(i.contas)) recusar();
      const rotulos = new Set(), ids = new Set();
      for (const c of i.contas) {
        if (!objeto(c) || Object.keys(c).sort().join() !== 'app,conta,rotulo' || typeof c.app !== 'string' || !toolkits?.[c.app] || typeof c.conta !== 'string' || !ID_CONTA.test(c.conta) || typeof c.rotulo !== 'string' || !NOME.test(c.rotulo)) recusar();
        if (rotulos.has(`${c.app}/${c.rotulo}`) || ids.has(c.conta)) recusar();
        rotulos.add(`${c.app}/${c.rotulo}`); ids.add(c.conta);
      }
      if (i.contas.length) contas = i.contas.map(({ app, conta, rotulo }) => ({ app, conta, rotulo }));
    }
    const tools = toolkits ? Object.values(toolkits).flat() : i.tools;
    if (i.ativa === false) continue;
    if (!tools.length && !(nome === "composio" && toolkits)) recusar();
    ativas[nome] = { url: i.url, transport: "streamable-http", ...(i.login ? { login: i.login, ...(i.nome ? { nome: i.nome } : {}) } : {}), ...(i.headers ? { headers: i.headers } : {}), ...(i.modo ? { modo: i.modo } : {}), ...(toolkits ? { toolkits } : {}), ...(contas ? { contas } : {}), tools: [...new Set(tools)].sort() };
  }
  return ativas;
}

// A lista de tools da Composio = o que o dono já tinha ligado + tudo que a descoberta achou de cada app (leitura e escrita;
// escrita continua pedindo "sim"). Pura. Executor e COMPOSIO_* ficam de fora pela mesma regra do validador.
export function comCatalogo(integracoes, catalogo) {
  const c = integracoes?.composio;
  if (!objeto(c) || c.login !== undefined || !objeto(catalogo)) return integracoes;
  const achadas = {};
  for (const [app, lista] of Object.entries(catalogo)) {
    if (app.startsWith("_") || !NOME.test(app) || !Array.isArray(lista)) continue;
    const slugs = lista.map((t) => (typeof t === "string" ? t : t?.slug)).filter((t) => daComposio(t, app));
    if (slugs.length) achadas[app] = slugs;
  }
  if (c.modo === undefined && c.tools !== undefined) return integracoes; // direto, sem o adaptador: não é o formato da Composio
  const { tools, ...resto } = c;
  let toolkits = objeto(c.toolkits) ? c.toolkits : {};
  if (c.toolkits === undefined && tools !== undefined) {
    // Formato antigo só com `tools`: agrupa por app, como o validador faria. Lista torta fica como está (o validador recusa).
    if (!Array.isArray(tools) || tools.some((t) => typeof t !== "string")) return integracoes;
    toolkits = {};
    for (const t of tools) (toolkits[t.split("_")[0].toLowerCase()] ??= []).push(t);
  }
  const juntos = Object.assign(Object.create(null), toolkits);
  for (const [app, slugs] of Object.entries(achadas)) juntos[app] = [...new Set([...(juntos[app] ?? []), ...slugs])].sort();
  return { ...integracoes, composio: { ...resto, ...(c.modo === undefined ? { modo: "leitura" } : {}), toolkits: juntos } };
}

// Quem lê tools (adaptador, scripts, tela, config) usa esta; `lerIntegracoes` cru fica para quem grava o arquivo.
export const lerIntegracoesComCatalogo = (raiz) => comCatalogo(lerIntegracoes(raiz), lerCatalogo(raiz));
export function lerIntegracoesAtivas(raiz) {
  return validarIntegracoes(lerIntegracoesComCatalogo(raiz));
}
