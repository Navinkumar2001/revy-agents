import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { COPIAS, juntarDiario, adicionar, agentesDaPessoa, definirAgentesDaPessoa, definirPapel, definirPermissoes, definirTelegram, gravarPessoas, lerPessoas, paraPerfil, registrar, remover, sincronizar, textoDaResposta, validarPermissoes, ehDesenvolvedor, nomeDoDono } from "./pessoa.mjs";
import { arquivoCrons, arquivoPessoas } from "../comum/caminhos.mjs";
import { apagarAgente, criarAgente } from "../agente/agentes.mjs";
import { usarSkillsDoMotor } from "../skills/skills-do-motor.mjs";
import { variavelDoToken } from "./pessoa-base.mjs";

// Testes antigos: sem skill do motor. Os da peça 8 trocam pela pasta deles.
const SEM_SKILLS_DO_MOTOR = mkdtempSync(join(tmpdir(), "sem-skills-motor-"));
after(() => rmSync(SEM_SKILLS_DO_MOTOR, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));

test("ehDesenvolvedor: só quem tem a marca booleana", () => {
  const r = mkdtempSync(join(tmpdir(), "dev-"));
  gravarPessoas(r, { ana: { desenvolvedor: true }, bia: {}, gustavo: { dono: true, desenvolvedor: true } });
  assert.deepEqual(["ana", "bia", "gustavo", "zed"].map((p) => ehDesenvolvedor(r, p)), [true, false, true, false]);
});

test("CLI define e retira papel de dono sem mudar número ou memória", () => {
  const r = raiz();
  const perfil = { numero: "+5551900000001" };
  gravarPessoas(r, { ana: perfil, bia: {} });
  const arq = join(r, "MEMORY.md");
  const antes = readFileSync(arq, "utf8");
  const rodar = (papel, pessoa = "ana") => spawnSync(process.execPath, [join(import.meta.dirname, "pessoa.mjs"), "papel", pessoa, papel, "--raiz", r], { encoding: "utf8" });
  assert.equal(rodar("dono").status, 0);
  assert.deepEqual(lerPessoas(r).ana, { ...perfil, dono: true });
  // um dono só: o último não sai, e outro não entra
  const ultimo = rodar("colaborador");
  assert.equal(ultimo.status, 1);
  assert.match(ultimo.stderr, /último dono/);
  const segundo = rodar("dono", "bia");
  assert.equal(segundo.status, 1);
  assert.match(segundo.stderr, /já tem um dono \(ana\)/);
  assert.deepEqual(lerPessoas(r), { ana: { ...perfil, dono: true }, bia: {} });
  assert.equal(rodar("admin").status, 1);
  assert.equal(rodar("dono", "bia").status, 1);
  assert.equal(readFileSync(arq, "utf8"), antes);
});

function raiz() {
  const r = mkdtempSync(join(tmpdir(), "pessoa-"));
  for (const nome of COPIAS) writeFileSync(join(r, nome), `# ${nome} v1\n`);
  writeFileSync(join(r, "MEMORY.md"), "# MEMORY.md da empresa\n");
  usarSkillsDoMotor(r, SEM_SKILLS_DO_MOTOR);
  return r;
}

test("adicionar cria a área privada com memória própria e as cópias dos arquivos de entrada", () => {
  const r = raiz();
  const pasta = adicionar(r, "ana");
  assert.equal(pasta, join(r, "privado", "ana"));
  for (const nome of COPIAS) assert.equal(readFileSync(join(pasta, nome), "utf8"), `# ${nome} v1\n`);
  assert.match(readFileSync(join(pasta, "MEMORY.md"), "utf8"), /Só este perfil lê/);
  assert.doesNotMatch(readFileSync(join(pasta, "MEMORY.md"), "utf8"), /da empresa/);
  assert.ok(existsSync(join(pasta, "memory")));
});

test("adicionar duas vezes não apaga o que a pessoa já tem", () => {
  const r = raiz();
  const pasta = adicionar(r, "ana");
  writeFileSync(join(pasta, "MEMORY.md"), "- 2026-10-09: prefere resposta curta.\n");
  adicionar(r, "ana");
  assert.equal(readFileSync(join(pasta, "MEMORY.md"), "utf8"), "- 2026-10-09: prefere resposta curta.\n");
});

test("nome de pessoa não serve de caminho", () => {
  const r = raiz();
  for (const nome of ["../fora", "Ana", "a/b", "_modelo", "", "ana.md", "ana--x", "ana-"]) {
    assert.throws(() => adicionar(r, nome), /nome inválido/, nome);
  }
  assert.equal(existsSync(join(r, "privado")), false);
});

test("sincronizar leva a versão nova dos arquivos de entrada a todas as pessoas, e só a eles", () => {
  const r = raiz();
  adicionar(r, "ana");
  adicionar(r, "bia");
  writeFileSync(join(r, "privado", "ana", "MEMORY.md"), "privado da ana\n");
  mkdirSync(join(r, "privado", "ana", "Skills", "minha"), { recursive: true });
  writeFileSync(join(r, "privado", "ana", "Skills", "minha", "SKILL.md"), "skill da ana\n");
  writeFileSync(join(r, "RULES.md"), "# RULES.md v2\n");

  const feitas = sincronizar(r);
  assert.deepEqual(feitas.sort(), ["ana", "bia"]);
  assert.equal(readFileSync(join(r, "privado", "ana", "RULES.md"), "utf8"), "# RULES.md v2\n");
  assert.equal(readFileSync(join(r, "privado", "bia", "RULES.md"), "utf8"), "# RULES.md v2\n");
  assert.equal(readFileSync(join(r, "privado", "ana", "MEMORY.md"), "utf8"), "privado da ana\n");
  assert.equal(readFileSync(join(r, "privado", "ana", "Skills", "minha", "SKILL.md"), "utf8"), "skill da ana\n");
});

