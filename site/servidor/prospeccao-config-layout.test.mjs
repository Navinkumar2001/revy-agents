// O Configurar da Prospecção no navegador (/agente?id=vendas): as cinco seções, com o servidor, o registro de agentes e o
// banco de teste de verdade. Só o gateway é falso. Pula sem Chrome ou sem BRAIN_DB_URL_TESTE.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { encontrarChrome } from "../../ops/arquivos/arquivos.mjs";
import { lerAgentes } from "../../ops/agente/agentes.mjs";
import { arquivoAgentes, arquivoPessoas } from "../../ops/comum/caminhos.mjs";
import { definirSenha } from "../../ops/pessoas/senha.mjs";
import { lerListas, lerNicho, listarNichos, salvarListas, salvarNicho } from "../../ops/prospeccao/nichos.mjs";
import { lerTexto, novaVersao } from "../../ops/prospeccao/textos.mjs";
import { bancoDeTeste, semBanco } from "../../ops/testes/banco-teste.mjs";
import { criarServidor } from "./server.mjs";

const CHROME = encontrarChrome();
const sem = { skip: semBanco || (!CHROME && "sem Chrome"), timeout: 60_000 };
const cidade = (nome, lat = -29.9, lon = -51.1) => ({ nome, lat, lon });
const nicho = (slug, nome, extra) => ({ slug, nome, canal: "whatsapp", buscas: [nome.toLowerCase()], cidades: [], entra: ["granito"], corta: [], ...extra });
const BLOCO = { modelo: "claude-code-deepseek", ritmo: { whatsapp: { primeiroDia: 7 } }, respostasLigadas: false };

// 3 nichos (um com cidades próprias, um com as do agente, um pausado), as listas e o roteiro em 2 versões.
async function semear(banco) {
  await salvarNicho(banco, { agente: "vendas", nicho: nicho("marmoraria", "Marmoraria", { cidades: [cidade("Canoas"), cidade("Esteio")], profundidade: 1, notaMin: 4.5, trechos: { publico: "a", busca: "b", concorrente: "c", pedidoQueSePerde: "d" } }), estado: "ativo" });
  await salvarNicho(banco, { agente: "vendas", nicho: nicho("moveis", "Móveis planejados"), estado: "ativo" });
  await salvarNicho(banco, { agente: "vendas", nicho: nicho("vidro", "Vidraçaria"), estado: "pausado" });
  await salvarListas(banco, "vendas", { cidades: [cidade("Canoas"), cidade("Porto Alegre"), cidade("Viamão")], regiao: ["Canoas", "Porto Alegre"], franquias: ["Rede Exemplo"], persona: "Alex" });
  for (const texto of ["texto um", "texto dois"]) await novaVersao(banco, { agente: "vendas", chave: "roteiro", texto, autor: "dono" });
}

let navegador;
test.after(async () => { await navegador?.close(); });
async function abrir(t, { largura = 1440, altura = 900, tema = "light", dados = semear, falhar = [], env = {} } = {}) {
  const banco = await bancoDeTeste(t, { migrado: true });
  await dados?.(banco);
  const raiz = mkdtempSync(join(tmpdir(), "prospeccao-config-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  for (const p of ["config", "estado"]) mkdirSync(join(raiz, p), { recursive: true });
  writeFileSync(join(raiz, ".env"), "");
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { prospeccao: true, contasClaude: true } }));
  writeFileSync(join(raiz, "config", "contas-claude.json"), JSON.stringify({ padrao: "pessoal", contas: [{ nome: "loja" }] }));
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, "ana", "senha-da-ana-123");
  writeFileSync(arquivoAgentes(raiz), JSON.stringify({ agentes: { vendas: { nome: "Vendas", personagem: "prospeccao", faz: "", instrucoes: "", contas: [], prospeccao: BLOCO } } }));
  const buscas = { async ultimas() { return []; }, async recuperar() { return 0; } };
  const s = criarServidor({ raiz, senha: "x", env, sincronizar: () => ({ status: "ok" }), pausaSync: 0, banco, buscasDaProspeccao: buscas, regenerarConfig: async () => {} });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + "/entrar", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario: "ana", senha: "senha-da-ana-123" }) });
  const [nome, valor] = e.headers.get("set-cookie").split(";")[0].split("=");
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, locale: "pt-BR", reducedMotion: "reduce" });
  t.after(() => ctx.close());
  ctx.setDefaultTimeout(8000);
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  await ctx.addInitScript((escolha) => { try { localStorage.setItem("revy-tema", escolha); } catch { /* sem armazenamento */ } }, tema);
  // `antes[acao]` segura o pedido, `depois[acao]` segura a resposta; as ações em `falhar` respondem 503.
  const estado = { falhar: new Set(falhar), erros: [], pedidos: [], antes: {}, depois: {} };
  const nova = async () => {
    const p = await ctx.newPage();
    p.on("pageerror", (x) => estado.erros.push(x.message));
    await p.goto(`${url}/agente?id=vendas`);
    await p.locator("#prospeccao h2").first().waitFor();
    if (!estado.falhar.has("config")) await p.locator("#prospeccao:not([aria-busy])").waitFor();
    return p;
  };
  await ctx.route("**/api/prospeccao/**", async (rota) => {
    const r = rota.request(), acao = new URL(r.url()).pathname.split("/").slice(4).join("/");
    const { [acao]: antes } = estado.antes, { [acao]: depois } = estado.depois;
    if (r.method() === "POST") estado.pedidos.push([acao, r.postDataJSON()]);
    await antes;
    if (estado.falhar.has(acao)) return rota.fulfill({ status: 503, contentType: "application/json", body: '{"erro":"Banco fora do ar."}' });
    if (!depois) return rota.continue();
    const resposta = await rota.fetch();
    await depois;
    return rota.fulfill({ response: resposta });
  });
  t.after(() => assert.deepEqual(estado.erros, [], "erro de JavaScript na página"));
  const p = await nova();
  return { p, nova, estado, banco, raiz, bloco: () => lerAgentes(raiz).vendas.prospeccao };
}
const secao = (p, titulo) => p.locator(".pc-secao", { has: p.locator(".pc-titulo", { hasText: new RegExp(`^${titulo}$`) }) });
const resumos = (p) => p.locator(".pc-secao:is([data-secao=roda],[data-secao=busca],[data-secao=fila],[data-secao=nichos],[data-secao=textos]) .pc-resumo").allTextContents();
const abrirSecao = async (p, titulo) => { const s = secao(p, titulo); await s.locator("h2 button").click(); return s; };
const toast = (p, texto) => p.locator(".toast", { hasText: texto }).waitFor();

