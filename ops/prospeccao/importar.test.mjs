import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { definirVariavel, lerVariaveis } from "../comum/env-arquivo.mjs";
import { URL_TESTE, bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { hashDoTexto } from "./etapas.mjs";
import { importar, planejar, variavelDoPix } from "./importar.mjs";
import { inserirLead, listarLeads } from "./leads.mjs";
import { lerListas, lerNicho, listarNichos, salvarListas, salvarNicho, travarAgente } from "./nichos.mjs";
import { lerTexto, novaVersao } from "./textos.mjs";

const AQUI = fileURLToPath(new URL(".", import.meta.url));
const ORIGEM = join(AQUI, "teste", "origem-sintetica");
const MAPA = join(AQUI, "teste", "mapa-exemplo.json");
const CHAVE = /chave-falsa-000/i;
const lerJ = (f) => JSON.parse(readFileSync(f, "utf8"));
const mapaExemplo = () => lerJ(MAPA);

const CONTAGENS = {
  leads: 6, porEtapa: { fila: 2, abordada: 1, "viu-print": 1, respondeu: 1, perdido: 1 }, porNicho: { marmoraria: 3, moveis: 2, vidracaria: 1 },
  envios: 5, enviosSemLead: 0, conversasCasadas: 2, conversasIgnoradas: 1, prints: 1, telefoneRepetido: ["p-6"],
};

// Workspace, home, origem e textos descartáveis. `mexer(estado, guarda)` muda a cópia da origem antes de importar.
function cenario(t, mexer) {
  const pasta = mkdtempSync(join(tmpdir(), "importar-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const [raiz, home, origem, textos] = ["ws", "home", "origem", "references"].map((n) => join(pasta, n));
  for (const p of [join(raiz, "config"), home, textos]) mkdirSync(p, { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ pastaDados: ".local/share/prospeccao-teste" }));
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { vendas: { nome: "Vendas", personagem: "prospeccao", faz: "", instrucoes: "", contas: [], prospeccao: { modelo: "claude-code" } } } }));
  writeFileSync(join(textos, "script.md"), "# Roteiro\n\nA chave é chave-falsa-000.\n");
  cpSync(ORIGEM, origem, { recursive: true });
  if (mexer) {
    const [e, g] = ["estado.json", "wa-guarda.json"].map((f) => join(origem, f));
    const [estado, guarda] = [lerJ(e), lerJ(g)];
    mexer(estado, guarda);
    writeFileSync(e, JSON.stringify(estado));
    writeFileSync(g, JSON.stringify(guarda));
  }
  const destinoPrints = join(home, ".local", "share", "prospeccao-teste", "prospeccao", "vendas", "prints");
  return { raiz, home, origem, textos, destinoPrints, ctx: { raiz, home, agente: "vendas", origem, mapa: MAPA, textos, envAntigo: join(origem, "env-antigo") } };
}

function hashDaPasta(pasta) {
  const h = createHash("sha256");
  for (const e of readdirSync(pasta, { recursive: true, withFileTypes: true }).filter((x) => x.isFile()).map((x) => join(x.parentPath, x.name)).sort()) {
    h.update(e).update(readFileSync(e));
  }
  return h.digest("hex");
}

const TABELAS = ["leads", "envios", "conversas", "mensagens", "nichos", "agentes", "textos"];
async function tudoDoBanco(b) {
  const tudo = {};
  for (const n of TABELAS) tudo[n] = (await b.consultar(`select * from prospeccao_${n}`)).rows;
  return tudo;
}
const contar = async (b, tabela) => (await b.consultar(`select count(*)::int n from ${tabela}`)).rows[0].n;
const porLugar = async (b) => Object.fromEntries((await listarLeads(b, { agente: "vendas" })).map((l) => [l.placeId, l]));
const planoDe = (mexer, extra) => {
  const [estado, guarda] = [lerJ(join(ORIGEM, "estado.json")), lerJ(join(ORIGEM, "wa-guarda.json"))];
  mexer?.(estado, guarda);
  return planejar({ estado, guarda, mapa: mapaExemplo(), pix: "chave-falsa-000", prints: ["p-4.png"], ...extra });
};

