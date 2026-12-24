// O endereço por onde passa o "Continuar com Google" de todas as instalações do Revy Agents. O Google só devolve a pessoa para um
// endereço cadastrado, e cada painel mora num lugar: este fica no meio e entrega a volta ao painel que pediu.
// Não tem segredo, não guarda nada e não registra nada. Quem confere se a entrada é verdadeira é o painel, pela assinatura do Google
// (site/servidor/id-token.mjs); aqui só se cuida para que o token de um painel nunca chegue a outro.
import { paginaDeErro, paginaDeIda, paginaDoPainel } from './paginas.mjs';

export const RETORNO_DO_PAINEL = '/entrar/google/retorno';
const GOOGLE = 'https://accounts.google.com/o/oauth2/v2/auth';
const LOCAIS = ['localhost', '127.0.0.1', '[::1]'];
const ALEATORIO = /^[\w-]{43}$/; // 32 bytes em base64url
const MAX_VOLTA = 300, MAX_CORPO = 16_384, MAX_TOKEN = 8192;
// Os dois links que o Google mostra na tela dele: o site e a política de privacidade.
const SITE = 'https://revy-agents.g-cherubini.workers.dev', REPO = 'https://github.com/gacherubini/revy-agents/blob/main';
const LINKS = { '/': { pt: `${SITE}/`, en: `${SITE}/en/` }, '/privacidade': { pt: `${REPO}/PRIVACY.pt.md`, en: `${REPO}/PRIVACY.md` } };
const COOKIE = '__Host-paineis', MAX_PAINEIS = 20, UM_ANO_S = 365 * 86_400;

const CABECALHOS = {
  'Content-Security-Policy': "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
  'Strict-Transport-Security': 'max-age=31536000', 'Cross-Origin-Opener-Policy': 'same-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
const pagina = (status, html, mais = {}) => new Response(html, { status, headers: { ...CABECALHOS, 'Content-Type': 'text/html; charset=utf-8', ...mais } });
const irPara = (status, endereco) => new Response(null, { status, headers: { ...CABECALHOS, Location: endereco } });

const paraBase64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const deBase64url = (texto) => new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(texto.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)));
const resumo = async (texto) => paraBase64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)));
// A mesma conta de site/servidor/google-login.mjs: prende o token ao painel e à entrada que o pediram.
export const nonceDe = (volta, desafio) => resumo(`${volta}\n${desafio}`);

// O endereço de volta de um painel, já lido, ou null. Escrito de outro jeito que não o do navegador (outra caixa, usuário no meio, barra
// invertida, porta à toa, ponto no fim), não vale: nada aqui adivinha o que a pessoa quis dizer.
export function lerVolta(texto) {
  if (typeof texto !== 'string' || texto.length > MAX_VOLTA) return null;
  let url;
  try { url = new URL(texto); } catch { return null; }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAIS.includes(url.hostname))) return null;
  return url.hostname.endsWith('.') || url.origin + RETORNO_DO_PAINEL !== texto ? null : url;
}
// { volta, estado, desafio } conferidos, ou null.
function lerIda({ volta, estado, desafio }) {
  const url = lerVolta(volta);
  return url && typeof estado === 'string' && ALEATORIO.test(estado) && typeof desafio === 'string' && ALEATORIO.test(desafio) ? { volta, estado, desafio, url } : null;
}
function lerState(texto) {
  if (typeof texto !== 'string' || !/^[\w-]{1,1024}$/.test(texto)) return null;
  try { const d = JSON.parse(deBase64url(texto)); return d && Object.keys(d).sort().join() === 'desafio,estado,volta' ? lerIda(d) : null; } catch { return null; }
}
// O que o token diz de si, sem conferir a assinatura: serve só para saber a que painel ele pertence.
function nonceDoToken(token) {
  try { return JSON.parse(deBase64url(token.split('.')[1])).nonce; } catch { return null; }
}

async function lerFormulario(pedido) {
  if (!/^application\/x-www-form-urlencoded\b/i.test(pedido.headers.get('content-type') ?? '')) return null;
  const partes = [], leitor = pedido.body?.getReader();
  for (let tamanho = 0; leitor;) {
    const { done, value } = await leitor.read();
    if (done) break;
    tamanho += value.length;
    if (tamanho > MAX_CORPO) { await leitor.cancel(); return null; }
    partes.push(value);
  }
  return new URLSearchParams(await new Blob(partes).text());
}
const idiomaDe = (dito, pedido) => (['pt', 'en'].includes(dito) ? dito : /^\s*pt\b/i.test(pedido.headers.get('accept-language') ?? '') ? 'pt' : 'en');

