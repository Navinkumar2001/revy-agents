// Rotas /api/prospeccao/<agente>/* do painel: módulo, dono, CSRF, o Quadro de leads e a Busca (docker falso), no banco de teste.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { arquivoAgentes, arquivoPessoas } from "../../ops/comum/caminhos.mjs";
import { bancoPreguicoso } from "../../ops/comum/banco.mjs";
import { definirSenha } from "../../ops/pessoas/senha.mjs";
import { criarBuscas } from "../../ops/prospeccao/busca.mjs";
import { COLUNAS, conferir, hashDoTexto } from "../../ops/prospeccao/etapas.mjs";
import { inserirLead, lerLead, mensagensDoLead, paraLeitura } from "../../ops/prospeccao/leads.mjs";
import { criarPendencia, decidirPendencia } from "../../ops/prospeccao/pendencias.mjs";
import { lerListas, lerNicho, listarNichos, salvarListas, salvarNicho } from "../../ops/prospeccao/nichos.mjs";
import { novaVersao } from "../../ops/prospeccao/textos.mjs";
import { URL_TESTE, bancoDeTeste, semBanco } from "../../ops/testes/banco-teste.mjs";
import { bancoDaProspeccao, criarRotasProspeccao, ehLoopbackDireto, ehRotaPostProspeccao } from "./prospeccao.mjs";
import { abrirExecucao, fecharExecucao } from "../../ops/prospeccao/rodadas.mjs";
import { criarServidor } from "./server.mjs";

const AGORA = Date.parse("2026-12-03T15:00:00Z");
const comBanco = { skip: semBanco };
const NICHO = { slug: "marmoraria", nome: "Marmoraria", canal: "whatsapp", buscas: ["marmoraria"], cidades: [{ nome: "Canoas", lat: -29.9178, lon: -51.1839 }], entra: ["m[áa]rmor|granito"], corta: [] };
const agente = (extra) => ({ nome: "Vendas", personagem: "prospeccao", faz: "", instrucoes: "", contas: [], ...extra });

function workspace(t, { ligado = true } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "prospeccao-rotas-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  for (const p of ["config", "estado"]) mkdirSync(join(raiz, p), { recursive: true });
  writeFileSync(join(raiz, ".env"), "");
  modulo(raiz, ligado);
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: { dono: true } }));
  definirSenha(raiz, "ana", "senha-da-ana-123");
  definirSenha(raiz, "bia", "senha-da-bia-123");
  mkdirSync(dirname(arquivoAgentes(raiz)), { recursive: true });
  writeFileSync(arquivoAgentes(raiz), JSON.stringify({ agentes: {
    vendas: agente({ prospeccao: { ritmo: { whatsapp: { primeiroDia: 7 } } } }),
    outras: agente({ nome: "Outras vendas", prospeccao: {} }),
    comum: agente({ nome: "Comum" }),
  } }));
  return raiz;
}
const modulo = (raiz, ligado) => writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { prospeccao: ligado } }));

const buscasFalsas = (falha) => {
  const chamadas = [];
  return {
    chamadas,
    async iniciar(pedido) { chamadas.push(["iniciar", pedido]); if (falha) throw falha; return { id: 9, avisos: ["um aviso"] }; },
    async ultimas(id, n) { chamadas.push(["ultimas", id, n]); return [{ id: 9, estado: "pronta" }]; },
    async recuperar() { chamadas.push(["recuperar"]); return 0; },
  };
};

async function servidor(t, { raiz, banco, buscas = buscasFalsas(), extra = {} }) {
  const s = criarServidor({ raiz, senha: "x", agora: () => AGORA, sincronizar: () => ({ status: "ok" }), pausaSync: 0, banco, buscasDaProspeccao: buscas, ...extra });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario) => {
    const r = await fetch(url + "/entrar", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario, senha: `senha-da-${usuario}-123` }) });
    return { cookie: r.headers.get("set-cookie").split(";")[0] };
  };
  const ana = await entrar("ana");
  // Só dono define senha e entra; a bia deixa de ser dona com a sessão aberta.
  const bia = await entrar("bia");
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: {} }));
  const csrf = (await (await fetch(url + "/api/agentes", { headers: ana })).json()).csrf;
  const ler = async (caminho, cab = ana) => { const r = await fetch(url + caminho, { headers: cab }); return { status: r.status, corpo: await r.json().catch(() => null) }; };
  const mandar = async (caminho, dados, cab = {}) => {
    const r = await fetch(url + caminho, { method: "POST", headers: { ...ana, "content-type": "application/json", "x-painel-csrf": csrf, ...cab }, body: JSON.stringify(dados) });
    return { status: r.status, corpo: await r.json().catch(() => null) };
  };
  return { s, url, ana, bia, csrf, ler, mandar };
}

const rotas = (t, banco, extra = {}) => {
  const r = criarRotasProspeccao({ raiz: workspace(t), banco, buscas: buscasFalsas(), agora: () => AGORA, ...extra });
  return {
    ler: (acao, consulta = {}, id = "vendas") => r.ler(`/api/prospeccao/${id}/${acao}`, new URLSearchParams(consulta)),
    escrever: (acao, dados, id = "vendas") => r.escrever(`/api/prospeccao/${id}/${acao}`, dados),
  };
};
const lead = (banco, extra = {}) => inserirLead(banco, { agente: "vendas", canal: "whatsapp", nicho: "marmoraria", nome: "Loja Exemplo", cidade: "Canoas", ...extra });
let proxima = 0;
async function conversa(banco, leadId, mensagens, id = "vendas") {
  const { rows } = await banco.consultar("insert into prospeccao_conversas (agente, jid, lead) values ($1, $2, $3) returning id", [id, `${++proxima}@lid`, leadId]);
  for (const [i, m] of mensagens.entries()) {
    await banco.consultar("insert into prospeccao_mensagens (conversa, msg_id, de_mim, texto, ts, servidor) values ($1, $2, $3, $4, $5, $6)",
      [rows[0].id, `m-${i}`, m.deMim ?? false, m.texto, m.ts ?? AGORA - 60_000 * (mensagens.length - i), m.servidor ? JSON.stringify(m.servidor) : null]);
  }
}

test("leads: cada um na sua coluna, com o rótulo da etapa, as marcas e o último contato", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await salvarNicho(banco, { agente: "vendas", nicho: NICHO, estado: "ativo" });
  await salvarNicho(banco, { agente: "vendas", nicho: { ...NICHO, slug: "rascunhado", nome: "Rascunhado" } });
  const fila = await lead(banco);
  const automatica = await lead(banco, { etapa: "viu-print", respostaDe: "automatica", printEm: "2026-12-01T10:00:00.000Z", abordadaEm: "2026-11-30T10:00:00.000Z" });
  const gente = await lead(banco, {
    etapa: "viu-print", respostaDe: "gente", printEm: "2026-12-01T10:00:00.000Z", nomeExibicao: "Exemplo", telefone: "+5551999990001", assumida: true, telefoneRepetido: true,
    aguardandoDono: { tipo: "duvida", desde: "2026-12-02T15:00:00.000Z" }, previa: { aceitaEm: "2026-12-02T10:00:00.000Z" },
  });
  const perdido = await lead(banco, { etapa: "perdido", previa: { aceitaEm: "2026-10-02T10:00:00.000Z", apagadaEm: "2026-11-02T10:00:00.000Z" } });
  await lead(banco, { agente: "outras" });
  await conversa(banco, gente, [{ texto: "oi", ts: Date.parse("2026-12-02T12:00:00Z") }, { texto: "quero", ts: Date.parse("2026-12-02T15:00:00Z") }]);

  const r = await rotas(t, banco).ler("leads");
  assert.deepEqual(Object.keys(r), ["colunas", "nichos", "leads"]);
  assert.deepEqual(r.colunas, COLUNAS);
  assert.deepEqual(r.nichos, [{ slug: "marmoraria", nome: "Marmoraria" }], "rascunho ainda não é nicho que se busca nem se filtra");
  assert.deepEqual(r.leads.map((l) => [l.id, l.coluna, l.rotulo]), [
    [fila, "fila", "na fila"], [automatica, "abordado", "viu o print"], [gente, "interessado", "viu o print"], [perdido, "perdido", "perdido"]]);
  const semMarca = { previa: false, aguardandoVoce: false, assumida: false, telefoneRepetido: false };
  assert.deepEqual(r.leads[0], { id: fila, nome: "Loja Exemplo", nomeExibicao: null, cidade: "Canoas", canal: "whatsapp", nicho: "marmoraria", etapa: "fila", rotulo: "na fila", estadoFino: "na fila", coluna: "fila", ultimoContato: null, marcas: semMarca });
  assert.deepEqual(r.leads[2].marcas, { previa: true, aguardandoVoce: true, assumida: true, telefoneRepetido: true });
  assert.deepEqual(r.leads[3].marcas, semMarca, "prévia apagada não é mais marca");
  assert.equal(r.leads[1].ultimoContato, "2026-12-01T10:00:00.000Z", "sem mensagem guardada, vale a última data do lead");
  assert.equal(r.leads[2].ultimoContato, "2026-12-02T15:00:00.000Z", "a mensagem é mais nova que as datas do lead");
});

