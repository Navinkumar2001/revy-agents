// Tela Configurar (/agente?id=): o formulário de agente-form.mjs, as rotinas do agente e o Apagar.
import { montarFormulario } from '/agente-form.mjs';
import { avatarHtml, ajustarAvatares, escapar } from '/personagens.mjs';
import { marcaFonte } from '/galaxia.mjs';
import { nomeDaConta } from '/nomes-contas.mjs';
import { pegar, pegarGuardado, enviar } from '/agente-api.mjs';
import { csrfDaRede } from '/pegar-rapido.mjs';
import { montarEsteira } from '/esteira-config.mjs';
import { montarProspeccao } from '/prospeccao-config.mjs';
import { mostrarAviso } from '/toast.mjs';
import { acaoComEtapas, esperarTela } from '/espera.mjs';
import { montarCanaisRevy } from '/canais-revy.mjs';

const raiz = document.getElementById('config');
const id = new URLSearchParams(location.search).get('id') ?? '';
// Toda leitura da página sai já no começo, junta: cada bloco espera só a sua resposta, sem fila de idas e voltas.
// (Do Brasil à VPS, cada ida e volta custa ~280 ms.) A ordem dos blocos na tela continua a de antes.
// As leituras abrem do que o navegador guardou na última visita (pegar-rapido.mjs); o dado novo da rede, se mudou,
// cai em `novas` e a parte dele se redesenha (ver `aplicarNovas`). O csrf de todo POST é o da rede (csrfDaRede).
const novas = {};
let aoChegar = () => {};
const cedo = (chave, url) => { const p = pegarGuardado(url, (dado) => { novas[chave] = dado; aoChegar(); }); p.catch(() => {}); return p; };
const daRede = (url) => { const p = pegar(url); p.catch(() => {}); return p; };
const urlTelegram = `/api/agentes/telegram?id=${encodeURIComponent(id)}`;
const leituras = {
  agente: cedo('agente', `/api/agentes?id=${encodeURIComponent(id)}`), opcoes: cedo('opcoes', '/api/agentes/opcoes'), rotinas: cedo('rotinas', '/api/rotinas'),
  pessoas: cedo('pessoas', '/api/pessoas'), agentes: cedo('agentes', '/api/agentes'),
  // Os canais da Revy (canais-revy.mjs) leem sempre da rede: o estado deles muda enquanto se conecta.
  telegram: id === 'revy' ? daRede(urlTelegram) : cedo('telegram', urlTelegram),
  ...(id === 'revy' && { whatsapp: daRede('/api/canal-whatsapp'), andamento: daRede('/api/canal-whatsapp/andamento') }),
};
const csrf = csrfDaRede;

function naoExiste(texto) {
  document.title = 'Configurar agente · Revy';
  raiz.innerHTML = `<div class="nao-existe vidro bloco"><p>${escapar(texto)}</p><a class="acao" href="/">Voltar para a Equipe</a></div>`;
}
const confere = (agentes, opcoes) => {
  if (!agentes.agentes?.[0] || !Array.isArray(opcoes.contas)) throw Object.assign(new Error('O painel respondeu de um jeito inesperado.'), { status: 502 });
};

let dados;
try {
  const [agentes, opcoes, rotinas] = await esperarTela(() => Promise.all([
    leituras.agente, leituras.opcoes,
    leituras.rotinas.catch(() => null), // módulo de rotinas desligado: o bloco some
  ]));
  confere(agentes, opcoes);
  dados = { agente: agentes.agentes[0], opcoes, rotinas };
} catch (e) {
  naoExiste(e.status === 404 ? 'Esse agente não existe mais.' : e.status === 403 ? 'Só o dono configura agentes.' : e.message);
  throw e;
}
let opcoes, agente, minhas, rotinasBrutas, inicial, f, es = null;
const ehRevy = dados.agente.revy === true;

