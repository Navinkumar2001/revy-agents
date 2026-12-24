// Meu perfil: quem é a pessoa (nome e foto, em config/perfis/) numa cena com o personagem que ela escolheu; embaixo a
// senha, o Telegram, o que os agentes sabem dela e a semana. As preferências ficam aqui só enquanto não há a página Ajustes.
import { idioma, recarregarNoIdioma, tx } from './idioma.mjs';
import { cidadeDe, fusoDoAparelho, listaDeFusos } from './fuso.mjs';
import { pintarAvatar } from '/trilho.js';
import { mostrarAviso } from '/toast.mjs';
import { esperarTela } from '/espera.mjs';
import { inscreverPush, pushPossivel } from '/push.js';
import { pegarRapido, csrfDaRede } from '/pegar-rapido.mjs';
import { definirTecnico } from '/preferencias.mjs';
import { definirSons, exemplo, sonsLigados } from '/sons.mjs';
import { PERSONAGENS } from '/personagens.mjs';
import { enquadrar } from '/enquadrar.mjs';
const $ = id => document.getElementById(id);
let perfil = null;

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
  $('ajustar-foto').hidden = !perfil.foto;
  $('senha-minimo').textContent = tx`Pelo menos ${perfil.minSenha} letras ou números.`;
  pintarCompanhia();
  pintarTelegram();
  if (perfil.ajustes) $('grupos').hidden = true;
}

// ---- quem fica com a pessoa: o personagem dá o tom da cena, da foto e do nome dela no painel ----
// Nome e fala de cada personagem (os dez do projeto).
const COMPANHIAS = {
  revy: [tx('Revy'), tx('Pronto quando você quiser.')], financas: [tx('Finanças'), tx('Fico de olho nas contas.')], agenda: [tx('Agenda'), tx('Acho um horário livre pra nós.')],
  trabalho: [tx('Trabalho'), tx('Vamos construir alguma coisa?')], prospeccao: [tx('Prospecção'), tx('Vou procurar por você.')], atendimento: [tx('Atendimento'), tx('Essa pode deixar comigo.')],
  saude: [tx('Saúde'), tx('Vamos cuidar de você hoje.')], professor: [tx('Professor'), tx('Qual é a lição de hoje?')], advogado: [tx('Advogado'), tx('Eu leio as letras miúdas.')],
  medico: [tx('Médico'), tx('Me conta como você está.')], chef: [tx('Chef'), tx('O que vamos cozinhar?')], viagem: [tx('Viagem'), tx('Para onde vamos?')],
  designer: [tx('Design'), tx('Vamos deixar bonito.')], dados: [tx('Dados'), tx('Os números contam a história.')], economias: [tx('Economias'), tx('Guardar um pouco já ajuda.')],
  carreira: [tx('Carreira'), tx('Gravata no lugar. Vamos.')], divulgacao: [tx('Divulgação'), tx('Quer que eu espalhe a notícia?')], vendas: [tx('Vendas'), tx('Vamos fechar negócio?')], ideias: [tx('Ideias'), tx('Tive uma ideia agora.')],
};
// Personagem que ainda não tem nome e fala aqui aparece com o próprio id: nenhum quebra a página.
const companhia = id => COMPANHIAS[id] ?? [id[0].toUpperCase() + id.slice(1), tx('Pronto quando você quiser.')];
const escolhido = () => (PERSONAGENS.includes(perfil.companheiro) ? perfil.companheiro : 'revy');
function pula() { const i = $('boneco-img'); i.classList.remove('pula'); void i.offsetWidth; i.classList.add('pula'); }
function pintarCompanhia() {
  const p = escolhido(), cena = $('cena');
  cena.className = `cena tom-${p}`;
  $('boneco-img').src = `/personagens/${p}.png`;
  $('boneco').setAttribute('aria-label', companhia(p)[0]);
  $('fala').textContent = companhia(p)[1];
  const caixa = $('rostos');
  if (!caixa.childElementCount) caixa.append(...PERSONAGENS.map(id => {
    const b = document.createElement('button'), i = document.createElement('img');
    b.type = 'button'; b.className = `tom-${id}`; b.dataset.personagem = id; b.title = companhia(id)[0]; b.setAttribute('aria-label', companhia(id)[0]);
    i.src = `/personagens/${id}-rosto.png`; i.alt = ''; b.append(i);
    b.addEventListener('click', () => escolherCompanhia(id));
    return b;
  }));
  for (const b of caixa.children) b.setAttribute('aria-pressed', String(b.dataset.personagem === p));
}
async function escolherCompanhia(id) {
  const antes = perfil.companheiro;
  if (id === escolhido()) return pula();
  msg('companhia-msg', '');
  perfil.companheiro = id; pintar(); pula();
  try { await pedir('/api/perfil/preferencias', { companheiro: id }); }
  catch (e) { perfil.companheiro = antes; pintar(); msg('companhia-msg', e.message, true); }
}
$('boneco').addEventListener('click', pula);

