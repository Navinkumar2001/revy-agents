import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ESTEIRA_PADRAO } from "../esteira/config.mjs";
import { PROSPECCAO_PADRAO } from "../prospeccao/config.mjs";
import { validar as validarConversa } from "../empresa/conversas.mjs";
import { agenteDaEntrada, apagarAgente, botDoAgente, contaDoBot, criarAgente, definirAprende, definirBot, definirNumeroDoAgente, definirCor, reivindicarApresentacao, devolverApresentacao, concluirApresentacao, variavelDoBot, idDaEntrada, idValido, lerAgentes, pessoaDaEntrada, salvarAgente, slugDoNome, tipoDoAgente, validarAgente } from "./agentes.mjs";

const ok = { nome: "Carreira", personagem: "carreira", faz: "cuida da carreira", instrucoes: "seja direto", contas: [] };
const tmp = () => mkdtempSync(join(tmpdir(), "agentes-"));
const escrever = (r, rel, texto) => { const a = join(r, rel); mkdirSync(dirname(a), { recursive: true }); writeFileSync(a, texto); };

test("sem arquivo, só a Revy", () => { const r = tmp(); assert.deepEqual(Object.keys(lerAgentes(r)), ["revy"]); assert.equal(lerAgentes(r).revy.contas, "todas"); });
test("arquivo ilegível lança com o caminho", () => { const r = tmp(); escrever(r, "config/agentes.json", "{"); assert.throws(() => lerAgentes(r), /config\/agentes\.json/); });
test("arquivo com forma errada também lança", () => { const r = tmp(); escrever(r, "config/agentes.json", "[]"); assert.throws(() => lerAgentes(r), /config\/agentes\.json/); });
test("criar deriva o id do nome, sem acento, e não repete", () => {
  const r = tmp(); const d = { nome: "Finanças", personagem: "financas", faz: "x", instrucoes: "y", contas: [] };
  assert.equal(criarAgente(r, d).id, "financas"); assert.equal(criarAgente(r, d).id, "financas-2"); assert.equal(criarAgente(r, d).id, "financas-3"); });
test("id que já foi de alguém não volta: agente apagado, conversa antiga e pasta que sobrou", () => {
  const r = tmp(), novo = (nome, usados) => criarAgente(r, { ...ok, nome }, Date.now(), usados).id;
  assert.equal(novo("Divulgação"), "divulgacao"); apagarAgente(r, "divulgacao");
  assert.equal(novo("Divulgação"), "divulgacao-2"); apagarAgente(r, "divulgacao-2");
  assert.equal(novo("Divulgação"), "divulgacao-3");
  assert.equal(novo("Loja", ["loja", "loja-2"]), "loja-3");
  mkdirSync(join(r, "privado", "ana", "agentes", "viagem"), { recursive: true });
  assert.equal(novo("Viagem"), "viagem-2");
  assert.equal(novo("Livre", ["loja"]), "livre"); });
test("o apagado que volta ao registro volta com o id dele", () => {
  const r = tmp(), { id } = criarAgente(r, ok), ficha = lerAgentes(r)[id]; apagarAgente(r, id);
  const cru = JSON.parse(readFileSync(join(r, "config/agentes.json"), "utf8"));
  escrever(r, "config/agentes.json", JSON.stringify({ ...cru, agentes: { [id]: ficha } }));
  assert.equal(salvarAgente(r, id, { ...ok, nome: "De volta" }).id, id);
  assert.equal(lerAgentes(r)[id].nome, "De volta"); });
test("criar devolve o arquivo relativo e grava", () => {
  const r = tmp(); const res = criarAgente(r, ok, 123);
  assert.equal(res.arquivo, "config/agentes.json"); assert.equal(res.agente.criadoEm, new Date(123).toISOString());
  assert.equal(JSON.parse(readFileSync(join(r, "config/agentes.json"), "utf8")).agentes.carreira.nome, "Carreira"); });
test("recusa personagem ou conta desconhecidos", () => {
  for (const ruim of [{ personagem: "pikachu" }, { contas: ["../x"] }, { contas: "todas" }, { nome: "" }, { nome: "x".repeat(41) }, { faz: "x".repeat(161) }, { instrucoes: "x".repeat(4001) }])
    assert.throws(() => validarAgente({ ...ok, ...ruim }), (e) => e.status === 400); });
test("aceita contas especiais e ids de conta Composio", () => {
  assert.deepEqual(validarAgente({ ...ok, contas: ["navegador", "ca_abc-123"] }).contas, ["navegador", "ca_abc-123"]); });
