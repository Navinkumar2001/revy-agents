// "Onde falar com <agente>", a primeira seção do Configurar de todo agente: o painel do Telegram (telegram-conexao.mjs, o
// mesmo para qualquer agente) e o do WhatsApp, um número por agente (a Revy no dela; esteira e prospecção não têm). Cada
// painel tem o seu estado e a sua ação.
// O servidor decide o que é verdade (estado, texto, QR); aqui só se escolhe o que mostrar. Segredo (token, QR, código de
// pareamento) só passa por POST ou imagem do próprio painel: nunca em URL de rota, log ou texto da tela.
import { tx, txHtml } from './idioma.mjs';
import { escapar } from '/personagens.mjs';
import { pegar, enviar } from '/agente-api.mjs';
import { anelHtml } from '/espera.mjs';
import { aguarde, confirmar, nota, painel } from '/canal-painel.mjs';
import { montarTelegram } from '/telegram-conexao.mjs';

const MARCA_ZAP = '<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M4 20l1.3-4.2A8 8 0 1 1 8.4 18.8Z"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M9 9.5c.4 2.4 2.1 4.1 5 5l1.2-1.3-1.8-1-.8.6c-.9-.4-1.5-1-1.9-1.9l.6-.8-1-1.8Z"/>';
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

// =============================== WhatsApp ===============================
const etapas = (nome) => [['instalando', tx('Preparando o WhatsApp')], ['gravando', tx('Guardando o seu número')], ['reiniciando', tx`Reiniciando ${nome}`]];
const TOM_ZAP = { conectado: ['ok', tx('Conectado')], conectou: ['ok', tx('Conectado')], reconectando: ['aviso', tx('Reconectando')], desligado: ['neutro', tx('Desligado')], desconectado: ['ruim', tx('Desconectado')], expirou: ['aviso', tx('Código expirado')], 'fora-do-ar': ['ruim', tx('Fora do ar')], indisponivel: ['aviso', tx('Indisponível')], erro: ['ruim', tx('Com problema')], repetido: ['ruim', tx('Número em outro agente')] };

