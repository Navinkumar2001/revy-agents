import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, parse, relative } from "node:path";
import { CONECTE_UM_MODELO, lerModelo, salvarModelo } from "../agente/modelo.mjs";
import { definirVariavel, lerVariaveis } from "../comum/env-arquivo.mjs";
import { lerInstalacao, raizDoMotor } from "../comum/raizes.mjs";
import { donoDe, lerPessoas } from "../pessoas/pessoa.mjs";
import { conferirSenha, definirSenha, lerSenhas } from "../pessoas/senha.mjs";
import { CONJUNTO_LOCAL, acharBash, estado as estadoDosServicos, parar as pararServicos, remover as removerServicos } from "./servico.mjs";
import {
  FALTA_SENHA, SAIDA, atualizar, bancoDoWorkspace, definirSenhaDaInstalacao, desinstalar, esperarSaude, exigirApagavel, instalar, pastaDoPerfil, principal,
  validarConfigDoGateway,
} from "./instalar.mjs";

const SENHA = "senha-bem-longa";
const MODELO_JSON = (ws) => join(ws, "config", "modelo.json");

function temporaria(t, prefixo) {
  const pasta = mkdtempSync(join(tmpdir(), prefixo));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  return pasta;
}

// Um motor e uma casa temporários, git sem a config desta máquina, e todo o resto falso: nada de docker, npm,
// serviço, porta ou OpenClaw de verdade. `ordem` guarda os passos falsos e `linhas` tudo o que foi impresso.
function bancada(t, { identidade = true } = {}) {
  const motor = temporaria(t, "instalar-motor-");
  writeFileSync(join(motor, "package.json"), JSON.stringify({ brain: { openclaw: "2026.9.6" } }));
  const casa = temporaria(t, "instalar-casa-");
  const global = join(temporaria(t, "instalar-gitconfig-"), "gitconfig");
  writeFileSync(global, identidade ? "[user]\n\tname = Ana Maria\n\temail = ana@exemplo.com\n" : "");
  const git = (args, { cwd, env } = {}) => spawnSync("git", args, {
    cwd, encoding: "utf8",
    env: { ...(env ?? process.env), GIT_CONFIG_GLOBAL: global, GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" },
  });
  const ordem = [];
  const linhas = [];
  const dep = (troca = {}) => ({
    motor, casa, git, terminal: false,
    executar: (comando) => { throw new Error(`não devia rodar ${comando}`); },
    livre: async () => true,
    requisitos: () => { ordem.push("requisitos"); return { faltas: [], avisos: [] }; },
    runtime: () => { ordem.push("runtime"); return "instalado"; },
    banco: () => ({ subir: async () => { ordem.push("banco"); }, migrar: async () => { ordem.push("migrar"); }, saude: async () => true }),
    validarConfig: () => { ordem.push("validarConfig"); return { status: 0, stdout: "", stderr: "" }; },
    servicos: () => { ordem.push("servicos"); return { avisos: [] }; },
    esperar: async () => { ordem.push("esperar"); return { ok: true }; },
    log: (l) => linhas.push(l),
    erro: (l) => linhas.push(l),
    ...troca,
  });
  return { motor, casa, ws: join(casa, "ws"), ordem, linhas, dep };
}

test("falta pré-requisito: lista e para com 10, sem criar o workspace", async (t) => {
  const { ws, linhas, dep } = bancada(t);
  const requisitos = () => ({ faltas: [{ item: "docker", como: "Docker rodando" }, { item: "git", como: "Git: git-scm.com" }], avisos: [] });
  assert.equal(await instalar({ workspace: ws }, dep({ requisitos })), SAIDA.faltaRequisito);
  assert.deepEqual(linhas, ["falta docker: Docker rodando", "falta git: Git: git-scm.com"]);
  assert.equal(existsSync(ws), false);
});

test("sem senha: prepara tudo na ordem da spec e para com 11 e a frase própria; nenhum serviço", async (t) => {
  const { motor, ws, ordem, linhas, dep } = bancada(t);
  assert.equal(await instalar({ workspace: ws, dono: "ana" }, dep()), SAIDA.faltaSenha);
  assert.deepEqual(ordem, ["requisitos", "runtime", "banco", "migrar", "validarConfig"]);
  assert.deepEqual(linhas, [
    "requisitos: ok",
    `OpenClaw 2026.9.6: instalado em ${join(motor, "runtime")}`,
    `workspace: ${ws}`,
    "dono: ana",
    ".env: gerei OPENCLAW_GATEWAY_TOKEN, BRAIN_DB_SENHA, BRAIN_DB_URL, BRAIN_DB_PORTA, BRAIN_GATEWAY_PORTA, PAINEL_PORT",
    "portas: gateway 18800, painel 8787, banco 5434",
    "banco: subindo (na primeira vez baixa a imagem e leva alguns minutos)...",
    "banco: de pé e migrado",
    "modelo: nenhum conectado ainda",
    "config do gateway: válida",
    FALTA_SENHA,
  ]);
  assert.deepEqual(lerInstalacao({ motor }), { workspace: ws, dono: "ana" });
});

test("com senha: registra os serviços, espera a saúde e imprime a URL e o conecte um modelo", async (t) => {
  const { ws, ordem, linhas, dep } = bancada(t);
  const recebidos = [];
  const d = dep({
    runtime: () => "em-dia",
    servicos: (o) => { ordem.push("servicos"); recebidos.push(o.raiz); return { avisos: ["o gateway não subiu agora"] }; },
    esperar: async (o) => { ordem.push("esperar"); recebidos.push([o.portaGateway, o.portaPainel, await o.bancoOk()]); return { ok: true }; },
  });
  assert.equal(await instalar({ workspace: ws, dono: "ana" }, d), SAIDA.faltaSenha);
  definirSenha(ws, "ana", SENHA);
  linhas.length = 0;
  assert.equal(await instalar({ workspace: ws, dono: "ana" }, d), SAIDA.ok);
  assert.deepEqual(ordem.slice(-2), ["servicos", "esperar"]);
  assert.deepEqual(recebidos, [ws, [18800, 8787, true]]);
  assert.ok(linhas.includes("OpenClaw 2026.9.6: em dia"));
  assert.ok(linhas.includes(".env: nada a gerar"));
  assert.deepEqual(linhas.slice(-5), [
    "serviços: revy-gateway, revy-painel, revy-timer, revy-timer-lento, revy-vigia",
    "aviso: o gateway não subiu agora",
    "esperando o gateway ficar pronto (leva de 1 a 2 minutos)...",
    "pronto: painel em http://127.0.0.1:8787 (usuário ana)",
    CONECTE_UM_MODELO,
  ]);
});

test("com um modelo conectado, a última linha é a URL", async (t) => {
  const { ws, linhas, dep } = bancada(t);
  await instalar({ workspace: ws, dono: "ana" }, dep());
  definirSenha(ws, "ana", SENHA);
  definirVariavel(ws, "ANTHROPIC_API_KEY", "chave-de-teste-1234");
  assert.equal(await instalar({}, dep()), SAIDA.ok);
  assert.equal(linhas.at(-1), "pronto: painel em http://127.0.0.1:8787 (usuário ana)");
});

test("avisos dos requisitos saem logo depois do requisitos: ok", async (t) => {
  const { ws, linhas, dep } = bancada(t);
  await instalar({ workspace: ws }, dep({ requisitos: () => ({ faltas: [], avisos: ["um", "dois"] }) }));
  assert.deepEqual(linhas.slice(0, 3), ["requisitos: ok", "aviso: um", "aviso: dois"]);
});

test("avisos do .env saem sem o valor", async (t) => {
  const { ws, linhas, dep } = bancada(t);
  mkdirSync(ws);
  writeFileSync(join(ws, ".env"), "BRAIN_DB_SENHA=uma-senha-do-banco\nBRAIN_DB_URL=postgres://brain:outra-senha-aqui@127.0.0.1:5434/brain\n");
  await instalar({ workspace: ws }, dep());
  assert.ok(linhas.includes("aviso: BRAIN_DB_SENHA e BRAIN_DB_URL não batem; confira o .env"));
  assert.doesNotMatch(linhas.join("\n"), /uma-senha-do-banco|outra-senha-aqui/);
});

test("sem --workspace: <casa>/brain na primeira vez", async (t) => {
  const { casa, motor, dep } = bancada(t);
  await instalar({}, dep());
  assert.equal(lerInstalacao({ motor }).workspace, join(casa, "brain"));
});

test("rodar de novo sem --workspace e sem --dono fica no mesmo workspace e no primeiro dono", async (t) => {
  const { motor, casa, ws, linhas, dep } = bancada(t);
  assert.equal(await instalar({ workspace: ws, dono: "e2e" }, dep()), SAIDA.faltaSenha);
  linhas.length = 0;
  assert.equal(await instalar({}, dep()), SAIDA.faltaSenha);
  assert.ok(linhas.includes(`workspace: ${ws}`));
  assert.ok(linhas.includes("dono: e2e"));
  assert.deepEqual(lerInstalacao({ motor }), { workspace: ws, dono: "e2e" });
  assert.equal(existsSync(join(casa, "brain")), false);
});

test("sem --dono na primeira vez: o dono vem do nome do git", async (t) => {
  const { ws, linhas, dep } = bancada(t);
  await instalar({ workspace: ws }, dep());
  assert.ok(linhas.includes("dono: ana-maria"));
});

test("motor que já instala outro workspace: para com 1 antes de qualquer passo e não cria nada na outra pasta", async (t) => {
  const { motor, casa, ws, ordem, linhas, dep } = bancada(t);
  await instalar({ workspace: ws, dono: "e2e" }, dep());
  ordem.length = 0;
  linhas.length = 0;
  const outro = join(casa, "outro");
  assert.equal(await instalar({ workspace: outro }, dep()), SAIDA.erro);
  assert.deepEqual(linhas, [`este motor já instala ${ws}; rode node ops/operacao/instalar.mjs --desinstalar antes ou use outro clone`]);
  assert.equal(existsSync(outro), false);
  assert.deepEqual(ordem, []);
  assert.deepEqual(lerInstalacao({ motor }), { workspace: ws, dono: "e2e" });
});

test("config recusada: para com 12 e mostra o fim da saída sem segredo", async (t) => {
  const { ws, ordem, linhas, dep } = bancada(t);
  const validarConfig = () => ({
    status: 1,
    stdout: Array.from({ length: 30 }, (_, i) => `linha ${i + 1}`).join("\n") + "\n",
    stderr: `token ${lerVariaveis(ws).OPENCLAW_GATEWAY_TOKEN} recusado\n`,
  });
  assert.equal(await instalar({ workspace: ws }, dep({ validarConfig })), SAIDA.configInvalida);
  assert.equal(linhas.at(-2), "config do gateway: recusada; as últimas linhas:");
  const fim = linhas.at(-1).split("\n");
  assert.equal(fim.length, 20);
  assert.equal(fim[0], "linha 12");
  assert.equal(fim.at(-1), "token ••• recusado");
  assert.ok(!linhas.join("\n").includes(lerVariaveis(ws).OPENCLAW_GATEWAY_TOKEN));
  assert.ok(!ordem.includes("servicos"));
});

test("config recusada sem saída nenhuma: ainda diz o que houve", async (t) => {
  const { ws, linhas, dep } = bancada(t);
  const validarConfig = () => ({ status: null, stdout: "", stderr: "", error: Object.assign(new Error("x"), { code: "ETIMEDOUT" }) });
  assert.equal(await instalar({ workspace: ws }, dep({ validarConfig })), SAIDA.configInvalida);
  assert.equal(linhas.at(-1), "gateway.sh config validate falhou sem dizer nada (ETIMEDOUT)");
});

test("saúde que não chega: 13 e o caminho do log do gateway", async (t) => {
  const { ws, linhas, dep } = bancada(t);
  await instalar({ workspace: ws, dono: "ana" }, dep());
  definirSenha(ws, "ana", SENHA);
  const d = dep({ esperar: async () => ({ ok: false, falta: ["gateway", "painel"] }) });
  assert.equal(await instalar({}, d), SAIDA.semSaude);
  assert.equal(linhas.at(-1), `não ficou de pé: gateway, painel; veja ${join(ws, ".git", "brain-servico-gateway.log")}`);
  assert.ok(!linhas.some((l) => l.startsWith("pronto:")));
});

test("rodar de novo não apaga nem regenera: .env, cliente.json e arquivo editado iguais", async (t) => {
  const { ws, dep } = bancada(t);
  await instalar({ workspace: ws }, dep());
  writeFileSync(join(ws, "SOUL.md"), "meu tom\n");
  const arquivos = [".env", "config/cliente.json", "config/pessoas.json", "config/identidade-git.json", "SOUL.md"];
  const ler = () => arquivos.map((a) => readFileSync(join(ws, a), "utf8"));
  const antes = ler();
  await instalar({}, dep());
  assert.deepEqual(ler(), antes);
});

test("nenhum valor do .env aparece na saída de uma instalação inteira", async (t) => {
  const { ws, linhas, dep } = bancada(t);
  await instalar({ workspace: ws, dono: "ana" }, dep());
  definirSenha(ws, "ana", SENHA);
  assert.equal(await instalar({}, dep()), SAIDA.ok);
  const valores = Object.values(lerVariaveis(ws)).filter((v) => v.length > 6);
  assert.equal(valores.length, 3);
  for (const v of [...valores, SENHA]) assert.ok(!linhas.join("\n").includes(v));
});

test("passo que falha: para com 1 e a mensagem sai sem segredo", async (t) => {
  const { ws, ordem, linhas, dep } = bancada(t);
  // O banco é o de verdade; o docker é falso e devolve a senha no stderr.
  const executar = () => ({ status: 1, stdout: "", stderr: `puxando\nrecusou ${lerVariaveis(ws).BRAIN_DB_SENHA}\n\n` });
  assert.equal(await instalar({ workspace: ws }, dep({ banco: undefined, executar })), SAIDA.erro);
  assert.deepEqual(linhas.slice(-2), ["banco: subindo (na primeira vez baixa a imagem e leva alguns minutos)...", "o docker não subiu o banco: recusou •••"]);
  assert.deepEqual(ordem, ["requisitos", "runtime"]);
});

test("modelo.json só com credencial: sem chave não grava; com OPENCODE_API_KEY no .env grava o DeepSeek", async (t) => {
  const { ws, linhas, dep } = bancada(t);
  await instalar({ workspace: ws }, dep());
  assert.equal(existsSync(MODELO_JSON(ws)), false);
  definirVariavel(ws, "OPENCODE_API_KEY", "chave-de-teste-1234");
  await instalar({}, dep());
  assert.equal(lerModelo(ws).primary, "opencode-go/deepseek-v4.1-flash");
  assert.ok(linhas.includes("modelo: opencode-go/deepseek-v4.1-flash"));
  assert.ok(!linhas.join("\n").includes("chave-de-teste-1234"));
});

test("modelo.json que já existe fica como está, mesmo com outra chave conectada", async (t) => {
  const { ws, linhas, dep } = bancada(t);
  await instalar({ workspace: ws }, dep());
  salvarModelo(ws, { primary: "anthropic/claude-opus-5-5", fallbacks: [] });
  const antes = readFileSync(MODELO_JSON(ws), "utf8");
  definirVariavel(ws, "OPENCODE_API_KEY", "chave-de-teste-1234");
  linhas.length = 0;
  await instalar({}, dep());
  assert.equal(readFileSync(MODELO_JSON(ws), "utf8"), antes);
  assert.ok(linhas.includes("modelo: anthropic/claude-opus-5-5"));
});

test("identidade do git vazia e sem terminal: 14, com a frase, sem esperar", async (t) => {
  const { motor, ws, ordem, linhas, dep } = bancada(t, { identidade: false });
  assert.equal(await instalar({ workspace: ws }, dep()), SAIDA.faltaIdentidade);
  assert.match(linhas.at(-1), /^falta nome e e-mail do git: rode git config --global user\.name/);
  assert.deepEqual(ordem, ["requisitos", "runtime"]);
  assert.equal(lerInstalacao({ motor }), null);
});

test("identidade faltando com --workspace ou --dono: pede para repetir as mesmas opções", async (t) => {
  const { casa, ws, linhas, dep } = bancada(t, { identidade: false });
  await instalar({ workspace: ws, dono: "Ana Maria" }, dep());
  assert.ok(linhas.at(-1).endsWith(` e rode o instalar de novo com as mesmas opções: --workspace "${ws}" --dono "Ana Maria"`), linhas.at(-1));
  await instalar({ workspace: join(casa, "x") }, dep());
  assert.ok(linhas.at(-1).endsWith(` com as mesmas opções: --workspace "${join(casa, "x")}"`), linhas.at(-1));
  await instalar({}, dep());
  assert.ok(linhas.at(-1).endsWith(" e rode o instalar de novo"), linhas.at(-1));
});

test("config/modelo.json inválido: para com 1, diz o arquivo e não mexe nele", async (t) => {
  const { ws, linhas, dep } = bancada(t);
  await instalar({ workspace: ws }, dep());
  writeFileSync(MODELO_JSON(ws), "{ruim");
  assert.equal(await instalar({}, dep()), SAIDA.erro);
  assert.equal(linhas.at(-1), "configuração de modelo inválida em config/modelo.json");
  assert.equal(readFileSync(MODELO_JSON(ws), "utf8"), "{ruim");
});

// ---- banco ----

// O shell de quem já usa outro brain, o OpenClaw ou uma chave de modelo.
const DE_FORA = {
  ANTHROPIC_API_KEY: "de-fora", DEEPSEEK_API_KEY: "de-fora", OPENCLAW_STATE_DIR: "/outro", OPENCLAW_CONFIG_PATH: "/outro/openclaw.json",
  OPENCLAW_HOME: "/outro", COMPOSE_PROJECT_NAME: "outro",
};
const DO_ENV = { BRAIN_DB_SENHA: "abc123", BRAIN_DB_PORTA: "5999", BRAIN_DB_URL: "postgres://brain:abc123@127.0.0.1:5999/brain" };

function workspaceDeBanco(t) {
  const ws = temporaria(t, "instalar-banco-");
  mkdirSync(join(ws, "config"));
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ local: true, projetoBanco: "teste-banco" }));
  writeFileSync(join(ws, ".env"), "BRAIN_DB_SENHA=abc123\nBRAIN_DB_PORTA=5999\nBRAIN_DB_URL=postgres://brain:abc123@127.0.0.1:5999/brain\n");
  return ws;
}

