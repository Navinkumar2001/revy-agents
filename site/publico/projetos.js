// Projetos: a lista, o projeto aberto (sem abas) e as janelas. Quem vê o quê é do acesso-projetos.mjs.
import { locale, tx } from './idioma.mjs';
import { escapar as esc } from './personagens.mjs';
import { criarJanela } from './agente-janelas.mjs';
import { mostrarAviso } from './toast.mjs';
import { anelHtml } from './espera.mjs';
import { pastilhaDaConta } from './agente-form.mjs';
import { dataDoTexto } from './fato-texto.mjs';
import { nomeDoLogin } from './claude-code.mjs';
import { seletorData } from './seletor-data.mjs';
import { agenteVe, janelasDeAcesso, personagem, ROTA as ROTA_ACESSO } from './acesso-projetos.mjs';
import { clara, CORES, corDe, desenhoDoNome, DESENHOS, emblema, figura, I, LOGOS, miolo, ocupar, pedir, pintarCores, svg } from './projetos-comum.mjs';

const $ = (id) => document.getElementById(id);
const main = $('conteudo');
const EXT = ['pdf', 'docx', 'xlsx', 'pptx', 'csv', 'txt', 'md', 'png', 'jpg', 'jpeg'];
const MAX = 20 * 1048576, MAX_IMAGEM = 2 * 1048576, TIPOS_IMAGEM = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_INSTR = 20000, CASA = '_casa';
const COM_DATA = ['prazo', 'pendência'];
const ROT = { 'responsável': tx('Responsável'), etapa: tx('Etapa'), prazo: tx('Prazo'), 'pendência': tx('Pendência'), 'decisão': tx('Decisão'), contato: tx('Contato'), contrato: tx('Contrato'), regra: tx('Regra'), nota: tx('Nota') };
const EXEMPLO = { 'responsável': tx('Quem responde pelo projeto'), etapa: tx('Em que etapa o projeto está'), 'decisão': tx('O que foi decidido'), contato: tx('Nome, telefone ou e-mail'), contrato: tx('O que vale no contrato') };

