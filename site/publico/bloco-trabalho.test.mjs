import test from 'node:test';
import assert from 'node:assert/strict';
import { contaDoGrupo, ehFala, fraseViva, iconeDoPasso, linhaDeResultado, montarBloco, passoDeGente, resultadoBom, textoDasFalhas } from './bloco-trabalho.mjs';

const P = (rotulo, ok = true, extra = {}) => ({ rotulo, ok, ms: 1200, ...extra });
const F = (texto) => ({ texto, ok: true });

test('falas curtas viram títulos de grupo, e os passos seguintes entram nele', () => {
  const b = montarBloco([F('Rodando os testes do que mudou.'), P('Procurando nos arquivos'), P('Rodando um comando'), F('Revisando o código.'), P('Lendo arquivos')], { fim: false });
  assert.equal(b.simples, false);
  assert.deepEqual(b.grupos.map((g) => [g.titulo, g.passos, g.atual]), [['Rodando os testes do que mudou', 2, false], ['Revisando o código', 1, true]]);
  assert.equal(contaDoGrupo(b.grupos[0]), '2 passos');
});

test('fala de resultado vira o selo do grupo que terminou', () => {
  const b = montarBloco([F('Rodando os testes do que mudou.'), P('Rodando um comando'), F('Testes passaram.'), F('Revisando o código.'), P('Lendo arquivos')]);
  assert.deepEqual(b.grupos.map((g) => [g.titulo, g.resultado, g.resultadoBom]), [['Rodando os testes do que mudou', 'Testes passaram', true], ['Revisando o código', null, true]]);
  // No fim do turno, a última fala depois de passos também fecha o grupo.
  const fim = montarBloco([F('Revisando o código.'), P('Lendo arquivos'), F('Um teste falhou. Voltei para arrumar.')], { fim: true });
  assert.equal(fim.grupos.length, 1);
  assert.equal(fim.grupos[0].resultado, 'Um teste falhou. Voltei para arrumar');
  assert.equal(fim.grupos[0].resultadoBom, false);
  // Ao vivo, a mesma fala no fim é o que ele começou agora.
  const vivo = montarBloco([F('Revisando o código.'), P('Lendo arquivos'), F('Testando como um usuário.')], { fim: false });
  assert.deepEqual(vivo.grupos.map((g) => [g.titulo, contaDoGrupo(g)]), [['Revisando o código', '1 passo'], ['Testando como um usuário', 'pensando']]);
});

test('sem falas, a lista fica simples; os passos antes da primeira fala ficam num grupo sem título', () => {
  const simples = montarBloco([P('Olhando a agenda'), P('Lendo o e-mail')], { fim: true });
  assert.equal(simples.simples, true);
  assert.equal(simples.grupos.length, 1);
  assert.equal(simples.grupos[0].titulo, null);
  const comeco = montarBloco([P('Lendo arquivos'), F('Agora os testes.'), P('Rodando um comando')]);
  assert.deepEqual(comeco.grupos.map((g) => g.titulo), [null, 'Agora os testes']);
});

test('a falha conta no grupo dela; o texto comprido fica dentro do grupo', () => {
  const longo = `Relatório\n\n${'linha '.repeat(80)}`;
  const b = montarBloco([F('Revisando o código.'), P('Rodando um comando', false), P('Lendo arquivos'), { texto: longo, ok: true }, F('Testando.'), P('Usando o navegador')]);
  assert.deepEqual(b.grupos.map((g) => [g.passos, g.falhas]), [[2, 1], [1, 0]]);
  assert.equal(b.grupos[0].itens.at(-1).texto, longo);
  assert.equal(textoDasFalhas(b.grupos[0].falhas), '1 falhou');
  assert.equal(textoDasFalhas(2), '2 falharam');
});

