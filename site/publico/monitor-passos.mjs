// "Ver os passos" de uma resposta do Monitor (/api/monitor/turno): quanto levou, cada passo no lugar dele no tempo e o que
// falhou. O servidor só manda nome, tempo e resultado; título e erro entram como texto. Nada aqui reenvia a mensagem.
import { tx } from './idioma.mjs';
import { ler } from '/ajustes-pecas.mjs';
import { criarJanela } from '/agente-janelas.mjs';
import { fraseDoMotivo, linhaDoErro, numero, quandoFoi, rotulo, tempo } from '/monitor-dados.mjs';
import { h, icone, rosto } from '/monitor-pecas.mjs';

export function criarPassos({ agenteDe }) {
  const janela = criarJanela({ id: 'dlg-passos', classe: 'mo-janela' });
  let ids = [], i = 0, vez = 0;

  // Mais de uma vez guardada: anda entre elas, da mais nova para a mais velha.
  const outras = () => ids.length > 1 && h('div', { class: 'mo-outras' },
    h('button', { type: 'button', class: 'mo-seta', 'data-anda': '-1', disabled: i === 0, 'aria-label': tx('Mais nova'), onclick: () => andar(-1) }, icone('antes')),
    h('span', null, tx`${i + 1} de ${ids.length}`),
    h('button', { type: 'button', class: 'mo-seta', 'data-anda': '1', disabled: i === ids.length - 1, 'aria-label': tx('Mais antiga'), onclick: () => andar(1) }, icone('depois')));

  const passos = (t) => {
    if (!t.passos) return h('p', { class: 'mo-nada' }, tx('Os passos desta resposta não estão mais guardados.'));
    const fim = Math.max(t.duracao ?? 0, ...t.passos.map((p) => (p.desde ?? 0) + (p.ms ?? 0))) || 1;
    return h('ul', { class: 'mo-passos' }, t.passos.map((p) => {
      const falhou = p.ok === false;
      return h('li', { class: falhou ? 'falhou' : null }, h('span', null, p.tipo === 'modelo' ? tx('Pensando') : rotulo(p.nome), falhou && h('em', null, tx('falhou'))),
        h('span', { class: 'mo-trilho alto' }, h('i', { class: falhou ? 'erro' : p.tipo === 'modelo' ? 'modelo' : 'dado', css: { '--x': `${Math.min(99, 100 * (p.desde ?? 0) / fim)}%`, '--w': `${100 * (p.ms ?? 0) / fim}%` } })),
        h('b', null, tempo(p.ms)), p.erro && h('pre', null, p.erro));
    }));
  };

  function pintar(t) {
    const a = agenteDe(t.agente), falhou = t.resultado === 'falhou', { titulo, detalhe } = linhaDoErro({ fonte: 'resposta', motivo: t.motivo, erro: t.erro });
    janela.titulo.textContent = t.titulo || (falhou ? titulo : tx('Ver os passos'));
    janela.meio.replaceChildren(
      h('p', { class: 'mo-quem' }, rosto(a, 28), h('b', null, a.nome), h('span', null, quandoFoi(t.quando))),
      ...(falhou && (t.titulo || detalhe) ? [h('p', { class: 'mo-porque' }, t.titulo && h('b', null, titulo), detalhe && h('span', null, detalhe))] : []),
      h('div', { class: 'mo-numeros' }, h('div', null, h('b', null, tempo(t.duracao)), h('span', null, tx('levou'))), t.passos && h('div', null, h('b', null, numero(t.passos.length)), h('span', null, t.passos.length === 1 ? tx('passo') : tx('passos')))),
      passos(t));
    const conversa = t.conversa && h('a', { class: 'mo-bt cheio', href: `/conversa?${a.id === 'revy' ? '' : `agente=${encodeURIComponent(a.id)}&`}abrir=${encodeURIComponent(t.conversa)}` }, tx('Abrir conversa'));
    janela.pe.replaceChildren(...[conversa, h('button', { type: 'button', class: 'mo-bt', 'data-fechar': '' }, tx('Fechar')), outras()].filter(Boolean));
    janela.pe.hidden = false;
  }

  async function carregar() {
    const minha = ++vez;
    janela.meio.setAttribute('aria-busy', 'true');
    try { const t = await ler(`/api/monitor/turno?id=${encodeURIComponent(ids[i])}`); if (minha === vez) pintar(t); }
    catch (e) {
      if (minha !== vez) return;
      janela.meio.replaceChildren(h('p', { class: 'mo-nada' }, e.status === 404 ? tx('Esta resposta não está mais guardada.') : e.message));
      janela.pe.replaceChildren(...[h('button', { type: 'button', class: 'mo-bt', 'data-fechar': '' }, tx('Fechar')), outras()].filter(Boolean)); janela.pe.hidden = false;
    } finally { if (minha === vez) janela.meio.removeAttribute('aria-busy'); }
  }
  async function andar(n) {
    i = Math.max(0, Math.min(ids.length - 1, i + n));
    await carregar();
    (janela.pe.querySelector(`[data-anda="${n}"]:not([disabled])`) ?? janela.pe.querySelector('[data-anda]:not([disabled])') ?? janela.pe.querySelector('[data-fechar]'))?.focus({ preventScroll: true });
  }
  // `sobre`: o motivo que a linha clicada já mostra, para a janela abrir com título e sem pular quando a resposta chega.
  return function abrir(lista, sobre = {}) {
    ids = lista; i = 0;
    janela.titulo.textContent = sobre.ultimo?.titulo || (sobre.motivo ? fraseDoMotivo(sobre.motivo) : tx('Ver os passos'));
    janela.meio.replaceChildren(h('div', { class: 'mo-ossos', 'aria-hidden': 'true' }, [0, 1, 2, 3].map(() => h('span', { class: 'osso' }))));
    janela.pe.replaceChildren(); janela.pe.hidden = true;
    janela.abrir('[data-fechar]');
    carregar();
  };
}
