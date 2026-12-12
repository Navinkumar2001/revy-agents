// Primeiro passo da tela Conexões: sem a Composio ligada nada mais funciona, então a página mostra só este cartão.
// A pessoa cola o endereço e a chave que a Composio mostra no painel dela; o servidor confere antes de guardar.
//
//   criarPassoComposio({ api, aoLigar })   api(rota, corpo) -> json ou lança Error com a frase pronta para a pessoa
//   aoLigar({ aviso })                     chamado quando ligou; `aviso` vem se o servidor ligou mas pede atenção
function el(tag, classe, texto) { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; }

function campo(rotulo, tipo, dica) {
  const label = el('label', 'passo-campo'), input = el('input');
  input.type = tipo; input.required = true; input.autocomplete = 'off'; input.spellcheck = false; input.placeholder = dica;
  label.append(el('span', null, rotulo), input);
  return { label, input };
}

export function criarPassoComposio({ api, aoLigar = () => {} }) {
  const raiz = el('article', 'passo-composio bloco vidro'); raiz.setAttribute('aria-labelledby', 't-passo');
  const titulo = el('h2', null, 'Ligue a Composio'); titulo.id = 't-passo';
  const intro = el('p', 'passo-intro', 'É por ela que a Revy entra nos seus apps. Leva uns minutos, uma vez só.');

  const passos = el('ol', 'passo-lista');
  const um = el('li'), t1 = el('span'); um.append(t1); t1.append('Crie sua conta em ');
  const site = el('a', null, 'composio.dev'); site.href = 'https://composio.dev'; site.target = '_blank'; site.rel = 'noopener noreferrer'; t1.append(site, '.');
  const passo = (t) => { const li = el('li'); li.append(el('span', null, t)); return li; };
passos.append(um, passo('No painel dela, copie o endereço do MCP e a chave.'), passo('Cole os dois aqui.'));

  const form = el('form', 'passo-form'); form.noValidate = false;
  const url = campo('Endereço', 'url', 'https://…'), chave = campo('Chave', 'password', 'Cole a chave');
  const botao = el('button', 'primary-button passo-ligar', 'Conferir e ligar'); botao.type = 'submit';
  const msg = el('p', 'passo-msg'); msg.setAttribute('role', 'status');
  form.append(url.label, chave.label, botao, msg);
  raiz.append(titulo, intro, passos, form);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (botao.disabled) return;
    botao.disabled = url.input.disabled = chave.input.disabled = true; botao.textContent = 'Conferindo…';
    msg.textContent = ''; msg.classList.remove('erro');
    try {
      const r = await api('/api/composio/ligar', { url: url.input.value.trim(), chave: chave.input.value.trim() });
      chave.input.value = ''; url.input.value = '';
      aoLigar({ aviso: r?.aviso });
      return;
    } catch (err) {
      msg.textContent = err.message || 'Não consegui ligar agora. Tente de novo.'; msg.classList.add('erro');
    }
    botao.disabled = url.input.disabled = chave.input.disabled = false; botao.textContent = 'Conferir e ligar';
  });
  return raiz;
}
