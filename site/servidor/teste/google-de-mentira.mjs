// Um Google só dos testes: a chave é daqui, os tokens saem assinados por ela, e a tela dele é uma página que devolve a pessoa com o
// form_post, como a de verdade.
import { createServer } from 'node:http';
import { generateKeyPairSync, sign } from 'node:crypto';
import { CERTS } from '../id-token.mjs';

export const CLIENTE = '123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com';
export const CONTA = { sub: '1098765432101', email: 'Ana@gmail.com', email_verified: true };
export const novaChave = (kid) => { const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }); return { kid, privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' } }; };
const parte = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

export function criarGoogle({ agora = () => Date.now() } = {}) {
  const chave = novaChave('chave-1');
  const g = {
    chave, chaves: [chave.jwk], cache: 'public, max-age=3600', buscas: [], falha: null,
    conta: CONTA, mudar: {}, cabecalho: {}, desistir: false, pedidos: [],
    assinar(cabecalho, dados, com = chave) { const corpo = `${parte(cabecalho)}.${parte(dados)}`; return `${corpo}.${sign('RSA-SHA256', Buffer.from(corpo), com.privateKey).toString('base64url')}`; },
    token({ nonce, ...mudar } = {}, { cabecalho = {}, com } = {}) {
      const s = Math.floor(agora() / 1000);
      return g.assinar({ alg: 'RS256', kid: chave.kid, typ: 'JWT', ...cabecalho }, { iss: 'https://accounts.google.com', aud: CLIENTE, iat: s, exp: s + 3600, nonce, ...g.conta, ...mudar }, com);
    },
    // O fetch das chaves públicas.
    async buscar(url, o) {
      g.buscas.push({ url: String(url), redirect: o?.redirect });
      if (g.falha) throw g.falha;
      return url === CERTS ? Response.json({ keys: g.chaves }, { headers: { 'cache-control': g.cache } }) : new Response('', { status: 404 });
    },
    // O que o Google manda de volta para quem pediu com estes parâmetros.
    responder(q) {
      g.pedidos.push(Object.fromEntries(q));
      return g.desistir ? { error: 'access_denied', state: q.get('state') } : { id_token: g.token({ nonce: q.get('nonce'), ...g.mudar }, { cabecalho: g.cabecalho }), state: q.get('state') };
    },
    // A tela dele por HTTP, para o navegador: a pessoa "escolhe a conta" sozinha.
    servidor: () => createServer((pedido, resposta) => {
      const q = new URL(pedido.url, 'http://google.teste').searchParams, campos = Object.entries(g.responder(q)).map(([n, v]) => `<input type="hidden" name="${n}" value="${v}">`).join('');
      resposta.writeHead(200, { 'Content-Type': 'text/html' }).end(`<!doctype html><title>Google</title><form method="post" action="${q.get('redirect_uri')}">${campos}</form><script>document.forms[0].submit()</script>`);
    }),
  };
  return g;
}
export const ouvir = (t, servidor) => new Promise((ok) => servidor.listen(0, '127.0.0.1', () => { t.after(() => { servidor.closeAllConnections(); return new Promise((r) => servidor.close(r)); }); ok(servidor.address().port); }));
