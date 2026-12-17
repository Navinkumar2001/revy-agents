// Composio: contas ligadas (painel), descoberta de tools de leitura/escrita de um app e logos oficiais.
// Fundido de composio-contas, composio-descoberta e composio-marcas. O servidor MCP fica em composio-mcp.mjs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { lerIntegracoes, validarIntegracoes, ehLeituraComposio, ehEscritaComposio } from './integracoes.mjs';
import { clienteComposio, expandir } from './composio-mcp.mjs';
import { listarAtivas, sincronizarContas, ID_CONTA } from './composio-donas.mjs';
import { arquivoConexao } from "../comum/caminhos.mjs";
import { lerCatalogo, salvarCatalogo } from './composio-catalogo.mjs';
import { moduloLigado } from "../comum/cliente.mjs";

// ---- contas ----
// Contas ligadas na Composio, só para o painel mostrar. Não há listagem global: pergunta-se por um catálogo de apps.

const NOMES = {
  gmail: 'Gmail', googledrive: 'Google Drive', googlesheets: 'Google Sheets', googlecalendar: 'Google Calendar',
  googledocs: 'Google Docs', googleslides: 'Google Slides', googlemeet: 'Google Meet', googletasks: 'Google Tasks',
  excel: 'Excel', one_drive: 'OneDrive', outlook: 'Outlook', microsoft_teams: 'Microsoft Teams', share_point: 'SharePoint',
  notion: 'Notion', slack: 'Slack', trello: 'Trello', asana: 'Asana', clickup: 'ClickUp', hubspot: 'HubSpot',
  pipedrive: 'Pipedrive', dropbox: 'Dropbox', box: 'Box', calendly: 'Calendly', zoom: 'Zoom', instagram: 'Instagram',
  facebook: 'Facebook', linkedin: 'LinkedIn', airtable: 'Airtable', jira: 'Jira', github: 'GitHub', canva: 'Canva',
  figma: 'Figma', typeform: 'Typeform', docusign: 'DocuSign', discord: 'Discord', twitter: 'X (Twitter)',
  custom_plaud: 'Plaud', custom_rd_station_crm: 'RD Station CRM',
  youtube: 'YouTube', salesforce: 'Salesforce', shopify: 'Shopify', stripe: 'Stripe', mailchimp: 'Mailchimp',
  monday: 'Monday', linear: 'Linear', miro: 'Miro', googleads: 'Google Ads', metaads: 'Meta Ads',
};
export const CATALOGO = Object.keys(NOMES);
export const nomeToolkit = slug => NOMES[slug] ?? slug;

// Apps ligados pelo catálogo da tela Conexões que não estão em NOMES: ficam em disco e entram em CATALOGO,
// para a listagem das contas perguntar por eles também (senão a conta ligada nunca aparecia na lista).
const arquivoExtras = raiz => arquivoConexao(raiz, 'composio-extras');
const somarApp = (slug, nome) => {
  if (typeof slug !== 'string' || !/^[a-z][a-z0-9_]{0,40}$/.test(slug) || typeof nome !== 'string' || !nome.trim()) return;
  if (!Object.hasOwn(NOMES, slug)) NOMES[slug] = nome.trim().slice(0, 60);
  if (!CATALOGO.includes(slug)) CATALOGO.push(slug);
};
export function carregarExtras(raiz) {
  try { for (const [slug, nome] of Object.entries(JSON.parse(readFileSync(arquivoExtras(raiz), 'utf8')) ?? {})) somarApp(slug, nome); } catch {}
}
export function registrarApp(raiz, slug, nome) {
  carregarExtras(raiz);
  if (CATALOGO.includes(slug)) return;
  somarApp(slug, nome);
  if (!CATALOGO.includes(slug)) return;
  let atual = {};
  try { atual = JSON.parse(readFileSync(arquivoExtras(raiz), 'utf8')) ?? {}; } catch {}
  mkdirSync(dirname(arquivoExtras(raiz)), { recursive: true });
  writeFileSync(arquivoExtras(raiz), JSON.stringify({ ...atual, [slug]: NOMES[slug] }, null, 2) + '\n');
}

