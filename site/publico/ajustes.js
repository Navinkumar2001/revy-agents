// Ajustes: as abas vivem no endereço (#geral, #notificacoes). Cada aba lê o que precisa quando abre e mostra só o que
// funciona; o que não existe nesta instalação não aparece. Quem não é dono vê Geral e Notificações, e o servidor recusa o
// resto de qualquer jeito. O Monitor saiu daqui para a página dele: o endereço antigo (#monitor/saude) leva lá.
import { idioma, recarregarNoIdioma, tx } from './idioma.mjs';
import { cidadeDe, fusoDoAparelho, listaDeFusos } from './fuso.mjs';
import { mostrarAviso } from '/toast.mjs';
import { inscreverPush, pushPossivel } from '/push.js';
import { definirTecnico } from '/preferencias.mjs';
import { definirSons, exemplo, sonsLigados } from '/sons.mjs';
import { NIVEIS_DE_AVISO } from '/gaveta-dados.mjs';
import { dolar } from '/modelos-ui.js';
import { botao, cartao, chave, esc, escolha, ler, linha, pedir, pintarCores, rosto, selo, svg } from '/ajustes-pecas.mjs';

const $ = (id) => document.getElementById(id);
// [endereço, nome, ícone, tom, só o dono]
const ABAS = [
  ['geral', tx('Geral'), 'ajustes', 'azul', false], ['notificacoes', tx('Notificações'), 'sino', 'laranja', false],
  ['computador', tx('Neste computador'), 'pc', 'verde', false], ['modelos', tx('Modelos'), 'modelo', 'roxo', true], ['agentes', tx('Agentes'), 'agentes', 'coral', true],
  ['skills', tx('Skills'), 'skill', 'ciano', true],
  ['atualizacoes', tx('Atualizações'), 'volta', 'amarelo', true],
];
const S = { dados: null, perfil: null };
// #monitor, #monitor/consumo, #monitor/saude, #monitor/erros e #monitor/atividade: link guardado de antes da mudança.
const ABAS_DO_MONITOR = ['consumo', 'saude', 'erros', 'atividade'];
function foiParaOMonitor() {
  const [aba, sub] = location.hash.slice(1).split('/');
  if (aba !== 'monitor') return false;
  location.replace(ABAS_DO_MONITOR.includes(sub) ? `/monitor?aba=${sub}` : '/monitor');
  return true;
}
const vazio = (t) => `<p class="aj-vazio">${t}</p>`;
const dizer = (e) => mostrarAviso(e.message, { ms: 8000 });
// "Neste computador" é do app de computador: no navegador a aba não existe.
const abas = () => ABAS.filter(([id, , , , soDono]) => (!soDono || S.dados.dono) && (id !== 'computador' || window.revyApp?.abrirComOComputador));

