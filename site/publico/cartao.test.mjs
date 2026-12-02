import test from 'node:test';
import assert from 'node:assert/strict';
import { PILULA, estadoDoCartao, fonteDoPasso, fontesDoResumo, fraseAoVivo, fraseDoPasso, tempoDoTurno } from './cartao.mjs';

test('fraseDoPasso: nova, legado e desconhecida', () => {
  assert.equal(fraseDoPasso('Olhando o GitHub'), 'Olhando o GitHub');
  assert.equal(fraseDoPasso('Rodando: git status'), 'Rodando um comando');
  assert.equal(fraseDoPasso('Lendo a/b.md'), 'Lendo arquivos');
  assert.equal(fraseDoPasso('Lendo o e-mail'), 'Lendo o e-mail');
  assert.equal(fraseDoPasso('Lendo documentos'), 'Lendo as anotações');
  assert.equal(fraseDoPasso('Consultando a agenda'), 'Olhando a agenda');
  assert.equal(fraseDoPasso('Abrindo https://x.io'), 'Lendo uma página');
  assert.equal(fraseDoPasso('Consultando uma conta conectada'), 'Trabalhando');
  assert.equal(fraseDoPasso('Usando GITHUB_LIST_PULL_REQUESTS'), 'Trabalhando');
  assert.equal(fraseDoPasso('Usando o navegador'), 'Usando o navegador');
  assert.equal(fraseDoPasso('Usando a skill rotina-trabalho'), 'Usando a skill rotina-trabalho');
  assert.equal(fraseDoPasso(undefined), 'Trabalhando');
});

test('fonteDoPasso: fonte da frase, nova ou de legado', () => {
  assert.equal(fonteDoPasso('Olhando a agenda'), 'agenda');
  assert.equal(fonteDoPasso('Mexendo no GitHub'), 'GitHub');
  assert.equal(fonteDoPasso('Rodando: ls'), 'comandos');
  assert.equal(fonteDoPasso('Olhando os lembretes'), 'lembretes');
  assert.equal(fonteDoPasso('Trabalhando'), null);
  assert.equal(fonteDoPasso('Usando a skill x'), null);
});

test('fontesDoResumo: ordem de chegada, sem repetir, até três', () => {
  const p = r => ({ rotulo: r, ok: true, ms: 1 });
  assert.equal(fontesDoResumo([p('Olhando a agenda'), p('Olhando o Linear'), p('Olhando a agenda'), p('Olhando o GitHub')]), 'agenda, Linear e GitHub');
  assert.equal(fontesDoResumo([p('Olhando a agenda'), p('Olhando o Linear'), p('Olhando o GitHub'), p('Rodando: ls'), p('Pesquisando na web')]), 'agenda, Linear e mais 3');
  assert.equal(fontesDoResumo([p('Olhando a agenda'), p('Olhando o Linear')]), 'agenda e Linear');
  assert.equal(fontesDoResumo([p('Trabalhando'), p('Delegando uma parte')]), '2 passos');
  assert.equal(fontesDoResumo([p('Trabalhando')]), '1 passo');
  assert.equal(fontesDoResumo([p('Olhando o GitHub'), { texto: 'oi', ok: true }]), 'GitHub');
});

test('fraseAoVivo: passo rodando ou Pensando…', () => {
  assert.equal(fraseAoVivo([{ rotulo: 'Olhando o GitHub', ok: undefined }]), 'Olhando o GitHub…');
  assert.equal(fraseAoVivo([{ rotulo: 'Rodando: ls', ok: undefined }]), 'Rodando um comando…');
  assert.equal(fraseAoVivo([{ rotulo: 'Olhando o GitHub', ok: true }]), 'Pensando…');
  assert.equal(fraseAoVivo([]), 'Pensando…');
});

test('estadoDoCartao', () => {
  const ok = { rotulo: 'Olhando o GitHub', ok: true }, erro = { rotulo: 'Rodando um comando', ok: false };
  const apr = { id: 'a'.repeat(16), titulo: 'Enviar e-mail', expira: 2000, estado: 'pendente' };
  assert.equal(estadoDoCartao({ passos: [], fim: true, agora: 0 }), null);
  assert.equal(estadoDoCartao({ passos: [], fim: false, agora: 0 }), null);
  assert.equal(estadoDoCartao({ passos: [{ texto: 'oi', ok: true }], fim: true, agora: 0 }), null);
  assert.equal(estadoDoCartao({ passos: [ok], fim: false, agora: 0 }), 'trabalhando');
  assert.equal(estadoDoCartao({ passos: [ok], fim: true, agora: 0 }), 'pronto');
  assert.equal(estadoDoCartao({ passos: [ok, erro], fim: true, agora: 0 }), 'erro');
  assert.equal(estadoDoCartao({ passos: [ok, erro, { texto: 'deu ruim', ok: true }], fim: true, agora: 0 }), 'erro');
  assert.equal(estadoDoCartao({ passos: [erro, ok], fim: true, agora: 0 }), 'pronto');
  assert.equal(estadoDoCartao({ passos: [ok], fim: true, parado: true, agora: 0 }), 'parado');
  assert.equal(estadoDoCartao({ passos: [ok], fim: true, aprovacoes: [apr], agora: 1000 }), 'esperando');
  assert.equal(estadoDoCartao({ passos: [ok], fim: false, aprovacoes: [apr], agora: 1000 }), 'esperando');
  assert.equal(estadoDoCartao({ passos: [ok], fim: true, aprovacoes: [apr], agora: 3000 }), 'pronto');
  assert.equal(estadoDoCartao({ passos: [ok], fim: true, aprovacoes: [{ ...apr, estado: 'aceito' }], agora: 1000 }), 'pronto');
});

test('tempoDoTurno', () => {
  assert.equal(tempoDoTurno(null), '');
  assert.equal(tempoDoTurno(undefined), '');
  assert.equal(tempoDoTurno(300), '1 s');
  assert.equal(tempoDoTurno(18_400), '18 s');
  assert.equal(tempoDoTurno(130_000), '2 min');
});

test('PILULA: as cinco palavras do cartão', () => {
  assert.deepEqual(PILULA, { trabalhando: 'Trabalhando', esperando: 'Esperando você', pronto: 'Pronto', erro: 'Deu erro', parado: 'Parado' });
});
