// A seção "Voz" do Meu perfil (só o dono, só com o módulo voz ligado): nome, modo de conversa e ajustes das chamadas.
// Mostra uma linha de resumo e, em Editar, o formulário; Salvar grava e vale a partir da próxima chamada.
// As listas (modos, vozes, tempos) vêm do servidor: a tela não repete o que o motor já decide.

import { tx } from './idioma.mjs';
const el = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; };
const nomeDe = (lista, id) => lista.find((x) => (x.id ?? x) === id)?.nome ?? id;

export const resumoDaVoz = (a, opcoes) => [a.nome || tx('Sem nome'), nomeDe(opcoes.modos, a.modo), `voz ${a.voz}`].join(' · ');

function campoSelect(id, rotulo, itens, valor, dica) {
  const s = el('select'); s.id = id;
  for (const i of itens) { const o = el('option', null, i.nome ?? i); o.value = i.id ?? i; o.selected = (i.id ?? i) === valor; s.append(o); }
  const caixa = el('div', 'voz-campo');
  const l = el('label', null, rotulo); l.htmlFor = id;
  caixa.append(l, s); if (dica) caixa.append(el('p', 'dica', dica));
  return { caixa, s };
}

// `ctx`: { dados: { ajustes, opcoes }, pedir(rota, corpo), antes: nó antes do qual a seção entra, avisar(texto): o aviso (toast)
// de quando deu certo }. A linha `voz-msg` fica para o erro.
export function montarVoz({ dados, pedir, antes, avisar = () => {} }) {
  let { ajustes } = dados; const { opcoes } = dados;
  const secao = el('section', 'bloco'); secao.id = 'voz-bloco'; secao.setAttribute('aria-labelledby', 'voz-perfil-titulo');
  const linha = el('div', 'linha');
  const titulo = el('div'); const h = el('h2', null, tx('Voz')); h.id = 'voz-perfil-titulo';
  const resumo = el('p', 'estado'); resumo.id = 'voz-resumo'; titulo.append(h, resumo);
  const abrir = el('button', null, tx('Editar')); abrir.type = 'button'; abrir.id = 'voz-editar'; abrir.setAttribute('aria-expanded', 'false'); abrir.setAttribute('aria-controls', 'voz-form');
  linha.append(titulo, abrir);
  const form = el('form', 'voz-form'); form.id = 'voz-form'; form.hidden = true;
  const msg = el('p', 'msg'); msg.id = 'voz-msg'; msg.setAttribute('role', 'status');
  secao.append(linha, form, msg);
  const dizer = (texto, erro) => { msg.textContent = texto; msg.classList.toggle('erro', !!erro); };

  function pintarResumo() { resumo.textContent = resumoDaVoz(ajustes, opcoes); }

  function montarForm() {
    form.replaceChildren();
    const nome = el('div', 'voz-campo'); const ln = el('label', null, tx('Nome')); ln.htmlFor = 'v-nome';
    const inome = el('input'); inome.id = 'v-nome'; inome.maxLength = 30; inome.autocomplete = 'off'; inome.value = ajustes.nome;
    nome.append(ln, inome, el('p', 'dica', tx('Como a voz se chama. Só letras, espaço e hífen. Vazio, ela fica sem nome.')));
    const modos = el('fieldset', 'voz-modos'); modos.append(el('legend', null, tx('Modo')));
    for (const m of opcoes.modos) {
      const rotulo = el('label', 'voz-modo'); const r = el('input'); r.type = 'radio'; r.name = 'v-modo'; r.value = m.id; r.checked = m.id === ajustes.modo;
      const t = el('span', 'voz-modo-texto'); t.append(el('b', null, m.nome), el('span', null, m.descricao));
      rotulo.append(r, t); modos.append(rotulo);
    }
    const voz = campoSelect('v-voz', tx('Voz'), opcoes.vozes, ajustes.voz);
    const pac = campoSelect('v-pac', tx('Paciência'), opcoes.paciencias, ajustes.paciencia, tx('Quanto ela espera você terminar de falar.'));
    const sen = campoSelect('v-sen', tx('Sensibilidade ao barulho'), opcoes.sensibilidades, ajustes.sensibilidade, tx('Baixa ignora mais ruído do ambiente.'));
    const res = campoSelect('v-res', tx('Respostas'), opcoes.respostas, ajustes.respostas);
    const ctx = el('fieldset', 'voz-camadas'); ctx.append(el('legend', null, tx('Contexto ao abrir')));
    const marcas = {};
    for (const [id, nomeCamada] of [['agenda', tx('Agenda')], ['email', 'E-mail'], ['projetos', tx('Projetos')]]) {
      const rotulo = el('label', 'voz-marca'); const c = el('input'); c.type = 'checkbox'; c.checked = ajustes.camadas[id] !== false; marcas[id] = c;
      rotulo.append(c, el('span', null, nomeCamada)); ctx.append(rotulo);
    }
    ctx.append(el('p', 'dica', tx('Menos itens, chamada mais rápida. Sem e-mail, nada dele aparece na tela quando tem alguém do lado.')));
    const salvar = el('button', 'primary-button', tx('Salvar')); salvar.type = 'submit';
    const cancelar = el('button', 'text-button', tx('Cancelar')); cancelar.type = 'button'; cancelar.id = 'voz-cancelar';
    const botoes = el('div', 'botoes'); botoes.append(salvar, cancelar);
    form.append(nome, modos, voz.caixa, pac.caixa, sen.caixa, res.caixa, ctx, el('p', 'dica', tx('Vale a partir da próxima chamada.')), botoes);
    cancelar.addEventListener('click', () => alternar(false));
    form.onsubmit = async (e) => {
      e.preventDefault(); dizer(''); salvar.disabled = true;
      try {
        const r = await pedir('/api/perfil/voz', {
          nome: inome.value.trim(), modo: form.querySelector('input[name="v-modo"]:checked')?.value, voz: voz.s.value, paciencia: pac.s.value,
          sensibilidade: sen.s.value, respostas: res.s.value, camadas: Object.fromEntries(Object.entries(marcas).map(([k, c]) => [k, c.checked])),
        });
        ajustes = r.ajustes; pintarResumo(); alternar(false, false); avisar(tx('Salvo. Vale a partir da próxima chamada.'));
      } catch (err) { dizer(err.message, true); } finally { salvar.disabled = false; }
    };
  }

  function alternar(aberto, foco = true) {
    if (aberto) { montarForm(); dizer(''); }
    form.hidden = !aberto; abrir.hidden = aberto; abrir.setAttribute('aria-expanded', String(aberto));
    if (aberto) form.querySelector('#v-nome').focus(); else if (foco) abrir.focus();
  }
  abrir.addEventListener('click', () => alternar(true));
  pintarResumo();
  antes.before(secao);
  return secao;
}
