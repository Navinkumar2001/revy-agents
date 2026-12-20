// A página /prospeccao no navegador: 5 colunas, etiquetas e marcas, faixa Hoje, filtros, a conversa do lead com Assumir e
// Devolver, a Busca, falha de leitura, 390 px e módulo desligado. Servidor e banco de teste de verdade, com os 6 leads da
// origem sintética do importador; só a Busca é falsa (nada de docker). Pula sem Chrome ou sem BRAIN_DB_URL_TESTE.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { encontrarChrome } from "../../ops/arquivos/arquivos.mjs";
import { arquivoAgentes, arquivoPessoas } from "../../ops/comum/caminhos.mjs";
import { definirSenha } from "../../ops/pessoas/senha.mjs";
import { importar } from "../../ops/prospeccao/importar.mjs";
import { inserirLead, listarLeads } from "../../ops/prospeccao/leads.mjs";
import { salvarListas, salvarNicho } from "../../ops/prospeccao/nichos.mjs";
import { bancoDeTeste, semBanco } from "../../ops/testes/banco-teste.mjs";
import { criarServidor } from "./server.mjs";

const CHROME = encontrarChrome();
const sem = { skip: semBanco || (!CHROME && "sem Chrome"), timeout: 60_000 };
const nicho = (slug, nome, cidades = []) => ({ slug, nome, canal: "whatsapp", buscas: [nome], cidades, entra: ["."], corta: [] });
const AGORA = Date.parse("2026-12-03T15:00:00Z");
const TESTE = fileURLToPath(new URL("../../ops/prospeccao/teste/", import.meta.url));

async function subir(t, { ligado = true, banco, buscas }) {
  const pasta = mkdtempSync(join(tmpdir(), "quadro-leads-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const raiz = join(pasta, "ws");
  for (const p of ["config", "estado"]) mkdirSync(join(raiz, p), { recursive: true });
  writeFileSync(join(raiz, ".env"), "");
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { prospeccao: ligado } }));
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, "ana", "senha-da-ana-123");
  writeFileSync(arquivoAgentes(raiz), JSON.stringify({ agentes: { vendas: { nome: "Vendas", personagem: "prospeccao", faz: "", instrucoes: "", contas: [], prospeccao: {} } } }));
  const s = criarServidor({ raiz, senha: "x", agora: () => AGORA, sincronizar: () => ({ status: "ok" }), pausaSync: 0, banco, buscasDaProspeccao: buscas });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + "/entrar", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario: "ana", senha: "senha-da-ana-123" }) });
  return { raiz, pasta, url, cookie: e.headers.get("set-cookie").split(";")[0] };
}

const busca = (extra) => ({ id: 1, agente: "vendas", nicho: "marmoraria", cidades: [{ nome: "Canoas" }], estado: "pronta", contagens: { entraram: 12 }, erro: null, criada: "2026-12-03T12:50:00.000Z", inicio: null, fim: "2026-12-03T13:00:00.000Z", ...extra });
function buscasFalsas() {
  const f = { pedidos: [], lista: [busca()], resposta: { id: 2, avisos: [] }, falha: null };
  return Object.assign(f, {
    async iniciar(p) { f.pedidos.push(p); if (f.falha) throw f.falha; f.lista.unshift(busca({ id: 2, estado: "rodando", contagens: null, fim: null, criada: "2026-12-03T14:59:30.000Z" })); return f.resposta; },
    async ultimas() { return f.lista; },
    async recuperar() { return 0; },
  });
}