document.title = `Configurar ${dados.agente.nome} · Revy`;
const relogio = '<span class="brand-chip" aria-hidden="true"><svg viewBox="0 0 24 24" class="inline-icon"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg></span>';
// Sem frase curta para o horário (HORARIO_PERSONALIZADO em ops/aprovacao/crons.mjs): o cron cru fica na dica.
const dicaDoCron = (r) => (r.personalizado && r.horario ? ` title="${escapar(r.horario)}"` : '');
const linhaRotina = (r) => `<li><div class="linha fixa">${relogio}<span class="txt"><strong>${escapar(r.nome)}</strong><small${dicaDoCron(r)}>${escapar(r.quando ?? '')}</small></span><button type="button" class="troca" role="switch" data-r="${escapar(r.id)}" aria-checked="${r.ligada === true}" aria-label="${escapar(r.nome)}"></button></div></li>`;
function pastilhaSumida(c) {
  const m = marcaFonte(c.toolkit);
  return `<span class="brand-chip" aria-hidden="true">${m ? `<svg viewBox="${m.vb}">${m.miolo}</svg>` : escapar([...c.toolkit][0].toUpperCase())}</span>`;
}
// O que a tela mostra das rotinas: só o que a linha usa (o resto do estado muda com o relógio e não conta como novo).
const rotinasDoAgente = (r) => (Array.isArray(r?.rotinas) ? r.rotinas.filter((x) => x.agente === id).map(({ id: i, nome, quando, horario, personalizado, ligada }) => ({ id: i, nome, quando, horario, personalizado, ligada })) : null);

// Blocos que entram depois do formulário e sobrevivem a um redesenho dele: os canais da Revy (logo depois do título),
// Quem fala com ele e o Telegram (antes da barra de Salvar, nesta ordem).
const blocos = { canais: null, quem: null, telegram: null };
// Só move o que está fora do lugar: mover um bloco tira o foco de dentro dele (o #whatsapp da URL põe o foco no painel).
const porNoLugar = () => {
  const titulo = document.getElementById('t-config');
  if (blocos.canais && titulo.nextElementSibling !== blocos.canais) titulo.after(blocos.canais);
  const barra = document.getElementById('barra-salvar');
  const ordem = [blocos.quem, blocos.telegram].filter(Boolean);
  let antes = barra;
  for (const b of ordem.reverse()) { if (b.nextElementSibling !== antes || b.parentNode !== raiz) raiz.insertBefore(b, antes); antes = b; }
};

