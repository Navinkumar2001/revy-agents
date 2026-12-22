// Conectar o Telegram de um agente: um componente só, o mesmo para a Revy e para qualquer outro agente (no Configurar e no
// passo Telegram das Configurações). Estados: conferindo, sem bot, conectando (o passo do BotFather e o token), falta ligar
// a conta do dono (pareamento por link/QR: esperando, expirou, erro), conectado, token recusado, ligado sem conferir e leitura
// que falhou. Rotas: /api/agentes/telegram?id=<agente> e /conectar, /desconectar, /parear, /parear/esperar com { id }.
// O token só sai do campo no POST: não volta na resposta, não vai em URL e o campo some ao conectar.
import { tx, txHtml } from './idioma.mjs';
import { escapar } from '/personagens.mjs';
import { marcaFonte } from '/galaxia.mjs';
import { pegar, enviar } from '/agente-api.mjs';
import { anelHtml } from '/espera.mjs';
import { aguarde, confirmar, copiar, link, nota, painel } from '/canal-painel.mjs';

const ehLinkTelegram = (s) => typeof s === 'string' && /^https:\/\/t\.me\/[\w.\-]+(\?[\w=&\-]*)?$/.test(s);
const TOKEN = /^\d{5,15}:[A-Za-z0-9_-]{30,80}$/;

// Bot conectado, conferido e com a conta do dono ligada: o agente responde por lá.
export const pareado = (e) => Boolean(e?.configurado && e.conectado === true && e.falta !== 'pessoa');

/**
 * `id` e `nomeAgente`: de quem é o bot. `aviso(texto, opcoes)`: o toast da página. `esconder()`: o painel não vale aqui (409, o
 * Telegram não existe nesta instalação; 404, o agente sumiu; 403, quem olha não é o dono). `aoMudar(estado)`: depois de cada
 * desenho. `abrirPassos`: sem bot, já abre o passo do BotFather (o passo das Configurações é o próprio pedido).
 * `sugestao(estado)`: nome e @ para o BotFather, se a página quiser outros que os do servidor.
 */