test("a conta github aposentada é ignorada ao validar, sem erro", () => {
  assert.deepEqual(validarAgente({ ...ok, contas: ["github", "navegador"] }).contas, ["navegador"]); });
test("slugDoNome: acento, símbolos, vazio, repetição e começo", () => {
  assert.equal(slugDoNome("  Ação & Reação!! ", []), "acao-reacao");
  assert.equal(slugDoNome("!!!", []), "agente");
  assert.equal(slugDoNome("revy", ["revy"]), "revy-2");
  assert.equal(slugDoNome("2024 plano", []), "agente-2024-plano");
  assert.ok(!slugDoNome("a -- b", []).includes("--")); });
test("slugDoNome: o id cabe no banco de conversas, com o prefixo de número e com o sufixo de repetição", () => {
  const cabe = (agente) => validarConversa({ id: "11111111-2222-4333-8444-555555555555", agente, mensagens: [] }).agente;
  const comNumero = slugDoNome("100 ideias de conteudo para redes socia", []);
  assert.equal(cabe(comNumero), comNumero);
  const cheio = slugDoNome("a".repeat(40), []);
  const repetidos = [cheio];
  for (let n = 0; n < 11; n++) repetidos.push(slugDoNome("a".repeat(40), repetidos));
  assert.equal(new Set(repetidos).size, 12);
  for (const id of repetidos) assert.equal(cabe(id), id);
  assert.ok(idValido(slugDoNome(`1${" b".repeat(20)}`, []))); });
test("a Revy não se apaga e não muda de id", () => { const r = tmp(); assert.throws(() => apagarAgente(r, "revy"), (e) => e.status === 400); });
test("editar a Revy grava nome e instruções, e contas continua 'todas'", () => {
  const r = tmp(); salvarAgente(r, "revy", { ...ok, nome: "Jarvis", contas: ["github"] });
  assert.equal(lerAgentes(r).revy.nome, "Jarvis"); assert.equal(lerAgentes(r).revy.contas, "todas"); });
test("salvar e apagar um agente comum", () => {
  const r = tmp(); const { id } = criarAgente(r, ok, 5);
  const s = salvarAgente(r, id, { ...ok, nome: "Outro" });
  assert.equal(s.agente.nome, "Outro"); assert.equal(s.agente.criadoEm, new Date(5).toISOString()); assert.equal(s.arquivo, "config/agentes.json");
  assert.equal(apagarAgente(r, id).arquivo, "config/agentes.json"); assert.deepEqual(Object.keys(lerAgentes(r)), ["revy"]);
  assert.throws(() => apagarAgente(r, id), (e) => e.status === 404);
  assert.throws(() => salvarAgente(r, "nao-existe", ok), (e) => e.status === 404); });
test("ida e volta", () => {
  assert.equal(idDaEntrada("ana", "revy"), "ana"); assert.equal(idDaEntrada("joao-pedro", "financas"), "joao-pedro--financas");
  assert.equal(pessoaDaEntrada("joao-pedro--financas"), "joao-pedro"); assert.equal(agenteDaEntrada("joao-pedro"), "revy"); });
test("idValido recusa hífen no fim e hífen duplo", () => {
  assert.equal(idValido("x-"), false); assert.equal(idValido("x--y"), false); assert.equal(idValido("x-y"), true); });

test("lê o arquivo no formato do spec: revy mais financas, sem chave 'agentes'", () => {
  const r = tmp();
  escrever(r, "config/agentes.json", JSON.stringify({ agentes: { financas: { nome: "Finanças", personagem: "financas", faz: "x", instrucoes: "y", modelo: "openclaw", contas: ["github"], criadoEm: "2026-12-09T10:00:00.000Z" } } }));
  assert.deepEqual(Object.keys(lerAgentes(r)), ["revy", "financas"]); });
test("criar grava sob 'agentes' com criadoEm ISO e preserva outras chaves da raiz", () => {
  const r = tmp(); escrever(r, "config/agentes.json", JSON.stringify({ versao: 1 }));
  criarAgente(r, { ...ok, nome: "Finanças", personagem: "financas" }, Date.UTC(2026, 11, 9, 10));
  const cru = JSON.parse(readFileSync(join(r, "config/agentes.json"), "utf8"));
  assert.equal(cru.versao, 1); assert.equal(cru.agentes.financas.criadoEm, "2026-12-09T10:00:00.000Z"); assert.equal(cru.financas, undefined); });