// D: a lista (/api/projetos). acesso: null enquanto lê, 'sem' para quem não é o dono, ou a lista de agentes.
let D = null, csrf = '', acesso = null, skills = [];
let V = { slug: null }, P = null, M = null, conversas = null, rotinas = [], nasceu = null;
// Apagado na tela e esperando o aviso sair para gravar (o Desfazer).
const escondidos = new Set();
let gravando = 0;

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const tamanho = (n) => (n >= 1048576 ? `${(n / 1048576).toLocaleString(locale, { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const post = (rota, corpo, extra) => pedir(rota, { corpo, csrf, ...extra });
const urlProjeto = (slug) => `/api/projetos/${encodeURIComponent(slug)}`;
const ico = (a, i, nome, classe = '', extra = '') => `<button type="button" class="cf-ico ${classe}" data-a="${a}" aria-label="${esc(nome)}" title="${esc(nome)}"${extra}>${svg(I[i])}</button>`;
const bt = (a, dentro, classe = '', extra = '') => `<button type="button" class="cf-bt ${classe}" data-a="${a}"${extra}>${dentro}</button>`;
const rosto = (a, t) => `<span class="rosto tom-${personagem(a)}" data-t="${t}"><img src="/personagens/${personagem(a)}-rosto.png" alt="" width="${t}" height="${t}"></span>`;
const folha = (nome) => {
  const e = nome.split('.').pop().toLowerCase(), r = { jpeg: 'jpg' }[e] ?? e;
  return `<svg class="folha f-${esc(r)}" viewBox="0 0 30 36" aria-hidden="true"><path class="p" d="M4 0h16l10 10v22a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4Z"/><path class="d" d="M20 0v6a4 4 0 0 0 4 4h6Z"/><text x="15" y="27" text-anchor="middle">${esc(r.toUpperCase())}</text></svg>`;
};
// A CSP barra style="": os tamanhos vão em data-t e entram pelo CSSOM, como as cores.
function vestir(raiz) {
  pintarCores(raiz);
  for (const e of raiz.querySelectorAll('[data-t]')) e.style.setProperty('--t', `${e.dataset.t}px`);
}

// ---- quem vê ----
const agentes = () => (acesso && acesso !== 'sem' ? acesso.agentes : []);
const quemVe = (slug) => agentes().filter((a) => agenteVe(a, slug));
function pilha(lista, max = 6) {
  if (!lista.length) return '<span></span>';
  const mostra = lista.slice(0, lista.length > max ? max - 1 : max);
  return `<span class="pilha" role="img" aria-label="${esc(lista.map((a) => a.nome).join(', '))}">${mostra.map((a) => rosto(a, 28)).join('')}${lista.length > max ? `<b>+${lista.length - max + 1}</b>` : ''}</span>`;
}
async function lerAcesso() {
  try { acesso = await pedir(ROTA_ACESSO); } catch (e) { if (e.status === 403 || e.status === 404) acesso = 'sem'; else if (!acesso) acesso = 'sem'; }
  desenhar();
  if (J?.tipo === 'comquem') desenharJanela();
}
const janelasAcesso = janelasDeAcesso({ csrf: () => csrf, aoLer: (d) => { acesso = d; desenhar(); }, aoGravar: (d) => { acesso = d; desenhar(); } });

// ---- a lista ----
const projetos = () => (D?.projetos ?? []).filter((p) => p.slug !== CASA && !escondidos.has(`projeto:${p.slug}`));
const casaDe = () => D?.projetos.find((p) => p.slug === CASA);
function telaLista() {
  const l = projetos(), casa = casaDe();
  const regras = casa ? bt('casa', `${svg(I.regra)}${esc(tx('Regras da casa'))}${casa.contagem?.atrasados || casa.contagem?.sim ? `<i></i><span class="so-leitor">${esc(tx('Há algo esperando você.'))}</span>` : ''}`) : '';
  const novo = (classe) => bt('criar', `${svg(I.mais)}${esc(tx('Novo projeto'))}`, classe);
  if (!l.length) return `<div class="pagina"><header class="cabeca"><h1>${esc(tx('Projetos'))}</h1>${regras}</header><section class="primeiro"><div><h2>${esc(tx('Qual é o primeiro projeto?'))}</h2>${novo('')}</div><img src="/personagens/revy.png" alt="" width="512" height="512"></section></div>`;
  const marca = (p) => {
    const n = p.abertas ?? 0, sim = p.contagem?.sim ?? 0;
    if (n) return `<span class="abertas">${n}<i>${esc(n === 1 ? tx('pendência') : tx('pendências'))}</i></span>`;
    return sim ? `<span class="abertas">${sim}<i>${esc(sim === 1 ? tx('pede seu sim') : tx('pedem seu sim'))}</i></span>` : '';
  };
  return `<div class="pagina"><header class="cabeca"><h1>${esc(tx('Projetos'))}</h1>${regras}${novo('cheio')}</header>
  <div class="grade">${l.map((p) => `<button type="button" class="proj${nasceu === p.slug ? ' nasceu' : ''}" data-a="abrir" data-v="${esc(p.slug)}">${emblema(p)}${marca(p)}<h2>${esc(p.nome)}</h2><span class="pe">${pilha(quemVe(p.slug))}</span></button>`).join('')}</div></div>`;
}
const ossos = (n, um) => Array.from({ length: n }, () => um).join('');
const esqueletoLista = () => `<div class="pagina esqueleto" aria-busy="true" aria-label="${esc(tx('Carregando'))}"><header class="cabeca"><h1>${esc(tx('Projetos'))}</h1></header><div class="grade">${ossos(8, '<div class="proj"><span class="osso o-emb"></span><span class="osso o-nome"></span><span class="osso o-pe"></span></div>')}</div></div>`;
const esqueletoProjeto = () => `<div class="tela esqueleto" aria-busy="true" aria-label="${esc(tx('Carregando'))}"><header class="topo"><button type="button" class="volta" data-a="voltar">${svg(I.volta)}${esc(tx('Projetos'))}</button><div class="titulo"><span class="osso o-emb p"></span><span class="osso o-titulo"></span></div></header><div class="aberto"><div class="cena"></div><div class="quadros">${ossos(D?.memoria === false ? 2 : 4, '<div class="quadro"><span class="osso"></span><span class="osso"></span><span class="osso"></span></div>')}</div></div></div>`;
const erroNaTela = (texto) => `<div class="pagina deu-errado"><p role="alert">${esc(texto)}</p>${bt('reler', esc(tx('Tentar de novo')))}${V.slug ? bt('voltar', esc(tx('Projetos')), 'nu') : ''}</div>`;

// ---- a memória do projeto aberto ----
const chaveFato = (f) => `${f.caminho}|${f.linha}`;
const vivos = (lista) => (lista ?? []).filter((f) => !f.substituido && !f.resolvido && !escondidos.has(chaveFato(f)));
const atrasado = (f) => f.situacao?.classe === 'atrasado';
const porPrazo = (a, b) => atrasado(b) - atrasado(a) || (a.ate ?? '9999').localeCompare(b.ate ?? '9999') || b.data.localeCompare(a.data);
const pendencias = () => vivos(M?.fatos).filter((f) => COM_DATA.includes(f.tipo)).sort(porPrazo);
const todosFatos = () => [...(M?.fatos ?? []), ...(M?.cliente?.fatos ?? [])];
const fatos = () => vivos(todosFatos()).filter((f) => !COM_DATA.includes(f.tipo)).sort((a, b) => b.data.localeCompare(a.data));
const antigos = () => todosFatos().filter((f) => f.substituido || f.resolvido).sort((a, b) => b.data.localeCompare(a.data));
const pedidos = () => (M?.pendencias ?? []).filter((x) => x.tipo === 'sim' && !escondidos.has(`pedido:${x.propostaId}`));
const comRotulo = (f) => (['responsável', 'etapa', 'contato', 'contrato'].includes(f.tipo) ? `${ROT[f.tipo]}: ${f.texto}` : f.texto);
const dia = (s) => new Date(`${s}T12:00:00`);
const curta = (s) => dia(s).toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(Math.abs(dia(s) - Date.now()) > 200 * 86400000 && { year: 'numeric' }) }).replace(/\./g, '').replace(/ de /g, ' ');
function quando(ate) {
  if (!ate) return '';
  const hoje = new Date(); hoje.setHours(12, 0, 0, 0);
  const n = Math.round((dia(ate) - hoje) / 86400000);
  return n === 0 ? tx('hoje') : n === 1 ? tx('amanhã') : n === -1 ? tx('ontem') : n > 1 && n < 7 ? dia(ate).toLocaleDateString(locale, { weekday: 'long' }).replace('-feira', '') : curta(ate);
}
const quandoHtml = (f) => (f.ate ? `<time class="${atrasado(f) ? 'atraso' : ''}" datetime="${esc(f.ate)}">${esc(quando(f.ate))}</time>` : '');
function fonte(f) {
  if (!f.fonte && !f.autor) return '';
  if (f.fonte === 'você') return '';
  const t = f.fonte ?? tx`via ${f.autor}`, nome = /^https:\/\//.test(f.link ?? '') ? `<a href="${esc(f.link)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>` : esc(t);
  return `${nome}${f.data ? `, ${esc(curta(f.data))}` : ''}`;
}
const linhaDe = (l) => {
  const m = /^- \d{4}-\d{2}-\d{2}(?: \[(.*?)\])?:\s*(.*)$/.exec(l);
  if (!m) return { tipo: 'nota', texto: l };
  return { tipo: (m[1] ?? '').split(' · ').find((t) => ROT[t]) ?? 'nota', texto: m[2].replace(/\s*\(conf\. [\d-]+\)$/, '').replace(/\s*\(via [^)]*\)$/, '') };
};
// O que um agente aprendeu (ou quer mudar) e espera o sim.
function pedidoHtml(x) {
  const l = linhaDe(x.texto), a = agentes().find((g) => g.nome === x.fonte || g.id === x.fonte);
  const antes = x.contradiz?.texto ?? x.antigo;
  const quem = x.fonte ? (/^https:\/\//.test(x.link ?? '') ? `<a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">${esc(x.fonte)}</a>` : esc(x.fonte)) : '';
  return `<div class="pedido">${a ? rosto(a, 32) : svg(I.fato)}<span class="texto">${esc(l.texto)}${x.ate ? ` <small>${esc(tx`até ${curta(x.ate)}`)}</small>` : ''}${antes ? `<small>${esc(tx`Hoje: ${antes}`)}</small>` : ''}${quem && !a ? `<small>${quem}</small>` : ''}</span>${ico('recusar', 'x', antes ? tx('Ficar com o de hoje') : tx('Não guardar'), '', ` data-v="${esc(x.propostaId)}"`)}${ico('guardar', 'certo', antes ? tx('Ficar com o novo') : tx('Guardar'), 'sim', ` data-v="${esc(x.propostaId)}"`)}</div>`;
}

// ---- o projeto aberto ----
/* A turma do projeto, de pé na cor dele: [centro, chão, tamanho] de trás para a frente. A Revy fica na frente. */
const LUGARES = { 1: [[50, 2, 132]], 2: [[32, 33, 90], [67, 0, 100]], 3: [[28, 44, 80], [72, 44, 80], [50, 0, 102]], 4: [[28, 46, 76], [72, 46, 76], [28, 0, 86], [72, 0, 86]], 5: [[19, 50, 64], [81, 50, 64], [50, 56, 64], [28, 0, 86], [72, 0, 86]], 6: [[19, 55, 60], [81, 55, 60], [50, 60, 60], [27, 27, 72], [73, 27, 72], [50, 0, 84]] };
function turma(lista) {
  const seis = lista.slice(0, 6), ordem = [...seis.filter((a) => a.fixo !== 'revy'), ...seis.filter((a) => a.fixo === 'revy')];
  return ordem.map((a, i) => `<img src="/personagens/${personagem(a)}.png" alt="${esc(a.nome)}" data-lugar="${LUGARES[seis.length][i].join(',')}">`).join('');
}
const vazio = (a, i, texto, classe = '') => `<button type="button" class="sem-nada ${classe}" data-a="${a}"><span>${svg(I[i])}</span>${esc(texto)}</button>`;
const quadro = (id, titulo, n, acao, dentro) => `<section class="quadro" data-quadro="${id}"><header><h2><button type="button" data-a="${id}">${esc(titulo)}${n ? `<b>${n}</b>` : ''}</button></h2>${acao}</header>${dentro}</section>`;
function quadros() {
  const pend = pendencias(), f = fatos(), ped = pedidos(), arq = P.arquivos.filter((a) => !escondidos.has(`arquivo:${a.nome}`));
  const instrucoes = quadro('instrucoes', tx('Instruções'), 0, P.instrucoes ? ico('instrucoes', 'lapis', tx('Editar as instruções')) : '', P.instrucoes ? `<button type="button" class="texto-c" data-a="instrucoes">${esc(P.instrucoes)}</button>` : vazio('instrucoes', 'lapis', tx('Dizer como trabalhar aqui')));
  const doArquivo = quadro('arquivos', tx('Arquivos'), arq.length, arq.length ? ico('arquivos', 'mais', tx('Adicionar arquivo')) : '', arq.length ? `<ul class="itens">${arq.map((a) => `<li>${folha(a.nome)}<button type="button" class="abre" data-a="arquivos">${esc(a.nome)}</button><small>${tamanho(a.tamanho)}</small></li>`).join('')}</ul>` : vazio('arquivos', 'soltar', tx('Soltar arquivos aqui'), 'pousa'));
  if (!M) return `<div class="quadros dois">${instrucoes}${doArquivo}</div>`;
  const pendencia = quadro('pendencias', tx('Pendências'), pend.length, pend.length ? ico('pendencias', 'mais', tx('Nova pendência')) : '', pend.length ? `<ul class="itens">${pend.map((x) => `<li><button type="button" class="bola" data-a="resolver" data-v="${esc(chaveFato(x))}" aria-label="${esc(tx`Resolver: ${x.texto}`)}">${svg(I.certo)}</button><button type="button" class="abre" data-a="pendencias">${esc(x.texto)}</button>${quandoHtml(x)}</li>`).join('')}</ul>` : vazio('pendencias', 'certo', tx('Anotar uma pendência')));
  const memoria = quadro('memoria', tx('Memória'), f.length, f.length + ped.length ? ico('memoria', 'mais', tx('Guardar um fato')) : '', f.length + ped.length ? `${ped.slice(0, 1).map(pedidoHtml).join('')}<ul class="itens">${f.map((x) => `<li>${svg(I.fato)}<button type="button" class="abre" data-a="memoria">${esc(comRotulo(x))}</button></li>`).join('')}</ul>` : vazio('memoria', 'fato', tx('Guardar um fato')));
  return `<div class="quadros">${instrucoes}${pendencia}${memoria}${doArquivo}</div>`;
}
function telaProjeto() {
  const dono = acesso && acesso !== 'sem', ags = quemVe(P.slug), n = conversas?.lista?.length;
  const nova = !dono || ags.length === 1 ? `<a class="nova-c" data-a="conversar" href="${esc(urlConversa(dono ? ags[0] : null))}">${svg(I.mais)}${esc(tx('Nova conversa'))}</a>`
    : `<button type="button" class="nova-c" data-a="comquem">${svg(I.mais)}${esc(tx('Nova conversa'))}</button>`;
  return `<div class="tela"><header class="topo"><button type="button" class="volta" data-a="voltar">${svg(I.volta)}${esc(tx('Projetos'))}</button>
  <div class="titulo">${emblema(P)}<h1>${esc(P.nome)}</h1>${bt('editar', `${svg(I.lapis)}${esc(tx('Editar'))}`, 'nu claro')}</div></header>
  <div class="aberto"><section class="cena" data-cor="${corDe(P)}" aria-label="${esc(tx('Agentes do projeto'))}">${dono ? `<button type="button" class="trocar" data-a="acesso">${svg(I.olho)}${esc(tx('Quem pode ver'))}</button>` : ''}<${dono ? 'button type="button" data-a="acesso" tabindex="-1" aria-hidden="true"' : 'div'} class="turma"><span>${turma(ags)}</span></${dono ? 'button' : 'div'}>
  <div class="acoes">${nova}<button type="button" class="outra" data-a="conversas">${svg(I.conversa)}${esc(tx('Conversas'))}<b>${n || ''}</b></button></div></section>
  ${quadros()}</div></div>`;
}
const urlConversa = (a) => `/conversa?${new URLSearchParams({ ...(a && a.fixo !== 'revy' && a.id !== 'revy' && { agente: a.id }), projeto: V.slug })}`;

/* Só linhas inteiras dentro de cada quadro: a que não cabe some, e o número do título conta todas. */
function caber() {
  const estreito = matchMedia('(max-width:1040px)').matches, texto = main.querySelector('.texto-c');
  texto?.classList.toggle('curto', texto.scrollHeight <= texto.clientHeight + 1);
  for (const ul of main.querySelectorAll('.quadro .itens')) {
    for (const li of ul.children) li.hidden = false;
    const n = estreito ? 5 : Math.max(1, Math.floor(ul.clientHeight / 46));
    [...ul.children].forEach((li, i) => { li.hidden = i >= n; });
  }
}
addEventListener('resize', caber);
document.fonts?.ready.then(caber);

// Redesenha a tela sem perder o foco nem a rolagem.
let desenhado = '';
function desenhar() {
  if (!D || (V.slug && V.slug !== CASA && !P)) return;
  const html = V.slug && V.slug !== CASA ? telaProjeto() : telaLista();
  document.title = P && V.slug === P.slug ? `${P.nome} · Revy Agents` : tx('Projetos · Revy Agents');
  if (html === desenhado) return;
  const foco = main.contains(document.activeElement) ? document.activeElement : null;
  const qual = foco?.dataset?.a ? `[data-a="${foco.dataset.a}"]${foco.dataset.v ? `[data-v="${CSS.escape(foco.dataset.v)}"]` : ''}` : null, rolagem = main.scrollTop;
  main.innerHTML = desenhado = html;
  vestir(main);
  for (const img of main.querySelectorAll('[data-lugar]')) {
    const [x, chao, largura] = img.dataset.lugar.split(',');
    img.style.left = `${x}%`; img.style.bottom = `${chao}%`; img.style.width = `${largura}%`;
  }
  caber();
  main.scrollTop = rolagem;
  if (qual) (main.querySelector(qual) ?? main.querySelector('button'))?.focus({ preventScroll: true });
}
const colocar = (html) => { main.innerHTML = html; desenhado = ''; vestir(main); };

// ---- ler ----
async function lerLista() {
  const d = await pedir('/api/projetos');
  D = d; csrf = d.csrf;
}
let vez = 0;
async function irLista() {
  const meu = ++vez;
  V = { slug: null }; P = null; M = null;
  if (D) desenhar(); else colocar(esqueletoLista());
  try { await lerLista(); } catch (e) { if (meu === vez) { if (D) mostrarAviso(e.message, { ms: 8000 }); else colocar(erroNaTela(e.message)); } return; }
  if (meu !== vez) return;
  desenhar(); lerAcesso();
}
async function lerProjeto(slug) {
  const [p, m] = await Promise.all([pedir(urlProjeto(slug)), D.memoria ? pedir(`${urlProjeto(slug)}/memoria`).catch((e) => { if (e.status === 404 || e.status === 403) return null; throw e; }) : null]);
  return { p, m };
}
async function recarregar() {
  const slug = V.slug;
  if (!slug) { await lerLista(); desenhar(); return; }
  if (slug === CASA) { M = await pedir(`${urlProjeto(CASA)}/memoria`); await lerLista(); }
  else { const r = await lerProjeto(slug); if (V.slug !== slug) return; P = r.p; M = r.m; }
  desenhar();
  if (J) desenharJanela();
}
async function lerConversas(slug) {
  conversas = null;
  try { const r = await pedir(`${urlProjeto(slug)}/conversas`); if (V.slug === slug) conversas = { lista: r.conversas }; }
  catch (e) { if (V.slug === slug) conversas = { erro: e.message }; }
  desenhar(); if (J?.tipo === 'conversas') desenharJanela();
}
async function irProjeto(slug) {
  const meu = ++vez;
  V = { slug }; P = null; M = null; rotinas = []; conversas = null;
  colocar(esqueletoProjeto()); main.scrollTop = 0; scrollTo(0, 0); // no celular quem rola é a página
  try {
    if (!D) { await lerLista(); if (meu !== vez) return; colocar(esqueletoProjeto()); }
    if (acesso === null) lerAcesso();
    const r = await lerProjeto(slug);
    if (meu !== vez) return;
    P = r.p; M = r.m;
  } catch (e) { if (meu === vez) colocar(erroNaTela(e.message)); return; }
  desenhar();
  main.focus({ preventScroll: true });
  lerConversas(slug);
  pedir(`${urlProjeto(slug)}/rotinas`).then((r) => { if (meu === vez) rotinas = r.rotinas ?? []; }, () => {});
}
function ir(slug) {
  history.pushState(null, '', slug ? `/projetos?projeto=${encodeURIComponent(slug)}` : '/projetos');
  return slug ? irProjeto(slug) : irLista();
}

// ---- apagar com Desfazer: sai da tela agora e grava quando o aviso vai embora ----
function adiar(chave, texto, gravar) {
  escondidos.add(chave);
  const redesenhar = () => { desenhar(); if (J) desenharJanela(); };
  redesenhar();
  mostrarAviso(texto, {
    ms: 5000, focar: true, acao: { texto: tx('Desfazer'), fazer: () => { escondidos.delete(chave); redesenhar(); } },
    aoSumir: async () => {
      const onde = V.slug;
      gravando++;
      let falhou = null;
      try { await gravar(); } catch (e) { falhou = e.message; }
      try { if (V.slug === onde) await recarregar(); } catch (e) { falhou ??= e.message; }
      gravando--; escondidos.delete(chave); redesenhar();
      if (falhou) mostrarAviso(falhou, { ms: 8000 });
    },
  });
}

// ---- as janelas ----
let J = null;
const j = criarJanela({ id: 'janela', antesDeFechar, aoFechar: () => { J = null; devolverAvisos(); } });
// O aviso entra na janela enquanto ela está aberta. Mudar de lugar fecha o popover dele: reabre, senão o Desfazer some.
function devolverAvisos() {
  const a = $('avisos');
  if (!a || !j.el.contains(a)) return;
  document.body.append(a);
  if (a.popover && a.querySelector('.toast')) a.showPopover();
}
// Na hora, e não só no evento close (que vem depois): o aviso de quem acabou de salvar já nasce fora.
function fecharJanela() { devolverAvisos(); j.el.close(); }
const sujo = () => Boolean(J?.sujo?.());
function antesDeFechar() {
  if (!J) return true;
  if (j.el.hasAttribute('data-travado')) return false;
  if (J.sair || !sujo()) return true;
  J.sair = true; desenharJanela();
  j.el.querySelector('[data-a=ficar]').focus();
  return false;
}
const peSair = () => `<span class="aviso" role="alert">${esc(tx('Fechar sem salvar?'))}</span>${bt('ficar', esc(tx('Continuar')))}${bt('fechar-mesmo', esc(tx('Fechar')), 'risco')}`;
const falha = () => `<p class="falha" role="alert"${J.falha ? '' : ' hidden'}>${esc(J.falha ?? '')}</p>`;
function abrirJanela(tipo, dados = {}) {
  J = { tipo, ...dados };
  desenharJanela();
  j.abrir('[data-fechar]');
  // Dentro da janela modal, senão o Desfazer do aviso não recebe o clique.
  const a = $('avisos'); if (a) j.el.append(a);
  if (matchMedia('(pointer:fine)').matches) j.el.querySelector('[autofocus], .nova input')?.focus();
}
function desenharJanela() {
  if (!J || j.el.hasAttribute('data-travado')) return;
  const foco = j.el.contains(document.activeElement) ? document.activeElement : null;
  const qual = foco && ['data-a', 'data-v', 'data-m', 'name'].filter((k) => foco.hasAttribute(k)).map((k) => `[${k}="${CSS.escape(foco.getAttribute(k))}"]`).join('');
  const rolagem = j.meio.scrollTop, cursor = foco?.selectionStart;
  const { titulo, corpo, pe = '', classe = '', voltar, montar } = JANELAS[J.tipo]();
  j.el.classList.remove('media', 'grande');
  if (classe) j.el.classList.add(classe);
  j.el.querySelector('.voltar')?.remove();
  if (voltar) j.titulo.insertAdjacentHTML('beforebegin', ico('sub-volta', 'volta', tx('Voltar'), 'voltar'));
  j.titulo.textContent = titulo;
  j.meio.innerHTML = corpo;
  j.pe.innerHTML = J.sair ? peSair() : pe; j.pe.hidden = !j.pe.innerHTML;
  vestir(j.meio); montar?.();
  j.meio.scrollTop = rolagem;
  if (qual) {
    const alvo = j.el.querySelector(qual);
    alvo?.focus({ preventScroll: true });
    if (cursor != null && alvo?.setSelectionRange) alvo.setSelectionRange(cursor, cursor);
  }
  if (foco && !j.el.contains(document.activeElement)) j.el.querySelector('[data-fechar]').focus({ preventScroll: true });
}
// Enquanto grava, a janela não fecha nem aceita outro clique.
async function travando(botao, frase, fazer) {
  if (j.el.hasAttribute('data-travado')) return false;
  j.el.setAttribute('data-travado', '');
  J.falha = null;
  const outros = [...j.el.querySelectorAll('button, input, textarea, select')].filter((b) => b !== botao && !b.disabled);
  for (const b of outros) b.disabled = true;
  const soltar = () => { j.el.removeAttribute('data-travado'); for (const b of outros) b.disabled = false; };
  gravando++;
  try { const r = botao ? await ocupar(botao, frase, fazer) : await fazer(); soltar(); return r ?? true; }
  catch (e) { soltar(); if (J) { J.falha = e.message; J.sair = false; desenharJanela(); } else mostrarAviso(e.message, { ms: 8000 }); return false; }
  finally { gravando--; }
}

const chave = (a, v, ligada, nome) => `<button type="button" class="chave" role="switch" aria-checked="${ligada}" aria-label="${esc(nome)}" data-a="${a}" data-v="${esc(v)}"></button>`;
const paleta = (d) => {
  const desenho = figura(d.icone) ? d.icone : d.icone ? '' : desenhoDoNome(d.nome);
  return `<div class="paleta" role="radiogroup" aria-label="${esc(tx('Cor'))}">${CORES.map((c, i) => `<button type="button" class="cor" role="radio" aria-checked="${c === d.cor.toLowerCase()}" aria-label="${esc(tx`Cor ${i + 1}`)}" data-a="cor" data-v="${c}" data-cor="${c}"></button>`).join('')}<label class="outra-cor" title="${esc(tx('Outra cor'))}"><input type="color" data-m="cor" aria-label="${esc(tx('Outra cor'))}" value="${esc(d.cor.toLowerCase())}"></label></div>
  <div class="paleta icones" role="radiogroup" aria-label="${esc(tx('Ícone'))}">${[...Object.keys(DESENHOS), ...Object.keys(LOGOS)].map((k) => `<button type="button" role="radio" aria-checked="${k === desenho}" aria-label="${k}" data-a="icone" data-v="${k}">${figura(k)}</button>`).join('')}</div>
  <div class="imagem-acoes">${bt('imagem', `${svg(I.foto)}${esc(d.imagemSrc ? tx('Trocar a imagem') : tx('Usar uma imagem'))}`)}${d.imagemSrc ? bt('sem-imagem', esc(tx('Tirar imagem')), 'nu') : ''}<input type="file" data-imagem accept="image/png,image/jpeg,image/webp" hidden></div>`;
};
const cara = (d) => `<div class="cara" data-cor="${esc(d.cor)}">${emblema(d, '', d.imagemSrc)}<button type="button" class="trocar" data-a="trocar-cara" aria-expanded="${Boolean(d.trocando)}">${svg(I.troca)}${esc(d.trocando ? tx('Pronto') : tx('Trocar'))}</button></div>${d.trocando ? paleta(d) : ''}`;
const imagemAtual = () => (P.imagem ? `${urlProjeto(P.slug)}/imagem?v=${P.imagem.versao}` : null);
const campoTexto = (m, rotulo, valor, max, extra = '') => `<label class="campo"><span>${esc(rotulo)}</span><input type="text" data-m="${m}" name="${m}" value="${esc(valor)}" maxlength="${max}" autocomplete="off"${extra}></label>`;
const nomeSkill = (s) => s.titulo || s.nome;
const rascunhoDe = (p) => ({ nome: p.nome, descricao: p.descricao ?? '', icone: p.icone ?? '', cor: corDe(p), skills: [...p.skills ?? []], colaboradores: [...p.colaboradores ?? []], contaClaude: p.contaClaude ?? '' });
const CAMPOS = ['nome', 'descricao', 'icone', 'cor', 'skills', 'colaboradores', 'contaClaude'];
const foto = (r) => JSON.stringify(CAMPOS.map((c) => r[c]));
const linha = (a, desenho, nome, valor) => `<button type="button" class="lin" data-a="${a}">${desenho}<span>${esc(nome)}</span><small>${esc(valor)}</small>${svg(I.seta)}</button>`;
const nomePessoa = (p) => D.nomes?.[p] ?? p;

const JANELAS = {
  criar: () => ({ titulo: tx('Novo projeto'), corpo: `<form class="pilha-v" data-f="criar" id="f-criar" novalidate>${cara(J)}${campoTexto('nome', tx('Nome'), J.nome, 80, ' autofocus')}${falha()}</form>`, pe: `<button type="submit" form="f-criar" class="cf-bt cheio larga"${J.nome.trim() ? '' : ' disabled'}>${esc(tx('Criar projeto'))}</button>` }),
  editar: () => {
    const d = J;
    if (d.sub === 'skills') return { titulo: tx('Skills'), voltar: true, corpo: skills.length ? `<ul class="lista">${skills.map((s) => `<li><span class="t">${esc(nomeSkill(s))}</span>${chave('skill', s.nome, d.skills.includes(s.nome), nomeSkill(s))}</li>`).join('')}</ul>` : `<p>${esc(tx('Nenhuma skill cadastrada.'))}</p>` };
    if (d.sub === 'pessoas') return { titulo: tx('Pessoas'), voltar: true, corpo: `<ul class="lista">${D.pessoas.map((p) => `<li><span class="t">${esc(nomePessoa(p))}</span>${chave('pessoa', p, d.colaboradores.includes(p), nomePessoa(p))}</li>`).join('')}</ul>` };
    const contas = D.contasClaude?.contas ?? [];
    const escolhidas = d.skills.length, gente = d.colaboradores.length;
    return {
      titulo: tx('Editar projeto'),
      corpo: `<form class="pilha-v" data-f="editar" id="f-editar" novalidate>${cara(d)}${campoTexto('nome', tx('Nome'), d.nome, 80)}${campoTexto('descricao', tx('Em uma frase'), d.descricao, 300, ` placeholder="${esc(tx('Os agentes usam para achar o projeto certo'))}"`)}
      <div class="linhas">${linha('sub-skills', svg(I.brilho), tx('Skills'), escolhidas ? String(escolhidas) : tx('Nenhuma'))}
      ${contas.length > 1 ? `<label class="lin escolhe">${pastilhaDaConta({ toolkit: 'claude' })}<span>${esc(tx('Conta do Claude'))}</span><small>${esc(d.contaClaude ? nomeDoLogin(d.contaClaude) : tx('Sem padrão'))}</small>${svg(I.seta)}<select data-m="contaClaude" aria-label="${esc(tx('Conta do Claude'))}"><option value="">${esc(tx('Sem padrão'))}</option>${contas.map((c) => `<option value="${esc(c.nome)}"${c.nome === d.contaClaude ? ' selected' : ''}>${esc(nomeDoLogin(c.nome))}</option>`).join('')}</select></label>` : ''}
      ${D.pessoas?.length ? linha('sub-pessoas', svg('<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m3 9v-2a6 6 0 0 0-3-5"/>'), tx('Pessoas'), gente ? d.colaboradores.map(nomePessoa).join(', ') : tx('Só o dono')) : ''}</div>${falha()}</form>`,
      pe: `${bt('arquivar', esc(tx('Arquivar projeto')), 'ruim')}<span class="vao"></span><button type="submit" form="f-editar" class="cf-bt cheio">${esc(tx('Salvar'))}</button>`,
    };
  },
  arquivar: () => {
    const n = rotinas.length, col = P.colaboradores ?? [];
    return {
      titulo: tx`Arquivar ${P.nome}?`,
      corpo: `<p>${esc(tx('Ele sai da lista e os agentes param de ver. Nada é apagado.'))}</p>${n ? `<p>${esc(n === 1 ? tx('A rotina deste projeto para de funcionar: apague-a em Rotinas.') : tx`As ${n} rotinas deste projeto param de funcionar: apague-as em Rotinas.`)}</p>` : ''}${col.length ? `<p>${esc(tx`Quem já via continua lendo a pasta arquivada: ${col.map(nomePessoa).join(', ')}.`)}</p>` : ''}`,
      pe: `${bt('fechar', esc(tx('Cancelar')), 'larga')}${bt('arquivar-sim', esc(tx('Arquivar')), 'risco larga')}`,
    };
  },
  texto: () => {
    const titulo = J.casa ? tx('Regras da casa') : tx('Instruções');
    if (J.sugestao != null) return { titulo, classe: 'grande', corpo: `<section class="sugestao"><h3>${esc(tx('Sugestão da IA'))}</h3><div class="texto" tabindex="0" role="region" aria-label="${esc(tx('Texto sugerido'))}">${esc(J.sugestao)}</div></section>`, pe: `<span class="vao"></span>${bt('descartar', esc(tx('Descartar')))}${bt('usar', esc(tx('Usar este texto')), 'cheio')}` };
    const perto = J.texto.length > MAX_INSTR * 0.9;
    return {
      titulo, classe: 'grande',
      corpo: `${J.casa ? pedidos().map(pedidoHtml).join('') : ''}<textarea class="escrever" data-m="texto" aria-label="${esc(titulo)}" autofocus${J.casa ? '' : ` maxlength="${MAX_INSTR}"`} placeholder="${esc(J.casa ? tx('Uma regra por linha. Vale em todos os projetos, para todos os agentes.') : tx('O que é este projeto, como você gosta do resultado e o que sempre perguntar antes.'))}">${esc(J.texto)}</textarea>${perto && !J.casa ? `<p class="contador">${J.texto.length.toLocaleString(locale)} / ${MAX_INSTR.toLocaleString(locale)}</p>` : ''}${J.aviso ? `<p class="contador" role="status">${esc(J.aviso)} ${J.anterior != null ? bt('desfazer-ia', esc(tx('Desfazer')), 'nu') : ''}</p>` : ''}${falha()}`,
      pe: `${bt('melhorar', `${svg(I.brilho)}${esc(tx('Melhorar com IA'))}`, 'nu')}<span class="vao"></span>${bt('salvar-texto', esc(tx('Salvar')), 'cheio', J.texto === J.antes ? ' disabled' : '')}`,
    };
  },
  pendencias: () => ({
    titulo: tx('Pendências'), classe: 'media',
    corpo: `<form class="nova" data-f="pendencia"><span class="entrada"><input type="text" name="t" autocomplete="off" maxlength="500" value="${esc(J.entrada ?? '')}" placeholder="${esc(tx('Enviar o contrato até sexta'))}" aria-label="${esc(tx('Nova pendência'))}"><span data-calendario></span></span><button type="submit" class="cf-bt cheio">${esc(tx('Anotar'))}</button></form>${falha()}<ul class="lista">${pendencias().map((f) => `<li><button type="button" class="bola" data-a="resolver" data-v="${esc(chaveFato(f))}" aria-label="${esc(tx`Resolver: ${f.texto}`)}">${svg(I.certo)}</button><span class="t">${esc(f.texto)}${f.tipo === 'prazo' || fonte(f) ? `<small>${[f.tipo === 'prazo' ? esc(tx('Prazo')) : '', fonte(f)].filter(Boolean).join(' · ')}</small>` : ''}</span>${!f.conferido && f.fonte !== 'você' ? bt('conferir', esc(tx('Conferir')), 'nu', ` data-v="${esc(chaveFato(f))}"`) : ''}${quandoHtml(f)}${f.ate ? ico('adiar', 'adiar', tx`Adiar 1 semana: ${f.texto}`, '', ` data-v="${esc(chaveFato(f))}"`) : ''}${ico('apagar', 'lixo', tx`Apagar: ${f.texto}`, '', ` data-v="${esc(chaveFato(f))}"`)}</li>`).join('')}</ul>`,
    montar: () => {
      const onde = j.meio.querySelector('[data-calendario]'), { botao, cal } = J.calendario ??= seletorData();
      botao.setAttribute('aria-label', tx('Escolher data'));
      const marcar = () => { botao.classList.toggle('cheia', Boolean(botao.value)); botao.closest('.entrada')?.classList.toggle('com-data', Boolean(botao.value)); };
      if (!botao.querySelector('svg')) { botao.insertAdjacentHTML('afterbegin', svg(I.calendario)); botao.addEventListener('input', marcar); }
      onde.replaceWith(botao); botao.after(cal); marcar();
    },
  }),
  memoria: () => {
    const c = M.cliente, tipo = J.tipoFato ?? adivinhar(J.entrada ?? ''), tipos = ['decisão', 'responsável', 'etapa', ...(c ? ['contato', 'contrato'] : [])];
    const item = (f) => `<li>${svg(I.fato)}<span class="t">${esc(comRotulo(f))}${fonte(f) ? `<small>${fonte(f)}</small>` : ''}</span>${!f.conferido && f.fonte !== 'você' ? bt('conferir', esc(tx('Conferir')), 'nu', ` data-v="${esc(chaveFato(f))}"`) : ''}${ico('apagar', 'lixo', tx`Esquecer: ${f.texto}`, '', ` data-v="${esc(chaveFato(f))}"`)}</li>`;
    const meus = fatos().filter((f) => !f.caminho.startsWith('Spaces/')), dele = fatos().filter((f) => f.caminho.startsWith('Spaces/')), velhos = antigos();
    return {
      titulo: tx('Memória'), classe: 'media',
      corpo: `<form class="nova" data-f="fato"><input type="text" name="t" autocomplete="off" maxlength="500" value="${esc(J.entrada ?? '')}" placeholder="${esc(EXEMPLO[J.tipoFato] ?? tx('O domínio vence em março'))}" aria-label="${esc(tx('Guardar um fato'))}"><button type="submit" class="cf-bt cheio">${esc(tx('Guardar'))}</button></form>
      <div class="tipos" role="radiogroup" aria-label="${esc(tx('Tipo'))}"${J.entrada ? '' : ' hidden'}>${tipos.map((t) => `<button type="button" role="radio" aria-checked="${t === tipo}" data-a="tipo" data-v="${t}">${esc(ROT[t])}</button>`).join('')}</div>
      ${tipo === 'contrato' && c ? `<div class="anexo">${bt('anexar', esc(J.anexo ? J.anexo.name : tx('Anexar o contrato')))}${J.anexo ? ico('desanexar', 'x', tx('Tirar')) : ''}<input type="file" data-anexo hidden accept="${EXT.map((e) => `.${e}`).join(',')}"></div>` : ''}
      ${falha()}${pedidos().map(pedidoHtml).join('')}<ul class="lista">${meus.map(item).join('')}</ul>${dele.length ? `<h3>${esc(tx`Do cliente ${c.nome}`)}</h3><ul class="lista">${dele.map(item).join('')}</ul>` : ''}
      ${velhos.length ? `<button type="button" class="antigos" data-a="antigos" aria-expanded="${Boolean(J.antigos)}">${esc(J.antigos ? tx('Esconder o que já mudou') : tx`Ver o que já mudou (${velhos.length})`)}</button>${J.antigos ? `<ul class="lista">${velhos.map((f) => `<li>${svg(I.fato)}<span class="t feita">${esc(comRotulo(f))}</span><small>${esc(curta(f.substituido || f.data))}</small></li>`).join('')}</ul>` : ''}` : ''}`,
    };
  },
  arquivos: () => ({
    titulo: tx('Arquivos'), classe: 'media',
    corpo: `<button type="button" class="pouso" data-a="escolher-arquivo">${svg(I.soltar)}${esc(tx('Soltar aqui ou escolher'))}</button><input type="file" data-arquivos multiple hidden accept="${EXT.map((e) => `.${e}`).join(',')}" aria-label="${esc(tx('Enviar arquivo'))}">${falha()}
    ${(J.enviando ?? []).map((n) => `<div class="enviando" role="status">${anelHtml(24)}<span>${esc(tx`Enviando ${n}…`)}</span></div>`).join('')}
    <ul class="lista">${P.arquivos.filter((a) => !escondidos.has(`arquivo:${a.nome}`)).map((a) => `<li>${folha(a.nome)}<a class="t" href="${urlProjeto(P.slug)}/arquivo/${encodeURIComponent(a.nome)}" download="${esc(a.nome)}" title="${esc(tx`Baixar ${a.nome}`)}">${esc(a.nome)}</a><small>${tamanho(a.tamanho)}</small>${ico('apagar-arquivo', 'lixo', tx`Apagar: ${a.nome}`, '', ` data-v="${esc(a.nome)}"`)}</li>`).join('')}</ul>`,
  }),
  conversas: () => {
    const l = conversas?.lista;
    const corpo = !conversas ? `<div class="enviando" role="status">${anelHtml(24)}<span>${esc(tx('Carregando'))}</span></div>`
      : conversas.erro ? `<div class="deu-errado"><p role="alert">${esc(conversas.erro)}</p>${bt('reler-conversas', esc(tx('Tentar de novo')))}</div>`
        : l.length ? `<ul class="lista">${l.map((c) => {
          const a = agentes().find((x) => x.id === (c.agente ?? 'revy'));
          const link = `/conversa?${new URLSearchParams({ ...(c.agente && c.agente !== 'revy' && { agente: c.agente }), abrir: c.id })}`;
          return `<li><a class="toda" href="${esc(link)}">${rosto(a ?? { personagem: 'revy' }, 36)}<span class="t">${esc(c.titulo || tx('Conversa'))}</span>${c.quando ? `<time>${esc(quando(new Date(c.quando).toLocaleDateString('en-CA')))}</time>` : ''}</a></li>`;
        }).join('')}</ul>` : `<p>${esc(tx('Nenhuma conversa ainda.'))}</p>`;
    return { titulo: tx('Conversas'), classe: 'media', corpo, pe: acesso && acesso !== 'sem' ? bt('comquem', `${svg(I.mais)}${esc(tx('Nova conversa'))}`, 'cheio larga') : `<a class="cf-bt cheio larga" data-a="conversar" href="${esc(urlConversa(null))}">${svg(I.mais)}${esc(tx('Nova conversa'))}</a>` };
  },
  comquem: () => ({
    titulo: tx('Conversar com quem?'), classe: 'media',
    corpo: quemVe(P.slug).length ? `<div class="elenco">${quemVe(P.slug).map((a) => `<a class="ag tom-${personagem(a)}" data-a="conversar" href="${esc(urlConversa(a))}"><img class="b" src="/personagens/${personagem(a)}.png" alt=""><b>${esc(a.nome)}</b></a>`).join('')}</div>` : `<p>${esc(tx('Nenhum agente vê este projeto. Mude em Quem pode ver.'))}</p>`,
  }),
};
// "até 5/10" é prazo; um dia solto no fim ("até sexta", "amanhã") dá a data de uma pendência.
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export function pendenciaDoTexto(texto, hoje = new Date()) {
  const t = texto.trim(), exata = dataDoTexto(t, hoje);
  if (exata) return { tipo: 'prazo', ate: exata, texto: t.replace(/\s*\baté\s+\d{1,2}\/\d{1,2}(?!\d)/i, '').trim() || t };
  const m = /\s+(?:(?:até|para|no|na)\s+)?(hoje|amanhã|amanha|domingo|segunda|terça|terca|quarta|quinta|sexta|sábado|sabado)(?:-feira)?$/i.exec(t);
  if (!m) return { tipo: 'pendência', texto: t };
  const palavra = m[1].toLowerCase().replace('amanha', 'amanhã').replace('terca', 'terça').replace('sabado', 'sábado');
  const n = palavra === 'hoje' ? 0 : palavra === 'amanhã' ? 1 : (DIAS.indexOf(palavra) - hoje.getDay() + 7) % 7 || 7;
  const d = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + n);
  return { tipo: 'pendência', ate: d.toLocaleDateString('en-CA'), texto: t.slice(0, m.index).trim() };
}
const adivinhar = (t) => (M?.cliente && /@|\(\d{2}\)|\bcontato\b|telefone/i.test(t) ? 'contato' : M?.cliente && /\bcontrato\b/i.test(t) ? 'contrato' : 'decisão');

