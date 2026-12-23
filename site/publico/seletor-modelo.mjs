// O seletor único "✳ Claude Opus · Alto ⌄" dentro do campo de mensagem (spec de 19 dez 2026). Os <select> #escolher-modelo,
// #escolher-versao, #escolher-esforco e #escolher-conta continuam sendo o estado (conversa.js lê e escreve neles); aqui só se
// desenha o botão e o menu a partir deles, e a escolha no menu vira um `change` no select, que segue o caminho de sempre (troca
// com aviso, esteira).
import { tx } from './idioma.mjs';
import { nomeDoLogin } from './claude-code.mjs';
import { familiaDoModelo, maiuscula } from './chat-forma.mjs';
import { estadoDoRestante } from './limites-formato.mjs';

const ICONES = {
  claude: '<svg viewBox="0 0 24 24" class="ic-claude"><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4"/></svg>',
  deepseek: '<svg viewBox="0 0 24 24" class="ic-deepseek"><path d="M23.748 4.482c-.254-.124-.364.113-.512.234-.051.039-.094.09-.137.136-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.156-.708-.311-.955-.65-.172-.241-.219-.51-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.093.172.187.129.323-.082.28-.18.552-.266.833-.055.179-.137.217-.329.14a5.526 5.526 0 01-1.736-1.18c-.857-.828-1.631-1.742-2.597-2.458a11.365 11.365 0 00-.689-.471c-.985-.957.13-1.743.388-1.836.27-.098.093-.432-.779-.428-.872.004-1.67.295-2.687.684a3.055 3.055 0 01-.465.137 9.597 9.597 0 00-2.883-.102c-1.885.21-3.39 1.102-4.497 2.623C.082 8.606-.231 10.684.152 12.85c.403 2.284 1.569 4.175 3.36 5.653 1.858 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.133-.284 4.994-1.86.47.234.962.327 1.78.397.63.059 1.236-.03 1.705-.128.735-.156.684-.837.419-.961-2.155-1.004-1.682-.595-2.113-.926 1.096-1.296 2.746-2.642 3.392-7.003.05-.347.007-.565 0-.845-.004-.17.035-.237.23-.256a4.173 4.173 0 001.545-.475c1.396-.763 1.96-2.015 2.093-3.517.02-.23-.004-.467-.247-.588zM11.581 18c-2.089-1.642-3.102-2.183-3.52-2.16-.392.024-.321.471-.235.763.09.288.207.486.371.739.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.167-1.361-.802-2.5-1.86-3.301-3.307-.774-1.393-1.224-2.887-1.298-4.482-.02-.386.093-.522.477-.592a4.696 4.696 0 011.529-.039c2.132.312 3.946 1.265 5.468 2.774.868.86 1.525 1.887 2.202 2.891.72 1.066 1.494 2.082 2.48 2.914.348.292.625.514.891.677-.802.09-2.14.11-3.054-.614zm1-6.44a.306.306 0 01.415-.287.302.302 0 01.2.288.306.306 0 01-.31.307.303.303 0 01-.304-.308zm3.11 1.596c-.2.081-.399.151-.59.16a1.245 1.245 0 01-.798-.254c-.274-.23-.47-.358-.552-.758a1.73 1.73 0 01.016-.588c.07-.327-.008-.537-.239-.727-.187-.156-.426-.199-.688-.199a.559.559 0 01-.254-.078c-.11-.054-.2-.19-.114-.358.028-.054.16-.186.192-.21.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.391.451.462.576.685.914.176.265.336.537.445.848.067.195-.019.354-.25.452z"/></svg>',
  ember: '<svg viewBox="0 0 24 24" class="ic-ember"><path d="M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973a6.624 6.624 0 0 0 .265.86 5.297 5.297 0 0 0 .371.761c.696 1.159 1.818 1.927 3.593 1.927 1.497 0 2.633-.671 3.965-2.444.76-1.012 1.144-1.626 2.663-4.32l.756-1.339.186-.325c.061.1.121.196.183.3l2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314 1.046.987 1.992 1.22 3.06 1.22 1.075 0 1.876-.355 2.455-.843a3.743 3.743 0 0 0 .81-.973c.542-.939.861-2.127.861-3.745 0-2.72-.681-5.357-2.084-7.45-1.282-1.912-2.957-2.93-4.716-2.93-1.047 0-2.088.467-3.053 1.308-.652.57-1.257 1.29-1.82 2.05-.69-.875-1.335-1.547-1.958-2.056-1.182-.966-2.315-1.303-3.454-1.303zm10.16 2.053c1.147 0 2.188.758 2.992 1.999 1.132 1.748 1.647 4.195 1.647 6.4 0 1.548-.368 2.9-1.839 2.9-.58 0-1.027-.23-1.664-1.004-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a44.908 44.908 0 0 0-1.255-1.98c.07-.109.141-.224.211-.327 1.12-1.667 2.118-2.602 3.358-2.602zm-10.201.553c1.265 0 2.058.791 2.675 1.446.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338-1.191 1.649-1.81 1.817-2.486 1.817-.524 0-1.038-.237-1.383-.794-.263-.426-.464-1.13-.464-2.046 0-2.221.63-4.535 1.66-6.088.454-.687.964-1.226 1.533-1.533a2.264 2.264 0 0 1 1.088-.285z"/></svg>', // Ember é da Meta: o logo da Meta
  outro: '<svg viewBox="0 0 24 24" class="ic-outro"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>',
};
// O nome de cada esforço, igual no seletor do chat, na gaveta, no Novo pedido do card e no Configurar da Prospecção.
export const NOMES_DO_ESFORCO = Object.freeze({ off: tx('sem raciocínio'), minimal: tx('mínimo'), low: tx('baixo'), medium: tx('médio'), high: tx('alto'), xhigh: tx('muito alto'), max: tx('máximo') });
export const iconeDoModelo = (ref, nome) => ICONES[familiaDoModelo(ref, nome)];
const CERTO = '<svg viewBox="0 0 24 24" class="cv-menu-certo" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';