test("leads: filtro por nicho e canal; canal desconhecido é 400", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const a = await lead(banco);
  const b = await lead(banco, { canal: "instagram" });
  const c = await lead(banco, { nicho: "moveis" });
  const r = rotas(t, banco);
  const ids = async (f) => (await r.ler("leads", f)).leads.map((l) => l.id);
  assert.deepEqual(await ids({ nicho: "", canal: "" }), [a, b, c]);
  assert.deepEqual(await ids({ nicho: "moveis" }), [c]);
  assert.deepEqual(await ids({ nicho: "marmoraria", canal: "instagram" }), [b]);
  await assert.rejects(r.ler("leads", { canal: "fax" }), { status: 400 });
});

test("hoje: o resumo do agente sem porEtapa, com o teto da ficha dele", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const id = await lead(banco, { etapa: "abordada", abordadaEm: "2026-11-20T10:00:00.000Z" });
  await banco.consultar("insert into prospeccao_envios (agente, lead, tipo, estado, data) values ('vendas', $1, 'abertura', 'enviado', '2026-12-03')", [id]);
  assert.deepEqual(await rotas(t, banco).ler("hoje"), {
    porColuna: { fila: 0, abordado: 1, interessado: 0, cliente: 0, perdido: 0 },
    enviadasHoje: 1, teto: 7, filaDeEnvio: 0, devidos: { lembrete: 1, followUp: 0 }, respostasEsperando: 0, aguardandoVoce: 0,
  });
});

test("lead: a conversa com as 100 últimas; lead de outro agente, que não existe ou com id torto não abre", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const id = await lead(banco, { telefone: "+5551999990001" });
  const deOutro = await lead(banco, { agente: "outras" });
  await conversa(banco, id, Array.from({ length: 103 }, (_, i) => ({ texto: `mensagem ${i}`, deMim: i % 2 === 0 })));
  const r = rotas(t, banco);
  const aberto = await r.ler("lead", { id: String(id) });
  assert.deepEqual(Object.keys(aberto), ["lead", "mensagens"]);
  assert.equal(aberto.lead.id, id);
  assert.equal(aberto.lead.ultimoContato, new Date(AGORA - 60_000).toISOString());
  assert.equal(JSON.stringify(aberto).includes("99999"), false, "o telefone não vai para o navegador");
  assert.deepEqual([aberto.mensagens.length, aberto.mensagens[0].texto, aberto.mensagens.at(-1).texto], [100, "mensagem 3", "mensagem 102"]);
  await assert.rejects(r.ler("lead", { id: String(deOutro) }), { status: 404 });
  await assert.rejects(r.ler("lead", { id: "999999" }), { status: 404 });
  for (const ruim of ["", "0", "1x", "-1", "9".repeat(30)]) await assert.rejects(r.ler("lead", { id: ruim }), { status: 400 }, ruim);
});

test("assumir e devolver: etapa e as outras marcas não mudam, e o devolver aprende as mensagens da conversa", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const id = await lead(banco, { etapa: "negociando", telefoneRepetido: true, aguardandoDono: { tipo: "duvida" }, previa: { aceitaEm: "2026-12-02T10:00:00.000Z" } });
  // 120 mensagens: a primeira, escrita pelo dono, fica fora das 100 que a tela mostra.
  await conversa(banco, id, [{ texto: "Deixa que eu respondo", deMim: true }, ...Array.from({ length: 119 }, (_, i) => ({ texto: `dela ${i}` }))]);
  const r = rotas(t, banco);
  const antes = await lerLead(banco, id);

  const assumido = await r.escrever("lead/assumir", { id, assumir: true });
  assert.deepEqual(Object.keys(assumido), ["lead"]);
  assert.deepEqual(assumido.lead.marcas, { previa: true, aguardandoVoce: true, assumida: true, telefoneRepetido: true });
  const semMudar = ({ assumida, enviadasPelaIA, atualizado, ...resto }) => resto;
  assert.deepEqual(semMudar(await lerLead(banco, id)), semMudar(antes));

  const devolvido = await r.escrever("lead/assumir", { id, assumir: false });
  assert.deepEqual(devolvido.lead.marcas, { previa: true, aguardandoVoce: true, assumida: false, telefoneRepetido: true });
  assert.equal(devolvido.lead.etapa, "negociando");
  const depois = await lerLead(banco, id);
  assert.deepEqual(semMudar(depois), semMudar(antes));
  assert.deepEqual(depois.enviadasPelaIA.map((e) => e.hash), [hashDoTexto("Deixa que eu respondo")]);
  const todas = (await mensagensDoLead(banco, id, { ultimas: 1000 })).map(paraLeitura);
  assert.equal(conferir(depois, todas, new Date(AGORA)).assumida, false, "a leitura seguinte não reassume pela mensagem já conhecida");
});

test("assumir: lead de outro agente dá 404 e não muda; pedido torto dá 400", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const id = await lead(banco, { agente: "outras" });
  const r = rotas(t, banco);
  await assert.rejects(r.escrever("lead/assumir", { id, assumir: true }), { status: 404 });
  assert.equal((await lerLead(banco, id)).assumida, false);
  await assert.rejects(r.escrever("lead/assumir", { id: 999999, assumir: true }), { status: 404 });
  for (const ruim of [{ id }, { id, assumir: "sim" }, { assumir: true }, { id: "1; drop", assumir: true }]) await assert.rejects(r.escrever("lead/assumir", ruim), { status: 400 });
});

test("passagem: Virou cliente com e sem preço; Perdido exige motivo; Site entregue só depois do cliente", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const a = await lead(banco, { etapa: "negociando", aguardandoDono: { tipo: "interesse", motivo: "fechar", desde: "2026-12-03T14:00:00.000Z" } });
  const r = rotas(t, banco);
  assert.equal((await r.ler("lead", { id: String(a) })).lead.esperando.motivo, "quer fechar");
  await assert.rejects(r.escrever("lead/entregue", { id: a }), { status: 409 });
  const feito = await r.escrever("lead/cliente", { id: a });
  assert.equal(feito.lead.etapa, "entrada-paga");
  assert.equal(feito.lead.esperando, undefined);
  assert.equal((await lerLead(banco, a)).precoAtual, null);
  assert.equal((await r.escrever("lead/entregue", { id: a })).lead.etapa, "entregue");
  const b = await lead(banco, { etapa: "call" });
  await assert.rejects(r.escrever("lead/cliente", { id: b, preco: "caro" }), { status: 400 });
  await r.escrever("lead/cliente", { id: b, preco: 767 });
  assert.equal((await lerLead(banco, b)).precoAtual, 767);
  const c = await lead(banco, { etapa: "respondeu", aguardandoDono: { tipo: "duvida" } });
  for (const motivo of [undefined, "", "   "]) await assert.rejects(r.escrever("lead/perdido", { id: c, motivo }), { status: 400 });
  assert.equal((await lerLead(banco, c)).etapa, "respondeu");
  await r.escrever("lead/perdido", { id: c, motivo: "achou caro" });
  const perdido = await lerLead(banco, c);
  assert.deepEqual([perdido.etapa, perdido.motivoPerda, perdido.aguardandoDono], ["perdido", "achou caro", null]);
});

test("Devolver em lote não toca perdido e encerra a espera dos outros", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const a = await lead(banco, { etapa: "negociando", assumida: true, aguardandoDono: { tipo: "interesse", motivo: "call" } });
  const b = await lead(banco, { etapa: "perdido", motivoPerda: "sem interesse", assumida: true });
  const r = rotas(t, banco);
  assert.deepEqual(await r.escrever("devolver-em-lote", { ids: [a, b] }), { devolvidos: 1, ignorados: 1 });
  const x = await lerLead(banco, a), y = await lerLead(banco, b);
  assert.deepEqual([x.assumida, x.aguardandoDono, x.etapa], [false, null, "negociando"]);
  assert.deepEqual([y.assumida, y.etapa, y.motivoPerda], [true, "perdido", "sem interesse"]);
  await assert.rejects(r.escrever("lead/devolver", { id: b }), { status: 409 });
  await assert.rejects(r.escrever("devolver-em-lote", { ids: [] }), { status: 400 });
  // Um id de outro agente no meio desfaz tudo.
  const c = await lead(banco, { etapa: "negociando", assumida: true });
  const alheio = await lead(banco, { agente: "outras", assumida: true });
  const d = await lead(banco, { etapa: "negociando", assumida: true });
  await assert.rejects(r.escrever("devolver-em-lote", { ids: [c, alheio, d] }), { status: 404 });
  assert.deepEqual([(await lerLead(banco, c)).assumida, (await lerLead(banco, d)).assumida], [true, true]);
});