test("banco: sobe pelo compose com o projeto do cliente.json; senha, porta e URL só do .env do workspace", async (t) => {
  const ws = workspaceDeBanco(t);
  const urlAntes = process.env.BRAIN_DB_URL;
  process.env.BRAIN_DB_URL = "postgres://outro";
  t.after(() => { if (urlAntes === undefined) delete process.env.BRAIN_DB_URL; else process.env.BRAIN_DB_URL = urlAntes; });
  const chamadas = [];
  const urls = [];
  let tentativas = 0;
  let abertos = 0;
  const abrirBanco = (url) => {
    urls.push(url);
    abertos++;
    return { consultar: async () => { if (++tentativas < 3) throw new Error("fora"); }, transacao: async (f) => f(async () => ({ rows: [] })), fechar: async () => { abertos--; } };
  };
  const banco = bancoDoWorkspace(ws, {
    executar: (...a) => { chamadas.push(a); return { status: 0, stdout: "", stderr: "" }; },
    abrirBanco, dormir: async () => {},
    ambiente: { ...DE_FORA, PATH: "x", BRAIN_DB_SENHA: "de-outro-brain", BRAIN_DB_PORTA: "5434", BRAIN_DB_URL: "postgres://outro" },
  });
  await banco.subir();
  const [[comando, args, opcoes]] = chamadas;
  assert.equal(comando, "docker");
  assert.deepEqual(args.slice(0, 3), ["compose", "--env-file", join(ws, ".env")]);
  assert.deepEqual(args.slice(-2), ["up", "-d"]);
  // O ambiente vence o --env-file e o nome do compose.yml: com a senha ou o projeto de outro brain o volume sairia errado.
  assert.deepEqual(opcoes.env, { ...DO_ENV, PATH: "x", BRAIN_DB_PROJETO: "teste-banco", BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws });
  assert.equal(tentativas, 3);
  await banco.migrar();
  assert.equal(await banco.saude(), true);
  assert.deepEqual([...new Set(urls)], ["postgres://brain:abc123@127.0.0.1:5999/brain"]);
  assert.equal(abertos, 0);
});

