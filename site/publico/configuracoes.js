// Configurações: um assistente, um passo por vez (Claude, DeepSeek, Composio, GitHub e, opcionais, Telegram e WhatsApp),
// e o Resumo em lista depois. Cada passo usa a rota que já existe para aquilo; o que está ligado vem de
// GET /api/configuracoes. Abre pelo menu da pessoa; `#<passo>` abre direto num passo e `#resumo` na lista.
import { LINKS, PASSOS, OBRIGATORIOS, OPCIONAIS, SUGESTOES, pronto as prontoDe, placar, contaNoPlacar, estadoTxt, livreDe, botSugerido } from '/configuracoes-modelo.mjs';
import { ENDERECO_COMPOSIO } from '/composio-passo.mjs';
import { criarLigarApp } from '/ligar-app.mjs';
import { criarWhatsappPessoal } from '/whatsapp-pessoal.mjs';
import { separarConexoes } from '/contas-lista.mjs';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let csrf = '';
const sair = () => { location.href = '/entrar'; return new Error('Sessão encerrada.'); };
async function api(rota, corpo) {
  const r = await fetch(rota, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': csrf }, body: JSON.stringify(corpo || {}) });
  if (r.status === 401) throw sair();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.erro || 'Não deu certo agora. Tente de novo.'), { status: r.status });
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
  zapLido: false, tg: null, tgFase: 'nada', tgBot: '', tgLink: '', tgAbriu: false,
};
let atual = 0, vista = 'wiz';
const tgPareado = () => Boolean(st.tg?.configurado && st.tg.conectado === true && st.tg.falta !== 'pessoa');
const extra = () => ({ telegram: tgPareado() ? 'pareado' : '', whatsapp: zap?.situacao?.() ?? null, apps: st.apps.size });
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
const etiqueta = '<span class="cx-etiqueta">Opcional · pode fazer depois</span>';
const avisoOk = () => (st.aviso ? `<p class="cx-aviso-ok" role="status">${esc(st.aviso)}</p>` : '');