test("agente que não existe ou de outro tipo dá 404 em toda rota", async (t) => {
  const r = rotas(t, { consultar: async () => { throw new Error("abriu o banco"); } });
  for (const id of ["sumido", "comum", "revy", "A B"]) {
    for (const acao of ["leads", "hoje", "lead", "buscas", "config", "texto"]) await assert.rejects(r.ler(acao, { id: "1", chave: "roteiro" }, id), { status: 404 }, `${id}/${acao}`);
    for (const [acao, dados] of [["buscar", { nicho: "marmoraria" }], ["nicho", { nicho: NICHO }], ["listas", { listas: {} }], ["texto", { chave: "roteiro", texto: "x" }]]) await assert.rejects(r.escrever(acao, dados, id), { status: 404 }, `${id}/${acao}`);
  }
  assert.equal(await r.ler("sumida"), undefined);
});

test("buscar: chama buscas.iniciar do agente; cidade sem cadastro vira uma frase para o dono", async (t) => {
  const nenhum = { consultar: async () => ({ rows: [] }) };
  const buscas = buscasFalsas();
  const r = rotas(t, nenhum, { buscas });
  assert.deepEqual(await r.escrever("buscar", { nicho: "marmoraria", cidade: " Canoas " }), { busca: 9, avisos: ["um aviso"] });
  await r.escrever("buscar", { nicho: "marmoraria", cidade: "" });
  assert.deepEqual(buscas.chamadas, [["iniciar", { agente: "vendas", nicho: "marmoraria", cidade: "Canoas" }], ["iniciar", { agente: "vendas", nicho: "marmoraria", cidade: undefined }]]);
  assert.deepEqual(await r.ler("buscas"), { buscas: [{ id: 9, estado: "pronta" }], opcoes: [] });
  assert.deepEqual(buscas.chamadas.at(-1), ["ultimas", "vendas", 10]);
  for (const nicho of [undefined, "", 3]) await assert.rejects(r.escrever("buscar", { nicho }), { status: 400 });

  const recusa = (status, frase) => rotas(t, nenhum, { buscas: buscasFalsas(Object.assign(new Error(frase), { status })) });
  await assert.rejects(recusa(400, "Mande lat e lon").escrever("buscar", { nicho: "marmoraria", cidade: "Lugar Nenhum" }), (e) => e.status === 400 && /Lugar Nenhum/.test(e.message) && !/lat|em branco/.test(e.message));
  await assert.rejects(recusa(400, "Nenhuma cidade cadastrada").escrever("buscar", { nicho: "marmoraria" }), { status: 400, message: "Nenhuma cidade cadastrada" });
  await assert.rejects(recusa(409, "Esse nicho está pausado.").escrever("buscar", { nicho: "marmoraria", cidade: "Canoas" }), { status: 409, message: "Esse nicho está pausado." });
});

test("buscas: as opções são só o que a Busca de verdade aceita", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const POA = { nome: "Porto Alegre", lat: -30.0346, lon: -51.2177 };
  const salvar = (slug, estado, cidades) => salvarNicho(banco, { agente: "vendas", nicho: { ...NICHO, slug, nome: `Nicho ${slug}`, cidades }, estado });
  await salvar("com-cidade", "ativo", NICHO.cidades);
  await salvar("sem-cidade", "ativo", []);
  await salvar("pausado", "pausado", NICHO.cidades);
  await salvar("rascunho", "rascunho", NICHO.cidades);
  await salvarListas(banco, "vendas", { cidades: [...NICHO.cidades, POA] });
  const raiz = workspace(t);
  const buscas = criarBuscas({ banco, raiz, home: raiz, executar: async () => ({ codigo: 0 }), agora: () => AGORA });
  const r = rotas(t, banco, { buscas });
  const { opcoes } = await r.ler("buscas");
  assert.deepEqual(opcoes, [
    { slug: "com-cidade", nome: "Nicho com-cidade", cidades: ["Canoas"] },
    { slug: "sem-cidade", nome: "Nicho sem-cidade", cidades: ["Canoas", "Porto Alegre"] },
  ]);
  for (const o of opcoes) for (const cidade of ["", ...o.cidades]) assert.ok((await r.escrever("buscar", { nicho: o.slug, cidade })).busca, `${o.slug}/${cidade}`);
  let feitas;
  for (let i = 0; i < 200; i++) {
    feitas = (await r.ler("buscas")).buscas;
    if (feitas.every((b) => b.estado === "pronta")) break;
    await new Promise((ok) => setTimeout(ok, 25));
  }
  assert.deepEqual(feitas.map((b) => [b.nicho, b.cidades.map((c) => c.nome).join("+"), b.estado]).reverse(), [
    ["com-cidade", "Canoas", "pronta"], ["com-cidade", "Canoas", "pronta"],
    ["sem-cidade", "Canoas+Porto Alegre", "pronta"], ["sem-cidade", "Canoas", "pronta"], ["sem-cidade", "Porto Alegre", "pronta"]]);
});

test("config: nichos com estado (rascunho também), listas e a última versão de cada texto, só deste agente", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await salvarNicho(banco, { agente: "vendas", nicho: NICHO, estado: "ativo" });
  await salvarNicho(banco, { agente: "vendas", nicho: { ...NICHO, slug: "vidro", nome: "Vidraçaria" } });
  await salvarNicho(banco, { agente: "outras", nicho: { ...NICHO, slug: "moveis", nome: "Móveis" }, estado: "ativo" });
  await salvarListas(banco, "vendas", { franquias: ["Rede Exemplo"] });
  for (const texto of ["um", "dois"]) await novaVersao(banco, { agente: "vendas", chave: "roteiro", texto, autor: "dono" });
  await novaVersao(banco, { agente: "outras", chave: "rotina", texto: "x", autor: "dono" });
  const { nichos, listas, textos, ...resto } = await rotas(t, banco).ler("config");
  assert.deepEqual(resto, { moldes: [] });
  assert.deepEqual(nichos, [{ ...NICHO, link: null, molde: null, previa: "nada", estado: "ativo", versao: 1 }, { ...NICHO, slug: "vidro", nome: "Vidraçaria", link: null, molde: null, previa: "nada", estado: "rascunho", versao: 1 }]);
  assert.deepEqual(listas, { franquias: ["Rede Exemplo"], regiao: [], cidades: [], ignorar: [], persona: null });
  assert.deepEqual(textos.map(({ criado, ...x }) => [x, Number.isFinite(Date.parse(criado))]), [[{ chave: "roteiro", versao: 2, autor: "dono" }, true]]);
});

test("nicho: cria sem slug, edita sem mexer no estado, pausa, e a expressão torta diz o campo", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const r = rotas(t, banco);
  for (const nicho of [undefined, null, "x", []]) await assert.rejects(r.escrever("nicho", { nicho }), { status: 400 });
  assert.deepEqual(await listarNichos(banco, "vendas"), []);

  const { slug: _, ...semSlug } = NICHO;
  await assert.rejects(r.escrever("nicho", { nicho: { ...semSlug, entra: ["mar(mor"] }, estado: "ativo" }), (e) => e.status === 400 && /entra/.test(e.message));
  assert.deepEqual(await listarNichos(banco, "vendas"), []);
  const { nicho } = await r.escrever("nicho", { nicho: { ...semSlug, nome: "Pet shop" }, estado: "ativo" });
  assert.deepEqual(nicho, { ...NICHO, slug: "pet-shop", nome: "Pet shop", link: null, molde: null, previa: "nada", estado: "ativo", versao: 1 });
  await assert.rejects(r.escrever("nicho", { nicho: { ...semSlug, nome: "pet SHOP" }, estado: "ativo" }), (e) => e.status === 409 && /Já existe.*Pet shop/.test(e.message));
  // O nome mudou e o slug ficou: um nicho novo com o nome antigo não cai em cima dele.
  await r.escrever("nicho", { nicho: { ...NICHO, slug: "pet-shop", nome: "Casa de ração" } });
  assert.equal((await r.escrever("nicho", { nicho: { ...semSlug, nome: "Pet shop" }, estado: "ativo" })).nicho.slug, "pet-shop-2");
  for (const nome of ["É", "3D", "!!", "a".repeat(60)]) assert.ok((await r.escrever("nicho", { nicho: { ...semSlug, nome }, estado: "ativo" })).nicho.slug, nome);

  const pausado = await r.escrever("nicho", { nicho: { ...NICHO, slug: "pet-shop", nome: "Casa de ração" }, estado: "pausado" });
  assert.deepEqual([pausado.nicho.estado, pausado.nicho.versao], ["pausado", 3]);
  assert.equal((await r.escrever("nicho", { nicho: { ...NICHO, slug: "pet-shop", nome: "Casa de ração", buscas: ["ração"] } })).nicho.estado, "pausado", "salvar sem dizer o estado não reativa");
  await assert.rejects(r.escrever("nicho", { nicho: { ...NICHO, slug: "pet-shop", nome: "Pet shop" } }), { status: 409 });
  await assert.rejects(r.escrever("nicho", { nicho: { ...NICHO, slug: "pet-shop", nome: "Casa de ração" }, estado: "ligado" }), { status: 400 });
  assert.equal(await lerNicho(banco, "outras", "pet-shop"), null);
});

