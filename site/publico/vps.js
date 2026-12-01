// Se a tela não responde, troca o iframe por um aviso curto.
const quadro = document.getElementById('tela-vps'), aviso = document.getElementById('vps-aviso');
fetch('/api/tela/estado', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(e => {
  if (e && e.disponivel === false) { quadro.hidden = true; quadro.removeAttribute('src'); aviso.hidden = false; }
}).catch(() => {});