// ---- Geral ----
const PASSOS_DO_TEXTO = [15, 16, 17, 18, 20, 22];
function passoDoTexto() {
  let t = 17;
  try { const n = Number(localStorage.getItem('revy-tamanho')); if (PASSOS_DO_TEXTO.includes(n)) t = n; } catch { /* padrão */ }
  return `<div class="aj-passo" role="group" aria-label="${tx('Tamanho do texto')}"><button type="button" data-tamanho="-1" aria-label="${tx('Diminuir o texto')}"${t === PASSOS_DO_TEXTO[0] ? ' disabled' : ''}>A−</button><button type="button" data-tamanho="0">${Math.round(t / 17 * 100)}%</button><button type="button" data-tamanho="1" aria-label="${tx('Aumentar o texto')}"${t === PASSOS_DO_TEXTO.at(-1) ? ' disabled' : ''}>A+</button><span data-tamanho-aviso class="visually-hidden" role="status"></span></div>`;
}
function escolhaDeFuso(atual) {
  const aparelho = fusoDoAparelho(), regioes = new Map();
  for (const f of listaDeFusos(atual)) {
    const [regiao, ...resto] = f.split('/'), nome = resto.length ? regiao : tx('Outros');
    if (!regioes.has(nome)) regioes.set(nome, []);
    regioes.get(nome).push([f, resto.length > 1 ? resto.join(', ').replace(/_/g, ' ') : cidadeDe(f)]);
  }
  const grupo = (rotulo, itens) => `<optgroup label="${esc(rotulo)}">${itens.map(([v, t]) => `<option value="${esc(v)}"${v === atual ? ' selected' : ''}>${esc(t)}</option>`).join('')}</optgroup>`;
  return `<select class="aj-escolha" data-m="fuso" aria-label="${tx('Fuso horário')}">${aparelho && aparelho !== atual ? grupo(tx('Deste aparelho'), [[aparelho, cidadeDe(aparelho)]]) : ''}${[...regioes].map(([n, i]) => grupo(n, i)).join('')}</select>`;
}
async function geral(lugar) {
  const p = S.perfil;
  lugar.innerHTML = cartao(
    linha(selo('mundo', 'azul'), tx('Idioma'), tx('O idioma do painel, em todos os seus aparelhos.'), escolha('idioma', [['en', 'English'], ['pt', 'Português']], idioma, tx('Idioma')), { classe: 'larga' })
    + (p.fuso ? linha(selo('hora', 'laranja'), tx('Fuso horário'), tx('A hora das rotinas, dos lembretes e das conversas.'), escolhaDeFuso(p.fuso), { classe: 'larga' }) : '')
    + linha(selo('letra', 'roxo'), tx('Tamanho do texto'), tx('Do chat e do menu, neste navegador.'), passoDoTexto(), { classe: 'larga' })
    + (p.voz ? '<div id="aj-voz-lugar"></div>' : '')
    + linha(selo('codigo', 'ciano'), tx('Detalhes técnicos'), tx('Mostra as ferramentas, os tokens e o custo por trás de cada resposta e de cada card.'), chave('tecnico', p.tecnico === true, tx('Detalhes técnicos'))), { classe: 'aj-geral' });
  if (p.voz) {
    const { montarVoz } = await import('/voz-perfil.js');
    const marcador = $('aj-voz-lugar');
    if (marcador) { montarVoz({ dados: p.voz, pedir, antes: marcador, avisar: mostrarAviso }); marcador.remove(); }
  }
}

// ---- Neste computador ----
// Só no app. Um app antigo não tem `esteComputador`: fica a linha de abrir com o computador, que ele já sabe.
async function computador(lugar) {
  const app = window.revyApp;
  const [noLogin, aqui] = await Promise.all([app.abrirComOComputador(), app.esteComputador?.ler()].map((x) => Promise.resolve(x).catch(() => null)));
  const linhas = (typeof noLogin === 'boolean' ? linha(selo('ligar', 'verde'), tx('Abrir quando o computador ligar'), '', chave('login', noLogin, tx('Abrir quando o computador ligar'))) : '')
    + (aqui ? linha(selo('troca', 'azul'), tx('Onde os agentes rodam'), aqui.local ? tx('Neste computador') : esc(aqui.onde), botao('pc:modo', tx('Trocar de modo'))) : '')
    + (aqui?.local ? linha(selo('pasta', 'amarelo'), tx('Pasta da Revy'), esc(aqui.pasta), botao('pc:pasta', tx('Abrir'), '', ` aria-label="${tx('Abrir a pasta da Revy')}"`))
      + linha(selo('mundo', 'ciano'), tx('Usar no navegador'), '', botao('pc:navegador', tx('Abrir'), '', ` aria-label="${tx('Abrir no navegador')}"`)) : '');
  lugar.innerHTML = cartao(linhas || vazio(tx('Abra os Ajustes na janela principal do app.')), { classe: 'aj-computador' });
}