const resultados = r => {
  const texto = r?.structuredContent ?? r?.content?.find(c => c.type === 'text')?.text;
  return (typeof texto === 'string' ? JSON.parse(texto) : texto)?.data?.results;
};

// Desconecta um app na Composio: lista as contas ativas dele e remove cada uma. Só mexe neste toolkit; recusa da Composio vira erro.
export async function removerToolkit(chamar, toolkit) {
  if (!CATALOGO.includes(toolkit)) throw new Error('App desconhecido');
  const l = await chamar('COMPOSIO_MANAGE_CONNECTIONS', { toolkits: [{ name: toolkit, action: 'list' }] });
  if (l?.isError) throw new Error('Composio recusou a listagem');
  const contas = resultados(l)?.[toolkit]?.accounts ?? [];
  const ids = contas.filter(a => a?.status === 'active').map(a => a.id ?? a.account_id ?? a.connected_account_id).filter(i => typeof i === 'string' && i);
  if (!ids.length) return [];
  const r = await chamar('COMPOSIO_MANAGE_CONNECTIONS', { toolkits: ids.map(account_id => ({ name: toolkit, action: 'remove', account_id })) });
  if (r?.isError) throw new Error('Composio recusou a remoção');
  return ids;
}

export async function contasAtivas(chamar) {
  const r = await chamar('COMPOSIO_MANAGE_CONNECTIONS', { toolkits: CATALOGO.map(name => ({ name, action: 'list' })) });
  if (r?.isError) throw new Error('Composio recusou a listagem');
  const achados = resultados(r);
  if (!achados || typeof achados !== 'object') throw new Error('Composio sem resultados');
  return Object.entries(achados).flatMap(([toolkit, v]) => {
    if (!CATALOGO.includes(toolkit) || v?.status !== 'active') return [];
    const ativas = (v.accounts ?? []).filter(a => a?.status === 'active');
    if (!ativas.length) return [];
    return [{ toolkit, conta: [...new Set(ativas.map(quemE).filter(Boolean))].join(', ') }];
  });
}

// Remove UMA conta de um app na Composio, pelo id dela. As outras contas do mesmo app ficam. Recusa da Composio vira erro.
export async function removerConta(chamar, toolkit, accountId) {
  if (!CATALOGO.includes(toolkit)) throw new Error('App desconhecido');
  if (typeof accountId !== 'string' || !ID_CONTA.test(accountId)) throw new Error('Conta inválida');
  const r = await chamar('COMPOSIO_MANAGE_CONNECTIONS', { toolkits: [{ name: toolkit, action: 'remove', account_id: accountId }] });
  if (r?.isError) throw new Error('Composio recusou a remoção');
  return accountId;
}

// Troca o apelido (alias) de uma conta na Composio.
export async function renomearConta(chamar, toolkit, accountId, alias) {
  if (!CATALOGO.includes(toolkit)) throw new Error('App desconhecido');
  if (typeof accountId !== 'string' || !ID_CONTA.test(accountId)) throw new Error('Conta inválida');
  const r = await chamar('COMPOSIO_MANAGE_CONNECTIONS', { toolkits: [{ name: toolkit, action: 'rename', account_id: accountId, alias }] });
  if (r?.isError) throw new Error('Composio recusou a troca de nome');
  return alias;
}

// Uma entrada por conta ativa de todos os apps do catálogo, com id e apelido (ver listarAtivas). Só a peça "pessoas" usa.
export const contasPorConta = chamar => listarAtivas(chamar, CATALOGO);

// Quem é a conta: cada app da Composio põe a identidade num campo (Gmail email, Outlook mail, GitHub login).
// Sem nenhum, fica vazio: o painel não inventa dono para a conta.
function quemE(conta) {
  const u = conta?.user_info ?? {};
  const texto = v => typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : '';
  return texto(u.email) || texto(u.mail) || texto(u.user_principal_name) || (texto(u.login) && `@${texto(u.login)}`) || (/@/.test(u.summary ?? '') ? texto(u.summary) : '');
}

export function chamarComposio({ raiz, env = process.env, buscar }) {
  const i = validarIntegracoes(lerIntegracoes(raiz)).composio;
  if (!i || i.modo !== 'leitura') return null;
  const cabecalhos = Object.fromEntries(Object.entries(i.headers ?? {}).map(([k, v]) => [k, expandir(v, env)]));
  return clienteComposio({ url: expandir(i.url, env), headers: cabecalhos, buscar });
}