function montarWhatsapp({ id, nomeAgente, aviso, esconder }) {
  const p = painel({ id: 'whatsapp', nome: 'WhatsApp', marca: { vb: '0 0 24 24', miolo: MARCA_ZAP } });
  // Todo pedido diz de qual agente é: cada agente tem o seu número (a conta dele no servidor).
  const qs = `agente=${encodeURIComponent(id)}`, rota = (r) => `/api/canal-whatsapp${r}?${qs}`, corpo = (d = {}) => ({ ...d, agente: id });
  const ETAPAS = etapas(nomeAgente);
  let csrf = '', wa = null, modo = null, rodada = 0, numeroTxt = '', andamento = null, versao = 0, ultimoQr = 0;

  function vista() {
    if (!wa) return { selo: ['neutro', tx('Conferindo')], html: aguarde(tx('Conferindo o WhatsApp…')) };
    if (wa.falhou) return { selo: ['aviso', tx('Sem resposta')], html: txHtml`<h4 tabindex="-1" data-foco>Não consegui ler o WhatsApp agora</h4>${nota(tx('Isto não muda nada no que já está ligado.'))}<div class="canal-acoes"><button type="button" class="acao pri" data-a="reler">Tentar de novo</button></div>` };
    if (modo === 'numero') return vistaNumero();
    if (modo === 'ligando') return vistaLigando();
    if (modo === 'qr') return vistaQr();
    const est = wa.estado;
    const tom = TOM_ZAP[est] ?? ['neutro', tx('Sem leitura')];
    const sair = txHtml('<button type="button" class="acao fantasma perigo-txt" data-a="sair">Desconectar</button>');
    if (est === 'desligado') {
      return { selo: tom, html: txHtml`<h4 tabindex="-1" data-foco>Converse com ${escapar(nomeAgente)} pelo WhatsApp</h4>${nota(tx`${escapar(nomeAgente)} ganha um número próprio. Você conecta lendo um QR com o celular desse chip.`)}<div class="canal-acoes"><button type="button" class="acao pri" data-a="numero">Conectar</button></div>` };
    }
    const seu = wa.numero ? txHtml`<dl class="canal-dados"><div><dt>Você fala de</dt><dd>${escapar(numeroBonito(wa.numero))}</dd></div></dl>` : '';
    if (est === 'conectado' || est === 'conectou') {
      return { selo: tom, html: txHtml`<h4 tabindex="-1" data-foco>${escapar(wa.texto || tx`${nomeAgente} responde por lá`)}</h4>${seu}<div class="canal-acoes"><button type="button" class="acao" data-a="numero">Trocar número</button>${sair}</div>` };
    }
    if (est === 'desconectado' || est === 'expirou' || est === 'repetido') {
      const acao = { expirou: tx('Gerar outro código'), repetido: tx('Conectar outro chip') }[est] ?? tx('Conectar');
      return { selo: tom, html: txHtml`<h4 tabindex="-1" data-foco>${escapar(wa.titulo || tx('WhatsApp desconectado'))}</h4>${seu}${nota(escapar(wa.texto || tx('Leia um QR com o celular do chip para voltar.')))}<div class="canal-acoes"><button type="button" class="acao pri" data-a="qr">${acao}</button><button type="button" class="acao fantasma" data-a="numero">Trocar número</button></div>` };
    }
    // reconectando, fora-do-ar, indisponivel, erro, qualquer outro: o servidor diz o que houve; aqui só se confere de novo.
    return { selo: tom, html: txHtml`<h4 tabindex="-1" data-foco>${escapar(wa.titulo || 'WhatsApp')}</h4>${seu}${wa.texto ? nota(escapar(wa.texto)) : ''}<div class="canal-acoes"><button type="button" class="acao pri" data-a="reler">Verificar de novo</button>${est === 'reconectando' ? sair : txHtml('<button type="button" class="acao fantasma" data-a="numero">Trocar número</button>')}</div>` };
  }
  function vistaNumero() {
    const aviso1 = wa.estado === 'desligado' || !wa.numero;
    return { selo: ['neutro', tx('Conectando')], html: txHtml`<h4 tabindex="-1" data-foco>De qual número você vai falar com ${escapar(nomeAgente)}?</h4>
<label class="campo-m cn-numero">Seu número, com DDD<input type="tel" id="zap-numero" inputmode="tel" autocomplete="tel" placeholder="(51) 99999-0000" value="${escapar(numeroTxt)}"></label>
<div class="canal-aviso"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.5 20h19Z"/><path d="M12 10v4.5M12 17.5v.01"/></svg><p><strong>Use um chip só para ${escapar(nomeAgente)}.</strong> Nunca conecte aqui o seu WhatsApp pessoal, nem o chip de outro agente. ${aviso1 ? '' : tx('Trocar o seu número não muda o chip do agente.')}</p></div>
<p class="canal-nota">Pode levar alguns minutos para preparar. Você pode fechar a página.</p>
<div class="canal-acoes"><button type="button" class="acao pri" data-a="ligar">${aviso1 ? tx('Continuar') : tx('Guardar número')}</button><button type="button" class="acao fantasma" data-a="voltar">Cancelar</button></div>` };
  }
  function etapasHtml() {
    const atual = ETAPAS.findIndex(([k]) => k === andamento?.etapa);
    const li = ETAPAS.map(([k, t], i) => `<li class="${i < atual ? 'feito' : i === atual ? 'atual' : ''}"${i === atual ? ' aria-current="step"' : ''}>${i === atual ? anelHtml(20) : '<span aria-hidden="true"></span>'}${t}</li>`).join('');
    return `<ol class="cn-etapas">${li}</ol>${andamento?.texto ? `<p class="canal-nota">${escapar(andamento.texto)}</p>` : ''}`;
  }
  function vistaLigando() {
    return { selo: ['neutro', tx('Ligando')], html: txHtml`<h4 tabindex="-1" data-foco>Deixando o WhatsApp pronto</h4><div data-vivo role="status" aria-live="polite">${etapasHtml()}</div>${nota(tx('Pode fechar a página: quando você voltar, ela continua daqui.'))}` };
  }
  function vistaQr() {
    const sel = ['aviso', tx('Esperando a leitura')];
    if (versao === 0) return { selo: sel, html: txHtml`<h4 tabindex="-1" data-foco>Gerando o código</h4>${aguarde(tx('Gerando o código…'), tx('Leva alguns segundos. Deixe o celular do chip por perto.'))}` };
    return { selo: sel, html: txHtml`<h4 tabindex="-1" data-foco>Leia o código com o celular do chip</h4><div class="canal-zap"><div class="canal-qr grande"><img data-qr src="${rota('/qr')}&v=${encodeURIComponent(versao)}" width="220" height="220" alt="Código para ler com a câmera do WhatsApp no celular do chip"></div><ol class="cn-passos"><li>Abra o WhatsApp no celular do chip.</li><li>Toque em <strong>Aparelhos conectados</strong> e depois em <strong>Conectar um aparelho</strong>.</li><li>Aponte a câmera para o código.</li></ol></div><div class="canal-acoes"><button type="button" class="acao fantasma" data-a="voltar">Cancelar</button></div>` };
  }

  const desenhar = (foco = false) => p.desenhar(vista(), foco);
  const meu = () => ++rodada;
  const mesclar = (d) => { wa = { ...wa, ...d, numero: d.numero !== undefined ? d.numero : wa?.numero }; };

  async function ler(depois = false, cedo = null) {
    try { const d = await (cedo ?? pegar(rota(''))); csrf = d.csrf ?? csrf; wa = d; }
    catch (e) { if (e.status === 404 || e.status === 409) { esconder(); return false; } if (!depois || !wa) wa = { falhou: true }; }
    return true;
  }
  // `cedo`: as duas leituras que a página já disparou ao abrir; o andamento sai junto com o estado, não depois dele.
  async function carregar({ estado: cedoEstado, andamento: cedoAndamento } = {}) {
    desenhar();
    const lendoAndamento = cedoAndamento ?? pegar(rota('/andamento'));
    lendoAndamento.catch(() => {});
    if (!(await ler(false, cedoEstado))) return;
    desenhar();
    // Ligar roda em segundo plano no servidor: quem fechou a página volta e a tela retoma de onde estava.
    try { const a = await lendoAndamento; if (a.estado === 'ligando') { andamento = a; modo = 'ligando'; desenhar(); acompanhar(meu()); } } catch { /* sem andamento: segue o estado */ }
  }
  async function ligar(botao) {
    const campo = p.corpo.querySelector('#zap-numero');
    numeroTxt = campo.value;
    if (!soNumeros(numeroTxt)) { p.erro(tx('Digite o número com DDD, por exemplo (51) 99999-0000.')); campo.focus(); return; }
    p.erro(''); botao.disabled = campo.disabled = true; botao.textContent = tx('Guardando…');
    try {
      const r = await enviar('/api/canal-whatsapp/ligar', csrf, corpo({ numero: numeroTxt.trim() }));
      andamento = r; modo = 'ligando'; desenhar(true); acompanhar(meu());
    } catch (e) { botao.disabled = campo.disabled = false; botao.textContent = wa.numero ? tx('Guardar número') : tx('Continuar'); p.erro(e.message); campo.focus(); }
  }
  const soNumeros = (s) => s.replace(/\D/g, '').length >= 8;
  async function acompanhar(minha) {
    for (;;) {
      await esperar(2000);
      if (minha !== rodada) return;
      let a;
      try { a = await pegar(rota('/andamento')); } catch { continue; } // falha de rede no meio: tenta de novo
      if (minha !== rodada) return;
      if (a.estado === 'ligando') {
        andamento = a;
        const vivo = p.corpo.querySelector('[data-vivo]'); if (vivo) vivo.innerHTML = etapasHtml();
        continue;
      }
      if (a.estado === 'falhou') { modo = 'numero'; numeroTxt = numeroTxt || paraCampo(wa?.numero); desenhar(true); p.erro(a.erro || tx('Não deu certo. Tente de novo em alguns minutos.')); return; }
      await depoisDeLigar(minha); return;
    }
  }
  async function depoisDeLigar(minha) {
    await ler(true);
    if (minha !== rodada) return;
    modo = null; andamento = null;
    if (wa.estado === 'conectado' || wa.estado === 'reconectando') { desenhar(true); aviso(tx('Número guardado')); return; }
    await gerarQr();
  }
  async function gerarQr() {
    const minha = meu(); modo = 'qr'; versao = 0; p.erro(''); desenhar(true);
    try {
      let d = await enviar('/api/canal-whatsapp/conectar', csrf, corpo());
      while (d.estado === 'qr' && minha === rodada) {
        mesclar(d);
        if (d.versao !== versao) { versao = d.versao; desenhar(versao === 1 || ultimoQr === 0); ultimoQr = 1; }
        d = await enviar('/api/canal-whatsapp/esperar', csrf, corpo());
      }
      if (minha !== rodada) return;
      mesclar(d); modo = null; versao = 0; ultimoQr = 0; desenhar(true);
      if (d.estado === 'conectado' || d.estado === 'conectou') aviso(tx('WhatsApp conectado'));
    } catch (e) {
      if (minha !== rodada) return;
      modo = null; versao = 0; ultimoQr = 0; desenhar(true); p.erro(e.message);
    }
  }
  function sair() {
    confirmar({
      titulo: tx('Desconectar o WhatsApp?'),
      texto: tx`${nomeAgente} para de responder por lá até você ler um código novo. O seu número fica guardado para a próxima vez.`,
      sim: tx('Desconectar'),
      fazer: async () => {
        const r = await enviar('/api/canal-whatsapp/desconectar', csrf, corpo());
        // O servidor só desliga se o aparelho saiu mesmo; senão devolve o estado, e o canal continua ligado.
        if (r.estado !== 'desligado') throw new Error(tx`O WhatsApp continua ligado. ${r.texto ?? tx('Tente de novo em um minuto.')}`);
        rodada++; modo = null; mesclar(r); desenhar(true);
        if (r.aviso) aviso(r.aviso, { ms: 8000 }); else aviso(tx('WhatsApp desconectado'));
      },
    });
  }
  p.el.addEventListener('click', async (ev) => {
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
// Devolve a seção (quem chama a põe logo depois do título) e `carregar`, que lê os canais. `carregar` aceita as leituras que a
// página já disparou ({ telegram, whatsapp, andamento }); sem elas, cada painel pede a sua. `comWhatsapp`: o agente conversa pelo
// WhatsApp (todo agente comum, a Revy incluída); esteira e prospecção têm só o Telegram.
export function montarCanais({ id, nomeAgente, aviso, comWhatsapp = false }) {
  const sec = document.createElement('section');
  sec.className = 'onde-falar'; sec.id = 'onde-falar'; sec.setAttribute('aria-labelledby', 'onde-falar-t');
  sec.innerHTML = txHtml`<div class="canais-cab"><h2 id="onde-falar-t">Onde falar com ${escapar(nomeAgente)}</h2><p>${comWhatsapp ? tx('Ligue um canal ou os dois. Você escolhe por onde conversar.') : tx`Ligue o Telegram para conversar com ${escapar(nomeAgente)} pelo celular.`}</p></div><div class="canais-par"></div>`;
  const par = sec.querySelector('.canais-par');
  const paineis = [];
  const escondidos = new Set();
  const esconder = (nome, el) => {
    el.hidden = true; escondidos.add(nome);
    par.classList.toggle('so-um', paineis.length - escondidos.size === 1);
    // Sobrou um canal: a frase fala só dele.
    sec.querySelector('.canais-cab p').textContent = escondidos.has('telegram') ? tx`Ligue o WhatsApp para conversar com ${nomeAgente} pelo celular.` : tx`Ligue o Telegram para conversar com ${nomeAgente} pelo celular.`;
    if (escondidos.size === paineis.length) sec.hidden = true;
  };
  const tg = montarTelegram({ id, nomeAgente, aviso, esconder: () => esconder('telegram', tg.el) });
  paineis.push(tg.el);
  const wa = comWhatsapp ? montarWhatsapp({ id, nomeAgente, aviso, esconder: () => esconder('whatsapp', wa.el) }) : null;
  if (wa) paineis.push(wa.el);
  par.classList.toggle('so-um', paineis.length === 1);
  par.append(...paineis);
  // #whatsapp e #telegram na URL levam ao painel e põem o foco nele (o painel já existe, só o conteúdo chega depois).
  const irAoHash = () => {
    const alvo = { '#telegram': tg.el, '#whatsapp': wa?.el }[location.hash];
    if (!alvo || alvo.hidden) return;
    alvo.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    alvo.focus({ preventScroll: true });
  };
  addEventListener('hashchange', irAoHash);
  return { sec, carregar: async (cedo = {}) => { irAoHash(); await Promise.all([tg.carregar(cedo.telegram), wa?.carregar({ estado: cedo.whatsapp, andamento: cedo.andamento })]); irAoHash(); } };
}