const CORPO = {
  claude() {
    const c = st.cfg.claude, h = '<h2>Claude</h2>';
    if (!c.disponivel) return `${h}<p class="cx-por">Move o Desenvolvedor e o chat com o Claude.</p><p class="cx-indisponivel">O Claude não está ligado neste painel. Enquanto não estiver, este passo não conta.</p>`;
    if (!c.contas) {
      if (c.logado) return `${h}<p class="cx-por">Move o Desenvolvedor e o chat com o Claude.</p>${ok('Conta do Claude ligada')}`;
      return `${h}<p class="cx-por">Move o Desenvolvedor e o chat com o Claude. Usa a sua assinatura Pro ou Max.</p><p class="cx-indisponivel">${esc(c.dica || 'Entre no Claude Code pelo terminal: rode claude e depois /login.')}</p>`;
    }
    const contas = c.contas.map((conta, i) => {
      const logada = conta.estado === 'logado', livre = livreDe(conta.uso);
      const nome = st.renomeando === conta.nome
        ? `<span><input id="nome-${i}" value="${esc(conta.nome)}" maxlength="31" aria-label="Nome da conta"></span>${btn('nome-ok', 'Salvar', 'acao', ` data-v="${esc(conta.nome)}" data-i="${i}"`)}`
        : `<b>${esc(conta.nome)}</b>${logada ? (conta.nome === 'pessoal' ? '<span></span>' : btn('renomear', 'Renomear', 'acao fantasma', ` data-v="${esc(conta.nome)}"`)) : btn('entrar', 'Entrar', 'acao', ` data-v="${esc(conta.nome)}"`)}`;
      const uso = logada
        ? `<span class="cx-uso">${livre === null ? '<span>Uso ainda não lido</span>' : `<span>${livre}% livre nas 5 horas</span><span class="cx-barra" aria-hidden="true"><i data-p="${livre}"></i></span>`}</span>`
        : '<span class="cx-uso"><span>Login expirou</span></span>';
      const login = st.entrando === conta.nome ? `<div class="cx-sub cx-conta-login">${abrir(st.loginUrl, 'Abrir o login do Claude')}${lista([`Entre na conta "${esc(conta.nome)}" na página que abriu.`, 'Copie o código que o Claude mostrar e cole aqui.'])}${campo('codigo-conta', 'Código do Claude', 'Cole o código', 'text')}<div class="wpp-acoes">${btn('codigo-ok', 'Confirmar', 'primary-button passo-ligar', ` data-v="${esc(conta.nome)}"`)}${btn('entrar-x', 'Cancelar', 'acao fantasma')}</div>${erro()}</div>` : '';
      return `<li class="cx-conta-li"><span class="ponto ${logada ? 'ok' : 'falta'}"></span>${nome}${uso}${login}</li>`;
    }).join('');
    let nova = `<div>${btn('nova', '+ Adicionar outra conta do Claude', 'acao cx-mais')}</div>`;
    if (st.novaConta === 'nome') nova = `<div class="cx-sub">${campo('nome-nova', 'Nome da conta nova', 'trabalho', 'text', st.novaNome)}<p class="cx-dica">Minúsculas, números e hífen.</p><div class="wpp-acoes">${btn('nova-login', 'Abrir o login do Claude', 'primary-button passo-ligar', st.espera ? ' disabled' : '')}${btn('nova-x', 'Cancelar', 'acao fantasma')}</div>${erro()}</div>`;
    if (st.novaConta === 'codigo') nova = `<div class="cx-sub"><p class="cx-ok"><span class="ponto nada"></span>Conta "${esc(st.novaNome)}"</p>${abrir(st.loginUrl, 'Abrir o login do Claude de novo')}${lista(['Entre na outra conta do Claude na página que abriu.', 'Copie o código que o Claude mostrar e cole aqui.'])}${campo('codigo-nova', 'Código do Claude', 'Cole o código', 'text')}<div class="wpp-acoes">${btn('nova-ok', 'Confirmar', 'primary-button passo-ligar', st.espera ? ' disabled' : '')}${btn('nova-x', 'Cancelar', 'acao fantasma')}</div>${erro()}</div>`;
    return `${h}<p class="cx-por">Move o Desenvolvedor e o chat com o Claude.</p><ul class="cx-contas">${contas}</ul>`
      + `<p class="cx-dica">Dá para ter mais de uma conta. Quando o limite de uma acaba, a outra segue, e em cada card ou conversa você escolhe qual usar.</p>${nova}`;
  },
  deepseek() {
    const via = st.cfg.deepseek.via, og = st.dsVia === 'opencode-go';
    if (via && !st.dsTrocar) return `<h2>DeepSeek</h2><p class="cx-por">Move a Revy, o Telegram e as rotinas.</p>${ok(`Chave ligada · ${via === 'opencode-go' ? 'OpenCode Go' : 'DeepSeek direto'}`)}${avisoOk()}<div>${btn('ds-trocar', 'Trocar a chave', 'acao')}</div>`;
    return `<h2>DeepSeek</h2><p class="cx-por">Move a Revy, o Telegram e as rotinas. Sem ele, a Revy não responde.</p>`
      + `<div class="cx-escolha" role="group" aria-label="Onde você tem o DeepSeek">${[['opencode-go', 'Assinatura OpenCode Go'], ['deepseek', 'Direto no DeepSeek']].map(([v, t]) => `<button type="button" class="pilula" data-a="via" data-v="${v}" aria-pressed="${st.dsVia === v}">${t}</button>`).join('')}</div>`
      + (og ? abrir(LINKS.opencode, 'Abrir o OpenCode') + lista(['Entre ou crie sua conta e assine o <strong>OpenCode Go</strong>.', 'Copie a sua <strong>chave de API</strong>.', 'Cole aqui embaixo.'])
        : abrir(LINKS.deepseek, 'Abrir o DeepSeek') + lista(['Entre ou crie sua conta e ponha crédito.', 'Clique em <strong>Create new API key</strong> e copie.', 'Cole aqui embaixo.']))
      + `<form class="passo-form" data-f="deepseek">${campo('chave-ds', og ? 'Chave do OpenCode Go' : 'Chave do DeepSeek', 'Cole a chave')}<button class="primary-button passo-ligar" type="submit"${st.espera ? ' disabled' : ''}>${st.espera ? 'Conferindo…' : 'Conferir'}</button>${erro()}</form>`
      + (via ? `<div>${btn('ds-manter', 'Manter a chave atual', 'acao fantasma')}</div>` : '');
  },
  composio() {
    if (st.cfg.composio.ligada && !st.cpTrocar) return `<h2>Composio</h2><p class="cx-por">É por ela que a Revy entra nos seus apps.</p>${ok('Composio ligada')}${avisoOk()}`
      + '<p class="cx-dica">Quer já ligar alguns apps? Dá para fazer aqui ou depois em <b>Conexões</b>, onde estão todos.</p>'
      + `<ul class="catalogo-grade">${SUGESTOES.map((a) => `<li class="app"><span class="app-chip" data-chip="${a.id}"><img src="/marcas/composio/${a.id}.svg" alt="" loading="lazy" decoding="async"></span><div class="app-txt"><strong>${esc(a.nome)}</strong><span class="app-desc">${esc(a.descricao)}</span></div>${st.apps.has(a.id) ? '<span class="app-ja">Conectado</span>' : `<button type="button" class="app-conectar" data-a="app" data-v="${a.id}" aria-label="Conectar ${esc(a.nome)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>Conectar</button>`}</li>`).join('')}</ul>`
      + `<div class="wpp-acoes"><a class="cx-abrir" href="/conexoes">Ver todos em Conexões</a>${btn('cp-trocar', 'Trocar a chave', 'acao fantasma')}</div>`;
    return '<h2>Ligue a Composio</h2><p class="cx-por">É por ela que a Revy entra nos seus apps. Leva uns minutos, uma vez só.</p>'
      + abrir(LINKS.composio, 'Abrir a Composio')
      + lista(['Entre ou crie sua conta.', 'Abra <strong>Settings</strong> e depois <strong>Sessions &amp; API Key</strong>.', 'Em <strong>API Key</strong>, clique em <strong>Copy</strong>. A chave começa com <code>ck_</code>.', 'Cole a chave aqui embaixo.'])
      + `<form class="passo-form" data-f="composio">${campo('chave-composio', 'Chave da Composio', 'ck_…')}<button class="primary-button passo-ligar" type="submit"${st.espera ? ' disabled' : ''}>${st.espera ? 'Conferindo…' : 'Conferir e ligar'}</button>${erro()}</form>`
      + (st.cfg.composio.ligada ? `<div>${btn('cp-manter', 'Manter a chave atual', 'acao fantasma')}</div>` : '');
  },
  github() {
    const g = st.cfg.github;
    if (g.logado) return `<h2>GitHub</h2><p class="cx-por">Onde o Desenvolvedor entrega o código.</p>${ok(g.conta ? `Conectado · ${esc(g.conta)}` : 'Conectado')}`;
    if (!g.gh) return `<h2>GitHub</h2><p class="cx-por">Onde o Desenvolvedor entrega o código.</p><p class="cx-indisponivel">${st.cfg.desktop ? 'Falta o GitHub CLI neste computador. Abra o app da Revy e use <b>Preparar o Desenvolvedor</b>.' : 'Na sua VPS o GitHub é configurado pelo terminal: rode <code>gh auth login</code>.'} Enquanto isso, este passo não conta.</p>`;
    if (st.gh === 'nada') return `<h2>GitHub</h2><p class="cx-por">Onde o Desenvolvedor entrega o código. Você entra com a sua conta, sem senha nem token.</p><div>${btn('gh', st.espera ? 'Pedindo o código…' : 'Entrar no GitHub', 'primary-button passo-ligar', st.espera ? ' disabled' : '')}</div>${erro()}<p class="cx-dica">Não tem conta? Crie grátis em <a href="${LINKS.githubCadastro}" target="_blank" rel="noopener noreferrer">github.com/signup</a>.</p>`;
    return '<h2>GitHub</h2><p class="cx-por">Copie o código, abra o GitHub e cole lá.</p>'
      + `<div class="cx-codigo"><strong>${esc(st.ghCodigo)}</strong>${btn('copiar', 'Copiar', 'acao', ` data-v="${esc(st.ghCodigo)}"`)}</div>`
      + abrir(LINKS.github, 'Abrir github.com/login/device', ' data-a="gh-abriu"')
      + lista(['Cole o código na página do GitHub.', 'Clique em <strong>Authorize</strong>.'])
      + (st.ghAbriu ? espera('Esperando você autorizar no GitHub… a Revy percebe sozinha.') : '') + erro();
  },
  telegram() {
    const h = `<h2>Telegram${etiqueta}</h2><p class="cx-por">Fale com a Revy pelo Telegram, num bot só seu.</p>`;
    if (!st.tg) return h + espera('Conferindo o Telegram…');
    if (st.tg.indisponivel) return `${h}<p class="cx-indisponivel">O Telegram não está ligado neste painel.</p>`;
    if (st.tg.falhou) return `${h}<p class="cx-indisponivel">Não consegui ler o Telegram agora.</p><div>${btn('tg-reler', 'Tentar de novo', 'acao')}</div>`;
    const bot = st.tg.bot?.usuario || st.tgBot;
    if (tgPareado()) return h + ok(`Pareado com você · @${esc(bot)}`);
    // Bot ligado, falta a conta do dono: o link de pareamento que já existe.
    if (st.tg.configurado && st.tgFase === 'nada') return h + ok(bot ? `Bot @${esc(bot)} ligado` : 'Bot ligado') + `<div>${btn('tg-parear', st.espera ? 'Preparando…' : 'Abrir meu bot', 'primary-button passo-ligar', st.espera ? ' disabled' : '')}</div><p class="cx-dica">Falta ligar a sua conta: no Telegram, toque em <b>Iniciar</b>.</p>${erro()}`;
    if (st.tgFase === 'achado') return h + ok(`Bot @${esc(bot)} encontrado`)
      + abrir(st.tgLink, 'Abrir meu bot', ' data-a="tg-abriu"')
      + '<p class="cx-dica">No Telegram, toque em <b>Iniciar</b>. A Revy reconhece você sozinha.</p>'
      + (st.tgAbriu ? espera('Esperando você tocar em Iniciar…') : '') + erro();
    const sug = botSugerido({ agente: st.tg.sugestao?.nome || 'Revy', dono: st.dono, usuario: st.tg.sugestao?.usuario || '' });
    const copia = (rot, v) => `<li><span>${rot}</span><code>${esc(v)}</code>${btn('copiar', 'Copiar', 'acao', ` data-v="${esc(v)}"`)}</li>`;
    const fim = st.tgFase === 'conferindo' ? espera('Conferindo o token… a Revy reinicia por alguns segundos.')
      : `<form class="passo-form" data-f="telegram">${campo('token-tg', 'Token que o BotFather mandou', '123456789:AA…', 'text')}${erro()}</form>`;
    return h + abrir(LINKS.botfather, 'Abrir o BotFather')
      + '<p class="cx-dica">Mande estas três mensagens para ele, uma de cada vez:</p>'
      + `<ul class="cx-copias">${copia('1', '/newbot')}${copia('2 · nome', sug.nome)}${sug.usuario ? copia('3 · usuário', sug.usuario) : ''}</ul>` + fim;
  },
  whatsapp() {
    const h = `<h2>WhatsApp${etiqueta}</h2><p class="cx-por">Conecte o seu número para os agentes que você escolher lerem e responderem as suas conversas.</p>`;
    if (!st.zapLido) return h + espera('Conferindo o WhatsApp…');
    if (zap.situacao() === null) return `${h}<p class="cx-indisponivel">O WhatsApp pessoal não está ligado neste painel.</p>`;
    return `${h}<div id="zap-lugar"></div>`;
  },
};

