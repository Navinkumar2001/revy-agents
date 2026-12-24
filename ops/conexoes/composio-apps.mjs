// Catálogo de apps da Composio para a tela Conexões: nome, categoria e uma linha do que o app faz, no idioma do painel.
//
// A chave do painel (x-consumer-api-key, do MCP) não lista toolkits: a API REST da Composio pede a chave de projeto.
// A lista vem da página pública de toolkits (composio.dev/toolkits), que traz os dados de cada app embutidos.
// Fica em disco por um dia (estado/conexoes/composio-apps.json, fora do git); vencida, responde a cópia velha
// e renova em segundo plano. Sem rede e sem cópia, vale a lista de composio-apps-pt.mjs.
// Entram os apps com login gerenciado pela Composio (um clique) e os que o motor já conhece (CATALOGO).
import { readFileSync } from 'node:fs';
import { gravarAtomico } from '../comum/util.mjs';
import { arquivoConexao } from '../comum/caminhos.mjs';
import { CATALOGO } from './composio.mjs';
import { APPS_PT, ORDEM_CATEGORIAS, POPULARES } from './composio-apps-pt.mjs';
import { CATEGORIAS_EN, LINHAS_EN, NOMES_EN } from './composio-apps-en.mjs';

export const PAGINA = 'https://composio.dev/toolkits';
export const VALIDADE = 86_400_000;
const FORMATO = 2; // sobe quando a cópia em disco ganha um campo: a do formato anterior responde como vencida
const MINIMO = 3; // apps para uma categoria ter título próprio
const SLUG = /^[a-z][a-z0-9_]{0,40}$/;
// Combinações e robôs da própria Composio: confundem quem procura o app.
const FORA = new Set(['googlesuper', 'slackbot', 'discordbot', 'composio', 'composio_search']);

const CATEGORIAS = {
  'collaboration & communication': 'Comunicação',
  'productivity & project management': 'Produtividade',
  'document & file management': 'Documentos',
  'scheduling & booking': 'Agenda',
  crm: 'CRM e vendas',
  'sales & customer support': 'Atendimento',
  'marketing & social media': 'Marketing',
  'social media': 'Redes sociais',
  'advertising & marketing': 'Anúncios',
  'design & creative tools': 'Design',
  'finance & accounting': 'Finanças',
  'e-commerce': 'Vendas online',
  'data & analytics': 'Dados',
  'developer tools & devops': 'Desenvolvimento',
  'ai & machine learning': 'Inteligência artificial',
  'education & lms': 'Educação',
  'hr & recruiting': 'RH e recrutamento',
  'entertainment & media': 'Mídia',
  'workflow automation': 'Automação',
  'security & compliance': 'Segurança',
  'security & identity tools': 'Segurança',
  cybersecurity: 'Segurança',
};
export const traduzirCategoria = c => CATEGORIAS[String(c ?? '').trim().toLowerCase()] ?? 'Outros';

// Só dá para entrar com um app de desenvolvedor da própria pessoa, cadastrado no painel da Composio: o app usa OAuth, a
// Composio não empresta o dela, e não há chave nem usuário e senha para colar no lugar. `is_composio_managed` sozinho não
// serve: é falso também em quem se liga com chave.
const COM_CHAVE = new Set(['api_key', 'bearer_token', 'basic_auth', 'basic', 'basic_with_jwt', 'no_auth']);
function soComAppProprio(o) {
  const metodos = (Array.isArray(o.authentication_methods) ? o.authentication_methods : []).map(m => String(m?.method_type ?? '').toLowerCase());
  return o.is_composio_managed === false && metodos.some(m => m.startsWith('oauth')) && !metodos.some(m => COM_CHAVE.has(m));
}