test("banco que não responde no prazo: diz onde olhar", async (t) => {
  const ws = workspaceDeBanco(t);
  const banco = bancoDoWorkspace(ws, {
    executar: () => ({ status: 0, stdout: "", stderr: "" }),
    abrirBanco: () => ({ consultar: async () => { throw new Error("fora"); }, fechar: async () => {} }),
    dormir: async () => {}, limiteMs: 0,
  });
  await assert.rejects(banco.subir(), /^Error: o banco não respondeu em 60 s: veja docker logs teste-banco-banco-1$/);
});

// ---- config do gateway ----

test("validarConfig: bash gateway.sh config validate, sem o perfil e a config de fora, com o Node na frente do PATH", (t) => {
  const ws = workspaceDeBanco(t);
  const chamadas = [];
  validarConfigDoGateway(ws, {
    motor: "/motor", node: join("/node24", "node"), bash: "bash-do-git",
    executar: (...a) => { chamadas.push(a); return { status: 0 }; },
    ambiente: {
      ...DE_FORA, Path: "antigo", PATH: "repetido", OUTRA: "fica", BRAIN_PERFIL: "gab", BRAIN_RAIZ: "/outro", BRAIN_CONFIG: "x.json", BRAIN_CONFIG_GERAR: "0",
      BRAIN_WORKSPACE: "/outro", BRAIN_DB_PORTA: "5434",
    },
  });
  const [[comando, args, { cwd, env }]] = chamadas;
  assert.equal(comando, "bash-do-git");
  assert.ok(args[0].endsWith("/motor/ops/agente/gateway.sh"), args[0]);
  assert.deepEqual(args.slice(1), ["config", "validate"]);
  assert.equal(cwd, ws);
  assert.deepEqual(env, { ...DO_ENV, Path: `${join("/node24")}${delimiter}antigo`, OUTRA: "fica", BRAIN_MOTOR: "/motor", BRAIN_WORKSPACE: ws });
});

const BASH = acharBash();
const [maior, menor] = process.versions.node.split(".").map(Number);
const PULAR = !BASH ? "sem Git Bash" : maior < 24 || (maior === 24 && menor < 16) ? `o gateway.sh precisa de Node >= 24.16 (este é ${process.versions.node})` : false;