function linhasDoResumo({ comId = false } = {}) {
  const linha = (k, nome, desc) => {
    const conta = !OBRIGATORIOS.includes(k) || contaNoPlacar(k, st.cfg), p = pronto(k);
    const cor = p ? 'ok' : OBRIGATORIOS.includes(k) && conta ? 'falta' : 'nada';
    const contas = k === 'claude' ? (st.cfg.claude.contas ?? []).filter((c) => c.estado === 'logado') : [];
    const sub = contas.length ? `<span class="cx-subcontas">${contas.map((c) => `<span><b>${esc(c.nome)}</b>${livreDe(c.uso) === null ? '' : ` · ${livreDe(c.uso)}% livre`}</span>`).join('')}</span>` : '';
    return `<li${comId ? ` id="l-${k}"` : ''}><span class="ponto ${cor}"></span><span><strong>${nome}</strong><small>${esc(estadoTxt(k, st.cfg, extra()))} · ${desc}</small></span>${btn('ir:' + k, p ? 'Mudar' : 'Configurar', p ? 'acao' : 'acao pri')}${sub}</li>`;
  };
  return linha('claude', 'Claude', 'Desenvolvedor e chat com o Claude') + linha('deepseek', 'DeepSeek', 'Revy, Telegram e rotinas')
    + linha('composio', 'Composio', 'a porta para os seus apps') + linha('github', 'GitHub', 'onde o Desenvolvedor entrega o código')
    + '<li class="cx-div">Opcionais</li>' + linha('telegram', 'Telegram', 'falar com a Revy pelo celular') + linha('whatsapp', 'WhatsApp', 'agentes lendo suas conversas');
}

