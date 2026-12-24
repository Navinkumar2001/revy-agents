// O Configurar da Prospecção no navegador (/agente?id=vendas): as quatro linhas e o Avançado, com o servidor, o registro de
// agentes e o banco de teste de verdade. Só o gateway é falso. Pula sem Chrome ou sem BRAIN_DB_URL_TESTE.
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
import { bancoDeTeste, semBanco } from "../../ops/testes/banco-teste.mjs";
import { criarServidor } from "./server.mjs";
import { AVISO_SEM_CHAVE_DOS_DOIS } from "../../ops/agente/modelo.mjs";

const CHROME = encontrarChrome();
// Fotos: PROSPECCAO_CONFIG_FOTOS=<pasta>.
const FOTOS = process.env.PROSPECCAO_CONFIG_FOTOS;
const sem = { skip: semBanco || (!CHROME && "sem Chrome"), timeout: 60_000 };
const cidade = (nome, lat = -29.9, lon = -51.1) => ({ nome, lat, lon });
const nicho = (slug, nome, extra) => ({ slug, nome, canal: "whatsapp", buscas: [nome.toLowerCase()], cidades: [], entra: ["granito"], corta: [], ...extra });
const BLOCO = { modelo: "claude-code-deepseek", ritmo: { whatsapp: { primeiroDia: 7 } }, respostasLigadas: false };

// 3 nichos do WhatsApp (um com cidades próprias e molde, um com as do agente, um pausado), um do Instagram que não aparece
// e as listas.
async function semear(banco) {
  await salvarNicho(banco, { agente: "vendas", nicho: nicho("marmoraria", "Marmoraria", { cidades: [cidade("Canoas"), cidade("Esteio")], profundidade: 1, notaMin: 4.5, molde: "loja-a" }), estado: "ativo" });
  await salvarNicho(banco, { agente: "vendas", nicho: nicho("moveis", "Móveis planejados"), estado: "ativo" });
  await salvarNicho(banco, { agente: "vendas", nicho: nicho("vidro", "Vidraçaria"), estado: "pausado" });
  await salvarNicho(banco, { agente: "vendas", nicho: nicho("insta", "Pet shop do Instagram", { canal: "instagram" }), estado: "pausado" });
  await salvarListas(banco, "vendas", { cidades: [cidade("Canoas"), cidade("Porto Alegre"), cidade("Viamão")], regiao: ["Canoas", "Porto Alegre"], franquias: ["Rede Exemplo"], persona: "Alex" });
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
  // `antes[acao]` segura o pedido, `depois[acao]` segura a resposta; as ações em `falhar` respondem 503; `trocar[acao]`
  // muda a resposta de verdade (o envio liberado ou não: no código ele é liberado desde 449e29f).
  const estado = { falhar: new Set(falhar), erros: [], pedidos: [], antes: {}, depois: {}, trocar: {} };
  const nova = async () => {
    const p = await ctx.newPage();
    p.on("pageerror", (x) => estado.erros.push(x.message));
    await p.goto(`${url}/agente?id=vendas`);
    await p.locator("#abre-prospeccao").click();
    await p.locator("#prospeccao .pc-linha").first().waitFor();
    if (!estado.falhar.has("config")) await p.locator("#prospeccao:not([aria-busy])").waitFor();
    return p;
  };
  await ctx.route("**/api/prospeccao/**", async (rota) => {
    const r = rota.request(), acao = new URL(r.url()).pathname.split("/").slice(4).join("/");
    const { [acao]: antes } = estado.antes, { [acao]: depois } = estado.depois;
    if (r.method() === "POST") estado.pedidos.push([acao, r.postDataJSON()]);
    await antes;
    if (estado.falhar.has(acao)) return rota.fulfill({ status: 503, contentType: "application/json", body: '{"erro":"Banco fora do ar."}' });
    const { [acao]: trocar } = estado.trocar;
    if (!depois && !trocar) return rota.continue();
    const resposta = await rota.fetch();
    await depois;
    if (trocar) return rota.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(trocar(await resposta.json())) });
    return rota.fulfill({ response: resposta });
  });
  t.after(() => assert.deepEqual(estado.erros, [], "erro de JavaScript na página"));
  const p = await nova();
  return { p, nova, estado, banco, raiz, bloco: () => lerAgentes(raiz).vendas.prospeccao };
}
const linha = (p, titulo) => p.locator(".pc-linha", { has: p.locator("h2", { hasText: new RegExp(`^${titulo}$`) }) });
const avancado = (p) => p.locator(".pc-avancado");
const abrirAvancado = async (p) => { await p.getByRole("button", { name: /^Avançado/ }).click(); return avancado(p); };
const toast = (p, texto) => p.locator(".toast", { hasText: texto }).waitFor();
const salvarPagina = async (p) => { await p.locator("#salvar-pc").click(); await toast(p, "Salvo"); };
const liberar = (estado) => { estado.trocar.controle = (c) => ({ ...c, liberado: true }); };
const travar = (estado) => { estado.trocar.controle = (c) => ({ ...c, liberado: false }); };