test("validarConfig com o gateway.sh de verdade: config gerada no perfil do workspace, openclaw só o do runtime do motor", { skip: PULAR }, async (t) => {
  const { casa, ws, linhas, dep } = bancada(t);
  const motor = temporaria(t, "instalar-motor-ops-");
  cpSync(join(raizDoMotor(), "ops"), join(motor, "ops"), { recursive: true });
  cpSync(join(raizDoMotor(), "package.json"), join(motor, "package.json"));
  // O config.mjs importa o pg sem abrir banco: um pacote vazio basta na cópia.
  mkdirSync(join(motor, "node_modules", "pg"), { recursive: true });
  writeFileSync(join(motor, "node_modules", "pg", "index.js"), "module.exports = {};\n");
  const bin = join(motor, "runtime", "node_modules", ".bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "openclaw"), '#!/usr/bin/env bash\necho "OPENCLAW-FALSO $* [${OPENCLAW_STATE_DIR:-}${OPENCLAW_CONFIG_PATH:-}${OPENCLAW_HOME:-}]"\n');
  chmodSync(join(bin, "openclaw"), 0o755);
  const ambiente = { ...process.env, ...DE_FORA, HOME: casa, USERPROFILE: casa, BRAIN_PERFIL: "outro-brain" };
  let saida;
  const validarConfig = (alvo) => (saida = validarConfigDoGateway(alvo, { motor, ambiente }));
  assert.equal(await instalar({ workspace: ws }, dep({ motor, validarConfig })), SAIDA.faltaSenha, linhas.join("\n"));
  assert.match(saida.stdout, /OPENCLAW-FALSO --profile revy config validate \[\]/);
  assert.equal(existsSync(join(casa, ".openclaw-revy", "openclaw.json")), true);
  for (const d of [".openclaw", ".openclaw-outro-brain"]) assert.equal(existsSync(join(casa, d)), false);
});

// ---- saúde ----

const resposta = (corpo, status = 200) => ({ ok: status === 200, status, json: async () => corpo });

test("esperarSaude: ready do gateway, /saude do painel e banco; porta aberta sem ready não basta", async () => {
  const buscar = async (url) => resposta({ ready: url.includes("/readyz") ? false : undefined });
  assert.deepEqual(await esperarSaude({ portaGateway: 1, portaPainel: 2, bancoOk: async () => true, buscar, dormir: async () => {}, limiteMs: 0 }), { ok: false, falta: ["gateway"] });
});

test("esperarSaude: tenta de novo até os três ficarem prontos, nas URLs certas", async () => {
  const urls = new Set();
  let rodada = 0;
  const buscar = async (url) => {
    urls.add(url);
    if (rodada === 0) throw new Error("ECONNREFUSED");
    return url.includes("/readyz") ? resposta({ ready: rodada >= 2 }) : resposta({});
  };
  const esperas = [];
  const r = await esperarSaude({ portaGateway: 1, portaPainel: 2, bancoOk: async () => true, buscar, dormir: async (ms) => { esperas.push(ms); rodada++; } });
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(esperas, [3000, 3000]);
  assert.deepEqual([...urls].sort(), ["http://127.0.0.1:1/readyz", "http://127.0.0.1:2/saude"]);
});

test("esperarSaude: painel com erro e banco que lança entram na falta", async () => {
  const buscar = async (url) => (url.includes("/readyz") ? resposta({ ready: true }) : resposta({}, 500));
  const bancoOk = async () => { throw new Error("fora"); };
  assert.deepEqual(await esperarSaude({ portaGateway: 1, portaPainel: 2, bancoOk, buscar, dormir: async () => {}, limiteMs: 0 }), { ok: false, falta: ["painel", "banco"] });
});

test("esperarSaude: fetch, corpo ou bancoOk que nunca respondem não seguram a espera", { timeout: 10_000 }, async () => {
  const nunca = () => new Promise(() => {});
  const ok = async (url) => resposta(url.includes("/readyz") ? { ready: true } : {});
  const base = { portaGateway: 1, portaPainel: 2, bancoOk: async () => true, dormir: async () => {}, limiteMs: 0, tetoMs: 20 };
  assert.deepEqual(await esperarSaude({ ...base, buscar: nunca }), { ok: false, falta: ["gateway", "painel"] });
  assert.deepEqual(await esperarSaude({ ...base, buscar: async () => ({ status: 200, json: nunca }) }), { ok: false, falta: ["gateway"] });
  assert.deepEqual(await esperarSaude({ ...base, buscar: ok, bancoOk: nunca }), { ok: false, falta: ["banco"] });
});

// ---- senha ----

test("senha: acha workspace e dono por instalacao.json; sem instalação, diz o que rodar", async (t) => {
  const { motor, ws, linhas, dep } = bancada(t);
  const ler = async () => SENHA;
  const log = (l) => linhas.push(l);
  await assert.rejects(definirSenhaDaInstalacao({ motor, ler, log }), { message: "nada instalado neste motor: rode node ops/operacao/instalar.mjs" });
  await instalar({ workspace: ws, dono: "ana" }, dep());
  linhas.length = 0;
  await definirSenhaDaInstalacao({ motor, ler, log });
  assert.ok(conferirSenha(SENHA, lerSenhas(ws).ana));
  assert.deepEqual(linhas, ["senha de ana gravada; agora rode o instalar de novo"]);
});

// ---- linha de comando ----

test("CLI senha: 0 gravada, 1 sem instalação, 2 sem terminal, 130 no Ctrl-C, cada um com a sua mensagem", async (t) => {
  const { ws, linhas, dep } = bancada(t);
  const falha = (codigo) => async () => { throw Object.assign(new Error("cancelado"), { codigo }); };
  assert.equal(await principal(["senha"], dep({ ler: async () => SENHA })), SAIDA.erro);
  assert.equal(linhas.at(-1), "nada instalado neste motor: rode node ops/operacao/instalar.mjs");
  await instalar({ workspace: ws, dono: "ana" }, dep());
  assert.equal(await principal(["senha"], dep({ ler: falha("SEM_TERMINAL") })), 2);
  assert.equal(linhas.at(-1), "sem terminal: rode `node ops/operacao/instalar.mjs senha` no seu terminal; a senha é pedida sem eco");
  assert.equal(await principal(["senha"], dep({ ler: falha("CANCELADO") })), 130);
  assert.equal(linhas.at(-1), "cancelado");
  assert.deepEqual(lerSenhas(ws), {});
  assert.equal(await principal(["senha"], dep({ ler: async () => SENHA })), SAIDA.ok);
});

test("CLI: --workspace e --dono chegam ao instalar", async (t) => {
  const { motor, ws, dep } = bancada(t);
  assert.equal(await principal(["--workspace", ws, "--dono", "José"], dep()), SAIDA.faltaSenha);
  assert.deepEqual(lerInstalacao({ motor }), { workspace: ws, dono: "jose" });
});

test("CLI: opção desconhecida, valor faltando ou mistura mostram o uso no stderr com 2 e não instalam", async (t) => {
  const { ordem, dep } = bancada(t);
  for (const argv of [["--nope"], ["instalar"], ["desinstalar"], ["--workspace", ""], ["--workspace"], ["--dono", ""], ["senha", "--dono", "ana"], ["--apagar-dados"], ["--atualizar", "--desinstalar"]]) {
    const erros = [];
    assert.equal(await principal(argv, dep({ erro: (l) => erros.push(l) })), SAIDA.uso, argv.join(" "));
    assert.match(erros.join("\n"), /^uso: node ops\/operacao\/instalar\.mjs \[--workspace <pasta>\] \[--dono <nome>\]/, argv.join(" "));
  }
  assert.deepEqual(ordem, []);
});

test("CLI: --atualizar e --desinstalar sem instalação dizem o que rodar, com 1", async (t) => {
  const { ordem, linhas, dep } = bancada(t);
  for (const argv of [["--atualizar"], ["--desinstalar"], ["--desinstalar", "--apagar-dados"]]) {
    assert.equal(await principal(argv, dep()), SAIDA.erro);
    assert.equal(linhas.at(-1), "nada instalado neste motor: rode node ops/operacao/instalar.mjs");
  }
  assert.deepEqual(ordem, []);
});

// ---- atualizar e desinstalar ----

const CLIENTE = { local: true, perfil: "revy", prefixoUnits: "revy-", rotuloMac: "dev.revy.", projetoBanco: "revy-banco" };
const SENHA_DO_BANCO = "senha-do-banco-de-teste";
const DESINSTALAR = "node ops/operacao/instalar.mjs --desinstalar";
const PARAR = `parar ${CONJUNTO_LOCAL}`;
const apagarSim = async () => "apagar";

// Trava dos testes daqui para baixo: o desinstalar apaga de verdade, então tudo o que ele recebe é pasta temporária.
function soTemporaria(...pastas) {
  for (const p of pastas) {
    const r = relative(tmpdir(), p);
    assert.ok(r !== "" && !r.startsWith("..") && !isAbsolute(r), `fora da pasta temporária: ${p}`);
  }
}

// Uma instalação pronta em pastas temporárias, com o ~/.openclaw padrão ao lado. Git, npm, docker e serviços são falsos.
function instalada(t, { cliente = CLIENTE, casa: casaDada, ws: wsDado } = {}) {
  const { motor, casa: casaNova, ordem, linhas } = bancada(t);
  const casa = casaDada ?? casaNova;
  const ws = wsDado ?? join(casa, "ws");
  soTemporaria(motor, casa, ws);
  mkdirSync(join(ws, "config"), { recursive: true });
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify(cliente));
  writeFileSync(join(ws, ".env"), `BRAIN_DB_SENHA=${SENHA_DO_BANCO}\nBRAIN_DB_PORTA=5999\n`);
  for (const p of [".openclaw", ".openclaw-revy"]) {
    mkdirSync(join(casa, p));
    writeFileSync(join(casa, p, "openclaw.json"), "{}");
  }
  mkdirSync(join(motor, "estado"), { recursive: true });
  const arquivo = join(motor, "estado", "instalacao.json");
  writeFileSync(arquivo, JSON.stringify({ workspace: ws, dono: "ana" }));
  const docker = [];
  const gits = [];
  const dep = (troca = {}) => ({
    motor, casa, plataforma: "win32", dormir: async () => {},
    executar: (comando, args) => {
      assert.equal(comando, "docker");
      docker.push(args);
      ordem.push(`docker ${args.slice(args.indexOf("-f") + 2).join(" ")}`);
      return { status: 0, stdout: "", stderr: "" };
    },
    // HEAD numa versão e a tag estavel em outra: há o que puxar.
    git: (args, { cwd }) => {
      assert.equal(cwd, motor);
      gits.push(args);
      return { status: 0, stdout: args[0] === "rev-parse" ? (args[1] === "HEAD" ? "aaa\n" : "bbb\n") : "", stderr: "" };
    },
    npm: (args) => { ordem.push(`npm ${args.join(" ")}`); return { status: 0, stderr: "" }; },
    runtime: () => { ordem.push("runtime"); return "em-dia"; },
    reiniciar: (nomes) => { ordem.push(`reiniciar ${nomes}`); return nomes.map((nome) => ({ nome, mortos: [], subiu: true })); },
    parar: (nomes) => { ordem.push(`parar ${nomes}`); return []; },
    remover: () => { ordem.push("remover"); return { passos: [] }; },
    estado: () => CONJUNTO_LOCAL.map((nome) => ({ nome, instalada: false })),
    ler: async () => { throw new Error("não devia perguntar"); },
    log: (l) => linhas.push(l),
    erro: (l) => linhas.push(l),
    ...troca,
  });
  const migra = { banco: () => ({ migrar: async () => { ordem.push("migrar"); } }) };
  return { motor, casa, ws, arquivo, ordem, linhas, docker, gits, dep, migra, perfil: join(casa, ".openclaw-revy"), padrao: join(casa, ".openclaw", "openclaw.json") };
}