const ler64 = (arquivo) => new Promise((ok, falhou) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => falhou(new Error(tx('Não foi possível ler o arquivo.'))); r.readAsDataURL(arquivo); });
function recusaArquivo(a) {
  const ext = a.name.includes('.') ? a.name.split('.').pop().toLowerCase() : '';
  if (!EXT.includes(ext)) return tx`Formato .${ext || '?'} não aceito. Use ${EXT.join(', ')}.`;
  return a.size > MAX ? tx('Arquivo acima de 20 MB.') : null;
}
async function enviarArquivos(lista) {
  const slug = P.slug, l = [...lista];
  if (!l.length) return;
  if (J?.tipo !== 'arquivos') abrirJanela('arquivos');
  const erros = [];
  J.falha = null;
  J.enviando = [...J.enviando ?? [], ...l.map((a) => a.name)];
  desenharJanela();
  const tirar = (nome) => { if (J?.enviando) { const i = J.enviando.indexOf(nome); if (i >= 0) J.enviando.splice(i, 1); } };
  gravando++;
  for (const a of l) {
    const ruim = recusaArquivo(a);
    try {
      if (ruim) throw new Error(ruim);
      await post('/api/projetos/arquivo', { slug, nome: a.name, base64: await ler64(a) }, { ms: 120000 });
      if (V.slug === slug) P = await pedir(urlProjeto(slug));
    } catch (e) { erros.push(`${a.name}: ${e.message}`); }
    tirar(a.name);
    desenhar();
    if (J?.tipo === 'arquivos') { J.falha = erros.join(' ') || null; desenharJanela(); }
  }
  gravando--;
  if (!erros.length) mostrarAviso(l.length === 1 ? tx('Arquivo enviado.') : tx('Arquivos enviados.'));
  else if (J?.tipo !== 'arquivos') mostrarAviso(erros.join(' '), { ms: 8000 });
}

