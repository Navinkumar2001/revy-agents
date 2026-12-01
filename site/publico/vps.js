// O iframe só ganha o src quando o dono tem tela; em qualquer outro caso, o aviso.
const quadro = document.getElementById('tela-vps'), aviso = document.getElementById('vps-aviso');
fetch('/api/tela/estado', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(e => {
  if (e?.disponivel === true) { quadro.src = quadro.dataset.src; quadro.hidden = false; }
  else aviso.hidden = false;
}).catch(() => { aviso.hidden = false; });
