// Monitor, Erros: tudo o que falhou numa lista só, do mais novo para o mais velho: o que foi, em qual agente, quantas vezes,
// desde quando, o motivo em português comum, os passos e um botão que resolve.
import { tx } from './idioma.mjs';
import { selo } from '/ajustes-pecas.mjs';
import { comoResolver, diaCurto, diaDe, linhaDoErro, noCanal, numero, quandoFoi } from '/monitor-dados.mjs';
import { h, icone, linkQueResolve, rosto } from '/monitor-pecas.mjs';

const FONTES = [['resposta', tx('Respostas')], ['ferramenta', tx('Ferramentas')], ['rotina', tx('Rotinas')], ['sistema', tx('Sistema')]];
export const FONTE_VALIDA = new Set(FONTES.map(([id]) => id));
const POR_VEZ = 40;

// Sem o banco, o servidor só tem o que está em arquivo.
const SEM_BANCO = new Set(['rotina', 'sistema']);

export function criarErros(lugar, { mudar, abrirPassos, agenteDe, tentar }) {
  let dados = null, S = null, quantos = POR_VEZ;

  const filtros = () => {
    const c = dados.contagem, soma = FONTES.reduce((n, [id]) => n + (c[id] ?? 0), 0);
    const botao = (id, nome, n) => h('button', { type: 'button', 'data-fonte': id ?? '', 'data-foco': `fonte:${id ?? ''}`, 'aria-pressed': String((S.fonte ?? null) === id), disabled: id && !n && S.fonte !== id, onclick: () => mudar({ fonte: id }) }, nome, h('b', null, numero(n)));
    return h('div', { class: 'mo-fontes', role: 'group', 'aria-label': tx('Filtrar os erros') }, botao(null, tx('Todos'), soma), FONTES.filter(([id]) => !dados.banco || SEM_BANCO.has(id)).map(([id, nome]) => botao(id, nome, c[id] ?? 0)));
  };
  // Sem o banco faltam as respostas e as ferramentas: a tela diz, em vez de deixar parecer que elas não falharam.
  const semBanco = () => h('div', { class: 'mo-cx mo-falta', role: 'status' }, icone('alerta'), h('p', null, dados.banco === 'sem' ? tx('Sem banco de dados, só aparecem aqui as falhas de rotinas e do sistema.') : tx('O banco de dados não respondeu. Por enquanto, só aparecem aqui as falhas de rotinas e do sistema.')),
    dados.banco !== 'sem' && h('button', { type: 'button', class: 'mo-bt', 'data-foco': 'tentar', onclick: tentar }, tx('Tentar de novo')));
  // Onde foi: o agente e, na resposta, por qual canal. A ferramenta e a rotina dizem o que são quando a lista mistura tudo.
  const onde = (e, a) => {
    const nome = a?.nome, canal = e.fonte === 'resposta' ? noCanal(e.canal) : S.fonte ? '' : { ferramenta: tx('ferramenta'), rotina: tx('rotina') }[e.fonte] ?? '';
    return [nome, canal].filter(Boolean).join(', ');
  };
  const linha = (e, i) => {
    const a = e.agente ? agenteDe(e.agente) : null, { titulo, detalhe } = linhaDoErro(e), lugarDele = onde(e, a), sobre = [a?.nome, titulo].filter(Boolean).join(', ');
    const seloDoSistema = () => { const x = h('span', { class: 'mo-selo' }); x.innerHTML = selo('ajustes', 'coral'); return x; }; // desenho fixo do painel, sem dado
    const resolver = comoResolver(e.resolver, e.alvo), desde = diaDe(e.primeira) !== diaDe(e.ultima);
    // A rotina tem página: quando o botão resolve outra coisa (entrar, reconectar), o nome dela é o caminho.
    const nome = e.rotina && e.resolver !== 'rotina' ? h('a', { href: `/rotinas?id=${encodeURIComponent(e.rotina)}` }, titulo) : titulo;
    return h('li', { class: lugarDele || detalhe ? null : 'curta' }, a ? rosto(a, 40) : seloDoSistema(),
      h('div', { class: 'mo-oque' }, h('b', null, nome), lugarDele && h('span', null, lugarDele), detalhe && h('q', null, detalhe)),
      h('div', { class: 'mo-quando' }, h('time', { datetime: e.ultima }, quandoFoi(e.ultima)), desde && h('span', null, tx`desde ${diaCurto(diaDe(e.primeira))}`)),
      h('strong', { class: 'mo-vezes', 'aria-label': e.n === 1 ? tx('1 vez') : tx`${numero(e.n)} vezes` }, `${numero(e.n)}×`),
      h('div', { class: 'mo-acoes' }, e.turnos?.length > 0 && h('button', { type: 'button', class: 'mo-bt', 'data-foco': `passos:${i}`, 'aria-label': `${tx('Ver os passos')}: ${sobre}`, onclick: () => abrirPassos(e.turnos, e) }, tx('Ver os passos')), linkQueResolve(resolver, sobre)));
  };
  const nadaFalhou = () => h('div', { class: 'mo-recado' }, h('img', { src: '/personagens/revy.png', alt: '', width: 200, height: 200 }),
    h('h2', null, S.fonte || dados.banco ? tx('Nenhum erro aqui.') : S.periodo === 1 ? tx('Nada falhou hoje.') : tx`Nada falhou nos últimos ${S.periodo} dias.`),
    S.fonte && h('button', { type: 'button', class: 'mo-bt cheio', onclick: () => mudar({ fonte: null }) }, tx('Ver tudo')));

  function repintar() {
    const foco = lugar.contains(document.activeElement) ? document.activeElement.closest('[data-foco]')?.dataset.foco : null;
    const l = dados.itens, algum = Object.values(dados.contagem).some((n) => n > 0);
    lugar.replaceChildren(...[dados.banco && semBanco(), (algum || S.fonte) && filtros(), l.length ? h('ul', { class: 'mo-cx mo-erros' }, l.slice(0, quantos).map(linha)) : nadaFalhou(),
      l.length > quantos && h('button', { type: 'button', class: 'mo-bt mo-mais', onclick: () => { const primeira = quantos; quantos += POR_VEZ; repintar(); lugar.querySelectorAll('.mo-erros>li')[primeira]?.querySelector('button,a')?.focus(); } }, tx('Ver mais'))].filter(Boolean));
    if (foco) lugar.querySelector(`[data-foco="${foco}"]`)?.focus({ preventScroll: true });
  }
  return { pintar(novos, estado) { if (dados !== novos) quantos = POR_VEZ; dados = novos; S = estado; repintar(); } };
}