const tagJaPuxada = (args) => ({ status: 0, stdout: args[0] === "rev-parse" ? "aaa\n" : "", stderr: "" });

test("--atualizar: tag estavel pelo puxarMotor, npm ci, runtime, migra e reinicia; nunca git pull", async (t) => {
  const { ordem, linhas, gits, dep, migra, arquivo, ws } = instalada(t);
  assert.equal(await atualizar(dep(migra)), SAIDA.ok);
  assert.ok(gits.some((a) => a.join(" ") === "fetch -q --force origin tag estavel"));
  assert.ok(gits.some((a) => a.join(" ") === "checkout -q --detach estavel"));
  assert.ok(!gits.some((a) => a.includes("pull")));
  assert.deepEqual(ordem, ["npm ci", "runtime", "migrar", "reiniciar gateway,painel"]);
  assert.deepEqual(linhas, [
    "motor: atualizado para a versão estável",
    "npm ci: ok",
    "OpenClaw 2026.9.6: em dia",
    "banco: migrado",
    "serviços: gateway e painel reiniciados",
  ]);
  assert.deepEqual(JSON.parse(readFileSync(arquivo, "utf8")), { workspace: ws, dono: "ana" });
});

test("--atualizar em dia: não roda npm ci nem reinicia com o runtime igual", async (t) => {
  const { ordem, linhas, dep, migra } = instalada(t);
  assert.equal(await atualizar(dep({ ...migra, git: tagJaPuxada })), SAIDA.ok);
  assert.deepEqual(ordem, ["runtime"]);
  assert.deepEqual(linhas, ["motor: já está na versão estável", "OpenClaw 2026.9.6: em dia"]);
});

test("--atualizar em dia com o runtime velho: troca o runtime e reinicia", async (t) => {
  const { ordem, dep, migra } = instalada(t);
  assert.equal(await atualizar(dep({ ...migra, git: tagJaPuxada, runtime: () => "instalado" })), SAIDA.ok);
  assert.deepEqual(ordem, ["reiniciar gateway,painel"]);
});

test("--atualizar que não puxa: não atualizei com o motivo, código 1, nada mais roda", async (t) => {
  const { motor, ordem, linhas, dep, migra } = instalada(t);
  const falha = (quando) => (args) => ({ status: args[0] === quando ? 1 : 0, stdout: args[0] === "rev-parse" && quando !== "rev-parse" ? `${args[1]}\n` : "", stderr: "" });
  for (const [quando, motivo] of [["fetch", "offline"], ["rev-parse", "sem-remoto"], ["checkout", "espera-o-git-sync"]]) {
    assert.equal(await atualizar(dep({ ...migra, git: falha(quando) })), SAIDA.erro);
    assert.equal(linhas.at(-1), `não atualizei: ${motivo}`);
  }
  mkdirSync(join(motor, ".git"));
  writeFileSync(join(motor, ".git", "brain-sync-pausado"), "");
  assert.equal(await atualizar(dep(migra)), SAIDA.erro);
  assert.equal(linhas.at(-1), "não atualizei: pausado");
  assert.deepEqual(ordem, []);
});

test("--atualizar roda o git e o npm na pasta do motor, sem pergunta de credencial", async (t) => {
  const { motor, dep, migra } = instalada(t);
  const chamadas = [];
  const executar = (comando, args, opcoes) => {
    chamadas.push({ comando, args, opcoes });
    return { status: 0, stdout: args[0] === "rev-parse" ? `${args[1]}\n` : "", stderr: "" };
  };
  assert.equal(await atualizar(dep({ ...migra, executar, git: undefined, npm: undefined })), SAIDA.ok);
  assert.ok(chamadas.every((c) => c.opcoes.cwd === motor));
  const gits = chamadas.filter((c) => c.comando === "git");
  assert.equal(gits.length, 4);
  assert.ok(gits.every((c) => c.opcoes.env.GIT_TERMINAL_PROMPT === "0" && c.opcoes.timeout > 0));
  assert.equal(chamadas.at(-1).comando, process.execPath);
  assert.equal(chamadas.at(-1).args.at(-1), "ci");
});

test("--atualizar com serviço que não volta: diz qual, com o comando, e sai com 1", async (t) => {
  const { linhas, dep, migra } = instalada(t);
  const reiniciar = (nomes) => nomes.map((nome) => ({ nome, mortos: [], subiu: nome !== "painel" }));
  assert.equal(await atualizar(dep({ ...migra, reiniciar })), SAIDA.erro);
  assert.equal(linhas.at(-1), "o motor está atualizado, mas não reiniciou: painel. Rode: node ops/operacao/servico.mjs reiniciar painel");
  assert.equal(await atualizar(dep({ ...migra, reiniciar: () => { throw new Error("não consegui listar os processos"); } })), SAIDA.erro);
  assert.equal(linhas.at(-1), "o motor está atualizado, mas não reiniciou: gateway, painel. Rode: node ops/operacao/servico.mjs reiniciar gateway painel. não consegui listar os processos");
});