test("quatro linhas e o Avançado fechado; só os nichos do WhatsApp, com o selo do estado", sem, async (t) => {
  const { p } = await abrir(t);
  assert.deepEqual(await p.locator(".pc-linha h2").allTextContents(), ["WhatsApp", "Envio", "Nichos", "Preços"]);
  assert.equal(await p.getByRole("button", { name: /^Avançado/ }).getAttribute("aria-expanded"), "false");
  assert.equal(await p.locator(".pc-av-corpo").isVisible(), false);
  const nichos = linha(p, "Nichos");
  assert.deepEqual(await nichos.locator("li strong").allTextContents(), ["Marmoraria", "Móveis planejados", "Vidraçaria"]);
  assert.deepEqual(await nichos.locator(".pc-selo").allTextContents(), ["Ativo", "Ativo", "Pausado"]);
  assert.deepEqual(await nichos.locator("li .pc-dica").allTextContents(), ["em 2 cidades", "em 3 cidades", "em 3 cidades"]);
  assert.equal(await nichos.locator(".pc-contagem").textContent(), "2 ativos, 1 pausado");
  assert.equal(await p.getByText("Pet shop do Instagram").count(), 0, "nicho do Instagram não aparece");
  assert.equal(await nichos.getByRole("link", { name: "Peça na conversa" }).getAttribute("href"), "/conversa?agente=vendas");
  assert.deepEqual(await linha(p, "Preços").locator(".pc-valor").allTextContents(), ["R$ 997", "R$ 847", "R$ 767", "R$ 693"]);
  assert.equal(await linha(p, "Preços").locator(".pc-mensal").textContent(), "Mensalidade de R$ 69. Entrada de 50% para começar.");
  assert.ok(await p.getByText("Os textos das mensagens não ficam aqui. Para ver ou mudar um, peça na conversa: “me mostra a abertura”.").isVisible());
  assert.equal(await p.locator("#prospeccao textarea:visible").count(), 0, "nada de texto nem formulário de nicho na tela");
  assert.equal(await p.getByRole("switch", { name: "Aprovar cada mensagem antes de sair" }).getAttribute("aria-checked"), "true");
});

