import test from 'node:test';
import assert from 'node:assert/strict';
import { filtrarApps, agrupar, normalizar } from './catalogo-apps.mjs';

const APPS = [
  { id: 'gmail', nome: 'Gmail', categoria: 'Comunicação', descricao: 'Lê, procura e responde e-mails' },
  { id: 'slack', nome: 'Slack', categoria: 'Comunicação', descricao: 'Mensagens e canais da equipe' },
  { id: 'googledrive', nome: 'Google Drive', categoria: 'Documentos', descricao: 'Procura e lê arquivos e pastas' },
  { id: 'googlecalendar', nome: 'Google Calendar', categoria: 'Agenda', descricao: 'Vê e marca compromissos' },
  { id: 'hubspot', nome: 'HubSpot', categoria: 'CRM e vendas', descricao: 'Contatos, negócios e funil de vendas' },
  { id: 'one_drive', nome: 'OneDrive', categoria: 'Documentos', descricao: 'Arquivos da Microsoft na nuvem' },
];

test('normalizar: sem acento, minúsculo, pontuação vira espaço', () => {
  assert.equal(normalizar('  Comunicação & E-mail '), 'comunicacao e mail');
});

test('filtrarApps: vazio devolve tudo; nome que começa vem antes do que só bate na frase', () => {
  assert.equal(filtrarApps(APPS, '  '), APPS);
  assert.deepEqual(filtrarApps(APPS, 'goo').map(a => a.id), ['googledrive', 'googlecalendar']);
  assert.deepEqual(filtrarApps(APPS, 'arquivos').map(a => a.id), ['googledrive', 'one_drive']);
  // Palavras em qualquer ordem, sem acento, e a categoria também conta.
  assert.deepEqual(filtrarApps(APPS, 'drive google').map(a => a.id), ['googledrive']);
  assert.deepEqual(filtrarApps(APPS, 'comunicacao').map(a => a.id), ['gmail', 'slack']);
  assert.deepEqual(filtrarApps(APPS, 'Negócios').map(a => a.id), ['hubspot']);
  // Id sem o sublinhado: "onedrive" acha one_drive.
  assert.deepEqual(filtrarApps(APPS, 'onedrive').map(a => a.id), ['one_drive']);
  assert.deepEqual(filtrarApps(APPS, 'trello'), []);
});

test('agrupar: categorias na ordem em que aparecem, apps na ordem da lista', () => {
  const g = agrupar(APPS);
  assert.deepEqual(g.map(x => [x.categoria, x.apps.length]), [['Comunicação', 2], ['Documentos', 2], ['Agenda', 1], ['CRM e vendas', 1]]);
  assert.deepEqual(g[1].apps.map(a => a.id), ['googledrive', 'one_drive']);
  assert.deepEqual(agrupar([{ id: 'x', nome: 'X' }]).map(x => x.categoria), ['Outros']);
});

import { vistaDoCatalogo, categoriasDoCatalogo, POPULARES, IDS_POPULARES } from './catalogo-apps.mjs';

test('vistaDoCatalogo: padrão é Populares, curto e sem cabeçalho, na ordem da seleção', () => {
  const v = vistaDoCatalogo(APPS);
  assert.equal(v.cabecalhos, false);
  assert.deepEqual(v.grupos.map(g => g.categoria), [POPULARES]);
  assert.deepEqual(v.grupos[0].apps.map(a => a.id), ['gmail', 'googlecalendar', 'googledrive', 'slack', 'hubspot']);
  assert.ok(IDS_POPULARES.length <= 12);
  // Catálogo grande: nunca passa de 12.
  const muitos = Array.from({ length: 200 }, (_, i) => ({ id: IDS_POPULARES[i] ?? `x${i}`, nome: 'X', categoria: 'Outros', descricao: '' }));
  assert.equal(vistaDoCatalogo(muitos).grupos[0].apps.length, 12);
  assert.deepEqual(vistaDoCatalogo([]).grupos, []);
});

test('vistaDoCatalogo: categoria escolhida mostra todos os dela; busca ignora a pílula e agrupa o catálogo todo', () => {
  assert.deepEqual(vistaDoCatalogo(APPS, { categoria: 'Documentos' }).grupos.map(g => [g.categoria, g.apps.map(a => a.id)]), [['Documentos', ['googledrive', 'one_drive']]]);
  assert.equal(vistaDoCatalogo(APPS, { categoria: 'Documentos' }).cabecalhos, false);
  const busca = vistaDoCatalogo(APPS, { termo: 'goo', categoria: 'CRM e vendas' });
  assert.equal(busca.cabecalhos, true);
  assert.deepEqual(busca.grupos.map(g => g.categoria), ['Documentos', 'Agenda']);
  assert.deepEqual(vistaDoCatalogo(APPS, { termo: '  ', categoria: 'Agenda' }).grupos[0].apps.map(a => a.id), ['googlecalendar']);
});

test('categoriasDoCatalogo: Populares e as categorias na ordem da lista', () => {
  assert.deepEqual(categoriasDoCatalogo(APPS), [POPULARES, 'Comunicação', 'Documentos', 'Agenda', 'CRM e vendas']);
});