test("as cinco seções começam fechadas, com o resumo do que está salvo", sem, async (t) => {
  const { p } = await abrir(t);
  assert.deepEqual(await resumos(p), [
    "DeepSeek, esforço alto", "Marmoraria em 2 cidades e mais 1 nicho", "nota ≥ 4, 15 avaliações, região com 2 cidades",
    "2 ativos, 1 pausado", "1 de 5 escritos"]);
  assert.equal(await p.locator(".pc-corpo:visible").count(), 0);
  const s = await abrirSecao(p, "Busca");
  assert.equal(await s.locator("h2 button").getAttribute("aria-expanded"), "true");
  assert.equal(await p.locator(".pc-corpo:visible").count(), 1);
});

test("Como ele roda: modelo, esforço e conta vão no Salvar da página, com o resto do bloco intacto", sem, async (t) => {
  const { p, bloco } = await abrir(t);
  const s = await abrirSecao(p, "Como ele roda");
  assert.ok(await s.getByText("falta a chave do DeepSeek").isVisible());
  assert.equal(await s.getByLabel("Conta do Claude").isVisible(), false, "o DeepSeek não usa conta");
  assert.equal(await p.locator("#salvar").isDisabled(), true);
  await s.getByLabel("Modelo").selectOption({ label: "Claude" });
  await s.getByLabel("Esforço").selectOption({ label: "máximo" });
  await s.getByLabel("Conta do Claude").selectOption({ label: "loja" });
  assert.equal((await resumos(p))[0], "Claude, esforço máximo, conta loja");
  await p.locator("#salvar").click();
  await toast(p, "Salvo");
  const salvo = bloco();
  assert.deepEqual([salvo.modelo, salvo.esforco, salvo.conta], ["claude-code", "max", "loja"]);
  assert.deepEqual([salvo.ritmo.whatsapp.primeiroDia, salvo.respostasLigadas], [7, false]);
});

test("Busca: as cidades do agente e as de um nicho, uma por linha; nicho sem cidade diz que usa as do agente", sem, async (t) => {
  const { p, banco, estado } = await abrir(t);
  const s = await abrirSecao(p, "Busca");
  const agente = s.locator(".pc-forma", { hasText: "Cidades do agente" }), doNicho = s.locator(".pc-por-nicho"), aberto = doNicho.locator(".pc-forma:visible");
  const cidadesDoAgente = agente.getByLabel("Cidades do agente");
  assert.equal(await cidadesDoAgente.inputValue(), "Canoas, -29.9, -51.1\nPorto Alegre, -29.9, -51.1\nViamão, -29.9, -51.1");
  assert.deepEqual(await doNicho.getByLabel("Nicho", { exact: true }).locator("option").allTextContents(), ["Marmoraria", "Móveis planejados", "Vidraçaria (pausado)"]);
  assert.match(await doNicho.innerText(), /quanto procurar é 1, não o valor do agente/, "o nicho tem profundidade própria, que vale sobre a da seção");
  await doNicho.getByLabel("Nicho", { exact: true }).selectOption({ label: "Móveis planejados" });
  assert.equal(await aberto.getByLabel("Cidades deste nicho").inputValue(), "");
  await aberto.getByText("Vazio: usa as 3 cidades do agente.").waitFor();

  // Salvar as do agente muda a frase do nicho e não toca nas outras listas.
  assert.equal(await agente.getByRole("button", { name: "Salvar cidades" }).isDisabled(), true);
  await cidadesDoAgente.fill("Canoas, -29.9178, -51.1839\nCaxias do Sul -29.1678, -51.1794");
  await secao(p, "Busca").locator(".pc-falta").waitFor();
  await agente.getByRole("button", { name: "Salvar cidades" }).click();
  await toast(p, "Salvo");
  await aberto.getByText("Vazio: usa as 2 cidades do agente.").waitFor();
  assert.deepEqual(await lerListas(banco, "vendas"), { cidades: [cidade("Canoas", -29.9178, -51.1839), cidade("Caxias do Sul", -29.1678, -51.1794)], regiao: ["Canoas", "Porto Alegre"], franquias: ["Rede Exemplo"], ignorar: [], persona: "Alex" });
  assert.deepEqual(estado.pedidos, [["listas", { listas: { cidades: [cidade("Canoas", -29.9178, -51.1839), cidade("Caxias do Sul", -29.1678, -51.1794)] } }]]);
  assert.equal(await secao(p, "Busca").locator(".pc-falta").isVisible(), false);

  // O nicho: só o que mudou muda; estado e os campos que a tela não mostra ficam.
  await doNicho.getByLabel("Nicho", { exact: true }).selectOption({ label: "Marmoraria" });
  const antes = await lerNicho(banco, "vendas", "marmoraria");
  await aberto.getByLabel("O que procurar no Maps").fill("marmoraria\n  bancada de granito \n\n");
  await aberto.getByLabel("Cidades deste nicho").fill("");
  await aberto.getByRole("button", { name: "Salvar este nicho" }).click();
  await s.locator(".pc-falta").waitFor({ state: "hidden" });
  const { atualizado, ...depois } = await lerNicho(banco, "vendas", "marmoraria");
  assert.deepEqual({ ...depois, atualizado: antes.atualizado }, { ...antes, buscas: ["marmoraria", "bancada de granito"], cidades: [], versao: 2 });
});

