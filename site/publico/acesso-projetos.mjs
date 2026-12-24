// Quais agentes veem quais projetos, pelos dois lados: "Quem pode ver" (no projeto) e "Projetos que pode ver" (no
// Configurar do agente). Os cliques só marcam na tela; o Salvar manda tudo num pedido (spec de 24 dez 2026).
import { tx } from './idioma.mjs';
import { escapar as esc, PERSONAGENS } from './personagens.mjs';
import { criarJanela } from './agente-janelas.mjs';
import { pastilhaDaConta } from './agente-form.mjs';
import { mostrarAviso } from './toast.mjs';
import { emblema, figura, I, ocupar, pedir, pintarCores, svg } from './projetos-comum.mjs';

export const ROTA = '/api/projetos/acesso';
export const personagem = (a) => (PERSONAGENS.includes(a?.personagem) ? a.personagem : 'revy');
export const agenteVe = (a, slug) => Boolean(a.fixo) || a.modo === 'todos' || a.projetos.includes(slug);
const CANAL = { telegram: 'Telegram', whatsapp: 'WhatsApp' };
const nomes = (l) => new Intl.ListFormat(document.documentElement.lang || 'pt-BR').format(l);

// `csrf()` devolve o token de agora; `aoGravar(dados)` recebe a lista que o servidor devolveu.
export function janelasDeAcesso({ csrf, aoGravar, aoLer = () => {} }) {
  let J = null;
  const j = criarJanela({ id: 'dlg-acesso', classe: 'acesso', antesDeFechar: podeFechar, aoFechar: () => { J = null; } });
  const doAgente = () => J.dados?.agentes.find((a) => a.id === J.id);

  // ---- o rascunho ----
  const modo = (a) => J.modo ?? a.modo;
  function marcado(a, slug) {
    if (J.tipo === 'projeto') return a.fixo ? true : J.marcas.get(a.id) ?? agenteVe(a, J.slug);
    if (a.fixo || modo(a) === 'todos') return true;
    return J.marcas.get(slug) ?? (J.base === 'tudo' || (J.base === 'servidor' && a.projetos.includes(slug)));
  }
  // O corpo do pedido, ou null quando não há o que salvar.
  function pedido() {
    if (!J?.dados) return null;
    if (J.tipo === 'projeto') {
      const mudancas = J.dados.agentes.filter((a) => !a.fixo && marcado(a) !== agenteVe(a, J.slug)).map((a) => ({ agente: a.id, ve: marcado(a) }));
      return mudancas.length ? { rota: `${ROTA}/projeto`, corpo: { projeto: J.slug, mudancas } } : null;
    }
    const a = doAgente(); if (!a || a.fixo) return null;
    if (modo(a) === 'todos') return a.modo === 'todos' ? null : { rota: ROTA, corpo: { agente: a.id, projetos: 'todos' } };
    const lista = J.dados.projetos.map((p) => p.slug).filter((s) => marcado(a, s));
    if (a.modo === 'escolhidos' && J.base === 'servidor') {
      const mudancas = J.dados.projetos.filter((p) => marcado(a, p.slug) !== a.projetos.includes(p.slug)).map((p) => ({ projeto: p.slug, ve: marcado(a, p.slug) }));
      return mudancas.length ? { rota: ROTA, corpo: { agente: a.id, mudancas } } : null;
    }
    if (a.modo === 'escolhidos' && lista.length === a.projetos.length && lista.every((s) => a.projetos.includes(s))) return null;
    return { rota: ROTA, corpo: { agente: a.id, projetos: lista } };
  }
  // O que desfaz a gravação: quem estava em Todos volta a Todos; o resto volta marca a marca.
  function inverso(p, antes) {
    const era = (id) => antes.agentes.find((a) => a.id === id);
    if (p.corpo.projeto !== undefined) {
      const slug = p.corpo.projeto, deTodos = p.corpo.mudancas.filter((m) => era(m.agente).modo === 'todos');
      const resto = p.corpo.mudancas.filter((m) => era(m.agente).modo !== 'todos').map((m) => ({ agente: m.agente, ve: !m.ve }));
      return [...deTodos.map((m) => ({ rota: ROTA, corpo: { agente: m.agente, projetos: 'todos' } })), ...(resto.length ? [{ rota: `${ROTA}/projeto`, corpo: { projeto: slug, mudancas: resto } }] : [])];
    }
    const a = era(p.corpo.agente);
    if (a.modo === 'todos') return [{ rota: ROTA, corpo: { agente: a.id, projetos: 'todos' } }];
    if (p.corpo.mudancas) return [{ rota: ROTA, corpo: { agente: a.id, mudancas: p.corpo.mudancas.map((m) => ({ projeto: m.projeto, ve: !m.ve })) } }];
    return [{ rota: ROTA, corpo: { agente: a.id, projetos: a.projetos } }];
  }
  async function desfazer(passos) {
    try {
      let d;
      for (const p of passos) d = await pedir(p.rota, { corpo: p.corpo, csrf: await csrf() });
      if (d) aoGravar(d);
      mostrarAviso(tx('Voltou ao que estava.'));
    } catch (e) { mostrarAviso(e.message, { ms: 8000 }); }
  }

  function podeFechar() {
    if (!J) return true;
    if (j.el.hasAttribute('data-travado')) return false;
    if (J.sair || !pedido()) return true;
    J.sair = true; J.confirma = null; desenhar();
    j.el.querySelector('[data-a=ficar]').focus();
    return false;
  }

  // ---- o desenho ----
  const tile = (a) => {
    const on = J.tipo === 'quem' || marcado(a), preso = Boolean(a.fixo), onde = ['whatsapp', 'telegram'].find((c) => a.canais?.[c] && !preso), p = personagem(a);
    const dentro = `${onde ? `<span class="canal" title="${esc(tx`Responde no ${CANAL[onde]}`)}">${pastilhaDaConta({ toolkit: onde })}<span class="so-leitor">${esc(tx`Responde no ${CANAL[onde]}`)}</span></span>` : ''}<img class="b" src="/personagens/${p}.png" alt=""><b>${esc(a.nome)}</b>`;
    return preso ? `<div class="ag tom-${p}" title="${esc(tx('Sempre vê'))}"><span class="marca">${svg(I.cadeado)}</span><span class="so-leitor">${esc(tx('Sempre vê'))}</span>${dentro}</div>`
      : `<button type="button" class="ag tom-${p}${on ? '' : ' fora'}" data-a="quem" data-v="${esc(a.id)}" aria-pressed="${on}"><span class="marca">${svg(on ? I.certo : I.mais)}</span>${dentro}</button>`;
  };
  function corpoDoProjeto() {
    return `<div class="elenco">${J.dados.agentes.map(tile).join('')}</div>`;
  }
  function corpoDoAgente() {
    const a = doAgente();
    if (!a) return `<p class="falha" role="alert">${esc(tx('Esse agente não existe mais.'))}</p>`;
    const todos = a.fixo || modo(a) === 'todos', on = Object.keys(CANAL).filter((c) => a.canais?.[c]), onde = nomes(on.map((c) => CANAL[c]));
    const n = J.dados.projetos.filter((p) => marcado(a, p.slug)).length;
    const frase = a.fixo === 'revy' ? tx`${a.nome} cuida da casa inteira e sempre vê todos.` : a.fixo ? tx`${a.nome} precisa da máquina inteira para trabalhar e sempre vê todos.`
      : !on.length ? tx('Se ligar o WhatsApp ou o Telegram, vale lá também.') : todos ? tx`Quem fala com ${a.nome} no ${onde} alcança todos os projetos.`
        : !n ? tx`No ${onde}, ${a.nome} não fala de nenhum projeto.` : n === 1 ? tx`No ${onde}, ${a.nome} só fala deste.` : tx`No ${onde}, ${a.nome} só fala destes ${n}.`;
    const notas = a.fixo || todos ? [] : [a.terminal === 'sem' && [svg(I.terminal), tx('Sem terminal neste computador')], a.semGithub && [figura('github'), tx('GitHub desligado: lá estão todos os projetos')]].filter(Boolean);
    return `${a.fixo ? '' : `<div class="qual" role="radiogroup" aria-label="${esc(tx('Quais projetos'))}"><button type="button" role="radio" aria-checked="${todos}" data-a="modo" data-v="todos">${esc(tx('Todos'))}</button><button type="button" role="radio" aria-checked="${!todos}" data-a="modo" data-v="escolhidos">${esc(tx('Só os escolhidos'))}</button></div>`}
      <div class="pode">${J.dados.projetos.map((p) => {
    const v = marcado(a, p.slug), dentro = `${emblema(p)}<span>${esc(p.nome)}</span><span class="marca">${svg(I.certo)}</span>`;
    return a.fixo ? `<div class="pj">${dentro}</div>` : `<button type="button" class="pj${v ? '' : ' off'}" aria-pressed="${v}" data-a="pode" data-v="${esc(p.slug)}">${dentro}</button>`;
  }).join('') || `<p class="nada">${esc(tx('Nenhum projeto ainda.'))}</p>`}</div>
      <p class="onde${todos && on.includes('whatsapp') && !a.fixo ? ' alerta' : ''}"><i>${(on.length ? on : Object.keys(CANAL)).map((c) => pastilhaDaConta({ toolkit: c })).join('')}</i>${esc(frase)}</p>
      ${notas.map(([icone, t]) => `<p class="onde"><i>${icone}</i>${esc(t)}</p>`).join('')}`;
  }
  const bt = (a, t, classe = '', extra = '') => `<button type="button" class="cf-bt ${classe}" data-a="${a}"${extra}>${esc(t)}</button>`;
  function pe() {
    if (!J.dados) return '';
    if (J.sair) return `<span class="aviso" role="alert">${esc(tx('Fechar sem salvar?'))}</span>${bt('ficar', tx('Continuar'))}${bt('fechar-mesmo', tx('Fechar'), 'risco')}`;
    if (J.confirma) {
      const quem = nomes(J.confirma);
      return `<span class="aviso" role="alert">${esc(J.confirma.length === 1 ? tx`${quem} está em Todos: projeto novo deixa de entrar sozinho.` : tx`${quem} estão em Todos: projeto novo deixa de entrar sozinho para eles.`)}</span>${bt('ficar', tx('Voltar'))}${bt('salvar', tx('Salvar'), 'cheio', ' data-sim')}`;
    }
    if (J.tipo === 'agente' && (!doAgente() || doAgente().fixo)) return '';
    return `<span class="falha" role="alert">${esc(J.erro ?? '')}</span>${bt('salvar', tx('Salvar'), 'cheio', pedido() ? '' : ' disabled')}`;
  }
  function desenhar() {
    const foco = j.el.contains(document.activeElement) ? document.activeElement : null;
    const qual = foco?.dataset?.a ? `[data-a="${foco.dataset.a}"]${foco.dataset.v ? `[data-v="${CSS.escape(foco.dataset.v)}"]` : ''}` : null, rolagem = j.meio.scrollTop;
    j.titulo.textContent = J.tipo === 'projeto' ? tx('Quem pode ver') : tx('Projetos que pode ver');
    j.meio.innerHTML = J.dados ? (J.tipo === 'projeto' ? corpoDoProjeto() : corpoDoAgente())
      : J.falhou ? `<div class="deu-errado"><p role="alert">${esc(J.falhou)}</p>${bt('reler', tx('Tentar de novo'))}</div>`
        : `<div class="espera-ossos ${J.tipo}" aria-busy="true" aria-label="${esc(tx('Carregando'))}">${'<span class="osso"></span>'.repeat(6)}</div>`;
    j.pe.innerHTML = pe(); j.pe.hidden = !j.pe.innerHTML;
    pintarCores(j.meio);
    j.meio.scrollTop = rolagem;
    if (qual) j.el.querySelector(qual)?.focus({ preventScroll: true });
    if (foco && !j.el.contains(document.activeElement)) j.el.querySelector('[data-fechar]').focus({ preventScroll: true });
  }

  async function ler() {
    const meu = J;
    meu.falhou = null;
    try {
      const d = await pedir(ROTA);
      if (J !== meu || j.el.hasAttribute('data-travado')) return;
      J.dados = d; aoLer(d); desenhar();
    } catch (e) {
      if (J !== meu || meu.dados) return;
      meu.falhou = e.message; desenhar();
    }
  }
  async function salvar(botao, confirmado) {
    const p = pedido(); if (!p) return;
    if (J.tipo === 'projeto' && !confirmado) {
      const deTodos = p.corpo.mudancas.filter((m) => !m.ve && J.dados.agentes.find((a) => a.id === m.agente).modo === 'todos');
      if (deTodos.length) { J.confirma = deTodos.map((m) => J.dados.agentes.find((a) => a.id === m.agente).nome); J.erro = null; desenhar(); j.el.querySelector('[data-sim]').focus(); return; }
    }
    const antes = J.dados, meu = J;
    j.el.setAttribute('data-travado', '');
    for (const b of j.el.querySelectorAll('.cf-d-meio button, .cf-d-pe button, [data-fechar]')) if (b !== botao) b.disabled = true;
    try {
      const d = await ocupar(botao, tx('Salvando'), async () => pedir(p.rota, { corpo: p.corpo, csrf: await csrf() }));
      j.el.removeAttribute('data-travado');
      j.el.querySelector('[data-fechar]').disabled = false;
      j.fechar(); aoGravar(d);
      mostrarAviso(tx('Salvo'), { ms: 6000, acao: { texto: tx('Desfazer'), fazer: () => desfazer(inverso(p, antes)) } });
    } catch (e) {
      j.el.removeAttribute('data-travado');
      j.el.querySelector('[data-fechar]').disabled = false;
      if (J !== meu) return;
      J.erro = e.message; J.confirma = null; desenhar();
      j.el.querySelector('[data-a=salvar]')?.focus();
    }
  }
  j.el.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-a]'); if (!b || !J || b.disabled) return;
    const oque = b.dataset.a;
    if (oque === 'salvar') { salvar(b, b.hasAttribute('data-sim')); return; }
    if (oque === 'reler') { desenhar(); ler(); return; }
    if (oque === 'fechar-mesmo') { j.fechar(); return; }
    J.erro = null; J.confirma = null; J.sair = false;
    if (oque === 'quem') {
      const a = J.dados.agentes.find((x) => x.id === b.dataset.v), v = !marcado(a);
      if (v === agenteVe(a, J.slug)) J.marcas.delete(a.id); else J.marcas.set(a.id, v);
    } else if (oque === 'modo') {
      const a = doAgente();
      if (b.dataset.v === 'todos') J.modo = 'todos';
      else if (a.modo === 'escolhidos') J.modo = null;
      else { J.modo = 'escolhidos'; J.base = 'nada'; }
    } else if (oque === 'pode') {
      const a = doAgente(), s = b.dataset.v, v = !marcado(a, s);
      if (modo(a) === 'todos') { J.base = 'tudo'; J.marcas.clear(); J.modo = 'escolhidos'; }
      J.marcas.set(s, v);
    }
    desenhar();
    if (oque === 'ficar') j.el.querySelector('[data-a=salvar], [data-fechar]')?.focus();
  });

  function abrir(estado, dados) {
    J = { marcas: new Map(), modo: null, base: 'servidor', dados: dados ?? null, ...estado };
    j.el.classList.toggle('de-agente', J.tipo === 'agente');
    desenhar(); j.abrir('[data-fechar]');
    ler();
  }
  return {
    el: j.el,
    quemVe: (slug, dados) => abrir({ tipo: 'projeto', slug }, dados),
    doAgente: (id, dados) => abrir({ tipo: 'agente', id }, dados),
  };
}
