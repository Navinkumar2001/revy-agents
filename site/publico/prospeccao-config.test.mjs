// O que do Configurar da Prospecção não toca a tela: resumos, o bloco que vai no salvar, a lista de cidades e o erro do
// servidor no campo certo. As seções em si são testadas no navegador (site/servidor/prospeccao-config-layout.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PROSPECCAO_PADRAO, validarProspeccao } from '../../ops/prospeccao/config.mjs';
import { validarListas, validarNicho } from '../../ops/prospeccao/nichos.mjs';
import { CHAVES_DE_TEXTO, validarTexto } from '../../ops/prospeccao/textos.mjs';
import { NOMES_DOS_TEXTOS, campoDoErro, cidadesDoTexto, comBloco, comEnsaioTodo, ensaioResumido, resumoDaSecao, textoDasCidades } from './prospeccao-config.mjs';

test('resumoDaSecao: uma linha por parte da tela, com o singular e o que falta', () => {
  assert.equal(resumoDaSecao('envio', { ligado: false, liberado: true }), 'Envio: conversas novas pausadas');
  assert.equal(resumoDaSecao('envio', { ligado: true, liberado: true }), 'Envio: abrindo conversas novas');
  assert.equal(resumoDaSecao('envio', { ligado: false, liberado: false }), 'Envio: ainda não liberado nesta versão');
  assert.equal(resumoDaSecao('precos', { escada: [997, 847, 767, 693], mensalidade: 69, entradaPct: 50 }), 'Preços: de R$ 997 até R$ 693, mensalidade R$ 69, entrada de 50%');
  assert.equal(resumoDaSecao('precos', { escada: [500], mensalidade: 0, entradaPct: 100 }), 'Preços: R$ 500, mensalidade R$ 0, entrada de 100%');
  assert.equal(resumoDaSecao('nichos', { ativo: 3, pausado: 0, rascunho: 0 }), 'Nichos: 3 ativos');
  assert.equal(resumoDaSecao('nichos', { ativo: 1, pausado: 2, rascunho: 1 }), 'Nichos: 1 ativo, 2 pausados, 1 esperando aprovação');
  assert.equal(resumoDaSecao('nichos', { ativo: 0, pausado: 2, rascunho: 0 }), 'Nichos: nenhum ativo, 2 pausados');
  assert.equal(resumoDaSecao('nichos', { ativo: 0, pausado: 0, rascunho: 0 }), 'Nichos: nenhum ainda');
});

test('ensaioResumido e comEnsaioTodo: a chave "Aprovar cada mensagem" resume todos os tipos e muda todos', () => {
  const todos = { abertura: true, lembrete: true, 'follow-up': true, segunda: true, resposta: true };
  assert.equal(ensaioResumido(todos), 'todos');
  assert.equal(ensaioResumido(Object.fromEntries(Object.keys(todos).map((k) => [k, false]))), 'nenhum');
  assert.equal(ensaioResumido({ ...todos, lembrete: false }), 'alguns');
  const bloco = validarProspeccao({ ritmo: { whatsapp: { diario: 12 } }, ensaio: { lembrete: false } });
  const desligado = comEnsaioTodo(bloco, false);
  assert.ok(Object.values(desligado.ensaio).every((v) => v === false));
  assert.deepEqual(Object.keys(desligado.ensaio), Object.keys(bloco.ensaio), 'os mesmos tipos, nenhum a mais');
  assert.deepEqual({ ...desligado, ensaio: bloco.ensaio }, bloco, 'o resto do bloco igual');
  assert.equal(ensaioResumido(comEnsaioTodo(bloco, true).ensaio), 'todos');
  assert.equal(bloco.ensaio.lembrete, false, 'não mexe no bloco de entrada');
});