test('uma etapa no começo vai no topo; duas no mesmo turno viram grupos, e o topo diz a última', () => {
  const uma = montarBloco([{ divisor: true, etapa: 'review', rotulo: 'Começou a etapa Conferir' }, P('Lendo arquivos'), P('Rodando um comando')]);
  assert.equal(uma.etapa, 'Conferir');
  assert.equal(uma.simples, true);
  assert.equal(uma.grupos[0].passos, 2);
  const duas = montarBloco([{ divisor: true, etapa: 'grill', rotulo: 'Começou a etapa Entender' }, P('Lendo arquivos'), { divisor: true, etapa: 'dev', rotulo: 'Começou a etapa Fazer' }, P('Rodando um comando')]);
  assert.equal(duas.etapa, 'Fazer');
  assert.deepEqual(duas.grupos.map((g) => [g.titulo, g.tipo, g.passos]), [['Entender', 'etapa', 1], ['Fazer', 'etapa', 1]]);
});

test('a resposta gravada não se repete no fim dos passos', () => {
  const b = montarBloco([P('Lendo arquivos'), F('Pronto: o botão está na Equipe.')], { fim: true, resposta: 'Pronto: o botão está na Equipe. Ele usa a mesma função.' });
  assert.equal(b.simples, true);
  assert.equal(b.grupos[0].resultado, null);
});

test('frase viva: passo rodando com o detalhe, escrevendo, fala atual, passo que falhou, pensando', () => {
  // O comando vira frase de gente; o cru fica para o Trace e o "ver comando".
  assert.deepEqual(fraseViva([P('Lendo arquivos'), { rotulo: 'Rodando um comando', detalhe: 'npm test' }]), { frase: 'Rodando testes…', detalhe: '', gente: true });
  assert.deepEqual(fraseViva([{ rotulo: 'Rodando um comando', detalhe: 'for f in a.test.mjs b.test.mjs; do node --test $f 2>&1 | tail -3; done' }]), { frase: 'Rodando testes…', detalhe: '2 arquivos', gente: true });
  assert.deepEqual(fraseViva([{ rotulo: 'Rodando: git status' }]), { frase: 'Conferindo o que mudou…', detalhe: '', gente: true });
  assert.deepEqual(fraseViva([{ rotulo: 'Rodando um comando', detalhe: 'openclaw status 2>&1 | head -60' }]), { frase: 'Rodando um comando…', detalhe: 'openclaw status' });
  const inventada = [{ rotulo: 'Trabalhando', detalhe: 'mcp__lojinha__empacotar_pedido · pedido 12' }];
  assert.deepEqual(fraseViva(inventada), { frase: 'Trabalhando…', detalhe: '' }, 'o nome cru da ferramenta não aparece nem enquanto ela roda');
  assert.deepEqual(fraseViva(inventada, { tecnico: true }), { frase: 'Trabalhando…', detalhe: 'mcp__lojinha__empacotar_pedido · pedido 12' });
  assert.deepEqual(fraseViva([{ rotulo: 'Usando CarimbarNota' }]), { frase: 'Trabalhando…', detalhe: '' }, 'nem o do rótulo antigo');
  assert.equal(fraseViva([P('Lendo arquivos')], { parcial: 'Pronto' }).frase, 'Escrevendo a resposta…');
  assert.equal(fraseViva([P('Lendo arquivos'), F('Revisando o código.')]).frase, 'Revisando o código…');
  assert.equal(fraseViva([P('Rodando um comando', false)]).frase, 'Um passo falhou; vendo o que fazer…');
  assert.equal(fraseViva([]).frase, 'Pensando…');
  assert.equal(fraseViva([{ rotulo: 'Chamada ao modelo', modelo: true, desde: 1 }]).frase, 'Pensando…');
});

test('ícone pela frase do passo, falha e desconhecido', () => {
  assert.equal(iconeDoPasso(P('Rodando: ls')), 'term');
  assert.equal(iconeDoPasso(P('Editando arquivos')), 'edit');
  assert.equal(iconeDoPasso(P('Editando arquivos', false)), 'erro');
  assert.equal(iconeDoPasso(P('Usando GITHUB_X')), 'ponto');
});