let navegador;
test.after(async () => { await navegador?.close(); });
async function abrir(t, { largura = 1440, tema = "light", semear, importado = true, falhar = [], relogio = false } = {}) {
  const banco = await bancoDeTeste(t, { migrado: true });
  const buscas = buscasFalsas();
  const srv = await subir(t, { banco, buscas });
  if (importado) {
    const textos = join(srv.pasta, "references");
    mkdirSync(textos);
    const origem = join(TESTE, "origem-sintetica");
    await importar({ raiz: srv.raiz, banco, home: join(srv.pasta, "casa"), agente: "vendas", origem, mapa: join(TESTE, "mapa-exemplo.json"), textos: undefined, envAntigo: join(origem, "env-antigo"), avisar: () => {} });
  }
  await semear?.(banco);
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: 900 }, locale: "pt-BR", reducedMotion: "reduce" });
  t.after(() => ctx.close());
  const [nome, valor] = srv.cookie.split("=");
  await ctx.addCookies([{ name: nome, value: valor, url: srv.url }]);
  await ctx.addInitScript((escolha) => { try { localStorage.setItem("revy-tema", escolha); } catch { /* sem armazenamento */ } }, tema);
  const pagina = await ctx.newPage();
  const estado = { falhar: new Set(falhar), erros: [], leituras: 0, antes: {}, depois: {} };
  pagina.on("pageerror", (e) => estado.erros.push(e.message));
  // `antes[acao]` segura o pedido antes de sair; `depois[acao]` deixa o servidor responder e segura a resposta.
  await pagina.route("**/api/prospeccao/**", async (rota) => {
    const acao = new URL(rota.request().url()).pathname.split("/").slice(4).join("/");
    const { [acao]: antes } = estado.antes, { [acao]: depois } = estado.depois;
    if (acao === "leads") estado.leituras++;
    await antes;
    if (estado.falhar.has(acao)) return rota.fulfill({ status: 503, contentType: "application/json", body: '{"erro":"Banco fora do ar. Avise o dono."}' });
    if (!depois) return rota.continue();
    const resposta = await rota.fetch();
    await depois;
    return rota.fulfill({ response: resposta });
  });
  if (relogio) await pagina.clock.install({ time: AGORA }); else await pagina.clock.setFixedTime(new Date(AGORA));
  await pagina.goto(srv.url + "/prospeccao?agente=vendas");
  await pagina.locator("#quadro:not([aria-busy])").waitFor();
  t.after(() => assert.deepEqual(estado.erros, [], "erro de JavaScript na página"));
  return { pagina, estado, banco, buscas, ...srv };
}
const colunas = (pagina) => pagina.locator("#colunas .coluna h2").evaluateAll((hs) => hs.map((h) => [...h.children].map((c) => c.textContent).join(" ")));
const porta = () => { let abrir; const p = new Promise((ok) => { abrir = ok; }); return Object.assign(p, { abrir }); };
const botao = (pagina, name) => pagina.getByRole("button", { name, exact: true });
const opcoes = (select) => select.locator("option").allTextContents();
const card = (pagina, nome) => pagina.locator("#colunas .card", { hasText: nome });
const nomes = (pagina) => pagina.locator("#colunas .card .nome").allTextContents();
const reler = (pagina) => pagina.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

test("5 colunas com as etiquetas internas", sem, async (t) => {
  const { pagina } = await abrir(t);
  assert.deepEqual(await colunas(pagina), ["Fila 2", "Abordado 1", "Interessado 2", "Cliente 0", "Perdido 1"]);
  assert.ok(await pagina.getByText("viu o print").isVisible());
  assert.equal(await pagina.locator("#quadro-agente").textContent(), "Vendas");
  const cinco = await card(pagina, "Loja Exemplo Cinco").innerText();
  for (const parte of [/Canoas/, /WhatsApp/, /Esperando você/, /há \d+ (min|h|d)/]) assert.match(cinco, parte);
  assert.match(await card(pagina, "Loja Exemplo Seis").innerText(), /telefone repetido/);
  assert.doesNotMatch(await card(pagina, "Loja Exemplo Um").innerText(), /aguardando|repetido|prévia|assumida/);
  assert.equal(await pagina.locator("#colunas [data-coluna=cliente] .vazio").count(), 1);
  assert.equal(await pagina.locator('#trilho a[data-s="equipe"]').getAttribute("aria-current"), "page");
});

