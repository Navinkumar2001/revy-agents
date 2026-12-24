// Procura um app para virar fonte: primeiro o registro oficial de MCP (só o servidor do próprio dono do domínio),
// depois a Composio. Também guarda a logo do app em estado/marcas/fontes/ do workspace (fora do git).
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { erro } from '../comum/util.mjs';
import { nomeToolkit } from './composio.mjs';
import { arquivoConexao, NOMES_DO_PAINEL, pastaConexoes } from "../comum/caminhos.mjs";
import { buscaPublica } from "../comum/endereco-publico.mjs";

const REGISTRO = 'https://registry.modelcontextprotocol.io/v0/servers';
const INTERMEDIARIOS = ['smithery.ai', 'pipeworx.io', 'usefulapi.com', 'mcp.ai', 'composio.dev', 'zapier.com', 'pipedream.com', 'apify.com'];
const limpo = t => String(t ?? '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
const sub = (host, dominio) => host === dominio || host.endsWith('.' + dominio);

// "app.linear/linear" -> linear.app: o namespace reverso diz quem publicou.
export const dominioDoNome = nome => { const p = String(nome).split('/')[0].split('.'); return p.length >= 2 && !(p[0] === 'io' && p[1] === 'github') ? p.reverse().join('.') : null; };

export function filtrarRegistro(servidores, digitado) {
  const alvo = limpo(digitado), vistos = new Set(), achados = [];
  for (const { server: s } of servidores ?? []) {
    const dominio = dominioDoNome(s?.name);
    if (!alvo || !dominio || vistos.has(s.name) || INTERMEDIARIOS.some(i => sub(dominio, i)) || !limpo(dominio).includes(alvo)) continue;
    const remotos = (s.remotes ?? []).filter(r => ['streamable-http', 'sse'].includes(r?.type) && /^https:\/\//.test(r.url ?? '') && sub(new URL(r.url).hostname, dominio));
    const remoto = remotos.find(r => r.type === 'streamable-http') ?? remotos[0];
    if (!remoto) continue;
    vistos.add(s.name);
    const icone = (s.icons ?? []).find(i => /^https:\/\/.+\.(svg|png)(\?.*)?$/i.test(i?.src ?? '') || /^image\/(svg\+xml|png)$/.test(i?.mimeType ?? ''))?.src;
    const base = dominio.split('.')[0].replace(/[^a-z0-9]/g, '_'), nosso = /^(composio|brain|timesheet|playwright|whatsapp)/.test(base) || NOMES_DO_PAINEL.has(base);
    achados.push({ id: (nosso ? 'app_' : '') + base, nome: s.title ?? dominio.split('.')[0].replace(/^./, c => c.toUpperCase()), url: remoto.url, dominio, ...(icone && /^https:/.test(icone) ? { icone } : {}) });
  }
  return achados.sort((a, b) => (limpo(b.dominio.split('.')[0]) === alvo) - (limpo(a.dominio.split('.')[0]) === alvo))[0] ?? null;
}

const VALIDADE = 7 * 86_400_000, chave = nome => limpo(nome);
const arquivoCache = raiz => arquivoConexao(raiz, 'registro-cache');
const lerCache = raiz => { try { return JSON.parse(readFileSync(arquivoCache(raiz), 'utf8')) ?? {}; } catch { return {}; } };
const gravarCache = (raiz, c) => { try { mkdirSync(pastaConexoes(raiz), { recursive: true }); writeFileSync(arquivoCache(raiz), JSON.stringify(c)); } catch {} };

// A primeira consulta de um nome leva 10-33 s no servidor do registro; depois ~1 s. Uma tentativa só, 45 s;
// só repete (uma vez) se a resposta chegou com corpo vazio/inválido, nunca depois de estourar o tempo.
export async function buscarNoRegistro({ nome, raiz, agora = Date.now, buscar = fetch, pausa = ms => new Promise(ok => setTimeout(ok, ms)) }) {
  const k = chave(nome), cache = raiz ? lerCache(raiz) : {};
  if (cache[k] && agora() - cache[k].em < VALIDADE) return cache[k].resultado;
  for (let i = 0; i < 2; i++) {
    if (i) await pausa(600);
    let j;
    try {
      const r = await buscar(`${REGISTRO}?search=${encodeURIComponent(nome)}&limit=50&version=latest`, { signal: AbortSignal.timeout(45_000) });
      j = JSON.parse(await r.text());
    } catch (e) { if (e?.name === 'TimeoutError' || e?.name === 'AbortError' || !(e instanceof SyntaxError)) break; }
    if (Array.isArray(j?.servers)) {
      const resultado = filtrarRegistro(j.servers, nome);
      if (raiz) gravarCache(raiz, { ...cache, [k]: { em: agora(), resultado } });
      return resultado;
    }
  }
  throw erro(502, 'O catálogo de apps não respondeu agora. Tente de novo em instantes.');
}

const resultadoDe = r => { const t = r?.structuredContent ?? r?.content?.find(c => c.type === 'text')?.text; try { return typeof t === 'string' ? JSON.parse(t) : t; } catch { return null; } };
// A Composio não tem busca por nome estável: pergunta pelo apelido e aceita só uma resposta que o reconhece.
export async function buscarNaComposio({ nome, chamar }) {
  const base = String(nome).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  for (const slug of new Set([base.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''), base.replace(/[^a-z0-9]/g, '')])) {
    if (!/^[a-z][a-z0-9_]{0,40}$/.test(slug)) continue;
    try {
      const r = await chamar('COMPOSIO_MANAGE_CONNECTIONS', { toolkits: [{ name: slug, action: 'list' }] });
      const v = resultadoDe(r)?.data?.results?.[slug];
      if (!r?.isError && v && typeof v === 'object' && !v.error && typeof v.status === 'string' && !/not.?found|unknown|invalid/i.test(v.status + (v.message ?? ''))) return { id: slug, nome: nomeToolkit(slug) === slug ? slug.replace(/^./, c => c.toUpperCase()) : nomeToolkit(slug) };
    } catch {}
  }
  return null;
}
const acharRedirect = v => { if (!v || typeof v !== 'object') return null; for (const [k, x] of Object.entries(v)) { if (/^redirect_?url$/i.test(k) && typeof x === 'string' && /^https:\/\//.test(x)) return x; const a = acharRedirect(x); if (a) return a; } return null; };
// `semLogin`: o app só entra com um app de desenvolvedor da pessoa (semLoginPronto, composio-apps.mjs).
export async function conectarNaComposio({ toolkit, chamar, apelido, semLogin = false }) {
  const r = await chamar('COMPOSIO_MANAGE_CONNECTIONS', { toolkits: [{ name: toolkit, action: 'add', ...(apelido ? { alias: apelido } : {}) }] });
  const url = r?.isError ? null : acharRedirect(resultadoDe(r));
  if (!url && semLogin) throw erro(409, `A Composio não tem o seu app de desenvolvedor do ${nomeToolkit(toolkit)}. Cadastre no painel dela e tente de novo.`);
  if (!url) throw erro(502, 'A Composio não devolveu o endereço de login. Tente de novo.');
  return url;
}

// Logos: a do registro, senão o ícone do próprio domínio. Limite de tamanho como em composio.mjs.
const MAX = 200_000, TIPOS = [[/^image\/svg\+xml/, 'svg'], [/^image\/png/, 'png'], [/^image\/(x-icon|vnd\.microsoft\.icon)/, 'ico']];
export const pastaFontes = raiz => join(raiz, 'estado', 'marcas', 'fontes');
export const marcaDaFonte = (raiz, id) => /^[a-z][a-z0-9_]{0,40}$/.test(id) ? ['svg', 'png', 'ico'].filter(e => existsSync(join(pastaFontes(raiz), `${id}.${e}`))).map(e => `/marcas/fontes/${id}.${e}`)[0] : undefined;
export async function baixarMarcaFonte({ raiz, id, icone, dominio, buscar: pedir }) {
  if (marcaDaFonte(raiz, id)) return marcaDaFonte(raiz, id);
  const buscar = buscaPublica({ buscar: pedir });
  const candidatos = [icone];
  try {
    const html = await (await buscar(`https://${dominio}/`, { signal: AbortSignal.timeout(5000) })).text();
    const href = /<link[^>]+rel=["'](?:shortcut )?icon["'][^>]*>/i.exec(html)?.[0].match(/href=["']([^"']+)["']/i)?.[1];
    if (href) candidatos.push(new URL(href, `https://${dominio}/`).href);
  } catch {}
  candidatos.push(`https://${dominio}/favicon.ico`);
  for (const url of candidatos.filter(u => typeof u === 'string' && /^https:\/\//.test(u))) {
    try {
      const r = await buscar(url, { signal: AbortSignal.timeout(5000) });
      const tipo = TIPOS.find(([re]) => re.test(r.headers.get('content-type') ?? ''))?.[1];
      if (!r.ok || !tipo) continue;
      const dados = Buffer.from(await r.arrayBuffer());
      if (!dados.length || dados.length > MAX) continue;
      await mkdir(pastaFontes(raiz), { recursive: true });
      await writeFile(join(pastaFontes(raiz), `${id}.${tipo}`), dados);
      return `/marcas/fontes/${id}.${tipo}`;
    } catch {}
  }
}
