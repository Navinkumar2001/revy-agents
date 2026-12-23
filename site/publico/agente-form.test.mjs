import test from 'node:test';
import assert from 'node:assert/strict';
import { nomeDaConta, nomeDoApp } from './nomes-contas.mjs';
import { marcaFonte } from './galaxia.mjs';
import { papelEGrupoHtml, estadoInicial, inicialDoModelo, avisoDoModelo, citaveis, moldesDoNovo, primeiraFrase, dadosDoNovo, textoDoMolde } from './agente-form.mjs';

const opcoes = {
  contas: [{ id: 'gmail-1', toolkit: 'gmail', apelido: 'pessoal', marca: '/marcas/composio/gmail.svg' }, { id: 'github', toolkit: 'github', apelido: '', marca: null }],
  personagens: [],
};
const vazio = { nome: '', faz: '', instrucoes: '', personagem: 'ideias', contas: [] };

test('estadoInicial: sem modelo, e o modelo gravado de um agente antigo é ignorado; a esteira segue, sem os repos de antes', () => {
  assert.equal('modelo' in estadoInicial(null, opcoes), false);
  const antigo = { nome: 'Dev', faz: '', instrucoes: '', personagem: 'trabalho', modelo: 'openclaw', contas: [], esteira: { repos: [] } };
  const e = estadoInicial(antigo, opcoes);
  // `esteira.repos` (até 11 dez) sai do formulário; a esteira continua lá (vazia vale) e o gravado não é mexido.
  assert.equal('modelo' in e, false); assert.deepEqual(e.esteira, {});
  assert.deepEqual(antigo.esteira, { repos: [] });
  const comEtapas = estadoInicial({ ...antigo, esteira: { etapas: { qa: false }, repos: 'qualquer coisa' } }, opcoes);
  assert.deepEqual(comEtapas.esteira, { etapas: { qa: false } });
});

test('nomeDaConta: apps da Composio com nome de tela, e o fallback põe a inicial em maiúscula', () => {
  const nomes = { googledocs: 'Google Docs', googlecalendar: 'Google Calendar', googlesheets: 'Google Sheets', googledrive: 'Google Drive', gmail: 'Gmail', linkedin: 'LinkedIn', github: 'GitHub', notion: 'Notion', slack: 'Slack', outlook: 'Outlook' };
  for (const [toolkit, nome] of Object.entries(nomes)) assert.equal(nomeDoApp(toolkit), nome);
  assert.equal(nomeDoApp('hubspot'), 'Hubspot');
  assert.equal(nomeDoApp('some_app'), 'Some app');
  assert.equal(nomeDaConta({ id: 'ca_1', toolkit: 'googlecalendar', apelido: 'pessoal' }), 'Google Calendar · pessoal');
});

test('nomeDaConta: a conta github é só o GitHub da Composio', () => {
  assert.equal(nomeDaConta({ id: 'github', toolkit: 'github', apelido: '' }), 'GitHub');
  assert.equal(nomeDaConta({ id: 'ca_9', toolkit: 'github', apelido: '' }), 'GitHub');
  assert.equal(nomeDaConta({ id: 'navegador', toolkit: 'navegador', apelido: '' }), 'Navegador');
  assert.equal(nomeDaConta({ id: 'timesheet', toolkit: 'timesheet', apelido: 'login de quem fala' }), 'Timesheet · login de quem fala');
});

test('marcaFonte: o navegador tem a marca do Chrome, sem letra', () => {
  assert.ok(marcaFonte('navegador').miolo.includes('#4285f4'));
});

test('aprende: o agente novo nasce ligado, o que já existe vem como está, e vale para todo tipo (esteira e prospecção também)', () => {
  assert.equal(estadoInicial(null, opcoes).aprende, true);
  const existente = { nome: 'A', faz: '', instrucoes: '', personagem: 'ideias', contas: [] };
  assert.equal(estadoInicial(existente, opcoes).aprende, false);
  assert.equal(estadoInicial({ ...existente, aprende: true }, opcoes).aprende, true);
  assert.equal(estadoInicial({ ...existente, esteira: {} }, opcoes).aprende, false, 'o Desenvolvedor que já existe vem desligado');
  assert.equal(estadoInicial({ ...existente, esteira: {}, aprende: true }, opcoes).aprende, true);
  assert.equal(estadoInicial({ ...existente, prospeccao: {} }, opcoes).aprende, false);
  for (const m of moldesDoNovo({ desenvolvedor: true, prospeccao: true })) assert.equal(m.aprende, true, m.id);
});