test("a faixa Hoje: enviadas e teto, fila de envio, para retomar, respostas e o que espera você", sem, async (t) => {
  const { pagina } = await abrir(t, { semear: (banco) => inserirLead(banco, { agente: "vendas", canal: "whatsapp", nome: "Loja parada", etapa: "abordada", abordadaEm: "2026-11-20T13:00:00.000Z" }) });
  const faixa = await pagina.locator("#hoje > div").evaluateAll((ds) => ds.map((d) => `${d.querySelector("dt").textContent}: ${d.querySelector("dd").textContent}`));
  // O lembrete da Loja parada está devido (mais de 3 dias da abertura) e o follow-up da p-4 também (viu o print ontem e
  // não escreveu, 2617620); p-5 respondeu por último e espera o dono.
  assert.deepEqual(faixa, ["Enviadas hoje: 0 de 30", "Na fila de envio: 0", "Para retomar: 2", "Respostas esperando: 1", "Aguardando você: 1"]);
});

test("nome com <img onerror> aparece como texto", sem, async (t) => {
  const ruim = '<img src=x onerror="window.pwn=1">';
  const { pagina } = await abrir(t, { importado: false, semear: async (banco) => {
    const id = await inserirLead(banco, { agente: "vendas", canal: "whatsapp", nicho: "x", nome: ruim, cidade: ruim, etapa: "respondeu" });
    const { rows } = await banco.consultar("insert into prospeccao_conversas (agente, jid, lead) values ('vendas', '1@lid', $1) returning id", [id]);
    await banco.consultar("insert into prospeccao_mensagens (conversa, msg_id, de_mim, texto, ts) values ($1, 'm', false, $2, $3)", [rows[0].id, ruim, AGORA]);
  } });
  assert.equal(await pagina.locator(".card .nome").textContent(), ruim);
  await pagina.locator(".card").click();
  await pagina.locator("#conversa .fala").waitFor();
  assert.match(await pagina.locator("#conversa .fala").innerText(), /<img src=x/);
  assert.equal(await pagina.locator("#lead-nome").textContent(), ruim);
  assert.equal(await pagina.locator("#quadro img, #lead img").count(), 0);
  assert.equal(await pagina.evaluate(() => window.pwn), undefined);
});

