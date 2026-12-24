import test from 'node:test';
import assert from 'node:assert/strict';
import { PILULA, anoteiDoTurno, estadoDoCartao, fonteDoPasso, fontesDoResumo, fraseDoPasso, modeloDoPasso, paradoDe, passoNaLista, tempoDoTurno } from './cartao.mjs';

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
  // Ajudantes: abrir e esperar têm frase própria e não são fonte do resumo.
  assert.equal(fraseDoPasso('Esperando as partes'), 'Esperando as partes');
  assert.equal(fonteDoPasso('Esperando as partes'), null);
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

test('paradoDe: campo novo e os textos do Parar dos dois agentes', () => {
  assert.equal(paradoDe({ parado: true, texto: 'x' }), true);
  assert.equal(paradoDe({ texto: '_Parado a pedido._' }), true);
  assert.equal(paradoDe({ texto: '_Parado a pedido. O que já foi feito ficou salvo._' }), true);
  assert.equal(paradoDe({ texto: '_Parado a pedido. Não consegui guardar._' }), true);
  assert.equal(paradoDe({ texto: 'Parado a pedido' }), false);
  assert.equal(paradoDe({ texto: 'Pronto.' }), false);
  assert.equal(paradoDe({}), false);
});

test('passoNaLista: frase amigável, e o nome antigo vira detalhe quando não havia detalhe', () => {
  assert.deepEqual(passoNaLista({ rotulo: 'Usando GITHUB_LIST_PULL_REQUESTS', ok: true }), { rotulo: 'Trabalhando', ok: true, detalhe: 'GITHUB_LIST_PULL_REQUESTS' });
  assert.deepEqual(passoNaLista({ rotulo: 'Rodando: git status', detalhe: 'git status', ok: true }), { rotulo: 'Rodando um comando', detalhe: 'git status', ok: true });
  assert.deepEqual(passoNaLista({ rotulo: 'Consultando a agenda', ok: true }), { rotulo: 'Olhando a agenda', ok: true });
  assert.deepEqual(passoNaLista({ rotulo: 'Olhando o GitHub', ok: true }), { rotulo: 'Olhando o GitHub', ok: true });
  const texto = { texto: 'oi', ok: true };
  assert.equal(passoNaLista(texto), texto);
});

test('anoteiDoTurno: uma linha por preferência, só de passo que deu certo, e não repete a que o texto já traz', () => {
  const passos = [{ rotulo: 'Anotando uma preferência', ok: true, anotei: 'prefere resposta curta' }, { rotulo: 'Anotando uma preferência', ok: true, anotei: 'prefere resposta curta' },
    { rotulo: 'Anotando uma preferência', ok: false, anotei: 'não vale' }, { rotulo: 'Lendo as anotações', ok: true }];
  assert.deepEqual(anoteiDoTurno({ texto: 'Feito.', passos }), ['prefere resposta curta']);
  assert.deepEqual(anoteiDoTurno({ texto: 'Feito.\n\nAnotei: prefere resposta curta.', passos }), []);
  assert.deepEqual(anoteiDoTurno({ texto: '_Anotei: outro jeito de dizer_', passos }), []);
  assert.deepEqual(anoteiDoTurno({ texto: 'Done.\n\nNoted: short answers.', passos }), []);
  assert.deepEqual(anoteiDoTurno({ texto: 'Não anotei nada.', passos: [] }), []);
  assert.deepEqual(anoteiDoTurno({}), []);
  assert.equal(fraseDoPasso('Anotando uma preferência'), 'Anotando uma preferência');
  assert.equal(fonteDoPasso('Anotando uma preferência'), 'anotações');
});

test('modeloDoPasso: o modelo na frente da tarefa do ajudante, para destacar; só no passo de delegar', () => {
  assert.deepEqual(modeloDoPasso({ rotulo: 'Delegando uma parte', detalhe: 'Haiku: Ler a pasta A' }), { modelo: 'Haiku', tarefa: 'Ler a pasta A' });
  assert.deepEqual(modeloDoPasso({ rotulo: 'Delegando uma parte', detalhe: 'DeepSeek: Comparar: A e B' }), { modelo: 'DeepSeek', tarefa: 'Comparar: A e B' });
  // Tarefa com dois-pontos e sem modelo conhecido não vira modelo.
  assert.equal(modeloDoPasso({ rotulo: 'Delegando uma parte', detalhe: 'Leia: pasta A' }), null);
  assert.equal(modeloDoPasso({ rotulo: 'Lendo arquivos', detalhe: 'Haiku: x' }), null);
  assert.equal(modeloDoPasso({ rotulo: 'Delegando uma parte' }), null);
});

test('fraseDoPasso: "Perguntei ao <agente>" fica inteira e não conta como fonte', () => {
  assert.equal(fraseDoPasso('Perguntei ao Desenvolvedor'), 'Perguntei ao Desenvolvedor');
  assert.equal(fonteDoPasso('Perguntei ao Desenvolvedor'), null);
  assert.equal(fraseDoPasso('Perguntando a um agente'), 'Perguntando a um agente');
});

test('fraseDoPasso: as frases novas das ferramentas do Desenvolvedor aparecem como vieram, não como "Trabalhando"', () => {
  for (const f of ['Seguindo um procedimento', 'Lendo a saída de um comando', 'Acompanhando um comando', 'Parando um comando', 'Montando o plano', 'Perguntando a você']) assert.equal(fraseDoPasso(f), f);
  assert.equal(fonteDoPasso('Lendo a saída de um comando'), 'comandos');
});

test('fraseDoPasso: os passos do WhatsApp pessoal têm frase própria e a fonte WhatsApp', () => {
  for (const r of ['Olhando o seu WhatsApp', 'Mandando a mensagem no WhatsApp']) {
    assert.equal(fraseDoPasso(r), r);
    assert.equal(fonteDoPasso(r), 'WhatsApp');
    assert.deepEqual(passoNaLista({ rotulo: r, ok: true }), { rotulo: r, ok: true });
  }
});
