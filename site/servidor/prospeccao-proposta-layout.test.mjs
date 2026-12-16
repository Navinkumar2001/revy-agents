// A proposta de texto ou nicho da Prospecção no chat do agente (/conversa?agente=vendas): o cartão com Aprovar, Recusar e
// Ajustar, com o servidor, o registro de agentes e o banco de teste de verdade. Pula sem Chrome ou sem BRAIN_DB_URL_TESTE.
// PRINT_PROPOSTA=<pasta> grava os prints (1440 claro, 390 e o sino).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { encontrarChrome } from "../../ops/arquivos/arquivos.mjs";
import { arquivoAgentes, arquivoPessoas } from "../../ops/comum/caminhos.mjs";
import { salvar as salvarConversa } from "../../ops/empresa/conversas.mjs";
import { definirSenha } from "../../ops/pessoas/senha.mjs";
import { salvarNicho } from "../../ops/prospeccao/nichos.mjs";
import { criarPendencia, listarPendencias } from "../../ops/prospeccao/pendencias.mjs";
import { lerTexto, novaVersao } from "../../ops/prospeccao/textos.mjs";
import { bancoDeTeste, semBanco } from "../../ops/testes/banco-teste.mjs";
import { criarServidor } from "./server.mjs";

const CHROME = encontrarChrome();
const sem = { skip: semBanco || (!CHROME && "sem Chrome"), timeout: 60_000 };
const PRINTS = process.env.PRINT_PROPOSTA;
const CONVERSA = "5d0e8a3c-2b1f-4c6d-9e7a-0f1b2c3d4e5f";
const ATUAL = "Oi! Vi a {{loja}} no Maps e montei uma prévia de como ficaria a página de vocês. Posso mandar?";
const NOVA = "Oi, tudo bem? Fiz uma prévia da página da {{loja}} com as fotos que já estão no Google.\n\nQuer que eu mande aqui? É rapidinho de ver.";

// A conversa do dono com o agente, a rodada dela e a proposta de texto que a rodada criou; um nicho proposto por rotina (sem conversa).
async function semear(banco, { nova = NOVA } = {}) {
  await salvarConversa(banco, "ana", { id: CONVERSA, titulo: "Abertura mais curta", agente: "vendas", mensagens: [
    { role: "user", texto: "Reescreve a abertura: mais curta e falando da prévia logo de cara." },
    { role: "assistant", texto: "Fiz uma versão com duas frases: a prévia vem primeiro e a pergunta fica no fim. Está aqui embaixo para você decidir." },
  ] });
  await novaVersao(banco, { agente: "vendas", chave: "abertura", texto: ATUAL, autor: "dono" });
  const { rows: [r] } = await banco.consultar("insert into prospeccao_rodadas (agente, pessoa, tipo, estado, conversa) values ('vendas', 'ana', 'pedido', 'pronta', $1) returning id", [CONVERSA]);
  const texto = await criarPendencia(banco, { agente: "vendas", tipo: "texto", dados: { chave: "abertura", texto: nova }, rodada: Number(r.id) });
  await salvarNicho(banco, { agente: "vendas", nicho: { slug: "pet", nome: "Pet shop", canal: "whatsapp", buscas: ["pet shop", "banho e tosa"], cidades: [], entra: ["pet"], corta: ["veterin"] }, estado: "rascunho" });
  const nicho = await criarPendencia(banco, { agente: "vendas", tipo: "nicho", dados: { slug: "pet", persona: "Fala curta" } });
  return { texto, nicho };
}

