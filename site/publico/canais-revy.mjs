// Configurar da Revy: "Onde falar com a Revy". Dois painéis, Telegram e WhatsApp, cada um com o seu estado e a sua ação.
// O servidor decide o que é verdade (estado, texto, QR); aqui só se escolhe o que mostrar. Segredo (token, QR, código de
// pareamento) só passa por POST ou imagem do próprio painel: nunca em URL de rota, log ou texto da tela.
import { escapar } from '/personagens.mjs';
import { marcaFonte } from '/galaxia.mjs';
import { pegar, enviar } from '/agente-api.mjs';
import { anelHtml } from '/espera.mjs';

const MARCA_ZAP = '<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M4 20l1.3-4.2A8 8 0 1 1 8.4 18.8Z"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M9 9.5c.4 2.4 2.1 4.1 5 5l1.2-1.3-1.8-1-.8.6c-.9-.4-1.5-1-1.9-1.9l.6-.8-1-1.8Z"/>';
const marca = (id) => { const m = id === 'whatsapp' ? { vb: '0 0 24 24', miolo: MARCA_ZAP } : marcaFonte('telegram'); return m ? `<svg viewBox="${m.vb}" aria-hidden="true">${m.miolo}</svg>` : ''; };
const link = (href, texto, classe = '') => `<a${classe ? ` class="${classe}"` : ''} href="${escapar(href)}" target="_blank" rel="noopener noreferrer">${texto}</a>`;
const ehLinkTelegram = (s) => typeof s === 'string' && /^https:\/\/t\.me\/[\w.\-]+(\?[\w=&\-]*)?$/.test(s);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- número: máscara leve ao digitar, e o mesmo número bonito ao mostrar ----
export function mascaraNumero(v) {
  if (v.trim().startsWith('+')) return '+' + v.replace(/[^\d ]/g, '').replace(/^ +/, '').slice(0, 20);
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  const resto = d.slice(2), corte = d.length > 10 ? 5 : 4;
  return `(${d.slice(0, 2)}) ${resto.slice(0, corte)}${resto.length > corte ? '-' + resto.slice(corte) : ''}`;
}
export function numeroBonito(n) {
  const m = /^\+55(\d{2})(\d{4,5})(\d{4})$/.exec(n ?? '');
  return m ? `+55 ${m[1]} ${m[2]}-${m[3]}` : (n ?? '');
}
const paraCampo = (n) => { const m = /^\+55(\d{2})(\d{4,5})(\d{4})$/.exec(n ?? ''); return m ? mascaraNumero(`${m[1]}${m[2]}${m[3]}`) : (n ?? ''); };

const SELO = { ok: 'ok', ruim: 'ruim', aviso: 'aviso', neutro: 'neutro' };
const seloHtml = (tom, texto) => `<span class="canal-selo ${SELO[tom] ?? 'neutro'}"><i aria-hidden="true"></i>${escapar(texto)}</span>`;
const copiar = (rotulo, valor, nome) => `<div class="cn-copia"><span>${rotulo}</span><code>${escapar(valor)}</code><button type="button" class="acao" data-copiar="${escapar(valor)}" aria-label="Copiar ${nome}">Copiar</button></div>`;
const aguarde = (texto, apoio = '') => `<div class="aguarde" role="status" aria-live="polite">${anelHtml()}<span class="aguarde-txt"><span class="aguarde-etapa">${escapar(texto)}</span>${apoio ? `<span class="aguarde-apoio">${escapar(apoio)}</span>` : ''}</span></div>`;

