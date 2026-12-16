import test from 'node:test';
import assert from 'node:assert/strict';
import { avisoDeTroca, barraDeContexto, medidor, mil, nivelDoContexto, ultimoUso, usd, usoValido } from './contexto.mjs';

const resp = (custo, uso) => ({ role: 'assistant', texto: 'ok', ...(custo !== undefined && { custo }), ...(uso && { uso }) });

test('mil: tokens em "mil", com uma casa abaixo de 10 mil', () => {
  assert.equal(mil(42000), '42 mil');
  assert.equal(mil(400000), '400 mil');
  assert.equal(mil(42499), '42 mil');
  assert.equal(mil(1500), '1,5 mil');
  assert.equal(mil(800), '800');
  assert.equal(mil(0), '0');
});

test('usd: duas casas, quatro abaixo de um centavo', () => {
  assert.equal(usd(0.03), 'US$ 0,03');
  assert.equal(usd(0.0042), 'US$ 0,0042');
  assert.equal(usd(0), 'US$ 0,00');
});

test('usoValido: só números no formato que a barra sabe desenhar', () => {
  assert.deepEqual(usoValido({ uso: { contexto: 42000, janela: 400000, cache: 0.88 } }), { uso: { contexto: 42000, janela: 400000, cache: 0.88 } });
  assert.deepEqual(usoValido({ uso: { contexto: 42000, janela: null, cache: null } }), { uso: { contexto: 42000, janela: null, cache: null } });
  // Campo a mais some; janela ou cache estranhos viram null; sem contexto não há uso.
  assert.deepEqual(usoValido({ uso: { contexto: 10, janela: -1, cache: 2, segredo: 'x' } }), { uso: { contexto: 10, janela: null, cache: null } });
  for (const uso of [undefined, null, 'x', [], {}, { contexto: -1 }, { contexto: 'x' }, { contexto: 1.5 }, { contexto: 1e9 }]) assert.deepEqual(usoValido({ uso }), {}, JSON.stringify(uso));
});

test('nível: âmbar a partir de 60%, vermelho a partir de 85%; sem janela não há nível', () => {
  assert.equal(nivelDoContexto({ contexto: 100, janela: 1000 }), 'ok');
  assert.equal(nivelDoContexto({ contexto: 600, janela: 1000 }), 'alerta');
  assert.equal(nivelDoContexto({ contexto: 849, janela: 1000 }), 'alerta');
  assert.equal(nivelDoContexto({ contexto: 850, janela: 1000 }), 'critico');
  assert.equal(nivelDoContexto({ contexto: 850, janela: null }), null);
  assert.equal(nivelDoContexto(null), null);
});

test('barra: números do último uso e custo somado da conversa', () => {
  const msgs = [{ role: 'user', texto: 'a' }, resp(0.01, { contexto: 20000, janela: 400000, cache: 0.5 }), { role: 'user', texto: 'b' }, resp(0.02, { contexto: 42000, janela: 400000, cache: 0.88 })];
  assert.deepEqual(ultimoUso(msgs), { contexto: 42000, janela: 400000, cache: 0.88 });
  assert.deepEqual(barraDeContexto(msgs), {
    texto: 'Contexto 42 mil de 400 mil · 88% em cache · US$ 0,03 nesta conversa',
    partes: [{ tipo: 'contexto', valor: '42 mil', resto: 'de 400 mil' }, { tipo: 'cache', valor: '88%', resto: 'em cache' }, { tipo: 'custo', valor: 'US$ 0,03', resto: 'nesta conversa' }],
    nivel: 'ok', fracao: 42000 / 400000, resumir: false,
  });
  // Perto do limite: vermelha e com o botão de resumir.
  const cheia = barraDeContexto([resp(0.5, { contexto: 350000, janela: 400000, cache: null })]);
  assert.equal(cheia.texto, 'Contexto 350 mil de 400 mil · US$ 0,50 nesta conversa');
  assert.equal(cheia.nivel, 'critico'); assert.equal(cheia.resumir, true);
  assert.equal(barraDeContexto([resp(undefined, { contexto: 250000, janela: 400000, cache: 0 })]).nivel, 'alerta');
});

test('barra sem uso: só o custo; sem custo nem uso, nada', () => {
  assert.deepEqual(barraDeContexto([{ role: 'user', texto: 'a' }, resp(0.002)]), { texto: 'US$ 0,0020 nesta conversa', partes: [{ tipo: 'custo', valor: 'US$ 0,0020', resto: 'nesta conversa' }], nivel: null, fracao: null, resumir: false });
  assert.equal(barraDeContexto([{ role: 'user', texto: 'a' }, resp()]), null);
  assert.equal(barraDeContexto([]), null);
  // Sem janela, o contexto vai sem o "de".
  assert.equal(barraDeContexto([resp(undefined, { contexto: 5000, janela: null, cache: null })]).texto, 'Contexto 5 mil');
  assert.deepEqual(barraDeContexto([resp(undefined, { contexto: 5000, janela: null, cache: null })]).partes, [{ tipo: 'contexto', valor: '5 mil', resto: 'de contexto' }]);
});

test('medidor do gasto: a mesma régua do contexto, cheio no teto', () => {
  assert.deepEqual(medidor(0.25, 15.5), { fracao: 0.25 / 15.5, nivel: 'ok' });
  assert.deepEqual(medidor(60, 100), { fracao: 0.6, nivel: 'alerta' });
  assert.deepEqual(medidor(140, 100), { fracao: 1, nivel: 'critico' });
  assert.equal(medidor(1, 0), null);
  assert.equal(medidor(undefined, 10), null);
});

test('aviso de troca: tokens do último turno pelo preço de entrada do modelo novo', () => {
  const msgs = [{ role: 'user', texto: 'a' }, resp(0.01, { contexto: 42000, janela: 400000, cache: 0.88 })];
  assert.equal(avisoDeTroca(msgs, { nome: 'Claude Sonnet 5.5', entrada: 2 }),
    'Trocar para Claude Sonnet 5.5 recomeça o cache: a próxima resposta relê 42 mil tokens sem desconto, cerca de US$ 0,08. Continuar?');
  // Sem preço no catálogo, sem valor em dólar.
  assert.equal(avisoDeTroca(msgs, { nome: 'MiMo V2.6 Flash', entrada: null }),
    'Trocar para MiMo V2.6 Flash recomeça o cache: a próxima resposta relê 42 mil tokens sem desconto. Continuar?');
  // Conversa sem uso: troca direto.
  assert.equal(avisoDeTroca([{ role: 'user', texto: 'a' }, resp(0.01)], { nome: 'X', entrada: 2 }), null);
  assert.equal(avisoDeTroca(msgs, null), null);
});

test('usoValido: a janela vai até o ponto de compactação (400 mil), também na resposta antiga gravada com 1M', async () => {
  const { COMPACTA_EM } = await import('./contexto.mjs');
  const { JANELA_DE_COMPACTACAO } = await import('../../ops/agente/modelo.mjs');
  assert.equal(COMPACTA_EM, JANELA_DE_COMPACTACAO, 'a cópia do navegador segue a constante do motor');
  assert.deepEqual(usoValido({ uso: { contexto: 15000, janela: 1000000, cache: null } }), { uso: { contexto: 15000, janela: 400000, cache: null } });
  assert.equal(usoValido({ uso: { contexto: 15000, janela: 200000, cache: null } }).uso.janela, 200000);
  assert.equal(barraDeContexto([resp(undefined, usoValido({ uso: { contexto: 15000, janela: 1000000, cache: null } }).uso)]).texto, 'Contexto 15 mil de 400 mil');
});
