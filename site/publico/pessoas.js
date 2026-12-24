// Tela Pessoas: os cartões de quem usa em cima; embaixo, as abas Agentes (quem a pessoa vê), Acesso (papel, permissões e
// aplicativos) e Atividade (o que fez por último e o que confirmou sozinha).
// O rascunho fica na aba até Salvar; trocar de pessoa com mudança pendente pede para salvar ou descartar.
import { locale, tx } from './idioma.mjs';
import { lerJson } from './resposta.mjs';
import { marcaFonte } from '/galaxia.mjs';
import { criarLigarApp } from '/ligar-app.mjs';
import { porEmail, miolo, linhaDoApp, separarConexoes, pastilha, nomeDoApp } from '/contas-lista.mjs';
import { chaveDaConta } from '/contas-app.mjs';
import { PERSONAGENS } from '/personagens.mjs';
import { mostrarAviso } from '/toast.mjs';
import { esperarTela } from '/espera.mjs';
import { FUSO } from './fuso.mjs';
const $ = id => document.getElementById(id);
let conexoes = { itens: [], soApps: [] }; // as ligações do escritório (GET /api/estado, só o dono), as mesmas da tela Conexões
let csrf = null, dados = null, sel = null, rascunho = null, original = '', salvando = false;

function el(tag, classe, texto) { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; }
async function resposta(r) {
  if (r.status === 401) { location.href = '/entrar'; throw new Error(tx('Entre novamente.')); }
  const d = await lerJson(r);
  if (!r.ok) throw Object.assign(new Error(d.erro || tx('Não foi possível concluir. Tente de novo.')), { status: r.status });
  return d;
}
const buscar = rota => fetch(rota, { cache: 'no-store' }).then(resposta);
const pedir = (rota, corpo) => fetch(rota, { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }).then(resposta);
function aviso(id, texto) { $(id).textContent = texto ?? ''; $(id).hidden = !texto; }

const pessoa = id => dados.pessoas.find(p => p.id === id);
// Do colaborador também vão as contas da equipe (só se o servidor conseguiu ler; senão ficam como estão) e "agir sem aprovação".
const doRascunho = p => ({
  papel: p.papel, desenvolvedor: p.desenvolvedor, liberado: p.liberado.map(({ tool, modo, ate }) => ({ tool, modo, ate: ate ?? '' })),
  ...(p.papel !== 'dono' && { agirSemAprovacao: p.agirSemAprovacao === true, ...(Array.isArray(p.contas) && { contas: [...p.contas].sort() }) }),
});
const sujo = () => rascunho && JSON.stringify(rascunho) !== original;