test("planejar conta o que a origem tem", () => {
  assert.deepEqual(planoDe().contagens, CONTAGENS);
});

test("seco conta sem gravar nada e sem tocar no banco", async (t) => {
  const { ctx, raiz, home } = cenario(t);
  const banco = new Proxy({}, { get: () => { throw new Error("o seco abriu o banco"); } });
  assert.deepEqual(await importar({ ...ctx, banco, seco: true }), CONTAGENS);
  assert.deepEqual(await importar({ ...ctx, envAntigo: undefined, seco: true }), CONTAGENS);
  assert.equal(existsSync(join(raiz, ".env")), false);
  assert.deepEqual(readdirSync(home), []);
});

test("sem a chave antiga, a importação de verdade recusa antes de gravar; o mapa errado também", async (t) => {
  const { ctx, raiz } = cenario(t);
  const banco = new Proxy({}, { get: () => { throw new Error("abriu o banco"); } });
  await assert.rejects(importar({ ...ctx, banco, envAntigo: undefined }), { status: 400, message: /PIX_ANTIGO/ });
  const ruim = join(raiz, "mapa.json");
  writeFileSync(ruim, JSON.stringify({ ...mapaExemplo(), nichoPadrao: "sumido" }));
  await assert.rejects(importar({ ...ctx, mapa: ruim, seco: true }), { status: 400, message: /nichoPadrao/ });
  writeFileSync(ruim, "{ \"segredo\": chave-falsa-000");
  await assert.rejects(importar({ ...ctx, mapa: ruim, seco: true }), (e) => /JSON/.test(e.message) && !CHAVE.test(e.message));
});

test("etapa ou tipo de envio que a máquina não conhece para a importação, sem citar o lead", () => {
  assert.throws(() => planoDe((e) => { e.conversas["p-1"].etapa = "sumida"; }), (x) => x.status === 400 && /etapa/.test(x.message) && !/Loja|p-1/.test(x.message));
  assert.throws(() => planoDe((e) => { e.envios[0].tipo = "carta"; }), { status: 400, message: /envio/ });
});

test("a variável da chave PIX troca o hífen do id", () => {
  assert.equal(variavelDoPix("vendas"), "PROSPECCAO_PIX_VENDAS");
  assert.equal(variavelDoPix("vendas-do-sul"), "PROSPECCAO_PIX_VENDAS_DO_SUL");
});

test("jid: telefone gravado, dígitos ou nome em @lid; grupo e número de @lid nunca casam", () => {
  const c = (jid, extra) => ({ jid, telefone: null, nome: null, lidaAte: 0, mensagens: [{ id: "x", deMim: false, texto: "oi", ts: 1 }], ...extra });
  const casadas = (conversa, mexer) => planoDe((e, g) => { mexer?.(e); g.conversas = { [conversa.jid]: conversa }; }).conversas.map((x) => x.lead);
  assert.deepEqual(casadas(c("5551999990001@s.whatsapp.net")), ["p-1"]);
  assert.deepEqual(casadas(c("222@lid", { telefone: "+555199990002" })), ["p-2"]);
  assert.deepEqual(casadas(c("222@lid", { nome: "  LOJA exemplo  um " })), ["p-1"]);
  assert.deepEqual(casadas(c("222@lid", { nome: "Apelido" }), (e) => { e.conversas["p-2"].tituloWa = "apelido"; }), ["p-2"]);
  assert.deepEqual(casadas(c("5199990001@lid")), []);
  assert.deepEqual(casadas(c("5551999990001@g.us")), []);
  assert.deepEqual(casadas(c("555188880000@s.whatsapp.net", { nome: "Loja Exemplo Um" })), []);
  // Telefone repetido: a conversa é de quem já foi abordado, não de quem só está na fila.
  assert.deepEqual(casadas(c("555199990001@s.whatsapp.net"), (e) => { e.conversas["p-5"].telefone = "+5551999990001"; }), ["p-5"]);
});

