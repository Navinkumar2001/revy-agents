import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import en from '../publico/idiomas/en.mjs';
import enDoAgente from '../publico/idiomas/en-agente.mjs';
import EN_SERVIDOR from './idioma-en.mjs';
import { criarTxDado, traduzirCom, trocarTextosDoHtml } from '../publico/idioma.mjs';
import { FASES, LI, LINHAS, comecoDaRapida } from '../../ops/esteira/voz.mjs';
import { cookieDoIdioma, idiomaDoPedido, traduzirFrase, traduzirHtml, traduzirResposta } from './idioma.mjs';

const traduzDado = criarTxDado(enDoAgente);
const PUBLICA = join(import.meta.dirname, '..', 'publico');
const buracos = (s) => [...s.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort().join();

test('a ordem do idioma: escolha da pessoa, cookie, instalação, português', () => {
  assert.equal(idiomaDoPedido({ pessoa: 'en', cookie: 'painel_idioma=pt', instalacao: 'pt' }), 'en');
  assert.equal(idiomaDoPedido({ cookie: 'a=1; painel_idioma=en', instalacao: 'pt' }), 'en');
  assert.equal(idiomaDoPedido({ cookie: 'x_painel_idioma=en', instalacao: 'pt' }), 'pt');
  assert.equal(idiomaDoPedido({ cookie: 'painel_idioma=xx', instalacao: 'en' }), 'en');
  assert.equal(idiomaDoPedido({}), 'pt');
  assert.match(cookieDoIdioma('en', true), /^painel_idioma=en;.*Secure$/);
});

test('cada tradução tem os mesmos valores e o mesmo espaço nas pontas do português', () => {
  for (const [pt, ingles] of Object.entries(en)) {
    assert.ok(ingles.trim(), pt);
    assert.equal(buracos(ingles), buracos(pt), pt);
    if (pt !== ' mil') assert.equal(/^\s/.test(ingles), /^\s/.test(pt), pt); // 42 mil -> 42k, sem espaço
    assert.equal(/\s$/.test(ingles), /\s$/.test(pt), pt);
  }
});

test('todo texto das páginas tem inglês', () => {
  const falta = [];
  for (const f of readdirSync(PUBLICA).filter((f) => f.endsWith('.html'))) trocarTextosDoHtml(readFileSync(join(PUBLICA, f), 'utf8'), (s) => { if (!Object.hasOwn(en, s)) falta.push(`${f}: ${s}`); return s; });
  assert.deepEqual(falta, []);
});

test('todo texto marcado no código do painel tem inglês', () => {
  const falta = [];
  for (const f of readdirSync(PUBLICA).filter((f) => /\.m?js$/.test(f) && !/\.test\.mjs$/.test(f) && f !== 'idioma.mjs')) {
    for (const m of readFileSync(join(PUBLICA, f), 'utf8').matchAll(/\btx\((['"])((?:\\.|(?!\1).)*)\1\)/g)) {
      const chave = m[2].replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c));
      if (!Object.hasOwn(en, chave)) falta.push(`${f}: ${chave}`);
    }
  }
  assert.deepEqual(falta, []);
});

test('card: a frase do agora e o motivo do modo saem em inglês; o motivo que o Grill escreveu passa como está', () => {
  const fonte = readFileSync(join(import.meta.dirname, '..', '..', 'ops', 'esteira', 'progresso.mjs'), 'utf8');
  const frases = [...[...fonte.matchAll(/\btx\("([^"]+)"\)/g)].map((m) => m[1]), ...[...fonte.matchAll(/\btx`([^`]+)`/g)].map((m) => { let i = 0; return m[1].replace(/\$\{[^}]+\}/g, () => `{${i++}}`); })];
  assert.ok(frases.length > 30);
  assert.deepEqual(frases.filter((f) => !Object.hasOwn(en, f)), []);
  const ver = (progresso, modo) => { const [c] = traduzirResposta('en', '/api/esteira/cards', { cards: [{ titulo: 'Na fila', progresso, modo }] }).cards; return [c.titulo, c.progresso.frase, c.modo.motivo]; };
  assert.deepEqual(ver({ frase: 'Escrevendo o código, parte 2 de 4' }, { nivel: 'cuidadosa', por: 'sensivel', motivo: 'Mexe em login e senha, permissões e banco' }), ['Na fila', 'Writing the code, part 2 of 4', 'Touches login and passwords, permissions and the database']);
  assert.equal(ver({ frase: 'Esperando o card 12 terminar: os dois mexem nos mesmos arquivos.' }, { nivel: 'normal', por: null, motivo: null })[1], 'Waiting for card 12 to finish: both change the same files.');
  assert.deepEqual(ver({ frase: 'Na fila' }, { nivel: 'rapida', por: 'dono', motivo: 'Você escolheu' }), ['Na fila', 'Queued', 'You chose it']);
  assert.equal(ver({ frase: 'Pronto' }, { nivel: 'normal', por: 'grill', motivo: 'Na fila' })[2], 'Na fila');
  assert.equal(traduzirResposta('en', '/api/esteira/cards', { cards: [{ progresso: null, modo: null }] }).cards[0].progresso, null);
});

test('traduzirCom: valores entram uma vez só, e texto da pessoa parecido com marca não vira valor', () => {
  assert.equal(traduzirCom({ 'Apagar {0}?': 'Delete {0}?' }, ['Apagar ', '?'], '{0} $& x'), 'Delete {0} $& x?');
  assert.equal(traduzirCom(null, ['Apagar ', '?'], 'x'), 'Apagar x?');
  assert.equal(traduzirCom({}, 'Sem tradução'), 'Sem tradução');
  assert.equal(traduzirCom({}, 'constructor'), 'constructor');
});

test('traduzirFrase acha a frase que já chegou com o valor dentro; o que não conhece passa como está', () => {
  assert.equal(traduzirFrase('en', 'Apagar Relatório da Ana?'), 'Delete Relatório da Ana?');
  assert.equal(traduzirFrase('en', 'zzz qualquer'), 'zzz qualquer');
  assert.equal(traduzirFrase('pt', 'Salvar'), 'Salvar');
});

test('traduzirHtml: troca texto e atributo que se lê, e deixa script, estilo, id e valor de campo', () => {
  const html = '<html lang="pt-BR"><script>const a = "Salvar";</script><button id="Salvar" title="Fechar" value="Salvar"> Salvar </button><!-- Salvar -->';
  assert.equal(traduzirHtml('en', html), '<html lang="en-US"><script>const a = "Salvar";</script><button id="Salvar" title="Close" value="Salvar"> Save </button><!-- Salvar -->');
  assert.equal(traduzirHtml('pt', html), html);
});

test('a resposta da API sai traduzida, e o dado da pessoa fica como está', () => {
  const r = traduzirResposta('en', '/api/estado', { erro: 'Página não encontrada.', itens: [{ detalhe: 'Ainda não foram ligadas.', nome: 'Rotina da Ana' }] });
  assert.deepEqual(r, { erro: 'Page not found.', itens: [{ detalhe: 'Not turned on yet.', nome: 'Rotina da Ana' }] });
  const card = { passos: [{ texto: 'Entrou na main.' }] };
  assert.deepEqual(traduzirResposta('en', '/api/esteira/x', card), card);
  assert.equal(traduzirResposta('pt', '/api/estado', card), card);
  // O motivo do card travado é frase do painel, com a falta da etapa dentro; o resto do card segue como está.
  const travado = { titulo: 'falta o qa.md', estado: 'travou', motivo: 'A etapa qa não fechou duas vezes: falta o qa.md.' };
  assert.deepEqual(traduzirResposta('en', '/api/esteira/cards', { cards: [travado] }), { cards: [{ ...travado, motivo: 'The qa stage failed to finish twice: qa.md is missing.' }] });
  const naFila = { estado: 'na-fila', motivo: 'limite da conta x' };
  assert.deepEqual(traduzirResposta('en', '/api/esteira/cards', { cards: [naFila] }), { cards: [naFila] });
});

test('o que o servidor grava na conversa tem inglês: todo nome de passo, fase e linha do card', () => {
  const falta = [], ve = (s) => { if (traduzDado(s) === s) falta.push(s); };
  const fonte = (f) => readFileSync(join(PUBLICA, '../../ops', f), 'utf8');
  for (const f of ['agente/passos.mjs', 'claude-code/fluxo.mjs']) for (const m of fonte(f).matchAll(/^\s+\[(?:\/|BRAIN|EH_|new RegExp).*, "([^"]+)"\],$/gm)) ve(m[1]);
  for (const f of ['Rodando', 'Lendo', 'Editando']) assert.equal(traduzDado(`${f} qualquer coisa do agente`), `${f} qualquer coisa do agente`);
  for (const t of Object.values(FASES)) ve(t);
  for (const t of Object.values(LINHAS)) if (typeof t === 'string') ve(t);
  for (const volta of [true, false]) for (const n of [1, 3]) for (const linha of ['testesFalharam', 'qaDevolveu', 'reviewDevolveu']) ve(linha === 'testesFalharam' ? LINHAS[linha](volta) : LINHAS[linha](n, volta));
  for (const t of [LINHAS.semPR('x/y'), LINHAS.semResposta(10, ['a', 'b']), LINHAS.sensivel('login'), comecoDaRapida('Trocar o logo')]) ve(t);
  const agora = Date.parse('2026-12-14T15:00:00Z');
  for (const t of Object.values(LI)) if (typeof t === 'string') ve(t);
  for (const t of [LI.naFase(FASES.testes), LI.atrasDe('Outro card'), LI.noLimite(agora, agora), LI.noLimite(agora + 5 * 86400_000, agora), LI.travouComMotivo('x')]) ve(t);
  assert.deepEqual(falta, []);
  assert.equal(traduzDado('O teste achou 3 problemas. Voltei para arrumar.'), 'Testing found 3 problems. I went back to fix them.');
  assert.equal(traduzDado('Sobe às 14:10.'), 'Goes live at 14:10.');
});

test('a fala do agente volta como foi escrita, nos dois motores, mesmo igual a uma frase do painel', () => {
  // O salvar da conversa acha a mensagem no banco pelo texto: traduzida no caminho, ela entraria repetida.
  const frase = Object.keys(EN_SERVIDOR).find((f) => !f.includes('{'));
  for (const rota of ['/api/agente/mensagem', '/api/claude-code/mensagem']) assert.equal(traduzirResposta('en', rota, { mensagem: frase }).mensagem, frase, rota);
});
