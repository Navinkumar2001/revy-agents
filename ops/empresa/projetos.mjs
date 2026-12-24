import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { erro, gravarAtomico, lerJson } from '../comum/util.mjs';
import { PERFIL_REFLEXAO } from '../pessoas/pessoa-base.mjs';
import { arquivoPessoas } from "../comum/caminhos.mjs";
import { esquecerProjeto, restritoNoPedido, veNoPedido } from './projetos-do-agente.mjs';

// Upload de arquivo do projeto (o painel manda base64): teto, conferência do conteúdo e nome limpo.
export const MAX_REFERENCIA = 20 * 1024 * 1024;
export const MAGIC = { png: b => b.subarray(0, 4).toString('hex') === '89504e47', jpg: b => b[0] === 0xff && b[1] === 0xd8, webp: b => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP', pdf: b => b.subarray(0, 4).toString() === '%PDF', zip: b => b[0] === 0x50 && b[1] === 0x4b };
export function base64(s, max) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(s) || !s) throw erro(400, 'Arquivo inválido.');
  if (Math.floor(s.length * 3 / 4) > max + 3) throw erro(413, `Arquivo acima de ${max / 1048576} MB.`);
  const b = Buffer.from(s, 'base64');
  if (b.length > max) throw erro(413, `Arquivo acima de ${max / 1048576} MB.`);
  return b;
}
export const extensao = nome => /\.([a-z0-9]+)$/i.exec(nome)?.[1].toLowerCase();
export function nomeSeguro(nome) {
  if (typeof nome !== 'string') throw erro(400, 'Nome inválido.');
  const limpo = nome.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._ -]/g, '').trim().replace(/\s+/g, '-').replace(/^[.-]+/, '').slice(-80);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.[A-Za-z0-9]+$/.test(limpo) || limpo.includes('..')) throw erro(400, 'Nome de arquivo inválido.');
  return limpo;
}

export const EXT_PROJETO = ['pdf', 'docx', 'xlsx', 'pptx', 'csv', 'txt', 'md', 'png', 'jpg'];
const SLUG = /^[a-z0-9][a-z0-9-]{1,40}$/;
const CONTA_CLAUDE = /^[a-z0-9][a-z0-9-]{0,30}$/;
const COR = /^#[0-9A-Fa-f]{6}$/;
const MAX_INSTRUCOES = 20000;
const MAX_SKILLS = 20;
const NOME_SKILL = /^[a-z][a-z0-9-]*$/;
// Tipo da fonte: os quatro de sempre ou o id de uma conexão do escritório (Composio, login próprio),
// que é aberto. Só letras minúsculas, números e hífen: o tipo vai cru na nota da conversa.
const TIPO_FONTE = /^[a-z][a-z0-9-]{1,39}$/;
const MAX_FONTES = 10;
const MAX_URL_FONTE = 300;
const MAX_NOME_FONTE = 80;
const CONTROLES = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const INDICE = 'Projects/_indice.md';
// Endereços do painel em /api/projetos/: projeto com esse nome ganha o sufixo -2.
const RESERVADOS = ['acesso', 'colheita'];
// Nomes de desenho da tela (projetos-comum.mjs) com mais de 4 letras; os curtos já passam no limite.
const DESENHOS_LONGOS = ['codigo', 'maleta', 'capelo', 'coracao', 'lampada', 'globo', 'grafico', 'livro', 'foguete', 'caixa', 'pasta', 'github'];
const ehObjeto = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const gravarJson = (a, v) => gravarAtomico(a, JSON.stringify(v, null, 2) + '\n');
const pessoasDe = raiz => lerJson(arquivoPessoas(raiz), {});
const pastaDe = (raiz, slug) => join(raiz, 'Projects', slug);

export function slugDe(nome) {
  return String(nome ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 41).replace(/-+$/, '');
}

function slugValido(slug) {
  if (typeof slug !== 'string' || !SLUG.test(slug)) throw erro(400, 'Projeto inválido.');
  return slug;
}

