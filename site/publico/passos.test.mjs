import test from 'node:test';
import assert from 'node:assert/strict';
import { PULOU_PARA_O_MEIO, abertoAoVivo, ancoraDaAprovacao, aprovacaoValida, comDecisao, decisaoDoPasso, duracao, falhou, juntar, MAX_TEXTO, novoPassos, passoParaGravar, situacaoDaAprovacao } from './passos.mjs';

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

test('juntar: `parcial` guarda o acumulado (troca, não soma) e sai quando o texto vira definitivo ou passo; o fim não o apaga', () => {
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
  assert.equal(e.parcial, 'Pronto'); // fica na tela até a resposta gravada entrar no lugar dele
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

// ---- o passo que espera o "sim" não é falha (21 dez 2026) ----
// O 1º turno do gateway como o arquivo de passos gravou (nomes e ids inventados): a busca de ferramenta errou duas vezes e
// acertou, e o envio foi barrado esperando o sim, com o tool_call em volta.
const PEDIDO = '0123456789abcdef';
const pedido = (extra = {}) => ({ tipo: 'aprovacao', id: PEDIDO, titulo: 'Você quer mandar esta mensagem?', onde: 'WhatsApp', detalhes: [], criado: 1000, expira: 1000 + 30 * 60_000, estado: 'pendente', ...extra });
const busca = (id, ok, saida) => [{ tipo: 'passo', fase: 'inicio', id, tool: 'tool_search', rotulo: 'Procurando a ferramenta' }, { tipo: 'passo', fase: 'fim', id, tool: 'tool_search', rotulo: 'Procurando a ferramenta', ok, ms: 20, ...(saida && { saida }) }];
const ENVIO = 'whatsapp_pessoa-x__acao_enviar_mensagem';
function turnoDoGateway({ comSim = true, comPasso = true } = {}) {
  return [
    { tipo: 'inicio', t: 1000 },
    ...busca('b1', true), ...busca('b2', false, '{"error":"set limit on each batch query"}'), ...busca('b3', false, '{"error":"at most 50"}'), ...busca('b4', true),
    { tipo: 'passo', fase: 'inicio', id: 'env1', tool: 'tool_call', rotulo: 'Mandando a mensagem no WhatsApp' },
    { tipo: 'passo', fase: 'inicio', id: 'dentro1', tool: ENVIO, rotulo: 'Mandando a mensagem no WhatsApp' },
    pedido(comPasso ? { passo: 'dentro1' } : {}),
    { tipo: 'passo', fase: 'fim', id: 'dentro1', tool: ENVIO, rotulo: 'Mandando a mensagem no WhatsApp', ok: false, ms: 92, saida: '', ...(comSim && { sim: PEDIDO }) },
    { tipo: 'passo', fase: 'fim', id: 'env1', tool: 'tool_call', rotulo: 'Mandando a mensagem no WhatsApp', ok: false, ms: 124, saida: '', ...(comSim && { sim: PEDIDO }) },
    { tipo: 'fim', ok: true },
  ];
}
const tools = (passos) => passos.filter(p => !p.texto);

test('gateway: o envio barrado esperando o sim liga ao pedido e não conta como falha; o envelope não aparece', () => {
  const e = juntar(novoPassos(), turnoDoGateway());
  const lista = tools(e.passos);
  assert.deepEqual(lista.map(p => [p.rotulo, p.ok]), [['Procurando a ferramenta', true], ['Mandando a mensagem no WhatsApp', false]], 'as quatro buscas viram uma, boa; o tool_call sai');
  const envio = lista[1];
  assert.deepEqual([envio.sim, envio.barrado], [PEDIDO, true]);
  const decididos = comDecisao(e.passos, e.aprovacoes, 2000);
  assert.deepEqual(decididos.find(p => p.sim)?.decisao, { estado: 'esperando', texto: 'esperando seu sim' });
  assert.equal(decididos.filter(falhou).length, 0, 'nada falhou de verdade');
  assert.equal(e.passos.find(p => p.rotulo === 'Procurando a ferramenta').saida, undefined, 'o erro da busca corrigida não fica na saída');
});

test('gateway antigo (sem `passo` no pedido nem `sim` no fim): o pedido liga à chamada aberta', () => {
  const e = juntar(novoPassos(), turnoDoGateway({ comSim: false, comPasso: false }));
  const envio = tools(e.passos).find(p => p.rotulo.startsWith('Mandando'));
  assert.equal(envio.sim, PEDIDO);
  assert.equal(decisaoDoPasso(envio, e.aprovacoes, 2000).estado, 'esperando');
});

test('decisaoDoPasso: o que o passo segurado mostra em cada estado do pedido, nos dois motores', () => {
  const a = (estado, extra = {}) => [aprovacaoValida(pedido({ estado, ...extra }))];
  const gateway = { rotulo: 'x', ok: false, sim: PEDIDO, barrado: true }, claudeCode = { rotulo: 'x', ok: false, sim: PEDIDO };
  const estado = (p, lista, agora = 2000) => decisaoDoPasso(p, lista, agora)?.estado ?? null;
  assert.equal(estado(gateway, a('pendente')), 'esperando');
  assert.equal(estado(gateway, a('pendente'), 1000 + 31 * 60_000), 'expirado', 'pendente vencido');
  assert.equal(estado(gateway, a('recusado')), 'recusado');
  assert.equal(estado(gateway, a('expirado')), 'expirado');
  assert.equal(estado(gateway, a('aceito')), 'aceito', 'no gateway a ação roda no turno seguinte');
  assert.equal(estado(gateway, a('usado')), 'aceito');
  assert.equal(estado(gateway, []), 'pediu', 'sem o pedido na mensagem');
  // Claude Code: o hook segura a chamada rodando; recusado volta erro, mas não é falha. Aceito e deu erro, é falha.
  assert.equal(estado({ ...claudeCode, ok: undefined }, a('pendente')), 'esperando');
  assert.equal(estado(claudeCode, a('recusado')), 'recusado');
  assert.equal(estado(claudeCode, a('aceito')), null);
  assert.equal(estado({ ...claudeCode, ok: true }, a('aceito')), null, 'deu certo: passo comum');
  assert.equal(estado({ rotulo: 'x', ok: false }, a('pendente')), null, 'sem pedido: passo comum');
  assert.equal(falhou(comDecisao([claudeCode], a('aceito'))[0]), true);
  assert.equal(falhou(comDecisao([claudeCode], a('recusado'))[0]), false);
});

test('Claude Code: o pedido com o id da chamada liga mesmo se chegar antes do início dela; recusado não é falha', () => {
  const e = juntar(novoPassos(), [
    { tipo: 'inicio', t: 1000 },
    pedido({ passo: 'toolu_x1' }),
    { tipo: 'passo', fase: 'inicio', id: 'toolu_x1', rotulo: 'Mandando o e-mail' },
  ]);
  assert.equal(e.passos[0].sim, PEDIDO);
  assert.equal(decisaoDoPasso(e.passos[0], e.aprovacoes, 2000).estado, 'esperando', 'rodando, esperando o sim');
  juntar(e, [{ tipo: 'passo', fase: 'fim', id: 'toolu_x1', rotulo: 'Mandando o e-mail', ok: false, ms: 5000, saida: 'recusado' }]);
  assert.equal(e.passos[0].barrado, undefined);
  assert.equal(decisaoDoPasso(e.passos[0], [{ ...e.aprovacoes[0], estado: 'recusado' }], 2000).estado, 'recusado');
});

test('busca de ferramenta: a que falhou e não foi corrigida segue falha; outra ferramenta que falha não se junta', () => {
  const e = juntar(novoPassos(), [{ tipo: 'inicio' }, ...busca('b1', false, 'erro'), { tipo: 'passo', fase: 'inicio', id: 'r1', rotulo: 'Lendo arquivos' }, { tipo: 'passo', fase: 'fim', id: 'r1', rotulo: 'Lendo arquivos', ok: false, ms: 5 }, { tipo: 'passo', fase: 'inicio', id: 'r2', rotulo: 'Lendo arquivos' }, { tipo: 'passo', fase: 'fim', id: 'r2', rotulo: 'Lendo arquivos', ok: true, ms: 5 }]);
  assert.deepEqual(e.passos.map(p => [p.rotulo, p.ok]), [['Procurando a ferramenta', false], ['Lendo arquivos', false], ['Lendo arquivos', true]]);
  const f = juntar(novoPassos(), [{ tipo: 'inicio' }, ...busca('b1', false, 'erro'), ...busca('b2', false, 'erro 2')]);
  assert.deepEqual(f.passos.map(p => [p.rotulo, p.ok, p.ms]), [['Procurando a ferramenta', false, 40]], 'duas erradas seguidas: uma linha, ainda falha');
});

test('passoParaGravar: o passo segurado guarda o id do pedido e se foi barrado; id torto não entra', () => {
  assert.deepEqual(passoParaGravar({ rotulo: 'x', ms: 90, ok: false, sim: PEDIDO, barrado: true }), { rotulo: 'x', ms: 90, ok: false, sim: PEDIDO, barrado: true });
  assert.deepEqual(passoParaGravar({ rotulo: 'x', ms: 90, ok: false, sim: PEDIDO }), { rotulo: 'x', ms: 90, ok: false, sim: PEDIDO });
  assert.deepEqual(passoParaGravar({ rotulo: 'x', ms: 90, ok: false, sim: '../x', barrado: true }), { rotulo: 'x', ms: 90, ok: false });
});

test('juntar: a fala inteira que veio com a leitura vale mais que o texto ao vivo, que pode ter perdido o fim', () => {
  const e = novoPassos();
  juntar(e, [{ tipo: 'inicio' }, { tipo: 'parcial', texto: 'viajar e construir' }, { tipo: 'lida', id: 'm1', texto: 'viajar e construir melhor.' }]);
  assert.deepEqual(e.cortes, [{ id: 'm1', n: 0, parcial: 'viajar e construir melhor.' }]);
  assert.equal(e.parcial, '');
  juntar(e, [{ tipo: 'parcial', texto: 'viajar e construir melhor.' }]);
  assert.equal(e.parcial, '', 'a inteira, repetida na leitura seguinte, não volta embaixo da mensagem');
});

test('juntar: a mensagem do meio lida vira corte, com os passos até ali e o texto que ele tinha escrito; o parcial repetido não volta', () => {
  const e = juntar(novoPassos(), [
    { tipo: 'inicio', t: 1 }, { tipo: 'passo', fase: 'inicio', id: 'a', rotulo: 'Lendo' }, { tipo: 'passo', fase: 'fim', id: 'a', rotulo: 'Lendo', ms: 5 },
    { tipo: 'parcial', texto: 'Oi.' }, { tipo: 'lida', id: 'm1' }, { tipo: 'lida', id: 'm1' }, { tipo: 'parcial', texto: 'Oi.' },
  ]);
  assert.deepEqual(e.cortes, [{ id: 'm1', n: 1, parcial: 'Oi.' }]);
  assert.equal(e.parcial, '', 'o que ele escreveu foi para o bloco de antes');
  juntar(e, [{ tipo: 'parcial', texto: 'Banana' }]);
  assert.equal(e.parcial, 'Banana');
  juntar(e, [{ tipo: 'inicio', t: 2 }]);
  assert.deepEqual(e.cortes, [], 'turno novo começa sem cortes');
});

test('juntar: a ferramenta que o gateway pulou para pôr a mensagem do meio no turno some, e o corte depois dela volta uma posição', () => {
  const e = novoPassos();
  juntar(e, [{ tipo: 'inicio' }, { tipo: 'passo', fase: 'inicio', id: 'a', rotulo: 'Lendo arquivos', detalhe: 'SOUL.md' }, { tipo: 'passo', fase: 'fim', id: 'a', ok: true, saida: '# SOUL' },
    { tipo: 'passo', fase: 'inicio', id: 'b', rotulo: 'Lendo arquivos', detalhe: 'RULES.md' }, { tipo: 'lida', id: 'm1' }]);
  assert.deepEqual(e.cortes.map(c => [c.id, c.n]), [['m1', 2]]);
  juntar(e, [{ tipo: 'passo', fase: 'fim', id: 'b', ok: true, saida: PULOU_PARA_O_MEIO }, { tipo: 'passo', fase: 'fim', id: 'b', ok: true, saida: PULOU_PARA_O_MEIO },
    { tipo: 'texto', texto: 'Li 1 de 7.' }, { tipo: 'passo', fase: 'inicio', id: 'c', rotulo: 'Lendo arquivos', detalhe: 'RULES.md' }]);
  assert.deepEqual(e.passos.map(p => p.id), ['a', 'texto-1', 'c']);
  assert.deepEqual(e.cortes.map(c => [c.id, c.n]), [['m1', 1]], 'o corte fica logo depois do SOUL.md');
});

test('juntar: `mais` (o turno curto que responde à do meio) segue o mesmo bloco: o inicio dele não apaga passos nem cortes', () => {
  const e = novoPassos();
  juntar(e, [{ tipo: 'inicio' }, { tipo: 'passo', fase: 'inicio', id: 'a', rotulo: 'x' }, { tipo: 'lida', id: 'm1' }, { tipo: 'passo', fase: 'fim', id: 'a', ok: true }, { tipo: 'fim' }]);
  juntar(e, [{ tipo: 'mais' }, { tipo: 'inicio' }, { tipo: 'texto', texto: 'Li três.' }]);
  assert.deepEqual(e.passos.map(p => p.id), ['a', 'texto-1']);
  assert.deepEqual(e.cortes.map(c => c.id), ['m1']);
  assert.equal(e.fim, false);
});

test('juntar: a continuação que só diz "(nada a fazer)" não aparece nem enquanto chega', () => {
  const e = novoPassos();
  juntar(e, [{ tipo: 'inicio' }, { tipo: 'parcial', texto: '(nada' }]);
  assert.equal(e.parcial, '');
  juntar(e, [{ tipo: 'parcial', texto: '**(nada a fazer).**' }]);
  assert.equal(e.parcial, '');
  juntar(e, [{ tipo: 'parcial', texto: 'Li os sete.' }]);
  assert.equal(e.parcial, 'Li os sete.');
});
