// A casca de um painel de canal ("Onde falar com <agente>"): cabeçalho (marca, nome, selo de estado) e um corpo que o canal
// redesenha inteiro a cada estado; mais as peças que os canais repetem (selo, espera, copiar, link de fora e o diálogo de
// desconectar). Quem usa: telegram-conexao.mjs (todo agente) e canais.mjs (a seção e o painel do outro canal da Revy).
// O servidor decide o que é verdade; aqui só se desenha. Segredo (token, QR, código) nunca entra em URL de rota nem em log.
import { tx, txHtml } from './idioma.mjs';
import { escapar } from '/personagens.mjs';
import { anelHtml } from '/espera.mjs';

export const link = (href, texto, classe = '') => `<a${classe ? ` class="${classe}"` : ''} href="${escapar(href)}" target="_blank" rel="noopener noreferrer">${texto}</a>`;
export const nota = (t) => `<p class="canal-nota">${t}</p>`;
const SELO = { ok: 'ok', ruim: 'ruim', aviso: 'aviso', neutro: 'neutro' };
export const seloHtml = (tom, texto) => `<span class="canal-selo ${SELO[tom] ?? 'neutro'}"><i aria-hidden="true"></i>${escapar(texto)}</span>`;
export const copiar = (rotulo, valor, nome) => txHtml`<div class="cn-copia"><span>${rotulo}</span><code>${escapar(valor)}</code><button type="button" class="acao" data-copiar="${escapar(valor)}" aria-label="Copiar ${nome}">Copiar</button></div>`;
export const aguarde = (texto, apoio = '') => `<div class="aguarde" role="status" aria-live="polite">${anelHtml()}<span class="aguarde-txt"><span class="aguarde-etapa">${escapar(texto)}</span>${apoio ? `<span class="aguarde-apoio">${escapar(apoio)}</span>` : ''}</span></div>`;

// Diálogo de confirmação único da página (o desenho do Apagar). `fazer` lança com a frase do servidor: o erro fica no diálogo.
let dialogo;
export function confirmar({ titulo, texto, sim, fazer }) {
  if (!dialogo) {
    dialogo = document.createElement('dialog');
    dialogo.className = 'apagar vidro'; dialogo.setAttribute('aria-labelledby', 'cn-dlg-t'); dialogo.setAttribute('aria-describedby', 'cn-dlg-x');
    dialogo.innerHTML = txHtml('<span class="apagar-icone" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 15l6-6M10.5 6.5l1.8-1.8a4 4 0 0 1 5.7 5.7l-1.8 1.8M13.5 17.5l-1.8 1.8a4 4 0 0 1-5.7-5.7l1.8-1.8"/></svg></span><h2 id="cn-dlg-t"></h2><p id="cn-dlg-x"></p><p class="apagar-erro" role="alert" data-erro></p><div class="apagar-bts"><button type="button" class="acao fantasma" data-nao>Cancelar</button><button type="button" class="acao perigo cheio" data-sim></button></div>');
    document.body.append(dialogo);
    dialogo.querySelector('[data-nao]').addEventListener('click', () => dialogo.close());
    dialogo.addEventListener('cancel', (ev) => { if (dialogo.querySelector('[data-sim]').disabled) ev.preventDefault(); });
  }
  const botao = dialogo.querySelector('[data-sim]'), erro = dialogo.querySelector('[data-erro]'), nao = dialogo.querySelector('[data-nao]');
  dialogo.querySelector('#cn-dlg-t').textContent = titulo; dialogo.querySelector('#cn-dlg-x').textContent = texto;
  erro.textContent = ''; botao.textContent = sim; botao.disabled = nao.disabled = false;
  botao.onclick = async () => {
    botao.disabled = nao.disabled = true; botao.textContent = tx('Desconectando…'); erro.textContent = '';
    try { await fazer(); dialogo.close(); }
    catch (e) { erro.textContent = e.message || tx('Não foi possível desconectar. Tente de novo.'); botao.disabled = nao.disabled = false; botao.textContent = sim; }
  };
  dialogo.showModal(); nao.focus();
}
// Um painel: `marca` é o miolo do SVG ({ vb, miolo }). `foco` leva o foco ao título do passo novo.
export function painel({ id, nome, marca }) {
  const el = document.createElement('section');
  el.className = 'canal vidro'; el.id = id; el.tabIndex = -1; el.setAttribute('aria-labelledby', `${id}-t`);
  const svg = marca ? `<svg viewBox="${marca.vb}" aria-hidden="true">${marca.miolo}</svg>` : '';
  el.innerHTML = `<header class="canal-cab"><span class="canal-marca ${id}">${svg}</span><h3 id="${id}-t">${nome}</h3><span class="canal-selo-lugar"></span></header><div class="canal-corpo"></div><p class="erro canal-erro" role="alert" hidden></p>`;
  const corpo = el.querySelector('.canal-corpo'), lugar = el.querySelector('.canal-selo-lugar'), alerta = el.querySelector('.canal-erro');
  // Copiar: o valor vai para a área de transferência; sem ela, ele está à vista para copiar à mão.
  el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button[data-copiar]'); if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copiar); b.textContent = tx('Copiado'); setTimeout(() => { b.textContent = tx('Copiar'); }, 1600); }
    catch { /* sem área de transferência */ }
  });
  return {
    el, corpo, alerta,
    desenhar({ selo, html }, foco = false) {
      lugar.innerHTML = seloHtml(...selo); corpo.innerHTML = html; alerta.hidden = true;
      if (foco) (corpo.querySelector('[data-foco]') ?? corpo.querySelector('h4'))?.focus({ preventScroll: false });
    },
    erro(texto) { alerta.textContent = texto; alerta.hidden = !texto; },
  };
}
