import { idioma, locale, tx } from './idioma.mjs';
import { dataDoTexto } from './fato-texto.mjs';
import { nomeDoLogin } from './claude-code.mjs';
import { mostrarAviso } from './toast.mjs';
const $ = id => document.getElementById(id);
const EXT = ['pdf', 'docx', 'xlsx', 'pptx', 'csv', 'txt', 'md', 'png', 'jpg', 'jpeg'];
const MAX = 20 * 1048576;
const MAX_IMAGEM = 2 * 1048576, TIPOS_IMAGEM = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_INSTR = 20000;
// Memória do projeto: `temMemoria` vem de /api/projetos (só o dono, com o módulo ligado); `mem` é a leitura de /memoria.
let mem = null, aba = 'instrucoes', aberto = null, criando = null, temMemoria = false, nomeCasa = '';
let csrf, atual = null, ocupado = false, pessoas = [], nomes = {}, skills = [], rotinas = [], contasClaude = null;
// Imagem escolhida antes de o projeto existir: vai junto depois do Criar. `previa` é o blob: da tela.
let imagemPendente = null, previa = null;
function aviso(id, texto) { $(id).textContent = texto ?? ''; $(id).hidden = !texto; }
async function resposta(r) {
  if (r.status === 401) { location.href = '/entrar'; throw new Error(tx('Entre novamente.')); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.erro || tx('Não foi possível concluir. Tente de novo.'));
  return d;
}
const pedir = (rota, corpo) => fetch(rota, { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }).then(resposta);
const buscar = rota => fetch(rota, { cache: 'no-store' }).then(resposta);
function el(tag, classe, texto) { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; }
function h(tag, classe, ...filhos) { const e = el(tag, classe); for (const f of filhos.flat()) if (f != null && f !== false) e.append(f); return e; }
const tamanho = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
function travar(v) { ocupado = v; for (const b of [$('novo'), $('salvar'), $('enviar-arq'), $('arquivar'), $('arquivar-sim'), $('buscar-colheita'), $('remover-imagem')]) b.disabled = v || !csrf; }
// `proj-msg` só diz o que está em andamento; o "deu certo" vai no aviso (toast). Sem `ok`, quem chamou avisa depois.
async function agir(fn, ok) {
  if (ocupado) return null;
  travar(true); aviso('proj-erro', null); aviso('proj-msg', tx('Salvando…'));
  // O resultado do git (d.commit) não aparece para o dono: o aviso diz só o que aconteceu com o projeto.
  try { const d = await fn(); aviso('proj-msg', null); if (ok) mostrarAviso(ok); return d; }
  catch (e) { aviso('proj-msg', null); aviso('proj-erro', e.message); return null; }
  finally { travar(false); }
}
function mostrar(tela) { if (tela === 'lista') { mem = null; criando = null; sincronizarPop(); } $('lista-tela').hidden = tela !== 'lista'; $('form-tela').hidden = tela !== 'form'; $('cabeca-lista').hidden = tela !== 'lista'; if (tela === 'form' && !atual) $('p-nome').focus(); }
// Tons da paleta da Revy (revy-tokens.css) para o crachá; "Outra cor" abre o seletor do navegador.
const AMOSTRAS = [['#FAFAFA', tx('Branco')], ['#D4D4D4', tx('Prata')], ['#A3A3A3', tx('Névoa')], ['#737373', tx('Cinza')], ['#525252', tx('Chumbo')], ['#262626', tx('Linha')], ['#0A0A0A', tx('Preto')]];
function amostras() {
  $('amostras').replaceChildren(...AMOSTRAS.map(([hex, nome]) => {
    const b = el('button', 'amostra'); b.type = 'button'; b.style.setProperty('--c', hex); b.dataset.cor = hex;
    b.setAttribute('aria-label', nome); b.title = nome;
    b.addEventListener('click', () => { $('p-cor-hex').value = hex; $('p-cor').value = hex.toLowerCase(); cracha(); });
    return b;
  }));
}
const urlImagem = (slug, im) => im ? `/api/projetos/${encodeURIComponent(slug)}/imagem?v=${im.versao}` : null;
function foto(src) { const i = el('img'); i.src = src; i.alt = ''; i.decoding = 'async'; return i; }
// O crachá mostra o projeto como vai aparecer na lista enquanto a pessoa preenche.
// A imagem, quando há, toma o lugar da letra; a cor continua sendo a do projeto.
function cracha() {
  const hex = /^#[0-9A-Fa-f]{6}$/.test($('p-cor-hex').value) ? $('p-cor-hex').value.toUpperCase() : '#A3A3A3';
  const ico = $('cracha-ico'), nome = $('p-nome').value.trim();
  const src = previa ?? (atual ? urlImagem(atual.slug, atual.imagem) : null);
  if (src) $('cracha-letra').replaceChildren(foto(src));
  else $('cracha-letra').textContent = nome ? [...nome][0].toUpperCase() : '?';
  ico.classList.toggle('com-imagem', !!src);
  ico.style.background = hex; ico.style.color = contraste(hex);
  for (const b of $('amostras').children) b.setAttribute('aria-pressed', String(b.dataset.cor === hex));
  const tem = !!src;
  $('remover-imagem').hidden = !tem;
  $('cracha-ico').setAttribute('aria-label', tem ? tx('Trocar a imagem do projeto') : tx('Pôr uma imagem no projeto'));
}
function limparPrevia() { if (previa) URL.revokeObjectURL(previa); previa = null; imagemPendente = null; }

function contraste(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#0A0A0A' : '#FAFAFA';
}
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
function contas(c) {
  const itens = [
    c.atrasados ? ['vencido', plural(c.atrasados, tx('atrasado'), tx('atrasados'))] : null,
    c.sim ? ['sim', tx`${c.sim} ${c.sim === 1 ? tx('pede') : tx('pedem')} seu sim`] : null,
    !c.atrasados && !c.sim ? ['ok', tx('em dia')] : null,
  ].filter(Boolean);
  return h('span', 'contas', itens.map(([k, t]) => h('span', 'conta ' + k, t)));
}
function cartoes(projetos) {
  const ul = $('cartoes'); ul.replaceChildren();
  if (!projetos.length) ul.append(el('li', 'vazio', tx('Nenhum projeto ainda.')));
  for (const p of projetos) {
    const fixo = p.slug === '_casa';
    const li = el('li'), b = el('button', 'cartao' + (fixo ? ' fixo' : '')); b.type = 'button';
    const cor = p.cor ?? '#D4D4D4';
    const ico = el('span', 'ico', p.imagem ? null : fixo ? '⌂' : [...p.nome][0].toUpperCase()); ico.style.background = cor; ico.style.color = contraste(cor); ico.setAttribute('aria-hidden', 'true');
    if (p.imagem) { ico.classList.add('com-imagem'); ico.append(foto(urlImagem(p.slug, p.imagem))); }
    const n = (p.colaboradores || []).length;
    b.append(ico, el('b', null, p.nome), el('span', 'desc', fixo ? tx('Regras e notas gerais') : p.descricao || (n ? tx`${n} ${n === 1 ? tx('pessoa') : tx('pessoas')} além do dono` : tx('Só o dono vê'))), ...(p.contagem ? [contas(p.contagem)] : []));
    b.addEventListener('click', () => abrir(p.slug));
    li.append(b); ul.append(li);
  }
}
async function lista() {
  // A lista de skills sai junto com a dos projetos, não depois dela. Os dois da rede: a tela edita projeto em cima deles.
  const lendoSkills = buscar('/api/skills/lista');
  lendoSkills.catch(() => {});
  const d = await buscar('/api/projetos');
  csrf = d.csrf; pessoas = d.pessoas; nomes = d.nomes ?? {};
  temMemoria = d.memoria === true; nomeCasa = d.projetos.find(p => p.slug === '_casa')?.nome ?? '';
  contasClaude = d.contasClaude ?? null;
  contasDoClaude();
  try { skills = (await lendoSkills).skills ?? []; } catch { skills = []; }
  cartoes(d.projetos); travar(false);
  $('importar').hidden = false;
}
// Conta padrão do Claude: o campo só aparece com o módulo das contas ligado.
function contasDoClaude() {
  $('conta-caixa').hidden = !contasClaude;
  if (!contasClaude) return;
  const sem = el('option', null, tx('Sem padrão')); sem.value = '';
  $('p-conta').replaceChildren(sem, ...contasClaude.contas.map(c => { const o = el('option', null, nomeDoLogin(c.nome)); o.value = c.nome; return o; }));
}