let retrato, salvar, erro;
const pintarRetrato = (personagem) => { retrato.innerHTML = avatarHtml({ nome: agente.nome, personagem }, 120); ajustarAvatares(retrato); };
// Desenha o título, o formulário, as rotinas e o Apagar com `d` ({ agente, opcoes, rotinas }). Roda na abertura e de
// novo quando a rede traz outro agente, outras opções ou outras rotinas, se a pessoa ainda não mexeu em nada.
function montarPrincipal(d, { gradeAberta = false } = {}) {
  ({ opcoes, agente } = d);
  rotinasBrutas = d.rotinas; minhas = rotinasDoAgente(d.rotinas);
  const idsDasOpcoes = new Set(opcoes.contas.map((c) => c.id));
  // Conta que o agente guarda mas que sumiu das opções: aparece apagada e não vai no salvar.
  const sumidas = ehRevy ? [] : agente.contas.filter((c) => !idsDasOpcoes.has(c.id));
  inicial = { ...agente, contas: agente.contas.filter((c) => idsDasOpcoes.has(c.id)).map((c) => c.id) };
  document.title = `Configurar ${agente.nome} · Revy`;

  raiz.innerHTML = `<a class="acao fantasma voltar" href="/conversa?agente=${encodeURIComponent(id)}">← Voltar para a conversa</a>
<h1 id="t-config">Configurar ${escapar(agente.nome)}</h1>
<div class="bloco vidro"><div class="retrato"><span data-re="retrato"></span><div><b>Personagem</b><button type="button" class="acao" id="trocar-p" aria-expanded="false">Trocar personagem</button></div></div></div>
<div id="form"></div>
${sumidas.length ? `<ul class="linhas" id="sumidas">${sumidas.map((c) => `<li class="desconectada"><div class="linha fixa">${pastilhaSumida(c)}<span class="txt"><strong>${escapar(nomeDaConta(c))}</strong><small>Desconectada. Sai do agente quando você salvar.</small></span></div></li>`).join('')}</ul>` : ''}
${minhas ? `<div class="bloco vidro"><h2>O que ele faz sozinho</h2><ul class="linhas" id="rotinas">${minhas.map(linhaRotina).join('') || '<li><p class="vazio">Nenhuma rotina ainda. Peça uma na conversa.</p></li>'}</ul><p class="erro" id="erro-rotina" role="alert" hidden></p></div>` : ''}
<div class="barra-salvar" id="barra-salvar"><button type="button" class="acao pri" id="salvar" disabled>Salvar</button><div class="aguarde" id="espera" role="status" aria-live="polite"></div></div>
<p class="erro" id="erro" role="alert" hidden></p>
${ehRevy ? '' : `<div class="bloco vidro apagar-bloco"><button type="button" class="acao perigo" id="apagar-abrir">Apagar ${escapar(agente.nome)}</button></div>`}`;

  retrato = raiz.querySelector('[data-re=retrato]');
  salvar = document.getElementById('salvar'); erro = document.getElementById('erro');
  f = montarFormulario({ raiz: document.getElementById('form'), opcoes, inicial, aoMudar: (e) => { pintarRetrato(e.personagem); salvar.disabled = false; } });
  // O aoMudar do primeiro desenho não conta como mudança.
  salvar.disabled = true;

  // Só o agente com esteira (o Desenvolvedor) ganha a seção de como trabalha.
  es = null;
  if (inicial.esteira) {
    const caixa = document.createElement('div'); caixa.id = 'esteira';
    document.getElementById('barra-salvar').before(caixa);
    es = montarEsteira({ raiz: caixa, esteira: inicial.esteira, opcoes, aoMudar: () => { salvar.disabled = false; } });
  }
  // E o de Prospecção, as cinco seções dele (o bloco só vem com o módulo ligado).
  if (inicial.prospeccao) {
    const caixa = document.createElement('div'); caixa.id = 'prospeccao';
    document.getElementById('barra-salvar').before(caixa);
    es = montarProspeccao({ raiz: caixa, agente: id, bloco: inicial.prospeccao, opcoes, csrf, aoMudar: () => { salvar.disabled = false; } });
  }

  // As contas que sumiram ficam no fim do bloco de contas, junto das outras.
  const sumidasUl = document.getElementById('sumidas');
  if (sumidasUl) { const bloco = raiz.querySelector('[data-af=contas]')?.closest('.af-bloco'); if (bloco) bloco.append(sumidasUl); }

  // A grade de personagens é o primeiro bloco do formulário e começa fechada.
  const grade = raiz.querySelector('#form .af-bloco'), trocar = document.getElementById('trocar-p');
  grade.hidden = !gradeAberta; trocar.setAttribute('aria-expanded', String(gradeAberta));
  trocar.addEventListener('click', () => { grade.hidden = !grade.hidden; trocar.setAttribute('aria-expanded', String(!grade.hidden)); });

  salvar.addEventListener('click', aoSalvar);
  document.getElementById('rotinas')?.addEventListener('click', aoTrocarRotina);
  document.getElementById('apagar-abrir')?.addEventListener('click', abrirApagar);
  porNoLugar();
}

const aviso = mostrarAviso;

async function aoSalvar() {
  const abrir = document.getElementById('apagar-abrir');
  f.travar(true); es?.travar(true); salvar.disabled = true; erro.hidden = true; if (abrir) abrir.disabled = true;
  try {
    const mais = es?.estado();
    await acaoComEtapas(document.getElementById('espera'), (pedido) => enviar('/api/agentes/salvar', csrf, { id, dados: mais ? { ...f.estado(), ...(mais.esteira && { esteira: mais.esteira }), ...(mais.prospeccao && { prospeccao: mais.prospeccao }) } : f.estado(), pedido }), { primeira: 'Guardando o agente…' });
    // O que a tela mostra do nome e das contas passa a ser o que ficou salvo.
    const salvo = f.estado();
    agente = { ...agente, nome: salvo.nome.trim() };
    document.title = `Configurar ${agente.nome} · Revy`;
    document.getElementById('t-config').textContent = `Configurar ${agente.nome}`;
    if (abrir) abrir.textContent = `Apagar ${agente.nome}`;
    document.getElementById('sumidas')?.remove(); // salvou sem elas: o agente não as guarda mais
    pintarRetrato(salvo.personagem);
    f.travar(false); es?.travar(false); aviso(es?.falta?.() || 'Salvo');
    delete novas.agente; delete novas.opcoes; // o que a rede trouxe antes de salvar ficou velho
  } catch (e) {
    f.travar(false); es?.travar(false); salvar.disabled = false;
    if (!es?.apontar?.(e.message)) { erro.textContent = e.message; erro.hidden = false; }
  }
  if (abrir) abrir.disabled = false;
}