let navegador;
test.after(async () => { await navegador?.close(); });
async function abrir(t, { largura = 1440, altura = 900, quem = "ana", dados = semear } = {}) {
  const banco = await bancoDeTeste(t, { migrado: true });
  const ids = await dados(banco);
  const raiz = mkdtempSync(join(tmpdir(), "prospeccao-proposta-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  for (const p of ["config", "estado"]) mkdirSync(join(raiz, p), { recursive: true });
  writeFileSync(join(raiz, ".env"), "");
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { prospeccao: true } }));
  // Só dono define senha e entra: a bia entra como dona e deixa de ser logo depois, com a sessão aberta (como em prospeccao.test.mjs).
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: { dono: true } }));
  definirSenha(raiz, "ana", "senha-da-ana-123");
  definirSenha(raiz, "bia", "senha-da-bia-123");
  writeFileSync(arquivoAgentes(raiz), JSON.stringify({ agentes: { vendas: { nome: "Vendas", personagem: "prospeccao", faz: "Acha lojas e puxa conversa", instrucoes: "", contas: [], prospeccao: { modelo: "claude-code-deepseek" } } } }));
  const buscas = { async ultimas() { return []; }, async recuperar() { return 0; } };
  // O banco vai como a função preguiçosa de produção: conversas, aprovações e gastos o pedem assim.
  const s = criarServidor({ raiz, senha: "x", env: {}, sincronizar: () => ({ status: "ok" }), pausaSync: 0, banco: async () => banco, buscasDaProspeccao: buscas, regenerarConfig: async () => {} });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + "/entrar", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario: quem, senha: `senha-da-${quem}-123` }) });
  const [nome, valor] = e.headers.get("set-cookie").split(";")[0].split("=");
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: {} }));
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, locale: "pt-BR", reducedMotion: "reduce" });
  t.after(() => ctx.close());
  ctx.setDefaultTimeout(8000);
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  // Tema claro e a conversa da rodada aberta (o ponteiro da conversa ativa do agente).
  await ctx.addInitScript(({ quem, conversa }) => { try { localStorage.setItem("revy-tema", "light"); localStorage.setItem(`vb:conversa-atual:${quem}:vendas`, conversa); } catch { /* sem armazenamento */ } }, { quem, conversa: CONVERSA });
  const estado = { erros: [], pendencias: [] };
  ctx.on("response", (r) => { if (new URL(r.url()).pathname === "/api/prospeccao/pendencias") estado.pendencias.push(r.status()); });
  const p = await ctx.newPage();
  p.on("pageerror", (x) => estado.erros.push(x.message));
  await p.goto(`${url}/conversa?agente=vendas`);
  await p.locator("#workspace:not(.carregando)").waitFor();
  t.after(() => assert.deepEqual(estado.erros, [], "erro de JavaScript na página"));
  return { p, banco, estado, ids };
}
// O servidor de teste não tem modelo configurado e a faixa "Conecte um modelo" cobre a conversa: só nos prints ela sai.
const esconderAvisoDoModelo = (p) => p.evaluate(() => { const n = document.getElementById("agente-motivo"); if (n) n.style.display = "none"; });
const cartaoDoTexto = (p) => p.locator(".cv-prop[data-tipo=texto]");

test("o cartão do texto vem depois da última resposta; o nicho de fora vai no topo; 'ver o atual' recolhido; texto entra como texto", sem, async (t) => {
  const { p } = await abrir(t);
  const card = cartaoDoTexto(p);
  await card.waitFor();
  assert.equal(await card.locator(".cv-prop-titulo").textContent(), "Novo texto: abertura");
  assert.equal(await card.locator(".cv-prop-nova").textContent(), NOVA);
  assert.equal(await card.locator("details.cv-prop-atual").getAttribute("open"), null, "o atual começa recolhido");
  assert.equal(await card.locator(".cv-prop-velho").isVisible(), false);
  assert.deepEqual(await card.getByRole("button").allTextContents(), ["Aprovar", "Recusar", "Ajustar"]);
  // Depois da última mensagem do agente, fora do bloco do topo.
  assert.equal(await p.evaluate(() => { const c = document.querySelector(".cv-prop[data-tipo=texto]"), msgs = [...document.querySelectorAll("#conversa .cv-msg")]; return Boolean(msgs.at(-1).compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING) && !c.closest(".cv-props-topo"); }), true);
  const topo = p.locator(".cv-props-topo");
  assert.equal(await topo.locator(".cv-props-titulo").textContent(), "Uma proposta espera você");
  assert.equal(await topo.locator(".cv-prop-titulo").textContent(), "Novo nicho: Pet shop");
  assert.deepEqual(await topo.locator(".cv-prop-linhas dt").allTextContents(), ["Buscas", "Entra", "Corta", "Persona"]);
  assert.equal(await p.evaluate(() => { const t = document.querySelector(".cv-props-topo"), m = document.querySelector("#conversa .cv-msg"); return Boolean(t.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING); }), true, "o bloco fica acima das mensagens");
  await card.getByText("Ver o atual").click();
  assert.equal(await card.locator(".cv-prop-velho").textContent(), ATUAL);
  await card.getByText("Ver o atual").click();
  if (PRINTS) {
    await esconderAvisoDoModelo(p);
    await card.scrollIntoViewIfNeeded();
    await p.screenshot({ path: join(PRINTS, "aprovar-no-chat.png") });
  }
});

test("390px: o cartão cabe sem rolar de lado e os botões ficam a um toque", sem, async (t) => {
  const { p } = await abrir(t, { largura: 390, altura: 844 });
  const card = cartaoDoTexto(p);
  await card.waitFor();
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const caixa = await card.boundingBox();
  assert.ok(caixa.x >= 0 && caixa.x + caixa.width <= 390, `cartão em ${caixa.x}+${caixa.width}`);
  for (const b of await card.getByRole("button").all()) assert.ok((await b.boundingBox()).height >= 40);
  if (PRINTS) { await esconderAvisoDoModelo(p); await card.scrollIntoViewIfNeeded(); await p.screenshot({ path: join(PRINTS, "aprovar-no-chat-390.png") }); }
});

