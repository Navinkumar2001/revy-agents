// O avatar do menu: foto ou inicial da pessoa da sessão, e o menu com Meu perfil, Pessoas e Sair.
const botao = document.getElementById('eu-botao'), menu = document.getElementById('eu-menu');
const PAPEL = { dono: 'Dono', colaborador: 'Colaborador' };

export function pintarAvatar(perfil, versao = '') {
  for (const av of document.querySelectorAll('.eu-av')) {
    if (perfil.foto) {
      const img = document.createElement('img');
      img.src = `/api/perfil/foto?pessoa=${encodeURIComponent(perfil.id)}${versao ? '&v=' + versao : ''}`; img.alt = '';
      av.replaceChildren(img);
    } else av.replaceChildren(document.createTextNode([...perfil.nome][0]?.toUpperCase() ?? '?'));
  }
  document.getElementById('eu-nome').textContent = perfil.nome.split(' ')[0];
  document.getElementById('eu-menu-nome').textContent = perfil.nome;
  document.getElementById('eu-menu-papel').textContent = PAPEL[perfil.papel] ?? '';
  botao.setAttribute('aria-label', `${perfil.nome}: abrir menu`);
}

function abrir(aberto, foco) {
  menu.hidden = !aberto; botao.setAttribute('aria-expanded', String(aberto));
  if (aberto && foco) menu.querySelector('[role=menuitem]')?.focus();
  if (!aberto && foco) botao.focus();
}
if (botao && menu) {
  botao.addEventListener('click', () => abrir(menu.hidden, false));
  botao.addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); abrir(true, true); } });
  menu.addEventListener('keydown', e => {
    const itens = [...menu.querySelectorAll('[role=menuitem]')], i = itens.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); abrir(false, true); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); itens[(i + (e.key === 'ArrowDown' ? 1 : -1) + itens.length) % itens.length].focus(); }
    else if (e.key === 'Tab') abrir(false, false);
  });
  document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target) && !botao.contains(e.target)) abrir(false, false); });
  fetch('/api/perfil', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(p => { if (p) pintarAvatar(p); }).catch(() => {});
}

// O Conversar leva a tela de onde a pessoa veio; o servidor confere o nome antes de usar.
document.getElementById('fab-conversa')?.addEventListener('click', e => {
  const q = new URLSearchParams(location.search), p = location.pathname, de = new URLSearchParams();
  const ligar = (tipo, chave) => { if (q.get(chave)) { de.set('de', tipo); de.set(chave, q.get(chave)); } };
  if (p === '/skill') ligar('skill', 'skill'); else if (p === '/projetos') ligar('projeto', 'projeto'); else if (p === '/pessoas') ligar('pessoa', 'pessoa');
  else if (p === '/') de.set('de', location.hash === '#rotinas' ? 'rotinas' : 'mapa');
  if (de.size) { e.preventDefault(); location.href = '/conversa?' + de; }
});

// O item Tela só aparece para o dono, quando a VPS tem a tela. Qualquer erro deixa escondido.
fetch('/api/tela/estado', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(e => {
  if (e?.disponivel === true) document.querySelector('#trilho a[data-s="tela"]')?.removeAttribute('hidden');
}).catch(() => {});
