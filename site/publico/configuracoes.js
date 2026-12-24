// Configurações: um assistente, um passo por vez (Claude, DeepSeek, Composio, GitHub e, opcionais, Telegram e WhatsApp),
// e o Resumo em lista depois. Cada passo usa a rota que já existe para aquilo; o que está ligado vem de
// GET /api/configuracoes. Abre pelo menu da pessoa; `#<passo>` abre direto num passo e `#resumo` na lista.
import { tx, txHtml } from './idioma.mjs';
import { LINKS, PASSOS, OBRIGATORIOS, OPCIONAIS, SUGESTOES, pronto as prontoDe, placar, contaNoPlacar, estadoTxt, usadoDe, botSugerido, partesDoGithub } from '/configuracoes-modelo.mjs';
import { ENDERECO_COMPOSIO } from '/composio-passo.mjs';
import { criarLigarApp } from '/ligar-app.mjs';
import { criarWhatsappPessoal } from '/whatsapp-pessoal.mjs';
import { separarConexoes } from '/contas-lista.mjs';
import { montarTelegram, pareado } from '/telegram-conexao.mjs';
import { nomeDoLogin } from '/claude-code.mjs';
import { mostrarAviso } from '/toast.mjs';
import { esperarLoginDoClaude } from '/claude-login-espera.mjs';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let csrf = '';
const sair = () => { location.href = '/entrar'; return new Error(tx('Sessão encerrada.')); };
async function api(rota, corpo) {
  const r = await fetch(rota, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': csrf }, body: JSON.stringify(corpo || {}) });
  if (r.status === 401) throw sair();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.erro || tx('Não deu certo agora. Tente de novo.')), { status: r.status });
  return j;
}
async function ler(rota) {
  const r = await fetch(rota, { cache: 'no-store' });
  if (r.status === 401) throw sair();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.erro || ''), { status: r.status });
  return j;
}

const st = {
  cfg: null, dono: '', erro: '', espera: false, aviso: '',
  dsVia: 'opencode-go', dsTrocar: false, cpTrocar: false, apps: new Set(),
  novaConta: null, novaNome: '', loginUrl: '', entrando: null, renomeando: null,
  gh: 'nada', ghCodigo: '', ghAbriu: false,
  zapLido: false, tgIndisponivel: false,
};
let atual = 0, vista = 'wiz';
const extra = () => ({ telegram: pareado(tg?.estado()) ? 'pareado' : '', whatsapp: zap?.situacao?.() ?? null, apps: st.apps.size });
const pronto = (k) => prontoDe(k, st.cfg ?? {}, extra());
// Passo que não conta (o painel não usa o Claude, ou não há o `gh` aqui) não segura o Continuar.
const feito = (k) => pronto(k) || (OBRIGATORIOS.includes(k) && !contaNoPlacar(k, st.cfg ?? {}));

