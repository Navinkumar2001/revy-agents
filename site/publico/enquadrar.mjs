// Enquadrar a foto do perfil: arrastar dentro do círculo e aproximar (controle, roda, pinça, teclado), com a prévia
// redonda. O que sobe é o quadrado já recortado (LADO x LADO), então a foto sai igual em todo lugar em que aparece.
import { tx, txHtml } from './idioma.mjs';

export const LADO = 512;
const ZOOM_MAX = 4;

// O recorte em pixels da imagem. `zoom` 1 é a imagem cobrindo o quadrado; `cx` e `cy` são o centro do recorte, e nunca
// deixam sobrar borda.
export function recorte({ largura, altura, zoom = 1, cx = largura / 2, cy = altura / 2 }) {
  const z = Math.min(ZOOM_MAX, Math.max(1, zoom)), lado = Math.min(largura, altura) / z;
  const dentro = (v, total) => Math.min(total - lado / 2, Math.max(lado / 2, v));
  return { zoom: z, lado, cx: dentro(cx, largura), cy: dentro(cy, altura) };
}

let janela;
function montar() {
  janela = document.createElement('dialog');
  janela.className = 'enquadrar'; janela.id = 'enquadrar'; janela.setAttribute('aria-labelledby', 'enq-titulo');
  janela.innerHTML = txHtml(`<h2 id="enq-titulo">Enquadre a foto</h2>
<canvas id="enq-palco" width="${LADO}" height="${LADO}" tabindex="0" role="img" aria-label="Sua foto. Arraste para mover; as setas movem e as teclas mais e menos aproximam."></canvas>
<div class="enq-controle"><input type="range" id="enq-zoom" min="1" max="${ZOOM_MAX}" step="0.01" value="1" aria-label="Aproximar"><canvas id="enq-previa" width="112" height="112" aria-hidden="true"></canvas></div>
<p class="enq-dica">Arraste a foto para centralizar.</p>
<div class="enq-botoes"><button type="button" class="text-button" id="enq-cancelar">Cancelar</button><button type="button" class="primary-button" id="enq-salvar">Salvar foto</button></div>`);
  document.body.append(janela);
}

/** Abre o popup com a imagem (ImageBitmap) centralizada. Volta o JPEG em base64, ou null se a pessoa desistir. */
export function enquadrar(imagem) {
  if (!janela) montar();
  const $ = sel => janela.querySelector(sel);
  const palco = $('#enq-palco'), previa = $('#enq-previa'), zoom = $('#enq-zoom');
  let r = recorte({ largura: imagem.width, altura: imagem.height });
  const desenhar = (tela) => {
    const c = tela.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, tela.width, tela.height);
    c.imageSmoothingQuality = 'high';
    c.drawImage(imagem, r.cx - r.lado / 2, r.cy - r.lado / 2, r.lado, r.lado, 0, 0, tela.width, tela.height);
  };
  const mudar = (novo) => {
    r = recorte({ largura: imagem.width, altura: imagem.height, ...r, ...novo });
    zoom.value = String(r.zoom); desenhar(palco); desenhar(previa);
    palco.dataset.recorte = [r.zoom, r.cx, r.cy].map(n => Math.round(n * 100) / 100).join(' ');
  };
  // `dx`, `dy` em pixels da tela: a foto acompanha o dedo, então o recorte anda ao contrário.
  const mover = (dx, dy) => { const k = r.lado / palco.getBoundingClientRect().width; mudar({ cx: r.cx - dx * k, cy: r.cy - dy * k }); };

  const dedos = new Map();
  const distancia = () => { const [a, b] = [...dedos.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  palco.onpointerdown = e => { e.preventDefault(); palco.focus(); palco.setPointerCapture(e.pointerId); dedos.set(e.pointerId, { x: e.clientX, y: e.clientY }); };
  palco.onpointermove = e => {
    const antes = dedos.get(e.pointerId);
    if (!antes) return;
    const d = dedos.size === 2 ? distancia() : 0;
    dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (dedos.size === 2) { if (d) mudar({ zoom: r.zoom * distancia() / d }); }
    else mover(e.clientX - antes.x, e.clientY - antes.y);
  };
  palco.onpointerup = palco.onpointercancel = e => dedos.delete(e.pointerId);
  palco.onwheel = e => { e.preventDefault(); mudar({ zoom: r.zoom * Math.exp(-e.deltaY / 600) }); };
  palco.onkeydown = e => {
    const passo = e.shiftKey ? 40 : 10;
    const seta = { ArrowLeft: [-passo, 0], ArrowRight: [passo, 0], ArrowUp: [0, -passo], ArrowDown: [0, passo] }[e.key];
    if (seta) mover(...seta);
    else if (e.key === '+' || e.key === '=') mudar({ zoom: r.zoom * 1.1 });
    else if (e.key === '-') mudar({ zoom: r.zoom / 1.1 });
    else return;
    e.preventDefault();
  };
  zoom.oninput = () => mudar({ zoom: Number(zoom.value) });

  return new Promise(volta => {
    let saida = null;
    $('#enq-salvar').onclick = () => {
      const tela = document.createElement('canvas'); tela.width = tela.height = LADO; desenhar(tela);
      saida = tela.toDataURL('image/jpeg', .9).split(',')[1];
      janela.close();
    };
    $('#enq-cancelar').onclick = () => janela.close();
    janela.addEventListener('close', () => volta(saida), { once: true });
    janela.showModal(); mudar({}); palco.focus();
  });
}
