// "O que sei de você": o que o agente guarda sobre o dono, para ele ler, corrigir e esquecer pelo painel.
// Lê USER.md, MEMORY.md e os MEMORY.md de Spaces/ e Projects/. O cliente nunca manda caminho: manda o id de um item que
// esta lista montou ("u:3", "m:7", "s:pasta:2", "p:pasta:5": arquivo + número da linha) e o texto que ele mostrou;
// se a linha de hoje não tem esse texto, é 409 e a tela recarrega.
// Também mostra o que os agentes anotaram sozinhos ("Aprende com você"): as preferências da pessoa da sessão ("g:3", privado/<pessoa>/MEMORY.md)
// e as de cada agente dela ("a:agente:2", privado/<pessoa>/agentes/<agente>/MEMORY.md). Só a memória dela, nunca a de outra pessoa.
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { erro, gravarAtomico, lerJson } from '../../ops/comum/util.mjs';
import { escreverFato, lerFato } from '../../ops/empresa/fatos.mjs';
import { gravarFato } from '../../ops/empresa/memoria.mjs';
import { acharSegredos } from '../../ops/empresa/git-sync.mjs';
import { REVY, idValido, lerAgentes } from '../../ops/agente/agentes.mjs';
import { aprendeLigado } from '../../ops/empresa/preferencias.mjs';
import { agentesDaPessoa, lerPessoas } from '../../ops/pessoas/pessoa.mjs';

export const MAX_TEXTO = 300;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const ID = /^(?:([umg]):(\d+)|([sp]):([A-Za-z0-9][A-Za-z0-9._-]*):(\d+)|a:([a-z][a-z0-9-]*):(\d+))$/;
const PASTAS = { s: 'Spaces', p: 'Projects' };

const bonito = (slug) => slug.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
// Arquivo ou pasta que é atalho (symlink) não vale: ler ou gravar por ele sairia da pasta do brain.
const ehAtalho = (abs) => { try { return lstatSync(abs).isSymbolicLink(); } catch { return false; } };
const seguro = (raiz, rel) => rel.split('/').every((_, i, a) => !ehAtalho(join(raiz, ...a.slice(0, i + 1))));
const linhasDe = (raiz, rel) => (seguro(raiz, rel) && existsSync(join(raiz, rel)) ? readFileSync(join(raiz, rel), 'utf8').split('\n') : []);

function nomeDaPasta(raiz, tipo, slug) {
  if (tipo === 'p') { const n = lerJson(join(raiz, 'Projects', slug, 'projeto.json'), {})?.nome; if (typeof n === 'string' && n.trim()) return n.trim(); }
  return bonito(slug);
}

// Fato vivo de MEMORY.md: texto + data. O que foi substituído ou resolvido já não é "o que sei".
function fatosVivos(raiz, rel, prefixo) {
  const itens = [];
  linhasDe(raiz, rel).forEach((cru, i) => {
    const f = lerFato(cru.replace(/\r$/, ''));
    if (f && f.texto && !f.substituido && !f.resolvido) itens.push({ id: `${prefixo}:${i + 1}`, texto: f.texto, data: f.data });
  });
  return itens;
}

// Todos os agentes da pessoa, com nome, personagem e as anotações vivas (pode ser nenhuma). A Revy anota direto nas preferências da
// pessoa, então não tem lista própria. `naoAnota`: o agente da esteira, que não tem a chave "Aprende com você".
function preferenciasDe(raiz, pessoa) {
  const vazio = { preferencias: [], agentes: [] };
  if (typeof pessoa !== 'string' || !/^[a-z][a-z0-9-]*$/.test(pessoa)) return vazio;
  const maisNovas = (l) => l.reverse().sort((a, b) => b.data.localeCompare(a.data));
  const preferencias = maisNovas(fatosVivos(raiz, `privado/${pessoa}/MEMORY.md`, 'g'));
  let agentes = [];
  try {
    const registro = lerAgentes(raiz);
    agentes = agentesDaPessoa(lerPessoas(raiz)[pessoa], registro).filter((id) => id !== REVY).map((id) => {
      const a = registro[id], itens = maisNovas(fatosVivos(raiz, `privado/${pessoa}/agentes/${id}/MEMORY.md`, `a:${id}`));
      return { id, nome: a.nome, personagem: a.personagem, faz: a.faz ?? '', aprende: aprendeLigado(a), ...(a.esteira !== undefined && { naoAnota: true }), itens };
    });
  } catch { /* registro ilegível: só as preferências da pessoa */ }
  return { preferencias, agentes };
}

