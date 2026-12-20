import test from 'node:test';
import assert from 'node:assert/strict';
import { nomeDaConta, nomeDoApp } from './nomes-contas.mjs';
import { marcaFonte } from './galaxia.mjs';
import { papelEGrupoHtml, previaHtml, aplicarIdeia, ideiasHtml, estadoInicial, IDEIAS, limiteInstrucoes, mexido, marcasDoModelo, inicialDoModelo, avisoDoModelo, citaveis } from './agente-form.mjs';

const opcoes = {
  contas: [{ id: 'gmail-1', toolkit: 'gmail', apelido: 'pessoal', marca: '/marcas/composio/gmail.svg' }, { id: 'github', toolkit: 'github', apelido: '', marca: null }],
  personagens: [],
};
const vazio = { nome: '', faz: '', instrucoes: '', personagem: 'ideias', contas: [] };

test('previaHtml: agente em branco mostra os textos de espera, e o retrato', () => {
  const h = previaHtml({ nome: '', faz: '', personagem: 'vendas', contas: [] }, opcoes);
  for (const t of ['Novo agente', 'O que ele faz aparece aqui.', '/personagens/vendas.png']) assert.ok(h.includes(t), t);
  assert.ok(!/modelo|DeepSeek|assinatura/i.test(h));
});

test('previaHtml: escapa o texto e mostra só as marcas das contas ligadas', () => {
  const h = previaHtml({ ...vazio, nome: '<b>x</b>', contas: ['gmail-1', 'github', 'some'] }, opcoes);
  assert.ok(h.includes('&lt;b&gt;x&lt;/b&gt;') && !h.includes('<b>x</b>'));
  assert.ok(h.includes('/marcas/composio/gmail.svg'));
  assert.equal(h.match(/brand-chip/g).length, 2); // gmail e github (letra)
});

test('aplicarIdeia: preenche tudo e marca só as contas que existem', () => {
  const e = aplicarIdeia(vazio, IDEIAS.find((i) => i.rotulo === 'Organizar minha agenda'), opcoes);
  assert.deepEqual([e.nome, e.personagem, e.contas], ['Agenda', 'agenda', ['gmail-1']]);
  assert.ok(e.faz && e.instrucoes);
});

test('aplicarIdeia: sem Gmail nas opções, as contas ficam vazias', () => {
  const semGmail = { ...opcoes, contas: [opcoes.contas[1]] };
  assert.deepEqual(aplicarIdeia(vazio, IDEIAS.find((i) => i.rotulo === 'Organizar minha agenda'), semGmail).contas, []);
});

test('as ideias e o limite das instruções', () => {
  assert.deepEqual(IDEIAS.map((i) => i.personagem), ['agenda', 'vendas', 'divulgacao', 'trabalho', 'prospeccao']);
  assert.equal(limiteInstrucoes, 4000);
});

test('aplicarIdeia: o Desenvolvedor leva a esteira vazia e nenhum modelo', () => {
  const ideia = IDEIAS.find((i) => i.rotulo === 'Desenvolver código');
  const e = aplicarIdeia(vazio, ideia, opcoes);
  assert.deepEqual(e.esteira, {}); assert.equal('modelo' in e, false);
  assert.equal(ideia.instrucoes.split('\n').length, 4);
});

test('aplicarIdeia: Desenvolvedor e depois outra ideia tira a esteira', () => {
  const dev = aplicarIdeia(vazio, IDEIAS.find((i) => i.rotulo === 'Desenvolver código'), opcoes);
  const e = aplicarIdeia(dev, IDEIAS.find((i) => i.rotulo === 'Organizar minha agenda'), opcoes);
  assert.equal('esteira' in e, false);
  assert.equal('modelo' in e, false);
});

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

test('ideiasHtml: "Desenvolver código" só com o módulo desenvolvedor ligado; o data-i segue o índice de IDEIAS', () => {
  const i = IDEIAS.findIndex((d) => d.esteira);
  assert.ok(i >= 0);
  assert.ok(!ideiasHtml({ ...opcoes, desenvolvedor: false }).includes('Desenvolver código'));
  assert.ok(!ideiasHtml(opcoes).includes('Desenvolver código'));
  const ligado = ideiasHtml({ ...opcoes, desenvolvedor: true, prospeccao: true });
  assert.ok(ligado.includes(`data-i="${i}">Desenvolver código`));
  assert.equal((ligado.match(/<button/g) ?? []).length, IDEIAS.length);
});

