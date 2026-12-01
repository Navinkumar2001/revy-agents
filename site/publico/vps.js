// Dirige o noVNC direto (o vnc.html dele usa script inline, barrado pela CSP do painel).
// A página abre com o carregamento à mostra; o canvas só aparece no evento connect do noVNC.
const caixa = document.querySelector('main.vps'), tela = document.getElementById('vps-tela');
const carregando = document.getElementById('vps-carregando'), aviso = document.getElementById('vps-aviso');
const ESPERA_MS = 15000;
let pronta = false, encerrada = false;

const avisar = (texto, recarregar) => {
  if (encerrada) return;
  encerrada = true;
  caixa.classList.remove('pronta'); caixa.classList.add('caiu'); caixa.removeAttribute('aria-busy');
  carregando.hidden = true;
  aviso.replaceChildren(document.createTextNode(texto));
  if (recarregar) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Recarregar'; b.onclick = () => location.reload(); aviso.append(b); }
  aviso.hidden = false;
};

try {
  const r = await fetch('/api/tela/estado', { cache: 'no-store' });
  if (r.status === 403) avisar('Só o dono vê esta tela.');
  else if (!r.ok || (await r.json())?.disponivel !== true) avisar('A tela da VPS não está respondendo.', true);
  else {
    const { default: RFB } = await import('/tela/core/rfb.js');
    const rfb = new RFB(tela, `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/tela/websockify`);
    rfb.scaleViewport = true;
    rfb.resizeSession = false;
    const prazo = setTimeout(() => { if (!pronta) { avisar('A tela da VPS demorou para responder.', true); rfb.disconnect(); } }, ESPERA_MS);
    rfb.addEventListener('connect', () => {
      clearTimeout(prazo);
      if (encerrada) return;
      pronta = true;
      caixa.classList.add('pronta'); caixa.removeAttribute('aria-busy');
      carregando.hidden = true;
    });
    rfb.addEventListener('disconnect', () => {
      clearTimeout(prazo);
      avisar(pronta ? 'A conexão com a tela caiu.' : 'Não deu para conectar à tela da VPS.', true);
    });
  }
} catch { avisar('A tela da VPS não está respondendo.', true); }