async function aoTrocarRotina(ev) {
  const b = ev.target.closest('button[data-r]'); if (!b) return;
  const liga = b.getAttribute('aria-checked') !== 'true', aviso = document.getElementById('erro-rotina');
  b.disabled = true; aviso.hidden = true;
  try { await enviar('/api/rotinas/ligar', csrf, { id: b.dataset.r, ligada: liga }); b.setAttribute('aria-checked', String(liga)); }
  catch (e) { aviso.textContent = e.message; aviso.hidden = false; }
  b.disabled = false;
}

const dlg = document.getElementById('apagar');
function abrirApagar() {
  const n = minhas?.length ?? 0;
  const sim = document.getElementById('apagar-sim'), msg = document.getElementById('apagar-erro');
  document.getElementById('apagar-titulo').textContent = `Apagar ${agente.nome}?`;
  document.getElementById('apagar-texto').textContent = `${agente.nome} sai da equipe.${n === 1 ? ' A rotina dele passa para a Revy.' : n > 1 ? ` As ${n} rotinas dele passam para a Revy.` : ''} Os arquivos dele são apagados.`;
  msg.textContent = ''; sim.textContent = `Apagar ${agente.nome}`; sim.disabled = false;
  sim.onclick = async () => {
    const nao = document.getElementById('apagar-nao');
    sim.disabled = nao.disabled = true; msg.textContent = '';
    try { await acaoComEtapas(document.getElementById('apagar-espera'), (pedido) => enviar('/api/agentes/apagar', csrf, { id, pedido }), { primeira: 'Apagando o agente…', manter: true }); location.assign('/'); }
    catch (e) { msg.textContent = e.message || 'Não foi possível apagar. Tente de novo.'; sim.disabled = nao.disabled = false; }
  };
  dlg.showModal(); document.getElementById('apagar-nao').focus();
}
document.getElementById('apagar-nao').addEventListener('click', () => dlg.close());
// Esc não fecha o diálogo enquanto o apagar roda: o anel fica até voltar à Equipe.
dlg.addEventListener('cancel', (ev) => { if (document.getElementById('apagar-sim').disabled) ev.preventDefault(); });

montarPrincipal(dados);

// Só a Revy: os canais de conversa (canais-revy.mjs) entram logo depois do título; cada painel lê o seu estado sozinho.
if (ehRevy) {
  const canais = montarCanaisRevy({ nomeAgente: agente.nome, aviso: mostrarAviso });
  blocos.canais = canais.sec; porNoLugar();
  canais.carregar({ telegram: leituras.telegram, whatsapp: leituras.whatsapp, andamento: leituras.andamento });
}

