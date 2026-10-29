const $ = id => document.getElementById(id);
const EXT = ['pdf', 'docx', 'xlsx', 'pptx', 'csv', 'txt', 'md', 'png', 'jpg', 'jpeg'];
const MAX = 20 * 1048576;
const MAX_IMAGEM = 2 * 1048576, TIPOS_IMAGEM = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_INSTR = 20000;
let csrf, atual = null, ocupado = false, pessoas = [], skills = [], rotinas = [];
// Imagem escolhida antes de o projeto existir: vai junto depois do Criar. `previa` é o blob: da tela.
let imagemPendente = null, previa = null;
function aviso(id, texto) { $(id).textContent = texto ?? ''; $(id).hidden = !texto; }
async function resposta(r) {
  if (r.status === 401) { location.href = '/entrar'; throw new Error('Entre novamente.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.erro || 'Não foi possível concluir. Tente de novo.');
  return d;
}
const pedir = (rota, corpo) => fetch(rota, { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }).then(resposta);
const buscar = rota => fetch(rota, { cache: 'no-store' }).then(resposta);
function el(tag, classe, texto) { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; }
const tamanho = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const gitAviso = d => d.commit && d.commit !== 'ok' && d.commit !== 'nada' ? ` (git: ${d.commit})` : '';
function travar(v) { ocupado = v; for (const b of [$('novo'), $('salvar'), $('enviar-arq'), $('arquivar'), $('arquivar-sim'), $('buscar-colheita'), $('remover-imagem')]) b.disabled = v || !csrf; }
async function agir(fn, ok) {
  if (ocupado) return null;
  travar(true); aviso('proj-erro', null); aviso('proj-msg', 'Salvando…');
  try { const d = await fn(); aviso('proj-msg', ok + gitAviso(d)); return d; }
  catch (e) { aviso('proj-msg', null); aviso('proj-erro', e.message); return null; }
  finally { travar(false); }
}
function mostrar(tela) { $('lista-tela').hidden = tela !== 'lista'; $('form-tela').hidden = tela !== 'form'; $('cabeca-lista').hidden = tela !== 'lista'; if (tela === 'form' && !atual) $('p-nome').focus(); }
// Cores da paleta do painel (casca.css) para o crachá; "Outra cor" abre o seletor do navegador.
const AMOSTRAS = [['#7AA9FF', 'Azul'], ['#69D5E5', 'Ciano'], ['#87D8B5', 'Verde'], ['#EFC17B', 'Âmbar'], ['#FF98A8', 'Rosa'], ['#7C5CFF', 'Índigo'], ['#A0ACC6', 'Cinza']];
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
  const hex = /^#[0-9A-Fa-f]{6}$/.test($('p-cor-hex').value) ? $('p-cor-hex').value.toUpperCase() : '#7C5CFF';
  const ico = $('cracha-ico'), nome = $('p-nome').value.trim();
  const src = previa ?? (atual ? urlImagem(atual.slug, atual.imagem) : null);
  if (src) $('cracha-letra').replaceChildren(foto(src));
  else $('cracha-letra').textContent = nome ? [...nome][0].toUpperCase() : '?';
  ico.classList.toggle('com-imagem', !!src);
  ico.style.background = hex; ico.style.color = contraste(hex);
  for (const b of $('amostras').children) b.setAttribute('aria-pressed', String(b.dataset.cor === hex));
  const tem = !!src;
  $('remover-imagem').hidden = !tem;
  $('cracha-ico').setAttribute('aria-label', tem ? 'Trocar a imagem do projeto' : 'Pôr uma imagem no projeto');
}
function limparPrevia() { if (previa) URL.revokeObjectURL(previa); previa = null; imagemPendente = null; }

function contraste(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#000' : '#fff';
}
function cartoes(projetos) {
  const ul = $('cartoes'); ul.replaceChildren();
  if (!projetos.length) ul.append(el('li', 'vazio', 'Nenhum projeto ainda.'));
  for (const p of projetos) {
    const li = el('li'), b = el('button', 'cartao'); b.type = 'button';
    const ico = el('span', 'ico', p.imagem ? null : [...p.nome][0].toUpperCase()); ico.style.background = p.cor; ico.style.color = contraste(p.cor); ico.setAttribute('aria-hidden', 'true');
    if (p.imagem) { ico.classList.add('com-imagem'); ico.append(foto(urlImagem(p.slug, p.imagem))); }
    const n = (p.colaboradores || []).length;
    b.append(ico, el('b', null, p.nome), el('span', 'desc', p.descricao || (n ? `${n} ${n === 1 ? 'pessoa' : 'pessoas'} além do dono` : 'Só o dono vê')));
    b.addEventListener('click', () => abrir(p.slug));
    li.append(b); ul.append(li);
  }
}
async function lista() {
  const d = await buscar('/api/projetos');
  csrf = d.csrf; pessoas = d.pessoas;
  try { skills = (await buscar('/api/skills/lista')).skills ?? []; } catch { skills = []; }
  cartoes(d.projetos); travar(false);
  $('importar').hidden = false;
}

function colheita(itens) {
  const ul = $('colheita'); ul.replaceChildren();
  if (!itens.length) ul.append(el('li', null, 'Nenhum projeto do claude.ai colhido ainda.'));
  for (const c of itens) {
    const li = el('li');
    const detalhe = `${c.arquivos} arquivo${c.arquivos === 1 ? '' : 's'}${c.temInstrucoes ? '' : ' · sem instruções'}`;
    const nome = el('span', 'nome', `${c.nome} · ${detalhe}`), acoes = el('span', 'acoes');
    const b = el('button', null, 'Importar'); b.type = 'button';
    b.addEventListener('click', () => importar(c.nome));
    acoes.append(b); li.append(nome, acoes); ul.append(li);
  }
}
async function buscarColheita() {
  if (ocupado) return;
  travar(true); aviso('proj-erro', null); aviso('proj-msg', 'Buscando…');
  try {
    const d = await buscar('/api/projetos/colheita');
    colheita(d.colheita);
    const n = d.colheita.length;
    aviso('proj-msg', n ? `${n} projeto${n === 1 ? '' : 's'} do claude.ai encontrado${n === 1 ? '' : 's'}.` : 'Nenhum projeto do claude.ai colhido ainda.');
  } catch (e) { aviso('proj-msg', null); aviso('proj-erro', e.message); }
  finally { travar(false); }
}
async function importar(nome) {
  if (ocupado) return;
  travar(true); aviso('proj-erro', null); aviso('proj-msg', 'Importando…');
  try {
    const d = await pedir('/api/projetos/importar', { nome });
    aviso('proj-msg', `"${nome}" importado.` + gitAviso(d));
    await lista();
  } catch (e) { aviso('proj-msg', null); aviso('proj-erro', e.message); }
  finally { travar(false); }
}
$('buscar-colheita').addEventListener('click', buscarColheita);

function colabs(marcados) {
  $('colabs').replaceChildren(...(pessoas.length ? pessoas.map(p => {
    const l = el('label'), c = el('input'); c.type = 'checkbox'; c.value = p; c.checked = marcados.includes(p);
    l.append(c, document.createTextNode(p)); return l;
  }) : [el('span', 'ajuda', 'Nenhuma outra pessoa cadastrada.')]));
}
function skillsDoProjeto(marcados) {
  $('skills-proj').replaceChildren(...(skills.length ? skills.map(s => {
    const l = el('label'), c = el('input'); c.type = 'checkbox'; c.value = s.nome; c.checked = marcados.includes(s.nome);
    if (s.descricao) l.title = s.descricao;
    l.append(c, document.createTextNode(s.nome)); return l;
  }) : [el('span', 'ajuda', 'Nenhuma skill cadastrada.')]));
}
function preencher(p) {
  $('p-nome').value = p?.nome ?? ''; $('p-desc').value = p?.descricao ?? '';
  const cor = p?.cor ?? '#7C5CFF'; $('p-cor').value = cor.toLowerCase(); $('p-cor-hex').value = cor.toUpperCase();
  $('p-obra').value = p?.obra ?? ''; $('p-instr').value = p?.instrucoes ?? '';
  colabs(p?.colaboradores ?? []);
  skillsDoProjeto(p?.skills ?? []);
  limparPrevia(); fecharSugestao(); contar();
  $('form-titulo').textContent = p ? p.nome : 'Novo projeto';
  $('salvar').textContent = p ? 'Salvar alterações' : 'Criar projeto';
  cracha();
  $('extras').hidden = !p;
  $('confirma-arquivar').hidden = true; $('mais-proj-caixa').hidden = !p; abrirMais(false);
  if (p) arquivos(p.arquivos);
}
function arquivos(lista) {
  const ul = $('arquivos'); ul.replaceChildren();
  if (!lista.length) ul.append(el('li', null, 'Nenhum arquivo ainda.'));
  for (const a of lista) {
    const li = el('li'), nome = el('span', 'nome', `${a.nome} · ${tamanho(a.tamanho)}`), acoes = el('span', 'acoes');
    const base = `/api/projetos/${atual.slug}/arquivo/${encodeURIComponent(a.nome)}`;
    const baixar = el('a', 'botao', 'Baixar'); baixar.href = base; baixar.setAttribute('download', a.nome);
    const rem = el('button', null, 'Remover'); rem.type = 'button';
    const conf = el('span', null, 'Remover? '); conf.hidden = true;
    const sim = el('button', null, 'Sim'), nao = el('button', null, 'Não'); sim.type = nao.type = 'button';
    conf.append(sim, ' ', nao);
    rem.addEventListener('click', () => { rem.hidden = true; conf.hidden = false; });
    nao.addEventListener('click', () => { rem.hidden = false; conf.hidden = true; });
    sim.addEventListener('click', async () => {
      const d = await agir(() => pedir('/api/projetos/remover-arquivo', { slug: atual.slug, nome: a.nome }), 'Arquivo removido.');
      if (d) recarregar(); else { rem.hidden = false; conf.hidden = true; }
    });
    acoes.append(baixar, rem, conf); li.append(nome, acoes); ul.append(li);
  }
}
async function recarregar() { try { atual = await buscar('/api/projetos/' + atual.slug); arquivos(atual.arquivos); } catch (e) { aviso('proj-erro', e.message); } }
async function abrir(slug) {
  aviso('proj-erro', null); aviso('proj-msg', null);
  rotinas = [];
  try { atual = await buscar('/api/projetos/' + slug); } catch (e) { aviso('proj-erro', e.message); return; }
  try { rotinas = (await buscar('/api/projetos/' + slug + '/rotinas')).rotinas ?? []; } catch { rotinas = []; }
  preencher(atual); mostrar('form');
  history.replaceState(null, '', '/projetos?projeto=' + encodeURIComponent(slug));
}
function dados() {
  return { nome: $('p-nome').value.trim(), descricao: $('p-desc').value.trim(), icone: '', cor: $('p-cor-hex').value.trim(), obra: $('p-obra').value.trim() || null, colaboradores: [...$('colabs').querySelectorAll('input:checked')].map(c => c.value), skills: [...$('skills-proj').querySelectorAll('input:checked')].map(c => c.value) };
}
$('novo').addEventListener('click', () => { history.replaceState(null, '', '/projetos'); atual = null; aviso('proj-erro', null); aviso('proj-msg', null); preencher(null); mostrar('form'); });
$('voltar').addEventListener('click', async () => { history.replaceState(null, '', '/projetos'); aviso('proj-erro', null); aviso('proj-msg', null); mostrar('lista'); try { await lista(); } catch (e) { aviso('proj-erro', e.message); } });
$('p-cor').addEventListener('input', () => { $('p-cor-hex').value = $('p-cor').value.toUpperCase(); cracha(); });
$('p-cor-hex').addEventListener('input', () => { if (/^#[0-9A-Fa-f]{6}$/.test($('p-cor-hex').value)) $('p-cor').value = $('p-cor-hex').value.toLowerCase(); cracha(); });
$('p-nome').addEventListener('input', cracha);
amostras();
$('form-proj').addEventListener('submit', async e => {
  e.preventDefault();
  if (atual) {
    const d = await agir(() => pedir('/api/projetos/salvar', { slug: atual.slug, ...dados(), instrucoes: $('p-instr').value }), 'Projeto salvo.');
    if (d) { atual = { ...atual, ...dados(), instrucoes: $('p-instr').value }; $('form-titulo').textContent = atual.nome; }
  } else {
    const pendente = imagemPendente;
    const d = await agir(() => pedir('/api/projetos/criar', { ...dados(), instrucoes: $('p-instr').value }), 'Projeto criado.');
    if (d) {
      let msg = $('proj-msg').textContent, falhou = null;
      // O projeto já existe; se a imagem falhar, ele fica sem ela e o aviso diz o porquê.
      if (pendente) try { await enviarImagem(d.slug, pendente); msg = 'Projeto criado com a imagem.'; } catch (e) { falhou = `O projeto foi criado, mas a imagem não: ${e.message}`; }
      await abrir(d.slug); aviso('proj-msg', msg); if (falhou) aviso('proj-erro', falhou);
    }
  }
});
// O aviso descreve o que removerProjeto (ops/empresa/projetos.mjs) faz de fato: move a pasta inteira para
// Archives/projetos/, passa a linha do índice para Encerrados e não mexe em config/crons.json, então
// as rotinas do projeto ficam cadastradas e falham ("projeto não encontrado") a cada horário.
function efeitosDoArquivo(p) {
  const n = rotinas.length, col = p.colaboradores ?? [];
  const itens = [
    `A pasta Projects/${p.slug}/ vai inteira para Archives/projetos/${p.slug}/: instruções, memória, arquivos e imagem. Nada é apagado.`,
    'O projeto sai desta lista e, no índice de projetos, passa de Ativos para Encerrados. Conversas novas neste projeto deixam de abrir.',
    n ? `${n === 1 ? 'A rotina deste projeto continua cadastrada' : `As ${n} rotinas deste projeto continuam cadastradas`}, mas ${n === 1 ? 'para' : 'param'} de rodar: cada horário vira uma falha "projeto não encontrado". Apague-${n === 1 ? 'a' : 'as'} em Rotinas antes, se não quiser esses avisos.` : 'O projeto não tem rotinas, então nenhuma tarefa agendada é afetada.',
    col.length ? `Quem vê continua igual: além do dono, ${col.join(', ')} ainda ${col.length === 1 ? 'lê' : 'leem'} a pasta arquivada pelo agente.` : 'Só o dono continua com acesso à pasta arquivada.',
    `Não há botão para desfazer. Para voltar, alguém precisa mover a pasta de Archives/projetos/${p.slug}/ de volta para Projects/ e a linha do índice de Encerrados para Ativos.`,
  ];
  return itens.map(t => el('li', null, t));
}
function confirmarArquivo(abrir) {
  $('confirma-arquivar').hidden = !abrir; abrirMais(false);
  if (!abrir) { $('mais-proj').focus(); return; }
  $('arquivar-titulo').textContent = `Você vai arquivar ${atual.nome}.`;
  $('arquivar-sim').textContent = `Arquivar ${atual.nome}`;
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
  const d = await agir(() => pedir('/api/projetos/remover', { slug: atual.slug }), `${nome} arquivado em Archives/projetos/.`);
  if (d) { const msg = $('proj-msg').textContent; atual = null; mostrar('lista'); try { await lista(); } catch (e) { aviso('proj-erro', e.message); } aviso('proj-msg', msg); }
  else confirmarArquivo(false);
});

// Imagem do projeto. Projeto já criado: envia na hora. Projeto novo: guarda e envia depois do Criar.
function conferirImagem(a) {
  if (!TIPOS_IMAGEM.includes(a.type)) return 'Use uma imagem png, jpg ou webp.';
  if (a.size > MAX_IMAGEM) return 'Imagem acima de 2 MB. Reduza e tente de novo.';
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
    aviso('proj-erro', null); aviso('proj-msg', 'Imagem pronta. Ela vai junto quando você criar o projeto.');
    return;
  }
  const d = await agir(() => enviarImagem(atual.slug, a), 'Imagem do projeto salva.');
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
  if (!atual) { limparPrevia(); cracha(); aviso('proj-msg', 'Imagem retirada.'); return; }
  const d = await agir(() => pedir('/api/projetos/remover-imagem', { slug: atual.slug }), 'Imagem tirada.');
  if (d) { atual = { ...atual, imagem: null }; cracha(); $('cracha-ico').focus(); }
});

// Contador das instruções: o teto do servidor é 20.000 caracteres.
function contar() {
  const n = $('p-instr').value.length;
  $('instr-conta').textContent = `${n.toLocaleString('pt-BR')} / ${MAX_INSTR.toLocaleString('pt-BR')}`;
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
  if (!texto.trim()) { avisoMelhorar('Escreva as instruções primeiro; a IA melhora o que já está ali.', true); $('p-instr').focus(); return; }
  melhorando = true; fecharSugestao();
  const b = $('melhorar'); b.disabled = true; b.setAttribute('aria-busy', 'true'); b.querySelector('span').textContent = 'Melhorando…';
  $('p-instr').readOnly = true;
  avisoMelhorar('A IA está reescrevendo. Pode levar até um minuto.');
  try {
    const d = await pedir('/api/projetos/melhorar', { texto });
    if (d.texto.trim() === texto.trim()) { avisoMelhorar('A IA não sugeriu mudanças.'); return; }
    sugerido = d.texto; avisoMelhorar(null);
    $('sugestao-texto').textContent = sugerido; $('sugestao').hidden = false;
    $('sugestao-usar').textContent = 'Usar este texto';
    $('sugestao-texto').focus();
  } catch (e) { avisoMelhorar(e.message, true); }
  finally { melhorando = false; b.disabled = false; b.removeAttribute('aria-busy'); b.querySelector('span').textContent = 'Melhorar com IA'; $('p-instr').readOnly = false; }
});
$('sugestao-usar').addEventListener('click', () => {
  if (sugerido === null) return;
  anterior = $('p-instr').value; $('p-instr').value = sugerido; sugerido = null; contar();
  $('sugestao').hidden = true;
  aviso('melhorar-msg', null);
  const m = $('melhorar-msg'); m.classList.remove('erro'); m.replaceChildren('Texto trocado. Salve para gravar. ');
  const desfazer = el('button', 'text-button', 'Desfazer'); desfazer.type = 'button';
  desfazer.addEventListener('click', () => { if (anterior === null) return; $('p-instr').value = anterior; anterior = null; contar(); avisoMelhorar('Voltou o texto de antes.'); $('p-instr').focus(); });
  m.append(desfazer); m.hidden = false;
  $('p-instr').focus();
});
$('sugestao-descartar').addEventListener('click', () => { fecharSugestao(); avisoMelhorar('Sugestão descartada. O texto continua o seu.'); $('melhorar').focus(); });