test("Nichos: pausar e ativar na hora muda o selo; a falha diz e deixa tentar; rascunho espera aprovação, sem botão", sem, async (t) => {
  const { p, banco, estado } = await abrir(t, { async dados(b) {
    await semear(b);
    await salvarNicho(b, { agente: "vendas", nicho: nicho("pet", "<img src=x onerror=alert(1)>"), estado: "rascunho" });
  } });
  const nichos = linha(p, "Nichos"), item = (nome) => nichos.locator("li", { has: p.locator("strong", { hasText: nome }) });
  assert.equal(await item("<img src=x").locator(".pc-selo").textContent(), "Esperando aprovação");
  assert.equal(await item("<img src=x").getByRole("button").count(), 0);
  assert.equal(await p.locator("#prospeccao img:not(.pc-amostra)").count(), 0, "o nome não vira HTML");
  await nichos.getByRole("button", { name: "Pausar Marmoraria" }).click();
  await nichos.getByRole("button", { name: "Ativar Marmoraria" }).waitFor();
  assert.equal(await item("Marmoraria").locator(".pc-selo").textContent(), "Pausado");
  assert.equal(await nichos.getByRole("button", { name: "Ativar Marmoraria" }).evaluate((x) => x === document.activeElement), true, "o foco fica no botão");
  await nichos.getByRole("button", { name: "Ativar Vidraçaria" }).click();
  await nichos.getByRole("button", { name: "Pausar Vidraçaria" }).waitFor();
  assert.equal(await nichos.locator(".pc-contagem").textContent(), "2 ativos, 1 pausado, 1 esperando aprovação");
  assert.deepEqual((await listarNichos(banco, "vendas", { estados: ["ativo", "pausado"] })).filter((n) => n.canal === "whatsapp").map((n) => [n.slug, n.estado]), [["marmoraria", "pausado"], ["moveis", "ativo"], ["vidro", "ativo"]]);
  assert.deepEqual(estado.pedidos, [["nicho", { nicho: { slug: "marmoraria" }, estado: "pausado" }], ["nicho", { nicho: { slug: "vidro" }, estado: "ativo" }]]);
  assert.equal((await lerNicho(banco, "vendas", "marmoraria")).notaMin, 4.5, "pausar não mexe no resto do nicho");
  estado.falhar.add("nicho");
  await nichos.getByRole("button", { name: "Pausar Vidraçaria" }).click();
  await item("Vidraçaria").locator(".erro", { hasText: "Banco fora do ar." }).waitFor();
  assert.ok(await nichos.getByRole("button", { name: "Pausar Vidraçaria" }).isEnabled());
});

test("Envio sem liberação no código: a chave fica desligada e travada, com a frase", sem, async (t) => {
  const { p, estado } = await abrir(t);
  travar(estado);
  await p.reload(); await p.locator("#abre-prospeccao").click(); await p.locator("#prospeccao:not([aria-busy])").waitFor();
  const envio = linha(p, "Envio"), chave = envio.getByRole("switch", { name: "Abrir conversas novas" });
  await envio.getByText("O envio ainda não foi liberado nesta versão.").waitFor();
  assert.deepEqual([await chave.isDisabled(), await chave.getAttribute("aria-checked")], [true, "false"]);
  assert.ok(await envio.getByText("Conversas novas pausadas").isVisible());
  assert.deepEqual(estado.pedidos, []);
});

test("Envio liberado: ligar abre conversas novas, desligar só pausa as novas", sem, async (t) => {
  const { p, estado } = await abrir(t);
  liberar(estado);
  await p.reload(); await p.locator("#abre-prospeccao").click(); await p.locator("#prospeccao:not([aria-busy])").waitFor();
  const envio = linha(p, "Envio"), chave = envio.getByRole("switch", { name: "Abrir conversas novas" });
  await envio.getByText("Quem já está conversando continua recebendo resposta.").waitFor();
  assert.equal(await chave.isEnabled(), true);
  // O servidor de verdade recusaria ligar (a liberação é do código): a resposta é a de quem liberou.
  estado.trocar.controle = (c) => ({ ...c, liberado: true, envioLigado: true, pausado: false });
  await chave.click();
  await envio.getByText("Abrindo conversas novas").waitFor();
  await envio.getByText("No ritmo abaixo. Quem responde recebe resposta em segundos, no horário das respostas.").waitFor();
  assert.equal(await chave.getAttribute("aria-checked"), "true");
  estado.trocar.controle = (c) => ({ ...c, liberado: true, envioLigado: true, pausado: true });
  await chave.click();
  await envio.getByText("Conversas novas pausadas").waitFor();
  assert.deepEqual(estado.pedidos, [["controle", { envioLigado: true, pausado: false }], ["controle", { pausado: true }]]);
});

