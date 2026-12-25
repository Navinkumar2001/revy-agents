// A tela com o <html lang="en-US">: o que o servidor grava em português (a chave da resposta, o rótulo da opção) sai em inglês
// só no desenho, e o que volta para o servidor é o texto como foi gravado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

globalThis.document = { documentElement: { lang: 'en-US', dataset: {} } };
// No navegador os dicionários vêm de /idiomas/…; aqui, da pasta ao lado.
registerHooks({ resolve: (s, c, proximo) => proximo(s.startsWith('/idiomas/') ? new URL(`.${s}`, import.meta.url).href : s === '/galaxia.mjs' ? new URL('./galaxia.mjs', import.meta.url).href : s, c) });

const { resumoDaConta } = await import('./claude-contas.js');
const { bolinha } = await import('./claude-code.mjs');
const { linhaDeGasto, opcoesDaPergunta } = await import('./esteira-conversa.mjs');
const { perguntaCurta, tokensDaTarefa } = await import('./tarefa-forma.mjs');
const { marcosDaConversa } = await import('./chat-tarefas.mjs');
const { comNotas, txDado, txPergunta } = await import('./idioma.mjs');
const { dinheiro, listaEmTexto, paraEditar, tamanho } = await import('./numeros.mjs');
const { mil, usd } = await import('./contexto.mjs');
const { milhares, montarTrace, tempoCurto, tokensDaChamada } = await import('./trace.mjs');
const { duracao } = await import('./passos.mjs');
const { fraseViva } = await import('./bloco-trabalho.mjs');
const { dolar } = await import('./modelos-ui.js');
const { MANTER, DESFAZER, PERGUNTA_DESFAZER, PERGUNTA_DO_REPO } = await import('../../ops/esteira/esteira.mjs');
const { PERGUNTA_CRIAR, PERGUNTA_JA_EXISTE, opcaoDeCriar } = await import('../../ops/esteira/repo-novo.mjs');

test('números, dinheiro e tamanho saem no formato inglês em toda tela', () => {
  assert.deepEqual([420, 8900, 36_400].map(tempoCurto), ['420 ms', '8.9s', '36s']);
  assert.deepEqual([940, 12_440, 158_100, 1_234_567].map(milhares), ['940', '12.4k', '158k', '1.2M']);
  assert.deepEqual([dinheiro(0.25), dinheiro(1234.5), usd(0.0042), dolar(0.0042)], ['US$ 0.25', 'US$ 1,234.50', 'US$ 0.0042', 'US$ 0.004']);
  assert.deepEqual([tamanho(1_572_864), duracao(1500), paraEditar(2.5), mil(1500), mil(42_000)], ['1.5 MB', '1.5 s', '2.5', '1.5k', '42k']);
  assert.equal(listaEmTexto(['Ana', 'Bia', 'Caio']), 'Ana, Bia, and Caio');
  assert.deepEqual(tokensDaTarefa({ entrada: 1_300_000, cacheLido: 40_000, cacheEscrito: 0, saida: 0 }), { novos: '1.3M', relidos: '40k' });
  assert.match(linhaDeGasto({ ms: 60_000, entrada: 1_300_000, cacheLido: 0, cacheEscrito: 0, saida: 0 }, { tecnico: true }), / · 1\.3M tokens/);
  assert.equal(tokensDaChamada({ entrada: 40, cacheLido: 15_000, cacheEscrito: 200, saida: 12 }), '15.2k input (15k from cache), 12 output');
});

test('as datas da fila de propostas e da lista de conversas saem na ordem do inglês', async () => {
  const { horaCurta } = await import('./equipe-lista.mjs');
  assert.equal(horaCurta(new Date(2026, 11, 6, 9, 0), new Date(2026, 11, 25, 12, 0)), '12/06');
  const { dataCurta, quando } = await import('../../ops/comum/fila-modelo.mjs');
  assert.equal(dataCurta('2026-12-25'), '12/25/2026');
  assert.match(quando('2026-12-25T15:00:00Z'), /^12\/25\/26, \d{1,2}:00\s[AP]M$/);
});

