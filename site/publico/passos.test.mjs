import test from 'node:test';
import assert from 'node:assert/strict';
import { abertoAoVivo, ancoraDaAprovacao, aprovacaoValida, duracao, juntar, MAX_TEXTO, novoPassos, passoParaGravar, situacaoDaAprovacao } from './passos.mjs';

test('juntar: início e fim por id', () => {
  const e = novoPassos();
  juntar(e, [{ tipo: 'inicio' }, { tipo: 'passo', fase: 'inicio', id: 'a', rotulo: 'Lendo documentos' }]);
  juntar(e, [{ tipo: 'passo', fase: 'inicio', id: 'a', rotulo: 'Lendo documentos' }, { tipo: 'passo', fase: 'fim', id: 'a', rotulo: 'Lendo documentos', ms: 1500, ok: true }, { tipo: 'passo', fase: 'inicio', id: 'b', rotulo: 'Gerando o arquivo' }]);
  assert.deepEqual(e.passos.map(p => [p.id, p.ok, p.ms]), [['a', true, 1500], ['b', undefined, null]]);
  juntar(e, [{ tipo: 'passo', fase: 'fim', id: 'b', ms: 20, ok: false }, { tipo: 'pensamento', texto: 'x' }, { tipo: 'fim', ok: true }]);
  assert.equal(e.passos[1].ok, false); assert.equal(e.pensamento, 'x'); assert.equal(e.fim, true);
});

test('juntar: o detalhe do fim vence o do início ("3 partes" vira "2 de 3 partes voltaram"); fim sem detalhe não apaga', () => {
  const e = novoPassos();
  juntar(e, [{ tipo: 'inicio' }, { tipo: 'passo', fase: 'inicio', id: 'w', rotulo: 'Esperando as partes', detalhe: '3 partes' }, { tipo: 'passo', fase: 'inicio', id: 'b', rotulo: 'Rodando um comando', detalhe: 'ls' }]);
  juntar(e, [{ tipo: 'passo', fase: 'fim', id: 'w', rotulo: 'Esperando as partes', detalhe: '2 de 3 partes voltaram', ms: 9000, ok: true }, { tipo: 'passo', fase: 'fim', id: 'b', ms: 5, ok: true }]);
  assert.deepEqual(e.passos.map(p => p.detalhe), ['2 de 3 partes voltaram', 'ls']);
  juntar(e, [{ tipo: 'passo', fase: 'fim', id: 'z', rotulo: 'Esperando as partes', detalhe: '1 de 1 parte voltou', ms: 5, ok: true }]);
  assert.equal(e.passos.at(-1).detalhe, '1 de 1 parte voltou');
});

test('juntar: procurar e descrever viram um passo só; tool_call sai quando a tool de dentro aparece', () => {
  const e = novoPassos();
  const ev = [{ tipo: 'inicio' },
    { tipo: 'passo', fase: 'inicio', id: 's', tool: 'tool_search', rotulo: 'Procurando a ferramenta' }, { tipo: 'passo', fase: 'fim', id: 's', tool: 'tool_search', rotulo: 'Procurando a ferramenta', ms: 20, ok: true },
    { tipo: 'passo', fase: 'inicio', id: 'd', tool: 'tool_describe', rotulo: 'Procurando a ferramenta' }, { tipo: 'passo', fase: 'fim', id: 'd', tool: 'tool_describe', rotulo: 'Procurando a ferramenta', ms: 30, ok: true },
    { tipo: 'passo', fase: 'inicio', id: 'c', tool: 'tool_call', rotulo: 'Mandando o e-mail' }];
  juntar(e, ev);
  assert.deepEqual(e.passos.map(p => [p.rotulo, p.ok, p.ms]), [['Procurando a ferramenta', true, 50], ['Mandando o e-mail', undefined, null]]);
  const dentro = [{ tipo: 'passo', fase: 'inicio', id: 'g', tool: 'composio__GMAIL_SEND_EMAIL', rotulo: 'Mandando o e-mail' }, { tipo: 'passo', fase: 'fim', id: 'g', tool: 'composio__GMAIL_SEND_EMAIL', rotulo: 'Mandando o e-mail', ms: 1700, ok: true },
    { tipo: 'passo', fase: 'fim', id: 'c', tool: 'tool_call', rotulo: 'Mandando o e-mail', ms: 1750, ok: true }];
  juntar(e, dentro);
  juntar(e, [...ev.slice(1), ...dentro]); // o painel recebe eventos repetidos
  assert.deepEqual(e.passos.map(p => [p.rotulo, p.ok, p.ms]), [['Procurando a ferramenta', true, 50], ['Mandando o e-mail', true, 1700]]);
});

