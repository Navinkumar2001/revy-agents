// Primeiro passo da tela Conexões: sem a Composio ligada nada mais funciona, então a página mostra só este cartão.
// O endereço do MCP é sempre o mesmo (ENDERECO_COMPOSIO); a pessoa só cola a chave da conta dela (ck_…), e o servidor
// confere antes de guardar.
//
//   criarPassoComposio({ api, aoLigar })   api(rota, corpo) -> json ou lança Error com a frase pronta para a pessoa
//   aoLigar({ aviso })                     chamado quando ligou; `aviso` vem se o servidor ligou mas pede atenção
import { tx } from './idioma.mjs';
export const ENDERECO_COMPOSIO = 'https://connect.composio.dev/mcp';

function el(tag, classe, texto) { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; }

function campo(rotulo, tipo, dica) {
  const label = el('label', 'passo-campo'), input = el('input');
  input.type = tipo; input.required = true; input.autocomplete = 'off'; input.spellcheck = false; input.placeholder = dica;
  label.append(el('span', null, rotulo), input);
  return { label, input };
}

export function criarPassoComposio({ api, aoLigar = () => {} }) {
  const raiz = el('article', 'passo-composio bloco vidro'); raiz.setAttribute('aria-labelledby', 't-passo');
  const titulo = el('h2', null, tx('Ligue a Composio')); titulo.id = 't-passo';
  const intro = el('p', 'passo-intro', tx('É por ela que o Revy Agents entra nos seus apps. Leva uns minutos, uma vez só.'));

  const passos = el('ol', 'passo-lista');
  const um = el('li'), t1 = el('span'); um.append(t1); t1.append(tx('Crie sua conta em '));
  const site = el('a', null, 'composio.dev'); site.href = 'https://composio.dev'; site.target = '_blank'; site.rel = 'noopener noreferrer'; t1.append(site, '.');
  const passo = (...partes) => { const li = el('li'), s = el('span'); s.append(...partes); li.append(s); return li; };
  const negrito = (t) => el('strong', null, t);
  passos.append(um,
    passo(tx('No painel da Composio, abra '), negrito(tx('Settings')), tx(' e depois '), negrito(tx('Sessions & API Key')), '.'),
    passo(tx('Em '), negrito(tx('API Key')), tx(', clique em '), negrito(tx('Copy')), tx('. A chave começa com '), el('code', null, 'ck_'), '.'),
    passo(tx('Cole a chave aqui embaixo.')));

  const form = el('form', 'passo-form'); form.noValidate = false;
  const chave = campo(tx('Chave da Composio'), 'password', 'ck_…');
  const botao = el('button', 'primary-button passo-ligar', tx('Conferir e ligar')); botao.type = 'submit';
  const msg = el('p', 'passo-msg'); msg.setAttribute('role', 'status');
  form.append(chave.label, botao, msg);
  raiz.append(titulo, intro, passos, form);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (botao.disabled) return;
    botao.disabled = chave.input.disabled = true; botao.textContent = tx('Conferindo…');
    msg.textContent = ''; msg.classList.remove('erro');
    try {
      const r = await api('/api/composio/ligar', { url: ENDERECO_COMPOSIO, chave: chave.input.value.trim() });
      chave.input.value = '';
      aoLigar({ aviso: r?.aviso });
      return;
    } catch (err) {
      msg.textContent = err.message || tx('Não consegui ligar agora. Tente de novo.'); msg.classList.add('erro');
    }
    botao.disabled = chave.input.disabled = false; botao.textContent = tx('Conferir e ligar');
  });
  return raiz;
}