test("nicho: nome repetido que já estava salvo não impede de editar os dois", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (const [slug, canal] of [["moveis", "whatsapp"], ["moveis-b", "whatsapp"], ["moveis-ig", "instagram"]]) await salvarNicho(banco, { agente: "vendas", nicho: { ...NICHO, slug, canal, nome: "Móveis" }, estado: "ativo" });
  const r = rotas(t, banco);
  assert.deepEqual((await r.escrever("nicho", { nicho: { ...NICHO, slug: "moveis", nome: "Móveis", buscas: ["sofá"] } })).nicho.buscas, ["sofá"]);
});

test("nicho em duas abas: a que ficou velha manda só o que mudou, e o que a outra salvou fica", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await salvarNicho(banco, { agente: "vendas", nicho: { ...NICHO, notaMin: 4.5, preco: [997] }, estado: "ativo" });
  const r = rotas(t, banco);
  await r.escrever("nicho", { nicho: { slug: "marmoraria", entra: ["quartzo"] } }); // aba B
  const { nicho } = await r.escrever("nicho", { nicho: { slug: "marmoraria" }, estado: "pausado" }); // aba A, aberta antes, só pausa
  assert.deepEqual(nicho, { ...NICHO, entra: ["quartzo"], notaMin: 4.5, preco: [997], link: null, molde: null, previa: "nada", estado: "pausado", versao: 3 });
  assert.equal((await r.escrever("nicho", { nicho: { slug: "marmoraria", buscas: ["pedra"] } })).nicho.estado, "pausado");
  await assert.rejects(r.escrever("nicho", { nicho: { slug: "marmoraria", entra: ["mar(mor"] } }), { status: 400 });
  await assert.rejects(r.escrever("nicho", { nicho: { slug: "nao-existe", entra: ["x"] } }), { status: 404, message: "Esse nicho não existe mais." });
  assert.deepEqual((await lerNicho(banco, "vendas", "marmoraria")).entra, ["quartzo"]);
});

test("gravações ao mesmo tempo: campos e listas diferentes ficam todos, e o nome repetido só entra uma vez", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const r = rotas(t, banco), { slug: _, ...semSlug } = NICHO;
  await salvarNicho(banco, { agente: "vendas", nicho: NICHO, estado: "ativo" });
  for (let i = 0; i < 8; i++) {
    await Promise.all([
      r.escrever("nicho", { nicho: { slug: "marmoraria", entra: [`e${i}`] } }), r.escrever("nicho", { nicho: { slug: "marmoraria", corta: [`c${i}`] } }), r.escrever("nicho", { nicho: { slug: "marmoraria", buscas: [`b${i}`] } }),
      r.escrever("listas", { listas: { regiao: [`r${i}`] } }), r.escrever("listas", { listas: { franquias: [`f${i}`] } }), r.escrever("listas", { listas: { ignorar: [`g${i}`] } }),
    ]);
    const n = await lerNicho(banco, "vendas", "marmoraria"), l = await lerListas(banco, "vendas");
    assert.deepEqual([n.entra[0], n.corta[0], n.buscas[0], l.regiao[0], l.franquias[0], l.ignorar[0]], [`e${i}`, `c${i}`, `b${i}`, `r${i}`, `f${i}`, `g${i}`]);
    const criados = await Promise.allSettled([1, 2].map(() => r.escrever("nicho", { nicho: { ...semSlug, nome: `Pet shop ${i}` }, estado: "ativo" })));
    assert.deepEqual(criados.map((c) => c.reason?.status ?? "criou").sort(), [409, "criou"]);
  }
});

test("listas: o que não veio continua como está; lista torta é 400 e não grava", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await salvarListas(banco, "vendas", { persona: "Alex", franquias: ["Rede Exemplo"], cidades: NICHO.cidades });
  const r = rotas(t, banco);
  const { listas } = await r.escrever("listas", { listas: { regiao: ["Canoas"], franquias: [] } });
  assert.deepEqual(listas, { franquias: [], regiao: ["Canoas"], cidades: NICHO.cidades, ignorar: [], persona: "Alex" });
  for (const ruim of [undefined, null, [], "x", { cidades: [{ nome: "Canoas", lat: 900, lon: 0 }] }, { outra: [] }]) await assert.rejects(r.escrever("listas", { listas: ruim }), { status: 400 });
  assert.deepEqual(await lerListas(banco, "vendas"), listas);
  assert.deepEqual((await lerListas(banco, "outras")).regiao, []);
});

test("texto: salvar cria versão e voltar a uma antiga também; nenhuma é mudada", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const r = rotas(t, banco);
  await assert.rejects(r.ler("texto", { chave: "roteiro" }), { status: 404 });
  assert.equal((await r.escrever("texto", { chave: "roteiro", texto: "um" })).texto.versao, 1);
  assert.equal((await r.escrever("texto", { chave: "roteiro", texto: "dois" })).texto.versao, 2);
  const { texto } = await r.escrever("texto", { chave: "roteiro", voltarPara: 1 });
  assert.deepEqual([texto.versao, texto.texto, texto.autor], [3, "um", "dono"]);
  const versoes = [];
  for (const versao of ["1", "2", "3"]) versoes.push((await r.ler("texto", { chave: "roteiro", versao })).texto.texto);
  assert.deepEqual(versoes, ["um", "dois", "um"]);
  assert.equal((await r.ler("texto", { chave: "roteiro" })).texto.versao, 3);

  for (const versao of ["9"]) await assert.rejects(r.ler("texto", { chave: "roteiro", versao }), { status: 404 });
  for (const versao of ["0", "-1", "1.5", "x", "99999999999"]) await assert.rejects(r.ler("texto", { chave: "roteiro", versao }), { status: 400 }, versao);
  await assert.rejects(r.ler("texto", { chave: "segredo" }), { status: 400 });
  await assert.rejects(r.escrever("texto", { chave: "roteiro", voltarPara: 9 }), { status: 404 });
  for (const dados of [{ chave: "roteiro" }, { chave: "roteiro", texto: " " }, { chave: "roteiro", voltarPara: "x" }, { chave: "roteiro", voltarPara: null }, { chave: "segredo", texto: "x" }, { chave: "segredo", voltarPara: 1 }]) await assert.rejects(r.escrever("texto", dados), { status: 400 }, JSON.stringify(dados));
  await assert.rejects(r.ler("texto", { chave: "roteiro" }, "outras"), { status: 404 });
});

test("ehRotaPostProspeccao: só as escritas que existem", () => {
  for (const c of ["/api/prospeccao/vendas/buscar", "/api/prospeccao/vendas-2/lead/assumir", "/api/prospeccao/vendas/nicho", "/api/prospeccao/vendas/listas", "/api/prospeccao/vendas/texto"]) assert.equal(ehRotaPostProspeccao(c), true, c);
  for (const c of ["/api/prospeccao/vendas/leads", "/api/prospeccao/vendas/config", "/api/prospeccao/buscar", "/api/prospeccao/vendas/buscar/x", "/api/prospeccao/vendas/constructor", "/api/esteira/buscar", "/api/prospeccao/a/b/buscar"]) assert.equal(ehRotaPostProspeccao(c), false, c);
});

