import test from 'node:test';
import assert from 'node:assert/strict';
import { separadorDeHora, manchete, resumoDosPassos, tabelaEmMarkdown, tabelaEmCsv, letraDaFonte } from './chat-forma.mjs';

// 18 dez 2026, sexta, 14:27 em São Paulo (UTC-3).
const T = Date.parse('2026-12-18T17:27:00Z');
const MIN = 60_000;

test('separadorDeHora: o primeiro bloco ganha dia e hora; o resto só se passou 10 min ou mudou o dia', () => {
  assert.equal(separadorDeHora(null, T), 'sex., 18 dez · 14:27');
  assert.equal(separadorDeHora(T, T + 9 * MIN), null, 'menos de 10 min: mesmo bloco');
  assert.equal(separadorDeHora(T, T + 10 * MIN), '14:37', 'mesmo dia: só a hora');
  assert.equal(separadorDeHora(T, Date.parse('2026-12-19T13:05:00Z')), 'sáb., 19 dez · 10:05', 'outro dia: dia e hora');
  assert.equal(separadorDeHora(Date.parse('2026-12-19T02:50:00Z'), Date.parse('2026-12-19T03:05:00Z')), 'sáb., 19 dez · 00:05', 'virou o dia em São Paulo');
});

test('separadorDeHora: outro ano leva o ano; sem hora não há separador', () => {
  assert.equal(separadorDeHora(null, Date.parse('2025-03-02T12:00:00Z'), { agora: T }), 'dom., 2 mar 2025 · 09:00');
  assert.equal(separadorDeHora(T, undefined), null);
  assert.equal(separadorDeHora(T, 0), null);
  assert.equal(separadorDeHora(undefined, NaN), null);
  // A anterior sem hora (mensagem antiga): o bloco recomeça com dia e hora.
  assert.equal(separadorDeHora(0, T), 'sex., 18 dez · 14:27');
});

test('manchete: a primeira frase do primeiro parágrafo vira negrito', () => {
  assert.equal(manchete('Fiz o ticket 6. As fontes viram uma linha.'), '**Fiz o ticket 6.** As fontes viram uma linha.');
  assert.equal(manchete('Sim, ficou melhor! Veja a tabela.\n\nOutro parágrafo.'), '**Sim, ficou melhor!** Veja a tabela.\n\nOutro parágrafo.');
  assert.equal(manchete('Primeira linha sem ponto\nSegunda linha.'), '**Primeira linha sem ponto**\nSegunda linha.');
  // Uma frase só é a resposta inteira: fica sem negrito.
  assert.equal(manchete('Está no ar.'), 'Está no ar.');
  assert.equal(manchete('Uma frase só, sem ponto'), 'Uma frase só, sem ponto');
});

test('manchete: não mexe no que já tem forma ou não é frase', () => {
  for (const t of ['**Já começa em negrito.** Resto.', '# Título\n\nTexto.', '- item\n- outro', '| a | b |\n|---|---|\n| 1 | 2 |', '```\ncódigo\n```', '> citação', '', '   ', '1. passo um']) assert.equal(manchete(t), t, JSON.stringify(t));
  // Primeira frase comprida demais não é manchete.
  const longa = `${'palavra '.repeat(40)}fim. Depois.`;
  assert.equal(manchete(longa), longa);
  // Ponto de número, de versão ou de abreviação não corta a frase.
  assert.equal(manchete('A versão 4.1 saiu hoje. Mais nada.'), '**A versão 4.1 saiu hoje.** Mais nada.');
  assert.equal(manchete('Custa R$ 1.300 no Brasil. Caro.'), '**Custa R$ 1.300 no Brasil.** Caro.');
  // Frase com marca de código ou link no meio: o negrito não pode quebrar a marca.
  assert.equal(manchete('Roda `npm test` agora. Depois.'), '**Roda `npm test` agora.** Depois.');
  const link = 'Veja [o card](https://x.y/a.b). Depois.';
  assert.equal(manchete(link), '**Veja [o card](https://x.y/a.b).** Depois.');
  // Asterisco solto na frase: melhor não marcar do que quebrar o negrito.
  assert.equal(manchete('Usa a*b na conta. Fim.'), 'Usa a*b na conta. Fim.');
});