// A imagem do projeto: num projeto que já existe vale na hora; num novo vai junto com o Criar.
async function escolherImagem(a, botao) {
  if (!a) return;
  const ruim = !TIPOS_IMAGEM.includes(a.type) ? tx('Use uma imagem png, jpg ou webp.') : a.size > MAX_IMAGEM ? tx('Imagem acima de 2 MB. Reduza e tente de novo.') : null;
  if (ruim) { J.falha = ruim; desenharJanela(); return; }
  if (J.tipo === 'criar') { J.imagem = a; J.imagemSrc = URL.createObjectURL(a); J.falha = null; desenharJanela(); return; }
  const slug = P.slug;
  if (!await travando(botao, tx('Enviando'), async () => { await post('/api/projetos/imagem', { slug, base64: await ler64(a) }, { ms: 60000 }); P = await pedir(urlProjeto(slug)); })) return;
  J.imagemSrc = imagemAtual(); desenharJanela(); desenhar();
  mostrarAviso(tx('Imagem do projeto salva.'));
}

async function criar(botao) {
  const nome = J.nome.trim();
  if (!nome) return;
  if (projetos().some((p) => p.nome.toLowerCase() === nome.toLowerCase())) { J.falha = tx('Já existe um projeto com esse nome.'); desenharJanela(); return; }
  const { icone, cor, imagem } = J;
  let slug = null, semImagem = null;
  if (!await travando(botao, tx('Criando'), async () => {
    ({ slug } = await post('/api/projetos/criar', { nome, descricao: '', icone: icone || desenhoDoNome(nome), cor, colaboradores: [], skills: [], instrucoes: '' }));
    // O projeto já existe: se a imagem falhar, ele fica sem ela e o aviso diz o porquê.
    if (imagem) try { await post('/api/projetos/imagem', { slug, base64: await ler64(imagem) }, { ms: 60000 }); } catch (e) { semImagem = e.message; }
    await lerLista().catch(() => {});
  })) return;
  nasceu = slug;
  fecharJanela();
  await ir(slug);
  mostrarAviso(semImagem ? tx`O projeto foi criado, mas a imagem não: ${semImagem}` : tx('Projeto criado.'), semImagem ? { ms: 8000 } : {});
}
async function salvarProjeto(botao) {
  if (!J.nome.trim()) { J.falha = tx('Escreva o nome.'); desenharJanela(); return; }
  const slug = P.slug, r = J;
  const corpo = { slug, nome: r.nome.trim(), descricao: r.descricao.trim(), icone: r.icone, cor: r.cor, colaboradores: r.colaboradores, skills: r.skills, ...(D.contasClaude && { contaClaude: r.contaClaude || null }) };
  if (!await travando(botao, tx('Salvando'), async () => { await post('/api/projetos/salvar', corpo); P = await pedir(urlProjeto(slug)); await lerLista().catch(() => {}); })) return;
  fecharJanela(); desenhar(); mostrarAviso(tx('Salvo'));
}
function arquivar() {
  const { slug, nome } = P;
  J.sair = false; J.sujo = null;
  fecharJanela();
  escondidos.add(`projeto:${slug}`);
  ir(null);
  mostrarAviso(tx`${nome} arquivado.`, {
    ms: 5000, focar: true, acao: { texto: tx('Desfazer'), fazer: () => { escondidos.delete(`projeto:${slug}`); desenhar(); } },
    aoSumir: async () => {
      gravando++;
      try { await post('/api/projetos/remover', { slug }, { keepalive: true }); if (D) D.projetos = D.projetos.filter((p) => p.slug !== slug); }
      catch (e) { mostrarAviso(e.message, { ms: 8000 }); }
      gravando--; escondidos.delete(`projeto:${slug}`); desenhar();
    },
  });
}