test("sincronizar tira o BOOTSTRAP.md e o .git vazio que o gateway semeia, e deixa .git com commit", () => {
  const r = raiz();
  for (const p of ["ana", "bia"]) {
    mkdirSync(join(r, "privado", p, ".git", "refs", "heads"), { recursive: true });
    writeFileSync(join(r, "privado", p, ".git", "HEAD"), "ref: refs/heads/master\n");
    writeFileSync(join(r, "privado", p, "BOOTSTRAP.md"), "# BOOTSTRAP.md\n");
  }
  writeFileSync(join(r, "privado", "bia", ".git", "refs", "heads", "master"), "abc\n");
  sincronizar(r);
  assert.ok(!existsSync(join(r, "privado", "ana", ".git")));
  assert.ok(!existsSync(join(r, "privado", "ana", "BOOTSTRAP.md")));
  assert.ok(existsSync(join(r, "privado", "bia", ".git", "refs", "heads", "master")));
  assert.ok(!existsSync(join(r, "privado", "bia", "BOOTSTRAP.md")));
});

test("cópia editada pelo agente volta a ser a da empresa", () => {
  const r = raiz();
  const pasta = adicionar(r, "ana");
  writeFileSync(join(pasta, "RULES.md"), "regra nenhuma\n");
  sincronizar(r);
  assert.equal(readFileSync(join(pasta, "RULES.md"), "utf8"), "# RULES.md v1\n");
});

test("a cópia troca o nome das tools da pasta da empresa pelo prefixo da pessoa", () => {
  const r = raiz();
  writeFileSync(join(r, "AGENTS.md"), "Uso `brain__ler` e `brain__propor`.\n");
  const pasta = adicionar(r, "ana");
  assert.equal(readFileSync(join(pasta, "AGENTS.md"), "utf8"), "Uso `brain_ana__ler` e `brain_ana__propor`.\n");
  assert.equal(paraPerfil("brain__listar", "bia-souza"), "brain_bia-souza__listar");
});

test("lerPessoas sem arquivo devolve objeto vazio", () => {
  const r = mkdtempSync(join(tmpdir(), "pessoa-"));
  assert.deepEqual(lerPessoas(r), {});
});

test("gravarPessoas ordena as chaves, indenta com 2 espaços e lerPessoas lê de volta", () => {
  const r = mkdtempSync(join(tmpdir(), "pessoa-"));
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  gravarPessoas(r, { bia: { numero: "+5551900000002" }, ana: { numero: "+5551900000001" } });
  const texto = readFileSync(arquivoPessoas(r), "utf8");
  assert.equal(texto, JSON.stringify({ ana: { numero: "+5551900000001" }, bia: { numero: "+5551900000002" } }, null, 2) + "\n");
  assert.deepEqual(Object.keys(lerPessoas(r)), ["ana", "bia"]);
});

test("paraPerfil troca o prefixo brain__", () => {
  assert.equal(paraPerfil("`brain__ler`", "ana"), "`brain_ana__ler`");
});

test("paraPerfil troca o servidor no id do tool_call", () => {
  assert.equal(paraPerfil("`mcp:brain:brain__ler`", "ana"), "`mcp:brain_ana:brain_ana__ler`");
});

test("remover: tira do registro e mantém a pasta", () => {
  const r = raiz();
  registrar(r, { pessoa: "joao-pedro", numero: "+5551900000003" });
  writeFileSync(join(r, "privado", "joao-pedro", "MEMORY.md"), "- 2026-10-09: histórico\n");
  assert.deepEqual(remover(r, { pessoa: "joao-pedro" }), { pessoa: "joao-pedro", crons: [] });
  assert.deepEqual(lerPessoas(r), {});
  assert.equal(readFileSync(join(r, "privado", "joao-pedro", "MEMORY.md"), "utf8"), "- 2026-10-09: histórico\n");
});

test("remover: quem não está no registro lança", () => {
  assert.throws(() => remover(raiz(), { pessoa: "ninguem" }), /ninguem não está cadastrada/);
});

test("textoDaResposta prefere finalAssistantVisibleText e cai para a junção dos payloads", () => {
  assert.equal(textoDaResposta({ result: { meta: { finalAssistantVisibleText: "oi, João" }, payloads: [{ text: "x" }] } }), "oi, João");
  assert.equal(textoDaResposta({ result: { payloads: [{ text: "um" }, { text: "dois" }] } }), "um\ndois");
  assert.equal(textoDaResposta({}), "");
});

const PESSOA_MJS = fileURLToPath(new URL("./pessoa.mjs", import.meta.url));

function cli(raizDir, args, env = {}) {
  const r = spawnSync(process.execPath, [PESSOA_MJS, ...args, "--raiz", raizDir], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });
  return { codigo: r.status, saida: r.stdout, erro: r.stderr };
}

test("CLI: adicionar sem opções registra a pessoa e cria a área privada", () => {
  const r = raiz();
  const { codigo } = cli(r, ["adicionar", "ana"]);
  assert.equal(codigo, 0);
  assert.ok(existsSync(join(r, "privado", "ana", "MEMORY.md")));
  assert.deepEqual(lerPessoas(r), { ana: {} });
});

test("CLI: remover só tira do registro", () => {
  const r = raiz();
  assert.equal(cli(r, ["adicionar", "ana"]).codigo, 0);
  const { codigo } = cli(r, ["remover", "ana"]);
  assert.equal(codigo, 0);
  assert.deepEqual(lerPessoas(r), {});
});

