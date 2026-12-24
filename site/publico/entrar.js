// As páginas da porta: a limpeza do navegador, o olho que mostra a senha, a espera nos botões, o Google, e o que chega depois do # (o
// bilhete, o código e a volta do Google).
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
const acao = document.querySelector('.acao'), google = document.querySelector('.google'), ida = id('ida');
acao?.form?.addEventListener('submit', () => esperar(acao, true));
// Voltou pelo botão do navegador: a página vem como estava, ainda esperando.
addEventListener('pageshow', (e) => { if (e.persisted) { if (acao) esperar(acao, false); if (google) google.disabled = false; } });

// O que vem depois do # não vai ao servidor nem a registro nenhum. Sai do endereço antes de ser usado.
const chegou = location.hash.slice(1), limpar = () => history.replaceState(null, '', location.pathname + location.search);
const bilhete = id('bilhete');
if (bilhete) {
  if (chegou) { limpar(); bilhete.elements.bilhete.value = chegou; bilhete.submit(); }
  else location.replace('/entrar');
}
// A volta do Google, e a ida que o app abriu neste navegador: vira um POST para este mesmo endereço.
const trazido = id('trazido');
if (trazido) {
  if (chegou) {
    limpar();
    for (const [name, value] of new URLSearchParams(chegou)) trazido.append(Object.assign(document.createElement('input'), { type: 'hidden', name, value }));
    trazido.submit();
  } else location.replace('/entrar');
}
const codigo = id('codigo');
if (codigo) {
  // Quem vai ao Google e volta sem conta (desistiu, código errado) encontra o código como deixou.
  const guardado = (v) => { try { return v === undefined ? sessionStorage.getItem('codigo') : sessionStorage.setItem('codigo', v); } catch { return null; } };
  if (chegou) { limpar(); codigo.value = chegou; id('usuario').focus(); } else if (!codigo.value) codigo.value = guardado() ?? '';
  addEventListener('pagehide', () => guardado(codigo.value));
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

// ---- Google ----
// Criando a conta com código, ele vai junto; a senha não. O código vazio se resolve aqui.
ida?.addEventListener('submit', (e) => {
  if (codigo && !codigo.reportValidity()) return e.preventDefault();
  if (codigo) ida.elements.codigo.value = codigo.value;
  google.disabled = true;
});
const dizer = (texto) => {
  const aviso = document.querySelector('.erro') ?? Object.assign(document.createElement('p'), { className: 'erro', role: 'alert' });
  aviso.textContent = texto; aviso.hidden = !texto; if (!aviso.isConnected) acao.before(aviso);
};
// O app antigo abre o Google na própria janela, e o Google recusa: melhor não oferecer.
if (google && window.revyApp && !window.revyApp.google) { google.remove(); document.querySelector('.ou')?.remove(); }
if (google && window.revyApp?.google) {
  const [dizia, noNavegador] = google.querySelectorAll('span'), esperando = (sim) => { dizia.hidden = sim; noNavegador.hidden = !sim; };
  const pedir = async (doApp) => {
    const r = await fetch('/entrar/google', { method: 'POST', body: new URLSearchParams({ ...doApp, ...(codigo && { codigo: codigo.value }) }) }), d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.erro ?? ''), { codigo: d.codigo });
    return d;
  };
  // Passou da hora de provar que é a pessoa: o app entra de novo e o pedido segue.
  const pedirDeNovo = async (doApp) => { try { return await pedir(doApp); } catch (e) { if (e.codigo !== 'entre-de-novo' || !(await window.revyApp.entrar().catch(() => false))) throw e; return pedir(doApp); } };
  let vez = 0; // o botão segue valendo enquanto espera: clicar abre o navegador de novo
  google.addEventListener('click', async (e) => {
    e.preventDefault();
    if (codigo && !codigo.reportValidity()) return;
    const esta = ++vez; dizer(''); esperando(true);
    try { if (await (await import('/google-no-app.mjs')).googleNoApp(pedirDeNovo)) return; } catch (falha) { if (esta === vez) dizer(falha.message); }
    if (esta === vez) esperando(false);
  });
}
// Na primeira abertura a senha também pede que se tenha acabado de entrar. Dentro do app ele resolve isso sozinho.
if (location.pathname === '/entrar/comecar' && window.revyApp?.entrar) id('conta').addEventListener('submit', async (e) => {
  e.preventDefault();
  await window.revyApp.entrar().catch(() => false);
  e.target.submit();
});
