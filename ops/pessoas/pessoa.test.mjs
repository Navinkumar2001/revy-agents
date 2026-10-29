import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { COPIAS, juntarDiario, adicionar, cadastrar, ligar, conferirResposta, definirPermissoes, gravarPessoas, lerPessoas, paraPerfil, registrar, remover, sincronizar, textoDaResposta, validarPermissoes, ehDesenvolvedor } from "./pessoa.mjs";
import { arquivoCrons, arquivoPessoas } from "../comum/caminhos.mjs";

test("ehDesenvolvedor: só quem tem a marca booleana", () => {
  const r = mkdtempSync(join(tmpdir(), "dev-"));
  gravarPessoas(r, { ana: { desenvolvedor: true }, bia: {}, gustavo: { dono: true, desenvolvedor: true } });
  assert.deepEqual(["ana", "bia", "gustavo", "zed"].map((p) => ehDesenvolvedor(r, p)), [true, false, true, false]);
});

test("CLI define e retira papel de dono sem mudar token, número ou memória", () => {
  const r = raiz();
  const perfil = { numero: "+5551900000001", timesheet: { id: 7, tokenId: 9, usuario: "ana" } };
  gravarPessoas(r, { ana: perfil });
  const arq = join(r, "MEMORY.md");
  const antes = readFileSync(arq, "utf8");
  const rodar = (papel, pessoa = "ana") => spawnSync(process.execPath, [join(import.meta.dirname, "pessoa.mjs"), "papel", pessoa, papel, "--raiz", r], { encoding: "utf8" });
  assert.equal(rodar("dono").status, 0);
  assert.deepEqual(lerPessoas(r).ana, { ...perfil, dono: true });
  assert.equal(rodar("colaborador").status, 0);
  assert.deepEqual(lerPessoas(r).ana, perfil);
  assert.equal(rodar("admin").status, 1);
  assert.equal(rodar("dono", "bia").status, 1);
  assert.equal(readFileSync(arq, "utf8"), antes);
});