test('ferramenta que o painel não conhece: "Working", sem o nome dela, enquanto roda e no Trace', () => {
  for (const detalhe of ['mcp__lojinha__empacotar_pedido · order 12', 'CarimbarNota']) {
    assert.deepEqual(fraseViva([{ rotulo: 'Trabalhando', detalhe }]), { frase: 'Working…', detalhe: '' });
    const [l] = montarTrace({ passos: [{ rotulo: 'Trabalhando', detalhe, ms: 900, ok: true, ini: 0 }] }).linhas;
    assert.deepEqual([txDado(l.rotulo), l.detalhe], ['Working', '']);
  }
});

test('contas do Claude: a conta com login diz "signed in"', () => {
  assert.equal(resumoDaConta({ nome: 'pessoal', estado: 'logado' }).estado, 'signed in');
  assert.equal(bolinha({ estado: 'logado' }).rotulo, 'signed in');
});

test('a pergunta do painel sai em inglês, e o valor da opção continua o que foi gravado', () => {
  assert.equal(txPergunta(PERGUNTA_DO_REPO), 'Which repo is this request for?');
  for (const p of [PERGUNTA_DESFAZER, PERGUNTA_CRIAR('ana/loja'), PERGUNTA_JA_EXISTE('ana/loja')]) assert.notEqual(txPergunta(p), p);
  const [criar, repo] = opcoesDaPergunta({ options: [{ label: opcaoDeCriar('ana/loja'), description: 'Ou escreva outro nome.' }, { label: 'ana/site' }] });
  assert.deepEqual([criar.valor, criar.rotulo, criar.descricao], ['Criar o repo privado ana/loja', 'Create the private repo ana/loja', 'Or type another name.']);
  assert.deepEqual([repo.valor, repo.rotulo], ['ana/site', 'ana/site']);
  const curta = perguntaCurta({ tipo: 'responder', pergunta: { perguntas: [{ question: PERGUNTA_DESFAZER, options: [{ label: MANTER }, { label: DESFAZER }] }] } });
  assert.deepEqual(curta.opcoes.map((o) => [o.valor, o.rotulo]), [[MANTER, 'Keep what I did'], [DESFAZER, 'Undo it']]);
  assert.match(curta.pergunta, /^The reviewer wants to undo/);
});

test('a pergunta que o agente escreveu fica como ele a escreveu, mesmo parecida com um passo do painel', () => {
  for (const p of ['Abrir a loja', 'Lendo o arquivo', 'Onde fica o botão?']) assert.equal(txPergunta(p), p);
});

test('a resposta que vira marco na conversa também sai em inglês', () => {
  const [m] = marcosDaConversa([{ id: 'd', tipo: 'duvida', fechado: '2026-12-23T10:00:00Z', respostas: { [PERGUNTA_DO_REPO]: opcaoDeCriar('ana/loja') } }]);
  assert.match(m.texto, /"Create the private repo ana\/loja"/);
});

test('a nota que o painel junta à resposta sai em inglês; o resto da fala, não', () => {
  assert.equal(comNotas('Li o arquivo.\n\n_Parado a pedido._'), 'Li o arquivo.\n\n_Stopped at your request._');
  assert.match(comNotas('_Parado a pedido. O que já estava feito ficou salvo num commit na branch `x/y`; a próxima mensagem continua dali e junta tudo._'), /saved in a commit on branch `x\/y`/);
  assert.equal(comNotas('Parado a pedido do cliente.'), 'Parado a pedido do cliente.');
});

test('o pedido inteiro: as marcas do painel saem em inglês; o que a pessoa escreveu, citado, não', async () => {
  const { comMarcas } = await import('./idioma.mjs');
  const { MARCA_DA_FALA, MARCA_DO_TITULO } = await import('../servidor/tarefas-do-chat.mjs');
  for (const m of [MARCA_DO_TITULO(true), MARCA_DO_TITULO(false), MARCA_DA_FALA(true), MARCA_DA_FALA(false)]) assert.doesNotMatch(comMarcas(m), /título|mensagem|pedido/, m);
  const texto = `Remove item\n\n${MARCA_DO_TITULO(true)}\nIn the cart\n\n${MARCA_DA_FALA(false)}\n> remove it\n> ${MARCA_DA_FALA(false)}`;
  assert.equal(comMarcas(texto), `Remove item\n\n[The title above and this summary come from the chat, in its own words. If they don't match the message below, the message counts.]\nIn the cart\n\n[The owner's message, as they wrote it:]\n> remove it\n> ${MARCA_DA_FALA(false)}`);
});
