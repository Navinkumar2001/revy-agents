// Monitor, Visão geral: a frase que responde "está tudo certo?", os quatro cartões que trocam o gráfico, o gráfico (ou a
// tabela) com o clique que filtra o dia, o que falhou, e embaixo agentes, ferramentas, rotinas e a fábrica de software.
import { tx } from './idioma.mjs';
import { NOME_DA_ETAPA, PAPEL_DA_ETAPA } from '/tarefa-forma.mjs';
import { TIME } from '/time-do-dev.mjs';
import { apoioDoCartao, comoResolver, diaCurto, diaLongo, fraseDoMotivo, medidasDe, medidaValida, MEDIDAS, nomeInteiro, numero, porcento, RESOLVE_O_MOTIVO, rotulo, seteDias, tempo, veredito } from '/monitor-dados.mjs';
import { desenhar, esconderDica, miniatura } from '/monitor-grafico.mjs';
import { caraDe, cartao, h, icone, linkQueResolve, rosto, s } from '/monitor-pecas.mjs';

const CABEM = 5; // linhas de uma lista antes do "Ver todos"
const NA_TELA = 4; // o que falhou, na Visão geral; o resto está em Erros

export function criarGeral(lugar, { mudar, abrirPassos, agenteDe }) {
  let dados = null, S = null, grafico = null, medido = '';
  const abertas = new Set(); // as listas com "Ver todos" aberto

  // A lista com até cinco linhas e o botão que abre o resto: os três cartões da fileira ficam da mesma altura.
  const lista = (id, classe, linhas) => {
    const todas = abertas.has(id) || linhas.length <= CABEM;
    return [h('ul', { class: `mo-lista ${classe}` }, todas ? linhas : linhas.slice(0, CABEM)),
      linhas.length > CABEM && h('button', { type: 'button', class: 'mo-ver', 'data-foco': `todos:${id}`, 'aria-expanded': String(todas), onclick: () => { if (todas) abertas.delete(id); else abertas.add(id); repintar(); } }, todas ? tx('Ver menos') : tx`Ver todos (${linhas.length})`)];
  };
  const barra = (parte, cor) => { const b = h('span', { class: 'mo-trilho' }, h('i', { class: cor, css: { '--w': `${Math.max(0, Math.min(100, 100 * parte))}%` } })); return b; };

  const frase = () => {
    const v = veredito(dados, S);
    return h('div', { class: `mo-frase ${v.tom}`, role: 'status' }, h('i', { 'aria-hidden': 'true' }, icone({ ok: 'certo', erro: 'alerta', nada: 'nada' }[v.tom])), h('p', null, v.texto),
      S.dia && h('button', { type: 'button', class: 'mo-chip', 'data-foco': 'dia', 'aria-label': tx`Tirar o filtro de ${diaLongo(S.dia)}`, onclick: () => mudar({ dia: null }) }, diaCurto(S.dia), icone('x')));
  };
  const cartoes = (medida) => h('div', { class: 'mo-quatro', role: 'group', 'aria-label': tx('O que o gráfico mostra') }, medidasDe(dados.total).map((m) => h('button', {
    type: 'button', class: 'mo-cx mo-tile', 'data-medida': m, 'data-foco': `medida:${m}`, 'aria-pressed': String(m === medida), onclick: () => mudar({ medida: m }),
  }, h('span', null, MEDIDAS[m].nome), h('strong', null, MEDIDAS[m].texto(dados.total)), miniatura(dados.serie, m, dados.inicio, S.dia), h('em', { title: apoioDoCartao(m, dados, S, true) || null }, apoioDoCartao(m, dados, S)))));

  const tabela = (quarto) => {
    const colunas = ['n', 'falhas', 'tempo', quarto], linhas = [...dados.serie].reverse().filter((x) => x.n || x.custo || x.tokens);
    return h('div', { class: 'mo-rola', tabindex: 0, role: 'region', 'aria-label': tx('Tabela') }, linhas.length ? h('table', null,
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, S.periodo === 1 ? tx('Hora') : tx('Dia')), colunas.map((m) => h('th', { scope: 'col' }, MEDIDAS[m].nome)))),
      h('tbody', null, linhas.map((x) => h('tr', { class: S.dia && x.dia !== S.dia ? 'fora' : null }, h('th', { scope: 'row' }, nomeInteiro(x)), colunas.map((m) => h('td', null, MEDIDAS[m].texto(x)))))))
      : h('p', { class: 'mo-nada' }, tx('Nenhuma resposta neste período.')));
  };
  const cartaoDoGrafico = (medida) => {
    const legenda = !S.tabela && medida === 'n' && dados.serie.some((x) => x.falhas) && h('span', { class: 'mo-legenda' }, h('span', { class: 'dado' }, tx('Respondidas')), h('span', { class: 'erro' }, tx('Falharam')));
    const lado = h('div', { class: 'mo-lado' }, legenda, h('button', { type: 'button', class: 'mo-ver', 'data-foco': 'tabela', onclick: () => mudar({ tabela: !S.tabela }) }, S.tabela ? tx('Gráfico') : tx('Tabela')));
    grafico = S.tabela ? null : s('svg', { class: 'mo-grafico', role: 'group', 'aria-label': MEDIDAS[medida].nome });
    return cartao(MEDIDAS[medida].nome, lado, S.tabela ? tabela(medidasDe(dados.total)[3]) : grafico);
  };

  const oQueFalhou = () => {
    const tudo = dados.falhas.length > 0 && h('button', { type: 'button', class: 'mo-ver', onclick: () => mudar({ aba: 'erros' }) }, tx('Ver todas'));
    if (!dados.falhas.length) return cartao(tx('O que falhou'), null, h('p', { class: 'mo-nada' }, tx('Nada falhou.')));
    return cartao(tx('O que falhou'), tudo, h('ul', { class: 'mo-lista mo-falhas' }, dados.falhas.slice(0, NA_TELA).map((f, i) => {
      const texto = fraseDoMotivo(f.motivo), a = agenteDe(f.agente);
      return h('li', null, rosto(a, 40, { nome: true }), h('b', null, texto), h('strong', { class: 'mo-vezes' }, `${numero(f.n)}×`), h('div', { class: 'mo-acoes' },
        f.ultimo?.id != null && h('button', { type: 'button', class: 'mo-bt', 'data-foco': `passos:${i}`, 'aria-label': `${tx('Ver os passos')}: ${a.nome}, ${texto}`, onclick: () => abrirPassos([f.ultimo.id], f) }, tx('Ver os passos')),
        linkQueResolve(comoResolver(RESOLVE_O_MOTIVO[f.motivo]), `${a.nome}, ${texto}`)));
    })));
  };

  const porAgente = (medida) => {
    const valor = (a) => a[medida] ?? 0, l = [...dados.agentes].sort((a, b) => valor(b) - valor(a)), max = Math.max(...l.map(valor)) || 1;
    return cartao(tx`Por agente: ${MEDIDAS[medida].nome.toLowerCase()}`, null, lista('agentes', 'mo-barras', l.map((a) => { const quem = agenteDe(a.id); return h('li', null, h('span', { class: 'mo-nome' }, rosto(quem, 28), h('span', null, quem.nome)), h('b', null, MEDIDAS[medida].texto(a)), barra(valor(a) / max, MEDIDAS[medida].cor)); })));
  };
  const ferramentas = () => {
    const l = dados.ferramentas, max = Math.max(...l.map((f) => f.erros / f.n)) || 1;
    return cartao(tx('Ferramentas que mais falham'), null, l.length ? lista('ferramentas', 'mo-barras', l.map((f) => h('li', { title: tx`${numero(f.erros)} de ${numero(f.n)} vezes` }, h('span', { class: 'mo-nome' }, h('span', null, rotulo(f.nome))), h('b', null, porcento(f.erros, f.n)), barra(f.erros / f.n / max, 'erro'))))
      : h('p', { class: 'mo-nada' }, tx('Nenhuma ferramenta falha com frequência.')));
  };
  const COMO_FOI = { ok: tx('rodou'), falhou: tx('falhou'), sem: tx('não rodou') };
  const rotinas = () => {
    const dias = seteDias();
    return cartao(tx('Rotinas'), h('span', { class: 'mo-lado-texto' }, tx('7 dias')), lista('rotinas', 'mo-rotinas', dados.rotinas.map((r) => {
      const foi = r.dias.map((d) => (Object.hasOwn(COMO_FOI, d) ? d : 'sem')), conta = (d) => foi.filter((x) => x === d).length;
      return h('li', null, h('a', { class: 'mo-nome', href: `/rotinas?id=${encodeURIComponent(r.id)}` }, rosto(agenteDe(r.agente), 28), h('span', { title: r.nome }, r.nome)),
        h('span', { class: 'mo-dias', role: 'img', 'aria-label': tx`Rodou em ${conta('ok')} dias, falhou em ${conta('falhou')}` }, foi.map((d, i) => h('i', { class: d, title: `${diaCurto(dias[i])}: ${COMO_FOI[d]}` }, d === 'falhou' && icone('x')))));
    })));
  };
  const fabrica = () => {
    const l = dados.fabrica.etapas.filter((e) => Object.hasOwn(NOME_DA_ETAPA, e.etapa)), total = l.reduce((n, e) => n + (e.ms ?? 0), 0) || 1;
    let antes = 0;
    return cartao(tx('Fábrica de software: tempo por etapa'), h('span', { class: 'mo-lado-texto' }, dados.fabrica.cards === 1 ? tx('1 tarefa') : tx`${numero(dados.fabrica.cards)} tarefas`), h('ul', { class: 'mo-lista mo-barras mo-etapas' }, l.map((e) => {
      const x = antes; antes += e.ms ?? 0;
      return h('li', null, h('span', { class: 'mo-nome' }, caraDe(TIME[PAPEL_DA_ETAPA[e.etapa]]?.personagem ?? 'trabalho', 28), h('span', null, NOME_DA_ETAPA[e.etapa])),
        h('b', null, tempo(e.ms)), h('span', { class: 'mo-trilho' }, h('i', { class: 'dado', css: { '--x': `${100 * x / total}%`, '--w': `${100 * (e.ms ?? 0) / total}%` } })));
    })));
  };

  // O tamanho do gráfico vem do CSS; mudou (janela, barra recolhida, cartão vizinho mais alto), redesenha.
  const redesenhar = () => {
    if (!grafico?.isConnected || !grafico.clientWidth) return;
    medido = `${grafico.clientWidth}x${grafico.clientHeight}`;
    desenhar(grafico, { serie: dados.serie, medida: medidaValida(S.medida, dados.total), dia: S.dia, inicio: dados.inicio, quarto: medidasDe(dados.total)[3], aoEscolher: (dia) => mudar({ dia }) });
  };
  const olho = new ResizeObserver(() => { if (grafico?.isConnected && `${grafico.clientWidth}x${grafico.clientHeight}` !== medido) { const foco = document.activeElement?.dataset?.foco; redesenhar(); if (foco?.startsWith('col:')) lugar.querySelector(`[data-foco="${foco}"]`)?.focus({ preventScroll: true }); } });

  function repintar() {
    const foco = lugar.contains(document.activeElement) ? document.activeElement.closest('[data-foco]')?.dataset.foco : null;
    esconderDica(); olho.disconnect();
    const medida = medidaValida(S.medida, dados.total);
    const fileira = [!S.agente && dados.agentes.length > 0 && porAgente(medida), ferramentas(), dados.rotinas.length > 0 && rotinas()].filter(Boolean);
    lugar.replaceChildren(frase(), cartoes(medida), h('div', { class: 'mo-dois' }, cartaoDoGrafico(medida), oQueFalhou()),
      h('div', { class: `mo-fileira de-${fileira.length}` }, fileira), ...(dados.fabrica?.etapas?.length ? [fabrica()] : []));
    redesenhar();
    if (grafico) olho.observe(grafico);
    // Quem estava no teclado continua no mesmo lugar; o chip que sumiu devolve o foco à coluna do dia.
    if (foco) (lugar.querySelector(`[data-foco="${foco}"]`) ?? lugar.querySelector('.mo-col[tabindex="0"]'))?.focus({ preventScroll: true });
  }
  return { pintar(novos, estado) { dados = novos; S = estado; repintar(); } };
}
