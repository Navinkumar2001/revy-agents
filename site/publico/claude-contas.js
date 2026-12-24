// Ajustes, Modelos (só o dono): um cartão por provedor. O do Claude (só com o módulo contasClaude ligado) tem uma linha por
// conta, com o uso das duas janelas e o menu com Atualizar, Renomear e Remover; o do OpenCode Go, as três janelas e a chave. Adicionar abre o login da conta nova:
// o painel mostra o link e o dono entra na conta certa no navegador. No PC dele o login termina sozinho e a linha
// segue; na VPS ele cola o código que o Claude mostrar.
import { tx } from './idioma.mjs';
import { nomeDoLogin } from './claude-code.mjs';
import { esperarLoginDoClaude } from './claude-login-espera.mjs';
import { linhaDaJanela } from './limites-formato.mjs';
import { logoDe } from './marcas.mjs';

const el = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; };
const botao = (texto, classe) => { const b = el('button', classe, texto); b.type = 'button'; return b; };
const ESTADOS = { logado: tx('logada'), expirou: tx('login expirou'), ausente: tx('não instalado') };

// O que a linha da conta mostra, sem DOM (o teste confere o texto). As janelas saem no formato de /api/limites.
export function resumoDaConta(conta, { padrao, agora = Date.now() } = {}) {
  const chave = Object.hasOwn(ESTADOS, conta?.estado) ? conta.estado : 'expirou', j = conta?.limites?.janelas ?? {};
  const janela = (id, w) => (Number.isFinite(w?.uso) ? { id, uso: w.uso, renovaEm: w.renovaEm, vencida: Number.isFinite(w.renovaEm) && w.renovaEm <= agora } : { id });
  return {
    estado: chave === 'expirou' && conta?.nunca ? tx('ainda não entrou') : ESTADOS[chave], logada: chave === 'logado', padrao: conta?.nome === padrao,
    janelas: [janela('sessao', j.cincoHoras), janela('semana', j.seteDias)],
  };
}

const COR = { ok: 'var(--ok)', atencao: 'var(--warn)', cheio: 'var(--error)', sem: 'transparent' };
function medidor(janela) {
  const l = linhaDaJanela(janela), caixa = el('div', 'cc-medidor'), topo = el('div'), barra = el('i', 'cc-barra'), b = el('b');
  topo.append(el('span', null, l.nome), el('strong', null, l.pct == null ? '–' : `${l.usado}%`));
  b.style.setProperty('--p', `${l.usado ?? 0}%`); b.style.setProperty('--c', COR[l.estado]); barra.append(b);
  caixa.append(topo, barra, el('small', null, l.renova || ' '));
  return caixa;
}
const icone = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const GIRA = 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7';
function cabeca(id, nome, atualizar, lado) {
  const h = el('header', 'cc-cab'), t = el('h2', null, nome), b = botao('', 'cc-gira');
  h.insertAdjacentHTML('afterbegin', logoDe(id));
  b.innerHTML = icone(GIRA); b.setAttribute('aria-label', tx`Atualizar o uso de ${nome}`); b.title = tx('Atualizar');
  b.addEventListener('click', () => { if (b.classList.contains('girando')) return; b.classList.add('girando'); Promise.resolve(atualizar()).finally(() => b.classList.remove('girando')); });
  h.append(t, b, lado);
  return h;
}

// O OpenCode Go, do mesmo /api/limites do menu. Sem chave, o botão que leva à Configuração.
export async function montarOpencode({ antes }) {
  const secao = el('section', 'cc-prov'); secao.id = 'uso-opencode';
  const ler = async (rota) => (await fetch(rota, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null))?.provedores;
  const pintar = (provedores) => {
    const conta = provedores?.find((p) => p.id === 'opencode')?.contas[0];
    const chave = el('a', 'cc-bt', !provedores || conta ? tx('Trocar a chave') : tx('Conectar')); chave.href = '/configuracoes#deepseek';
    const corpo = el('div', 'cc-tres');
    if (conta?.janelas.length) corpo.append(...conta.janelas.map((j) => medidor(j)));
    else corpo.append(el('p', 'cc-nada', conta ? tx('Sem leitura') : provedores ? tx('Não conectado') : tx('Não consegui ler o OpenCode agora. Tente de novo em instantes.')));
    const cab = cabeca('opencode', 'OpenCode Go', async () => { const novo = await ler('/api/limites?atualizar=1'); if (novo) pintar(novo); }, chave);
    if (provedores && !conta) cab.querySelector('.cc-gira').remove();
    secao.replaceChildren(cab, corpo);
  };
  pintar(await ler('/api/limites'));
  antes.before(secao);
}

