// Meu perfil: nome e foto (config/perfis/), o uso de hoje e do mês por modelo, os avisos deste aparelho e a senha.
import { idioma, recarregarNoIdioma, tx } from './idioma.mjs';
import { pintarAvatar } from '/trilho.js';
import { chipDoModelo, dolar, nomeDoModelo } from '/modelos-ui.js';
import { mostrarAviso } from '/toast.mjs';
import { esperarTela } from '/espera.mjs';
import { inscreverPush, pushPossivel } from '/push.js';
import { pegarRapido, csrfDaRede } from '/pegar-rapido.mjs';
import { definirTecnico } from '/preferencias.mjs';
const $ = id => document.getElementById(id);
let perfil = null;

function el(tag, classe, texto) { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; }
// O csrf é sempre o da rede (pegar-rapido.mjs): o perfil pode ter aberto do guardado, que não o traz.
async function pedir(rota, corpo) {
  const r = await fetch(rota, { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': await csrfDaRede() }, body: JSON.stringify(corpo) });
  if (r.status === 401) { location.href = '/entrar'; throw new Error(tx('Entre novamente.')); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.erro || tx('Não foi possível salvar. Tente de novo.'));
  return d;
}
function msg(id, texto, erro) { $(id).textContent = texto; $(id).classList.toggle('erro', !!erro); }

function pintar(versao) {
  pintarAvatar(perfil, versao);
  $('p-nome').value = perfil.nome;
  $('p-papel').textContent = perfil.papel === 'dono' ? tx('Dono') : tx('Colaborador');
  $('tirar-foto').hidden = !perfil.foto;
}

// ---- nome ----
async function salvarNome() {
  const nome = $('p-nome').value.trim();
  if (!nome || nome === perfil.nome) { $('p-nome').value = perfil.nome; return; }
  try { perfil = { ...perfil, ...await pedir('/api/perfil/salvar', { nome }) }; pintar(); msg('cracha-msg', ''); mostrarAviso(tx('Nome salvo.')); }
  catch (e) { msg('cracha-msg', e.message, true); }
}
$('p-nome').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('p-nome').blur(); } if (e.key === 'Escape') { $('p-nome').value = perfil.nome; $('p-nome').blur(); } });
$('p-nome').addEventListener('blur', salvarNome);

// ---- foto: clicar no avatar ou soltar a imagem nele ----
const base64 = arquivo => new Promise((ok, falha) => { const l = new FileReader(); l.onload = () => ok(String(l.result).split(',')[1]); l.onerror = falha; l.readAsDataURL(arquivo); });
async function enviarFoto(arquivo) {
  if (!arquivo) return;
  if (!/^image\/(png|jpeg|webp)$/.test(arquivo.type)) return msg('cracha-msg', tx('Use uma foto png, jpg ou webp.'), true);
  if (arquivo.size > 2 * 1024 * 1024) return msg('cracha-msg', tx('A foto passa de 2 MB. Escolha uma menor.'), true);
  msg('cracha-msg', tx('Enviando a foto…'));
  try { perfil = { ...perfil, ...await pedir('/api/perfil/foto', { base64: await base64(arquivo) }) }; pintar(Date.now()); msg('cracha-msg', ''); mostrarAviso(tx('Foto trocada.')); }
  catch (e) { msg('cracha-msg', e.message, true); }
}
$('p-foto').addEventListener('change', e => { enviarFoto(e.target.files[0]); e.target.value = ''; });
const foto = $('foto');
foto.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('p-foto').click(); } });
foto.tabIndex = 0;
for (const t of ['dragenter', 'dragover']) foto.addEventListener(t, e => { e.preventDefault(); foto.classList.add('sobre'); });
for (const t of ['dragleave', 'drop']) foto.addEventListener(t, () => foto.classList.remove('sobre'));
foto.addEventListener('drop', e => { e.preventDefault(); enviarFoto(e.dataTransfer.files[0]); });
$('tirar-foto').addEventListener('click', async () => {
  try { perfil = { ...perfil, ...await pedir('/api/perfil/remover-foto', {}) }; pintar(); msg('cracha-msg', ''); mostrarAviso(tx('Foto tirada.')); }
  catch (e) { msg('cracha-msg', e.message, true); }
});

