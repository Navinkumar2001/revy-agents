// O que do Configurar da Prospecção não toca a tela: resumos, o bloco que vai no salvar, a lista de cidades e o erro do
// servidor no campo certo. As seções em si são testadas no navegador (site/servidor/prospeccao-config-layout.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PROSPECCAO_PADRAO, validarProspeccao } from '../../ops/prospeccao/config.mjs';
import { validarListas, validarNicho } from '../../ops/prospeccao/nichos.mjs';
import { CHAVES_DE_TEXTO, validarTexto } from '../../ops/prospeccao/textos.mjs';
import { NOMES_DOS_TEXTOS, campoDoErro, cidadesDoTexto, comBloco, resumoDaSecao, textoDasCidades } from './prospeccao-config.mjs';

test('resumoDaSecao: uma linha por seção, com o singular e o que falta', () => {
  assert.equal(resumoDaSecao('busca', { nome: 'Marmoraria', cidades: 10 }), 'Busca: Marmoraria em 10 cidades');
  assert.equal(resumoDaSecao('busca', { nome: 'Marmoraria', cidades: 1, outros: 1 }), 'Busca: Marmoraria em 1 cidade e mais 1 nicho');
  assert.equal(resumoDaSecao('busca', { nome: 'Marmoraria', cidades: 0, outros: 2 }), 'Busca: Marmoraria sem cidade e mais 2 nichos');
  assert.equal(resumoDaSecao('busca', { nome: null, cidades: 3 }), 'Busca: nenhum nicho ativo');
  assert.equal(resumoDaSecao('fila', { notaMin: 4, avaliacoesMin: 15, regiao: 12 }), 'Fila: nota ≥ 4, 15 avaliações, região com 12 cidades');
  assert.equal(resumoDaSecao('fila', { notaMin: 4.5, avaliacoesMin: 1, regiao: 0 }), 'Fila: nota ≥ 4,5, 1 avaliação, qualquer região');
  assert.equal(resumoDaSecao('roda', { modelo: 'Claude Code (DeepSeek)', esforco: 'high', conta: null }), 'Como ele roda: Claude Code (DeepSeek), esforço alto');
  assert.equal(resumoDaSecao('roda', { modelo: 'Claude Code', esforco: 'max', conta: 'loja' }), 'Como ele roda: Claude Code, esforço máximo, conta loja');
  assert.equal(resumoDaSecao('nichos', { ativo: 3, pausado: 1, rascunho: 1 }), 'Nichos: 3 ativos, 1 pausado, 1 rascunho');
  assert.equal(resumoDaSecao('nichos', { ativo: 0, pausado: 2, rascunho: 0 }), 'Nichos: nenhum ativo, 2 pausados');
  assert.equal(resumoDaSecao('nichos', { ativo: 0, pausado: 0, rascunho: 0 }), 'Nichos: nenhum ainda');
  assert.equal(resumoDaSecao('previa', { print: 3, total: 4 }), 'Prévia: print em 3 nichos');
  assert.equal(resumoDaSecao('previa', { print: 1, total: 4 }), 'Prévia: print em 1 nicho');
  assert.equal(resumoDaSecao('previa', { print: 0, total: 4 }), 'Prévia: sem print em nenhum nicho');
  assert.equal(resumoDaSecao('textos', { escritos: 4, total: 7 }), 'Textos: 4 de 7 escritos');
  assert.equal(resumoDaSecao('textos', { escritos: 0, total: 7 }), 'Textos: nenhum escrito ainda');
});

test('comBloco: muda só os campos da tela, leva o resto do bloco e nada de fora dele', () => {
  const bloco = validarProspeccao({ ritmo: { whatsapp: { primeiroDia: 7 } }, cobranca: { mensalidade: 80 }, respostasLigadas: false });
  const tela = { modelo: 'claude-code', esforco: 'max', conta: 'loja', profundidade: 5, notaMin: 4.5, avaliacoesMin: 30, exigeCelular: false };
  const novo = comBloco(bloco, tela);
  assert.deepEqual(novo, { ...bloco, modelo: 'claude-code', esforco: 'max', conta: 'loja', busca: { profundidade: 5 }, fila: { notaMin: 4.5, avaliacoesMin: 30, exigeCelular: false } });
  assert.deepEqual(validarProspeccao(novo), novo);
  assert.deepEqual(Object.keys(novo).sort(), Object.keys(PROSPECCAO_PADRAO).sort(), 'sem nichos, listas nem textos');
});