export async function listarContas({ raiz, env = process.env, buscar }) {
  carregarExtras(raiz);
  const chamar = chamarComposio({ raiz, env, buscar });
  if (!chamar) return [];
  // Ligado: uma entrada por conta, com dona e apelido; a migração das contas antigas para "empresa" fecha aqui.
  if (moduloLigado('pessoas', raiz)) return sincronizarContas({ raiz, ativas: await contasPorConta(chamar), completa: true });
  return contasAtivas(chamar);
}

// A última lista lida fica em disco: reiniciar o painel não pode apagar as contas até o próximo clique no botão.
const arquivoContas = raiz => arquivoConexao(raiz, 'composio-contas');
export function lerContasSalvas(raiz) {
  carregarExtras(raiz);
  try {
    const l = JSON.parse(readFileSync(arquivoContas(raiz), 'utf8'));
    return Array.isArray(l) ? l.filter(c => typeof c?.toolkit === 'string' && CATALOGO.includes(c.toolkit)).map(c => ({ toolkit: c.toolkit, conta: typeof c.conta === 'string' ? c.conta : '', ...(typeof c.id === 'string' ? { id: c.id } : {}), ...(typeof c.apelido === 'string' ? { apelido: c.apelido } : {}), ...(typeof c.dona === 'string' ? { dona: c.dona } : {}) })) : [];
  } catch { return []; }
}
export function salvarContas(raiz, lista) {
  mkdirSync(dirname(arquivoContas(raiz)), { recursive: true });
  writeFileSync(arquivoContas(raiz), JSON.stringify(lista, null, 2) + '\n');
  return lista;
}

// ---- descoberta ----
// Descobre as tools de leitura e de escrita de um app (toolkit) na Composio. Não há listagem completa: a busca
// COMPOSIO_SEARCH_TOOLS devolve as tools mais próximas de cada pedido, então perguntamos por vários verbos
// e juntamos. A regra de leitura (ops/conexoes/integracoes.mjs) decide o que vale; readOnlyHint, quando vem, só restringe.

const PEDIDOS = ['list', 'get', 'fetch', 'search', 'find', 'read', 'retrieve', 'query', 'describe', 'lookup', 'count', 'view details',
  'list all items', 'get by id', 'list notes', 'list contacts', 'list events', 'list files', 'list users', 'get profile', 'get metadata', 'list history', 'list comments', 'get insights'];

const PEDIDOS_ESCRITA = ['send', 'reply', 'forward', 'create', 'add', 'insert', 'update', 'edit', 'delete', 'remove', 'move', 'share', 'upload', 'post',
  'create draft', 'create event', 'update event', 'add row', 'update row', 'create deal', 'update deal', 'create contact', 'create task', 'add comment', 'create folder'];

const dados = r => { const t = r?.structuredContent ?? r?.content?.find(c => c.type === 'text')?.text; return (typeof t === 'string' ? JSON.parse(t) : t)?.data; };

export const descobrirLeituras = (o) => descobrir({ pedidos: PEDIDOS, ...o, vale: ehLeituraComposio, leitura: true });
export const descobrirEscritas = (o) => descobrir({ pedidos: PEDIDOS_ESCRITA, ...o, vale: ehEscritaComposio, leitura: false });

async function descobrir({ chamar, toolkit, pedidos, vale, leitura }) {
  const achadas = new Map();
  let respondeu = false;
  for (let i = 0; i < pedidos.length; i += 5) {
    const lote = pedidos.slice(i, i + 5);
    let d;
    try { d = dados(await chamar('COMPOSIO_SEARCH_TOOLS', { queries: lote.map(u => ({ use_case: `${u} ${toolkit.replaceAll('_', ' ')}`, known_fields: `toolkit: ${toolkit}` })), session: { generate_id: true } })); } catch { continue; }
    respondeu = true;
    for (const [slug, t] of Object.entries(d?.tool_schemas ?? {})) {
      if (String(t?.toolkit ?? '').toLowerCase() !== toolkit || !vale(slug, toolkit)) continue;
      if (leitura && t.annotations?.readOnlyHint === false) continue;
      achadas.set(slug, { slug, descricao: String(t.description ?? '').split('\n')[0].slice(0, 200), ...(leitura ? {} : { escrita: true }) });
    }
  }
  // `buscou`: ao menos um lote respondeu (sem isso, "não achou nada" não quer dizer que o app não tem a tool).
  return Object.assign([...achadas.values()].sort((a, b) => a.slug.localeCompare(b.slug)), { buscou: respondeu });
}