test("@lid por nome: só sem telefone e com um lead só; o resto é ignorado e contado", () => {
  const conta = (extra, mexer) => {
    const p = planoDe((e, g) => { mexer?.(e); g.conversas = { "222@lid": { jid: "222@lid", telefone: null, nome: "Loja Exemplo Cinco", lidaAte: 0, mensagens: [], ...extra } }; });
    return [p.conversas.map((x) => x.lead), p.contagens.conversasCasadas, p.contagens.conversasIgnoradas];
  };
  assert.deepEqual(conta({}), [["p-5"], 1, 0], "um lead só, sem telefone");
  for (const telefone of ["+5551999990099", "+12025550100"]) assert.deepEqual(conta({ telefone }), [[], 0, 1], "o telefone não é de nenhum lead");
  assert.deepEqual(conta({}, (e) => { e.conversas["p-4"].nome = "Loja Exemplo Cinco"; }), [[], 0, 1], "dois leads com o nome");
  assert.deepEqual(conta({}, (e) => { e.conversas["p-1"].tituloWa = "loja exemplo cinco"; }), [[], 0, 1], "nome de um, título do outro, mesmo na fila");
  assert.deepEqual(conta({}, (e) => { e.conversas["p-5"].tituloWa = "Loja Exemplo Cinco"; }), [["p-5"], 1, 0], "nome e título do mesmo lead");
});

test("junta o sufixo :N@, sem repetir mensagem, e guarda só as 500 mais novas", () => {
  const m = (i) => ({ id: `n-${i}`, deMim: false, texto: `t${i}`, ts: i });
  const { conversas, contagens } = planoDe((e, g) => {
    g.conversas = {
      "555199990001:7@s.whatsapp.net": { jid: "555199990001:7@s.whatsapp.net", telefone: null, nome: "X", lidaAte: 9, mensagens: Array.from({ length: 400 }, (_, i) => m(i)) },
      "555199990001@s.whatsapp.net": { jid: "555199990001@s.whatsapp.net", telefone: null, nome: null, lidaAte: 5, mensagens: Array.from({ length: 400 }, (_, i) => m(i + 200)) },
    };
  });
  assert.equal(contagens.conversasCasadas, 1);
  assert.equal(conversas[0].jid, "555199990001@s.whatsapp.net");
  assert.equal(conversas[0].lidaAte, 9);
  assert.deepEqual([conversas[0].mensagens.length, conversas[0].mensagens[0].msg_id, conversas[0].mensagens.at(-1).msg_id], [500, "n-100", "n-599"]);
});

test("aplicar é idempotente e não toca a origem", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const { ctx, origem, destinoPrints } = cenario(t);
  const antes = hashDaPasta(origem);
  const um = await importar({ ...ctx, banco: b });
  assert.deepEqual(um, { ...CONTAGENS, leads: { novos: 6, atualizados: 0 }, envios: 5, conversas: 2, mensagens: 4 });
  const primeira = await tudoDoBanco(b);
  const dois = await importar({ ...ctx, banco: b });
  assert.deepEqual(dois, { ...CONTAGENS, leads: { novos: 0, atualizados: 0 }, envios: 0, conversas: 0, mensagens: 0 });
  assert.deepEqual(await tudoDoBanco(b), primeira);
  assert.equal(await contar(b, "prospeccao_leads"), 6);
  assert.equal(await contar(b, "prospeccao_envios"), 5);
  assert.equal(hashDaPasta(origem), antes);
  assert.deepEqual(readdirSync(destinoPrints), ["p-4.png"]);
  assert.deepEqual(readFileSync(join(destinoPrints, "p-4.png")), readFileSync(join(origem, "prints", "p-4.png")));
});

test("a chave PIX vira {{pix}} em enviadasPelaIA e mensagens, e vai só para o .env", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const { ctx, raiz } = cenario(t, (e) => { e.conversas["p-5"].notas = "mandei a CHAVE-falsa-000"; });
  await importar({ ...ctx, banco: b });
  assert.doesNotMatch(JSON.stringify(await tudoDoBanco(b)), CHAVE);
  assert.equal(lerVariaveis(raiz).PROSPECCAO_PIX_VENDAS, "chave-falsa-000");
  const leads = await porLugar(b);
  assert.deepEqual(leads["p-4"].enviadasPelaIA[1], { hash: hashDoTexto("a chave pix é {{pix}}"), versao: "a chave pix é {{pix}}" });
  assert.equal(leads["p-5"].notas, "mandei a {{pix}}");
  const { rows } = await b.consultar("select texto from prospeccao_mensagens where msg_id = 'm-2'");
  assert.equal(rows[0].texto, "A chave PIX é {{pix}}");
  assert.match((await lerTexto(b, "vendas", "roteiro")).texto, /A chave é \{\{pix\}\}\./);
});