test("ritmo e aprovação vão no Salvar da janela; a chave geral muda todos os tipos e mostra quando estão misturados", sem, async (t) => {
  const { p, bloco } = await abrir(t);
  const envio = linha(p, "Envio"), aprovar = envio.getByRole("switch", { name: "Aprovar cada mensagem antes de sair" });
  assert.equal(await envio.getByLabel("Dias").inputValue(), "1,2,3,4,5");
  assert.equal(await envio.locator("select option:checked").textContent(), "Segunda a sexta");
  await envio.getByLabel("Conversas novas por dia").fill("12");
  await envio.getByLabel("Começa às (hora)").fill("8");
  await envio.getByLabel("Termina às (hora)").fill("20");
  await envio.getByLabel("Dias").selectOption({ label: "Segunda a sábado" });
  await aprovar.click();
  assert.equal(await aprovar.getAttribute("aria-checked"), "false");
  await salvarPagina(p);
  const b = bloco();
  assert.deepEqual([b.ritmo.whatsapp.diario, b.ritmo.horario, b.ritmo.whatsapp.primeiroDia, b.respostasLigadas], [12, { inicio: 8, fim: 20, dias: [1, 2, 3, 4, 5, 6] }, 7, false]);
  assert.ok(Object.values(b.ensaio).every((v) => v === false), "todos os tipos, até os sem campo na tela");

  const av = await abrirAvancado(p);
  await av.getByRole("switch", { name: "Aprovar: lembrete" }).click();
  assert.equal(await aprovar.getAttribute("aria-checked"), "false");
  assert.equal(await aprovar.getAttribute("data-meio"), "");
  await envio.getByText("Só alguns tipos passam por você agora. O detalhe está no Avançado.").waitFor();
  await aprovar.click();
  assert.equal(await aprovar.getAttribute("aria-checked"), "true");
  for (const tipo of ["primeira mensagem", "lembrete", "retomada da conversa", "apresentação (2ª mensagem)", "respostas"]) {
    assert.equal(await av.getByRole("switch", { name: `Aprovar: ${tipo}` }).getAttribute("aria-checked"), "true", tipo);
  }
});

test("horário com o fim antes do início: a recusa do servidor aparece no campo Horário", sem, async (t) => {
  const { p, bloco } = await abrir(t);
  const envio = linha(p, "Envio");
  await envio.getByLabel("Começa às (hora)").fill("18");
  await envio.getByLabel("Termina às (hora)").fill("9");
  await p.locator("#salvar-pc").click();
  const campo = envio.locator(".pc-campo", { has: p.getByRole("group", { name: "Horário" }) });
  await campo.locator(".erro", { hasText: "O horário deve começar antes de terminar." }).waitFor();
  assert.equal(await p.locator("#erro").isVisible(), false);
  assert.equal(await envio.getByLabel("Começa às (hora)").evaluate((x) => x === document.activeElement), true);
  assert.deepEqual(bloco().ritmo.horario, { inicio: 9, fim: 18, dias: [1, 2, 3, 4, 5] });
});

test("Preços: editar abre os campos na linha, os degraus acompanham e o Salvar da janela grava", sem, async (t) => {
  const { p, bloco } = await abrir(t);
  const precos = linha(p, "Preços"), editar = precos.getByRole("button", { name: "edite aqui" });
  assert.equal(await precos.getByLabel("Mensalidade (em reais)").isVisible(), false);
  await editar.click();
  assert.equal(await editar.getAttribute("aria-expanded"), "true");
  await precos.getByLabel(/^Escada de preços/).fill("900, 800");
  await precos.getByLabel("Mensalidade (em reais)").fill("79");
  assert.deepEqual(await precos.locator(".pc-valor").allTextContents(), ["R$ 900", "R$ 800"]);
  assert.deepEqual(await precos.locator(".pc-quando").allTextContents(), ["oferta inicial", "piso"]);
  assert.equal(await precos.locator(".pc-mensal").textContent(), "Mensalidade de R$ 79. Entrada de 50% para começar.");
  await salvarPagina(p);
  assert.deepEqual(bloco().cobranca, { escada: [900, 800], mensalidade: 79, entradaPct: 50 });
  // A escada crescente é recusada no campo dela, com a linha aberta.
  await precos.getByLabel(/^Escada de preços/).fill("800, 900");
  await editar.click();
  await p.locator("#salvar-pc").click();
  await precos.locator(".erro", { hasText: "decrescente" }).waitFor();
  assert.equal(await editar.getAttribute("aria-expanded"), "true");
});

