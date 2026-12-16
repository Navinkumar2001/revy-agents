import test from 'node:test';
import assert from 'node:assert/strict';
import { separarConexoes } from './separar-conexoes.mjs';

test('separarConexoes: navegador e timesheet (conta: true) vão para os apps; fontes fixas ficam fora', () => {
  const nav = { id: 'navegador', nome: 'Navegador', estado: 'configurado', conta: true };
  const ts = { id: 'timesheet', nome: 'Timesheet', estado: 'configurado', conta: true };
  const fixas = ['brain', 'telegram', 'modelo'].map((id) => ({ id, estado: 'configurado' }));
  const { itens, soApps } = separarConexoes([...fixas, nav, ts]);
  assert.deepEqual(soApps, [nav, ts]);
  assert.deepEqual(itens, []);
});

test('separarConexoes: navegador sem conta (sem token) não entra', () => {
  assert.deepEqual(separarConexoes([{ id: 'navegador', estado: 'sem token' }]).soApps, []);
});