// Fonte do projeto: página do Notion, pasta do Drive, site ou link de outra conexão (url com http).
// O agente só cita o link na nota da conversa; quem busca o conteúdo é ele.
function validarFonte(f) {
  if (!ehObjeto(f)) throw erro(400, 'fontes: cada fonte precisa de tipo e url.');
  if (typeof f.tipo !== 'string' || !TIPO_FONTE.test(f.tipo)) throw erro(400, 'fontes: tipo com letras minúsculas, números e hífen.');
  if (typeof f.url !== 'string' || !f.url.trim() || f.url.length > MAX_URL_FONTE || CONTROLES.test(f.url)) {
    throw erro(400, `fontes: url de 1 a ${MAX_URL_FONTE} caracteres, sem controles.`);
  }
  const url = f.url.trim();
  if (!/^https?:\/\//.test(url)) throw erro(400, 'fontes: a url precisa começar com http:// ou https://.');
  let nome = null;
  if (f.nome != null && f.nome !== '') {
    if (typeof f.nome !== 'string' || f.nome.length > MAX_NOME_FONTE || CONTROLES.test(f.nome)) throw erro(400, `fontes: nome de até ${MAX_NOME_FONTE} caracteres, em uma linha.`);
    nome = f.nome.trim() || null;
  }
  return nome ? { tipo: f.tipo, url, nome } : { tipo: f.tipo, url };
}

// Repetida some, como em colaboradores; a ordem é a do painel.
function validarFontes(lista) {
  const itens = lista ?? [];
  if (!Array.isArray(itens)) throw erro(400, 'fontes: lista de fontes.');
  const fontes = [], vistas = new Set();
  for (const f of itens) {
    const fonte = validarFonte(f);
    if (vistas.has(fonte.url)) continue;
    vistas.add(fonte.url);
    fontes.push(fonte);
  }
  if (fontes.length > MAX_FONTES) throw erro(400, `fontes: até ${MAX_FONTES} links.`);
  return fontes;
}

function validar(d, pessoas) {
  const texto = (v, campo, min, max) => {
    if (typeof v !== 'string' || v.trim().length < min || v.length > max || /[\r\n]/.test(v)) throw erro(400, `${campo}: texto de ${min} a ${max} caracteres, em uma linha.`);
    return v.trim();
  };
  const nome = texto(d.nome, 'nome', 1, 80);
  if (/[[\]]/.test(nome)) throw erro(400, 'nome: sem colchetes.');
  const descricao = texto(d.descricao ?? '', 'descricao', 0, 300);
  const icone = texto(d.icone ?? '', 'icone', 0, 16);
  // Um emoji ou letra, ou o nome de um desenho da tela (projetos-comum.mjs).
  if ([...icone].length > 4 && !DESENHOS_LONGOS.includes(icone)) throw erro(400, 'icone: até 4 caracteres.');
  if (typeof d.cor !== 'string' || !COR.test(d.cor)) throw erro(400, 'cor: use #RRGGBB.');
  if (!Array.isArray(d.colaboradores ?? [])) throw erro(400, 'colaboradores: lista de perfis.');
  const colaboradores = [...new Set(d.colaboradores ?? [])];
  for (const c of colaboradores) if (typeof c !== 'string' || !Object.hasOwn(pessoas, c)) throw erro(400, `colaboradores: perfil desconhecido (${c}).`);
  if (!Array.isArray(d.skills ?? [])) throw erro(400, 'skills: lista de nomes.');
  const skills = [...new Set(d.skills ?? [])];
  if (skills.length > MAX_SKILLS) throw erro(400, `skills: até ${MAX_SKILLS} nomes.`);
  for (const s of skills) if (typeof s !== 'string' || !NOME_SKILL.test(s)) throw erro(400, `skills: nome inválido (${s}).`);
  const fontes = validarFontes(d.fontes);
  if (d.cliente != null && (typeof d.cliente !== 'string' || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(d.cliente))) throw erro(400, 'cliente: identificador da pasta em Spaces.');
  const cliente = d.cliente ?? null;
  let contaClaude = null;
  if (d.contaClaude != null && d.contaClaude !== '') {
    if (typeof d.contaClaude !== 'string' || !CONTA_CLAUDE.test(d.contaClaude)) throw erro(400, 'contaClaude: nome de conta inválido.');
    contaClaude = d.contaClaude;
  }
  return { nome, descricao, icone, cor: d.cor, colaboradores, skills, fontes, ...(cliente ? { cliente } : {}), ...(contaClaude ? { contaClaude } : {}) };
}

function instrucoesValidas(t) {
  if (typeof t !== 'string' || t.length > MAX_INSTRUCOES) throw erro(400, `instrucoes: texto de até ${MAX_INSTRUCOES} caracteres.`);
  return t;
}

const linhaDe = (p, slug) => `- [${p.nome}](${slug}/INSTRUCOES.md): ${p.descricao}`.trimEnd();
// Índice da pasta do projeto e da pasta de arquivos: uma linha por item, como no resto da pasta.
const indiceDoProjeto = p => [
  `# ${p.nome}`,
  '',
  '- `INSTRUCOES.md` — instruções do projeto',
  '- `MEMORY.md` — memória do projeto',
  '- `projeto.json` — dados do projeto',
  '- `arquivos/` — arquivos do projeto',
  '',
].join('\n');
const INDICE_ARQUIVOS = '# Arquivos\n\nUm arquivo por linha.\n';
// Todo link da linha, relativo à pasta do índice, resolvido: mesma conta em qualquer versão do texto.
// A comparação sem diferenciar maiúsculas usa o mesmo critério do podeVer.
const alvosDe = (linha, base) => [...linha.matchAll(/\]\(([^)\s]+)\)/g)].map(m => posix.join(base, m[1]).toLowerCase());
const aponta = (linha, slug, base) => alvosDe(linha, base).some(alvo => alvo.startsWith(`${posix.join(base, slug)}/`.toLowerCase()));

