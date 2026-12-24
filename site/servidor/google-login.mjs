// A ida e a volta do "Continuar com Google". Ninguém cria nada no Google Cloud: o cliente é um só, nosso, e a volta dele passa por um
// endereço nosso (o Worker da pasta entrar/), que a entrega ao painel certo sem guardar nada. Quem confere se é verdade é este painel,
// pela assinatura do Google (id-token.mjs). O Worker não assina nada, mas está no meio: quem o tomar pode trocar uma entrada por outra.
// O que se espera na volta viaja num cookie assinado, só do navegador que começou: nada fica na memória do servidor, então pedido de
// estranho não a enche. A chave da assinatura nasce com o processo; se o painel reiniciar no meio, é só clicar de novo.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { erro } from '../../ops/comum/util.mjs';
import { criarConferente, igual } from './id-token.mjs';

// Quem roda o próprio Worker (entrar/README.md) troca os dois pelo ambiente: REVY_GOOGLE_ENTRADA e REVY_GOOGLE_CLIENTE. Com
// REVY_GOOGLE_CLIENTE=desligado, ou qualquer coisa que não seja um cliente do Google, o botão não aparece.
export const ENTRADA_PADRAO = 'https://entrar.revyapp.com.br';
// O número do cliente "Revy Agents" no Google (não é segredo; vai no endereço de quem entra). O mesmo de entrar/wrangler.jsonc.
export const CLIENTE_PADRAO = '273522784057-133qt3js6oj4q0pa0sopn75m4i47mb78.apps.googleusercontent.com';

export const COOKIE_GOOGLE = 'painel_google', CAMINHO_GOOGLE = '/entrar/google', RETORNO_GOOGLE = `${CAMINHO_GOOGLE}/retorno`, PELO_APP = `${CAMINHO_GOOGLE}/app`;
export const VALIDADE_MS = 10 * 60_000, PASSE_MS = 2 * 60_000;
const CLIENTE = /^[0-9]{6,30}-[a-z0-9]{10,64}\.apps\.googleusercontent\.com$/;
const novo = () => randomBytes(32).toString('base64url');

// { cliente, entrada } ou null, quando não há Google nesta instalação.
export function configDoGoogle(env = process.env) {
  const cliente = env.REVY_GOOGLE_CLIENTE?.trim() || CLIENTE_PADRAO;
  let entrada;
  try { entrada = new URL(env.REVY_GOOGLE_ENTRADA?.trim() || ENTRADA_PADRAO); } catch { return null; }
  const daqui = entrada.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(entrada.hostname);
  return CLIENTE.test(cliente) && (entrada.protocol === 'https:' || daqui) ? { cliente, entrada: entrada.origin } : null;
}

// Prende o token a este painel e a esta entrada. O Worker faz a mesma conta (entrar/entrar.mjs) para pedir e para entregar.
export const nonceDe = (volta, desafio) => createHash('sha256').update(`${volta}\n${desafio}`).digest('base64url');

export function criarGoogleLogin({ config = () => configDoGoogle(), agora = () => Date.now(), buscar = fetch, chave = randomBytes(32) } = {}) {
  const conferir = criarConferente({ agora, buscar });
  const usados = new Map(); // o que já valeu uma vez -> até quando lembrar. Só entra o que passou na conferência.
  const assinar = (tipo, corpo) => createHmac('sha256', chave).update(`${tipo}\0${corpo}`).digest('base64url');
  const selar = (tipo, dados) => { const corpo = Buffer.from(JSON.stringify(dados)).toString('base64url'); return `${corpo}.${assinar(tipo, corpo)}`; };
  function abrir(tipo, selado) {
    const [corpo, assinatura, sobra] = String(selado ?? '').split('.');
    if (!corpo || sobra !== undefined || !igual(assinatura, assinar(tipo, corpo))) return null;
    const dados = JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8'));
    return dados.validade > agora() ? dados : null;
  }
  function usar(id, validade) {
    for (const [k, v] of usados) if (v <= agora()) usados.delete(k);
    if (usados.has(id)) return false;
    usados.set(id, validade);
    return true;
  }

  // `ida`: { intencao, pessoa, marca, para, app }. intencao: 'entrar', 'ligar' (Meu perfil, com a pessoa da sessão), 'comecar' (a primeira conta,
  // no computador da pessoa, também com sessão) ou 'criar' (a primeira conta num servidor, com o código já conferido).
  // Devolve o endereço para onde o navegador vai e o valor do cookie.
  function comecar({ volta, idioma = 'pt', intencao, pessoa = null, marca = null, para = null, app = null }) {
    const estado = novo(), desafio = novo(), url = new URL('/google', config().entrada);
    for (const [k, v] of Object.entries({ volta, estado, desafio, idioma })) url.searchParams.set(k, v);
    return { url: url.href, cookie: selar('ida', { estado, desafio, volta, intencao, pessoa, marca, para, app, validade: agora() + VALIDADE_MS }) };
  }

  // A volta. `conta` é null quando a pessoa desistiu na tela do Google. O erro leva junto a ida, para a tela saber de onde ela veio.
  async function terminar({ volta, cookie, estado, idToken, falha }) {
    const ida = abrir('ida', cookie);
    if (!ida || !igual(estado, ida.estado) || ida.volta !== volta) throw erro(400, 'Essa entrada venceu. Clique no botão do Google de novo.');
    const de = { intencao: ida.intencao, pessoa: ida.pessoa, marca: ida.marca, para: ida.para, app: ida.app };
    if (falha === 'cancelou') return { ...de, conta: null };
    const falhou = (texto, motivo, relogio = false) => Object.assign(erro(502, texto), { ...de, motivo, relogio });
    if (falha) throw falhou('O Google não confirmou a sua conta. Tente de novo.', 'o Google recusou o pedido');
    let conta;
    try { conta = await conferir(idToken, { cliente: config().cliente, nonce: nonceDe(volta, ida.desafio) }); } catch (e) {
      if (!e.motivo) throw e;
      throw falhou(e.semGoogle ? 'O Google não respondeu. Tente de novo.' : e.relogio ? 'O relógio do computador do Revy Agents está errado. Acerte a hora e tente de novo.' : 'O Google não confirmou a sua conta. Tente de novo.', e.motivo, e.relogio);
    }
    if (!usar(ida.estado, ida.validade)) throw erro(400, 'Essa entrada venceu. Clique no botão do Google de novo.');
    return { ...de, conta };
  }

  // Pelo app de desktop a ida é no navegador do computador, que não tem o cookie nem a sessão da janela do app: o passe leva a ida até
  // ele. O que carrega a palavra de quem já está dentro vale uma vez.
  const passe = (ida) => selar('passe', { ...ida, id: novo(), validade: agora() + PASSE_MS });
  function abrirPasse(texto) {
    const { id, validade, ...ida } = abrir('passe', texto) ?? {};
    return id && (ida.intencao === 'entrar' || usar(id, validade)) ? ida : null;
  }

  return { config, comecar, terminar, passe, abrirPasse };
}
