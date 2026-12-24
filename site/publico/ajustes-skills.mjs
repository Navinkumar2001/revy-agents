// A aba Skills dos Ajustes: cada skill com quem a usa (rostos) e a skill nova. Sem escolha gravada a skill vale para todo
// agente, inclusive o que for criado depois. A skill nova é escrita na conversa, como sempre: aqui só se diz o nome, o
// que ela faz e quem usa.
import { tx } from './idioma.mjs';
import { slugDeSkill } from './criar.mjs';
import { criarJanela } from '/agente-janelas.mjs';
import { mostrarAviso } from '/toast.mjs';
import { botao, cartao, chave, esc, ler, pedir, pintarCores, rosto, selo, svg } from '/ajustes-pecas.mjs';

export const NOVA_SKILL = 'revy-skill-nova';
const MAX_ROSTOS = 5;

export async function montarSkills(lugar, dados) {
  lugar.innerHTML = cartao(`<p class="aj-vazio">${tx('Lendo…')}</p>`);
  const { skills } = await ler('/api/skills/lista');
  const agentes = dados.agentes, quemUsa = dados.quemUsa;
  const usam = (nome) => (quemUsa[nome] ? agentes.filter((a) => quemUsa[nome].includes(a.id)) : null);
  const rostos = (nome) => {
    const lista = usam(nome);
    if (!lista) return `<span class="aj-quem-texto">${tx('Todos os agentes')}</span>`;
    if (!lista.length) return `<span class="aj-quem-texto">${tx('Ninguém')}</span>`;
    return `<span class="aj-pilha" role="img" aria-label="${esc(lista.map((a) => a.nome).join(', '))}">${lista.slice(0, MAX_ROSTOS).map((a) => rosto(a, 36)).join('')}${lista.length > MAX_ROSTOS ? `<b>+${lista.length - MAX_ROSTOS}</b>` : ''}</span>`;
  };
  const pintar = () => {
    lugar.innerHTML = cartao(skills.map((s) => `<button type="button" class="aj-linha aj-clica" data-a="skill" data-v="${esc(s.nome)}">${selo('skill', 'verde')}<span class="aj-txt"><b>${esc(s.titulo || s.nome)}</b><span>${esc(s.descricao)}</span></span>${rostos(s.nome)}${svg('seta')}</button>`).join('') || `<p class="aj-vazio">${tx('Nenhuma skill no índice compartilhado.')}</p>`,
      { titulo: tx('Skills e quem usa'), lado: botao('nova', `${svg('mais')}${tx('Nova skill')}`, 'cheio'), classe: 'aj-denso' });
    pintarCores(lugar);
  };

  // O bloco "Quem usa" das duas janelas. `escolhidos`: null (todos) ou o conjunto de ids. Devolve a leitura do que ficou.
  function quem(lugarDoBloco, escolhidos) {
    let todos = escolhidos === null;
    const marcados = new Set(escolhidos ?? agentes.map((a) => a.id));
    const desenhar = () => {
      lugarDoBloco.innerHTML = `<div class="aj-linha aj-todos"><span class="aj-txt"><b>${tx('Todos os agentes')}</b><span>${tx('Vale também para os que você criar depois.')}</span></span>${chave('todos', todos, tx('Todos os agentes'))}</div>`
        + `<div class="aj-quem">${agentes.map((a) => `<button type="button" class="aj-escolhe" data-v="${esc(a.id)}" aria-pressed="${todos || marcados.has(a.id)}">${rosto(a)}<span>${esc(a.nome)}</span></button>`).join('')}</div>`;
      pintarCores(lugarDoBloco);
    };
    lugarDoBloco.onclick = (ev) => {
      const b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.a === 'todos') { todos = !todos; desenhar(); lugarDoBloco.querySelector('[data-a="todos"]').focus(); return; }
      const id = b.dataset.v;
      // Com "todos" ligado, tocar num rosto tira só ele.
      if (todos) { todos = false; marcados.clear(); for (const a of agentes) marcados.add(a.id); }
      if (marcados.has(id)) marcados.delete(id); else marcados.add(id);
      desenhar(); lugarDoBloco.querySelector(`[data-v="${CSS.escape(id)}"]`).focus();
    };
    desenhar();
    return () => (todos ? null : agentes.filter((a) => marcados.has(a.id)).map((a) => a.id));
  }

  const janela = criarJanela({ id: 'dlg-skill', classe: 'aj-janela', titulo: tx('Skill') });
  const guardar = async (nome, lista) => {
    await pedir('/api/ajustes/skill', { skill: nome, agentes: lista });
    if (lista === null) delete quemUsa[nome]; else quemUsa[nome] = lista;
  };
  const abrirSkill = (s) => {
    janela.titulo.textContent = s.titulo || s.nome;
    janela.meio.innerHTML = `<p class="aj-janela-texto">${esc(s.descricao)}</p><h3>${tx('Quem usa')}</h3><div id="aj-bloco-quem"></div><p class="cf-erro" role="alert" hidden></p>`;
    janela.pe.innerHTML = `<button type="button" class="cf-bt cheio" data-ok>${tx('Salvar')}</button><a class="cf-bt" href="/skill?skill=${encodeURIComponent(s.nome)}">${tx('Abrir a skill')}</a>`;
    janela.pe.hidden = false;
    const escolhido = quem(janela.meio.querySelector('#aj-bloco-quem'), quemUsa[s.nome] ?? null);
    janela.pe.querySelector('[data-ok]').onclick = async (ev) => {
      ev.target.disabled = true;
      try { await guardar(s.nome, escolhido()); janela.fechar(); pintar(); lugar.querySelector(`[data-v="${CSS.escape(s.nome)}"]`)?.focus(); mostrarAviso(tx('Salvo')); }
      catch (e) { const p = janela.meio.querySelector('.cf-erro'); p.textContent = e.message; p.hidden = false; ev.target.disabled = false; }
    };
    janela.abrir();
  };
  const abrirNova = () => {
    janela.titulo.textContent = tx('Nova skill');
    janela.meio.innerHTML = `<form id="aj-nova"><label class="aj-campo">${tx('Nome')}<input id="aj-nova-nome" maxlength="64" required autocomplete="off"></label><label class="aj-campo">${tx('O que ela faz')}<textarea id="aj-nova-faz" rows="3" maxlength="1000" required></textarea></label><h3>${tx('Quem usa')}</h3><div id="aj-bloco-quem"></div><p class="cf-erro" role="alert" hidden></p></form>`;
    janela.pe.innerHTML = `<button type="submit" form="aj-nova" class="cf-bt cheio">${tx('Escrever na conversa')}</button><button type="button" class="cf-bt" data-fechar>${tx('Cancelar')}</button>`;
    janela.pe.hidden = false;
    const escolhido = quem(janela.meio.querySelector('#aj-bloco-quem'), null);
    janela.meio.querySelector('form').onsubmit = async (ev) => {
      ev.preventDefault();
      const erro = janela.meio.querySelector('.cf-erro'), nome = slugDeSkill(janela.meio.querySelector('#aj-nova-nome').value), faz = janela.meio.querySelector('#aj-nova-faz').value.trim();
      const falhar = (t) => { erro.textContent = t; erro.hidden = false; };
      if (!nome) return falhar(tx('O nome precisa começar com uma letra.'));
      if (skills.some((s) => s.nome === nome)) return falhar(tx('Já existe uma skill com esse nome.'));
      if (!faz) return falhar(tx('Diga o que ela faz.'));
      try {
        const lista = escolhido();
        if (lista !== null) await guardar(nome, lista);
        // O texto vai pelo navegador (não pelo endereço): a conversa de criação abre com os dois campos preenchidos.
        sessionStorage.setItem(NOVA_SKILL, JSON.stringify({ nome, faz }));
        location.href = '/conversa?criar=skill';
      } catch (e) { falhar(e.message); }
    };
    janela.abrir(janela.meio.querySelector('#aj-nova-nome'));
  };

  lugar.onclick = (ev) => {
    const b = ev.target.closest('[data-a]'); if (!b) return;
    if (b.dataset.a === 'nova') abrirNova();
    else if (b.dataset.a === 'skill') abrirSkill(skills.find((s) => s.nome === b.dataset.v));
  };
  pintar();
}