test('cidades: uma por linha, do jeito que o Google Maps copia, e de volta', () => {
  const lidas = [{ nome: 'Canoas', lat: -29.9178, lon: -51.1839 }, { nome: 'São Leopoldo, RS', lat: -29.76, lon: -51.14 }, { nome: 'Macapá', lat: 0.03, lon: -51 }];
  assert.deepEqual(cidadesDoTexto('Canoas, -29.9178, -51.1839\n\n  São Leopoldo, RS -29.76 -51.14 \r\nMacapá;0,03;-51'), { cidades: lidas });
  assert.deepEqual(cidadesDoTexto(textoDasCidades(lidas)), { cidades: lidas });
  assert.deepEqual(cidadesDoTexto(''), { cidades: [] });
  for (const ruim of ['Canoas', 'Canoas, -29.9', '-29.9178, -51.1839', '-29,91, -51,18', 'Canoas, -29.9178, oeste']) {
    const { erro } = cidadesDoTexto(`Gravataí, -29.94, -50.99\n${ruim}`);
    assert.match(erro, /^Linha 2: /, ruim);
  }
});

test('campoDoErro: a frase do servidor vai para o campo dela, com o nome que a tela usa', () => {
  const frase = (fazer) => { try { fazer(); } catch (e) { return campoDoErro(e.message); } throw new Error('não recusou'); };
  const nicho = { slug: 'marmoraria', nome: 'Marmoraria', canal: 'whatsapp', buscas: ['marmoraria'], entra: ['granito'] };
  const casos = [
    [() => validarNicho({ ...nicho, entra: ['mar(mor'] }), 'entra', /^O campo "Quem entra na fila" .*mar\(mor/],
    [() => validarNicho({ ...nicho, corta: ['(a+)+'] }), 'corta', /"Quem fica de fora"/],
    [() => validarNicho({ ...nicho, buscas: [] }), 'buscas', /"O que procurar no Maps"/],
    [() => validarNicho({ ...nicho, nome: '' }), 'nome', /"Nome do nicho"/],
    [() => validarNicho({ ...nicho, link: 'x' }), 'link', /"Link de exemplo"/],
    [() => validarListas({ cidades: [{ nome: 'Canoas', lat: 900, lon: 0 }] }), 'cidades', /"Cidades"/],
    [() => validarListas({ franquias: ['a'.repeat(101)] }), 'franquias', /"Franquias que ele pula"/],
    [() => validarListas({ regiao: [' '] }), 'regiao', /"Cidades que entram na fila"/],
    [() => validarTexto({ chave: 'roteiro', texto: '' }), 'texto', /^O texto deve ter/],
    [() => validarProspeccao({ busca: { profundidade: 99 } }), 'profundidade', /1 a 20/],
    [() => validarProspeccao({ fila: { notaMin: null } }), 'notaMin', /0 a 5/],
    [() => validarProspeccao({ fila: { avaliacoesMin: -1 } }), 'avaliacoesMin', /avaliações/],
    [() => validarProspeccao({ conta: '!' }), 'conta', /conta/],
  ];
  for (const [fazer, campo, texto] of casos) {
    const r = frase(fazer);
    assert.equal(r.campo, campo); assert.match(r.frase, texto);
    assert.doesNotMatch(r.frase, /campo (entra|corta|buscas|nome|link|cidades)\b|compila|regiao/);
  }
  assert.equal(campoDoErro('Já existe um nicho com o nome "Pet shop".').campo, 'nome');
  // O que não é destas seções fica para quem chamou (o erro da página ou o do formulário).
  for (const outra of ['O nome não pode ficar vazio.', 'Conta inválida: x.', 'O painel não respondeu.']) assert.deepEqual(campoDoErro(outra), { campo: null, frase: outra });
});

test('todo texto tem um nome legível', () => {
  assert.deepEqual(Object.keys(NOMES_DOS_TEXTOS), [...CHAVES_DE_TEXTO]);
  for (const [chave, nome] of Object.entries(NOMES_DOS_TEXTOS)) assert.ok(nome !== chave && /^[A-ZÀ-Ú]/.test(nome), chave);
});