export function montarTelegram({ id, nomeAgente, aviso = () => {}, esconder = () => {}, aoMudar = () => {}, abrirPassos = false, sugestao = (e) => e.sugestao }) {
  const p = painel({ id: 'telegram', nome: tx('Telegram'), marca: marcaFonte('telegram') });
  const nome = escapar(nomeAgente);
  const rota = `/api/agentes/telegram?id=${encodeURIComponent(id)}`;
  let csrf = '', estado = null, modo = null, par = null, rodada = 0;

  function vista() {
    if (!estado) return { selo: ['neutro', tx('Conferindo')], html: aguarde(tx('Conferindo o Telegram…')) };
    if (estado.falhou) return { selo: ['aviso', tx('Sem resposta')], html: txHtml`<h4 tabindex="-1" data-foco>Não consegui ler o Telegram agora</h4>${nota(tx('Isto não muda nada no que já está ligado.'))}<div class="canal-acoes"><button type="button" class="acao pri" data-a="reler">Tentar de novo</button></div>` };
    const bot = estado.bot;
    if (modo === 'parear') return vistaParear();
    if (modo === 'novo' || modo === 'token') return vistaPassos();
    if (!estado.configurado && !bot) {
      return { selo: ['neutro', tx('Desligado')], html: txHtml`<h4 tabindex="-1" data-foco>Converse com ${nome} pelo Telegram</h4>${nota(tx`${nome} ganha um bot próprio no Telegram. Leva uns dois minutos, e depois você conversa por lá como com qualquer contato.`)}<div class="canal-acoes"><button type="button" class="acao pri" data-a="novo">Conectar</button></div>` };
    }
    const usuario = bot?.usuario;
    const arroba = usuario ? `@${escapar(usuario)}` : tx('O bot');
    const sair = txHtml('<button type="button" class="acao fantasma perigo-txt" data-a="sair">Desconectar</button>');
    if (estado.conectado === false) {
      return { selo: ['ruim', tx('Token recusado')], html: txHtml`<h4 tabindex="-1" data-foco>O Telegram recusou o token${usuario ? tx` de ${arroba}` : ''}</h4>${nota(tx`Sem um token novo do BotFather, ${nome} fica sem responder por lá.`)}<div class="canal-acoes"><button type="button" class="acao pri" data-a="token">Trocar token</button>${sair}</div>` };
    }
    if (estado.falta === 'pessoa') {
      return { selo: ['aviso', tx('Falta ligar você')], html: txHtml`${botBloco(bot, arroba)}<div class="canal-passo"><h4 tabindex="-1" data-foco>Agora diga quem é você</h4>${nota(tx('O bot existe, mas a sua conta no Telegram ainda não está ligada a ele. Leva 10 segundos.'))}</div><div class="canal-acoes"><button type="button" class="acao pri" data-a="parear">Ligar minha conta</button>${sair}</div>` };
    }
    const sel = estado.conectado === true ? ['ok', tx('Conectado')] : ['aviso', tx('Ligado, sem conferir')];
    return { selo: sel, html: txHtml`${botBloco(bot, arroba)}${estado.conectado === true ? '' : nota(tx('Não consegui conferir agora com o Telegram. O que está guardado continua valendo.'))}<div class="canal-acoes"><button type="button" class="acao" data-a="novo">Trocar bot</button>${sair}</div>` };
  }
  function botBloco(bot, arroba) {
    if (!bot) return txHtml(`<h4 tabindex="-1" data-foco>Telegram ligado</h4>`);
    const endereco = ehLinkTelegram(bot.link) ? bot.link : `https://t.me/${bot.usuario}`;
    return txHtml`<div class="canal-ficha">
<div class="canal-ficha-txt"><h4 tabindex="-1" data-foco>${arroba}</h4>${link(endereco, escapar(endereco.replace(/^https:\/\//, '')), 'canal-link')}<p class="canal-nota so-largo">Aponte a câmera do celular para o QR e a conversa abre no Telegram.</p>${link(endereco, tx('Abrir no Telegram'), 'acao cn-abrir so-estreito')}</div>
<img class="canal-qr" src="/api/agentes/telegram/qr?id=${encodeURIComponent(id)}&bot=${encodeURIComponent(bot.usuario)}" width="124" height="124" alt="QR para abrir ${arroba} no celular"></div>`;
  }
  function vistaPassos() {
    const bot = estado.bot, sug = sugestao(estado) ?? {}, novo = modo === 'novo';
    const passos = novo
      ? txHtml`<li>${link('https://t.me/BotFather', tx('Abra o BotFather'))} no Telegram e mande <code>/newbot</code>.</li><li>Ele pede o nome e depois o @. Responda com:<div class="cn-copias">${copiar(tx('Nome:'), sug.nome || nomeAgente, tx('o nome'))}${sug.usuario ? copiar(tx('@ do bot:'), sug.usuario, 'o @') : ''}</div></li><li>Cole aqui o token que ele mandar.</li>`
      : txHtml`<li>${link('https://t.me/BotFather', tx('Abra o BotFather'))} e mande <code>/token</code>.</li><li>Escolha ${bot ? `<code>@${escapar(bot.usuario)}</code>` : tx('o bot')} e cole aqui o token novo.</li>`;
    // O grupo de avisos é do bot principal (o da Revy): trocar esse bot pede pôr o novo no grupo.
    const grupo = estado.revy && estado.grupo && novo && estado.configurado ? nota(tx('Seus avisos vão para um grupo: depois de trocar, coloque o bot novo nele.')) : '';
    const troca = novo && estado.configurado ? txHtml('<p class="canal-nota">Só quer trocar o token do mesmo bot? <button type="button" class="acao fantasma texto" data-a="token">Use o /token</button></p>') : '';
    const cancelar = abrirPassos && !estado.configurado ? '' : txHtml('<button type="button" class="acao fantasma" data-a="voltar">Cancelar</button>');
    return { selo: ['neutro', tx('Conectando')], html: txHtml`<h4 tabindex="-1" data-foco>${novo ? (estado.configurado ? tx('Trocar o bot') : tx('Crie o bot no Telegram')) : tx('Pegue um token novo')}</h4><ol class="cn-passos">${passos}</ol>${grupo}<label class="campo-m cn-token">Token que o BotFather mandou<input type="password" id="tg-token" autocomplete="off" autocapitalize="off" spellcheck="false"></label><p class="canal-nota">Conectar reinicia os agentes por alguns segundos.</p><div class="canal-acoes"><button type="button" class="acao pri" data-a="conectar">Conectar</button>${cancelar}</div>${troca}` };
  }
  function vistaParear() {
    const sel = ['aviso', tx('Falta ligar você')];
    if (!par || par.carregando) return { selo: sel, html: txHtml`<h4 tabindex="-1" data-foco>Agora diga quem é você</h4>${aguarde(tx('Gerando o código…'))}` };
    if (par.erro) return { selo: sel, html: txHtml`<h4 tabindex="-1" data-foco>Agora diga quem é você</h4><p class="erro">${escapar(par.erro)}</p><div class="canal-acoes"><button type="button" class="acao pri" data-a="parear">Tentar de novo</button><button type="button" class="acao fantasma" data-a="voltar">Agora não</button></div>` };
    if (par.expirou) return { selo: sel, html: txHtml`<h4 tabindex="-1" data-foco>O código expirou</h4>${nota(tx('Ele vale por pouco tempo, por segurança.'))}<div class="canal-acoes"><button type="button" class="acao pri" data-a="parear">Gerar outro código</button><button type="button" class="acao fantasma" data-a="voltar">Agora não</button></div>` };
    return { selo: sel, html: txHtml`<h4 tabindex="-1" data-foco>Agora diga quem é você</h4><div class="canal-ficha"><div class="canal-ficha-txt"><ol class="cn-passos"><li><span class="so-largo">Abra o link no celular ou aponte a câmera para o QR.</span><span class="so-estreito">Toque em <strong>Abrir no Telegram</strong>.</span></li><li>No Telegram, toque em <strong>Começar</strong>.</li></ol>${ehLinkTelegram(par.link) ? link(par.link, tx('Abrir no Telegram'), 'acao pri cn-abrir') : ''}</div>
<img class="canal-qr" src="/api/agentes/telegram/parear/qr?t=${par.t}" width="124" height="124" alt="QR para ligar a sua conta no Telegram"></div><div class="aguarde" role="status" aria-live="polite">${anelHtml(22)}<span class="aguarde-txt"><span class="aguarde-etapa">Esperando você tocar em Começar…</span></span></div><div class="canal-acoes"><button type="button" class="acao fantasma" data-a="voltar">Agora não</button></div>` };
  }

  const desenhar = (foco = false) => { p.desenhar(vista(), foco); aoMudar(estado); };
  // `cedo`: a leitura que a página já disparou ao abrir (só na primeira vez).
  async function ler(cedo) {
    try { estado = await (cedo ?? pegar(rota)); csrf = estado.csrf ?? csrf; }
    catch (e) { if ([403, 404, 409].includes(e.status)) { estado = { indisponivel: true }; esconder(); return false; } estado = { falhou: true }; }
    if (abrirPassos && modo === null && !estado.falhou && !estado.configurado && !estado.bot) modo = 'novo';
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
      const r = await enviar('/api/agentes/telegram/parear', csrf, { id });
      if (minha !== rodada) return;
      par = { link: r.link, t: Date.now() }; desenhar(true);
      for (;;) {
        const e = await enviar('/api/agentes/telegram/parear/esperar', csrf, { id });
        if (minha !== rodada) return;
        if (e.aviso) aviso(e.aviso, { ms: 8000 });
        if (e.estado === 'pronto') { modo = null; par = null; await ler(); desenhar(true); aviso(tx('Sua conta está ligada')); return; }
        if (e.estado === 'expirou') { par = { expirou: true }; desenhar(true); return; }
      }
    } catch (e) { if (minha === rodada) { par = { erro: e.message }; desenhar(true); } }
  }
  async function conectar(botao) {
    const campo = p.corpo.querySelector('#tg-token');
    if (!campo.value.trim()) { p.erro(tx('Cole o token que o BotFather mandou.')); campo.focus(); return; }
    p.erro(''); botao.disabled = campo.disabled = true; botao.textContent = tx('Conectando…');
    try {
      const r = await enviar('/api/agentes/telegram/conectar', csrf, { id, token: campo.value.trim() });
      campo.value = '';
      estado = { ...estado, configurado: true, bot: { usuario: r.telegram.usuario, link: `https://t.me/${r.telegram.usuario}` }, conectado: true, falta: r.falta ?? null, sugestao: null };
      modo = null;
      if (r.aviso) aviso(r.aviso, { ms: 8000 }); else aviso(tx('Conectado'));
      if (estado.falta === 'pessoa') await parear(); else desenhar(true);
    } catch (e) { botao.disabled = campo.disabled = false; botao.textContent = tx('Conectar'); p.erro(e.message); campo.focus(); }
  }
  function sair() {
    const grupo = estado.revy && estado.grupo ? tx(' Se conectar outro bot depois, ele precisa entrar no grupo de avisos.') : '';
    confirmar({
      titulo: tx`Desconectar ${estado.bot ? '@' + estado.bot.usuario : tx('o Telegram')}?`,
      texto: tx`${nomeAgente} para de responder e de mandar avisos por lá. O bot continua existindo no Telegram: para apagar de vez, mande /deletebot ao BotFather.${grupo}`,
      sim: tx('Desconectar'),
      fazer: async () => {
        const r = await enviar('/api/agentes/telegram/desconectar', csrf, { id });
        rodada++; modo = null; par = null;
        await ler(); desenhar(true);
        if (r.aviso) aviso(r.aviso, { ms: 8000 }); else aviso(tx('Desconectado'));
      },
    });
  }
  let ocupado = false;
  p.el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button[data-a]'); if (!b || ocupado) return;
    const a = b.dataset.a;
    if (a === 'novo' || a === 'token') { rodada++; modo = a; p.erro(''); desenhar(true); }
    else if (a === 'voltar') { rodada++; modo = null; par = null; p.erro(''); desenhar(true); }
    else if (a === 'conectar') { ocupado = true; try { await conectar(b); } finally { ocupado = false; } }
    else if (a === 'parear') await parear();
    else if (a === 'sair') sair();
    else if (a === 'reler') { estado = null; desenhar(); await ler(); desenhar(true); }
  });
  p.el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.id === 'tg-token') { ev.preventDefault(); p.corpo.querySelector('[data-a=conectar]')?.click(); } });
  // O token colado inteiro conecta sozinho: é a única coisa que se faz com ele.
  p.el.addEventListener('paste', (ev) => {
    if (ev.target.id !== 'tg-token') return;
    setTimeout(() => { if (TOKEN.test(ev.target.value.trim())) p.corpo.querySelector('[data-a=conectar]')?.click(); }, 0);
  });

  return { el: p.el, carregar, estado: () => estado };
}