// As barras de uso: a largura vai pelo CSSOM (a CSP não deixa atributo style no HTML).
const barras = (raiz) => { for (const i of raiz.querySelectorAll('[data-p]')) i.style.setProperty('--p', `${i.dataset.p}%`); };

// `fundo`: leitura que chegou sozinha (apps, Telegram, WhatsApp). Com alguém digitando no passo, só o placar e a lista mudam.
function pintar({ focar = false, fundo = false } = {}) {
  if (!st.cfg) return;
  const pl = placar(st.cfg);
  $('n-prontos').textContent = pl.prontos; $('n-total').textContent = pl.total;
  $('barra-ok').style.setProperty('--p', `${pl.total ? (pl.prontos / pl.total) * 100 : 100}%`);
  $('opc').textContent = `Opcionais: ${OPCIONAIS.filter(pronto).length} de ${OPCIONAIS.length}`;
  $('wiz').hidden = vista !== 'wiz'; $('resumo').hidden = vista !== 'resumo';
  $('sub').textContent = vista === 'wiz' ? 'Um passo por vez. Dá para pular e voltar quando quiser.' : 'Tudo o que a Revy usa, numa lista. Mude qualquer coisa quando quiser.';
  if (vista === 'resumo') { $('linhas').innerHTML = linhasDoResumo({ comId: true }); return; }
  $('passos').innerHTML = PASSOS.map(([k, nome, opc], i) => `${opc && !PASSOS[i - 1][2] ? '<li class="cx-div">Opcionais</li>' : ''}<li><button type="button" data-a="passo" data-i="${i}"${i === atual ? ' aria-current="step"' : ''}><span class="ponto ${k !== 'fim' && pronto(k) ? 'ok' : 'nada'}"></span><span>${nome}${opc ? '<small>pode fazer depois</small>' : ''}</span></button></li>`).join('');
  const [k] = PASSOS[atual], passo = $('passo');
  if (fundo && passo.contains(document.activeElement) && document.activeElement.matches('input')) return;
  passo.removeAttribute('aria-busy');
  // O que a pessoa já digitou sobrevive à repintura (um clique em outro botão não apaga a chave colada).
  const vals = {}; for (const i of passo.querySelectorAll('input[id]')) vals[i.id] = i.value;
  if (zap?.elemento.isConnected) zap.elemento.remove();
  let html;
  if (k === 'fim') html = `<h2>Pronto por agora</h2><p class="cx-por">${pl.prontos === pl.total ? 'Tudo o que a Revy precisa está ligado.' : `Faltam ${pl.total - pl.prontos} dos obrigatórios. Dá para voltar a qualquer passo.`}</p><ul class="cx-linhas">${linhasDoResumo()}</ul><div class="cx-pe">${btn('voltar', 'Voltar', 'acao fantasma')}${btn('concluir', 'Concluir', 'primary-button passo-ligar')}</div>`;
  else {
    const f = feito(k);
    html = CORPO[k]() + `<div class="cx-pe">${atual ? btn('voltar', 'Voltar', 'acao fantasma') : ''}${f ? '' : btn('pular', 'Pular por agora', 'acao fantasma')}${btn('seguir', 'Continuar', 'primary-button passo-ligar', f ? '' : ' disabled')}</div>`;
  }
  passo.innerHTML = html;
  for (const i of passo.querySelectorAll('input[id]')) if (vals[i.id] && !i.value) i.value = vals[i.id];
  barras(passo);
  for (const img of passo.querySelectorAll('[data-chip] img')) img.addEventListener('error', () => { const chip = img.parentElement; chip.classList.add('sem-logo'); chip.textContent = chip.closest('.app').querySelector('strong').textContent.replace('Google ', '').charAt(0); }, { once: true });
  if ($('zap-lugar')) { $('zap-lugar').replaceWith(zap.elemento); zap.elemento.hidden = false; }
  if (focar) (passo.querySelector('input:not([type=search])') || passo.querySelector('h2'))?.focus?.();
}