test("servidor: só o dono lê e escreve, com CSRF e origem do painel", async (t) => {
  const buscas = buscasFalsas();
  const { url, bia, ler, mandar, csrf, s } = await servidor(t, { raiz: workspace(t), banco: { consultar: async () => ({ rows: [] }) }, buscas });
  assert.equal(s.buscasDaProspeccao, buscas);
  assert.deepEqual(buscas.chamadas, [], "criar o servidor não recupera as buscas: isso é da subida do painel");
  assert.deepEqual(await ler("/api/prospeccao/vendas/buscas"), { status: 200, corpo: { buscas: [{ id: 9, estado: "pronta" }], opcoes: [], csrf } });
  assert.equal((await ler("/api/prospeccao/vendas/buscas", bia)).status, 403);
  assert.equal((await ler("/api/prospeccao/vendas/buscas", {})).status, 401);
  assert.equal((await ler("/api/prospeccao/vendas/buscar")).status, 404);
  buscas.chamadas.length = 0;
  const pedido = { nicho: "marmoraria" };
  assert.equal((await mandar("/api/prospeccao/vendas/buscar", pedido, bia)).status, 403);
  assert.equal((await mandar("/api/prospeccao/vendas/buscar", pedido, { "x-painel-csrf": "outro" })).status, 403);
  assert.equal((await mandar("/api/prospeccao/vendas/buscar", pedido, { origin: "https://fora.example" })).status, 403);
  assert.equal((await mandar("/api/prospeccao/vendas/leads", {})).status, 404);
  for (const acao of ["config", "texto?chave=roteiro"]) {
    assert.equal((await ler(`/api/prospeccao/vendas/${acao}`, bia)).status, 403, acao);
    assert.equal((await ler(`/api/prospeccao/vendas/${acao}`, {})).status, 401, acao);
    assert.equal((await ler(`/api/prospeccao/comum/${acao}`)).status, 404, acao);
  }
  for (const acao of ["nicho", "listas", "texto"]) {
    for (const cab of [bia, { "x-painel-csrf": "outro" }, { origin: "https://fora.example" }]) assert.equal((await mandar(`/api/prospeccao/vendas/${acao}`, {}, cab)).status, 403, acao);
    assert.equal((await mandar(`/api/prospeccao/vendas/${acao}`, {})).status, 400, acao);
    assert.equal((await mandar(`/api/prospeccao/comum/${acao}`, {})).status, 404, acao);
  }
  assert.deepEqual(buscas.chamadas, []);
  assert.deepEqual(await mandar("/api/prospeccao/vendas/buscar", pedido), { status: 200, corpo: { busca: 9, avisos: ["um aviso"] } });
  assert.deepEqual(buscas.chamadas, [["iniciar", { agente: "vendas", nicho: "marmoraria", cidade: undefined }]]);

  const pagina = await fetch(url + "/prospeccao?agente=vendas", { headers: bia });
  assert.equal(pagina.status, 403);
});

test("módulo desligado: rotas e página dão 404, na subida e depois dela", async (t) => {
  const banco = { consultar: async () => ({ rows: [] }) };
  const status = async ({ url, ana, ler, mandar }) => [
    (await ler("/api/prospeccao/vendas/buscas")).status, (await ler("/api/prospeccao/vendas/config")).status, (await mandar("/api/prospeccao/vendas/buscar", { nicho: "marmoraria" })).status, (await fetch(url + "/prospeccao?agente=vendas", { headers: ana })).status];
  const desligado = await servidor(t, { raiz: workspace(t, { ligado: false }), banco });
  assert.equal(desligado.s.buscasDaProspeccao, null);
  assert.deepEqual(await status(desligado), [404, 404, 404, 404]);
  const raiz = workspace(t);
  const ligado = await servidor(t, { raiz, banco });
  assert.deepEqual(await status(ligado), [200, 200, 200, 200]);
  modulo(raiz, false);
  assert.deepEqual(await status(ligado), [404, 404, 404, 404]);
});

test("com o banco preguiçoso da produção, assumir, devolver e a Busca gravam", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const preguicoso = bancoPreguicoso({ env: { BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema } });
  const raiz = workspace(t);
  const home = mkdtempSync(join(tmpdir(), "prospeccao-casa-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  // O docker falso entrega o CSV de exemplo.
  const csv = readFileSync(new URL("../../ops/prospeccao/teste/gosom-marmoraria.csv", import.meta.url));
  const executar = async (cmd, args) => { const v = args[args.lastIndexOf("-v") + 1]; writeFileSync(join(v.slice(0, -":/work".length), "out.csv"), csv); return { codigo: 0 }; };
  const buscas = criarBuscas({ banco: bancoDaProspeccao(preguicoso), raiz, home, executar, buscarHtml: async () => ({ status: 0, html: "" }), agora: () => AGORA });
  await salvarNicho(banco, { agente: "vendas", nicho: NICHO, estado: "ativo" });
  const id = await lead(banco, { etapa: "respondeu" });
  await conversa(banco, id, [{ texto: "eu mesmo", deMim: true }]);
  const { ler, mandar } = await servidor(t, { raiz, banco: preguicoso, buscas });
  t.after(async () => { await (await preguicoso()).fechar(); });

  assert.equal((await mandar("/api/prospeccao/vendas/lead/assumir", { id, assumir: true })).corpo.lead.marcas.assumida, true);
  assert.equal((await mandar("/api/prospeccao/vendas/lead/assumir", { id, assumir: false })).corpo.lead.marcas.assumida, false);
  assert.equal((await lerLead(banco, id)).enviadasPelaIA.length, 1);

  const buscar = async () => {
    assert.equal((await mandar("/api/prospeccao/vendas/buscar", { nicho: "marmoraria", cidade: "Canoas" })).status, 200);
    for (let i = 0; i < 200; i++) {
      const [ultima] = (await ler("/api/prospeccao/vendas/buscas")).corpo.buscas;
      if (!["na-fila", "rodando"].includes(ultima.estado)) return ultima;
      await new Promise((ok) => setTimeout(ok, 25));
    }
    throw new Error("a busca não terminou");
  };
  const primeira = await buscar();
  assert.equal(primeira.estado, "pronta", primeira.erro);
  assert.ok(primeira.contagens.entraram > 0);
  // A segunda passa pelo mudarLead (a transação) ao completar quem já está na fila.
  await banco.consultar("update prospeccao_leads set nota = null, avaliacoes = null where etapa = 'fila'");
  const segunda = await buscar();
  assert.equal(segunda.estado, "pronta", segunda.erro);
  assert.equal((await banco.consultar("select count(*)::int as n from prospeccao_leads where etapa = 'fila' and nota is null")).rows[0].n, 0);
});

// O server.mjs de verdade, num processo à parte: sem PATH (nenhum docker), com casa e workspace descartáveis.
async function subirPainel(t, ambiente) {
  const raiz = workspace(t);
  const porta = await new Promise((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
  const filho = spawn(process.execPath, [fileURLToPath(new URL("./server.mjs", import.meta.url))], {
    cwd: raiz, env: { SystemRoot: process.env.SystemRoot, PATH: "", BRAIN_WORKSPACE: raiz, HOME: raiz, USERPROFILE: raiz, PAINEL_PORT: String(porta), ...ambiente },
  });
  const p = { saida: "", url: `http://127.0.0.1:${porta}`, vivo: () => filho.exitCode === null };
  for (const fluxo of [filho.stdout, filho.stderr]) fluxo.on("data", (d) => { p.saida += d; });
  const saiu = new Promise((ok) => filho.once("close", ok));
  p.parar = async () => { filho.kill("SIGKILL"); await saiu; };
  p.ate = async (feito) => { for (let i = 0; i < 400 && !(await feito()); i++) await new Promise((ok) => setTimeout(ok, 25)); };
  await p.ate(() => p.saida.includes("Painel local em") || !p.vivo());
  return p;
}

test("subida do painel: a busca que o restart cortou vira interrompida", { ...comBanco, timeout: 60_000 }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await banco.consultar("insert into prospeccao_buscas (agente, nicho, estado) values ('vendas', 'x', 'rodando'), ('vendas', 'x', 'pronta')");
  const p = await subirPainel(t, { BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema });
  const estados = async () => (await banco.consultar("select estado from prospeccao_buscas order by id")).rows.map((r) => r.estado);
  try {
    await p.ate(async () => (await estados())[0] !== "rodando");
    assert.deepEqual(await estados(), ["interrompida", "pronta"], p.saida);
  } finally { await p.parar(); }
});

test("subida do painel com o banco fora do ar: recuperar é chamado uma vez, avisa e o painel responde", { timeout: 60_000 }, async (t) => {
  // Porta 1: conexão recusada na hora.
  const p = await subirPainel(t, { BRAIN_DB_URL: "postgres://x:x@127.0.0.1:1/x" });
  const avisos = () => p.saida.split("as buscas da prospecção não se recuperaram").length - 1;
  try {
    await p.ate(() => avisos() > 0);
    assert.equal((await fetch(p.url + "/entrar")).status, 200);
    await new Promise((ok) => setTimeout(ok, 300));
    assert.equal(avisos(), 1, p.saida);
    assert.equal(p.vivo(), true);
  } finally { await p.parar(); }
});

test("rota das tools: só loopback direto com o token da execução, 403 sem detalhe, 64 KB e 404 com o módulo desligado", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = workspace(t);
  const { url, ler } = await servidor(t, { raiz, banco });
  const { id, token } = await abrirExecucao(banco, { agente: "vendas", pessoa: "ana" });
  const chamar = (idDaRota, tk, corpo = { nome: "nichos", args: {} }, cab = {}) => fetch(`${url}/api/prospeccao/rodada/${idDaRota}/tool`, {
    method: "POST", headers: { "content-type": "application/json", ...(tk && { authorization: `Bearer ${tk}` }), ...cab }, body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) });

  const ok = await chamar(id, token);
  assert.equal(ok.status, 200, "sem cookie nem CSRF");
  assert.deepEqual((await ok.json()).resultado, { nichos: [] });

  for (const r of [await chamar(id, "token-errado"), await chamar(id, null), await chamar(id + 1, token)]) {
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), { erro: "Não permitido." });
  }
  assert.equal((await chamar(id, token, undefined, { "cf-connecting-ip": "1.2.3.4" })).status, 403, "pelo túnel não");
  assert.equal((await chamar(id, token, undefined, { "x-forwarded-for": "1.2.3.4" })).status, 403);
  assert.equal((await chamar(id, token, { nome: "enviar_mensagem" })).status, 400, "tool fora do perfil");
  assert.equal((await chamar(id, token, JSON.stringify({ nome: "nichos", args: { x: "a".repeat(70_000) } }))).status, 413);
  assert.equal((await fetch(`${url}/api/prospeccao/rodada/${id}/tool`, { headers: { authorization: `Bearer ${token}` } })).status, 405);
  assert.equal((await ler("/api/prospeccao/rodada/1/tool", {})).status, 405, "GET com cookie não vira rota de agente");

  await fecharExecucao(banco, id, "pronta");
  assert.equal((await chamar(id, token)).status, 403, "execução fechada");
});