function colheita(itens) {
  const ul = $('colheita'); ul.replaceChildren();
  if (!itens.length) ul.append(el('li', null, tx('Nenhum projeto do claude.ai colhido ainda.')));
  for (const c of itens) {
    const li = el('li');
    const detalhe = `${c.arquivos} arquivo${c.arquivos === 1 ? '' : 's'}${c.temInstrucoes ? '' : tx(' · sem instruções')}`;
    const nome = el('span', 'nome', `${c.nome} · ${detalhe}`), acoes = el('span', 'acoes');
    const b = el('button', null, tx('Importar')); b.type = 'button';
    b.addEventListener('click', () => importar(c.nome));
    acoes.append(b); li.append(nome, acoes); ul.append(li);
  }
}
async function buscarColheita() {
  if (ocupado) return;
  travar(true); aviso('proj-erro', null); aviso('proj-msg', tx('Buscando…'));
  try {
    const d = await buscar('/api/projetos/colheita');
    colheita(d.colheita);
    const n = d.colheita.length;
    aviso('proj-msg', null);
    mostrarAviso(n ? tx`${n} projeto${n === 1 ? '' : 's'} do claude.ai encontrado${n === 1 ? '' : 's'}.` : tx('Nenhum projeto do claude.ai colhido ainda.'));
  } catch (e) { aviso('proj-msg', null); aviso('proj-erro', e.message); }
  finally { travar(false); }
}
async function importar(nome) {
  if (ocupado) return;
  travar(true); aviso('proj-erro', null); aviso('proj-msg', tx('Importando…'));
  try {
    const d = await pedir('/api/projetos/importar', { nome });
    aviso('proj-msg', null); mostrarAviso(tx`"${nome}" importado.`);
    await lista();
  } catch (e) { aviso('proj-msg', null); aviso('proj-erro', e.message); }
  finally { travar(false); }
}
$('buscar-colheita').addEventListener('click', buscarColheita);

