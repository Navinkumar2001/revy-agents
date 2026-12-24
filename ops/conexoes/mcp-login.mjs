// Login de MCP remoto (autorização do MCP, spec 2025-06-18): descoberta, registro dinâmico, PKCE e troca do código.
// Funções puras com `buscar` injetável. Os tokens ficam em estado/conexoes/<nome>.json (0600, fora do git) e nunca vão ao navegador.
import { randomBytes, createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { arquivoConexao, pastaConexoes } from "../comum/caminhos.mjs";
import { buscaPublica } from "../comum/endereco-publico.mjs";

const falha = texto => new Error(texto);
const https = u => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };
const b64 = n => randomBytes(n).toString('base64url');
const lerJson = async (buscar, url, opcoes) => { try { const r = await buscar(url, { signal: AbortSignal.timeout(15_000), ...opcoes }); return r.ok ? await r.json() : null; } catch { return null; } };

export { arquivoConexao };
export const temConexao = (raiz, nome) => /^[a-z][a-z0-9_]{1,30}$/.test(nome) && existsSync(arquivoConexao(raiz, nome));
export function lerConexao(raiz, nome) {
  if (!temConexao(raiz, nome)) throw falha('Conexão não encontrada. Entre de novo pelo painel.');
  return JSON.parse(readFileSync(arquivoConexao(raiz, nome), 'utf8'));
}
export function gravarConexao(raiz, nome, dados) {
  mkdirSync(pastaConexoes(raiz), { recursive: true, mode: 0o700 });
  writeFileSync(arquivoConexao(raiz, nome), JSON.stringify(dados), { mode: 0o600 });
  chmodSync(arquivoConexao(raiz, nome), 0o600);
}

/**
 * O `fetch` de um app: o que o servidor dele indica (login, token) só pode ser lugar público. O endereço que o dono digitou é livre,
 * porque pode ser um MCP da rede dele; o que veio do catálogo (`doCatalogo`), não.
 */
export const buscaDoApp = ({ url, doCatalogo, buscar }) => buscaPublica({ digitado: doCatalogo ? undefined : url, buscar });

// Sem 401 não há OAuth: ou o servidor é aberto (`aberto`) ou pede um token colado.
export async function descobrir({ url, doCatalogo, buscar: pedir }) {
  if (!https(url)) throw falha('O endereço do MCP precisa começar com https://.');
  const buscar = buscaDoApp({ url, doCatalogo, buscar: pedir });
  let r;
  try { r = await buscar(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'brain', version: '1' } } }), signal: AbortSignal.timeout(15_000) }); }
  catch { throw falha('Não foi possível falar com esse endereço.'); }
  if (r.status !== 401) return { oauth: false, aberto: r.ok };
  const origem = new URL(url).origin;
  const indicado = /resource_metadata="([^"]+)"/.exec(r.headers.get('www-authenticate') ?? '')?.[1];
  const protegido = (indicado && https(indicado) ? await lerJson(buscar, indicado) : null) ?? await lerJson(buscar, origem + '/.well-known/oauth-protected-resource');
  const servidor = (Array.isArray(protegido?.authorization_servers) && https(protegido.authorization_servers[0]) ? protegido.authorization_servers[0] : origem).replace(/\/$/, '');
  const meta = await lerJson(buscar, servidor + '/.well-known/oauth-authorization-server') ?? await lerJson(buscar, servidor + '/.well-known/openid-configuration');
  if (!meta || ![meta.authorization_endpoint, meta.token_endpoint].every(https)) return { oauth: false, aberto: false };
  if (!https(meta.registration_endpoint)) throw falha('Este app não aceita login automático. Cole um token.');
  return { oauth: true, recurso: protegido?.resource ?? url, autorizacao: meta.authorization_endpoint, token: meta.token_endpoint, registro: meta.registration_endpoint, ...(https(meta.revocation_endpoint) && { revogacao: meta.revocation_endpoint }) };
}

export async function iniciarLogin({ url, doCatalogo, redirect, buscar }) {
  const d = await descobrir({ url, doCatalogo, buscar });
  if (!d.oauth) return d;
  const r = await buscaDoApp({ url, doCatalogo, buscar })(d.registro, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Brain', redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }), signal: AbortSignal.timeout(15_000) }).catch(() => null);
  const cliente = r?.ok ? await r.json().catch(() => null) : null;
  if (typeof cliente?.client_id !== 'string') throw falha('O app recusou o registro do painel. Cole um token.');
  const verifier = b64(32), state = b64(16);
  const a = new URL(d.autorizacao);
  for (const [k, v] of Object.entries({ response_type: 'code', client_id: cliente.client_id, redirect_uri: redirect, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', state, resource: d.recurso })) a.searchParams.set(k, v);
  return { oauth: true, url: a.toString(), pendente: { state, verifier, redirect, url, doCatalogo, clientId: cliente.client_id, clientSecret: cliente.client_secret, token: d.token, recurso: d.recurso, revogacao: d.revogacao } };
}

async function pedirToken(conexao, corpo, buscar, agora) {
  const campos = new URLSearchParams({ ...corpo, client_id: conexao.clientId, resource: conexao.recurso, ...(conexao.clientSecret ? { client_secret: conexao.clientSecret } : {}) });
  const r = await buscaDoApp({ ...conexao, buscar })(conexao.token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: campos, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  const j = r?.ok ? await r.json().catch(() => null) : null;
  if (typeof j?.access_token !== 'string') throw falha('O app não aceitou o login. Entre de novo pelo painel.');
  return { access: j.access_token, refresh: j.refresh_token ?? conexao.refresh, expira: j.expires_in ? agora() + j.expires_in * 1000 : null };
}
export async function trocarCodigo({ pendente: p, code, buscar, agora = Date.now }) {
  const base = { url: p.url, doCatalogo: p.doCatalogo, clientId: p.clientId, clientSecret: p.clientSecret, token: p.token, recurso: p.recurso, revogacao: p.revogacao };
  return { ...base, ...await pedirToken(base, { grant_type: 'authorization_code', code, redirect_uri: p.redirect, code_verifier: p.verifier }, buscar, agora) };
}
export async function renovar({ conexao, buscar, agora = Date.now }) {
  if (!conexao.refresh || !conexao.token) throw falha('A sessão expirou. Entre de novo pelo painel.');
  return { ...conexao, ...await pedirToken(conexao, { grant_type: 'refresh_token', refresh_token: conexao.refresh }, buscar, agora) };
}
