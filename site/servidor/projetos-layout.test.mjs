// A página Projetos no servidor de verdade: cabe em 1440, 390 e 320 (claro e escuro, PT e EN), os fluxos inteiros
// e o que aparece enquanto o servidor demora, falha ou não responde.
// FOTOS=<pasta> guarda as fotos dos estados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { CHROME, fecharNavegador, subir } from './projetos-cenario.mjs';

test.after(fecharNavegador);
const opcoes = { skip: !CHROME, timeout: 90000 };
const foto = async (p, nome) => { if (process.env.FOTOS) { await p.waitForTimeout(250); await p.screenshot({ path: join(process.env.FOTOS, `${nome}.png`) }); } };
const json = async (raiz, rel) => JSON.parse(await readFile(join(raiz, rel), 'utf8'));
const texto = (raiz, rel) => readFile(join(raiz, rel), 'utf8');
const atrasar = (p, padrao, ms) => p.route(padrao, async (r) => { await new Promise((ok) => setTimeout(ok, ms)); await r.continue().catch(() => {}); });
const erro500 = (p, padrao) => p.route(padrao, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ erro: 'O servidor tropeçou.' }) }));
const fechada = (p) => p.waitForFunction(() => !document.querySelector('dialog[open]'));
const esperar = async (vale, ms = 9000) => { for (const fim = Date.now() + ms; !(await vale());) { assert.ok(Date.now() < fim, 'não aconteceu a tempo'); await new Promise((ok) => setTimeout(ok, 50)); } };
const abrirProjeto = async (p, slug = 'revy') => { await p.click(`.proj[data-v="${slug}"]`); await p.waitForSelector('.tela:not(.esqueleto) .quadros'); };

// Nada passa da largura da tela, nem na página nem dentro da janela aberta.
async function cabe(p, onde) {
  const fora = await p.evaluate(() => {
    const largura = document.documentElement.clientWidth, d = document.querySelector('dialog[open]'), raiz = d ?? document.querySelector('main');
    const ruins = [...raiz.querySelectorAll('button, a, h1, h2, input, textarea, .proj, .quadro, .ag, .pj, .lin')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width && (r.left < -.5 || r.right > largura + .5) && !e.closest('.turma, .cal, [hidden]');
    }).map((e) => `${e.tagName}.${e.className} ${Math.round(e.getBoundingClientRect().right)}`);
    if (d && d.querySelector('.cf-d-meio').scrollWidth > d.querySelector('.cf-d-meio').clientWidth) ruins.push('a janela rola de lado');
    if (document.documentElement.scrollWidth > largura) ruins.push(`a página rola de lado (${document.documentElement.scrollWidth})`);
    return ruins;
  });
  assert.deepEqual(fora, [], onde);
}
// Quadros na mesma linha começam e terminam juntos.
const caixas = (p, sel) => p.locator(sel).evaluateAll((es) => es.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.right), Math.round(r.bottom)]; }));