function colabs(marcados) {
  $('colabs').replaceChildren(...(pessoas.length ? pessoas.map(p => {
    const l = el('label'), c = el('input'); c.type = 'checkbox'; c.value = p; c.checked = marcados.includes(p);
    l.append(c, document.createTextNode(nomes[p] ?? p)); return l;
  }) : [el('span', 'ajuda', tx('Nenhuma outra pessoa cadastrada.'))]));
}
function skillsDoProjeto(marcados) {
  $('skills-proj').replaceChildren(...(skills.length ? skills.map(s => {
    const l = el('label'), c = el('input'); c.type = 'checkbox'; c.value = s.nome; c.checked = marcados.includes(s.nome);
    if (s.descricao) l.title = s.descricao;
    l.append(c, document.createTextNode(s.titulo || s.nome)); return l;
  }) : [el('span', 'ajuda', tx('Nenhuma skill cadastrada.'))]));
}
function preencher(p) {
  $('p-nome').value = p?.nome ?? ''; $('p-desc').value = p?.descricao ?? '';
  const cor = p?.cor ?? '#A3A3A3'; $('p-cor').value = cor.toLowerCase(); $('p-cor-hex').value = cor.toUpperCase();
  $('p-instr').value = p?.instrucoes ?? '';
  colabs(p?.colaboradores ?? []);
  skillsDoProjeto(p?.skills ?? []);
  $('p-conta').value = p?.contaClaude ?? '';
  limparPrevia(); fecharSugestao(); contar();
  $('form-titulo').textContent = p ? p.nome : tx('Novo projeto');
  $('salvar').textContent = p ? tx('Salvar alterações') : tx('Criar projeto');
  cracha();
  $('extras').hidden = !p;
  $('confirma-arquivar').hidden = true; $('mais-proj-caixa').hidden = !p; abrirMais(false);
  if (p) arquivos(p.arquivos);
}
function arquivos(lista) {
  const ul = $('arquivos'); ul.replaceChildren();
  if (!lista.length) ul.append(el('li', null, tx('Nenhum arquivo ainda.')));
  for (const a of lista) {
    const li = el('li'), nome = el('span', 'nome', `${a.nome} · ${tamanho(a.tamanho)}`), acoes = el('span', 'acoes');
    const base = `/api/projetos/${atual.slug}/arquivo/${encodeURIComponent(a.nome)}`;
    const baixar = el('a', 'botao', tx('Baixar')); baixar.href = base; baixar.setAttribute('download', a.nome);
    const rem = el('button', null, tx('Remover')); rem.type = 'button';
    const conf = el('span', null, tx('Remover? ')); conf.hidden = true;
    const sim = el('button', null, tx('Sim')), nao = el('button', null, tx('Não')); sim.type = nao.type = 'button';
    conf.append(sim, ' ', nao);
    rem.addEventListener('click', () => { rem.hidden = true; conf.hidden = false; });
    nao.addEventListener('click', () => { rem.hidden = false; conf.hidden = true; });
    sim.addEventListener('click', async () => {
      const d = await agir(() => pedir('/api/projetos/remover-arquivo', { slug: atual.slug, nome: a.nome }), tx('Arquivo removido.'));
      if (d) recarregar(); else { rem.hidden = false; conf.hidden = true; }
    });
    acoes.append(baixar, rem, conf); li.append(nome, acoes); ul.append(li);
  }
}
async function recarregar() { try { atual = await buscar('/api/projetos/' + atual.slug); arquivos(atual.arquivos); } catch (e) { aviso('proj-erro', e.message); } }
async function abrir(slug) {
  aviso('proj-erro', null); aviso('proj-msg', null);
  rotinas = []; mem = null; aberto = null; criando = null; semAbas();
  if (temMemoria && slug === '_casa') {
    atual = { slug, nome: nomeCasa, casa: true };
    try { await carregarMem(); } catch (e) { atual = null; aviso('proj-erro', e.message); return; }
    $('form-titulo').textContent = nomeCasa; $('casa-cab').querySelector('h1').textContent = nomeCasa; $('mais-proj-caixa').hidden = true; $('confirma-arquivar').hidden = true;
    mostrar('form'); trocarAba('memoria');
    history.replaceState(null, '', '/projetos?projeto=' + encodeURIComponent(slug));
    return;
  }
  try { atual = await buscar('/api/projetos/' + slug); } catch (e) { aviso('proj-erro', e.message); return; }
  try { rotinas = (await buscar('/api/projetos/' + slug + '/rotinas')).rotinas ?? []; } catch { rotinas = []; }
  if (temMemoria) { try { await carregarMem(); } catch { mem = null; } }
  preencher(atual); mostrar('form');
  if (mem) trocarAba(mem.pendencias.length ? 'pendencias' : 'memoria');
  history.replaceState(null, '', '/projetos?projeto=' + encodeURIComponent(slug));
}
function dados() {
  return { nome: $('p-nome').value.trim(), descricao: $('p-desc').value.trim(), icone: '', cor: $('p-cor-hex').value.trim(), colaboradores: [...$('colabs').querySelectorAll('input:checked')].map(c => c.value), skills: [...$('skills-proj').querySelectorAll('input:checked')].map(c => c.value), ...(contasClaude ? { contaClaude: $('p-conta').value || null } : {}) };
}
$('novo').addEventListener('click', () => { history.replaceState(null, '', '/projetos'); atual = null; mem = null; semAbas(); aviso('proj-erro', null); aviso('proj-msg', null); preencher(null); mostrar('form'); });
$('voltar').addEventListener('click', async () => { history.replaceState(null, '', '/projetos'); aviso('proj-erro', null); aviso('proj-msg', null); mostrar('lista'); try { await lista(); } catch (e) { aviso('proj-erro', e.message); } });
$('p-cor').addEventListener('input', () => { $('p-cor-hex').value = $('p-cor').value.toUpperCase(); cracha(); });
$('p-cor-hex').addEventListener('input', () => { if (/^#[0-9A-Fa-f]{6}$/.test($('p-cor-hex').value)) $('p-cor').value = $('p-cor-hex').value.toLowerCase(); cracha(); });
$('p-nome').addEventListener('input', cracha);
amostras();
$('form-proj').addEventListener('submit', async e => {
  e.preventDefault();
  if (atual) {
    const d = await agir(() => pedir('/api/projetos/salvar', { slug: atual.slug, ...dados(), instrucoes: $('p-instr').value }), tx('Projeto salvo.'));
    if (d) { atual = { ...atual, ...dados(), instrucoes: $('p-instr').value }; $('form-titulo').textContent = atual.nome; }
  } else {
    const pendente = imagemPendente;
    const d = await agir(() => pedir('/api/projetos/criar', { ...dados(), instrucoes: $('p-instr').value }));
    if (d) {
      let msg = tx('Projeto criado.'), falhou = null;
      // O projeto já existe; se a imagem falhar, ele fica sem ela e o aviso diz o porquê.
      if (pendente) try { await enviarImagem(d.slug, pendente); msg = tx('Projeto criado com a imagem.'); } catch (e) { falhou = tx`O projeto foi criado, mas a imagem não: ${e.message}`; }
      await abrir(d.slug); if (falhou) aviso('proj-erro', falhou); else mostrarAviso(msg);
    }
  }
});
// O aviso descreve o que removerProjeto (ops/empresa/projetos.mjs) faz de fato: move a pasta inteira para
// Archives/projetos/, passa a linha do índice para Encerrados e não mexe em config/crons.json, então
// as rotinas do projeto ficam cadastradas e falham ("projeto não encontrado") a cada horário.
function efeitosDoArquivo(p) {
  const n = rotinas.length, col = p.colaboradores ?? [];
  const itens = [
    tx`A pasta Projects/${p.slug}/ vai inteira para Archives/projetos/${p.slug}/: instruções, memória, arquivos e imagem. Nada é apagado.`,
    tx('O projeto sai desta lista e, no índice de projetos, passa de Ativos para Encerrados. Conversas novas neste projeto deixam de abrir.'),
    n ? tx`${n === 1 ? tx('A rotina deste projeto continua cadastrada') : tx`As ${n} rotinas deste projeto continuam cadastradas`}, mas ${n === 1 ? 'para' : 'param'} de rodar: cada horário vira uma falha "projeto não encontrado". Apague-${n === 1 ? 'a' : 'as'} em Rotinas antes, se não quiser esses avisos.` : tx('O projeto não tem rotinas, então nenhuma tarefa agendada é afetada.'),
    col.length ? tx`Quem vê continua igual: além do dono, ${col.join(', ')} ainda ${col.length === 1 ? tx('lê') : tx('leem')} a pasta arquivada pelo agente.` : tx('Só o dono continua com acesso à pasta arquivada.'),
    tx`Não há botão para desfazer. Para voltar, alguém precisa mover a pasta de Archives/projetos/${p.slug}/ de volta para Projects/ e a linha do índice de Encerrados para Ativos.`,
  ];
  return itens.map(t => el('li', null, t));
}
function confirmarArquivo(abrir) {
  $('confirma-arquivar').hidden = !abrir; abrirMais(false);
  if (!abrir) { $('mais-proj').focus(); return; }
  $('arquivar-titulo').textContent = tx`Você vai arquivar ${atual.nome}.`;
  $('arquivar-sim').textContent = tx`Arquivar ${atual.nome}`;
  $('arquivar-efeitos').replaceChildren(...efeitosDoArquivo(atual));
  $('confirma-arquivar').focus();
}
// Arquivar fica guardado no menu "⋯" ao lado do caminho: é raro e não tem volta.
function abrirMais(aberto) { $('mais-menu').hidden = !aberto; $('mais-proj').setAttribute('aria-expanded', String(aberto)); if (aberto) $('arquivar').focus(); }
$('mais-proj').addEventListener('click', () => abrirMais($('mais-menu').hidden));
$('mais-menu').addEventListener('keydown', e => { if (e.key === 'Escape') { abrirMais(false); $('mais-proj').focus(); } });
document.addEventListener('click', e => { if (!$('mais-menu').hidden && !e.target.closest('.mais-proj')) abrirMais(false); });
$('arquivar').addEventListener('click', () => confirmarArquivo(true));
$('arquivar-nao').addEventListener('click', () => confirmarArquivo(false));
$('confirma-arquivar').addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); confirmarArquivo(false); } });
$('arquivar-sim').addEventListener('click', async () => {
  const nome = atual.nome;
  const d = await agir(() => pedir('/api/projetos/remover', { slug: atual.slug }));
  if (d) { atual = null; mostrar('lista'); try { await lista(); } catch (e) { aviso('proj-erro', e.message); } mostrarAviso(`${nome} arquivado.`, { ms: 4000 }); }
  else confirmarArquivo(false);
});

// Imagem do projeto. Projeto já criado: envia na hora. Projeto novo: guarda e envia depois do Criar.
function conferirImagem(a) {
  if (!TIPOS_IMAGEM.includes(a.type)) return tx('Use uma imagem png, jpg ou webp.');
  if (a.size > MAX_IMAGEM) return tx('Imagem acima de 2 MB. Reduza e tente de novo.');
  return null;
}
async function enviarImagem(slug, a) {
  const d = await pedir('/api/projetos/imagem', { slug, base64: await ler(a) });
  if (atual?.slug === slug) atual = { ...atual, imagem: d.imagem };
  return d;
}
async function escolherImagem(a) {
  if (!a) return;
  const ruim = conferirImagem(a);
  if (ruim) { aviso('proj-msg', null); aviso('proj-erro', ruim); return; }
  if (!atual) {
    limparPrevia(); imagemPendente = a; previa = URL.createObjectURL(a); cracha();
    aviso('proj-erro', null); mostrarAviso(tx('Imagem pronta. Ela vai junto quando você criar o projeto.'), { ms: 4000 });
    return;
  }
  const d = await agir(() => enviarImagem(atual.slug, a), tx('Imagem do projeto salva.'));
  if (d) cracha();
}
$('cracha-ico').addEventListener('click', () => $('p-imagem').click());
// Arrastar a imagem até o crachá faz o mesmo que clicar nele.
const crachaIco = $('cracha-ico');
for (const t of ['dragenter', 'dragover']) crachaIco.addEventListener(t, e => { e.preventDefault(); crachaIco.classList.add('sobre'); });
for (const t of ['dragleave', 'drop']) crachaIco.addEventListener(t, () => crachaIco.classList.remove('sobre'));
crachaIco.addEventListener('drop', e => { e.preventDefault(); escolherImagem(e.dataTransfer.files[0]); });
$('p-imagem').addEventListener('change', () => { const a = $('p-imagem').files[0]; $('p-imagem').value = ''; escolherImagem(a); });
$('remover-imagem').addEventListener('click', async () => {
  if (!atual) { limparPrevia(); cracha(); mostrarAviso(tx('Imagem retirada.')); return; }
  const d = await agir(() => pedir('/api/projetos/remover-imagem', { slug: atual.slug }), tx('Imagem tirada.'));
  if (d) { atual = { ...atual, imagem: null }; cracha(); $('cracha-ico').focus(); }
});