test("Busca: a linha torta e a recusa do servidor aparecem no campo, e o que a pessoa digitou fica", sem, async (t) => {
  const { p, banco } = await abrir(t);
  const s = await abrirSecao(p, "Busca"), cidades = s.getByLabel("Cidades do agente"), salvar = s.getByRole("button", { name: "Salvar cidades" });
  const campo = s.locator(".pc-campo", { has: p.getByLabel("Cidades do agente") });
  await cidades.fill("Canoas, -29.9, -51.1\nEsteio");
  await salvar.click();
  await campo.locator(".erro", { hasText: "Linha 2: escreva o nome e os dois números" }).waitFor();
  assert.equal(await cidades.getAttribute("aria-invalid"), "");
  await cidades.fill("Canoas, -129.9, -51.1");
  assert.equal(await campo.locator(".erro").isVisible(), false, "mexeu no campo, o erro some");
  await salvar.click();
  await campo.locator(".erro", { hasText: /latitude \(-90 a 90\)/ }).waitFor();
  assert.equal(await cidades.inputValue(), "Canoas, -129.9, -51.1");
  assert.equal(await cidades.evaluate((x) => x === document.activeElement), true);
  assert.equal((await lerListas(banco, "vendas")).cidades.length, 3);

  // Profundidade é do bloco: a recusa do Salvar da página também vem para o campo dela, com a seção aberta.
  await s.getByLabel("Quanto procurar em cada cidade").fill("99");
  await s.locator("h2 button").click();
  await p.locator("#salvar").click();
  await s.locator(".erro", { hasText: "inteiro de 1 a 20" }).waitFor();
  assert.equal(await p.locator("#erro").isVisible(), false);
});

test("sem nicho ativo e sem cidade, como a janela Buscar do Quadro manda: dá para resolver os dois aqui", sem, async (t) => {
  const { p, banco } = await abrir(t, { dados: null });
  assert.deepEqual((await resumos(p)).slice(1), ["nenhum nicho ativo", "nota ≥ 4, 15 avaliações, qualquer região", "nenhum ainda", "nenhum escrito ainda"]);
  const busca = await abrirSecao(p, "Busca");
  assert.ok(await busca.getByText("Nenhum nicho ainda. Crie o primeiro na seção Nichos.").isVisible());
  await busca.getByLabel("Cidades do agente").fill("Canoas, -29.9178, -51.1839");
  await busca.getByRole("button", { name: "Salvar cidades" }).click();
  await toast(p, "Salvo");
  const nichos = await abrirSecao(p, "Nichos");
  await nichos.getByRole("button", { name: "Novo nicho" }).click();
  await nichos.getByLabel("Nome do nicho").fill("Pet shop");
  await nichos.getByLabel("O que procurar no Maps").fill("pet shop");
  await nichos.getByLabel("Quem entra na fila").fill("pet|ração");
  await nichos.getByRole("button", { name: "Criar nicho" }).click();
  await p.locator(".pc-resumo", { hasText: "Pet shop em 1 cidade" }).waitFor();
  const [criado] = await listarNichos(banco, "vendas", { estados: ["ativo"] });
  assert.deepEqual([criado.nome, criado.canal, criado.buscas, criado.entra, criado.cidades], ["Pet shop", "whatsapp", ["pet shop"], ["pet|ração"], []]);
  await busca.getByText("Vazio: usa a cidade do agente.").waitFor();
});

