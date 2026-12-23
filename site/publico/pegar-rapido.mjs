// Leitura de /api que abre do que o navegador já guardou. Do Brasil à VPS cada ida e volta custa ~280 ms: com isto a
// página desenha na hora com o dado da última visita e redesenha quando o dado novo chega (se mudou).
//
// pegarRapido(url, aoAtualizar) devolve uma Response, como o fetch:
// - com guardado: a guardada, na hora (marcada com `guardada = true`). A da rede chega depois e, se o corpo ou o status
//   mudou, vai para aoAtualizar(resposta), que a página trata como trataria a primeira. Quem precisa saber quando a rede
//   respondeu (mudando ou não) tem `resposta.rede`: a promessa da Response da rede (null sem rede).
// - sem guardado (ou rota fora da lista): a da rede, como sempre.
// Guarda 200 e também 403 e 404 (só o dono, módulo desligado: sem isso a página esperaria a rede a cada visita só para
// saber que o bloco não aparece), e só das rotas de LEITURAS. 401 apaga tudo; outro erro (5xx) não mexe no guardado. Rota fora da lista vai direto à rede (QR, andamento, esperar,
// segredo, conversa, o que muda a cada segundo).
//
// CSRF: o que vai para o cache sai SEM o campo `csrf`. Uma resposta guardada nunca leva csrf, então a página não tem como
// mandar POST com ele; quem faz POST pede csrfDaRede(), que devolve o csrf da última resposta que veio da rede nesta
// página (ou lê /api/agente se nenhuma trouxe). Assim o POST nunca leva um csrf velho (o csrf muda quando o painel reinicia).
//
// Pessoa: o cache leva no nome a marca da sessão (cookie painel_vista, que o servidor põe no login e tira no /sair).
// Sem marca, nada é lido nem guardado; marca nova apaga o guardado das outras. 401 apaga tudo (a sessão acabou) e leva
// ao /entrar.

// Na abertura, a tela, a barra e o sino leem as mesmas rotas quase juntos: a leitura que já está no ar (ou voltou há menos de
// 2 s) vale para todos (leitura-junta.mjs), e a tela recebe a que o HTML já adiantou (site/servidor/pagina-adiantada.mjs).
// Depois do primeiro toque ou tecla cada um pede a sua: a pessoa pode ter mudado algo, e a leitura seria de antes disso.
import { lerJunto } from './leitura-junta.mjs';
let naAbertura = typeof globalThis.addEventListener === 'function';
if (naAbertura) for (const e of ['pointerdown', 'keydown', 'click', 'submit']) globalThis.addEventListener(e, () => { naAbertura = false; }, { capture: true, once: true, passive: true });

// As leituras que podem abrir do guardado (caminho exato; a query entra na chave do cache).
// Quem usa: Equipe (agente, agentes, aprovacoes/pendentes, esteira/esperando), Configurar (agentes, agentes/opcoes,
// rotinas, pessoas, agentes/telegram), Memória (perfil/memoria), Conexões (agentes, estado), Mapa (estado), Perfil
// (perfil), Quadro (esteira/cards, esteira/vps, agentes) e o menu de toda página (perfil).
export const LEITURAS = new Set([
  '/api/agente', '/api/agentes', '/api/agentes/opcoes', '/api/agentes/telegram', '/api/rotinas', '/api/pessoas',
  '/api/aprovacoes/pendentes', '/api/esteira/esperando', '/api/esteira/cards', '/api/esteira/vps',
  '/api/perfil', '/api/perfil/memoria', '/api/estado',
]);
const VERSAO = 'painel-v1', PAGINAS = `${VERSAO}-paginas`, DADOS = `${VERSAO}-dados-`;

export const podeGuardar = (url) => LEITURAS.has(url.pathname);
const GUARDAVEIS = [200, 403, 404];
// O corpo que vai para o cache: o JSON sem o `csrf` (de qualquer nível de cima). Corpo que não é JSON não é guardado.
export function semCsrf(texto) {
  let dados;
  try { dados = JSON.parse(texto); } catch { return null; }
  if (dados && typeof dados === 'object' && !Array.isArray(dados)) delete dados.csrf;
  return JSON.stringify(dados);
}
export const marcaDaSessao = () => /(?:^|;\s*)painel_vista=([A-Za-z0-9_-]+)/.exec(globalThis.document?.cookie ?? '')?.[1] ?? null;