test('juntar: tool_call que falha sem tool de dentro fica na lista', () => {
  const e = juntar(novoPassos(), [{ tipo: 'inicio' }, { tipo: 'passo', fase: 'inicio', id: 'c', tool: 'tool_call', rotulo: 'Usando tool_call' }, { tipo: 'passo', fase: 'fim', id: 'c', tool: 'tool_call', rotulo: 'Usando tool_call', ms: 5, ok: false }]);
  assert.deepEqual(e.passos.map(p => [p.rotulo, p.ok]), [['Usando tool_call', false]]);
});

test('juntar: em paralelo, a tool de dentro tira o envelope dela, e o que falhou sozinho fica', () => {
  const e = juntar(novoPassos(), [{ tipo: 'inicio' },
    { tipo: 'passo', fase: 'inicio', id: 'c1', tool: 'tool_call', rotulo: 'Usando nada' },
    { tipo: 'passo', fase: 'inicio', id: 'c2', tool: 'tool_call', rotulo: 'Consultando o github' },
    { tipo: 'passo', fase: 'inicio', id: 't', tool: 'github__listar', rotulo: 'Consultando o github' },
    { tipo: 'passo', fase: 'fim', id: 'c1', tool: 'tool_call', rotulo: 'Usando nada', ms: 5, ok: false },
    { tipo: 'passo', fase: 'fim', id: 't', tool: 'github__listar', rotulo: 'Consultando o github', ms: 500, ok: true },
    { tipo: 'passo', fase: 'fim', id: 'c2', tool: 'tool_call', rotulo: 'Consultando o github', ms: 520, ok: true }]);
  assert.deepEqual(e.passos.map(p => [p.rotulo, p.ok]), [['Usando nada', false], ['Consultando o github', true]]);
});

test('juntar: skill lida vira "Usando a skill <nome>"', () => {
  const e = novoPassos();
  juntar(e, [{ tipo: 'inicio' }, { tipo: 'passo', fase: 'inicio', id: 'a', rotulo: 'Lendo documentos', skill: 'fonte' }]);
  assert.equal(e.passos[0].rotulo, 'Usando a skill fonte');
});

test('juntar: com o título da skill, o passo diz o título e guarda o slug à parte; sem título conhecido fica o slug', () => {
  const titulos = { 'relatorio-semanal': 'Relatório da semana' }, e = novoPassos();
  juntar(e, [{ tipo: 'inicio' }, { tipo: 'passo', fase: 'inicio', id: 'a', skill: 'relatorio-semanal' }], titulos);
  assert.equal(e.passos[0].rotulo, 'Usando a skill Relatório da semana');
  assert.equal(e.passos[0].skill, 'relatorio-semanal');
  juntar(e, [{ tipo: 'passo', fase: 'fim', id: 'a', skill: 'relatorio-semanal', ms: 1200, ok: true }, { tipo: 'passo', fase: 'fim', id: 'b', skill: 'sem-titulo', ok: true }], titulos);
  assert.equal(e.passos[0].rotulo, 'Usando a skill Relatório da semana');
  assert.deepEqual([e.passos[1].rotulo, e.passos[1].skill], ['Usando a skill sem-titulo', 'sem-titulo']);
});