// Contador das instruções: o teto do servidor é 20.000 caracteres.
function contar() {
  const n = $('p-instr').value.length;
  $('instr-conta').textContent = `${n.toLocaleString(locale)} / ${MAX_INSTR.toLocaleString(locale)}`;
  $('instr-conta').classList.toggle('perto', n > MAX_INSTR * 0.9);
}
$('p-instr').addEventListener('input', contar);

// "Melhorar com IA": o texto sugerido aparece ao lado e só troca o campo se a pessoa aceitar.
// Depois de usar, o "Desfazer" devolve o texto de antes (o Ctrl+Z do navegador não pega troca por código).
let sugerido = null, anterior = null, melhorando = false;
function avisoMelhorar(texto, erro = false) { aviso('melhorar-msg', texto); $('melhorar-msg').classList.toggle('erro', erro); }
function fecharSugestao() { sugerido = null; anterior = null; $('sugestao').hidden = true; avisoMelhorar(null); }
$('melhorar').addEventListener('click', async () => {
  if (melhorando) return;
  const texto = $('p-instr').value;
  if (!texto.trim()) { avisoMelhorar(tx('Escreva as instruções primeiro; a IA melhora o que já está ali.'), true); $('p-instr').focus(); return; }
  melhorando = true; fecharSugestao();
  const b = $('melhorar'); b.disabled = true; b.setAttribute('aria-busy', 'true'); b.querySelector('span').textContent = tx('Melhorando…');
  $('p-instr').readOnly = true;
  avisoMelhorar(tx('A IA está reescrevendo. Pode levar até um minuto.'));
  try {
    const d = await pedir('/api/projetos/melhorar', { texto });
    if (d.texto.trim() === texto.trim()) { avisoMelhorar(tx('A IA não sugeriu mudanças.')); return; }
    sugerido = d.texto; avisoMelhorar(null);
    $('sugestao-texto').textContent = sugerido; $('sugestao').hidden = false;
    $('sugestao-usar').textContent = tx('Usar este texto');
    $('sugestao-texto').focus();
  } catch (e) { avisoMelhorar(e.message, true); }
  finally { melhorando = false; b.disabled = false; b.removeAttribute('aria-busy'); b.querySelector('span').textContent = tx('Melhorar com IA'); $('p-instr').readOnly = false; }
});
$('sugestao-usar').addEventListener('click', () => {
  if (sugerido === null) return;
  anterior = $('p-instr').value; $('p-instr').value = sugerido; sugerido = null; contar();
  $('sugestao').hidden = true;
  aviso('melhorar-msg', null);
  const m = $('melhorar-msg'); m.classList.remove('erro'); m.replaceChildren(tx('Texto trocado. Salve para gravar. '));
  const desfazer = el('button', 'text-button', tx('Desfazer')); desfazer.type = 'button';
  desfazer.addEventListener('click', () => { if (anterior === null) return; $('p-instr').value = anterior; anterior = null; contar(); avisoMelhorar(tx('Voltou o texto de antes.')); $('p-instr').focus(); });
  m.append(desfazer); m.hidden = false;
  $('p-instr').focus();
});
$('sugestao-descartar').addEventListener('click', () => { fecharSugestao(); avisoMelhorar(tx('Sugestão descartada. O texto continua o seu.')); $('melhorar').focus(); });

function ler(arquivo) {
  return new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => falha(new Error(tx('Não foi possível ler o arquivo.'))); r.readAsDataURL(arquivo); });
}
async function enviar(a) {
  if (!a || !atual) return;
  const ext = a.name.includes('.') ? a.name.split('.').pop().toLowerCase() : '';
  if (!EXT.includes(ext)) { aviso('proj-msg', null); aviso('proj-erro', tx`Formato .${ext || '?'} não aceito. Use ${EXT.join(', ')}.`); return; }
  if (a.size > MAX) { aviso('proj-msg', null); aviso('proj-erro', tx('Arquivo acima de 20 MB.')); return; }
  const d = await agir(async () => { aviso('proj-msg', tx`Enviando ${a.name}…`); return pedir('/api/projetos/arquivo', { slug: atual.slug, nome: a.name, base64: await ler(a) }); }, tx('Arquivo enviado.'));
  if (d) recarregar();
}
$('enviar-arq').addEventListener('click', () => $('arq').click());
$('arq').addEventListener('change', () => { const a = $('arq').files[0]; $('arq').value = ''; enviar(a); });
const alvo = $('soltar');
alvo.addEventListener('dragover', e => { e.preventDefault(); alvo.classList.add('sobre'); });
alvo.addEventListener('dragleave', () => alvo.classList.remove('sobre'));
alvo.addEventListener('drop', e => { e.preventDefault(); alvo.classList.remove('sobre'); enviar(e.dataTransfer.files[0]); });
// ---- Memória e Pendências (peça 5): só com memoria na lista de projetos e quando /api/projetos/<slug>/memoria responde;
// desligado, a página não pede nada novo e é a de antes.
const ROT = { 'responsável': tx('Responsável'), etapa: tx('Etapa'), prazo: tx('Prazo'), 'pendência': tx('Pendência'), 'decisão': tx('Decisão'), contato: tx('Contato'), contrato: tx('Contrato'), regra: tx('Regra'), nota: tx('Nota') };
const DO_CLIENTE = ['contato', 'contrato'], COM_DATA = ['prazo', 'pendência'];
const CRIAVEIS = ['decisão', 'pendência', 'prazo', 'contato', 'contrato', 'responsável', 'etapa'];
const MESES = [tx('jan'), tx('fev'), tx('mar'), tx('abr'), tx('mai'), tx('jun'), tx('jul'), tx('ago'), tx('set'), tx('out'), tx('nov'), tx('dez')];
const curta = s => { const d = new Date(s + 'T12:00:00'); return `${d.getDate()} ${MESES[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''}`; };
const vivos = lista => (lista ?? []).filter(f => !f.substituido && !f.resolvido);
const atrasado = f => f.situacao.classe === 'atrasado';
async function carregarMem() { const d = await buscar(`/api/projetos/${encodeURIComponent(atual.slug)}/memoria`); csrf = d.csrf ?? csrf; mem = d; }
async function recarregarMem() { try { await carregarMem(); } catch (e) { aviso('proj-erro', e.message); } pintar(); }
// Mexer no fato: o servidor devolve 409 se a linha mudou; de qualquer jeito a aba é relida.
async function mexer(fn, ok) { const d = await agir(fn, ok); await recarregarMem(); return d; }
const mini = (rotulo, fn, principal) => { const b = h('button', 'mini' + (principal ? ' principal' : ''), rotulo); b.type = 'button'; b.addEventListener('click', fn); return b; };