function lerIndice(raiz) {
  const a = join(raiz, INDICE);
  return existsSync(a) ? readFileSync(a, 'utf8') : '# Projects\n\n## Ativos\n\n## Encerrados\n';
}
function gravarIndice(raiz, linhas) {
  mkdirSync(join(raiz, 'Projects'), { recursive: true });
  writeFileSync(join(raiz, INDICE), linhas.join('\n').replace(/\n*$/, '\n'));
}
// Põe a linha no fim do bloco da seção (cria a seção se faltar), antes das linhas em branco finais.
function inserirNaSecao(linhas, secao, nova) {
  let i = linhas.findIndex(l => l.trim() === secao);
  if (i < 0) { while (linhas.length && !linhas.at(-1).trim()) linhas.pop(); linhas.push('', secao, ''); i = linhas.length - 2; }
  let fim = i + 1;
  while (fim < linhas.length && !linhas[fim].startsWith('## ')) fim++;
  let ult = fim;
  while (ult > i + 1 && !linhas[ult - 1].trim()) ult--;
  if (ult === i + 1) { linhas.splice(i + 1, 0, '', nova); } else linhas.splice(ult, 0, nova);
  return linhas;
}

export function listarProjetos(raiz) {
  const dir = join(raiz, 'Projects');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(n => SLUG.test(n) && existsSync(join(dir, n, 'projeto.json')))
    .map(slug => ({ slug, ...lerJson(join(dir, slug, 'projeto.json'), {}) }))
    .sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
}

// Imagem do projeto: um arquivo só, Projects/<slug>/imagem.<png|jpg|webp>, que substitui o emoji
// ou a letra no crachá. Fica fora de arquivos/ para não virar arquivo de conhecimento.
export const MAX_IMAGEM = 2 * 1024 * 1024;
export const TIPOS_IMAGEM = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const nomesImagem = Object.keys(TIPOS_IMAGEM).map(ext => `imagem.${ext}`);
function imagemDe(pasta) {
  for (const nome of nomesImagem) {
    try { const st = lstatSync(join(pasta, nome)); if (st.isFile()) return { nome, formato: extensao(nome), versao: Math.floor(st.mtimeMs) }; } catch { /* não há */ }
  }
  return null;
}