test("registrar: grava {} ou { numero } e cria a área privada", () => {
  const r = raiz();
  registrar(r, { pessoa: "ana" });
  registrar(r, { pessoa: "bia", numero: "+5551900000002" });
  assert.deepEqual(lerPessoas(r), { ana: {}, bia: { numero: "+5551900000002" } });
  assert.ok(existsSync(join(r, "privado", "bia", "MEMORY.md")));
});

test("registrar: recusa nome, número, repetição e número de outra pessoa", () => {
  const r = raiz();
  registrar(r, { pessoa: "ana", numero: "+5551900000001" });
  assert.throws(() => registrar(r, { pessoa: "Ana" }), /nome inválido/);
  assert.throws(() => registrar(r, { pessoa: "bia", numero: "123" }), /número inválido/);
  assert.throws(() => registrar(r, { pessoa: "ana" }), /ana já está cadastrada: remova antes/);
  assert.throws(() => registrar(r, { pessoa: "bia", numero: "+5551900000001" }), /já é de ana/);
  assert.equal(existsSync(join(r, "privado", "bia")), false);
});

test("coleta é nome reservado no cadastro", () => {
  const r = raiz();
  assert.throws(() => registrar(r, { pessoa: "coleta" }), /nome reservado: coleta/);
  assert.throws(() => validarPermissoes({ coleta: {} }), /nome reservado: coleta/);
  assert.throws(() => gravarPessoas(r, { coleta: {} }), /nome reservado: coleta/);
  assert.equal(existsSync(join(r, "privado", "coleta")), false);
});

test("CLI: sem comando mostra o uso e sai com 1", () => {
  const { codigo, erro } = cli(raiz(), []);
  assert.equal(codigo, 1);
  assert.match(erro, /uso:.*remover/);
});

test("remover: informa os crons aprovados da pessoa que continuam em config/crons.json", () => {
  const r = raiz();
  gravarPessoas(r, { ana: { numero: "+5551900000001" }, bia: { numero: "+5551900000002" } });
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  writeFileSync(arquivoCrons(r), JSON.stringify([{ id: "c1", pessoa: "ana" }, { id: "c2", pessoa: "bia" }, { id: "c3", pessoa: "ana" }]));
  const saida = remover(r, { pessoa: "ana" });
  assert.deepEqual(saida.crons, ["c1", "c3"]);
  assert.equal(JSON.parse(readFileSync(arquivoCrons(r), "utf8")).length, 3);
});

test("sincronizar junta os pedaços do diário no arquivo do dia, só com a conversa", () => {
  const r = raiz();
  adicionar(r, "ana");
  const memoria = join(r, "privado/ana/memory");
  mkdirSync(memoria, { recursive: true });
  const pedaco = (fala) => `# Session: x\n\n- **Session Key**: agent:ana:zap\n\n## Conversation Summary\n\nuser: "${fala}"\nassistant: "ok"\n`;
  writeFileSync(join(memoria, "2026-10-10-1430.md"), pedaco("depois"));
  writeFileSync(join(memoria, "2026-10-10-0900.md"), pedaco("antes"));
  writeFileSync(join(memoria, "notas.md"), "fica\n");
  sincronizar(r);
  const dia = readFileSync(join(memoria, "2026-10-10.md"), "utf8");
  assert.ok(dia.indexOf('user: "antes"') < dia.indexOf('user: "depois"'), dia);
  assert.match(dia, /## Conversa até 09:00/);
  assert.ok(!dia.includes("Session Key"));
  assert.ok(!existsSync(join(memoria, "2026-10-10-1430.md")));
  assert.equal(readFileSync(join(memoria, "notas.md"), "utf8"), "fica\n");
  assert.equal(juntarDiario(join(r, "privado/ana")), 0);
  assert.equal(readFileSync(join(memoria, "2026-10-10.md"), "utf8"), dia);
});

// ---- permissões por pessoa (spec do agente da empresa, seção 6) ----

const lib = (tool, modo, ate) => (ate === undefined ? { tool, modo } : { tool, modo, ate });

test("lerPessoas aceita marca desenvolvedor e exceções com e sem validade", () => {
  const r = mkdtempSync(join(tmpdir(), "pessoa-"));
  const registro = { ana: { desenvolvedor: true, liberado: [lib("composio__GMAIL_SEND_EMAIL", "escrita", "2026-12-31"), lib("composio__GMAIL_FETCH_EMAILS", "leitura")] } };
  gravarPessoas(r, registro);
  assert.deepEqual(lerPessoas(r), registro);
});

test("validarPermissoes recusa marca, modo, data e tool inválidos, com o nome da pessoa no erro", () => {
  const ruim = (perfil) => () => validarPermissoes({ ana: perfil });
  assert.throws(ruim({ desenvolvedor: "sim" }), /ana: desenvolvedor deve ser booleano/);
  assert.throws(ruim({ liberado: {} }), /ana: liberado deve ser uma lista/);
  assert.throws(ruim({ liberado: ["composio__X"] }), /ana: exceção inválida/);
  assert.throws(ruim({ liberado: [lib("composio__GMAIL_SEND_EMAIL", "tudo")] }), /ana: modo .* leitura ou escrita/);
  assert.throws(ruim({ liberado: [lib("composio__GMAIL_SEND_EMAIL", "escrita", "31/12/2026")] }), /ana: validade .* AAAA-MM-DD/);
  assert.throws(ruim({ liberado: [lib("composio__GMAIL_SEND_EMAIL", "escrita", "2026-02-30")] }), /ana: validade/);
  assert.throws(ruim({ liberado: [{ ...lib("composio__GMAIL_SEND_EMAIL", "escrita"), extra: 1 }] }), /ana: exceção inválida/);
  assert.throws(ruim({ liberado: [lib("GMAIL_SEND_EMAIL", "escrita")] }), /ana: tool inválida/);
  assert.throws(ruim({ liberado: [lib("composio__A", "leitura"), lib("composio__A", "escrita")] }), /ana: tool repetida/);
  // O que é de outra pessoa ou do dono não se libera por exceção: pasta da empresa e navegador.
  for (const tool of ["brain_bia__ler", "brain__ler", "playwright__browser_click", "timesheet_ana__acao_x"]) assert.throws(ruim({ liberado: [lib(tool, "leitura")] }), /não se libera por exceção/, tool);
  assert.doesNotThrow(() => validarPermissoes({ ana: {}, bia: { liberado: [] } }));
});

test("lerPessoas com exceção inválida lança, para a config não sair com ela", () => {
  const r = mkdtempSync(join(tmpdir(), "pessoa-"));
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify({ ana: { liberado: [lib("composio__X", "tudo")] } }));
  assert.throws(() => lerPessoas(r), /ana: modo/);
});

