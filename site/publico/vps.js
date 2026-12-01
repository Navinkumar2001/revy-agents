// Dirige o noVNC direto (o vnc.html dele usa script inline, barrado pela CSP do painel).
const tela = document.getElementById('vps-tela'), aviso = document.getElementById('vps-aviso');
const avisar = (texto, recarregar) => {
  aviso.textContent = texto;
  if (recarregar) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Recarregar'; b.onclick = () => location.reload(); aviso.append(b); }
  aviso.hidden = false;
};
try {
  const r = await fetch('/api/tela/estado', { cache: 'no-store' });
  if (r.status === 403) avisar('Só o dono vê esta tela.');
  else if (!r.ok || (await r.json())?.disponivel !== true) avisar('A tela da VPS não está respondendo.');
  else {
    const { default: RFB } = await import('/tela/core/rfb.js');
    const rfb = new RFB(tela, `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/tela/websockify`);
    rfb.scaleViewport = true;
    rfb.resizeSession = false;
    rfb.addEventListener('disconnect', () => { tela.hidden = true; avisar('A conexão com a tela caiu. Recarregue a página.', true); });
    tela.hidden = false;
  }
} catch { avisar('A tela da VPS não está respondendo.'); }