async function salvarTexto(botao) {
  const texto = J.texto;
  if (!J.casa) {
    const slug = P.slug;
    if (!await travando(botao, tx('Salvando'), async () => { await post('/api/projetos/salvar', { slug, instrucoes: texto.trim() }); P = await pedir(urlProjeto(slug)); })) return;
    fecharJanela(); desenhar(); mostrarAviso(tx('Salvo'));
    return;
  }
  // As regras da casa são linhas da memória: o que saiu do texto é apagado, o que entrou é guardado.
  const linhas = texto.split('\n').map((l) => l.trim()).filter(Boolean), tinha = regras();
  if (linhas.some((l) => l.length > 500)) { J.falha = tx('Cada regra vai até 500 caracteres.'); desenharJanela(); return; }
  if (!await travando(botao, tx('Salvando'), async () => {
    try {
      for (const f of tinha.filter((f) => !linhas.includes(f.texto))) await post('/api/projetos/fato-acao', { slug: CASA, caminho: f.caminho, linha: f.linha, acao: 'apagar' });
      for (const l of new Set(linhas.filter((l) => !tinha.some((f) => f.texto === l)))) await post('/api/projetos/fato', { slug: CASA, tipo: 'regra', texto: l });
    } finally { M = await pedir(`${urlProjeto(CASA)}/memoria`).catch(() => M); }
  })) return;
  fecharJanela(); mostrarAviso(tx('Salvo'));
}
const regras = () => vivos(M?.fatos).filter((f) => f.tipo === 'regra' || f.tipo === 'nota');
async function abrirCasa(botao) {
  const abrir = async () => {
    const m = await pedir(`${urlProjeto(CASA)}/memoria`);
    V = { slug: CASA }; M = m;
    const texto = regras().map((f) => f.texto).join('\n');
    abrirJanela('texto', { casa: true, texto, antes: texto, sujo: () => J.texto !== J.antes });
    j.el.addEventListener('close', () => { V = { slug: null }; M = null; lerLista().then(desenhar, () => {}); }, { once: true });
  };
  try { if (botao) await ocupar(botao, '', abrir); else await abrir(); }
  catch (e) { mostrarAviso(e.message, { ms: 8000 }); }
}

