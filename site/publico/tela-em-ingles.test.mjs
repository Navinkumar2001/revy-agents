// A tela com o <html lang="en-US">: o que o servidor grava em português (a chave da resposta, o rótulo da opção) sai em inglês
// só no desenho, e o que volta para o servidor é o texto como foi gravado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

globalThis.document = { documentElement: { lang: 'en-US' } };
// No navegador os dicionários vêm de /idiomas/…; aqui, da pasta ao lado.
registerHooks({ resolve: (s, c, proximo) => proximo(s.startsWith('/idiomas/') ? new URL(`.${s}`, import.meta.url).href : s, c) });

const { resumoDaConta } = await import('./claude-contas.js');
const { bolinha } = await import('./claude-code.mjs');
const { opcoesDaPergunta } = await import('./esteira-conversa.mjs');
const { perguntaCurta } = await import('./tarefa-forma.mjs');
const { marcosDaConversa } = await import('./chat-tarefas.mjs');
const { comNotas, txPergunta } = await import('./idioma.mjs');
const { MANTER, DESFAZER, PERGUNTA_DESFAZER, PERGUNTA_DO_REPO } = await import('../../ops/esteira/esteira.mjs');
const { PERGUNTA_CRIAR, PERGUNTA_JA_EXISTE, opcaoDeCriar } = await import('../../ops/esteira/repo-novo.mjs');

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