// Os nós do HTML (conversa.html). Só o chat tem as versões do Claude (`selVersao`, `listaVersoes`, `blocoVersoes`) e as contas
// (`selConta`, `listaContas`, `blocoConta`, `idadeConta`). `aoAbrir`: o menu acabou de abrir.
export function ligarSeletor({ caixa, botao, menu, selModelo, selVersao, selEsforco, selConta, listaModelos, listaVersoes, blocoVersoes, listaEsforcos, blocoEsforco, listaContas, blocoConta, idadeConta, nota, aoAbrir = () => {} }) {
  const aberto = () => !menu.hidden;
  function fechar(focar = false) {
    if (!aberto()) return;
    menu.hidden = true; botao.setAttribute('aria-expanded', 'false');
    if (focar) botao.focus();
  }
  function abrir() {
    if (botao.disabled) return;
    // O espaço entre o cabeçalho e o campo, medido agora: o campo cresce com o texto.
    menu.style.setProperty('--teto', `${Math.max(200, Math.round(caixa.getBoundingClientRect().top) - 80)}px`);
    menu.hidden = false; botao.setAttribute('aria-expanded', 'true');
    (menu.querySelector('[role=radio][aria-checked=true]:not([aria-disabled=true])') ?? menu.querySelector('[role=radio]:not([aria-disabled=true])') ?? botao).focus();
    aoAbrir();
  }
  const mudar = (sel, valor) => { if (sel.value === valor) return; sel.value = valor; sel.dispatchEvent(new Event('change', { bubbles: true })); };
  // `chave` e `valor`: o data-* que diz de quem é o botão (data-modelo, data-versao, data-esforco, data-conta).
  function radio(rotulo, marcado, travado, aoClicar, classe, chave, valor) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset[chave] = valor; b.setAttribute('role', 'radio'); b.className = classe;
    b.setAttribute('aria-checked', String(marcado)); b.tabIndex = marcado ? 0 : -1;
    if (travado) b.setAttribute('aria-disabled', 'true');
    b.addEventListener('click', () => { if (!travado) aoClicar(); });
    b.append(...rotulo);
    return b;
  }
  // Setas dentro de um grupo de rádios, como o leitor de tela espera.
  const comSetas = (grupo) => { if (grupo.dataset.setas) return; grupo.dataset.setas = '1'; grupo.addEventListener('keydown', (e) => { // uma vez só: a gaveta espelha de novo a cada abertura
    const itens = [...grupo.querySelectorAll('[role=radio]:not([aria-disabled=true])')], i = itens.indexOf(document.activeElement);
    if (i < 0) return;
    const passo = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!passo) return;
    e.preventDefault(); itens[(i + passo + itens.length) % itens.length].focus();
  }); };
  for (const grupo of [listaModelos, listaVersoes, listaEsforcos, listaContas]) if (grupo) comSetas(grupo);
  // Redesenhar troca os botões: o foco volta para o mesmo item do grupo. Sem nenhum marcado, o Tab entra pelo primeiro.
  function redesenhar(grupo, chave, nos) {
    const valor = grupo.contains(document.activeElement) ? document.activeElement.dataset[chave] : undefined;
    grupo.replaceChildren(...nos);
    const itens = [...grupo.querySelectorAll('[role=radio]:not([aria-disabled=true])')];
    if (itens.length && !itens.some((b) => b.tabIndex === 0)) itens[0].tabIndex = 0;
    if (valor !== undefined) (itens.find((b) => b.dataset[chave] === valor) ?? itens.find((b) => b.tabIndex === 0))?.focus({ preventScroll: true });
  }
  // Espelhos: a mesma escolha desenhada em outro lugar (a gaveta de ajustes). Mexer num repinta todos, porque o estado é o select.
  const espelhos = [];
  botao.addEventListener('click', () => (aberto() ? fechar() : abrir()));
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(true); } });
  // Escolher redesenha os botões: o clicado já saiu da página quando chega aqui, e não é um clique fora.
  document.addEventListener('click', (e) => { if (aberto() && !caixa.contains(e.target) && e.target.isConnected) fechar(); });
  // Pinta botão e menu a partir dos selects. `visivel` false esconde tudo; `fixo` trava o modelo, que aparece como texto, e
  // `esforcoFixo` (igual a `fixo` se não vier) trava o esforço. No card aberto do Desenvolvedor só o modelo fica travado.
  let ultimo = {};
  function pintar(opcoes = ultimo) {
    ultimo = opcoes;
    const { visivel = true, fixo = false, esforcoFixo = fixo, notaTexto = '' } = opcoes;
    for (const e of espelhos) e.raiz.hidden = !visivel || !selModelo.options.length;
    caixa.hidden = !visivel || !selModelo.options.length;
    if (caixa.hidden) { fechar(); return; }
    // Nenhum que roda (todos apagados): o botão diz isso em vez de mostrar um modelo que não dá para usar.
    const m = selModelo.selectedOptions[0] ?? { value: '', text: tx('Sem modelo') }, e = selEsforco.selectedOptions[0], versao = selVersao?.selectedOptions[0];
    const nome = versao ? `${m.text} ${versao.text}` : m.text;
    const ic = botao.querySelector('.cv-seletor-ic'); ic.innerHTML = iconeDoModelo(m.value, m.text);
    botao.querySelector('.cv-seletor-nome').textContent = nome;
    botao.classList.toggle('sem-modelo', !m.value);
    const temEsforco = Boolean(e) && !selEsforco.parentElement.hidden; // o rótulo do select é o que conversa.js esconde
    // Marcado mas sem rodar (o modelo salvo no Configurar da Prospecção, sem a chave): o botão diz isso no lugar do esforço.
    const semUso = Boolean(m.dataset?.aviso);
    botao.classList.toggle('sem-uso', semUso);
    botao.querySelector('.cv-seletor-esforco').textContent = semUso ? tx('Não conectado') : temEsforco ? maiuscula(e.text) : '';
    botao.querySelector('.cv-seletor-ponto').hidden = !semUso && !temEsforco;
    const tudoFixo = fixo && (esforcoFixo || !temEsforco);
    botao.classList.toggle('fixo', tudoFixo);
    const rotulo = tx`Modelo e esforço: ${nome}${semUso ? tx(', não conectado') : temEsforco ? `, ${e.text}` : ''}${tudoFixo ? tx('. Fixo neste card') : fixo ? tx('. Modelo fixo neste card') : ''}`;
    botao.setAttribute('aria-label', rotulo); botao.title = tudoFixo ? tx('Fixo neste card') : fixo ? tx('Trocar o esforço') : tx('Trocar o modelo e o esforço');
    desenharOpcoes({ listaModelos, listaVersoes, blocoVersoes, listaEsforcos, blocoEsforco }, fixo, esforcoFixo, temEsforco, () => fechar(true));
    for (const e of espelhos) desenharOpcoes(e, fixo, esforcoFixo, temEsforco, () => {});
    nota.textContent = notaTexto; nota.hidden = !notaTexto;
    // Na gaveta a nota só aparece no card (modelo travado): fora dele a escolha vale como sempre.
    for (const e of espelhos) if (e.nota) { e.nota.textContent = fixo ? notaTexto : ''; e.nota.hidden = !fixo || !notaTexto; }
  }
  function desenharOpcoes(alvo, fixo, esforcoFixo, temEsforco, depoisDoEsforco) {
    // O aviso igual em modelos seguidos (DeepSeek e Ember usam a mesma chave) aparece uma vez só, embaixo do último deles.
    const opcoes = [...selModelo.options];
    const avisoJunto = (o, i) => Boolean(o.dataset.aviso) && (opcoes[i - 1]?.dataset.aviso === o.dataset.aviso || opcoes[i + 1]?.dataset.aviso === o.dataset.aviso);
    const linhaDoModelo = (o, semAviso = false) => {
      const ic = document.createElement('span'); ic.className = 'cv-menu-ic'; ic.setAttribute('aria-hidden', 'true'); ic.innerHTML = iconeDoModelo(o.value, o.text);
      const texto = document.createElement('span'); texto.className = 'cv-menu-texto';
      const nome = document.createElement('b'); nome.textContent = o.text; texto.append(nome);
      // O que não roda leva embaixo o aviso do que falta (o mesmo texto em todo agente, vindo do servidor).
      if (o.dataset.aviso && !semAviso) { const s = document.createElement('span'); s.className = 'cv-menu-aviso'; s.textContent = o.dataset.aviso; texto.append(s); }
      return [ic, texto];
    };
    // Modelo travado: só o do card, como texto (sem cara de botão nem de rádio).
    alvo.listaModelos.setAttribute('role', fixo ? 'group' : 'radiogroup');
    if (fixo) {
      const o = selModelo.selectedOptions[0] ?? selModelo.options[0];
      const linha = document.createElement('div'); linha.className = 'cv-menu-modelo-fixo'; linha.dataset.modeloFixo = o?.value ?? '';
      if (o) linha.append(...linhaDoModelo(o));
      alvo.listaModelos.replaceChildren(linha);
    } else redesenhar(alvo.listaModelos, 'modelo', opcoes.flatMap((o, i) => {
      const junto = avisoJunto(o, i);
      const [ic, texto] = linhaDoModelo(o, junto);
      // O ✓ é do que vai rodar: o marcado que não roda fica sem ele (o botão já diz "Não conectado").
      const marcado = o.value === selModelo.value, certo = document.createElement('span'); certo.innerHTML = marcado && !o.dataset.aviso ? CERTO : '';
      const b = radio([ic, texto, certo], marcado, fixo || selModelo.disabled || o.disabled, () => mudar(selModelo, o.value), 'cv-menu-item cv-menu-modelo-item', 'modelo', o.value);
      if (o.dataset.aviso) b.classList.add('sem-uso');
      if (!junto || opcoes[i + 1]?.dataset.aviso === o.dataset.aviso) return [b];
      const nota = document.createElement('p'); nota.className = 'cv-menu-aviso cv-menu-aviso-junto'; nota.textContent = o.dataset.aviso;
      return [b, nota];
    }));
    // As versões do Claude, logo embaixo dele. Sem versão a escolher (outro modelo, card), a parte se recolhe.
    if (alvo.blocoVersoes) {
      const versoes = [...selVersao.options];
      alvo.blocoVersoes.hidden = !versoes.length;
      if (versoes.length) redesenhar(alvo.listaVersoes, 'versao', versoes.map((o) => radio([o.text], o.selected, false, () => mudar(selVersao, o.value), 'cv-menu-versao', 'versao', o.value)));
    }
    const esforcos = [...selEsforco.options];
    alvo.blocoEsforco.hidden = !temEsforco || !esforcos.length;
    redesenhar(alvo.listaEsforcos, 'esforco', esforcos.map((o) => radio([maiuscula(o.text)], o.value === selEsforco.value, esforcoFixo || selEsforco.disabled, () => { mudar(selEsforco, o.value); pintar(); depoisDoEsforco(); }, 'cv-menu-esforco', 'esforco', o.value)));
  }
  // As contas do Claude: `{ itens: [{ nome, cincoHoras, semana }], escolhida, fixa, idade }`, com cada janela em porcentagem usada
  // ou null (sem leitura); 'carregando' guarda o lugar delas; null esconde a parte. Pintada à parte: a leitura nova que chega com
  // o menu aberto não mexe no resto dele.
  function pintarContas(contas) {
    blocoConta.hidden = !contas;
    if (!contas) return;
    const carregando = contas === 'carregando', travada = carregando || contas.fixa;
    idadeConta.textContent = carregando ? '' : contas.idade;
    listaContas.setAttribute('aria-busy', String(carregando));
    listaContas.setAttribute('role', travada ? 'group' : 'radiogroup');
    if (carregando) { listaContas.replaceChildren(ossoDaConta()); return; }
    redesenhar(listaContas, 'conta', contas.itens.map((c) => {
      const marcada = c.nome === contas.escolhida, fala = (rotulo, uso) => (uso === null ? tx`${rotulo} sem leitura` : tx`${rotulo} ${uso}% usado`);
      const certo = no('span', 'cv-conta-certo'); if (marcada) certo.innerHTML = CERTO;
      const partes = [no('span', 'cv-conta-nome', nomeDoLogin(c.nome)), certo, ...linhaDoUso(tx('5 horas'), c.cincoHoras), ...linhaDoUso(tx('semana'), c.semana)];
      let linha;
      if (travada) { linha = no('div', 'cv-conta'); linha.setAttribute('role', 'group'); linha.dataset.contaFixa = c.nome; linha.append(...partes); }
      else linha = radio(partes, marcada, false, () => mudar(selConta, c.nome), 'cv-conta', 'conta', c.nome);
      linha.setAttribute('aria-label', `${nomeDoLogin(c.nome)}, ${fala(tx('5 horas'), c.cincoHoras)}, ${fala(tx('semana'), c.semana)}`);
      return linha;
    }));
  }
  // `e`: { raiz, listaModelos, listaVersoes, blocoVersoes, listaEsforcos, blocoEsforco, nota? }. Devolve como tirar.
  function espelhar(e) { espelhos.push(e); for (const grupo of [e.listaModelos, e.listaVersoes, e.listaEsforcos]) comSetas(grupo); pintar(); return () => espelhos.splice(espelhos.indexOf(e), 1); }
  // O select pode mudar por fora (a troca com aviso volta atrás, a esteira escolhe): os espelhos acompanham.
  for (const sel of [selModelo, selVersao, selEsforco]) sel?.addEventListener('change', () => { if (espelhos.length) queueMicrotask(() => pintar()); });
  return { pintar, pintarContas, fechar, aberto, espelhar };
}
const no = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto !== undefined) e.textContent = texto; return e; };
// Uma janela da conta: o nome, a barra e a porcentagem usada, na mesma régua do cartão de limites (âmbar com 20% ou menos
// sobrando, rosa em 100%). O número está sempre escrito: a cor nunca é o único sinal.
function linhaDoUso(rotulo, uso) {
  const barra = no('span', 'cv-conta-barra'), cheio = no('i'), pct = no('span', 'cv-conta-pct', uso === null ? tx('sem leitura') : `${uso}%`);
  cheio.style.setProperty('--usado', `${uso ?? 0}%`); barra.append(cheio);
  barra.dataset.uso = pct.dataset.uso = estadoDoRestante(uso === null ? null : 100 - uso);
  return [no('span', 'cv-conta-janela', rotulo), barra, pct];
}
function ossoDaConta() {
  const linha = no('div', 'cv-conta cv-conta-osso');
  linha.append(no('span', 'visually-hidden', tx('Carregando as contas')), ...['nome', 'janela', 'barra', 'pct', 'janela', 'barra', 'pct'].map((parte) => no('span', `cv-osso cv-osso-${parte}`)));
  return linha;
}

