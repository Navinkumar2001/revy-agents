// A porta do painel: a página de entrar, a de senha esquecida e a ida e volta do Google. Tudo aqui responde a quem ainda não
// provou quem é, então nada diz se um usuário existe, qual é o dono ou onde o painel está instalado.
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { lerGoogle, ligarGoogle, quemEntraComGoogle, usuarioDoEmail } from '../../ops/pessoas/google.mjs';
import { lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { CAMINHO_GOOGLE, COOKIE_GOOGLE, RETORNO_GOOGLE, VALIDADE_MS } from './google-login.mjs';
import { cookieDoIdioma, idiomaValido, traduzirHtml } from './idioma.mjs';

export const COOKIE_APARELHO = 'painel_aparelho';
const UM_ANO_S = 365 * 86400;
const G = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.600-.2-2.300H12v4.500h6.500a5.500 5.500 0 0 1-2.400 3.600v3h3.900c2.300-2.100 3.500-5.200 3.500-8.800z"/><path fill="#34A853" d="M12 24c3.200 0 6-1.100 8-2.900l-3.900-3c-1.100.7-2.500 1.200-4.100 1.200-3.100 0-5.800-2.100-6.700-5H1.300v3.100A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.300 14.300a7.200 7.200 0 0 1 0-4.600V6.600h-4a12 12 0 0 0 0 10.800l4-3.100z"/><path fill="#EA4335" d="M12 4.800c1.800 0 3.300.6 4.600 1.800L20 3.100A12 12 0 0 0 1.300 6.600l4 3.100c.9-2.900 3.600-4.900 6.700-4.900z"/></svg>';
// Trocar a senha é coisa de quem manda na máquina: o comando muda com o jeito de instalar.
const COMANDOS = { docker: 'docker compose exec revy revy senha', servidor: 'node ops/pessoas/senha.mjs definir USUARIO' };

export function criarEntrada({ raiz, publica, env, google, limites, aparelhos, entrar, abrirSessao, versao }) {
  const lerApp = () => { try { return lerGoogle(raiz); } catch (e) { console.error(`Painel: ${e.message}`); return { app: null, contas: {} }; } };
  // O botão só aparece se ele leva a algum lugar: chave guardada, alguma conta de dono ligada e um endereço que o Google aceite.
  const temGoogle = (origem) => {
    if (!origem) return false;
    const { app, contas } = lerApp();
    if (!app) return false;
    const pessoas = lerPessoas(raiz);
    return Object.keys(contas).some((p) => pessoas[p]?.dono === true);
  };

  async function mostrar(c, arquivo, status, aviso) {
    c.resposta.setHeader('Content-Type', 'text/html; charset=utf-8');
    const escolhido = new URLSearchParams(c.consulta).get('idioma'), id = idiomaValido(escolhido) ? escolhido : c.idioma();
    if (id === escolhido) c.resposta.setHeader('Set-Cookie', cookieDoIdioma(id, c.publico()));
    const comGoogle = temGoogle(c.origem()), comando = env.BRAIN_SUPERVISOR === 'desktop' ? null : COMANDOS[env.BRAIN_SUPERVISOR] ?? COMANDOS.servidor;
    const html = (await readFile(resolve(publica, arquivo), 'utf8'))
      .replace('<!--erro-->', () => (aviso ? `<p class="erro" role="alert">${aviso}</p>` : ''))
      .replace('<!--google-->', () => (comGoogle ? `<a class="google" href="${CAMINHO_GOOGLE}">${G}<span>Entrar com Google</span></a>` : ''))
      .replace('<!--ou-->', () => (comGoogle ? '<div class="ou">ou</div>' : ''))
      .replace('<!--comando-->', () => (comando ? `<div class="codigo"><code>${comando}</code></div>` : '<p class="pelo-app">Abra o Revy Agents pelo aplicativo neste computador.</p>'));
    const pronta = traduzirHtml(id, html).replace(`href="${c.caminho}?idioma=${id}"`, '$& aria-current="true"');
    return c.terminar(status, versao.marcar(pronta, c.caminho));
  }

  const cookieGoogle = (c, valor) => `${COOKIE_GOOGLE}=${valor}; HttpOnly; SameSite=Lax; Path=${CAMINHO_GOOGLE}; Max-Age=${valor ? VALIDADE_MS / 1000 : 0}${c.publico() ? '; Secure' : ''}`;
  // Entrou: a sessão, e a marca de que este navegador é conhecido (limite-entrada.mjs).
  function entrou(c, pessoa, outros = []) {
    const nova = randomBytes(32).toString('base64url');
    const cookies = [...abrirSessao(nova, pessoa, c.publico()), ...outros];
    if (pessoa) cookies.push(`${COOKIE_APARELHO}=${aparelhos.valorDe(pessoa)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${UM_ANO_S}${c.publico() ? '; Secure' : ''}`);
    c.resposta.setHeader('Set-Cookie', cookies);
    return c.ir(303, '/');
  }

  async function comSenha(c) {
    if (!c.permitida()) return c.terminar(403, 'Origem não permitida.');
    const campos = new URLSearchParams(await c.corpo(4096));
    const usuario = usuarioDoEmail(raiz, (campos.get('usuario') ?? '').trim().toLowerCase().slice(0, 254));
    const regra = limites.entrar(usuario, c.ip(), aparelhos.conhecido(usuario, c.cookie(COOKIE_APARELHO)));
    if (limites.cheio(regra)) return mostrar(c, 'entrar.html', 429, 'Muitas tentativas. Aguarde um minuto e tente de novo.');
    let quem;
    try { quem = entrar(usuario, campos.get('senha') ?? ''); } catch { return mostrar(c, 'entrar.html', 500, 'O arquivo de senhas do painel está ilegível. Avise quem cuida do painel.'); }
    if (!quem.pessoa && !quem.ok) {
      limites.errou(regra);
      return mostrar(c, 'entrar.html', 401, 'Usuário ou senha incorretos.');
    }
    limites.acertou(regra);
    return entrou(c, quem.pessoa);
  }

  // A volta do Google. Ligar a conta só vale para a mesma pessoa que pediu, ainda com a sessão aberta.
  async function volta(c) {
    const { app } = lerApp(), limpar = cookieGoogle(c, '');
    const recusar = (status, texto, ligando) => {
      c.resposta.setHeader('Set-Cookie', limpar);
      if (ligando) return c.ir(303, `/perfil?google=${status === 409 ? 'ocupada' : 'falhou'}`);
      return mostrar({ ...c, caminho: '/entrar', consulta: '' }, 'entrar.html', status, texto);
    };
    if (!app) return recusar(400, 'O login com Google não está ligado neste painel.');
    let r;
    try { r = await google.terminar({ app, cookie: c.cookie(COOKIE_GOOGLE), consulta: c.consulta }); }
    catch (e) {
      if (!e.status) throw e;
      if (e.motivo) console.error(`Painel: a volta do Google falhou: ${e.motivo}`);
      return recusar(e.status, e.message, e.intencao === 'ligar');
    }
    const ligando = r.intencao === 'ligar';
    c.resposta.setHeader('Set-Cookie', limpar);
    if (!r.conta) return c.ir(303, ligando ? '/perfil' : '/entrar');
    if (ligando) {
      if (!c.aberta || c.pessoaDaSessao() !== r.pessoa) return recusar(403, '', true);
      try { ligarGoogle(raiz, r.pessoa, r.conta); } catch (e) { if (!e.status) throw e; return recusar(e.status, '', true); }
      return c.ir(303, '/perfil?google=ligado');
    }
    const pessoa = quemEntraComGoogle(raiz, r.conta.sub);
    if (!pessoa) return recusar(403, 'Essa conta do Google não abre este painel.');
    return entrou(c, pessoa, [limpar]);
  }
  // true: era daqui e já respondeu.
  return async function tratar(c) {
    if (c.caminho === '/entrar') {
      if (c.leitura) { await (c.aberta ? c.ir(302, '/') : mostrar(c, 'entrar.html', 200)); return true; }
      if (c.pedido.method !== 'POST') { c.resposta.setHeader('Allow', 'GET, HEAD, POST'); c.terminar(405, 'Método não permitido.'); return true; }
      await comSenha(c);
      return true;
    }
    if (![CAMINHO_GOOGLE, RETORNO_GOOGLE, '/entrar/esqueci'].includes(c.caminho)) return false;
    if (c.pedido.method !== 'GET') { c.resposta.setHeader('Allow', 'GET'); c.terminar(405, 'Método não permitido.'); return true; }
    if (c.caminho === RETORNO_GOOGLE) { await volta(c); return true; }
    if (c.aberta) { c.ir(302, '/'); return true; }
    if (c.caminho === '/entrar/esqueci') { await mostrar(c, 'entrar-esqueci.html', 200); return true; }
    const origem = c.origem();
    if (!temGoogle(origem)) { c.ir(302, '/entrar'); return true; }
    const { url, cookie } = google.comecar({ app: lerApp().app, retorno: origem + RETORNO_GOOGLE, intencao: 'entrar' });
    c.resposta.setHeader('Set-Cookie', cookieGoogle(c, cookie));
    c.ir(302, url);
    return true;
  };
}
// Começar a ligar a conta, de dentro do painel (Meu perfil): o endereço do Google e o cookie da volta.
export function comecarALigar({ google, app, origem, pessoa, publico }) {
  const { url, cookie } = google.comecar({ app, retorno: origem + RETORNO_GOOGLE, intencao: 'ligar', pessoa });
  return { url, cookie: `${COOKIE_GOOGLE}=${cookie}; HttpOnly; SameSite=Lax; Path=${CAMINHO_GOOGLE}; Max-Age=${VALIDADE_MS / 1000}${publico ? '; Secure' : ''}` };
}