test("Fila: limites no Salvar da página, listas e critérios do nicho cada um no seu botão; salvar um não perde o outro", sem, async (t) => {
  const { p, banco, bloco } = await abrir(t);
  const s = await abrirSecao(p, "Fila"), aberto = s.locator(".pc-por-nicho .pc-forma:visible");
  assert.match(await aberto.innerText(), /limites próprios: nota 4,5/, "o nicho tem nota própria, que vale sobre a da seção");
  await s.getByLabel("Nota mínima no Google").fill("4.2");
  await s.getByLabel("Mínimo de avaliações").fill("30");
  await s.getByRole("switch", { name: "Só lojas com celular" }).click();
  await s.getByLabel("Cidades que entram na fila").fill("Canoas\nEsteio\nCaxias do Sul");
  await aberto.getByLabel("Quem fica de fora").fill("lápide");
  await aberto.getByLabel("Lojas com site fraco").uncheck();

  await s.getByRole("button", { name: "Salvar listas" }).click();
  await p.locator(".pc-resumo", { hasText: "região com 3 cidades" }).waitFor();
  assert.equal(await aberto.getByLabel("Quem fica de fora").inputValue(), "lápide");
  assert.equal((await lerNicho(banco, "vendas", "marmoraria")).versao, 1, "o nicho ainda não foi salvo");
  assert.deepEqual([bloco().fila.notaMin, await p.locator("#salvar").isDisabled()], [4, false], "nem o bloco");

  await aberto.getByRole("button", { name: "Salvar este nicho" }).click();
  await s.locator(".pc-falta").waitFor({ state: "hidden" });
  const n = await lerNicho(banco, "vendas", "marmoraria");
  assert.deepEqual([n.corta, n.alvo, n.entra, n.notaMin, n.estado], [["lápide"], ["sem-site"], ["granito"], 4.5, "ativo"]);
  assert.deepEqual([await s.getByLabel("Nota mínima no Google").inputValue(), await s.getByLabel("Mínimo de avaliações").inputValue()], ["4.2", "30"]);

  await p.locator("#salvar").click();
  await p.waitForFunction(() => document.querySelector("#salvar").disabled && !document.querySelector("#prospeccao fieldset").disabled);
  assert.deepEqual(bloco().fila, { notaMin: 4.2, avaliacoesMin: 30, exigeCelular: false });
  assert.equal((await resumos(p))[2], "nota ≥ 4,2, 30 avaliações, região com 3 cidades");
  assert.deepEqual((await lerListas(banco, "vendas")).franquias, ["Rede Exemplo"]);
});

test("Fila: a expressão torta volta para o campo dela, e trocar de nicho não perde o que foi digitado", sem, async (t) => {
  const { p, banco } = await abrir(t);
  const s = await abrirSecao(p, "Fila"), aberto = s.locator(".pc-por-nicho .pc-forma:visible"), qual = s.getByLabel("Nicho", { exact: true });
  await aberto.getByLabel("Quem entra na fila").fill("granito\nmar(mor");
  await aberto.getByRole("button", { name: "Salvar este nicho" }).click();
  const erro = aberto.locator(".pc-campo", { has: p.getByLabel("Quem entra na fila") }).locator(".erro");
  await erro.waitFor();
  assert.equal(await erro.innerText(), 'O campo "Quem entra na fila" tem uma expressão escrita errado: mar(mor');
  await qual.selectOption({ label: "Móveis planejados" });
  assert.equal(await aberto.getByLabel("Quem entra na fila").inputValue(), "granito");
  assert.deepEqual(await qual.locator("option").allTextContents(), ["Marmoraria, falta salvar", "Móveis planejados", "Vidraçaria (pausado)"]);
  for (const nome of ["Lojas sem site", "Lojas com site fraco"]) await aberto.getByLabel(nome).uncheck();
  await aberto.getByRole("button", { name: "Salvar este nicho" }).click();
  await aberto.locator(".erro", { hasText: "Marque pelo menos uma" }).waitFor();
  await qual.selectOption("marmoraria");
  assert.equal(await aberto.getByLabel("Quem entra na fila").inputValue(), "granito\nmar(mor");
  await aberto.getByRole("button", { name: "Desfazer" }).click();
  assert.equal(await aberto.getByLabel("Quem entra na fila").inputValue(), "granito");
  assert.deepEqual((await listarNichos(banco, "vendas")).map((n) => n.versao), [1, 1, 1]);
});