// ---- Notificações ----
const HORAS = Array.from({ length: 24 }, (_, h) => [h, `${String(h).padStart(2, '0')}:00`]);
function linhaDoSilencio() {
  const s = S.dados.silencio;
  const texto = s.ligado ? tx('Nada chega no celular nem no app. Os avisos esperam no sino.') : tx('Os avisos podem chegar a qualquer hora.');
  return linha(selo('lua', 'roxo'), tx('Horário de silêncio'), texto,
    (s.ligado ? `<span class="aj-horas">${escolha('silencio:de', HORAS, s.de, tx('Silêncio a partir de'), ' data-curta')}<span>${tx('até')}</span>${escolha('silencio:ate', HORAS, s.ate, tx('Silêncio até'), ' data-curta')}</span>` : '') + chave('silencio', s.ligado, tx('Horário de silêncio')), { classe: 'aj-silencio', id: 'aj-silencio' });
}
async function gravarSilencio(mudanca) {
  const novo = { ...S.dados.silencio, ...mudanca };
  try { await pedir('/api/ajustes/silencio', novo); S.dados.silencio = novo; } catch (e) { dizer(e); }
  const atual = $('aj-silencio'); if (atual) atual.outerHTML = linhaDoSilencio();
}
function linhaDoPush(falhou = false) {
  let texto, controle = '';
  if (!pushPossivel()) texto = tx('Este navegador não recebe avisos por aqui. No celular, abra o painel pela tela de início.');
  else if (falhou && Notification.permission !== 'denied') { texto = tx('Não consegui ativar agora. Tente de novo.'); controle = botao('push', tx('Ativar avisos'), 'cheio'); }
  else if (Notification.permission === 'granted') { texto = tx('Ligados neste aparelho.'); controle = `<span class="aj-estado ok"><i></i>${tx('Ligados')}</span>`; }
  else if (Notification.permission === 'denied') { texto = tx('Bloqueados neste navegador. Libere as notificações nas configurações do site.'); controle = `<span class="aj-estado problema"><i></i>${tx('Bloqueados')}</span>`; }
  else { texto = tx('Desligados neste aparelho. Ative para saber quando um agente precisar de você.'); controle = botao('push', tx('Ativar avisos'), 'cheio'); }
  return linha(selo('cel', 'azul'), tx('Neste aparelho'), texto, controle, { id: 'aj-push', classe: 'larga' });
}
function avisos(lugar) {
  const { agentes, niveis } = S.dados;
  lugar.innerHTML = cartao((S.dados.dono ? linhaDoPush() : '') + linha(selo('som', 'laranja'), tx('Sons'), tx('Um toque curto ao enviar, quando chega a resposta e nos avisos, neste navegador.'), chave('sons', sonsLigados(), tx('Sons'))) + (S.dados.dono ? linhaDoSilencio() : ''), { id: 'aj-canais' })
    + (agentes.length ? cartao(`<div class="aj-grade">${agentes.map((a) => linha(rosto(a), esc(a.nome), '', escolha(`nivel:${a.id}`, NIVEIS_DE_AVISO.map((n) => [n.nivel, n.rotulo]), niveis[a.id], tx`Avisos de ${a.nome}`))).join('')}</div>`, { titulo: tx('O que cada agente avisa') }) : '');
}

// ---- Modelos ----
async function modelos(lugar) {
  lugar.innerHTML = '<div id="aj-contas-lugar"></div>';
  const { montarContas, montarOpencode } = await import('/claude-contas.js');
  const marcador = $('aj-contas-lugar');
  if (!marcador) return;
  if (S.perfil.contasClaude) montarContas({ dados: S.perfil.contasClaude, pedir, antes: marcador, avisar: mostrarAviso });
  await montarOpencode({ antes: marcador });
  marcador.remove();
}