test("Aprovar decide pela rota de sempre: grava a versão nova, o cartão vira linha e a pendência sai da lista do sino", sem, async (t) => {
  const { p, banco, ids } = await abrir(t);
  const card = cartaoDoTexto(p);
  await card.getByRole("button", { name: "Aprovar" }).click();
  await p.locator(".cv-prop.decidida.aprovada").waitFor();
  assert.equal(await p.locator(".cv-prop.decidida .cv-prop-feita").textContent(), "Aprovado: o texto abertura já vale.");
  assert.equal((await lerTexto(banco, "vendas", "abertura")).texto, NOVA);
  assert.deepEqual((await listarPendencias(banco)).map((x) => x.id), [ids.nicho]);
  // O sino, aberto nesta mesma página, perde o aviso na releitura. A fila de propostas do brain não existe neste servidor (503) e o
  // sino só pinta com ela: aqui ela volta vazia.
  await p.route("**/api/fila", (r) => r.fulfill({ json: { pendentes: [] } }));
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await p.locator("#notif-botao").click();
  await p.locator("#notif-voce .notif-titulo").first().waitFor();
  assert.deepEqual(await p.locator("#notif-voce .notif-titulo").allTextContents(), ["Vendas propôs um nicho novo: Pet shop."]);
  if (PRINTS) { await esconderAvisoDoModelo(p); await p.screenshot({ path: join(PRINTS, "aprovar-no-chat-sino.png") }); }
});

test("Recusar o que já foi decidido em outra aba: frase clara, nada de erro cru, e os botões voltam", sem, async (t) => {
  const { p, banco, ids } = await abrir(t);
  const card = cartaoDoTexto(p);
  await card.waitFor();
  await banco.consultar("update prospeccao_pendencias set estado = 'aprovada', decidida = now(), decidida_por = 'ana' where id = $1", [ids.texto]);
  await card.getByRole("button", { name: "Recusar" }).click();
  await p.waitForFunction(() => document.querySelector(".cv-prop[data-tipo=texto] .cv-prop-aviso")?.textContent);
  assert.equal(await card.locator(".cv-prop-aviso").textContent(), "Essa pendência já foi decidida. Recarregue a conversa para ver como ficou.");
  assert.equal(await card.getByRole("button", { name: "Recusar" }).isEnabled(), true);
});

test("Ajustar não decide: o cartão vira uma linha com Reabrir e o foco vai à caixa, já com o começo do ajuste", sem, async (t) => {
  const { p, banco } = await abrir(t);
  await cartaoDoTexto(p).getByRole("button", { name: "Ajustar" }).click();
  const linha = p.locator(".cv-prop.em-ajuste");
  await linha.waitFor();
  assert.equal(await p.evaluate(() => document.activeElement?.id), "pedido");
  assert.equal(await p.locator("#pedido").inputValue(), "Ajuste no texto abertura: ");
  assert.equal((await listarPendencias(banco)).length, 2, "nada decidido");
  await linha.getByRole("button", { name: "Reabrir" }).click();
  assert.ok(await cartaoDoTexto(p).getByRole("button", { name: "Aprovar" }).isVisible());
});

test("texto hostil e longo: <b> fica como texto e o roteiro de 10 mil caracteres rola dentro do cartão", sem, async (t) => {
  const longo = `<b>negrito</b> <img src=x onerror=alert(1)>\n${"Linha do roteiro com bastante texto. ".repeat(270)}`;
  const { p } = await abrir(t, { dados: (b) => semear(b, { nova: longo }) });
  const card = cartaoDoTexto(p);
  await card.waitFor();
  assert.equal(await card.locator("b, img").count(), 0);
  assert.equal(await card.locator(".cv-prop-nova").textContent(), longo);
  const altura = (await card.boundingBox()).height;
  assert.ok(altura < 560, `cartão com ${altura}px`);
  assert.equal(await p.evaluate(() => { const n = document.querySelector(".cv-prop-nova"); return n.scrollHeight > n.clientHeight; }), true);
});

test("colaborador no chat do agente: nenhum cartão e nenhuma pendência vazada", sem, async (t) => {
  const { p, estado } = await abrir(t, { quem: "bia" });
  await p.waitForTimeout(500);
  assert.equal(await p.locator(".cv-prop, .cv-props-topo").count(), 0);
  assert.ok(estado.pendencias.every((s) => s === 403 || s === 404), `respostas: ${estado.pendencias}`);
});