test('ideia "Prospectar clientes": só com opcoes.prospeccao, leva `prospeccao: {}` e a ideia seguinte a tira', () => {
  const i = IDEIAS.findIndex((d) => d.prospeccao);
  assert.ok(i >= 0);
  assert.ok(!ideiasHtml(opcoes).includes('Prospectar clientes'));
  assert.ok(!ideiasHtml({ ...opcoes, prospeccao: false }).includes('Prospectar clientes'));
  assert.ok(ideiasHtml({ ...opcoes, prospeccao: true }).includes(`data-i="${i}">Prospectar clientes`));
  const novo = aplicarIdeia(vazio, IDEIAS[i], opcoes);
  assert.deepEqual(novo.prospeccao, {}); assert.equal(novo.personagem, 'prospeccao'); assert.equal('esteira' in novo, false);
  assert.equal('prospeccao' in aplicarIdeia(novo, IDEIAS[0], opcoes), false);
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
  const dev = aplicarIdeia(estadoInicial(null, opcoes), IDEIAS.find((i) => i.esteira), opcoes);
  assert.equal(dev.aprende, true, 'a ideia não mexe na chave');
  assert.equal(aplicarIdeia({ ...dev, aprende: false }, IDEIAS.find((i) => !i.esteira), opcoes).aprende, false);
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

test('mexido: só conta texto que a pessoa escreveu e que o modelo apagaria', () => {
  const modelo = { nome: 'Secretária', faz: 'Cuida da agenda', instrucoes: 'Leia os emails.' };
  assert.equal(mexido(vazio, null), false);
  assert.equal(mexido({ ...vazio, nome: '  ' }, null), false);
  assert.equal(mexido({ ...vazio, nome: 'Vendas' }, null), true);
  assert.equal(mexido({ ...vazio, ...modelo, papel: '', grupo: '' }, modelo), false);
  assert.equal(mexido({ ...vazio, ...modelo, faz: 'Outra coisa' }, modelo), true);
});

test('marcasDoModelo: a conta da pessoa quando existe, a marca do tipo quando não, e o nome em title', () => {
  const h = marcasDoModelo({ contas: ['gmail', 'googlecalendar'] }, opcoes);
  assert.match(h, /title="Gmail"/); assert.match(h, /\/marcas\/composio\/gmail\.svg/);
  assert.match(h, /title="Google Agenda"/); assert.equal(h.match(/brand-chip/g).length, 2);
  assert.equal(marcasDoModelo({ contas: [] }, opcoes), '');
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

test('marcasDoModelo: junta contas e algumaDas, até 4 marcas, o resto vira +N', () => {
  const m = { contas: ['gmail'], algumaDas: ['excel', 'googlesheets', 'notion', 'trello'] };
  const h = marcasDoModelo(m, opcoes);
  assert.equal(h.match(/brand-chip/g).length, 3); assert.match(h, />\+2</); assert.match(h, /title="Notion, Trello"/);
  assert.equal(marcasDoModelo({ contas: [], algumaDas: ['excel', 'notion'] }, opcoes).match(/brand-chip/g).length, 2);
  assert.doesNotMatch(marcasDoModelo({ contas: ['gmail'] }, opcoes), /mdl-mais/);
});

test('timesheet em algumaDas: marcado junto com as outras quando a pessoa tem; sumido de tudo quando a instalação não tem', () => {
  const ts = { id: 'timesheet', toolkit: 'timesheet', apelido: 'login de quem fala', marca: null };
  const xl = { id: 'excel-1', toolkit: 'excel', apelido: '' };
  const m = { nome: 'Horas', faz: 'f', instrucoes: 'i', personagem: 'ideias', contas: [], algumaDas: ['timesheet', 'excel', 'notion'] };
  const dois = inicialDoModelo(m, { ...opcoes, contas: [ts, xl] });
  assert.deepEqual(dois.inicial.contas, ['timesheet', 'excel-1']); assert.deepEqual(dois.faltaAlguma, []);
  assert.match(marcasDoModelo(m, { ...opcoes, contas: [ts] }), /title="Timesheet"/);
  // Sem o timesheet na instalação: nada dele na galeria nem no aviso.
  const sem = inicialDoModelo(m, opcoes);
  assert.deepEqual(sem.faltaAlguma, ['excel', 'notion']);
  assert.equal(avisoDoModelo([], sem.faltaAlguma), 'Este modelo usa Excel ou Notion. Conecte um deles em Conexões.');
  assert.doesNotMatch(marcasDoModelo(m, opcoes), /Timesheet/);
  // Com o timesheet na instalação e na conta da pessoa, nada falta.
  assert.deepEqual(inicialDoModelo(m, { ...opcoes, contas: [ts] }).faltaAlguma, []);
  assert.deepEqual(citaveis(['timesheet', 'gmail'], opcoes), ['gmail']);
  // Só timesheet e a instalação não tem: sem aviso nenhum.
  assert.deepEqual(inicialDoModelo({ ...m, algumaDas: ['timesheet'] }, opcoes).faltaAlguma, []);
});