// Ao conectar um app, guarda todas as tools dele (leituras e escritas). Entra o app sem entrada no catálogo, o que
// não está em `_escritas` (catálogo de antes das escritas, só com leituras) e o listado em `forcar`.
// Falha num app não impede os outros; devolve os apps atualizados.
export async function garantirCatalogo({ raiz, chamar, toolkits, forcar = [] }) {
  const feitos = [];
  for (const nome of toolkits) {
    if (!CATALOGO.includes(nome)) continue;
    try {
      const antes = lerCatalogo(raiz), buscadas = Array.isArray(antes._escritas) ? antes._escritas : [];
      if (antes[nome]?.length && buscadas.includes(nome) && !forcar.includes(nome)) continue;
      const guardadas = (antes[nome] ?? []).filter(t => !t.escrita);
      const achadas = await descobrirLeituras({ chamar, toolkit: nome });
      const leituras = achadas.length ? achadas : guardadas, escritas = await descobrirEscritas({ chamar, toolkit: nome });
      // Só marca o app como "escritas descobertas" se a busca funcionou (ao menos um lote respondeu). Redescoberta forçada
      // parcial ou falha nunca encolhe a lista que já existia: une com as escritas guardadas.
      const buscou = escritas.buscou !== false;
      const antigas = forcar.includes(nome) ? (antes[nome] ?? []).filter(t => t.escrita) : [];
      const todas = [...new Map([...leituras, ...antigas, ...escritas].map(t => [t.slug, t])).values()].sort((a, b) => a.slug.localeCompare(b.slug));
      if (!todas.length) continue;
      const atual = lerCatalogo(raiz), marcadas = Array.isArray(atual._escritas) ? atual._escritas : [];
      salvarCatalogo(raiz, { ...atual, [nome]: todas, _escritas: buscou ? [...new Set([...marcadas, nome])] : marcadas });
      feitos.push(nome);
    } catch {}
  }
  return feitos;
}

// Catálogo local: vive em composio-catalogo.mjs (sem ciclo com o adaptador); reexportado aqui para quem já importa daqui.
export { lerCatalogo, salvarCatalogo };

// ---- marcas ----
// Logos oficiais das contas da Composio: baixadas só a pedido do botão e guardadas em estado/ do workspace
// (dado baixado não mora no código do motor).

const SLUG = /^[a-z0-9_]+$/, MAX = 200_000;
export const pastaMarcas = raiz => join(raiz, 'estado', 'marcas', 'composio');
export const temMarca = (raiz, slug) => SLUG.test(slug) && existsSync(join(pastaMarcas(raiz), slug + '.svg'));

// Caminho público da marca de um app (/marcas/composio/<slug>.svg), ou undefined quando o SVG não foi baixado.
export const caminhoDaMarca = (raiz, slug) => temMarca(raiz, slug) ? `/marcas/composio/${slug}.svg` : undefined;

export async function baixarMarcas({ raiz, slugs, buscar = fetch }) {
  const dir = pastaMarcas(raiz);
  await mkdir(dir, { recursive: true });
  await Promise.all(slugs.filter(s => SLUG.test(s) && !temMarca(raiz, s)).map(async slug => {
    try {
      const r = await buscar(`https://logos.composio.dev/api/${slug}`, { signal: AbortSignal.timeout(5000) });
      if (!r.ok || !/^image\/svg\+xml/.test(r.headers.get('content-type') ?? '')) return;
      const svg = Buffer.from(await r.arrayBuffer());
      if (svg.length && svg.length <= MAX) await writeFile(join(dir, slug + '.svg'), svg);
    } catch {}
  }));
}
