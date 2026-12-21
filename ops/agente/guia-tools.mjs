// "Ferramentas à mão": o nome completo das ferramentas mais usadas que o perfil pode chamar, no prompt de cada turno.
// Sem ele o modelo procurava com tool_search/tool_describe antes de cada chamada, ou chamava o nome curto e errava.
// O plugin brain-tetos acrescenta o texto depois do TOOLS.md. Nada aqui pode derrubar um turno: sem config, sem guia.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { permissoesDoPerfil, servidoresDoOpenclaw } from "./contexto.mjs";
import { nomeDaToolNoOpenclaw, nomesDeServidorNoOpenclaw } from "./nomes-openclaw.mjs";
import { agenteDaEntrada, idDaEntrada, pessoaDaEntrada } from "./agentes.mjs";
import { conexoesDaEntrada, lerConexoes } from "../conexoes/conexoes-da-entrada.mjs";
import { lerIntegracoesAtivas } from "../conexoes/integracoes.mjs";
import { doPainel, orientacao } from "./ajudantes.mjs";
import { ehObjeto as objeto } from "../comum/util.mjs";

export const MAX_FERRAMENTAS = 15;
export const MAX_CARACTERES = 6000;
const MAX_COMPOSIO = 7;
const MAX_ACEITOS = 6;

// Ordem de prioridade. O brain é o da própria pessoa; a Composio e o Linear levam o prefixo do servidor do perfil.
export const PREFERIDAS = {
  brain: ["buscar", "ler", "ler_documento", "listar"],
  composio: ["GMAIL_FETCH_EMAILS", "GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS", "GOOGLECALENDAR_EVENTS_LIST", "OUTLOOK_SEARCH_MESSAGES", "GOOGLEDRIVE_FIND_FILE", "GOOGLEDOCS_GET_DOCUMENT_BY_ID", "GOOGLESHEETS_BATCH_GET", "GITHUB_FIND_PULL_REQUESTS"],
  openclaw: ["web_search", "web_fetch"],
  linear: ["list_issues", "get_issue"],
};

const DESCRICAO = {
  buscar: ["busca na pasta e nas conversas", "texto"],
  ler: ["abre um arquivo da pasta", "caminho"],
  ler_documento: ["lê PDF, planilha ou documento", "caminho"],
  listar: ["lista o índice da pasta", null],
  web_search: ["pesquisa na web", "query"],
  web_fetch: ["abre uma página", "url"],
  GMAIL_FETCH_EMAILS: ["busca e-mails"],
  GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS: ["lista eventos de todas as agendas"],
  GOOGLECALENDAR_EVENTS_LIST: ["lista eventos de uma agenda"],
  OUTLOOK_SEARCH_MESSAGES: ["busca e-mails no Outlook"],
  GOOGLEDRIVE_FIND_FILE: ["acha arquivos no Drive"],
  GOOGLEDOCS_GET_DOCUMENT_BY_ID: ["lê um Google Doc pelo id"],
  GOOGLESHEETS_BATCH_GET: ["lê intervalos de uma planilha"],
  GITHUB_FIND_PULL_REQUESTS: ["acha pull requests"],
  list_issues: ["lista tarefas do Linear"],
  get_issue: ["abre uma tarefa do Linear"],
};

const casa = (padrao, nome) => padrao === nome || (padrao.endsWith("*") && nome.startsWith(padrao.slice(0, -1)));
// O id que o modelo vê: o servidor com o nome que o OpenClaw lhe dá (`seguros`, de nomesDeServidorNoOpenclaw; corta em 30)
// e a tool cortada para caber em 64. Sem `seguros`, o nome declarado.
const idNoOpenclaw = (seguros, servidor, tool) => nomeDaToolNoOpenclaw(seguros?.get(servidor) ?? servidor, tool);
const pessoaDe = (entrada) => { const i = String(entrada).indexOf("--"); return i < 0 ? String(entrada) : String(entrada).slice(0, i); };