export function lerProjeto(raiz, slug) {
  if (typeof slug !== 'string' || !SLUG.test(slug)) return null;
  const pasta = pastaDe(raiz, slug), arq = join(pasta, 'projeto.json');
  if (!existsSync(arq)) return null;
  const arquivos = join(pasta, 'arquivos'), dados = lerJson(arq, {});
  return {
    slug, ...dados, skills: Array.isArray(dados.skills) ? dados.skills : [],
    fontes: Array.isArray(dados.fontes) ? dados.fontes : [],
    imagem: imagemDe(pasta),
    instrucoes: existsSync(join(pasta, 'INSTRUCOES.md')) ? readFileSync(join(pasta, 'INSTRUCOES.md'), 'utf8') : '',
    arquivos: existsSync(arquivos) ? readdirSync(arquivos).filter(n => !n.startsWith('.') && n !== '_indice.md').sort().flatMap(nome => { try { return [{ nome, tamanho: statSync(join(arquivos, nome)).size }]; } catch { return []; } }) : [],
  };
}

export function criarProjeto(raiz, dados, hoje = new Date()) {
  if (!ehObjeto(dados)) throw erro(400, 'Dados inválidos.');
  const p = validar(dados, pessoasDe(raiz));
  const instrucoes = instrucoesValidas(dados.instrucoes ?? '');
  const base = slugDe(p.nome);
  if (!SLUG.test(base)) throw erro(400, 'nome: precisa gerar um identificador de 2 a 41 letras ou números.');
  let slug = base;
  for (let n = 2; RESERVADOS.includes(slug) || existsSync(pastaDe(raiz, slug)) || existsSync(join(raiz, 'Archives', 'projetos', slug)); n++) slug = `${base.slice(0, 41 - String(n).length - 1).replace(/-+$/, '')}-${n}`;
  const acesso = esquecerProjeto(raiz, slug);
  const pasta = pastaDe(raiz, slug);
  mkdirSync(join(pasta, 'arquivos'), { recursive: true });
  gravarJson(join(pasta, 'projeto.json'), { ...p, criado: hoje.toISOString().slice(0, 10) });
  writeFileSync(join(pasta, 'INSTRUCOES.md'), instrucoes);
  writeFileSync(join(pasta, 'MEMORY.md'), `# Memória do projeto ${p.nome}\n`);
  writeFileSync(join(pasta, '_indice.md'), indiceDoProjeto(p));
  writeFileSync(join(pasta, 'arquivos', '_indice.md'), INDICE_ARQUIVOS);
  gravarIndice(raiz, inserirNaSecao(lerIndice(raiz).split('\n'), '## Ativos', linhaDe(p, slug)));
  return { slug, mexidos: [`Projects/${slug}/`, `Projects/${slug}/_indice.md`, `Projects/${slug}/arquivos/_indice.md`, INDICE, ...(acesso ? [acesso] : [])] };
}

export function salvarProjeto(raiz, slug, dados) {
  const atual = lerProjeto(raiz, slugValido(slug));
  if (!atual) throw erro(404, 'Projeto não encontrado.');
  if (!ehObjeto(dados)) throw erro(400, 'Dados inválidos.');
  const p = validar({ ...atual, ...dados }, pessoasDe(raiz));
  const instrucoes = 'instrucoes' in dados ? instrucoesValidas(dados.instrucoes) : atual.instrucoes;
  const pasta = pastaDe(raiz, slug);
  gravarJson(join(pasta, 'projeto.json'), { ...p, criado: atual.criado });
  writeFileSync(join(pasta, 'INSTRUCOES.md'), instrucoes);
  const linhas = lerIndice(raiz).split('\n'), nova = linhaDe(p, slug), i = linhas.findIndex(l => l.startsWith('- ') && aponta(l, slug, 'Projects'));
  if (i >= 0) linhas[i] = nova; else inserirNaSecao(linhas, '## Ativos', nova);
  gravarIndice(raiz, linhas);
  return { mexidos: [`Projects/${slug}/`, INDICE] };
}

export function removerProjeto(raiz, slug) {
  const atual = lerProjeto(raiz, slugValido(slug));
  if (!atual) throw erro(404, 'Projeto não encontrado.');
  const destino = join(raiz, 'Archives', 'projetos', slug);
  if (existsSync(destino)) throw erro(409, 'Já existe um projeto arquivado com esse identificador.');
  mkdirSync(join(raiz, 'Archives', 'projetos'), { recursive: true });
  renameSync(pastaDe(raiz, slug), destino);
  const linhas = lerIndice(raiz).split('\n').filter(l => !(l.startsWith('- ') && aponta(l, slug, 'Projects')));
  inserirNaSecao(linhas, '## Encerrados', `- [${atual.nome}](../Archives/projetos/${slug}/INSTRUCOES.md): ${atual.descricao}`.trimEnd());
  gravarIndice(raiz, linhas);
  return { mexidos: [`Projects/${slug}/`, `Archives/projetos/${slug}/`, INDICE] };
}