function raiz() {
  const r = mkdtempSync(join(tmpdir(), "pessoa-"));
  for (const nome of COPIAS) writeFileSync(join(r, nome), `# ${nome} v1\n`);
  writeFileSync(join(r, "MEMORY.md"), "# MEMORY.md da empresa\n");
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
  for (const nome of ["../fora", "Ana", "a/b", "_modelo", "", "ana.md"]) {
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

const FRASE_ANTIGA = "Em 9 out 2026 só `brain` e `area-privada` estão ligadas.";
const FRASE_NOVA = (pessoa) => `Estão ligadas \`brain\`, \`area-privada\` e \`timesheet\` (tools \`timesheet_${pessoa}__*\`).`;

function raizComTools() {
  const r = raiz();
  writeFileSync(join(r, "TOOLS.md"), `# TOOLS.md\n\n${FRASE_ANTIGA} Use \`brain__ler\`.\n`);
  return r;
}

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

test("paraPerfil troca os prefixos brain__ e timesheet__", () => {
  assert.equal(paraPerfil("`brain__ler` e `timesheet__listar`", "ana"), "`brain_ana__ler` e `timesheet_ana__listar`");
});

test("paraPerfil troca o servidor no id do tool_call", () => {
  assert.equal(paraPerfil("`mcp:brain:brain__ler` e `mcp:timesheet:timesheet__eu`", "ana"), "`mcp:brain_ana:brain_ana__ler` e `mcp:timesheet_ana:timesheet_ana__eu`");
});

test("quem tem timesheet no registro recebe o TOOLS.md com a frase nova e o prefixo dela", () => {
  const r = raizComTools();
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  gravarPessoas(r, { ana: { timesheet: { usuario: "ana@x.test", id: "1", tokenId: "2" } }, bia: {} });
  const ana = readFileSync(join(adicionar(r, "ana"), "TOOLS.md"), "utf8");
  assert.ok(ana.includes(FRASE_NOVA("ana")));
  assert.doesNotMatch(ana, /Em 9 out 2026/);
  assert.match(ana, /brain_ana__ler/);
  const bia = readFileSync(join(adicionar(r, "bia"), "TOOLS.md"), "utf8");
  assert.ok(bia.includes(FRASE_ANTIGA));
  assert.doesNotMatch(bia, /timesheet/);
});

test("sincronizar respeita o registro de quem tem timesheet", () => {
  const r = raizComTools();
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  gravarPessoas(r, { ana: { timesheet: { usuario: "ana@x.test", id: "1", tokenId: "2" } }, bia: {} });
  adicionar(r, "ana", { timesheet: false });
  adicionar(r, "bia", { timesheet: true });
  sincronizar(r);
  assert.ok(readFileSync(join(r, "privado", "ana", "TOOLS.md"), "utf8").includes(FRASE_NOVA("ana")));
  assert.ok(readFileSync(join(r, "privado", "bia", "TOOLS.md"), "utf8").includes(FRASE_ANTIGA));
});

test("com timesheet e sem a frase no TOOLS.md, copia o texto como está", () => {
  const r = raiz();
  writeFileSync(join(r, "TOOLS.md"), "# TOOLS.md sem a frase\n");
  adicionar(r, "ana", { timesheet: true });
  assert.equal(readFileSync(join(r, "privado", "ana", "TOOLS.md"), "utf8"), "# TOOLS.md sem a frase\n");
});

test("a opção timesheet vale mesmo sem registro", () => {
  const r = raizComTools();
  const com = readFileSync(join(adicionar(r, "ana", { timesheet: true }), "TOOLS.md"), "utf8");
  assert.ok(com.includes(FRASE_NOVA("ana")));
  const sem = readFileSync(join(adicionar(r, "bia"), "TOOLS.md"), "utf8");
  assert.ok(sem.includes(FRASE_ANTIGA));
});

// ---- cadastrar / remover, com um cliente de timesheet falso ----

// Token com cara de token, montado em pedaços para o arquivo não parecer guardar segredo.
const TOKEN_FAKE = "mcp_" + "c3d4".repeat(8);
const OUTRO_TOKEN_FAKE = "mcp_" + "e5f6".repeat(8);

function clienteFalso({ usuario = { id: 7, name: "João Pedro", email: "joao@x.test", role: "employee" }, quem, falharEmitir, tokenId = "tok-1" } = {}) {
  const revogados = [];
  const chamadas = [];
  return {
    revogados,
    chamadas,
    async acharUsuario(email) {
      chamadas.push(["acharUsuario", email]);
      return usuario;
    },
    async emitirToken(userId, label) {
      chamadas.push(["emitirToken", userId, label]);
      if (falharEmitir) throw new Error(falharEmitir);
      return { id: tokenId, token: TOKEN_FAKE };
    },
    async revogarToken(id) {
      chamadas.push(["revogarToken", id]);
      revogados.push(id);
    },
    async quemSouEu(token) {
      chamadas.push(["quemSouEu", token]);
      return quem ?? { id: usuario.id, nome: usuario.name, papel: usuario.role, cargo: null };
    },
  };
}

function raizCadastro() {
  const r = raizComTools();
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  return r;
}

const dados = (timesheet, extra = {}) => ({ pessoa: "joao-pedro", numero: "+5551900000003", usuario: "joao@x.test", timesheet, ...extra });

test("cadastrar: registro, .env, área privada com timesheet e retorno sem o token", async () => {
  const r = raizCadastro();
  const ts = clienteFalso();
  const saida = await cadastrar(r, dados(ts));

  assert.deepEqual(saida, { pessoa: "joao-pedro", numero: "+5551900000003", usuario: "joao@x.test", nome: "João Pedro", papel: "employee" });
  assert.ok(!JSON.stringify(saida).includes(TOKEN_FAKE));
  assert.deepEqual(lerPessoas(r)["joao-pedro"], { numero: "+5551900000003", timesheet: { usuario: "joao@x.test", id: 7, tokenId: "tok-1" } });
  assert.equal(readFileSync(join(r, ".env"), "utf8"), `TS_TOKEN_JOAO_PEDRO=${TOKEN_FAKE}\n`);
  const tools = readFileSync(join(r, "privado", "joao-pedro", "TOOLS.md"), "utf8");
  assert.ok(tools.includes(FRASE_NOVA("joao-pedro")));
  assert.ok(!readFileSync(arquivoPessoas(r), "utf8").includes(TOKEN_FAKE));
  assert.deepEqual(ts.chamadas.slice(0, 2), [["acharUsuario", "joao@x.test"], ["emitirToken", 7, "brain joao-pedro"]]);
});

test("ligar: quem já está no registro ganha o token e mantém número e papel", async () => {
  const r = raizCadastro();
  gravarPessoas(r, { "joao-pedro": { dono: true, numero: "+5551900000003" } });
  const ts = clienteFalso();
  await ligar(r, { pessoa: "joao-pedro", usuario: "joao@x.test", timesheet: ts });
  assert.deepEqual(lerPessoas(r)["joao-pedro"], { dono: true, numero: "+5551900000003", timesheet: { usuario: "joao@x.test", id: 7, tokenId: "tok-1" } });
  assert.equal(readFileSync(join(r, ".env"), "utf8"), `TS_TOKEN_JOAO_PEDRO=${TOKEN_FAKE}\n`);
  await assert.rejects(ligar(r, { pessoa: "joao-pedro", usuario: "joao@x.test", timesheet: ts }), /já tem timesheet/);
  await assert.rejects(ligar(r, { pessoa: "ninguem", usuario: "joao@x.test", timesheet: ts }), /não está cadastrada/);
});

test("cadastrar: id do token diferente do usuário esperado revoga o token e não deixa nada", async () => {
  const r = raizCadastro();
  const ts = clienteFalso({ quem: { id: 99, nome: "Outra", papel: "admin" } });
  await assert.rejects(cadastrar(r, dados(ts)), /o token ligado a \+5551900000003 não é de joao@x\.test/);
  assert.deepEqual(ts.revogados, ["tok-1"]);
  assert.deepEqual(lerPessoas(r), {});
  assert.equal(existsSync(join(r, ".env")), false);
  assert.equal(existsSync(join(r, "privado")), false);
});

test("cadastrar: compara o id como texto (7 e \"7\" são o mesmo usuário)", async () => {
  const r = raizCadastro();
  const ts = clienteFalso({ quem: { id: "7", nome: "João Pedro", papel: "employee" } });
  await cadastrar(r, dados(ts));
  assert.deepEqual(ts.revogados, []);
});

test("cadastrar: falha ao montar a área privada revoga o token e desfaz registro e .env", async () => {
  const r = raiz(); // `privado` como arquivo quebra a criação da área
  writeFileSync(join(r, "privado"), "");
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  gravarPessoas(r, { ana: { numero: "+5551900000001" } });
  writeFileSync(join(r, ".env"), "OUTRA=1\n");
  const ts = clienteFalso();
  await assert.rejects(cadastrar(r, dados(ts)), /ENOTDIR|EEXIST/);
  assert.deepEqual(ts.revogados, ["tok-1"]);
  assert.deepEqual(lerPessoas(r), { ana: { numero: "+5551900000001" } });
  assert.equal(readFileSync(join(r, ".env"), "utf8"), "OUTRA=1\n");
});

test("cadastrar: falha ao emitir não tenta revogar", async () => {
  const r = raizCadastro();
  const ts = clienteFalso({ falharEmitir: "timesheet respondeu 500" });
  await assert.rejects(cadastrar(r, dados(ts)), /500/);
  assert.deepEqual(ts.revogados, []);
});

test("cadastrar: revogar que falha não esconde o erro de verdade", async () => {
  const r = raizCadastro();
  const ts = clienteFalso({ quem: { id: 99, nome: "Outra", papel: "admin" } });
  ts.revogarToken = async () => {
    throw new Error("revogar caiu");
  };
  await assert.rejects(cadastrar(r, dados(ts)), /não é de joao@x\.test/);
});

test("cadastrar: revogar que falha ainda restaura .env e registro", async () => {
  const r = raizCadastro();
  writeFileSync(join(r, ".env"), "OUTRA=1\n");
  const ts = clienteFalso({ quem: { id: 99, nome: "Outra", papel: "admin" } });
  ts.revogarToken = async () => {
    throw new Error("revogar caiu");
  };
  await assert.rejects(cadastrar(r, dados(ts)), /não é de joao@x\.test/);
  assert.equal(readFileSync(join(r, ".env"), "utf8"), "OUTRA=1\n");
  assert.deepEqual(lerPessoas(r), {});
});

test("cadastrar: token com caractere fora do conjunto seguro é revogado, nada é gravado e o erro não o cita", async () => {
  const r = raizCadastro();
  const ruim = "mcp_" + "ab".repeat(4) + "$(x)";
  const ts = clienteFalso();
  ts.emitirToken = async () => ({ id: "tok-1", token: ruim });
  await assert.rejects(cadastrar(r, dados(ts)), (err) => {
    assert.match(err.message, /token/);
    assert.ok(!err.message.includes(ruim));
    return true;
  });
  assert.deepEqual(ts.revogados, ["tok-1"]);
  assert.equal(existsSync(join(r, ".env")), false);
  assert.deepEqual(lerPessoas(r), {});
});

test("cadastrar: pessoa repetida pede para remover antes, sem tocar no timesheet", async () => {
  const r = raizCadastro();
  gravarPessoas(r, { "joao-pedro": { numero: "+5551900000009" } });
  const ts = clienteFalso();
  await assert.rejects(cadastrar(r, dados(ts)), /joao-pedro já está cadastrada: remova antes/);
  assert.deepEqual(ts.chamadas, []);
});

test("cadastrar: número que já é de outra pessoa", async () => {
  const r = raizCadastro();
  gravarPessoas(r, { ana: { numero: "+5551900000003" } });
  const ts = clienteFalso();
  await assert.rejects(cadastrar(r, dados(ts)), /\+5551900000003 já é de ana/);
  assert.deepEqual(ts.chamadas, []);
});

test("cadastrar: número ou nome inválido para antes de falar com o timesheet", async () => {
  const r = raizCadastro();
  const ts = clienteFalso();
  for (const numero of ["5551900000003", "+0551900000003", "+55519", "+55abc", "", undefined]) {
    await assert.rejects(cadastrar(r, dados(ts, { numero })), /número inválido/, String(numero));
  }
  await assert.rejects(cadastrar(r, dados(ts, { pessoa: "../fora" })), /nome inválido/);
  assert.deepEqual(ts.chamadas, []);
});

test("cadastrar: .env preserva as outras linhas e troca a da mesma chave", async () => {
  const r = raizCadastro();
  writeFileSync(join(r, ".env"), `OPENCODE_API_KEY=abc\nTS_TOKEN_JOAO_PEDRO=${OUTRO_TOKEN_FAKE}\n\nTS_TOKEN_ANA=zzz\n`);
  await cadastrar(r, dados(clienteFalso()));
  assert.equal(readFileSync(join(r, ".env"), "utf8"), `OPENCODE_API_KEY=abc\nTS_TOKEN_JOAO_PEDRO=${TOKEN_FAKE}\n\nTS_TOKEN_ANA=zzz\n`);
});

test("cadastrar: .env sem quebra de linha no fim ganha a linha em cima de linha própria", async () => {
  const r = raizCadastro();
  writeFileSync(join(r, ".env"), "OPENCODE_API_KEY=abc");
  await cadastrar(r, dados(clienteFalso()));
  assert.equal(readFileSync(join(r, ".env"), "utf8"), `OPENCODE_API_KEY=abc\nTS_TOKEN_JOAO_PEDRO=${TOKEN_FAKE}\n`);
});

test("remover: revoga o token, limpa .env e registro e mantém a pasta", async () => {
  const r = raizCadastro();
  await cadastrar(r, dados(clienteFalso()));
  await cadastrar(r, { pessoa: "bia", numero: "+5551900000002", usuario: "bia@x.test", timesheet: clienteFalso({ usuario: { id: 8, name: "Bia", email: "bia@x.test", role: "employee" }, tokenId: "tok-2" }) });
  writeFileSync(join(r, "privado", "joao-pedro", "MEMORY.md"), "- 2026-10-09: histórico\n");

  const ts = clienteFalso();
  const saida = await remover(r, { pessoa: "joao-pedro", timesheet: ts });
  assert.deepEqual(saida, { pessoa: "joao-pedro", tokenRevogado: true, crons: [] });
  assert.deepEqual(ts.revogados, ["tok-1"]);
  assert.deepEqual(Object.keys(lerPessoas(r)), ["bia"]);
  const env = readFileSync(join(r, ".env"), "utf8");
  assert.doesNotMatch(env, /TS_TOKEN_JOAO_PEDRO/);
  assert.match(env, /TS_TOKEN_BIA=/);
  assert.equal(readFileSync(join(r, "privado", "joao-pedro", "MEMORY.md"), "utf8"), "- 2026-10-09: histórico\n");
});

test("remover: pessoa sem timesheet não revoga nada", async () => {
  const r = raizCadastro();
  gravarPessoas(r, { ana: { numero: "+5551900000001" } });
  const ts = clienteFalso();
  assert.deepEqual(await remover(r, { pessoa: "ana", timesheet: ts }), { pessoa: "ana", tokenRevogado: false, crons: [] });
  assert.deepEqual(ts.chamadas, []);
  assert.deepEqual(lerPessoas(r), {});
  assert.equal(existsSync(join(r, ".env")), false);
});

test("remover: quem não está no registro lança", async () => {
  const r = raizCadastro();
  await assert.rejects(remover(r, { pessoa: "ninguem", timesheet: clienteFalso() }), /ninguem não está cadastrada/);
});

test("remover: se a revogação falha, a pessoa continua no registro e no .env", async () => {
  const r = raizCadastro();
  await cadastrar(r, dados(clienteFalso()));
  const ts = clienteFalso();
  ts.revogarToken = async () => {
    throw new Error("timesheet respondeu 500");
  };
  await assert.rejects(remover(r, { pessoa: "joao-pedro", timesheet: ts }), /500/);
  assert.ok(lerPessoas(r)["joao-pedro"]);
  assert.match(readFileSync(join(r, ".env"), "utf8"), /TS_TOKEN_JOAO_PEDRO=/);
});

test("remover: 404 ao revogar vale como já revogado: limpa tudo e devolve tokenRevogado false", async () => {
  const r = raizCadastro();
  await cadastrar(r, dados(clienteFalso()));
  const ts = clienteFalso();
  ts.revogarToken = async () => {
    throw Object.assign(new Error("timesheet respondeu 404: Token não encontrado."), { status: 404 });
  };
  const saida = await remover(r, { pessoa: "joao-pedro", timesheet: ts });
  assert.deepEqual(saida, { pessoa: "joao-pedro", tokenRevogado: false, crons: [] });
  assert.deepEqual(lerPessoas(r), {});
  assert.equal(existsSync(join(r, ".env")), false);
});

test("conferirResposta acha o primeiro nome sem ligar para maiúscula nem acento", () => {
  assert.equal(conferirResposta("Você é o JOAO, do time.", "João Pedro"), true);
  assert.equal(conferirResposta("Seu nome é joão.", "Joao Pedro"), true);
  assert.equal(conferirResposta("Você é a Ana.", "Ana Souza"), true);
  assert.equal(conferirResposta("Você é a Beatriz.", "João Pedro"), false);
  assert.equal(conferirResposta("Comi uma banana", "Ana Souza"), false);
  assert.equal(conferirResposta("", "João Pedro"), false);
});

test("textoDaResposta prefere finalAssistantVisibleText e cai para a junção dos payloads", () => {
  assert.equal(textoDaResposta({ result: { meta: { finalAssistantVisibleText: "oi, João" }, payloads: [{ text: "x" }] } }), "oi, João");
  assert.equal(textoDaResposta({ result: { payloads: [{ text: "um" }, { text: "dois" }] } }), "um\ndois");
  assert.equal(textoDaResposta({}), "");
});

// ---- CLI: só os caminhos que não tocam a rede ----

const PESSOA_MJS = fileURLToPath(new URL("./pessoa.mjs", import.meta.url));

function cli(raizDir, args, env = {}) {
  const r = spawnSync(process.execPath, [PESSOA_MJS, ...args, "--raiz", raizDir], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });
  return { codigo: r.status, saida: r.stdout, erro: r.stderr };
}

test("CLI: adicionar sem opções registra a pessoa e cria a área privada, sem pedir TS_*", () => {
  const r = raiz();
  const { codigo } = cli(r, ["adicionar", "ana"]);
  assert.equal(codigo, 0);
  assert.ok(existsSync(join(r, "privado", "ana", "MEMORY.md")));
  assert.deepEqual(lerPessoas(r), { ana: {} });
});

test("CLI: remover pessoa sem timesheet não pede TS_* e só tira do registro", () => {
  const r = raiz();
  assert.equal(cli(r, ["adicionar", "ana"]).codigo, 0);
  const { codigo } = cli(r, ["remover", "ana"]);
  assert.equal(codigo, 0);
  assert.deepEqual(lerPessoas(r), {});
});

test("registrar: grava {} ou { numero } e cria a área privada, sem timesheet", () => {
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

test("remover: pessoa sem timesheet funciona sem cliente", async () => {
  const r = raiz();
  registrar(r, { pessoa: "ana" });
  assert.deepEqual(await remover(r, { pessoa: "ana" }), { pessoa: "ana", tokenRevogado: false, crons: [] });
  assert.deepEqual(lerPessoas(r), {});
});

test("CLI: adicionar com --numero e --usuario diz qual variável falta e sai com 1", () => {
  const r = raiz();
  const args = ["adicionar", "ana", "--numero", "+5551900000001", "--usuario", "ana@x.test"];
  assert.match(cli(r, args).erro, /TS_API_URL/);
  const so = { TS_API_URL: "http://localhost:1/api", TS_MCP_URL: "http://localhost:1/mcp", TS_ADMIN_EMAIL: "dona@x.test" };
  const faltaSenha = cli(r, args, so);
  assert.equal(faltaSenha.codigo, 1);
  assert.match(faltaSenha.erro, /TS_ADMIN_SENHA/);
  assert.deepEqual(lerPessoas(r), {});
});

test("CLI: as URLs podem vir do .env, mas email e senha de admin só do ambiente", () => {
  const r = raiz();
  writeFileSync(join(r, ".env"), "TS_API_URL=http://localhost:1/api\nTS_MCP_URL=http://localhost:1/mcp\nTS_ADMIN_EMAIL=dona@x.test\nTS_ADMIN_SENHA=nao-vale\n");
  const { codigo, erro } = cli(r, ["remover", "ana"]);
  assert.equal(codigo, 1);
  assert.match(erro, /TS_ADMIN_EMAIL/);
  assert.doesNotMatch(erro, /TS_API_URL|TS_MCP_URL/);
});

test("CLI: adicionar com --usuario sem --numero mostra o uso", () => {
  const r = raiz();
  const { codigo, erro } = cli(r, ["adicionar", "ana", "--usuario", "ana@x.test"]);
  assert.equal(codigo, 1);
  assert.match(erro, /uso:/);
});

test("CLI: sem comando mostra o uso e sai com 1", () => {
  const { codigo, erro } = cli(raiz(), []);
  assert.equal(codigo, 1);
  assert.match(erro, /uso:.*remover/);
});

test("remover: informa os crons aprovados da pessoa que continuam em config/crons.json", async () => {
  const r = raizCadastro();
  gravarPessoas(r, { ana: { numero: "+5551900000001" }, bia: { numero: "+5551900000002" } });
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  writeFileSync(arquivoCrons(r), JSON.stringify([{ id: "c1", pessoa: "ana" }, { id: "c2", pessoa: "bia" }, { id: "c3", pessoa: "ana" }]));
  const saida = await remover(r, { pessoa: "ana", timesheet: clienteFalso() });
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
  // O que é de outra pessoa ou do dono não se libera por exceção: pasta da empresa, timesheet e navegador.
  for (const tool of ["brain_bia__ler", "brain__ler", "timesheet_bia__lancar", "playwright__browser_click"]) assert.throws(ruim({ liberado: [lib(tool, "leitura")] }), /não se libera por exceção/, tool);
  assert.doesNotThrow(() => validarPermissoes({ ana: {}, bia: { liberado: [] } }));
});

test("lerPessoas com exceção inválida lança, para a config não sair com ela", () => {
  const r = mkdtempSync(join(tmpdir(), "pessoa-"));
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify({ ana: { liberado: [lib("composio__X", "tudo")] } }));
  assert.throws(() => lerPessoas(r), /ana: modo/);
});

test("definirPermissoes troca papel, marca e exceções sem mexer em número nem timesheet", () => {
  const r = mkdtempSync(join(tmpdir(), "pessoa-"));
  const perfil = { numero: "+5551900000001", timesheet: { id: 7, tokenId: 9, usuario: "ana" } };
  gravarPessoas(r, { ana: perfil, gustavo: { dono: true } });
  definirPermissoes(r, "ana", { papel: "colaborador", desenvolvedor: true, liberado: [lib("composio__GMAIL_SEND_EMAIL", "escrita", "2026-12-31")] });
  assert.deepEqual(lerPessoas(r).ana, { ...perfil, desenvolvedor: true, liberado: [lib("composio__GMAIL_SEND_EMAIL", "escrita", "2026-12-31")] });
  // Sem marca e sem exceção, as chaves somem: o arquivo fica como estava antes da fase 6.
  definirPermissoes(r, "ana", { papel: "dono", desenvolvedor: false, liberado: [] });
  assert.deepEqual(lerPessoas(r).ana, { ...perfil, dono: true });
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