const ir = (i) => {
  atual = Math.max(0, Math.min(PASSOS.length - 1, i)); st.erro = ''; st.aviso = ''; vista = 'wiz';
  const k = PASSOS[atual][0];
  if (location.hash !== `#${k}`) history.replaceState(null, '', `#${k}`);
  pintar();
  const h = $('passo').querySelector('h2'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  $('wiz').scrollIntoView({ block: 'nearest' });
  if (k === 'telegram' && !st.tg) lerTelegram();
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
  if (!st.cfg.claude.contas.some((c) => c.nome === nome)) st.cfg.claude.contas.push({ nome, estado: 'expirou', uso: null });
}
async function confirmarCodigo(nome, codigo) {
  if (!codigo) throw new Error('Cole o código que o Claude mostrou.');
  await api('/api/claude-contas/codigo', { nome, codigo });
  await recarregar();
}

// ---------- GitHub ----------
async function esperarGithub() {
  for (;;) {
    let r;
    try { r = await api('/api/configuracoes/github/esperar', {}); } catch (e) { st.erro = e.message; st.gh = 'nada'; pintar(); return; }
    if (r.estado === 'esperando') continue;
    if (r.estado === 'pronto') { st.gh = 'nada'; st.ghAbriu = false; await recarregar(); pintar(); return; }
    st.gh = 'nada'; st.ghAbriu = false; st.erro = r.erro || 'O login do GitHub não terminou. Tente de novo.'; pintar(); return;
  }
}

// ---------- Telegram ----------
async function lerTelegram() {
  try { st.tg = await ler('/api/agentes/telegram?id=revy'); csrf = st.tg.csrf ?? csrf; }
  catch (e) { st.tg = e.status === 409 || e.status === 404 ? { indisponivel: true } : { falhou: true }; }
  pintar({ fundo: true });
}
async function parear() {
  const r = await api('/api/agentes/telegram/parear', { id: 'revy' });
  st.tgLink = r.link; st.tgBot = /t\.me\/([A-Za-z0-9_]+)/.exec(r.link ?? '')?.[1] ?? st.tgBot; st.tgFase = 'achado';
  esperarPareamento();
}
async function esperarPareamento() {
  for (;;) {
    let r;
    try { r = await api('/api/agentes/telegram/parear/esperar', { id: 'revy' }); } catch (e) { st.erro = e.message; pintar(); return; }
    if (r.estado === 'pronto') { st.tgFase = 'nada'; st.tgAbriu = false; await lerTelegram(); return; }
    if (r.estado === 'expirou') { st.tgFase = 'nada'; st.tgAbriu = false; st.erro = 'O link venceu. Abra o bot de novo.'; pintar(); return; }
    if (PASSOS[atual][0] !== 'telegram' && !st.tgAbriu) return; // saiu do passo antes de abrir: para de esperar
  }
}
async function conferirTelegram(v) {
  const token = v.trim();
  if (!/^\d{5,}:[\w-]{20,}$/.test(token)) { st.erro = 'Esse não parece o token. Ele tem números, dois-pontos e letras, tudo numa linha.'; pintar(); return; }
  st.erro = ''; st.tgFase = 'conferindo'; pintar();
  try {
    const r = await api('/api/agentes/telegram/conectar', { id: 'revy', token });
    st.tgBot = r.telegram?.usuario ?? ''; st.tg = { ...st.tg, configurado: true, conectado: true, falta: r.falta ?? null, bot: st.tgBot ? { usuario: st.tgBot } : null };
    if (st.tg.falta === 'pessoa') await parear(); else st.tgFase = 'nada';
  } catch (e) { st.tgFase = 'nada'; st.erro = e.message; }
  pintar();
}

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
const ligar = criarLigarApp({ api, aoLigar: () => lerApps(), embutido: true, aoFechar: () => dialogo.close() });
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
    case 'entrar': { const nome = b.dataset.v, aba = abaVazia(); st.entrando = nome; st.novaConta = null; return ocupado(() => comecarLogin(nome, aba)).then(() => $('codigo-conta')?.focus()); }
    case 'entrar-x': st.entrando = null; st.erro = ''; break;
    case 'codigo-ok': { const nome = b.dataset.v, codigo = $('codigo-conta')?.value.trim(); return ocupado(async () => { await confirmarCodigo(nome, codigo); st.entrando = null; }); }
    case 'renomear': st.renomeando = b.dataset.v; pintar(); $(`nome-${st.cfg.claude.contas.findIndex((c) => c.nome === b.dataset.v)}`)?.select(); return;
    case 'nome-ok': { const de = b.dataset.v, para = nomeDaConta($(`nome-${b.dataset.i}`)?.value); return ocupado(async () => { if (para && para !== de) { await api('/api/claude-contas/renomear', { de, para }); await recarregar(); } st.renomeando = null; }); }
    case 'nova': st.novaConta = 'nome'; st.entrando = null; st.erro = ''; pintar(); $('nome-nova')?.focus(); return;
    case 'nova-x': st.novaConta = null; st.erro = ''; break;
    case 'nova-login': {
      const nome = nomeDaConta($('nome-nova')?.value) || 'trabalho';
      if (st.cfg.claude.contas.some((c) => c.nome === nome && c.estado === 'logado')) { st.erro = `Já existe uma conta "${nome}". Escolha outro nome.`; break; }
      st.novaNome = nome; const aba = abaVazia();
      return ocupado(async () => { await comecarLogin(nome, aba); st.novaConta = 'codigo'; }).then(() => $('codigo-nova')?.focus());
    }
    case 'nova-ok': { const codigo = $('codigo-nova')?.value.trim(); return ocupado(async () => { await confirmarCodigo(st.novaNome, codigo); st.novaConta = null; }); }
    case 'via': st.dsVia = b.dataset.v; st.erro = ''; break;
    case 'ds-trocar': st.dsTrocar = true; st.aviso = ''; st.dsVia = st.cfg.deepseek.via ?? st.dsVia; break;
    case 'ds-manter': st.dsTrocar = false; st.erro = ''; break;
    case 'cp-trocar': st.cpTrocar = true; st.aviso = ''; break;
    case 'cp-manter': st.cpTrocar = false; st.erro = ''; break;
    case 'app': { const app = SUGESTOES.find((s) => s.id === b.dataset.v); if (!app) return; if (!dialogo.open) dialogo.showModal(); ligar.ligar({ ...app, marca: `/marcas/composio/${app.id}.svg` }); return; }
    case 'gh': return ocupado(async () => { const r = await api('/api/configuracoes/github/entrar', {}); st.ghCodigo = r.codigo; st.gh = 'codigo'; esperarGithub(); });
    case 'gh-abriu': st.ghAbriu = true; setTimeout(pintar, 0); return; // o link abre a aba; a espera já corre desde o código
    case 'tg-reler': st.tg = null; pintar(); return lerTelegram();
    case 'tg-parear': return ocupado(parear);
    case 'tg-abriu': st.tgAbriu = true; setTimeout(pintar, 0); return;
    case 'copiar': try { navigator.clipboard.writeText(b.dataset.v).catch(() => {}); } catch { /* sem área de transferência */ } b.textContent = 'Copiado'; setTimeout(() => { if (b.isConnected) b.textContent = 'Copiar'; }, 1500); return;
    default: return;
  }
  pintar();
});