for (const [largura, altura, tema, idioma] of [[1440, 900, 'dark', null], [1440, 900, 'light', 'en'], [390, 844, 'light', null], [390, 844, 'dark', 'en'], [320, 700, 'dark', null], [320, 700, 'light', 'en']]) {
  test(`cabe em ${largura}, ${tema}, ${idioma ?? 'pt'}: lista, projeto e janelas`, opcoes, async (t) => {
    const { p, semErros } = await subir(t, { largura, altura, tema, idioma });
    const nome = (n) => `${largura}-${tema}-${idioma ?? 'pt'}-${n}`;
    await p.waitForSelector('.proj .pilha');
    await cabe(p, 'lista'); await foto(p, nome('lista'));
    const [cartao] = await caixas(p, '.proj'), [grade] = await caixas(p, '.grade'), [cab] = await caixas(p, '.cabeca');
    assert.ok(cartao[3] - cartao[1] <= 240, `cartão de ${cartao[3] - cartao[1]}px`);
    assert.ok(grade[1] - cab[3] <= 32, 'a grade começa no topo');
    assert.equal(await p.locator('h1').textContent(), idioma ? 'Projects' : 'Projetos');
    await abrirProjeto(p);
    await p.waitForSelector('.pedido');
    assert.equal(await p.evaluate(() => scrollY), 0, 'o projeto abre no topo');
    await cabe(p, 'projeto'); await foto(p, nome('projeto'));
    await p.click('.cena .trocar'); await p.waitForSelector('#dlg-acesso .ag b');
    const partidos = await p.locator('#dlg-acesso .ag b').evaluateAll((es) => es.filter((e) => e.getBoundingClientRect().height > 25 && !e.textContent.includes(' ')).map((e) => e.textContent));
    assert.deepEqual(partidos, [], 'nome de agente partido no meio');
    await p.keyboard.press('Escape'); await fechada(p);
    if (largura === 1440) {
      const [a, b, c, d] = await caixas(p, '.quadro'), [cena] = await caixas(p, '.cena');
      assert.deepEqual([a[1], a[3], c[1], c[3], a[0], a[2]], [b[1], b[3], d[1], d[3], c[0], c[2]], 'os quatro quadros em grade');
      assert.deepEqual([cena[1], cena[3]], [a[1], c[3]], 'a cena tem a altura dos quadros');
      assert.equal(await p.evaluate(() => document.querySelector('main').scrollHeight - document.querySelector('main').clientHeight), 0, 'o projeto cabe em uma tela');
    }
    for (const [sel, n] of [['[data-quadro=instrucoes] h2 button', 'instrucoes'], ['[data-quadro=pendencias] h2 button', 'pendencias'], ['[data-quadro=memoria] h2 button', 'memoria'], ['[data-quadro=arquivos] h2 button', 'arquivos'], ['.outra', 'conversas'], ['.nova-c', 'com-quem'], ['.cena .trocar', 'quem-pode-ver'], ['.titulo [data-a=editar]', 'editar']]) {
      await p.click(sel);
      await p.waitForSelector('dialog[open] :is(.lista, .elenco, textarea, .cara)');
      await cabe(p, n); await foto(p, nome(n));
      // alvo de toque: todo botão da janela tem 44px de um lado ou de outro (a bolinha estende o alvo por fora)
      const pequenos = await p.locator('dialog[open] :is(button, a.cf-bt):not(.bola):visible').evaluateAll((es) => es.filter((e) => e.getBoundingClientRect().height < 39.5).map((e) => e.outerHTML.slice(0, 80)));
      assert.deepEqual(pequenos, [], `alvos em ${n}`);
      await p.keyboard.press('Escape'); await fechada(p);
    }
    semErros();
  });
}

test('menu do nome: Projetos está nele, aceso na página, e a barra cabe em 1440×700 e no celular', opcoes, async (t) => {
  const { p } = await subir(t, { largura: 1440, altura: 700 });
  assert.equal(await p.locator('.sb-secoes [data-s=projetos]').count(), 0);
  await p.click('#eu-botao');
  await p.waitForSelector('#eu-menu [data-s=projetos]', { state: 'visible' });
  assert.equal(await p.locator('#eu-menu [data-s=projetos]').getAttribute('aria-current'), 'page');
  const [pe] = await caixas(p, '.sb-eu');
  assert.ok(pe[3] <= 700, `o rodapé da barra em ${pe[3]}`);
  const [menu] = await caixas(p, '#eu-menu'), [item] = await caixas(p, '#eu-menu [data-s=projetos]');
  assert.ok(item[2] <= menu[2] - 8 && item[3] - item[1] === 44, `o item ${item} no menu ${menu}`);
  await foto(p, '1440x700-barra');
  const c = await subir(t, { largura: 390, altura: 700 });
  await c.p.click('.sb-abrir');
  await c.p.click('#eu-botao');
  await c.p.waitForSelector('#eu-menu [data-s=projetos]', { state: 'visible' });
  const [m] = await caixas(c.p, '#eu-menu');
  assert.ok(m[1] >= 0 && m[3] <= 700, `o menu vai de ${m[1]} a ${m[3]}`);
  await foto(c.p, '390-gaveta');
});