test('juntar: um novo turno zera o anterior; fim sem início vira passo pronto', () => {
  const e = novoPassos();
  juntar(e, [{ tipo: 'pensamento', texto: 'velho' }, { tipo: 'inicio' }, { tipo: 'passo', fase: 'fim', id: 'z', rotulo: 'R', ms: 5, ok: true }]);
  assert.equal(e.pensamento, ''); assert.equal(e.passos.length, 1);
});

test('duração legível', () => {
  assert.equal(duracao(null), ''); assert.equal(duracao(340), '340 ms'); assert.equal(duracao(1500), '1,5 s');
});

test('juntar: pedido de aprovação entra uma vez por id, o último vence, e lixo fica de fora', () => {
  const e = novoPassos(), base = { tipo: 'aprovacao', id: '0123456789abcdef', titulo: 'Clicar em "Enviar"', onde: 'Navegador · seu Chrome', detalhes: [['Para', 'x@y'], ['ruim'], [1, 2]], expira: 1000, estado: 'pendente' };
  juntar(e, [{ tipo: 'inicio' }, base, { ...base, estado: 'aceito', decidido: 500 }, { tipo: 'aprovacao', id: '../x', titulo: 't', expira: 1 }, { tipo: 'aprovacao', id: 'fedcba9876543210', expira: 1 }]);
  assert.deepEqual(e.aprovacoes, [{ id: '0123456789abcdef', titulo: 'Clicar em "Enviar"', onde: 'Navegador · seu Chrome', detalhes: [['Para', 'x@y']], expira: 1000, estado: 'aceito', decidido: 500 }]);
  assert.equal(aprovacaoValida({ ...base, estado: 'hackeado' }).estado, 'pendente');
  juntar(e, [{ tipo: 'inicio' }]);
  assert.deepEqual(e.aprovacoes, []);
});

test('situação do cartão: contagem, aceito com hora, recusado e expirado', () => {
  const a = { expira: 10 * 60_000, estado: 'pendente', decidido: null };
  assert.deepEqual(situacaoDaAprovacao(a, 10 * 60_000 - 61_000), { pendente: true, texto: 'expira em 1:01' });
  assert.deepEqual(situacaoDaAprovacao(a, 10 * 60_000), { pendente: false, texto: 'Expirou, não foi feito' });
  assert.match(situacaoDaAprovacao({ ...a, estado: 'usado', decidido: Date.UTC(2026, 9, 19, 0, 14) }, 0).texto, /^Aceito às \d\d:14$/);
  assert.equal(situacaoDaAprovacao({ ...a, estado: 'recusado' }, 0).texto, 'Recusado');
});

test('âncora do cartão do zap: depois da fala do agente que veio após o pedido', () => {
  const msgs = [{ role: 'user', quando: 100 }, { role: 'assistant', quando: 200 }, { role: 'user', quando: 300 }, { role: 'assistant', quando: 400 }];
  assert.equal(ancoraDaAprovacao(msgs, 150), 1);
  assert.equal(ancoraDaAprovacao(msgs, 200), 1);
  assert.equal(ancoraDaAprovacao(msgs, 250), 3);
  assert.equal(ancoraDaAprovacao(msgs, 50), 1);
});

test('âncora do cartão do zap: sem fala depois, vai depois da última anterior; sem horário, no fim', () => {
  const msgs = [{ role: 'user', quando: 100 }, { role: 'assistant', quando: 200 }, { role: 'user', quando: 300 }];
  assert.equal(ancoraDaAprovacao(msgs, 350), 2);
  assert.equal(ancoraDaAprovacao([{ role: 'user', quando: 500 }], 100), -1);
  assert.equal(ancoraDaAprovacao([{ role: 'user' }, { role: 'assistant' }], 100), -1);
  assert.equal(ancoraDaAprovacao(msgs, undefined), -1);
  assert.equal(ancoraDaAprovacao([], 100), -1);
});