document.addEventListener('submit', (e) => {
  const f = e.target.closest('[data-f]'); if (!f) return;
  e.preventDefault();
  const k = f.dataset.f, v = f.querySelector('input')?.value.trim() || '';
  if (k === 'telegram') return conferirTelegram(v);
  if (!v) { st.erro = 'Cole a chave antes de conferir.'; return pintar(); }
  if (k === 'deepseek') return ocupado(async () => {
    const r = await api('/api/configuracoes/chave', { provedor: st.dsVia, chave: v });
    st.dsTrocar = false; st.aviso = r.aviso ?? ''; await recarregar();
  });
  if (k === 'composio') return ocupado(async () => {
    const r = await api('/api/composio/ligar', { url: ENDERECO_COMPOSIO, chave: v });
    st.cpTrocar = false; st.aviso = r.aviso ?? ''; await recarregar(); lerApps();
  });
});
// O token do Telegram confere sozinho ao colar.
document.addEventListener('paste', (e) => { if (e.target.id === 'token-tg') setTimeout(() => conferirTelegram(e.target.value), 0); });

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
  $('passo').innerHTML = `<p class="cx-erro" role="alert">${e.status === 403 ? 'Só o dono vê as configurações.' : 'Não consegui ler as configurações. Atualize a página.'}</p>`;
  throw e;
}
deHash();
// O que demora (rede de fora) chega depois e repinta: os apps da Composio, o Telegram e o WhatsApp.
if (st.cfg.composio.ligada) lerApps();
lerTelegram();
zap.atualizar().catch(() => {}).finally(() => { st.zapLido = true; pintar({ fundo: true }); });
// Login feito em outra aba (Claude, apps): ao voltar, lê de novo.
document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible' && st.cfg) { await recarregar(); if (st.cfg.composio.ligada) lerApps(); else pintar({ fundo: true }); } });
