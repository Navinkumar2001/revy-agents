// O seletor único "✳ Claude · Alto ⌄" dentro do campo de mensagem (spec de 19 dez 2026). Os <select> #escolher-modelo e
// #escolher-esforco continuam sendo o estado (conversa.js lê e escreve neles); aqui só se desenha o botão e o menu a
// partir deles, e a escolha no menu vira um `change` no select, que segue o caminho de sempre (troca com aviso, esteira).
import { familiaDoModelo, maiuscula } from './chat-forma.mjs';

const ICONES = {
  claude: '<svg viewBox="0 0 24 24" class="ic-claude"><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4"/></svg>',
  deepseek: '<svg viewBox="0 0 24 24" class="ic-deepseek"><circle cx="12" cy="12" r="10"/><path d="M6.5 13c2.5 2.6 7 2.4 10.5-2"/></svg>',
  ember: '<svg viewBox="0 0 24 24" class="ic-ember"><path d="M12 2c1 4 7 6.5 7 12a7 7 0 0 1-14 0c0-3.2 2-4.6 3.2-6.6 1 2 2 3 3.3 3.2C11.6 7.6 10.8 5 12 2Z"/></svg>',
  outro: '<svg viewBox="0 0 24 24" class="ic-outro"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>',
};
export const iconeDoModelo = (ref, nome) => ICONES[familiaDoModelo(ref, nome)];
const CERTO = '<svg viewBox="0 0 24 24" class="cv-menu-certo" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';