export function criarEntrar({ cliente, google = GOOGLE }) {
  const paineis = (pedido) => {
    const valor = (pedido.headers.get('cookie') ?? '').split(';').map((p) => p.trim()).find((p) => p.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? '';
    return valor.split('.').filter((p) => /^[\w-]{16}$/.test(p)).slice(0, MAX_PAINEIS);
  };
  const marcaDe = async (url) => (await resumo(url.host)).slice(0, 16);

  async function enderecoDoGoogle(aqui, { volta, estado, desafio }) {
    const url = new URL(google);
    const state = paraBase64url(new TextEncoder().encode(JSON.stringify({ volta, estado, desafio })));
    for (const [k, v] of Object.entries({ client_id: cliente, redirect_uri: `${aqui.origin}/google/retorno`, response_type: 'id_token', response_mode: 'form_post', scope: 'openid email', prompt: 'select_account', nonce: await nonceDe(volta, desafio), state })) url.searchParams.set(k, v);
    return url.href;
  }

  // Um painel na internet que este navegador ainda não viu diz antes quem é: senão uma página qualquer usaria o nosso nome no Google
  // para saber o email de quem passa. Vale na ida e de novo na volta, porque o link do Google qualquer um sabe montar.
  const visto = async (pedido, url) => LOCAIS.includes(url.hostname) || paineis(pedido).includes(await marcaDe(url));
  async function ir(pedido, aqui) {
    const campos = aqui.searchParams, idioma = idiomaDe(campos.get('idioma'), pedido), ida = lerIda(Object.fromEntries(campos));
    if (!ida) return pagina(400, paginaDeErro(idioma));
    if (!await visto(pedido, ida.url)) return pagina(200, paginaDoPainel(idioma, ida));
    return irPara(302, await enderecoDoGoogle(aqui, ida));
  }
  // O sim da pessoa. Só vale vindo do botão da nossa página: outro site não consegue mandar este POST por ela.
  async function confirmar(pedido, aqui) {
    const origem = pedido.headers.get('origin'), nossa = origem === aqui.origin || (origem === 'null' && pedido.headers.get('sec-fetch-site') === 'same-origin');
    const campos = nossa ? await lerFormulario(pedido) : null, idioma = idiomaDe(campos?.get('idioma'), pedido), ida = campos && lerIda(Object.fromEntries(campos));
    if (!ida) return pagina(nossa ? 400 : 403, paginaDeErro(idioma));
    const marca = await marcaDe(ida.url), vistos = [marca, ...paineis(pedido).filter((m) => m !== marca)].slice(0, MAX_PAINEIS);
    // SameSite=None: a volta do Google é um POST de outro site, e o Lax ficaria de fora dela.
    // A CSP do formulário vale também para onde ele redireciona: quem leva ao Google é a página.
    return pagina(200, paginaDeIda(idioma, await enderecoDoGoogle(aqui, ida)), { 'Set-Cookie': `${COOKIE}=${vistos.join('.')}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${UM_ANO_S}` });
  }
  // A volta. O token só segue para o painel para o qual foi pedido: o nonce, assinado pelo Google, é a conta do endereço dele. Vai depois
  // do #, que não chega a registro nem a Referer.
  async function voltar(pedido) {
    const campos = await lerFormulario(pedido), ida = campos && lerState(campos.get('state')), idioma = idiomaDe(null, pedido);
    if (!ida || !await visto(pedido, ida.url)) return pagina(400, paginaDeErro(idioma));
    const entregar = (dados) => irPara(303, `${ida.volta}#${new URLSearchParams({ ...dados, estado: ida.estado })}`);
    if (campos.has('error')) return entregar({ erro: campos.get('error') === 'access_denied' ? 'cancelou' : 'falhou' });
    const token = campos.get('id_token') ?? '';
    if (token.length > MAX_TOKEN || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) || nonceDoToken(token) !== await nonceDe(ida.volta, ida.desafio)) return pagina(400, paginaDeErro(idioma));
    return entregar({ id_token: token });
  }

  const ROTAS = { '/google': { GET: ir, POST: confirmar }, '/google/retorno': { POST: voltar } };
  return async function atender(pedido) {
    const aqui = new URL(pedido.url), rota = Object.hasOwn(ROTAS, aqui.pathname) ? ROTAS[aqui.pathname] : null;
    if (aqui.protocol !== 'https:' && !LOCAIS.includes(aqui.hostname)) return pagina(400, paginaDeErro(idiomaDe(null, pedido)));
    if (Object.hasOwn(LINKS, aqui.pathname) && ['GET', 'HEAD'].includes(pedido.method)) return irPara(302, LINKS[aqui.pathname][idiomaDe(null, pedido)]);
    if (!rota) return pagina(404, paginaDeErro(idiomaDe(null, pedido)));
    // GET na volta também cai aqui, e nunca redireciona: o navegador levaria junto o que estivesse depois do #.
    if (!Object.hasOwn(rota, pedido.method)) return pagina(405, paginaDeErro(idiomaDe(null, pedido)), { Allow: Object.keys(rota).join(', ') });
    if (!cliente) return pagina(503, paginaDeErro(idiomaDe(null, pedido)));
    return rota[pedido.method](pedido, aqui);
  };
}