// ---- marcas ----
const APELIDO = { gmail: 'email', googledrive: 'drive', telegram: 'telegram', notion: 'notion' };
function chip(marca, slug, nome) {
  const c = el('span', 'brand-chip'); c.setAttribute('aria-hidden', 'true');
  if (marca) { const i = el('img'); i.src = marca; i.alt = ''; c.append(i); return c; }
  const m = marcaFonte(APELIDO[slug] ?? slug);
  if (m) { if (m.clara) c.classList.add('light'); const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', m.vb); s.innerHTML = m.miolo; c.append(s); }
  else c.textContent = [...nome][0].toUpperCase();
  return c;
}
const personagemDe = p => (PERSONAGENS.includes(p) ? p : 'revy');
// A pessoa: a foto (ou a inicial) no tom do personagem que ela escolheu no Meu perfil.
function avatar(p, classe) {
  const a = el('span', `av tom-${personagemDe(p.companheiro)}${classe ? ' ' + classe : ''}`); a.setAttribute('aria-hidden', 'true');
  if (p.foto) { const i = el('img'); i.src = `/api/perfil/foto?pessoa=${encodeURIComponent(p.id)}`; i.alt = ''; a.append(i); }
  else a.textContent = [...(p.nome || p.id)][0].toUpperCase();
  return a;
}
// O rosto de um agente, na cor dele. `agente` que não existe mais (apagado) fica sem rosto.
function rosto(id, classe) {
  const a = (dados.todos ?? []).find(x => x.id === id);
  if (!a) return null;
  const s = el('span', `rosto tom-${personagemDe(a.personagem)}${classe ? ' ' + classe : ''}`), i = el('img');
  i.src = `/personagens/${personagemDe(a.personagem)}-rosto.png`; i.alt = ''; s.append(i); s.title = a.nome;
  return s;
}

// ---- as pessoas em cima ----
function quantos(p) {
  if (p.papel === 'dono' || p.agentes === 'todos') return tx('todos os agentes');
  return p.agentes.length ? tx`${p.agentes.length + 1} agentes` : tx('só a Revy');
}
function elenco() {
  const ul = $('elenco');
  if (!dados.pessoas.length) { ul.replaceChildren(el('li', 'vazio', tx('Ninguém cadastrado ainda.'))); return; }
  ul.replaceChildren(...dados.pessoas.map(p => {
    const li = el('li'), b = el('button'); b.type = 'button';
    if (p.id === sel) b.setAttribute('aria-current', 'true');
    const vencidas = p.liberado.filter(l => !l.vigente).length, texto = el('span', 'quem');
    const resumo = el('span', 'resumo', `${p.papel === 'dono' ? tx('Dono') : tx('Colaborador')}, ${quantos(p)}`);
    if (vencidas) resumo.append(el('span', 'alerta', vencidas === 1 ? tx(' · 1 acesso venceu') : tx` · ${vencidas} acessos venceram`));
    texto.append(el('b', null, p.nome), resumo);
    b.append(avatar(p), texto);
    b.addEventListener('click', () => escolher(p.id, true));
    li.append(b);
    return li;
  }));
}

// ---- as abas ----
const ABAS = ['agentes', 'acesso', 'atividade'];
let aba = ABAS.includes(new URLSearchParams(location.search).get('aba')) ? new URLSearchParams(location.search).get('aba') : 'agentes';
const endereco = () => history.replaceState(null, '', `/pessoas?pessoa=${encodeURIComponent(sel)}${aba === 'agentes' ? '' : '&aba=' + aba}`);
function mostrarAba(nova, foco) {
  aba = nova;
  for (const b of document.querySelectorAll('[data-aba]')) {
    const on = b.dataset.aba === aba;
    b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
    $('painel-' + b.dataset.aba).hidden = !on;
    if (on && foco) b.focus();
  }
  $('aba-lado').hidden = aba !== 'agentes';
  if (sel) endereco();
}

// ---- ficha ----
function escolher(id, foco) {
  if (id === sel) return;
  if (sujo()) { $('salvar-nota').textContent = tx`Salve ou descarte as mudanças de ${pessoa(sel).nome} antes de abrir outra pessoa.`; $('salvar').focus(); return; }
  sel = id;
  rascunho = doRascunho(pessoa(id)); original = JSON.stringify(rascunho);
  endereco();
  elenco(); ficha(); carregarUso(); carregarSozinha();
  if (foco) $('ficha').focus();
}
function ficha() {
  const p = pessoa(sel);
  $('ficha').hidden = false;
  $('ficha-nome').textContent = p.nome;
  const lig = (sim, texto) => el('span', sim ? 'sim' : '', texto);
  // `whatsapp` só vem quando o canal está ativo: sem a chave, a ficha é a de hoje.
  $('ficha-ligacoes').replaceChildren(lig(p.telegram, p.telegram ? tx('Telegram ligado') : tx('Sem Telegram')), ...('whatsapp' in p ? [lig(p.whatsapp, p.whatsapp ? tx('WhatsApp ligado') : tx('Sem WhatsApp'))] : []));
  telegram(p);
  timesheet(p);
  for (const b of document.querySelectorAll('[data-papel]')) b.setAttribute('aria-checked', String(b.dataset.papel === rascunho.papel));
  // Um dono por instalação: com outro dono no registro, "Dono" nem aparece.
  // Sem a opção Dono sobra uma só: o grupo de rádio dá lugar a uma linha de texto.
  const outroDono = dados.pessoas.some(x => x.papel === 'dono' && x.id !== p.id);
  document.querySelector('[data-papel=dono]').hidden = outroDono;
  document.querySelector('.papeis').hidden = outroDono && rascunho.papel !== 'dono';
  $('papel-texto').hidden = !document.querySelector('.papeis').hidden;
  $('papel-desc').textContent = rascunho.papel === 'dono' ? tx('Vê tudo e aprova') : tx('Usa o que você liberar');
  // Aprovar automação (nível 3) é marca de dono; o colaborador nem vê a chave. "Agir sem aprovação" é só do colaborador.
  $('chave-dev').hidden = rascunho.papel !== 'dono';
  $('desenvolvedor').checked = rascunho.desenvolvedor;
  $('chave-agir').hidden = rascunho.papel === 'dono';
  $('agir-sem-aprovacao').checked = rascunho.agirSemAprovacao === true;
  apps();
  agentes(p);
  barra();
}

// Id do Telegram (peça 4): só com o módulo ligado e para quem não é o dono do bot. O id nunca vem do servidor: o campo nasce vazio.
let telegramOcupado = false;
function telegram(p) {
  $('ficha-telegram')?.remove();
  if (!dados.telegramMultipessoa || !p.telegramEditavel) return;
  const bloco = el('section', 'extra'); bloco.id = 'ficha-telegram'; bloco.setAttribute('aria-labelledby', 'telegram-titulo');
  const titulo = el('h4', null, tx('Telegram')); titulo.id = 'telegram-titulo';
  const rotulo = el('label', null, tx('ID do Telegram')); rotulo.htmlFor = 'telegram-id';
  const campo = el('input'); campo.id = 'telegram-id'; campo.setAttribute('inputmode', 'numeric'); campo.autocomplete = 'off'; campo.setAttribute('aria-describedby', 'telegram-dica');
  const ligar = el('button', 'primary-button', p.telegram ? tx('Trocar') : tx('Ligar')); ligar.id = 'telegram-ligar'; ligar.type = 'button';
  const linha = el('div', 'telegram-linha'); linha.append(campo, ligar);
  if (p.telegram) { const tirar = el('button', 'text-button', tx('Tirar')); tirar.id = 'telegram-tirar'; tirar.type = 'button'; tirar.addEventListener('click', () => gravarTelegram(p.id, null, tx('Telegram tirado.'))); linha.append(tirar); }
  const dica = el('p', 'dica', tx('Número da conta no Telegram, não o @usuário nem o telefone. O bot só responde a quem está cadastrado aqui.')); dica.id = 'telegram-dica';
  const nota = el('p', 'msg', ''); nota.id = 'telegram-nota'; nota.setAttribute('aria-live', 'polite');
  ligar.addEventListener('click', () => gravarTelegram(p.id, campo.value.trim(), tx('Telegram ligado.')));
  campo.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ligar.click(); } });
  bloco.append(titulo, rotulo, linha, dica, nota);
  $('extras').prepend(bloco);
}
async function gravarTelegram(id, valor, ok) {
  if (telegramOcupado) return;
  const nota = $('telegram-nota'); nota.classList.remove('erro');
  telegramOcupado = true; nota.textContent = tx('Salvando…');
  try {
    const d = await pedir('/api/pessoas/telegram', { pessoa: id, id: valor });
    dados.pessoas = dados.pessoas.map(x => (x.id === id ? d.pessoa : x));
    telegramOcupado = false;
    if (sel === id) { elenco(); ficha(); }
    mostrarAviso(ok);
  } catch (e) { telegramOcupado = false; if ($('telegram-nota')) { $('telegram-nota').classList.add('erro'); $('telegram-nota').textContent = e.message; } }
}