test("--atualizar que para no meio: diz onde, e a rodada seguinte termina mesmo com a tag já puxada", async (t) => {
  const { motor, ordem, linhas, dep, migra } = instalada(t);
  const npm = () => ({ status: 1, stderr: `npm error\nsem rede ${SENHA_DO_BANCO}\n\n` });
  assert.equal(await atualizar(dep({ ...migra, npm })), SAIDA.erro);
  assert.equal(linhas.at(-1), `o código novo já está no motor, mas a atualização parou: npm ci falhou (sem rede •••); rode npm ci na pasta ${motor}. Depois rode node ops/operacao/instalar.mjs --atualizar de novo`);
  assert.deepEqual(ordem, []);
  const semBanco = { banco: () => ({ migrar: async () => { throw Object.assign(new Error("Banco fora do ar. Avise o dono."), { status: 503 }); } }) };
  assert.equal(await atualizar(dep({ ...semBanco, git: tagJaPuxada })), SAIDA.erro);
  assert.match(linhas.at(-1), /a atualização parou: o banco não respondeu; confira se o Docker está aberto\. Depois rode/);
  assert.deepEqual(ordem, ["npm ci", "runtime"]);
  ordem.length = 0;
  assert.equal(await atualizar(dep({ ...migra, git: tagJaPuxada })), SAIDA.ok);
  assert.deepEqual(ordem, ["npm ci", "runtime", "migrar", "reiniciar gateway,painel"]);
  ordem.length = 0;
  assert.equal(await atualizar(dep({ ...migra, git: tagJaPuxada })), SAIDA.ok);
  assert.deepEqual(ordem, ["runtime"]);
});

test("--atualizar com as variáveis de outro brain no shell: o reiniciar não as recebe", async (t) => {
  const { ws, dep, migra } = instalada(t);
  const recebidos = [];
  const reiniciar = (nomes, o) => { recebidos.push(o); return nomes.map((nome) => ({ nome, subiu: true })); };
  const ambiente = { PATH: "x", BRAIN_PERFIL: "outro", BRAIN_WORKSPACE: "/outro", OPENCLAW_STATE_DIR: "/outro" };
  assert.equal(await atualizar(dep({ ...migra, reiniciar, ambiente })), SAIDA.ok);
  assert.equal(recebidos[0].raiz, ws);
  assert.equal(recebidos[0].ambiente.BRAIN_WORKSPACE, ws);
  for (const k of ["BRAIN_PERFIL", "OPENCLAW_STATE_DIR"]) assert.equal(k in recebidos[0].ambiente, false);
});

test("--desinstalar: tira os serviços, apaga só ~/.openclaw-<perfil> e para o banco; workspace, volume e ~/.openclaw ficam", async (t) => {
  const { ws, arquivo, perfil, padrao, ordem, linhas, docker, dep } = instalada(t);
  for (let rodada = 0; rodada < 2; rodada++) { // a segunda não acha nada para tirar e também dá certo
    ordem.length = 0;
    assert.equal(await desinstalar({}, dep()), SAIDA.ok, linhas.join("\n"));
    assert.deepEqual(ordem, [PARAR, "remover", PARAR, "docker stop"]);
    assert.equal(existsSync(perfil), false);
    assert.equal(existsSync(padrao), true);
    assert.equal(existsSync(join(ws, "config", "cliente.json")), true);
    assert.equal(existsSync(arquivo), true);
    assert.deepEqual(docker.at(-1).slice(-1), ["stop"]);
  }
  const fim = ["banco: parado", `ficaram: ${ws}, volume revy-banco_dados e ${arquivo}; para apagar também: ${DESINSTALAR} --apagar-dados`];
  assert.deepEqual(linhas, [
    "serviços: removidos", `OpenClaw: apaguei ${perfil}`, ...fim,
    "serviços: removidos", `OpenClaw: ${perfil} já não existia`, ...fim,
  ]);
});

test("--desinstalar no Windows para as árvores antes de remover as tarefas; fora dele só remove", async (t) => {
  const { ws, casa, ordem, dep } = instalada(t);
  const recebidos = [];
  const d = { remover: (o) => { ordem.push("remover"); recebidos.push(o); return { passos: [] }; } };
  assert.equal(await desinstalar({}, dep(d)), SAIDA.ok);
  assert.deepEqual(ordem.slice(0, 2), ["parar gateway,painel,timer,timer-lento,vigia", "remover"]);
  assert.deepEqual(recebidos, [{ raiz: ws, casa }]);
  ordem.length = 0;
  assert.equal(await desinstalar({}, dep({ ...d, plataforma: "linux" })), SAIDA.ok);
  assert.deepEqual(ordem, ["remover", "docker stop"]);
});

test("--desinstalar sem perfil no cliente.json, ou com perfil inválido, não apaga nada do OpenClaw", async (t) => {
  for (const perfil of [undefined, "", "../.openclaw", "x/../../fora", "REVY"]) {
    const { padrao, perfil: pasta, linhas, dep } = instalada(t, { cliente: { ...CLIENTE, perfil } });
    assert.equal(await desinstalar({}, dep()), SAIDA.ok);
    assert.equal(existsSync(padrao), true);
    assert.equal(existsSync(pasta), true);
    assert.ok(linhas.includes("sem perfil no cliente.json: não apaguei nada do OpenClaw"));
  }
});

test("pastaDoPerfil: só a filha direta da casa com o nome do perfil", () => {
  const casa = join(tmpdir(), "casa");
  assert.equal(pastaDoPerfil(casa, "revy"), join(casa, ".openclaw-revy"));
  for (const ruim of ["x/y", "x/../..", "/../.openclaw"]) assert.throws(() => pastaDoPerfil(casa, ruim), /perfil inválido/, ruim);
});

test("--apagar-dados: lista o que some e só apaga com 'apagar'; sem terminal, nada some", async (t) => {
  const { ws, arquivo, perfil, padrao, ordem, linhas, docker, dep } = instalada(t);
  const comCodigo = (codigo) => async () => { throw Object.assign(new Error("x"), { codigo }); };
  const recusas = [
    [async () => "nao", "não digitou apagar: nada foi apagado"],
    [async () => "", "não digitou apagar: nada foi apagado"],
    [comCodigo("SEM_TERMINAL"), `sem terminal: rode \`${DESINSTALAR} --apagar-dados\` no seu terminal; nada foi apagado`],
    [comCodigo("CANCELADO"), "cancelado: nada foi apagado"],
  ];
  const lista = [`vai sumir: ${ws}`, "vai sumir: volume revy-banco_dados", `vai sumir: ${arquivo}`, `vai sumir: ${perfil}`];
  for (const [ler, frase] of recusas) {
    linhas.length = 0;
    assert.equal(await desinstalar({ apagarDados: true }, dep({ ler })), SAIDA.erro);
    assert.deepEqual(linhas, [...lista, frase]);
    for (const p of [join(ws, ".env"), arquivo, perfil]) assert.equal(existsSync(p), true);
    assert.deepEqual(ordem, []);
  }
  linhas.length = 0;
  const perguntas = [];
  assert.equal(await desinstalar({ apagarDados: true }, dep({ ler: async (p) => { perguntas.push(p); return "apagar"; } })), SAIDA.ok, linhas.join("\n"));
  assert.deepEqual(perguntas, ["Para apagar, digite apagar: "]);
  assert.deepEqual(docker.map((a) => a.slice(-2)), [["down", "-v"]]);
  for (const p of [ws, arquivo, perfil]) assert.equal(existsSync(p), false);
  assert.equal(existsSync(padrao), true);
  assert.deepEqual(linhas.slice(lista.length), [
    "serviços: removidos", `OpenClaw: apaguei ${perfil}`, "banco: apaguei o volume revy-banco_dados", `workspace: apaguei ${ws}`, "pronto: desinstalado",
  ]);
});

test("--apagar-dados apaga o repositório git do workspace e não entra em link nem junção", async (t) => {
  const { ws, perfil, dep } = instalada(t);
  const fora = temporaria(t, "instalar-fora-");
  writeFileSync(join(fora, "guarda.txt"), "fica");
  // "junction" não pede permissão no Windows; nos outros sistemas o tipo é ignorado e vira link comum.
  symlinkSync(fora, join(ws, "atalho"), "junction");
  mkdirSync(join(ws, "Projects", "a"), { recursive: true });
  symlinkSync(fora, join(ws, "Projects", "a", "outro"), "junction");
  symlinkSync(fora, join(perfil, "atalho"), "junction");
  assert.equal(spawnSync("git", ["init", "-q"], { cwd: ws }).status, 0);
  assert.equal(spawnSync("git", ["add", "config"], { cwd: ws }).status, 0); // objeto do git é somente leitura no Windows
  assert.equal(await desinstalar({ apagarDados: true }, dep({ ler: apagarSim })), SAIDA.ok);
  assert.equal(existsSync(ws), false);
  assert.equal(existsSync(perfil), false);
  assert.deepEqual(readdirSync(fora), ["guarda.txt"]);
});