// O texto passa por todo lugar onde a troca vale: enviadasPelaIA (antes do hash), mensagens dos dois lados, notas e textos.
function trocadoEmTudo(pix, texto) {
  const p = planoDe((e, g) => {
    Object.assign(e.conversas["p-5"], { enviadasPelaIA: [texto], notas: texto });
    g.conversas["111@lid"].mensagens = [true, false].map((deMim, i) => ({ id: `k-${i}`, deMim, texto, ts: i }));
  }, { pix, textos: [{ chave: "roteiro", texto }] });
  const l = p.leads.find((x) => x.placeId === "p-5");
  const minhas = p.conversas.find((c) => c.lead === "p-5").mensagens.map((m) => m.texto);
  assert.equal(l.enviadasPelaIA[0].hash, hashDoTexto(l.notas));
  assert.equal(l.enviadasPelaIA[0].versao, l.notas.toLowerCase());
  assert.deepEqual([...minhas, p.textos[0].texto], [l.notas, l.notas, l.notas]);
  return l.notas;
}

test("a chave PIX é achada com qualquer pontuação; fora da grafia guardada, não dentro de um número ou palavra maior", () => {
  const UUID = "00000000-aaaa-4bbb-8ccc-dddddddddddd";
  const casos = [
    ...["111.222.333-00", "11122233300"].flatMap((pix) => ["111.222.333-00", "11122233300", "111 222 333 / 00"].map((dita) => [pix, dita])),
    ...["+5551999990077", "+55 (51) 99999-0077"].flatMap((pix) => ["+5551999990077", "+55 51 99999 0077", "+55 (51) 9 9999-0077", "5551999990077"].map((dita) => [pix, dita])),
    ...[UUID, UUID.toUpperCase(), UUID.replaceAll("-", "")].map((dita) => [UUID, dita]),
    ["loja_falsa@exemplo.com", "Loja_Falsa@Exemplo.com"],
  ];
  for (const [pix, dita] of casos) assert.equal(trocadoEmTudo(pix, `a chave é ${dita}, ok?`), "a chave é {{pix}}, ok?", `${pix} dita ${dita}`);

  for (const [pix, texto] of [
    ["111.222.333-00", "pedido 9111222333001"], ["111.222.333-00", "pedido 111222333001"], ["111.222.333-00", "pedido 911122233300"], [UUID, `f${UUID.replaceAll("-", "")}`],
    ["loja_falsa@exemplo.com", "loja falsa exemplo com"],
  ]) assert.equal(trocadoEmTudo(pix, texto), texto);

  // Colada em outra coisa: a grafia guardada sai sempre, e chave só de números não se importa com letra em volta.
  for (const [pix, texto, esperado] of [
    ["111.222.333-00", "pix 111.222.333-00reais", "pix {{pix}}reais"], ["111.222.333-00", "pix11122233300reais", "pix{{pix}}reais"], ["111.222.333-00", "nota x11122233300", "nota x{{pix}}"],
    ["5551999990077", "pix:+5551999990077reais", "pix:{{pix}}reais"],
    [UUID, `f${UUID}`, "f{{pix}}"],
  ]) assert.equal(trocadoEmTudo(pix, texto), esperado);
});

test("chave com menos de 8 letras e números só troca escrita igual", () => {
  assert.equal(trocadoEmTudo("abc-123", "a chave é ABC-123"), "a chave é {{pix}}");
  assert.equal(trocadoEmTudo("abc-123", "a chave é abc 123"), "a chave é abc 123");
});

test("chave já trocada no .env do workspace não volta para a antiga", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const { ctx, raiz } = cenario(t);
  definirVariavel(raiz, "PROSPECCAO_PIX_VENDAS", "chave-nova-111");
  await importar({ ...ctx, banco: b });
  assert.equal(lerVariaveis(raiz).PROSPECCAO_PIX_VENDAS, "chave-nova-111");
});