// ---- Quem fala com ele (acesso por pessoa) ----
// Bloco à parte: o dono vê todas as pessoas e liga ou desliga o agente para cada uma (grava na hora).
// O dono e a Revy não têm troca: o dono usa todos os agentes e todos falam com a Revy. Aparece como "Sempre ligado" (cadeado), não como chave apagada.
const CANAIS = {
  telegram: { nome: 'Telegram', marca: () => marcaFonte('telegram') },
  whatsapp: { nome: 'WhatsApp', marca: () => ({ vb: '0 0 24 24', miolo: '<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M4 20l1.3-4.2A8 8 0 1 1 8.4 18.8Z"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M9 9.5c.4 2.4 2.1 4.1 5 5l1.2-1.3-1.8-1-.8.6c-.9-.4-1.5-1-1.9-1.9l.6-.8-1-1.8Z"/>' }) },
};
const canalHtml = (c) => {
  const m = CANAIS[c]?.marca(); if (!m) return '';
  return `<span class="canal"><svg viewBox="${m.vb}" aria-hidden="true">${m.miolo}</svg>${CANAIS[c].nome}</span>`;
};
function quemFalaHtml(pessoas, todosIds) {
  const linhas = [...pessoas].sort((a, b) => (b.papel === 'dono') - (a.papel === 'dono')).map((p) => {
    const fixa = p.papel === 'dono' || ehRevy, liga = fixa || p.agentes === 'todos' || (Array.isArray(p.agentes) && p.agentes.includes(id));
    const canais = (agente.quem.find((q) => q.pessoa === p.id)?.canais ?? [...(p.whatsapp ? ['whatsapp'] : []), ...(p.telegram ? ['telegram'] : [])]).map(canalHtml).join('');
    const dica = p.papel === 'dono' ? 'Sempre ligado para você' : 'Todo mundo fala com a Revy';
    const chave = fixa
      ? `<span class="fixo" title="${dica}" aria-label="${escapar(p.nome)}: ${dica}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>Sempre ligado</span>`
      : `<button type="button" class="troca" role="switch" data-p="${escapar(p.id)}" aria-checked="${liga}" aria-label="${escapar(p.nome)}"></button>`;
    return `<li><div class="quem-linha"><strong>${escapar(p.nome)}</strong><span class="canais">${canais}</span>${chave}</div></li>`;
  }).join('');
  return `<h2>Quem fala com ele</h2><ul class="quem-lista" id="quem-lista">${linhas}</ul>${ehRevy ? '' : '<a class="acao fantasma" id="quem-liberar" href="/pessoas">+ Liberar para outra pessoa</a>'}<p class="erro" id="erro-quem" role="alert" hidden></p>`;
}
let redesenharQuem = () => {};
async function montarQuemFala() {
  let pessoas, todosIds;
  const receber = (p, a) => { pessoas = p.pessoas; todosIds = a.agentes.filter((x) => !x.revy).map((x) => x.id); };
  try { receber(...await Promise.all([leituras.pessoas, leituras.agentes])); } catch { return; } // sem a lista de pessoas o bloco não aparece
  const bloco = document.createElement('div'); bloco.className = 'bloco vidro'; bloco.id = 'quem-fala';
  blocos.quem = bloco; porNoLugar();
  const desenhar = () => { bloco.innerHTML = quemFalaHtml(pessoas, todosIds); };
  desenhar();
  let ocupado = false;
  // Pessoas ou agentes novos da rede: a lista se redesenha, menos no meio de uma troca.
  redesenharQuem = (p, a) => {
    if (ocupado) return false;
    receber(p ?? { pessoas }, a ?? { agentes: todosIds.map((x) => ({ id: x })) });
    desenhar(); return true;
  };
  bloco.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button[data-p]'); if (!b || ocupado) return;
    const pessoa = pessoas.find((x) => x.id === b.dataset.p), liga = b.getAttribute('aria-checked') !== 'true';
    const atuais = pessoa.agentes === 'todos' ? todosIds : pessoa.agentes;
    const novos = liga ? [...atuais, id] : atuais.filter((x) => x !== id);
    const aviso = document.getElementById('erro-quem'); aviso.hidden = true; ocupado = true; b.setAttribute('aria-disabled', 'true');
    try { await enviar('/api/pessoas/agentes', csrf, { pessoa: pessoa.id, agentes: novos }); pessoa.agentes = novos; b.setAttribute('aria-checked', String(liga)); }
    catch (e) { aviso.textContent = e.message; aviso.hidden = false; }
    b.removeAttribute('aria-disabled'); ocupado = false;
  });
}
await montarQuemFala();