const ic = { sai: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>' };
const abrir = (url, txt, extraAttr = '') => `<a class="cx-abrir" href="${esc(url)}" target="_blank" rel="noopener noreferrer"${extraAttr}>${txt}${ic.sai}</a>`;
const lista = (itens) => `<ol class="passo-lista">${itens.map((t) => `<li><span>${t}</span></li>`).join('')}</ol>`;
const campo = (id, rotulo, dica, tipo = 'password', valor = '') => `<label class="passo-campo"><span>${rotulo}</span><input id="${id}" type="${tipo}" autocomplete="off" spellcheck="false" placeholder="${esc(dica)}"${valor ? ` value="${esc(valor)}"` : ''}></label>`;
const ok = (txt) => `<p class="cx-ok"><span class="ponto ok"></span>${txt}</p>`;
const espera = (txt) => `<p class="cx-espera"><span class="cx-anel" aria-hidden="true"></span>${txt}</p>`;
const erro = () => (st.erro ? `<p class="cx-erro" role="alert">${esc(st.erro)}</p>` : '');
const btn = (a, txt, cls = 'acao', extraAttr = '') => `<button type="button" class="${cls}" data-a="${a}"${extraAttr}>${txt}</button>`;
const etiqueta = txHtml('<span class="cx-etiqueta">Opcional · pode fazer depois</span>');
// Dentro do app de desktop (modo local): o preparo do Desenvolvedor que só o app faz (baixar o GitHub CLI e o navegador
// dos testes) abre a tela dele. No navegador comum não há a ponte e nada disso aparece.
const noApp = () => Boolean(st.cfg?.desktop && window.revyApp?.prepararDesenvolvedor);
const devNoApp = () => (noApp() ? txHtml`<p class="cx-dica">O navegador que o Desenvolvedor usa para testar as telas se baixa no app.</p><div>${btn('dev-app', tx('Preparar o Desenvolvedor'), 'acao')}</div>` : '');
const avisoOk = () => (st.aviso ? `<p class="cx-aviso-ok" role="status">${esc(st.aviso)}</p>` : '');

const CORPO = {
  claude() {
    const c = st.cfg.claude, h = txHtml('<h2>Claude</h2>');
    if (!c.disponivel) return txHtml`${h}<p class="cx-por">Move o Desenvolvedor e o chat com o Claude.</p><p class="cx-indisponivel">O Claude não está ligado neste painel. Enquanto não estiver, este passo não conta.</p>`;
    if (!c.contas) {
      if (c.logado) return txHtml`${h}<p class="cx-por">Move o Desenvolvedor e o chat com o Claude.</p>${ok(tx('Conta do Claude ligada'))}`;
      return txHtml`${h}<p class="cx-por">Move o Desenvolvedor e o chat com o Claude. Usa a sua assinatura Pro ou Max.</p><p class="cx-indisponivel">${esc(c.dica || tx('Entre no Claude Code pelo terminal: rode claude e depois /login.'))}</p>`;
    }
    const contas = c.contas.map((conta, i) => {
      const logada = conta.estado === 'logado', gasto = usadoDe(conta.uso);
      const nome = st.renomeando === conta.nome
        ? txHtml`<span><input id="nome-${i}" value="${esc(conta.nome)}" maxlength="31" aria-label="Nome da conta"></span>${btn('nome-ok', tx('Salvar'), 'acao', ` data-v="${esc(conta.nome)}" data-i="${i}"`)}`
        : `<b>${esc(nomeDoLogin(conta.nome))}</b>${logada ? (conta.nome === 'pessoal' ? '<span></span>' : btn('renomear', tx('Renomear'), 'acao fantasma', ` data-v="${esc(conta.nome)}"`)) : btn('entrar', tx('Entrar'), 'acao', ` data-v="${esc(conta.nome)}"`)}`;
      const uso = logada
        ? `<span class="cx-uso">${gasto === null ? txHtml('<span>Uso ainda não lido</span>') : txHtml`<span>${gasto}% usado nas 5 horas</span><span class="cx-barra" aria-hidden="true"><i data-p="${gasto}"></i></span>`}</span>`
        : `<span class="cx-uso"><span>${conta.nunca ? tx('Ainda não entrou') : tx('Login expirou')}</span></span>`;
      const login = st.entrando === conta.nome ? `<div class="cx-sub cx-conta-login">${abrir(st.loginUrl, tx('Abrir o login do Claude'))}${lista([tx`Entre na conta "${esc(nomeDoLogin(conta.nome))}" na página que abriu e autorize.`, tx('Se entrou direto, é só esperar: esta tela segue sozinha.')])}${espera(tx('Esperando o login do Claude…'))}${campo('codigo-conta', tx('Se o navegador mostrar um código, cole aqui'), tx('Cole o código'), 'text')}<div class="wpp-acoes">${btn('codigo-ok', tx('Confirmar'), 'primary-button passo-ligar', ` data-v="${esc(conta.nome)}"`)}${btn('entrar-x', tx('Cancelar'), 'acao fantasma')}</div>${erro()}</div>` : '';
      return `<li class="cx-conta-li"><span class="ponto ${logada ? 'ok' : 'falta'}"></span>${nome}${uso}${login}</li>`;
    }).join('');
    let nova = `<div>${btn('nova', tx('+ Adicionar outra conta do Claude'), 'acao cx-mais')}</div>`;
    if (st.novaConta === 'nome') nova = txHtml`<div class="cx-sub">${campo('nome-nova', tx('Nome da conta nova'), 'trabalho', 'text', st.novaNome)}<p class="cx-dica">Minúsculas, números e hífen.</p><div class="wpp-acoes">${btn('nova-login', tx('Abrir o login do Claude'), 'primary-button passo-ligar', st.espera ? ' disabled' : '')}${btn('nova-x', tx('Cancelar'), 'acao fantasma')}</div>${erro()}</div>`;
    if (st.novaConta === 'codigo') nova = txHtml`<div class="cx-sub"><p class="cx-ok"><span class="ponto nada"></span>Conta "${esc(st.novaNome)}"</p>${abrir(st.loginUrl, tx('Abrir o login do Claude de novo'))}${lista([tx('Entre na outra conta do Claude na página que abriu e autorize.'), tx('Se entrou direto, é só esperar: esta tela segue sozinha.')])}${espera(tx('Esperando o login do Claude…'))}${campo('codigo-nova', tx('Se o navegador mostrar um código, cole aqui'), tx('Cole o código'), 'text')}<div class="wpp-acoes">${btn('nova-ok', tx('Confirmar'), 'primary-button passo-ligar', st.espera ? ' disabled' : '')}${btn('nova-x', tx('Cancelar'), 'acao fantasma')}</div>${erro()}</div>`;
    return txHtml`${h}<p class="cx-por">Move o Desenvolvedor e o chat com o Claude.</p><ul class="cx-contas">${contas}</ul>`
      + txHtml`<p class="cx-dica">Dá para ter mais de uma conta. Quando o limite de uma acaba, a outra segue, e em cada card ou conversa você escolhe qual usar.</p>${nova}`;
  },
  deepseek() {
    const via = st.cfg.deepseek.via, og = st.dsVia === 'opencode-go';
    if (via && !st.dsTrocar) return txHtml`<h2>DeepSeek</h2><p class="cx-por">Move a Revy, o Telegram e as rotinas.</p>${ok(tx`Chave ligada · ${via === 'opencode-go' ? tx('OpenCode Go') : tx('DeepSeek direto')}`)}${avisoOk()}<div>${btn('ds-trocar', tx('Trocar a chave'), 'acao')}</div>`;
    return txHtml(`<h2>DeepSeek</h2><p class="cx-por">Move a Revy, o Telegram e as rotinas. Com o Claude ligado, o chat já funciona sem ele; o Telegram e as rotinas, não.</p>`)
      + txHtml`<div class="cx-escolha" role="group" aria-label="Onde você tem o DeepSeek">${[['opencode-go', tx('Assinatura OpenCode Go')], ['deepseek', tx('Direto no DeepSeek')]].map(([v, t]) => `<button type="button" class="pilula" data-a="via" data-v="${v}" aria-pressed="${st.dsVia === v}">${t}</button>`).join('')}</div>`
      + (og ? abrir(LINKS.opencode, tx('Abrir o OpenCode')) + lista([txHtml('Entre ou crie sua conta e assine o <strong>OpenCode Go</strong>.'), txHtml('Copie a sua <strong>chave de API</strong>.'), tx('Cole aqui embaixo.')])
        : abrir(LINKS.deepseek, tx('Abrir o DeepSeek')) + lista([tx('Entre ou crie sua conta e ponha crédito.'), txHtml('Clique em <strong>Create new API key</strong> e copie.'), tx('Cole aqui embaixo.')]))
      + `<form class="passo-form" data-f="deepseek">${campo('chave-ds', og ? tx('Chave do OpenCode Go') : tx('Chave do DeepSeek'), tx('Cole a chave'))}<button class="primary-button passo-ligar" type="submit"${st.espera ? ' disabled' : ''}>${st.espera ? tx('Conferindo…') : tx('Conferir')}</button>${erro()}</form>`
      + (via ? `<div>${btn('ds-manter', tx('Manter a chave atual'), 'acao fantasma')}</div>` : '');
  },
  composio() {
    if (st.cfg.composio.ligada && !st.cpTrocar) return txHtml`<h2>Composio</h2><p class="cx-por">É por ela que a Revy entra nos seus apps.</p>${ok(tx('Composio ligada'))}${avisoOk()}`
      + txHtml('<p class="cx-dica">Quer já ligar alguns apps? Dá para fazer aqui ou depois em <b>Conexões</b>, onde estão todos.</p>')
      + `<ul class="catalogo-grade">${SUGESTOES.map((a) => `<li class="app"><span class="app-chip" data-chip="${a.id}"><img src="/marcas/composio/${a.id}.svg" alt="" loading="lazy" decoding="async"></span><div class="app-txt"><strong>${esc(a.nome)}</strong><span class="app-desc">${esc(a.descricao)}</span></div>${st.apps.has(a.id) ? txHtml('<span class="app-ja">Conectado</span>') : txHtml`<button type="button" class="app-conectar" data-a="app" data-v="${a.id}" aria-label="Conectar ${esc(a.nome)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>Conectar</button>`}</li>`).join('')}</ul>`
      + txHtml`<div class="wpp-acoes"><a class="cx-abrir" href="/conexoes">Ver todos em Conexões</a>${btn('cp-trocar', tx('Trocar a chave'), 'acao fantasma')}</div>`;
    return txHtml('<h2>Ligue a Composio</h2><p class="cx-por">É por ela que a Revy entra nos seus apps. Leva uns minutos, uma vez só.</p>')
      + abrir(LINKS.composio, tx('Abrir a Composio'))
      + lista([tx('Entre ou crie sua conta.'), txHtml('Abra <strong>Settings</strong> e depois <strong>Sessions &amp; API Key</strong>.'), txHtml('Em <strong>API Key</strong>, clique em <strong>Copy</strong>. A chave começa com <code>ck_</code>.'), tx('Cole a chave aqui embaixo.')])
      + `<form class="passo-form" data-f="composio">${campo('chave-composio', tx('Chave da Composio'), 'ck_…')}<button class="primary-button passo-ligar" type="submit"${st.espera ? ' disabled' : ''}>${st.espera ? tx('Conferindo…') : tx('Conferir e ligar')}</button>${erro()}</form>`
      + (st.cfg.composio.ligada ? `<div>${btn('cp-manter', tx('Manter a chave atual'), 'acao fantasma')}</div>` : '');
  },
  // Dois acessos à mesma conta, cada um numa linha com o seu estado e o seu botão (configuracoes-modelo.mjs, partesDoGithub):
  // o `gh` do Desenvolvedor pelo código de aparelho e a conta GitHub da Composio, pelo mesmo diálogo de Conexões.
  github() {
    const g = st.cfg.github, { dev, agentes } = partesDoGithub(st.cfg);
    const linha = (cor, nome, estado, acao = '', abaixo = '', id = '') => `<li class="cx-conta-li cx-gh"${id ? ` id="${id}"` : ''}><span class="ponto ${cor}"></span><b>${nome}</b>${acao || '<span></span>'}<span class="cx-uso"><span>${estado}</span></span>${abaixo}</li>`;
    let devLinha;
    if (dev === 'pronto') devLinha = linha('ok', tx('Desenvolvedor (código)'), g.conta ? tx`Conectado · ${esc(g.conta)}` : tx('Conectado'), '', '', 'gh-dev');
    else if (dev === 'fora') {
      const txt = noApp() ? tx('Falta o GitHub CLI neste computador. O app baixa e entra com você, junto com o navegador dos testes.')
        : st.cfg.desktop ? txHtml('Falta o GitHub CLI neste computador. Abra o app da Revy e use <b>Preparar o Desenvolvedor</b>.')
          : txHtml('Na sua VPS este acesso é pelo terminal: rode <code>gh auth login</code>. Enquanto isso, ele não conta.');
      devLinha = linha('nada', tx('Desenvolvedor (código)'), txt, noApp() ? btn('dev-app', tx('Preparar o Desenvolvedor'), 'acao pri') : '', '', 'gh-dev');
    } else if (st.gh === 'nada') devLinha = linha('falta', tx('Desenvolvedor (código)'), tx('Falta entrar. Sobe o código e abre o PR.'), btn('gh', st.espera ? tx('Pedindo o código…') : tx('Entrar no GitHub'), 'acao pri', st.espera ? ' disabled' : ''), '', 'gh-dev');
    else {
      const codigo = `<div class="cx-sub cx-conta-login"><div class="cx-codigo"><strong>${esc(st.ghCodigo)}</strong>${btn('copiar', tx('Copiar'), 'acao', ` data-v="${esc(st.ghCodigo)}"`)}</div>`
        + abrir(LINKS.github, tx('Abrir github.com/login/device'), ' data-a="gh-abriu"')
        + lista([tx('Cole o código na página do GitHub.'), txHtml('Clique em <strong>Authorize</strong>.')])
        + (st.ghAbriu ? espera(tx('Esperando você autorizar no GitHub… a Revy percebe sozinha.')) : '') + '</div>';
      devLinha = linha('falta', tx('Desenvolvedor (código)'), tx('Copie o código, abra o GitHub e cole lá.'), '', codigo, 'gh-dev');
    }
    const contaAg = g.agentes?.conta ? esc(g.agentes.conta) : '';
    const agLinha = agentes === 'pronto' ? linha('ok', tx('Agentes (ler e comentar)'), contaAg ? tx`Conectado · ${contaAg}` : tx('Conectado'), '', '', 'gh-agentes')
      : agentes === 'falta' ? linha('falta', tx('Agentes (ler e comentar)'), tx('Falta conectar. Lê issues e PRs e comenta, pela Composio.'), btn('gh-agentes', tx('Conectar'), 'acao pri', ` aria-label="${tx('Conectar o GitHub dos agentes')}"`), '', 'gh-agentes')
        : linha('nada', tx('Agentes (ler e comentar)'), tx('Os agentes entram no GitHub pela Composio. Ligue a Composio antes.'), btn('ir:composio', tx('Ligar a Composio'), 'acao'), '', 'gh-agentes');
    const dica = dev === 'pronto' && agentes === 'pronto' ? ''
      : txHtml('<p class="cx-dica">São duas autorizações no GitHub porque cada acesso pode coisas diferentes. Entre com a mesma conta nas duas.</p>');
    const semConta = dev === 'falta' && st.gh === 'nada' ? txHtml`<p class="cx-dica">Não tem conta? Crie grátis em <a href="${LINKS.githubCadastro}" target="_blank" rel="noopener noreferrer">github.com/signup</a>.</p>` : '';
    return txHtml(`<h2>GitHub</h2><p class="cx-por">A mesma conta do GitHub com dois acessos: o Desenvolvedor mexe no código, os outros agentes só leem e comentam.</p>`)
      + txHtml`<ul class="cx-contas" aria-label="Acessos ao GitHub">${devLinha}${agLinha}</ul>${erro()}${dica}${semConta}${dev === 'fora' ? '' : devNoApp()}`;
  },
  // O mesmo componente do Configurar de todo agente (telegram-conexao.mjs), sem a casca de painel (configuracoes.css).
  telegram() {
    const h = txHtml`<h2>Telegram${etiqueta}</h2><p class="cx-por">Fale com a Revy pelo Telegram, num bot só seu.</p>`;
    if (st.tgIndisponivel) return txHtml`${h}<p class="cx-indisponivel">O Telegram não está ligado neste painel.</p>`;
    return `${h}<div id="tg-lugar"></div>`;
  },
  whatsapp() {
    const h = txHtml`<h2>WhatsApp${etiqueta}</h2><p class="cx-por">Conecte o seu número para os agentes que você escolher lerem e responderem as suas conversas.</p>`;
    if (!st.zapLido) return h + espera(tx('Conferindo o WhatsApp…'));
    if (zap.situacao() === null) return txHtml`${h}<p class="cx-indisponivel">O WhatsApp pessoal não está ligado neste painel.</p>`;
    return `${h}<div id="zap-lugar"></div>`;
  },
};

function linhasDoResumo({ comId = false } = {}) {
  const linha = (k, nome, desc) => {
    const conta = !OBRIGATORIOS.includes(k) || contaNoPlacar(k, st.cfg), p = pronto(k);
    const cor = p ? 'ok' : OBRIGATORIOS.includes(k) && conta ? 'falta' : 'nada';
    const contas = k === 'claude' ? (st.cfg.claude.contas ?? []).filter((c) => c.estado === 'logado') : [];
    const sub = contas.length ? `<span class="cx-subcontas">${contas.map((c) => `<span><b>${esc(nomeDoLogin(c.nome))}</b>${usadoDe(c.uso) === null ? '' : tx` · ${usadoDe(c.uso)}% usado`}</span>`).join('')}</span>` : '';
    return `<li${comId ? ` id="l-${k}"` : ''}><span class="ponto ${cor}"></span><span><strong>${nome}</strong><small>${esc(estadoTxt(k, st.cfg, extra()))} · ${desc}</small></span>${btn('ir:' + k, p ? tx('Mudar') : tx('Configurar'), p ? 'acao' : 'acao pri')}${sub}</li>`;
  };
  return linha('claude', tx('Claude'), tx('Desenvolvedor e chat com o Claude')) + linha('deepseek', 'DeepSeek', tx('Revy, Telegram e rotinas'))
    + linha('composio', tx('Composio'), tx('a porta para os seus apps')) + linha('github', 'GitHub', tx('código do Desenvolvedor e leitura dos agentes'))
    + txHtml('<li class="cx-div">Opcionais</li>') + linha('telegram', tx('Telegram'), tx('falar com a Revy pelo celular')) + linha('whatsapp', 'WhatsApp', tx('agentes lendo suas conversas'));
}

// As barras de uso: a largura vai pelo CSSOM (a CSP não deixa atributo style no HTML).
const barras = (raiz) => { for (const i of raiz.querySelectorAll('[data-p]')) i.style.setProperty('--p', `${i.dataset.p}%`); };

// `fundo`: leitura que chegou sozinha (apps, Telegram, WhatsApp). Com alguém digitando no passo, só o placar e a lista mudam.
function pintar({ focar = false, fundo = false } = {}) {
  if (!st.cfg) return;
  const pl = placar(st.cfg);
  $('n-prontos').textContent = pl.prontos; $('n-total').textContent = pl.total;
  $('barra-ok').style.setProperty('--p', `${pl.total ? (pl.prontos / pl.total) * 100 : 100}%`);
  $('opc').textContent = tx`Opcionais: ${OPCIONAIS.filter(pronto).length} de ${OPCIONAIS.length}`;
  $('wiz').hidden = vista !== 'wiz'; $('resumo').hidden = vista !== 'resumo';
  $('sub').textContent = vista === 'wiz' ? tx('Um passo por vez. Dá para pular e voltar quando quiser.') : tx('Tudo o que a Revy usa, numa lista. Mude qualquer coisa quando quiser.');
  if (vista === 'resumo') { $('linhas').innerHTML = linhasDoResumo({ comId: true }); return; }
  $('passos').innerHTML = PASSOS.map(([k, nome, opc], i) => `${opc && !PASSOS[i - 1][2] ? txHtml('<li class="cx-div">Opcionais</li>') : ''}<li><button type="button" data-a="passo" data-i="${i}"${i === atual ? ' aria-current="step"' : ''}><span class="ponto ${k !== 'fim' && pronto(k) ? 'ok' : 'nada'}"></span><span>${nome}${opc ? txHtml('<small>pode fazer depois</small>') : ''}</span></button></li>`).join('');
  const [k] = PASSOS[atual], passo = $('passo');
  if (fundo && passo.contains(document.activeElement) && document.activeElement.matches('input')) return;
  passo.removeAttribute('aria-busy');
  // O que a pessoa já digitou sobrevive à repintura (um clique em outro botão não apaga a chave colada).
  const vals = {}; for (const i of passo.querySelectorAll('input[id]')) vals[i.id] = i.value;
  // Os cartões vivos saem e voltam inteiros: o foco que estava dentro deles volta junto.
  const focoVivo = [zap?.elemento, tg?.el].some((el) => el?.contains(document.activeElement)) ? document.activeElement : null;
  if (zap?.elemento.isConnected) zap.elemento.remove();
  if (tg?.el.isConnected) tg.el.remove();
  let html;
  if (k === 'fim') html = txHtml`<h2>Pronto por agora</h2><p class="cx-por">${pl.prontos === pl.total ? tx('Tudo o que a Revy precisa está ligado.') : tx`Faltam ${pl.total - pl.prontos}. Para conversar, basta o Claude ou o DeepSeek; o resto pode ficar para depois.`}</p><ul class="cx-linhas">${linhasDoResumo()}</ul><div class="cx-pe">${btn('voltar', tx('Voltar'), 'acao fantasma')}${btn('concluir', tx('Concluir'), 'primary-button passo-ligar')}</div>`;
  else {
    const f = feito(k);
    html = CORPO[k]() + `<div class="cx-pe">${atual ? btn('voltar', tx('Voltar'), 'acao fantasma') : ''}${f ? '' : btn('pular', tx('Pular por agora'), 'acao fantasma')}${btn('seguir', tx('Continuar'), 'primary-button passo-ligar', f ? '' : ' disabled')}</div>`;
  }
  passo.innerHTML = html;
  for (const i of passo.querySelectorAll('input[id]')) if (vals[i.id] && !i.value) i.value = vals[i.id];
  barras(passo);
  for (const img of passo.querySelectorAll('[data-chip] img')) img.addEventListener('error', () => { const chip = img.parentElement; chip.classList.add('sem-logo'); chip.textContent = chip.closest('.app').querySelector('strong').textContent.replace(tx('Google '), '').charAt(0); }, { once: true });
  if ($('zap-lugar')) { $('zap-lugar').replaceWith(zap.elemento); zap.elemento.hidden = false; }
  if ($('tg-lugar')) $('tg-lugar').replaceWith(tg.el);
  if (focoVivo?.isConnected) focoVivo.focus({ preventScroll: true });
  if (focar) (passo.querySelector('input:not([type=search])') || passo.querySelector('h2'))?.focus?.();
}

const ir = (i) => {
  atual = Math.max(0, Math.min(PASSOS.length - 1, i)); st.erro = ''; st.aviso = ''; vista = 'wiz';
  const k = PASSOS[atual][0];
  if (location.hash !== `#${k}`) history.replaceState(null, '', `#${k}`);
  pintar();
  const h = $('passo').querySelector('h2'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  $('wiz').scrollIntoView({ block: 'nearest' });
};
const recarregar = async () => { try { st.cfg = await ler('/api/configuracoes'); csrf = st.cfg.csrf ?? csrf; } catch { /* fica o que tinha */ } };
const ocupado = async (fn) => { st.erro = ''; st.espera = true; pintar(); try { await fn(); } catch (e) { st.erro = e.message; } finally { st.espera = false; pintar(); } };

// ---------- Claude ----------
const nomeDaConta = (v) => String(v ?? '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+/, '').slice(0, 31);
// A aba do login abre no clique (o navegador só deixa abrir ali); o endereço chega depois, da rota.
function abaVazia() { const a = window.open('about:blank', '_blank'); if (a) a.opener = null; return a; }
async function comecarLogin(nome, aba) {
  let r;
  try { r = await api('/api/claude-contas/adicionar', { nome }); } catch (e) { aba?.close(); throw e; }
  st.loginUrl = r.url;
  if (aba && r.url) aba.location.href = r.url;
  // Sem a aba vazia (o app de desktop não abre about:blank), o link vai direto: o app manda https ao navegador.
  else if (r.url) window.open(r.url, '_blank', 'noopener');
  if (!st.cfg.claude.contas.some((c) => c.nome === nome)) st.cfg.claude.contas.push({ nome, estado: 'expirou', nunca: true, uso: null });
}
async function confirmarCodigo(nome, codigo) {
  if (!codigo) throw new Error(tx('Cole o código que o Claude mostrou.'));
  await api('/api/claude-contas/codigo', { nome, codigo });
  await recarregar();
}

// O login que termina sozinho (no PC da pessoa o navegador alcança o CLI e não há código): a tela espera e segue.
// Cada login aberto ganha uma vez; cancelar, confirmar o código ou abrir outro login para a espera anterior.
let vezDoLogin = 0;
function esperarSozinho(nome) {
  const vez = ++vezDoLogin;
  const vivo = () => vez === vezDoLogin && (st.entrando === nome || (st.novaConta === 'codigo' && st.novaNome === nome));
  esperarLoginDoClaude({ pedir: api, nome, vivo }).then(async (estado) => {
    if (!estado || !vivo()) return;
    vezDoLogin++;
    if (estado.estado !== 'logado') { st.erro = tx('O login do Claude não terminou. Clique em Entrar de novo.'); return pintar({ fundo: true }); }
    st.entrando = null; if (st.novaNome === nome) st.novaConta = null; st.erro = '';
    await recarregar();
    pintar();
    mostrarAviso(tx('Claude conectado.'));
  });
}

// ---------- GitHub ----------
async function esperarGithub() {
  for (;;) {
    let r;
    try { r = await api('/api/configuracoes/github/esperar', {}); } catch (e) { st.erro = e.message; st.gh = 'nada'; pintar(); return; }
    if (r.estado === 'esperando') continue;
    if (r.estado === 'pronto') { st.gh = 'nada'; st.ghAbriu = false; await recarregar(); pintar(); return; }
    st.gh = 'nada'; st.ghAbriu = false; st.erro = r.erro || tx('O login do GitHub não terminou. Tente de novo.'); pintar(); return;
  }
}

// ---------- Telegram ----------
// Sem bot, o passo já abre no BotFather; o nome sugerido leva o primeiro nome do dono (botSugerido).
const tg = montarTelegram({
  id: 'revy', nomeAgente: tx('Revy'), aviso: mostrarAviso, abrirPassos: true,
  esconder: () => { st.tgIndisponivel = true; pintar({ fundo: true }); },
  aoMudar: () => pintar({ fundo: true }),
  sugestao: (e) => botSugerido({ agente: e.sugestao?.nome || tx('Revy'), dono: st.dono, usuario: e.sugestao?.usuario || '' }),
});

// ---------- apps da Composio ----------
async function lerApps() {
  try {
    const e = await ler('/api/estado');
    const { itens, soApps } = separarConexoes(e.conexoes ?? []);
    st.apps = new Set([...itens.map((f) => f.toolkit), ...soApps.map((f) => f.toolkit ?? f.id)].filter((id) => SUGESTOES.some((s) => s.id === id)));
  } catch { /* sem a lista: os botões seguem como Conectar */ }
  pintar({ fundo: true });
}
const dialogo = $('ligar');
// Ligou um app (a conta GitHub dos agentes também): relê as configurações, que dizem se o GitHub ficou completo.
const ligar = criarLigarApp({ api, aoLigar: async () => { await recarregar(); await lerApps(); }, embutido: true, aoFechar: () => dialogo.close() });
dialogo.append(ligar);
$('fechar-ligar').addEventListener('click', () => dialogo.close());
dialogo.addEventListener('click', (e) => { if (e.target === dialogo) dialogo.close(); });

// ---------- WhatsApp ----------
const zap = criarWhatsappPessoal({ api, aoMudar: () => pintar({ fundo: true }) });

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-a]'); if (!b || !b.closest('main')) return;
  const a = b.dataset.a;
  if (a.startsWith('ir:')) return ir(PASSOS.findIndex(([k]) => k === a.slice(3)));
  switch (a) {
    case 'passo': return ir(+b.dataset.i);
    case 'seguir': case 'pular': return ir(atual + 1);
    case 'voltar': return ir(atual - 1);
    case 'concluir': vista = 'resumo'; history.replaceState(null, '', '#resumo'); break;
    case 'entrar': { const nome = b.dataset.v, aba = abaVazia(); st.entrando = nome; st.novaConta = null; vezDoLogin++; return ocupado(async () => { await comecarLogin(nome, aba); esperarSozinho(nome); }).then(() => $('codigo-conta')?.focus()); }
    case 'entrar-x': st.entrando = null; st.erro = ''; vezDoLogin++; break;
    case 'codigo-ok': { const nome = b.dataset.v, codigo = $('codigo-conta')?.value.trim(); return ocupado(async () => { await confirmarCodigo(nome, codigo); st.entrando = null; }); }
    case 'renomear': st.renomeando = b.dataset.v; pintar(); $(`nome-${st.cfg.claude.contas.findIndex((c) => c.nome === b.dataset.v)}`)?.select(); return;
    case 'nome-ok': { const de = b.dataset.v, para = nomeDaConta($(`nome-${b.dataset.i}`)?.value); return ocupado(async () => { if (para && para !== de) { await api('/api/claude-contas/renomear', { de, para }); await recarregar(); } st.renomeando = null; }); }
    case 'nova': st.novaConta = 'nome'; st.entrando = null; st.erro = ''; pintar(); $('nome-nova')?.focus(); return;
    case 'nova-x': st.novaConta = null; st.erro = ''; vezDoLogin++; break;
    case 'nova-login': {
      const nome = nomeDaConta($('nome-nova')?.value) || 'trabalho';
      if (st.cfg.claude.contas.some((c) => c.nome === nome && c.estado === 'logado')) { st.erro = tx`Já existe uma conta "${nome}". Escolha outro nome.`; break; }
      st.novaNome = nome; const aba = abaVazia();
      return ocupado(async () => { await comecarLogin(nome, aba); st.novaConta = 'codigo'; esperarSozinho(nome); }).then(() => $('codigo-nova')?.focus());
    }
    case 'nova-ok': { const codigo = $('codigo-nova')?.value.trim(); return ocupado(async () => { await confirmarCodigo(st.novaNome, codigo); st.novaConta = null; }); }
    case 'via': st.dsVia = b.dataset.v; st.erro = ''; break;
    case 'ds-trocar': st.dsTrocar = true; st.aviso = ''; st.dsVia = st.cfg.deepseek.via ?? st.dsVia; break;
    case 'ds-manter': st.dsTrocar = false; st.erro = ''; break;
    case 'cp-trocar': st.cpTrocar = true; st.aviso = ''; break;
    case 'cp-manter': st.cpTrocar = false; st.erro = ''; break;
    case 'app': { const app = SUGESTOES.find((s) => s.id === b.dataset.v); if (!app) return; if (!dialogo.open) dialogo.showModal(); ligar.ligar({ ...app, marca: `/marcas/composio/${app.id}.svg` }); return; }
    case 'gh': return ocupado(async () => { const r = await api('/api/configuracoes/github/entrar', {}); st.ghCodigo = r.codigo; st.gh = 'codigo'; esperarGithub(); });
    case 'gh-agentes': if (!dialogo.open) dialogo.showModal(); ligar.ligar({ id: 'github', nome: 'GitHub', marca: '/marcas/composio/github.svg' }); return;
    case 'dev-app': window.revyApp?.prepararDesenvolvedor?.(); return;
    case 'gh-abriu': st.ghAbriu = true; setTimeout(pintar, 0); return; // o link abre a aba; a espera já corre desde o código
    case 'copiar': try { navigator.clipboard.writeText(b.dataset.v).catch(() => {}); } catch { /* sem área de transferência */ } b.textContent = tx('Copiado'); setTimeout(() => { if (b.isConnected) b.textContent = tx('Copiar'); }, 1500); return;
    default: return;
  }
  pintar();
});