// O formato vem dos bytes, não do nome: png, jpg ou webp, até MAX_IMAGEM. Troca a anterior.
export function definirImagem(raiz, slug, bytes) {
  if (!lerProjeto(raiz, slugValido(slug))) throw erro(404, 'Projeto não encontrado.');
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw erro(400, 'Imagem inválida.');
  if (bytes.length > MAX_IMAGEM) throw erro(413, `Imagem acima de ${MAX_IMAGEM / 1048576} MB.`);
  const formato = Object.keys(TIPOS_IMAGEM).find(ext => MAGIC[ext](bytes));
  if (!formato) throw erro(400, 'Use uma imagem png, jpg ou webp.');
  const pasta = pastaDe(raiz, slug);
  for (const nome of nomesImagem) rmSync(join(pasta, nome), { force: true });
  writeFileSync(join(pasta, `imagem.${formato}`), bytes);
  return { imagem: imagemDe(pasta), mexidos: [`Projects/${slug}/`] };
}

export function removerImagem(raiz, slug) {
  if (!lerProjeto(raiz, slugValido(slug))) throw erro(404, 'Projeto não encontrado.');
  const pasta = pastaDe(raiz, slug);
  if (!imagemDe(pasta)) throw erro(404, 'O projeto não tem imagem.');
  for (const nome of nomesImagem) rmSync(join(pasta, nome), { force: true });
  return { mexidos: [`Projects/${slug}/`] };
}

function arquivoDoProjeto(raiz, slug, nome) {
  if (!lerProjeto(raiz, slugValido(slug))) throw erro(404, 'Projeto não encontrado.');
  const n = nomeSeguro(nome);
  return { n, pasta: join(pastaDe(raiz, slug), 'arquivos') };
}

// Toda pasta tem índice; depois de subir ou tirar um arquivo, o de arquivos/ é refeito.
function atualizarIndiceArquivos(pasta) {
  const arquivos = readdirSync(pasta, { withFileTypes: true })
    .filter((d) => d.isFile() && !d.name.startsWith('.') && d.name !== '_indice.md')
    .map((d) => d.name)
    .sort();
  writeFileSync(join(pasta, '_indice.md'), ['# Arquivos', '', ...arquivos.map((n) => `- \`${n}\``), ''].join('\n'));
}

export function adicionarArquivo(raiz, slug, nome, bytes) {
  const { n, pasta } = arquivoDoProjeto(raiz, slug, nome), ext = extensao(n);
  if (!EXT_PROJETO.includes(ext)) throw erro(400, `Tipo não aceito. Use ${EXT_PROJETO.join(', ')}.`);
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw erro(400, 'Arquivo inválido.');
  if (bytes.length > MAX_REFERENCIA) throw erro(413, `Arquivo acima de ${MAX_REFERENCIA / 1048576} MB.`);
  const tipo = ['pptx', 'docx', 'xlsx'].includes(ext) ? 'zip' : ext;
  if (MAGIC[tipo] && !MAGIC[tipo](bytes)) throw erro(400, 'O conteúdo não confere com o tipo do arquivo.');
  mkdirSync(pasta, { recursive: true });
  try { writeFileSync(join(pasta, n), bytes, { flag: 'wx' }); } catch (e) { throw e.code === 'EEXIST' ? erro(409, 'Já existe um arquivo com esse nome.') : e; }
  atualizarIndiceArquivos(pasta);
  return { nome: n, mexidos: [`Projects/${slug}/arquivos/`, `Projects/${slug}/arquivos/_indice.md`] };
}

export function removerArquivo(raiz, slug, nome) {
  const { n, pasta } = arquivoDoProjeto(raiz, slug, nome);
  if (!existsSync(join(pasta, n))) throw erro(404, 'Arquivo não encontrado.');
  rmSync(join(pasta, n));
  atualizarIndiceArquivos(pasta);
  return { nome: n, mexidos: [`Projects/${slug}/arquivos/`, `Projects/${slug}/arquivos/_indice.md`] };
}

