import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MODULOS } from '../comum/cliente.mjs';
import {
  adicionarConta, contaEfetiva, gravarContas, lerContas, pastaDaConta, prepararPasta, removerConta, renomearConta,
} from './contas.mjs';

const temporaria = (prefixo) => mkdtempSync(join(tmpdir(), prefixo));
const raiz = () => temporaria('brain-contas-');
const casa = () => temporaria('brain-casa-');
const arquivo = (r) => join(r, 'config', 'contas-claude.json');
const escrever = (r, registro) => {
  mkdirSync(join(r, 'config'), { recursive: true });
  writeFileSync(arquivo(r), JSON.stringify(registro, null, 2) + '\n');
};
const escreverCliente = (r, modulos) => {
  mkdirSync(join(r, 'config'), { recursive: true });
  writeFileSync(join(r, 'config', 'cliente.json'), JSON.stringify({ modulos }) + '\n');
};
const recusa = (fn, mensagem) => assert.throws(fn, (e) => e.status === 400 && e.message === mensagem);

test('sem arquivo, só a conta pessoal', () => {
  assert.deepEqual(lerContas(raiz()), { padrao: 'pessoal', contas: [{ nome: 'pessoal' }] });
});

test('módulo desligado ignora o arquivo do registro', () => {
  const r = raiz();
  escrever(r, { padrao: 'trabalho', contas: [{ nome: 'trabalho' }] });
  assert.deepEqual(lerContas(r), { padrao: 'pessoal', contas: [{ nome: 'pessoal' }] });
});

test('módulo ligado lê o registro e descarta entrada inválida', (t) => {
  assert.ok(MODULOS.includes('contasClaude'));
  const r = raiz();
  escreverCliente(r, { contasClaude: true });
  escrever(r, { padrao: 'sumiu', contas: [{ nome: 'trabalho' }, null, { nome: 'MAIÚSCULO' }, { nome: 'trabalho' }, { nome: 'pessoal' }] });
  assert.deepEqual(lerContas(r), { padrao: 'pessoal', contas: [{ nome: 'pessoal' }, { nome: 'trabalho' }] });
});

test('pastaDaConta: pessoal em ~/.claude, outra em ~/.claude-contas/<nome>; nome inválido é 400', () => {
  assert.equal(pastaDaConta('pessoal', '/h'), join('/h', '.claude'));
  assert.equal(pastaDaConta('trabalho', '/h'), join('/h', '.claude-contas', 'trabalho'));
  assert.equal(pastaDaConta('a'.repeat(31), '/h'), join('/h', '.claude-contas', 'a'.repeat(31)));
  for (const nome of ['../x', 'Pessoal', '-x', 'a'.repeat(32), 'com espaço', '']) recusa(() => pastaDaConta(nome, '/h'), 'Nome de conta inválido.');
});

const registro = { padrao: 'trabalho', contas: [{ nome: 'pessoal' }, { nome: 'trabalho' }, { nome: 'casa' }] };

test('contaEfetiva: escolhida > skill > projeto > padrão', () => {
  assert.deepEqual(contaEfetiva({ registro, escolhida: 'casa', skill: 'trabalho', projeto: 'pessoal' }), { conta: 'casa', aviso: null });
  assert.deepEqual(contaEfetiva({ registro, skill: 'casa', projeto: 'trabalho' }), { conta: 'casa', aviso: null });
  assert.deepEqual(contaEfetiva({ registro, projeto: 'casa' }), { conta: 'casa', aviso: null });
  assert.deepEqual(contaEfetiva({ registro }), { conta: 'trabalho', aviso: null });
  assert.deepEqual(contaEfetiva({ registro, escolhida: '', skill: undefined, projeto: null }), { conta: 'trabalho', aviso: null });
});

test('contaEfetiva: conta pedida que sumiu vira o primeiro aviso, e o padrão ausente cai em pessoal', () => {
  assert.deepEqual(contaEfetiva({ registro, escolhida: 'sumiu', skill: 'casa' }), { conta: 'casa', aviso: 'A conta sumiu não existe mais; usando casa.' });
  assert.deepEqual(contaEfetiva({ registro, escolhida: 'sumiu', skill: 'foi', projeto: 'casa' }), { conta: 'casa', aviso: 'A conta sumiu não existe mais; usando casa.' });
  assert.deepEqual(contaEfetiva({ registro: { padrao: 'sumiu', contas: [{ nome: 'pessoal' }] } }), { conta: 'pessoal', aviso: 'A conta sumiu não existe mais; usando pessoal.' });
  assert.deepEqual(contaEfetiva({ registro: { padrao: 'pessoal', contas: [{ nome: 'pessoal' }] }, escolhida: 'sumiu' }), { conta: 'pessoal', aviso: 'A conta sumiu não existe mais; usando pessoal.' });
});