function ler(arquivo) {
  return new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => falha(new Error('Não foi possível ler o arquivo.')); r.readAsDataURL(arquivo); });
}
async function enviar(a) {
  if (!a || !atual) return;
  const ext = a.name.includes('.') ? a.name.split('.').pop().toLowerCase() : '';
  if (!EXT.includes(ext)) { aviso('proj-msg', null); aviso('proj-erro', `Formato .${ext || '?'} não aceito. Use ${EXT.join(', ')}.`); return; }
  if (a.size > MAX) { aviso('proj-msg', null); aviso('proj-erro', 'Arquivo acima de 20 MB.'); return; }
  const d = await agir(async () => { aviso('proj-msg', `Enviando ${a.name}…`); return pedir('/api/projetos/arquivo', { slug: atual.slug, nome: a.name, base64: await ler(a) }); }, 'Arquivo enviado.');
  if (d) recarregar();
}
$('enviar-arq').addEventListener('click', () => $('arq').click());
$('arq').addEventListener('change', () => { const a = $('arq').files[0]; $('arq').value = ''; enviar(a); });
const alvo = $('soltar');
alvo.addEventListener('dragover', e => { e.preventDefault(); alvo.classList.add('sobre'); });
alvo.addEventListener('dragleave', () => alvo.classList.remove('sobre'));
alvo.addEventListener('drop', e => { e.preventDefault(); alvo.classList.remove('sobre'); enviar(e.dataTransfer.files[0]); });

lista().then(() => { const q = new URLSearchParams(location.search).get('projeto'); if (q) return abrir(q); }).catch(e => aviso('proj-erro', e.message));