// Colheita do claude.ai. Formato assumido (a colheita em si ainda não existe no repo): a pasta
// Resources/claude-projects/<nome>/ traz INSTRUCOES.md (ou instrucoes.md) e uma subpasta arquivos/
// com os brutos, e o _indice.md lista uma linha por Project: `- \`<nome>\` — <descrição>`.
// Daqui só se lê: quem escreve na colheita é o Claude Code com o Chrome do dono.
const COLHEITA = 'Resources/claude-projects';
const COR_PADRAO = '#A3A3A3';

function nomeDaColheita(nome) {
  if (typeof nome !== 'string') throw erro(400, 'Nome inválido.');
  const n = nome.trim();
  if (!n || n.includes('..') || /[/\\]/.test(n) || n.startsWith('.')) throw erro(400, 'Nome inválido.');
  return n;
}

// Nome legível: hífen e sublinhado viram espaço, como o Project aparece no claude.ai.
const legivelDe = nome => nome.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();

export function listarColheita(raiz) {
  const dir = join(raiz, COLHEITA);
  let itens;
  try { itens = readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  const lista = itens.filter(i => i.isDirectory() && !i.name.startsWith('.')).map(i => {
    const pasta = join(dir, i.name);
    let arquivos = 0;
    // Conta só o que a importação leva: arquivos de topo com extensão aceita.
    try {
      arquivos = readdirSync(join(pasta, 'arquivos'), { withFileTypes: true })
        .filter(a => a.isFile() && !a.name.startsWith('.') && EXT_PROJETO.includes(extensao(a.name))).length;
    } catch { /* sem arquivos/ ou pasta ilegível */ }
    return {
      nome: i.name,
      pasta: `${COLHEITA}/${i.name}`,
      temInstrucoes: existsSync(join(pasta, 'INSTRUCOES.md')) || existsSync(join(pasta, 'instrucoes.md')),
      arquivos,
    };
  });
  return lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

function descricaoDaColheita(raiz, nome) {
  let texto;
  try { texto = readFileSync(join(raiz, COLHEITA, '_indice.md'), 'utf8'); } catch { return ''; }
  for (const linha of texto.split('\n')) {
    const m = /^\s*-\s*`([^`]+)`\s*(?:—\s*)?(.*)$/.exec(linha);
    if (m && m[1] === nome) return m[2].trim().slice(0, 300);
  }
  return '';
}

export function importarDoClaude(raiz, nome) {
  const n = nomeDaColheita(nome);
  const bruto = join(raiz, COLHEITA, n);
  // lstat: pasta da colheita é diretório de verdade; symlink não vale como fonte.
  let ehPasta = false;
  try { ehPasta = lstatSync(bruto).isDirectory(); } catch { ehPasta = false; }
  if (!ehPasta) throw erro(404, 'Nada para importar.');
  const legivel = legivelDe(n), slug = slugDe(legivel);
  // Reimportar não mexe em nada: projeto ativo com o mesmo slug ou o mesmo nome.
  if ((slug && existsSync(pastaDe(raiz, slug))) || listarProjetos(raiz).some(p => p.slug === slug || String(p.nome).toLowerCase() === legivel.toLowerCase())) {
    throw erro(409, 'Já existe um projeto com esse nome.');
  }
  const arqInstrucoes = ['INSTRUCOES.md', 'instrucoes.md'].map(a => join(bruto, a)).find(a => existsSync(a));
  // criarProjeto valida as instruções antes de gravar: acima de MAX_INSTRUCOES dá 400 sem criar nada.
  const { slug: criado, mexidos } = criarProjeto(raiz, {
    nome: legivel,
    descricao: descricaoDaColheita(raiz, n),
    icone: '',
    cor: COR_PADRAO,
    colaboradores: [],
    instrucoes: arqInstrucoes ? readFileSync(arqInstrucoes, 'utf8') : '',
  }, new Date());
  const importados = [];
  let arquivos = [];
  try {
    arquivos = readdirSync(join(bruto, 'arquivos'), { withFileTypes: true })
      .filter(a => a.isFile() && !a.name.startsWith('.') && EXT_PROJETO.includes(extensao(a.name)))
      .map(a => a.name).sort();
  } catch { /* sem arquivos/ */ }
  for (const nomeArquivo of arquivos) {
    // adicionarArquivo dá o nome seguro, confere extensão e magic bytes e responde 409 em duplicado.
    const { nome: salvo } = adicionarArquivo(raiz, criado, nomeArquivo, readFileSync(join(bruto, 'arquivos', nomeArquivo)));
    importados.push(salvo);
  }
  return { slug: criado, importados, mexidos: importados.length ? [...mexidos, `Projects/${criado}/arquivos/`] : mexidos };
}

// Regra de acesso: dentro de uma pasta de projeto (com projeto.json), só o dono e os colaboradores.
// O caminho é normalizado aqui também: quem chama pode mandar `..`, barras duplas, barra inicial ou
// maiúsculas (o disco pode não diferenciar), mas um `..` que sobe acima da raiz é recusado. A mesma
// slug vale nos dois lugares: um projeto arquivado continua fechado pelo caminho antigo.
// Dentro do pedido de um agente (comAgente, projetos-do-agente.mjs) a regra dele vale junto: uma nunca afrouxa a outra.
export function podeVer(raiz, pessoa, relativo) {
  if (!veNoPedido(raiz, relativo)) return false;
  const bruto = String(relativo).replaceAll('\\', '/').split('/').filter(Boolean);
  if (bruto.includes('..')) return false;
  const segs = posix.normalize(bruto.join('/')).split('/').filter(Boolean);
  if (segs.includes('..')) return false;
  const [a, b, c] = segs.map(x => x.toLowerCase());
  let bases = [], alvo;
  if (a === 'projects') { bases = [join(raiz, 'Projects'), join(raiz, 'Archives', 'projetos')]; alvo = b; }
  else if (a === 'archives' && b === 'projetos') { bases = [join(raiz, 'Archives', 'projetos')]; alvo = c; }
  else return true;
  if (!alvo) return true;
  const pastas = bases.flatMap(base => existsSync(base) ? readdirSync(base).filter(n => n.toLowerCase() === alvo && existsSync(join(base, n, 'projeto.json'))).map(n => join(base, n)) : []);
  if (!pastas.length) return true;
  // A reflexão lê os MEMORY.md de todos os projetos para a promoção mensal; só propõe, o dono aprova.
  if (pessoa === PERFIL_REFLEXAO) return true;
  const perfil = pessoasDe(raiz)[pessoa];
  if (!ehObjeto(perfil)) return false;
  if (perfil.dono === true) return true;
  return pastas.every(p => { const col = lerJson(join(p, 'projeto.json'), {}).colaboradores; return Array.isArray(col) && col.includes(pessoa); });
}

// Tira as linhas cujo link aponta para projeto que a pessoa não vê. O link é lido como relativo à
// pasta do índice, que é como o dono escreve (`alfa/...`, `../Archives/projetos/<slug>/...` em
// qualquer caixa) e como o próprio texto resolve ao abrir do disco. Confere TODOS os links da
// linha: um link liberado não carrega um proibido junto.
function normalizarCaminho(caminho) {
  const partes = [];
  for (const seg of String(caminho).split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') { if (!partes.length) return null; partes.pop(); continue; }
    partes.push(seg);
  }
  return partes.join('/');
}
export function filtrarLinks(raiz, pessoa, rel, texto) {
  const base = (rel || '').replace(/\/+$/, '');
  // No índice dos projetos, linha solta pode falar de um que o agente não vê: para ele ficam os títulos e as linhas com link.
  const soComLink = restritoNoPedido(raiz) && /^(projects|archives\/projetos)$/i.test(base);
  return texto.split('\n').filter(l => {
    const links = [...l.matchAll(/\]\(([^)\s]+)\)/g)];
    if (!links.length) return !soComLink || !l.trim() || l.startsWith('#');
    return links.every(m => {
      const alvo = normalizarCaminho(`${base}/${m[1]}`);
      return alvo !== null && podeVer(raiz, pessoa, alvo);
    });
  }).join('\n');
}

// O _indice.md de Projects/ e o de Archives/projetos/; mora aqui para haver uma fonte só da regra.
export function filtrarIndice(raiz, pessoa, rel, texto) {
  return filtrarLinks(raiz, pessoa, rel, texto);
}
