// A tela Configurar por função: o que cabe na janela, o que grava na hora, o que espera o Salvar e o que acontece quando o
// servidor falha. A medida fina (texto cortado, botão em cima de botão) é da varredura (agente-varredura.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PERSONAGENS } from '../publico/personagens.mjs';
import { CHROME, fecharNavegador, montarTela, SENHA } from './agente-tela-teste.mjs';

const com = { skip: !CHROME, timeout: 60_000 };
test.after(fecharNavegador);
const segurar = () => { let soltar; const segura = new Promise((ok) => { soltar = ok; }); return { segura, soltar }; };
const partes = (posts) => posts.filter((x) => x.rota === '/api/agentes/parte').map((x) => x.corpo.dados);
const aviso = (p, texto) => p.locator('.toast', { hasText: texto }).waitFor();
const ligada = (p, seletor) => p.locator(seletor).getAttribute('aria-checked');

for (const idioma of ['pt', 'en']) test(`cabe inteira na janela, com as três colunas terminando juntas (${idioma})`, com, async (t) => {
  const { p, abrir } = await montarTela(t, { idioma });
  for (const id of ['revy', 'financas', 'desenvolvedor', 'vendas']) {
    await abrir(id);
    for (const [width, height] of [[1181, 680], [1280, 720], [1440, 780], [1635, 848], [1890, 940]]) {
      await p.setViewportSize({ width, height });
      const m = await p.evaluate(() => {
        const r = (s) => document.querySelector(s).getBoundingClientRect(), doc = document.documentElement;
        return { rola: doc.scrollHeight > innerHeight || doc.scrollWidth > innerWidth, fim: ['.cf-cena', '#cf-instrucoes', '#abre-pessoas'].map((s) => Math.round(r(s).bottom)), topo: ['.cf-cena', '#form', '#t-contas'].map((s) => Math.round(r(s).top)), textos: r('#cf-instrucoes').height, vaza: [...document.querySelectorAll('.cf-rot:not(:has(button)),#melhorar,.cf-app span,.cf-lin>span,.cf-canal')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${e.textContent} ${e.scrollWidth}>${e.clientWidth}`) };
      });
      const onde = `${id} ${width}x${height} ${JSON.stringify(m)}`;
      assert.equal(m.rola, false, onde);
      assert.ok(Math.max(...m.fim) - Math.min(...m.fim) <= 1, onde);
      assert.ok(m.fim[0] <= height, onde);
      assert.ok(m.textos >= 110, onde);
      assert.deepEqual(m.vaza, [], onde);
    }
  }
});

test('os campos têm respiro: 48 px de altura no computador, e o texto das Instruções não encosta na borda', com, async (t) => {
  const { p, abrir } = await montarTela(t);
  await p.setViewportSize({ width: 1635, height: 848 });
  await abrir('revy');
  assert.deepEqual(await p.evaluate(() => [Math.round(document.querySelector('.cf-tela .nome input').getBoundingClientRect().height), getComputedStyle(document.querySelector('#cf-instrucoes')).paddingTop]), [48, '14px']);
});

test('no celular: uma coluna, Salvar fixo no pé e nada atrás dele no fim da página', com, async (t) => {
  const { p, abrir } = await montarTela(t);
  await p.setViewportSize({ width: 390, height: 844 }); await abrir('financas');
  const pe = () => p.locator('#barra-salvar').evaluate((e) => { const r = e.getBoundingClientRect(); return [getComputedStyle(e).position, Math.round(innerHeight - r.bottom), r.top]; });
  assert.deepEqual((await pe()).slice(0, 2), ['fixed', 0]);
  await p.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const ultimo = await p.locator('#abre-pessoas').boundingBox();
  assert.ok(ultimo.y + ultimo.height <= (await pe())[2], 'a última casa fica acima do Salvar');
  const esquerda = await p.locator('.cf-cena,#form,#apps,#ajustes').evaluateAll((l) => [...new Set(l.map((e) => Math.round(e.getBoundingClientRect().left)))]);
  assert.equal(esquerda.length, 1, 'uma coluna só');
});

test('contas: um quadro por serviço com o número; a janela mostra nome e endereço, e a chave grava só aquela conta', com, async (t) => {
  const { p, abrir, posts } = await montarTela(t);
  await abrir('revy');
  assert.equal(await p.locator('#app-gmail b').textContent(), '3');
  await p.getByRole('button', { name: 'Gmail: 3 ligadas' }).click();
  const linhas = await p.locator('#dlg-contas li .cf-txt').evaluateAll((l) => l.map((e) => e.innerText));
  assert.deepEqual(linhas, ['Pessoal\nana@example.com', 'Trabalho\nana@northwind.example', 'Estúdio\noi@anastudio.example']);
  assert.equal(await p.locator('#dlg-contas a[href="/conexoes"]').textContent(), 'Conectar outra');
  await p.getByRole('switch', { name: 'Gmail, Trabalho, ana@northwind.example' }).click();
  await aviso(p, 'Salvo');
  assert.deepEqual(partes(posts), [{ conta: 'gmail_trabalho', ligada: false }]); assert.ok(posts[0].csrf);
  assert.equal(await p.locator('#app-gmail b').textContent(), '2');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.activeElement?.id === 'app-gmail'); // o quadro foi redesenhado; o foco volta ao novo
});

test('várias contas Gmail sem apelido: o e-mail separa uma da outra; a que o servidor não sabe o e-mail ganha número', com, async (t) => {
  const { p, abrir, posts, agentes } = await montarTela(t);
  const g = (id, endereco) => ({ id, toolkit: 'gmail', apelido: '', marca: null, ...(endereco && { endereco }) });
  agentes.opcoes = [g('g1', 'ana@example.com'), g('g2', 'ana@northwind.example'), g('g3'), g('g4')]; agentes.financas.contas = [g('g1')];
  await abrir('financas'); await p.locator('#app-gmail').click();
  assert.deepEqual(await p.locator('#dlg-contas li .cf-txt').evaluateAll((l) => l.map((e) => e.innerText)), ['ana@example.com', 'ana@northwind.example', 'Gmail (conta 1)', 'Gmail (conta 2)']);
  await p.getByRole('switch', { name: 'Gmail, ana@northwind.example' }).click(); await aviso(p, 'Salvo');
  assert.deepEqual(partes(posts), [{ conta: 'g2', ligada: true }]);
});

test('serviços demais: a última casa vira "+N" e abre a lista de todos', com, async (t) => {
  const { p, abrir, agentes } = await montarTela(t);
  agentes.muitas = true; await abrir('comprido');
  assert.equal(await p.locator('#apps > *').count(), 8);
  const mais = p.locator('#app-todas'), n = Number((await mais.textContent()).slice(1));
  await mais.click();
  assert.equal(await p.locator('#dlg-contas .cf-servico').count(), 7 + n, 'todos os serviços, os sete da tela também');
  const nomes = await p.locator('#dlg-contas li').evaluateAll((l) => l.map((e) => e.closest('ul').previousElementSibling.textContent + e.innerText));
  assert.equal(new Set(nomes).size, nomes.length, 'sem duas linhas iguais');
});

test('o servidor recusa: a chave volta, a tela diz por quê e o texto por salvar continua no campo', com, async (t) => {
  const { p, abrir, posts } = await montarTela(t, { api: (rota, corpo) => (corpo && rota === '/api/agentes/parte' ? { status: 500, json: { erro: 'O disco encheu.' } } : undefined) });
  await abrir('revy');
  await p.locator('#cf-instrucoes').fill('Texto por salvar.');
  await p.locator('[data-aprende]').click();
  await aviso(p, 'O disco encheu. Voltou ao que estava.');
  assert.equal(await ligada(p, '[data-aprende]'), 'true');
  await p.locator('#trocar-p').click(); await p.locator('#dlg-personagem [aria-label="Verde com o gráfico"]').click();
  await p.waitForFunction(() => document.querySelector('#cena').classList.contains('cor-revy'));
  await p.locator('#app-gmail').click(); await p.locator('[data-c=gmail_pessoal]').click();
  await p.waitForFunction(() => document.querySelector('[data-c=gmail_pessoal]').getAttribute('aria-checked') === 'true');
  await p.keyboard.press('Escape');
  await p.locator('#salvar').click(); await p.locator('#erro', { hasText: 'O disco encheu.' }).waitFor();
  assert.equal(await p.locator('#cf-instrucoes').inputValue(), 'Texto por salvar.');
  assert.equal(await p.locator('#salvar').isDisabled(), false, 'dá para tentar de novo');
  assert.deepEqual(partes(posts).at(-1), { instrucoes: 'Texto por salvar.' });
});

test('duas gravações seguidas com a primeira demorando: saem em ordem, cada uma só com a sua parte', com, async (t) => {
  const { segura, soltar } = segurar(); let vezes = 0;
  const { p, abrir, posts } = await montarTela(t, { api: async (rota, corpo) => { if (corpo && rota === '/api/agentes/parte' && ++vezes === 1) await segura; } });
  await abrir('revy');
  const chave = p.locator('[data-aprende]');
  await chave.click(); await chave.click();
  await p.locator('#cf-faz').fill('Outra frase.'); await p.locator('#salvar').click();
  await p.waitForFunction(() => document.querySelector('#salvar').textContent === 'Salvo');
  assert.deepEqual(partes(posts), [{ aprende: false }, { faz: 'Outra frase.' }], 'o segundo clique espera o primeiro; o Salvar não espera nenhum dos dois');
  soltar();
  await p.waitForFunction(() => !window.painelOcupado());
  assert.deepEqual(partes(posts), [{ aprende: false }, { faz: 'Outra frase.' }, { aprende: true }]);
  assert.equal(await ligada(p, '[data-aprende]'), 'true');
});

test('personagem e modelo gravam na hora; as setas do teclado escolhem', com, async (t) => {
  const { p, abrir, posts } = await montarTela(t);
  await abrir('revy');
  await p.locator('#trocar-p').focus(); await p.keyboard.press('Enter');
  assert.equal(await p.locator('#dlg-personagem [role=radio]').count(), PERSONAGENS.length);
  assert.equal(await p.evaluate(() => document.activeElement?.getAttribute('aria-checked')), 'true', 'o foco começa no atual');
  await p.keyboard.press('ArrowRight');
  await aviso(p, 'Salvo');
  const { personagem } = partes(posts)[0];
  assert.match(await p.locator('#boneco').getAttribute('src'), new RegExp(`/${personagem}\\.png`));
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#abre-modelo small').textContent(), 'Claude Opus, alto');
  await p.locator('#abre-modelo').click();
  await p.locator('#versoes').getByRole('radio', { name: 'Sonnet' }).click();
  await p.locator('#esforcos').getByRole('radio', { name: 'Baixo' }).click();
  await p.waitForFunction(() => !window.painelOcupado() || document.querySelector('#abre-modelo small').textContent === 'Claude Sonnet, baixo');
  await p.locator('#ias').getByRole('radio', { name: 'DeepSeek' }).click();
  await p.waitForFunction(() => document.querySelector('#abre-modelo small').textContent.startsWith('DeepSeek'));
  await p.waitForTimeout(200);
  const escolhas = posts.filter((x) => x.rota === '/api/perfil/preferencias').map((x) => x.corpo.escolha);
  assert.ok(escolhas.every((e) => e.agente === 'revy'));
  assert.ok(escolhas.some((e) => /sonnet/.test(e.modelo) && e.esforco === 'low'));
  assert.doesNotMatch(escolhas.at(-1).modelo, /sonnet/);
});

test('Desfazer volta o texto gravado; nome vazio não salva e diz por quê', com, async (t) => {
  const { p, abrir, posts } = await montarTela(t);
  await abrir('financas');
  await p.locator('#cf-nome').fill('  '); await p.locator('#salvar').click();
  await p.locator('#erro', { hasText: 'Escreva o nome.' }).waitFor();
  assert.equal(await p.evaluate(() => document.activeElement?.id), 'cf-nome');
  await p.locator('#desfazer').click();
  assert.equal(await p.locator('#cf-nome').inputValue(), 'Finanças');
  assert.equal(await p.locator('#salvar').textContent(), 'Salvo'); assert.equal(await p.locator('#desfazer').isVisible(), false);
  assert.deepEqual(posts, []);
});

test('sair com texto por salvar pergunta; Salvar e sair grava antes; sem mudança, o link vai direto', com, async (t) => {
  const { p, abrir, posts } = await montarTela(t);
  await abrir('financas');
  await p.locator('#cf-faz').fill('Outra frase.');
  await p.locator('.cf-volta').click();
  await p.getByRole('heading', { name: 'Sair sem salvar?' }).waitFor();
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#cf-faz').inputValue(), 'Outra frase.'); assert.match(p.url(), /\/agente\?id=financas/);
  await p.locator('.cf-volta').click(); await p.getByRole('button', { name: 'Salvar e sair' }).click();
  await p.waitForURL('**/conversa?agente=financas');
  assert.deepEqual(partes(posts), [{ faz: 'Outra frase.' }]);
  await abrir('financas'); await p.locator('#cf-faz').fill('Mais uma.'); await p.locator('.cf-volta').click();
  await p.getByRole('button', { name: 'Sair sem salvar' }).click(); await p.waitForURL('**/conversa?agente=financas');
  await abrir('financas'); await p.locator('.cf-volta').click(); await p.waitForURL('**/conversa?agente=financas');
  assert.equal(partes(posts).length, 1);
});

test('fechar a aba com texto por salvar: o navegador pergunta; sem mudança, não', com, async (t) => {
  const { p, abrir } = await montarTela(t); let perguntas = 0;
  p.on('dialog', (d) => { perguntas++; assert.equal(d.type(), 'beforeunload'); return d.accept(); });
  await abrir('financas'); await p.locator('#cf-faz').click(); await p.reload(); await p.locator('#cf-faz').waitFor();
  assert.equal(perguntas, 0);
  await p.locator('#cf-faz').fill('Outra frase.'); await p.reload();
  assert.equal(perguntas, 1);
});

const TERMINAL = 'Este agente tem terminal. Pelo terminal ele pode tudo na máquina onde o Revy Agents roda, sem exceção e sem perguntar: gastar, apagar, trocar senhas e mudar esta própria escolha.';
test('Age sozinho: a dica diz o perigo e a pergunta usa o nome do agente; o parágrafo do terminal só em quem tem', com, async (t) => {
  const { p, abrir } = await montarTela(t);
  for (const [id, nome, terminal] of [['revy', 'Revy', false], ['financas', 'Finanças', false], ['desenvolvedor', 'Desenvolvedor', true]]) {
    await abrir(id);
    assert.equal(await p.locator('#sozinho small').textContent(), 'Só pergunta antes de gastar dinheiro, apagar de vez ou mudar senha e acesso. É perigoso: ligue só em agente em que você confia.');
    assert.equal(await p.locator('#sozinho').evaluate((e) => Boolean(e.previousElementSibling.querySelector('[data-aprende]'))), true, 'embaixo de Aprende com você');
    await p.locator('[data-sozinho]').click();
    assert.equal(await p.locator('#dlg-certeza h2').textContent(), 'Tem certeza?');
    assert.deepEqual(await p.locator('#dlg-certeza-p p').allTextContents(), [`${nome} vai mandar mensagens, publicar e mexer nas suas contas sem perguntar. Um e-mail ou site mal-intencionado pode enganar ele. Só pergunta antes de gastar dinheiro, apagar de vez ou mudar senha e acesso.`, ...(terminal ? [TERMINAL] : [])]);
    assert.equal(await p.getByLabel('Sua senha do painel').getAttribute('type'), 'password');
    assert.equal(await p.evaluate(() => document.activeElement.hasAttribute('data-nao')), true, 'o foco cai no Cancelar');
    await p.locator('#dlg-certeza [data-nao]').click();
  }
});

test('Age sozinho ligado é discreto: a linha, o ícone e a chave mudam, a caixa e o título não; o menu ganha o triângulo', com, async (t) => {
  const { p, abrir, posts } = await montarTela(t);
  await abrir('revy');
  const cara = () => p.evaluate(() => { const c = (s) => getComputedStyle(document.querySelector(s)); return { fundo: c('#sozinho').backgroundColor, sombra: c('#sozinho').boxShadow, borda: c('#sozinho').borderTopWidth, cena: c('#cena').boxShadow + c('#cena').outlineStyle, titulo: document.querySelector('h1').innerHTML }; });
  const antes = await cara();
  await p.locator('[data-sozinho]').click();
  // Até o painel dizer se há senha, o botão espera e o Enter não vale.
  await p.locator('#cf-senha').fill(SENHA); await p.locator('#dlg-certeza [data-sim]:enabled').waitFor(); await p.keyboard.press('Enter');
  await p.locator('#sozinho.on').waitFor();
  assert.deepEqual(posts.map((x) => x.corpo), [{ id: 'revy', autonomia: 'sozinho', senha: SENHA }]);
  assert.equal(await p.locator('#sozinho small').textContent(), 'Ligado: envia e publica sem perguntar a você.');
  assert.equal(await p.locator('#cf-senha').inputValue(), '', 'a senha não fica na tela');
  assert.deepEqual(await cara(), antes);
  await p.locator('#sb [aria-label*="Revy"][aria-label*="age sozinho"], #sb a:has(.sb-so)').first().waitFor();
});

test('Age sozinho recusado pelo servidor continua desligado, com a frase dentro da pergunta', com, async (t) => {
  let resposta = { status: 403, json: { erro: 'Senha errada.' } };
  const { p, abrir } = await montarTela(t, { api: (rota, corpo) => (corpo && rota === '/api/agentes/autonomia' ? resposta : undefined) });
  await abrir('revy');
  await p.locator('[data-sozinho]').click();
  const pergunta = p.locator('#dlg-certeza');
  for (resposta of [resposta, { status: 429, json: { erro: 'Muitas tentativas. Aguarde um minuto e tente de novo.' } }, { status: 503, json: { erro: 'Não deu para gravar.' } }]) {
    await p.locator('#cf-senha').fill('errada'); await pergunta.locator('[data-sim]').click();
    await pergunta.getByRole('alert').getByText(resposta.json.erro).waitFor();
    assert.equal(await pergunta.isVisible(), true);
    assert.equal(await p.evaluate(() => { const e = document.activeElement; return e.id === 'cf-senha' && e.selectionEnd - e.selectionStart; }), 6, 'a senha fica marcada para escrever por cima');
  }
  await p.keyboard.press('Escape');
  assert.equal(await ligada(p, '[data-sozinho]'), 'false'); assert.equal(await p.locator('#sb .sb-so').count(), 0);
  await p.locator('[data-sozinho]').click();
  assert.equal(await p.locator('#cf-senha').inputValue(), ''); assert.equal(await pergunta.getByRole('alert').count(), 0, 'abre limpa de novo');
});

test('Sempre deixar: a lista abre com o serviço de cada ação, e "Voltar a perguntar" tira uma', com, async (t) => {
  const { p, abrir, posts } = await montarTela(t);
  await abrir('revy');
  assert.equal(await p.locator('#sempre .brand-chip').count(), 2);
  await p.locator('#sempre').click();
  assert.deepEqual(await p.locator('#dlg-sempre .cf-txt').evaluateAll((l) => l.map((e) => e.innerText)), ['Criar um evento na Google Agenda\nTrabalho', 'Atualizar no Notion\nEspaço do estúdio']);
  await p.getByRole('button', { name: /^Voltar a perguntar: criar um evento/ }).click();
  await aviso(p, 'Salvo');
  assert.deepEqual(posts.map((x) => x.corpo), [{ id: 'revy', tirar: 'composio__googlecalendar_create_event@ca_2' }]);
  assert.equal(await p.locator('#dlg-sempre [data-tirar]').count(), 1); assert.equal(await p.locator('#sempre .brand-chip').count(), 1);
});

test('dado estranho no nome, na conta e na pessoa nunca vira HTML', com, async (t) => {
  const mau = '<img src=x onerror=alert(1)>';
  const { p, abrir, agentes } = await montarTela(t, { api: (rota) => (rota === '/api/pessoas' ? { json: { pessoas: [{ id: 'ana', nome: mau, papel: 'dono' }, { id: 'marco', nome: mau, papel: 'colaborador', agentes: ['financas'] }] } } : rota === '/api/rotinas' ? { json: { rotinas: [{ id: 'r', agente: 'financas', nome: mau, quando: mau, ligada: true }] } } : undefined) });
  Object.assign(agentes.financas, { nome: mau, contas: [{ id: 'z', toolkit: 'gmail', apelido: mau }], sempre: [{ acao: 'composio__gmail_send_email', frase: mau }] });
  await abrir('financas');
  await p.locator('[data-sozinho]').click(); assert.ok((await p.locator('#dlg-certeza-p').textContent()).startsWith(`${mau} vai mandar`)); await p.keyboard.press('Escape');
  await p.locator('#app-gmail').click(); await p.keyboard.press('Escape');
  assert.equal(await p.locator('main img[src="x"], dialog img[src="x"]').count(), 0);
  assert.equal(await p.locator('h1').textContent(), `Configurar ${mau}`);
});

test('quem não é dono não configura, nem o agente que pode usar', com, async (t) => {
  const { p, url } = await montarTela(t, { quem: 'bia' });
  await p.goto(`${url}/agente?id=financas`);
  await p.waitForFunction(() => location.pathname !== '/agente' || document.querySelector('.nao-existe'));
  assert.equal(await p.locator('#form, [data-sozinho], #apps').count(), 0);
  const csrf = 'x', codigos = await p.evaluate(async (c) => Promise.all(['parte', 'autonomia', 'salvar'].map(async (r) => (await fetch(`/api/agentes/${r}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': c }, body: JSON.stringify({ id: 'financas', dados: { nome: 'X' }, autonomia: 'sozinho', senha: 'senha-de-teste-123' }) })).status)), csrf);
  assert.deepEqual(codigos, [401, 401, 401]); // deixou de ser dona: a sessão acabou
});