test('juntar: prints de acompanhamento em ordem, sem repetir, só no formato, e o início do turno limpa', () => {
  const e = novoPassos();
  juntar(e, [{ tipo: 'print', nome: 'prints/print-1.png' }, { tipo: 'print', nome: 'prints/print-1.png' }, { tipo: 'print', nome: '../x.png' }, { tipo: 'print', nome: 'prints/print-2.jpeg' }]);
  assert.deepEqual(e.prints, ['prints/print-1.png', 'prints/print-2.jpeg']);
  juntar(e, [{ tipo: 'inicio' }]);
  assert.deepEqual(e.prints, []);
});

test('juntar: texto entre passos fica na ordem', () => {
  const e = novoPassos();
  juntar(e, [{ tipo: 'inicio' },
    { tipo: 'passo', fase: 'inicio', id: 'a', rotulo: 'Lendo x' }, { tipo: 'passo', fase: 'fim', id: 'a', rotulo: 'Lendo x', ms: 10, ok: true },
    { tipo: 'texto', texto: 'Achei o arquivo.' },
    { tipo: 'passo', fase: 'inicio', id: 'b', rotulo: 'Rodando: npm test' }, { tipo: 'passo', fase: 'fim', id: 'b', rotulo: 'Rodando: npm test', ms: 20, ok: true },
    { tipo: 'texto', texto: 'Passou.' }]);
  assert.deepEqual(e.passos.map(p => p.texto ?? p.rotulo), ['Lendo x', 'Achei o arquivo.', 'Rodando: npm test', 'Passou.']);
  assert.deepEqual(e.passos.filter(p => p.texto).map(p => p.id), ['texto-1', 'texto-3']);
});

test('juntar: detalhe e saída vão para o passo pelo id', () => {
  const e = novoPassos();
  juntar(e, [{ tipo: 'inicio' }, { tipo: 'passo', fase: 'inicio', id: 'a', tool: 'Bash', rotulo: 'Rodando: ls', detalhe: 'ls -la' },
    { tipo: 'passo', fase: 'fim', id: 'a', rotulo: 'Rodando: ls', ms: 5, ok: true, saida: 'total 0' }]);
  assert.equal(e.passos[0].detalhe, 'ls -la');
  assert.equal(e.passos[0].saida, 'total 0');
  assert.equal(e.passos.length, 1);
});

test('juntar: dois Bash seguidos com comandos diferentes não se juntam', () => {
  const e = novoPassos();
  juntar(e, [{ tipo: 'inicio' },
    { tipo: 'passo', fase: 'inicio', id: 'a', tool: 'Bash', rotulo: 'Rodando: ls' }, { tipo: 'passo', fase: 'fim', id: 'a', rotulo: 'Rodando: ls', ms: 5, ok: true },
    { tipo: 'passo', fase: 'inicio', id: 'b', tool: 'Bash', rotulo: 'Rodando: pwd' }, { tipo: 'passo', fase: 'fim', id: 'b', rotulo: 'Rodando: pwd', ms: 5, ok: true }]);
  assert.deepEqual(e.passos.map(p => p.rotulo), ['Rodando: ls', 'Rodando: pwd']);
});

test('abertoAoVivo: sem escolha da pessoa, nada abre sozinho', () => {
  const vazio = new Set();
  assert.equal(abertoAoVivo('a', 2, 2, vazio, vazio), false);
  assert.equal(abertoAoVivo('a', 1, 2, vazio, vazio), false);
  assert.equal(abertoAoVivo('a', 1, 2, new Set(['a']), vazio), true);
  assert.equal(abertoAoVivo('a', 2, 2, vazio, new Set(['a'])), false);
});

test('juntar: mesmo rótulo com detalhes diferentes não se junta', () => {
  const e = juntar(novoPassos(), [
    { tipo: 'passo', fase: 'inicio', id: 'a', rotulo: 'Rodando um comando', detalhe: 'ls' }, { tipo: 'passo', fase: 'fim', id: 'a', rotulo: 'Rodando um comando', detalhe: 'ls', ms: 5 },
    { tipo: 'passo', fase: 'inicio', id: 'b', rotulo: 'Rodando um comando', detalhe: 'pwd' }, { tipo: 'passo', fase: 'fim', id: 'b', rotulo: 'Rodando um comando', detalhe: 'pwd', ms: 5 }]);
  assert.deepEqual(e.passos.map(p => p.detalhe), ['ls', 'pwd']);
});