test('resumoDosPassos: conta só os passos de ferramenta, falhas e o tempo', () => {
  const passos = [{ rotulo: 'Li', ok: true, ms: 6000 }, { texto: 'um texto' }, { divisor: true, rotulo: 'Etapa' }, { rotulo: 'Rodei', ok: false, ms: 50_000 }, { rotulo: 'Ajustei', ok: true }, { comentario: { autor: 'x' } }];
  assert.deepEqual(resumoDosPassos(passos), { n: 3, falhas: 1, texto: '3 passos', falhou: '1 falhou' });
  assert.deepEqual(resumoDosPassos([{ rotulo: 'Li', ok: true }]), { n: 1, falhas: 0, texto: '1 passo', falhou: '' });
  assert.deepEqual(resumoDosPassos([{ rotulo: 'a', ok: false }, { rotulo: 'b', ok: false }]), { n: 2, falhas: 2, texto: '2 passos', falhou: '2 falharam' });
  assert.deepEqual(resumoDosPassos(undefined), { n: 0, falhas: 0, texto: '', falhou: '' });
});

const T1 = { cab: ['Etapa', 'Situação'], alinhos: ['left', 'left'], corpo: [['1. Desenhos', '**Feita**'], ['2. Texto com | pipe', 'Falta']] };
test('tabelaEmMarkdown: a tabela volta como markdown de pipes, com o alinhamento', () => {
  assert.equal(tabelaEmMarkdown(T1), '| Etapa | Situação |\n| --- | --- |\n| 1. Desenhos | **Feita** |\n| 2. Texto com \\| pipe | Falta |');
  assert.equal(tabelaEmMarkdown({ cab: ['a', 'b', 'c'], alinhos: ['left', 'right', 'center'], corpo: [['x', '1', 'y']] }), '| a | b | c |\n| --- | ---: | :---: |\n| x | 1 | y |');
});

test('tabelaEmCsv: texto limpo, aspas quando precisa, CRLF entre linhas', () => {
  assert.equal(tabelaEmCsv(T1), 'Etapa,Situação\r\n1. Desenhos,Feita\r\n2. Texto com | pipe,Falta');
  assert.equal(tabelaEmCsv({ cab: ['Nome', 'Nota'], alinhos: [], corpo: [['Silva, Ana', 'disse "oi"'], ['`código`', '[link](https://a.b)']] }), 'Nome,Nota\r\n"Silva, Ana","disse ""oi"""\r\ncódigo,link');
  // Fórmula de planilha não roda ao abrir o CSV.
  assert.equal(tabelaEmCsv({ cab: ['x'], alinhos: [], corpo: [['=1+1'], ['-2'], ['+3'], ['@a']] }), "x\r\n'=1+1\r\n-2\r\n+3\r\n'@a");
});

test('letraDaFonte: a inicial do site ou do arquivo, sem www', () => {
  assert.equal(letraDaFonte('https://www.huggingface.co/x'), 'H');
  assert.equal(letraDaFonte('Spaces/revy/MEMORY.md'), 'M');
  assert.equal(letraDaFonte('github (dono/x)'), 'G');
  assert.equal(letraDaFonte(''), '·');
});

test('familiaDoModelo: o ícone vem da família, não do motor', async () => {
  const { familiaDoModelo, maiuscula } = await import('./chat-forma.mjs');
  assert.equal(familiaDoModelo('claude-code', 'Claude'), 'claude');
  assert.equal(familiaDoModelo('claude-code-deepseek', 'DeepSeek'), 'deepseek');
  assert.equal(familiaDoModelo('claude-code-ember', 'Ember'), 'ember');
  assert.equal(familiaDoModelo('opencode-go/deepseek-v4.1-flash', 'DeepSeek V4.1 Flash'), 'deepseek');
  assert.equal(familiaDoModelo('opus', 'Claude (Opus)'), 'claude');
  assert.equal(familiaDoModelo('x/qualquer', 'Outro'), 'outro');
  assert.equal(maiuscula('muito alto'), 'Muito alto');
  assert.equal(maiuscula(''), '');
});

test('resumoDosPassos: o passo esperando o sim (com `decisao`) não entra em "falharam"', () => {
  const r = resumoDosPassos([{ rotulo: 'a', ok: false }, { rotulo: 'b', ok: false, decisao: { estado: 'esperando', texto: 'esperando seu sim' } }, { rotulo: 'c', ok: true }]);
  assert.deepEqual([r.n, r.falhas, r.falhou], [3, 1, '1 falhou']);
});