test('criar: só o nome, cor e ícone sorteados que dá para trocar, e um clique duplo cria um só', opcoes, async (t) => {
  const { p, raiz, pedidos, semErros } = await subir(t);
  await atrasar(p, '**/api/projetos/criar', 800);
  await p.click('[data-a=criar]');
  assert.equal(await p.locator('[form=f-criar]').isDisabled(), true);
  await p.fill('#janela input[name=nome]', 'consultoria');
  await p.click('[form=f-criar]');
  assert.equal(await p.locator('#janela .falha').textContent(), 'Já existe um projeto com esse nome.');
  await p.fill('#janela input[name=nome]', 'Viagem de julho');
  await p.click('[data-a=trocar-cara]');
  await p.click('.paleta [data-v="#0f9f95"]'); await p.click('.paleta.icones [data-v=casa]');
  await cabe(p, 'novo projeto com a paleta'); await foto(p, 'novo-projeto-trocar');
  await p.locator('[form=f-criar]').dblclick();
  await p.waitForSelector('[form=f-criar][aria-busy=true] .anel');
  await foto(p, 'espera-criando');
  assert.equal(await p.locator('#janela [data-fechar]').isDisabled(), true);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#janela[open]').count(), 1, 'gravando, o Esc não fecha');
  await p.waitForSelector('.titulo h1:text("Viagem de julho")');
  assert.equal(pedidos.filter((x) => x.rota === '/api/projetos/criar').length, 1);
  const f = await json(raiz, 'Projects/viagem-de-julho/projeto.json');
  assert.deepEqual([f.cor, f.icone], ['#0f9f95', 'casa']);
  await p.waitForSelector('.sem-nada');
  await foto(p, 'recem-criado');
  semErros();
});

test('editar: nome e frase, falha mantém o que foi digitado, e fechar com mudança pergunta', opcoes, async (t) => {
  const { p, raiz } = await subir(t);
  await abrirProjeto(p);
  await p.click('.titulo [data-a=editar]');
  await p.fill('#janela input[name=nome]', 'Revy novo');
  await p.fill('#janela input[name=descricao]', 'O painel e o site');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#janela .aviso').textContent(), 'Fechar sem salvar?');
  await foto(p, 'sem-salvar');
  await p.click('[data-a=ficar]');
  await erro500(p, '**/api/projetos/salvar');
  await p.click('[form=f-editar]');
  await p.waitForSelector('#janela .falha:text("O servidor tropeçou.")');
  assert.equal(await p.inputValue('#janela input[name=nome]'), 'Revy novo');
  await foto(p, 'erro-editar');
  await p.unroute('**/api/projetos/salvar');
  await p.click('[form=f-editar]'); await fechada(p);
  await p.waitForSelector('.titulo h1:text("Revy novo")');
  const f = await json(raiz, 'Projects/revy/projeto.json');
  assert.deepEqual([f.nome, f.descricao, f.icone, f.cor], ['Revy novo', 'O painel e o site', 'revy', '#d6336c']);
});

test('arquivar: confirma, some da lista, Desfazer devolve; sem Desfazer, arquiva', opcoes, async (t) => {
  const { p, raiz } = await subir(t);
  await abrirProjeto(p, 'faculdade');
  const arquivar = async () => { await p.click('.titulo [data-a=editar]'); await p.click('[data-a=arquivar]'); await p.click('[data-a=arquivar-sim]'); await p.waitForSelector('.grade'); };
  await arquivar();
  assert.equal(await p.locator('[data-v=faculdade]').count(), 0);
  await p.click('.toast-acao');
  await p.waitForSelector('[data-v=faculdade]');
  assert.ok(existsSync(join(raiz, 'Projects/faculdade')));
  await abrirProjeto(p, 'faculdade');
  await arquivar();
  await esperar(() => existsSync(join(raiz, 'Archives/projetos/faculdade')));
  assert.equal(await p.locator('[data-v=faculdade]').count(), 0);
});