test('estadoInicial: papel e grupo vêm do agente; sem eles ficam vazios', () => {
  assert.deepEqual([estadoInicial(null, opcoes).papel, estadoInicial(null, opcoes).grupo], ['', '']);
  const e = estadoInicial({ nome: 'A', faz: '', personagem: 'ideias', contas: [], papel: 'Secretária', grupo: 'Trabalho' }, opcoes);
  assert.deepEqual([e.papel, e.grupo], ['Secretária', 'Trabalho']);
  const semCampos = estadoInicial({ nome: 'A', faz: '', personagem: 'ideias', contas: [] }, opcoes);
  assert.deepEqual([semCampos.papel, semCampos.grupo], ['', '']);
});

test('papelEGrupoHtml: grupos sugeridos escapados, limites do servidor, e a Revy sem Grupo', () => {
  const h = papelEGrupoHtml({ grupos: ['Trabalho', 'A"><b>'] }, false);
  assert.ok(h.includes('maxlength="20"') && h.includes('maxlength="30"'));
  assert.ok(h.includes('<option value="Trabalho">') && h.includes('A&quot;&gt;&lt;b&gt;') && !h.includes('<b>'));
  assert.ok(h.includes('<label for="af-papel">') && h.includes('<label for="af-grupo">'));
  const revy = papelEGrupoHtml({ grupos: ['Trabalho'] }, true);
  assert.ok(revy.includes('data-af="papel"') && !revy.includes('grupo'));
  assert.ok(papelEGrupoHtml({}, false).includes('<datalist id="af-grupos"></datalist>'));
});

test('inicialDoModelo: marca as contas do tipo e lista as que faltam', () => {
  const { inicial, faltam } = inicialDoModelo({ nome: 'S', faz: 'f', instrucoes: 'i', personagem: 'agenda', aprende: true, contas: ['gmail', 'googlecalendar'] }, opcoes);
  assert.deepEqual(inicial.contas, ['gmail-1']); assert.deepEqual(faltam, ['googlecalendar']);
});

test('algumaDas: marca todas as contas da pessoa desses tipos e só falta se ela não tem nenhuma', () => {
  const op = { ...opcoes, contas: [...opcoes.contas, { id: 'notion-1', toolkit: 'notion', apelido: '' }, { id: 'sheets-1', toolkit: 'googlesheets', apelido: '' }] };
  const m = { nome: 'Tarefas', faz: 'f', instrucoes: 'i', personagem: 'ideias', contas: [], algumaDas: ['excel', 'googlesheets', 'notion', 'trello'] };
  const com = inicialDoModelo(m, op);
  assert.deepEqual(com.inicial.contas, ['sheets-1', 'notion-1']); assert.deepEqual(com.faltaAlguma, []);
  const sem = inicialDoModelo(m, opcoes);
  assert.deepEqual(sem.inicial.contas, []); assert.deepEqual(sem.faltaAlguma, ['excel', 'googlesheets', 'notion', 'trello']);
});

test('avisoDoModelo: uma frase por falta e as duas juntas quando faltam as duas', () => {
  assert.equal(avisoDoModelo([], []), '');
  assert.equal(avisoDoModelo(['gmail', 'googlecalendar']), 'Este modelo usa Gmail e Google Agenda. Conecte em Conexões para ele poder usar.');
  assert.equal(avisoDoModelo([], ['excel', 'googlesheets', 'notion', 'trello']), 'Este modelo usa Excel, Google Sheets, Notion ou Trello. Conecte um deles em Conexões.');
  assert.equal(avisoDoModelo(['gmail'], ['excel', 'notion']), 'Este modelo usa Gmail. Conecte em Conexões para ele poder usar. Este modelo usa Excel ou Notion. Conecte um deles em Conexões.');
});

