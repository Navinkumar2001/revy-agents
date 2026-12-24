import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  FaltaIdentidade, copiarModelo, donoDaInstalacao, exigirMesmoWorkspace, garantirGit, gravarInstalacao, identidadeDoGit, prepararEnv, primeiroCommit, registrarDono,
} from "./instalar-workspace.mjs";
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";
import { arquivoDaInstalacao, raizDoMotor } from "../comum/raizes.mjs";
import { COMO_TER_NOMES_PROPRIOS } from "./instalar-workspace.mjs";
import { acharBash } from "./servico.mjs";
import { lint } from "../skills/lint.mjs";

const CLIENTE_DA_SPEC = {
  nome: "Revy",
  idioma: "en",
  fuso: null,
  local: true,
  perfil: "revy",
  prefixoUnits: "revy-",
  rotuloMac: "dev.revy.",
  projetoBanco: "revy-banco",
  pastaDados: ".local/share/revy",
  canalMotor: "estavel",
  terminal: false,
  ocultar: ["tela", "whatsapp", "telegram"],
  esteira: { donosMain: [], orgsBarradas: [], qaBarrado: [] },
  modulos: { pessoas: true, memoriaProjetos: true, entrevista: true, promocaoMemoria: true, contasClaude: true, desenvolvedor: true, rotinas: true, telegramAgentes: true },
};
const IDENTIDADE = { nome: "José da Silva", email: "jose@exemplo.com" };

// Pasta temporária apagada no fim do teste.
function temporaria(t, prefixo = "instalar-ws-") {
  const pasta = mkdtempSync(join(tmpdir(), prefixo));
  t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  return pasta;
}

