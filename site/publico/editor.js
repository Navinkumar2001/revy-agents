import { diferenca } from '../diff.mjs';
import { semJson } from './resposta.mjs';
import { mostrarAviso } from './toast.mjs';

const $ = id => document.getElementById(id);
const skill = new URL(location.href).searchParams.get('skill');
const arquivos = new Map();
let nome, csrf, modo = 'markdown', trabalhando = false;
let linhas = [], exibidas = 0, renderPendente;
const atual = () => arquivos.get(nome);
const tamanho = conteudo => new TextEncoder().encode(conteudo).length;
const modificado = a => a && a.conteudo !== a.salvo;
const FRONTMATTER = /^(---\r?\n)([\s\S]*?)(\r?\n---)/;
function elemento(tag, texto, classe) {
  const n = document.createElement(tag);
  if (texto !== undefined) n.textContent = texto;
  if (classe) n.className = classe;
  return n;
}
// Conta padrão do Claude: o select do cabeçalho só aparece com o módulo das contas ligado.
function contaDaSkill(texto) {
  return FRONTMATTER.exec(texto ?? '')?.[2].match(/^conta-claude:\s*(.*)$/m)?.[1].replace(/^["']|["']$/g, '').trim() ?? '';
}
function comConta(texto, conta) {
  const m = FRONTMATTER.exec(texto ?? '');
  if (!m) return texto;
  const eol = m[1].includes('\r\n') ? '\r\n' : '\n';
  const linhas = m[2].split(/\r?\n/).filter(l => !/^conta-claude:/.test(l));
  if (conta) linhas.push(`conta-claude: ${conta}`);
  return m[1] + linhas.join(eol) + m[3] + texto.slice(m[0].length);
}
function sincronizarConta() {
  const a = arquivos.get('SKILL.md');
  if ($('conta-caixa').hidden || !a) return;
  $('conta-claude').value = contaDaSkill(a.conteudo);
}
function contasNoCabecalho(lista) {
  if (!lista) return;
  const sem = elemento('option', 'Sem padrão'); sem.value = '';
  $('conta-claude').replaceChildren(sem, ...lista.contas.map(c => {
    const o = elemento('option', c.nome); o.value = c.nome; return o;
  }));
  $('conta-caixa').hidden = false;
  sincronizarConta();
}
// A faixa do topo diz o que está em andamento e os problemas; o "deu certo" vai no aviso (toast).
function avisar(texto, problema = false) {
  $('mensagem-status').textContent = texto;
  $('mensagem-status').classList.toggle('problem', problema);
  $('mensagem-status').hidden = !texto;
}
function pronto(texto) { avisar(''); mostrarAviso(texto); }
async function api(url, dados, signal) {
  const resposta = await fetch(url, dados ? {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': csrf },
    body: JSON.stringify(dados), signal,
  } : { cache: 'no-store' });
  let resultado;
  try { resultado = await resposta.json(); } catch { throw new Error(semJson(resposta.status)); }
  if (!resposta.ok) { const erro = new Error(resultado.erro || 'Não foi possível concluir. Tente novamente.'); erro.status = resposta.status; throw erro; }
  return resultado;
}
function controles() {
  const a = atual(), alterado = modificado(a), excedeu = a && tamanho(a.conteudo) > 32768;
  $('salvar').disabled = trabalhando || !alterado || excedeu || a.conflito;
  $('conta-claude').disabled = trabalhando;
  $('texto-md').disabled = trabalhando || !a;
  for (const b of $('arquivos').querySelectorAll('button')) {
    b.disabled = trabalhando;
    b.classList.toggle('modified', modificado(arquivos.get(b.dataset.nome)));
  }
  $('estado-rascunho').textContent = a?.conflito ? 'Versão mudou no disco' : excedeu ? 'Acima do limite de 32 KB' : alterado ? 'Rascunho não salvo' : a ? 'Arquivo salvo' : 'Leitura indisponível';
  $('tamanho-md').textContent = a ? `${(tamanho(a.conteudo) / 1024).toFixed(1).replace('.', ',')} / 32 KB` : '';
  $('tamanho-md').classList.toggle('over-limit', Boolean(excedeu));
  $('conflito').hidden = !a?.conflito;
}
function maisLinhas() {
  const fragmento = document.createDocumentFragment();
  for (const l of linhas.slice(exibidas, exibidas + 1000)) {
    const tr = elemento('tr', undefined, l.tipo);
    const marca = l.tipo === 'adicionada' ? '+' : l.tipo === 'removida' ? '−' : '';
    const sinal = elemento('td', marca); sinal.setAttribute('aria-label', { adicionada: 'Linha adicionada', removida: 'Linha removida', igual: 'Linha mantida' }[l.tipo]);
    const texto = elemento('td', l.texto);
    if (l.semQuebra) texto.append(elemento('span', 'Sem quebra de linha ao final', 'newline-note'));
    tr.append(elemento('td', l.antes ?? ''), elemento('td', l.depois ?? ''), sinal, texto); fragmento.append(tr);
  }
  $('linhas-diff').append(fragmento); exibidas = Math.min(linhas.length, exibidas + 1000);
  $('mais-linhas').hidden = exibidas >= linhas.length;
  $('mais-linhas').textContent = `Carregar mais linhas (${exibidas} de ${linhas.length})`;
}
function documento() {
  const a = atual(); if (!a) return;
  linhas = diferenca(a.salvo, a.conteudo);
  const inclusoes = linhas.filter(l => l.tipo === 'adicionada').length;
  const remocoes = linhas.filter(l => l.tipo === 'removida').length;
  $('contagem-diff').children[0].textContent = `+${inclusoes}`;
  $('contagem-diff').children[1].textContent = `−${remocoes}`;
  $('contagem-diff').setAttribute('aria-label', `${inclusoes} linhas adicionadas e ${remocoes} removidas`);
  $('contagem-diff').hidden = !inclusoes && !remocoes; // "+0 −0" em verde e vermelho seria cor sem estado
  $('markdown').textContent = a.conteudo || 'Arquivo vazio.';
  if ($('texto-md').value !== a.conteudo) $('texto-md').value = a.conteudo;
  // O nome do arquivo, sem a pasta: o caminho no brain é coisa de quem instalou.
  $('arquivo-caminho').textContent = nome;
  $('diff-vazio').hidden = modificado(a);
  $('linhas-diff').replaceChildren(); exibidas = 0;
  $('comparacao').querySelector('table').hidden = !modificado(a);
  if (modificado(a)) maisLinhas(); else $('mais-linhas').hidden = true;
  sincronizarConta();
  controles();
}
function visualizar(proximo) {
  modo = proximo;
  for (const [id, m] of [['leitura', 'markdown'], ['comparacao', 'diff'], ['edicao', 'editar']]) $(id).hidden = modo !== m;
  for (const [id, m] of [['ver-markdown', 'markdown'], ['ver-diff', 'diff'], ['ver-editar', 'editar']]) $(id).setAttribute('aria-pressed', String(modo === m));
  if (modo === 'editar') $('texto-md').focus();
}
function escolher(proximo) {
  nome = proximo;
  for (const b of $('arquivos').children) b.setAttribute('aria-pressed', String(b.dataset.nome === nome));
  documento(); avisar('');
}
const data = iso => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
// Scripts declarados no SKILL.md. O de nível 3 mostra quem aprovou esta versão, as chaves e o botão Revogar.
function scripts(lista = []) {
  $('scripts').hidden = !lista.length;
  $('lista-scripts').replaceChildren(...lista.map(s => {
    const li = elemento('li'), info = elemento('div');
    info.append(elemento('strong', s.acao), ` · nível ${s.nivel}${s.nivel === 3 ? ' · roda na máquina' : ''}`);
    const linha = t => info.append(elemento('span', t, 'detalhe'));
    if (s.erro) { info.append(elemento('span', s.erro, 'detalhe barrado')); li.append(info); return li; }
    if (s.tools?.length) linha(`Tools: ${s.tools.join(', ')}`);
    if (s.nivel === 3) {
      linha(`Chaves do .env: ${s.chaves.length ? s.chaves.join(', ') : 'nenhuma'}`);
      if (s.bloqueio) info.append(elemento('span', `Não roda: ${s.bloqueio}`, 'detalhe barrado'));
      else {
        linha(`Aprovado por ${s.aprovacao.por.map(a => '@' + a.por).join(' e ')} em ${data(s.aprovacao.em)} · versão ${s.versao.slice(0, 8)}`);
        linha(s.passaSozinho ? 'Passa sem perguntar' : `Pede sim a cada execução: ${s.aprovadas} de 5`);
      }
    }
    li.append(info);
    if (s.nivel === 3 && !s.revogado && !s.bloqueio) {
      const b = elemento('button', 'Revogar');
      b.addEventListener('click', async () => {
        if (b.dataset.confirmar !== '1') { b.dataset.confirmar = '1'; b.textContent = 'Confirmar revogação'; return; }
        b.disabled = true;
        try { const r = await api('/api/skills/revogar-script', { skill, acao: s.acao }); scripts(r.scripts); pronto(`Script ${s.acao} revogado. Ele só volta a rodar com uma nova proposta aprovada.`); }
        catch (e) { b.disabled = false; avisar(e.message, true); }
      });
      li.append(b);
    }
    return li;
  }));
}
function tituloDe(conteudo, slug) {
  const h1 = /^# (.+)$/m.exec(String(conteudo ?? '').replace(/^---\r?\n[\s\S]*?\r?\n---/, ''))?.[1].trim();
  if (h1) return h1;
  const t = String(slug).replace(/[-_]+/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : String(slug);
}
async function abrir() {
  try {
    if (!skill) throw new Error('Escolha uma skill no painel para abrir o editor.');
    const dados = await api(`/api/skills?skill=${encodeURIComponent(skill)}`);
    csrf = dados.csrf;
    // O nome para o dono: o "# " do SKILL.md, ou o slug em palavras (tituloDaSkill em site/servidor/skills.mjs).
    const titulo = tituloDe(dados.arquivos.find(a => a.nome === 'SKILL.md')?.conteudo, dados.skill);
    $('nome-skill').textContent = titulo;
    scripts(dados.scripts);
    document.title = `${titulo} · Editor de skill · Revy`;
    $('arquivos').replaceChildren();
    for (const arquivo of dados.arquivos) {
      arquivos.set(arquivo.nome, { ...arquivo, salvo: arquivo.conteudo, conflito: false });
      const b = elemento('button', arquivo.nome); b.dataset.nome = arquivo.nome;
      b.addEventListener('click', () => escolher(arquivo.nome)); $('arquivos').append(b);
    }
    if (!arquivos.size) throw new Error('Esta skill não tem arquivos Markdown disponíveis.');
    contasNoCabecalho(dados.contasClaude);
    escolher(arquivos.has('SKILL.md') ? 'SKILL.md' : arquivos.keys().next().value);
  } catch (e) { $('nome-skill').textContent = skill || 'Skill não selecionada'; avisar(e.message, true); controles(); }
}
async function salvar() {
  const a = atual(); if (trabalhando || !modificado(a)) return;
  trabalhando = true; controles(); avisar('Salvando alterações…');
  try {
    const salvo = await api('/api/skills/salvar', { skill, nome, conteudo: a.conteudo, revisao: a.revisao });
    a.salvo = salvo.conteudo; a.conteudo = salvo.conteudo; a.revisao = salvo.revisao;
    documento(); pronto('Alterações salvas na skill.');
  } catch (e) { if (e.status === 409) a.conflito = true; avisar(e.message, true); }
  finally { trabalhando = false; controles(); }
}
$('salvar').addEventListener('click', salvar);
// Trocar a conta grava só o frontmatter no disco; o rascunho local recebe a mesma linha.
$('conta-claude').addEventListener('change', async () => {
  if (trabalhando) return;
  const conta = $('conta-claude').value || null;
  trabalhando = true; controles(); avisar('Gravando a conta do Claude…');
  try {
    await api('/api/skills/conta', { skill, conta });
    const a = arquivos.get('SKILL.md');
    if (a) { a.salvo = comConta(a.salvo, conta); a.conteudo = comConta(a.conteudo, conta); }
    const dados = await api(`/api/skills?skill=${encodeURIComponent(skill)}`);
    const fresco = dados.arquivos.find(x => x.nome === 'SKILL.md');
    if (a && fresco) a.revisao = fresco.revisao;
    documento();
    pronto(conta ? `Conta do Claude: ${conta}.` : 'Skill sem conta padrão do Claude.');
  } catch (e) { avisar(e.message, true); sincronizarConta(); }
  finally { trabalhando = false; controles(); }
});
$('mais-linhas').addEventListener('click', maisLinhas);
for (const [id, m] of [['ver-markdown', 'markdown'], ['ver-diff', 'diff'], ['ver-editar', 'editar']]) $(id).addEventListener('click', () => visualizar(m));
$('texto-md').addEventListener('input', () => {
  atual().conteudo = $('texto-md').value; controles();
  clearTimeout(renderPendente); renderPendente = setTimeout(documento, 160);
});
$('comparar-atual').addEventListener('click', async () => {
  trabalhando = true; controles();
  try {
    const dados = await api(`/api/skills?skill=${encodeURIComponent(skill)}`);
    const arquivo = dados.arquivos.find(a => a.nome === nome);
    if (!arquivo) throw new Error('O arquivo não está mais disponível. Copie seu rascunho antes de fechar esta aba.');
    csrf = dados.csrf; atual().salvo = arquivo.conteudo; atual().revisao = arquivo.revisao; atual().conflito = false;
    documento(); visualizar('diff'); avisar('Comparando seu rascunho com a versão atual. Confira antes de salvar.');
  } catch (e) { avisar(e.message, true); }
  finally { trabalhando = false; controles(); }
});
window.addEventListener('beforeunload', e => { if ([...arquivos.values()].some(modificado)) { e.preventDefault(); e.returnValue = ''; } });
abrir();