test("raiz não objeto ou 'agentes' que não é objeto lançam com o caminho", () => {
  for (const ruim of ["null", "[]", '{"agentes":[]}', '{"agentes":"x"}']) {
    const r = tmp(); escrever(r, "config/agentes.json", ruim);
    assert.throws(() => lerAgentes(r), /config\/agentes\.json/, ruim); }
  const r = tmp(); escrever(r, "config/agentes.json", "{}"); assert.deepEqual(Object.keys(lerAgentes(r)), ["revy"]); });

test("lerAgentes ignora entradas com id inválido ou valor que não é objeto", () => {
  const r = tmp(); const v = { ...ok, criadoEm: "2026-12-09T10:00:00.000Z" };
  escrever(r, "config/agentes.json", JSON.stringify({ agentes: { ok: v, "a*b": v, x: "texto", x__y: v, "a--b": v } }));
  assert.deepEqual(Object.keys(lerAgentes(r)), ["revy", "ok"]);
  criarAgente(r, ok); // a escrita preserva as entradas cruas
  assert.ok("a*b" in JSON.parse(readFileSync(join(r, "config/agentes.json"), "utf8")).agentes); });

test("aceita id de conta Composio de 100 caracteres (o mesmo limite do registro de donas)", () => {
  const id = "ca_" + "a".repeat(97);
  assert.equal(id.length, 100);
  assert.deepEqual(validarAgente({ ...ok, contas: [id] }).contas, [id]);
});
test("aceita a conta especial timesheet", () => { assert.deepEqual(validarAgente({ ...ok, contas: ["timesheet"] }).contas, ["timesheet"]); });

test("esteira: o bloco do agente é validado e guardado, sem depender de modelo; {} guarda o padrão; repos antigo some", () => {
  const r = tmp(); const claude = { ...ok, nome: "Dev", modelo: "claude" };
  const { id } = criarAgente(r, { ...claude, esteira: { repos: [{ repo: "a/b", projeto: "p" }] } });
  assert.deepEqual(lerAgentes(r)[id].esteira, { ...ESTEIRA_PADRAO, chat: true });
  assert.equal("repos" in JSON.parse(readFileSync(join(r, "config/agentes.json"), "utf8")).agentes[id].esteira, false);
  const outro = criarAgente(r, { ...claude, esteira: {} });
  assert.deepEqual(lerAgentes(r)[outro.id].esteira, { ...ESTEIRA_PADRAO, chat: true });
  assert.throws(() => validarAgente({ ...claude, esteira: { freios: { voltas: 0 } } }), (e) => e.status === 400);
});
test("esteira: salvar a esteira sem freios (o painel não os edita) mantém os gravados, e sem gravados vale o padrão", () => {
  const r = tmp(); const dev = { ...ok, nome: "Dev" };
  const { id } = criarAgente(r, { ...dev, esteira: { freios: { voltas: 7, mesmaFalha: 9 } } });
  salvarAgente(r, id, { ...dev, esteira: { etapas: { qa: false }, repos: [] } });
  const e = lerAgentes(r)[id].esteira;
  assert.equal(e.freios.voltas, 7); assert.equal(e.freios.mesmaFalha, 9); assert.equal(e.etapas.qa, false);
  // Freios mandados explicitamente ainda valem.
  salvarAgente(r, id, { ...dev, esteira: { freios: { voltas: 4 } } });
  assert.equal(lerAgentes(r)[id].esteira.freios.voltas, 4);
  const { id: outro } = criarAgente(r, { ...dev, nome: "Outro", esteira: {} });
  salvarAgente(r, outro, { ...dev, nome: "Outro", esteira: { repos: [] } });
  assert.deepEqual(lerAgentes(r)[outro].esteira.freios, ESTEIRA_PADRAO.freios);
});
test("esteira: Desenvolvedor novo nasce com o chat das tarefas; chat: false o deixa sem, e agente comum não ganha esteira", () => {
  const r = tmp(), dev = { ...ok, nome: "Dev Novo" };
  assert.equal(criarAgente(r, { ...dev, esteira: {} }).agente.esteira.chat, true);
  assert.equal("chat" in criarAgente(r, { ...dev, esteira: { chat: false } }).agente.esteira, false);
  assert.equal(criarAgente(r, dev).agente.esteira, undefined);
});