test("clicar abre a conversa; Assumir e Devolver mudam a marca no card", sem, async (t) => {
  const { pagina, banco } = await abrir(t);
  await card(pagina, "Loja Exemplo Três").click();
  await pagina.locator("#conversa .fala").first().waitFor();
  const falas = await pagina.locator("#conversa .fala").allInnerTexts();
  assert.equal(falas.length, 2);
  assert.match(falas[0], /Falo com a Loja Exemplo Três\?/);
  assert.match(falas[1], /\[chave PIX\]/, "o marcador interno da chave não aparece");
  assert.doesNotMatch(await pagina.locator("#lead").innerText(), /\{\{|@s\.whatsapp|marmoraria|moveis/);
  await pagina.getByRole("button", { name: "Assumir", exact: true }).click();
  await pagina.getByRole("button", { name: "Devolver", exact: true }).waitFor();
  const tres = async () => (await listarLeads(banco, { agente: "vendas" })).find((l) => l.placeId === "p-3");
  assert.equal((await tres()).assumida, true);
  await pagina.locator("#lead-fechar").click();
  await card(pagina, "Loja Exemplo Três").getByText("Você assumiu").waitFor();
  await card(pagina, "Loja Exemplo Três").click();
  await pagina.getByRole("button", { name: "Devolver", exact: true }).click();
  await pagina.getByRole("button", { name: "Assumir", exact: true }).waitFor();
  assert.deepEqual([(await tres()).assumida, (await tres()).etapa], [false, "abordada"]);
});

test("a conversa que não dá para ler diz que falhou, e o Assumir que falha também", sem, async (t) => {
  const { pagina, estado } = await abrir(t, { falhar: ["lead", "lead/assumir"] });
  await card(pagina, "Loja Exemplo Um").click();
  await pagina.locator("#conversa-erro").waitFor();
  assert.match(await pagina.locator("#conversa-erro").innerText(), /Não deu para ler a conversa/);
  assert.equal(await pagina.locator("#conversa-vazia").isVisible(), false, "falha não parece conversa vazia");
  await pagina.getByRole("button", { name: "Assumir", exact: true }).click();
  await pagina.locator("#lead-acao-erro", { hasText: "Banco fora do ar" }).waitFor();
  estado.falhar.clear();
  await pagina.locator("#conversa-tentar").click();
  await pagina.locator("#conversa-vazia").waitFor();
  assert.equal(await pagina.locator("#conversa-erro").isVisible(), false);
});

test("filtros de nicho e canal", sem, async (t) => {
  const { pagina } = await abrir(t, { semear: (banco) => inserirLead(banco, { agente: "vendas", canal: "instagram", nicho: "moveis", nome: "Loja do Insta" }) });
  assert.deepEqual(await pagina.locator("#filtro-nicho option").allTextContents(), ["Todos os nichos", "Móveis planejados", "Marmoraria", "Vidraçaria"]);
  await pagina.locator("#filtro-canal").selectOption("instagram");
  await card(pagina, "Loja do Insta").waitFor();
  assert.deepEqual(await nomes(pagina), ["Loja do Insta"]);
  await pagina.locator("#filtro-nicho").selectOption("vidracaria");
  await pagina.locator("#quadro-vazio").waitFor();
  assert.match(await pagina.locator("#quadro-vazio").textContent(), /com esse filtro/);
});

test("filtro trocado no meio de uma leitura: a resposta velha não desenha por cima", sem, async (t) => {
  const { pagina, estado } = await abrir(t, { semear: (banco) => inserirLead(banco, { agente: "vendas", canal: "instagram", nicho: "moveis", nome: "Loja do Insta" }) });
  const segura = estado.depois.leads = porta();
  const velha = pagina.waitForResponse((r) => r.url().endsWith("canal="));
  const saiu = pagina.waitForRequest((r) => r.url().endsWith("canal="));
  await reler(pagina);
  await saiu;
  delete estado.depois.leads;
  await pagina.locator("#filtro-canal").selectOption("instagram");
  await pagina.locator("#colunas .coluna").first().waitFor();
  assert.deepEqual(await nomes(pagina), ["Loja do Insta"]);
  segura.abrir();
  await (await velha).finished();
  await pagina.waitForTimeout(100);
  assert.deepEqual(await nomes(pagina), ["Loja do Insta"]);
});

test("releitura no meio do Assumir: a leitura velha que chega depois não volta o botão", sem, async (t) => {
  const { pagina, estado } = await abrir(t);
  await card(pagina, "Loja Exemplo Três").click();
  await pagina.locator("#conversa .fala").first().waitFor();
  const post = estado.antes["lead/assumir"] = porta(), leitura = estado.depois.lead = porta();
  await botao(pagina, "Assumir").click();
  const saiu = pagina.waitForRequest((r) => /\/lead\?id=/.test(r.url())), velha = pagina.waitForResponse((r) => /\/lead\?id=/.test(r.url()));
  await reler(pagina);
  await saiu;
  await pagina.waitForTimeout(150); // o servidor já respondeu com a marca antiga; a resposta está presa
  const proxima = estado.antes.leads = porta(); // sem isto, a releitura depois do POST descartaria a velha
  post.abrir();
  await botao(pagina, "Devolver").waitFor();
  leitura.abrir();
  await (await velha).finished();
  await pagina.waitForTimeout(100);
  assert.equal(await pagina.locator("#lead-assumir").textContent(), "Devolver");
  assert.match(await pagina.locator("#lead-com-quem").textContent(), /está com você/);
  proxima.abrir();
});

test("painel ou janela fechados antes da resposta: a falha e os avisos aparecem no quadro", sem, async (t) => {
  const { pagina, estado, buscas } = await abrir(t, { falhar: ["lead/assumir"] });
  const recado = pagina.locator("#recado");
  let segura = estado.antes["lead/assumir"] = porta();
  await card(pagina, "Loja Exemplo Três").click();
  await botao(pagina, "Assumir").click();
  await pagina.locator("#lead-fechar").click();
  assert.equal(await recado.isVisible(), false);
  segura.abrir();
  await recado.waitFor();
  assert.match(await recado.innerText(), /Loja Exemplo Três[\s\S]*Banco fora do ar/);
  await recado.getByRole("button", { name: "Fechar o aviso" }).click();
  assert.equal(await recado.isVisible(), false);

  const buscarEFechar = async () => {
    segura = estado.antes.buscar = porta();
    await botao(pagina, "Buscar").click();
    await pagina.locator("#busca-enviar").click();
    await pagina.locator("#busca-fechar").click();
    segura.abrir();
    await recado.waitFor();
    return recado.innerText();
  };
  buscas.resposta = { id: 2, avisos: ["Canoas: as lojas de lá serão cortadas"] };
  assert.match(await buscarEFechar(), /A busca começou[\s\S]*serão cortadas/);
  buscas.falha = Object.assign(new Error("Esse nicho está pausado."), { status: 409 });
  assert.match(await buscarEFechar(), /A busca não começou[\s\S]*pausado/);
});

test("Buscar fechado e reaberto antes da resposta: a cidade escolhida na janela nova fica", sem, async (t) => {
  const { pagina, estado } = await abrir(t);
  const cidade = pagina.locator("#busca-cidade"), segura = estado.antes.buscar = porta();
  await botao(pagina, "Buscar").click();
  await pagina.locator("#busca-nicho").selectOption("marmoraria");
  await pagina.locator("#busca-enviar").click();
  await pagina.locator("#busca-fechar").click();
  await botao(pagina, "Buscar").click();
  await cidade.selectOption("Canoas");
  segura.abrir();
  await pagina.locator("#ultima-busca", { hasText: "Buscando agora" }).waitFor({ state: "attached" });
  assert.equal(await cidade.inputValue(), "Canoas");
});

test("o foco volta ao botão depois de Assumir", sem, async (t) => {
  const { pagina, estado } = await abrir(t);
  await card(pagina, "Loja Exemplo Três").click();
  await pagina.locator("#conversa .fala").first().waitFor();
  const segura = estado.antes["lead/assumir"] = porta();
  await botao(pagina, "Assumir").focus();
  await pagina.keyboard.press("Enter");
  await pagina.waitForTimeout(100);
  segura.abrir();
  await botao(pagina, "Devolver").waitFor();
  await pagina.waitForFunction(() => !document.querySelector("#lead-assumir").disabled);
  assert.equal(await pagina.evaluate(() => document.activeElement.id), "lead-assumir");
});

test("releitura da conversa que falha: quem está no fim vê o erro, e as mensagens dizem de quando são", sem, async (t) => {
  const { pagina, estado } = await abrir(t, { importado: false, semear: async (banco) => {
    const id = await inserirLead(banco, { agente: "vendas", canal: "whatsapp", nome: "Loja comprida", etapa: "respondeu" });
    const { rows } = await banco.consultar("insert into prospeccao_conversas (agente, jid, lead) values ('vendas', '1@lid', $1) returning id", [id]);
    for (let i = 0; i < 40; i++) await banco.consultar("insert into prospeccao_mensagens (conversa, msg_id, de_mim, texto, ts) values ($1, $2, false, $3, $4)", [rows[0].id, `m${i}`, `mensagem ${i}`, AGORA + i]);
  } });
  await card(pagina, "Loja comprida").click();
  await pagina.locator("#conversa .fala").last().waitFor();
  estado.falhar.add("lead");
  await reler(pagina);
  await pagina.locator("#conversa-erro").waitFor();
  assert.match(await pagina.locator("#conversa-erro").innerText(), /última leitura/);
  const lugar = await pagina.evaluate(() => {
    const [e, pe, rolo] = ["#conversa-erro", ".lead-pe", "#lead-rolo"].map((s) => document.querySelector(s).getBoundingClientRect());
    return { foraDoRolo: e.top >= rolo.bottom - 1, acimaDoPe: e.bottom <= pe.top + 1, naTela: e.bottom <= innerHeight, noFim: (() => { const r = document.querySelector("#lead-rolo"); return r.scrollHeight - r.scrollTop - r.clientHeight < 40; })() };
  });
  assert.deepEqual(lugar, { foraDoRolo: true, acimaDoPe: true, naTela: true, noFim: true });
  assert.equal(await pagina.locator("#conversa .fala").count(), 40);
});

test("a mesma falha repetida não reescreve o alerta", sem, async (t) => {
  const { pagina, estado } = await abrir(t);
  estado.falhar.add("leads");
  await reler(pagina);
  await pagina.locator("#quadro-erro").waitFor();
  await pagina.evaluate(() => { window.mexidas = 0; new MutationObserver((m) => { window.mexidas += m.length; }).observe(document.querySelector("#quadro-erro"), { childList: true, characterData: true, subtree: true, attributes: true }); });
  const antes = estado.leituras;
  await reler(pagina);
  for (let i = 0; i < 50 && estado.leituras === antes; i++) await pagina.waitForTimeout(20);
  await pagina.waitForTimeout(150);
  assert.equal(await pagina.evaluate(() => window.mexidas), 0);
});

test("leitura que falha diz que falhou e não parece quadro vazio", sem, async (t) => {
  const { pagina, estado } = await abrir(t, { falhar: ["leads"], semear: (banco) => inserirLead(banco, { agente: "vendas", canal: "instagram", nicho: "moveis", nome: "Loja do Insta" }) });
  assert.match(await pagina.locator("#quadro-erro").innerText(), /Não deu para ler o quadro[\s\S]*Banco fora do ar/);
  assert.equal(await pagina.locator("#colunas .coluna").count(), 0, "sem contagem zerada");
  assert.equal(await pagina.locator("#quadro-vazio").isVisible(), false);
  estado.falhar.clear();
  await pagina.locator("#quadro-tentar").click();
  await card(pagina, "Loja Exemplo Um").waitFor();
  assert.equal(await pagina.locator("#quadro-erro").isVisible(), false);

  // Releitura que falha: os cards ficam, com o aviso de que são da última leitura.
  for (const a of ["leads", "hoje", "buscas"]) estado.falhar.add(a);
  await reler(pagina);
  await pagina.locator("#quadro-erro").waitFor();
  assert.match(await pagina.locator("#quadro-erro").innerText(), /última leitura/);
  assert.equal((await nomes(pagina)).length, 7);
  assert.equal(await pagina.locator("#hoje").isVisible(), false, "números velhos não passam por números de hoje");
  // Filtro novo que falha: os cards do filtro antigo saem.
  await pagina.locator("#filtro-canal").selectOption("instagram");
  await pagina.locator("#colunas .coluna").first().waitFor({ state: "detached" });
  await pagina.locator("#quadro-erro").waitFor();
  assert.doesNotMatch(await pagina.locator("#quadro-erro").innerText(), /última leitura/);
  estado.falhar.delete("buscas");
  await reler(pagina);
  await pagina.locator("#ultima-busca", { hasText: "Marmoraria em Canoas" }).waitFor();
});

test("só a faixa Hoje ou só a última busca falhando: cada uma diz", sem, async (t) => {
  const { pagina } = await abrir(t, { falhar: ["hoje", "buscas"] });
  assert.match(await pagina.locator("#hoje-erro").innerText(), /Não deu para ler os números de hoje/);
  assert.match(await pagina.locator("#ultima-busca").innerText(), /Não deu para ler a última busca/);
  assert.equal((await nomes(pagina)).length, 6);
});

test("Buscar: só nicho ativo e cidade que vale; o erro no lugar, o aviso e o estado da última busca", sem, async (t) => {
  const { pagina, buscas } = await abrir(t, { semear: async (banco) => {
    await salvarNicho(banco, { agente: "vendas", nicho: nicho("serralheria", "Serralheria"), estado: "pausado" });
    await salvarNicho(banco, { agente: "vendas", nicho: nicho("calhas", "Calhas", [{ nome: "Esteio", lat: -29.85, lon: -51.18 }, { nome: "Sapucaia", lat: -29.83, lon: -51.15 }]), estado: "ativo" });
  } });
  assert.equal(await pagina.locator("#ultima-busca").innerText(), "Última busca: Marmoraria em Canoas. Terminou há 2 h, com 12 lojas novas na fila.");
  assert.ok((await opcoes(pagina.locator("#filtro-nicho"))).includes("Serralheria"), "o filtro segue com o pausado");
  await botao(pagina, "Buscar").click();
  const [qual, onde, enviar] = ["#busca-nicho", "#busca-cidade", "#busca-enviar"].map((s) => pagina.locator(s));
  assert.deepEqual((await opcoes(qual)).sort(), ["Calhas", "Marmoraria", "Móveis planejados", "Vidraçaria"], "sem o pausado");
  await qual.selectOption({ label: "Móveis planejados" });
  // Móveis não tem cidade própria: valem as do agente.
  assert.deepEqual(await opcoes(onde), ["Todas (1 cidade)", "Canoas"]);
  await qual.selectOption({ label: "Calhas" });
  assert.deepEqual(await opcoes(onde), ["Todas (2 cidades)", "Esteio", "Sapucaia"]);
  assert.equal(await onde.inputValue(), "");
  await enviar.click();
  await pagina.locator("#busca").waitFor({ state: "hidden" });
  assert.deepEqual(buscas.pedidos.at(-1), { agente: "vendas", nicho: "calhas", cidade: undefined });

  await botao(pagina, "Buscar").click();
  await qual.selectOption({ label: "Calhas" });
  await onde.selectOption("Sapucaia");
  // A releitura com a janela aberta não desfaz a escolha.
  await reler(pagina);
  await pagina.locator("#ultima-busca", { hasText: "Buscando agora" }).waitFor({ state: "attached" });
  assert.deepEqual([await qual.inputValue(), await onde.inputValue()], ["calhas", "Sapucaia"]);
  buscas.falha = Object.assign(new Error("Esse nicho está pausado."), { status: 409 });
  await enviar.click();
  await pagina.locator("#busca-erro", { hasText: "pausado" }).waitFor();
  buscas.falha = null;
  buscas.resposta = { id: 2, avisos: ["Sapucaia: as lojas de lá serão cortadas"] };
  await enviar.click();
  await pagina.locator("#busca-avisos", { hasText: "serão cortadas" }).waitFor();
  assert.equal(await pagina.locator("#busca-erro").isVisible(), false);
  assert.deepEqual(buscas.pedidos.at(-1), { agente: "vendas", nicho: "calhas", cidade: "Sapucaia" });
  await pagina.locator("#busca-fechar").click();

  buscas.lista = [busca({ estado: "falhou", contagens: null, erro: "A Busca falhou: ENOENT /home/x/out.csv" })];
  await reler(pagina);
  await pagina.locator("#ultima-busca", { hasText: "Não deu certo" }).waitFor();
  assert.doesNotMatch(await pagina.locator("#ultima-busca").innerText(), /ENOENT|\/home/);
});

test("Buscar sem nicho ativo, sem cidade ou sem ter lido os nichos: a janela diz e o botão dela fica desligado", sem, async (t) => {
  const { pagina, estado, banco } = await abrir(t, { importado: false, falhar: ["buscas"], semear: (b) => salvarNicho(b, { agente: "vendas", nicho: nicho("serralheria", "Serralheria"), estado: "pausado" }) });
  const enviar = pagina.locator("#busca-enviar"), erro = pagina.locator("#busca-impede");
  await botao(pagina, "Buscar").click();
  assert.match(await erro.innerText(), /Não deu para ler os nichos/);
  assert.equal(await enviar.isDisabled(), true);
  estado.falhar.clear();
  await reler(pagina);
  await pagina.locator("#busca-impede", { hasText: "Nenhum nicho ativo" }).waitFor();
  assert.equal(await enviar.isDisabled(), true);
  await salvarNicho(banco, { agente: "vendas", nicho: nicho("serralheria", "Serralheria"), estado: "ativo" });
  await reler(pagina);
  await pagina.locator("#busca-impede", { hasText: "nenhuma cidade" }).waitFor();
  assert.equal(await enviar.isDisabled(), true);
  await salvarListas(banco, "vendas", { cidades: [{ nome: "Canoas", lat: -29.9178, lon: -51.1839 }] });
  await reler(pagina);
  await erro.waitFor({ state: "hidden" });
  assert.equal(await enviar.isDisabled(), false);
});

test("coluna comprida mostra os primeiros e o resto por Ver mais; a releitura não fecha nem rouba o foco", sem, async (t) => {
  const { pagina, banco } = await abrir(t, { importado: false, semear: async (b) => {
    for (let i = 1; i <= 40; i++) await inserirLead(b, { agente: "vendas", canal: "whatsapp", nome: `Loja ${i}` });
  } });
  assert.deepEqual((await colunas(pagina))[0], "Fila 40");
  assert.equal((await nomes(pagina)).length, 8);
  await pagina.getByRole("button", { name: "Ver mais 30" }).click();
  assert.equal((await nomes(pagina)).length, 38);
  await card(pagina, "Loja 33").focus();
  await inserirLead(banco, { agente: "vendas", canal: "whatsapp", nome: "Loja nova" });
  await reler(pagina);
  await pagina.locator("h2 .n", { hasText: "41" }).waitFor();
  assert.equal(await pagina.evaluate(() => document.activeElement.querySelector(".nome")?.textContent), "Loja 33");
});

test("relê a cada 10 s com a aba à vista e para com ela escondida", sem, async (t) => {
  const { pagina, estado } = await abrir(t, { relogio: true });
  const esconder = (sim) => pagina.evaluate((v) => { Object.defineProperty(document, "hidden", { configurable: true, get: () => v }); document.dispatchEvent(new Event("visibilitychange")); }, sim);
  const passaDe = async (n) => { for (let i = 0; i < 100 && estado.leituras <= n; i++) await pagina.waitForTimeout(20); return estado.leituras > n; };
  let antes = estado.leituras;
  await pagina.clock.runFor(10_500);
  assert.equal(await passaDe(antes), true);
  await esconder(true);
  antes = estado.leituras;
  await pagina.clock.runFor(35_000);
  await pagina.waitForTimeout(200);
  assert.equal(estado.leituras, antes);
  await esconder(false);
  assert.equal(await passaDe(antes), true, "ao voltar, relê na hora");
});

test("390 px: colunas empilhadas e nada rola para o lado, com a conversa e a Busca abertas também", sem, async (t) => {
  const { pagina } = await abrir(t, { largura: 390, tema: "dark" });
  const cabe = () => pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("dialog[open]")].every((d) => { const r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && d.scrollWidth <= d.clientWidth; }));
  assert.equal(await pagina.locator("#colunas").evaluate((n) => getComputedStyle(n).gridTemplateColumns.split(" ").length), 1);
  assert.equal(await cabe(), true);
  await card(pagina, "Loja Exemplo Três").click();
  await pagina.locator("#conversa .fala").first().waitFor();
  assert.equal(await cabe(), true);
  assert.equal(await pagina.getByRole("button", { name: "Assumir", exact: true }).isVisible(), true);
  await pagina.locator("#lead-fechar").click();
  await pagina.getByRole("button", { name: "Buscar", exact: true }).click();
  assert.equal(await cabe(), true);
});

test("sem lead nenhum o vazio vem escrito; sem agente no endereço a página explica", sem, async (t) => {
  const { pagina, url } = await abrir(t, { importado: false });
  assert.match(await pagina.locator("#quadro-vazio").textContent(), /Nenhuma loja ainda/);
  assert.equal(await pagina.locator("#quadro-erro").isVisible(), false);
  await pagina.goto(url + "/prospeccao");
  await pagina.locator("#quadro-erro").waitFor();
  assert.match(await pagina.locator("#quadro-erro").innerText(), /Abra o quadro pela conversa do agente/);
});

test("a página dá 404 com o módulo desligado", async (t) => {
  const { url, cookie } = await subir(t, { ligado: false, banco: { consultar: async () => ({ rows: [] }) } });
  assert.equal((await fetch(url + "/prospeccao?agente=vendas", { headers: { cookie } })).status, 404);
});