test("Nichos: pausar e ativar na hora, editar e criar; o digitado em Busca e Fila fica", sem, async (t) => {
  const { p, banco, estado } = await abrir(t);
  const busca = await abrirSecao(p, "Busca");
  await busca.locator(".pc-por-nicho .pc-forma:visible").getByLabel("O que procurar no Maps").fill("bancada");
  const s = await abrirSecao(p, "Nichos"), linha = (nome) => s.locator("li", { has: p.locator("strong", { hasText: nome }) });
  assert.deepEqual(await s.locator("li small").allTextContents(), ["Ativo, WhatsApp", "Ativo, WhatsApp", "Pausado, WhatsApp"]);

  await s.getByRole("button", { name: "Pausar Marmoraria" }).click();
  await s.getByRole("button", { name: "Ativar Marmoraria" }).waitFor();
  assert.equal(await s.getByRole("button", { name: "Ativar Marmoraria" }).evaluate((x) => x === document.activeElement), true, "o foco fica no botão");
  await s.getByRole("button", { name: "Ativar Vidraçaria" }).click();
  await s.getByRole("button", { name: "Pausar Vidraçaria" }).waitFor();
  assert.deepEqual((await listarNichos(banco, "vendas")).map((n) => [n.nome, n.estado]), [["Marmoraria", "pausado"], ["Móveis planejados", "ativo"], ["Vidraçaria", "ativo"]]);
  assert.deepEqual((await lerNicho(banco, "vendas", "marmoraria")).buscas, ["marmoraria"], "pausar não grava o que ainda está sendo digitado");
  assert.equal(await busca.locator(".pc-por-nicho .pc-forma:visible").getByLabel("O que procurar no Maps").inputValue(), "bancada");
  assert.ok(await busca.locator(".pc-falta").isVisible());
  assert.deepEqual((await resumos(p)).slice(1, 4), ["Móveis planejados em 3 cidades e mais 1 nicho", "nota ≥ 4, 15 avaliações, região com 2 cidades", "2 ativos, 1 pausado"]);

  await s.getByRole("button", { name: "Editar Marmoraria" }).click();
  await linha("Marmoraria").getByLabel("Link de exemplo").fill("exemplo.com");
  await linha("Marmoraria").getByLabel("Nome do nicho").fill("Mármores");
  await linha("Marmoraria").getByRole("button", { name: "Salvar nicho" }).click();
  await linha("Marmoraria").locator(".erro", { hasText: 'O campo "Link de exemplo" deve começar com https://' }).waitFor();
  await linha("Marmoraria").getByLabel("Link de exemplo").fill("https://exemplo.com");
  await linha("Marmoraria").getByRole("button", { name: "Salvar nicho" }).click();
  await linha("Mármores").waitFor();
  const n = await lerNicho(banco, "vendas", "marmoraria");
  assert.deepEqual([n.nome, n.link, n.estado, n.cidades.length, n.trechos.publico, n.notaMin], ["Mármores", "https://exemplo.com", "pausado", 2, "a", 4.5]);
  assert.deepEqual(await busca.getByLabel("Nicho", { exact: true }).locator("option").allTextContents(), ["Mármores (pausado), falta salvar", "Móveis planejados", "Vidraçaria"]);

  // Criar: o nome repetido é recusado no campo dele e nada se perde; o rótulo não vira HTML.
  await s.getByRole("button", { name: "Novo nicho" }).click();
  const novo = s.locator(".pc-novo");
  await novo.getByLabel("Nome do nicho").fill("vidraçaria");
  await novo.getByLabel("O que procurar no Maps").fill("vidros");
  await novo.getByRole("button", { name: "Criar nicho" }).click();
  await novo.locator(".erro", { hasText: '"Quem entra na fila" precisa de ao menos uma' }).waitFor();
  await novo.getByLabel("Quem entra na fila").fill("vidr");
  await novo.getByRole("button", { name: "Criar nicho" }).click();
  await novo.locator(".erro", { hasText: 'Já existe um nicho com o nome "Vidraçaria"' }).waitFor();
  await novo.getByLabel("Nome do nicho").fill("<img src=x onerror=alert(1)>");
  await novo.getByLabel("Por onde ele fala").selectOption({ label: "Instagram" });
  await novo.getByRole("button", { name: "Criar nicho" }).click();
  await linha("<img src=x").waitFor();
  assert.equal(await p.locator("#prospeccao img:not(.pc-amostra)").count(), 0);
  assert.equal(await novo.isVisible(), false);
  assert.equal(await s.getByRole("button", { name: "Novo nicho" }).evaluate((x) => x === document.activeElement), true);

  estado.falhar.add("nicho");
  await s.getByRole("button", { name: "Pausar Vidraçaria" }).click();
  await linha("Vidraçaria").locator(".erro", { hasText: "Banco fora do ar." }).waitFor();
  assert.ok(await s.getByRole("button", { name: "Pausar Vidraçaria" }).isEnabled());
});

test("Textos: nomes legíveis; salvar cria versão, ver uma antiga e voltar a ela", sem, async (t) => {
  const { p, banco } = await abrir(t);
  const s = await abrirSecao(p, "Textos"), linha = (nome) => s.locator("li", { has: p.locator("strong", { hasText: nome }) });
  assert.deepEqual(await s.locator("li strong").allTextContents(), ["Roteiro da conversa", "Negociação de preço", "Rotina do dia", "Depois da venda", "Lembrete para quem não respondeu"]);
  assert.match(await linha("Roteiro").locator("small").innerText(), /^Versão 2, de .*, por você$/);
  assert.equal(await linha("Rotina").locator("small").innerText(), "Ainda não escrito");

  const r = linha("Roteiro"), campo = r.getByLabel("Texto", { exact: true }), versoes = r.getByLabel("Versões anteriores");
  await r.getByRole("button", { name: /^Roteiro da conversa/ }).click();
  await campo.waitFor();
  assert.equal(await campo.inputValue(), "texto dois");
  assert.deepEqual(await versoes.locator("option").allTextContents(), ["Escolha uma para ver", "Versão 1"]);
  await campo.fill("texto três <b>não é HTML</b>");
  await r.getByRole("button", { name: "Salvar versão nova" }).click();
  await r.locator("small", { hasText: "Versão 3" }).waitFor();
  assert.equal((await lerTexto(banco, "vendas", "roteiro")).texto, "texto três <b>não é HTML</b>");

  await versoes.selectOption({ label: "Versão 1" });
  await r.locator(".pc-antigo", { hasText: "texto um" }).waitFor();
  // Com mudança por salvar, voltar apagaria o que a pessoa digitou: o botão espera.
  await campo.fill("rabisco");
  assert.equal(await r.getByRole("button", { name: "Voltar a esta" }).isDisabled(), true);
  assert.ok(await r.getByText("Salve ou desfaça a sua mudança antes de voltar.").isVisible());
  await r.getByRole("button", { name: "Desfazer" }).click();
  await r.getByRole("button", { name: "Voltar a esta" }).click();
  await r.locator("small", { hasText: "Versão 4" }).waitFor();
  assert.equal(await campo.inputValue(), "texto um");
  assert.deepEqual(await versoes.locator("option").allTextContents(), ["Escolha uma para ver", "Versão 3", "Versão 2", "Versão 1"]);
  await versoes.selectOption({ label: "Versão 3" });
  await r.locator(".pc-antigo", { hasText: "<b>não é HTML</b>" }).waitFor();
  assert.equal(await r.locator(".pc-antigo b").count(), 0);
  const textos = [];
  for (const v of [1, 2, 3, 4]) textos.push((await lerTexto(banco, "vendas", "roteiro", v)).texto);
  assert.deepEqual(textos, ["texto um", "texto dois", "texto três <b>não é HTML</b>", "texto um"]);

  const nova = linha("Rotina");
  await nova.getByRole("button", { name: /^Rotina do dia/ }).click();
  assert.equal(await nova.getByLabel("Versões anteriores").isVisible(), false);
  await nova.getByLabel("Texto", { exact: true }).fill("   ");
  await nova.getByRole("button", { name: "Salvar versão nova" }).click();
  await nova.locator(".erro", { hasText: "O texto deve ter" }).waitFor();
  await nova.getByLabel("Texto", { exact: true }).fill("rotina");
  await nova.getByRole("button", { name: "Salvar versão nova" }).click();
  await nova.locator("small", { hasText: "Versão 1" }).waitFor();
  assert.equal((await resumos(p))[4], "2 de 5 escritos");
});