test("esteira: o chat ligado no arquivo fica quando a tela salva sem falar dele, e chat: false o desliga", () => {
  const r = tmp(); const dev = { ...ok, nome: "Dev" };
  const { id } = criarAgente(r, { ...dev, esteira: { chat: true } });
  salvarAgente(r, id, { ...dev, esteira: { etapas: { qa: false } } });
  assert.equal(lerAgentes(r)[id].esteira.chat, true);
  salvarAgente(r, id, { ...dev, esteira: { chat: false } });
  assert.equal("chat" in lerAgentes(r)[id].esteira, false);
});
test("esteira: o bloco vale sem modelo e com qualquer modelo antigo, e salvar sem o bloco mantém o gravado", () => {
  const r = tmp(); const dev = { ...ok, nome: "Dev" };
  assert.equal("modelo" in dev, false);
  const { id } = criarAgente(r, { ...dev, esteira: { freios: { voltas: 7 } } });
  salvarAgente(r, id, { ...dev, nome: "Dev2" });
  assert.equal(lerAgentes(r)[id].esteira.freios.voltas, 7);
  // Payload antigo, ainda com modelo: aceito, o campo é ignorado e a esteira segue.
  for (const modelo of ["openclaw", "claude", "claude-code", "qualquer"]) {
    salvarAgente(r, id, { ...dev, modelo, nome: "Dev3" });
    assert.equal(lerAgentes(r)[id].esteira.freios.voltas, 7, modelo);
    assert.equal("modelo" in lerAgentes(r)[id], false, modelo);
  }
  assert.equal("repos" in validarAgente({ ...ok, modelo: "openclaw", esteira: {} }).esteira, false);
  assert.equal(validarAgente({ ...ok }).esteira, undefined);
});
test("agente gravado com modelo antigo continua carregando, com a esteira dele", () => {
  const r = tmp();
  escrever(r, "config/agentes.json", JSON.stringify({ agentes: { dev: { nome: "Dev", personagem: "trabalho", faz: "", instrucoes: "", modelo: "openclaw", contas: [], esteira: { freios: { voltas: 7 } }, criadoEm: "2026-12-09T10:00:00.000Z" } } }));
  const a = lerAgentes(r).dev;
  assert.equal(a.esteira.freios.voltas, 7);
  assert.equal(a.modelo, "openclaw");
  assert.equal("modelo" in lerAgentes(r).revy, false);
});

test("esteira gravada inválida lê como o padrão e avisa; a válida volta igual", (t) => {
  const r = tmp(); const av = []; t.mock.method(console, "warn", (m) => av.push(m));
  const valida = { ...ESTEIRA_PADRAO, freios: { ...ESTEIRA_PADRAO.freios, voltas: 7 } };
  const base = { nome: "Dev", personagem: "carreira", faz: "", instrucoes: "", modelo: "claude", contas: [] };
  escrever(r, "config/agentes.json", JSON.stringify({ agentes: { ruim: { ...base, esteira: { freios: { voltas: 999 }, repos: "lixo" } }, boa: { ...base, esteira: valida } } }));
  const lidos = lerAgentes(r);
  assert.deepEqual(lidos.ruim.esteira, ESTEIRA_PADRAO);
  assert.equal("repos" in lidos.ruim.esteira, false);
  assert.deepEqual(lidos.boa.esteira, valida);
  assert.ok(av.some((m) => m.includes("ruim")));
  salvarAgente(r, "ruim", { ...base, nome: "Dev2" });
  assert.deepEqual(lerAgentes(r).ruim.esteira, ESTEIRA_PADRAO);
});

test("bot: nomes da conta e da variável saem do id", () => {
  assert.equal(variavelDoBot("financas-pessoais"), "TELEGRAM_BOT_TOKEN_FINANCAS_PESSOAIS");
  assert.equal(contaDoBot("financas"), "agente-financas"); });
test("bot: definirBot grava, salvarAgente sem telegram mantém, null tira", () => {
  const r = tmp(); const { id } = criarAgente(r, ok, 5);
  assert.equal(definirBot(r, id, { usuario: "financas_k3f9_bot", id: 777 }).arquivo, "config/agentes.json");
  salvarAgente(r, id, { ...ok, nome: "Outro" });
  assert.deepEqual(lerAgentes(r)[id].telegram, { usuario: "financas_k3f9_bot", id: 777 });
  assert.deepEqual(botDoAgente(lerAgentes(r)[id]), { usuario: "financas_k3f9_bot", id: 777 });
  definirBot(r, id, null);
  assert.equal(lerAgentes(r)[id].telegram, undefined); assert.equal(lerAgentes(r)[id].nome, "Outro"); });