test('instruções e Melhorar com IA: grava, desfaz a sugestão e não perde texto na falha', opcoes, async (t) => {
  const { p, raiz } = await subir(t);
  await abrirProjeto(p);
  await p.route('**/api/projetos/melhorar', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ texto: 'Texto melhorado.' }) }));
  await p.click('[data-quadro=instrucoes] h2 button');
  assert.equal(await p.locator('[data-a=salvar-texto]').isDisabled(), true);
  await p.click('[data-a=melhorar]');
  await p.click('[data-a=usar]');
  assert.equal(await p.inputValue('#janela textarea'), 'Texto melhorado.');
  await p.click('[data-a=desfazer-ia]');
  assert.match(await p.inputValue('#janela textarea'), /^Este é o projeto/);
  await p.fill('#janela textarea', 'Falar simples.');
  await atrasar(p, '**/api/projetos/salvar', 700);
  await p.locator('[data-a=salvar-texto]').dblclick();
  await p.waitForSelector('[data-a=salvar-texto][aria-busy=true] .anel');
  await foto(p, 'espera-salvando-texto');
  await fechada(p);
  assert.equal((await texto(raiz, 'Projects/revy/INSTRUCOES.md')).trim(), 'Falar simples.');
  await p.waitForSelector('.texto-c:text("Falar simples.")');
});

test('pendências e memória: anotar com data, resolver com Desfazer, e o sim do que um agente aprendeu', opcoes, async (t) => {
  const { p, raiz, pedidos } = await subir(t);
  await abrirProjeto(p);
  const memoria = () => texto(raiz, 'Projects/revy/MEMORY.md');
  await p.click('[data-quadro=pendencias] h2 button');
  await p.fill('#janela .nova input', 'Ligar para o contador amanhã');
  await p.click('#janela .nova [type=submit]');
  await p.waitForSelector('#janela .lista .t:text("Ligar para o contador")');
  assert.match(await memoria(), /pendência · até 2026-12-25 · você\]: Ligar para o contador/);
  await p.fill('#janela .nova input', 'Mandar a nota até 5/1');
  await p.press('#janela .nova input', 'Enter');
  await p.waitForSelector('#janela .lista .t:text("Mandar a nota")');
  assert.match(await memoria(), /prazo · até 2027-01-05 · você\]: Mandar a nota/);
  const linha = p.locator('#janela .lista li', { hasText: 'Gravar o vídeo' });
  await linha.locator('.bola').click();
  assert.equal(await linha.count(), 0);
  await p.click('.toast-acao');
  assert.equal(await linha.count(), 1);
  assert.equal(pedidos.filter((x) => x.rota === '/api/projetos/fato-acao').length, 0, 'desfeito, nada foi gravado');
  await linha.locator('.bola').click();
  // espera a resposta, e não o arquivo: no Windows, ler enquanto o servidor troca o arquivo faz a gravação falhar
  const resolveu = await p.waitForResponse((r) => r.url().endsWith('/api/projetos/fato-acao'), { timeout: 15000 });
  assert.equal(resolveu.status(), 200);
  assert.match(await memoria(), /resolvido 2026-12-24\]: Gravar o vídeo/);
  await p.keyboard.press('Escape'); await fechada(p);
  await p.click('.quadro .pedido .sim');
  await p.waitForSelector('.quadro .pedido', { state: 'detached' });
  assert.match(await memoria(), /instalador do Windows/);
  await p.click('[data-quadro=memoria] h2 button');
  await p.fill('#janela .nova input', 'O domínio vence em março');
  await p.click('#janela .nova [type=submit]');
  await p.waitForSelector('#janela .lista .t:has-text("O domínio vence em março")');
  assert.match(await memoria(), /\[decisão · você\]: O domínio vence em março/);
});

test('regras da casa: uma por linha; o que sai é apagado e o que entra é guardado', opcoes, async (t) => {
  const { p, raiz } = await subir(t);
  await p.click('[data-a=casa]');
  await p.waitForSelector('#janela textarea');
  assert.equal(await p.inputValue('#janela textarea'), 'Responda em português simples.\nNunca apague nada sem perguntar.');
  await p.fill('#janela textarea', 'Responda em português simples.\nAvise antes de publicar.');
  await p.click('[data-a=salvar-texto]'); await fechada(p);
  const m = await texto(raiz, 'MEMORY.md');
  assert.match(m, /Avise antes de publicar/); assert.doesNotMatch(m, /Nunca apague/);
});