// ---- Telegram: se a conta está ligada; o dono liga pelo passo das Configurações ----
function pintarTelegram() {
  $('tg-bloco').hidden = typeof perfil.telegram !== 'boolean';
  if ($('tg-bloco').hidden) return;
  const dono = perfil.papel === 'dono', estado = $('tg-estado'), link = $('tg-ligar');
  estado.textContent = perfil.telegram ? tx('Ligado: os agentes falam com você por lá.') : dono ? tx('Sua conta ainda não está ligada.') : tx('Não ligado. Quem liga é o dono, em Pessoas.');
  estado.classList.toggle('ok', perfil.telegram);
  link.hidden = !dono;
  link.textContent = perfil.telegram ? tx('Ver') : tx('Ligar');
}

// ---- sobre a pessoa (o dono, o que está no USER.md, pela mesma leitura da Memória) e a semana ----
async function montarSobre() {
  if (perfil.papel !== 'dono') return;
  const r = await fetch('/api/perfil/memoria', { cache: 'no-store' });
  if (!r.ok) return;
  const quem = (await r.json()).quem ?? [];
  $('sobre-lista').replaceChildren(...(quem.length ? quem.slice(0, 3) : [{ texto: tx('Nada anotado ainda. Conte na conversa o que a Revy deve saber.') }]).map(i => {
    const li = document.createElement('li'); li.textContent = i.texto; return li;
  }));
  $('sobre-bloco').hidden = false;
}
async function montarSemana() {
  const r = await fetch('/api/perfil/semana', { cache: 'no-store' });
  if (!r.ok) return;
  const { agentes = [] } = await r.json();
  $('semana-lista').replaceChildren(...agentes.map(a => {
    const p = PERSONAGENS.includes(a.personagem) ? a.personagem : 'revy', li = document.createElement('li'), link = document.createElement('a'), i = document.createElement('img'), t = document.createElement('span');
    li.className = `tom-${p}`;
    link.href = a.id === 'revy' ? '/conversa' : `/conversa?agente=${encodeURIComponent(a.id)}`;
    i.src = `/personagens/${p}-rosto.png`; i.alt = '';
    const nome = document.createElement('b'), quantas = document.createElement('small'), ultima = document.createElement('small');
    nome.textContent = a.nome; quantas.textContent = a.conversas === 1 ? tx('1 conversa') : tx`${a.conversas} conversas`;
    ultima.textContent = a.ultima; ultima.className = 'ultima';
    t.append(nome, quantas, ultima); link.append(i, t); li.append(link);
    return li;
  }));
  if (!agentes.length) { const li = document.createElement('li'); li.className = 'vazio'; li.textContent = tx('Nenhuma conversa nesta semana. O que você pedir aos agentes aparece aqui.'); $('semana-lista').append(li); }
  $('semana').hidden = false;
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

// ---- foto: o botão, clicar no avatar ou soltar a imagem nele ----
// A foto passa sempre pelo enquadramento: sobe o quadrado já recortado, então o arquivo escolhido pode ser grande.
async function enviarFoto(arquivo, ok = tx('Foto trocada.')) {
  if (!arquivo) return;
  if (!/^image\/(png|jpeg|webp)$/.test(arquivo.type)) return msg('cracha-msg', tx('Use uma foto png, jpg ou webp.'), true);
  if (arquivo.size > 20 * 1024 * 1024) return msg('cracha-msg', tx('A foto passa de 20 MB. Escolha uma menor.'), true);
  msg('cracha-msg', '');
  let imagem;
  try { imagem = await createImageBitmap(arquivo); } catch { return msg('cracha-msg', tx('Não consegui abrir essa imagem.'), true); }
  const base64 = await enquadrar(imagem);
  imagem.close();
  if (!base64) return;
  msg('cracha-msg', tx('Enviando a foto…'));
  try { perfil = { ...perfil, ...await pedir('/api/perfil/foto', { base64 }) }; pintar(Date.now()); msg('cracha-msg', ''); mostrarAviso(ok); }
  catch (e) { msg('cracha-msg', e.message, true); }
}
// Reenquadrar a foto de hoje (só o quadrado é guardado).
$('ajustar-foto').addEventListener('click', async () => {
  try {
    const r = await fetch(`/api/perfil/foto?pessoa=${encodeURIComponent(perfil.id)}&v=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error();
    await enviarFoto(await r.blob(), tx('Foto ajustada.'));
  } catch { msg('cracha-msg', tx('Não consegui abrir essa imagem.'), true); }
});
$('p-foto').addEventListener('change', e => { enviarFoto(e.target.files[0]); e.target.value = ''; });
const foto = $('foto');
$('trocar-foto').addEventListener('click', () => $('p-foto').click());
for (const t of ['dragenter', 'dragover']) foto.addEventListener(t, e => { e.preventDefault(); foto.classList.add('sobre'); });
for (const t of ['dragleave', 'drop']) foto.addEventListener(t, () => foto.classList.remove('sobre'));
foto.addEventListener('drop', e => { e.preventDefault(); enviarFoto(e.dataTransfer.files[0]); });
$('tirar-foto').addEventListener('click', async () => {
  try { perfil = { ...perfil, ...await pedir('/api/perfil/remover-foto', {}) }; pintar(); $('trocar-foto').focus(); msg('cracha-msg', ''); mostrarAviso(tx('Foto tirada.')); }
  catch (e) { msg('cracha-msg', e.message, true); }
});

// ---- avisos no celular ----
// `falhou`: a permissão pode ter saído e a inscrição não; aí não dá para dizer que está ligado.
function estadoPush(falhou = false) {
  const est = $('push-estado'), botao = $('push-ligar');
  botao.hidden = true; est.classList.remove('ok', 'erro');
  if (!pushPossivel()) { est.textContent = tx('Este navegador não recebe avisos por aqui. No celular, abra o painel pela tela de início.'); return; }
  if (falhou && Notification.permission !== 'denied') { est.textContent = tx('Não consegui ativar agora. Tente de novo.'); est.classList.add('erro'); botao.hidden = false; return; }
  if (Notification.permission === 'granted') { est.textContent = tx('Ligados neste aparelho.'); est.classList.add('ok'); return; }
  if (Notification.permission === 'denied') { est.textContent = tx('Bloqueados neste navegador. Libere as notificações nas configurações do site.'); return; }
  est.textContent = tx('Desligados neste aparelho. Ative para saber quando um agente precisar de você.'); botao.hidden = false;
}
$('push-ligar').addEventListener('click', async () => {
  $('push-ligar').disabled = true;
  const ligou = await inscreverPush({ csrf: csrfDaRede, pedirPermissao: true }).catch(() => false);
  $('push-ligar').disabled = false; estadoPush(!ligou);
});

// ---- senha ----
function abrirSenha(aberto) {
  $('senha-form').hidden = !aberto; $('senha-abrir').setAttribute('aria-expanded', String(aberto)); $('senha-abrir').hidden = aberto;
  if (aberto) $('s-atual').focus(); else { $('senha-form').reset(); msg('senha-msg', ''); $('senha-abrir').focus(); }
}
$('senha-abrir').addEventListener('click', () => abrirSenha(true));
$('senha-cancelar').addEventListener('click', () => abrirSenha(false));
// O erro de um campo fica logo embaixo dele; o que não é de um campo só (o servidor recusou) fica no fim do formulário.
function erroNoCampo(id, texto) {
  $(id).setAttribute('aria-invalid', 'true'); $(id).after($('senha-msg')); msg('senha-msg', texto, true); $(id).focus();
}
// Digitar no campo marcado tira a marca e a mensagem (mesma regra do formulário de nova pessoa em pessoas.js).
$('senha-form').addEventListener('input', e => { if (e.target.getAttribute('aria-invalid')) { e.target.removeAttribute('aria-invalid'); msg('senha-msg', ''); } });
$('senha-form').addEventListener('submit', async e => {
  e.preventDefault();
  // Campo vazio: o erro fica no formulário, em português, e não no balão do navegador (que vem na língua dele).
  const campos = [['s-atual', tx('Preencha a senha atual.')], ['s-nova', tx('Preencha a senha nova.')], ['s-conf', tx('Repita a senha nova.')]];
  for (const [id] of campos) $(id).removeAttribute('aria-invalid');
  const vazio = campos.find(([id]) => !$(id).value);
  if (vazio) return erroNoCampo(...vazio);
  const nova = $('s-nova').value;
  if ([...nova].length < perfil.minSenha) return erroNoCampo('s-nova', tx`A senha nova precisa de pelo menos ${perfil.minSenha} letras ou números.`);
  if (nova !== $('s-conf').value) return erroNoCampo('s-conf', tx('As duas senhas novas não são iguais.'));
  try {
    const r = await pedir('/api/perfil/senha', { atual: $('s-atual').value, nova });
    $('senha-form').reset(); $('senha-form').hidden = true; $('senha-abrir').hidden = false; $('senha-abrir').setAttribute('aria-expanded', 'false'); $('senha-abrir').focus();
    perfil.temSenha = true; mostrarAviso(tx`Senha trocada. Os outros aparelhos saíram da conta. Para entrar, use o usuário ${r.usuario}.`, { ms: 6000 });
  } catch (err) { $('s-conf').after($('senha-msg')); msg('senha-msg', err.message, true); }
});

// ---- fuso: um só, da casa toda; só o dono vê. A lista é a do navegador, por região, com o do aparelho no topo ----
function montarFuso(atual) {
  const campo = $('fuso'), aparelho = fusoDoAparelho(), regioes = new Map();
  const opcao = (f, texto) => { const o = document.createElement('option'); o.value = f; o.textContent = texto; return o; };
  for (const f of listaDeFusos(atual)) {
    const [regiao, ...resto] = f.split('/'), nome = resto.length ? regiao : tx('Outros');
    if (!regioes.has(nome)) regioes.set(nome, []);
    regioes.get(nome).push(opcao(f, resto.length > 1 ? resto.join(', ').replace(/_/g, ' ') : cidadeDe(f)));
  }
  if (aparelho && aparelho !== atual) { const g = document.createElement('optgroup'); g.label = tx('Deste aparelho'); g.append(opcao(aparelho, cidadeDe(aparelho))); campo.append(g); }
  for (const [nome, opcoes] of regioes) { const g = document.createElement('optgroup'); g.label = nome; g.append(...opcoes); campo.append(g); }
  campo.value = atual;
  campo.addEventListener('change', async () => {
    campo.disabled = true; msg('fuso-msg', '');
    try { await pedir('/api/perfil/fuso', { fuso: campo.value }); await recarregarNoIdioma(); }
    catch (e) { campo.value = atual; msg('fuso-msg', e.message, true); }
    finally { campo.disabled = false; }
  });
  $('fuso-bloco').hidden = false;
}

// ---- idioma: por pessoa; a página recarrega inteira no idioma novo ----
$('idioma').value = idioma;
$('idioma').addEventListener('change', async () => {
  const campo = $('idioma'); campo.disabled = true; msg('idioma-msg', '');
  try { await pedir('/api/perfil/preferencias', { idioma: campo.value }); await recarregarNoIdioma(); }
  catch (e) { campo.value = idioma; msg('idioma-msg', e.message, true); }
  finally { campo.disabled = false; }
});

// ---- sons: deste navegador; ligar toca um exemplo ----
$('sons-troca').setAttribute('aria-checked', String(sonsLigados()));
$('sons-troca').addEventListener('click', () => {
  const quer = !sonsLigados();
  definirSons(quer); $('sons-troca').setAttribute('aria-checked', String(sonsLigados()));
  if (quer) exemplo();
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
  // A linha Voz (nas preferências) só existe para o dono com o módulo ligado (o servidor manda `voz`); sem ela a página é a de sempre.
  // As contas do Claude, um grupo antes de Segurança, idem: só o dono com o módulo contasClaude ligado (o servidor manda `contasClaude`).
  if (p.fuso) montarFuso(p.fuso);
  montarSobre().catch(() => {});
  montarSemana().catch(() => {});
  if (p.ajustes) return;
  if (p.contasClaude) import('/claude-contas.js').then(m => m.montarContas({ dados: p.contasClaude, pedir, antes: $('contas-aqui'), avisar: mostrarAviso })).catch(() => {});
  if (p.voz) import('/voz-perfil.js').then(m => m.montarVoz({ dados: p.voz, pedir, antes: $('tec-bloco'), avisar: mostrarAviso })).catch(() => {});
}
await esperarTela(async () => { try {
  const r = await pegarRapido('/api/perfil', async (novo) => {
    try { const p = await lerPerfil(novo); const editando = document.activeElement === $('p-nome'); perfil = editando ? { ...p, nome: perfil.nome } : p; if (!editando) pintar(); pintarTecnico(perfil.tecnico === true); } catch { /* fica o que está na tela */ }
  });
  perfil = await lerPerfil(r);
  pintar(); pintarTecnico(perfil.tecnico === true); estadoPush();
  if (!r.guardada) montarSecoes(perfil);
  else r.rede.then(n => (n?.ok ? lerPerfil(n).then(montarSecoes) : null)).catch(() => {});
} catch (e) { $('erro').textContent = e.message || tx('Não foi possível abrir o perfil.'); $('erro').hidden = false; } });