test("exigirApagavel: recusa o motor, a casa, a raiz do disco, quem contém um deles e um link; aceita a pasta própria", (t) => {
  const base = temporaria(t, "instalar-guarda-");
  const casa = join(base, "casas", "ana");
  const motor = join(base, "codigo", "motor");
  const ws = join(casa, "brain");
  for (const p of [casa, motor, ws]) mkdirSync(p, { recursive: true });
  const caso = (p) => exigirApagavel(p, { motor, casa });
  assert.doesNotThrow(() => caso(ws));
  assert.doesNotThrow(() => caso(join(casa, "não-existe-mais")));
  assert.doesNotThrow(() => caso(join(base, "cas"))); // começo igual do nome não é pasta de cima
  const recusa = /^Error: não apago .*: é o motor, a sua pasta pessoal, a raiz do disco ou uma pasta que contém um deles; apague à mão o que for do brain$/;
  for (const p of [motor, casa, join(base, "casas"), join(base, "codigo"), base, parse(base).root, `${ws}/..`]) assert.throws(() => caso(p), recusa, p);
  if (process.platform === "win32") assert.throws(() => caso(casa.toUpperCase()), recusa);
  assert.throws(() => caso("brain"), /^Error: não apago brain: o caminho não é absoluto$/);
  symlinkSync(ws, join(base, "link"), "junction");
  assert.throws(() => caso(join(base, "link")), /^Error: não apago .*: é um link; tire o link e rode de novo$/);
  // Link no meio do caminho que leva à casa.
  symlinkSync(join(base, "casas"), join(base, "atalho"), "junction");
  assert.throws(() => caso(join(base, "atalho", "ana")), recusa);
});

test("--apagar-dados num workspace que é a casa: recusa antes de perguntar e nada muda", async (t) => {
  const casa = temporaria(t, "instalar-casa-ws-");
  const { arquivo, perfil, ordem, linhas, dep } = instalada(t, { casa, ws: casa });
  assert.equal(await desinstalar({ apagarDados: true }, dep()), SAIDA.erro);
  assert.match(linhas.at(-1), /^não apago /);
  for (const p of [arquivo, perfil, join(casa, ".env")]) assert.equal(existsSync(p), true);
  assert.deepEqual(ordem, []);
});

test("perfil que é link: recusa antes de mexer em qualquer coisa", async (t) => {
  const { casa, perfil, padrao, ordem, linhas, dep } = instalada(t);
  rmSync(perfil, { recursive: true });
  symlinkSync(join(casa, ".openclaw"), perfil, "junction");
  assert.equal(await desinstalar({}, dep()), SAIDA.erro);
  assert.equal(linhas.at(-1), `não apago ${perfil}: é um link; tire o link e rode de novo`);
  assert.deepEqual(ordem, []);
  assert.equal(existsSync(padrao), true);
});

test("cliente.json que falta, não é local ou não diz os nomes: não mexe em nada, nem com os nomes padrão", async (t) => {
  const { ws, perfil, ordem, linhas, dep, migra } = instalada(t);
  const casos = [null, { ...CLIENTE, local: false }, { ...CLIENTE, prefixoUnits: undefined }, { ...CLIENTE, projetoBanco: "NÃO VALE" }];
  for (const cliente of casos) {
    if (cliente) writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify(cliente));
    else rmSync(join(ws, "config", "cliente.json"));
    for (const acao of [() => desinstalar({}, dep()), () => desinstalar({ apagarDados: true }, dep()), () => atualizar(dep(migra))]) {
      assert.equal(await acao(), SAIDA.erro);
      assert.equal(linhas.at(-1), `config/cliente.json de ${ws} falta ou não diz quais são os serviços e o banco desta instalação: não mexi em nada. Conserte o arquivo; se ele sumiu, rode node ops/operacao/instalar.mjs, que o recria`);
    }
  }
  assert.deepEqual(ordem, []);
  assert.equal(existsSync(perfil), true);
});

test("perfil que é de outro motor deste computador: recusa, porque serviços e banco têm os mesmos nomes", async (t) => {
  const { motor, perfil, ordem, linhas, dep } = instalada(t);
  const barras = (p) => p.split("\\").join("/");
  const outro = temporaria(t, "instalar-outro-motor-");
  const geradaPor = (m) => writeFileSync(join(perfil, "openclaw.json"), JSON.stringify({ plugins: { load: { paths: [`${barras(m)}/ops/agente/plugin`] } } }));
  geradaPor(outro);
  for (const apagarDados of [false, true]) {
    assert.equal(await desinstalar({ apagarDados }, dep()), SAIDA.erro);
    assert.equal(linhas.at(-1), `${perfil} é da instalação do motor ${barras(outro)}, com os mesmos nomes de serviço e de banco: não mexi em nada. Desinstale por lá`);
  }
  assert.deepEqual(ordem, []);
  // O de um motor que não existe mais (a pasta mudou de lugar) e o dele mesmo seguem.
  geradaPor(join(outro, "sumiu"));
  assert.equal(await desinstalar({}, dep()), SAIDA.ok);
  mkdirSync(perfil);
  geradaPor(motor);
  assert.equal(await desinstalar({}, dep()), SAIDA.ok);
  assert.equal(existsSync(perfil), false);
});

test("com as variáveis de outro brain no shell, só o que é deste workspace é parado, removido e apagado", async (t) => {
  const { casa, ws, perfil, dep } = instalada(t);
  const outroWs = temporaria(t, "instalar-outro-ws-");
  mkdirSync(join(outroWs, "config"));
  writeFileSync(join(outroWs, "config", "cliente.json"), JSON.stringify({ ...CLIENTE, perfil: "outro", prefixoUnits: "outro-", projetoBanco: "outro-banco" }));
  const outroPerfil = join(casa, ".openclaw-outro");
  mkdirSync(outroPerfil);
  const deOutro = {
    BRAIN_WORKSPACE: outroWs, BRAIN_RAIZ: outroWs, BRAIN_MOTOR: outroWs, BRAIN_PERFIL: "outro", BRAIN_DB_PROJETO: "outro-banco", BRAIN_DB_SENHA: "de-fora",
    COMPOSE_PROJECT_NAME: "outro-banco", COMPOSE_FILE: "outro.yml", OPENCLAW_STATE_DIR: outroPerfil, OPENCLAW_CONFIG_PATH: join(outroPerfil, "openclaw.json"),
    OPENCLAW_HOME: outroPerfil, OPENCLAW_PROFILE: "outro",
  };
  const antes = Object.fromEntries(Object.keys(deOutro).map((k) => [k, process.env[k]]));
  Object.assign(process.env, deOutro);
  t.after(() => { for (const [k, v] of Object.entries(antes)) if (v === undefined) delete process.env[k]; else process.env[k] = v; });

  const servico = (raiz, nome) => `node.exe "C:\\motor\\ops\\operacao\\servico.mjs" rodar ${nome} --raiz "${raiz}"`;
  const processos = [
    [101, servico(ws, "gateway")], [102, servico(ws, "painel")], [103, "node openclaw.mjs --profile revy gateway"],
    [201, servico(outroWs, "gateway")], [202, servico(outroWs, "timer")], [203, "node openclaw.mjs --profile outro gateway"], [204, "node openclaw.mjs gateway"],
  ].map(([ProcessId, CommandLine]) => ({ ProcessId, CommandLine }));
  const chamadas = [];
  const sistema = (comando, args) => {
    chamadas.push([comando, ...args]);
    if (comando === "powershell") return { status: 0, stdout: JSON.stringify(processos), stderr: "" };
    return { status: args[0] === "/Query" ? 1 : 0, stdout: "", stderr: "" };
  };
  // As funções de verdade do servico.mjs, com o sistema falso.
  const comSistemaFalso = (fazer) => (...a) => fazer(...a.slice(0, -1), { ...a.at(-1), plataforma: "win32", executar: sistema });
  const dockers = [];
  const codigo = await desinstalar({ apagarDados: true }, dep({
    parar: comSistemaFalso(pararServicos), remover: comSistemaFalso(removerServicos), estado: comSistemaFalso(estadoDosServicos), ler: apagarSim,
    executar: (comando, args, { env }) => { dockers.push({ comando, args, env }); return { status: 0, stdout: "", stderr: "" }; },
  }));
  assert.equal(codigo, SAIDA.ok);

  assert.deepEqual([...new Set(chamadas.filter(([c]) => c === "taskkill").map((c) => c[2]))].sort(), ["101", "102", "103"]);
  const tarefas = chamadas.filter(([c]) => c === "schtasks").map((c) => c[c.indexOf("/TN") + 1]);
  assert.ok(tarefas.length > 0 && tarefas.every((n) => n.startsWith("revy-")), tarefas.join(" "));
  const [{ comando, args, env }, ...resto] = dockers;
  assert.equal(comando, "docker");
  assert.deepEqual(resto, []);
  assert.equal(args[args.indexOf("--env-file") + 1], join(ws, ".env"));
  assert.equal(env.BRAIN_DB_PROJETO, "revy-banco");
  assert.equal(env.BRAIN_DB_SENHA, SENHA_DO_BANCO);
  assert.equal(env.BRAIN_WORKSPACE, ws);
  assert.ok(!Object.keys(env).some((k) => /^(COMPOSE|OPENCLAW)_/.test(k)));
  assert.equal(existsSync(ws), false);
  assert.equal(existsSync(perfil), false);
  assert.equal(existsSync(outroPerfil), true);
  assert.equal(existsSync(join(outroWs, "config", "cliente.json")), true);
});