async function guardarFato(botao) {
  const slug = P.slug, pend = J.tipo === 'pendencias', entrada = (J.entrada ?? '').trim();
  if (!entrada && !J.anexo) return;
  let fato;
  if (pend) {
    fato = pendenciaDoTexto(entrada);
    const escolhida = J.calendario?.botao.value;
    if (escolhida) fato.ate = escolhida;
  } else fato = { tipo: J.tipoFato ?? adivinhar(entrada), texto: entrada };
  const anexo = !pend && fato.tipo === 'contrato' ? J.anexo : null;
  if (!await travando(botao, '', async () => {
    if (anexo) {
      const ruim = recusaArquivo(anexo); if (ruim) throw new Error(ruim);
      // Se o arquivo subiu e o fato falhou, tentar de novo não reenvia (daria "já existe").
      if (J.subiu?.de !== anexo) J.subiu = { de: anexo, nome: (await post('/api/projetos/arquivo', { slug, nome: anexo.name, base64: await ler64(anexo) }, { ms: 120000 })).nome };
      fato.texto = fato.texto ? `${fato.texto} (arquivo: ${J.subiu.nome})` : tx`Contrato: ${J.subiu.nome}`;
    }
    await post('/api/projetos/fato', { slug, ...fato });
    const r = await lerProjeto(slug); P = r.p; M = r.m;
  })) return;
  J.entrada = ''; J.tipoFato = null; J.anexo = null; J.calendario = null;
  desenhar(); desenharJanela();
  j.el.querySelector('.nova input')?.focus();
}
const acharFato = (chaveDele) => todosFatos().find((f) => chaveFato(f) === chaveDele);
const agirNoFato = (f, acao, extra) => post('/api/projetos/fato-acao', { slug: V.slug, caminho: f.caminho, linha: f.linha, acao }, extra);
function apagarOuResolver(chaveDele, acao) {
  const f = acharFato(chaveDele), slug = V.slug;
  if (!f) return;
  const texto = acao === 'apagar' ? (COM_DATA.includes(f.tipo) ? tx('Apagado') : tx('Esquecido')) : f.tipo === 'prazo' ? tx('Prazo entregue') : tx('Resolvida');
  adiar(chaveDele, texto, () => post('/api/projetos/fato-acao', { slug, caminho: f.caminho, linha: f.linha, acao }, { keepalive: true }));
}
// Conferir, adiar, guardar e recusar gravam na hora, com o botão esperando.
async function gravarNaHora(botao, fazer, certo) {
  const rodar = async () => { try { await fazer(); } finally { await recarregarSemErro(); } };
  if (j.el.open) { if (!await travando(botao, '', rodar)) return; desenharJanela(); }
  else { gravando++; try { await ocupar(botao, '', rodar); } catch (e) { mostrarAviso(e.message, { ms: 8000 }); gravando--; return; } gravando--; }
  desenhado = ''; desenhar();
  mostrarAviso(certo);
}
async function recarregarSemErro() {
  if (V.slug === CASA) { M = await pedir(`${urlProjeto(CASA)}/memoria`).catch(() => M); return; }
  try { const r = await lerProjeto(V.slug); P = r.p; M = r.m; } catch { /* fica o que está na tela */ }
}