test("bot: Revy dá 400, agente que não existe dá 404, bot inválido dá 400", () => {
  const r = tmp(); const { id } = criarAgente(r, ok, 5);
  assert.throws(() => definirBot(r, "revy", { usuario: "revy_k3f9_bot", id: 1 }), (e) => e.status === 400);
  assert.throws(() => definirBot(r, "nao-existe", null), (e) => e.status === 404);
  assert.throws(() => definirBot(r, id, { usuario: "x", id: 1 }), (e) => e.status === 400); });
test("bot: botDoAgente recusa usuário ou id fora do formato", () => {
  assert.equal(botDoAgente({ telegram: { usuario: "x", id: -1 } }), null);
  assert.equal(botDoAgente({ telegram: { usuario: "ana_k3f9_bot", id: 1.5 } }), null);
  assert.equal(botDoAgente({}), null);
  assert.deepEqual(botDoAgente({ telegram: { usuario: "ana_k3f9_bot", id: 5 } }), { usuario: "ana_k3f9_bot", id: 5 }); });

test("tipoDoAgente sai dos blocos; os dois juntos são recusados", () => {
  assert.equal(tipoDoAgente({ esteira: {} }), "desenvolvedor");
  assert.equal(tipoDoAgente({ prospeccao: {} }), "prospeccao");
  assert.equal(tipoDoAgente({}), "comum");
  assert.throws(() => validarAgente({ ...ok, esteira: {}, prospeccao: {} }), (e) => e.status === 400 && /dois tipos/.test(e.message));
});
test("salvar com o bloco de um tipo num agente que já é do outro é recusado e nada muda", () => {
  const r = tmp();
  for (const [tem, manda] of [["prospeccao", "esteira"], ["esteira", "prospeccao"]]) {
    const { id } = criarAgente(r, { ...ok, nome: tem, [tem]: {} }), antes = lerAgentes(r)[id];
    assert.throws(() => salvarAgente(r, id, { ...ok, nome: "Outro", [manda]: {} }), (e) => e.status === 400 && /dois tipos/.test(e.message), tem);
    assert.deepEqual(lerAgentes(r)[id], antes);
    salvarAgente(r, id, { ...ok, nome: tem, [tem]: {} });
  }
});
test("prospeccao: o bloco é validado e guardado; {} guarda o padrão; bloco ruim recusa", () => {
  const r = tmp();
  const { id } = criarAgente(r, { ...ok, prospeccao: { fila: { notaMin: 4.5 } } });
  assert.equal(lerAgentes(r)[id].prospeccao.fila.notaMin, 4.5);
  assert.equal(lerAgentes(r)[id].prospeccao.fila.avaliacoesMin, 15);
  assert.deepEqual(validarAgente({ ...ok, prospeccao: {} }).prospeccao, PROSPECCAO_PADRAO);
  assert.equal(validarAgente(ok).prospeccao, undefined);
  assert.throws(() => validarAgente({ ...ok, prospeccao: { x: 1 } }), (e) => e.status === 400);
});
test("prospeccao: salvar sem o bloco preserva o gravado; bloco inválido no arquivo vale o padrão e não lança", (t) => {
  const r = tmp();
  const { id } = criarAgente(r, { ...ok, prospeccao: { busca: { profundidade: 7 } } });
  salvarAgente(r, id, { ...ok, nome: "Outro nome" });
  assert.equal(lerAgentes(r)[id].prospeccao.busca.profundidade, 7);
  salvarAgente(r, id, { ...ok, prospeccao: { busca: { profundidade: 9 } } });
  assert.equal(lerAgentes(r)[id].prospeccao.busca.profundidade, 9);
  escrever(r, "config/agentes.json", JSON.stringify({ agentes: { p: { nome: "P", personagem: "prospeccao", faz: "", instrucoes: "", contas: [], prospeccao: { busca: { profundidade: 99 } } } } }));
  const aviso = t.mock.method(console, "warn", () => {});
  assert.deepEqual(lerAgentes(r).p.prospeccao, PROSPECCAO_PADRAO);
  assert.equal(aviso.mock.callCount(), 1);
  salvarAgente(r, "p", { ...ok });
  assert.deepEqual(lerAgentes(r).p.prospeccao, PROSPECCAO_PADRAO);
});

