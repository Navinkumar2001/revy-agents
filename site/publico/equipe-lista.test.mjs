import test from 'node:test';
import assert from 'node:assert/strict';
import { horaCurta, organizar, resumo, semRuido, textoCorrido } from './equipe-lista.mjs';

const agora = new Date(2026, 11, 13, 21, 0); // domingo, 13 dez 2026, hora local

test('horaCurta: hoje a hora, ontem, o dia da semana e depois a data', () => {
  assert.equal(horaCurta(new Date(2026, 11, 13, 20, 24), agora), '20:24');
  assert.equal(horaCurta(new Date(2026, 11, 13, 7, 5), agora), '07:05');
  assert.equal(horaCurta(new Date(2026, 11, 12, 23, 59), agora), 'ontem');
  assert.equal(horaCurta(new Date(2026, 11, 10, 9, 0), agora), 'qui');
  assert.equal(horaCurta(new Date(2026, 11, 7, 9, 0), agora), 'seg'); // 6 dias
  assert.equal(horaCurta(new Date(2026, 11, 6, 9, 0), agora), '06/12'); // 7 dias
  assert.equal(horaCurta(new Date(2026, 10, 3, 9, 0), agora), '03/11');
  assert.equal(horaCurta(new Date(2026, 11, 13, 22, 30), agora), '22:30'); // relógio adiantado: ainda hoje
  assert.equal(horaCurta('lixo', agora), '');
  assert.equal(horaCurta(null, agora), '');
});

test('horaCurta: aceita o texto ISO que a API devolve', () => {
  assert.equal(horaCurta(new Date(2026, 11, 13, 20, 24).toISOString(), agora), '20:24');
});

const ag = (id, grupo, extra = {}) => ({ id, nome: id, grupo, ...extra });

test('organizar: Revy fora dos grupos, soltos depois, grupos em ordem alfabética e criação dentro', () => {
  const lista = [ag('revy', '', { revy: true }), ag('a', 'Trabalho'), ag('b', ''), ag('c', 'Pessoal'), ag('d', 'Trabalho'), ag('e', 'Ácidos'), ag('f', 'trabalho '), ag('g', undefined)];
  const o = organizar(lista);
  assert.equal(o.revy.id, 'revy');
  assert.deepEqual(o.soltos.map((a) => a.id), ['b', 'g']);
  assert.deepEqual(o.grupos.map((g) => g.nome), ['Ácidos', 'Pessoal', 'Trabalho']);
  assert.deepEqual(o.grupos[2].agentes.map((a) => a.id), ['a', 'd', 'f']);
});

test('organizar: Revy com grupo no registro continua fora; sem Revy ou lista inválida não quebra', () => {
  const o = organizar([ag('x', 'Loja'), ag('revy', 'Loja', { revy: true })]);
  assert.equal(o.revy.id, 'revy');
  assert.deepEqual(o.grupos.map((g) => g.agentes.map((a) => a.id)), [['x']]);
  assert.equal(organizar([]).revy, null);
  assert.deepEqual(organizar(undefined), { revy: null, soltos: [], grupos: [] });
});

test('resumo: a última mensagem (com "Você:" se foi a pessoa) ou o que o agente faz, sem hora', () => {
  const u = { quando: new Date(2026, 11, 13, 20, 24).toISOString(), texto: 'Mês fechado', minha: false };
  assert.deepEqual(resumo({ faz: 'Cuida', ultima: u }, agora), { texto: 'Mês fechado', hora: '20:24', quando: u.quando });
  assert.equal(resumo({ faz: 'Cuida', ultima: { ...u, minha: true } }, agora).texto, 'Você: Mês fechado');
  assert.deepEqual(resumo({ faz: 'Cuida', ultima: null }, agora), { texto: 'Cuida', hora: '', quando: '' });
  assert.equal(resumo({ ultima: undefined }, agora).texto, '');
});