// O cache de dados desta sessão (ou null: navegador sem Cache Storage, fora de https, ou sem marca de sessão).
let abrindo = null;
function cacheDaSessao() {
  return abrindo ??= (async () => {
    const caches = globalThis.caches;
    if (!caches) return null;
    const marca = marcaDaSessao(), meu = marca ? DADOS + marca : null;
    const nomes = await caches.keys();
    const alheios = nomes.filter((n) => n.startsWith(DADOS) && n !== meu);
    // Guardado de outra sessão: sai, e as páginas guardadas junto (podem ser da outra pessoa).
    if (alheios.length) await Promise.all([...alheios.map((n) => caches.delete(n)), caches.delete(PAGINAS)]);
    return meu ? caches.open(meu) : null;
  })().catch(() => null);
}

// Sessão acabou: nada guardado fica.
export async function esquecerTudo() {
  const caches = globalThis.caches;
  if (!caches) return;
  for (const n of await caches.keys()) if (n === PAGINAS || n.startsWith(DADOS)) await caches.delete(n);
}

let csrfAtual = null;
const pendentes = new Set();
// O csrf para um POST: o da última resposta de rede desta página. Espera as leituras em andamento; sem nenhuma com
// csrf, lê /api/agente. `{ renovar: true }`: o servidor recusou o csrf (o painel reiniciou); lê /api/agente de novo.
export async function csrfDaRede(o) {
  if (o?.renovar) csrfAtual = null;
  else while (!csrfAtual && pendentes.size) await Promise.allSettled([...pendentes]);
  if (!csrfAtual) {
    const d = await (await fetch('/api/agente', { cache: 'no-store' })).json();
    if (typeof d.csrf === 'string') csrfAtual = d.csrf;
  }
  return csrfAtual;
}
function anotarCsrf(texto) {
  try { const d = JSON.parse(texto); if (typeof d?.csrf === 'string' && d.csrf) csrfAtual = d.csrf; } catch { /* não é JSON */ }
}

const comoResposta = ({ status, tipo, texto }, guardada = false) => {
  const r = new Response([101, 204, 205, 304].includes(status) ? null : texto, { status, headers: { 'content-type': tipo || 'application/json; charset=utf-8' } });
  if (guardada) Object.defineProperty(r, 'guardada', { value: true });
  return r;
};

export async function pegarRapido(url, aoAtualizar = () => {}) {
  const endereco = new URL(url, location.href);
  if (endereco.origin !== location.origin || !podeGuardar(endereco)) return fetch(url, { cache: 'no-store' });
  const chave = endereco.pathname + endereco.search;
  const rede = (naAbertura ? lerJunto(url) : fetch(url, { cache: 'no-store' })).then(async (r) => {
    const texto = await r.text();
    anotarCsrf(texto); // antes de a leitura terminar: quem espera em csrfDaRede já o encontra
    return { status: r.status, tipo: r.headers.get('content-type'), texto };
  });
  pendentes.add(rede);
  rede.finally(() => pendentes.delete(rede)).catch(() => {});
  const cache = await cacheDaSessao();
  const guardada = cache ? await cache.match(chave).then(async (r) => (r ? { status: r.status, texto: await r.text() } : null)).catch(() => null) : null;
  // Guarda (200, 403, 404) ou esquece (401: sessão acabou). Devolve o corpo guardável, ou null quando não guardou.
  const anotar = async (n) => {
    // A página pode ter aberto do guardado (o service worker não esperou o servidor dizer que a sessão acabou): vai ao login.
    if (n.status === 401) { await esquecerTudo(); globalThis.location?.assign?.('/entrar'); return null; }
    if (!GUARDAVEIS.includes(n.status)) return null;
    const limpo = semCsrf(n.texto);
    if (cache && limpo !== null) await cache.put(chave, new Response(limpo, { status: n.status, headers: { 'content-type': 'application/json; charset=utf-8' } })).catch(() => {});
    return limpo;
  };
  if (guardada == null) {
    const n = await rede;
    anotar(n).catch(() => {});
    return comoResposta(n);
  }
  const chegou = rede.then(async (n) => {
    const limpo = await anotar(n);
    if (n.status !== guardada.status || limpo !== guardada.texto) aoAtualizar(comoResposta(n));
    return comoResposta(n);
  }).catch(() => null); // sem rede: fica o guardado
  const r = comoResposta(guardada, true);
  Object.defineProperty(r, 'rede', { value: chegou });
  return r;
}

// O service worker (sw.js) guarda as páginas e os arquivos com `?v=`. Registrar não pede permissão nenhuma.
export function registrarServiceWorker() {
  if (!('serviceWorker' in navigator) || !isSecureContext) return;
  navigator.serviceWorker.register('/sw.js').catch(() => { /* sem worker: o painel abre da rede, como antes */ });
}