test("Avançado: modelo, fila, lojas por cidade e lembrete no Salvar da janela; cidades e listas com botão próprio", sem, async (t) => {
  const { p, banco, bloco, estado } = await abrir(t);
  const av = await abrirAvancado(p);
  assert.equal(await p.getByRole("button", { name: /^Avançado/ }).getAttribute("aria-expanded"), "true");
  assert.ok(await av.getByLabel("Lojas por cidade em cada busca").isVisible());
  // O mesmo menu do chat (decisão do dono, 20 dez): o DeepSeek salvo sem chave fica marcado, com o mesmo aviso do chat; o Ember,
  // sem chave, aparece apagado e não dá para escolher. Nenhum texto cita o motor; o OpenCode só aparece no aviso,
  // como o passo onde se conecta (decisão do dono, 24 dez).
  assert.ok(await av.locator(".pc-campo .pc-dica", { hasText: AVISO_SEM_CHAVE_DOS_DOIS }).isVisible());
  assert.equal(await av.getByLabel("Conta do Claude").isVisible(), false, "o DeepSeek não usa conta");
  const botao = av.locator(".seletor-modelo .cv-seletor");
  assert.match(await botao.innerText(), /DeepSeek/);
  await botao.click();
  const menu = av.locator(".seletor-modelo .cv-menu");
  assert.deepEqual(await menu.locator(".cv-menu-texto b").allTextContents(), ["DeepSeek", "Ember", "Claude"]);
  assert.equal(await menu.locator('[data-modelo="claude-code-ember"]').getAttribute("aria-disabled"), "true");
  // O marcado que não roda: o botão diz "Não conectado" e o menu não põe ✓ nele; o aviso da chave vem uma vez, embaixo dos dois.
  assert.match(await botao.innerText(), /Não conectado/);
  assert.equal(await menu.locator('[data-modelo="claude-code-deepseek"] .cv-menu-certo').count(), 0);
  assert.deepEqual(await menu.locator(".cv-menu-aviso").allInnerTexts(), [AVISO_SEM_CHAVE_DOS_DOIS]);
  assert.deepEqual(await menu.locator("[data-esforco]").allTextContents(), ["Padrão (alto)", "Baixo", "Médio", "Alto", "Muito alto", "Máximo"]);
  assert.doesNotMatch((await av.innerText()).replace(/no passo OpenCode/g, ""), /opencode|claude code|openclaw/i);
  if (FOTOS) await av.screenshot({ path: join(FOTOS, "avancado-modelo-menu.png") });
  await menu.locator('[data-modelo="claude-code-ember"]').click({ force: true });
  assert.match(await botao.innerText(), /DeepSeek/, "o apagado não é escolhido");
  assert.equal(await av.getByLabel("Cidades", { exact: true }).inputValue(), "Canoas, -29.9, -51.1\nPorto Alegre, -29.9, -51.1\nViamão, -29.9, -51.1");
  await menu.locator('[data-modelo="claude-code"]').click();
  assert.match(await botao.innerText(), /Claude/);
  // Só as contas que existem no registro; sem a pessoal1 não há "a padrão", e a primeira já vem marcada.
  assert.deepEqual(await av.getByLabel("Conta do Claude").locator("option").allTextContents(), ["pessoal", "loja"]);
  assert.equal(await av.getByLabel("Conta do Claude").inputValue(), "pessoal");
  if (FOTOS) await av.screenshot({ path: join(FOTOS, "avancado-modelo-claude.png") });
  await av.getByLabel("Conta do Claude").selectOption({ label: "loja" });
  await av.getByLabel("Nota mínima no Google").fill("4.2");
  await av.getByRole("switch", { name: "Só lojas com celular" }).click();
  await av.getByLabel("Lojas por cidade em cada busca").fill("5");
  await av.getByLabel("Dias até o lembrete").fill("2");
  // A espera de gente antes de responder e o horário das respostas: em segundos e em horas, vindos do padrão.
  assert.deepEqual([await av.getByLabel("Pelo menos (segundos)").inputValue(), await av.getByLabel("No máximo (segundos)").inputValue()], ["20", "45"]);
  assert.deepEqual([await av.getByLabel("Responde a partir das (hora)").inputValue(), await av.getByLabel("Responde até as (hora)").inputValue()], ["8", "22"]);
  await av.getByLabel("No máximo (segundos)").fill("60");
  await av.getByLabel("Responde até as (hora)").fill("21");
  await salvarPagina(p);
  const b = bloco();
  assert.deepEqual([b.modelo, b.conta, b.fila, b.busca, b.dias.lembrete, b.ritmo.whatsapp.primeiroDia], ["claude-code", "loja", { notaMin: 4.2, avaliacoesMin: 15, exigeCelular: false }, { profundidade: 5 }, 2, 7]);
  assert.deepEqual([b.ritmo.whatsapp.resposta, b.ritmo.horarioRespostas], [{ min: 20, max: 60 }, { inicio: 8, fim: 21, dias: [0, 1, 2, 3, 4, 5, 6] }]);

  await av.getByLabel("Franquias que ele pula").fill("Rede Exemplo\nOutra Rede");
  await av.locator(".pc-falta").waitFor();
  await av.getByRole("button", { name: "Salvar listas" }).click();
  await av.locator(".pc-falta").waitFor({ state: "hidden" });
  const l = await lerListas(banco, "vendas");
  assert.deepEqual([l.franquias, l.regiao, l.cidades.length], [["Rede Exemplo", "Outra Rede"], ["Canoas", "Porto Alegre"], 3]);
  assert.deepEqual(estado.pedidos, [["listas", { listas: { franquias: ["Rede Exemplo", "Outra Rede"] } }]]);

  // A recusa de um campo do Avançado com ele fechado: abre e aponta.
  await av.getByLabel("Lojas por cidade em cada busca").fill("99");
  await p.getByRole("button", { name: /^Avançado/ }).click();
  await p.locator("#salvar-pc").click();
  await av.locator(".erro", { hasText: "inteiro de 1 a 20" }).waitFor();
  assert.equal(await p.getByRole("button", { name: /^Avançado/ }).getAttribute("aria-expanded"), "true");
});