const CONTINUA = (comando) => `resolva isso e rode ${comando} de novo: ele continua de onde parou`;

test("serviço que não sai: para ali, nada é apagado e a rodada seguinte termina", async (t) => {
  const { ws, perfil, arquivo, docker, linhas, dep } = instalada(t);
  const presa = () => CONJUNTO_LOCAL.map((nome) => ({ nome, instalada: nome === "gateway" }));
  assert.equal(await desinstalar({ apagarDados: true }, dep({ ler: apagarSim, estado: presa })), SAIDA.erro);
  assert.deepEqual(linhas.slice(-3), ["não terminei: não removi revy-gateway", "nenhum dado foi apagado", CONTINUA(`${DESINSTALAR} --apagar-dados`)]);
  for (const p of [ws, perfil, arquivo]) assert.equal(existsSync(p), true);
  assert.deepEqual(docker, []);
  let vezes = 0; // no macOS o launchd ainda lista o serviço por uns segundos
  const demora = () => (++vezes < 3 ? presa() : []);
  assert.equal(await desinstalar({ apagarDados: true }, dep({ ler: apagarSim, estado: demora })), SAIDA.ok);
  assert.equal(existsSync(ws), false);
});

test("pasta do OpenClaw presa: diz o que já saiu e não apaga mais nada; rodar de novo termina", async (t) => {
  const { ws, perfil, docker, linhas, dep } = instalada(t);
  const apagar = async () => { throw new Error("EBUSY: resource busy or locked"); };
  assert.equal(await desinstalar({ apagarDados: true }, dep({ ler: apagarSim, apagar })), SAIDA.erro);
  assert.deepEqual(linhas.slice(-3), [
    `não terminei: não apaguei ${perfil} por inteiro (EBUSY: resource busy or locked); feche o que estiver usando a pasta`,
    "já feito: serviços: removidos",
    CONTINUA(`${DESINSTALAR} --apagar-dados`),
  ]);
  assert.deepEqual(docker, []);
  assert.equal(existsSync(ws), true);
  assert.equal(await desinstalar({ apagarDados: true }, dep({ ler: apagarSim })), SAIDA.ok);
  for (const p of [ws, perfil]) assert.equal(existsSync(p), false);
});

test("Docker fora do ar: os serviços saem, o banco não parado é dito e, com --apagar-dados, volume e workspace ficam", async (t) => {
  const { ws, arquivo, perfil, linhas, ordem, dep } = instalada(t);
  const executar = () => ({ status: 1, stdout: "", stderr: `aviso\nCannot connect to the Docker daemon ${SENHA_DO_BANCO}\n\n` });
  assert.equal(await desinstalar({}, dep({ executar })), SAIDA.erro);
  assert.ok(ordem.includes("remover"));
  assert.deepEqual(linhas.slice(-3), [
    "não terminei: o banco não foi parado: Cannot connect to the Docker daemon •••; confira se o Docker está aberto",
    `já feito: serviços: removidos; OpenClaw: apaguei ${perfil}`,
    CONTINUA(DESINSTALAR),
  ]);
  const semDocker = () => ({ status: null, stdout: null, stderr: null, error: Object.assign(new Error("x"), { code: "ENOENT" }) });
  assert.equal(await desinstalar({ apagarDados: true }, dep({ executar: semDocker, ler: apagarSim })), SAIDA.erro);
  assert.equal(linhas.at(-3), "não terminei: o volume revy-banco_dados não foi apagado: ENOENT; confira se o Docker está aberto");
  for (const p of [join(ws, ".env"), arquivo]) assert.equal(existsSync(p), true);
  assert.equal(await desinstalar({ apagarDados: true }, dep({ ler: apagarSim })), SAIDA.ok);
  for (const p of [ws, arquivo]) assert.equal(existsSync(p), false);
});

test("workspace apagado pela metade, já sem cliente.json e .env: a rodada seguinte só termina de apagar", async (t) => {
  const { ws, arquivo, ordem, linhas, dep } = instalada(t);
  const metade = async (pasta) => {
    soTemporaria(pasta);
    if (pasta !== ws) return rmSync(pasta, { recursive: true });
    rmSync(join(ws, "config"), { recursive: true });
    rmSync(join(ws, ".env"));
    throw new Error("EBUSY: resource busy or locked");
  };
  assert.equal(await desinstalar({ apagarDados: true }, dep({ ler: apagarSim, apagar: metade })), SAIDA.erro);
  assert.match(linhas.at(-3), /^não terminei: não apaguei .* por inteiro \(EBUSY/);
  assert.match(linhas.at(-2), /^já feito: serviços: removidos; OpenClaw: apaguei .*; banco: apaguei o volume revy-banco_dados$/);
  assert.equal(existsSync(arquivo), true);

  ordem.length = 0;
  linhas.length = 0;
  assert.equal(await desinstalar({}, dep()), SAIDA.erro);
  assert.deepEqual(linhas, [`falta só apagar ${ws}: rode ${DESINSTALAR} --apagar-dados`]);
  linhas.length = 0;
  assert.equal(await desinstalar({ apagarDados: true }, dep({ ler: apagarSim })), SAIDA.ok);
  assert.deepEqual(linhas, [`vai sumir: ${ws}`, `vai sumir: ${arquivo}`, `workspace: apaguei ${ws}`, "pronto: desinstalado"]);
  assert.deepEqual(ordem, []);
  for (const p of [ws, arquivo]) assert.equal(existsSync(p), false);
});

test("CLI: --desinstalar e --apagar-dados chegam ao desinstalar, e --atualizar ao atualizar", async (t) => {
  const { ws, ordem, dep, migra } = instalada(t);
  assert.equal(await principal(["--atualizar"], dep(migra)), SAIDA.ok);
  assert.equal(ordem.at(-1), "reiniciar gateway,painel");
  assert.equal(await principal(["--desinstalar"], dep()), SAIDA.ok);
  assert.equal(existsSync(ws), true);
  assert.equal(await principal(["--desinstalar", "--apagar-dados"], dep({ ler: apagarSim })), SAIDA.ok);
  assert.equal(existsSync(ws), false);
});