test('prepararPasta cria a pasta e o link projects para ~/.claude/projects', () => {
  const home = casa();
  const pasta = prepararPasta('trabalho', home);
  assert.equal(pasta, join(home, '.claude-contas', 'trabalho'));
  assert.ok(existsSync(pasta));
  assert.ok(existsSync(join(home, '.claude', 'projects')));
  const link = join(pasta, 'projects');
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.equal(realpathSync(link), realpathSync(join(home, '.claude', 'projects')));
  assert.equal(prepararPasta('trabalho', home), pasta);
});

test('prepararPasta liga skills a ~/.claude/skills (criando se faltar)', () => {
  const home = casa();
  const pasta = prepararPasta('trabalho', home);
  const link = join(pasta, 'skills');
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.equal(realpathSync(link), realpathSync(join(home, '.claude', 'skills')));
  assert.equal(prepararPasta('trabalho', home), pasta);
});

test('prepararPasta não mexe numa pasta skills de verdade', () => {
  const home = casa();
  const pasta = join(home, '.claude-contas', 'trabalho');
  mkdirSync(join(pasta, 'skills'), { recursive: true });
  writeFileSync(join(pasta, 'skills', 'minha.txt'), 'oi');
  prepararPasta('trabalho', home);
  assert.equal(lstatSync(join(pasta, 'skills')).isSymbolicLink(), false);
  assert.equal(readFileSync(join(pasta, 'skills', 'minha.txt'), 'utf8'), 'oi');
});

test('prepararPasta da pessoal não cria link skills', () => {
  const home = casa();
  prepararPasta('pessoal', home);
  assert.equal(existsSync(join(home, '.claude', 'skills')), false);
});

test('adicionarConta cria a pasta, entra no registro e grava JSON com 2 espaços e quebra no fim', () => {
  const r = raiz(), home = casa();
  const saida = adicionarConta(r, 'trabalho', { home });
  assert.deepEqual(saida, {
    registro: { padrao: 'pessoal', contas: [{ nome: 'pessoal' }, { nome: 'trabalho' }] },
    mexidos: ['config/contas-claude.json'],
  });
  assert.equal(readFileSync(arquivo(r), 'utf8'), JSON.stringify(saida.registro, null, 2) + '\n');
  assert.ok(existsSync(join(home, '.claude-contas', 'trabalho')));
});

test('adicionarConta recusa nome repetido, inclusive pessoal, sem mexer no arquivo', () => {
  const r = raiz(), home = casa();
  adicionarConta(r, 'trabalho', { home });
  const antes = readFileSync(arquivo(r), 'utf8');
  recusa(() => adicionarConta(r, 'trabalho', { home }), 'Já existe uma conta com esse nome.');
  recusa(() => adicionarConta(r, 'pessoal', { home }), 'Já existe uma conta com esse nome.');
  assert.equal(readFileSync(arquivo(r), 'utf8'), antes);
});

test('gravarContas grava o registro normalizado, com pessoal sempre, e devolve mexidos', () => {
  const r = raiz();
  const saida = gravarContas(r, { padrao: 'trabalho', contas: [{ nome: 'trabalho' }] });
  assert.deepEqual(saida, {
    registro: { padrao: 'trabalho', contas: [{ nome: 'pessoal' }, { nome: 'trabalho' }] },
    mexidos: ['config/contas-claude.json'],
  });
  assert.equal(readFileSync(arquivo(r), 'utf8'), JSON.stringify(saida.registro, null, 2) + '\n');
  recusa(() => gravarContas(r, { padrao: 'pessoal', contas: [{ nome: 'Mau' }] }), 'Nome de conta inválido.');
});

test('renomearConta move a pasta e o padrão acompanha', () => {
  const r = raiz(), home = casa();
  adicionarConta(r, 'trabalho', { home });
  gravarContas(r, { padrao: 'trabalho', contas: [{ nome: 'trabalho' }] });
  const saida = renomearConta(r, 'trabalho', 'escritorio', { home });
  assert.deepEqual(saida, {
    registro: { padrao: 'escritorio', contas: [{ nome: 'pessoal' }, { nome: 'escritorio' }] },
    mexidos: ['config/contas-claude.json'],
  });
  assert.equal(existsSync(join(home, '.claude-contas', 'trabalho')), false);
  assert.equal(realpathSync(join(home, '.claude-contas', 'escritorio', 'projects')), realpathSync(join(home, '.claude', 'projects')));
});