// `onde`: os nós do HTML (conversa.html). `aoEscolher` roda depois de cada escolha (o menu pode fechar).
export function ligarSeletor({ caixa, botao, menu, selModelo, selEsforco, listaModelos, listaEsforcos, blocoEsforco, nota }) {
  let descricao = () => '';
  const aberto = () => !menu.hidden;
  function fechar(focar = false) {
    if (!aberto()) return;
    menu.hidden = true; botao.setAttribute('aria-expanded', 'false');
    if (focar) botao.focus();
  }
  function abrir() {
    if (botao.disabled) return;
    menu.hidden = false; botao.setAttribute('aria-expanded', 'true');
    (menu.querySelector('[role=radio][aria-checked=true]:not([aria-disabled=true])') ?? menu.querySelector('[role=radio]:not([aria-disabled=true])') ?? menu.querySelector('select'))?.focus();
  }
  const mudar = (sel, valor) => { if (sel.value === valor) return; sel.value = valor; sel.dispatchEvent(new Event('change', { bubbles: true })); };
  function radio(rotulo, marcado, travado, aoClicar, classe) {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'radio'); b.className = classe;
    b.setAttribute('aria-checked', String(marcado)); b.tabIndex = marcado ? 0 : -1;
    if (travado) b.setAttribute('aria-disabled', 'true');
    b.addEventListener('click', () => { if (!travado) aoClicar(); });
    b.append(...rotulo);
    return b;
  }
  // Setas dentro de um grupo de rádios, como o leitor de tela espera.
  const comSetas = (grupo) => grupo.addEventListener('keydown', (e) => {
    const itens = [...grupo.querySelectorAll('[role=radio]:not([aria-disabled=true])')], i = itens.indexOf(document.activeElement);
    if (i < 0) return;
    const passo = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!passo) return;
    e.preventDefault(); itens[(i + passo + itens.length) % itens.length].focus();
  });
  comSetas(listaModelos); comSetas(listaEsforcos);
  // Espelhos: a mesma escolha desenhada em outro lugar (a gaveta de ajustes). Mexer num repinta todos, porque o estado é o select.
  const espelhos = [];
  botao.addEventListener('click', () => (aberto() ? fechar() : abrir()));
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(true); } });
  document.addEventListener('click', (e) => { if (aberto() && !caixa.contains(e.target)) fechar(); });
  // Pinta botão e menu a partir dos selects. `visivel` false esconde tudo; `fixo` mostra sem deixar trocar.
  let ultimo = {};
  function pintar(opcoes = ultimo) {
    ultimo = opcoes;
    const { visivel = true, fixo = false, notaTexto = '', descreve } = opcoes;
    if (descreve) descricao = descreve;
    for (const e of espelhos) e.raiz.hidden = !visivel || !selModelo.options.length;
    caixa.hidden = !visivel || !selModelo.options.length;
    if (caixa.hidden) { fechar(); return; }
    const m = selModelo.selectedOptions[0] ?? selModelo.options[0], e = selEsforco.selectedOptions[0];
    const ic = botao.querySelector('.cv-seletor-ic'); ic.innerHTML = iconeDoModelo(m.value, m.text);
    botao.querySelector('.cv-seletor-nome').textContent = m.text;
    const temEsforco = Boolean(e) && !selEsforco.parentElement.hidden; // o rótulo do select é o que conversa.js esconde
    botao.querySelector('.cv-seletor-esforco').textContent = temEsforco ? maiuscula(e.text) : '';
    botao.querySelector('.cv-seletor-ponto').hidden = !temEsforco;
    botao.classList.toggle('fixo', fixo);
    const rotulo = `Modelo e esforço: ${m.text}${temEsforco ? `, ${e.text}` : ''}${fixo ? '. Fixo neste card' : ''}`;
    botao.setAttribute('aria-label', rotulo); botao.title = fixo ? 'Fixo neste card' : 'Trocar o modelo e o esforço';
    desenharOpcoes({ listaModelos, listaEsforcos, blocoEsforco }, fixo, temEsforco, () => fechar(true));
    for (const e of espelhos) desenharOpcoes(e, fixo, temEsforco, () => {});
    nota.textContent = notaTexto; nota.hidden = !notaTexto;
  }
  function desenharOpcoes(alvo, fixo, temEsforco, depoisDoEsforco) {
    // Redesenhar troca os botões: quem estava com o foco num grupo volta para o marcado do mesmo grupo.
    const foco = alvo.listaModelos.contains(document.activeElement) ? alvo.listaModelos : alvo.listaEsforcos.contains(document.activeElement) ? alvo.listaEsforcos : null;
    alvo.listaModelos.replaceChildren(...[...selModelo.options].map((o) => {
      const ic = document.createElement('span'); ic.className = 'cv-menu-ic'; ic.setAttribute('aria-hidden', 'true'); ic.innerHTML = iconeDoModelo(o.value, o.text);
      const texto = document.createElement('span'); texto.className = 'cv-menu-texto';
      const nome = document.createElement('b'); nome.textContent = o.text; texto.append(nome);
      const d = descricao(o.value); if (d) { const s = document.createElement('span'); s.textContent = d; texto.append(s); }
      const marcado = o.value === selModelo.value, certo = document.createElement('span'); certo.innerHTML = marcado ? CERTO : '';
      const b = radio([ic, texto, certo], marcado, fixo || selModelo.disabled, () => mudar(selModelo, o.value), 'cv-menu-item cv-menu-modelo-item');
      b.dataset.modelo = o.value;
      return b;
    }));
    const esforcos = [...selEsforco.options];
    alvo.blocoEsforco.hidden = !temEsforco || !esforcos.length;
    alvo.listaEsforcos.replaceChildren(...esforcos.map((o) => {
      const b = radio([maiuscula(o.text)], o.value === selEsforco.value, fixo || selEsforco.disabled, () => { mudar(selEsforco, o.value); pintar(); depoisDoEsforco(); }, 'cv-menu-esforco');
      b.dataset.esforco = o.value;
      return b;
    }));
    foco?.querySelector('[aria-checked=true]')?.focus({ preventScroll: true });
  }
  // `e`: { raiz, listaModelos, listaEsforcos, blocoEsforco }. Devolve como tirar.
  function espelhar(e) { espelhos.push(e); comSetas(e.listaModelos); comSetas(e.listaEsforcos); pintar(); return () => espelhos.splice(espelhos.indexOf(e), 1); }
  // O select pode mudar por fora (a troca com aviso volta atrás, a esteira escolhe): os espelhos acompanham.
  for (const sel of [selModelo, selEsforco]) sel.addEventListener('change', () => { if (espelhos.length) queueMicrotask(() => pintar()); });
  return { pintar, fechar, aberto, espelhar };
}
