// Confere o id_token do Google: a assinatura dele, com as chaves públicas do próprio Google, e para quem, por quem e quando foi feito.
// Ele chega pelo navegador, passando pelo nosso endereço (entrar/): nada do que diz vale antes da assinatura.
import { createPublicKey, timingSafeEqual, verify } from 'node:crypto';

export const CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
const EMISSORES = ['https://accounts.google.com', 'accounts.google.com'];
const MINUTO = 60_000, FOLGA_S = 60; // relógios um pouco diferentes
export const IDADE_S = 10 * 60;
const MAX_TOKEN = 8192;

export const igual = (a, b) => { const x = Buffer.from(String(a ?? '')), y = Buffer.from(String(b ?? '')); return x.length === y.length && timingSafeEqual(x, y); };
const recusa = (motivo, mais) => Object.assign(new Error(motivo), { motivo, ...mais });
const lerParte = (parte) => { const d = JSON.parse(Buffer.from(parte, 'base64url').toString('utf8')); if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('não é objeto'); return d; };

// As chaves do Google, guardadas pelo tempo que ele diz, entre 5 minutos e um dia. Uma chave desconhecida lê de novo uma vez: ele troca
// de chave de tempos em tempos. Token inventado não faz o painel perguntar sem parar: a releitura espera um minuto da anterior.
function criarChaves({ agora, buscar }) {
  let chaves = new Map(), lidas = -Infinity, vence = -Infinity, lendo = null;
  async function ler() {
    let r, d;
    try {
      r = await buscar(CERTS, { redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } });
      d = await r.json();
    } catch { throw recusa('o Google não mandou as chaves', { semGoogle: true }); }
    if (r.status !== 200 || !Array.isArray(d?.keys)) throw recusa(`as chaves do Google vieram com ${r.status}`, { semGoogle: true });
    const novas = new Map();
    for (const k of d.keys) {
      if (k?.kty !== 'RSA' || typeof k.kid !== 'string' || (k.use ?? 'sig') !== 'sig' || (k.alg ?? 'RS256') !== 'RS256') continue;
      try {
        const chave = createPublicKey({ key: { kty: 'RSA', n: k.n, e: k.e }, format: 'jwk' });
        if (chave.asymmetricKeyDetails.modulusLength >= 2048) novas.set(k.kid, chave);
      } catch { /* chave torta não entra */ }
    }
    const idade = Number(/(?:^|[\s,])max-age=(\d{1,9})/i.exec(r.headers.get('cache-control') ?? '')?.[1] ?? 0) * 1000;
    chaves = novas; lidas = agora(); vence = lidas + Math.min(Math.max(idade, 5 * MINUTO), 24 * 60 * MINUTO);
  }
  const renovar = () => (lendo ??= ler().finally(() => { lendo = null; }));
  return async (kid) => {
    if (agora() >= vence) await renovar();
    if (!chaves.has(kid) && Math.abs(agora() - lidas) >= MINUTO) await renovar();
    return chaves.get(kid) ?? null;
  };
}

// `conferir(token, { cliente, nonce })` devolve { sub, email } ou lança com `motivo` (para o registro, nunca para a tela).
export function criarConferente({ agora = () => Date.now(), buscar = fetch } = {}) {
  const chaveDe = criarChaves({ agora, buscar });
  return async function conferir(token, { cliente, nonce }) {
    const partes = String(token ?? '').split('.');
    if (partes.length !== 3 || token.length > MAX_TOKEN || !partes.every((p) => /^[\w-]+$/.test(p))) throw recusa('id_token fora do formato');
    let cabeca, c;
    try { cabeca = lerParte(partes[0]); c = lerParte(partes[1]); } catch { throw recusa('id_token ilegível'); }
    if (cabeca.alg !== 'RS256' || cabeca.crit !== undefined) throw recusa('id_token com outra assinatura');
    if (typeof cabeca.kid !== 'string' || cabeca.kid.length > 128) throw recusa('id_token sem chave');
    const chave = await chaveDe(cabeca.kid);
    if (!chave) throw recusa('id_token com chave desconhecida');
    if (!verify('RSA-SHA256', Buffer.from(`${partes[0]}.${partes[1]}`), chave, Buffer.from(partes[2], 'base64url'))) throw recusa('id_token com assinatura errada');
    if (!EMISSORES.includes(c.iss)) throw recusa('id_token de outro emissor');
    if (typeof c.aud !== 'string' || c.aud !== cliente) throw recusa('id_token de outro cliente');
    if (typeof c.nonce !== 'string' || !igual(c.nonce, nonce)) throw recusa('id_token de outra entrada');
    // O nonce é desta entrada, que não tem dez minutos: hora fora daqui é o relógio desta máquina que está errado.
    const s = agora() / 1000;
    if (!Number.isFinite(c.exp) || !Number.isFinite(c.iat) || c.exp + FOLGA_S <= s || c.iat < s - IDADE_S || c.iat > s + FOLGA_S) throw recusa('id_token fora da hora', { relogio: true });
    if (c.email_verified !== true || typeof c.email !== 'string') throw recusa('email não confirmado');
    if (typeof c.sub !== 'string' || !c.sub) throw recusa('id_token sem conta');
    return { sub: c.sub, email: c.email };
  };
}
