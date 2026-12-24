// A página de entrar funciona sem este arquivo: aqui só o olho que mostra a senha.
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