// git de verdade, sem a config global nem a do sistema desta máquina.
function gitIsolado(t) {
  const global = join(temporaria(t, "instalar-gitconfig-"), "gitconfig");
  writeFileSync(global, "");
  return (args, { cwd, env } = {}) => spawnSync("git", args, {
    cwd, encoding: "utf8",
    env: { ...(env ?? process.env), GIT_CONFIG_GLOBAL: global, GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" },
  });
}

const naoPergunta = () => { throw new Error("não devia perguntar"); };

test("o modelo cria o workspace: cliente.json igual ao da spec, nenhum privado/, .gitignore com segredos e cópias geradas", (t) => {
  const ws = temporaria(t);
  const criados = copiarModelo(ws);
  assert.deepEqual(JSON.parse(readFileSync(join(ws, "config", "cliente.json"), "utf8")), CLIENTE_DA_SPEC);
  assert.ok(criados.includes("config/cliente.json"));
  assert.ok(criados.includes(".gitignore"));
  assert.ok(!criados.includes("gitignore"));
  assert.ok(!existsSync(join(ws, "gitignore")));
  assert.ok(!existsSync(join(ws, "privado")));
  const ignorado = readFileSync(join(ws, ".gitignore"), "utf8").split(/\r?\n/);
  for (const linha of [".env", "estado/", "node_modules", "privado/*/AGENTS.md", "privado/*/EQUIPE.md", "privado/*/.openclaw/"]) assert.ok(ignorado.includes(linha), linha);
  assert.deepEqual(JSON.parse(readFileSync(join(ws, "config", "pessoas.json"), "utf8")), {});
  assert.equal(readFileSync(join(ws, "CLAUDE.md"), "utf8").trim(), "Read @AGENTS.md before anything else.");
});

test("os textos do workspace saem no idioma da instalação, e o inglês cobre todo arquivo de texto do modelo", (t) => {
  const pt = temporaria(t), en = temporaria(t), antigo = temporaria(t);
  copiarModelo(pt, { pedido: "pt" });
  copiarModelo(en, { pedido: "xx" });
  assert.match(readFileSync(join(pt, "SOUL.md"), "utf8"), /Português do Brasil/);
  assert.equal(JSON.parse(readFileSync(join(pt, "config", "cliente.json"), "utf8")).idioma, "pt");
  assert.equal(JSON.parse(readFileSync(join(en, "config", "cliente.json"), "utf8")).idioma, "en");
  for (const f of ["AGENTS.md", "CLAUDE.md", "IDENTITY.md", "RULES.md", "SKILLS.md", "SOUL.md", "TOOLS.md", "USER.md", "WORKSPACE.md", "Archives/_indice.md", "Projects/_indice.md", "Resources/_indice.md", "Spaces/_indice.md"]) {
    assert.notEqual(readFileSync(join(en, f), "utf8"), readFileSync(join(pt, f), "utf8"), f);
  }
  // Workspace de antes da escolha de idioma: o que faltar volta em português, seja qual for o REVY_IDIOMA.
  mkdirSync(join(antigo, "config"));
  writeFileSync(join(antigo, "config", "cliente.json"), '{ "nome": "Outra" }\n');
  copiarModelo(antigo, { pedido: "en" });
  assert.match(readFileSync(join(antigo, "SOUL.md"), "utf8"), /Português do Brasil/);
});

test("rodar de novo não sobrescreve: arquivo editado e cliente.json semeado ficam", (t) => {
  const ws = temporaria(t);
  copiarModelo(ws);
  writeFileSync(join(ws, "SOUL.md"), "# SOUL.md\n\neditado\n");
  writeFileSync(join(ws, "config", "cliente.json"), '{ "nome": "Outra" }\n');
  rmSync(join(ws, "USER.md"));
  assert.deepEqual(copiarModelo(ws), ["USER.md"]);
  assert.equal(readFileSync(join(ws, "SOUL.md"), "utf8"), "# SOUL.md\n\neditado\n");
  assert.equal(readFileSync(join(ws, "config", "cliente.json"), "utf8"), '{ "nome": "Outra" }\n');
});

test(".gitignore que já existe ganha só as linhas que faltam", (t) => {
  const ws = temporaria(t);
  writeFileSync(join(ws, ".gitignore"), "meu-lixo/\n.env");
  assert.ok(!copiarModelo(ws).includes(".gitignore"));
  const linhas = readFileSync(join(ws, ".gitignore"), "utf8").split("\n");
  assert.equal(linhas[0], "meu-lixo/");
  assert.equal(linhas.filter((l) => l === ".env").length, 1);
  assert.ok(linhas.includes("privado/*/AGENTS.md"));
  const depois = readFileSync(join(ws, ".gitignore"), "utf8");
  copiarModelo(ws);
  assert.equal(readFileSync(join(ws, ".gitignore"), "utf8"), depois);
});

test(".gitignore com CRLF ganha as linhas que faltam também em CRLF", (t) => {
  const ws = temporaria(t);
  writeFileSync(join(ws, ".gitignore"), "meu-lixo/\r\n.env\r\n");
  copiarModelo(ws);
  const texto = readFileSync(join(ws, ".gitignore"), "utf8");
  assert.ok(texto.includes("privado/*/AGENTS.md"));
  assert.equal(texto.replace(/\r\n/g, "").includes("\n"), false);
});

test(".env mínimo: só os nomes da spec, segredos em hex, portas livres; o que existe não muda", async (t) => {
  const ws = temporaria(t);
  const ocupadas = new Set([18800, 8787, 5434]);
  const r = await prepararEnv(ws, { livre: async (p) => !ocupadas.has(p) });
  assert.deepEqual(Object.keys(lerVariaveis(ws)).sort(), ["BRAIN_DB_PORTA", "BRAIN_DB_SENHA", "BRAIN_DB_URL", "BRAIN_GATEWAY_PORTA", "OPENCLAW_GATEWAY_TOKEN", "PAINEL_PORT"]);
  assert.deepEqual(r.gerados, ["OPENCLAW_GATEWAY_TOKEN", "BRAIN_DB_SENHA", "BRAIN_DB_URL", "BRAIN_DB_PORTA", "BRAIN_GATEWAY_PORTA", "PAINEL_PORT"]);
  assert.deepEqual(r.portas, { gateway: 18801, painel: 8788, banco: 5435 });
  const v = lerVariaveis(ws);
  assert.match(v.OPENCLAW_GATEWAY_TOKEN, /^[0-9a-f]{64}$/);
  assert.match(v.BRAIN_DB_SENHA, /^[0-9a-f]{48}$/);
  assert.equal(v.BRAIN_DB_URL, `postgres://brain:${v.BRAIN_DB_SENHA}@127.0.0.1:5435/brain`);
  assert.deepEqual([v.BRAIN_GATEWAY_PORTA, v.PAINEL_PORT, v.BRAIN_DB_PORTA], ["18801", "8788", "5435"]);
  const antes = readFileSync(join(ws, ".env"), "utf8");
  const deNovo = await prepararEnv(ws, { livre: async () => true });
  assert.deepEqual(deNovo.gerados, []);
  assert.deepEqual(deNovo.portas, { gateway: 18801, painel: 8788, banco: 5435 });
  assert.equal(readFileSync(join(ws, ".env"), "utf8"), antes);
});

const AVISO_BANCO = "BRAIN_DB_SENHA e BRAIN_DB_URL não batem; confira o .env";
const AVISO_PORTA = "BRAIN_DB_PORTA e BRAIN_DB_URL não batem; confira o .env";
// aleatorio que conta as chamadas: a senha do banco nunca pode sair dele quando já existe na URL ou no .env
function contador() {
  const tamanhos = [];
  return { tamanhos, aleatorio: (n) => { tamanhos.push(n); return Buffer.alloc(n, 0xab); } };
}

test("senha do banco: só a URL existe, a senha sai dela, decodificada, sem gerar outra", async (t) => {
  const ws = temporaria(t);
  writeFileSync(join(ws, ".env"), "BRAIN_DB_URL=postgres://brain:abc%40123@127.0.0.1:5999/brain\n");
  const { tamanhos, aleatorio } = contador();
  const r = await prepararEnv(ws, { livre: async () => true, aleatorio });
  assert.equal(lerVariaveis(ws).BRAIN_DB_SENHA, "abc@123");
  assert.equal(lerVariaveis(ws).BRAIN_DB_URL, "postgres://brain:abc%40123@127.0.0.1:5999/brain");
  assert.deepEqual(tamanhos, [32]);
  assert.ok(r.gerados.includes("BRAIN_DB_SENHA"));
  assert.ok(!r.gerados.includes("BRAIN_DB_URL"));
  assert.equal(lerVariaveis(ws).BRAIN_DB_PORTA, "5999");
  assert.ok(r.gerados.includes("BRAIN_DB_PORTA"));
  assert.equal(r.portas.banco, 5999);
  assert.deepEqual(r.avisos, []);
});

test("porta do banco: a URL sem porta vale 5432, sem sortear porta livre", async (t) => {
  const ws = temporaria(t);
  writeFileSync(join(ws, ".env"), "BRAIN_DB_URL=postgres://brain:abc@127.0.0.1/brain\nBRAIN_GATEWAY_PORTA=18800\nPAINEL_PORT=8787\n");
  const r = await prepararEnv(ws, { livre: async () => { throw new Error("não devia procurar porta"); } });
  assert.equal(lerVariaveis(ws).BRAIN_DB_PORTA, "5432");
  assert.equal(r.portas.banco, 5432);
});

test("porta do banco: só a porta existe, a URL sai dela; porta e URL diferentes dão aviso sem valores", async (t) => {
  const ws = temporaria(t);
  writeFileSync(join(ws, ".env"), "BRAIN_DB_SENHA=cafe01\nBRAIN_DB_PORTA=5999\n");
  const r = await prepararEnv(ws, { livre: async () => true });
  assert.equal(lerVariaveis(ws).BRAIN_DB_URL, "postgres://brain:cafe01@127.0.0.1:5999/brain");
  assert.equal(r.portas.banco, 5999);

  const dif = temporaria(t);
  const env = "BRAIN_DB_SENHA=cafe01\nBRAIN_DB_URL=postgres://brain:cafe01@127.0.0.1:5999/brain\nBRAIN_DB_PORTA=5434\n";
  writeFileSync(join(dif, ".env"), env);
  const d = await prepararEnv(dif, { livre: async () => true });
  assert.deepEqual(d.avisos, [AVISO_PORTA]);
  assert.ok(readFileSync(join(dif, ".env"), "utf8").includes(env));
  assert.ok(!d.gerados.includes("BRAIN_DB_PORTA") && !d.gerados.includes("BRAIN_DB_URL"));
  assert.ok(!JSON.stringify(d.avisos).match(/5999|5434/));

  const igual = temporaria(t);
  writeFileSync(join(igual, ".env"), "BRAIN_DB_SENHA=cafe01\nBRAIN_DB_URL=postgres://brain:cafe01@127.0.0.1:5999/brain\nBRAIN_DB_PORTA=5999\n");
  assert.deepEqual((await prepararEnv(igual, { livre: async () => true })).avisos, []);
});

test("senha do banco: a senha da URL que não é segura para o source vira aviso e não é escrita", async (t) => {
  for (const senha of ["a%24b", "a%20b", "a%27b", "a%3Bb", "a%0Ab"]) {
    const ws = temporaria(t);
    writeFileSync(join(ws, ".env"), `BRAIN_DB_URL=postgres://brain:${senha}@127.0.0.1:5999/brain\n`);
    const r = await prepararEnv(ws, { livre: async () => true });
    assert.equal(lerVariaveis(ws).BRAIN_DB_SENHA, undefined, senha);
    assert.deepEqual(r.avisos, [AVISO_BANCO], senha);
  }
});

test("porta do banco: valor não numérico no .env conta como ausente", async (t) => {
  const ws = temporaria(t);
  writeFileSync(join(ws, ".env"), "BRAIN_DB_SENHA=cafe01\nBRAIN_DB_PORTA=abc\n");
  const r = await prepararEnv(ws, { livre: async () => true });
  assert.ok(Number.isInteger(r.portas.banco));
  assert.match(lerVariaveis(ws).BRAIN_DB_URL, /:\d+\/brain$/);
});

test("banco: URL inválida não escreve nada do banco e dá um aviso só", async (t) => {
  const ws = temporaria(t);
  writeFileSync(join(ws, ".env"), "BRAIN_DB_URL=isso nao e url\n");
  const r = await prepararEnv(ws, { livre: async () => true });
  assert.equal(lerVariaveis(ws).BRAIN_DB_URL, "isso nao e url");
  assert.equal(lerVariaveis(ws).BRAIN_DB_SENHA, undefined);
  assert.deepEqual(r.avisos, [AVISO_BANCO]);
});

test("senha do banco: só a senha existe, a URL sai dela", async (t) => {
  const ws = temporaria(t);
  writeFileSync(join(ws, ".env"), "BRAIN_DB_SENHA=cafe01\n");
  const { tamanhos, aleatorio } = contador();
  const r = await prepararEnv(ws, { livre: async () => true, aleatorio });
  assert.equal(lerVariaveis(ws).BRAIN_DB_SENHA, "cafe01");
  assert.equal(lerVariaveis(ws).BRAIN_DB_URL, `postgres://brain:cafe01@127.0.0.1:${r.portas.banco}/brain`);
  assert.deepEqual(tamanhos, [32]);
  assert.ok(r.gerados.includes("BRAIN_DB_URL"));
  assert.ok(!r.gerados.includes("BRAIN_DB_SENHA"));
  assert.deepEqual(r.avisos, []);
});

test("senha do banco: as duas existem e não batem, nada muda e volta o aviso sem valor nenhum", async (t) => {
  const ws = temporaria(t);
  writeFileSync(join(ws, ".env"), "BRAIN_DB_SENHA=cafe01\nBRAIN_DB_URL=postgres://brain:beef02@127.0.0.1:5999/brain\n");
  const r = await prepararEnv(ws, { livre: async () => true });
  const v = lerVariaveis(ws);
  assert.equal(v.BRAIN_DB_SENHA, "cafe01");
  assert.equal(v.BRAIN_DB_URL, "postgres://brain:beef02@127.0.0.1:5999/brain");
  assert.deepEqual(r.avisos, [AVISO_BANCO]);
  assert.ok(!r.gerados.includes("BRAIN_DB_SENHA") && !r.gerados.includes("BRAIN_DB_URL"));
  assert.ok(!JSON.stringify(r).includes("cafe01") && !JSON.stringify(r).includes("beef02"));

  const igual = temporaria(t);
  writeFileSync(join(igual, ".env"), "BRAIN_DB_SENHA=cafe01\nBRAIN_DB_URL=postgres://brain:cafe01@127.0.0.1:5999/brain\n");
  assert.deepEqual((await prepararEnv(igual, { livre: async () => true })).avisos, []);
});

test("o .env gerado passa pelo source do bash com set -euo pipefail", { skip: !acharBash() && "sem Git Bash" }, async (t) => {
  const ws = temporaria(t);
  await prepararEnv(ws, { livre: async () => true });
  const r = spawnSync(acharBash(), ["-c", 'set -euo pipefail; . "$1"', "bash", join(ws, ".env").split("\\").join("/")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("dono: --dono ou o nome do git em slug; vazio vira dono (R3)", () => {
  assert.equal(donoDaInstalacao({ nomeGit: "José da Silva" }), "jose-da-silva");
  assert.equal(donoDaInstalacao({ dono: "Ana Maria", nomeGit: "x" }), "ana-maria");
  for (const nomeGit of ["", "123", undefined]) assert.equal(donoDaInstalacao({ nomeGit }), "dono");
});

test("registrarDono cria como o painel: registro com dono, área privada com as cópias; outro dono é recusado", (t) => {
  const ws = temporaria(t);
  copiarModelo(ws);
  assert.equal(registrarDono(ws, "jose-da-silva"), "jose-da-silva");
  assert.equal(lerPessoas(ws)["jose-da-silva"].dono, true);
  assert.ok(existsSync(join(ws, "privado", "jose-da-silva", "AGENTS.md")));
  assert.ok(existsSync(join(ws, "privado", "jose-da-silva", "MEMORY.md")));
  const registro = readFileSync(join(ws, "config", "pessoas.json"), "utf8");
  assert.equal(registrarDono(ws, "jose-da-silva"), "jose-da-silva");
  assert.equal(readFileSync(join(ws, "config", "pessoas.json"), "utf8"), registro);
  assert.throws(() => registrarDono(ws, "outro"), /já tem dono \(jose-da-silva\)/);
  assert.deepEqual(Object.keys(lerPessoas(ws)), ["jose-da-silva"]);
});

test("primeiro commit leva o workspace e deixa .env, estado/ e as cópias de privado/ de fora", async (t) => {
  const ws = temporaria(t);
  const git = gitIsolado(t);
  copiarModelo(ws);
  assert.equal(garantirGit(ws, { git }), true);
  assert.equal(garantirGit(ws, { git }), false);
  registrarDono(ws, "jose-da-silva");
  await prepararEnv(ws, { livre: async () => true });
  mkdirSync(join(ws, "estado"));
  writeFileSync(join(ws, "estado", "log.txt"), "x");
  assert.equal(primeiroCommit(ws, { git, identidade: IDENTIDADE }), true);
  const arquivos = git(["ls-files"], { cwd: ws }).stdout.split("\n");
  for (const f of ["config/cliente.json", "config/pessoas.json", ".gitignore", "AGENTS.md", "privado/jose-da-silva/MEMORY.md"]) assert.ok(arquivos.includes(f), f);
  for (const f of [".env", "privado/jose-da-silva/AGENTS.md", "privado/jose-da-silva/SOUL.md"]) assert.ok(!arquivos.includes(f), f);
  assert.ok(!arquivos.some((f) => f.startsWith("estado/")));
  assert.equal(git(["log", "-1", "--format=%an <%ae>|%cn <%ce>|%s"], { cwd: ws }).stdout.trim(), "José da Silva <jose@exemplo.com>|José da Silva <jose@exemplo.com>|Create the workspace");
  assert.equal(primeiroCommit(ws, { git, identidade: IDENTIDADE }), false);
  assert.equal(git(["rev-list", "--count", "HEAD"], { cwd: ws }).stdout.trim(), "1");
});

test("identidade: do git config; vazio e sem terminal para com a frase, sem esperar", async (t) => {
  const ws = temporaria(t);
  const git = gitIsolado(t);
  garantirGit(ws, { git });
  await assert.rejects(identidadeDoGit(ws, { git, perguntar: naoPergunta, terminal: false }), (e) => {
    assert.ok(e instanceof FaltaIdentidade);
    assert.equal(e.message, 'falta nome e e-mail do git: rode git config --global user.name "Seu Nome" e git config --global user.email voce@exemplo.com e rode o instalar de novo');
    return true;
  });
  assert.ok(!existsSync(join(ws, "config", "identidade-git.json")));

  git(["config", "user.name", "José da Silva"], { cwd: ws });
  git(["config", "user.email", "jose@exemplo.com"], { cwd: ws });
  assert.deepEqual(await identidadeDoGit(ws, { git, perguntar: naoPergunta, terminal: false }), IDENTIDADE);
  assert.deepEqual(JSON.parse(readFileSync(join(ws, "config", "identidade-git.json"), "utf8")), { padrao: IDENTIDADE, repos: {} });

  // arquivo válido vale sem olhar o git
  const semGit = () => { throw new Error("não devia chamar o git"); };
  assert.deepEqual(await identidadeDoGit(ws, { git: semGit, perguntar: naoPergunta, terminal: false }), IDENTIDADE);
});

test("identidade: vazio com terminal pergunta o que falta e grava", async (t) => {
  const ws = temporaria(t);
  const git = gitIsolado(t);
  garantirGit(ws, { git });
  git(["config", "user.name", "Ana Maria"], { cwd: ws });
  const perguntas = [];
  const perguntar = async (texto) => { perguntas.push(texto); return " ana@exemplo.com "; };
  assert.deepEqual(await identidadeDoGit(ws, { git, perguntar, terminal: true }), { nome: "Ana Maria", email: "ana@exemplo.com" });
  assert.equal(perguntas.length, 1);
  assert.match(perguntas[0], /e-mail/);
  assert.deepEqual(JSON.parse(readFileSync(join(ws, "config", "identidade-git.json"), "utf8")), { padrao: { nome: "Ana Maria", email: "ana@exemplo.com" }, repos: {} });
});

test("instalacao.json grava o workspace, o dono e os nomes escritos no cliente.json; outro workspace no mesmo motor é recusado", (t) => {
  const motor = temporaria(t, "instalar-motor-");
  const ws = temporaria(t);
  gravarInstalacao(motor, { workspace: ws, dono: "jose-da-silva" });
  assert.deepEqual(JSON.parse(readFileSync(arquivoDaInstalacao(motor), "utf8")), { workspace: ws, dono: "jose-da-silva" });
  mkdirSync(join(ws, "config"), { recursive: true });
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ local: true, perfil: "jose", prefixoUnits: "jose-", rotuloMac: "NÃO VALE" }));
  gravarInstalacao(motor, { workspace: ws, dono: "jose-da-silva" });
  assert.deepEqual(JSON.parse(readFileSync(arquivoDaInstalacao(motor), "utf8")), { workspace: ws, dono: "jose-da-silva", local: true, perfil: "jose", prefixoUnits: "jose-" });
  // A marca de uma atualização cortada continua; as de uma desinstalação, não: o instalar põe tudo de volta.
  const arquivo = arquivoDaInstalacao(motor);
  writeFileSync(arquivo, JSON.stringify({ ...JSON.parse(readFileSync(arquivo, "utf8")), atualizando: true, apagando: true, desinstalado: true }));
  gravarInstalacao(motor, { workspace: ws, dono: "jose-da-silva" });
  assert.deepEqual(JSON.parse(readFileSync(arquivo, "utf8")), { workspace: ws, dono: "jose-da-silva", local: true, perfil: "jose", prefixoUnits: "jose-", atualizando: true });
  gravarInstalacao(motor, { workspace: ws, dono: "jose-da-silva" });
  const outro = temporaria(t);
  assert.throws(() => gravarInstalacao(motor, { workspace: outro, dono: "jose-da-silva" }), (e) => {
    assert.equal(e.message, `este motor já instala ${ws}. Para trocar, rode node ops/operacao/instalar.mjs --desinstalar --apagar-dados, que apaga esse workspace e o banco dele; ou use outra cópia do motor, com nomes próprios no workspace dela: ${COMO_TER_NOMES_PROPRIOS}`);
    return true;
  });
  assert.ok(!existsSync(arquivoDaInstalacao(motor) + ".tmp"));
  // A pasta mudou de lugar: pôr de volta vem antes de apagar o banco dela.
  rmSync(ws, { recursive: true, maxRetries: 9, retryDelay: 50 });
  assert.throws(() => exigirMesmoWorkspace(motor, outro), (e) => {
    assert.equal(e.message, `este motor já instala ${ws}, que não está mais lá. Se você mudou a pasta de lugar, ponha de volta ali e rode de novo sem --workspace; para instalar em outra, use outra cópia do motor, com nomes próprios no workspace dela: ${COMO_TER_NOMES_PROPRIOS}`);
    return true;
  });
});

test("o conselho de nomes próprios traz o cliente.json inteiro do modelo, com local: true, para a instalação seguir local", () => {
  assert.equal(COMO_TER_NOMES_PROPRIOS, 'grave no config/cliente.json dele {"nome":"Ana","idioma":"en","fuso":null,"local":true,"perfil":"ana","prefixoUnits":"ana-","rotuloMac":"dev.ana.","projetoBanco":"ana-banco","pastaDados":".local/share/ana","canalMotor":"estavel","terminal":false,"ocultar":["tela","whatsapp","telegram"],"esteira":{"donosMain":[],"orgsBarradas":[],"qaBarrado":[]},"modulos":{"pessoas":true,"memoriaProjetos":true,"entrevista":true,"promocaoMemoria":true,"contasClaude":true,"desenvolvedor":true,"rotinas":true,"telegramAgentes":true}}, trocando "ana" por um nome só seu');
});

test("mesmo workspace com outra caixa: no Windows é o mesmo, no Linux é outro", (t) => {
  const motor = temporaria(t, "instalar-motor-");
  const ws = temporaria(t, "Instalar-Caixa-");
  gravarInstalacao(motor, { workspace: ws, dono: "ana" });
  const outraCaixa = ws.toLowerCase();
  assert.notEqual(outraCaixa, ws);
  assert.doesNotThrow(() => exigirMesmoWorkspace(motor, outraCaixa, { plataforma: "win32" }));
  assert.throws(() => exigirMesmoWorkspace(motor, outraCaixa, { plataforma: "linux" }), /este motor já instala/);
  assert.throws(() => exigirMesmoWorkspace(motor, `${ws}-2`, { plataforma: "win32" }), /este motor já instala/);
});

test("primeiro commit: sem assinatura e com prazo, mesmo com commit.gpgsign ligado na pessoa", (t) => {
  const ws = temporaria(t);
  const isolado = gitIsolado(t);
  copiarModelo(ws);
  garantirGit(ws, { git: isolado });
  isolado(["config", "commit.gpgsign", "true"], { cwd: ws });
  isolado(["config", "gpg.program", "gpg-que-nao-existe"], { cwd: ws });
  const chamadas = [];
  const git = (args, opcoes) => { chamadas.push([args, opcoes]); return isolado(args, opcoes); };
  assert.equal(primeiroCommit(ws, { git, identidade: IDENTIDADE }), true);
  const [args, { timeout }] = chamadas.at(-1);
  assert.deepEqual(args, ["-c", "commit.gpgsign=false", "commit", "-q", "-m", "Create the workspace"]);
  assert.equal(timeout, 60_000);
});

test("primeiro commit que estoura o prazo: diz qual passo e por quê", (t) => {
  const git = (args) => (args.includes("commit") ? { status: null, stdout: "", stderr: "", error: Object.assign(new Error("x"), { code: "ETIMEDOUT" }) } : { status: args[0] === "add" ? 0 : 1, stdout: "", stderr: "" });
  assert.throws(() => primeiroCommit(temporaria(t), { git, identidade: IDENTIDADE }), { message: "git commit falhou: ETIMEDOUT" });
});

test("o workspace criado passa no lint sem erro", (t) => {
  const ws = temporaria(t);
  copiarModelo(ws);
  registrarDono(ws, "jose-da-silva");
  const r = lint(ws, { motor: raizDoMotor() });
  const erros = r.categorias.filter((c) => c.nivel === "erro").flatMap((c) => c.achados.map((a) => `${a.arquivo}: ${a.mensagem}`));
  assert.deepEqual(erros, []);
  assert.equal(r.contagem.erros, 0);
});

test("workspace novo nasce sem terminal; o padrão de quem não tem o campo não muda", async () => {
  const { PADRAO_CLIENTE } = await import("../comum/cliente.mjs");
  const { MODELO_WORKSPACE } = await import("./instalar-workspace.mjs");
  assert.equal(JSON.parse(readFileSync(join(MODELO_WORKSPACE, "config", "cliente.json"), "utf8")).terminal, false);
  assert.equal(PADRAO_CLIENTE.terminal, true);
});