test('timesheet em algumaDas: marcado junto com as outras quando a pessoa tem; sumido de tudo quando a instalação não tem', () => {
  const ts = { id: 'timesheet', toolkit: 'timesheet', apelido: 'login de quem fala', marca: null };
  const xl = { id: 'excel-1', toolkit: 'excel', apelido: '' };
  const m = { nome: 'Horas', faz: 'f', instrucoes: 'i', personagem: 'ideias', contas: [], algumaDas: ['timesheet', 'excel', 'notion'] };
  const dois = inicialDoModelo(m, { ...opcoes, contas: [ts, xl] });
  assert.deepEqual(dois.inicial.contas, ['timesheet', 'excel-1']); assert.deepEqual(dois.faltaAlguma, []);
  // Sem o timesheet na instalação: nada dele na galeria nem no aviso.
  const sem = inicialDoModelo(m, opcoes);
  assert.deepEqual(sem.faltaAlguma, ['excel', 'notion']);
  assert.equal(avisoDoModelo([], sem.faltaAlguma), 'Este modelo usa Excel ou Notion. Conecte um deles em Conexões.');
  // Com o timesheet na instalação e na conta da pessoa, nada falta.
  assert.deepEqual(inicialDoModelo(m, { ...opcoes, contas: [ts] }).faltaAlguma, []);
  assert.deepEqual(citaveis(['timesheet', 'gmail'], opcoes), ['gmail']);
  // Só timesheet e a instalação não tem: sem aviso nenhum.
  assert.deepEqual(inicialDoModelo({ ...m, algumaDas: ['timesheet'] }, opcoes).faltaAlguma, []);
});

test('moldesDoNovo: Desenvolvedor e Prospecção só com o módulo, e os três primeiros na ordem', () => {
  const modelos = [{ id: 'anuncios' }, { id: 'nutricionista' }];
  assert.deepEqual(moldesDoNovo({ desenvolvedor: true, prospeccao: true, modelos }).map((m) => m.id), ['desenvolvedor', 'prospeccao', 'nutricionista', 'anuncios']);
  assert.deepEqual(moldesDoNovo({ modelos }).map((m) => m.id), ['nutricionista', 'anuncios']);
  assert.deepEqual(moldesDoNovo({}), []);
});

test('primeiraFrase: a primeira frase da primeira linha, no máximo 160 caracteres, sem cortar palavra', () => {
  assert.equal(primeiraFrase('Cuida das contas. E avisa.\nOutra linha'), 'Cuida das contas.');
  assert.equal(primeiraFrase('Gasta até R$ 1.500 por mês e avisa'), 'Gasta até R$ 1.500 por mês e avisa');
  assert.equal(primeiraFrase('  \n '), '');
  const longa = primeiraFrase('palavra '.repeat(40));
  assert.ok(longa.length <= 160 && longa.endsWith('palavra…'), longa);
  assert.equal(primeiraFrase('a'.repeat(300)).length, 160);
});

test('dadosDoNovo: modelo intacto leva o faz dele; texto mexido vira a primeira frase; o tipo vai como bloco vazio', () => {
  const [dev, prosp] = moldesDoNovo({ desenvolvedor: true, prospeccao: true });
  const base = { nome: ' A ', personagem: 'ideias', contas: ['x'], aprende: false };
  assert.deepEqual(dadosDoNovo({ ...base, texto: 'Faz isto. E aquilo.', molde: null }), { nome: 'A', personagem: 'ideias', faz: 'Faz isto.', instrucoes: 'Faz isto. E aquilo.', contas: ['x'], aprende: false });
  const d = dadosDoNovo({ ...base, texto: textoDoMolde(dev), molde: dev });
  assert.equal(d.faz, dev.faz); assert.equal(d.instrucoes, dev.instrucoes); assert.deepEqual(d.esteira, {});
  const p = dadosDoNovo({ ...base, texto: textoDoMolde(prosp), molde: prosp });
  assert.equal(p.instrucoes, '', 'o texto de fábrica da Prospecção é só a descrição'); assert.deepEqual(p.prospeccao, {}); assert.equal('esteira' in p, false);
  assert.equal(dadosDoNovo({ ...base, texto: 'Só padarias.', molde: prosp }).instrucoes, 'Só padarias.');
});