// Timesheet da pessoa (entrega 8): login (e-mail) e token. O token nunca volta do servidor: o campo nasce vazio e, com o
// login salvo, mostra "Token salvo"; campo vazio ao salvar mantém o token guardado. Sem TS_MCP_URL, a seção não aparece.
let timesheetOcupado = false;
function timesheet(p) {
  const antigo = $('ficha-timesheet'), digitado = antigo?.dataset.pessoa === p.id ? { usuario: $('ts-usuario')?.value, token: $('ts-token')?.value } : {};
  antigo?.remove();
  // Timesheet é de uma instalação só: sem TS_MCP_URL no servidor a seção nem aparece.
  if (!dados.timesheetDisponivel) return;
  const bloco = el('section', 'extra'); bloco.id = 'ficha-timesheet'; bloco.dataset.pessoa = p.id; bloco.setAttribute('aria-labelledby', 'timesheet-titulo');
  const titulo = el('h4', null, tx('Timesheet')); titulo.id = 'timesheet-titulo';
  bloco.append(titulo);
  const rUsuario = el('label', null, tx('Login (e-mail)')); rUsuario.htmlFor = 'ts-usuario';
  const usuario = el('input'); usuario.id = 'ts-usuario'; usuario.type = 'email'; usuario.autocomplete = 'off'; usuario.value = digitado.usuario || p.timesheet?.usuario || '';
  const rToken = el('label', null, tx('Token')); rToken.htmlFor = 'ts-token';
  const token = el('input'); token.id = 'ts-token'; token.type = 'password'; token.autocomplete = 'off'; token.placeholder = p.tokenSalvo ? tx('Token salvo') : ''; token.value = digitado.token ?? '';
  const gravar = el('button', 'primary-button', tx('Salvar login')); gravar.id = 'ts-salvar'; gravar.type = 'button';
  const linha = el('div', 'telegram-linha'); linha.append(token, gravar);
  if (p.timesheet) { const tirar = el('button', 'text-button', tx('Tirar')); tirar.id = 'ts-tirar'; tirar.type = 'button'; tirar.addEventListener('click', () => gravarTimesheet(p.id, { usuario: null }, tx('Login do timesheet tirado.'))); linha.append(tirar); }
  const nota = el('p', 'msg', ''); nota.id = 'ts-nota'; nota.setAttribute('aria-live', 'polite');
  gravar.addEventListener('click', () => gravarTimesheet(p.id, { usuario: usuario.value.trim(), ...(token.value.trim() && { token: token.value.trim() }) }, tx('Login do timesheet salvo.')));
  for (const c of [usuario, token]) c.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); gravar.click(); } });
  bloco.append(rUsuario, usuario, rToken, linha);
  if (p.papel !== 'dono' && p.timesheet) {
    const chave = el('label', 'chave'), caixa = el('input'); caixa.type = 'checkbox'; caixa.id = 'ts-acoes'; caixa.setAttribute('role', 'switch'); caixa.checked = p.timesheetAcoes;
    const texto = el('span'); texto.append(el('b', null, tx('Pode lançar e alterar horas')));
    chave.append(caixa, el('span', 'chave-trilho'), texto); chave.children[1].setAttribute('aria-hidden', 'true');
    caixa.addEventListener('change', () => gravarTimesheet(p.id, { usuario: p.timesheet.usuario, timesheetAcoes: caixa.checked }, caixa.checked ? tx('Pode lançar e alterar horas.') : tx('Só consulta horas.')));
    bloco.append(chave);
  }
  bloco.append(nota);
  $('extras').append(bloco);
}
async function gravarTimesheet(id, corpo, ok) {
  if (timesheetOcupado) return;
  const nota = $('ts-nota'); nota.classList.remove('erro');
  timesheetOcupado = true; nota.textContent = tx('Salvando…');
  try {
    const d = await pedir('/api/pessoas/timesheet', { pessoa: id, ...corpo });
    dados.pessoas = dados.pessoas.map(x => (x.id === id ? d.pessoa : x));
    timesheetOcupado = false;
    if (sel === id) { for (const c of ['ts-usuario', 'ts-token']) if ($(c)) $(c).value = ''; elenco(); ficha(); if (d.aviso) $('ts-nota').textContent = d.aviso; }
    if (!d.aviso) mostrarAviso(ok);
  } catch (e) { timesheetOcupado = false; if ($('ts-nota')) { $('ts-nota').classList.add('erro'); $('ts-nota').textContent = e.message; } }
}
// Quem a pessoa vê: um personagem de pé no campo da cor dele; fora, apagado. A Revy é de todos e o dono usa todos, então
// esses não se tocam. Cada toque grava na hora, sem passar pela barra Salvar.
let agentesOcupado = false;
const MARCA = { sim: '<path d="m6 12.5 4 4 8-9"/>', nao: '<path d="M12 5v14M5 12h14"/>' };
const icone = (d, classe) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); if (classe) s.setAttribute('class', classe); s.innerHTML = d; return s; };
function chaveGeral(ligada, id) {
  const l = el('label', 'geral'), b = el('button', 'troca'); b.type = 'button'; b.id = id; b.dataset.chave = id;
  b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(ligada)); b.setAttribute('aria-label', tx('Todos os agentes, os novos também'));
  l.append(el('span', null, tx('Todos os agentes, os novos também')), b);
  return { l, b };
}
// `fixo`: não se toca (a Revy de todos, o dono). Senão é um botão de ligar e desligar.
function boneco(a, { ligado, fixo, legenda, aoTocar }) {
  const p = personagemDe(a.personagem), b = el(fixo ? 'div' : 'button', `boneco tom-${p}${ligado ? '' : ' fora'}`), img = el('img');
  img.src = `/personagens/${p}.png`; img.alt = ''; img.width = img.height = 512;
  b.dataset.agente = a.id;
  if (!fixo) {
    b.type = 'button'; b.dataset.chave = a.id; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(ligado));
    const marca = el('span', 'marca'); marca.append(icone(ligado ? MARCA.sim : MARCA.nao)); b.append(marca);
    b.addEventListener('click', aoTocar);
  }
  b.append(img, el('b', null, a.nome));
  if (legenda) b.append(el('small', null, legenda));
  return b;
}
function agentes(p) {
  const corpo = $('agentes-corpo'), lista = dados.agentes ?? [], dono = p.papel === 'dono';
  const todos = dono || p.agentes === 'todos', ligados = todos ? lista.map(a => a.id) : p.agentes;
  const salvar = valor => gravarAgentes(p.id, valor);
  if (dono) $('aba-lado').replaceChildren(el('p', 'tudo', tx('O dono usa todos os agentes.')));
  else if (lista.length) {
    const g = chaveGeral(todos, 'agentes-todos');
    g.b.addEventListener('click', () => salvar(todos ? ligados : 'todos'));
    $('aba-lado').replaceChildren(g.l);
  } else $('aba-lado').replaceChildren();
  const grade = el('div', 'bonecos');
  grade.append(...dados.todos.map(a => {
    const revy = a.id === 'revy', ligado = revy || dono || ligados.includes(a.id);
    const legenda = revy && !dono ? tx('Para todos') : ligado ? a.faz : tx`Escondido de ${p.nome}`;
    return boneco(a, { ligado, fixo: revy || dono, legenda, aoTocar: () => salvar(ligados.includes(a.id) ? ligados.filter(x => x !== a.id) : [...ligados, a.id]) });
  }));
  corpo.replaceChildren(grade);
}
async function gravarAgentes(id, valor) {
  if (agentesOcupado) return;
  const nota = $('agentes-msg'); nota.classList.remove('erro'); nota.textContent = '';
  agentesOcupado = true;
  const foco = document.activeElement?.dataset?.chave;
  try {
    const d = await pedir('/api/pessoas/agentes', { pessoa: id, agentes: valor });
    dados.pessoas = dados.pessoas.map(x => (x.id === id ? { ...x, agentes: d.pessoa.agentes } : x));
  } catch (e) { nota.classList.add('erro'); nota.textContent = e.message; }
  agentesOcupado = false;
  if (sel === id) { elenco(); agentes(pessoa(id)); if (foco) document.querySelector(`#ficha [data-chave="${CSS.escape(foco)}"]`)?.focus(); }
}

