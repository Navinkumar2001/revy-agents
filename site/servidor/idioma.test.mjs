import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import en from '../publico/idiomas/en.mjs';
import enDoAgente, { partes } from '../publico/idiomas/en-agente.mjs';
import EN_SERVIDOR from './idioma-en.mjs';
import { criarTxDado, traduzirCom, trocarTextosDoHtml } from '../publico/idioma.mjs';
import { FASES, LI, LINHAS, comecoDaRapida } from '../../ops/esteira/voz.mjs';
import { fraseDoLimite } from '../../ops/claude-code/fluxo.mjs';
import { DICA_LOGIN_APP } from '../../ops/claude-code/login.mjs';
import { CONECTE_PELO_APP, FALTA_CHAVE_PELO_APP } from '../../ops/agente/modelo.mjs';
import '../../desktop/paginas/textos.js'; // põe RevyTextos no globalThis
import { limiteEmIngles } from '../publico/idiomas/en-agente.mjs';
import { cookieDoIdioma, idiomaDoPedido, traduzirFrase, traduzirHtml, traduzirResposta } from './idioma.mjs';

const traduzDado = criarTxDado(enDoAgente, partes);
const PUBLICA = join(import.meta.dirname, '..', 'publico');
const buracos = (s) => [...s.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort().join();

test('a ordem do idioma: escolha da pessoa, cookie, instalação, português', () => {
  assert.equal(idiomaDoPedido({ pessoa: 'en', cookie: 'painel_idioma=pt', instalacao: 'pt' }), 'en');
  assert.equal(idiomaDoPedido({ cookie: 'a=1; painel_idioma=en', instalacao: 'pt' }), 'en');
  assert.equal(idiomaDoPedido({ cookie: 'x_painel_idioma=en', instalacao: 'pt' }), 'pt');
  assert.equal(idiomaDoPedido({ cookie: 'painel_idioma=xx', instalacao: 'en' }), 'en');
  assert.equal(idiomaDoPedido({}), 'pt');
  assert.match(cookieDoIdioma('en', true), /^painel_idioma=en;.*Secure$/);
});

test('cada tradução tem os mesmos valores e o mesmo espaço nas pontas do português', () => {
  for (const [pt, ingles] of Object.entries(en)) {
    assert.ok(ingles.trim(), pt);
    assert.equal(buracos(ingles), buracos(pt), pt);
    assert.equal(/^\s/.test(ingles), /^\s/.test(pt), pt);
    assert.equal(/\s$/.test(ingles), /\s$/.test(pt), pt);
  }
});

test('todo texto das páginas tem inglês', () => {
  const falta = [];
  for (const f of readdirSync(PUBLICA).filter((f) => f.endsWith('.html'))) trocarTextosDoHtml(readFileSync(join(PUBLICA, f), 'utf8'), (s) => { if (!Object.hasOwn(en, s)) falta.push(`${f}: ${s}`); return s; });
  assert.deepEqual(falta, []);
});

test('todo texto marcado no código do painel tem inglês', () => {
  const falta = [];
  for (const f of readdirSync(PUBLICA).filter((f) => /\.m?js$/.test(f) && !/\.test\.mjs$/.test(f) && f !== 'idioma.mjs')) {
    for (const m of readFileSync(join(PUBLICA, f), 'utf8').matchAll(/\btx\((['"])((?:\\.|(?!\1).)*)\1\)/g)) {
      const chave = m[2].replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c));
      if (!Object.hasOwn(en, chave)) falta.push(`${f}: ${chave}`);
    }
  }
  assert.deepEqual(falta, []);
});

test('card: a frase do agora e o motivo do modo saem em inglês; o motivo que o Grill escreveu passa como está', () => {
  const fonte = readFileSync(join(import.meta.dirname, '..', '..', 'ops', 'esteira', 'progresso.mjs'), 'utf8');
  const frases = [...[...fonte.matchAll(/\btx\("([^"]+)"\)/g)].map((m) => m[1]), ...[...fonte.matchAll(/\btx`([^`]+)`/g)].map((m) => { let i = 0; return m[1].replace(/\$\{[^}]+\}/g, () => `{${i++}}`); })];
  assert.ok(frases.length > 30);
  assert.deepEqual(frases.filter((f) => !Object.hasOwn(en, f)), []);
  const ver = (progresso, modo) => { const [c] = traduzirResposta('en', '/api/esteira/cards', { cards: [{ titulo: 'Na fila', progresso, modo }] }).cards; return [c.titulo, c.progresso.frase, c.modo.motivo]; };
  assert.deepEqual(ver({ frase: 'Escrevendo o código, parte 2 de 4' }, { nivel: 'cuidadosa', por: 'sensivel', motivo: 'Mexe em login e senha, permissões e banco' }), ['Na fila', 'Writing the code, part 2 of 4', 'Touches login and passwords, permissions and the database']);
  assert.equal(ver({ frase: 'Esperando o card 12 terminar: os dois mexem nos mesmos arquivos.' }, { nivel: 'normal', por: null, motivo: null })[1], 'Waiting for card 12 to finish: both change the same files.');
  assert.deepEqual(ver({ frase: 'Na fila' }, { nivel: 'rapida', por: 'dono', motivo: 'Você escolheu' }), ['Na fila', 'Queued', 'You chose it']);
  assert.equal(ver({ frase: 'Pronto' }, { nivel: 'normal', por: 'grill', motivo: 'Na fila' })[2], 'Na fila');
  assert.equal(traduzirResposta('en', '/api/esteira/cards', { cards: [{ progresso: null, modo: null }] }).cards[0].progresso, null);
});

test('traduzirCom: valores entram uma vez só, e texto da pessoa parecido com marca não vira valor', () => {
  assert.equal(traduzirCom({ 'Apagar {0}?': 'Delete {0}?' }, ['Apagar ', '?'], '{0} $& x'), 'Delete {0} $& x?');
  assert.equal(traduzirCom(null, ['Apagar ', '?'], 'x'), 'Apagar x?');
  assert.equal(traduzirCom({}, 'Sem tradução'), 'Sem tradução');
  assert.equal(traduzirCom({}, 'constructor'), 'constructor');
});

test('traduzirFrase acha a frase que já chegou com o valor dentro; o que não conhece passa como está', () => {
  assert.equal(traduzirFrase('en', 'Apagar Relatório da Ana?'), 'Delete Relatório da Ana?');
  assert.equal(traduzirFrase('en', 'zzz qualquer'), 'zzz qualquer');
  assert.equal(traduzirFrase('pt', 'Salvar'), 'Salvar');
});

test('traduzirHtml: troca texto e atributo que se lê, e deixa script, estilo, id e valor de campo', () => {
  const html = '<html lang="pt-BR"><script>const a = "Salvar";</script><button id="Salvar" title="Fechar" value="Salvar"> Salvar </button><!-- Salvar -->';
  assert.equal(traduzirHtml('en', html), '<html lang="en-US"><script>const a = "Salvar";</script><button id="Salvar" title="Close" value="Salvar"> Save </button><!-- Salvar -->');
  assert.equal(traduzirHtml('pt', html), html);
});

test('a resposta da API sai traduzida, e o dado da pessoa fica como está', () => {
  const r = traduzirResposta('en', '/api/estado', { erro: 'Página não encontrada.', itens: [{ detalhe: 'Ainda não foram ligadas.', nome: 'Rotina da Ana' }] });
  assert.deepEqual(r, { erro: 'Page not found.', itens: [{ detalhe: 'Not turned on yet.', nome: 'Rotina da Ana' }] });
  const card = { passos: [{ texto: 'Entrou na main.' }] };
  assert.deepEqual(traduzirResposta('en', '/api/esteira/x', card), card);
  assert.equal(traduzirResposta('pt', '/api/estado', card), card);
  // O motivo do card travado é frase do painel, com a falta da etapa dentro; o resto do card segue como está.
  const travado = { titulo: 'falta o qa.md', estado: 'travou', motivo: 'A etapa qa não fechou duas vezes: falta o qa.md.' };
  assert.deepEqual(traduzirResposta('en', '/api/esteira/cards', { cards: [travado] }), { cards: [{ ...travado, motivo: 'The qa stage failed to finish twice: qa.md is missing.' }] });
  const naFila = { estado: 'na-fila', motivo: 'limite da conta x' };
  assert.deepEqual(traduzirResposta('en', '/api/esteira/cards', { cards: [naFila] }), { cards: [naFila] });
});

test('o que o servidor grava na conversa tem inglês: todo nome de passo, fase e linha do card', () => {
  const falta = [], ve = (s) => { if (traduzDado(s) === s) falta.push(s); };
  const fonte = (f) => readFileSync(join(PUBLICA, '../../ops', f), 'utf8');
  for (const f of ['agente/passos.mjs', 'claude-code/fluxo.mjs']) for (const m of fonte(f).matchAll(/^\s+\[(?:\/|BRAIN|EH_|new RegExp).*, "([^"]+)"\],$/gm)) ve(m[1]);
  for (const f of ['Rodando', 'Lendo', 'Editando']) assert.equal(traduzDado(`${f} qualquer coisa do agente`), `${f} qualquer coisa do agente`);
  for (const t of Object.values(FASES)) ve(t);
  for (const t of Object.values(LINHAS)) if (typeof t === 'string') ve(t);
  for (const volta of [true, false]) for (const n of [1, 3]) for (const linha of ['testesFalharam', 'qaDevolveu', 'reviewDevolveu']) ve(linha === 'testesFalharam' ? LINHAS[linha](volta) : LINHAS[linha](n, volta));
  for (const t of [LINHAS.semPR('x/y'), LINHAS.semResposta(10, ['a', 'b']), LINHAS.sensivel('login'), LINHAS.unicoRepo('x/y'), 'Publicando agora, pedido do dono.', comecoDaRapida('Trocar o logo')]) ve(t);
  const agora = Date.parse('2026-12-14T15:00:00Z');
  for (const t of Object.values(LI)) if (typeof t === 'string') ve(t);
  for (const t of [LI.naFase(FASES.testes), LI.atrasDe('Outro card'), LI.noLimite(agora, agora), LI.noLimite(agora + 5 * 86400_000, agora), LI.travouComMotivo('x')]) ve(t);
  assert.deepEqual(falta, []);
  assert.equal(traduzDado('O teste achou 3 problemas. Voltei para arrumar.'), 'Testing found 3 problems. I went back to fix them.');
  assert.equal(traduzDado('Sobe às 14:10.'), 'Goes live at 14:10.');
  // O dia que o servidor escreveu em português troca de ordem dentro da frase traduzida; o texto da pessoa, não.
  assert.equal(traduzDado('Li. Bati o limite de uso. Volto em 25/12 às 14:10 e já te respondo.'), "Got it. I hit the usage limit. I'll be back on 12/25 at 14:10 and will answer you then.");
  assert.equal(traduzirFrase('en', 'Paradas desde 25/12, 11:15. Reinicie o Revy Agents.'), 'Stopped since 12/25, 11:15. Restart Revy Agents.');
  assert.equal(traduzirFrase('pt', 'Paradas desde 25/12, 11:15. Reinicie o Revy Agents.'), 'Paradas desde 25/12, 11:15. Reinicie o Revy Agents.');
  assert.equal(traduzirFrase('en', 'Jantar 25/12, 11:15'), 'Jantar 25/12, 11:15');
  // O valor que é palavra do painel também muda de língua; o que é nome da pessoa, não.
  assert.equal(traduzDado(LINHAS.sensivel('login e senha, permissões e banco')), "This touches login and passwords, permissions and the database. I'll check it more carefully.");
  for (const [pt, ingles] of [['Médio', 'medium'], ['Muito alto', 'very high'], ['Sem raciocínio', 'no reasoning']]) assert.equal(traduzDado(`Esforço trocado para ${pt}; vale a partir da próxima etapa.`), `Effort changed to ${ingles}; applies from the next stage.`);
  assert.equal(traduzDado(LI.atrasDe('Trocar o banco e o login')), "Got it. I'll start as soon as Trocar o banco e o login finishes.");
});

test('a falha da conversa, o aviso do card e o motivo de quem travou saem em inglês', () => {
  const motivo = 'Falta o arquivo .env na raiz.', ingles = 'The .env file is missing from the root folder.';
  assert.deepEqual(traduzirResposta('en', '/api/agente/andamento', { andamento: [], falhas: [{ conversa: 'c', motivo }] }).falhas, [{ conversa: 'c', motivo: ingles }]);
  const card = traduzirResposta('en', '/api/esteira/card', { card: { titulo: 'x' }, avisos: [{ texto: 'Não achei testes automáticos neste repo: a checagem não rodou nada.' }, { tipo: 'travou', motivo: 'A etapa qa não fechou duas vezes: falta o qa.md.' }] });
  assert.deepEqual(card.avisos, [{ texto: 'I found no automated tests in this repo: the check ran nothing.' }, { tipo: 'travou', motivo: 'The qa stage failed to finish twice: qa.md is missing.' }]);
});

test('toda recusa, trava e aviso da esteira que chega à tela tem inglês', () => {
  const recusa = (erro) => traduzirResposta('en', '/api/esteira/nivel', { erro }).erro;
  assert.equal(recusa('Este card mexe em login e senha e banco. Ele precisa da conferência completa.'), 'This card touches login and passwords and the database. It needs the full review.');
  const falta = [], raiz = join(PUBLICA, '../..');
  for (const f of ['ops/esteira/esteira.mjs', 'ops/esteira/config.mjs', 'ops/esteira/repo-novo.mjs', 'ops/esteira/nivel.mjs', 'site/servidor/esteira.mjs']) {
    const fonte = readFileSync(join(raiz, f), 'utf8');
    // O que vai em erro(4xx, …), travar(…, …), avisarSoNoCard/avisarUmaVez(…, …) e no `texto` de um aviso: a frase ali mesmo ou a constante dela.
    const TEXTO = '("(?:[^"\\\\]|\\\\.)+"|`(?:[^`$]|\\$\\{[^}]*\\})+`|[A-Z][A-Z_]{4,})';
    const onde = [`erro\\(\\d{3}, ${TEXTO}`, `(?:travar|travarSemChecagem|avisarSoNoCard|avisarUmaVez)\\([\\w.]+, ${TEXTO}`, `"aviso", \\{ texto: ${TEXTO}`, `exigirEstado\\([^)]*, ${TEXTO}\\)`];
    for (const re of onde) for (const [, achado] of fonte.matchAll(new RegExp(re, 'g'))) {
      const nome = /^[A-Z_]+$/.test(achado) ? new RegExp(`const ${achado} = (?:\\([^)]*\\) => )?("(?:[^"\\\\]|\\\\.)+"|\`[^\`]+\`)`).exec(fonte)?.[1] : achado;
      if (!nome) continue; // vem de outro arquivo
      const frase = (nome[0] === '"' ? JSON.parse(nome) : nome.slice(1, -1)).replace(/\$\{[^}]*\}/g, 'x');
      if (/\p{L}{3}/u.test(frase) && traduzirFrase('en', frase) === frase) falta.push(`${f}: ${frase}`);
    }
  }
  assert.deepEqual([...new Set(falta)], []);
});

test('o item de menu que as frases do app mandam abrir existe, com esse nome, no menu do ícone e no do painel, nas duas línguas', () => {
  const icone = readFileSync(join(PUBLICA, '../..', 'desktop/main.mjs'), 'utf8'), painel = readFileSync(join(PUBLICA, 'trilho.html'), 'utf8');
  for (const frase of [CONECTE_PELO_APP, FALTA_CHAVE_PELO_APP, DICA_LOGIN_APP]) {
    const item = /[“"]([^”"]+)[”"]/.exec(frase)[1], ingles = /[“"]([^”"]+)[”"]/.exec(traduzirFrase('en', frase))[1];
    assert.ok(icone.includes(`label: "${item}…"`) && painel.includes(`</svg>${item}</a>`), frase);
    assert.deepEqual([globalThis.RevyTextos.EN[`${item}…`], en[item]], [`${ingles}…`, ingles], frase);
  }
});

test('recusa de projeto, agente e login, e o aviso de modelo que falta, têm inglês', () => {
  const falta = [], raiz = join(PUBLICA, '../..'), TEXTO = '("(?:[^"\\\\\\n]|\\\\.)+"|\'(?:[^\'\\\\\\n]|\\\\.)+\'|`[^`]+`)';
  const conferir = (f, re) => {
    for (const [, cru] of readFileSync(join(raiz, f), 'utf8').matchAll(new RegExp(re, 'g'))) {
      const frase = cru.slice(1, -1).replace('${campo}', 'nome').replace(/\$\{[^}]*\}/g, 'x').replace(/\\(.)/g, '$1');
      if (/\p{L}{3} /u.test(frase) && traduzirFrase('en', frase) === frase) falta.push(`${f}: ${frase}`);
    }
  };
  for (const f of ['ops/empresa/projetos.mjs', 'site/servidor/projetos.mjs', 'site/servidor/agentes.mjs', 'ops/pessoas/google.mjs']) conferir(f, `erro\\(\\d{3}, ${TEXTO}`);
  for (const f of ['ops/agente/modelo.mjs', 'site/servidor/voz.mjs']) conferir(f, `export const [A-Z_]+ = ${TEXTO};`);
  assert.deepEqual([...new Set(falta)], []);
});

test('a fala do agente volta como foi escrita, nos dois motores, mesmo igual a uma frase do painel', () => {
  // O salvar da conversa acha a mensagem no banco pelo texto: traduzida no caminho, ela entraria repetida.
  const frase = Object.keys(EN_SERVIDOR).find((f) => !f.includes('{'));
  for (const rota of ['/api/agente/mensagem', '/api/claude-code/mensagem']) assert.equal(traduzirResposta('en', rota, { mensagem: frase }).mensagem, frase, rota);
});

test('o aviso de limite da assinatura sai em inglês em toda variação, com a data junto', () => {
  const voltaEm = Date.UTC(2026, 11, 24, 20, 40), fuso = 'America/Sao_Paulo';
  const limites = { five_hour: '5-hour limit', seven_day: 'weekly limit', seven_day_opus: 'weekly Opus limit', seven_day_sonnet: 'weekly Sonnet limit', outro: 'usage limit' };
  for (const [tipo, nome] of Object.entries(limites)) for (const conta of ['pessoal', undefined]) for (const volta of [voltaEm, null]) {
    const pt = fraseDoLimite({ tipo, voltaEm: volta, conta }, { fuso });
    const ingles = `Claude hit the ${nome} on ${conta ? 'the personal account' : 'your subscription'}.${volta ? ' It resets Dec 24, 5:40 PM.' : ''} Until then, switch ${conta ? 'the account or ' : ''}the model for this chat.`;
    assert.equal(traduzirFrase('en', pt), ingles, pt);
    assert.equal(traduzirResposta('en', '/api/claude-code/mensagem', { erro: pt }).erro, ingles);
    assert.deepEqual(traduzirResposta('en', '/api/agente/andamento', { falhas: [{ conversa: 'c', motivo: pt }] }).falhas, [{ conversa: 'c', motivo: ingles }]);
    // Já gravado na conversa em português: quem traduz é a tela.
    assert.equal(limiteEmIngles(pt), ingles, pt);
    assert.equal(traduzirFrase('pt', pt), pt);
  }
  const hora = (h, m) => limiteEmIngles(fraseDoLimite({ tipo: 'five_hour', voltaEm: Date.UTC(2026, 0, 3, h, m) }, { fuso: 'UTC' })).match(/resets (.*?)\. Until/)[1];
  assert.deepEqual([hora(0, 0), hora(12, 5), hora(19, 0)], ['Jan 3, 12:00 AM', 'Jan 3, 12:05 PM', 'Jan 3, 7:00 PM']);
  assert.equal(limiteEmIngles('outra frase'), 'outra frase');
});

test('o que o servidor responde e a tela mostra, das rotinas, do brain, das conversas, da memória e do WhatsApp, tem inglês', () => {
  for (const pt of [
    'agente da rotina inválido: use o id de um agente', 'agente da rotina desconhecido: x9', 'só o dono tem agentes: a rotina de outra pessoa roda na Revy dela',
    'repo inválido', 'o gh não devolveu o nome do repo',
    'Faltou memória para os testes, e o sistema encerrou um processo deles. Isso não é um teste que falhou. Feche o que não usa no computador e retome o card.',
    'Só o dono conecta o WhatsApp dele.', 'A conexão com o WhatsApp está desligada nesta instalação.', 'O WhatsApp está sem conexão agora. Não mandei.', 'O WhatsApp conectado mudou. Não mandei.',
    'Conversa inválida.', 'Título inválido.', 'Conta do Claude inválida.', 'Mensagens inválidas.', 'Escreva um título de 1 a 120 caracteres.', 'Conversas inválidas.',
    'a linha mudou ou não existe mais', 'ação desconhecida: voar', 'a linha não é um fato', 'nome: texto de 2 a 80 caracteres, em uma linha.',
    'A conta a foi renomeada para b, mas a troca nas skills e projetos parou no meio (x). Confira os que ainda citam a.',
    'A conta a foi removida, mas a troca nas skills e projetos parou no meio (x). Confira os que ainda citam a.',
  ]) assert.notEqual(traduzirFrase('en', pt), pt, pt);
});

test('a conta que vem com a instalação tem o mesmo nome em toda frase; a nomeada pela pessoa não muda', () => {
  const en = (frase) => traduzirFrase('en', frase);
  assert.match(en('O Claude bateu o limite de 5 horas da conta pessoal. Até lá, troque a conta ou o modelo da conversa.'), /on the personal account\./);
  assert.equal(en('O login da conta pessoal expirou. x'), 'The sign-in for the personal account expired. x');
  assert.equal(en('limite da conta pessoal'), 'limit reached on account personal');
  assert.equal(en('O login da conta pessoal1 expirou. x'), 'The sign-in for the pessoal1 account expired. x');
  assert.equal(traduzirFrase('pt', 'limite da conta pessoal'), 'limite da conta pessoal');
});