test("a tela não promete o que ainda não existe, e as dicas das expressões não pedem a barra", sem, async (t) => {
  const { p } = await abrir(t), textos = await abrirSecao(p, "Textos"), nichos = await abrirSecao(p, "Nichos"), fila = await abrirSecao(p, "Fila");
  const aviso = textos.getByText("Ficam guardados aqui. Ele começa a usar estes textos quando o envio de mensagens for ligado.", { exact: true });
  assert.ok((await aviso.boundingBox()).y < (await textos.locator("li").first().boundingBox()).y, "antes dos textos");
  await nichos.getByRole("button", { name: "Editar Marmoraria" }).click();
  assert.ok(await nichos.locator(".pc-dica:visible", { hasText: "Um site que ele vai mostrar como exemplo quando o envio de mensagens for ligado. Pode ficar vazio." }).isVisible());
  await nichos.getByRole("button", { name: "Novo nicho" }).click();
  for (const s of [fila, nichos]) {
    const campo = s.locator(".pc-campo:visible", { has: p.getByLabel("Quem entra na fila") });
    assert.match(await campo.locator(".pc-dica").innerText(), /^Uma palavra por linha, como /);
  }
  assert.equal(await p.locator(".pc-dica", { hasText: "|" }).count(), 0);
});

test("mexer numa linha não apara as outras: expressão que termina em espaço continua como estava", sem, async (t) => {
  const { p, banco } = await abrir(t, { dados: (b) => salvarNicho(b, { agente: "vendas", nicho: nicho("pedra", "Pedra", { entra: ["pedra ", " vidro"] }), estado: "ativo" }) });
  const s = await abrirSecao(p, "Fila");
  await s.getByLabel("Quem entra na fila").fill("pedra \n vidro\n  louça  \n\n");
  await s.getByRole("button", { name: "Salvar este nicho" }).click();
  await s.locator(".pc-falta").waitFor({ state: "hidden" });
  assert.deepEqual((await lerNicho(banco, "vendas", "pedra")).entra, ["pedra ", " vidro", "louça"]);
});

test("Textos em duas abas: salvar a partir de uma versão velha cria outra por cima, avisa, e nenhuma some", sem, async (t) => {
  const { p, nova, banco } = await abrir(t), q = await nova();
  const texto = async (pagina) => {
    const s = await abrirSecao(pagina, "Textos"), r = s.locator("li").first();
    await r.getByRole("button", { name: /^Roteiro/ }).click();
    await r.getByLabel("Texto", { exact: true }).waitFor();
    return { r, campo: r.getByLabel("Texto", { exact: true }), salvar: r.getByRole("button", { name: "Salvar versão nova" }) };
  };
  const a = await texto(p), b = await texto(q);
  await a.campo.fill("da aba A"); await b.campo.fill("da aba B");
  await a.salvar.click(); await a.r.locator("small", { hasText: "Versão 3" }).waitFor();
  await b.salvar.click(); await b.r.locator("small", { hasText: "Versão 4" }).waitFor();
  await toast(q, "A versão 3 foi salva em outro lugar enquanto você editava. Ela está em Versões anteriores.");
  assert.deepEqual([(await lerTexto(banco, "vendas", "roteiro", 3)).texto, (await lerTexto(banco, "vendas", "roteiro", 4)).texto], ["da aba A", "da aba B"]);
});