// Cada aplicativo tem um acesso só: nenhum, só ler ou ler e fazer. Por baixo, cada tool do aplicativo vira uma liberação.
const MODOS = [['nenhum', tx('Não usa')], ['leitura', tx('Só ler')], ['escrita', tx('Ler e fazer')]];
function acessoDe(app) {
  const libs = rascunho.liberado.filter(l => app.tools.includes(l.tool));
  return { modo: !libs.length ? 'nenhum' : libs.some(l => l.modo === 'escrita') ? 'escrita' : 'leitura' };
}
function definirAcesso(app, modo) {
  rascunho.liberado = rascunho.liberado.filter(l => !app.tools.includes(l.tool));
  if (modo !== 'nenhum') rascunho.liberado.push(...app.tools.map(tool => ({ tool, modo, ate: '' })));
  apps(); barra();
}
// Busca na lista, só quando ela é comprida: ignora acento e caixa, e grifa no nome o trecho achado.
const MIN_BUSCA = 6;
const semAcento = t => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function nomeAchado(nome, termo) {
  const b = el('b', 'app-nome'), i = termo ? semAcento(nome).indexOf(termo) : -1;
  if (i < 0) b.textContent = nome;
  else b.append(nome.slice(0, i), el('mark', null, nome.slice(i, i + termo.length)), nome.slice(i + termo.length));
  return b;
}
// Contas ligadas do escritório, uma linha por e-mail como em Conexões. O dono usa todas; o colaborador, as contas da
// equipe marcadas em contasDaEquipe (pelos agentes) e os apps liberados abaixo.
function contasLigadas() {
  const ul = $('contas-pessoa'), grupos = porEmail(conexoes.itens);
  ul.hidden = rascunho.papel !== 'dono';
  if (ul.hidden) return;
  const linhas = grupos.map(g => { const li = el('li'), d = el('div', 'linha linha-conta'); d.dataset.conta = g.chave; d.append(...miolo(g)); li.append(d); return li; });
  conexoes.soApps.forEach((item, i) => linhas.push(linhaDoApp(item, grupos.length + i)));
  ul.replaceChildren(...(linhas.length ? linhas : [el('li', 'vazio', tx('Nenhuma conta conectada ainda.'))]));
}
// Contas da equipe que o colaborador pode receber (segundo portão): uma linha por e-mail, uma caixa por app. Ligações
// repetidas do mesmo e-mail no mesmo app vão juntas na caixa. Só as "Da equipe"; a conta chega só pelo agente que também a tem.
function contasDaEquipe() {
  const caixa = $('contas-equipe'), ul = $('contas-equipe-lista');
  caixa.hidden = rascunho.papel === 'dono' || !Array.isArray(rascunho.contas);
  if (caixa.hidden) return;
  const itens = conexoes.itens.map(i => ({ ...i, contas: i.contas.filter(c => c.dona === 'empresa') })).filter(i => i.contas.length);
  const grupos = porEmail(itens), marcadas = new Set(rascunho.contas);
  if (!grupos.length) { ul.replaceChildren(el('li', 'vazio', tx('Nenhuma conta da equipe ainda. Em Conexões, marque a conta como Da equipe.'))); return; }
  ul.replaceChildren(...grupos.map(g => {
    const li = el('li', 'conta-equipe'), d = el('div', 'linha linha-conta'); d.dataset.conta = g.chave; d.append(...miolo(g));
    const caixas = el('div', 'conta-caixas');
    for (const { item } of g.ligacoes) {
      const ids = item.contas.filter(c => chaveDaConta(c) === g.chave).map(c => c.id), app = nomeDoApp(item.toolkit);
      const rotulo = el('label', 'conta-caixa'), cx = el('input'); cx.type = 'checkbox'; cx.dataset.ids = ids.join(' ');
      cx.checked = ids.some(id => marcadas.has(id));
      cx.setAttribute('aria-label', tx`${app} de ${g.apelido || g.email || ids[0]}`);
      cx.addEventListener('change', () => {
        const s = new Set(rascunho.contas);
        for (const id of ids) if (cx.checked) s.add(id); else s.delete(id);
        rascunho.contas = [...s].sort(); barra();
      });
      rotulo.append(cx, pastilha(item), el('span', null, app));
      caixas.append(rotulo);
    }
    li.append(d, caixas);
    return li;
  }));
}
function apps() {
  const dono = rascunho.papel === 'dono';
  contasLigadas();
  contasDaEquipe();
  $('apps-dono').hidden = !dono; $('apps').hidden = dono; $('apps-legenda').hidden = dono;
  $('busca-apps').hidden = dono || dados.apps.length < MIN_BUSCA;
  if (dono) return;
  const busca = $('busca-apps').hidden ? '' : $('filtro-apps').value.trim(), termo = semAcento(busca);
  const acha = nome => !termo || semAcento(nome).includes(termo);
  const visiveis = dados.apps.filter(app => acha(app.nome)).sort((a, b) => (acessoDe(b).modo !== 'nenhum') - (acessoDe(a).modo !== 'nenhum'));
  $('busca-conta').textContent = termo ? tx`${visiveis.length} de ${dados.apps.length}` : '';
  const conhecidas = new Set(dados.apps.flatMap(a => a.tools));
  const itens = visiveis.map(app => {
    const { modo } = acessoDe(app), li = el('li', 'app');
    li.append(chip(app.marca, app.slug, app.nome), nomeAchado(app.nome, termo));
    const g = el('div', 'segmentos'); g.setAttribute('role', 'radiogroup'); g.setAttribute('aria-label', tx`Acesso ao ${app.nome}`);
    for (const [m, nome] of MODOS) {
      const b = el('button', null, nome); b.type = 'button'; b.dataset.modo = m; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(modo === m));
      b.addEventListener('click', () => { definirAcesso(app, m); document.querySelector(`[aria-label="Acesso ao ${app.nome}"] [aria-checked=true]`)?.focus(); });
      g.append(b);
    }
    li.append(g);
    return li;
  });
  // Liberação de uma conexão que saiu do escritório: só dá para tirar.
  for (const l of rascunho.liberado.filter(l => !conhecidas.has(l.tool) && acha(l.tool.split('__')[0]))) {
    const li = el('li', 'app solta'), rm = el('button', 'text-button', tx('Tirar')); rm.type = 'button';
    rm.addEventListener('click', () => { rascunho.liberado = rascunho.liberado.filter(x => x !== l); apps(); barra(); });
    li.append(chip(null, '', '?'), el('b', 'app-nome', l.tool.split('__')[0]), el('span', 'saiu', tx('Conexão que saiu do escritório')), rm);
    itens.push(li);
  }
  if (!itens.length && termo) {
    const li = el('li', 'sem-resultado', tx`Nenhum app ligado com "${busca}". `), ir = el('button', 'text-button', tx('Procurar no catálogo')); ir.type = 'button';
    ir.addEventListener('click', () => $('ligar-app').procurar(busca));
    li.append(ir); itens.push(li);
  }
  else if (!itens.length) itens.push(el('li', 'vazio', tx('Nenhuma conexão ligada no escritório ainda.')));
  $('apps').replaceChildren(...itens);
}

