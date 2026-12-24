import test from 'node:test';
import assert from 'node:assert/strict';
import { nivelDoCard, nivelHtml, opcoesDeNivelHtml, linhaDeGasto, ondeDoCard, passosDoCard, situacaoDoCard, opcoesDaPergunta, respostasEmOrdem, semMarca, qaHtml, linhaDeBarreira, achadosHtml, discordanciaHtml, designHtml, comentarioHtml, esperaDoCard, bolinhaDoCard, linkDoAndamento, linhasDeAndamento, faseViva, faixaDeCriterios, urlDoCommit, linhaDoTopo, entregasHtml } from './esteira-conversa.mjs';

const texto = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const PERGUNTAS = [
  { question: 'Qual abordagem?', header: 'Rota', multiSelect: false, options: [{ label: 'Nova rota', description: 'Cria /x' }, { label: 'Reusar', description: 'Usa /y' }] },
  { question: 'Quais telas?', header: 'Telas', multiSelect: true, options: [{ label: 'Lista', description: '' }, { label: 'Detalhe', description: '' }] },
];

test('passosDoCard: uma entrada por etapa com o nome em português, a atual marcada e as puladas fora', () => {
  const p = passosDoCard([{ etapa: 'grill', estado: 'feita' }, { etapa: 'produto', estado: 'feita' }, { etapa: 'design', estado: 'pulada' }, { etapa: 'dev', estado: 'agora' }, { etapa: 'pr', estado: 'falta' }]);
  assert.deepEqual(p.map((x) => [x.id, x.nome, x.estado]), [['grill', 'Entender', 'feita'], ['produto', 'Plano', 'feita'], ['dev', 'Fazer', 'agora'], ['pr', 'Revisar', 'falta']]);
});

test('passosDoCard: só a etapa feita que deixou arquivo leva link; ms só quando o servidor manda um número', () => {
  const etapas = [{ etapa: 'grill', estado: 'feita', ms: 180_000 }, { etapa: 'produto', estado: 'agora', ms: 'x' }, { etapa: 'dev', estado: 'falta' }];
  const p = passosDoCard(etapas, { decisoes: '- A', spec: 'rascunho' });
  assert.deepEqual(p[0].link, { chave: 'decisoes', texto: 'Ver as decisões' });
  assert.equal(p[0].ms, 180_000);
  assert.equal(p[1].link, undefined, 'plano em andamento ainda não abre');
  assert.equal(p[1].ms, undefined);
  assert.equal(passosDoCard(etapas, { decisoes: null })[0].link, undefined);
  assert.equal(passosDoCard(etapas)[0].link, undefined);
  assert.deepEqual(passosDoCard(null), []);
});

