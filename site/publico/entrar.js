// A página de entrar funciona sem este arquivo: aqui o olho que mostra a senha e a limpeza do navegador.
// O guardado de quem saiu (títulos das conversas, a barra, a imagem da tela da VPS) sai como as páginas do sw-cache.js. A fila de
// mensagens por mandar fica: é trabalho da pessoa, e ela pode só ter perdido a sessão.
try {
  for (const k of Object.keys(localStorage)) if (/^revy:(conversa|trilho):/.test(k)) localStorage.removeItem(k);
  sessionStorage.removeItem('vps-ultimo-quadro');
} catch { /* sem armazenamento */ }
const ver = document.querySelector('.ver'), senha = document.getElementById('senha');
if (ver) {
  ver.hidden = false;
  ver.addEventListener('click', () => {
    const mostrar = senha.type === 'password';
    senha.type = mostrar ? 'text' : 'password';
    ver.setAttribute('aria-pressed', String(mostrar));
  });
  // O navegador não deve guardar a senha como texto comum.
  senha.form.addEventListener('submit', () => { senha.type = 'password'; });
}