// A página é do Next: os dados vão em pedaços de texto JSON (self.__next_f.push([1,"..."])). Junta os pedaços
// e lê cada objeto de toolkit ({"id":N,"documentId":...}) contando chaves fora de aspas.
export function extrairDaPagina(html) {
  let texto = '';
  for (const m of String(html).matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) { try { texto += JSON.parse(m[1]); } catch {} }
  const achados = new Map();
  for (const m of texto.matchAll(/\{"id":\d+,"documentId":"/g)) {
    let fundo = 0, i = m.index, emTexto = false;
    for (; i < texto.length; i++) {
      const c = texto[i];
      if (emTexto) { if (c === '\\') i++; else if (c === '"') emTexto = false; }
      else if (c === '"') emTexto = true;
      else if (c === '{') fundo++;
      else if (c === '}' && !--fundo) break;
    }
    let o;
    try { o = JSON.parse(texto.slice(m.index, i + 1)); } catch { continue; }
    if (typeof o?.slug !== 'string' || !SLUG.test(o.slug) || typeof o.name !== 'string' || !Array.isArray(o.categories) || o.is_live === false) continue;
    achados.set(o.slug, {
      slug: o.slug, nome: o.name.trim().slice(0, 60),
      descricao: String(o.short_description ?? '').split('\n')[0].trim().slice(0, 200),
      categorias: o.categories.filter(c => typeof c === 'string').slice(0, 4),
      gerenciado: o.is_composio_managed === true, ...(soComAppProprio(o) && { semLogin: true }),
    });
  }
  return [...achados.values()];
}

// Primeira frase da descrição da Composio, para app novo que ainda não tem linha nossa: "X is a chat tool" vira "Chat tool".
const primeiraFrase = t => String(t ?? '').split(/(?<=\.)\s/)[0].replace(/\.$/, '').replace(/^.{1,60}? is (?:an?|the) (?=\S)/, '').replace(/^\S/, l => l.toUpperCase()).slice(0, 140);
const nomeArrumado = n => n.length > 2 && n === n.toLowerCase() ? n.replace(/(^|\s)\S/g, l => l.toUpperCase()) : n.replace(/^\S/, l => l.toUpperCase());

// Da lista crua à lista da tela: só os de um clique e os conhecidos, com nome e frase nossos quando há, categorias na ordem
// fixa e, dentro delas, os populares primeiro. A conta das categorias é em português; o inglês entra no fim.
export function montarCatalogo(brutos, { conhecidos = CATALOGO, idioma = 'pt' } = {}) {
  const apps = [], en = idioma === 'en';
  for (const b of brutos ?? []) {
    if (!b || !SLUG.test(b.slug ?? '') || FORA.has(b.slug) || !(b.gerenciado || conhecidos.includes(b.slug))) continue;
    const pt = APPS_PT[b.slug];
    apps.push({ id: b.slug, nome: (en && NOMES_EN[b.slug]) || (pt?.[0] ?? nomeArrumado(b.nome || b.slug)), categoria: pt?.[1] ?? traduzirCategoria(b.categorias?.[0]), descricao: (en ? LINHAS_EN[b.slug] : pt?.[2]) ?? primeiraFrase(b.descricao), ...(b.semLogin === true && { semLogin: true }) });
  }
  // Categoria com um ou dois apps vira "Outros": uma fileira de títulos de um app só picota a tela.
  const quantos = {}; for (const a of apps) quantos[a.categoria] = (quantos[a.categoria] ?? 0) + 1;
  for (const a of apps) if (quantos[a.categoria] < MINIMO) a.categoria = 'Outros';
  const ordem = c => { const i = ORDEM_CATEGORIAS.indexOf(c); return i < 0 ? ORDEM_CATEGORIAS.length : i; };
  const fama = s => { const i = POPULARES.indexOf(s); return i < 0 ? POPULARES.length : i; };
  apps.sort((a, b) => ordem(a.categoria) - ordem(b.categoria) || fama(a.id) - fama(b.id) || a.nome.localeCompare(b.nome, 'pt-BR'));
  return en ? apps.map(a => ({ ...a, categoria: CATEGORIAS_EN[a.categoria] })) : apps;
}

export const listaReserva = () => Object.entries(APPS_PT).map(([slug, [nome]]) => ({ slug, nome, descricao: '', categorias: [], gerenciado: true }));

const arquivo = raiz => arquivoConexao(raiz, 'composio-apps');
export function lerCache(raiz) {
  try { const c = JSON.parse(readFileSync(arquivo(raiz), 'utf8')); return Number.isFinite(c?.em) && Array.isArray(c.apps) ? c : null; } catch { return null; }
}

// Guarda só os apps que entram na tela e os sem login pronto (a busca por nome também acha estes): o arquivo fica pequeno.
async function baixar({ raiz, agora, buscar }) {
  const r = await buscar(PAGINA, { signal: AbortSignal.timeout(20_000), headers: { accept: 'text/html' } });
  if (!r.ok) throw new Error('A página de apps da Composio não respondeu.');
  const brutos = extrairDaPagina(await r.text()).filter(b => b.gerenciado || b.semLogin || CATALOGO.includes(b.slug));
  if (brutos.length < 20) throw new Error('A página de apps da Composio mudou de formato.');
  const c = { formato: FORMATO, em: agora(), apps: brutos };
  try { gravarAtomico(arquivo(raiz), JSON.stringify(c)); } catch {}
  return c;
}

const renovando = new Map();
function renovar(o) {
  if (!renovando.has(o.raiz)) renovando.set(o.raiz, baixar(o).finally(() => renovando.delete(o.raiz)));
  return renovando.get(o.raiz);
}

// { apps, em }: em é a hora da leitura da Composio (null quando é a lista reserva).
export async function lerApps({ raiz, agora = Date.now, buscar = fetch, idioma }) {
  const c = lerCache(raiz), lista = brutos => montarCatalogo(brutos, { idioma });
  if (c?.formato === FORMATO && agora() - c.em < VALIDADE) return { apps: lista(c.apps), em: c.em };
  if (c) { renovar({ raiz, agora, buscar }).catch(() => {}); return { apps: lista(c.apps), em: c.em }; }
  try { const n = await renovar({ raiz, agora, buscar }); return { apps: lista(n.apps), em: n.em }; }
  catch { return { apps: lista(listaReserva()), em: null }; }
}

// O botão "Conectar" do catálogo manda só o id: vale se o app está na lista que a tela mostrou.
export function appDoCatalogo(raiz, slug, idioma) {
  if (typeof slug !== 'string' || !SLUG.test(slug)) return null;
  return montarCatalogo(lerCache(raiz)?.apps ?? listaReserva(), { idioma }).find(a => a.id === slug) ?? null;
}
// O app só entra com o app de desenvolvedor da pessoa? Vale também para o que a busca por nome acha fora do catálogo. Sem
// leitura da Composio ninguém leva o aviso.
export const semLoginPronto = (raiz, slug) => lerCache(raiz)?.apps.some(a => a?.slug === slug && a.semLogin === true) ?? false;