// O mesmo seletor num formulário (o modelo das rodadas no Configurar da Prospecção): os dois <select> do campo continuam sendo
// o estado e o valor que o Salvar lê; aqui se monta o botão e o menu do chat em volta deles (estilo em seletor-modelo.css).
// `id`: prefixo único na página. Devolve { caixa, botao, pintar }; quem chama põe a `caixa` no lugar do campo.
export function seletorNoFormulario({ id, selModelo, selEsforco, nota = '' }) {
  const caixa = no('div', 'seletor-modelo'), botao = no('button', 'cv-seletor'), menu = no('div', 'cv-menu cv-menu-modelo');
  botao.type = 'button'; botao.setAttribute('aria-haspopup', 'dialog'); botao.setAttribute('aria-expanded', 'false'); botao.setAttribute('aria-controls', `${id}-menu`);
  const ic = no('span', 'cv-seletor-ic'), nome = no('span', 'cv-seletor-nome'), ponto = no('span', 'cv-seletor-ponto', '·'), esforco = no('span', 'cv-seletor-esforco');
  ic.setAttribute('aria-hidden', 'true'); ponto.setAttribute('aria-hidden', 'true');
  const seta = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); seta.setAttribute('class', 'cv-seletor-seta'); seta.setAttribute('viewBox', '0 0 24 24'); seta.setAttribute('aria-hidden', 'true');
  const traco = document.createElementNS('http://www.w3.org/2000/svg', 'path'); traco.setAttribute('d', 'm6 9 6 6 6-6'); seta.append(traco);
  botao.append(ic, nome, ponto, esforco, seta);
  menu.id = `${id}-menu`; menu.hidden = true; menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-label', tx('Modelo e esforço'));
  const tModelos = no('p', 'cv-menu-titulo', tx('Modelo')), listaModelos = no('div', 'cv-menu-modelos');
  tModelos.id = `${id}-t-modelos`; listaModelos.setAttribute('role', 'radiogroup'); listaModelos.setAttribute('aria-labelledby', tModelos.id);
  const blocoEsforco = no('div', 'cv-menu-bloco-esforco'), tEsforco = no('p', 'cv-menu-titulo', tx('Esforço')), listaEsforcos = no('div', 'cv-menu-esforcos');
  tEsforco.id = `${id}-t-esforco`; listaEsforcos.setAttribute('role', 'radiogroup'); listaEsforcos.setAttribute('aria-labelledby', tEsforco.id);
  blocoEsforco.append(tEsforco, listaEsforcos);
  const notaEl = no('p', 'cv-menu-nota');
  menu.append(tModelos, listaModelos, blocoEsforco, notaEl);
  caixa.append(botao, menu);
  const s = ligarSeletor({ caixa, botao, menu, selModelo, selEsforco, listaModelos, listaEsforcos, blocoEsforco, nota: notaEl });
  const pintar = () => s.pintar({ notaTexto: nota });
  // O select muda por fora (o Desfazer, o servidor): o botão acompanha.
  for (const sel of [selModelo, selEsforco]) sel.addEventListener('change', () => queueMicrotask(pintar));
  // Escolher o modelo fecha o menu, como no chat.
  selModelo.addEventListener('change', () => s.fechar(true));
  return { caixa, botao, pintar, fechar: s.fechar };
}