test("abordada com segunda ganha lembreteEm; aguardandoDono vem do campo do mapa; sem nicho vira o padrão", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await importar({ ...cenario(t).ctx, banco: b });
  const l = await porLugar(b);
  assert.deepEqual([l["p-3"].etapa, l["p-3"].nicho, l["p-3"].lembreteEm], ["abordada", "moveis", "2026-12-02T15:00:00.000Z"]);
  assert.equal(l["p-4"].lembreteEm, null, "só quem está em abordada");
  assert.deepEqual(l["p-5"].aguardandoDono, { tipo: "duvida", desde: "2026-12-02T15:10:00.000Z" });
  assert.deepEqual(l["p-4"].print, { arquivo: "prospeccao/dados/prints/p-4.png", geradoEm: "2026-12-01T12:00:00.000Z" });
  assert.deepEqual([l["p-4"].respostaDe, l["p-4"].precoAtual, l["p-4"].nota, l["p-4"].printEm], ["gente", 997, 4.7, "2026-12-02T14:00:00.000Z"]);
  assert.deepEqual([l["p-6"].telefoneRepetido, l["p-3"].telefoneRepetido, l["p-6"].motivoPerda], [true, false, "pediu para parar"]);
  assert.equal(l["p-6"].chaveTelefone, l["p-3"].chaveTelefone);
  assert.ok(Object.values(l).every((x) => x.importado && x.canal === "whatsapp"));
});

test("envios e conversas chegam com data, índice, marca do servidor e ao vivo", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await importar({ ...cenario(t).ctx, banco: b });
  const envios = (await b.consultar(`select e.chave_importacao c, e.estado, e.tipo, e.data::text d, e.nicho, l.place_id p from prospeccao_envios e
    join prospeccao_leads l on l.id = e.lead order by e.id`)).rows;
  assert.deepEqual(envios[2], { c: "imp:2", estado: "enviado", tipo: "segunda", d: "2026-12-02", nicho: "moveis", p: "p-3" });
  const msgs = (await b.consultar(`select m.msg_id, m.de_mim, m.ao_vivo, m.servidor, l.place_id p from prospeccao_mensagens m
    join prospeccao_conversas c on c.id = m.conversa join prospeccao_leads l on l.id = c.lead order by m.msg_id`)).rows;
  assert.deepEqual(msgs, [
    { msg_id: "m-1", de_mim: true, ao_vivo: false, servidor: { papel: "pedido", rodada: "r-1" }, p: "p-3" },
    { msg_id: "m-2", de_mim: true, ao_vivo: false, servidor: null, p: "p-3" },
    { msg_id: "m-3", de_mim: true, ao_vivo: false, servidor: { papel: "pedido", rodada: "r-1" }, p: "p-5" },
    { msg_id: "m-4", de_mim: false, ao_vivo: true, servidor: null, p: "p-5" },
  ]);
  assert.doesNotMatch(JSON.stringify(await tudoDoBanco(b)), /particular/);
});

test("estado com lead sem nota, id cid, envio de lead sumido e jid com :N@ importa e conta", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const { ctx } = cenario(t, (e, g) => {
    e.conversas["12345678901234567890"] = { id: "12345678901234567890", nome: "Loja Exemplo Sete", telefone: null, etapa: "fila" };
    e.envios.push({ data: "2026-12-03", id: "sumido", tipo: "abertura" });
    const c = g.conversas["555199990003@s.whatsapp.net"];
    delete g.conversas["555199990003@s.whatsapp.net"];
    g.conversas["555199990003:4@s.whatsapp.net"] = { ...c, jid: "555199990003:4@s.whatsapp.net", telefone: null };
  });
  const r = await importar({ ...ctx, banco: b });
  assert.deepEqual([r.leads.novos, r.envios, r.enviosSemLead, r.conversas, r.conversasIgnoradas], [7, 5, 1, 2, 1]);
  const l = (await porLugar(b))["12345678901234567890"];
  assert.deepEqual([l.nota, l.avaliacoes, l.chaveTelefone, l.nicho, l.enviadasPelaIA, l.grupo], [null, null, null, "moveis", [], null]);
  assert.equal((await b.consultar("select jid from prospeccao_conversas order by jid desc limit 1")).rows[0].jid, "555199990003@s.whatsapp.net");
});

