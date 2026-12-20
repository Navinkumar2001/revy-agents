// O Trabalho do agente de Prospecção no chat dele (/conversa?agente=vendas): a faixa fechada com o resumo de hoje, a lista
// aberta com hora e link do lead, a atualização ao vivo e o 390px. Servidor, registro de agentes e banco de teste de verdade.
// Pula sem Chrome ou sem BRAIN_DB_URL_TESTE. PRINT_TRABALHO=<pasta> grava os prints (1440 claro e escuro, 390).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { encontrarChrome } from "../../ops/arquivos/arquivos.mjs";
import { arquivoAgentes, arquivoPessoas } from "../../ops/comum/caminhos.mjs";
import { definirSenha } from "../../ops/pessoas/senha.mjs";
import { avisar } from "../../ops/prospeccao/avisos.mjs";
import { esperarDono } from "../../ops/prospeccao/etapas.mjs";
import { registrarEvento } from "../../ops/prospeccao/eventos.mjs";
import { inserirLead, mudarLead } from "../../ops/prospeccao/leads.mjs";
import { bancoDeTeste, semBanco } from "../../ops/testes/banco-teste.mjs";
import { criarServidor } from "./server.mjs";

const CHROME = process.env.BRAIN_PRINT_CHROMIUM || encontrarChrome();
const sem = { skip: semBanco || (!CHROME && "sem Chrome"), timeout: 60_000 };
const PRINTS = process.env.PRINT_TRABALHO;
const MIN = 60_000;
// Tudo dentro de hoje em SP e na ordem do roteiro, mesmo perto da meia-noite. Cortar no começo do dia juntava todos os
// eventos no mesmo instante logo depois da meia-noite, e a ordem da lista virava sorteio: com pouco dia, os minutos encolhem
// na mesma proporção. Nos 20 s antes da virada, ou nos 10 s depois, o semeio espera (no máximo 30 s): a tela tem de ver o
// mesmo "hoje" que o semeio.
const DIA = 86_400_000, ROTEIRO = 90 * MIN;
const inicioDoDia = (agora) => { const s = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(agora)); return Date.parse(`${s}T03:00:00Z`); };
let ha;
async function relogioDeHoje() {
  const agora = Date.now(), ini = inicioDoDia(agora);
  const espera = agora - ini < 10_000 ? ini + 10_000 - agora : ini + DIA - agora < 20_000 ? ini + DIA + 10_000 - agora : 0;
  if (espera) await new Promise((r) => setTimeout(r, espera));
  const base = Date.now(), escala = Math.min(1, (base - inicioDoDia(base) - 1000) / ROTEIRO);
  ha = (min) => new Date(base - min * MIN * escala);
}

async function semear(banco) {
  await relogioDeHoje();
  const nomes = ["Clínica Bela Forma", "Studio Pele Viva", "Espaço Renova Estética"];
  const ids = [];
  for (const [i, nome] of nomes.entries()) ids.push(await inserirLead(banco, { agente: "vendas", canal: "whatsapp", nicho: "estetica", nome, telefone: `+55519999900${i + 10}` }));
  await banco.consultar(`insert into prospeccao_buscas (agente, nicho, cidades, estado, contagens, criada, inicio, fim)
    values ('vendas', 'estetica', '[{"nome":"Canoas"},{"nome":"Esteio"},{"nome":"Sapucaia"}]', 'pronta', '{"lidas": 412, "entraram": 37}', $1, $1, $2)`, [ha(90), ha(70)]);
  for (const [i, id] of ids.entries()) {
    await banco.consultar("insert into prospeccao_envios (agente, canal, lead, tipo, estado, enviado_em) values ('vendas', 'whatsapp', $1, 'abertura', 'enviado', $2)", [id, ha(60 - i * 4)]);
  }
  const { rows: [c] } = await banco.consultar("insert into prospeccao_conversas (agente, jid, lead) values ('vendas', 'x@s.whatsapp.net', $1) returning id", [ids[0]]);
  await banco.consultar("insert into prospeccao_mensagens (conversa, msg_id, de_mim, texto, ts) values ($1, 'm1', false, $2, $3)",
    [c.id, "Oi! <b>Quanto</b> fica um site para a clínica?", ha(30).getTime()]);
  await banco.consultar("insert into prospeccao_envios (agente, canal, lead, tipo, estado, enviado_em) values ('vendas', 'whatsapp', $1, 'resposta', 'enviado', $2)", [ids[0], ha(28)]);
  await mudarLead(banco, ids[0], (l) => { l.etapa = "negociando"; esperarDono(l, "interesse", Date.now(), "proposta"); });
  await banco.consultar("update prospeccao_eventos set em = $1 where tipo = 'etapa'", [ha(20)]);
  await avisar(banco, { agente: "vendas", lead: ids[0], tipo: "esperando", agora: ha(19) });
  await registrarEvento(banco, { agente: "vendas", lead: ids[2], tipo: "recusado", dados: { tipo: "lembrete", motivo: "sem WhatsApp" } });
  await banco.consultar("update prospeccao_eventos set em = $1 where tipo = 'recusado'", [ha(10)]);
  return ids;
}

