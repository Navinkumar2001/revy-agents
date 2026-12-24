// A porta do painel: a página de entrar, a de senha esquecida, a ida e volta do Google, o bilhete (a instalação sem senha, no
// computador da pessoa) e a criação da conta com código (o servidor). Tudo aqui responde a quem ainda não provou quem é, então nada
// diz se um usuário existe, qual é o dono ou onde o painel está instalado.
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { criarConta, perfilDoUsuario } from '../../ops/pessoas/conta.mjs';
import { lerGoogle, ligarGoogle, quemEntraComGoogle } from '../../ops/pessoas/google.mjs';
import { COMANDO as COMANDO_ENTRAR } from '../../ops/docker/entrar.mjs';
import { lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { CAMINHO_GOOGLE, COOKIE_GOOGLE, RETORNO_GOOGLE, VALIDADE_MS } from './google-login.mjs';
import { cookieDoIdioma, idiomaValido, traduzirHtml } from './idioma.mjs';

export const COOKIE_APARELHO = 'painel_aparelho';
const MUITAS = 'Muitas tentativas. Aguarde um minuto e tente de novo.';
const UM_ANO_S = 365 * 86400;
const G = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.600-.2-2.300H12v4.500h6.500a5.500 5.500 0 0 1-2.400 3.600v3h3.900c2.300-2.100 3.500-5.200 3.500-8.800z"/><path fill="#34A853" d="M12 24c3.200 0 6-1.100 8-2.900l-3.900-3c-1.100.7-2.500 1.200-4.100 1.200-3.100 0-5.800-2.100-6.700-5H1.300v3.100A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.300 14.300a7.200 7.200 0 0 1 0-4.600V6.600h-4a12 12 0 0 0 0 10.800l4-3.100z"/><path fill="#EA4335" d="M12 4.800c1.800 0 3.300.6 4.600 1.800L20 3.100A12 12 0 0 0 1.300 6.600l4 3.100c.9-2.900 3.600-4.900 6.700-4.900z"/></svg>';
// Trocar a senha é coisa de quem manda na máquina: o comando muda com o jeito de instalar.
const COMANDOS = { docker: 'docker compose exec revy revy senha', servidor: 'node ops/pessoas/senha.mjs definir USUARIO' };
const atributo = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
// No navegador, onde clicar no app. Dentro do app, o botão (entrar.js).
const ENTRAR_PELO_APP = '<p class="pelo-app">Clique no ícone do Revy Agents perto do relógio e em Abrir no navegador.</p><button type="button" class="acao" id="pelo-app" hidden><span>Entrar</span><span hidden>Entrando…</span></button>';
const caixaDoComando = (comando) => `<div class="codigo"><code>${comando}</code></div>`;

// `semConta()`: a instalação não tem senha nem Google. `bilhetes` e `codigos`: bilhete.mjs (sem `codigos`, não se cria conta por aqui).
export function criarEntrada({ raiz, publica, env, google, limites, aparelhos, entrar, abrirSessao, versao, semConta, bilhetes, codigos = null, dono }) {
  const noApp = env.BRAIN_SUPERVISOR === 'desktop';
  const lerApp = () => { try { return lerGoogle(raiz); } catch (e) { console.error(`Painel: ${e.message}`); return { app: null, contas: {} }; } };
  // O botão só aparece se ele leva a algum lugar: chave guardada, alguma conta de dono ligada e um endereço que o Google aceite.
  const temGoogle = (origem) => {
    if (!origem) return false;
    const { app, contas } = lerApp();
    if (!app) return false;
    const pessoas = lerPessoas(raiz);
    return Object.keys(contas).some((p) => pessoas[p]?.dono === true);
  };

  // Sem conta não há o que digitar: a página diz de onde se entra.
  const porta = () => (semConta() ? 'entrar-sem-senha.html' : 'entrar.html');
  const comoEntrar = (c) => (noApp
    ? `<h1>Entrar no Revy Agents</h1>${c.deFora ? '<p class="pelo-app">No computador do Revy Agents, crie uma senha em Meu perfil.</p>' : ENTRAR_PELO_APP}`
    : `<h1>Para entrar, rode isto no terminal</h1>${caixaDoComando(COMANDO_ENTRAR)}`);

  // `campos`: o que a pessoa já digitou, por id, para ela não digitar de novo.
  async function mostrar(c, arquivo, status, aviso, campos = {}) {
    c.resposta.setHeader('Content-Type', 'text/html; charset=utf-8');
    const escolhido = new URLSearchParams(c.consulta).get('idioma'), id = idiomaValido(escolhido) ? escolhido : c.idioma();
    if (id === escolhido) c.resposta.setHeader('Set-Cookie', cookieDoIdioma(id, c.publico()));
    const comGoogle = temGoogle(c.origem()), comando = noApp ? null : COMANDOS[env.BRAIN_SUPERVISOR] ?? COMANDOS.servidor;
    const html = (await readFile(resolve(publica, arquivo), 'utf8'))
      .replace('<!--erro-->', () => (aviso ? `<p class="erro" role="alert">${aviso}</p>` : ''))
      .replace('<!--google-->', () => (comGoogle ? `<a class="google" href="${CAMINHO_GOOGLE}">${G}<span>Entrar com Google</span></a>` : ''))
      .replace('<!--ou-->', () => (comGoogle ? '<div class="ou">ou</div>' : ''))
      .replace('<!--comando-->', () => (comando ? caixaDoComando(comando) : '<p class="pelo-app">Abra o Revy Agents pelo aplicativo neste computador.</p>'))
      .replace('<!--como-entrar-->', () => comoEntrar(c));
    const preenchida = Object.entries(campos).reduce((h, [campo, valor]) => h.replace(`<input id="${campo}"`, () => `<input id="${campo}" value="${atributo(valor)}"`), traduzirHtml(id, html));
    const pronta = preenchida.replace(`href="${c.caminho}?idioma=${id}"`, '$& aria-current="true"');
    return c.terminar(status, versao.marcar(pronta, c.caminho));
  }

  const cookieGoogle = (c, valor) => `${COOKIE_GOOGLE}=${valor}; HttpOnly; SameSite=Lax; Path=${CAMINHO_GOOGLE}; Max-Age=${valor ? VALIDADE_MS / 1000 : 0}${c.publico() ? '; Secure' : ''}`;
  // Entrou: a sessão, e a marca de que este navegador é conhecido (limite-entrada.mjs).
  function entrou(c, pessoa, { outros = [], comBilhete = false } = {}) {
    const nova = randomBytes(32).toString('base64url');
    const cookies = [...abrirSessao(nova, pessoa, c.publico(), { comBilhete }), ...outros];
    if (pessoa) cookies.push(`${COOKIE_APARELHO}=${aparelhos.valorDe(pessoa)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${UM_ANO_S}${c.publico() ? '; Secure' : ''}`);
    c.resposta.setHeader('Set-Cookie', cookies);
    return c.ir(303, '/');
  }

  async function comSenha(c) {
    if (!c.permitida()) return c.terminar(403, 'Origem não permitida.');
    const campos = new URLSearchParams(await c.corpo(4096));
    const usuario = perfilDoUsuario(raiz, campos.get('usuario'));
    const regra = limites.entrar(usuario, c.ip(), aparelhos.conhecido(usuario, c.cookie(COOKIE_APARELHO)));
    if (limites.cheio(regra)) return mostrar(c, porta(), 429, MUITAS);
    let quem;
    try { quem = entrar(usuario, campos.get('senha') ?? ''); } catch { return mostrar(c, 'entrar.html', 500, 'O arquivo de senhas do painel está ilegível. Avise quem cuida do painel.'); }
    if (!quem.pessoa && !quem.ok) {
      limites.errou(regra);
      return mostrar(c, porta(), 401, 'Usuário ou senha incorretos.');
    }
    limites.acertou(regra);
    return entrou(c, quem.pessoa);
  }

  // Bilhete e código só andam em POST de uma página nossa: o navegador sempre diz de onde o formulário veio, e sem essa linha não entra.
  const daNossaPagina = (c) => Boolean(c.pedido.headers.origin) && c.permitida();

  async function comBilhete(c) {
    if (!daNossaPagina(c)) return c.terminar(403, 'Origem não permitida.');
    const bilhete = new URLSearchParams(await c.corpo(4096)).get('bilhete');
    // De fora, sem conta, nem o bilhete certo abre: primeiro a conta.
    if (c.deFora && semConta()) return c.ir(303, '/entrar');
    const pessoa = bilhetes.usar(bilhete);
    if (!pessoa) return mostrar({ ...c, caminho: '/entrar', consulta: '' }, porta(), 401, 'Este endereço venceu ou já foi usado. Peça outro.');
    c.fecharSessao();
    return entrou(c, pessoa, { comBilhete: true });
  }

  // Só enquanto não há conta. Do fim da leitura do corpo até a senha no disco nada espera: dois pedidos juntos não criam duas.
  const podeCriar = () => Boolean(codigos) && semConta();
  async function comCodigo(c) {
    if (!daNossaPagina(c)) return c.terminar(403, 'Origem não permitida.');
    const campos = new URLSearchParams(await c.corpo(4096)), regra = limites.codigo(c.ip());
    if (!podeCriar()) return c.terminar(404, 'Página não encontrada.');
    const digitado = { codigo: (campos.get('codigo') ?? '').slice(0, 64), usuario: (campos.get('usuario') ?? '').slice(0, 254) };
    const recusar = (status, texto) => mostrar(c, 'entrar-criar.html', status, texto, digitado);
    if (limites.cheio(regra)) return recusar(429, MUITAS);
    if (!codigos.confere(campos.get('codigo'))) { limites.errou(regra); return recusar(401, 'Este código não vale. Confira ou peça outro.'); }
    const pessoa = dono();
    if (!pessoa) return recusar(503, 'Nenhum dono cadastrado em config/pessoas.json.');
    try { criarConta(raiz, pessoa, { usuario: digitado.usuario, senha: campos.get('senha') ?? '' }); } catch (e) { if (!e.status) throw e; return recusar(e.status, e.message); }
    limites.acertou(regra);
    return entrou(c, pessoa);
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
    return entrou(c, pessoa, { outros: [limpar] });
  }
  const soAceita = (c, metodos) => { c.resposta.setHeader('Allow', metodos); c.terminar(405, 'Método não permitido.'); };
  // true: era daqui e já respondeu.
  return async function tratar(c) {
    if (c.caminho === '/entrar') {
      if (c.leitura) await (c.aberta ? c.ir(302, '/') : c.deFora && c.nomeNosso && podeCriar() ? c.ir(302, '/entrar/criar') : mostrar(c, porta(), 200));
      else if (c.pedido.method === 'POST') await comSenha(c);
      else soAceita(c, 'GET, HEAD, POST');
      return true;
    }
    // Com a sessão aberta também: é assim que se entra de novo. O bilhete vem depois do #, e quem o troca é a página (entrar.js).
    if (c.caminho === '/entrar/bilhete') {
      if (c.leitura) await mostrar({ ...c, caminho: '/entrar', consulta: '' }, 'entrar-bilhete.html', 200);
      else if (c.pedido.method === 'POST') await comBilhete(c);
      else soAceita(c, 'GET, HEAD, POST');
      return true;
    }
    if (c.caminho === '/entrar/criar') {
      if (!podeCriar()) c.terminar(404, 'Página não encontrada.');
      else if (c.leitura) await mostrar(c, 'entrar-criar.html', 200);
      else if (c.pedido.method === 'POST') await comCodigo(c);
      else soAceita(c, 'GET, HEAD, POST');
      return true;
    }
    if (![CAMINHO_GOOGLE, RETORNO_GOOGLE, '/entrar/esqueci'].includes(c.caminho)) return false;
    if (c.pedido.method !== 'GET') { soAceita(c, 'GET'); return true; }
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