test('arquivos: cada um mostra a espera, o recusado diz o porquê, e apagar tem Desfazer', opcoes, async (t) => {
  const { p, raiz } = await subir(t);
  await abrirProjeto(p);
  await atrasar(p, '**/api/projetos/arquivo', 700);
  await p.click('[data-quadro=arquivos] h2 button');
  await p.setInputFiles('#janela [data-arquivos]', [{ name: 'nota.txt', mimeType: 'text/plain', buffer: Buffer.from('oi') }, { name: 'virus.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('x') }]);
  await p.waitForSelector('#janela .enviando .anel');
  await foto(p, 'espera-anexando');
  await p.waitForSelector('#janela .lista .t:text("nota.txt")');
  assert.match(await p.locator('#janela .falha').textContent(), /virus\.exe/);
  await foto(p, 'erro-anexar');
  await p.click('#janela .lista li:has-text("nota.txt") [data-a=apagar-arquivo]');
  await p.click('.toast-acao');
  await p.waitForSelector('#janela .lista .t:text("nota.txt")');
  await p.click('#janela .lista li:has-text("nota.txt") [data-a=apagar-arquivo]');
  await esperar(() => !existsSync(join(raiz, 'Projects/revy/arquivos/nota.txt')));
});

test('quem pode ver: os cliques só marcam, um Salvar manda tudo, Todos pergunta uma vez e o outro lado vê', opcoes, async (t) => {
  const { p, raiz, url, pedidos, semErros } = await subir(t);
  await abrirProjeto(p);
  await p.click('.cena .trocar');
  const salvar = p.locator('#dlg-acesso [data-a=salvar]'), tile = (id) => p.locator(`#dlg-acesso .ag[data-v=${id}]`);
  await p.waitForSelector('#dlg-acesso .ag');
  assert.equal(await salvar.isDisabled(), true);
  assert.equal(await tile('revy').count(), 0, 'a Revy é fixa');
  await tile('nutricionista').click(); await tile('atendimento').click();
  assert.equal(pedidos.length, 0, 'clicar só marca');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#dlg-acesso .aviso').textContent(), 'Fechar sem salvar?');
  await p.click('#dlg-acesso [data-a=ficar]');
  await salvar.click();
  assert.match(await p.locator('#dlg-acesso .aviso').textContent(), /^Nutricionista está em Todos/);
  await foto(p, 'acesso-confirma-todos');
  await atrasar(p, '**/api/projetos/acesso/projeto', 3000);
  await p.locator('#dlg-acesso [data-sim]').dblclick();
  await p.waitForSelector('#dlg-acesso [data-sim][aria-busy=true] .anel');
  await foto(p, 'espera-acesso');
  assert.equal(await tile('nutricionista').isDisabled(), true);
  assert.equal(await p.locator('#dlg-acesso [data-fechar]').isDisabled(), true);
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
  assert.equal(await p.locator('#dlg-acesso[open]').count(), 1);
  await fechada(p);
  assert.deepEqual(pedidos.map((x) => x.rota), ['/api/projetos/acesso/projeto']);
  assert.deepEqual(pedidos[0].corpo, { projeto: 'revy', mudancas: [{ agente: 'nutricionista', ve: false }, { agente: 'atendimento', ve: true }] });
  // do lado do agente
  await p.goto(url + '/agente?id=nutricionista');
  await p.waitForSelector('#abre-projetos small:text("7 de 8")');
  await foto(p, 'agente-linha-projetos');
  await p.click('#abre-projetos');
  await p.waitForSelector('#dlg-acesso .pj');
  assert.equal(await p.locator('#dlg-acesso [data-v=revy]').getAttribute('aria-pressed'), 'false');
  await p.click('#dlg-acesso [data-v=revy]');
  await p.click('#dlg-acesso [data-a=salvar]'); await fechada(p);
  await p.waitForSelector('#abre-projetos small:text("8 de 8")');
  assert.deepEqual(pedidos.at(-1).corpo, { agente: 'nutricionista', mudancas: [{ projeto: 'revy', ve: true }] });
  // Desfazer volta
  await p.click('.toast-acao');
  await p.waitForSelector('#abre-projetos small:text("7 de 8")');
  await p.goto(url + '/projetos?projeto=revy');
  await p.waitForSelector('.cena .turma img');
  assert.equal(await p.locator('.cena .turma img[alt=Nutricionista]').count(), 0);
  semErros();
});

test('popup do agente: Todos ↔ escolhidos, erro 500 e sem resposta mantêm as marcas', opcoes, async (t) => {
  const { p, ctx, url, pedidos } = await subir(t);
  // o prazo de 30 s do pedido vira 1,5 s para o teste não esperar
  await ctx.addInitScript(() => { const o = window.setTimeout.bind(window); window.setTimeout = (f, ms, ...a) => o(f, ms === 30000 ? 1500 : ms, ...a); });
  await p.goto(url + '/agente?id=revy');
  await p.waitForSelector('#abre-projetos small:text("Todos")');
  await p.click('#abre-projetos'); await p.waitForSelector('#dlg-acesso .pj');
  assert.equal(await p.locator('#dlg-acesso button.pj').count(), 0, 'a Revy vê todos e não muda');
  assert.equal(await p.locator('#dlg-acesso [data-a=salvar]').count(), 0);
  await p.keyboard.press('Escape'); await fechada(p);
  await p.goto(url + '/agente?id=financas');
  await p.waitForSelector('#abre-projetos small:text("2 de 8")');
  await p.click('#abre-projetos'); await p.waitForSelector('#dlg-acesso .pj');
  const salvar = p.locator('#dlg-acesso [data-a=salvar]');
  await p.click('#dlg-acesso [data-a=modo][data-v=todos]');
  await erro500(p, '**/api/projetos/acesso');
  await salvar.click();
  await p.waitForSelector('#dlg-acesso .falha:text("O servidor tropeçou.")');
  assert.equal(await p.locator('#dlg-acesso [data-v=todos][data-a=modo]').getAttribute('aria-checked'), 'true');
  await foto(p, 'erro-acesso');
  await p.unroute('**/api/projetos/acesso');
  await p.route('**/api/projetos/acesso', (r) => (r.request().method() === 'POST' ? null : r.continue()));
  await salvar.click();
  await p.waitForSelector('#dlg-acesso .falha:text("O servidor não respondeu. Tente de novo.")');
  assert.equal(await salvar.isEnabled(), true);
  await p.unroute('**/api/projetos/acesso');
  await salvar.click(); await fechada(p);
  assert.deepEqual(pedidos.at(-1).corpo, { agente: 'financas', projetos: 'todos' });
  await p.waitForSelector('#abre-projetos small:text("Todos")');
});

test('Nova conversa abre o chat já no projeto, só com quem o vê', opcoes, async (t) => {
  const { p, url } = await subir(t);
  await abrirProjeto(p, 'consultoria');
  await p.click('.nova-c');
  assert.deepEqual(await p.locator('#janela .ag b').allTextContents(), ['Revy', 'Desenvolvedor', 'Prospecção', 'Nutricionista', 'Finanças']);
  assert.equal(await p.locator('#janela .ag', { hasText: 'Finanças' }).getAttribute('href'), '/conversa?agente=financas&projeto=consultoria');
  assert.equal(await p.locator('#janela .ag', { hasText: 'Revy' }).getAttribute('href'), '/conversa?projeto=consultoria');
  // segura a troca de página, para dar para olhar a espera
  await p.evaluate(() => document.addEventListener('click', (e) => e.preventDefault(), { capture: true }));
  await p.locator('#janela .ag', { hasText: 'Finanças' }).click();
  await p.waitForSelector('#janela .ag[aria-busy=true] .anel');
  await foto(p, 'espera-nova-conversa');
  await p.goto(url + '/conversa?agente=financas&projeto=consultoria');
  await p.waitForSelector('#chip-projeto .cv-projeto-nome:text("Consultoria")');
  assert.equal(await p.locator('#chip-projeto .cv-projeto-icone svg').count(), 1, 'o ícone desenhado, não o nome dele');
});

test('espera ao abrir: esqueleto do tamanho do que vem, só depois de 150 ms, e falha com Tentar de novo', opcoes, async (t) => {
  const { p, url } = await subir(t);
  await atrasar(p, /\/api\/projetos$/, 3000);
  await p.goto(url + '/projetos', { waitUntil: 'commit' });
  await p.waitForSelector('.esqueleto .proj', { state: 'attached' });
  await p.waitForSelector('.esqueleto .proj', { state: 'visible' });
  await foto(p, 'espera-lista');
  const [antes] = await caixas(p, '.esqueleto .proj');
  await p.waitForSelector('.proj h2');
  const [depois] = await caixas(p, '.proj');
  assert.deepEqual([antes[0], antes[1], antes[2]], [depois[0], depois[1], depois[2]], 'o cartão não pula');
  await p.unroute(/\/api\/projetos$/);
  await atrasar(p, /\/api\/projetos\/revy$/, 3000);
  await p.click('[data-v=revy]');
  await p.waitForSelector('.esqueleto .quadro', { state: 'visible' });
  await foto(p, 'espera-projeto');
  const q = await caixas(p, '.esqueleto .quadro');
  await p.waitForSelector('.itens');
  assert.deepEqual(await caixas(p, '.quadro'), q, 'os quadros não pulam');
  await p.unroute(/\/api\/projetos\/revy$/);
  await erro500(p, /\/api\/projetos\/faculdade$/);
  await p.click('.volta'); await p.click('[data-v=faculdade]');
  await p.waitForSelector('.deu-errado [role=alert]:text("O servidor tropeçou.")');
  await foto(p, 'erro-abrir');
  await p.unroute(/\/api\/projetos\/faculdade$/);
  await p.click('[data-a=reler]');
  await p.waitForSelector('.tela:not(.esqueleto) .quadros');
});

test('sem permissão para o acesso (não é o dono): sem Quem pode ver e Nova conversa direto na Revy', opcoes, async (t) => {
  const { p, url, semErros } = await subir(t, { memoria: false });
  await p.route('**/api/projetos/acesso', (r) => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ erro: 'Só o dono.' }) }));
  await p.goto(url + '/projetos?projeto=consultoria');
  await p.waitForSelector('.nova-c[href="/conversa?projeto=consultoria"]');
  assert.equal(await p.locator('.cena .trocar').count(), 0);
  assert.equal(await p.locator('.quadro').count(), 2, 'sem o módulo de memória, só Instruções e Arquivos');
  await cabe(p, 'sem permissão'); await foto(p, 'sem-permissao');
  semErros();
});