async function melhorar(botao) {
  const texto = J.texto;
  J.aviso = null; J.anterior = null;
  if (!texto.trim()) { J.falha = tx('Escreva as instruções primeiro; a IA melhora o que já está ali.'); desenharJanela(); j.el.querySelector('textarea').focus(); return; }
  let r;
  if (!await travando(botao, tx('Melhorando…'), async () => { r = await post('/api/projetos/melhorar', { texto }, { ms: 90000 }); })) return;
  if (r.texto.trim() === texto.trim()) J.aviso = tx('A IA não sugeriu mudanças.'); else J.sugestao = r.texto;
  desenharJanela();
  j.el.querySelector('.sugestao .texto')?.focus();
}

// A Nova conversa troca de página: o anel diz que o clique valeu e o segundo clique não repete.
function indo(link) {
  if (link.getAttribute('aria-busy') === 'true') return false;
  link.setAttribute('aria-busy', 'true');
  setTimeout(() => { if (link.getAttribute('aria-busy') !== 'true') return; const s = link.querySelector('svg:not(.anel)'); if (s) s.outerHTML = anelHtml(20); else link.insertAdjacentHTML('beforeend', anelHtml(24)); }, 150);
  return true;
}
addEventListener('pageshow', (e) => { if (e.persisted) { desenhado = ''; desenhar(); if (j.el.open) fecharJanela(); } });