document.addEventListener('submit', (e) => {
  const f = e.target.closest('[data-f]'); if (!f) return;
  e.preventDefault();
  const k = f.dataset.f, v = f.querySelector('input')?.value.trim() || '';
  if (!v) { st.erro = tx('Cole a chave antes de conferir.'); return pintar(); }
  if (k === 'deepseek') return ocupado(async () => {
    const r = await api('/api/configuracoes/chave', { provedor: st.dsVia, chave: v });
    st.dsTrocar = false; st.aviso = r.aviso ?? ''; await recarregar();
  });
  if (k === 'composio') return ocupado(async () => {
    const r = await api('/api/composio/ligar', { url: ENDERECO_COMPOSIO, chave: v });
    st.cpTrocar = false; st.aviso = r.aviso ?? ''; await recarregar(); lerApps();
  });
});

// `#resumo` abre a lista; `#<passo>` abre o assistente naquele passo; sem nada, o primeiro obrigatório que falta.
// `?passo=<passo>` (o aviso do sino e o do chat) vale como `#<passo>` e sai do endereço.
function deHash() {
  const pedido = new URLSearchParams(location.search), doLink = pedido.get('passo');
  if (doLink !== null) { pedido.delete('passo'); history.replaceState(null, '', location.pathname + (pedido.size ? `?${pedido}` : '') + (PASSOS.some(([k]) => k === doLink) ? `#${doLink}` : location.hash)); }
  const h = location.hash.slice(1);
  if (h === 'resumo') { vista = 'resumo'; pintar(); return; }
  const i = PASSOS.findIndex(([k]) => k === h);
  if (i >= 0) return ir(i);
  const falta = placar(st.cfg).falta;
  if (!falta) { vista = 'resumo'; pintar(); return; }
  ir(PASSOS.findIndex(([k]) => k === falta));
}
addEventListener('hashchange', deHash);

try {
  const [cfg, perfil] = await Promise.all([ler('/api/configuracoes'), ler('/api/perfil').catch(() => null)]);
  st.cfg = cfg; csrf = cfg.csrf ?? ''; st.dono = perfil?.nome ?? '';
  if (cfg.deepseek?.via) st.dsVia = cfg.deepseek.via;
} catch (e) {
  $('passo').removeAttribute('aria-busy');
  $('passo').innerHTML = `<p class="cx-erro" role="alert">${e.status === 403 ? tx('Só o dono vê as configurações.') : tx('Não consegui ler as configurações. Atualize a página.')}</p>`;
  throw e;
}
deHash();
// O que demora (rede de fora) chega depois e repinta: os apps da Composio, o Telegram e o WhatsApp.
if (st.cfg.composio.ligada) lerApps();
tg.carregar();
zap.atualizar().catch(() => {}).finally(() => { st.zapLido = true; pintar({ fundo: true }); });
// Login feito em outra aba (Claude, apps): ao voltar, lê de novo.
document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible' && st.cfg) { await recarregar(); if (st.cfg.composio.ligada) lerApps(); else pintar({ fundo: true }); } });