let navegador;
test.after(async () => { await navegador?.close(); });

async function abrir(t, { largura = 1440, altura = 900, tema = "light" } = {}) {
  const banco = await bancoDeTeste(t, { migrado: true });
  const ids = await semear(banco);
  const raiz = mkdtempSync(join(tmpdir(), "prospeccao-trabalho-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  for (const p of ["config", "estado"]) mkdirSync(join(raiz, p), { recursive: true });
  writeFileSync(join(raiz, ".env"), "");
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { prospeccao: true } }));
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, "ana", "senha-da-ana-123");
  writeFileSync(arquivoAgentes(raiz), JSON.stringify({ agentes: { vendas: { nome: "Vendas", personagem: "prospeccao", faz: "Acha lojas e puxa conversa", instrucoes: "", contas: [], prospeccao: { modelo: "claude-code-deepseek" } } } }));
  const buscas = { async ultimas() { return []; }, async recuperar() { return 0; } };
  const s = criarServidor({ raiz, senha: "x", env: {}, sincronizar: () => ({ status: "ok" }), pausaSync: 0, banco: async () => banco, buscasDaProspeccao: buscas, regenerarConfig: async () => {} });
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
  await ctx.addInitScript((tema) => { try { localStorage.setItem("revy-tema", tema); } catch { /* sem armazenamento */ } }, tema);
  const erros = [];
  const p = await ctx.newPage();
  p.on("pageerror", (x) => erros.push(x.message));
  await p.goto(`${url}/conversa?agente=vendas`);
  await p.locator("#workspace:not(.carregando)").waitFor();
  t.after(() => assert.deepEqual(erros, [], "erro de JavaScript na página"));
  return { p, banco, ids };
}
const esconderAvisoDoModelo = (p) => p.evaluate(() => { const n = document.getElementById("agente-motivo"); if (n) n.style.display = "none"; });