test("Textos: resposta atrasada de uma versão não aparece no lugar da escolhida; a falha diz e deixa tentar", sem, async (t) => {
  const { p, estado } = await abrir(t, { falhar: ["texto"], async dados(banco) { for (const x of ["um", "dois", "três"]) await novaVersao(banco, { agente: "vendas", chave: "roteiro", texto: x, autor: "importacao" }); } });
  const s = await abrirSecao(p, "Textos"), r = s.locator("li").first(), versoes = r.getByLabel("Versões anteriores");
  assert.match(await r.locator("small").innerText(), /importado$/);
  await r.getByRole("button", { name: /^Roteiro/ }).click();
  await r.getByText("Banco fora do ar.").waitFor();
  assert.equal(await r.getByLabel("Texto", { exact: true }).isVisible(), false, "sem o texto salvo, nada de campo vazio para salvar por cima");
  estado.falhar.clear();
  await r.getByRole("button", { name: "Tentar de novo" }).click();
  await r.getByLabel("Texto", { exact: true }).waitFor();
  let abrirPorta; estado.depois.texto = new Promise((ok) => { abrirPorta = ok; });
  await versoes.selectOption({ label: "Versão 1" });
  await p.waitForTimeout(150);
  estado.depois.texto = null;
  await versoes.selectOption({ label: "Versão 2" });
  await r.locator(".pc-antigo", { hasText: "dois" }).waitFor();
  abrirPorta();
  await p.waitForTimeout(150);
  assert.equal(await r.locator(".pc-antigo").textContent(), "dois");
});

test("duas abas no mesmo nicho e nas listas: a velha manda só o que mudou, e passa a mostrar o que a outra salvou", sem, async (t) => {
  const { p, nova, banco, estado } = await abrir(t), q = await nova();
  const fila = async (pagina) => { const s = await abrirSecao(pagina, "Fila"); return { s, nicho: s.locator(".pc-por-nicho .pc-forma:visible") }; };
  const a = await fila(p), b = await fila(q);
  await b.nicho.getByLabel("Quem entra na fila").fill("quartzo");
  await b.nicho.getByRole("button", { name: "Salvar este nicho" }).click();
  await b.s.locator(".pc-falta").waitFor({ state: "hidden" });
  await b.s.getByLabel("Franquias que ele pula").fill("Franquia Nova");
  await b.s.getByRole("button", { name: "Salvar listas" }).click();
  await b.s.locator(".pc-falta").waitFor({ state: "hidden" });

  await a.nicho.getByLabel("Quem fica de fora").fill("lápide");
  const nichos = await abrirSecao(p, "Nichos");
  await nichos.getByRole("button", { name: "Pausar Marmoraria" }).click();
  await nichos.getByRole("button", { name: "Ativar Marmoraria" }).waitFor();
  const n = await lerNicho(banco, "vendas", "marmoraria");
  assert.deepEqual([n.estado, n.entra, n.corta], ["pausado", ["quartzo"], []]);
  assert.equal(await a.nicho.getByLabel("Quem entra na fila").inputValue(), "quartzo", "o campo em que ninguém mexeu acompanha o banco");
  assert.equal(await a.nicho.getByLabel("Quem fica de fora").inputValue(), "lápide", "o digitado fica");
  await a.nicho.getByRole("button", { name: "Salvar este nicho" }).click();
  await a.nicho.getByRole("button", { name: "Desfazer" }).waitFor({ state: "hidden" });

  await a.s.getByLabel("Outros nomes que ele pula").fill("loja isca");
  await a.s.getByRole("button", { name: "Salvar listas" }).click();
  await a.s.locator(".pc-falta").waitFor({ state: "hidden" });
  assert.equal(await a.s.getByLabel("Franquias que ele pula").inputValue(), "Franquia Nova");
  const l = await lerListas(banco, "vendas");
  assert.deepEqual([l.franquias, l.ignorar], [["Franquia Nova"], ["loja isca"]]);
  assert.deepEqual(estado.pedidos.slice(2), [["nicho", { nicho: { slug: "marmoraria" }, estado: "pausado" }], ["nicho", { nicho: { slug: "marmoraria", corta: ["lápide"] } }], ["listas", { listas: { ignorar: ["loja isca"] } }]]);
});

test("banco fora do ar: as seções dizem, o bloco do agente segue editável, e tentar de novo traz o resto", sem, async (t) => {
  const { p, estado, bloco } = await abrir(t, { falhar: ["config"] });
  await p.locator(".pc-resumo", { hasText: "não deu para ler" }).first().waitFor();
  assert.deepEqual(await resumos(p), ["DeepSeek, esforço alto", ...Array(4).fill("não deu para ler")]);
  const s = await abrirSecao(p, "Busca");
  assert.ok(await s.getByText("Banco fora do ar.").isVisible());
  assert.equal(await s.getByLabel("Cidades do agente").isVisible(), false, "campo vazio aqui pareceria que não há cidade");
  await s.getByLabel("Quanto procurar em cada cidade").fill("5");
  await p.locator("#salvar").click();
  await toast(p, "Salvo");
  assert.equal(bloco().busca.profundidade, 5);
  estado.falhar.clear();
  await s.getByRole("button", { name: "Tentar de novo" }).click();
  await s.getByLabel("Cidades do agente").waitFor();
  assert.equal(await s.getByLabel("Quanto procurar em cada cidade").inputValue(), "5");
  assert.equal((await resumos(p))[1], "Marmoraria em 2 cidades e mais 1 nicho");
});

