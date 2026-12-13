import { avatarHtml, ajustarAvatares } from '/personagens.mjs';
// Memória (só o dono): o que o agente guarda sobre ele, com Editar, Esquecer (com Desfazer) e Ensinar.
// Também as preferências que os agentes anotaram sozinhos ("Aprende com você"): as dele e as de cada agente, separadas por agente.
// O servidor monta a lista e dá um id a cada item; a tela só devolve o id e o texto que mostrou.
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const el = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; };
const dataCurta = (d, hoje = new Date()) => {
  const [a, m, dia] = d.split('-').map(Number);
  return `${dia} ${MESES[m - 1]}${a === hoje.getFullYear() ? '' : ' ' + a}`;
};
const semCrase = t => t.replace(/`/g, '');


export async function montarMemoria({ pedir, avisar, csrf }) {
  const raiz = document.getElementById('mem'), grupos = document.getElementById('mem-grupos');
  const form = document.getElementById('mem-ensinar'), campo = document.getElementById('mem-novo'), msg = document.getElementById('mem-msg');
  let dados = null;
  const listas = () => [dados.quem, dados.lembro, dados.preferencias, ...dados.agentes.map(a => a.itens), ...dados.areas.map(a => a.itens)];
  const todos = () => listas().flat();
  const aviso = (t, erro) => { msg.textContent = t; msg.classList.toggle('erro', !!erro); };

  async function carregar() {
    const r = await fetch('/api/perfil/memoria', { cache: 'no-store' });
    if (!r.ok) throw new Error();
    dados = await r.json();
    dados.preferencias ??= []; dados.agentes ??= [];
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
    const editar = el('button', 'mem-bt', 'Editar'), esquecer = el('button', 'mem-bt esquecer', 'Esquecer');
    editar.type = esquecer.type = 'button';
    editar.setAttribute('aria-label', `Editar: ${semCrase(item.texto)}`); esquecer.setAttribute('aria-label', `Esquecer: ${semCrase(item.texto)}`);
    editar.addEventListener('click', () => editando(li, item, { rotulo, data }));
    esquecer.addEventListener('click', () => esquecerItem(item, li));
    lado.append(editar, esquecer);
    li.append(corpo, lado);
    return li;
  }

  function editando(li, item, opcoes) {
    const entrada = el('input', 'mem-edita'); entrada.value = item.texto; entrada.maxLength = 300;
    entrada.setAttribute('aria-label', 'Texto do que sei');
    const salvar = el('button', 'mem-bt forte', 'Salvar'), cancelar = el('button', 'mem-bt', 'Cancelar');
    salvar.type = cancelar.type = 'button';
    const erro = el('p', 'msg erro'); erro.setAttribute('role', 'alert');
    const novaLinha = () => { const n = linha(item, opcoes); li.replaceWith(n); return n; };
    const sair = () => novaLinha().querySelector('.mem-bt').focus();
    const gravar = async () => {
      const texto = entrada.value.trim();
      if (!texto || texto === item.texto) return sair();
      salvar.disabled = true;
      try { await pedir('/api/perfil/memoria/editar', { id: item.id, antes: item.texto, texto }); item.texto = texto; sair(); avisar('Corrigido.'); }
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
    li.hidden = true;
    const volta = () => { li.hidden = false; };
    avisar('Esquecido.', {
      ms: 6000, focar: true,
      acao: { texto: 'Desfazer', fazer: () => { volta(); li.querySelector('.mem-bt')?.focus(); } },
      aoSumir: async motivo => {
        try {
          // Página saindo: o fetch normal pode ser cortado; keepalive termina o envio (a resposta ninguém lê).
          if (motivo === 'saida') { fetch('/api/perfil/memoria/esquecer', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf() }, body: JSON.stringify({ id: item.id, antes: item.texto }) }).catch(() => {}); return; }
          await pedir('/api/perfil/memoria/esquecer', { id: item.id, antes: item.texto });
          const [pref, n] = [item.id.slice(0, item.id.lastIndexOf(':')), Number(item.id.slice(item.id.lastIndexOf(':') + 1))];
          for (const o of todos()) { const k = o.id.lastIndexOf(':'); if (o !== item && o.id.slice(0, k) === pref && Number(o.id.slice(k + 1)) > n) o.id = `${pref}:${Number(o.id.slice(k + 1)) - 1}`; }
          for (const lista of listas()) { const i = lista.indexOf(item); if (i >= 0) lista.splice(i, 1); }
          dados.agentes = dados.agentes.filter(a => a.itens.length);
          if (motivo !== 'saida') { li.remove(); desenhar(); }
        } catch (e) { volta(); if (motivo !== 'saida') avisar(/mudou/.test(e.message) ? e.message : 'Não consegui esquecer agora. Tente de novo.'); }
      },
      voltarFoco: proximo,
    });
  }

  function grupo(titulo, itens, opcoes, vazio) {
    const s = el('section', 'mem-grupo'), id = 'mem-g' + grupos.children.length;
    const h = el('h3', null, titulo); h.id = id; s.setAttribute('aria-labelledby', id);
    s.append(h);
    if (!itens.length) { s.append(el('p', 'mem-vazio', vazio)); return s; }
    const ul = el('ul', 'mem-lista'); ul.append(...itens.map(i => linha(i, opcoes)));
    s.append(ul); return s;
  }

  function desenhar() {
    const vazio = !dados.quem.length && !dados.lembro.length && !dados.areas.length && !dados.preferencias.length && !dados.agentes.length;
    const blocos = [];
    if (vazio) blocos.push(el('p', 'mem-vazio solto', 'Ainda não guardei nada sobre você. Conte algo no campo acima, ou siga conversando comigo: o que valer a pena, eu anoto.'));
    else {
      if (dados.quem.length) blocos.push(grupo('Quem você é', dados.quem, { rotulo: true }));
      blocos.push(grupo('O que lembro', dados.lembro, { data: true }, 'Nada por aqui ainda.'));
      // O que os agentes anotaram sozinhos: o que vale para todos eles, e depois o de cada um, com o rosto.
      if (dados.preferencias.length) {
        const g = grupo('Suas preferências', dados.preferencias, { data: true });
        g.querySelector('h3').after(el('p', 'mem-nota', 'Anotadas por quem conversa com você. Valem para todos os seus agentes.'));
        blocos.push(g);
      }
      for (const a of dados.agentes) {
        const g = grupo(`O que o ${a.nome} aprendeu`, a.itens, { data: true }), h = g.querySelector('h3');
        const rosto = document.createElement('template'); rosto.innerHTML = avatarHtml({ nome: a.nome, personagem: a.personagem }, 28, 'deco');
        h.prepend(rosto.content); h.classList.add('com-rosto'); ajustarAvatares(h);
        g.classList.add('mem-agente'); blocos.push(g);
      }
      if (dados.areas.length) {
        const a = el('section', 'mem-grupo'), h = el('h3', null, 'Por área'); a.append(h);
        for (const area of dados.areas) {
          const sub = el('div', 'mem-area'), t = el('h4', null, area.nome), ul = el('ul', 'mem-lista');
          ul.append(...area.itens.map(i => linha(i, { data: true }))); sub.append(t, ul); a.append(sub);
        }
        blocos.push(a);
      }
    }
    grupos.replaceChildren(...blocos);
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const texto = campo.value.trim();
    if (!texto) { aviso('Escreva o que devo saber.', true); return campo.focus(); }
    const b = form.querySelector('button'); b.disabled = true;
    try {
      const r = await pedir('/api/perfil/memoria/ensinar', { texto });
      dados.lembro.unshift(r.item); campo.value = ''; aviso(''); desenhar(); avisar('Guardado.');
    } catch (err) { aviso(err.message, true); campo.focus(); }
    b.disabled = false;
  });
  campo.addEventListener('input', () => aviso(''));

  try { await carregar(); raiz.hidden = false; } catch { /* sem leitura, a seção não aparece */ }
}