// ---- Telegram (bot próprio do agente) ----
// Sem bot: um botão; o clique abre o passo guiado do BotFather e o campo do token. Com bot: o @, o link e o QR.
// O token só sai do campo no POST: não volta na resposta, não vai em URL e o campo some ao conectar.
// A Revy tem os painéis de canais (canais-revy.mjs); com o módulo desligado a API dá 409 e o bloco não aparece.
const linkExterno = (href, texto, classe = '') => `<a${classe ? ` class="${classe}"` : ''} href="${escapar(href)}" target="_blank" rel="noopener noreferrer">${texto}</a>`;
const copiar = (rotulo, valor) => `<div class="tg-copia"><span>${rotulo}</span><code>${escapar(valor)}</code><button type="button" class="acao" data-copiar="${escapar(valor)}" aria-label="Copiar ${rotulo === 'Nome:' ? 'o nome' : 'o @'}">Copiar</button></div>`;
function campoToken() {
  return `<label class="campo-m tg-token">Token que o BotFather mandou<input type="password" id="tg-token" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
<p class="tg-nota">Conectar reinicia os agentes por alguns segundos.</p>
<div class="tg-acoes"><button type="button" class="acao pri" data-tg="conectar">Conectar</button><button type="button" class="acao fantasma" data-tg="voltar">Cancelar</button></div>`;
}
function telegramHtml(estado, modo) {
  const { bot, sugestao } = estado;
  if (modo === 'passos') {
    return `<ol class="tg-passos">
<li>${linkExterno('https://t.me/BotFather', 'Abra o BotFather')} no Telegram.</li>
<li>Mande <code>/newbot</code>.</li>
<li>Ele pede o nome e depois o @. Responda com:<div class="tg-copias">${copiar('Nome:', agente.nome)}${sugestao?.usuario ? copiar('@ do bot:', sugestao.usuario) : ''}</div></li>
</ol>${campoToken()}`;
  }
  if (modo === 'trocar') {
    return `<ol class="tg-passos">
<li>${linkExterno('https://t.me/BotFather', 'Abra o BotFather')} e mande <code>/token</code>.</li>
<li>Escolha <code>@${escapar(bot.usuario)}</code> e cole aqui o token novo.</li>
</ol>${campoToken()}`;
  }
  if (!bot) {
    return `<p class="tg-nota">${escapar(agente.nome)} ganha um bot só dele: quem fala com ele pelo Telegram conversa direto, sem passar pela Revy.</p>
<div class="tg-acoes"><button type="button" class="acao pri" data-tg="passos">Conectar no Telegram</button></div>`;
  }
  const sair = '<button type="button" class="acao perigo" data-tg="sair">Desconectar</button>';
  // false: o Telegram recusou o token. null: não deu para conferir agora (rede, 429, 5xx); nada a trocar.
  if (estado.conectado === false) {
    return `<p class="tg-estado ruim"><span class="tg-ponto" aria-hidden="true"></span>O Telegram recusou o token deste bot</p>
<p class="tg-nota">O bot @${escapar(bot.usuario)} não responde com o token guardado. Pegue um novo no BotFather.</p>
<div class="tg-acoes"><button type="button" class="acao pri" data-tg="trocar">Trocar token</button>${sair}</div>`;
  }
  const conferido = estado.conectado === true;
  return `<div class="tg-bot">
<img class="tg-qr" src="/api/agentes/telegram/qr?id=${encodeURIComponent(id)}&bot=${encodeURIComponent(bot.usuario)}" width="132" height="132" alt="QR para abrir @${escapar(bot.usuario)} no celular">
<div class="tg-bot-txt"><p class="tg-estado ${conferido ? 'ok' : 'sem-conferir'}"><span class="tg-ponto" aria-hidden="true"></span><span>Conectado: @${escapar(bot.usuario)}${conferido ? '' : '<small> · não consegui conferir agora</small>'}</span></p>
${linkExterno(bot.link, escapar(bot.link.replace(/^https:\/\//, '')), 'tg-link')}
<p class="tg-nota">Aponte a câmera do celular para o QR e a conversa abre no Telegram.</p></div>
</div>
<div class="tg-acoes">${sair}</div>`;
}
let redesenharTelegram = () => {};
async function montarTelegram() {
  if (ehRevy) return;
  let estado;
  try { estado = await leituras.telegram; }
  catch { return; } // 409 (módulo desligado) ou erro: o bloco não aparece
  const bloco = document.createElement('div'); bloco.className = 'bloco vidro'; bloco.id = 'telegram';
  bloco.innerHTML = '<h2>Telegram</h2><div class="tg-corpo"></div><p class="erro" id="erro-tg" role="alert" hidden></p>';
  blocos.telegram = bloco; porNoLugar();
  const corpo = bloco.querySelector('.tg-corpo'), alerta = bloco.querySelector('#erro-tg');
  let modoAtual;
  const desenhar = (modo) => { modoAtual = modo; corpo.innerHTML = telegramHtml(estado, modo); alerta.hidden = true; };
  desenhar();
  // Estado novo da rede: só redesenha a vista parada (nem no passo a passo, nem no meio de conectar ou desconectar).
  redesenharTelegram = (novo) => {
    if (modoAtual || corpo.querySelector('button:disabled') || document.getElementById('tg-sair').open) return false;
    estado = novo; desenhar(); return true;
  };
  const sairDlg = document.getElementById('tg-sair'), sairSim = document.getElementById('tg-sair-sim'), sairErro = document.getElementById('tg-sair-erro');
  document.getElementById('tg-sair-nao').addEventListener('click', () => sairDlg.close());

  async function conectar(botao) {
    const campo = corpo.querySelector('#tg-token');
    if (!campo.value.trim()) { alerta.textContent = 'Cole o token que o BotFather mandou.'; alerta.hidden = false; campo.focus(); return; }
    alerta.hidden = true; botao.disabled = true; campo.disabled = true; botao.textContent = 'Conectando…';
    try {
      const r = await enviar('/api/agentes/telegram/conectar', csrf, { id, token: campo.value.trim() });
      campo.value = '';
      estado = { ...estado, bot: { usuario: r.telegram.usuario, link: `https://t.me/${r.telegram.usuario}` }, conectado: true, sugestao: null };
      desenhar();
      if (r.aviso) aviso(r.aviso, { ms: 8000 }); else aviso('Conectado');
    } catch (e) {
      botao.disabled = false; campo.disabled = false; botao.textContent = 'Conectar';
      alerta.textContent = e.message; alerta.hidden = false;
    }
  }
  function pedirSaida() {
    document.getElementById('tg-sair-titulo').textContent = `Desconectar @${estado.bot.usuario}?`;
    sairErro.textContent = ''; sairSim.disabled = false; sairSim.textContent = 'Desconectar';
    sairSim.onclick = async () => {
      sairSim.disabled = true; sairSim.textContent = 'Desconectando…';
      try {
        const r = await enviar('/api/agentes/telegram/desconectar', csrf, { id });
        // A sugestão de @ para um bot novo vem do estado; sem ele, o passo guiado mostra só o caminho.
        estado = await pegar(`/api/agentes/telegram?id=${encodeURIComponent(id)}`).catch(() => ({ ...estado, bot: null, conectado: false, sugestao: null }));
        sairDlg.close(); desenhar();
        if (r.aviso) aviso(r.aviso, { ms: 8000 }); else aviso('Desconectado');
      } catch (e) { sairErro.textContent = e.message; sairSim.disabled = false; sairSim.textContent = 'Desconectar'; }
    };
    sairDlg.showModal(); document.getElementById('tg-sair-nao').focus();
  }

  bloco.addEventListener('click', async (ev) => {
    const cp = ev.target.closest('button[data-copiar]');
    if (cp) {
      try { await navigator.clipboard.writeText(cp.dataset.copiar); cp.textContent = 'Copiado'; setTimeout(() => { cp.textContent = 'Copiar'; }, 1600); }
      catch { /* sem área de transferência: o valor está à vista para copiar à mão */ }
      return;
    }
    const b = ev.target.closest('button[data-tg]'); if (!b) return;
    const acao = b.dataset.tg;
    if (acao === 'passos' || acao === 'trocar') { desenhar(acao); corpo.querySelector('#tg-token')?.focus({ preventScroll: true }); }
    else if (acao === 'voltar') desenhar();
    else if (acao === 'conectar') await conectar(b);
    else if (acao === 'sair') pedirSaida();
  });
  // Enter no campo conecta.
  bloco.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target.id === 'tg-token') { ev.preventDefault(); corpo.querySelector('[data-tg=conectar]')?.click(); }
  });
}
await montarTelegram();