// `dados`: { padrao, contas: [{ nome, estado, limites }] }; `pedir(rota, corpo)`; `antes`: nó antes do qual a seção entra;
// `avisar(texto)`: o aviso (toast) de quando deu certo. A linha `cc-msg` fica para o erro.
export function montarContas({ dados, pedir, antes, avisar = () => {} }) {
  let { padrao, contas } = dados;
  const secao = el('section', 'cc-prov'); secao.id = 'contas-claude';
  const lista = el('ul', 'cc-contas');
  const adicionar = botao('', 'cc-bt'); adicionar.id = 'cc-adicionar'; adicionar.innerHTML = icone('M12 5v14M5 12h14'); adicionar.append(el('span', null, tx('Adicionar conta')));
  const nova = el('form', 'cc-nova'); nova.hidden = true;
  const msg = el('p', 'msg'); msg.id = 'cc-msg'; msg.setAttribute('role', 'status');
  const todas = async () => { for (const c of contas.filter((x) => x.estado === 'logado')) await atualizar(c.nome); };
  secao.append(cabeca('claude', 'Claude', todas, adicionar), nova, msg, lista);
  const dizer = (texto, erro) => { msg.textContent = texto; msg.classList.toggle('erro', !!erro); };
  const acao = async (fn) => { dizer(''); try { await fn(); } catch (e) { dizer(e.message, true); } };

  // Depois do link: entrar no navegador. Se o login terminar sozinho (no PC do dono), a linha segue sem código; se o
  // Claude mostrar um código (na VPS), ele cola aqui. Fica dentro da linha da conta.
  let vezDoLogin = 0;
  function painelDoLogin(li, nome, url) {
    li.querySelector('.cc-login')?.remove();
    const vez = ++vezDoLogin;
    const caixa = el('form', 'cc-login');
    const link = el('a', null, tx('Abra o login do Claude')); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
    const passo1 = el('p', 'estado'); passo1.append('1. ', link, tx` e entre na conta que vai ser a "${nome}". Se entrar direto, é só esperar: esta linha segue sozinha.`);
    const rotulo = el('label', null, tx('2. Se o navegador mostrar um código, cole aqui')); rotulo.htmlFor = `cc-codigo-${nome}`;
    const campo = el('input'); campo.id = `cc-codigo-${nome}`; campo.autocomplete = 'off'; campo.spellcheck = false; campo.required = true;
    const ok = el('button', 'primary-button', tx('Confirmar')); ok.type = 'submit';
    caixa.append(passo1, rotulo, campo, ok);
    const logou = (estado) => {
      vezDoLogin++;
      contas = contas.map((c) => (c.nome === nome ? { ...c, estado } : c));
      pintar(); avisar(tx`Conta ${nome} logada.`);
    };
    caixa.addEventListener('submit', (e) => { e.preventDefault(); ok.disabled = true; acao(async () => {
      const r = await pedir('/api/claude-contas/codigo', { nome, codigo: campo.value });
      logou(r.estado?.estado);
    }).finally(() => { ok.disabled = false; }); });
    li.append(caixa);
    link.focus();
    // A caixa saiu da tela (outra conta, Renomear, repintura) ou outro login começou: a espera para.
    esperarLoginDoClaude({ pedir, nome, vivo: () => vez === vezDoLogin && caixa.isConnected }).then((estado) => {
      if (!estado || vez !== vezDoLogin || !caixa.isConnected) return;
      if (estado.estado === 'logado') logou('logado');
      else { vezDoLogin++; dizer(tx('O login do Claude não terminou. Clique em Entrar de novo.'), true); }
    });
  }

  const entrar = (li, nome) => acao(async () => {
    let r;
    try { r = await pedir('/api/claude-contas/adicionar', { nome }); }
    catch (e) {
      // A conta nova entra no registro antes do link: se o link falhou, ela aparece mesmo assim, sem login.
      if (!contas.some((c) => c.nome === nome) && /não mostrou o link|demorou para mostrar/.test(e.message)) { contas = [...contas, { nome, estado: 'expirou', nunca: true, limites: null }]; pintar(); }
      throw e;
    }
    if (!contas.some((c) => c.nome === nome)) { contas = [...contas, { nome, estado: 'expirou', nunca: true, limites: null }]; pintar(); li = lista.querySelector(`[data-conta="${nome}"]`); }
    painelDoLogin(li, nome, r.url);
  });

  function renomear(li, nome) {
    li.querySelector('.cc-login')?.remove();
    const caixa = el('form', 'cc-login');
    const rotulo = el('label', null, tx('Novo nome')); rotulo.htmlFor = `cc-nome-${nome}`;
    const campo = el('input'); campo.id = `cc-nome-${nome}`; campo.value = nome; campo.maxLength = 31; campo.autocomplete = 'off';
    const ok = el('button', 'primary-button', tx('Renomear')); ok.type = 'submit';
    caixa.append(rotulo, campo, ok, el('p', 'dica', tx('Minúsculas, números e hífen.')));
    caixa.addEventListener('submit', (e) => { e.preventDefault(); acao(async () => {
      const para = campo.value.trim();
      const r = await pedir('/api/claude-contas/renomear', { de: nome, para });
      if (padrao === nome) padrao = para;
      contas = r.contas; pintar(); avisar(tx`Conta ${nome} agora é ${para}.`);
    }); });
    li.append(caixa); campo.select();
  }

  // Remover pede o segundo clique: o botão vira "Remover mesmo?" por alguns segundos.
  function remover(b, nome) {
    if (b.dataset.confirmar !== 'sim') {
      b.dataset.confirmar = 'sim'; b.textContent = tx('Remover mesmo?');
      setTimeout(() => { if (b.isConnected) { b.dataset.confirmar = ''; b.textContent = tx('Remover'); } }, 4000);
      return;
    }
    acao(async () => {
      const r = await pedir('/api/claude-contas/remover', { nome });
      if (padrao === nome) padrao = 'pessoal';
      contas = r.contas; pintar(); avisar(tx`Conta ${nome} removida. O histórico das conversas fica.`);
    });
  }

  const atualizar = (nome) => acao(async () => {
    const r = await pedir('/api/claude-contas/limites', { conta: nome });
    contas = contas.map((c) => (c.nome === nome ? { ...c, limites: r.janelas ? { janelas: r.janelas, lidoEm: Date.now() } : c.limites } : c));
    pintar();
  });

  // O "⋯" da conta: <details>, fecha no Esc e no clique fora.
  function menuDaConta(li, c, logada) {
    const d = el('details', 'cc-mais'), s = el('summary'), caixa = el('div', 'cc-menu');
    s.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>';
    s.setAttribute('aria-label', tx`Opções da conta ${nomeDoLogin(c.nome)}`);
    if (logada) { const b = botao(tx('Atualizar')); b.addEventListener('click', () => { d.open = false; atualizar(c.nome); }); caixa.append(b); }
    if (c.nome !== 'pessoal') {
      const ren = botao(tx('Renomear')); ren.addEventListener('click', () => { d.open = false; renomear(li, c.nome); });
      const rem = botao(tx('Remover'), 'cc-remover'); rem.addEventListener('click', () => remover(rem, c.nome));
      caixa.append(ren, rem);
    }
    d.addEventListener('keydown', (e) => { if (e.key === 'Escape' && d.open) { e.preventDefault(); e.stopPropagation(); d.open = false; s.focus(); } });
    d.append(s, caixa);
    return caixa.childElementCount ? d : el('span');
  }
  const foraDoMenu = (e) => { if (!secao.isConnected) return document.removeEventListener('click', foraDoMenu); for (const d of lista.querySelectorAll('.cc-mais[open]')) if (!d.contains(e.target)) d.open = false; };

  function pintar() {
    lista.replaceChildren(...contas.map((c) => {
      const r = resumoDaConta(c, { padrao }), li = el('li', 'cc-conta'), nome = el('div', 'cc-nome'); li.dataset.conta = c.nome; li.dataset.estado = r.logada ? 'logada' : 'fora';
      nome.append(el('b', null, nomeDoLogin(c.nome)));
      if (r.padrao && r.logada) nome.append(el('span', 'cc-padrao', tx('em uso')));
      li.append(nome);
      if (r.logada) li.append(...r.janelas.map((j) => medidor(j)));
      else {
        const fora = el('div', 'cc-fora'), b = botao(c.nome === 'pessoal' || c.nunca ? tx('Entrar') : tx('Entrar de novo'), 'cc-bt');
        b.addEventListener('click', () => entrar(li, c.nome)); fora.append(el('span', 'cc-estado', r.estado), b); li.append(fora);
      }
      li.append(menuDaConta(li, c, r.logada));
      return li;
    }));
  }

  // Conta nova: o nome e, ao confirmar, o login dela.
  const rotulo = el('label', null, tx('Nome da conta')); rotulo.htmlFor = 'cc-nova-nome';
  const campo = el('input'); campo.id = 'cc-nova-nome'; campo.maxLength = 31; campo.autocomplete = 'off'; campo.placeholder = 'trabalho';
  const criar = el('button', 'primary-button', tx('Criar e entrar')); criar.type = 'submit';
  nova.append(rotulo, campo, criar, el('p', 'dica', tx('Minúsculas, números e hífen. Depois você entra nela pelo navegador.')));
  adicionar.addEventListener('click', () => { nova.hidden = !nova.hidden; if (!nova.hidden) campo.focus(); });
  // Um pedido por vez: dois cliques abririam dois logins da mesma conta.
  nova.addEventListener('submit', (e) => { e.preventDefault(); if (criar.disabled) return; const nome = campo.value.trim(); criar.disabled = true; acao(async () => {
    await entrar(null, nome);
    if (contas.some((c) => c.nome === nome)) { nova.hidden = true; campo.value = ''; }
  }).finally(() => { criar.disabled = false; }); });

  pintar();
  antes.before(secao);
  setTimeout(() => document.addEventListener('click', foraDoMenu));
  return secao;
}