// ---- Agentes ----
let listaDeAgentes = [];
const frase = (a) => (a.autonomia === 'sozinho' ? tx('Envia e publica sem perguntar a você.') : tx('Pergunta antes de enviar ou mudar alguma coisa.'));
const VALORES = [1, 2, 5, 10, 20];
function doLimite(a) {
  const l = S.dados.limites[a.id], valores = l && !VALORES.includes(l.base) ? [...VALORES, l.base].sort((x, y) => x - y) : VALORES;
  return escolha(`limite:${a.id}`, [['', tx('Sem limite')], ...valores.map((v) => [v, tx`${dolar(v)} por dia`])], l?.base ?? '', tx`Limite por dia de ${a.nome}`);
}
function doGasto(a) {
  const l = S.dados.limites[a.id];
  if (!l) return '';
  if (l.hoje < l.usdPorDia) return `<span>${tx`Hoje: ${dolar(l.hoje)} de ${dolar(l.usdPorDia)}`}</span>`;
  return `<span class="aj-parou"><em class="aj-estado problema"><i></i>${tx('Parou por hoje')}</em>${botao(`mais:${a.id}`, tx('Liberar mais'))}</span>`;
}
function pintarAgentes(lugar) {
  lugar.innerHTML = cartao(`<div class="aj-linha aj-titulos"><span>${tx('Agente')}</span><span class="aj-col">${tx('Age sozinho')}</span><span class="aj-limite">${tx('Limite por dia')}</span></div>`
    + listaDeAgentes.map((a) => `<div class="aj-linha aj-agente">${rosto(a)}<div class="aj-txt"><b>${esc(a.nome)}</b><span>${esc(frase(a))}</span>${doGasto(a)}</div><span class="aj-col">${chave(`sozinho:${a.id}`, a.autonomia === 'sozinho', tx`${a.nome} age sozinho`, ' data-perigo')}</span><span class="aj-limite">${doLimite(a)}</span></div>`).join('')
    + `<p class="aj-perigo">${tx('Ligar é perigoso: um e-mail ou site mal-intencionado pode enganar o agente. Ligue só em agente em que você confia.')}</p>`, { classe: 'aj-denso' });
  pintarCores(lugar);
}
async function gravarLimite(corpo, lugar) {
  try { S.dados.limites = (await pedir('/api/ajustes/limite', corpo)).limites; mostrarAviso(tx('Salvo')); }
  catch (e) { dizer(e); }
  pintarAgentes(lugar);
  lugar.querySelector(`[data-m="limite:${CSS.escape(corpo.agente)}"]`)?.focus();
}
async function agentes(lugar) {
  lugar.innerHTML = cartao(vazio(tx('Lendo…')));
  listaDeAgentes = (await ler('/api/agentes')).agentes;
  pintarAgentes(lugar);
}
async function mudarSozinho(id, lugar) {
  const a = listaDeAgentes.find((x) => x.id === id); if (!a) return;
  const gravar = async (corpo) => {
    const r = await pedir('/api/agentes/autonomia', { id, ...corpo });
    a.autonomia = r.autonomia; pintarAgentes(lugar); lugar.querySelector(`[data-a="sozinho:${CSS.escape(id)}"]`)?.focus();
    document.dispatchEvent(new Event('revy-agentes'));
    mostrarAviso(tx('Salvo'));
  };
  if (a.autonomia === 'sozinho') return gravar({ autonomia: 'pergunta' }).catch(dizer);
  const { janelaDeCerteza } = await import('/agente-sozinho.mjs');
  janelaDeCerteza().perguntar(a, (senha) => gravar({ autonomia: 'sozinho', senha }));
}

// ---- Skills ----
async function skills(lugar) {
  const { montarSkills } = await import('/ajustes-skills.mjs');
  await montarSkills(lugar, S.dados);
}

// ---- Atualizações ----
async function atualizacoes(lugar) {
  const aqui = await window.revyApp?.esteComputador?.ler().catch(() => null);
  lugar.innerHTML = cartao((aqui ? linha(selo('pc', 'verde'), tx('Versão do app'), esc(aqui.versao), aqui.busca ? botao('pc:atualizacao', tx('Procurar atualização')) : '') : '') + linha(selo('volta', 'amarelo'), tx('Versão do painel'), tx`Você está usando a ${S.dados.versao}. Quando sai uma nova, o Revy Agents avisa.`, botao('versao', tx('Procurar versão nova'))));
}

const PAINEIS = { geral, notificacoes: avisos, computador, modelos, agentes, skills, atualizacoes };
let vez = 0;
function pintar() {
  if (foiParaOMonitor()) return;
  const pedida = location.hash.slice(1), lista = abas(), aba = lista.some(([id]) => id === pedida) ? pedida : lista[0][0];
  $('aj-abas').innerHTML = lista.map(([id, nome, icone, tom]) => `<a href="#${id}"${id === aba ? ' aria-current="page"' : ''}>${selo(icone, tom)}<span>${nome}</span></a>`).join('');
  const atual = $('aj-abas').querySelector('[aria-current]'), nav = $('aj-abas');
  if (nav.scrollWidth > nav.clientWidth) nav.scrollLeft = atual.offsetLeft - nav.offsetLeft - 48;
  // Cada abertura tem o seu nó: a leitura atrasada de uma aba que já saiu não escreve na de agora.
  const lugar = document.createElement('div'); lugar.className = 'aj-folha'; lugar.dataset.aba = aba;
  $('aj-painel').replaceChildren(lugar);
  const minha = ++vez;
  Promise.resolve(PAINEIS[aba](lugar)).then(() => pintarCores(lugar)).catch((e) => { if (minha === vez) lugar.innerHTML = cartao(vazio(esc(e.message))); });
  document.querySelector('.aj').scrollTop = 0;
}