function situacaoDe(f) {
  const { classe, dias } = f.situacao;
  if (classe === 'atrasado') return ['atrasado', tx`atrasado ${plural(-dias, tx('dia'), tx('dias'))}`];
  if (classe === 'visto') return ['visto', tx`visto em ${curta(f.data)}`];
  return [classe, dias === 0 ? tx('é hoje') : tx`até ${curta(f.ate)}${dias <= 30 ? tx`, faltam ${plural(dias, tx('dia'), tx('dias'))}` : ''}`];
}
const quandoEl = f => { const [c, t] = situacaoDe(f); return h('span', 'quando-fato ' + c, t); };
function fonteEl(f) {
  if (f.fonte === 'você') return h('span', 'estado nao', tx`você, ${curta(f.data)}`);
  const t = f.fonte ?? (f.autor ? `via ${f.autor}` : null);
  if (!t) return null;
  if (!/^https:\/\//.test(f.link ?? '')) return h('span', 'fonte', `${t}, ${curta(f.data)}`);
  const a = h('a', null, t); a.href = f.link; a.target = '_blank'; a.rel = 'noopener noreferrer';
  return h('span', 'fonte', a, `, ${curta(f.data)}`);
}
const seloEl = f => f.conferido || f.fonte === 'você' ? null : h('span', 'estado nao', tx('não conferido'));
const acharFato = (caminho, linha) => [...(mem.fatos ?? []), ...(mem.cliente?.fatos ?? [])].find(f => f.caminho === caminho && f.linha === linha);

function acaoFato(f, acao) {
  const ok = { conferir: tx('Conferido.'), resolver: f.tipo === 'prazo' ? tx('Prazo entregue.') : tx('Pendência resolvida.'), adiar: tx('Adiado em uma semana.'), apagar: tx('Fato apagado.') }[acao];
  return mexer(() => pedir('/api/projetos/fato-acao', { slug: atual.slug, caminho: f.caminho, linha: f.linha, acao }), ok);
}
function botoesDe(f) {
  if (f.substituido || f.resolvido) return [];
  const comData = COM_DATA.includes(f.tipo);
  const apagar = mini(tx('Apagar'), () => acaoFato(f, 'apagar')); apagar.classList.add('discreto');
  return [
    ...(!f.conferido ? [mini(tx('Conferir'), () => acaoFato(f, 'conferir'))] : []),
    ...(comData ? [mini(f.tipo === 'prazo' ? tx('Entregue') : tx('Resolvida'), () => acaoFato(f, 'resolver'), atrasado(f))] : []),
    ...(comData && f.ate ? [mini(tx('Adiar 1 semana'), () => acaoFato(f, 'adiar'))] : []),
    apagar,
  ];
}
function linhaFato(f) {
  return h('li', 'fato' + (atrasado(f) ? ' pede' : ''), h('div', null, h('div', 'texto', f.texto), h('div', 'meta', fonteEl(f), seloEl(f))), quandoEl(f), h('div', 'botoes', botoesDe(f)));
}

// Novo fato: uma linha; o tipo e a data saem do texto ("até 15/12") e as pílulas trocam o tipo.
function adivinharTipo(texto) {
  if (/\baté\s+\d{1,2}\/\d{1,2}/i.test(texto)) return 'prazo';
  if (/@|\(\d{2}\)|\bcontato\b|telefone/i.test(texto)) return 'contato';
  if (/\b(esperando|aguardando|falta|pendente)\b/i.test(texto)) return 'pendência';
  if (/\bcontrato\b/i.test(texto)) return 'contrato';
  return null;
}
// Seletor de data do painel, no lugar do calendário do navegador. O botão guarda AAAA-MM-DD em .value e
// dispara "input" ao mudar. O calendário flutua colado ao campo, sem empurrar o formulário: abre para baixo,
// ou para cima se não couber, e fecha ao clicar fora.
const MESES_CAL = [tx('janeiro'), tx('fevereiro'), tx('março'), tx('abril'), tx('maio'), tx('junho'), tx('julho'), tx('agosto'), tx('setembro'), tx('outubro'), tx('novembro'), tx('dezembro')];
const isoDe = (a, m, d) => `${a}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const porExtenso = iso => { const [a, m, d] = iso.split('-').map(Number); return tx`${d} de ${MESES_CAL[m - 1]} de ${a}`; };
function seletorData() {
  const agora = new Date(), hoje = isoDe(agora.getFullYear(), agora.getMonth(), agora.getDate());
  let valor = '', ano = agora.getFullYear(), mes = agora.getMonth(), foco = null;
  const texto = h('span', 'pop-data-texto'), botao = h('button', 'pop-entrada pop-data', texto);
  botao.type = 'button'; botao.setAttribute('aria-expanded', 'false');
  const titulo = h('span', 'cal-mes'); titulo.setAttribute('aria-live', 'polite');
  const seta = (rotulo, passo, d) => {
    const b = h('button', 'cal-seta'); b.type = 'button'; b.setAttribute('aria-label', rotulo);
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
    b.addEventListener('click', () => irPara(ano, mes + passo));
    return b;
  };
  const dias = h('div', 'cal-dias');
  const semana = h('div', 'cal-semana', ...[tx('dom'), tx('seg'), tx('ter'), tx('qua'), tx('qui'), tx('sex'), tx('sáb')].map(s => h('span', null, s)));
  const limpar = h('button', 'cal-pe', tx('Limpar')), botaoHoje = h('button', 'cal-pe', tx('Hoje'));
  limpar.type = botaoHoje.type = 'button';
  limpar.addEventListener('click', () => escolher(''));
  botaoHoje.addEventListener('click', () => escolher(hoje));
  const cal = h('div', 'cal', h('div', 'cal-cabeca', titulo, seta(tx('Mês anterior'), -1, 'm15 6-6 6 6 6'), seta(tx('Próximo mês'), 1, 'm9 6 6 6-6 6')), semana, dias, h('div', 'cal-rodape', limpar, botaoHoje));
  cal.setAttribute('role', 'group'); cal.setAttribute('aria-label', tx('Calendário')); cal.hidden = true;
  const mostrarTexto = () => { texto.textContent = valor ? porExtenso(valor) : tx('Escolher data'); texto.classList.toggle('vazio', !valor); };
  function irPara(a, m, focar) {
    const d = new Date(a, m, 1); ano = d.getFullYear(); mes = d.getMonth();
    titulo.textContent = idioma === 'en' ? `${MESES_CAL[mes]} ${ano}` : `${MESES_CAL[mes]} de ${ano}`;
    const inicio = new Date(ano, mes, 1 - d.getDay());
    const alvo = focar ?? (valor.startsWith(isoDe(ano, mes, 1).slice(0, 7)) ? valor : hoje.startsWith(isoDe(ano, mes, 1).slice(0, 7)) ? hoje : isoDe(ano, mes, 1));
    dias.replaceChildren(...Array.from({ length: Math.ceil((d.getDay() + new Date(ano, mes + 1, 0).getDate()) / 7) * 7 }, (_, i) => {
      const x = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + i), iso = isoDe(x.getFullYear(), x.getMonth(), x.getDate());
      const b = h('button', 'cal-dia' + (x.getMonth() !== mes ? ' fora' : ''), String(x.getDate()));
      b.type = 'button'; b.dataset.iso = iso; b.tabIndex = iso === alvo ? 0 : -1; b.setAttribute('aria-label', porExtenso(iso));
      if (iso === valor) b.setAttribute('aria-pressed', 'true');
      if (iso === hoje) b.setAttribute('aria-current', 'date');
      b.addEventListener('click', () => escolher(iso));
      return b;
    }));
    foco = alvo;
    if (focar) dias.querySelector(`[data-iso="${alvo}"]`)?.focus();
  }
  function abrir(aberto) {
    cal.hidden = !aberto; botao.setAttribute('aria-expanded', String(aberto));
    if (!aberto) { document.removeEventListener('pointerdown', clicouFora, true); window.removeEventListener('resize', posicionar); return; }
    const base = (valor || hoje).split('-').map(Number); irPara(base[0], base[1] - 1);
    posicionar();
    document.addEventListener('pointerdown', clicouFora, true); window.addEventListener('resize', posicionar);
    dias.querySelector('[tabindex="0"]')?.focus();
  }
  function posicionar() {
    const b = botao.getBoundingClientRect(), altura = cal.offsetHeight, largura = cal.offsetWidth, folga = 8;
    const cabeAbaixo = b.bottom + 6 + altura <= innerHeight - folga, cabeAcima = b.top - 6 - altura >= folga;
    const topo = cabeAbaixo || !cabeAcima ? Math.min(b.bottom + 6, innerHeight - altura - folga) : b.top - 6 - altura;
    cal.style.top = Math.max(folga, topo) + 'px';
    cal.style.left = Math.max(folga, Math.min(b.left, innerWidth - largura - folga)) + 'px';
  }
  function clicouFora(e) { if (!cal.contains(e.target) && !botao.contains(e.target)) abrir(false); }
  function escolher(iso) { botao.value = iso; botao.dispatchEvent(new Event('input', { bubbles: true })); abrir(false); botao.focus(); }
  botao.addEventListener('click', () => abrir(cal.hidden));
  dias.addEventListener('keydown', e => {
    const passo = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!passo) return;
    e.preventDefault();
    const [a, m, d] = foco.split('-').map(Number), x = new Date(a, m - 1, d + passo);
    irPara(x.getFullYear(), x.getMonth(), isoDe(x.getFullYear(), x.getMonth(), x.getDate()));
  });
  // Esc fecha só o calendário; o pop-up continua aberto.
  cal.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); abrir(false); botao.focus(); } });
  Object.defineProperty(botao, 'value', { get: () => valor, set: v => { valor = v || ''; mostrarTexto(); } });
  mostrarTexto();
  return { botao, cal };
}
// O que perguntar em cada tipo, em vez de um campo genérico.
const PERGUNTA = {
  'responsável': [tx('Quem responde pelo projeto'), tx('Nome da pessoa')],
  etapa: [tx('Em que etapa o projeto está'), tx('Ex.: Projeto legal')],
  prazo: [tx('O que precisa ser entregue'), tx('Ex.: Projeto executivo')],
  'pendência': [tx('O que está faltando'), tx('Ex.: Medidas do terreno')],
  'decisão': [tx('O que foi decidido'), tx('Ex.: Piso em porcelanato')],
  contato: [tx('Contato do cliente'), tx('Nome, telefone ou e-mail')],
  contrato: [tx('O que vale no contrato'), tx('Ex.: Assinado em março, 3 parcelas')],
  regra: [tx('Regra'), tx('Ex.: Resumo para o cliente sai às sextas')],
};
// Pop-up de novo fato: uma tela só. Vindo de "+ adicionar" o tipo já está escolhido e as pílulas nem aparecem.
function formNovo({ tipos, tipoInicial, textoInicial, nomeProjeto, nomeCliente, aoCriar, aoFechar }) {
  let tipo = tipoInicial ?? tipos?.[0] ?? 'regra', tocou = !!tipoInicial;
  const regra = !tipos, escolhe = tipos && !tipoInicial;
  const titulo = h('h2', 'pop-titulo', regra ? tx('Nova regra da casa') : tipoInicial ? tx`Adicionar ${ROT[tipoInicial].toLowerCase()}` : tx('Novo fato'));
  titulo.id = 'pop-titulo';
  const destino = h('p', 'pop-destino');
  const rotulo = h('span', 'pop-rotulo');
  const campo = h('input', 'pop-entrada'); campo.type = 'text'; campo.autocomplete = 'off'; campo.maxLength = 500; if (textoInicial) campo.value = textoInicial;
  const { botao: data, cal } = seletorData();
  const rotuloData = h('span', 'pop-rotulo'); rotuloData.id = 'pop-rotulo-data'; data.setAttribute('aria-labelledby', 'pop-rotulo-data pop-data-valor');
  const caixaData = h('div', 'pop-campo', rotuloData, data, cal); data.firstChild.id = 'pop-data-valor';
  const erroEl = h('p', 'pop-erro'); erroEl.setAttribute('role', 'alert'); erroEl.hidden = true;
  const botoes = escolhe ? tipos.map(t => { const b = h('button', null, ROT[t]); b.type = 'button'; b.setAttribute('role', 'radio'); b.addEventListener('click', () => { tipo = t; tocou = true; atualizar(); campo.focus(); }); b.dataset.tipo = t; return b; }) : [];
  const pilulas = escolhe ? h('div', 'pop-tipos', ...botoes) : null;
  if (pilulas) { pilulas.setAttribute('role', 'radiogroup'); pilulas.setAttribute('aria-label', tx('Tipo')); }
  // Contrato pode levar o arquivo: vai para os arquivos do projeto e o fato cita o nome.
  let anexo = null;
  const entradaArq = h('input'); entradaArq.type = 'file'; entradaArq.hidden = true; entradaArq.accept = EXT.map(e => '.' + e).join(',');
  const nomeArq = h('span', 'pop-anexo-nome'), tirarArq = h('button', 'cal-pe', tx('Tirar')), pegarArq = h('button', 'pop-anexar', tx('Arraste o contrato aqui ou clique para escolher'));
  tirarArq.type = pegarArq.type = 'button';
  const caixaAnexo = h('div', 'pop-anexo', entradaArq, pegarArq, nomeArq, tirarArq);
  const pintarAnexo = () => { nomeArq.textContent = anexo?.name ?? ''; nomeArq.hidden = tirarArq.hidden = !anexo; pegarArq.hidden = !!anexo; };
  pegarArq.addEventListener('click', () => entradaArq.click());
  tirarArq.addEventListener('click', () => { anexo = null; pintarAnexo(); pegarArq.focus(); });
  const aceitarArq = f => {
    limparErro(); if (!f) return;
    const ext = f.name.includes('.') ? f.name.split('.').pop().toLowerCase() : '';
    if (!EXT.includes(ext)) return mostrarErro(tx`Formato .${ext || '?'} não aceito. Use ${EXT.join(', ')}.`);
    if (f.size > MAX) return mostrarErro(tx('Arquivo acima de 20 MB.'));
    anexo = f; pintarAnexo();
  };
  entradaArq.addEventListener('change', () => { const f = entradaArq.files[0]; entradaArq.value = ''; aceitarArq(f); });
  // Vale soltar em qualquer ponto do pop-up. Em "Novo fato", soltar um arquivo já escolhe Contrato.
  const aceitaSoltar = () => tipo === 'contrato' || (escolhe && tipos.includes('contrato'));
  const enviar = h('button', 'pop-enviar'); enviar.type = 'submit';
  const cancelar = h('button', 'pop-cancelar', tx('Cancelar')); cancelar.type = 'button'; cancelar.addEventListener('click', aoFechar);
  function atualizar() {
    const [pergunta, exemplo] = PERGUNTA[tipo];
    rotulo.textContent = pergunta; campo.placeholder = exemplo;
    for (const b of botoes) b.setAttribute('aria-checked', String(b.dataset.tipo === tipo));
    caixaData.hidden = !COM_DATA.includes(tipo);
    caixaAnexo.hidden = tipo !== 'contrato';
    rotuloData.textContent = tipo === 'prazo' ? tx('Até quando') : tx('Até quando (opcional)');
    destino.textContent = DO_CLIENTE.includes(tipo) && nomeCliente ? tx`Vai para a ficha de ${nomeCliente}` : nomeProjeto;
    enviar.textContent = regra ? tx('Adicionar regra') : tx`Adicionar ${ROT[tipo].toLowerCase()}`;
  }
  const limparErro = () => { erroEl.hidden = true; campo.removeAttribute('aria-invalid'); data.removeAttribute('aria-invalid'); };
  const mostrarErro = (texto, alvo) => { erroEl.textContent = texto; erroEl.hidden = false; if (alvo) { alvo.setAttribute('aria-invalid', 'true'); alvo.focus(); } };
  campo.addEventListener('input', () => {
    limparErro();
    if (escolhe && !tocou) { const t = adivinharTipo(campo.value); if (t && tipos.includes(t) && t !== tipo) { tipo = t; atualizar(); } }
    const d = dataDoTexto(campo.value); if (d) data.value = d;
  });
  data.addEventListener('input', limparErro);
  const form = h('form', 'pop-form', h('div', 'pop-cabeca', titulo, destino), pilulas, h('label', 'pop-campo', rotulo, campo), caixaData, caixaAnexo, erroEl, h('div', 'pop-acoes', cancelar, enviar));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const texto = campo.value.trim().replace(/\s*\baté\s+\d{1,2}\/\d{1,2}\b/i, '');
    const comAnexo = tipo === 'contrato' ? anexo : null;
    if (!texto && !comAnexo) return mostrarErro(tx('Preencha este campo para adicionar.'), campo);
    if (tipo === 'prazo' && !data.value) return mostrarErro(tx('Escolha a data do prazo.'), data);
    enviar.disabled = true;
    try { await aoCriar({ tipo, texto, ate: COM_DATA.includes(tipo) ? data.value || undefined : undefined, anexo: comAnexo }, mostrarErro); } finally { enviar.disabled = false; }
  });
  form.addEventListener('dragover', e => { if (!aceitaSoltar()) return; e.preventDefault(); form.classList.add('soltando'); });
  form.addEventListener('dragleave', e => { if (!form.contains(e.relatedTarget)) form.classList.remove('soltando'); });
  form.addEventListener('drop', e => {
    form.classList.remove('soltando');
    if (!aceitaSoltar()) return;
    e.preventDefault(); tipo = 'contrato'; tocou = true; atualizar(); aceitarArq(e.dataTransfer.files[0]);
  });
  pintarAnexo(); atualizar();
  return { form, campo };
}
let enviadoDe = null;
function formDoProjeto() {
  const c = mem.cliente, casa = atual.casa;
  return formNovo({
    tipos: casa ? null : CRIAVEIS.filter(t => c || !DO_CLIENTE.includes(t)), tipoInicial: criando.tipo, textoInicial: criando.texto, nomeProjeto: atual.nome, nomeCliente: c?.nome,
    aoCriar: async ({ anexo, ...d }, mostrarErro) => {
      const ok = await mexer(async () => {
        // Se o arquivo subiu e o fato falhou, tentar de novo não reenvia (daria "já existe").
        if (anexo && enviadoDe?.arquivo !== anexo) enviadoDe = { arquivo: anexo, nome: (await pedir('/api/projetos/arquivo', { slug: atual.slug, nome: anexo.name, base64: await ler(anexo) })).nome };
        const citado = anexo ? enviadoDe.nome : null;
        const texto = citado ? (d.texto ? `${d.texto} (arquivo: ${citado})` : tx`Contrato: ${citado}`) : d.texto;
        return pedir('/api/projetos/fato', { slug: atual.slug, ...d, texto });
      }, casa ? tx('Regra adicionada.') : tx('Fato adicionado.'));
      if (ok && anexo) { const p = await buscar(`/api/projetos/${encodeURIComponent(atual.slug)}`); atual.arquivos = p.arquivos; arquivos(p.arquivos); }
      if (ok) { criando = null; pintar(); } else mostrarErro($('proj-erro').textContent || tx('Não foi possível adicionar. Tente de novo.'));
    },
    aoFechar: () => { criando = null; pintar(); },
  });
}
// O pop-up vive fora do painel que pintar() redesenha, para não perder o que a pessoa digitou.
let popNovo = null;
function sincronizarPop() {
  // Fecha na hora: o evento close do navegador pode atrasar e chegar depois de um novo clique.
  if (!criando && popNovo) { const velho = popNovo; popNovo = null; velho.close(); velho.remove(); }
  if (!criando || popNovo) return;
  const { form, campo } = formDoProjeto();
  const d = h('dialog', 'pop-novo', form); d.setAttribute('aria-labelledby', 'pop-titulo');
  const fechar = () => { if (popNovo === d) { criando = null; pintar(); } };
  d.addEventListener('click', e => { if (e.target === d) fechar(); });
  d.addEventListener('close', fechar); // Esc
  document.body.append(d); popNovo = d; d.showModal(); campo.focus();
}
function botaoNovo(rotulo) {
  const b = mini('', () => { criando = {}; pintar(); });
  b.classList.add('novo-botao'); b.setAttribute('aria-haspopup', 'dialog');
  const mais = h('span', null, '+'); mais.setAttribute('aria-hidden', 'true'); b.append(mais, rotulo);
  return b;
}

// Resumo: uma linha por item, rótulo e valor; clicar abre o histórico, vazio abre o Novo fato.
function linhaResumo(tipo, rotulo, valor) {
  const b = h('button', 'linha-resumo', h('span', 'rot', rotulo), h('span', 'val', valor ?? h('span', 'adicionar', tx('+ adicionar')))); b.type = 'button';
  b.setAttribute('aria-expanded', String(aberto === tipo));
  b.addEventListener('click', () => { if (valor == null) criando = { tipo }; else aberto = aberto === tipo ? null : tipo; pintar(); });
  return b;
}
const maisNovo = lista => [...lista].sort((a, b) => b.data.localeCompare(a.data))[0];
function resumoEl() {
  const r = mem.resumo, c = mem.cliente, p = r.proximoPrazo;
  return h('div', 'resumo',
    h('div', 'resumo-bloco', linhaResumo(tx('responsável'), tx('Responsável'), r.responsavel), linhaResumo('etapa', tx('Etapa'), r.etapa), linhaResumo('prazo', tx('Próximo prazo'), p ? `${p.texto}, ${curta(p.ate)}` : null)),
    c ? h('div', 'resumo-bloco', linhaResumo('contato', tx('Contato'), maisNovo(r.contato)?.texto.split(',').slice(0, 2).join(',') ?? null), linhaResumo('contrato', tx('Contrato'), r.contrato)) : null);
}
function historicoEl() {
  if (!aberto) return null;
  const c = mem.cliente, doCli = DO_CLIENTE.includes(aberto);
  const todos = (doCli ? c.fatos : mem.fatos).filter(f => f.tipo === aberto).sort((a, b) => b.data.localeCompare(a.data));
  return h('section', 'historico', h('h3', null, `${ROT[aberto]}${doCli ? tx`, ficha de ${c.nome}` : ''}`),
    h('ul', 'lista-limpa', todos.map(f => h('li', null, h('span', 'quando', curta(f.data)),
      h('div', null, h('div', f.substituido || f.resolvido ? 'riscado' : null, f.texto), h('div', 'meta', fonteEl(f), f.substituido ? h('span', 'estado nao', tx`até ${curta(f.substituido)}`) : seloEl(f))),
      h('div', 'botoes', botoesDe(f))))));
}
const GRUPOS = [['prazo', tx('Prazos')], ['pendência', tx('Pendências')], ['decisão', tx('Decisões')], ['regra', tx('Regras')], ['nota', tx('Notas')]];
function pintarMemoria() {
  const painel = $('painel-memoria');
  if (atual.casa) {
    // Linha antiga sem etiqueta (nota) também é da casa.
    const regras = vivos(mem.fatos).filter(f => f.tipo === 'regra' || f.tipo === 'nota');
    painel.replaceChildren(h('div', 'cliente',
      mem.pendencias.length ? pendenciasEl() : null,
      h('div', 'cab-cliente' + (mem.pendencias.length ? ' cab-fatos' : ''), h('h2', null, tx('Regras da casa')), h('span', null, plural(regras.length, tx('regra'), tx('regras'))), botaoNovo(tx('Nova regra'))),
      h('ul', 'lista-limpa', regras.map(linhaFato))));
    return;
  }
  // Conta só o que a lista abaixo mostra: responsável, etapa, contato e contrato ficam no resumo.
  const total = vivos(mem.fatos).filter(f => GRUPOS.some(([tipo]) => tipo === f.tipo)).length;
  painel.replaceChildren(h('div', 'cliente', resumoEl(), historicoEl(),
    h('div', 'cab-cliente cab-fatos', h('h2', null, tx('Fatos')), h('span', null, plural(total, tx('fato'), tx('fatos'))), botaoNovo(tx('Novo fato'))),
    GRUPOS.map(([tipo, titulo]) => {
      const fatos = vivos(mem.fatos).filter(f => f.tipo === tipo).sort((a, b) => atrasado(b) - atrasado(a) || (a.ate && b.ate ? a.ate.localeCompare(b.ate) : b.data.localeCompare(a.data)));
      return fatos.length ? h('section', 'grupo', h('h3', null, titulo), h('ul', 'lista-limpa', fatos.map(linhaFato))) : null;
    })));
}

// Pendências: atrasados e propostas esperando o sim.
function lerLinha(linha) {
  const m = /^- \d{4}-\d{2}-\d{2}(?: \[(.*?)\])?:\s*(.*)$/.exec(linha);
  if (!m) return { tipo: 'nota', texto: linha };
  const tipo = (m[1] ?? '').split(' · ').find(t => ROT[t]) ?? 'nota';
  return { tipo, texto: m[2].replace(/\s*\(conf\. [\d-]+\)$/, '').replace(/\s*\(via [^)]*\)$/, '') };
}
const ateEl = ate => ate ? h('span', 'ate-fato', tx` · até ${curta(ate)}`) : null;
function linhaPend(x) {
  const doCli = x.caminho.startsWith('Spaces/');
  const deQuem = tipo => `${ROT[tipo]}${doCli && mem.cliente ? tx` de ${mem.cliente.nome}` : ''} `;
  if (x.tipo === 'sim' && x.contradiz) {
    const l = lerLinha(x.texto);
    const lado = (rotulo, texto, f, botao) => h('div', 'lado', h('span', tx('porque mudou'), rotulo), h('div', 'texto', texto, ateEl(f.ate)), h('div', 'meta', fonteEl(f)), botao);
    return h('li', 'fato pede conflito',
      lado(tx('Hoje'), x.contradiz.texto, x.contradiz, mini(tx('Ficar com este'), () => mexer(() => pedir('/api/fila/recusar', { id: x.propostaId }), tx('Recusado.')))),
      lado(tx('Proposto'), [h('span', 'tipo-rot', deQuem(l.tipo)), l.texto], { fonte: x.fonte, link: x.link, ate: x.ate, data: /^- (\d{4}-\d{2}-\d{2})/.exec(x.texto)?.[1] ?? x.contradiz.data },
        mini(tx('Ficar com este'), () => mexer(() => pedir('/api/fila/aprovar', { id: x.propostaId }), tx('Aprovado.')), true)));
  }
  if (x.tipo === 'sim') {
    const l = lerLinha(x.texto);
    return h('li', 'fato pede', h('div', null, h('span', 'porque ' + (x.antigo ? 'mudou' : 'sim'), x.antigo ? tx('Mudou') : tx('Espera seu sim')),
      h('div', 'texto', h('span', 'tipo-rot', deQuem(l.tipo)), x.antigo ? [h('span', 'riscado', x.antigo), ' → '] : null, l.texto, ateEl(x.ate)), h('div', 'meta', h('span', 'fonte', x.fonte))), h('span'),
      h('div', 'botoes', mini(tx('Aprovar'), () => mexer(() => pedir('/api/fila/aprovar', { id: x.propostaId }), tx('Aprovado.')), true), mini(tx('Recusar'), () => mexer(() => pedir('/api/fila/recusar', { id: x.propostaId }), tx('Recusado.')))));
  }
  const f = acharFato(x.caminho, x.linha);
  return h('li', 'fato pede', h('div', null, h('div', 'texto', h('span', 'tipo-rot', deQuem(f?.tipo ?? 'pendência')), x.texto), h('div', 'meta', f ? fonteEl(f) : null)),
    f ? quandoEl(f) : h('span'), h('div', 'botoes', f ? botoesDe(f) : []));
}
function pendenciasEl() { return h('ul', 'lista-limpa bloco-proj', mem.pendencias.map(linhaPend)); }
function pintarPend() {
  $('painel-pend').replaceChildren(h('div', 'simples', mem.pendencias.length ? pendenciasEl() : h('p', 'vazio-caixa', tx('Nada esperando você neste projeto.'))));
}

// Abas do projeto: Instruções e Arquivos são do formulário de sempre; Memória e Pendências só com a memória lida.
function abasDoProjeto() {
  return [['instrucoes', tx('Instruções')], ...(mem ? [['memoria', tx('Memória')], ['pendencias', tx`Pendências${mem.pendencias.length ? ` (${mem.pendencias.length})` : ''}`]] : []), ['arquivos', tx('Arquivos')]];
}
function desenharAbas() {
  $('abas').replaceChildren(...abasDoProjeto().map(([id, rotulo]) => {
    const b = h('button', null, rotulo); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(aba === id));
    b.addEventListener('click', () => { criando = null; aberto = null; trocarAba(id); });
    return b;
  }));
}
function crachaMeta() {
  const c = mem?.cliente, m = $('cracha-meta');
  m.replaceChildren(...(c ? [h('b', null, c.nome)] : []));
  m.hidden = !m.childNodes.length;
}
function pintar() {
  sincronizarPop();
  if (!atual || !mem) return;
  if (!atual.casa) { desenharAbas(); crachaMeta(); pintarPend(); }
  pintarMemoria();
}
// A página sem abas: o desenho de antes da memória. Chamada ao abrir qualquer projeto e ao criar um novo.
function semAbas() {
  $('abas').hidden = true; $('casa-cab').hidden = true; $('cracha-meta').hidden = true;
  $('form-proj').hidden = false; $('colunas').hidden = false; $('barra').hidden = false; $('form-proj').removeAttribute('data-aba');
  $('painel-memoria').hidden = true; $('painel-pend').hidden = true;
  $('form-proj').insertBefore($('extras'), $('barra'));
}
function trocarAba(nome) {
  aba = nome; const casa = atual?.casa;
  $('form-proj').hidden = !!casa; $('casa-cab').hidden = !casa;
  $('abas').hidden = false; $('form-proj').dataset.aba = nome;
  $('colunas').hidden = nome !== 'instrucoes';
  $('extras').hidden = !['instrucoes', 'arquivos'].includes(nome);
  if (nome === 'arquivos') $('form-proj').insertBefore($('extras'), $('barra')); else $('col-principal').append($('extras'));
  $('barra').hidden = nome === 'memoria' || nome === 'pendencias';
  $('painel-memoria').hidden = !(casa || nome === 'memoria'); $('painel-pend').hidden = casa || nome !== 'pendencias';
  if (!casa) { desenharAbas(); crachaMeta(); }
  if (mem && atual) pintar();
}

lista().then(() => { const q = new URLSearchParams(location.search).get('projeto'); if (q) return abrir(q); }).catch(e => aviso('proj-erro', e.message));