test("nicho, lista e texto que já existem ficam; o resto entra do mapa", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const { estado: _, ...marmoraria } = mapaExemplo().nichos[1];
  await salvarNicho(b, { agente: "vendas", nicho: { ...marmoraria, nome: "Nome do painel" }, estado: "pausado" });
  await salvarListas(b, "vendas", { regiao: ["Pelotas"] });
  await novaVersao(b, { agente: "vendas", chave: "roteiro", texto: "Texto do painel", autor: "dono" });
  await importar({ ...cenario(t).ctx, banco: b });
  const nichos = await listarNichos(b, "vendas");
  assert.deepEqual(nichos.map((n) => [n.slug, n.nome, n.estado, n.versao]).sort(), [
    ["marmoraria", "Nome do painel", "pausado", 1], ["moveis", "Móveis planejados", "ativo", 1], ["vidracaria", "Vidraçaria", "ativo", 1]]);
  const listas = await lerListas(b, "vendas");
  assert.deepEqual([listas.regiao, listas.franquias, listas.ignorar, listas.persona], [["Pelotas"], ["Franquia Exemplo"], ["loja isca"], "Alex"]);
  assert.deepEqual([(await lerTexto(b, "vendas", "roteiro")).texto, (await lerTexto(b, "vendas", "roteiro")).versao], ["Texto do painel", 1]);
});

test("lista salva na tela durante a importação fica: a importação espera a trava do agente e lê depois", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  let soltar, dentro;
  const travou = new Promise((ok) => { dentro = ok; }), porta = new Promise((ok) => { soltar = ok; });
  // A rota `listas` do painel: trava o agente, grava, e só confirma depois que a importação já começou.
  const tela = b.transacao(async (q) => { const tx = { consultar: q }; await travarAgente(tx, "vendas"); await salvarListas(tx, "vendas", { ignorar: ["isca da tela"] }); dentro(); await porta; });
  await travou;
  const importacao = importar({ ...cenario(t).ctx, banco: b });
  await new Promise((ok) => setTimeout(ok, 300));
  soltar();
  await Promise.all([tela, importacao]);
  const listas = await lerListas(b, "vendas");
  assert.deepEqual([listas.ignorar, listas.franquias, listas.regiao], [["isca da tela"], ["Franquia Exemplo"], ["Canoas", "Porto Alegre"]]);
});

test("o link do env antigo vira o link do nicho padrão; texto entra como versão 1 da importação", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await importar({ ...cenario(t).ctx, banco: b });
  assert.equal((await lerNicho(b, "vendas", "moveis")).link, "https://exemplo.pages.dev");
  assert.equal((await lerNicho(b, "vendas", "marmoraria")).link, null);
  const r = await lerTexto(b, "vendas", "roteiro");
  assert.deepEqual([r.versao, r.autor], [1, "importacao"]);
});

test("loja que a Busca já achou recebe o histórico; a já importada não volta ao estado antigo", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await inserirLead(b, { agente: "vendas", canal: "whatsapp", placeId: "p-3", telefone: "+5551999990003", nicho: "moveis", nome: "Loja Exemplo Três", endereco: "Rua Exemplo, 1" });
  await inserirLead(b, { agente: "vendas", canal: "whatsapp", placeId: "outra", telefone: "+5551999990005", nicho: "moveis", nome: "Loja Exemplo Oito" });
  const { ctx } = cenario(t);
  assert.deepEqual((await importar({ ...ctx, banco: b })).leads, { novos: 5, atualizados: 1 });
  let l = await porLugar(b);
  assert.deepEqual([l["p-3"].etapa, l["p-3"].importado, l["p-3"].endereco, l["p-3"].enviadasPelaIA.length], ["abordada", true, "Rua Exemplo, 1", 2]);
  assert.deepEqual([l["p-5"].telefoneRepetido, l.outra.telefoneRepetido], [true, false]);
  await b.consultar("update prospeccao_leads set etapa = 'perdido', motivo_perda = 'pediu para parar' where place_id = 'p-3'");
  assert.deepEqual((await importar({ ...ctx, banco: b })).leads, { novos: 0, atualizados: 0 });
  l = await porLugar(b);
  assert.equal(l["p-3"].etapa, "perdido");
});