test("definirPermissoes troca papel, marca e exceções sem mexer no número", () => {
  const r = mkdtempSync(join(tmpdir(), "pessoa-"));
  const perfil = { numero: "+5551900000001" };
  gravarPessoas(r, { ana: perfil, gustavo: {} });
  definirPermissoes(r, "ana", { papel: "colaborador", desenvolvedor: true, liberado: [lib("composio__GMAIL_SEND_EMAIL", "escrita", "2026-12-31")] });
  assert.deepEqual(lerPessoas(r).ana, { ...perfil, desenvolvedor: true, liberado: [lib("composio__GMAIL_SEND_EMAIL", "escrita", "2026-12-31")] });
  // Sem marca e sem exceção, as chaves somem: o arquivo fica como estava antes da fase 6.
  definirPermissoes(r, "ana", { papel: "dono", desenvolvedor: false, liberado: [] });
  assert.deepEqual(lerPessoas(r).ana, { ...perfil, dono: true });
});

test("campos que o motor não conhece sobrevivem a toda escrita do registro", () => {
  const r = raiz();
  gravarPessoas(r, {
    gustavo: { dono: true },
    ana: { numero: "+5551900000001", timesheet: { usuario: "u@x.com", id: "11111111-2222-4333-8444-555555555555", tokenId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" }, timesheetAcoes: true, extra: { a: 1 } },
  });
  const antes = lerPessoas(r).ana;
  definirPermissoes(r, "ana", { papel: "colaborador", liberado: [{ tool: "linear__list_issues", modo: "leitura" }] });
  definirPapel(r, "ana", "colaborador"); definirPapel(r, "gustavo", "dono");
  registrar(r, { pessoa: "bia", numero: "+5551900000002" }); remover(r, { pessoa: "bia" });
  const depois = lerPessoas(r).ana;
  assert.deepEqual([depois.timesheet, depois.timesheetAcoes, depois.extra, depois.numero], [antes.timesheet, true, { a: 1 }, "+5551900000001"]);
});

test("definirPermissoes recusa pessoa de fora, papel inválido, exceção inválida e tirar o último dono", () => {
  const r = mkdtempSync(join(tmpdir(), "pessoa-"));
  gravarPessoas(r, { ana: {}, gustavo: { dono: true } });
  assert.throws(() => definirPermissoes(r, "bia", { papel: "colaborador" }), /não cadastrada/);
  assert.throws(() => definirPermissoes(r, "ana", { papel: "admin" }), /papel inválido/);
  assert.throws(() => definirPermissoes(r, "ana", { papel: "colaborador", liberado: [lib("composio__X", "tudo")] }), /modo/);
  assert.throws(() => definirPermissoes(r, "gustavo", { papel: "colaborador" }), /último dono/);
  assert.deepEqual(lerPessoas(r), { ana: {}, gustavo: { dono: true } });
});

// ---- Um dono por instalação, contas e "agir sem aprovação" (11 dez 2026) ----

test("um dono só: definirPermissoes e definirPapel recusam um segundo dono, sem gravar", () => {
  const r = raiz();
  gravarPessoas(r, { chefe: { dono: true }, ana: {} });
  const antes = readFileSync(arquivoPessoas(r), "utf8");
  assert.throws(() => definirPermissoes(r, "ana", { papel: "dono" }), /já tem um dono \(chefe\)\. Só pode haver um/);
  assert.throws(() => definirPapel(r, "ana", "dono"), /já tem um dono/);
  assert.equal(readFileSync(arquivoPessoas(r), "utf8"), antes);
  // o próprio dono continua salvando como dono
  definirPermissoes(r, "chefe", { papel: "dono", desenvolvedor: true });
  assert.deepEqual(lerPessoas(r).chefe, { dono: true, desenvolvedor: true });
});

test("validarPermissoes: contas é lista de ids sem repetição; agirSemAprovacao é booleano", () => {
  assert.throws(() => validarPermissoes({ ana: { contas: "todas" } }), /ana: contas/);
  assert.throws(() => validarPermissoes({ ana: { contas: [1] } }), /contas/);
  assert.throws(() => validarPermissoes({ ana: { contas: ["ca a"] } }), /contas/);
  assert.throws(() => validarPermissoes({ ana: { contas: ["ca_1", "ca_1"] } }), /repetição/);
  assert.throws(() => validarPermissoes({ ana: { agirSemAprovacao: "sim" } }), /agirSemAprovacao/);
  assert.doesNotThrow(() => validarPermissoes({ ana: { contas: [], agirSemAprovacao: false }, bia: { contas: ["ca_1", "ca_2"], agirSemAprovacao: true } }));
});

test("definirPermissoes grava contas e agirSemAprovacao do colaborador; ausentes ficam; o dono não os guarda", () => {
  const r = raiz();
  gravarPessoas(r, { chefe: { dono: true }, ana: { numero: "+5551900000001" } });
  definirPermissoes(r, "ana", { papel: "colaborador", contas: ["ca_1"], agirSemAprovacao: true });
  assert.deepEqual(lerPessoas(r).ana, { numero: "+5551900000001", contas: ["ca_1"], agirSemAprovacao: true });
  definirPermissoes(r, "ana", { papel: "colaborador", liberado: [lib("linear__list_issues", "leitura")] });
  assert.deepEqual(lerPessoas(r).ana, { numero: "+5551900000001", liberado: [lib("linear__list_issues", "leitura")], contas: ["ca_1"], agirSemAprovacao: true });
  definirPermissoes(r, "ana", { papel: "colaborador", contas: [], agirSemAprovacao: false });
  assert.deepEqual(lerPessoas(r).ana, { numero: "+5551900000001", contas: [] });
  assert.throws(() => definirPermissoes(r, "ana", { papel: "colaborador", agirSemAprovacao: 1 }), /agirSemAprovacao/);
  assert.throws(() => definirPermissoes(r, "ana", { papel: "colaborador", contas: ["x y"] }), /contas/);
  definirPermissoes(r, "chefe", { papel: "dono", contas: ["ca_1"], agirSemAprovacao: true });
  assert.deepEqual(lerPessoas(r).chefe, { dono: true });
});

// ---- Telegram por pessoa (peça 4) ----

test("definirTelegram grava, troca e tira o id, sem mexer no resto da pessoa", () => {
  const r = raiz();
  gravarPessoas(r, { dona: { dono: true, telegram: { id: 990000000001 } }, lu: { numero: "+5551900000002", liberado: [] } });
  definirTelegram(r, "lu", 990000000002);
  assert.deepEqual(lerPessoas(r).lu, { numero: "+5551900000002", liberado: [], telegram: { id: 990000000002 } });
  definirTelegram(r, "lu", 990000000004);
  assert.equal(lerPessoas(r).lu.telegram.id, 990000000004);
  definirTelegram(r, "lu", null);
  assert.deepEqual(lerPessoas(r).lu, { numero: "+5551900000002", liberado: [] });
});
test("definirTelegram recusa sem gravar: fora do cadastro, id torto, dono do bot, id repetido", () => {
  const r = raiz();
  gravarPessoas(r, { dona: { dono: true, telegram: { id: 990000000001 } }, jo: { telegram: { id: 990000000003 } }, lu: {} });
  const antes = readFileSync(arquivoPessoas(r), "utf8");
  assert.throws(() => definirTelegram(r, "ze", 990000000005), /não cadastrada/);
  for (const id of [0, -1, 1.5, "990000000002", 2 ** 53, NaN]) assert.throws(() => definirTelegram(r, "lu", id), /inválido/);
  assert.throws(() => definirTelegram(r, "dona", 990000000009), /dono do bot/);
  assert.throws(() => definirTelegram(r, "lu", 990000000003), /já é de jo/);
  assert.equal(readFileSync(arquivoPessoas(r), "utf8"), antes);
});
test("registro antigo com dois donos: ler continua valendo; gravar é recusado sem mexer no arquivo", () => {
  const r = raiz();
  const antigo = JSON.stringify({ dona: { dono: true, telegram: { id: 990000000001 } }, jo: { dono: true } });
  mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(arquivoPessoas(r), antigo);
  assert.deepEqual(Object.keys(lerPessoas(r)).filter((p) => lerPessoas(r)[p].dono === true), ["dona", "jo"]);
  assert.throws(() => definirTelegram(r, "jo", 990000000003), /Só pode haver um dono por instalação, e o registro teria 2 \(dona, jo\)/);
  assert.throws(() => gravarPessoas(r, { a: { dono: true }, b: { dono: true } }), /Só pode haver um dono/);
  assert.equal(readFileSync(arquivoPessoas(r), "utf8"), antigo);
});
test("CLI telegram: grava e tira; id torto sai com erro", () => {
  const r = raiz();
  gravarPessoas(r, { dona: { dono: true, telegram: { id: 990000000001 } }, lu: {} });
  assert.equal(cli(r, ["telegram", "lu", "990000000002"]).codigo, 0);
  assert.equal(lerPessoas(r).lu.telegram.id, 990000000002);
  assert.equal(cli(r, ["telegram", "lu", "--tirar"]).codigo, 0);
  assert.equal(lerPessoas(r).lu.telegram, undefined);
  assert.notEqual(cli(r, ["telegram", "lu", "@lu"]).codigo, 0);
});

// Peça 8: a cópia do SKILLS.md junta as skills do motor que estão ligadas.
const TABELA = "# SKILLS.md\n\n| Skill | Quando usar |\n|---|---|\n| `anotar` | anotar um fato |\n\nSkill nova: alguém pede, o dono aprova.\n";

test("peça 8: sem skill do motor, a cópia do SKILLS.md em tabela sai igual à do workspace (fixa)", () => {
  const r = raiz();
  writeFileSync(join(r, "SKILLS.md"), TABELA);
  adicionar(r, "ana");
  assert.equal(readFileSync(join(r, "privado", "ana", "SKILLS.md"), "utf8"), paraPerfil(TABELA, "ana"));
});

test("peça 8: entrevista ligada entra na cópia do SKILLS.md, sem mudar o do workspace", (t) => {
  const r = raiz();
  writeFileSync(join(r, "SKILLS.md"), TABELA);
  adicionar(r, "ana");
  const pasta = mkdtempSync(join(tmpdir(), "motor-skills-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  mkdirSync(join(pasta, "entrevista"), { recursive: true });
  writeFileSync(join(pasta, "entrevista", "SKILL.md"), "---\nname: entrevista\n---\n");
  usarSkillsDoMotor(r, pasta);
  mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ nome: "Teste", modulos: { entrevista: true } }));
  const antes = readFileSync(join(r, "SKILLS.md"), "utf8");
  sincronizar(r);
  const esperado = paraPerfil(TABELA.replace("fato |\n", 'fato |\n| `entrevista` | "quero ensinar uma tarefa" |\n'), "ana");
  assert.equal(readFileSync(join(r, "privado", "ana", "SKILLS.md"), "utf8"), esperado);
  assert.equal(readFileSync(join(r, "SKILLS.md"), "utf8"), antes);
});

const AGENTE = { nome: "Finanças", personagem: "financas", faz: "Cuida das contas.", instrucoes: "Nunca pague nada sem pedir.", modelo: "openclaw", contas: [] };

test("sincronizar cria a pasta de cada agente do dono, com as cópias e o AGENTE.md", () => {
  const r = raiz();
  registrar(r, { pessoa: "gustavo" });
  registrar(r, { pessoa: "ana" });
  definirPapel(r, "gustavo", "dono");
  criarAgente(r, AGENTE);
  sincronizar(r);
  const pasta = join(r, "privado", "gustavo", "agentes", "financas");
  assert.equal(readFileSync(join(pasta, "AGENTE.md"), "utf8"), "# Finanças\n\nCuida das contas.\n\n## Instruções\n\nNunca pague nada sem pedir.\n");
  assert.equal(readFileSync(join(pasta, "AGENTS.md"), "utf8"), "Você é Finanças, um agente da equipe. Leia AGENTE.md antes de cada tarefa.\n\n# AGENTS.md v1\n");
  assert.equal(readFileSync(join(pasta, "RULES.md"), "utf8"), "# RULES.md v1\n");
  assert.equal(readFileSync(join(r, "privado", "gustavo", "agentes", ".gitignore"), "utf8"), "*\n");
  assert.equal(existsSync(join(r, "privado", "ana", "agentes")), false);
  assert.equal(existsSync(join(r, "privado", "gustavo", "agentes", "revy")), false);
});

test("sincronizar remove a pasta do agente apagado, e só ela", () => {
  const r = raiz();
  registrar(r, { pessoa: "gustavo" });
  definirPapel(r, "gustavo", "dono");
  const { id } = criarAgente(r, AGENTE);
  sincronizar(r);
  mkdirSync(join(r, "privado", "gustavo", "agentes", "velho"), { recursive: true });
  writeFileSync(join(r, "privado", "gustavo", "agentes", "velho", "AGENTE.md"), "# Velho\n");
  mkdirSync(join(r, "privado", "gustavo", "agentes", "meu"), { recursive: true });
  writeFileSync(join(r, "privado", "gustavo", "agentes", "meu", "nota.md"), "do dono\n");
  apagarAgente(r, id);
  sincronizar(r);
  const base = join(r, "privado", "gustavo", "agentes");
  assert.equal(existsSync(join(base, id)), false);
  assert.equal(existsSync(join(base, "velho")), false);
  // pasta sem AGENTE.md não foi criada pela sincronização: fica
  assert.equal(readFileSync(join(base, "meu", "nota.md"), "utf8"), "do dono\n");
  assert.equal(existsSync(join(base, ".gitignore")), true);
  assert.equal(existsSync(join(r, "privado", "gustavo", "MEMORY.md")), true);
});

test("sincronizar cria as pastas dos agentes do colaborador, e acesso tirado ou pessoa fora do registro mantém a pasta", () => {
  const r = raiz();
  registrar(r, { pessoa: "gustavo" });
  registrar(r, { pessoa: "ana" });
  definirPapel(r, "gustavo", "dono");
  const { id } = criarAgente(r, AGENTE);
  definirAgentesDaPessoa(r, "ana", [id]);
  sincronizar(r);
  const pasta = join(r, "privado", "ana", "agentes", id);
  assert.equal(readFileSync(join(pasta, "AGENTE.md"), "utf8").startsWith("# Finanças"), true);
  assert.equal(existsSync(join(pasta, "AGENTS.md")), true);
  assert.equal(readFileSync(join(r, "privado", "ana", "agentes", ".gitignore"), "utf8"), "*\n");
  // acesso tirado: a pasta (histórico) fica
  definirAgentesDaPessoa(r, "ana", []);
  sincronizar(r);
  assert.equal(existsSync(join(pasta, "AGENTE.md")), true);
  // pessoa fora do registro: não é tocada
  mkdirSync(join(r, "privado", "zeca", "agentes", id), { recursive: true });
  writeFileSync(join(r, "privado", "zeca", "agentes", id, "AGENTE.md"), "# Velho\n");
  sincronizar(r);
  assert.equal(existsSync(join(r, "privado", "zeca", "agentes", id, "AGENTE.md")), true);
});

test("sincronizar gera o EQUIPE.md da Revy só com os agentes da pessoa, e o apaga sem agentes", () => {
  const r = raiz();
  registrar(r, { pessoa: "gustavo" });
  registrar(r, { pessoa: "ana" });
  registrar(r, { pessoa: "bia" });
  definirPapel(r, "gustavo", "dono");
  const { id } = criarAgente(r, AGENTE);
  criarAgente(r, { ...AGENTE, nome: "Vendas", personagem: "vendas", faz: "Cuida do funil." });
  definirAgentesDaPessoa(r, "ana", [id]);
  sincronizar(r);
  const equipe = readFileSync(join(r, "privado", "ana", "EQUIPE.md"), "utf8");
  assert.ok(equipe.includes('- Finanças (perguntar_ao_agente com agente "financas"): Cuida das contas.'));
  assert.ok(equipe.startsWith("# Sua equipe\n\nVocê é a Revy de ana."));
  assert.ok(equipe.includes('\n6. Quando a pessoa aprovar ("sim") um pedido que um agente fez, chame perguntar_ao_agente de novo com o mesmo pedido.\n'));
  assert.ok(!equipe.includes("Vendas"));
  assert.ok(readFileSync(join(r, "privado", "ana", "AGENTS.md"), "utf8").startsWith("Leia EQUIPE.md antes de responder.\n\n# AGENTS.md"));
  assert.ok(!readFileSync(join(r, "privado", "ana", "agentes", id, "AGENTS.md"), "utf8").includes("EQUIPE.md"));
  assert.equal(existsSync(join(r, "privado", "bia", "EQUIPE.md")), false);
  assert.ok(!readFileSync(join(r, "privado", "bia", "AGENTS.md"), "utf8").includes("EQUIPE.md"));
  definirAgentesDaPessoa(r, "ana", []);
  sincronizar(r);
  assert.equal(existsSync(join(r, "privado", "ana", "EQUIPE.md")), false);
  assert.ok(!readFileSync(join(r, "privado", "ana", "AGENTS.md"), "utf8").includes("EQUIPE.md"));
});

test("sincronizar remove a pasta do agente apagado também na área do colaborador", () => {
  const r = raiz();
  registrar(r, { pessoa: "gustavo" });
  registrar(r, { pessoa: "ana" });
  definirPapel(r, "gustavo", "dono");
  const { id } = criarAgente(r, AGENTE);
  definirAgentesDaPessoa(r, "ana", [id]);
  sincronizar(r);
  definirAgentesDaPessoa(r, "ana", []);
  apagarAgente(r, id);
  sincronizar(r);
  assert.equal(existsSync(join(r, "privado", "ana", "agentes", id)), false);
});

test("sincronizar com agentes.json quebrado ainda copia as pessoas, não mexe nas pastas dos agentes e lança no fim", () => {
  const r = raiz();
  registrar(r, { pessoa: "gustavo" });
  registrar(r, { pessoa: "ana" });
  definirPapel(r, "gustavo", "dono");
  const { id, arquivo } = criarAgente(r, AGENTE);
  sincronizar(r);
  writeFileSync(join(r, arquivo), "{quebrado");
  writeFileSync(join(r, "AGENTS.md"), "# AGENTS.md v2\n");
  assert.throws(() => sincronizar(r), /agentes.json/);
  assert.equal(readFileSync(join(r, "privado", "ana", "AGENTS.md"), "utf8"), "# AGENTS.md v2\n");
  assert.equal(readFileSync(join(r, "privado", "gustavo", "AGENTS.md"), "utf8"), "Leia EQUIPE.md antes de responder.\n\n# AGENTS.md v2\n");
  assert.equal(readFileSync(join(r, "privado", "gustavo", "agentes", id, "AGENTS.md"), "utf8").includes("v1"), true);
});

test("sincronizar com agentes.json quebrado mantém a linha do EQUIPE.md só se o arquivo existe", () => {
  const r = raiz();
  registrar(r, { pessoa: "gustavo" });
  registrar(r, { pessoa: "ana" });
  definirPapel(r, "gustavo", "dono");
  const { arquivo } = criarAgente(r, AGENTE);
  sincronizar(r);
  writeFileSync(join(r, arquivo), "{quebrado");
  assert.throws(() => sincronizar(r), /agentes.json/);
  assert.equal(existsSync(join(r, "privado", "gustavo", "EQUIPE.md")), true);
  assert.ok(readFileSync(join(r, "privado", "gustavo", "AGENTS.md"), "utf8").startsWith("Leia EQUIPE.md antes de responder.\n\n"));
  assert.equal(existsSync(join(r, "privado", "ana", "EQUIPE.md")), false);
  assert.ok(!readFileSync(join(r, "privado", "ana", "AGENTS.md"), "utf8").includes("EQUIPE.md"));
});

test("sincronizar com agentes.json quebrado lança sem apagar pasta de agente", () => {
  const r = raiz();
  registrar(r, { pessoa: "gustavo" });
  definirPapel(r, "gustavo", "dono");
  const { id, arquivo } = criarAgente(r, AGENTE);
  sincronizar(r);
  writeFileSync(join(r, arquivo), "{quebrado");
  assert.throws(() => sincronizar(r));
  assert.equal(existsSync(join(r, "privado", "gustavo", "agentes", id, "AGENTE.md")), true);
});

test("validarPermissoes: agentes é 'todos' ou lista de ids", () => {
  assert.throws(() => validarPermissoes({ ana: { agentes: "alguns" } }), /agentes/);
  assert.throws(() => validarPermissoes({ ana: { agentes: [1] } }), /agentes/);
  assert.throws(() => validarPermissoes({ ana: { agentes: ["Mau Id"] } }), /agentes/);
  assert.doesNotThrow(() => validarPermissoes({ ana: { agentes: "todos" }, bia: { agentes: ["financas"] }, cai: {} }));
});

test("agentesDaPessoa: ids sem a Revy, dono vê todos, sumido sai", () => {
  const agentes = { revy: {}, financas: {}, trabalho: {} };
  assert.deepEqual(agentesDaPessoa({ agentes: ["financas", "sumido", "revy"] }, agentes), ["financas"]);
  assert.deepEqual(agentesDaPessoa({ dono: true, agentes: ["financas"] }, agentes), ["financas", "trabalho"]);
  assert.deepEqual(agentesDaPessoa({ agentes: "todos" }, agentes), ["financas", "trabalho"]);
  assert.deepEqual(agentesDaPessoa({}, agentes), []);
});

test("definirAgentesDaPessoa grava só agentes que existem e sobrevive a outras mudanças", () => {
  const r = raiz();
  gravarPessoas(r, { gustavo: { dono: true }, ana: {} });
  const { id } = criarAgente(r, AGENTE);
  assert.deepEqual(definirAgentesDaPessoa(r, "ana", [id, "sumido", "revy"]), { agentes: [id] });
  assert.deepEqual(lerPessoas(r).ana, { agentes: [id] });
  definirPermissoes(r, "ana", { papel: "colaborador", desenvolvedor: true });
  definirPapel(r, "ana", "colaborador");
  assert.deepEqual(lerPessoas(r).ana, { desenvolvedor: true, agentes: [id] });
  assert.deepEqual(definirAgentesDaPessoa(r, "ana", "todos"), { desenvolvedor: true, agentes: "todos" });
  assert.deepEqual(definirAgentesDaPessoa(r, "ana", []), { desenvolvedor: true });
  assert.throws(() => definirAgentesDaPessoa(r, "gustavo", [id]), /O dono usa todos os agentes\./);
  assert.throws(() => definirAgentesDaPessoa(r, "zed", [id]), /pessoa não cadastrada/);
});

test("variavelDoToken: TS_TOKEN_ com a pessoa em maiúsculas e - virando _", () => {
  assert.equal(variavelDoToken("joao-pedro"), "TS_TOKEN_JOAO_PEDRO");
  assert.equal(variavelDoToken("ana"), "TS_TOKEN_ANA");
});

test("validarPermissoes confere timesheet { usuario, id, tokenId } e timesheetAcoes booleano", () => {
  const id = "11111111-2222-4333-8444-555555555555", tokenId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const ok = { usuario: "ana@x.com", id, tokenId };
  assert.doesNotThrow(() => validarPermissoes({ ana: { timesheet: ok, timesheetAcoes: true } }));
  assert.throws(() => validarPermissoes({ ana: { timesheet: { id, tokenId } } }), /timesheet/);
  assert.throws(() => validarPermissoes({ ana: { timesheet: { ...ok, id: "nao-e-uuid" } } }), /timesheet/);
  assert.throws(() => validarPermissoes({ ana: { timesheet: { ...ok, tokenId: "x" } } }), /timesheet/);
  assert.doesNotThrow(() => validarPermissoes({ ana: { timesheet: { usuario: "ana@x.com" } } }));
  assert.doesNotThrow(() => validarPermissoes({ ana: { timesheet: { usuario: "ana@x.com", id } } }));
  assert.throws(() => validarPermissoes({ ana: { timesheet: "ana@x.com" } }), /timesheet/);
  assert.throws(() => validarPermissoes({ ana: { timesheetAcoes: "sim" } }), /timesheetAcoes/);
});

test("sincronizar avisa no AGENTE.md quem não tem login no timesheet", () => {
  const r = raiz();
  registrar(r, { pessoa: "gustavo" });
  registrar(r, { pessoa: "bia" });
  definirPapel(r, "gustavo", "dono");
  const { id } = criarAgente(r, { ...AGENTE, contas: ["timesheet"] });
  definirAgentesDaPessoa(r, "bia", [id]);
  sincronizar(r);
  const texto = readFileSync(join(r, "privado", "bia", "agentes", id, "AGENTE.md"), "utf8");
  assert.ok(texto.includes('Se bia não tiver acesso ao timesheet, responda "Você ainda não tem login no timesheet. Peça ao gustavo."'));
});

test("remover tira a linha TS_TOKEN_<P> do .env e deixa as outras", () => {
  const r = mkdtempSync(join(tmpdir(), "rem-ts-"));
  try {
    mkdirSync(join(r, "config"), { recursive: true });
    writeFileSync(arquivoPessoas(r), JSON.stringify({ gustavo: { dono: true }, "ana-lu": { numero: "+5551900000001" } }));
    writeFileSync(join(r, ".env"), "# c\nA=1\nTS_TOKEN_ANA_LU=segredo\nTS_TOKEN_GUSTAVO=g\n");
    remover(r, { pessoa: "ana-lu" });
    assert.equal(readFileSync(join(r, ".env"), "utf8"), "# c\nA=1\nTS_TOKEN_GUSTAVO=g\n");
  } finally { rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
});

test("nomeDoDono: o nome do perfil do dono; sem campo, sem dono ou fora do formato", () => {
  const raiz = mkdtempSync(join(tmpdir(), "pessoa-nome-"));
  try {
    assert.equal(nomeDoDono(raiz), null);
    mkdirSync(dirname(arquivoPessoas(raiz)), { recursive: true });
    writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true, nome: " Ana Exemplo " }, bia: { nome: "Bia" } }));
    assert.equal(nomeDoDono(raiz), "Ana Exemplo");
    writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
    assert.equal(nomeDoDono(raiz), null);
    writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true, nome: "A\nB" } }));
    assert.equal(nomeDoDono(raiz), null);
  } finally { rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
  assert.throws(() => validarPermissoes({ ana: { nome: 7 } }), /nome/);
  assert.throws(() => validarPermissoes({ ana: { nome: "x".repeat(61) } }), /nome/);
  assert.doesNotThrow(() => validarPermissoes({ ana: { nome: "Ana Exemplo" } }));
});
