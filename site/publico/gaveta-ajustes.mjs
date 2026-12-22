// Gaveta de ajustes do chat (spec de 19 dez 2026): o botão de engrenagem ao lado do sino abre, à direita, um painel de 372px
// (no celular, a tela toda) com o rosto do agente, a cor da conversa, o modelo e o esforço (os mesmos do campo: mexer num
// mexe no outro), as instruções e a memória (subtelas), um resumo do resto do Configurar, o "Me avisar" (o push deste agente
// para a pessoa, subtela) e o link para o Configurar. Repete parte do Configurar de propósito: é o atalho de dentro da conversa.
import { tx } from './idioma.mjs';
import { pegar, enviar } from './agente-api.mjs';
import { CORES, NIVEIS_DE_AVISO, NIVEL_PADRAO_DE_AVISO, cadernoDoAgente, corDoAgente, linhasDaGaveta, nomeDaCor, rotuloDoNivel, salvarInstrucoes } from './gaveta-dados.mjs';
import { escapar } from './personagens.mjs';

const el = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; };
const SETA = '<svg viewBox="0 0 24 24" aria-hidden="true" class="gv-seta"><path d="m9 6 6 6-6 6"/></svg>';
const CERTO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';

// `agente()` devolve { id, nome?, fixo }: o id do agente da conversa ('revy' na Revy). `csrf()` o token da página.
// `aoCor(cor)` pinta a conversa na hora; `rosto(a)` o HTML do avatar. `seletor`: o do campo (seletor-modelo.mjs).
export function ligarGaveta({ botao, raiz, seletor, agente, csrf, aoCor, rosto }) {
  const $ = (id) => raiz.querySelector(`#${id}`);
  const principal = $('gv-principal'), sub = $('gv-sub'), subCorpo = $('gv-sub-corpo'), subTitulo = $('gv-sub-titulo');
  let dados = null, memoria = null, rotinas = null, aviso = null, carregando = null, tirarEspelho = null, corSalvando = null;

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
    tirarEspelho = seletor.espelhar({ raiz: $('gv-modelo'), listaModelos: $('gv-modelos'), listaVersoes: $('gv-versoes'), blocoVersoes: $('gv-bloco-versoes'), listaEsforcos: $('gv-esforcos'), blocoEsforco: $('gv-bloco-esforco'), nota: $('gv-nota-modelo') });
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
      pegar(`/api/avisos/me-avisar?agente=${encodeURIComponent(id)}`).then((d) => d, () => null),
    ]).then(([a, r, m, v]) => { dados = a; rotinas = r; memoria = m; aviso = v; }).finally(() => { carregando = null; });
    return carregando.then(() => { if (aberta()) { pintarRosto(); pintarCores(); pintarLinhas(); pintarAvisos(); } });
  }

  function pintarRosto() {
    const a = dados ?? agente().fixo ?? { nome: agente().nome ?? tx('Revy'), personagem: 'revy' };
    $('gv-rosto').innerHTML = `${rosto(a)}<div class="gv-rosto-texto"><strong>${escapar(a.nome ?? tx('Revy'))}</strong>${a.faz ? `<span>${escapar(a.faz)}</span>` : ''}</div>`;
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
      () => { if (corSalvando === minha) aviso.textContent = tx`Cor ${nomeDaCor(cor)} guardada.`; },
      (e) => { if (corSalvando === minha) aviso.textContent = e.status === 403 ? tx('Só o dono troca a cor.') : tx('Não consegui guardar a cor. Ela vale até você recarregar.'); },
    );
  }

  // ---- Linhas: instruções e memória abrem subtelas; o resto resume o Configurar e leva para ele. ----
  function pintarLinhas() {
    const ul = $('gv-linhas'), a = dados;
    ul.replaceChildren();
    if (!a) { ul.append(el('li', 'gv-vazio', tx('Não consegui ler o agente agora. O Configurar completo continua no link abaixo.'))); return; }
    const linha = (rotulo, valor, acao) => {
      const li = el('li'), b = acao ? el('button', 'gv-linha') : el('a', 'gv-linha');
      if (acao) { b.type = 'button'; b.addEventListener('click', acao); } else b.href = `/agente?id=${encodeURIComponent(a.id)}`;
      const t = el('span', 'gv-linha-texto'); t.append(el('span', 'gv-linha-rotulo', rotulo), el('span', 'gv-linha-valor', valor));
      b.append(t); b.insertAdjacentHTML('beforeend', SETA); li.append(b); return li;
    };
    const resumoInstr = (a.instrucoes ?? '').trim().split('\n')[0] || tx('Nenhuma ainda');
    ul.append(linha(tx('Instruções'), resumoInstr, () => abrirInstrucoes()));
    const caderno = cadernoDoAgente(memoria, a.revy ? null : a.id);
    if (caderno) ul.append(linha(tx('Memória'), caderno.itens.length ? `${caderno.itens.length} ${caderno.itens.length === 1 ? tx('coisa guardada') : tx('coisas guardadas')}` : tx('Nada guardado ainda'), () => abrirMemoria(caderno)));
    for (const l of linhasDaGaveta(a, { rotinas })) {
      if (l.chave === 'permissoes') {
        const li = el('li', 'gv-linha gv-fixa'), t = el('span', 'gv-linha-texto');
        t.append(el('span', 'gv-linha-rotulo', l.rotulo), el('span', 'gv-linha-valor', l.valor), el('span', 'gv-linha-nota', tx('Edita arquivos, roda comandos e publica as mudanças. E‑mail, mensagens e GitHub continuam pedindo a sua aprovação.')));
        li.append(t); ul.append(li);
      } else ul.append(linha(l.rotulo, l.valor));
    }
  }

  // ---- Notificações: a linha "Me avisar" com o nível de agora; a subtela escolhe. ----
  function pintarAvisos() {
    const ul = $('gv-avisos');
    if (!aviso) { ul.replaceChildren(el('li', 'gv-vazio', tx('Não consegui ler as notificações agora.'))); return; }
    const li = el('li'), b = el('button', 'gv-linha'); b.type = 'button'; b.id = 'gv-me-avisar';
    const t = el('span', 'gv-linha-texto'); t.append(el('span', 'gv-linha-rotulo', tx('Me avisar')), el('span', 'gv-linha-valor', rotuloDoNivel(aviso.nivel)));
    b.append(t); b.insertAdjacentHTML('beforeend', SETA); b.addEventListener('click', abrirAvisos);
    li.append(b); ul.replaceChildren(li);
  }

  function abrirAvisos() {
    const nome = dados?.nome ?? agente().fixo?.nome ?? agente().nome ?? tx('o agente');
    const grupo = el('div', 'gv-niveis'); grupo.setAttribute('role', 'radiogroup'); grupo.setAttribute('aria-labelledby', 'gv-niveis-t');
    const titulo = el('p', 'gv-explica', tx`Quando ${nome} manda push para você.`); titulo.id = 'gv-niveis-t';
    const msg = el('p', 'gv-msg'); msg.setAttribute('role', 'status');
    let salvando = null;
    const marcar = (nivel) => { for (const b of grupo.children) { const sim = b.dataset.nivel === nivel; b.setAttribute('aria-checked', String(sim)); b.tabIndex = sim ? 0 : -1; } };
    const escolher = (nivel) => {
      if (!aviso || nivel === aviso.nivel) return;
      const antes = aviso.nivel; aviso.nivel = nivel; marcar(nivel); pintarAvisos();
      const minha = salvando = nivel;
      enviar('/api/avisos/me-avisar', csrf, { agente: agente().id, nivel }).then(
        () => { if (salvando === minha) msg.textContent = tx`Guardado: ${rotuloDoNivel(nivel)}.`; },
        (e) => { if (salvando !== minha) return; aviso.nivel = antes; marcar(antes); pintarAvisos(); msg.textContent = e.message || tx('Não consegui guardar. Tente de novo.'); },
      );
    };
    for (const n of NIVEIS_DE_AVISO) {
      const b = el('button', 'gv-nivel'); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.nivel = n.nivel;
      const t = el('span', 'gv-nivel-texto'); t.append(el('span', 'gv-nivel-rotulo', n.rotulo), el('span', 'gv-nivel-explica', n.explica));
      b.innerHTML = `<span class="gv-nivel-marca" aria-hidden="true">${CERTO}</span>`; b.prepend(t);
      b.addEventListener('click', () => escolher(n.nivel));
      grupo.append(b);
    }
    grupo.addEventListener('keydown', (e) => {
      const passo = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!passo) return;
      const itens = [...grupo.children], i = itens.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault(); const prox = itens[(i + passo + itens.length) % itens.length]; escolher(prox.dataset.nivel); prox.focus();
    });
    marcar(aviso?.nivel ?? NIVEL_PADRAO_DE_AVISO);
    const aparelho = el('div', 'gv-aparelho');
    const regras = el('p', 'gv-explica gv-regras', tx('O aparelho com a conversa aberta na tela não recebe o aviso dela: você já está vendo. Os outros recebem. Vários avisos seguidos da mesma conversa viram um só.'));
    irPara(tx('Me avisar'), [titulo, grupo, msg, aparelho, regras]);
    pintarAparelho(aparelho);
  }

  // Este aparelho recebe push? Sem permissão, o botão pede; bloqueado, diz onde liberar. Ativo, nada a dizer.
  async function pintarAparelho(caixa) {
    let push;
    try { push = await import('/push.js'); } catch { return; }
    if (!push.pushPossivel()) { caixa.replaceChildren(el('p', 'gv-aparelho-texto', tx('Este navegador não recebe push. Instale o painel na tela de início ou use outro navegador.'))); return; }
    if (await push.pushAtivo()) { caixa.replaceChildren(el('p', 'gv-aparelho-texto gv-aparelho-ok', tx('Este aparelho recebe os avisos.'))); return; }
    if (Notification.permission === 'denied') { caixa.replaceChildren(el('p', 'gv-aparelho-texto', tx('As notificações estão bloqueadas neste navegador. Libere nas permissões do site e volte aqui.'))); return; }
    const b = el('button', 'gv-ativar', tx('Ativar neste aparelho')); b.type = 'button';
    const texto = el('p', 'gv-aparelho-texto', tx('Este aparelho ainda não recebe os avisos.'));
    b.addEventListener('click', async () => {
      b.disabled = true; b.textContent = tx('Ativando…');
      const r = await push.ativarPush({ csrf: async () => csrf(), pedirPermissao: true }).catch(() => ({ ok: false }));
      if (r.ok) { pintarAparelho(caixa); return; }
      b.disabled = false; b.textContent = tx('Ativar neste aparelho');
      texto.textContent = r.motivo === 'negado' ? tx('As notificações ficaram bloqueadas. Libere nas permissões do site e volte aqui.') : tx('Não consegui ativar agora. Tente de novo.');
    });
    caixa.replaceChildren(texto, b);
  }

  // `origem`: a linha que abriu a subtela, que ganha o foco na volta.
  let origem = null;
  function irPara(titulo, corpo) {
    origem = raiz.contains(document.activeElement) ? document.activeElement.id || null : null;
    principal.hidden = true; sub.hidden = false; subTitulo.textContent = titulo;
    subCorpo.replaceChildren(...corpo); $('gv-voltar').focus();
  }
  function voltar(focar) {
    if (sub.hidden) return;
    sub.hidden = true; principal.hidden = false; subCorpo.replaceChildren();
    if (focar) ((origem && $(origem)) || $('gv-linhas').querySelector('.gv-linha'))?.focus();
  }

  function abrirInstrucoes() {
    const a = dados, campo = el('textarea', 'gv-texto'), msg = el('p', 'gv-msg'), salvar = el('button', 'gv-salvar', tx('Salvar instruções'));
    campo.id = 'gv-instrucoes'; campo.value = a.instrucoes ?? ''; campo.maxLength = 4000; campo.rows = 12;
    const rotulo = el('label', 'gv-rotulo', tx('O que ele deve seguir em toda conversa')); rotulo.htmlFor = campo.id;
    msg.setAttribute('role', 'status'); salvar.type = 'button';
    salvar.addEventListener('click', async () => {
      salvar.disabled = true; msg.textContent = tx('Salvando…');
      try { await enviar('/api/agentes/salvar', csrf, { id: a.id, dados: salvarInstrucoes(a, campo.value) }); a.instrucoes = campo.value.trim(); msg.textContent = tx('Instruções salvas. Valem a partir da próxima mensagem.'); }
      catch (e) { msg.textContent = e.message || tx('Não consegui salvar.'); }
      finally { salvar.disabled = false; }
    });
    irPara(tx('Instruções'), [rotulo, campo, el('div', 'gv-acoes'), msg]);
    subCorpo.querySelector('.gv-acoes').append(salvar);
  }

  function abrirMemoria(caderno) {
    const ul = el('ul', 'gv-memoria'), msg = el('p', 'gv-msg'); msg.setAttribute('role', 'status');
    const vazio = () => { if (!ul.children.length) ul.replaceWith(el('p', 'gv-vazio', tx('Nada guardado ainda. Ele guarda o que aprende nas conversas.'))); };
    for (const item of caderno.itens) {
      const li = el('li'), apagar = el('button', 'gv-apagar', tx('Apagar')); apagar.type = 'button';
      apagar.setAttribute('aria-label', tx`Apagar: ${item.texto}`);
      apagar.addEventListener('click', async () => {
        apagar.disabled = true;
        try {
          await enviar('/api/perfil/memoria/esquecer', csrf, { id: item.id, antes: item.texto });
          caderno.itens = caderno.itens.filter((x) => x !== item);
          const prox = li.nextElementSibling?.querySelector('button') ?? li.previousElementSibling?.querySelector('button');
          li.remove(); msg.textContent = tx('Apagado.'); (prox ?? $('gv-voltar')).focus(); vazio();
        } catch (e) { apagar.disabled = false; msg.textContent = e.message || tx('Não consegui apagar.'); }
      });
      li.append(el('span', 'gv-memoria-texto', item.texto), apagar); ul.append(li);
    }
    irPara(tx('Memória'), [el('p', 'gv-explica', tx('O que ele guardou das conversas. Apagar tira da memória dele na hora.')), ul, msg]);
    vazio();
  }

  return { fechar, aberta, recarregar: () => { dados = null; if (aberta()) carregar(); } };
}
