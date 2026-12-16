// Registro das contas do Claude Code: a `pessoal` é ~/.claude; as outras moram em ~/.claude-contas/<nome>
// e aparecem no seletor do painel. Desligado o módulo contasClaude, vale só a pessoal.
// Quem commita é a rota do servidor: as funções daqui devolvem `mexidos` para o `gravarNoGit`.
import { existsSync, lstatSync, mkdirSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { moduloLigado } from '../comum/cliente.mjs';
import { erro, gravarAtomico, lerJson } from '../comum/util.mjs';

export const NOME = /^[a-z0-9][a-z0-9-]{0,30}$/;
const PESSOAL = 'pessoal';
const RELATIVO = 'config/contas-claude.json';
const arquivo = (raiz) => join(raiz, 'config', 'contas-claude.json');
const soPessoal = () => ({ padrao: PESSOAL, contas: [{ nome: PESSOAL }] });
const valido = (nome) => typeof nome === 'string' && NOME.test(nome);

function conferirNome(nome) {
  if (!valido(nome)) throw erro(400, 'Nome de conta inválido.');
  return nome;
}

// Arquivo torto não derruba a tela: entrada inválida some, repetida fica uma vez, e pessoal sempre existe.
function normalizar(bruto) {
  const nomes = [];
  const vistos = new Set([PESSOAL]);
  nomes.push(PESSOAL);
  for (const item of Array.isArray(bruto?.contas) ? bruto.contas : []) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || !valido(item.nome) || vistos.has(item.nome)) continue;
    vistos.add(item.nome);
    nomes.push(item.nome);
  }
  const padrao = typeof bruto?.padrao === 'string' && vistos.has(bruto.padrao) ? bruto.padrao : PESSOAL;
  return { padrao, contas: nomes.map((nome) => ({ nome })) };
}

function lerRegistro(raiz) {
  return normalizar(lerJson(arquivo(raiz)));
}

// Para gravar vale o contrário: nome inválido é erro do chamador, não some calado.
function prepararRegistro(registro) {
  if (!registro || typeof registro !== 'object' || Array.isArray(registro) || !Array.isArray(registro.contas)) {
    throw erro(400, 'Registro de contas inválido.');
  }
  const nomes = [];
  const vistos = new Set();
  const juntar = (nome) => {
    conferirNome(nome);
    if (vistos.has(nome)) return;
    vistos.add(nome);
    nomes.push(nome);
  };
  juntar(PESSOAL);
  for (const item of registro.contas) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw erro(400, 'Registro de contas inválido.');
    juntar(item.nome);
  }
  const padrao = typeof registro.padrao === 'string' && vistos.has(registro.padrao) ? registro.padrao : PESSOAL;
  return { padrao, contas: nomes.map((nome) => ({ nome })) };
}

export function lerContas(raiz) {
  if (!moduloLigado('contasClaude', raiz)) return soPessoal();
  return lerRegistro(raiz);
}

export function pastaDaConta(nome, home = homedir()) {
  conferirNome(nome);
  return nome === PESSOAL ? join(home, '.claude') : join(home, '.claude-contas', nome);
}

export function contaEfetiva({ registro, escolhida, skill, projeto } = {}) {
  const nomes = new Set([PESSOAL]);
  for (const conta of Array.isArray(registro?.contas) ? registro.contas : []) {
    if (valido(conta?.nome)) nomes.add(conta.nome);
  }
  const pedidos = [escolhida, skill, projeto, registro?.padrao].filter((v) => typeof v === 'string' && v.trim() !== '');
  const vencedora = pedidos.find((v) => nomes.has(v)) ?? PESSOAL;
  const indice = pedidos.indexOf(vencedora);
  const anteriores = indice === -1 ? pedidos : pedidos.slice(0, indice);
  const perdida = anteriores.find((v) => !nomes.has(v));
  return { conta: vencedora, aviso: perdida ? `A conta ${perdida} não existe mais; usando ${vencedora}.` : null };
}