function barra() {
  const s = sujo();
  $('barra').hidden = !s;
  $('salvar').disabled = salvando || !csrf;
}
async function salvar() {
  if (!sujo() || salvando) return;
  salvando = true; barra(); $('salvar-nota').textContent = tx('Salvando…');
  try {
    const d = await pedir('/api/pessoas/salvar', { pessoa: sel, ...rascunho });
    dados.pessoas = dados.pessoas.map(p => (p.id === sel ? d.pessoa : p));
    rascunho = doRascunho(d.pessoa); original = JSON.stringify(rascunho);
    salvando = false; elenco(); ficha(); carregarSozinha();
    $('salvar-nota').textContent = tx('Mudanças não salvas');
    mostrarAviso(tx('Salvo. O agente passa a seguir em alguns minutos.'), { ms: 4000 });
  } catch (e) { salvando = false; barra(); $('salvar-nota').textContent = e.message; }
}

// ---- o que fez por último ----
const DIA = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' });
const HORA = new Intl.DateTimeFormat(locale, { timeZone: FUSO, hour: '2-digit', minute: '2-digit' });
const DATA = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', day: 'numeric', month: 'long' });
const DATA_ANO = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
function deOnde(u) {
  if (u.tipo === 'script') return { nome: tx('um script de skill'), slug: 'skill' };
  if (/^brain(_[a-z0-9-]+)?__/.test(u.alvo)) return { nome: tx('a pasta da Revy'), slug: 'brain' };
  if (/^web_/.test(u.alvo)) return { nome: tx('a web'), slug: 'web' };
  if (/^playwright/.test(u.alvo)) return { nome: tx('o navegador'), slug: 'navegador' };
  // Ferramenta da Composio: o aplicativo está no nome (composio__GMAIL_SEND_EMAIL é Gmail).
  const toolkit = /^composio[^_]*(?:_[a-z0-9-]+)?__([A-Z0-9]+)_/.exec(u.alvo)?.[1].toLowerCase();
  if (toolkit) return { nome: nomeDoApp(toolkit), slug: toolkit };
  const app = dados.apps.find(a => a.tools.includes(u.alvo));
  return app ? { nome: app.nome, slug: app.slug, marca: app.marca } : { nome: u.alvo.split('__')[0], slug: u.alvo.split('__')[0] };
}
const RESULTADO = { ok: [tx('Deu certo'), 'ok'], erro: [tx('Falhou'), 'erro'], barrado: [tx('Bloqueado'), 'barrado'] };
// Como a ação com efeito passou (PASSOU, ops/operacao/uso.mjs): sem perguntar, liberada antes, ou com o sim daquela vez.
const PASSOU = { sozinho: tx('agiu sozinho'), sempre: tx('sempre deixar'), aprovado: tx('aprovado') };