test("semContas: ausente vira [], só strings válidas ficam, outro agente não tem", () => {
  const r = tmp();
  assert.deepEqual(lerAgentes(r).revy.semContas, []);
  escrever(r, "config/agentes.json", JSON.stringify({ agentes: { revy: { semContas: ["gmail_meu", "navegador", "../x", 3, null, "gmail_meu"] }, x: { nome: "X", semContas: ["gmail_meu"] } } }));
  assert.deepEqual(lerAgentes(r).revy.semContas, ["gmail_meu", "navegador"]);
  assert.equal(lerAgentes(r).revy.contas, "todas");
});
test("salvarAgente da Revy grava semContas e mantém contas 'todas'; outro agente descarta semContas", () => {
  const r = tmp();
  const dados = { nome: "Revy", personagem: "revy", faz: "", instrucoes: "", contas: [] };
  salvarAgente(r, "revy", { ...dados, semContas: ["gmail_meu", "timesheet"] });
  assert.deepEqual(lerAgentes(r).revy.semContas, ["gmail_meu", "timesheet"]);
  assert.equal(lerAgentes(r).revy.contas, "todas");
  assert.throws(() => salvarAgente(r, "revy", { ...dados, semContas: ["../x"] }), (e) => e.status === 400);
  const { id } = criarAgente(r, { nome: "Fin", personagem: "financas", faz: "", instrucoes: "", contas: [] });
  salvarAgente(r, id, { nome: "Fin", personagem: "financas", faz: "", instrucoes: "", contas: [], semContas: ["gmail_meu"] });
  assert.equal(lerAgentes(r)[id].semContas, undefined);
  assert.equal(JSON.parse(readFileSync(join(r, "config/agentes.json"), "utf8")).agentes[id].semContas, undefined);
});

test("agente criado agora falta se apresentar; a Revy e os antigos não", () => {
  const r = tmp();
  escrever(r, "config/agentes.json", JSON.stringify({ agentes: { antigo: { ...ok, nome: "Antigo" } } }));
  const { id, agente } = criarAgente(r, ok);
  assert.equal(agente.faltaSeApresentar, true);
  assert.equal(lerAgentes(r)[id].faltaSeApresentar, true);
  assert.equal(lerAgentes(r).antigo.faltaSeApresentar, undefined);
  assert.equal(lerAgentes(r).revy.faltaSeApresentar, undefined);
});
test("reivindicar a apresentação vale uma vez; sem fala em 10 min vale de novo; concluir tira a marca; salvar não a perde", () => {
  const r = tmp(); const { id } = criarAgente(r, ok);
  salvarAgente(r, id, { ...ok, faz: "outra coisa" });
  assert.equal(lerAgentes(r)[id].faltaSeApresentar, true);
  assert.equal(reivindicarApresentacao(r, id, 1000), true);
  assert.equal(reivindicarApresentacao(r, id, 2000), false);
  assert.equal(lerAgentes(r)[id].faltaSeApresentar, true); // só sai quando a fala foi gravada
  salvarAgente(r, id, ok); assert.ok(lerAgentes(r)[id].apresentacaoIniciadaEm);
  assert.equal(reivindicarApresentacao(r, id, 1000 + 10 * 60 * 1000 + 1), true);
  devolverApresentacao(r, id); assert.equal(reivindicarApresentacao(r, id, 5000), true);
  concluirApresentacao(r, id);
  assert.equal(lerAgentes(r)[id].faltaSeApresentar, undefined); assert.equal(lerAgentes(r)[id].apresentacaoIniciadaEm, undefined);
  assert.equal(reivindicarApresentacao(r, id), false);
  assert.equal(reivindicarApresentacao(r, "revy"), false); assert.equal(reivindicarApresentacao(r, "nao-existe"), false);
});