export function gravarContas(raiz, registro) {
  const limpo = prepararRegistro(registro);
  gravarAtomico(arquivo(raiz), JSON.stringify(limpo, null, 2) + '\n');
  return { registro: limpo, mexidos: [RELATIVO] };
}

// O login de cada conta fica junto da pasta dela; o `projects` é o mesmo da pessoal para o Claude ver o histórico.
export function prepararPasta(nome, home = homedir()) {
  conferirNome(nome);
  const pasta = pastaDaConta(nome, home);
  if (nome === PESSOAL) {
    mkdirSync(join(home, '.claude', 'projects'), { recursive: true });
    return pasta;
  }
  return pastaComHistorico(pasta, home);
}

// Claude Code (DeepSeek): pasta própria, sem login nenhum (a chave do OpenCode vai pelo ambiente), fora do registro de
// contas para não virar opção do seletor. O `projects` é o da pessoal: a conversa troca de modelo e segue o histórico.
export const pastaDoOpencode = (home = homedir()) => join(home, '.claude-opencode');
export const prepararPastaDoOpencode = (home = homedir()) => pastaComHistorico(pastaDoOpencode(home), home);

function existe(caminho) {
  try {
    lstatSync(caminho);
    return true;
  } catch {
    return false;
  }
}

function pastaComHistorico(pasta, home) {
  const projects = join(home, '.claude', 'projects');
  mkdirSync(projects, { recursive: true });
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const link = join(pasta, 'projects');
  if (!existsSync(link)) symlinkSync(projects, link, 'junction');
  // As skills também são as da pessoal. Se `skills` já existe (pasta de verdade ou link, até quebrado), fica como está.
  const skills = join(home, '.claude', 'skills');
  mkdirSync(skills, { recursive: true });
  const linkSkills = join(pasta, 'skills');
  if (!existe(linkSkills)) symlinkSync(skills, linkSkills, 'junction');
  return pasta;
}

export function adicionarConta(raiz, nome, { home = homedir() } = {}) {
  conferirNome(nome);
  const atual = lerRegistro(raiz);
  if (atual.contas.some((c) => c.nome === nome)) throw erro(400, 'Já existe uma conta com esse nome.');
  prepararPasta(nome, home);
  return gravarContas(raiz, { ...atual, contas: [...atual.contas, { nome }] });
}

export function renomearConta(raiz, de, para, { home = homedir() } = {}) {
  conferirNome(de);
  conferirNome(para);
  if (de === PESSOAL) throw erro(400, 'A conta pessoal não pode ser renomeada.');
  const atual = lerRegistro(raiz);
  if (!atual.contas.some((c) => c.nome === de)) throw erro(400, 'Conta não encontrada.');
  if (atual.contas.some((c) => c.nome === para)) throw erro(400, 'Já existe uma conta com esse nome.');
  const origem = pastaDaConta(de, home), destino = pastaDaConta(para, home);
  if (!existsSync(origem)) throw erro(400, 'Conta não encontrada.');
  if (existsSync(destino)) throw erro(400, 'Já existe uma conta com esse nome.');
  renameSync(origem, destino);
  return gravarContas(raiz, {
    padrao: atual.padrao === de ? para : atual.padrao,
    contas: atual.contas.map((c) => (c.nome === de ? { nome: para } : c)),
  });
}

export function removerConta(raiz, nome, { home = homedir() } = {}) {
  conferirNome(nome);
  if (nome === PESSOAL) throw erro(400, 'A conta pessoal não pode ser removida.');
  const atual = lerRegistro(raiz);
  if (!atual.contas.some((c) => c.nome === nome)) throw erro(400, 'Conta não encontrada.');
  rmSync(pastaDaConta(nome, home), { recursive: true, force: true });
  return gravarContas(raiz, {
    padrao: atual.padrao === nome ? PESSOAL : atual.padrao,
    contas: atual.contas.filter((c) => c.nome !== nome),
  });
}
