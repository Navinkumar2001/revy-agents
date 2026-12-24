// As páginas da porta: a limpeza do navegador, o olho que mostra a senha, a espera nos botões, o bilhete e o código que chegam depois do #.
// O guardado de quem saiu (títulos das conversas, a barra, a imagem da tela da VPS) sai como as páginas do sw-cache.js. A fila de
// mensagens por mandar fica: é trabalho da pessoa, e ela pode só ter perdido a sessão.
try {
  for (const k of Object.keys(localStorage)) if (/^revy:(conversa|trilho):/.test(k)) localStorage.removeItem(k);
  sessionStorage.removeItem('vps-ultimo-quadro');
} catch { /* sem armazenamento */ }
const id = (nome) => document.getElementById(nome);
const ver = document.querySelector('.ver'), senha = id('senha');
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

// Enquanto o servidor não responde, o botão trava e diz o que está acontecendo.
const esperar = (botao, espera) => { botao.disabled = espera; [...botao.children].forEach((s, i) => { s.hidden = espera === (i === 0); }); };
const acao = document.querySelector('.acao');
acao?.form?.addEventListener('submit', () => esperar(acao, true));
// Voltou pelo botão do navegador: a página vem como estava, ainda esperando.
addEventListener('pageshow', (e) => { if (e.persisted && acao) esperar(acao, false); });

// O que vem depois do # não vai ao servidor nem a registro nenhum. Sai do endereço antes de ser usado.
const chegou = location.hash.slice(1), limpar = () => history.replaceState(null, '', location.pathname + location.search);
const bilhete = id('bilhete');
if (bilhete) {
  if (chegou) { limpar(); bilhete.elements.bilhete.value = chegou; bilhete.submit(); }
  else location.replace('/entrar');
}
const codigo = id('codigo');
if (codigo) {
  if (chegou) { limpar(); codigo.value = chegou; id('usuario').focus(); }
  // Trocar de idioma não perde o código.
  for (const a of document.querySelectorAll('.idiomas a')) a.addEventListener('click', () => { a.hash = codigo.value; });
}

// Dentro do app de desktop quem prova que é a pessoa é ele: um botão basta.
const peloApp = id('pelo-app');
if (peloApp && window.revyApp?.entrar) {
  document.querySelector('.pelo-app').remove();
  peloApp.hidden = false;
  peloApp.addEventListener('click', async () => {
    esperar(peloApp, true);
    if (await window.revyApp.entrar().catch(() => false)) location.replace('/');
    else esperar(peloApp, false);
  });
}