// Candidatos que o allow libera: o id completo é o do próprio allow (explícito) ou o prefixo do servidor + nome (curinga).
// O curinga só vale para a tool que existe para a entrada (`existentes`, de toolsDaEntrada): sem isso o guia mandava
// chamar direto tool de app que a pessoa não tem. O allow já vem com o nome do OpenClaw (config.mjs, usarNomesDoOpenclaw).
function idsPermitidos(allow, deny, existentes, { prefixo, nome }) {
  const ids = new Set();
  for (const a of allow) {
    const m = a.match(prefixo);
    if (!m) continue;
    const id = nomeDaToolNoOpenclaw(m[0].slice(0, -2), nome);
    if (a.endsWith("__*")) { if (existentes.has(id)) ids.add(id); }
    else if (a === id) ids.add(a);
  }
  return [...ids].filter((id) => !deny.some((d) => casa(d, id)));
}

const aceitosDe = (def) => {
  const props = Object.keys(def?.input_schema?.properties ?? {});
  const obrig = Array.isArray(def?.input_schema?.required) ? def.input_schema.required : [];
  const resto = props.filter((p) => !obrig.includes(p));
  const aceitos = resto.slice(0, MAX_ACEITOS);
  if (resto.includes("conta") && !aceitos.includes("conta")) aceitos[MAX_ACEITOS - 1] = "conta";
  return { obrig, aceitos };
};

function linhaDe(id, nome, def) {
  const [texto, campo] = DESCRICAO[nome] ?? [nome];
  if (campo !== undefined) return `- \`${id}\`: ${texto}.${campo ? ` Obrigatório: ${campo}.` : ""}`;
  if (!objeto(def?.input_schema)) return `- \`${id}\`: ${texto}. Antes do primeiro uso, confiro com tool_describe.`;
  const { obrig, aceitos } = aceitosDe(def);
  return `- \`${id}\`: ${texto}. Obrigatório: ${obrig.length ? obrig.join(", ") : "nada"}.${aceitos.length ? ` Aceita: ${aceitos.join(", ")}.` : ""}`;
}

export function montarGuia({ entrada, tools, definicoes = {}, existentes = new Set(), seguros = null }) {
  const allow = Array.isArray(tools?.allow) ? tools.allow : [];
  const deny = Array.isArray(tools?.deny) ? tools.deny : [];
  const p = pessoaDe(entrada);
  const linhas = [];
  const pegar = (lista, tipo) => {
    let n = 0;
    for (const nome of lista) {
      if (tipo.max !== undefined && n >= tipo.max) break;
      for (const id of tipo.ids(nome)) { linhas.push(linhaDe(id, nome, definicoes?.[nome])); n++; break; }
    }
  };
  const doBrain = (n) => idNoOpenclaw(seguros, `brain_${p}`, n);
  pegar(PREFERIDAS.brain, { ids: (n) => (allow.some((a) => casa(a, doBrain(n))) && !deny.some((d) => casa(d, doBrain(n))) ? [doBrain(n)] : []) });
  pegar(PREFERIDAS.composio, { max: MAX_COMPOSIO, ids: (n) => idsPermitidos(allow, deny, existentes, { prefixo: /^composio[a-z0-9_-]*__/i, nome: n }).slice(0, 1) });
  pegar(PREFERIDAS.openclaw, { ids: (n) => (allow.includes(n) && !deny.some((d) => casa(d, n)) ? [n] : []) });
  pegar(PREFERIDAS.linear, { ids: (n) => idsPermitidos(allow, deny, existentes, { prefixo: /^linear[a-z0-9_-]*__/i, nome: n }).slice(0, 1) });
  if (!linhas.length) return "";
  const cab = "## Ferramentas à mão\nChamo direto com `tool_call`, usando o `id` abaixo, sem `tool_search` nem `tool_describe` antes. O que não está aqui, procuro com `tool_search`, em inglês. Só abro caminho que veio de um índice ou de uma listagem desta conversa; se não conheço, listo antes.\nRegras de chamada:\n- Nunca invento id, endereço ou nome para pôr numa chamada: uso o que um resultado deu, ou procuro antes. Se já tenho o id ou o link, abro direto, sem buscar de novo.\n- Busca que não acha nada não prova que não existe: tento de outro jeito antes de dizer que não existe. E espero a busca de ferramenta voltar antes de dizer que algo não dá.\n- Falha por tipo: tempo esgotado: uma nova tentativa; o que a pessoa recusou continua recusado; ação de resultado desconhecido: confiro antes de refazer; falha que se repete: relato curto, sem laço.\n- Só digo que fiz, mandei ou salvei se um resultado de ferramenta desta conversa mostrou.";
  let saida = linhas.slice(0, MAX_FERRAMENTAS);
  while (saida.length > 1 && (cab + "\n" + saida.join("\n")).length > MAX_CARACTERES) saida = saida.slice(0, -1);
  return `${cab}\n${saida.join("\n")}`;
}