export function listarMemoria(raiz, pessoa) {
  const quem = [];
  linhasDe(raiz, 'USER.md').forEach((cru, i) => {
    const m = /^- (.+?)\s*$/.exec(cru);
    if (m) quem.push({ id: `u:${i + 1}`, texto: m[1] });
  });
  const lembro = fatosVivos(raiz, 'MEMORY.md', 'm').reverse().sort((a, b) => b.data.localeCompare(a.data));
  const areas = [];
  for (const [tipo, pasta] of Object.entries(PASTAS)) {
    if (!existsSync(join(raiz, pasta))) continue;
    for (const e of readdirSync(join(raiz, pasta), { withFileTypes: true })) {
      if (!e.isDirectory() || !SLUG.test(e.name)) continue;
      const itens = fatosVivos(raiz, `${pasta}/${e.name}/MEMORY.md`, `${tipo}:${e.name}`).reverse().sort((a, b) => b.data.localeCompare(a.data));
      if (itens.length) areas.push({ nome: nomeDaPasta(raiz, tipo, e.name), tipo: tipo === 'p' ? 'projeto' : 'cliente', itens });
    }
  }
  areas.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  return { quem, lembro, areas, ...preferenciasDe(raiz, pessoa) };
}

function texto1Linha(t) {
  if (typeof t !== 'string') throw erro(400, 'Escreva o que devo saber.');
  const v = t.trim();
  if (!v) throw erro(400, 'Escreva o que devo saber.');
  if (/[\r\n]/.test(v)) throw erro(400, 'Use uma linha só.');
  if (v.length > MAX_TEXTO) throw erro(400, `Passou de ${MAX_TEXTO} letras. Encurte.`);
  if (acharSegredos(v).length) throw erro(400, 'Isso parece uma senha ou chave. Não guardo esse tipo de coisa.');
  return v;
}

// Acha a linha do item e confere que o texto mostrado ainda é o dela.
function achar(raiz, id, antes, pessoa) {
  const m = ID.exec(typeof id === 'string' ? id : '');
  if (!m) throw erro(404, 'Não achei esse item.');
  let arquivo;
  if (m[6]) {
    // O agente tem de ser de quem pede; a pasta é sempre a da pessoa da sessão.
    let meu = false;
    try { meu = idValido(m[6]) && m[6] !== REVY && agentesDaPessoa(lerPessoas(raiz)[pessoa], lerAgentes(raiz)).includes(m[6]); } catch { /* sem registro */ }
    if (!meu) throw erro(404, 'Não achei esse item.');
    arquivo = `privado/${pessoa}/agentes/${m[6]}/MEMORY.md`;
  } else if (m[1] === 'g') {
    if (typeof pessoa !== 'string' || !/^[a-z][a-z0-9-]*$/.test(pessoa)) throw erro(404, 'Não achei esse item.');
    arquivo = `privado/${pessoa}/MEMORY.md`;
  } else arquivo = m[1] ? (m[1] === 'u' ? 'USER.md' : 'MEMORY.md') : `${PASTAS[m[3]]}/${m[4]}/MEMORY.md`;
  const n = Number(m[2] ?? m[5] ?? m[7]);
  const linhas = linhasDe(raiz, arquivo);
  const cru = linhas[n - 1]?.replace(/\r$/, '');
  const ehUser = m[1] === 'u';
  let atual = null;
  if (cru !== undefined) atual = ehUser ? /^- (.+?)\s*$/.exec(cru)?.[1] : lerFato(cru)?.texto;
  if (!atual || atual !== antes) throw erro(409, 'Isso mudou enquanto você olhava. Atualizei a lista.');
  return { arquivo, linhas, n, cru, ehUser };
}

export function editarMemoria(raiz, { id, antes, texto }, pessoa) {
  const novo = texto1Linha(texto);
  const { arquivo, linhas, n, cru, ehUser } = achar(raiz, id, antes, pessoa);
  linhas[n - 1] = ehUser ? `- ${novo}` : escreverFato({ ...lerFato(cru), texto: novo });
  gravarAtomico(join(raiz, arquivo), linhas.join('\n'));
  return { mexidos: [arquivo] };
}

export function esquecerMemoria(raiz, { id, antes }, pessoa) {
  const { arquivo, linhas, n } = achar(raiz, id, antes, pessoa);
  linhas.splice(n - 1, 1); // a linha n, mesmo que haja outra igual antes dela
  gravarAtomico(join(raiz, arquivo), linhas.join('\n'));
  return { mexidos: [arquivo] };
}

export function ensinarMemoria(raiz, { texto }, hoje) {
  const limpo = texto1Linha(texto);
  if (!seguro(raiz, 'MEMORY.md')) throw erro(409, 'Não consigo gravar nesse arquivo.');
  const { mexidos } = gravarFato(raiz, 'MEMORY.md', { tipo: 'nota', texto: limpo, conferido: true, autor: null }, { hoje });
  // O item novo (a tela o põe na lista sem reler): é a última linha do arquivo.
  const n = linhasDe(raiz, 'MEMORY.md').filter((l, i, a) => i < a.length - 1 || l !== '').length;
  return { mexidos, item: { id: `m:${n}`, texto: limpo, data: hoje } };
}