// ---- o que a pessoa mexe ----
async function trocar(campo, rota, corpo, antes) {
  campo.disabled = true;
  try { await pedir(rota, corpo); return true; }
  catch (e) { if (antes !== undefined) campo.value = antes; dizer(e); return false; }
  finally { campo.disabled = false; }
}
$('aj-painel').addEventListener('change', async (e) => {
  const c = e.target, m = c.dataset.m; if (!m) return;
  if (m.startsWith('limite:')) await gravarLimite({ agente: m.slice(7), usd: c.value ? Number(c.value) : null }, c.closest('.aj-folha'));
  else if (m.startsWith('silencio:')) await gravarSilencio({ [m.slice(9)]: Number(c.value) });
  else if (m === 'idioma') { if (await trocar(c, '/api/perfil/preferencias', { idioma: c.value }, idioma)) await recarregarNoIdioma(); }
  else if (m === 'fuso') { if (await trocar(c, '/api/perfil/fuso', { fuso: c.value }, S.perfil.fuso)) await recarregarNoIdioma(); }
  else if (m.startsWith('nivel:')) {
    const id = m.slice(6), antes = S.dados.niveis[id];
    if (await trocar(c, '/api/avisos/me-avisar', { agente: id, nivel: c.value }, antes)) { S.dados.niveis[id] = c.value; mostrarAviso(tx('Salvo')); }
  }
});
$('aj-painel').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-a]'); if (!b || b.closest('.aj-folha[data-aba="skills"]')) return;
  const a = b.dataset.a, ligada = b.getAttribute('aria-checked') === 'true';
  if (a === 'sons') { definirSons(!ligada); b.setAttribute('aria-checked', String(sonsLigados())); if (sonsLigados()) exemplo(); }
  else if (a === 'silencio') { await gravarSilencio({ ligado: !ligada }); $('aj-silencio')?.querySelector('[data-a="silencio"]').focus(); }
  else if (a === 'tecnico') {
    b.disabled = true;
    try { const r = await pedir('/api/perfil/preferencias', { tecnico: !ligada }); S.perfil.tecnico = r.tecnico; b.setAttribute('aria-checked', String(r.tecnico)); definirTecnico(r.tecnico); }
    catch (x) { dizer(x); } finally { b.disabled = false; }
  }
  else if (a === 'login') { const r = await window.revyApp.abrirComOComputador(!ligada).catch(() => null); if (typeof r === 'boolean') b.setAttribute('aria-checked', String(r)); }
  else if (a.startsWith('pc:')) {
    b.disabled = true;
    try {
      const r = await window.revyApp.esteComputador.fazer(a.slice(3));
      if (a === 'pc:pasta' && r === false) mostrarAviso(tx('Não consegui abrir a pasta.'));
      else if (typeof r === 'string') mostrarAviso(r);
    } catch (x) { dizer(x); } finally { b.disabled = false; }
  }
  else if (a === 'push') {
    b.disabled = true;
    const ligou = await inscreverPush({ csrf: async () => S.dados.csrf, pedirPermissao: true }).catch(() => false);
    $('aj-push').outerHTML = linhaDoPush(!ligou);
  }
  else if (a.startsWith('mais:')) gravarLimite({ agente: a.slice(5), usd: 0.5, liberar: true }, b.closest('.aj-folha'));
  else if (a.startsWith('sozinho:')) mudarSozinho(a.slice(8), b.closest('.aj-folha'));
  else if (a === 'versao') {
    b.disabled = true;
    try { const { versao } = await ler('/api/versao-painel'); if (versao.slice(0, 7) === S.dados.versao) mostrarAviso(tx('Você está na versão mais nova.')); else location.reload(); }
    catch (x) { dizer(x); } finally { b.disabled = false; }
  }
});

addEventListener('hashchange', pintar);
foiParaOMonitor();
try {
  [S.dados, S.perfil] = await Promise.all([ler('/api/ajustes'), ler('/api/perfil')]);
  definirTecnico(S.perfil.tecnico === true);
  pintar();
} catch (e) {
  $('aj-lendo')?.remove();
  $('aj-erro').textContent = e.message; $('aj-erro').hidden = false;
}
document.querySelector('.aj').removeAttribute('aria-busy');