// Diálogo de confirmação único (reaproveita o desenho do Apagar).
let dialogo;
function confirmar({ titulo, texto, sim, fazer }) {
  if (!dialogo) {
    dialogo = document.createElement('dialog');
    dialogo.className = 'apagar vidro'; dialogo.setAttribute('aria-labelledby', 'cn-dlg-t'); dialogo.setAttribute('aria-describedby', 'cn-dlg-x');
    dialogo.innerHTML = '<span class="apagar-icone" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 15l6-6M10.5 6.5l1.8-1.8a4 4 0 0 1 5.7 5.7l-1.8 1.8M13.5 17.5l-1.8 1.8a4 4 0 0 1-5.7-5.7l1.8-1.8"/></svg></span><h2 id="cn-dlg-t"></h2><p id="cn-dlg-x"></p><p class="apagar-erro" role="alert" data-erro></p><div class="apagar-bts"><button type="button" class="acao fantasma" data-nao>Cancelar</button><button type="button" class="acao perigo cheio" data-sim></button></div>';
    document.body.append(dialogo);
    dialogo.querySelector('[data-nao]').addEventListener('click', () => dialogo.close());
    dialogo.addEventListener('cancel', (ev) => { if (dialogo.querySelector('[data-sim]').disabled) ev.preventDefault(); });
  }
  const botao = dialogo.querySelector('[data-sim]'), erro = dialogo.querySelector('[data-erro]'), nao = dialogo.querySelector('[data-nao]');
  dialogo.querySelector('#cn-dlg-t').textContent = titulo; dialogo.querySelector('#cn-dlg-x').textContent = texto;
  erro.textContent = ''; botao.textContent = sim; botao.disabled = nao.disabled = false;
  botao.onclick = async () => {
    botao.disabled = nao.disabled = true; botao.textContent = 'Desconectando…'; erro.textContent = '';
    try { await fazer(); dialogo.close(); }
    catch (e) { erro.textContent = e.message || 'Não foi possível desconectar. Tente de novo.'; botao.disabled = nao.disabled = false; botao.textContent = sim; }
  };
  dialogo.showModal(); nao.focus();
}

// Um painel: cabeçalho (marca, nome, selo) e um corpo que cada canal redesenha. `foco` leva o foco ao passo novo.
function painel({ id, nome, titulo }) {
  const el = document.createElement('section');
  el.className = 'canal vidro'; el.id = id; el.tabIndex = -1; el.setAttribute('aria-labelledby', `${id}-t`);
  el.innerHTML = `<header class="canal-cab"><span class="canal-marca ${id}">${marca(id)}</span><h3 id="${id}-t">${nome}</h3><span class="canal-selo-lugar"></span></header><div class="canal-corpo"></div><p class="erro canal-erro" role="alert" hidden></p>`;
  const corpo = el.querySelector('.canal-corpo'), lugar = el.querySelector('.canal-selo-lugar'), alerta = el.querySelector('.canal-erro');
  return {
    el, corpo, alerta, titulo,
    desenhar({ selo, html }, foco = false) {
      lugar.innerHTML = seloHtml(...selo); corpo.innerHTML = html; alerta.hidden = true;
      if (foco) (corpo.querySelector('[data-foco]') ?? corpo.querySelector('h4'))?.focus({ preventScroll: false });
    },
    erro(texto) { alerta.textContent = texto; alerta.hidden = !texto; },
  };
}

async function copiarValor(botao) {
  try { await navigator.clipboard.writeText(botao.dataset.copiar); botao.textContent = 'Copiado'; setTimeout(() => { botao.textContent = 'Copiar'; }, 1600); }
  catch { /* sem área de transferência: o valor está à vista */ }
}

