// O bilhete e o código de instalação, sem o painel em volta: uma vez só, no prazo, do dono de agora e vindo de onde o agente não escreve.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarBilhetes, criarCodigos, lerInicial } from './bilhete.mjs';
import { hashDaProva, normalizarCodigo, novoBilhete, novoCodigo } from '../../ops/docker/entrar.mjs';

const UID = process.getuid?.() ?? 0; // no Windows todo arquivo é do 0
function cena(t, mais = {}) {
  const pasta = mkdtempSync(join(tmpdir(), 'bilhete-')); t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const r = { agora: Date.parse('2026-12-24T12:00:00Z'), dono: 'ana', entrou: false, pasta };
  const opcoes = { agora: () => r.agora, dono: () => r.dono, ninguemEntrou: () => !r.entrou, uid: UID, ...mais };
  // O arquivo do root, com a hora do relógio do teste.
  const doRoot = (nome, texto, quando = r.agora) => { writeFileSync(join(pasta, nome), `${hashDaProva(texto)}\n`); utimesSync(join(pasta, nome), quando / 1000, quando / 1000); };
  return { r, opcoes, doRoot };
}

test('bilhete do app: 32 bytes, abre uma vez, por 60 s, e só para quem era e segue dono', (t) => {
  const { r, opcoes } = cena(t), b = criarBilhetes(opcoes);
  const novo = () => { const x = novoBilhete(); b.guardar(hashDaProva(x)); return x; };
  assert.equal(Buffer.from(novoBilhete(), 'base64url').length, 32);
  const um = novo();
  assert.equal(b.usar(um), 'ana'); assert.equal(b.usar(um), null, 'a segunda vez não abre');
  const vence = novo(); r.agora += 60_000; assert.equal(b.usar(vence), null, 'venceu'); r.agora -= 1; assert.equal(b.usar(vence), null, 'e não volta a valer');
  const daAna = novo(); r.dono = 'bia'; assert.equal(b.usar(daAna), null, 'o dono mudou no meio'); assert.equal(b.usar(novo()), 'bia');
  const trocado = novo(); assert.equal(b.usar(`${trocado.slice(0, -1)}${trocado.endsWith('A') ? 'B' : 'A'}`), null); assert.equal(b.usar(hashDaProva(trocado)), null, 'o hash não abre');
  for (const x of [undefined, null, '', 'x', {}, ['a'], 'a'.repeat(43)]) assert.equal(b.usar(x), null);
  for (const x of ['', 'curto', trocado, null]) b.guardar(x); // nada disso é um hash
  r.dono = undefined; assert.equal(b.usar(novo()), null, 'sem dono ninguém entra');
});

test('bilhete do terminal do Docker: o arquivo do root vale uma vez, no prazo e só para este painel', (t) => {
  const { r, opcoes, doRoot } = cena(t), x = novoBilhete();
  const b = criarBilhetes({ ...opcoes, pasta: r.pasta });
  assert.equal(b.usar(x), null, 'sem arquivo');
  r.agora += 1000; doRoot('bilhete', x);
  assert.equal(criarBilhetes({ ...opcoes, pasta: r.pasta, uid: UID + 1 }).usar(x), null, 'arquivo que não é do root é de um agente');
  assert.equal(b.usar(x), 'ana'); assert.equal(b.usar(x), null);
  const y = novoBilhete(); doRoot('bilhete', y); r.agora += 60_000; assert.equal(b.usar(y), null, 'venceu');
  // O painel reiniciou: não sabe se o bilhete de antes já foi usado.
  const z = novoBilhete(); doRoot('bilhete', z); r.agora += 1000; assert.equal(criarBilhetes({ ...opcoes, pasta: r.pasta }).usar(z), null);
  assert.equal(b.usar(z), 'ana');
});

test('um atalho para um arquivo do root não serve de bilhete', { skip: process.platform === 'win32' && 'só com link simbólico' }, (t) => {
  const { r, opcoes, doRoot } = cena(t), x = novoBilhete(), b = criarBilhetes({ ...opcoes, pasta: r.pasta });
  doRoot('outro', x); symlinkSync(join(r.pasta, 'outro'), join(r.pasta, 'bilhete'));
  assert.equal(b.usar(x), null);
});

test('bilhete da primeira subida: 15 minutos, enquanto ninguém entrou, mesmo que o painel reinicie', (t) => {
  const { r, opcoes } = cena(t), x = novoBilhete(), inicial = lerInicial(`${hashDaProva(x)}.${r.agora + 15 * 60_000}`), criar = () => criarBilhetes({ ...opcoes, inicial });
  r.agora += 14 * 60_000;
  const b = criar();
  assert.equal(b.usar(x), 'ana'); assert.equal(b.usar(x), null);
  r.entrou = true; assert.equal(criar().usar(x), null, 'alguém já entrou');
  r.entrou = false; r.agora += 60_000; assert.equal(criar().usar(x), null, 'venceu');
  for (const ruim of [undefined, '', 'x.1', hashDaProva(x), `${hashDaProva(x)}.0`, `${hashDaProva(x)}.x`]) assert.equal(lerInicial(ruim), null);
});

test('código de instalação: vale o último pedido, por 24 h, digitado de qualquer jeito', (t) => {
  const { r, opcoes, doRoot } = cena(t), um = novoCodigo(), H24 = 24 * 3600_000;
  assert.match(um, /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/); assert.doesNotMatch(um, /[ILOU]/);
  const c = criarCodigos({ ...opcoes, pasta: r.pasta, inicial: { hash: hashDaProva(normalizarCodigo(um)), validade: r.agora + H24 } });
  assert.equal(c.confere(um), true); assert.equal(c.confere(` ${um.toLowerCase().replaceAll('-', ' ')} `), true); assert.equal(c.confere(um.replaceAll('0', 'o').replaceAll('1', 'l')), true);
  for (const x of ['', null, undefined, '-', 'AAAA-AAAA-AAAA', um.slice(0, -1)]) assert.equal(c.confere(x), false);
  r.agora += 1000; const dois = novoCodigo(); doRoot('codigo', normalizarCodigo(dois));
  assert.equal(c.confere(um), false, 'pediu outro: o de antes morre'); assert.equal(c.confere(dois), true);
  assert.equal(criarCodigos({ ...opcoes, pasta: r.pasta, uid: UID + 1 }).confere(dois), false, 'arquivo que não é do root');
  r.agora += H24; assert.equal(c.confere(dois), false, 'venceu');
});
