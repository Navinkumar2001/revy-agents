// Gaveta de ajustes do chat (spec de 19 dez 2026): o botão de engrenagem ao lado do sino abre, à direita, um painel de 372px
// (no celular, a tela toda) com o rosto do agente, a cor da conversa, o modelo e o esforço (os mesmos do campo: mexer num
// mexe no outro), as instruções e a memória (subtelas), um resumo do resto do Configurar e o link para ele. Repete parte do
// Configurar de propósito: é o atalho de dentro da conversa.
import { pegar, enviar } from './agente-api.mjs';
import { CORES, cadernoDoAgente, corDoAgente, linhasDaGaveta, nomeDaCor, salvarInstrucoes } from './gaveta-dados.mjs';
import { escapar } from './personagens.mjs';

const el = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; };
const SETA = '<svg viewBox="0 0 24 24" aria-hidden="true" class="gv-seta"><path d="m9 6 6 6-6 6"/></svg>';
const CERTO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';

// `agente()` devolve { id, nome?, fixo }: o id do agente da conversa ('revy' na Revy). `csrf()` o token da página.
// `aoCor(cor)` pinta a conversa na hora; `rosto(a)` o HTML do avatar. `seletor`: o do campo (seletor-modelo.mjs).
export function ligarGaveta({ botao, raiz, seletor, agente, csrf, aoCor, rosto }) {
  const $ = (id) => raiz.querySelector(`#${id}`);
  const principal = $('gv-principal'), sub = $('gv-sub'), subCorpo = $('gv-sub-corpo'), subTitulo = $('gv-sub-titulo');
  let dados = null, memoria = null, rotinas = null, carregando = null, tirarEspelho = null, corSalvando = null;

  const aberta = () => !raiz.hidden;
  function fechar() {
    if (!aberta()) return;
    raiz.hidden = true; botao.setAttribute('aria-expanded', 'false');
    tirarEspelho?.(); tirarEspelho = null;
    document.documentElement.classList.remove('gv-aberta');
    botao.focus();
  }
  async function abrir() {
    raiz.hidden = false; botao.setAttribute('aria-expanded', 'true');
    document.documentElement.classList.add('gv-aberta');
    voltar(false);
    tirarEspelho = seletor.espelhar({ raiz: $('gv-modelo'), listaModelos: $('gv-modelos'), listaEsforcos: $('gv-esforcos'), blocoEsforco: $('gv-bloco-esforco'), nota: $('gv-nota-modelo') });
    pintarCores(); pintarRosto();
    $('gv-fechar').focus();
    await carregar();
  }
  botao.addEventListener('click', () => (aberta() ? fechar() : abrir()));
  for (const b of raiz.querySelectorAll('[data-gv-fechar]')) b.addEventListener('click', fechar);
  // No documento, não só na gaveta: o botão que se desliga enquanto salva solta o foco no <body>.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !aberta() || (e.target !== document.body && !raiz.contains(e.target))) return;
    e.preventDefault(); e.stopPropagation();
    if (!sub.hidden) voltar(true); else fechar();
  });
  $('gv-voltar').addEventListener('click', () => voltar(true));

  // As leituras saem ao abrir, juntas; a gaveta mostra o que já tem e completa quando chegam.
  function carregar() {
    const id = agente().id;
    carregando ??= Promise.all([
      pegar(`/api/agentes?id=${encodeURIComponent(id)}`).then((d) => d.agentes?.[0] ?? null, () => null),
      pegar('/api/rotinas').then((d) => (Array.isArray(d.rotinas) ? d.rotinas : null), () => null),
      pegar('/api/perfil/memoria').then((d) => d, () => null),
    ]).then(([a, r, m]) => { dados = a; rotinas = r; memoria = m; }).finally(() => { carregando = null; });
    return carregando.then(() => { if (aberta()) { pintarRosto(); pintarCores(); pintarLinhas(); } });
  }

  function pintarRosto() {
    const a = dados ?? agente().fixo ?? { nome: agente().nome ?? 'Revy', personagem: 'revy' };
    $('gv-rosto').innerHTML = `${rosto(a)}<div class="gv-rosto-texto"><strong>${escapar(a.nome ?? 'Revy')}</strong>${a.faz ? `<span>${escapar(a.faz)}</span>` : ''}</div>`;
    $('gv-configurar').href = `/agente?id=${encodeURIComponent(agente().id)}`;
  }

  // ---- Cor da conversa: 8 amostras e a cor livre. Pinta na hora e grava logo depois (a última escolha ganha). ----
  const corAtual = () => corDoAgente(dados ?? agente().fixo);
  function pintarCores() {
    const atual = corAtual(), caixa = $('gv-cores');
    caixa.replaceChildren(...CORES.map((c) => {
      const b = el('button', 'gv-amostra'); b.type = 'button'; b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(c.cor === atual)); b.tabIndex = c.cor === atual ? 0 : -1;
      b.setAttribute('aria-label', c.nome); b.title = c.nome; b.dataset.cor = c.cor;
      b.style.setProperty('--amostra', c.cor); b.innerHTML = CERTO;
      return b;
    }));
    if (!caixa.querySelector('[aria-checked=true]')) caixa.firstElementChild.tabIndex = 0;
    $('gv-cor-livre').value = atual;
    $('gv-cor-nome').textContent = nomeDaCor(atual);
  }
  $('gv-cores').addEventListener('click', (e) => { const b = e.target.closest('.gv-amostra'); if (b) escolherCor(b.dataset.cor); });
  $('gv-cores').addEventListener('keydown', (e) => {
    const passo = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!passo) return;
    const itens = [...$('gv-cores').children], i = itens.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault(); const prox = itens[(i + passo + itens.length) % itens.length]; escolherCor(prox.dataset.cor); prox.focus();
  });
  $('gv-cor-livre').addEventListener('input', (e) => escolherCor(e.target.value, false));
  $('gv-cor-livre').addEventListener('change', (e) => escolherCor(e.target.value));
  function escolherCor(cor, gravar = true) {
    cor = cor.toLowerCase();
    if (dados) dados.cor = cor; if (agente().fixo) agente().fixo.cor = cor;
    aoCor(cor);
    const foco = $('gv-cores').contains(document.activeElement);
    pintarCores();
    if (foco) $('gv-cores').querySelector('[aria-checked=true]')?.focus();
    if (!gravar) return;
    const aviso = $('gv-cor-msg'), minha = corSalvando = cor;
    enviar('/api/agentes/cor', csrf, { id: agente().id, cor }).then(
      () => { if (corSalvando === minha) aviso.textContent = `Cor ${nomeDaCor(cor)} guardada.`; },
      (e) => { if (corSalvando === minha) aviso.textContent = e.status === 403 ? 'Só o dono troca a cor.' : 'Não consegui guardar a cor. Ela vale até você recarregar.'; },
    );
  }

  // ---- Linhas: instruções e memória abrem subtelas; o resto resume o Configurar e leva para ele. ----
  function pintarLinhas() {
    const ul = $('gv-linhas'), a = dados;
    ul.replaceChildren();
    if (!a) { ul.append(el('li', 'gv-vazio', 'Não consegui ler o agente agora. O Configurar completo continua no link abaixo.')); return; }
    const linha = (rotulo, valor, acao) => {
      const li = el('li'), b = acao ? el('button', 'gv-linha') : el('a', 'gv-linha');
      if (acao) { b.type = 'button'; b.addEventListener('click', acao); } else b.href = `/agente?id=${encodeURIComponent(a.id)}`;
      const t = el('span', 'gv-linha-texto'); t.append(el('span', 'gv-linha-rotulo', rotulo), el('span', 'gv-linha-valor', valor));
      b.append(t); b.insertAdjacentHTML('beforeend', SETA); li.append(b); return li;
    };
    const resumoInstr = (a.instrucoes ?? '').trim().split('\n')[0] || 'Nenhuma ainda';
    ul.append(linha('Instruções', resumoInstr, () => abrirInstrucoes()));
    const caderno = cadernoDoAgente(memoria, a.revy ? null : a.id);
    if (caderno) ul.append(linha('Memória', caderno.itens.length ? `${caderno.itens.length} ${caderno.itens.length === 1 ? 'coisa guardada' : 'coisas guardadas'}` : 'Nada guardado ainda', () => abrirMemoria(caderno)));
    for (const l of linhasDaGaveta(a, { rotinas })) {
      if (l.chave === 'permissoes') {
        const li = el('li', 'gv-linha gv-fixa'), t = el('span', 'gv-linha-texto');
        t.append(el('span', 'gv-linha-rotulo', l.rotulo), el('span', 'gv-linha-valor', l.valor), el('span', 'gv-linha-nota', 'Edita arquivos, roda comandos e publica as mudanças. E-mail, mensagens e GitHub continuam pedindo a sua aprovação.'));
        li.append(t); ul.append(li);
      } else ul.append(linha(l.rotulo, l.valor));
    }
  }

  function irPara(titulo, corpo) {
    principal.hidden = true; sub.hidden = false; subTitulo.textContent = titulo;
    subCorpo.replaceChildren(...corpo); $('gv-voltar').focus();
  }
  function voltar(focar) {
    if (sub.hidden) return;
    sub.hidden = true; principal.hidden = false; subCorpo.replaceChildren();
    if (focar) $('gv-linhas').querySelector('.gv-linha')?.focus();
  }

  function abrirInstrucoes() {
    const a = dados, campo = el('textarea', 'gv-texto'), msg = el('p', 'gv-msg'), salvar = el('button', 'gv-salvar', 'Salvar instruções');
    campo.id = 'gv-instrucoes'; campo.value = a.instrucoes ?? ''; campo.maxLength = 4000; campo.rows = 12;
    const rotulo = el('label', 'gv-rotulo', 'O que ele deve seguir em toda conversa'); rotulo.htmlFor = campo.id;
    msg.setAttribute('role', 'status'); salvar.type = 'button';
    salvar.addEventListener('click', async () => {
      salvar.disabled = true; msg.textContent = 'Salvando…';
      try { await enviar('/api/agentes/salvar', csrf, { id: a.id, dados: salvarInstrucoes(a, campo.value) }); a.instrucoes = campo.value.trim(); msg.textContent = 'Instruções salvas. Valem a partir da próxima mensagem.'; }
      catch (e) { msg.textContent = e.message || 'Não consegui salvar.'; }
      finally { salvar.disabled = false; }
    });
    irPara('Instruções', [rotulo, campo, el('div', 'gv-acoes'), msg]);
    subCorpo.querySelector('.gv-acoes').append(salvar);
  }

  function abrirMemoria(caderno) {
    const ul = el('ul', 'gv-memoria'), msg = el('p', 'gv-msg'); msg.setAttribute('role', 'status');
    const vazio = () => { if (!ul.children.length) ul.replaceWith(el('p', 'gv-vazio', 'Nada guardado ainda. Ele guarda o que aprende nas conversas.')); };
    for (const item of caderno.itens) {
      const li = el('li'), apagar = el('button', 'gv-apagar', 'Apagar'); apagar.type = 'button';
      apagar.setAttribute('aria-label', `Apagar: ${item.texto}`);
      apagar.addEventListener('click', async () => {
        apagar.disabled = true;
        try {
          await enviar('/api/perfil/memoria/esquecer', csrf, { id: item.id, antes: item.texto });
          caderno.itens = caderno.itens.filter((x) => x !== item);
          const prox = li.nextElementSibling?.querySelector('button') ?? li.previousElementSibling?.querySelector('button');
          li.remove(); msg.textContent = 'Apagado.'; (prox ?? $('gv-voltar')).focus(); vazio();
        } catch (e) { apagar.disabled = false; msg.textContent = e.message || 'Não consegui apagar.'; }
      });
      li.append(el('span', 'gv-memoria-texto', item.texto), apagar); ul.append(li);
    }
    irPara('Memória', [el('p', 'gv-explica', 'O que ele guardou das conversas. Apagar tira da memória dele na hora.'), ul, msg]);
    vazio();
  }

  return { fechar, aberta, recarregar: () => { dados = null; if (aberta()) carregar(); } };
}