// =============================== Telegram ===============================
function montarTelegram({ nomeAgente, aviso, esconder }) {
  const p = painel({ id: 'telegram', nome: 'Telegram' });
  let csrf = '', estado = null, modo = null, par = null, rodada = 0, ocupado = false;
  const tgVisivel = (t) => `<p class="canal-nota">${t}</p>`;

  function vista() {
    if (!estado) return { selo: ['neutro', 'Conferindo'], html: aguarde('Conferindo o Telegram…') };
    if (estado.falhou) return { selo: ['aviso', 'Sem resposta'], html: `<h4 tabindex="-1" data-foco>Não consegui ler o Telegram agora</h4>${tgVisivel('Isto não muda nada no que já está ligado.')}<div class="canal-acoes"><button type="button" class="acao pri" data-a="reler">Tentar de novo</button></div>` };
    const bot = estado.bot;
    if (modo === 'parear') return vistaParear();
    if (modo === 'novo' || modo === 'token') return vistaPassos();
    if (!estado.configurado && !bot) {
      return { selo: ['neutro', 'Desligado'], html: `<h4 tabindex="-1" data-foco>Converse com ${escapar(nomeAgente)} pelo Telegram</h4>${tgVisivel('Você cria um bot só dela em dois minutos e fala com ela como com qualquer pessoa.')}<div class="canal-acoes"><button type="button" class="acao pri" data-a="novo">Conectar</button></div>` };
    }
    const usuario = bot?.usuario;
    const nome = usuario ? `@${escapar(usuario)}` : 'O bot';
    const acoes = `<div class="canal-acoes"><button type="button" class="acao" data-a="${estado.conectado === false ? 'token' : 'novo'}">${estado.conectado === false ? 'Trocar token' : 'Trocar bot'}</button><button type="button" class="acao fantasma perigo-txt" data-a="sair">Desconectar</button></div>`;
    if (estado.conectado === false) {
      return { selo: ['ruim', 'Token recusado'], html: `<h4 tabindex="-1" data-foco>O Telegram recusou o token${usuario ? ` de ${nome}` : ''}</h4>${tgVisivel(`Sem um token novo do BotFather, ${nomeAgente} fica sem responder por lá.`)}<div class="canal-acoes"><button type="button" class="acao pri" data-a="token">Trocar token</button><button type="button" class="acao fantasma perigo-txt" data-a="sair">Desconectar</button></div>` };
    }
    if (estado.falta === 'pessoa') {
      return { selo: ['aviso', 'Falta ligar você'], html: `${botBloco(bot, nome)}<div class="canal-passo"><h4 tabindex="-1" data-foco>Agora diga quem é você</h4>${tgVisivel('O bot existe, mas a sua conta no Telegram ainda não está ligada a ele. Leva 10 segundos.')}</div><div class="canal-acoes"><button type="button" class="acao pri" data-a="parear">Ligar minha conta</button><button type="button" class="acao fantasma perigo-txt" data-a="sair">Desconectar</button></div>` };
    }
    const sel = estado.conectado === true ? ['ok', 'Conectado'] : ['aviso', 'Ligado, sem conferir'];
    return { selo: sel, html: `${botBloco(bot, nome)}${estado.conectado === true ? '' : tgVisivel('Não consegui conferir agora com o Telegram. O que está guardado continua valendo.')}${acoes}` };
  }
  function botBloco(bot, nome) {
    if (!bot) return `<h4 tabindex="-1" data-foco>Telegram ligado</h4>`;
    return `<div class="canal-ficha">
<div class="canal-ficha-txt"><h4 tabindex="-1" data-foco>${nome}</h4>${link(bot.link, escapar(bot.link.replace(/^https:\/\//, '')), 'canal-link')}${tgVisivel('Aponte a câmera do celular para o QR e a conversa abre no Telegram.')}</div>
<img class="canal-qr" src="/api/agentes/telegram/qr?id=revy&bot=${encodeURIComponent(bot.usuario)}" width="124" height="124" alt="QR para abrir @${escapar(bot.usuario)} no celular"></div>`;
  }
  function vistaPassos() {
    const bot = estado.bot, sug = estado.sugestao, novo = modo === 'novo';
    const passos = novo
      ? `<li>${link('https://t.me/BotFather', 'Abra o BotFather')} no Telegram e mande <code>/newbot</code>.</li><li>Ele pede o nome e depois o @. Responda com:<div class="cn-copias">${copiar('Nome:', nomeAgente, 'o nome')}${sug?.usuario ? copiar('@ do bot:', sug.usuario, 'o @') : ''}</div></li><li>Cole aqui o token que ele mandar.</li>`
      : `<li>${link('https://t.me/BotFather', 'Abra o BotFather')} e mande <code>/token</code>.</li><li>Escolha ${bot ? `<code>@${escapar(bot.usuario)}</code>` : 'o bot'} e cole aqui o token novo.</li>`;
    const grupo = estado.grupo && novo && estado.configurado ? tgVisivel('Seus avisos vão para um grupo: depois de trocar, coloque o bot novo nele.') : '';
    const troca = novo && estado.configurado ? '<p class="canal-nota">Só quer trocar o token do mesmo bot? <button type="button" class="acao fantasma texto" data-a="token">Use o /token</button></p>' : '';
    return { selo: ['neutro', 'Conectando'], html: `<h4 tabindex="-1" data-foco>${novo ? (estado.configurado ? 'Trocar o bot' : 'Crie o bot no Telegram') : 'Pegue um token novo'}</h4><ol class="cn-passos">${passos}</ol>${grupo}<label class="campo-m cn-token">Token que o BotFather mandou<input type="password" id="tg-token" autocomplete="off" autocapitalize="off" spellcheck="false"></label><p class="canal-nota">Conectar reinicia os agentes por alguns segundos.</p><div class="canal-acoes"><button type="button" class="acao pri" data-a="conectar">Conectar</button><button type="button" class="acao fantasma" data-a="voltar">Cancelar</button></div>${troca}` };
  }
  function vistaParear() {
    const sel = ['aviso', 'Falta ligar você'];
    if (!par || par.carregando) return { selo: sel, html: `<h4 tabindex="-1" data-foco>Agora diga quem é você</h4>${aguarde('Gerando o código…')}` };
    if (par.erro) return { selo: sel, html: `<h4 tabindex="-1" data-foco>Agora diga quem é você</h4><p class="erro">${escapar(par.erro)}</p><div class="canal-acoes"><button type="button" class="acao pri" data-a="parear">Tentar de novo</button><button type="button" class="acao fantasma" data-a="voltar">Agora não</button></div>` };
    if (par.expirou) return { selo: sel, html: `<h4 tabindex="-1" data-foco>O código expirou</h4>${tgVisivel('Ele vale por pouco tempo, por segurança.')}<div class="canal-acoes"><button type="button" class="acao pri" data-a="parear">Gerar outro código</button><button type="button" class="acao fantasma" data-a="voltar">Agora não</button></div>` };
    return { selo: sel, html: `<h4 tabindex="-1" data-foco>Agora diga quem é você</h4><div class="canal-ficha"><div class="canal-ficha-txt"><ol class="cn-passos"><li>Abra o link no celular ou aponte a câmera para o QR.</li><li>No Telegram, toque em <strong>Começar</strong>.</li></ol>${ehLinkTelegram(par.link) ? link(par.link, 'Abrir no Telegram', 'acao pri cn-abrir') : ''}</div>
<img class="canal-qr" src="/api/agentes/telegram/parear/qr?t=${par.t}" width="124" height="124" alt="QR para ligar a sua conta no Telegram"></div><div class="aguarde" role="status" aria-live="polite">${anelHtml(22)}<span class="aguarde-txt"><span class="aguarde-etapa">Esperando você tocar em Começar…</span></span></div><div class="canal-acoes"><button type="button" class="acao fantasma" data-a="voltar">Agora não</button></div>` };
  }

  const desenhar = (foco = false) => p.desenhar(vista(), foco);
  // `cedo`: a leitura que a página já disparou ao abrir (só na primeira vez).
  async function ler(cedo) {
    try { estado = await (cedo ?? pegar('/api/agentes/telegram?id=revy')); csrf = estado.csrf ?? csrf; }
    catch (e) { if (e.status === 409) { esconder(); return false; } estado = { falhou: true }; }
    return true;
  }
  async function carregar(cedo) {
    desenhar();
    if (!(await ler(cedo))) return;
    desenhar();
  }
  async function parear() {
    const minha = ++rodada; modo = 'parear'; par = { carregando: true }; p.erro(''); desenhar(true);
    try {
      const r = await enviar('/api/agentes/telegram/parear', csrf, { id: 'revy' });
      if (minha !== rodada) return;
      par = { link: r.link, t: Date.now() }; desenhar(true);
      for (;;) {
        const e = await enviar('/api/agentes/telegram/parear/esperar', csrf, { id: 'revy' });
        if (minha !== rodada) return;
        if (e.aviso) aviso(e.aviso, { ms: 8000 });
        if (e.estado === 'pronto') { modo = null; par = null; await ler(); desenhar(true); aviso('Sua conta está ligada'); return; }
        if (e.estado === 'expirou') { par = { expirou: true }; desenhar(true); return; }
      }
    } catch (e) { if (minha === rodada) { par = { erro: e.message }; desenhar(true); } }
  }
  async function conectar(botao) {
    const campo = p.corpo.querySelector('#tg-token');
    if (!campo.value.trim()) { p.erro('Cole o token que o BotFather mandou.'); campo.focus(); return; }
    p.erro(''); botao.disabled = campo.disabled = true; botao.textContent = 'Conectando…';
    try {
      const r = await enviar('/api/agentes/telegram/conectar', csrf, { id: 'revy', token: campo.value.trim() });
      campo.value = '';
      estado = { ...estado, configurado: true, bot: { usuario: r.telegram.usuario, link: `https://t.me/${r.telegram.usuario}` }, conectado: true, falta: r.falta ?? null, sugestao: null };
      modo = null;
      if (r.aviso) aviso(r.aviso, { ms: 8000 }); else aviso('Conectado');
      if (estado.falta === 'pessoa') await parear(); else desenhar(true);
    } catch (e) { botao.disabled = campo.disabled = false; botao.textContent = 'Conectar'; p.erro(e.message); campo.focus(); }
  }
  function sair() {
    const grupo = estado.grupo ? ' Se conectar outro bot depois, ele precisa entrar no grupo de avisos.' : '';
    confirmar({
      titulo: `Desconectar ${estado.bot ? '@' + estado.bot.usuario : 'o Telegram'}?`,
      texto: `${nomeAgente} para de responder e de mandar avisos por lá. O bot continua existindo no Telegram.${grupo}`,
      sim: 'Desconectar',
      fazer: async () => {
        const r = await enviar('/api/agentes/telegram/desconectar', csrf, { id: 'revy' });
        rodada++; modo = null; par = null;
        await ler(); desenhar(true);
        if (r.aviso) aviso(r.aviso, { ms: 8000 }); else aviso('Desconectado');
      },
    });
  }
  p.el.addEventListener('click', async (ev) => {
    const cp = ev.target.closest('button[data-copiar]'); if (cp) { copiarValor(cp); return; }
    const b = ev.target.closest('button[data-a]'); if (!b || ocupado) return;
    const a = b.dataset.a;
    if (a === 'novo' || a === 'token') { rodada++; modo = a; p.erro(''); desenhar(true); }
    else if (a === 'voltar') { rodada++; modo = null; par = null; desenhar(true); }
    else if (a === 'conectar') await conectar(b);
    else if (a === 'parear') await parear();
    else if (a === 'sair') sair();
    else if (a === 'reler') { estado = null; desenhar(); await ler(); desenhar(true); }
  });
  p.el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.id === 'tg-token') { ev.preventDefault(); p.corpo.querySelector('[data-a=conectar]')?.click(); } });
  return { el: p.el, carregar };
}

