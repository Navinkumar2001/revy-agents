// A ida e a volta do "Entrar com Google" (OpenID Connect, código com PKCE). O que se espera na volta viaja num cookie assinado,
// só do navegador que começou: nada fica na memória do servidor, então pedido de estranho não a enche. A chave da assinatura
// nasce com o processo; se o painel reiniciar no meio, é só clicar de novo.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { erro } from '../../ops/comum/util.mjs';

const ENTRAR = 'https://accounts.google.com/o/oauth2/v2/auth', TROCAR = 'https://oauth2.googleapis.com/token';
const EMISSORES = ['https://accounts.google.com', 'accounts.google.com'];
export const COOKIE_GOOGLE = 'painel_google', CAMINHO_GOOGLE = '/entrar/google', RETORNO_GOOGLE = `${CAMINHO_GOOGLE}/retorno`;
export const VALIDADE_MS = 10 * 60_000;
const FOLGA_S = 60; // relógios um pouco diferentes
const novo = () => randomBytes(32).toString('base64url');
const igual = (a, b) => { const x = Buffer.from(String(a ?? '')), y = Buffer.from(String(b ?? '')); return x.length === y.length && timingSafeEqual(x, y); };

export function criarGoogleLogin({ agora = () => Date.now(), buscar = fetch, chave = randomBytes(32) } = {}) {
  const assinar = (corpo) => createHmac('sha256', chave).update(corpo).digest('base64url');

  // intencao: 'entrar' ou 'ligar' (com a pessoa que está na sessão). Devolve o endereço do Google e o valor do cookie.
  function comecar({ app, retorno, intencao, pessoa = null }) {
    const ida = { estado: novo(), nonce: novo(), prova: novo(), intencao, pessoa, retorno, validade: agora() + VALIDADE_MS };
    const corpo = Buffer.from(JSON.stringify(ida)).toString('base64url');
    const url = new URL(ENTRAR);
    for (const [k, v] of Object.entries({
      client_id: app.id, redirect_uri: retorno, response_type: 'code', scope: 'openid email', state: ida.estado, nonce: ida.nonce,
      code_challenge: createHash('sha256').update(ida.prova).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account',
    })) url.searchParams.set(k, v);
    return { url: url.href, cookie: `${corpo}.${assinar(corpo)}` };
  }

  function lerIda(cookie) {
    const [corpo, assinatura] = String(cookie ?? '').split('.');
    if (!corpo || !igual(assinatura, assinar(corpo))) return null;
    const ida = JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8'));
    return ida.validade > agora() ? ida : null;
  }

  // Devolve { intencao, pessoa, conta: { sub, email } }; `conta` é null quando a pessoa desistiu na tela do Google.
  async function terminar({ app, cookie, consulta }) {
    const ida = lerIda(cookie), q = new URLSearchParams(consulta);
    if (!ida || !igual(q.get('state'), ida.estado)) throw erro(400, 'Essa entrada venceu. Clique no botão do Google de novo.');
    const de = { intencao: ida.intencao, pessoa: ida.pessoa };
    if (q.get('error') === 'access_denied') return { ...de, conta: null };
    const falhou = (motivo) => Object.assign(erro(502, 'O Google não confirmou a sua conta. Tente de novo.'), { ...de, motivo });
    if (!q.get('code')) throw falhou(`sem código (${String(q.get('error') ?? '').slice(0, 40)})`);
    let r, d;
    try {
      r = await buscar(TROCAR, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code: q.get('code'), client_id: app.id, client_secret: app.segredo, redirect_uri: ida.retorno, code_verifier: ida.prova }).toString(),
      });
      d = await r.json();
    } catch { throw falhou('sem resposta'); }
    if (r.status === 401 || d?.error === 'invalid_client') throw Object.assign(erro(502, 'O Google não aceitou a chave deste painel. Baixe outra no Google Cloud e troque em Meu perfil.'), de);
    if (!r.ok) throw falhou(String(d?.error ?? r.status).slice(0, 40));
    // O id_token veio direto do Google, por TLS, na resposta à nossa chave: a conferência da conexão vale pela da assinatura
    // (OpenID Connect Core 3.1.3.7, item 6). O resto se confere aqui.
    let c;
    try { c = JSON.parse(Buffer.from(String(d?.id_token ?? '').split('.')[1] ?? '', 'base64url').toString('utf8')); } catch { throw falhou('id_token ilegível'); }
    if (!EMISSORES.includes(c.iss) || c.aud !== app.id || !(Number(c.exp) + FOLGA_S > agora() / 1000) || !igual(c.nonce, ida.nonce)) throw falhou('id_token de outra entrada');
    if (c.email_verified !== true || typeof c.sub !== 'string') throw falhou('email não confirmado');
    return { ...de, conta: { sub: c.sub, email: String(c.email ?? '') } };
  }

  return { comecar, terminar };
}
