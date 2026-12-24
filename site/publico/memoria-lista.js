import { tx } from './idioma.mjs';
import { PERSONAGENS } from '/personagens.mjs';
import { pegarRapido } from '/pegar-rapido.mjs';
// Memória (só o dono): o que o agente guarda sobre ele, com Editar, Esquecer (com Desfazer) e Ensinar.
// Na estante, o caderno da pessoa (quem ela é e os fatos gerais), o da Revy (preferências que valem para todos) e o de cada agente que
// anota sozinho ("Aprende com você"). Desligado, o caderno só abre pelo endereço, que Configurar traz.
// O servidor monta a lista e dá um id a cada item; a tela só devolve o id e o texto que mostrou.
const MESES = [tx('jan'), tx('fev'), tx('mar'), tx('abr'), tx('mai'), tx('jun'), tx('jul'), tx('ago'), tx('set'), tx('out'), tx('nov'), tx('dez')];
const el = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; };
const dataCurta = (d, hoje = new Date()) => {
  const [a, m, dia] = d.split('-').map(Number);
  return `${dia} ${MESES[m - 1]}${a === hoje.getFullYear() ? '' : ' ' + a}`;
};
const semCrase = t => t.replace(/`/g, '');


export async function montarMemoria({ pedir, avisar, csrf }) {
  const raiz = document.getElementById('mem'), estante = document.getElementById('estante'), caderno = document.getElementById('caderno');
  const form = document.getElementById('mem-ensinar'), campo = document.getElementById('mem-novo'), msg = document.getElementById('mem-msg');
  let dados = null;
  const listas = () => [dados.quem, dados.lembro, ...dados.agentes.map(a => a.itens), ...dados.areas.map(a => a.itens)];
  const todos = () => listas().flat();
  const aviso = (t, erro) => { msg.textContent = t; msg.classList.toggle('erro', !!erro); };

  const receber = async (r) => {
    if (r.status === 401) { location.href = '/entrar'; throw new Error(); }
    if (!r.ok) throw new Error();
    const d = await r.json(); d.agentes ??= []; return d;
  };
  // `guardado`: na abertura, a lista vem do que o navegador guardou (pegar-rapido.mjs) e a da rede, se mudou, redesenha;
  // menos no meio de uma edição ou de um Esquecer que ainda pode ser desfeito. Depois disso, sempre da rede.
  async function carregar({ guardado = false } = {}) {
    const url = '/api/perfil/memoria';
    dados = await receber(await (guardado ? pegarRapido(url, async (r) => {
      try {
        const novo = await receber(r);
        if (raiz.querySelector('.mem-edita') || todos().some((i) => i.saindo)) return;
        dados = novo; desenhar();
      } catch { /* erro depois do guardado: fica a lista na tela */ }
    }) : fetch(url, { cache: 'no-store' })));
    desenhar();
  }
  // Outro lugar mudou o arquivo: a lista é relida e a pessoa é avisada.
  const recarregar = async e => { try { await carregar(); } catch { /* fica a lista de antes */ } avisar(e.message); };

  function linha(item, { rotulo = false, data = false } = {}) {
    const li = el('li', 'mem-item'); li.dataset.id = item.id;
    const corpo = el('div', 'mem-corpo');
    const m = rotulo && /^([^:]{1,28}):\s+(.+)$/.exec(item.texto);
    if (m) { corpo.classList.add('com-rotulo'); corpo.append(el('span', 'mem-rotulo', semCrase(m[1])), el('span', 'mem-texto', semCrase(m[2]))); }
    else corpo.append(el('span', 'mem-texto', semCrase(item.texto)));
    const lado = el('div', 'mem-lado');
    if (data && item.data) { const t = el('time', 'mem-data', dataCurta(item.data)); t.dateTime = item.data; lado.append(t); }
    const editar = el('button', 'mem-bt', tx('Editar')), esquecer = el('button', 'mem-bt esquecer', tx('Esquecer'));
    editar.type = esquecer.type = 'button';
    editar.setAttribute('aria-label', tx`Editar: ${semCrase(item.texto)}`); esquecer.setAttribute('aria-label', tx`Esquecer: ${semCrase(item.texto)}`);
    editar.addEventListener('click', () => editando(li, item, { rotulo, data }));
    esquecer.addEventListener('click', () => esquecerItem(item, li));
    const acoes = el('span', 'mem-acoes'); acoes.append(editar, esquecer); lado.append(acoes);
    li.append(corpo, lado);
    return li;
  }

  function editando(li, item, opcoes) {
    const entrada = el('input', 'mem-edita'); entrada.value = item.texto; entrada.maxLength = 300;
    entrada.setAttribute('aria-label', tx('Texto do que sei'));
    const salvar = el('button', 'mem-bt forte', tx('Salvar')), cancelar = el('button', 'mem-bt', tx('Cancelar'));
    salvar.type = cancelar.type = 'button';
    const erro = el('p', 'msg erro'); erro.setAttribute('role', 'alert');
    const novaLinha = () => { const n = linha(item, opcoes); li.replaceWith(n); return n; };
    const sair = () => novaLinha().querySelector('.mem-bt').focus();
    const gravar = async () => {
      const texto = entrada.value.trim();
      if (!texto || texto === item.texto) return sair();
      salvar.disabled = true;
      try { await pedir('/api/perfil/memoria/editar', { id: item.id, antes: item.texto, texto }); item.texto = texto; sair(); avisar(tx('Corrigido.')); }
      catch (e) { salvar.disabled = false; if (/mudou/.test(e.message)) return recarregar(e); erro.textContent = e.message; entrada.setAttribute('aria-invalid', 'true'); entrada.focus(); }
    };
    entrada.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); gravar(); } if (e.key === 'Escape') { e.preventDefault(); sair(); } });
    entrada.addEventListener('input', () => { erro.textContent = ''; entrada.removeAttribute('aria-invalid'); });
    salvar.addEventListener('click', gravar); cancelar.addEventListener('click', sair);
    const ed = el('div', 'mem-editor'); ed.append(entrada, el('div', 'mem-botoes'), erro);
    ed.querySelector('.mem-botoes').append(salvar, cancelar);
    li.replaceChildren(ed); li.classList.add('editando');
    entrada.focus(); entrada.select();
  }

  // Some na hora; só vai ao servidor quando o aviso com Desfazer vai embora (como apagar conversa).
  // Esquecer uma linha puxa as de baixo do mesmo arquivo uma posição para cima: os ids acompanham.
  function esquecerItem(item, li) {
    const irmaos = [...li.parentElement.children], pos = irmaos.indexOf(li);
    const proximo = () => { const bts = li.parentElement?.querySelectorAll('.mem-item:not([hidden]) .mem-bt:first-of-type'); return bts?.[Math.min(pos, bts.length - 1)] ?? campo; };
    li.hidden = true; item.saindo = true; recontar();
    // Trocou de caderno nesse meio tempo: a linha volta quando o caderno dela for desenhado de novo.
    const volta = () => { delete item.saindo; li.hidden = false; recontar(); if (!li.isConnected && !caderno.querySelector('.editando')) desenharCaderno(); };
    avisar(tx('Esquecido.'), {
      ms: 6000, focar: true,
      acao: { texto: tx('Desfazer'), fazer: () => { volta(); li.querySelector('.mem-bt')?.focus(); } },
      aoSumir: async motivo => {
        try {
          // Página saindo: o fetch normal pode ser cortado; keepalive termina o envio (a resposta ninguém lê).
          if (motivo === 'saida') { fetch('/api/perfil/memoria/esquecer', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf() }, body: JSON.stringify({ id: item.id, antes: item.texto }) }).catch(() => {}); return; }
          await pedir('/api/perfil/memoria/esquecer', { id: item.id, antes: item.texto });
          const [pref, n] = [item.id.slice(0, item.id.lastIndexOf(':')), Number(item.id.slice(item.id.lastIndexOf(':') + 1))];
          for (const o of todos()) { const k = o.id.lastIndexOf(':'); if (o !== item && o.id.slice(0, k) === pref && Number(o.id.slice(k + 1)) > n) o.id = `${pref}:${Number(o.id.slice(k + 1)) - 1}`; }
          for (const lista of listas()) { const i = lista.indexOf(item); if (i >= 0) lista.splice(i, 1); }
          if (motivo !== 'saida') { li.remove(); recontar(); if (!caderno.querySelector('.editando')) desenharCaderno(); }
        } catch (e) { volta(); if (motivo !== 'saida') avisar(/mudou/.test(e.message) ? e.message : tx('Não consegui esquecer agora. Tente de novo.')); }
      },
      voltarFoco: proximo,
    });
  }

  // ---- estante e caderno. O caderno aberto vem do endereço (?agente=<id>); sem ele, o da pessoa.
  const vivos = itens => itens.filter(i => !i.saindo);
  const aberto = () => dados.agentes.find(a => a.id === new URLSearchParams(location.search).get('agente')) ?? null;
  const daPessoa = () => [...dados.quem, ...dados.lembro, ...dados.areas.flatMap(a => a.itens)];
  const contagem = a => {
    const n = vivos(a ? a.itens : daPessoa()).length;
    return n ? `${n} ${n === 1 ? tx('anotação') : tx('anotações')}` : tx('em branco');
  };
  // A grossura do caderno acompanha quantas anotações ele tem. O CSP barra style="": vai pelo CSSOM.
  const engrossar = (e, a) => e.style.setProperty('--folhas', Math.min(9, 2 + vivos(a ? a.itens : daPessoa()).length));
  const cor = a => `cor-${a ? (PERSONAGENS.includes(a.personagem) ? a.personagem : 'revy') : 'voce'}`;
  const bicho = (a, classe) => { const i = el('img', classe); i.src = `/personagens/${PERSONAGENS.includes(a.personagem) ? a.personagem : 'revy'}.png`; i.alt = ''; i.width = i.height = 512; i.draggable = false; return i; };
  const endereco = a => a ? `/memoria?agente=${encodeURIComponent(a.id)}` : '/memoria';

  function capa(a) {
    const c = el('a', `capa ${cor(a)}`); c.href = endereco(a); c.dataset.caderno = a?.id ?? ''; c.draggable = false;
    c.append(el('strong', null, a ? a.nome : tx('Você')), el('small', null, contagem(a)));
    c.append(a ? bicho(a, 'capa-bicho') : el('span', 'capa-voce'));
    if (!a) c.lastChild.setAttribute('aria-hidden', 'true');
    engrossar(c, a);
    c.addEventListener('click', e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
      e.preventDefault();
      if (c.getAttribute('aria-current') !== 'page') abrir(a, c);
    });
    return c;
  }
  // Só quem anota fica na estante; o caderno aberto também, para a pessoa saber onde está.
  const naEstante = () => [null, ...dados.agentes.filter(a => a.aprende || a === aberto())];
  const arrumar = () => { const certos = naEstante(); if ([...estante.children].map(c => c.dataset.caderno).join() !== certos.map(a => a?.id ?? '').join()) estante.replaceChildren(...certos.map(capa)); };
  const marcar = () => { arrumar(); const id = aberto()?.id ?? ''; for (const c of estante.children) { if (c.dataset.caderno === id) c.setAttribute('aria-current', 'page'); else c.removeAttribute('aria-current'); } };
  const recontar = () => { for (const c of estante.children) { const a = dados.agentes.find(x => x.id === c.dataset.caderno) ?? null; c.querySelector('small').textContent = contagem(a); engrossar(c, a); } engrossar(caderno, aberto()); };

  // O personagem sai da capa e vai para a página, quando o navegador sabe fazer e a pessoa não pediu menos movimento.
  function abrir(a, c) {
    const trocar = () => { history.pushState(null, '', endereco(a)); desenharCaderno(); marcar(); };
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion:reduce)').matches) return trocar();
    const velho = caderno.querySelector('.cad-bicho'), novo = c.querySelector('.capa-bicho');
    if (velho) velho.style.viewTransitionName = 'none';
    if (novo) novo.style.viewTransitionName = 'bicho';
    document.startViewTransition(() => { if (novo) novo.style.viewTransitionName = ''; trocar(); });
  }
  // O pé das capas fica atrás do caderno: focar uma não pode rolar a estante para baixo e cortar o nome.
  estante.addEventListener('scroll', () => { if (estante.scrollTop) estante.scrollTop = 0; });
  addEventListener('popstate', () => { if (dados) { desenharCaderno(); marcar(); } });

  const LIMITE = 12; // Lista maior abre inteira no "Ver as N".
  function lista(itens, opcoes) {
    const vis = vivos(itens), ul = el('ul', 'mem-lista'); ul.append(...vis.slice(0, LIMITE).map(i => linha(i, opcoes)));
    if (vis.length <= LIMITE) return [ul];
    const mais = el('button', 'mem-mais', tx`Ver as ${vis.length}`); mais.type = 'button';
    mais.addEventListener('click', () => { const resto = vis.slice(LIMITE).filter(i => !i.saindo).map(i => linha(i, opcoes)); ul.append(...resto); mais.remove(); resto[0]?.querySelector('.mem-bt').focus(); });
    return [ul, mais];
  }
  function grupo(titulo, itens, nota) {
    const s = el('section', 'mem-grupo'), h = el('h3', null, titulo); h.id = 'mem-g' + (++grupo.n); s.setAttribute('aria-labelledby', h.id);
    s.append(h); if (nota) s.append(el('p', 'mem-nota', nota));
    s.append(...lista(itens, { data: true })); return s;
  }
  grupo.n = 0;
  function emBranco(titulo, texto, acao) {
    const d = el('div', 'cad-branco'); d.append(el('strong', null, titulo), el('p', null, texto)); if (acao) d.append(acao); return d;
  }

  function paginasDaPessoa(esq, dir) {
    const h = el('h2', null, tx('Sobre você')); h.id = 'cad-titulo'; esq.append(h);
    const quem = vivos(dados.quem);
    if (quem.length) esq.append(...lista(dados.quem, { rotulo: true }));
    else esq.append(el('p', 'cad-faz', tx('O que eu souber de você fica aqui, e todos os seus agentes leem.')));
    if (vivos(dados.lembro).length) dir.append(grupo(tx('O que eu lembro'), dados.lembro, tx('Todos os seus agentes leem.')));
    for (const area of dados.areas) if (vivos(area.itens).length) dir.append(grupo(area.nome, area.itens));
    if (!dir.childElementCount) dir.append(emBranco(quem.length ? tx('Nada anotado ainda') : tx('Ainda não guardei nada sobre você'), tx('Conte algo no campo acima, ou siga conversando comigo: o que valer a pena, eu anoto.')));
  }

  function paginasDoAgente(a, esq, dir) {
    const h = el('h2', null, a.nome); h.id = 'cad-titulo'; esq.append(h);
    if (a.faz) esq.append(el('p', 'cad-faz', a.faz));
    esq.append(bicho(a, 'cad-bicho'));
    const pe = el('div', 'cad-pe'); esq.append(pe);
    const b = el('button', 'troca'), txt = el('span'), nota = el('small'); b.type = 'button'; b.setAttribute('role', 'switch');
    const nome = el('strong', null, tx('Aprende com você')); nome.id = 'cad-aprende'; nota.id = 'cad-aprende-nota';
    b.setAttribute('aria-labelledby', nome.id); b.setAttribute('aria-describedby', nota.id);
    const pintar = () => { b.setAttribute('aria-checked', String(a.aprende)); nota.textContent = a.aprende ? tx('Anota sozinho o jeito que você gosta e avisa na conversa.') : tx('Não anota nada novo e sai da estante. O que já está aqui continua valendo.'); };
    b.addEventListener('click', async () => {
      if (b.getAttribute('aria-busy') === 'true') return;
      a.aprende = !a.aprende; pintar(); b.setAttribute('aria-busy', 'true');
      try { await pedir('/api/agentes/aprende', { id: a.id, dados: { aprende: a.aprende } }); }
      catch (e) { a.aprende = !a.aprende; pintar(); avisar(e.message); }
      b.removeAttribute('aria-busy');
    });
    pintar(); txt.append(nome, nota); pe.append(txt, b);
    if (vivos(a.itens).length) { dir.append(grupo(tx('O que aprendeu com você'), a.itens, a.id === 'revy' ? tx('Vale para todos os seus agentes.') : null)); return; }
    const conversar = el('a', 'acao', tx`Conversar com ${a.nome}`); conversar.href = `/conversa?agente=${encodeURIComponent(a.id)}`;
    dir.append(emBranco(tx`${a.nome} ainda não anotou nada`, tx('Corrija na conversa, como “sem emoji” ou “mais curto”. Com a chave ligada, a anotação é feita e avisada na hora.'), conversar));
  }

  function desenharCaderno() {
    const a = aberto(), folhas = el('div', 'cad-folhas'), esq = el('div', 'cad-pagina'), dir = el('div', 'cad-pagina');
    if (a) paginasDoAgente(a, esq, dir); else paginasDaPessoa(esq, dir);
    folhas.append(esq, dir); caderno.className = `caderno ${cor(a)}`; engrossar(caderno, a); caderno.replaceChildren(folhas);
    document.title = tx`${a ? `${a.nome} · ` : ''}Memória · Revy Agents`;
  }
  // Com muitos agentes a estante rola de lado: a capa do caderno aberto fica à vista.
  const mostrarCapa = () => { const c = estante.querySelector('[aria-current]'); if (c) estante.scrollLeft = c.offsetLeft + c.offsetWidth / 2 - estante.clientWidth / 2; };
  function desenhar() {
    estante.replaceChildren(...naEstante().map(capa));
    desenharCaderno(); marcar(); mostrarCapa();
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const texto = campo.value.trim();
    if (!texto) { aviso(tx('Escreva o que devo saber.'), true); return campo.focus(); }
    const b = form.querySelector('button'); b.disabled = true;
    try {
      const r = await pedir('/api/perfil/memoria/ensinar', { texto });
      dados.lembro.unshift(r.item); campo.value = ''; aviso('');
      if (aberto()) history.pushState(null, '', endereco(null)); // o que se ensina aqui vale para todos: mostra onde ficou
      desenhar(); avisar(tx('Guardado. Vale para todos os seus agentes.'));
    } catch (err) { aviso(err.message, true); campo.focus(); }
    b.disabled = false;
  });
  campo.addEventListener('input', () => aviso(''));

  try { await carregar({ guardado: true }); raiz.hidden = false; requestAnimationFrame(mostrarCapa); } catch { /* sem leitura, a seção não aparece */ }
}