// =============================== WhatsApp ===============================
const ETAPAS = [['instalando', 'Preparando o WhatsApp'], ['gravando', 'Guardando o seu número'], ['reiniciando', 'Reiniciando a Revy']];
const TOM_ZAP = { conectado: ['ok', 'Conectado'], conectou: ['ok', 'Conectado'], reconectando: ['aviso', 'Reconectando'], desligado: ['neutro', 'Desligado'], desconectado: ['ruim', 'Desconectado'], expirou: ['aviso', 'Código expirado'], 'fora-do-ar': ['ruim', 'Fora do ar'], indisponivel: ['aviso', 'Indisponível'], erro: ['ruim', 'Com problema'] };

function montarWhatsapp({ nomeAgente, aviso, esconder }) {
  const p = painel({ id: 'whatsapp', nome: 'WhatsApp' });
  let csrf = '', wa = null, modo = null, rodada = 0, numeroTxt = '', andamento = null, versao = 0, ultimoQr = 0;

  const nota = (t) => `<p class="canal-nota">${t}</p>`;
  function vista() {
    if (!wa) return { selo: ['neutro', 'Conferindo'], html: aguarde('Conferindo o WhatsApp…') };
    if (wa.falhou) return { selo: ['aviso', 'Sem resposta'], html: `<h4 tabindex="-1" data-foco>Não consegui ler o WhatsApp agora</h4>${nota('Isto não muda nada no que já está ligado.')}<div class="canal-acoes"><button type="button" class="acao pri" data-a="reler">Tentar de novo</button></div>` };
    if (modo === 'numero') return vistaNumero();
    if (modo === 'ligando') return vistaLigando();
    if (modo === 'qr') return vistaQr();
    const est = wa.estado;
    const tom = TOM_ZAP[est] ?? ['neutro', 'Sem leitura'];
    const sair = '<button type="button" class="acao fantasma perigo-txt" data-a="sair">Desconectar</button>';
    if (est === 'desligado') {
      return { selo: tom, html: `<h4 tabindex="-1" data-foco>Converse com ${escapar(nomeAgente)} pelo WhatsApp</h4>${nota('Ela ganha um número só dela. Você a conecta lendo um QR com o celular desse chip.')}<div class="canal-acoes"><button type="button" class="acao pri" data-a="numero">Conectar</button></div>` };
    }
    const seu = wa.numero ? `<dl class="canal-dados"><div><dt>Você fala com ela por</dt><dd>${escapar(numeroBonito(wa.numero))}</dd></div></dl>` : '';
    if (est === 'conectado' || est === 'conectou') {
      return { selo: tom, html: `<h4 tabindex="-1" data-foco>${escapar(wa.texto || `${nomeAgente} responde por lá`)}</h4>${seu}<div class="canal-acoes"><button type="button" class="acao" data-a="numero">Trocar número</button>${sair}</div>` };
    }
    if (est === 'desconectado' || est === 'expirou') {
      return { selo: tom, html: `<h4 tabindex="-1" data-foco>${escapar(wa.titulo || 'WhatsApp desconectado')}</h4>${seu}${nota(escapar(wa.texto || 'Leia um QR com o celular do chip para voltar.'))}<div class="canal-acoes"><button type="button" class="acao pri" data-a="qr">${est === 'expirou' ? 'Gerar outro código' : 'Conectar'}</button><button type="button" class="acao fantasma" data-a="numero">Trocar número</button></div>` };
    }
    // reconectando, fora-do-ar, indisponivel, erro, qualquer outro: o servidor diz o que houve; aqui só se confere de novo.
    return { selo: tom, html: `<h4 tabindex="-1" data-foco>${escapar(wa.titulo || 'WhatsApp')}</h4>${seu}${wa.texto ? nota(escapar(wa.texto)) : ''}<div class="canal-acoes"><button type="button" class="acao pri" data-a="reler">Verificar de novo</button>${est === 'reconectando' ? sair : '<button type="button" class="acao fantasma" data-a="numero">Trocar número</button>'}</div>` };
  }
  function vistaNumero() {
    const aviso1 = wa.estado === 'desligado' || !wa.numero;
    return { selo: ['neutro', 'Conectando'], html: `<h4 tabindex="-1" data-foco>De qual número você vai falar com ${escapar(nomeAgente)}?</h4>
<label class="campo-m cn-numero">Seu número, com DDD<input type="tel" id="zap-numero" inputmode="tel" autocomplete="tel" placeholder="(51) 99999-0000" value="${escapar(numeroTxt)}"></label>
<div class="canal-aviso"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.5 20h19Z"/><path d="M12 10v4.5M12 17.5v.01"/></svg><p><strong>Use um chip só da ${escapar(nomeAgente)}.</strong> Nunca conecte aqui o seu WhatsApp pessoal. ${aviso1 ? '' : 'Trocar o número não muda o chip dela.'}</p></div>
<p class="canal-nota">Pode levar alguns minutos para preparar. Você pode fechar a página.</p>
<div class="canal-acoes"><button type="button" class="acao pri" data-a="ligar">${aviso1 ? 'Continuar' : 'Guardar número'}</button><button type="button" class="acao fantasma" data-a="voltar">Cancelar</button></div>` };
  }
  function etapasHtml() {
    const atual = ETAPAS.findIndex(([k]) => k === andamento?.etapa);
    const li = ETAPAS.map(([k, t], i) => `<li class="${i < atual ? 'feito' : i === atual ? 'atual' : ''}"${i === atual ? ' aria-current="step"' : ''}>${i === atual ? anelHtml(20) : '<span aria-hidden="true"></span>'}${t}</li>`).join('');
    return `<ol class="cn-etapas">${li}</ol>${andamento?.texto ? `<p class="canal-nota">${escapar(andamento.texto)}</p>` : ''}`;
  }
  function vistaLigando() {
    return { selo: ['neutro', 'Ligando'], html: `<h4 tabindex="-1" data-foco>Deixando o WhatsApp pronto</h4><div data-vivo role="status" aria-live="polite">${etapasHtml()}</div>${nota('Pode fechar a página: quando você voltar, ela continua daqui.')}` };
  }
  function vistaQr() {
    const sel = ['aviso', 'Esperando a leitura'];
    if (versao === 0) return { selo: sel, html: `<h4 tabindex="-1" data-foco>Gerando o código</h4>${aguarde('Gerando o código…', 'Leva alguns segundos. Deixe o celular do chip por perto.')}` };
    return { selo: sel, html: `<h4 tabindex="-1" data-foco>Leia o código com o celular do chip</h4><div class="canal-zap"><div class="canal-qr grande"><img data-qr src="/api/canal-whatsapp/qr?v=${encodeURIComponent(versao)}" width="220" height="220" alt="Código para ler com a câmera do WhatsApp no celular do chip"></div><ol class="cn-passos"><li>Abra o WhatsApp no celular do chip.</li><li>Toque em <strong>Aparelhos conectados</strong> e depois em <strong>Conectar um aparelho</strong>.</li><li>Aponte a câmera para o código.</li></ol></div><div class="canal-acoes"><button type="button" class="acao fantasma" data-a="voltar">Cancelar</button></div>` };
  }

  const desenhar = (foco = false) => p.desenhar(vista(), foco);
  const meu = () => ++rodada;
  const mesclar = (d) => { wa = { ...wa, ...d, numero: d.numero !== undefined ? d.numero : wa?.numero }; };

  async function ler(depois = false, cedo = null) {
    try { const d = await (cedo ?? pegar('/api/canal-whatsapp')); csrf = d.csrf ?? csrf; wa = d; }
    catch (e) { if (e.status === 404 || e.status === 409) { esconder(); return false; } if (!depois || !wa) wa = { falhou: true }; }
    return true;
  }
  // `cedo`: as duas leituras que a página já disparou ao abrir; o andamento sai junto com o estado, não depois dele.
  async function carregar({ estado: cedoEstado, andamento: cedoAndamento } = {}) {
    desenhar();
    const lendoAndamento = cedoAndamento ?? pegar('/api/canal-whatsapp/andamento');
    lendoAndamento.catch(() => {});
    if (!(await ler(false, cedoEstado))) return;
    desenhar();
    // Ligar roda em segundo plano no servidor: quem fechou a página volta e a tela retoma de onde estava.
    try { const a = await lendoAndamento; if (a.estado === 'ligando') { andamento = a; modo = 'ligando'; desenhar(); acompanhar(meu()); } } catch { /* sem andamento: segue o estado */ }
  }
  async function ligar(botao) {
    const campo = p.corpo.querySelector('#zap-numero');
    numeroTxt = campo.value;
    if (!soNumeros(numeroTxt)) { p.erro('Digite o número com DDD, por exemplo (51) 99999-0000.'); campo.focus(); return; }
    p.erro(''); botao.disabled = campo.disabled = true; botao.textContent = 'Guardando…';
    try {
      const r = await enviar('/api/canal-whatsapp/ligar', csrf, { numero: numeroTxt.trim() });
      andamento = r; modo = 'ligando'; desenhar(true); acompanhar(meu());
    } catch (e) { botao.disabled = campo.disabled = false; botao.textContent = wa.numero ? 'Guardar número' : 'Continuar'; p.erro(e.message); campo.focus(); }
  }
  const soNumeros = (s) => s.replace(/\D/g, '').length >= 8;
  async function acompanhar(minha) {
    for (;;) {
      await esperar(2000);
      if (minha !== rodada) return;
      let a;
      try { a = await pegar('/api/canal-whatsapp/andamento'); } catch { continue; } // falha de rede no meio: tenta de novo
      if (minha !== rodada) return;
      if (a.estado === 'ligando') {
        andamento = a;
        const vivo = p.corpo.querySelector('[data-vivo]'); if (vivo) vivo.innerHTML = etapasHtml();
        continue;
      }
      if (a.estado === 'falhou') { modo = 'numero'; numeroTxt = numeroTxt || paraCampo(wa?.numero); desenhar(true); p.erro(a.erro || 'Não deu certo. Tente de novo em alguns minutos.'); return; }
      await depoisDeLigar(minha); return;
    }
  }
  async function depoisDeLigar(minha) {
    await ler(true);
    if (minha !== rodada) return;
    modo = null; andamento = null;
    if (wa.estado === 'conectado' || wa.estado === 'reconectando') { desenhar(true); aviso('Número guardado'); return; }
    await gerarQr();
  }
  async function gerarQr() {
    const minha = meu(); modo = 'qr'; versao = 0; p.erro(''); desenhar(true);
    try {
      let d = await enviar('/api/canal-whatsapp/conectar', csrf, {});
      while (d.estado === 'qr' && minha === rodada) {
        mesclar(d);
        if (d.versao !== versao) { versao = d.versao; desenhar(versao === 1 || ultimoQr === 0); ultimoQr = 1; }
        d = await enviar('/api/canal-whatsapp/esperar', csrf, {});
      }
      if (minha !== rodada) return;
      mesclar(d); modo = null; versao = 0; ultimoQr = 0; desenhar(true);
      if (d.estado === 'conectado' || d.estado === 'conectou') aviso('WhatsApp conectado');
    } catch (e) {
      if (minha !== rodada) return;
      modo = null; versao = 0; ultimoQr = 0; desenhar(true); p.erro(e.message);
    }
  }
  function sair() {
    confirmar({
      titulo: 'Desconectar o WhatsApp?',
      texto: `${nomeAgente} para de responder por lá até você ler um código novo. O seu número fica guardado para a próxima vez.`,
      sim: 'Desconectar',
      fazer: async () => {
        const r = await enviar('/api/canal-whatsapp/desconectar', csrf, {});
        // O servidor só desliga se o aparelho saiu mesmo; senão devolve o estado, e o canal continua ligado.
        if (r.estado !== 'desligado') throw new Error(`O WhatsApp continua ligado. ${r.texto ?? 'Tente de novo em um minuto.'}`);
        rodada++; modo = null; mesclar(r); desenhar(true);
        if (r.aviso) aviso(r.aviso, { ms: 8000 }); else aviso('WhatsApp desconectado');
      },
    });
  }
  p.el.addEventListener('click', async (ev) => {
    const cp = ev.target.closest('button[data-copiar]'); if (cp) { copiarValor(cp); return; }
    const b = ev.target.closest('button[data-a]'); if (!b) return;
    const a = b.dataset.a;
    if (a === 'numero') { meu(); modo = 'numero'; numeroTxt = paraCampo(wa.numero); p.erro(''); desenhar(true); }
    else if (a === 'voltar') { meu(); const veioDoQr = modo === 'qr'; modo = null; versao = 0; ultimoQr = 0; p.erro(''); desenhar(true); if (veioDoQr) { await ler(true); desenhar(); } }
    else if (a === 'ligar') await ligar(b);
    else if (a === 'qr') await gerarQr();
    else if (a === 'sair') sair();
    else if (a === 'reler') { meu(); wa = null; desenhar(); await ler(); desenhar(true); }
  });
  p.el.addEventListener('input', (ev) => {
    if (ev.target.id !== 'zap-numero') return;
    const novo = mascaraNumero(ev.target.value);
    if (novo !== ev.target.value) ev.target.value = novo;
    numeroTxt = novo;
  });
  p.el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.id === 'zap-numero') { ev.preventDefault(); p.corpo.querySelector('[data-a=ligar]')?.click(); } });
  return { el: p.el, carregar };
}