test("juntar: o caminho do pedido sobrevive só se for telegram, whatsapp ou claude-code", () => {
  const base = { tipo: 'aprovacao', id: '0123456789abcdef', titulo: 't', onde: 'Gmail', detalhes: [], expira: 1000, estado: 'pendente' };
  const caminhoDe = (caminho) => { const e = novoPassos(); juntar(e, [{ ...base, caminho }]); return e.aprovacoes[0].caminho; };
  assert.equal(caminhoDe('telegram'), 'telegram');
  assert.equal(caminhoDe('whatsapp'), 'whatsapp');
  assert.equal(caminhoDe('claude-code'), 'claude-code');
  assert.equal(caminhoDe('outro'), undefined);
});

test('juntar: etapa da esteira vira divisor; pergunta fica guardada e o início zera', () => {
  const e = juntar(novoPassos(), [{ tipo: 'inicio' }, { tipo: 'etapa', etapa: 'dev' }, { tipo: 'pergunta', id: 'q1', perguntas: [{ question: 'x' }] }]);
  assert.deepEqual(e.passos.map(p => [p.rotulo, p.ok, p.divisor]), [['Começou a etapa Fazer', true, true]]);
  assert.deepEqual(e.perguntas, [{ id: 'q1', perguntas: [{ question: 'x' }] }]);
  juntar(e, [{ tipo: 'inicio' }]);
  assert.deepEqual(e.perguntas, []);
});

test('juntar: comentário de terceiro vira item próprio, sem colar no texto do assistente, e não repete o id', () => {
  const c = { tipo: 'comentario', id: 'rc-1', autor: 'fulano', texto: 'conserte', url: 'https://github.com/a/b/pull/1#rc-1', local: 'a.mjs:9' };
  const e = juntar(novoPassos(), [{ tipo: 'texto', texto: 'oi' }, c, c, { tipo: 'texto', texto: 'tchau' }]);
  assert.deepEqual(e.passos.map(p => p.texto ?? p.comentario?.autor), ['oi', 'fulano', 'tchau']);
  assert.deepEqual(e.passos[1].comentario, { id: 'rc-1', autor: 'fulano', texto: 'conserte', url: c.url, local: 'a.mjs:9' });
});

test('juntar: a linha Anotei vem do fim do passo, só quando deu certo', () => {
  const e = novoPassos();
  juntar(e, [{ tipo: 'passo', fase: 'inicio', id: 'a', rotulo: 'Anotando uma preferência' }, { tipo: 'passo', fase: 'fim', id: 'a', ok: true, ms: 5, anotei: 'sem emoji' }]);
  assert.equal(e.passos[0].anotei, 'sem emoji');
  const f = novoPassos();
  juntar(f, [{ tipo: 'passo', fase: 'inicio', id: 'b', rotulo: 'Anotando uma preferência' }, { tipo: 'passo', fase: 'fim', id: 'b', ok: false, ms: 5, anotei: 'não vale' }]);
  assert.equal('anotei' in f.passos[0], false);
});

test('passoParaGravar: a saída vai ao banco só no passo de delegação, cortada em 4000', () => {
  const longa = 'x'.repeat(5000);
  assert.equal(passoParaGravar({ rotulo: 'Perguntei ao Desenvolvedor', ok: true, saida: longa }).saida.length, 4000);
  assert.equal(passoParaGravar({ rotulo: 'Perguntei ao Desenvolvedor', ok: true, saida: 'Está em revisão.' }).saida, 'Está em revisão.');
  assert.equal('saida' in passoParaGravar({ rotulo: 'Rodando um comando', ok: true, saida: 'ls' }), false);
  assert.equal('saida' in passoParaGravar({ rotulo: 'Não consegui perguntar ao Zé', ok: false, saida: 'recusa' }), false);
});