test('situacaoDoCard: cada estado diz quem está com o card, em texto', () => {
  const s = (card, extra = {}) => situacaoDoCard({ card, ...extra });
  assert.deepEqual(s({ estado: 'fazendo' }), { situacao: 'trabalhando', rotulo: 'Trabalhando' });
  assert.deepEqual(s({ estado: 'grill' }), { situacao: 'trabalhando', rotulo: 'Trabalhando' });
  assert.deepEqual(s({ estado: 'travou' }), { situacao: 'travou', rotulo: 'Travou' });
  assert.deepEqual(s({ estado: 'travou', parado: true }), { situacao: 'voce', rotulo: 'Parado' }, 'o Parar do dono espera você, não é erro');
  assert.deepEqual(s({ estado: 'spec-para-aprovar' }), { situacao: 'voce', rotulo: 'Esperando você' });
  assert.deepEqual(s({ estado: 'pr-pronta' }), { situacao: 'voce', rotulo: 'Esperando você' });
  assert.deepEqual(s({ estado: 'fazendo', esperandoVoce: true }), { situacao: 'voce', rotulo: 'Esperando você' });
  assert.deepEqual(s({ estado: 'produto' }, { perguntaAberta: { id: 'p1', perguntas: [{}] } }), { situacao: 'voce', rotulo: 'Esperando você' });
  assert.deepEqual(s({ estado: 'feito' }), { situacao: 'pronto', rotulo: 'Pronto' });
  assert.deepEqual(s({ estado: 'cancelado' }), { situacao: null, rotulo: 'Cancelado' });
  assert.deepEqual(s({ estado: 'na-fila' }), { situacao: null, rotulo: 'Na fila' });
  assert.deepEqual(s({ estado: 'travou' }, { perguntaAberta: { id: 'desfazer-1' } }), { situacao: 'voce', rotulo: 'Esperando você' }, 'travado pela pergunta de desfazer: espera a resposta, não é erro');
  assert.deepEqual(s({ estado: 'travou', parado: true }, { perguntaAberta: { id: 'desfazer-1' } }), { situacao: 'voce', rotulo: 'Parado' });
  assert.equal(s({ estado: 'cancelado', esperandoVoce: true }).situacao, null, 'cancelado não respira nem pede nada');
});
test('situacaoDoCard e linhaDoTopo: o card pronto que só responde ao dono não volta para "Etapa 3 de 6 · Fazer"', () => {
  assert.deepEqual(situacaoDoCard({ card: { estado: 'fazendo', respondendo: true } }), { situacao: 'trabalhando', rotulo: 'Respondendo' });
  assert.deepEqual(situacaoDoCard({ card: { estado: 'na-fila', respondendo: true } }), { situacao: null, rotulo: 'Na fila' });
  assert.deepEqual(situacaoDoCard({ card: { estado: 'fazendo', respondendo: true }, perguntaAberta: { id: 'p1' } }), { situacao: 'voce', rotulo: 'Esperando você' }, 'pergunta dele vem antes');
  // O servidor manda todas feitas enquanto ele responde: sem passo atual, a linha do topo não tem "Etapa".
  const feitas = passosDoCard(['grill', 'produto', 'aprovacao', 'dev', 'review', 'pr'].map((etapa) => ({ etapa, estado: 'feita' })));
  assert.equal(linhaDoTopo(feitas, null), '');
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

const CRIT = (n, falham = []) => Array.from({ length: n }, (_, i) => ({ numero: i + 1, passou: !falham.includes(i + 1), titulo: `Critério ${i + 1}`, evidencia: `evidência ${i + 1}`, prints: [`c${i + 1}.png`] }));
const PRINTS12 = Array.from({ length: 12 }, (_, i) => `p${i + 1}.png`);

test('qaHtml: a linha diz quantos passaram, no singular e no plural, com o sinal à parte', () => {
  const todos = qaHtml({ criterios: CRIT(16), prints: [], numero: 7 });
  assert.match(texto(todos), /Testes: 16 de 16 passaram/);
  assert.match(todos, /<details/);
  assert.doesNotMatch(todos, /<details[^>]*\sopen/);
  assert.match(texto(qaHtml({ criterios: CRIT(16, [4, 9]), prints: [], numero: 7 })), /✗ Testes: 2 de 16 falharam/);
  assert.match(texto(qaHtml({ criterios: CRIT(16, [4]), prints: [], numero: 7 })), /Testes: 1 de 16 falhou/);
  assert.match(texto(qaHtml({ criterios: CRIT(1), prints: [], numero: 7 })), /Testes: 1 de 1 passou/);
  assert.match(texto(todos), /✓/);
});

test('qaHtml: aberto só com falha; abre só o que falhou e o botão traz o resto', () => {
  const falhou = qaHtml({ criterios: CRIT(16, [4, 9]), prints: [], numero: 7 });
  assert.match(falhou, /<details[^>]*\sopen/);
  assert.equal((falhou.match(/class="es-criterio /g) ?? []).length, 2);
  assert.match(falhou, /Critério 4/); assert.doesNotMatch(falhou, /Critério 5/);
  assert.match(texto(falhou), /Ver todos \(16\)/);
  const tudo = qaHtml({ criterios: CRIT(16, [4, 9]), prints: [], numero: 7, todos: true });
  assert.equal((tudo.match(/class="es-criterio /g) ?? []).length, 16);
  assert.doesNotMatch(tudo, /Ver todos/);
  const passou = qaHtml({ criterios: CRIT(3), prints: [], numero: 7, aberto: true });
  assert.match(passou, /<details[^>]*\sopen/);
  assert.equal((passou.match(/class="es-criterio /g) ?? []).length, 3);
  assert.doesNotMatch(passou, /Ver todos/);
  assert.doesNotMatch(qaHtml({ criterios: CRIT(16, [4]), prints: [], numero: 7, aberto: false }), /<details[^>]*\sopen/);
});

test('qaHtml: sem miniatura; o link dos prints fica fora do details, com o número certo e o total', () => {
  const html = qaHtml({ criterios: CRIT(16), prints: PRINTS12, numero: 7 });
  assert.doesNotMatch(html, /<img /);
  const link = html.match(/<a [^>]*>([^<]*)<\/a>/);
  assert.match(link[0], /href="\/card\/7\/prints"/); assert.match(link[0], /target="_blank"/); assert.match(link[0], /rel="noopener noreferrer"/);
  assert.equal(link[1], 'Ver prints (12)');
  assert.ok(html.indexOf('</details>') < html.indexOf('<a '), 'o link não pode ficar dentro do details');
  assert.doesNotMatch(qaHtml({ criterios: CRIT(16), prints: [], numero: 7 }), /<a /);
});

test('qaHtml: texto do arquivo entra escapado; sem critério e sem print não há bloco', () => {
  const html = qaHtml({ criterios: [{ numero: 1, passou: false, titulo: '<img src=x onerror=alert(1)>', evidencia: '<script>x</script>', prints: [] }], prints: [], numero: 7 });
  assert.doesNotMatch(html, /<img /); assert.doesNotMatch(html, /<script/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/); assert.match(html, /&lt;script&gt;/);
  assert.equal(qaHtml({ criterios: [], prints: [], numero: 7 }), '');
  // Rodada nova sem critério ainda, com os prints da anterior: só o link, sem contagem de zero.
  const soPrints = qaHtml({ criterios: [], prints: PRINTS12, numero: 7 });
  assert.doesNotMatch(soPrints, /0 de 0|<details/); assert.match(soPrints, /Ver prints \(12\)/);
});

test('achadosHtml: nada grave, problemas para corrigir e nada a corrigir, no singular e no plural', () => {
  const leve = (id) => ({ id, bloqueante: false, local: 'a.js', texto: 'leve' }), grave = (id) => ({ id, bloqueante: true, local: 'b.js', texto: '<b>grave</b>' });
  assert.match(texto(achadosHtml([leve('R1'), leve('R2'), leve('R3'), leve('R4'), leve('R5')])), /✓ Conferência: nada grave, 5 observações/);
  assert.match(texto(achadosHtml([leve('R1')])), /Conferência: nada grave, 1 observação(?!s)/);
  assert.match(texto(achadosHtml([grave('R1'), grave('R2'), leve('R3')])), /✗ Conferência: 2 problemas para corrigir/);
  assert.match(texto(achadosHtml([grave('R1')])), /Conferência: 1 problema para corrigir/);
  assert.match(texto(achadosHtml([], { existe: true })), /Conferência: nada a corrigir/);
  assert.equal(achadosHtml([]), '');
  const seg = { etapa: 'seguranca' };
  assert.match(texto(achadosHtml([], { existe: true, ...seg })), /Segurança: nada a corrigir/);
  assert.match(texto(achadosHtml([leve('S1')], seg)), /Segurança: nada grave, 1 observação/);
  assert.match(texto(achadosHtml([grave('S1'), grave('S2')], seg)), /✗ Segurança: 2 problemas para corrigir/);
  assert.match(achadosHtml([grave('S1')], seg), /class="es-recolhe es-review es-seguranca"/);
});

test('achadosHtml: aberto só com problema, que abre sozinho e mostra só eles; texto escapado', () => {
  const achados = [{ id: 'R1', bloqueante: false, local: 'a.js', texto: 'leve' }, { id: 'R2', bloqueante: true, local: 'b.js', texto: '<b>grave</b>' }];
  const html = achadosHtml(achados);
  assert.match(html, /<details[^>]*\sopen/);
  assert.equal((html.match(/class="es-achado /g) ?? []).length, 1);
  assert.doesNotMatch(html, /<b>grave/); assert.match(html, /&lt;b&gt;grave/);
  assert.match(texto(html), /Ver todos \(2\)/);
  const tudo = achadosHtml(achados, { todos: true });
  assert.equal((tudo.match(/class="es-achado /g) ?? []).length, 2);
  assert.ok(tudo.indexOf('R2') < tudo.indexOf('R1'));
  assert.doesNotMatch(achadosHtml([achados[0]]), /<details[^>]*\sopen/);
});

test('discordanciaHtml: o motivo do Dev e os dois botões com data-decisao', () => {
  const html = discordanciaHtml({ achado: 'R2', motivo: '<i>x</i>' });
  assert.match(html, /data-decisao="manter"[^>]*>Manter achado</);
  assert.match(html, /data-decisao="descartar"[^>]*>Descartar achado</);
  assert.doesNotMatch(html, /<i>x/);
  assert.match(html, /Por quê/);
});

test('designHtml: a miniatura isolada e só para ver, e um link para a rota do design em outra aba', () => {
  const html = designHtml(7);
  assert.doesNotMatch(html, /<script|allow-same-origin/);
  assert.match(html, /<iframe sandbox="allow-scripts" src="\/api\/esteira\/design\?numero=7"[^>]* inert>/);
  assert.match(html, /<a [^>]*href="\/api\/esteira\/design\?numero=7"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
  assert.equal((html.match(/<a /g) ?? []).length, 1);
  assert.match(texto(html), /Abrir a tela/);
  assert.match(html, /aria-label="Abrir a tela \(abre em outra aba\)"/);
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
  assert.deepEqual(esperaDoCard({ estado: 'na-fila', atualizado: antes(200), esperandoCard: 12 }, agora), { tipo: 'trabalhando', texto: 'Esperando o card 12 terminar: os dois mexem nos mesmos arquivos.' });
  assert.equal(esperaDoCard({ estado: 'na-fila', atualizado: antes(2), espera: { frase: 'Esperando folga.' } }, agora).texto, 'Esperando folga.');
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

test('linkDoAndamento: caminho do painel e https do GitHub passam, em texto ou objeto; o resto some', () => {
  assert.deepEqual(linkDoAndamento('/card/7/prints'), { texto: 'Abrir', href: '/card/7/prints' });
  assert.deepEqual(linkDoAndamento({ texto: 'Ver a PR', url: 'https://github.com/a/b/pull/3' }), { texto: 'Ver a PR', href: 'https://github.com/a/b/pull/3' });
  assert.equal(linkDoAndamento('https://github.com/a/b/pull/3').texto, 'Ver as mudanças');
  for (const ruim of ['//evil.com/x', '/\\evil.com', 'http://github.com/a', 'https://evil.com/a', 'https://github.com.evil.com/a', 'javascript:alert(1)', '/a b', '', null, undefined, 3, {}, { url: 'https://x.com' }]) assert.equal(linkDoAndamento(ruim), null, String(ruim));
});

test('linhasDeAndamento: hora em BRT, link validado, "Está no ar" marcada, no máximo 60 e entrada ruim fora', () => {
  const l = linhasDeAndamento([{ id: 'a', texto: 'Entrou na main.', quando: '2026-12-13T17:10:00Z' }, { id: 'b', texto: 'Pronto.', quando: '2026-12-13T17:11:00Z', link: '//x.com' }, { id: 'c', texto: 'Está no ar.', quando: '2026-12-13T17:20:00Z' }, { texto: '', quando: '2026-12-13T17:21:00Z' }, { texto: 'sem hora', quando: 'x' }, null]);
  assert.deepEqual(l.map((x) => [x.id, x.hora, x.noAr, x.link]), [['a', '14:10', false, null], ['b', '14:11', false, null], ['c', '14:20', true, null]]);
  const muitas = Array.from({ length: 80 }, (_, i) => ({ id: `e${i}`, texto: `t${i}`, quando: new Date(Date.UTC(2026, 11, 13, 12, 0, i)).toISOString() }));
  const ultimas = linhasDeAndamento(muitas);
  assert.equal(ultimas.length, 60); assert.equal(ultimas[0].id, 'e20');
  assert.deepEqual(linhasDeAndamento(undefined), []);
});

test('linhasDeAndamento: com a fase viva a linha igual a ela sai; a de uma rodada anterior fica; sem fase tudo fica', () => {
  const lista = [{ id: 'velha', texto: 'Rodando os testes do que mudou.', quando: '2026-12-13T16:00:00Z' }, { id: 'volta', texto: 'Um teste falhou. Voltei para arrumar.', quando: '2026-12-13T16:30:00Z' }, { id: 'nova', texto: 'Rodando os testes do que mudou.', quando: '2026-12-13T17:00:05Z' }];
  const fase = { nome: 'testes', texto: 'Rodando os testes', desde: Date.parse('2026-12-13T17:00:00Z') }; // como o servidor manda
  assert.deepEqual(linhasDeAndamento(lista, fase).map((x) => x.id), ['velha', 'volta']);
  assert.deepEqual(linhasDeAndamento(lista, null).map((x) => x.id), ['velha', 'volta', 'nova']);
  assert.deepEqual(linhasDeAndamento(lista, { texto: 'outra coisa', desde: '2026-12-13T17:00:00Z' }).map((x) => x.id), ['velha', 'volta', 'nova']);
});

test('faseViva: precisa de texto e de hora de começo', () => {
  assert.deepEqual(faseViva({ nome: 'pr', texto: ' Abrindo a PR. ', desde: '2026-12-13T17:00:00Z' }), { nome: 'pr', texto: 'Abrindo a PR.', desde: Date.parse('2026-12-13T17:00:00Z') });
  for (const ruim of [null, undefined, {}, { texto: 'x' }, { texto: '', desde: '2026-12-13T17:00:00Z' }, { texto: 'x', desde: 'ontem' }]) assert.equal(faseViva(ruim), null);
});

// ---- Nível e gasto do card ----
test('nivelDoCard: só aparece com valor conhecido; podeTrocarNivel precisa ser true', () => {
  assert.deepEqual(nivelDoCard({ nivel: 'rapida', podeTrocarNivel: true }), { valor: 'rapida', rotulo: 'Rápida', pode: true });
  assert.deepEqual(nivelDoCard({ nivel: 'cuidadosa', podeTrocarNivel: false }), { valor: 'cuidadosa', rotulo: 'Cuidadosa', pode: false });
  assert.equal(nivelDoCard({ nivel: 'normal' }).pode, false);
  for (const ruim of [undefined, null, {}, { nivel: 'turbo' }, { nivel: 3 }, { nivel: '__proto__' }]) assert.equal(nivelDoCard(ruim), null);
});

test('nivelHtml: um botão só com o nome e a seta quando pode; só o nome quando não; nada sem nível', () => {
  const com = nivelHtml({ valor: 'normal', rotulo: 'Normal', pode: true });
  assert.equal(texto(com), 'Normal');
  assert.match(com, /<button type="button" class="es-nivel-trocar" aria-expanded="false" aria-haspopup="true" aria-label="Nível: Normal\. Trocar"><span class="es-nivel-nome">Normal<\/span><svg class="ps-seta"/);
  assert.equal((com.match(/<button/g) ?? []).length, 1);
  assert.match(nivelHtml({ valor: 'normal', rotulo: 'Normal', pode: true }, { aberto: true }), /aria-expanded="true"/);
  assert.equal(texto(nivelHtml({ valor: 'cuidadosa', rotulo: 'Cuidadosa', pode: false })), 'Cuidadosa');
  assert.doesNotMatch(nivelHtml({ valor: 'cuidadosa', rotulo: 'Cuidadosa', pode: false }), /<button/);
  assert.match(nivelHtml({ valor: 'normal', rotulo: 'Normal', pode: true }, { enviando: true }), /aria-haspopup="true" aria-label="[^"]*" disabled/);
  assert.equal(nivelHtml(null), '');
});

test('opcoesDeNivelHtml: três opções com a frase de cada uma, a atual marcada, todas no Tab, e travadas enquanto manda', () => {
  const html = opcoesDeNivelHtml('normal');
  assert.equal(texto(html), 'Rápida Faço e reviso. Normal Faço, testo o que mudou e reviso. Cuidadosa Faço, testo tudo e reviso com atenção à segurança.');
  assert.deepEqual(html.match(/aria-checked="(true|false)"/g), ['aria-checked="false"', 'aria-checked="true"', 'aria-checked="false"']);
  assert.doesNotMatch(html, /tabindex/);
  assert.equal((opcoesDeNivelHtml('normal', { enviando: true }).match(/ disabled/g) ?? []).length, 3);
});

test('linhaDeGasto: modo simples não mostra token; modo técnico mostra compacto com o cache', () => {
  const T = { tecnico: true };
  const g = (soma, ms = 24 * 60_000) => ({ ms, entrada: soma, cacheLido: 0, cacheEscrito: 0, saida: 0 });
  const grande = { ms: 24 * 60_000, entrada: 100_000, cacheLido: 2_500_000, cacheEscrito: 400_000, saida: 100_000 };
  assert.equal(linhaDeGasto(grande), 'Levou 24 min de trabalho.');
  assert.equal(linhaDeGasto(grande, T), 'Levou 24 min de trabalho · 3,1 mi tokens · 81% cache.');
  assert.equal(linhaDeGasto({ ms: 60_000, entrada: 100_000, cacheLido: 1_100_000, cacheEscrito: 0, saida: 100_000 }, T), 'Levou 1 min de trabalho · 1,3 mi tokens · 85% cache.');
  assert.equal(linhaDeGasto(g(820_400), T), 'Levou 24 min de trabalho · 820 mil tokens.');
  assert.equal(linhaDeGasto(g(999_800), T), 'Levou 24 min de trabalho · 1 mi tokens.');
  assert.equal(linhaDeGasto(g(950), T), 'Levou 24 min de trabalho · 950 tokens.');
  assert.equal(linhaDeGasto(g(2_000_000, 80 * 60_000), T), 'Levou 1 h 20 min de trabalho · 2 mi tokens.');
  assert.equal(linhaDeGasto(g(0), T), 'Levou 24 min de trabalho.');
  assert.doesNotMatch(linhaDeGasto(g(2_000_000)), /token|mi\b|cache/);
});

test('linhaDeGasto: sem dado, ou com dado estranho, nada', () => {
  for (const ruim of [undefined, null, {}, 'x', { ms: 'a', entrada: 'b' }, { ms: 0, entrada: 0, cacheLido: 0, cacheEscrito: 0, saida: 0 }, { ms: -5, entrada: -1 }]) assert.equal(linhaDeGasto(ruim), null);
});

test('qaHtml: critério pendente mostra "conferir no ar"', () => {
  const h = qaHtml({ criterios: [{ numero: 2, passou: true, pendente: true, titulo: 'Bot responde', evidencia: 'ver no Telegram' }], numero: 1, aberto: true });
  assert.match(texto(h), /Bot responde.*conferir no ar/);
});

test('linhaDeBarreira: diz o que o QA e o Review barraram; etapa que nunca fechou fica fora', () => {
  assert.equal(linhaDeBarreira({ qa: false, review: false }), 'Testes: passaram de primeira · Conferência: sem pedido de ajuste');
  assert.equal(linhaDeBarreira({ qa: true, review: null }), 'Testes: pediram ajuste');
  assert.equal(linhaDeBarreira({ qa: false, review: true }), 'Testes: passaram de primeira · Conferência: pediu ajuste');
  assert.equal(linhaDeBarreira({ qa: null, review: null }), '');
  assert.equal(linhaDeBarreira(undefined), '');
});

// ---- topo do card: linha embaixo do trilho e painel de entregas ----
const PASSOS8 = ['Entender', 'Plano', 'Tela', 'Aprovação', 'Fazer', 'Testar', 'Conferir', 'Revisar'].map((nome, i) => ({ id: String(i), nome, estado: i < 4 ? 'feita' : i === 4 ? 'agora' : 'falta' }));
const ENTREGAS = (n) => ({ total: 3, feitas: n, itens: ['Estado', 'Rota <b>x</b>', 'Botão'].map((titulo, i) => ({ numero: i + 1, titulo, criterios: i ? [] : [1, 2, 3, 5], estado: i < n ? 'feita' : i === n ? 'fazendo' : 'falta', commit: i < n ? 'e41c0a7aa' : null })) });

test('faixaDeCriterios e urlDoCommit', () => {
  assert.equal(faixaDeCriterios([5, 1, 2, 3, 3]), 'C1–C3, C5');
  assert.equal(faixaDeCriterios([]), '');
  assert.equal(faixaDeCriterios(null), '');
  assert.equal(urlDoCommit('dono/repo', 'e41c0a7'), 'https://github.com/dono/repo/commit/e41c0a7');
  assert.equal(urlDoCommit('dono/repo', 'javascript:1'), null);
  assert.equal(urlDoCommit('../x', 'e41c0a7'), null);
});

test('linhaDoTopo: entrega em andamento, todas feitas, sem lista', () => {
  assert.equal(linhaDoTopo(PASSOS8, ENTREGAS(1)), 'Fazendo a entrega 2 de 3 · Etapa 5 de 8');
  assert.equal(linhaDoTopo(PASSOS8, ENTREGAS(3)), '3 de 3 entregas feitas · Etapa 5 de 8');
  const dois = ENTREGAS(0); dois.itens[1].estado = 'fazendo';
  assert.equal(linhaDoTopo(PASSOS8, dois), 'Fazendo as entregas 1 e 2 de 3 · Etapa 5 de 8');
  assert.equal(linhaDoTopo(PASSOS8, null), 'Etapa 5 de 8');
  assert.equal(linhaDoTopo(PASSOS8.map((p) => ({ ...p, estado: 'feita' })), null), '');
});

test('entregasHtml: contagem, barra, chips, commit com link e título escapado; sem lista, nada', () => {
  const h = entregasHtml(ENTREGAS(1), { repo: 'dono/repo' });
  assert.match(texto(h), /^Entregas do plano 1 de 3/);
  assert.equal((h.match(/<i class="feita">/g) ?? []).length, 1);
  assert.deepEqual([...h.matchAll(/class="en-chip">(\w+)</g)].map((m) => m[1]), ['Feita', 'Fazendo', 'Falta']);
  assert.match(h, /href="https:\/\/github.com\/dono\/repo\/commit\/e41c0a7aa"[^>]*>e41c0a7</);
  assert.match(h, /Rota &lt;b&gt;x&lt;\/b&gt;/);
  assert.match(h, /C1–C3, C5/);
  assert.match(h, /aria-expanded="true"/);
  assert.match(entregasHtml(ENTREGAS(1), { aberto: false }), /<ol class="en-lista" id="entregas-lista" hidden>/);
  assert.doesNotMatch(entregasHtml(ENTREGAS(1)), /<a class="en-commit"/, 'sem repo, o commit vai sem link');
  assert.equal(entregasHtml(null), '');
  assert.equal(entregasHtml({ itens: [{ titulo: 'x', estado: 'inventado' }] }), '');
});