test("papel, grupo e aprende: opcionais, com limite, uma linha só; vazio e falso ficam fora do registro", () => {
  const a = validarAgente({ ...ok, papel: "  Pesquisador ", grupo: "Meu \n trabalho", aprende: true });
  assert.deepEqual([a.papel, a.grupo, a.aprende], ["Pesquisador", "Meu trabalho", true]);
  const vazio = validarAgente({ ...ok, papel: " ", grupo: "", aprende: false });
  for (const campo of ["papel", "grupo", "aprende"]) assert.equal(campo in vazio, false);
  for (const ruim of [{ papel: "x".repeat(21) }, { papel: 3 }, { grupo: "x".repeat(31) }, { aprende: "sim" }]) assert.throws(() => validarAgente({ ...ok, ...ruim }), (e) => e.status === 400);
  // Todo tipo leva a chave (decisão de 19 dez 2026); sem ela no pedido, fica de fora (desligado).
  assert.equal(validarAgente({ ...ok, aprende: true, esteira: {} }).aprende, true);
  assert.equal(validarAgente({ ...ok, aprende: true, prospeccao: {} }).aprende, true);
  assert.equal("aprende" in validarAgente({ ...ok, esteira: {} }), false);
});
test("definirAprende mexe só na chave: o resto da ficha fica; esteira, id errado e valor errado são recusados", () => {
  const r = tmp(); const { id, agente: antes } = criarAgente(r, { ...ok, papel: "Coach", instrucoes: "Seja breve." });
  assert.deepEqual(definirAprende(r, id, true).agente, { ...antes, aprende: true });
  assert.deepEqual(definirAprende(r, id, false).agente, antes);
  assert.deepEqual(lerAgentes(r)[id], antes);
  assert.throws(() => definirAprende(r, id, "sim"), (e) => e.status === 400);
  assert.throws(() => definirAprende(r, "fantasma", true), (e) => e.status === 404);
  assert.throws(() => definirAprende(r, "../x", true), (e) => e.status === 404);
});
test("Aprende no Desenvolvedor e na Prospecção (id inventado): quem já existe fica desligado; a chave liga, salva e desliga", () => {
  const r = tmp();
  const { id: dev } = criarAgente(r, { ...ok, nome: "Zq Programa 913", esteira: {} });
  const { id: leads } = criarAgente(r, { ...ok, nome: "Zq Leads 77", prospeccao: {} });
  for (const id of [dev, leads]) {
    assert.equal(lerAgentes(r)[id].aprende, undefined, "sem a chave no registro: desligado");
    assert.equal(definirAprende(r, id, true).agente.aprende, true);
    // Salvar a ficha sem `aprende` (tela antiga) não apaga; com false, desliga.
    assert.equal(salvarAgente(r, id, { ...ok, faz: "outra coisa" }).agente.aprende, true);
    assert.equal("aprende" in salvarAgente(r, id, { ...ok, aprende: false }).agente, false);
    assert.equal(salvarAgente(r, id, { ...ok, aprende: true }).agente.aprende, true);
  }
  assert.ok(lerAgentes(r)[dev].esteira, "a esteira segue no registro");
  assert.ok(lerAgentes(r)[leads].prospeccao, "a prospecção segue no registro");
});
test("definirCor grava a cor da conversa (#rrggbb, minúscula); null tira; vale para a Revy; salvar pela ficha não apaga", () => {
  const r = tmp(); const { id, agente: antes } = criarAgente(r, ok);
  assert.deepEqual(definirCor(r, id, "#4F7DF3").agente, { ...antes, cor: "#4f7df3" });
  assert.equal(lerAgentes(r)[id].cor, "#4f7df3");
  assert.equal(salvarAgente(r, id, { ...ok, faz: "outra coisa" }).agente.cor, "#4f7df3", "a ficha não manda a cor e não a apaga");
  assert.deepEqual(definirCor(r, id, null).agente, { ...antes, faz: "outra coisa" });
  assert.equal(definirCor(r, "revy", "#8a8f98").agente.cor, "#8a8f98");
  assert.equal(lerAgentes(r).revy.cor, "#8a8f98");
  assert.equal(lerAgentes(r).revy.contas, "todas");
  for (const ruim of ["azul", "#fff", "#12345g", "url(x)", 3, ""]) assert.throws(() => definirCor(r, id, ruim), (e) => e.status === 400, String(ruim));
  assert.throws(() => definirCor(r, "fantasma", "#4f7df3"), (e) => e.status === 404);
  assert.throws(() => definirCor(r, "../x", "#4f7df3"), (e) => e.status === 404);
});
test("salvar sem papel, grupo e aprende mantém os gravados; vazio e falso tiram; a Revy não tem grupo", () => {
  const r = tmp(); criarAgente(r, { ...ok, papel: "Coach", grupo: "Pessoal", aprende: true });
  let a = salvarAgente(r, "carreira", ok).agente;
  assert.deepEqual([a.papel, a.grupo, a.aprende], ["Coach", "Pessoal", true]);
  a = salvarAgente(r, "carreira", { ...ok, papel: "", grupo: "", aprende: false }).agente;
  for (const campo of ["papel", "grupo", "aprende"]) assert.equal(campo in a, false);
  const revy = salvarAgente(r, "revy", { ...ok, nome: "Revy", personagem: "revy", papel: "Chefe", grupo: "Pessoal", aprende: true }).agente;
  assert.deepEqual([revy.papel, revy.grupo, revy.aprende], ["Chefe", undefined, true]);
});