test('aprovacaoValida: a linha Mensagem vai inteira (até 2000), as outras seguem cortadas em 200', () => {
  const longa = 'b'.repeat(1800);
  const a = aprovacaoValida({ id: 'a'.repeat(16), titulo: 'Você quer mandar esta mensagem no WhatsApp?', expira: Date.now() + 60_000, detalhes: [['Para', 'Ana'], ['Mensagem', longa], ['Outra', longa]] });
  assert.equal(a.detalhes[1][1], longa);
  assert.equal(a.detalhes[2][1].length, 200);
});

test('juntar: `parcial` guarda o acumulado (troca, não soma) e sai quando o texto vira definitivo, passo ou fim', () => {
  const e = juntar(novoPassos(), [{ tipo: 'inicio' }, { tipo: 'parcial', texto: 'Olá' }, { tipo: 'parcial', texto: 'Olá, tudo' }]);
  assert.equal(e.parcial, 'Olá, tudo');
  assert.deepEqual(e.passos, []); // o parcial não é passo
  juntar(e, [{ tipo: 'modelo', fase: 'fim', id: 'modelo-1', ms: 5 }]);
  assert.equal(e.parcial, 'Olá, tudo'); // o fim da chamada não apaga: a resposta final ainda vem
  juntar(e, [{ tipo: 'texto', texto: 'Olá, tudo bem?' }]);
  assert.equal(e.parcial, '');
  juntar(e, [{ tipo: 'parcial', texto: 'Vou ler' }, { tipo: 'passo', fase: 'inicio', id: 'a', rotulo: 'Lendo' }]);
  assert.equal(e.parcial, '');
  juntar(e, [{ tipo: 'parcial', texto: 'Pronto' }, { tipo: 'fim' }]);
  assert.equal(e.parcial, '');
  juntar(e, [{ tipo: 'parcial', texto: 'resto' }, { tipo: 'inicio' }]);
  assert.equal(e.parcial, '');
});

test('juntar: `parcial` corta em MAX_TEXTO e ignora o que não é texto; novoPassos começa vazio', () => {
  assert.equal(novoPassos().parcial, '');
  const e = juntar(novoPassos(), [{ tipo: 'parcial', texto: 'x'.repeat(MAX_TEXTO + 50) }]);
  assert.equal(e.parcial.length, MAX_TEXTO);
  juntar(e, [{ tipo: 'parcial', texto: 42 }, { tipo: 'parcial' }]);
  assert.equal(e.parcial.length, MAX_TEXTO);
});

test('juntar: o raciocínio ao vivo do parcial entra depois dos já fechados e o `pensamento` do fim fica no lugar dele', () => {
  const e = novoPassos();
  juntar(e, [{ tipo: 'inicio' }, { tipo: 'pensamento', texto: 'Primeira volta.' }]);
  juntar(e, [{ tipo: 'parcial', texto: '', pensamento: 'Agora' }]);
  assert.equal(e.pensamento, 'Primeira volta.\n\nAgora');
  juntar(e, [{ tipo: 'parcial', texto: '', pensamento: 'Agora vejo o arquivo' }]);
  assert.equal(e.pensamento, 'Primeira volta.\n\nAgora vejo o arquivo', 'o vivo é o acumulado: troca, não soma');
  juntar(e, [{ tipo: 'parcial', texto: 'Li.' }]);
  assert.equal(e.parcial, 'Li.');
  assert.equal(e.pensamento, 'Primeira volta.\n\nAgora vejo o arquivo', 'parcial só de texto não mexe no raciocínio');
  juntar(e, [{ tipo: 'pensamento', texto: 'Agora vejo o arquivo e respondo.' }]);
  assert.equal(e.pensamento, 'Primeira volta.\n\nAgora vejo o arquivo e respondo.');
  assert.equal(e.pensamentoVivo, '');
  juntar(e, [{ tipo: 'inicio' }, { tipo: 'parcial', texto: '', pensamento: 'Turno novo' }]);
  assert.equal(e.pensamento, 'Turno novo', 'o turno seguinte começa do zero');
});