test("lead que já é de outro agente para tudo e desfaz a transação", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await inserirLead(b, { agente: "outro", placeId: "p-6", nome: "Loja Exemplo Seis" });
  const { ctx, raiz } = cenario(t);
  await assert.rejects(importar({ ...ctx, banco: b }), (e) => e.status === 409 && !/Loja|\+55/.test(e.message));
  assert.equal(await contar(b, "prospeccao_leads"), 1);
  assert.equal(await contar(b, "prospeccao_nichos"), 0);
  assert.equal(existsSync(join(raiz, ".env")), false);
});

test("o que já andou no sistema novo fica: lead fora da fila, print trocado; conversa sem lead ganha o dela", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await inserirLead(b, { agente: "vendas", canal: "whatsapp", placeId: "p-4", telefone: "+5551999990004", nicho: "vidracaria", nome: "Loja Exemplo Quatro", etapa: "perdido", motivoPerda: "nota baixa" });
  await b.consultar("insert into prospeccao_conversas (agente, jid) values ('vendas', '111@lid')");
  const { ctx, destinoPrints } = cenario(t);
  const r = await importar({ ...ctx, banco: b });
  assert.deepEqual([r.leads, r.conversas], [{ novos: 5, atualizados: 0 }, 1]);
  const l = await porLugar(b);
  assert.deepEqual([l["p-4"].etapa, l["p-4"].motivoPerda], ["perdido", "nota baixa"]);
  assert.equal(Number((await b.consultar("select lead from prospeccao_conversas where jid = '111@lid'")).rows[0].lead), l["p-5"].id);
  writeFileSync(join(destinoPrints, "p-4.png"), "print novo");
  await importar({ ...ctx, banco: b });
  assert.equal(readFileSync(join(destinoPrints, "p-4.png"), "utf8"), "print novo");
});

const CLI = resolve(AQUI, "importar.mjs");
const PRIVADO = /99999|9999-?0|Loja|Contato|chave-falsa|https?:/i;
const argumentos = (ctx, ...mais) => ["--agente", ctx.agente, "--origem", ctx.origem, "--mapa", ctx.mapa, "--textos", ctx.textos, "--env-antigo", ctx.envAntigo, ...mais];
const rodarCli = (args, env = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { ...process.env, BRAIN_RAIZ: "", BRAIN_DB_URL: "", BRAIN_DB_ESQUEMA: "", ...env } });

test("o CLI no seco roda sem banco e só imprime contagens; erro sai sem dado", (t) => {
  const { ctx, raiz, origem } = cenario(t);
  const seco = rodarCli(argumentos(ctx, "--seco"), { BRAIN_WORKSPACE: raiz });
  assert.equal(seco.status, 0, seco.stderr);
  assert.deepEqual(JSON.parse(seco.stdout), CONTAGENS);
  assert.doesNotMatch(seco.stdout + seco.stderr, PRIVADO);
  assert.equal(rodarCli(["--agente", "vendas"]).status, 2);
  assert.equal(rodarCli(argumentos({ ...ctx, agente: "Não Vale" }, "--seco")).status, 2);
  writeFileSync(join(origem, "estado.json"), '{"conversas":{"p-1":{"nome":"Loja Exemplo Um","telefone":+5551999990001');
  const torto = rodarCli(argumentos(ctx, "--seco"), { BRAIN_WORKSPACE: raiz });
  assert.equal(torto.status, 1);
  assert.match(torto.stderr, /estado\.json/);
  assert.doesNotMatch(torto.stdout + torto.stderr, PRIVADO);
});

