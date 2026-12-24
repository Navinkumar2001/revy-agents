// Meu perfil: quem é a pessoa (nome e foto, em config/perfis/) numa cena com o personagem que ela escolheu; embaixo os
// atalhos (senha, Telegram, o que os agentes sabem dela) e a semana. As preferências, a voz e as contas do Claude ficam em Ajustes.
import { tx } from './idioma.mjs';
import { lerJson } from './resposta.mjs';
import { pintarAvatar } from '/trilho.js';
import { mostrarAviso } from '/toast.mjs';
import { esperarTela } from '/espera.mjs';
import { pegarRapido, csrfDaRede } from '/pegar-rapido.mjs';
import { definirTecnico } from '/preferencias.mjs';
import { PERSONAGENS, mostrarPersonagem } from '/personagens.mjs';
import { enquadrar } from '/enquadrar.mjs';
import { montarGoogle } from '/perfil-google.mjs';
import { comEntradaNova } from '/criar-senha.mjs';
const $ = id => document.getElementById(id);
let perfil = null;

// O csrf é sempre o da rede (pegar-rapido.mjs): o perfil pode ter aberto do guardado, que não o traz.
async function pedir(rota, corpo) {
  const r = await fetch(rota, { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': await csrfDaRede() }, body: JSON.stringify(corpo) });
  if (r.status === 401) { location.href = '/entrar'; throw new Error(tx('Entre novamente.')); }
  const d = await lerJson(r);
  if (!r.ok) throw Object.assign(new Error(d.erro || tx('Não foi possível salvar. Tente de novo.')), { codigo: d.codigo });
  return d;
}
const google = montarGoogle({ pedir, avisar: mostrarAviso, semSenha: () => Boolean(perfil.semSenha), desligou: (novo, criouSenha) => { perfil.google = novo; if (criouSenha) { perfil.temSenha = true; delete perfil.semSenha; } pintar(); } });
function msg(id, texto, erro) { $(id).textContent = texto; $(id).classList.toggle('erro', !!erro); }

function pintar(versao) {
  pintarAvatar(perfil, versao);
  $('p-nome').value = perfil.nome;
  $('p-papel').textContent = perfil.papel === 'dono' ? tx('Dono') : tx('Colaborador');
  $('tirar-foto').hidden = !perfil.foto;
  $('ajustar-foto').hidden = !perfil.foto;
  const criar = Boolean(perfil.semSenha); // a primeira senha: não há atual a pedir
  $('senha-titulo').textContent = criar ? tx('Criar senha') : tx('Trocar senha');
  $('senha-nome').textContent = criar ? tx('Criar senha') : tx('Senha');
  $('s-atual').hidden = $('s-atual').previousElementSibling.hidden = criar;
  $('senha-minimo').textContent = tx`Pelo menos ${perfil.minSenha} letras ou números.`;
  pintarCompanhia();
  pintarTelegram();
  google.pintar(perfil.google);
  $('sobre-abrir').hidden = perfil.papel !== 'dono';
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
  mostrarPersonagem($('boneco-img'), p);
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

// ---- Telegram: se a conta está ligada; o dono liga pelo passo das Configurações (para os outros o cartão só mostra o estado) ----
function pintarTelegram() {
  const cartao = $('tg-ligar'), estado = $('tg-estado'), dono = perfil.papel === 'dono';
  cartao.hidden = typeof perfil.telegram !== 'boolean';
  if (dono) cartao.href = '/configuracoes?passo=telegram'; else cartao.removeAttribute('href');
  cartao.title = dono || perfil.telegram ? '' : tx('Não ligado. Quem liga é o dono, em Pessoas.');
  estado.textContent = perfil.telegram ? tx('Conectado') : tx('Não conectado');
  estado.classList.toggle('ok', perfil.telegram === true);
}

// ---- a semana ----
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

// ---- senha: numa janela, por cima da tela ----
const janela = $('senha-janela'), raiz = document.documentElement;
let salvandoSenha = false, desceuFora = false;
$('senha-abrir').addEventListener('click', () => {
  // A página de trás para de rolar; onde há barra de rolagem, o lugar dela fica guardado, para nada andar.
  raiz.classList.toggle('com-barra', innerWidth > raiz.clientWidth);
  raiz.classList.add('janela-aberta');
  janela.showModal(); $(perfil.semSenha ? 's-nova' : 's-atual').focus();
});
$('senha-cancelar').addEventListener('click', () => fecharSenha());
function fecharSenha() { if (!salvandoSenha) janela.close(); }
janela.addEventListener('cancel', e => { if (salvandoSenha) e.preventDefault(); });
// Clique fora fecha, mas só se começou e terminou fora (arrastar texto de dentro para fora não conta).
janela.addEventListener('pointerdown', e => { desceuFora = e.target === janela; });
janela.addEventListener('click', e => { if (e.target === janela && desceuFora) fecharSenha(); });
janela.addEventListener('close', () => {
  raiz.classList.remove('janela-aberta', 'com-barra');
  $('senha-form').reset(); msg('senha-msg', '');
  for (const campo of janela.querySelectorAll('[aria-invalid]')) campo.removeAttribute('aria-invalid');
  $('senha-abrir').focus({ preventScroll: true });
});
// O erro de um campo fica logo embaixo dele; o que não é de um campo só (o servidor recusou) fica no fim do formulário.
function erroNoCampo(id, texto) {
  $(id).setAttribute('aria-invalid', 'true'); $(id).after($('senha-msg')); msg('senha-msg', texto, true); $(id).focus();
}
// Digitar no campo marcado tira a marca e a mensagem (mesma regra do formulário de nova pessoa em pessoas.js).
$('senha-form').addEventListener('input', e => { if (e.target.getAttribute('aria-invalid')) { e.target.removeAttribute('aria-invalid'); msg('senha-msg', ''); } });
$('senha-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (salvandoSenha) return;
  // Campo vazio: o erro fica no formulário, em português, e não no balão do navegador (que vem na língua dele).
  const campos = [['s-atual', tx('Preencha a senha atual.')], ['s-nova', tx('Preencha a senha nova.')], ['s-conf', tx('Repita a senha nova.')]];
  for (const [id] of campos) $(id).removeAttribute('aria-invalid');
  const vazio = campos.find(([id]) => !$(id).hidden && !$(id).value);
  if (vazio) return erroNoCampo(...vazio);
  const nova = $('s-nova').value;
  if ([...nova].length < perfil.minSenha) return erroNoCampo('s-nova', tx`A senha nova precisa de pelo menos ${perfil.minSenha} letras ou números.`);
  if (nova !== $('s-conf').value) return erroNoCampo('s-conf', tx('As duas senhas novas não são iguais.'));
  // Até o servidor responder a janela não fecha, para a resposta não se perder.
  salvandoSenha = $('senha-salvar').disabled = true;
  try {
    const criou = perfil.semSenha, r = await comEntradaNova(() => pedir('/api/perfil/senha', criou ? { nova } : { atual: $('s-atual').value, nova }));
    janela.close();
    perfil.temSenha = true; delete perfil.semSenha; pintar();
    mostrarAviso(criou ? tx`Senha criada. Para entrar, use o usuário ${r.usuario}.` : tx`Senha trocada. Os outros aparelhos saíram da conta. Para entrar, use o usuário ${r.usuario}.`, { ms: 6000 });
  } catch (err) { $('s-conf').after($('senha-msg')); msg('senha-msg', err.message, true); }
  finally { salvandoSenha = $('senha-salvar').disabled = false; }
});

// O perfil abre do guardado (pegar-rapido.mjs). O nome e a foto novos da rede repintam o cartão, menos com o nome em
// edição. A semana monta com o perfil da rede.
const lerPerfil = async (r) => {
  if (r.status === 401) location.href = '/entrar';
  const p = await r.json();
  if (!r.ok) throw new Error(p.erro);
  return p;
};
await esperarTela(async () => { try {
  const r = await pegarRapido('/api/perfil', async (novo) => {
    try { const p = await lerPerfil(novo); const editando = document.activeElement === $('p-nome'); perfil = editando ? { ...p, nome: perfil.nome } : p; if (!editando) pintar(); definirTecnico(perfil.tecnico === true); } catch { /* fica o que está na tela */ }
  });
  perfil = await lerPerfil(r);
  pintar(); definirTecnico(perfil.tecnico === true);
  if (!r.guardada) montarSemana().catch(() => {});
  else r.rede.then(n => (n?.ok ? lerPerfil(n).then(montarSemana) : null)).catch(() => {});
} catch (e) { $('erro').textContent = e.message || tx('Não foi possível abrir o perfil.'); $('erro').hidden = false; } });