// ---- leitura do que o plugin precisa (cada chamada, com cache por data de modificação; qualquer falha = sem guia) ----
const cache = new Map();
function lerCached(arquivo) {
  try {
    const m = statSync(arquivo).mtimeMs;
    const c = cache.get(arquivo);
    if (c?.m === m) return c.v;
    const v = JSON.parse(readFileSync(arquivo, "utf8"));
    cache.set(arquivo, { m, v });
    return v;
  } catch { return null; }
}

// Ids das tools que existem para a entrada, pela regra única: na Composio, as dos apps das contas dela (ao vivo, todas as
// da integração); no login direto que ela tem, as `tools` do integracoes.json. Sem raiz ou com arquivo ilegível, nenhuma.
// Com `seguros` (nomesDeServidorNoOpenclaw), o id é o que o OpenClaw dá: servidor cortado em 30, nome inteiro em 64.
export function toolsDaEntrada(raiz, entrada, seguros = null) {
  try {
    const c = lerConexoes(raiz);
    const r = conexoesDaEntrada({ ...c, p: pessoaDaEntrada(entrada), a: agenteDaEntrada(entrada) });
    const externas = lerIntegracoesAtivas(raiz);
    const apps = new Set(r.composio.map((id) => c.donas[id].toolkit.toLowerCase()));
    const composio = Object.values(externas).find((i) => i.modo === "leitura");
    const ids = Object.entries(composio?.toolkits ?? {}).filter(([app]) => r.composioAoVivo || apps.has(app.toLowerCase()))
      .flatMap(([, ts]) => ts.map((t) => idNoOpenclaw(seguros, `composio_${idDaEntrada(pessoaDaEntrada(entrada), agenteDaEntrada(entrada))}`, t)));
    for (const nome of r.diretas) ids.push(...externas[nome].tools.map((t) => idNoOpenclaw(seguros, nome, t)));
    return new Set(ids);
  } catch { return new Set(); }
}

// `estado`: pasta do estado do OpenClaw ; `raiz`: workspace (estado/cache/composio-definicoes.json); `chave`: sessionKey do turno.
// Perfil com ajudantes (sessions_spawn no allow, modulos.subagentes) ganha a orientação deles, só na conversa pelo painel.
export function guiaDoPerfil({ estado, raiz, entrada, chave }) {
  try {
    if (!estado || !entrada) return "";
    const tools = permissoesDoPerfil(estado, entrada);
    const definicoes = (raiz && lerCached(join(raiz, "estado", "cache", "composio-definicoes.json"))?.definicoes) || {};
    const seguros = nomesDeServidorNoOpenclaw(servidoresDoOpenclaw(estado));
    const guia = montarGuia({ entrada, tools, definicoes, existentes: raiz ? toolsDaEntrada(raiz, entrada, seguros) : new Set(), seguros });
    return [guia, tools.allow.includes("sessions_spawn") && doPainel({ chave }) ? orientacao("openclaw") : ""].filter(Boolean).join("\n\n");
  } catch { return ""; }
}