test("a saída do CLI não tem telefone, nome de loja nem a chave", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const { ctx, raiz, home, origem } = cenario(t);
  const env = { BRAIN_WORKSPACE: raiz, BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: b.esquema, HOME: home, USERPROFILE: home };
  const real = rodarCli(argumentos(ctx), env);
  assert.equal(real.status, 0, real.stderr);
  assert.deepEqual(JSON.parse(real.stdout).leads, { novos: 6, atualizados: 0 });
  assert.equal(await contar(b, "prospeccao_leads"), 6);
  // Valor que o Postgres recusa: a mensagem dele cita o valor, a nossa não.
  const estado = lerJ(join(origem, "estado.json"));
  estado.conversas["p-9"] = { id: "p-9", nome: "Loja Exemplo Nove", etapa: "fila", abordadaEm: "Loja +5551999990009" };
  writeFileSync(join(origem, "estado.json"), JSON.stringify(estado));
  const recusado = rodarCli(argumentos(ctx), env);
  assert.equal(recusado.status, 1);
  assert.match(recusado.stderr, /banco recusou/);
  for (const r of [real, recusado]) assert.doesNotMatch(r.stdout + r.stderr, PRIVADO);
});

test("sem --textos, com textos no mapa, e nicho fora do mapa avisam no stderr; o stdout segue só JSON", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const { ctx, raiz, home } = cenario(t, (e) => { e.conversas["p-1"].nicho = "padaria"; });
  const env = { BRAIN_WORKSPACE: raiz, BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: b.esquema, HOME: home, USERPROFILE: home };
  const semTextos = ["--agente", "vendas", "--origem", ctx.origem, "--mapa", ctx.mapa, "--env-antigo", ctx.envAntigo];
  const AVISO = "aviso: textos não importados; passe --textos <pasta references>\n";
  const NICHO = "aviso: nicho fora do mapa, tratado como WhatsApp: padaria\n";
  for (const mais of [["--seco"], []]) {
    const r = rodarCli([...semTextos, ...mais], env);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, AVISO + NICHO);
    assert.equal(JSON.parse(r.stdout).porNicho.padaria, 1);
  }
  assert.equal(rodarCli(argumentos(ctx, "--seco"), env).stderr, NICHO);
});

test("agente que não existe ou não é de prospecção é recusado antes do banco", (t) => {
  const { ctx, raiz } = cenario(t);
  const r = rodarCli(argumentos({ ...ctx, agente: "vemdas" }), { BRAIN_WORKSPACE: raiz });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /vemdas não é um agente de prospecção/);
});

test("falha depois do commit diz que o banco já entrou, e rodar de novo completa", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const { ctx, raiz, home, destinoPrints } = cenario(t);
  const env = { BRAIN_WORKSPACE: raiz, BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: b.esquema, HOME: home, USERPROFILE: home };
  mkdirSync(resolve(destinoPrints, ".."), { recursive: true });
  writeFileSync(destinoPrints, "um arquivo no lugar da pasta");
  const r = rodarCli(argumentos(ctx), env);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /O banco já foi gravado.*Rode de novo/);
  assert.doesNotMatch(r.stderr, /Nada foi gravado/);
  assert.equal(await contar(b, "prospeccao_leads"), 6);
  rmSync(destinoPrints);
  assert.equal(rodarCli(argumentos(ctx), env).status, 0);
  assert.deepEqual(readdirSync(destinoPrints), ["p-4.png"]);
  assert.equal(lerVariaveis(raiz).PROSPECCAO_PIX_VENDAS, "chave-falsa-000");
});

test("lead que já saiu da fila no painel é avisado só pela contagem; numa segunda vez os importados não entram nela", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  for (const [placeId, n] of [["p-4", 4], ["p-5", 5]]) await inserirLead(b, { agente: "vendas", canal: "whatsapp", placeId, telefone: `+555199999000${n}`, nome: `Loja Exemplo ${n}`, etapa: "perdido", motivoPerda: "nota baixa" });
  const { ctx, raiz, home } = cenario(t);
  const env = { BRAIN_WORKSPACE: raiz, BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: b.esquema, HOME: home, USERPROFILE: home };
  for (const leads of [{ novos: 4, atualizados: 0 }, { novos: 0, atualizados: 0 }]) {
    const r = rodarCli(argumentos(ctx), env);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, "aviso: 2 lead(s) já trabalhados no painel ficaram como estão\n");
    assert.deepEqual(Object.keys(JSON.parse(r.stdout)).sort(), [...Object.keys(CONTAGENS), "conversas", "mensagens"].sort());
    assert.deepEqual(JSON.parse(r.stdout).leads, leads);
  }
});