const FAZER = {
  abrir: (b) => { nasceu = null; ir(b.dataset.v); },
  voltar: () => { nasceu = null; ir(null); },
  reler: () => (V.slug ? irProjeto(V.slug) : irLista()),
  criar: () => {
    const usadas = new Set(projetos().map((p) => p.cor?.toLowerCase())), livres = CORES.filter((c) => !usadas.has(c)), de = livres.length ? livres : CORES;
    abrirJanela('criar', { nome: '', icone: '', cor: de[Math.floor(Math.random() * de.length)] });
  },
  casa: (b) => abrirCasa(b),
  editar: () => {
    const r = rascunhoDe(P), antes = foto(r);
    abrirJanela('editar', { ...r, imagemSrc: imagemAtual(), sujo: () => foto(J) !== antes });
  },
  instrucoes: () => abrirJanela('texto', { texto: P.instrucoes, antes: P.instrucoes, sujo: () => J.texto !== J.antes }),
  pendencias: () => abrirJanela('pendencias'),
  memoria: () => abrirJanela('memoria'),
  arquivos: () => abrirJanela('arquivos'),
  conversas: () => { abrirJanela('conversas'); if (conversas?.erro) { lerConversas(P.slug); desenharJanela(); } },
  'reler-conversas': () => { lerConversas(P.slug); desenharJanela(); },
  comquem: () => abrirJanela('comquem'),
  acesso: () => janelasAcesso.quemVe(P.slug, acesso),
  fechar: () => { if (antesDeFechar()) fecharJanela(); },
  'fechar-mesmo': () => fecharJanela(),
  ficar: () => { J.sair = false; desenharJanela(); j.el.querySelector('textarea, input[type=text]')?.focus(); },
  'trocar-cara': () => { J.trocando = !J.trocando; desenharJanela(); },
  cor: (b) => { J.cor = b.dataset.v; desenharJanela(); j.el.querySelector('.cara .emb')?.classList.add('pula'); },
  icone: (b) => { J.icone = b.dataset.v; J.meu = true; desenharJanela(); j.el.querySelector('.cara .emb')?.classList.add('pula'); },
  imagem: () => j.el.querySelector('[data-imagem]').click(),
  'sem-imagem': async (b) => {
    if (J.tipo === 'criar') { J.imagem = null; J.imagemSrc = null; desenharJanela(); return; }
    const slug = P.slug;
    if (!await travando(b, '', async () => { await post('/api/projetos/remover-imagem', { slug }); P = await pedir(urlProjeto(slug)); })) return;
    J.imagemSrc = null; desenharJanela(); desenhar(); mostrarAviso(tx('Imagem tirada.'));
  },
  'sub-skills': () => { J.sub = 'skills'; desenharJanela(); j.el.querySelector('.voltar').focus(); },
  'sub-pessoas': () => { J.sub = 'pessoas'; desenharJanela(); j.el.querySelector('.voltar').focus(); },
  'sub-volta': () => { const de = J.sub; J.sub = null; desenharJanela(); j.el.querySelector(`[data-a=sub-${de}]`)?.focus(); },
  skill: (b) => { const v = b.dataset.v; J.skills = J.skills.includes(v) ? J.skills.filter((x) => x !== v) : [...J.skills, v]; desenharJanela(); },
  pessoa: (b) => { const v = b.dataset.v; J.colaboradores = J.colaboradores.includes(v) ? J.colaboradores.filter((x) => x !== v) : [...J.colaboradores, v]; desenharJanela(); },
  arquivar: () => { J = { tipo: 'arquivar', sujo: null }; desenharJanela(); j.el.querySelector('[data-a=fechar]').focus(); },
  'arquivar-sim': () => arquivar(),
  'salvar-texto': (b) => salvarTexto(b),
  melhorar: (b) => melhorar(b),
  usar: () => { J.anterior = J.texto; J.texto = J.sugestao; J.sugestao = null; J.aviso = tx('Texto trocado. Salve para gravar.'); desenharJanela(); j.el.querySelector('textarea').focus(); },
  descartar: () => { J.sugestao = null; J.aviso = tx('Sugestão descartada. O texto continua o seu.'); desenharJanela(); j.el.querySelector('[data-a=melhorar]').focus(); },
  'desfazer-ia': () => { J.texto = J.anterior; J.anterior = null; J.aviso = tx('Voltou o texto de antes.'); desenharJanela(); j.el.querySelector('textarea').focus(); },
  resolver: (b) => apagarOuResolver(b.dataset.v, 'resolver'),
  apagar: (b) => apagarOuResolver(b.dataset.v, 'apagar'),
  conferir: (b) => { const f = acharFato(b.dataset.v); if (f) gravarNaHora(b, () => agirNoFato(f, 'conferir'), tx('Conferido.')); },
  adiar: (b) => { const f = acharFato(b.dataset.v); if (f) gravarNaHora(b, () => agirNoFato(f, 'adiar'), tx('Adiado em uma semana.')); },
  guardar: (b) => gravarNaHora(b, () => post('/api/fila/aprovar', { id: idDoPedido(b.dataset.v) }), tx('Guardado na memória.')),
  recusar: (b) => gravarNaHora(b, () => post('/api/fila/recusar', { id: idDoPedido(b.dataset.v) }), tx('Recusado.')),
  tipo: (b) => { J.tipoFato = b.dataset.v; desenharJanela(); },
  antigos: () => { J.antigos = !J.antigos; desenharJanela(); },
  anexar: () => j.el.querySelector('[data-anexo]').click(),
  desanexar: () => { J.anexo = null; desenharJanela(); j.el.querySelector('[data-a=anexar]').focus(); },
  'escolher-arquivo': () => j.el.querySelector('[data-arquivos]').click(),
  'apagar-arquivo': (b) => {
    const nome = b.dataset.v, slug = P.slug;
    adiar(`arquivo:${nome}`, tx('Arquivo removido.'), () => post('/api/projetos/remover-arquivo', { slug, nome }, { keepalive: true }));
  },
};
const idDoPedido = (v) => pedidos().find((x) => String(x.propostaId) === v)?.propostaId;

document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-a]');
  if (!b || b.disabled || !(main.contains(b) || j.el.contains(b))) return;
  if (b.dataset.a === 'conversar') { if (!ev.ctrlKey && !ev.metaKey && !indo(b)) ev.preventDefault(); return; }
  FAZER[b.dataset.a]?.(b);
});
document.addEventListener('submit', (ev) => {
  const f = ev.target.closest('[data-f]');
  if (!f) return;
  ev.preventDefault();
  if (j.el.hasAttribute('data-travado')) return;
  const botao = j.el.querySelector(f.id ? `[form="${f.id}"]` : `[data-f="${f.dataset.f}"] [type=submit]`);
  if (f.dataset.f === 'criar') criar(botao);
  else if (f.dataset.f === 'editar') salvarProjeto(botao);
  else guardarFato(botao);
});
j.el.addEventListener('input', (ev) => {
  if (!J) return;
  const campo = ev.target;
  if (campo.name === 't') {
    const antes = Boolean(J.entrada), tipoAntes = J.tipoFato ?? adivinhar(J.entrada ?? '');
    J.entrada = campo.value;
    if (J.tipo === 'memoria' && (antes !== Boolean(J.entrada) || tipoAntes !== (J.tipoFato ?? adivinhar(J.entrada)))) desenharJanela();
    return;
  }
  const m = campo.dataset.m;
  if (!m) return;
  const antes = J[m];
  J[m] = campo.value; J.falha = null;
  if (m === 'contaClaude' || m === 'cor') { desenharJanela(); return; }
  if (m === 'nome' && (J.tipo === 'criar' || J.tipo === 'editar')) {
    j.el.querySelector('.cara .emb').innerHTML = miolo(J, J.imagemSrc);
    const botao = j.el.querySelector('[form=f-criar]');
    if (botao) botao.disabled = !J.nome.trim();
    const erro = j.el.querySelector('.cf-d-meio .falha'); if (erro) erro.hidden = true;
  }
  if (J.tipo === 'texto') {
    if ((antes === J.antes) !== (J.texto === J.antes)) j.el.querySelector('[data-a=salvar-texto]').disabled = J.texto === J.antes;
    if (J.texto.length > MAX_INSTR * 0.9) desenharJanela();
  }
});
j.el.addEventListener('change', (ev) => {
  const campo = ev.target;
  if (campo.matches('[data-imagem]')) { const a = campo.files[0]; campo.value = ''; escolherImagem(a, j.el.querySelector('[data-a=imagem]')); }
  else if (campo.matches('[data-arquivos]')) { const l = [...campo.files]; campo.value = ''; enviarArquivos(l); }
  else if (campo.matches('[data-anexo]')) { const a = campo.files[0]; campo.value = ''; const ruim = a && recusaArquivo(a); J.falha = ruim || null; J.anexo = ruim ? null : a; desenharJanela(); }
});
// Arquivo solto em cima do quadro Arquivos ou da área da janela; imagem solta em cima da cara do projeto.
for (const tipo of ['dragover', 'dragleave', 'drop']) document.addEventListener(tipo, (ev) => {
  const q = ev.target.closest?.('[data-quadro="arquivos"], .pouso, .cara');
  if (!q || !P || !ev.dataTransfer?.types?.includes('Files')) return;
  ev.preventDefault();
  q.classList.toggle('solta', tipo === 'dragover');
  if (tipo !== 'drop') return;
  if (q.classList.contains('cara')) escolherImagem(ev.dataTransfer.files[0], j.el.querySelector('.cara .trocar'));
  else enviarArquivos(ev.dataTransfer.files);
});
addEventListener('popstate', () => {
  if (j.el.open) { if (J) { J.sair = false; J.sujo = null; } fecharJanela(); }
  const slug = new URLSearchParams(location.search).get('projeto');
  if (slug && slug !== CASA) irProjeto(slug); else irLista();
});
const ocupado = () => gravando > 0 || sujo() || j.el.open || janelasAcesso.el.open;
window.painelOcupado = ocupado;
if (!window.revyApp) addEventListener('beforeunload', (ev) => { if (sujo() || j.el.hasAttribute('data-travado')) ev.preventDefault(); });

pedir('/api/skills/lista').then((r) => { skills = r.skills ?? []; if (J?.tipo === 'editar') desenharJanela(); }, () => {});
const inicial = new URLSearchParams(location.search).get('projeto');
if (inicial && inicial !== CASA) irProjeto(inicial);
else irLista().then(() => { if (inicial === CASA && D?.memoria) abrirCasa(); });