test("fechado: uma linha com o resumo de hoje; aberto: hora, frase e link do lead, em ordem, sem telefone nem HTML do lead", sem, async (t) => {
  const { p, ids } = await abrir(t);
  const faixa = p.locator("#faixa-trabalho");
  const resumo = faixa.locator(".tb-resumo");
  await p.waitForFunction(() => document.querySelector("#faixa-trabalho .tb-resumo")?.textContent.startsWith("Hoje: 3"));
  assert.equal(await resumo.textContent(), "Hoje: 3 aberturas, 1 respondeu, 1 resposta minha, 1 passou para você, 1 não saiu");
  const abre = faixa.getByRole("button");
  assert.equal(await abre.getAttribute("aria-expanded"), "false");
  assert.ok((await abre.boundingBox()).height <= 52, "fechado é uma linha só");
  await abre.click();
  assert.equal(await abre.getAttribute("aria-expanded"), "true");
  const frases = await faixa.locator(".tb-frase").allTextContents();
  assert.deepEqual(frases, [
    "Comecei a busca de estetica em 3 cidades",
    "Terminei a busca de estetica: 37 lojas entraram na fila, de 412 lidas",
    "Mandei a abertura para Clínica Bela Forma",
    "Mandei a abertura para Studio Pele Viva",
    "Mandei a abertura para Espaço Renova Estética",
    "Clínica Bela Forma respondeu: “Oi! <b>Quanto</b> fica um site para a clínica?”",
    "Respondi Clínica Bela Forma",
    "Clínica Bela Forma passou a negociar",
    "Precisa de você: Clínica Bela Forma passou para você (pediu proposta)",
    "Problema: Não mandei o lembrete para Espaço Renova Estética: sem WhatsApp",
  ]);
  assert.equal(await faixa.locator(".tb-frase b").count(), 0, "o texto do lead entra como texto");
  assert.equal(await faixa.locator(".tb-lead").first().getAttribute("href"), `/prospeccao?agente=vendas&lead=${ids[0]}`);
  assert.match(await faixa.locator(".tb-hora").first().textContent(), /^\d\d:\d\d$/);
  assert.equal((await p.content()).includes("99999"), false, "sem telefone na página");
  assert.equal(await faixa.locator(".tb-dia-nome").last().textContent(), "Hoje");
  if (PRINTS) { await esconderAvisoDoModelo(p); await p.screenshot({ path: join(PRINTS, "trabalho-1440.png") }); }
  await p.keyboard.press("Escape");
  assert.equal(await abre.getAttribute("aria-expanded"), "false");
});

test("ao vivo: o que acontece com a aba aberta entra no fim da lista", sem, async (t) => {
  const { p, banco, ids } = await abrir(t);
  await p.waitForFunction(() => document.querySelector("#faixa-trabalho .tb-resumo")?.textContent.startsWith("Hoje: 3"));
  await p.locator("#faixa-trabalho").getByRole("button").click();
  await banco.consultar("insert into prospeccao_envios (agente, canal, lead, tipo, estado, enviado_em) values ('vendas', 'whatsapp', $1, 'lembrete', 'enviado', now())", [ids[1]]);
  // A releitura sai a cada 20 s; voltar à aba relê na hora.
  await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await p.waitForFunction(() => document.querySelector("#faixa-trabalho .tb-ev:last-child .tb-frase")?.textContent === "Mandei o lembrete para Studio Pele Viva");
  assert.match(await p.locator("#faixa-trabalho .tb-resumo").textContent(), /1 lembrete/);
});

test("390px: a faixa cabe sem rolar de lado; aberta, a lista rola por dentro", sem, async (t) => {
  const { p } = await abrir(t, { largura: 390, altura: 844 });
  await p.waitForFunction(() => document.querySelector("#faixa-trabalho .tb-resumo")?.textContent.startsWith("Hoje: 3"));
  await p.locator("#faixa-trabalho").getByRole("button").click();
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const caixa = await p.locator("#faixa-trabalho .tb").boundingBox();
  assert.ok(caixa.x >= 0 && caixa.x + caixa.width <= 390, `faixa em ${caixa.x}+${caixa.width}`);
  assert.ok(caixa.height <= 844 * 0.6, "a lista não toma a tela");
  if (PRINTS) { await esconderAvisoDoModelo(p); await p.screenshot({ path: join(PRINTS, "trabalho-390.png") }); }
});

test("tema escuro (só o print)", { ...sem, skip: sem.skip || (!PRINTS && "só com PRINT_TRABALHO") }, async (t) => {
  const { p } = await abrir(t, { tema: "dark" });
  await p.waitForFunction(() => document.querySelector("#faixa-trabalho .tb-resumo")?.textContent.startsWith("Hoje: 3"));
  await p.locator("#faixa-trabalho").getByRole("button").click();
  await esconderAvisoDoModelo(p);
  await p.screenshot({ path: join(PRINTS, "trabalho-1440-escuro.png") });
});