test("Avançado: print por nicho muda na hora; sem molde, a chave fica travada", sem, async (t) => {
  const { p, banco, estado } = await abrir(t);
  const av = await abrirAvancado(p);
  const print = av.getByRole("switch", { name: "Print no lembrete de Marmoraria" });
  assert.equal(await av.getByRole("switch", { name: "Print no lembrete de Vidraçaria" }).isDisabled(), true);
  assert.ok(await av.getByText("Vidraçaria (sem molde: peça na conversa)").isVisible());
  await print.click();
  await p.waitForFunction(() => document.querySelector('[aria-label="Print no lembrete de Marmoraria"]').getAttribute("aria-checked") === "true");
  assert.equal((await lerNicho(banco, "vendas", "marmoraria")).previa, "print");
  assert.deepEqual(estado.pedidos, [["previa", { nicho: "marmoraria", previa: "print" }]]);
});

test("banco fora do ar: Nichos e Avançado dizem, o resto segue, e tentar de novo traz o que falta", sem, async (t) => {
  const { p, estado, bloco } = await abrir(t, { falhar: ["config"] });
  const nichos = linha(p, "Nichos");
  await nichos.getByText("Não deu para ler. Banco fora do ar.").waitFor();
  assert.equal(await nichos.locator(".pc-contagem").textContent(), "Não deu para ler");
  assert.deepEqual(await linha(p, "Preços").locator(".pc-valor").allTextContents(), ["R$ 997", "R$ 847", "R$ 767", "R$ 693"]);
  await linha(p, "Envio").getByLabel("Conversas novas por dia").fill("15");
  await salvarPagina(p);
  assert.equal(bloco().ritmo.whatsapp.diario, 15);
  estado.falhar.clear();
  await nichos.getByRole("button", { name: "Tentar de novo" }).click();
  await nichos.getByRole("button", { name: "Pausar Marmoraria" }).waitFor();
  const av = await abrirAvancado(p);
  assert.ok(await av.getByLabel("Cidades", { exact: true }).isVisible());
});