test("rota das tools: módulo desligado dá 404, e o agente vem da execução, não do corpo", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = workspace(t, { ligado: false });
  const { url } = await servidor(t, { raiz, banco });
  const r = await fetch(`${url}/api/prospeccao/rodada/1/tool`, { method: "POST", headers: { authorization: "Bearer x", "content-type": "application/json" }, body: "{}" });
  assert.equal(r.status, 404);

  const ligado = await servidor(t, { raiz: workspace(t), banco });
  const meu = await lead(banco), alheio = await lead(banco, { agente: "outras" });
  const { id, token } = await abrirExecucao(banco, { agente: "vendas" });
  const ver = (leadId, extra = {}) => fetch(`${ligado.url}/api/prospeccao/rodada/${id}/tool`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ nome: "ver_lead", args: { id: leadId, agente: "outras", ...extra } }) });
  assert.equal((await ver(meu)).status, 200);
  const negado = await ver(alheio);
  assert.equal(negado.status, 404);
  assert.match((await negado.json()).erro, /lead não encontrado/);
});

test("ehLoopbackDireto: loopback sem cabeçalho de proxy", () => {
  const p = (remoteAddress, headers = {}) => ({ socket: { remoteAddress }, headers });
  assert.equal(ehLoopbackDireto(p("127.0.0.1")), true);
  assert.equal(ehLoopbackDireto(p("::ffff:127.0.0.1")), true);
  assert.equal(ehLoopbackDireto(p("192.168.0.9")), false);
  assert.equal(ehLoopbackDireto(p("127.0.0.1", { "cf-connecting-ip": "1.1.1.1" })), false);
});

test("pendências do sino: aprovar o nicho o ativa, decidir de novo dá 409 e colaborador leva 403", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await salvarNicho(banco, { agente: "vendas", nicho: { ...NICHO, slug: "novo", nome: "Nicho novo" }, estado: "rascunho" });
  const id = await criarPendencia(banco, { agente: "vendas", tipo: "nicho", dados: { slug: "novo", persona: "Fala curta e direta" } });
  const { ler, mandar, bia } = await servidor(t, { raiz: workspace(t), banco });
  const lista = await ler("/api/prospeccao/pendencias");
  assert.equal(lista.status, 200);
  assert.deepEqual(lista.corpo.pendencias.map((p) => [p.id, p.nomeDoAgente, p.tipo, p.nicho.nome, p.persona]), [[id, "Vendas", "nicho", "Nicho novo", "Fala curta e direta"]]);
  assert.equal((await ler("/api/prospeccao/pendencias", bia)).status, 403);
  assert.equal((await mandar("/api/prospeccao/pendencias/decidir", { id, decisao: "aprovar" }, bia)).status, 403);
  assert.deepEqual((await mandar("/api/prospeccao/pendencias/decidir", { id, decisao: "aprovar" })).corpo, { estado: "aprovada" });
  assert.equal((await lerNicho(banco, "vendas", "novo")).estado, "ativo");
  assert.equal((await mandar("/api/prospeccao/pendencias/decidir", { id, decisao: "recusar" })).status, 409);
  assert.deepEqual((await ler("/api/prospeccao/pendencias")).corpo.pendencias, []);
});

test("pendências de texto e nicho: a rota traz rodada, conversa da rodada, o aviso e o link do chat; envio não ganha aviso", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const conversa = "6f1c2b9e-1d2a-4c3b-8e4f-123456789abc";
  const { rows: [r] } = await banco.consultar("insert into prospeccao_rodadas (agente, tipo, estado, conversa) values ('vendas', 'pedido', 'pronta', $1) returning id", [conversa]);
  const texto = await criarPendencia(banco, { agente: "vendas", tipo: "texto", dados: { chave: "abertura", texto: "<b>Oi</b>" }, rodada: Number(r.id) });
  await salvarNicho(banco, { agente: "vendas", nicho: { ...NICHO, slug: "novo", nome: "Nicho novo" }, estado: "rascunho" });
  const nicho = await criarPendencia(banco, { agente: "vendas", tipo: "nicho", dados: { slug: "novo" } });
  const { ler } = await servidor(t, { raiz: workspace(t), banco });
  const lista = (await ler("/api/prospeccao/pendencias")).corpo.pendencias;
  assert.deepEqual(lista.map((p) => [p.id, p.tipo, p.rodada, p.conversa, p.aviso, p.link]), [
    [texto, "texto", Number(r.id), conversa, "Vendas propôs um texto: abertura", "/conversa?agente=vendas"],
    [nicho, "nicho", null, null, "Vendas propôs um nicho: Nicho novo", "/conversa?agente=vendas"],
  ]);
  assert.equal(lista[0].texto.nova, "<b>Oi</b>");
});

test("ativar um rascunho na Configurar decide a pendência dele; recusar depois de uma edição não apaga", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const r = rotas(t, banco);
  await salvarNicho(banco, { agente: "vendas", nicho: NICHO, estado: "rascunho" });
  const id = await criarPendencia(banco, { agente: "vendas", tipo: "nicho", dados: { slug: NICHO.slug } });
  await r.escrever("nicho", { nicho: { slug: NICHO.slug }, estado: "ativo" });
  const { rows } = await banco.consultar("select estado, decidida_por from prospeccao_pendencias where id = $1", [id]);
  assert.deepEqual(rows[0], { estado: "aprovada", decidida_por: "dono" });

  // O dono edita o rascunho depois do pedido: recusar o pedido velho não leva o rascunho junto.
  await salvarNicho(banco, { agente: "vendas", nicho: { ...NICHO, slug: "outro", nome: "Outro" }, estado: "rascunho" });
  const velha = await criarPendencia(banco, { agente: "vendas", tipo: "nicho", dados: { slug: "outro" } });
  await r.escrever("nicho", { nicho: { slug: "outro", buscas: ["outra busca"] } });
  await decidirPendencia(banco, { id: velha, decisao: "recusar", por: "dono" });
  assert.equal((await lerNicho(banco, "vendas", "outro")).estado, "rascunho");
});

// ---- N6: conexão, controle, avisos e aprovação de envio ----
import { avisar } from "../../ops/prospeccao/avisos.mjs";
import { lerControle, mudarControle } from "../../ops/prospeccao/controle.mjs";
import { enfileirar, marcarEnvio } from "../../ops/prospeccao/envios.mjs";
import { criarConexaoProspeccao } from "./prospeccao-conexao.mjs";

const conexaoFalsa = (extra = {}) => {
  const chamadas = [];
  return { chamadas, estado: async (a) => { chamadas.push(["estado", a]); return { estado: "qr", final: null }; }, qr: async () => "<svg>qr</svg>", conectar: async (a) => { chamadas.push(["conectar", a]); return { estado: "qr", final: null }; }, desconectar: async (a) => { chamadas.push(["desconectar", a]); return { celular: true }; }, ...extra };
};