test("textoCorrido: a prévia sai sem as marcas do markdown", () => {
  assert.equal(textoCorrido("_O Claude não achou a conversa anterior._\n\nOi"), "O Claude não achou a conversa anterior. Oi");
  assert.equal(textoCorrido("**Mandei** o `arquivo.md` e [o link](https://x.y/z)."), "Mandei o arquivo.md e o link.");
  assert.equal(textoCorrido("## Título\n- um\n- dois\n1. três\n> citação"), "Título um dois três citação");
  assert.equal(textoCorrido("nome_de_arquivo e snake_case ficam"), "nome_de_arquivo e snake_case ficam");
  assert.equal(textoCorrido("2 * 3 = 6"), "2 * 3 = 6");
});

// O servidor corta em 140 e põe "…" (MAX_PREVIA, ops/empresa/conversas.mjs).
const cortado = (t) => `${t.slice(0, 139).trimEnd()}…`;
const LONGO = ' e depois mando também para a sua sócia, junto com a planilha das despesas do mês, os recibos do cartão e a lista do que ainda falta pagar até dezembro';

test('semRuido: texto cortado pelo servidor para na última frase inteira', () => {
  assert.equal(semRuido(cortado(`Fechei outubro: entrou mais do que saiu. O resumo está pronto. Se quiser${LONGO}`)), 'Fechei outubro: entrou mais do que saiu. O resumo está pronto.');
  assert.equal(semRuido(cortado(`Quer que eu mande hoje? Se sim${LONGO}`)), 'Quer que eu mande hoje?');
  assert.equal(semRuido(cortado(`Gastou R$ 1.200 no mercado, versão 2.5 da planilha${LONGO}`)).slice(-1), '…', 'ponto de número não fecha frase');
  assert.ok(semRuido(cortado(`Falei com o Dr. Silva hoje de manhã${LONGO}`)).startsWith('Falei com o Dr. Silva hoje de manhã'), 'abreviação não fecha frase');
});

test('semRuido: sem frase inteira que diga algo, corta na palavra', () => {
  const t = semRuido(cortado(`Pronto. Escrevi o resumo${LONGO}`));
  assert.match(t, /^Pronto\. Escrevi o resumo .*\p{L}…$/u);
  assert.ok(LONGO.includes(` ${t.slice(0, -1).split(' ').at(-1)}`), 'a última palavra está inteira');
});

test('semRuido: texto que coube fica como veio, mesmo com reticências', () => {
  assert.equal(semRuido('Respondi os sete pedidos. Duas pessoas perguntaram da entrega'), 'Respondi os sete pedidos. Duas pessoas perguntaram da entrega');
  assert.equal(semRuido('Vou ver isso…'), 'Vou ver isso…');
});

test('semRuido: uma palavra ou só número não diz nada', () => {
  for (const t of ['Ok', 'ok.', '42.', '42. 42.', '3', '12/10', 'R$', '👍', 'OK 👍', '**Pronto**', '   ', '', null, undefined]) assert.equal(semRuido(t), '', String(t));
  for (const t of ['Tudo certo', 'Paguei 42', '3 vagas', 'https://exemplo.com/relatorio-de-outubro', '予約のページを直して公開しました。確認をお願いします。']) assert.equal(semRuido(t), t);
});

test('resumo: resposta que não diz nada dá lugar ao que o agente faz, e a hora fica', () => {
  const quando = new Date(2026, 11, 13, 14, 20).toISOString();
  assert.deepEqual(resumo({ faz: 'Cuida das contas.', ultima: { quando, texto: '42.', minha: false } }, agora), { texto: 'Cuida das contas.', hora: '14:20', quando });
  assert.equal(resumo({ faz: 'Cuida das contas.', ultima: { quando, texto: 'ok', minha: true } }, agora).texto, 'Cuida das contas.');
  assert.equal(resumo({ ultima: { quando, texto: 'ok', minha: true } }, agora).texto, '');
});