test('renomearConta de conta que não é padrão mantém o padrão', () => {
  const r = raiz(), home = casa();
  adicionarConta(r, 'trabalho', { home });
  adicionarConta(r, 'casa', { home });
  gravarContas(r, { padrao: 'trabalho', contas: [{ nome: 'trabalho' }, { nome: 'casa' }] });
  const saida = renomearConta(r, 'casa', 'pessoal2', { home });
  assert.equal(saida.registro.padrao, 'trabalho');
  assert.deepEqual(saida.registro.contas.map((c) => c.nome), ['pessoal', 'trabalho', 'pessoal2']);
});

test('renomearConta recusa pessoal, nome repetido e conta que não existe', () => {
  const r = raiz(), home = casa();
  adicionarConta(r, 'trabalho', { home });
  adicionarConta(r, 'casa', { home });
  recusa(() => renomearConta(r, 'pessoal', 'outra', { home }), 'A conta pessoal não pode ser renomeada.');
  recusa(() => renomearConta(r, 'trabalho', 'casa', { home }), 'Já existe uma conta com esse nome.');
  recusa(() => renomearConta(r, 'sumiu', 'outra', { home }), 'Conta não encontrada.');
});

test('removerConta apaga a pasta e, se era o padrão, volta o padrão para pessoal', () => {
  const r = raiz(), home = casa();
  adicionarConta(r, 'trabalho', { home });
  gravarContas(r, { padrao: 'trabalho', contas: [{ nome: 'trabalho' }] });
  const saida = removerConta(r, 'trabalho', { home });
  assert.deepEqual(saida, {
    registro: { padrao: 'pessoal', contas: [{ nome: 'pessoal' }] },
    mexidos: ['config/contas-claude.json'],
  });
  assert.equal(existsSync(join(home, '.claude-contas', 'trabalho')), false);
});

test('removerConta não apaga o histórico compartilhado: o link projects sai, o ~/.claude/projects fica', () => {
  const r = raiz(), home = casa();
  adicionarConta(r, 'trabalho', { home });
  const conversa = join(home, '.claude', 'projects', 'x', 'sessao.jsonl');
  mkdirSync(join(home, '.claude', 'projects', 'x'), { recursive: true });
  writeFileSync(conversa, 'historico');
  removerConta(r, 'trabalho', { home });
  assert.equal(existsSync(join(home, '.claude-contas', 'trabalho')), false);
  assert.equal(readFileSync(conversa, 'utf8'), 'historico');
});

test('removerConta mantém as skills e o histórico pessoais, mesmo com os links dentro da conta', () => {
  const r = raiz(), home = casa();
  adicionarConta(r, 'trabalho', { home });
  const skill = join(home, '.claude', 'skills', 'x', 'SKILL.md');
  const conversa = join(home, '.claude', 'projects', 'p.txt');
  mkdirSync(join(home, '.claude', 'skills', 'x'), { recursive: true });
  writeFileSync(skill, 'skill');
  writeFileSync(conversa, 'historico');
  removerConta(r, 'trabalho', { home });
  assert.equal(existsSync(join(home, '.claude-contas', 'trabalho')), false);
  assert.equal(readFileSync(skill, 'utf8'), 'skill');
  assert.equal(readFileSync(conversa, 'utf8'), 'historico');
});

test('removerConta de conta que não é padrão mantém o padrão', () => {
  const r = raiz(), home = casa();
  adicionarConta(r, 'trabalho', { home });
  adicionarConta(r, 'casa', { home });
  gravarContas(r, { padrao: 'trabalho', contas: [{ nome: 'trabalho' }, { nome: 'casa' }] });
  const saida = removerConta(r, 'casa', { home });
  assert.equal(saida.registro.padrao, 'trabalho');
  assert.deepEqual(saida.registro.contas.map((c) => c.nome), ['pessoal', 'trabalho']);
});

test('removerConta recusa pessoal e conta que não existe', () => {
  const r = raiz();
  recusa(() => removerConta(r, 'pessoal', { home: casa() }), 'A conta pessoal não pode ser removida.');
  recusa(() => removerConta(r, 'sumiu', { home: casa() }), 'Conta não encontrada.');
});