test('imagem do projeto: aparece na prévia, vai junto ao criar, fica no cartão e dá para tirar', opcoes, async (t) => {
  const { p, raiz, semErros } = await subir(t);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpMIQAAAABJRU5ErkJggg==', 'base64');
  const carregou = (sel) => p.waitForFunction((s) => { const i = document.querySelector(s); return i && i.complete && i.naturalWidth > 0; }, sel);
  await p.click('[data-a=criar]');
  await p.fill('#janela input[name=nome]', 'Com foto');
  await p.click('[data-a=trocar-cara]');
  await p.setInputFiles('#janela [data-imagem]', { name: 'a.png', mimeType: 'image/png', buffer: png });
  await carregou('.cara .emb img');
  await p.click('[form=f-criar]');
  await p.waitForSelector('.titulo .emb img');
  await carregou('.titulo .emb img');
  assert.ok(existsSync(join(raiz, 'Projects/com-foto/imagem.png')));
  await p.click('.volta');
  await carregou('.proj[data-v=com-foto] .emb img');
  await abrirProjeto(p, 'com-foto');
  await p.click('.titulo [data-a=editar]');
  await p.click('[data-a=trocar-cara]');
  await p.click('[data-a=sem-imagem]');
  await p.waitForSelector('.titulo .emb svg');
  assert.ok(!existsSync(join(raiz, 'Projects/com-foto/imagem.png')));
  semErros();
});