test('comBloco: muda só os campos da tela, leva o resto do bloco e nada de fora dele', () => {
  const bloco = validarProspeccao({ ritmo: { whatsapp: { primeiroDia: 7 } }, cobranca: { mensalidade: 80 }, respostasLigadas: false });
  const tela = { modelo: 'claude-code', esforco: 'max', conta: 'loja', profundidade: 5, notaMin: 4.5, avaliacoesMin: 30, exigeCelular: false };
  const novo = comBloco(bloco, tela);
  assert.deepEqual(novo, { ...bloco, modelo: 'claude-code', esforco: 'max', conta: 'loja', busca: { profundidade: 5 }, fila: { notaMin: 4.5, avaliacoesMin: 30, exigeCelular: false } });
  assert.deepEqual(validarProspeccao(novo), novo);
  assert.deepEqual(Object.keys(novo).sort(), Object.keys(PROSPECCAO_PADRAO).sort(), 'sem nichos, listas nem textos');
  // O que a linha do Envio mostra: conversas por dia, horário e dias da semana.
  const envio = comBloco(bloco, { ...tela, diario: 12, inicio: 8, fim: 20, diasDaSemana: [1, 2, 3, 4, 5, 6] });
  assert.deepEqual([envio.ritmo.whatsapp.diario, envio.ritmo.horario, envio.ritmo.whatsapp.primeiroDia], [12, { inicio: 8, fim: 20, dias: [1, 2, 3, 4, 5, 6] }, 7]);
  assert.deepEqual(validarProspeccao(envio), envio);
});

test('comBloco: a espera antes de responder e o horário das respostas (os dias ficam como estavam)', () => {
  const bloco = validarProspeccao({ ritmo: { horarioRespostas: { dias: [1, 2, 3, 4, 5] } } });
  const tela = { modelo: 'claude-code', esforco: null, conta: null, profundidade: 10, notaMin: 4, avaliacoesMin: 15, exigeCelular: true };
  const novo = comBloco(bloco, { ...tela, esperaResposta: { min: 30, max: 90 }, horarioRespostas: { inicio: 7, fim: 23 } });
  assert.deepEqual(novo.ritmo.whatsapp.resposta, { min: 30, max: 90 });
  assert.deepEqual(novo.ritmo.horarioRespostas, { inicio: 7, fim: 23, dias: [1, 2, 3, 4, 5] });
  assert.deepEqual(novo.ritmo.instagram, bloco.ritmo.instagram);
  assert.deepEqual(validarProspeccao(novo), novo);
  assert.deepEqual(comBloco(bloco, tela).ritmo, bloco.ritmo, 'sem os campos, nada muda');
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
    [() => validarProspeccao({ ritmo: { horario: { inicio: 18, fim: 9 } } }), 'horario', /começar antes de terminar/],
    [() => validarProspeccao({ ritmo: { horario: { fim: 30 } } }), 'horario', /fim do horário/],
    [() => validarProspeccao({ ritmo: { horario: { dias: [] } } }), 'dias', /dias do horário/],
    [() => validarProspeccao({ ritmo: { whatsapp: { resposta: { max: 400 } } } }), 'esperaResposta', /espera máxima antes de responder/],
    [() => validarProspeccao({ ritmo: { whatsapp: { resposta: { min: 50, max: 40 } } } }), 'esperaResposta', /mínimo maior/],
    [() => validarProspeccao({ ritmo: { horarioRespostas: { inicio: 22, fim: 8 } } }), 'horarioRespostas', /horário das respostas deve começar/],
    [() => validarProspeccao({ ritmo: { horarioRespostas: { fim: 30 } } }), 'horarioRespostas', /fim do horário das respostas/],
    [() => validarProspeccao({ ritmo: { horarioRespostas: { dias: [] } } }), 'horarioRespostas', /dias do horário das respostas/],
    [() => validarProspeccao({ ritmo: { whatsapp: { diario: 0 } } }), 'diario', /teto diário/],
  ];
  for (const [fazer, campo, texto] of casos) {
    const r = frase(fazer);
    assert.equal(r.campo, campo); assert.match(r.frase, texto);
    assert.doesNotMatch(r.frase, /campo (entra|corta|buscas|nome|link|cidades)\b|compila|regiao/);
  }
  assert.equal(campoDoErro('Já existe um nicho com o nome "Pet shop".').campo, 'nome');
  // Início e fim moram no mesmo campo, o Horário.
  for (const f of ['O fim do horário deve ser depois do início.', 'O início do horário deve ser um inteiro de 0 a 24.']) assert.equal(campoDoErro(f).campo, 'horario');
  // O que não é destas seções fica para quem chamou (o erro da página ou o do formulário).
  for (const outra of ['O nome não pode ficar vazio.', 'Conta inválida: x.', 'O painel não respondeu.']) assert.deepEqual(campoDoErro(outra), { campo: null, frase: outra });
});

test('todo texto tem um nome legível', () => {
  assert.deepEqual(Object.keys(NOMES_DOS_TEXTOS), [...CHAVES_DE_TEXTO]);
  for (const [chave, nome] of Object.entries(NOMES_DOS_TEXTOS)) assert.ok(nome !== chave && /^[A-ZÀ-Ú]/.test(nome), chave);
});