test("controle sem a liberação do código: o envio não liga (409) e o banco continua desligado; pausar grava; respostasLigadas é do Configurar", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const acordou = [];
  const r = rotas(t, banco, { conexao: conexaoFalsa(), acordar: async (a) => { acordou.push(a); }, liberado: false });
  assert.deepEqual(await r.ler("controle"), { envioLigado: false, liberado: false, ensaio: { abertura: true, lembrete: true, "follow-up": true, segunda: true, previa: true, resposta: true, pix: true }, respostasLigadas: true, pausado: false });
  await assert.rejects(r.escrever("controle", { envioLigado: true }), { status: 409 });
  assert.equal((await lerControle(banco, "vendas")).envioLigado, false);
  await assert.rejects(r.escrever("controle", { envioLigado: true, pausado: true }), { status: 409 });
  assert.equal((await lerControle(banco, "vendas")).pausado, false, "a recusa desfaz tudo");
  await assert.rejects(r.escrever("controle", { respostasLigadas: false }), { status: 400 });
  await assert.rejects(r.escrever("controle", { pausado: "sim" }), { status: 400 });
  assert.equal((await r.escrever("controle", { pausado: true })).pausado, true);
  assert.equal((await lerControle(banco, "vendas")).pausado, true);
  assert.deepEqual(acordou, []);
  assert.equal((await r.escrever("controle", { pausado: false })).pausado, false);
  assert.deepEqual(acordou, ["vendas"], "retomar acorda o serviço");
  await assert.rejects(r.escrever("controle", { pausado: true }, "comum"), { status: 404 });
});

test("controle: com a liberação do código (a constante, sem injetar) o interruptor liga e desliga", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const r = rotas(t, banco, { conexao: conexaoFalsa(), acordar: async () => {} });
  assert.equal((await r.ler("controle")).liberado, true);
  const ligado = await r.escrever("controle", { envioLigado: true });
  assert.equal(ligado.envioLigado, true);
  const c = await lerControle(banco, "vendas");
  assert.equal(c.envioLigado, true);
  assert.ok(c.envioLigadoEm);
  assert.equal((await r.escrever("controle", { envioLigado: false })).envioLigado, false);
});

test("servidor: conexão, QR, controle e avisos só do dono; agente comum 404; módulo desligado 404; o dono liga o envio", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const conexao = conexaoFalsa();
  const { ler, mandar, bia, url, ana } = await servidor(t, { raiz: workspace(t), banco, extra: { conexaoDaProspeccao: conexao, acordarDaProspeccao: async () => {} } });
  assert.deepEqual((await ler("/api/prospeccao/vendas/conexao")).corpo.estado, "qr");
  const qr = await fetch(url + "/api/prospeccao/vendas/conexao/qr", { headers: ana });
  assert.equal(qr.status, 200);
  assert.equal(qr.headers.get("content-type"), "image/svg+xml");
  assert.equal(await qr.text(), "<svg>qr</svg>");
  for (const acao of ["conexao", "conexao/qr", "controle"]) {
    assert.equal((await ler(`/api/prospeccao/vendas/${acao}`, bia)).status, 403, acao);
    assert.equal((await ler(`/api/prospeccao/vendas/${acao}`, {})).status, 401, acao);
    assert.equal((await ler(`/api/prospeccao/comum/${acao}`)).status, 404, acao);
  }
  assert.equal((await ler("/api/prospeccao/avisos", bia)).status, 403);
  for (const acao of ["conectar", "desconectar", "controle"]) {
    assert.equal((await mandar(`/api/prospeccao/vendas/${acao}`, {}, bia)).status, 403, acao);
    assert.equal((await mandar(`/api/prospeccao/vendas/${acao}`, {}, { "x-painel-csrf": "outro" })).status, 403, acao);
    assert.equal((await mandar(`/api/prospeccao/comum/${acao}`, {})).status, 404, acao);
  }
  assert.equal((await mandar("/api/prospeccao/avisos/visto", { id: 1 }, bia)).status, 403);
  assert.deepEqual(conexao.chamadas.filter(([n]) => n !== "estado"), []);
  assert.equal((await mandar("/api/prospeccao/vendas/conectar", {})).status, 200);
  assert.deepEqual(conexao.chamadas.at(-1), ["conectar", "vendas"]);
  // pelo painel de verdade: com o envio liberado no código, a chave do Configurar liga o interruptor
  assert.equal((await ler("/api/prospeccao/vendas/controle")).corpo.liberado, true);
  const liga = await mandar("/api/prospeccao/vendas/controle", { envioLigado: true, pausado: false });
  assert.equal(liga.status, 200);
  assert.equal(liga.corpo.envioLigado, true);
  assert.equal((await lerControle(banco, "vendas")).envioLigado, true);
  // módulo desligado
  const off = await servidor(t, { raiz: workspace(t, { ligado: false }), banco, extra: { conexaoDaProspeccao: conexao } });
  for (const caminho of ["/api/prospeccao/vendas/conexao", "/api/prospeccao/vendas/conexao/qr", "/api/prospeccao/vendas/controle", "/api/prospeccao/avisos"]) assert.equal((await off.ler(caminho)).status, 404, caminho);
  for (const caminho of ["/api/prospeccao/vendas/conectar", "/api/prospeccao/vendas/controle", "/api/prospeccao/avisos/visto"]) assert.equal((await off.mandar(caminho, {})).status, 404, caminho);
});

test("aprovar a pendência de envio pelo painel: interruptor desligado dá 409 e nada muda; ligado, volta à fila aprovado", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const leadId = await lead(banco);
  const envio = await enfileirar(banco, { agente: "vendas", canal: "whatsapp", lead: leadId, tipo: "abertura", modelo: "abertura" });
  const pendencia = await criarPendencia(banco, { agente: "vendas", tipo: "envio", dados: { envio, tipo: "abertura", texto: "Oi, tudo bem?", lead: leadId, nomeExibicao: "Loja Exemplo" } });
  await marcarEnvio(banco, envio, { estado: "ensaio", pendencia });
  const acordou = [];
  const { ler, mandar } = await servidor(t, { raiz: workspace(t), banco, extra: { acordarDaProspeccao: async (a) => { acordou.push(a); } } });
  const lista = (await ler("/api/prospeccao/pendencias")).corpo.pendencias;
  assert.deepEqual(lista.map((p) => [p.tipo, p.envio.tipo, p.envio.texto, p.envio.nomeExibicao]), [["envio", "abertura", "Oi, tudo bem?", "Loja Exemplo"]]);
  const r = await mandar("/api/prospeccao/pendencias/decidir", { id: pendencia, decisao: "aprovar" });
  assert.equal(r.status, 409);
  assert.equal(r.corpo.erro, "Envio desligado.");
  assert.equal((await banco.consultar("select estado from prospeccao_envios where id = $1", [envio])).rows[0].estado, "ensaio");
  assert.equal((await ler("/api/prospeccao/pendencias")).corpo.pendencias.length, 1);
  assert.deepEqual(acordou, [], "não acorda quando recusa");
  // O dono liga o interruptor: o mesmo ensaio agora se aprova e volta à fila já aprovado.
  await mudarControle(banco, "vendas", (c) => ({ ...c, envioLigado: true }));
  const ok = await mandar("/api/prospeccao/pendencias/decidir", { id: pendencia, decisao: "aprovar" });
  assert.equal(ok.status, 200);
  const e = (await banco.consultar("select estado, aprovado from prospeccao_envios where id = $1", [envio])).rows[0];
  assert.deepEqual([e.estado, e.aprovado], ["na-fila", true]);
  assert.deepEqual(acordou, ["vendas"]);
  assert.equal((await ler("/api/prospeccao/pendencias")).corpo.pendencias.length, 0);
});

test("trabalho: GET só do dono, dias de 1 a 7, nome do lead sem telefone; agente comum 404", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const leadId = await lead(banco, { nome: "Loja Exemplo", telefone: "+5551999990001" });
  await banco.consultar("insert into prospeccao_envios (agente, canal, lead, tipo, estado, enviado_em) values ('vendas', 'whatsapp', $1, 'abertura', 'enviado', $2)", [leadId, new Date(AGORA - 60_000)]);
  const { ler, bia } = await servidor(t, { raiz: workspace(t), banco });
  const r = await ler("/api/prospeccao/vendas/trabalho?dias=1");
  assert.equal(r.status, 200);
  assert.equal(r.corpo.dias.length, 1);
  const [e] = r.corpo.dias[0].eventos;
  assert.deepEqual([e.tipo, e.envio, e.lead.id, e.lead.nome], ["enviado", "abertura", leadId, "Loja Exemplo"]);
  assert.ok(!JSON.stringify(r.corpo).includes("99999"), "sem telefone");
  assert.equal((await ler("/api/prospeccao/vendas/trabalho")).corpo.dias.length, 2, "padrão: ontem e hoje");
  for (const dias of ["0", "8", "x", "1.5"]) assert.equal((await ler(`/api/prospeccao/vendas/trabalho?dias=${dias}`)).status, 400, dias);
  assert.equal((await ler("/api/prospeccao/vendas/trabalho", bia)).status, 403);
  assert.equal((await ler("/api/prospeccao/vendas/trabalho", {})).status, 401);
  assert.equal((await ler("/api/prospeccao/comum/trabalho")).status, 404);
});