// ---- uso ----
function listaModelos(ul, itens) {
  const maior = Math.max(...itens.map(i => i.usd), 0);
  ul.replaceChildren(...itens.map(i => {
    const li = el('li'), barra = el('span', 'barra-uso'), preenche = el('i');
    preenche.style.width = (maior ? Math.max(4, i.usd / maior * 100) : 4) + '%'; barra.append(preenche);
    li.append(chipDoModelo(i.modelo), el('b', null, nomeDoModelo(i.modelo)), el('span', 'usd', dolar(i.usd)), barra);
    li.title = `${i.respostas} ${i.respostas === 1 ? tx('resposta') : tx('respostas')}`;
    return li;
  }));
}
function total(id, usd, texto) {
  $(id).textContent = texto ?? dolar(usd); $(id).classList.toggle('sem', !!texto);
  $(id).parentElement.querySelector('.tentar')?.remove();
}
// Leitura que falhou não é "nada usado": diz que não deu para ler e oferece tentar de novo.
function semLeitura(id, lista) {
  // O foco que estava no total (veio de um Tentar de novo) vai para o botão novo, não para o body.
  const comFoco = document.activeElement === $(id);
  total(id, 0, tx('Não consegui ler agora.')); $(lista).replaceChildren();
  const b = el('button', 'tentar', tx('Tentar de novo')); b.type = 'button';
  b.addEventListener('click', () => { total(id, 0, tx('Lendo…')); $(id).tabIndex = -1; $(id).focus(); carregarUso(); });
  $(id).after(b);
  if (comFoco) b.focus();
}
// As duas leituras saem juntas. `guardado`: na abertura, do guardado (pegar-rapido.mjs), e o número novo da rede
// troca o que está na tela; o Tentar de novo vai à rede.
async function carregarUso(guardado = false) {
  const ler = (url, usar) => (guardado ? pegarRapido(url, r => usar(r).catch(() => {})) : fetch(url, { cache: 'no-store' })).then(usar);
  const hoje = async (r) => {
    // O consumo de hoje vem do /api/estado, que é só do dono: para o colaborador, a coluna Hoje não aparece.
    if (r.status === 403) { $('hoje-total').closest('.uso-col').hidden = true; return; }
    if (!r.ok) throw new Error();
    const eu = (await r.json()).consumo?.pessoas?.find(p => p.id === perfil.id);
    // `hoje: null` é o servidor sem ler o uso (falha ou sem OpenClaw): erro de leitura, não dia vazio.
    if (!eu?.hoje) throw new Error();
    total('hoje-total', eu.hoje.usd, !eu.hoje.usd && !eu.hoje.porModelo?.length ? tx('Nada usado hoje.') : null); listaModelos($('hoje-modelos'), eu.hoje.porModelo ?? []);
  };
  const mes = async (r) => {
    if (!r.ok) throw new Error();
    const { mes } = await r.json();
    total('mes-total', mes.reduce((s, m) => s + m.usd, 0), mes.length ? null : tx('Nada usado este mês.'));
    listaModelos($('mes-modelos'), mes);
  };
  await Promise.all([
    ler('/api/estado', hoje).catch(() => semLeitura('hoje-total', 'hoje-modelos')),
    ler('/api/perfil/uso', mes).catch(() => semLeitura('mes-total', 'mes-modelos')),
  ]);
}

// ---- avisos no celular ----
function estadoPush() {
  const est = $('push-estado'), botao = $('push-ligar');
  botao.hidden = true; est.classList.remove('ok');
  if (!pushPossivel()) { est.textContent = tx('Este navegador não recebe avisos por aqui. No celular, abra o painel pela tela de início.'); return; }
  if (Notification.permission === 'granted') { est.textContent = tx('Ligados neste aparelho.'); est.classList.add('ok'); return; }
  if (Notification.permission === 'denied') { est.textContent = tx('Bloqueados neste navegador. Libere as notificações nas configurações do site.'); return; }
  est.textContent = tx('Desligados neste aparelho.'); botao.hidden = false;
}
$('push-ligar').addEventListener('click', async () => {
  $('push-ligar').disabled = true;
  await inscreverPush({ csrf: csrfDaRede, pedirPermissao: true }).catch(() => false);
  $('push-ligar').disabled = false; estadoPush();
});