// Rótulo do dia: Hoje, Ontem, ou a data por extenso (com o ano só quando não é o de hoje).
function rotuloDoDia(dia, hoje) {
  const d = new Date(`${dia}T12:00:00Z`), ontem = new Date(Date.parse(`${hoje}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);
  if (dia === hoje) return tx('Hoje');
  if (dia === ontem) return tx('Ontem');
  return (dia.slice(0, 4) === hoje.slice(0, 4) ? DATA : DATA_ANO).format(d);
}
const quantas = n => (n === 1 ? tx('1 vez') : tx`${n} vezes`);
// Do mais novo ao mais antigo, junta em uma linha as entradas seguidas do mesmo dia, do mesmo app e do mesmo tipo de ação
// com o mesmo resultado (cinco consultas seguidas ao Gmail viram "Consultou Gmail · 5 vezes").
function agruparUso(uso) {
  const linhas = [];
  for (const u of uso) {
    const onde = deOnde(u), dia = DIA.format(new Date(u.quando)), chave = `${dia}|${u.agente ?? ''}|${onde.slug}|${u.modo}|${u.resultado}|${u.passou ?? ''}`, ultima = linhas.at(-1);
    if (ultima?.chave === chave) ultima.itens.push(u);
    else linhas.push({ chave, dia, onde, agente: u.agente, script: u.tipo === 'script', modo: u.modo, resultado: u.resultado, passou: u.passou, itens: [u] });
  }
  return linhas;
}
const VISIVEIS = 5, POR_VEZ = 10;
let usoLinhas = [], usoVisiveis = VISIVEIS;

// Que tipo de coisa foi: ler, fazer ou rodar um script. A cor vem daí; falha e bloqueio têm a deles.
const TIPOS = {
  leitura: '<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6Z"/><circle cx="12" cy="12" r="2.5"/>',
  escrita: '<path d="m4 20 1-4.5L16 4.5l3.5 3.5L8.5 19Z"/>',
  script: '<path d="m6 8 4 4-4 4m7 0h5"/>',
  erro: '<path d="m7 7 10 10M17 7 7 17"/>',
  barrado: '<circle cx="12" cy="12" r="8"/><path d="m6.5 6.5 11 11"/>',
};
// O começo da linha: o rosto do agente, com o selo do tipo. Linha antiga, sem agente anotado: a marca do aplicativo.
function quemFez(l) {
  const tipo = l.resultado === 'erro' || l.resultado === 'barrado' ? l.resultado : l.script ? 'script' : l.modo;
  const q = el('span', 'quem-fez'), selo = el('span', `tipo tipo-${tipo}`);
  selo.append(icone(TIPOS[tipo] ?? TIPOS.leitura));
  q.append(rosto(l.agente) ?? chip(l.onde.marca, l.onde.slug, l.onde.nome), selo);
  return q;
}
function linhaDeUso(l) {
  const li = el('li'), det = el('details', 'uso-linha'), sum = el('summary'), [res, classe] = RESULTADO[l.resultado] ?? [l.resultado, ''];
  const novo = l.itens[0], t = el('time', null, HORA.format(new Date(novo.quando))); t.dateTime = novo.quando;
  const texto = el('span', 'oque', `${l.modo === 'escrita' ? tx('Fez algo em') : tx('Consultou')} ${l.onde.nome}`);
  if (PASSOU[l.passou]) texto.append(el('span', 'vezes', ` · ${PASSOU[l.passou]}`));
  if (l.itens.length > 1) texto.append(el('span', 'vezes', ` · ${quantas(l.itens.length)}`));
  sum.append(quemFez(l), texto, t, el('span', `res ${classe}`, res));
  const lista = el('ul', 'uso-detalhe');
  for (const u of l.itens) {
    const d = el('li'), h = el('time', null, HORA.format(new Date(u.quando))); h.dateTime = u.quando;
    d.append(h, el('code', null, u.alvo));
    if (u.destino || u.conta) d.append(el('span', 'uso-destino', [u.destino, u.conta].filter(Boolean).join(' · ')));
    lista.append(d);
  }
  det.append(sum, lista); li.append(det);
  return li;
}
function desenharUso() {
  const visiveis = usoLinhas.slice(0, usoVisiveis), restam = usoLinhas.length - visiveis.length;
  const porDia = [];
  for (const l of visiveis) { if (porDia.at(-1)?.dia !== l.dia) porDia.push({ dia: l.dia, linhas: [] }); porDia.at(-1).linhas.push(l); }
  $('uso').replaceChildren(...porDia.map(g => {
    const sec = el('section', 'uso-dia'), h = el('h4', null, rotuloDoDia(g.dia, dados.hoje)), ul = el('ul');
    ul.append(...g.linhas.map(linhaDeUso)); sec.append(h, ul);
    return sec;
  }));
  const botao = $('uso-mais');
  botao.hidden = usoLinhas.length <= VISIVEIS;
  if (restam > 0) { botao.textContent = tx`Ver mais (${restam})`; botao.dataset.acao = 'mais'; }
  else { botao.textContent = tx('Ver menos'); botao.dataset.acao = 'menos'; }
  botao.setAttribute('aria-expanded', String(restam <= 0));
}
async function carregarUso() {
  const pedido = sel;
  aviso('uso-aviso', null);
  usoLinhas = []; usoVisiveis = VISIVEIS; $('uso-mais').hidden = true;
  $('uso').replaceChildren(el('p', 'vazio', tx('Lendo…')));
  try {
    const { uso } = await buscar('/api/pessoas/uso?pessoa=' + encodeURIComponent(pedido));
    if (pedido !== sel) return;
    if (!uso.length) { $('uso').replaceChildren(el('p', 'vazio', tx`${pessoa(pedido).nome} ainda não usou nenhuma conexão.`)); return; }
    usoLinhas = agruparUso(uso); desenharUso();
  } catch (e) {
    if (pedido !== sel) return;
    $('uso').replaceChildren();
    aviso('uso-aviso', e.status === 503 ? tx('O registro não está disponível agora.') : e.message);
  }
}

// ---- o que confirmou sem o dono (agir sem aprovação): só leitura ----
const ESTADO_PEDIDO = { aceito: [tx('Confirmou'), 'ok'], usado: [tx('Confirmou e fez'), 'ok'], recusado: [tx('Recusou'), 'barrado'], pendente: [tx('Esperando a pessoa'), ''], expirado: [tx('Sem resposta'), 'barrado'] };
async function carregarSozinha() {
  const pedido = sel, p = pessoa(pedido), bloco = $('sozinha');
  aviso('sozinha-aviso', null);
  if (p.papel === 'dono') { bloco.hidden = true; return; }
  try {
    const { pedidos } = await buscar('/api/pessoas/pedidos?pessoa=' + encodeURIComponent(pedido));
    if (pedido !== sel) return;
    bloco.hidden = !pedidos.length && !p.agirSemAprovacao;
    if (!pedidos.length) { $('sozinha-lista').replaceChildren(el('li', 'vazio', tx('Nenhum pedido confirmado pela pessoa nos últimos 7 dias.'))); return; }
    const peloAgente = id => id === 'revy' ? tx('pela Revy') : tx`pelo ${(dados.agentes ?? []).find(a => a.id === id)?.nome ?? id}`;
    $('sozinha-lista').replaceChildren(...pedidos.map(r => {
      const li = el('li', 'pedido'), [rotulo, classe] = ESTADO_PEDIDO[r.estado] ?? [r.estado, ''];
      const quando = el('time', null, `${rotuloDoDia(DIA.format(new Date(r.criado)), dados.hoje)}, ${HORA.format(new Date(r.criado))}`); quando.dateTime = new Date(r.criado).toISOString();
      const texto = el('span', 'oque'); texto.append(el('b', null, r.titulo), el('small', null, [r.onde, peloAgente(r.agente)].filter(Boolean).join(' · ')));
      li.append(rosto(r.agente) ?? el('span', 'rosto'), texto, quando, el('span', `res ${classe}`, rotulo));
      return li;
    }));
  } catch (e) {
    if (pedido !== sel) return;
    bloco.hidden = !p.agirSemAprovacao;
    $('sozinha-lista').replaceChildren();
    aviso('sozinha-aviso', e.status === 503 ? tx('O registro de pedidos não está disponível agora.') : e.message);
  }
}

// ---- adicionar pessoa: a janela, com os agentes que a pessoa vai ver ----
let novos = { todos: false, ids: new Set() };
function agentesDoNovo(foco) {
  const caixa = $('novo-agentes'), lista = dados?.agentes ?? [];
  caixa.hidden = !lista.length;
  if (!lista.length) return;
  const g = chaveGeral(novos.todos, 'novo-todos');
  g.b.addEventListener('click', () => { novos.todos = !novos.todos; agentesDoNovo('novo-todos'); });
  const topo = el('div', 'novo-agentes-topo'); topo.append(el('b', null, tx('Agentes que vai usar')), g.l);
  const grade = el('div', 'bonecos mini');
  grade.append(...dados.todos.map(a => {
    const revy = a.id === 'revy';
    return boneco(a, { ligado: revy || novos.todos || novos.ids.has(a.id), fixo: revy, aoTocar: () => {
      if (novos.todos) { novos.todos = false; novos.ids = new Set(lista.map(x => x.id)); }
      if (novos.ids.has(a.id)) novos.ids.delete(a.id); else novos.ids.add(a.id);
      agentesDoNovo(a.id);
    } });
  }));
  caixa.replaceChildren(topo, grade);
  if (foco) caixa.querySelector(`[data-chave="${CSS.escape(foco)}"]`)?.focus();
}
function abrirNovo(aberto) {
  const janela = $('novo-janela');
  $('abrir-novo').setAttribute('aria-expanded', String(aberto));
  if (aberto) { novos = { todos: false, ids: new Set() }; agentesDoNovo(); janela.showModal(); $('novo-nome').focus(); }
  else { if (janela.open) janela.close(); $('novo').reset(); $('novo-msg').textContent = ''; $('novo-msg').classList.remove('erro'); }
}
$('abrir-novo').addEventListener('click', () => abrirNovo(true));
for (const id of ['novo-cancelar', 'novo-fechar']) $(id).addEventListener('click', () => { abrirNovo(false); $('abrir-novo').focus(); });
$('novo-janela').addEventListener('close', () => { $('abrir-novo').setAttribute('aria-expanded', 'false'); });
// Campo vazio: o erro fica no formulário, em português, e não no balão do navegador (que vem na língua dele).
function faltando(campos, msg) {
  for (const [id] of campos) $(id).removeAttribute('aria-invalid');
  const vazio = campos.find(([id]) => !$(id).value.trim());
  if (!vazio) return false;
  $(vazio[0]).setAttribute('aria-invalid', 'true'); $(vazio[0]).focus();
  $(msg).textContent = vazio[1]; $(msg).classList.add('erro');
  return true;
}
// Digitar no campo marcado tira a marca e a mensagem (mesma regra do formulário de senha em perfil.js).
$('novo').addEventListener('input', e => { if (e.target.getAttribute('aria-invalid')) { e.target.removeAttribute('aria-invalid'); $('novo-msg').textContent = ''; $('novo-msg').classList.remove('erro'); } });
$('novo').addEventListener('submit', async e => {
  e.preventDefault();
  if (faltando([['novo-nome', tx('Preencha o nome.')], ['novo-cel', tx('Preencha o celular.')]], 'novo-msg')) return;
  const botao = $('novo').querySelector('[type=submit]'); botao.disabled = true; $('novo-msg').classList.remove('erro'); $('novo-msg').textContent = tx('Adicionando…');
  try {
    const d = await pedir('/api/pessoas/adicionar', { nome: $('novo-nome').value, celular: $('novo-cel').value });
    // Os agentes escolhidos vão em seguida, pela mesma rota da ficha. Se falhar, a pessoa já está cadastrada e o aviso diz.
    let nova = d.pessoa, falhou = '';
    if (novos.todos || novos.ids.size) {
      try { nova = { ...nova, agentes: (await pedir('/api/pessoas/agentes', { pessoa: nova.id, agentes: novos.todos ? 'todos' : [...novos.ids] })).pessoa.agentes }; }
      catch (err) { falhou = err.message; }
    }
    dados.pessoas = [...dados.pessoas, nova].sort((a, b) => a.id.localeCompare(b.id));
    abrirNovo(false);
    if (sujo()) { rascunho = JSON.parse(original); }
    mostrarAba('agentes');
    escolher(nova.id, true);
    if (falhou) { $('agentes-msg').textContent = falhou; $('agentes-msg').classList.add('erro'); }
    mostrarAviso(tx`Pronto: ${nova.nome} já pode falar com o agente.`, { ms: 4000 });
  } catch (err) { $('novo-msg').textContent = err.message; $('novo-msg').classList.add('erro'); }
  botao.disabled = false;
});

async function lerConexoes() {
  try { conexoes = separarConexoes((await buscar('/api/estado')).conexoes ?? []); } catch { /* sem leitura: a lista fica vazia */ }
}

// ---- início ----
for (const b of document.querySelectorAll('[data-aba]')) {
  b.addEventListener('click', () => mostrarAba(b.dataset.aba));
  b.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    mostrarAba(ABAS[(ABAS.indexOf(aba) + (e.key === 'ArrowRight' ? 1 : -1) + ABAS.length) % ABAS.length], true);
  });
}
for (const b of document.querySelectorAll('[data-papel]')) b.addEventListener('click', () => { rascunho.papel = b.dataset.papel; if (rascunho.papel !== 'dono') rascunho.desenvolvedor = false; ficha(); });
$('filtro-apps').addEventListener('input', apps);
$('filtro-apps').addEventListener('keydown', e => { if (e.key === 'Escape' && e.target.value) { e.preventDefault(); e.target.value = ''; apps(); } });
// App ligado aqui entra na lista na hora, sem perder o que se mudou na ficha.
$('ligar-app').replaceWith(Object.assign(criarLigarApp({ api: pedir, aoLigar: async () => { dados.apps = (await buscar('/api/pessoas')).apps; await lerConexoes(); apps(); } }), { id: 'ligar-app' }));
$('desenvolvedor').addEventListener('change', e => { rascunho.desenvolvedor = e.target.checked; ficha(); });
$('agir-sem-aprovacao').addEventListener('change', e => { rascunho.agirSemAprovacao = e.target.checked; barra(); });
$('salvar').addEventListener('click', salvar);
$('descartar').addEventListener('click', () => { rascunho = JSON.parse(original); ficha(); });
$('uso-atualizar').addEventListener('click', carregarUso);
$('sozinha-atualizar').addEventListener('click', carregarSozinha);
$('uso-mais').addEventListener('click', e => { usoVisiveis = e.currentTarget.dataset.acao === 'mais' ? usoVisiveis + POR_VEZ : VISIVEIS; desenharUso(); });
addEventListener('beforeunload', e => { if (sujo()) e.preventDefault(); });

await esperarTela(async () => { try {
  // As três leituras saem juntas (do Brasil à VPS, cada ida e volta custa ~280 ms). A tela edita um rascunho da pessoa:
  // por isso lê da rede, não do guardado (pegar-rapido.mjs), para nunca editar sobre um dado velho.
  const [lidos, agentes] = await Promise.all([buscar('/api/pessoas'), buscar('/api/agentes').catch(() => ({ agentes: [] })), lerConexoes()]);
  dados = lidos;
  csrf = dados.csrf;
  // Sem a lista de agentes (leitura que falhou), a Revy continua lá.
  dados.todos = agentes.agentes.length ? [...agentes.agentes].sort((a, b) => !!b.revy - !!a.revy) : [{ id: 'revy', nome: 'Revy', personagem: 'revy', revy: true }];
  dados.agentes = dados.todos.filter(a => a.id !== 'revy');
  const pedida = new URLSearchParams(location.search).get('pessoa');
  mostrarAba(aba);
  elenco();
  const primeira = dados.pessoas.find(p => p.id === pedida) ?? dados.pessoas.find(p => p.papel !== 'dono') ?? dados.pessoas[0];
  if (primeira) escolher(primeira.id, false);
} catch (e) { aviso('erro', e.message); } });
