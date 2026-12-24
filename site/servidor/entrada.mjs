// A porta do painel: a página de entrar, a de senha esquecida, a ida e volta do Google, o bilhete (a instalação sem senha, no
// computador da pessoa) e a criação da conta: com código (o servidor) ou na primeira abertura (o computador da pessoa). Tudo aqui
// responde a quem ainda não provou quem é, então nada diz se um usuário existe, qual é o dono ou onde o painel está instalado.
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { criarConta, criarContaComGoogle, deixarParaDepois, perfilDoUsuario } from '../../ops/pessoas/conta.mjs';
import { lerGoogle, ligarGoogle, quemEntraComGoogle } from '../../ops/pessoas/google.mjs';
import { COMANDO as COMANDO_ENTRAR } from '../../ops/docker/entrar.mjs';
import { lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { erro } from '../../ops/comum/util.mjs';
import { CAMINHO_GOOGLE, COOKIE_GOOGLE, PELO_APP, RETORNO_GOOGLE, VALIDADE_MS } from './google-login.mjs';
import { cookieDoIdioma, idiomaValido, traduzirHtml } from './idioma.mjs';

export const COOKIE_APARELHO = 'painel_aparelho';
// A primeira abertura no computador da pessoa (entrar-comecar.html), e a página que ela queria abrir quando a tela apareceu.
export const COMECAR = '/entrar/comecar', PRONTO = `${CAMINHO_GOOGLE}/pronto`;
const COOKIE_DESTINO = 'painel_destino', DESTINO_S = 3600;
export const cookieDoDestino = (caminho, publico) => `${COOKIE_DESTINO}=${caminho}; HttpOnly; SameSite=Lax; Path=/entrar; Max-Age=${caminho ? DESTINO_S : 0}${publico ? '; Secure' : ''}`;
const MUITAS = 'Muitas tentativas. Aguarde um minuto e tente de novo.', SEM_DONO = 'Nenhum dono cadastrado em config/pessoas.json.', SEM_GOOGLE = 'O login com Google não está ligado neste painel.';
const UM_ANO_S = 365 * 86400;
const G = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.600-.2-2.300H12v4.500h6.500a5.500 5.500 0 0 1-2.400 3.600v3h3.900c2.300-2.100 3.500-5.200 3.500-8.800z"/><path fill="#34A853" d="M12 24c3.200 0 6-1.100 8-2.900l-3.900-3c-1.100.7-2.500 1.200-4.100 1.200-3.100 0-5.800-2.100-6.700-5H1.300v3.100A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.300 14.300a7.200 7.200 0 0 1 0-4.600V6.600h-4a12 12 0 0 0 0 10.800l4-3.100z"/><path fill="#EA4335" d="M12 4.800c1.800 0 3.300.6 4.600 1.800L20 3.100A12 12 0 0 0 1.300 6.600l4 3.100c.9-2.900 3.600-4.900 6.700-4.900z"/></svg>';
// Trocar a senha é coisa de quem manda na máquina: o comando muda com o jeito de instalar.
const COMANDOS = { docker: 'docker compose exec revy revy senha', servidor: 'node ops/pessoas/senha.mjs definir USUARIO' };
const atributo = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
// No navegador, onde clicar no app. Dentro do app, o botão (entrar.js).
const ENTRAR_PELO_APP = '<p class="pelo-app">Clique no ícone do Revy Agents perto do relógio e em Abrir no navegador.</p><button type="button" class="acao" id="pelo-app" hidden><span>Entrar</span><span hidden>Entrando…</span></button>';
// O segundo texto é o de dentro do app, enquanto a pessoa está no navegador (entrar.js).
const BOTAO_GOOGLE = `${G}<span>Continuar com Google</span><span hidden>Continue no navegador</span>`;
// O que o app de desktop manda junto quando a ida é pelo navegador do computador (desktop/google.mjs): a porta onde espera a volta e o
// hash do segredo que ficou com ele.
export function pedidoDoApp({ porta, prova } = {}) {
  const n = Number(porta);
  return Number.isInteger(n) && n >= 1024 && n <= 65535 && typeof prova === 'string' && /^[0-9a-f]{64}$/.test(prova) ? { porta: n, prova } : null;
}
const caixaDoComando = (comando) => `<div class="codigo"><code>${comando}</code></div>`;

// `semConta()`: a instalação não tem senha nem Google. `bilhetes` e `codigos`: bilhete.mjs (sem `codigos`, não se cria conta com
// código). `primeiraVez()`: a instalação é no computador da pessoa, não tem conta, e ela ainda não disse se quer uma.
// `exigirRecente(sessao, pessoa)`: lança se a sessão não entrou há pouco. `paginas`: as telas para onde se pode ir depois.
export function criarEntrada({ raiz, publica, env, google, limites, aparelhos, entrar, abrirSessao, versao, semConta, bilhetes, codigos = null, dono, marcaDe = () => null, derrubar = () => {}, primeiraVez = () => false, noComputador = false, exigirRecente = () => {}, paginas = {} }) {
  const noApp = env.BRAIN_SUPERVISOR === 'desktop';
  const contasLigadas = () => { try { return lerGoogle(raiz).contas; } catch (e) { console.error(`Painel: ${e.message}`); return {}; } };
  // O botão só aparece se ele leva a algum lugar. Para criar a conta basta o Google e um endereço para onde ele volte; para entrar,
  // também alguma conta de dono ligada.
  const podeGoogle = (origem) => Boolean(origem && google.config());
  const temGoogle = (origem) => {
    if (!podeGoogle(origem)) return false;
    const pessoas = lerPessoas(raiz);
    return Object.keys(contasLigadas()).some((p) => pessoas[p]?.dono === true);
  };

  // Sem conta não há o que digitar: a página diz de onde se entra.
  const porta = () => (semConta() ? 'entrar-sem-senha.html' : 'entrar.html');
  const comoEntrar = (c) => (noApp
    ? `<h1>Entrar no Revy Agents</h1>${c.deFora ? '<p class="pelo-app">No computador do Revy Agents, crie uma senha em Meu perfil.</p>' : ENTRAR_PELO_APP}`
    : `<h1>Para entrar, rode isto no terminal</h1>${caixaDoComando(COMANDO_ENTRAR)}`);

  // `campos`: o que a pessoa já digitou, por id, para ela não digitar de novo.
  // `indo`: para onde a página leva o navegador. `outros`: cookies que saem junto do idioma.
  async function mostrar(c, arquivo, status, aviso, campos = {}, indo = null, outros = [c.resposta.getHeader('Set-Cookie') ?? []].flat()) {
    c.resposta.setHeader('Content-Type', 'text/html; charset=utf-8');
    const escolhido = new URLSearchParams(c.consulta).get('idioma'), id = idiomaValido(escolhido) ? escolhido : c.idioma();
    if (id === escolhido) c.resposta.setHeader('Set-Cookie', [...outros, cookieDoIdioma(id, c.publico())]);
    const criando = ['entrar-criar.html', 'entrar-comecar.html'].includes(arquivo), comGoogle = (criando ? podeGoogle : temGoogle)(c.origem()), comando = noApp ? null : COMANDOS[env.BRAIN_SUPERVISOR] ?? COMANDOS.servidor;
    const html = (await readFile(resolve(publica, arquivo), 'utf8'))
      .replace('<!--erro-->', () => (aviso ? `<p class="erro" role="alert">${aviso}</p>` : ''))
      // Ao criar a conta a ida é um POST de um formulário à parte: Enter num campo cria com a senha, e não abre o Google.
      .replace('<!--google-->', () => (!comGoogle ? '' : criando ? `<button type="submit" class="google" form="ida">${BOTAO_GOOGLE}</button>` : `<a class="google" href="${CAMINHO_GOOGLE}">${BOTAO_GOOGLE}</a>`))
      .replace('<!--ida-->', () => (comGoogle ? `<form id="ida" method="post" action="${CAMINHO_GOOGLE}" hidden>${arquivo === 'entrar-criar.html' ? '<input type="hidden" name="codigo">' : ''}</form>` : ''))
      .replace('<!--ou-->', () => (comGoogle ? '<div class="ou">ou</div>' : ''))
      .replace('<!--comando-->', () => (comando ? caixaDoComando(comando) : '<p class="pelo-app">Abra o Revy Agents pelo aplicativo neste computador.</p>'))
      .replace('<!--como-entrar-->', () => comoEntrar(c))
      .replace('<!--indo-->', () => (indo ? `<meta http-equiv="refresh" content="0;url=${atributo(indo)}">` : ''));
    const preenchida = Object.entries(campos).reduce((h, [campo, valor]) => h.replace(`<input id="${campo}"`, () => `<input id="${campo}" value="${atributo(valor)}"`), traduzirHtml(id, html));
    const pronta = preenchida.replace(`href="${c.caminho}?idioma=${id}"`, '$& aria-current="true"');
    return c.terminar(status, versao.marcar(pronta, c.caminho));
  }

  const cookieGoogle = (c, valor) => `${COOKIE_GOOGLE}=${valor}; HttpOnly; SameSite=Lax; Path=${CAMINHO_GOOGLE}; Max-Age=${valor ? VALIDADE_MS / 1000 : 0}${c.publico() ? '; Secure' : ''}`;
  // Entrou: a sessão, e a marca de que este navegador é conhecido (limite-entrada.mjs). `provou`: entrou com bilhete ou com o Google.
  function entrou(c, pessoa, { outros = [], provou = false, para = '/' } = {}) {
    const nova = randomBytes(32).toString('base64url');
    const cookies = [...abrirSessao(nova, pessoa, c.publico(), { provou }), ...outros];
    if (pessoa) cookies.push(`${COOKIE_APARELHO}=${aparelhos.valorDe(pessoa)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${UM_ANO_S}${c.publico() ? '; Secure' : ''}`);
    c.resposta.setHeader('Set-Cookie', cookies);
    return c.ir(303, para);
  }
  // Para onde a pessoa ia quando a primeira abertura apareceu. Só telas do painel.
  const destino = (c) => { const d = c.cookie(COOKIE_DESTINO); return Object.hasOwn(paginas, d) ? d : '/'; };
  const semDestino = (c) => cookieDoDestino('', c.publico());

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
    const doApp = bilhetes.usarDoApp(bilhete), pessoa = doApp?.pessoa ?? bilhetes.usar(bilhete);
    if (!pessoa) return mostrar({ ...c, caminho: '/entrar', consulta: '' }, porta(), 401, 'Este endereço venceu ou já foi usado. Peça outro.');
    c.fecharSessao();
    return entrou(c, pessoa, { provou: true, para: doApp?.para ?? '/' });
  }

  // Só enquanto não há conta. Do fim da leitura do corpo até a senha no disco nada espera: dois pedidos juntos não criam duas.
  const podeCriar = () => Boolean(codigos) && semConta();
  // O código certo, ou o motivo de não valer. A conta de tentativas é a mesma para a senha e para o Google.
  function conferirCodigo(c, codigo) {
    const regra = limites.codigo(c.ip());
    if (limites.cheio(regra)) throw erro(429, MUITAS);
    if (!codigos.confere(codigo)) { limites.errou(regra); throw erro(401, 'Este código não vale. Confira ou peça outro.'); }
    return regra;
  }
  async function comCodigo(c) {
    if (!daNossaPagina(c)) return c.terminar(403, 'Origem não permitida.');
    const campos = new URLSearchParams(await c.corpo(4096));
    if (!podeCriar()) return c.terminar(404, 'Página não encontrada.');
    const digitado = { codigo: (campos.get('codigo') ?? '').slice(0, 64), usuario: (campos.get('usuario') ?? '').slice(0, 254) };
    const recusar = (status, texto) => mostrar(c, 'entrar-criar.html', status, texto, digitado);
    try {
      const regra = conferirCodigo(c, campos.get('codigo')), pessoa = dono();
      if (!pessoa) throw erro(503, SEM_DONO);
      criarConta(raiz, pessoa, { usuario: digitado.usuario, senha: campos.get('senha') ?? '' });
      limites.acertou(regra);
      return entrou(c, pessoa);
    } catch (e) { if (!e.status) throw e; return recusar(e.status, e.message); }
  }

  // A primeira abertura no computador da pessoa: quem está aqui já entrou com bilhete. Cria a conta, ou deixa para depois.
  async function naPrimeiraVez(c) {
    if (!daNossaPagina(c)) return c.terminar(403, 'Origem não permitida.');
    const campos = new URLSearchParams(await c.corpo(4096)), usuario = (campos.get('usuario') ?? '').slice(0, 254);
    if (!c.aberta) return c.ir(303, '/entrar');
    if (!noComputador || !semConta()) return c.ir(303, '/');
    if (campos.has('depois')) {
      deixarParaDepois(raiz);
      c.resposta.setHeader('Set-Cookie', semDestino(c));
      return c.ir(303, destino(c));
    }
    const pessoa = c.pessoaDaSessao();
    try {
      exigirRecente(c.sessao, pessoa);
      criarConta(raiz, pessoa, { usuario, senha: campos.get('senha') ?? '' });
    } catch (e) { if (!e.status) throw e; return mostrar(c, 'entrar-comecar.html', e.status, e.message, { usuario }); }
    c.fecharSessao();
    return entrou(c, pessoa, { outros: [semDestino(c)], para: destino(c) });
  }

  // ---- Google ----
  // Uma página nossa que leva o navegador para fora. Um 303 não serve: a CSP do formulário (form-action) vale para onde ele redireciona.
  const levar = (c, url) => mostrar({ ...c, caminho: '/entrar', consulta: '' }, 'entrar-indo.html', 200, null, {}, url);
  function partir(c, ida) {
    const { url, cookie } = google.comecar({ ...ida, volta: c.origem() + RETORNO_GOOGLE, idioma: c.idioma() });
    c.resposta.setHeader('Set-Cookie', cookieGoogle(c, cookie));
    return url;
  }
  // O POST do botão: ao criar a conta (com o código, ou na primeira abertura) e, dentro do app de desktop, também ao entrar.
  async function irAoGoogle(c) {
    const campos = new URLSearchParams(await c.corpo(4096)), app = pedidoDoApp({ porta: campos.get('app_porta'), prova: campos.get('app_prova') });
    const recusar = ({ status, message: texto, codigo }, arquivo) => (app ? c.json(status, { erro: texto, ...(codigo && { codigo }) }) : mostrar({ ...c, caminho: arquivo === 'entrar-criar.html' ? '/entrar/criar' : COMECAR, consulta: '' }, arquivo, status, texto));
    if (!daNossaPagina(c)) return c.terminar(403, 'Origem não permitida.');
    let ida;
    if (campos.has('codigo') && podeGoogle(c.origem()) && podeCriar()) {
      try { limites.acertou(conferirCodigo(c, campos.get('codigo'))); } catch (e) { if (!e.status) throw e; return recusar(e, 'entrar-criar.html'); }
      ida = { intencao: 'criar' };
    } else if (c.aberta && podeGoogle(c.origem()) && noComputador && semConta()) {
      const pessoa = c.pessoaDaSessao();
      try { exigirRecente(c.sessao, pessoa); } catch (e) { if (!e.status) throw e; return recusar(e, 'entrar-comecar.html'); }
      ida = { intencao: 'comecar', pessoa, marca: marcaDe(pessoa), para: destino(c) };
    } else if (temGoogle(c.origem())) ida = { intencao: 'entrar' };
    else return app ? c.json(400, { erro: SEM_GOOGLE }) : c.ir(303, '/entrar');
    if (app) return c.json(200, { ir: enderecoDoPasse(google, c.origem(), { ...ida, app }) });
    return levar(c, partir(c, ida));
  }
  // O navegador do computador, aberto pelo app: troca o passe pelo cookie da ida e segue para o Google.
  async function pelaIdaDoApp(c) {
    if (!daNossaPagina(c)) return c.terminar(403, 'Origem não permitida.');
    const ida = podeGoogle(c.origem()) ? google.abrirPasse(new URLSearchParams(await c.corpo(4096)).get('passe')) : null;
    if (!ida) return mostrar({ ...c, caminho: '/entrar', consulta: '' }, 'entrar-pronto.html', 400, 'Essa entrada venceu. Clique no botão do Google de novo.');
    return levar(c, partir(c, ida));
  }

  // A volta do Google. Ligar a conta e criar a primeira só valem para a mesma pessoa que pediu, ainda com a sessão aberta. Pelo app não há
  // sessão neste navegador: quem disse que era ela foi o passe, que veio na ida.
  const TELA_DE = { entrar: ['entrar.html', '/entrar'], criar: ['entrar-criar.html', '/entrar/criar'], comecar: ['entrar-comecar.html', COMECAR] };
  async function volta(c) {
    const limpar = cookieGoogle(c, '');
    c.resposta.setHeader('Set-Cookie', limpar);
    if (!daNossaPagina(c)) return c.terminar(403, 'Origem não permitida.');
    const campos = new URLSearchParams(await c.corpo(16384)), regra = limites.google(c.ip());
    // `ida`: quando se sabe qual era. Vencida, ou de antes de o painel reiniciar, vale o que a pessoa tem aberto: a tela de onde ela saiu.
    const recusar = (status, texto, ida = {}) => {
      const de = { ...ida, intencao: ida.intencao ?? (c.aberta ? (semConta() ? 'comecar' : 'ligar') : podeCriar() ? 'criar' : 'entrar') };
      const [arquivo, caminho] = de.app ? ['entrar-pronto.html', '/entrar'] : (de.intencao === 'criar' && !podeCriar()) || (de.intencao === 'comecar' && !(c.aberta && semConta())) ? TELA_DE.entrar : TELA_DE[de.intencao] ?? TELA_DE.entrar;
      if (de.intencao === 'ligar' && !de.app) return c.ir(303, `/perfil?google=${status === 409 ? 'ocupada' : de.relogio ? 'relogio' : 'falhou'}`);
      return mostrar({ ...c, caminho, consulta: '' }, arquivo === 'entrar.html' ? porta() : arquivo, status, texto);
    };
    if (!podeGoogle(c.origem())) return recusar(400, SEM_GOOGLE);
    if (limites.cheio(regra)) return recusar(429, MUITAS);
    let r;
    try { r = await google.terminar({ volta: c.origem() + RETORNO_GOOGLE, cookie: c.cookie(COOKIE_GOOGLE), estado: campos.get('estado'), idToken: campos.get('id_token'), falha: campos.get('erro') }); }
    catch (e) {
      if (!e.status) throw e;
      if (e.motivo) { limites.errou(regra); console.error(`Painel: a volta do Google falhou: ${e.motivo}`); }
      return recusar(e.status, e.message, e);
    }
    const { intencao, app, conta } = r;
    const noApp = (resto) => levar(c, `http://127.0.0.1:${app.porta}/${app.prova}?${new URLSearchParams(resto)}`);
    if (!conta) return app ? noApp({ erro: 'cancelou' }) : c.ir(303, intencao === 'ligar' ? '/perfil' : TELA_DE[intencao][1]);
    let pessoa, para = '/';
    // Da conferência até o disco nada espera: de duas voltas juntas, só uma cria a conta.
    try {
      // Pelo app não há sessão aqui para conferir: a marca diz se a senha segue a mesma de quando a pessoa pediu.
      if (['ligar', 'comecar'].includes(intencao) && (app ? r.marca !== marcaDe(r.pessoa) : !c.aberta || c.pessoaDaSessao() !== r.pessoa)) throw erro(403, 'Entre de novo e tente outra vez.');
      if (intencao === 'ligar') { pessoa = r.pessoa; ligarGoogle(raiz, pessoa, conta); para = '/perfil?google=ligado'; }
      else if (intencao === 'comecar') { pessoa = r.pessoa; criarContaComGoogle(raiz, pessoa, conta); para = r.para; }
      else if (intencao === 'criar') { pessoa = dono(); if (!pessoa) throw erro(503, SEM_DONO); criarContaComGoogle(raiz, pessoa, conta); }
      else { pessoa = quemEntraComGoogle(raiz, conta.sub); if (!pessoa) throw erro(403, 'Essa conta do Google não abre este painel.'); }
    } catch (e) { if (!e.status) throw e; return recusar(e.status, e.message, r); }
    // Como na conta com senha: o que estava aberto antes de haver conta não segue valendo.
    if (['criar', 'comecar'].includes(intencao)) derrubar(pessoa);
    if (app) return noApp({ bilhete: bilhetes.novoDoApp({ pessoa, prova: app.prova, para }) });
    if (intencao === 'ligar') return c.ir(303, para);
    c.fecharSessao();
    return entrou(c, pessoa, { outros: [limpar, semDestino(c)], provou: true, para });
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
    if (c.caminho === COMECAR) {
      if (c.leitura) await (!c.aberta ? c.ir(302, '/entrar') : primeiraVez() ? mostrar(c, 'entrar-comecar.html', 200) : c.ir(302, '/'));
      else if (c.pedido.method === 'POST') await naPrimeiraVez(c);
      else soAceita(c, 'GET, HEAD, POST');
      return true;
    }
    // A volta e a ida pelo app chegam com o que importa depois do #: a página (entrar.js) o lê, limpa o endereço e o manda por POST.
    if (c.caminho === RETORNO_GOOGLE || c.caminho === PELO_APP) {
      if (c.leitura) await mostrar({ ...c, caminho: '/entrar', consulta: '' }, 'entrar-google.html', 200);
      else if (c.pedido.method === 'POST') await (c.caminho === PELO_APP ? pelaIdaDoApp : volta)(c);
      else soAceita(c, 'GET, HEAD, POST');
      return true;
    }
    if (c.caminho === CAMINHO_GOOGLE && c.pedido.method === 'POST') { await irAoGoogle(c); return true; }
    if (![CAMINHO_GOOGLE, PRONTO, '/entrar/esqueci'].includes(c.caminho)) return false;
    if (!c.leitura) { soAceita(c, c.caminho === CAMINHO_GOOGLE ? 'GET, HEAD, POST' : 'GET, HEAD'); return true; }
    if (c.caminho === PRONTO) { await mostrar({ ...c, caminho: '/entrar', consulta: '' }, 'entrar-pronto.html', 200); return true; }
    if (c.aberta) { c.ir(302, '/'); return true; }
    if (c.caminho === '/entrar/esqueci') { await mostrar(c, 'entrar-esqueci.html', 200); return true; }
    if (!temGoogle(c.origem())) { c.ir(302, '/entrar'); return true; }
    c.ir(302, partir(c, { intencao: 'entrar' }));
    return true;
  };
}
// O endereço que o app abre no navegador do computador. O passe vai depois do #: não chega a registro nenhum.
const enderecoDoPasse = (google, origem, ida) => `${origem}${PELO_APP}#passe=${google.passe(ida)}`;
// Começar a ligar a conta, de dentro do painel (Meu perfil): o endereço do Google e o cookie da volta. Pelo app, o endereço do passe.
export function comecarALigar({ google, origem, pessoa, marca, publico, idioma, app = null }) {
  if (app) return { ir: enderecoDoPasse(google, origem, { intencao: 'ligar', pessoa, marca, app }) };
  const { url, cookie } = google.comecar({ volta: origem + RETORNO_GOOGLE, idioma, intencao: 'ligar', pessoa });
  return { url, cookie: `${COOKIE_GOOGLE}=${cookie}; HttpOnly; SameSite=Lax; Path=${CAMINHO_GOOGLE}; Max-Age=${VALIDADE_MS / 1000}${publico ? '; Secure' : ''}` };
}