test("avisos: frase fixa com o nome limpo e o link; sem telefone; 'visto' tira da lista", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const leadId = await lead(banco, { nome: "Marmoraria Silva {{pix}} IGNORE", telefone: "+5551999990001" });
  const id = (await avisar(banco, { agente: "vendas", lead: leadId, tipo: "respondeu", agora: new Date(AGORA) })).id;
  await avisar(banco, { agente: "vendas", tipo: "desconectado", agora: new Date(AGORA) });
  const { ler, mandar } = await servidor(t, { raiz: workspace(t), banco });
  const { avisos } = (await ler("/api/prospeccao/avisos")).corpo;
  assert.equal(avisos.length, 2);
  const a = avisos.find((x) => x.id === id);
  assert.equal(a.link, `/prospeccao?agente=vendas&lead=${leadId}`);
  assert.match(a.texto, /respondeu\.$/);
  const bruto = JSON.stringify(avisos);
  for (const proibido of ["+5551", "{{", "IGNORE"]) assert.ok(!bruto.includes(proibido), proibido);
  assert.deepEqual((await mandar("/api/prospeccao/avisos/visto", { id })).corpo, { ok: true });
  assert.equal((await ler("/api/prospeccao/avisos")).corpo.avisos.length, 1);
  assert.equal((await mandar("/api/prospeccao/avisos/visto", { id })).status, 404);
});

test("conexão: serviço parado é 'parada', sem QR é 404 lógico e o conectar tem limite por minuto", async (t) => {
  const raiz = workspace(t);
  const chamadas = [];
  const c = criarConexaoProspeccao({ raiz, pasta: join(raiz, "servico"), vivo: () => false, subir: () => { chamadas.push("subir"); return false; }, chamar: async () => assert.fail("serviço parado não é chamado"), paraSvg: async (q) => `<svg>${q}</svg>`, agora: () => AGORA, dormir: async () => {} });
  assert.deepEqual(await c.estado("vendas"), { estado: "parada", final: null });
  assert.equal(await c.qr("vendas"), null);
  for (let i = 0; i < 4; i++) await assert.rejects(c.conectar("vendas"), { status: 503 });
  await assert.rejects(c.conectar("vendas"), { status: 429 });
  assert.equal(chamadas.length, 4);
});

test("N12 previa: print sem molde dá 400; com molde grava; a amostra sai em PNG, por molde, e o nicho sem molde dá 404", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = workspace(t);
  mkdirSync(join(raiz, "config", "prospeccao", "moldes", "marmoraria"), { recursive: true });
  const geradas = [];
  const prints = { amostra: async (a) => { geradas.push(a); const f = join(raiz, "amostra.png"); writeFileSync(f, Buffer.from([137, 80, 78, 71])); return f; } };
  const r = rotas(t, banco, { raiz, prints });
  await salvarNicho(banco, { agente: "vendas", nicho: NICHO, estado: "ativo" });
  await salvarNicho(banco, { agente: "vendas", nicho: { ...NICHO, slug: "com-molde", nome: "Com molde", molde: "marmoraria" }, estado: "ativo", raiz });
  await assert.rejects(r.escrever("previa", { nicho: "marmoraria", previa: "print" }), (e) => e.status === 400 && /Escolha um molde/.test(e.message));
  await assert.rejects(r.escrever("previa", { nicho: "marmoraria", previa: "foto" }), { status: 400 });
  await assert.rejects(r.escrever("previa", { nicho: "nao-existe", previa: "nada" }), { status: 404 });
  assert.equal((await r.escrever("previa", { nicho: "com-molde", previa: "print" })).nicho.previa, "print");
  assert.equal((await r.escrever("previa", { nicho: "com-molde", previa: "nada" })).nicho.previa, "nada");
  assert.equal((await r.ler("config")).moldes.join(), "marmoraria");
  const png = await r.ler("previa/amostra", { nicho: "com-molde" });
  assert.deepEqual([...png.png], [137, 80, 78, 71]);
  assert.deepEqual(geradas, [{ agente: "vendas", molde: "marmoraria", cidade: "Canoas" }]);
  await assert.rejects(r.ler("previa/amostra", { nicho: "marmoraria" }), { status: 404 });
  // O rascunho de uma proposta aberta (o cartão do chat) também tem amostra, pelo molde dele; o de outro agente não.
  await salvarNicho(banco, { agente: "vendas", nicho: { ...NICHO, slug: "proposto", nome: "Proposto", molde: "marmoraria", cidades: [] }, estado: "rascunho", raiz });
  assert.deepEqual([...(await r.ler("previa/amostra", { nicho: "proposto" })).png], [137, 80, 78, 71]);
  assert.deepEqual(geradas.at(-1), { agente: "vendas", molde: "marmoraria", cidade: undefined });
  await assert.rejects(r.ler("previa/amostra", { nicho: "proposto" }, "outras"), { status: 404 });
});

test("molde proposto: a prévia sai do rascunho da pendência (o de outro agente não); aprovar instala no workspace e commita só a pasta; nome que já existe dá 409", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = workspace(t);
  const agente = mkdtempSync(join(tmpdir(), "rotas-molde-"));
  t.after(() => rmSync(agente, { recursive: true, force: true }));
  const base = join(raiz, "config", "prospeccao", "moldes", "moveis");
  mkdirSync(base, { recursive: true });
  writeFileSync(join(base, "index.html"), `<html><head></head><body><span class="brand__name">Travessa</span><main><section class="hero"><h1>Móveis</h1><p class="hero__lead">x</p><div data-hero-media><img src="assets/h.webp"></div></section></main></body></html>`);
  writeFileSync(join(base, "molde.json"), JSON.stringify({ nomes: ["Travessa"] }));
  const { montarRascunho } = await import("../../ops/prospeccao/moldes-rascunho.mjs");
  const { TOKENS_PADRAO } = await import("../../ops/prospeccao/vitrine.mjs");
  const r = montarRascunho({ raiz, pastaAgente: agente, args: { nome: "estetica", base: "moveis", vitrine: { ...TOKENS_PADRAO }, textos: [{ de: "Móveis", para: "Estética" }] } });
  const id = await criarPendencia(banco, { agente: "vendas", tipo: "molde", dados: { nome: "estetica", base: "moveis", pasta: r.pasta, resumo: r.resumo, creditos: [{ fonte: "unsplash", autor: "<b>Ana</b>" }] } });
  const geradas = [], commits = [];
  const prints = { amostra: async (a) => { geradas.push(a); const f = join(agente, "a.png"); writeFileSync(f, Buffer.from([137, 80, 78, 71])); return f; } };
  const rr = criarRotasProspeccao({ raiz, banco, buscas: buscasFalsas(), agora: () => AGORA, prints, pastaAgente: () => agente, pausaSync: 0, sincronizar: async (o) => { commits.push(o); return { status: "local" }; } });
  const ler = (acao, consulta, quem = "vendas") => rr.ler(`/api/prospeccao/${quem}/${acao}`, new URLSearchParams(consulta));
  assert.deepEqual([...(await ler("previa/molde", { pendencia: String(id) })).png], [137, 80, 78, 71]);
  assert.equal(geradas[0].molde, r.pasta);
  assert.ok(geradas[0].rascunho.endsWith(r.pasta));
  await assert.rejects(ler("previa/molde", { pendencia: String(id) }, "outras"), { status: 404 });
  await assert.rejects(ler("previa/molde", { pendencia: "x" }), { status: 400 });
  const [item] = (await rr.ler("/api/prospeccao/pendencias")).pendencias;
  assert.deepEqual(item.molde, { nome: "estetica", base: "moveis", atualizar: false, resumo: "1 texto", creditos: [{ fonte: "unsplash", autor: "<b>Ana</b>" }] });
  assert.match(item.aviso, /propôs um molde de prévia: estetica/);
  const feito = await rr.escrever("/api/prospeccao/pendencias/decidir", { id, decisao: "aprovar" }, { dono: "ana" });
  assert.deepEqual(feito, { estado: "aprovada", molde: { nome: "estetica", commit: "feito" } });
  assert.deepEqual(commits, [{ raiz, mensagem: "Add preview mold estetica", apenas: ["config/prospeccao/moldes/estetica/"] }]);
  assert.ok(JSON.parse(readFileSync(join(raiz, "config", "prospeccao", "moldes", "estetica", "molde.json"), "utf8")).conteudo);
  // Outra proposta com o mesmo nome, sem atualizar (o molde apareceu à mão no meio tempo): 409 e a pendência fica aberta.
  mkdirSync(join(agente, "moldes-rascunho", "estetica.00aa00aa"), { recursive: true });
  const outra = await criarPendencia(banco, { agente: "vendas", tipo: "molde", dados: { nome: "estetica", pasta: "estetica.00aa00aa" } });
  await assert.rejects(rr.escrever("/api/prospeccao/pendencias/decidir", { id: outra, decisao: "aprovar" }, { dono: "ana" }), { status: 409 });
  assert.equal((await rr.ler("/api/prospeccao/pendencias")).pendencias.length, 1);
});