test("o Salvar da página não leva nem perde o que falta salvar nas seções, e diz onde falta", sem, async (t) => {
  const { p, banco, estado } = await abrir(t);
  const s = await abrirSecao(p, "Busca"), cidades = s.getByLabel("Cidades do agente");
  await cidades.fill("Canoas, -29.9, -51.1");
  assert.equal(await p.locator("#salvar").isDisabled(), true, "o Salvar da página é do agente");
  await p.fill("[data-af=nome]", "Vendas 2");
  await p.locator("#salvar").click();
  await toast(p, "Salvo. Ainda falta salvar em Busca.");
  assert.equal(await cidades.inputValue(), "Canoas, -29.9, -51.1");
  assert.equal((await lerListas(banco, "vendas")).cidades.length, 3);
  assert.deepEqual(estado.pedidos, []);
  estado.falhar.add("listas");
  await s.getByRole("button", { name: "Salvar cidades" }).click();
  await s.locator(".pc-forma > fieldset > .erro", { hasText: "Banco fora do ar." }).waitFor();
  assert.equal(await cidades.inputValue(), "Canoas, -29.9, -51.1");
  estado.falhar.clear();
  await s.getByRole("button", { name: "Salvar cidades" }).click();
  await s.locator(".pc-falta").waitFor({ state: "hidden" });
  assert.equal((await lerListas(banco, "vendas")).cidades.length, 1);
});

test("duas seções salvando ao mesmo tempo o mesmo nicho: as duas mudanças ficam", sem, async (t) => {
  const { p, banco, estado } = await abrir(t);
  const busca = await abrirSecao(p, "Busca"), fila = await abrirSecao(p, "Fila");
  const [a, b] = [busca, fila].map((s) => s.locator(".pc-por-nicho .pc-forma:visible"));
  await a.getByLabel("O que procurar no Maps").fill("bancada");
  await b.getByLabel("Quem fica de fora").fill("lápide");
  let abrirPorta; estado.antes.nicho = new Promise((ok) => { abrirPorta = ok; });
  for (const f of [a, b]) await f.getByRole("button", { name: "Salvar este nicho" }).click();
  abrirPorta();
  for (const s of [busca, fila]) await s.locator(".pc-falta").waitFor({ state: "hidden" });
  const n = await lerNicho(banco, "vendas", "marmoraria");
  assert.deepEqual([n.buscas, n.corta, n.versao], [["bancada"], ["lápide"], 3]);
});

// Abre tudo o que abre: as cinco seções, a edição de um nicho, o novo nicho e um texto com versão antiga à vista.
async function abrirTudo(p) {
  for (const titulo of ["Como ele roda", "Conexão", "Busca", "Fila", "Nichos", "Abordagem", "Ritmo", "Envio", "Textos"]) await abrirSecao(p, titulo);
  await p.getByRole("button", { name: "Editar Marmoraria" }).click();
  await p.getByRole("button", { name: "Novo nicho" }).click();
  await p.getByRole("button", { name: /^Roteiro da conversa/ }).click();
  await secao(p, "Textos").getByLabel("Versões anteriores").first().selectOption("1");
  await p.locator(".pc-antigo:visible").waitFor();
}
test("390, 768 e 1440 px: nada rola para o lado nem sai da seção, com tudo aberto e nomes compridos", sem, async (t) => {
  for (const largura of [390, 768, 1440]) {
    const { p } = await abrir(t, { largura, async dados(banco) {
      await semear(banco);
      await salvarNicho(banco, { agente: "vendas", nicho: nicho("comprido", "Nomecompridosemespacoparaquebrarnalinhadocelularpequeno", { entra: ["x".repeat(190)] }), estado: "pausado" });
      await novaVersao(banco, { agente: "vendas", chave: "roteiro", texto: `${"semespaco".repeat(40)}`, autor: "dono" });
      await novaVersao(banco, { agente: "vendas", chave: "roteiro", texto: "curto", autor: "dono" });
    } });
    await abrirTudo(p);
    await secao(p, "Textos").getByLabel("Versões anteriores").first().selectOption("3");
    await p.locator(".pc-antigo", { hasText: "semespaco" }).waitFor();
    const medida = await p.evaluate(() => {
      const caixa = document.querySelector(".pc-secoes").getBoundingClientRect();
      const fora = [...document.querySelectorAll(".pc-secoes *")].filter((e) => e.offsetParent && (e.getBoundingClientRect().right > caixa.right + 1 || e.getBoundingClientRect().left < caixa.left - 1)).map((e) => `${e.tagName}.${e.className}`);
      const baixos = [...document.querySelectorAll(".pc-secoes button, .pc-secoes select, .pc-secoes input:not([type=checkbox])")].filter((e) => e.offsetParent && !e.matches(".troca") && e.getBoundingClientRect().height < 40).map((e) => e.textContent || e.id);
      // A linha de um nicho ou texto aberto continua inteira em cima do que abriu.
      const espremidas = [...document.querySelectorAll(".pc-secoes li > .linha")].filter((e) => e.offsetParent && e.getBoundingClientRect().width < e.parentElement.getBoundingClientRect().width - 1).map((e) => e.textContent);
      return { espremidas, rola: document.documentElement.scrollWidth - innerWidth, fora, baixos };
    });
    assert.deepEqual(medida, { espremidas: [], rola: 0, fora: [], baixos: [] }, `${largura}px`);
  }
});