test('fala, resultado bom e linha de resultado do servidor', () => {
  assert.equal(ehFala('Revisando o código.'), true);
  assert.equal(ehFala('a\nb'), false);
  assert.equal(ehFala('x'.repeat(161)), false);
  assert.equal(resultadoBom('Testes passaram.'), true);
  assert.equal(resultadoBom('A revisão achou 2 problemas.'), false);
  assert.equal(linhaDeResultado('Testes passaram.'), true);
  assert.equal(linhaDeResultado('Rodando os testes do que mudou.'), false);
});

test('passo de gente: o comando vira frase e o cru fica em `comando`; os outros passos não mudam', () => {
  const p = passoDeGente({ id: 1, rotulo: 'Rodando um comando', detalhe: 'ls node_modules >/dev/null 2>&1 && echo has-nm || echo no-nm', ok: true, ms: 40 });
  assert.deepEqual([p.rotulo, p.detalhe, p.comando, p.ms], ['Conferindo as dependências', '', 'ls node_modules >/dev/null 2>&1 && echo has-nm || echo no-nm', 40]);
  assert.equal(iconeDoPasso(p), 'term');
  const l = { id: 2, rotulo: 'Lendo arquivos', detalhe: 'a.mjs', ok: true };
  assert.deepEqual(passoDeGente(l), l);
  assert.equal(passoDeGente({ rotulo: 'Rodando um comando' }).comando, undefined); // sem o comando, nada a resumir
  assert.equal(p.gente, true);
  assert.equal(passoDeGente({ rotulo: 'Rodando um comando', detalhe: 'openclaw status 2>&1 | head -60' }).gente, undefined, 'o comando que não reconheço fica em mono');
  assert.equal(passoDeGente({ texto: 'oi' }).texto, 'oi');
});

// O passo que o pedido de aprovação segurou (passos.mjs, comDecisao) não entra em "N falharam" nem leva o ícone de erro.
test('montarBloco, fraseViva e ícone: o passo esperando o sim não é falha', () => {
  const esperando = { rotulo: 'Mandando a mensagem no WhatsApp', ok: false, sim: '0123456789abcdef', barrado: true, decisao: { estado: 'esperando', texto: 'esperando seu sim' } };
  const passos = [{ texto: 'Procurando a ferramenta.' }, { rotulo: 'Procurando a ferramenta', ok: false }, { rotulo: 'Procurando a ferramenta', ok: true }, { texto: 'Mandando.' }, esperando];
  const b = montarBloco(passos, { fim: true });
  assert.deepEqual(b.grupos.map((g) => [g.titulo, g.passos, g.falhas]), [['Procurando a ferramenta', 2, 1], ['Mandando', 1, 0]]);
  assert.equal(fraseViva(passos).frase, 'Esperando seu sim…');
  assert.equal(fraseViva([{ ...esperando, ok: undefined }]).frase, 'Esperando seu sim…', 'Claude Code: a chamada espera rodando');
  assert.equal(fraseViva([{ ...esperando, decisao: { estado: 'recusado', texto: 'recusado' } }]).frase, 'Pensando…');
  assert.equal(fraseViva([{ rotulo: 'x', ok: false }]).frase, 'Um passo falhou; vendo o que fazer…');
  assert.equal(iconeDoPasso(esperando), 'relogio');
  assert.equal(iconeDoPasso({ ...esperando, decisao: { estado: 'aceito', texto: 'aceito' } }), 'check');
  assert.equal(iconeDoPasso({ ...esperando, decisao: { estado: 'recusado', texto: 'recusado' } }), 'barrado');
  assert.equal(iconeDoPasso({ rotulo: 'x', ok: false }), 'erro');
});
