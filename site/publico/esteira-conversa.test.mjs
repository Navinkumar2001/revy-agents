import test from 'node:test';
import assert from 'node:assert/strict';
import { ondeDoCard, faixaHtml, opcoesDaPergunta, respostasEmOrdem, semMarca, qaHtml, achadosHtml, discordanciaHtml, designHtml, comentarioHtml, esperaDoCard, bolinhaDoCard } from './esteira-conversa.mjs';

const texto = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const PERGUNTAS = [
  { question: 'Qual abordagem?', header: 'Rota', multiSelect: false, options: [{ label: 'Nova rota', description: 'Cria /x' }, { label: 'Reusar', description: 'Usa /y' }] },
  { question: 'Quais telas?', header: 'Telas', multiSelect: true, options: [{ label: 'Lista', description: '' }, { label: 'Detalhe', description: '' }] },
];

test('faixaHtml: marca de cada etapa, a atual com aria-current e as puladas fora', () => {
  const html = faixaHtml([{ etapa: 'grill', estado: 'feita' }, { etapa: 'produto', estado: 'feita' }, { etapa: 'design', estado: 'pulada' }, { etapa: 'dev', estado: 'agora' }, { etapa: 'pr', estado: 'falta' }]);
  assert.equal(texto(html), '✓ Entender ✓ Plano ▸ Fazer ○ Revisar');
  assert.match(html, /<li class="es-etapa agora" aria-current="step">/);
  assert.equal((html.match(/aria-current/g) ?? []).length, 1);
});

test('faixaHtml: só a etapa feita que deixou arquivo vira botão', () => {
  const etapas = [{ etapa: 'grill', estado: 'feita' }, { etapa: 'produto', estado: 'agora' }, { etapa: 'dev', estado: 'falta' }];
  const html = faixaHtml(etapas, { decisoes: '- A', spec: 'rascunho' }, 'decisoes');
  assert.deepEqual(html.match(/data-arquivo="\w+"/g), ['data-arquivo="decisoes"']);
  assert.match(html, /aria-expanded="true"/);
  assert.doesNotMatch(faixaHtml(etapas, { decisoes: null }), /<button/);
});

test('opcoesDaPergunta: a marca de recomendada sai do rótulo, mas o valor que volta é o do agente', () => {
  assert.deepEqual(opcoesDaPergunta({ options: [{ label: 'Nova rota (Recommended)', description: 'Cria /x' }, { label: 'Reusar' }, { label: ' ' }, null] }), [
    { valor: 'Nova rota (Recommended)', rotulo: 'Nova rota', descricao: 'Cria /x', recomendada: true },
    { valor: 'Reusar', rotulo: 'Reusar', descricao: '', recomendada: false },
  ]);
  assert.deepEqual(opcoesDaPergunta({}), []);
  assert.equal(semMarca('Lista (recomendado), Detalhe (Recommended)'), 'Lista, Detalhe');
});

test('respostasEmOrdem: uma por pergunta, pela ordem; sem resposta fica de fora', () => {
  assert.deepEqual(respostasEmOrdem(PERGUNTAS, ['Reusar', 'Lista, Detalhe']), { 'Qual abordagem?': 'Reusar', 'Quais telas?': 'Lista, Detalhe' });
  assert.deepEqual(respostasEmOrdem(PERGUNTAS, ['Outra coisa']), { 'Qual abordagem?': 'Outra coisa' });
});

test('qaHtml: texto do arquivo entra escapado, nunca como elemento', () => {
  const html = qaHtml({ criterios: [{ numero: 1, passou: true, titulo: '<img src=x onerror=alert(1)>', evidencia: '<script>x</script>', prints: [] }], prints: [], numero: 7 });
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /<script/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /✓/);
});

test('qaHtml: ✓ e ✗, miniaturas só dos prints que existem, os soltos à parte, e vazio escrito', () => {
  const html = qaHtml({ criterios: [{ numero: 1, passou: true, titulo: 'A', evidencia: 'ev', prints: ['c1.png', 'fantasma.png'] }, { numero: 2, passou: false, titulo: 'B', evidencia: '', prints: [] }], prints: ['c1.png', 'extra.png'], numero: 7 });
  assert.match(html, /✓/); assert.match(html, /✗/);
  assert.equal((html.match(/<img /g) ?? []).length, 2);
  assert.match(html, /src="\/api\/esteira\/print\?numero=7&amp;nome=c1\.png"/);
  assert.doesNotMatch(html, /fantasma/);
  assert.equal(qaHtml({ criterios: [], prints: [], numero: 7 }), '');
  assert.match(qaHtml({ criterios: [], prints: [], numero: 7, emAndamento: true }), /O QA está rodando/);
});

test('achadosHtml: bloqueantes primeiro, texto escapado e vazio escrito', () => {
  const html = achadosHtml([{ id: 'R1', bloqueante: false, local: 'a.js', texto: 'leve' }, { id: 'R2', bloqueante: true, local: 'b.js', texto: '<b>grave</b>' }]);
  assert.ok(html.indexOf('R2') < html.indexOf('R1'));
  assert.doesNotMatch(html, /<b>grave/);
  assert.equal(achadosHtml([]), '');
  assert.match(achadosHtml([], { existe: true }), /Sem achados/);
});

test('discordanciaHtml: o motivo do Dev e os dois botões com data-decisao', () => {
  const html = discordanciaHtml({ achado: 'R2', motivo: '<i>x</i>' });
  assert.match(html, /data-decisao="manter"[^>]*>Manter achado</);
  assert.match(html, /data-decisao="descartar"[^>]*>Descartar achado</);
  assert.doesNotMatch(html, /<i>x/);
  assert.match(html, /Por quê/);
});