// ---- O que a rede trouxe depois do guardado ----
// Cada leitura nova redesenha só a parte dela. O formulário só se redesenha se a pessoa não mexeu em nada (Salvar apagado,
// nenhum campo com o foco, nenhum diálogo aberto); senão fica o que está na tela, como antes de existir o guardado.
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function aplicarNovas() {
  if (novas.agente || novas.opcoes || novas.rotinas) {
    const quieto = salvar.disabled && !raiz.contains(document.activeElement) && !raiz.querySelector('[aria-busy=true]') && !document.querySelector('dialog[open]');
    if (quieto) {
      try {
        const a = novas.agente ?? { agentes: [agente] }, o = novas.opcoes ?? opcoes;
        confere(a, o);
        const d = { agente: a.agentes[0], opcoes: o, rotinas: novas.rotinas !== undefined ? novas.rotinas : rotinasBrutas };
        const mudou = !igual(d.agente, agente) || !igual(d.opcoes, opcoes) || !igual(rotinasDoAgente(d.rotinas), minhas);
        if (mudou) montarPrincipal(d, { gradeAberta: raiz.querySelector('#form .af-bloco')?.hidden === false });
      } catch { /* resposta estranha da rede: fica o que está na tela */ }
      delete novas.agente; delete novas.opcoes; delete novas.rotinas;
    }
  }
  if ((novas.pessoas || novas.agentes) && redesenharQuem(novas.pessoas, novas.agentes)) { delete novas.pessoas; delete novas.agentes; }
  if (novas.telegram && redesenharTelegram(novas.telegram)) delete novas.telegram;
}
aoChegar = aplicarNovas;
aplicarNovas();