// =============================== A seção ===============================
// Devolve a seção (quem chama a põe logo depois do título) e `carregar`, que lê os dois canais. `carregar` aceita as
// leituras que a página já disparou ({ telegram, whatsapp, andamento }); sem elas, cada painel pede a sua.
export function montarCanaisRevy({ nomeAgente, aviso }) {
  const sec = document.createElement('section');
  sec.className = 'canais-revy'; sec.id = 'canais-revy'; sec.setAttribute('aria-labelledby', 'canais-t');
  sec.innerHTML = `<div class="canais-cab"><h2 id="canais-t">Onde falar com ${escapar(nomeAgente)}</h2><p>Ligue um canal ou os dois. Você escolhe por onde conversar.</p></div><div class="canais-par"></div>`;
  const par = sec.querySelector('.canais-par');
  const escondidos = new Set();
  const esconder = (nome, el) => {
    el.hidden = true; escondidos.add(nome);
    par.classList.toggle('so-um', escondidos.size === 1);
    if (escondidos.size === 2) sec.hidden = true;
  };
  const tg = montarTelegram({ nomeAgente, aviso, esconder: () => esconder('telegram', tg.el) });
  const wa = montarWhatsapp({ nomeAgente, aviso, esconder: () => esconder('whatsapp', wa.el) });
  par.append(tg.el, wa.el);
  // #whatsapp e #telegram na URL levam ao painel e põem o foco nele (o painel já existe, só o conteúdo chega depois).
  const irAoHash = () => {
    const alvo = { '#telegram': tg.el, '#whatsapp': wa.el }[location.hash];
    if (!alvo || alvo.hidden) return;
    alvo.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    alvo.focus({ preventScroll: true });
  };
  addEventListener('hashchange', irAoHash);
  return { sec, carregar: async (cedo = {}) => { irAoHash(); await Promise.all([tg.carregar(cedo.telegram), wa.carregar({ estado: cedo.whatsapp, andamento: cedo.andamento })]); irAoHash(); } };
}