test('designHtml: só um link para a rota do design, em outra aba, sem iframe', () => {
  const html = designHtml(7);
  assert.doesNotMatch(html, /<iframe|<script|sandbox/);
  assert.match(html, /<a [^>]*href="\/api\/esteira\/design\?numero=7"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
  assert.equal((html.match(/<a /g) ?? []).length, 1);
  assert.match(texto(html), /Abrir a tela/);
  assert.match(texto(html), /Abre em outra aba/);
});

test('designHtml: a versão da tela entra no link, para ele mudar quando o Design reescreve; o número é escapado', () => {
  assert.match(designHtml(7, 1765400000123), /<a [^>]*href="\/api\/esteira\/design\?numero=7&amp;v=1765400000123"/);
  const mau = designHtml('7"><b>', 1);
  assert.doesNotMatch(mau, /<b>/);
});

test('comentarioHtml: o texto do terceiro fica como texto, o link só vale para github.com e os botões levam o id', () => {
  const html = comentarioHtml({ id: 'rc-1', autor: 'fulano', texto: '<img src=x onerror=alert(1)>', url: 'https://github.com/a/b/pull/1#rc-1', local: 'a.mjs:9' });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(texto(html), /Comentário de fulano/);
  assert.match(html, /<code>a\.mjs:9<\/code>/);
  assert.match(html, /<a [^>]*href="https:\/\/github\.com\/a\/b\/pull\/1#rc-1"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>ver no GitHub<\/a>/);
  assert.match(html, /data-acao="atender" data-id="rc-1"[^>]*>Atender</);
  assert.match(html, /data-acao="ignorar" data-id="rc-1"[^>]*>Ignorar</);
  const ruim = comentarioHtml({ id: 'rc-2', autor: 'x', texto: 't', url: 'javascript:alert(1)' });
  assert.doesNotMatch(ruim, /<a |javascript:/);
  assert.doesNotMatch(comentarioHtml({ id: 'rc-3', autor: 'x', texto: 't', url: 'https://github.com.evil.example/x' }), /<a /);
});

test('comentarioHtml: decidido troca os botões por Atendido ou Ignorado', () => {
  const c = { id: 'rc-1', autor: 'fulano', texto: 't', url: '' };
  assert.doesNotMatch(comentarioHtml(c, { decidido: 'ignorado' }), /<button/);
  assert.match(texto(comentarioHtml(c, { decidido: 'ignorado' })), /Ignorado/);
  assert.match(texto(comentarioHtml(c, { decidido: 'atendido' })), /Atendido/);
});

test('ondeDoCard: o projeto ou o nome do repo em palavras; o slug inteiro só na dica', () => {
  assert.deepEqual(ondeDoCard({ repo: 'dono/loja-nova', projeto: null }), { texto: 'Loja nova', dica: 'dono/loja-nova' });
  assert.deepEqual(ondeDoCard({ repo: 'dono/app-a', projeto: 'casa-azul' }), { texto: 'Casa azul', dica: 'dono/app-a · projeto casa-azul' });
  assert.deepEqual(ondeDoCard({ repo: null, projeto: null }), { texto: null, dica: '' });
});

test('esperaDoCard: na fila ou entre etapas mostra trabalho; no limite diz a hora da volta; parado, nada', () => {
  const agora = new Date(2026, 11, 13, 5, 30), antes = (s) => new Date(agora - s * 1000).toISOString();
  assert.deepEqual(esperaDoCard({ estado: 'na-fila', atualizado: antes(2) }, agora), { tipo: 'trabalhando', texto: 'Começando…' });
  assert.deepEqual(esperaDoCard({ estado: 'fazendo', atualizado: antes(900) }, agora), { tipo: 'trabalhando', texto: 'Começando…' });
  assert.equal(esperaDoCard({ estado: 'na-fila', atualizado: antes(200) }, agora).texto, 'Esperando a vez…');
  const limite = { estado: 'na-fila', motivo: 'limite da conta pessoal' };
  assert.deepEqual(esperaDoCard({ ...limite, retomarEm: new Date(2026, 11, 13, 9, 50).toISOString() }, agora), { tipo: 'volta', texto: 'O limite de uso acabou. Continuo sozinho às 09:50.' });
  assert.equal(esperaDoCard({ ...limite, retomarEm: new Date(2026, 11, 14, 9, 50).toISOString() }, agora).texto, 'O limite de uso acabou. Continuo sozinho em 14/12, às 09:50.');
  assert.equal(esperaDoCard({ ...limite, retomarEm: antes(5), atualizado: antes(2) }, agora).tipo, 'trabalhando');
  for (const estado of ['spec-para-aprovar', 'grill', 'travou', 'feito', 'cancelado', 'pr-pronta']) assert.equal(esperaDoCard({ estado }, agora), null);
  assert.equal(esperaDoCard(), null);
});

test('bolinhaDoCard: vermelha trabalhando, amarela com você (pergunta aberta inclusive), cinza na fila, nada no fim', () => {
  for (const estado of ['grill', 'produto', 'fazendo']) assert.equal(bolinhaDoCard({ estado }), 'trabalhando');
  assert.equal(bolinhaDoCard({ estado: 'grill', esperandoVoce: true }), 'voce');
  for (const estado of ['spec-para-aprovar', 'travou', 'pr-pronta']) assert.equal(bolinhaDoCard({ estado }), 'voce');
  assert.equal(bolinhaDoCard({ estado: 'na-fila' }), 'fila');
  for (const estado of ['feito', 'cancelado', undefined]) assert.equal(bolinhaDoCard({ estado }), null);
});