test("prospeccao: a conta do Claude escolhida precisa existir no registro (lerContas); o modelo só DeepSeek, Ember ou Claude", () => {
  const r = tmp();
  // Sem o módulo de contas, o registro só tem a pessoal.
  assert.throws(() => criarAgente(r, { ...ok, prospeccao: { modelo: "claude-code", conta: "loja" } }), (e) => e.status === 400 && /conta da prospecção não existe: loja/.test(e.message));
  // Claude sem conta usa a pessoal1, que também precisa existir.
  assert.throws(() => criarAgente(r, { ...ok, prospeccao: { modelo: "claude-code" } }), (e) => e.status === 400 && /pessoal1/.test(e.message));
  assert.throws(() => criarAgente(r, { ...ok, prospeccao: { modelo: "anthropic/claude-opus-5-5" } }), (e) => e.status === 400 && /DeepSeek, Ember ou Claude/.test(e.message));
  // DeepSeek e Ember não pedem conta.
  for (const modelo of ["claude-code-deepseek", "claude-code-ember"]) assert.doesNotThrow(() => validarAgente({ ...ok, prospeccao: { modelo } }));
  escrever(r, "config/cliente.json", JSON.stringify({ modulos: { contasClaude: true } }));
  escrever(r, "config/contas-claude.json", JSON.stringify({ padrao: "pessoal", contas: [{ nome: "pessoal1" }, { nome: "loja" }] }));
  const { id } = criarAgente(r, { ...ok, prospeccao: { modelo: "claude-code" } });
  assert.equal(lerAgentes(r)[id].prospeccao.conta, null);
  salvarAgente(r, id, { ...ok, prospeccao: { modelo: "claude-code", conta: "loja" } });
  assert.equal(lerAgentes(r)[id].prospeccao.conta, "loja");
  // A conta que sai do registro depois não trava salvar outra coisa; trocar para ela de novo, sim.
  escrever(r, "config/contas-claude.json", JSON.stringify({ padrao: "pessoal", contas: [{ nome: "pessoal1" }] }));
  assert.doesNotThrow(() => salvarAgente(r, id, { ...ok, faz: "outro", prospeccao: { modelo: "claude-code", conta: "loja" } }));
  assert.throws(() => salvarAgente(r, id, { ...ok, prospeccao: { modelo: "claude-code", conta: "loja" } }) && salvarAgente(r, id, { ...ok, prospeccao: { modelo: "claude-code-deepseek", conta: "loja" } }) && salvarAgente(r, id, { ...ok, prospeccao: { modelo: "claude-code", conta: "loja" } }), (e) => e.status === 400);
  // No DeepSeek a conta que sobrou no campo não importa.
  assert.doesNotThrow(() => salvarAgente(r, id, { ...ok, prospeccao: { modelo: "claude-code-deepseek", conta: "fantasma" } }));
});

// Um número por agente: a chave `whatsapp` só muda por definirNumeroDoAgente; a ficha não a manda nem a apaga.
test("definirNumeroDoAgente liga e tira só a chave; a Revy e quem não existe recusam; salvar não apaga nem a ficha liga", () => {
  const r = tmp(); const { id } = criarAgente(r, { ...ok, nome: "Zq Teste" });
  definirNumeroDoAgente(r, id, true);
  assert.equal(lerAgentes(r)[id].whatsapp, true);
  salvarAgente(r, id, { ...ok, nome: "Zq Teste", whatsapp: false });
  assert.equal(lerAgentes(r)[id].whatsapp, true);
  definirNumeroDoAgente(r, id, false);
  assert.equal("whatsapp" in lerAgentes(r)[id], false);
  salvarAgente(r, id, { ...ok, nome: "Zq Teste", whatsapp: true });
  assert.equal("whatsapp" in lerAgentes(r)[id], false);
  assert.equal("whatsapp" in criarAgente(r, { ...ok, nome: "Zq Outro", whatsapp: true }).agente, false);
  assert.throws(() => definirNumeroDoAgente(r, "revy", true), (e) => e.status === 400);
  assert.throws(() => definirNumeroDoAgente(r, "sumido", true), (e) => e.status === 404);
  assert.throws(() => definirNumeroDoAgente(r, id, "sim"), (e) => e.status === 400);
});