// ---- senha ----
function abrirSenha(aberto) {
  $('senha-form').hidden = !aberto; $('senha-abrir').setAttribute('aria-expanded', String(aberto)); $('senha-abrir').hidden = aberto;
  if (aberto) $('s-atual').focus(); else { $('senha-form').reset(); msg('senha-msg', ''); $('senha-abrir').focus(); }
}
$('senha-abrir').addEventListener('click', () => abrirSenha(true));
$('senha-cancelar').addEventListener('click', () => abrirSenha(false));
// Digitar no campo marcado tira a marca e a mensagem (mesma regra do formulário de nova pessoa em pessoas.js).
$('senha-form').addEventListener('input', e => { if (e.target.getAttribute('aria-invalid')) { e.target.removeAttribute('aria-invalid'); msg('senha-msg', ''); } });
$('senha-form').addEventListener('submit', async e => {
  e.preventDefault();
  // Campo vazio: o erro fica no formulário, em português, e não no balão do navegador (que vem na língua dele).
  const campos = [['s-atual', tx('Preencha a senha atual.')], ['s-nova', tx('Preencha a senha nova.')], ['s-conf', tx('Repita a senha nova.')]];
  for (const [id] of campos) $(id).removeAttribute('aria-invalid');
  const vazio = campos.find(([id]) => !$(id).value);
  if (vazio) { $(vazio[0]).setAttribute('aria-invalid', 'true'); $(vazio[0]).focus(); return msg('senha-msg', vazio[1], true); }
  const nova = $('s-nova').value;
  if ([...nova].length < perfil.minSenha) return msg('senha-msg', tx`A senha nova precisa de pelo menos ${perfil.minSenha} letras ou números.`, true);
  if (nova !== $('s-conf').value) return msg('senha-msg', tx('As duas senhas novas não são iguais.'), true);
  try {
    const r = await pedir('/api/perfil/senha', { atual: $('s-atual').value, nova });
    $('senha-form').reset(); $('senha-form').hidden = true; $('senha-abrir').hidden = false; $('senha-abrir').setAttribute('aria-expanded', 'false');
    perfil.temSenha = true; mostrarAviso(tx`Senha trocada. Para entrar, use o usuário ${r.usuario}.`, { ms: 6000 });
  } catch (err) { msg('senha-msg', err.message, true); }
});

// ---- idioma: por pessoa; a página recarrega inteira no idioma novo ----
$('idioma').value = idioma;
$('idioma').addEventListener('change', async () => {
  const campo = $('idioma'); campo.disabled = true; msg('idioma-msg', '');
  try { await pedir('/api/perfil/preferencias', { idioma: campo.value }); await recarregarNoIdioma(); }
  catch (e) { campo.value = idioma; msg('idioma-msg', e.message, true); }
  finally { campo.disabled = false; }
});

// ---- detalhes técnicos: por pessoa, padrão desligado ----
function pintarTecnico(ligado) { $('tec-troca').setAttribute('aria-checked', String(ligado)); definirTecnico(ligado); }
$('tec-troca').addEventListener('click', async () => {
  const botao = $('tec-troca'), quer = botao.getAttribute('aria-checked') !== 'true';
  botao.disabled = true; msg('tec-msg', '');
  try { const r = await pedir('/api/perfil/preferencias', { tecnico: quer }); perfil.tecnico = r.tecnico; pintarTecnico(r.tecnico); }
  catch (e) { msg('tec-msg', e.message, true); }
  finally { botao.disabled = false; }
});

// O perfil abre do guardado (pegar-rapido.mjs). O nome e a foto novos da rede repintam o cartão, menos com o nome em
// edição. As seções Voz e Contas do Claude mostram estado vivo (limites, conexão): montam com o perfil da rede.
const lerPerfil = async (r) => {
  if (r.status === 401) location.href = '/entrar';
  const p = await r.json();
  if (!r.ok) throw new Error(p.erro);
  return p;
};
function montarSecoes(p) {
  // A seção Voz só existe para o dono com o módulo ligado (o servidor manda `voz`); sem ela a página é a de sempre.
  // As contas do Claude, idem: só o dono com o módulo contasClaude ligado (o servidor manda `contasClaude`).
  if (p.contasClaude) import('/claude-contas.js').then(m => m.montarContas({ dados: p.contasClaude, pedir, antes: $('senha-titulo').closest('section'), avisar: mostrarAviso })).catch(() => {});
  if (p.voz) import('/voz-perfil.js').then(m => m.montarVoz({ dados: p.voz, pedir, antes: $('senha-titulo').closest('section'), avisar: mostrarAviso })).catch(() => {});
}
await esperarTela(async () => { try {
  const r = await pegarRapido('/api/perfil', async (novo) => {
    try { const p = await lerPerfil(novo); const editando = document.activeElement === $('p-nome'); perfil = editando ? { ...p, nome: perfil.nome } : p; if (!editando) pintar(); pintarTecnico(perfil.tecnico === true); } catch { /* fica o que está na tela */ }
  });
  perfil = await lerPerfil(r);
  pintar(); pintarTecnico(perfil.tecnico === true); estadoPush(); carregarUso(true);
  if (!r.guardada) montarSecoes(perfil);
  else r.rede.then(n => (n?.ok ? lerPerfil(n).then(montarSecoes) : null)).catch(() => {});
} catch (e) { $('erro').textContent = e.message || tx('Não foi possível abrir o perfil.'); $('erro').hidden = false; } });