test("o Salvar da janela não leva nem perde a lista por salvar no Avançado, e diz onde falta", sem, async (t) => {
  const { p, banco, estado } = await abrir(t);
  const av = await abrirAvancado(p), cidades = av.getByLabel("Cidades", { exact: true });
  await cidades.fill("Canoas, -29.9, -51.1");
  await p.keyboard.press("Escape");
  await p.fill("[data-af=nome]", "Vendas 2");
  await p.locator("#salvar").click();
  await toast(p, "Salvo. Ainda falta salvar em Avançado.");
  await p.locator("#abre-prospeccao").click();
  assert.equal(await cidades.inputValue(), "Canoas, -29.9, -51.1");
  assert.equal((await lerListas(banco, "vendas")).cidades.length, 3);
  assert.deepEqual(estado.pedidos, []);
  await av.getByRole("button", { name: "Salvar cidades" }).click();
  await av.locator(".pc-falta").waitFor({ state: "hidden" });
  assert.equal((await lerListas(banco, "vendas")).cidades.length, 1);
});

test("390, 768 e 1440 px: nada rola para o lado nem sai do cartão, com o Avançado e os preços abertos", sem, async (t) => {
  for (const largura of [390, 768, 1440]) {
    const { p } = await abrir(t, { largura, async dados(banco) {
      await semear(banco);
      await salvarNicho(banco, { agente: "vendas", nicho: nicho("comprido", "Nomecompridosemespacoparaquebrarnalinhadocelularpequeno"), estado: "pausado" });
    } });
    await abrirAvancado(p);
    await linha(p, "Preços").getByRole("button", { name: "edite aqui" }).click();
    const medida = await p.evaluate(() => {
      const caixa = document.querySelector(".pc-tela").getBoundingClientRect();
      const fora = [...document.querySelectorAll(".pc-tela *")].filter((e) => e.offsetParent && (e.getBoundingClientRect().right > caixa.right + 1 || e.getBoundingClientRect().left < caixa.left - 1)).map((e) => `${e.tagName}.${e.className}`);
      // A chave e o "edite aqui" dentro da frase têm tamanho próprio; o resto é alvo de dedo.
      const baixos = [...document.querySelectorAll(".pc-tela button, .pc-tela select, .pc-tela input:not([type=checkbox])")].filter((e) => e.offsetParent && !e.matches(".troca, .pc-link") && e.getBoundingClientRect().height < 40).map((e) => e.textContent || e.id);
      return { rola: document.documentElement.scrollWidth - innerWidth, fora, baixos };
    });
    assert.deepEqual(medida, { rola: 0, fora: [], baixos: [] }, `${largura}px`);
  }
});

test("fotos: o menu de modelo do Avançado, 1440 e 390, claro e escuro", { ...sem, skip: sem.skip || !FOTOS }, async (t) => {
  mkdirSync(FOTOS, { recursive: true });
  for (const tema of ["light", "dark"]) for (const [largura, altura] of [[1440, 900], [390, 844]]) {
    const { p } = await abrir(t, { largura, altura, tema });
    const av = await abrirAvancado(p);
    await av.locator(".seletor-modelo .cv-seletor").click();
    const menu = av.locator(".seletor-modelo .cv-menu");
    await menu.waitFor({ state: "visible" });
    const caixa = await menu.boundingBox();
    assert.ok(caixa.x >= 0 && caixa.x + caixa.width <= largura, `${largura}: o menu cabe na tela`);
    await menu.scrollIntoViewIfNeeded();
    await p.mouse.move(1, 1);
    await p.screenshot({ path: join(FOTOS, `prospeccao-modelo-${largura}-${tema === "light" ? "claro" : "escuro"}.png`) });
  }
});
