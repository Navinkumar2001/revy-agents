import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { CONECTE_UM_MODELO, lerModelo, salvarModelo } from "../agente/modelo.mjs";
import { definirVariavel, lerVariaveis } from "../comum/env-arquivo.mjs";
import { arquivoDaInstalacao, lerInstalacao, raizDoMotor } from "../comum/raizes.mjs";
import { conferirSenha, definirSenha, lerSenhas } from "../pessoas/senha.mjs";
import { donoDoPerfil, ehTemporarioDaConfig } from "./instalar-donos.mjs";
import { COMO_TER_NOMES_PROPRIOS } from "./instalar-workspace.mjs";
import { acharBash } from "./servico.mjs";
import {
  FALTA_SENHA, SAIDA, bancoDoWorkspace, definirSenhaDaInstalacao, esperarSaude, instalar, principal, validarConfigDoGateway,
} from "./instalar.mjs";

const SENHA = "senha-bem-longa";
// O que o instalacao.json ganha com os nomes do modelo e uma pasta de workspace nova.
const NOMES = { local: true, perfil: "revy", prefixoUnits: "revy-", rotuloMac: "dev.revy.", projetoBanco: "revy-banco", jaTinhaConteudo: false };
const MODELO_JSON = (ws) => join(ws, "config", "modelo.json");

function temporaria(t, prefixo) {
  const pasta = mkdtempSync(join(tmpdir(), prefixo));
  t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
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
    registros: () => [],
    donoDoBanco: () => null,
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
  return { motor, casa, ws: join(casa, "ws"), ordem, linhas, dep, git };
}

// O OpenClaw instalado até o fim no motor, na versão dada.
function porRuntime(motor, version) {
  const pasta = join(motor, "runtime", "node_modules", "openclaw");
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, "package.json"), JSON.stringify({ version }));
  writeFileSync(join(motor, "runtime", ".completo"), version);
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
  assert.deepEqual(lerInstalacao({ motor }), { workspace: ws, dono: "ana", ...NOMES });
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
    "serviços: revy-gateway, revy-painel, revy-timer, revy-timer-lento, revy-vigia, revy-whatsapp-pessoal",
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
  assert.deepEqual(lerInstalacao({ motor }), { workspace: ws, dono: "e2e", ...NOMES });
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
  assert.deepEqual(linhas, [`este motor já instala ${ws}. Para trocar, rode node ops/operacao/instalar.mjs --desinstalar --apagar-dados, que apaga esse workspace e o banco dele; ou use outra cópia do motor, com nomes próprios no workspace dela: ${COMO_TER_NOMES_PROPRIOS}`]);
  assert.equal(existsSync(outro), false);
  assert.deepEqual(ordem, []);
  assert.deepEqual(lerInstalacao({ motor }), { workspace: ws, dono: "e2e", ...NOMES });
});

// Outra instalação deste computador, com os nomes do modelo.
function vizinha(t) {
  const motor = temporaria(t, "instalar-vizinho-motor-");
  const ws = temporaria(t, "instalar-vizinho-ws-");
  mkdirSync(join(motor, "estado"));
  writeFileSync(join(motor, "estado", "instalacao.json"), JSON.stringify({ workspace: ws, dono: "bia" }));
  return { motor, ws };
}
const OUTROS_NOMES = `Não mexi em nada. Use nomes próprios neste workspace: ${COMO_TER_NOMES_PROPRIOS}`;

test("nomes que já são de outra instalação: recusa antes de criar qualquer coisa e diz de quem são", async (t) => {
  const outra = vizinha(t);
  const apagar = `${OUTROS_NOMES}. Ou, se não precisa mais daquele brain, rode node ops/operacao/instalar.mjs --desinstalar --apagar-dados na pasta do motor dele: isso apaga os dados dele, o workspace ${outra.ws} e o banco`;
  const de = `de outra instalação deste computador (workspace ${outra.ws}, motor ${outra.motor})`;
  const casos = [
    // O perfil só diz o motor; o workspace vem do instalacao.json dele.
    [(casa) => {
      mkdirSync(join(casa, ".openclaw-revy"));
      writeFileSync(join(casa, ".openclaw-revy", "openclaw.json"), JSON.stringify({ plugins: { load: { paths: [`${outra.motor.split("\\").join("/")}/ops/agente/plugin`] } } }));
      return {};
    }, (casa) => `${join(casa, ".openclaw-revy")} é ${de}`, apagar],
    [() => ({ registros: () => [{ rotulo: "revy-gateway", motor: outra.motor, workspace: outra.ws }] }), () => `o serviço revy-gateway é ${de}`, apagar],
    [() => ({ registros: () => [{ rotulo: "revy-gateway", motor: null, workspace: null, alheio: true }] }), () => "o serviço revy-gateway já existe e não é de um brain", OUTROS_NOMES],
    [() => ({ registros: () => [{ rotulo: "revy-gateway", motor: null, workspace: null, arquivo: "/a/revy-gateway.service" }] }), () => "o arquivo do serviço revy-gateway, /a/revy-gateway.service, está estragado ou não deu para ler, e não dá para saber de quem é", "Não mexi em nada. Se ele não serve mais, apague e rode de novo"],
    [() => ({ donoDoBanco: () => ({ motor: outra.motor, workspace: outra.ws }) }), () => `o banco revy-banco é ${de}`, apagar],
  ];
  for (const [preparar, frase, saida] of casos) {
    const { motor, casa, ws, ordem, linhas, dep } = bancada(t);
    const troca = preparar(casa);
    assert.equal(await instalar({ workspace: ws }, dep(troca)), SAIDA.erro);
    assert.equal(linhas.at(-1), `${frase(casa)}. ${saida}`);
    assert.equal(existsSync(ws), false);
    assert.equal(lerInstalacao({ motor }), null);
    assert.deepEqual(ordem, troca.donoDoBanco ? ["requisitos"] : []);
  }
});

test("o outro motor usa este mesmo workspace: manda só desinstalar por lá, e nunca apagar os dados", async (t) => {
  const { ws, linhas, dep } = bancada(t);
  const outra = vizinha(t);
  writeFileSync(join(outra.motor, "estado", "instalacao.json"), JSON.stringify({ workspace: ws, dono: "ana" }));
  for (const workspace of [ws, null]) {
    assert.equal(await instalar({ workspace: ws }, dep({ registros: () => [{ rotulo: "revy-gateway", motor: outra.motor, workspace }] })), SAIDA.erro);
    assert.equal(linhas.at(-1), `o serviço revy-gateway é de outra instalação deste computador (workspace ${ws}, motor ${outra.motor}). Não mexi em nada. Esse motor usa este mesmo workspace: rode lá node ops/operacao/instalar.mjs --desinstalar, que deixa os dados no lugar`);
  }
});

test("o workspace da outra instalação não é conhecido, ou não existe: só manda usar outros nomes", async (t) => {
  const { casa, ws, linhas, dep } = bancada(t);
  const outra = vizinha(t);
  const arquivo = join(outra.motor, "estado", "instalacao.json");
  for (const instalacao of [null, { workspace: join(casa, "ws-que-sumiu") }, { workspace: casa }]) {
    if (instalacao) writeFileSync(arquivo, JSON.stringify(instalacao));
    else rmSync(arquivo);
    assert.equal(await instalar({ workspace: ws }, dep({ registros: () => [{ rotulo: "revy-gateway", motor: outra.motor, workspace: instalacao?.workspace === casa ? outra.ws : null }] })), SAIDA.erro);
    assert.ok(linhas.at(-1).endsWith(`). ${OUTROS_NOMES}`), linhas.at(-1));
    assert.doesNotMatch(linhas.at(-1), /apagar/);
  }
});

test("outra instalação com os nomes do modelo não atrapalha um workspace de nomes próprios, e o registros pergunta pelos nomes dele", async (t) => {
  const outra = vizinha(t);
  const { ws, dep } = bancada(t);
  mkdirSync(join(ws, "config"), { recursive: true });
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ local: true, perfil: "bia", prefixoUnits: "bia-", rotuloMac: "dev.bia.", projetoBanco: "bia-banco" }));
  const perguntas = [];
  const registros = ({ raiz }) => {
    const { prefixoUnits } = JSON.parse(readFileSync(join(raiz, "config", "cliente.json"), "utf8"));
    perguntas.push(prefixoUnits);
    return prefixoUnits === "revy-" ? [{ rotulo: "revy-gateway", motor: outra.motor, workspace: outra.ws }] : [];
  };
  const donoDoBanco = (projeto) => { perguntas.push(projeto); return null; };
  assert.equal(await instalar({ workspace: ws }, dep({ registros, donoDoBanco })), SAIDA.faltaSenha);
  assert.deepEqual(perguntas, ["bia-", "bia-banco"]);
});

test("serviços, perfil e banco deste mesmo motor e workspace, ou de pastas que não existem mais: instala", async (t) => {
  const { motor, casa, ws, linhas, dep } = bancada(t);
  mkdirSync(join(casa, ".openclaw-revy"));
  writeFileSync(join(casa, ".openclaw-revy", "openclaw.json"), JSON.stringify({ plugins: { load: { paths: [`${motor.split("\\").join("/")}/ops/agente/plugin`] } } }));
  mkdirSync(ws);
  writeFileSync(join(ws, ".env"), "BRAIN_DB_SENHA=a-senha-de-antes\n");
  porRuntime(motor, "2026.9.6");
  for (const dono of [{ motor, workspace: ws }, { motor: join(casa, "motor-que-sumiu"), workspace: ws }, { motor: join(casa, "motor-que-sumiu"), workspace: join(casa, "ws-que-sumiu") }]) {
    const d = dep({ registros: () => [{ rotulo: "revy-gateway", ...dono }], donoDoBanco: () => dono });
    assert.equal(await instalar({ workspace: ws }, d), SAIDA.faltaSenha, linhas.at(-1));
  }
});

// Um ~/.openclaw-revy com esta config (texto), ou sem config nenhuma.
function porPerfil(casa, config) {
  mkdirSync(join(casa, ".openclaw-revy"));
  if (config !== undefined) writeFileSync(join(casa, ".openclaw-revy", "openclaw.json"), config);
}
const configDoPerfil = (motor) => JSON.stringify({ plugins: { load: { paths: [`${motor.split("\\").join("/")}/ops/agente/plugin`] } } });

test("workspace ou motor dentro da pasta do perfil, ou com ela dentro: recusa antes de criar qualquer coisa", async (t) => {
  const { casa, ordem, linhas, dep } = bancada(t);
  const perfil = join(casa, ".openclaw-revy");
  const motorDentro = join(perfil, "motor");
  for (const [workspace, troca, frase] of [
    [join(perfil, "workspace"), {}, `o workspace (${join(perfil, "workspace")})`],
    [join(casa, "ws"), { motor: motorDentro }, `o motor (${motorDentro})`],
  ]) {
    assert.equal(await instalar({ workspace }, dep(troca)), SAIDA.erro);
    assert.ok(linhas.at(-1).startsWith(`${frase} e a pasta do OpenClaw (${perfil}) estão um dentro do outro: desinstalar apagaria os dois. Não mexi em nada. `), linhas.at(-1));
  }
  assert.deepEqual(ordem, []);
  assert.equal(existsSync(perfil), false);
});

test("pasta do perfil que já tem a config de outro OpenClaw: recusa antes de criar qualquer coisa, e a config fica como estava", async (t) => {
  for (const config of ["{}", JSON.stringify({ plugins: { load: { paths: ["C:/meu/plugin"] } } }), '{"meia": ']) {
    const { motor, casa, ws, ordem, linhas, dep } = bancada(t);
    porPerfil(casa, config);
    assert.equal(await instalar({ workspace: ws }, dep()), SAIDA.erro);
    assert.equal(linhas.at(-1), `${join(casa, ".openclaw-revy")} já existe e não é desta instalação: pode ser de outro OpenClaw seu. Não mexi em nada. Use outro "perfil" no config/cliente.json deste workspace ou, se essa pasta não serve mais, mude o nome dela`);
    assert.equal(readFileSync(join(casa, ".openclaw-revy", "openclaw.json"), "utf8"), config);
    assert.equal(existsSync(ws), false);
    assert.equal(lerInstalacao({ motor }), null);
    assert.deepEqual(ordem, []);
  }
});

test("pasta do perfil sem config mas com outros arquivos: recusa dizendo a pasta, e nada nela muda", async (t) => {
  for (const arquivo of [["credentials", "oauth.json"], ["agents", "main", "sessions.json"], ["solto.txt"]]) {
    const { motor, casa, ws, ordem, linhas, dep } = bancada(t);
    porPerfil(casa);
    const caminho = join(casa, ".openclaw-revy", ...arquivo);
    mkdirSync(dirname(caminho), { recursive: true });
    writeFileSync(caminho, "de outro");
    assert.equal(await instalar({ workspace: ws }, dep()), SAIDA.erro);
    assert.equal(linhas.at(-1), `${join(casa, ".openclaw-revy")} já existe, sem openclaw.json mas com outros arquivos: pode ser de outro OpenClaw seu. Não mexi em nada. Use outro "perfil" no config/cliente.json deste workspace ou, se essa pasta não serve mais, mude o nome dela`);
    assert.equal(readFileSync(caminho, "utf8"), "de outro");
    assert.equal(existsSync(join(casa, ".openclaw-revy", "openclaw.json")), false);
    assert.equal(existsSync(ws), false);
    assert.equal(lerInstalacao({ motor }), null);
    assert.deepEqual(ordem, []);
  }
});

test("pasta do perfil que esta instalação deixou pela metade: instala (R8)", async (t) => {
  // Um --desinstalar que parou apagando o perfil, com apagandoPerfil anotado para este perfil.
  const b = bancada(t);
  assert.equal(await instalar({ workspace: b.ws }, b.dep()), SAIDA.faltaSenha, b.linhas.at(-1));
  writeFileSync(arquivoDaInstalacao(b.motor), JSON.stringify({ ...lerInstalacao({ motor: b.motor }), apagandoPerfil: true, desinstalado: true }));
  porPerfil(b.casa);
  mkdirSync(join(b.casa, ".openclaw-revy", "agents", "main"), { recursive: true });
  writeFileSync(join(b.casa, ".openclaw-revy", "agents", "main", "sessions.json"), "{}");
  assert.equal(await instalar({}, b.dep()), SAIDA.faltaSenha, b.linhas.at(-1));
  assert.equal(lerInstalacao({ motor: b.motor }).apagandoPerfil, undefined);

  // Um gateway.sh morto no meio deixa só o temporário do mktemp, com ou sem instalação anterior.
  const c = bancada(t);
  porPerfil(c.casa);
  writeFileSync(join(c.casa, ".openclaw-revy", "openclaw.json.brain-Ab12Cd"), "{}");
  writeFileSync(join(c.casa, ".openclaw-revy", "openclaw.json.brain-x9Y8z7"), "");
  assert.equal(await instalar({ workspace: c.ws }, c.dep()), SAIDA.faltaSenha, c.linhas.at(-1));
});

test("o temporário que o R8 aceita tem a forma exata do mktemp do gateway.sh", () => {
  const gateway = readFileSync(join(raizDoMotor(), "ops", "agente", "gateway.sh"), "utf8");
  const modelos = [...gateway.matchAll(/mktemp "\$ESTADO\/([^"]+)"/g)].map(([, nome]) => nome);
  assert.equal(modelos.length, 1, "um mktemp na pasta do perfil");
  assert.match(modelos[0], /X{6}$/);
  assert.equal(ehTemporarioDaConfig(modelos[0].replace(/X{6}$/, "Ab12Cd")), true, modelos[0]);
  for (const nome of ["openclaw.json.backup", "openclaw.json.Ab12Cd", "openclaw.json", modelos[0].replace(/X{6}$/, "Ab12C")]) assert.equal(ehTemporarioDaConfig(nome), false, nome);
});

test("pasta do perfil com outras sobras: continua recusada (R8)", async (t) => {
  const OUTRO = "já existe, sem openclaw.json mas com outros arquivos";
  // Temporário junto com outro arquivo, cópia de quem usa o OpenClaw (openclaw.json.backup tem a forma de um mktemp qualquer),
  // ou nome que não é o do mktemp do gateway.sh.
  for (const nomes of [["openclaw.json.brain-Ab12Cd", "solto.txt"], ["openclaw.json.backup"], ["openclaw.json.Ab12Cd"], ["openclaw.json.bak.1"], ["openclaw.json.brain-Ab12Cd.1"], ["openclaw.jsonAb12Cd"]]) {
    const { casa, ws, linhas, dep } = bancada(t);
    porPerfil(casa);
    for (const nome of nomes) writeFileSync(join(casa, ".openclaw-revy", nome), "x");
    assert.equal(await instalar({ workspace: ws }, dep()), SAIDA.erro, nomes.join());
    assert.match(linhas.at(-1), new RegExp(OUTRO), nomes.join());
  }
  // apagandoPerfil anotado para outro perfil (o nome mudou depois do --desinstalar): não prova nada sobre esta pasta.
  const b = bancada(t);
  assert.equal(await instalar({ workspace: b.ws }, b.dep()), SAIDA.faltaSenha, b.linhas.at(-1));
  writeFileSync(arquivoDaInstalacao(b.motor), JSON.stringify({ ...lerInstalacao({ motor: b.motor }), perfil: "outro", apagandoPerfil: true, desinstalado: true }));
  porPerfil(b.casa);
  writeFileSync(join(b.casa, ".openclaw-revy", "solto.txt"), "x");
  assert.equal(await instalar({}, b.dep()), SAIDA.erro);
  assert.match(b.linhas.at(-1), new RegExp(OUTRO));
  assert.equal(readFileSync(join(b.casa, ".openclaw-revy", "solto.txt"), "utf8"), "x");
});

test("pasta do perfil vazia, ou com a config de um motor que não existe mais ou deste motor: instala; a config que estragou depois de instalar também passa", async (t) => {
  for (const config of [() => undefined, ({ casa }) => configDoPerfil(join(casa, "motor-que-sumiu")), ({ motor }) => configDoPerfil(motor)]) {
    const b = bancada(t);
    porPerfil(b.casa, config(b));
    assert.equal(await instalar({ workspace: b.ws }, b.dep()), SAIDA.faltaSenha, b.linhas.at(-1));
    writeFileSync(join(b.casa, ".openclaw-revy", "openclaw.json"), '{"meia": ');
    assert.equal(await instalar({}, b.dep()), SAIDA.faltaSenha, b.linhas.at(-1));
  }
});

test("nome trocado no cliente.json depois de instalar: o instalar recusa, e aceita depois do --desinstalar, menos o do banco", async (t) => {
  const { motor, ws, ordem, linhas, dep } = bancada(t);
  assert.equal(await instalar({ workspace: ws, dono: "ana" }, dep()), SAIDA.faltaSenha);
  const arquivo = join(ws, "config", "cliente.json");
  const cliente = JSON.parse(readFileSync(arquivo, "utf8"));
  const com = (campos) => writeFileSync(arquivo, JSON.stringify({ ...cliente, ...campos }));
  com({ prefixoUnits: "ana-" });
  ordem.length = 0;
  assert.equal(await instalar({}, dep()), SAIDA.erro);
  assert.equal(linhas.at(-1), `os nomes em ${arquivo} não são os desta instalação: prefixoUnits era "revy-" e agora é "ana-". Não mexi em nada. Nesse arquivo, ponha "prefixoUnits": "revy-" e rode de novo; para trocar de nome, depois disso rode node ops/operacao/instalar.mjs --desinstalar`);
  assert.deepEqual(ordem, []);
  writeFileSync(join(motor, "estado", "instalacao.json"), JSON.stringify({ ...lerInstalacao({ motor }), desinstalado: true }));
  com({ projetoBanco: "ana-banco" });
  assert.equal(await instalar({}, dep()), SAIDA.erro);
  assert.match(linhas.at(-1), /projetoBanco era "revy-banco" e agora é "ana-banco"/);
  com({ prefixoUnits: "ana-" });
  assert.equal(await instalar({}, dep()), SAIDA.faltaSenha, linhas.at(-1));
  assert.deepEqual(lerInstalacao({ motor }), { workspace: ws, dono: "ana", ...NOMES, prefixoUnits: "ana-" });
});

test("Docker que não responde, ou banco num disco que não responde: não instala por cima do que não dá para saber de quem é", async (t) => {
  const { ws, linhas, dep } = bancada(t);
  const executar = () => ({ status: null, stdout: null, stderr: null, error: Object.assign(new Error("x"), { code: "ETIMEDOUT" }) });
  assert.equal(await instalar({ workspace: ws }, dep({ executar, donoDoBanco: undefined })), SAIDA.erro);
  assert.equal(linhas.at(-1), "não deu para ver se já existe um banco revy-banco: ETIMEDOUT. Não mexi em nada; confira se o Docker está aberto");
  const longe = process.platform === "win32" ? `${[..."ZYXWVUTSRQPONMLKJIHG"].find((l) => !existsSync(`${l}:\\`))}:\\brain` : "/mnt/disco-que-nao-existe/brain";
  assert.equal(await instalar({ workspace: ws }, dep({ donoDoBanco: () => ({ motor: longe, workspace: longe }) })), SAIDA.erro);
  assert.equal(linhas.at(-1), `o banco revy-banco aponta para ${longe}, num disco que não responde: não dá para saber de quem é. Não mexi em nada. Ligue o disco e rode de novo`);
  assert.equal(existsSync(ws), false);
});

test("serviço desta instalação com o arquivo estragado: rodar o instalar de novo passa e o refaz", async (t) => {
  const { ws, ordem, linhas, dep } = bancada(t);
  await instalar({ workspace: ws, dono: "ana" }, dep());
  definirSenha(ws, "ana", SENHA);
  const registros = () => [{ rotulo: "revy-gateway", motor: null, workspace: null, arquivo: "/a/revy-gateway.service" }];
  porRuntime(dep().motor, "2026.9.6");
  assert.equal(await instalar({}, dep({ registros })), SAIDA.ok, linhas.at(-1));
  assert.ok(ordem.includes("servicos"));
});

test("workspace com vírgula no caminho: o banco dele é reconhecido pelo rótulo inteiro", async (t) => {
  const { motor, casa, linhas, dep } = bancada(t);
  const ws = join(casa, "Silva, Ana", "brain");
  mkdirSync(join(casa, "Silva"));
  mkdirSync(ws, { recursive: true });
  writeFileSync(join(ws, ".env"), "BRAIN_DB_SENHA=a-senha-de-antes\n");
  const rotulos = { "com.docker.compose.project.environment_file": join(ws, ".env"), "com.docker.compose.project.config_files": join(motor, "ops", "comum", "banco", "compose.yml") };
  const executar = () => ({ status: 0, stdout: JSON.stringify(rotulos), stderr: "" });
  assert.equal(await instalar({ workspace: ws }, dep({ executar, donoDoBanco: undefined })), SAIDA.faltaSenha, linhas.at(-1));
  // O de outra pasta com vírgula continua sendo de outra, com o caminho inteiro na mensagem.
  const outro = join(casa, "Souza, Bia");
  mkdirSync(outro);
  rotulos["com.docker.compose.project.environment_file"] = join(outro, ".env");
  assert.equal(await instalar({ workspace: ws }, dep({ executar, donoDoBanco: undefined })), SAIDA.erro);
  assert.ok(linhas.at(-1).includes(`(workspace ${outro}, motor ${motor})`), linhas.at(-1));
});

test("volume do banco que ficou de outra vez e workspace sem a senha dele: recusa antes de criar; com a senha no .env, segue", async (t) => {
  const { ws, linhas, dep } = bancada(t);
  // O docker de verdade não roda: container nenhum, volume sim.
  const executar = (comando, args) => {
    assert.equal(comando, "docker");
    return args[0] === "volume" ? { status: 0, stdout: "[]", stderr: "" } : { status: 1, stdout: "", stderr: "Error response from daemon: No such container: x" };
  };
  assert.equal(await instalar({ workspace: ws }, dep({ executar, donoDoBanco: undefined })), SAIDA.erro);
  assert.equal(linhas.at(-1), "já existe um banco revy-banco, de uma instalação anterior, e este workspace não tem a senha dele. Não mexi em nada. Se você tem a senha, ponha BRAIN_DB_SENHA no .env deste workspace e rode de novo; se não precisa mais desses dados, apague com docker rm -f revy-banco-banco-1 e docker volume rm revy-banco_dados");
  assert.equal(existsSync(ws), false);
  mkdirSync(ws);
  writeFileSync(join(ws, ".env"), "BRAIN_DB_SENHA=a-senha-de-antes\n");
  assert.equal(await instalar({ workspace: ws }, dep({ executar, donoDoBanco: undefined })), SAIDA.faltaSenha, linhas.at(-1));
});

test("instalar depois de uma atualização cortada: termina ela antes, com npm ci e runtime à força, e tira a marca", async (t) => {
  const { motor, ws, ordem, linhas, dep, git } = bancada(t);
  await instalar({ workspace: ws, dono: "ana" }, dep());
  definirSenha(ws, "ana", SENHA);
  const arquivo = join(motor, "estado", "instalacao.json");
  const marcar = () => writeFileSync(arquivo, JSON.stringify({ ...lerInstalacao({ motor }), atualizando: true }));
  const passo = (nome, volta) => (...a) => { ordem.push(nome); return volta?.(...a); };
  const servicos = ["gateway", "painel"].map((nome) => ({ rotulo: `revy-${nome}`, motor, workspace: ws }));
  const troca = {
    plataforma: "win32", ambiente: {}, dentroDe: () => null,
    git: (args, o) => (o.cwd === motor ? { status: 0, stdout: "aaa\n", stderr: "" } : git(args, o)),
    npm: passo("npm ci", () => ({ status: 0, stderr: "" })),
    runtime: ({ forcar } = {}) => { ordem.push(forcar ? "runtime à força" : "runtime"); return "instalado"; },
    pausar: passo("pausar"), retomar: passo("retomar", () => []), reiniciar: passo("reiniciar", (nomes) => nomes.map((nome) => ({ nome, subiu: true }))),
  };
  marcar();
  ordem.length = 0;
  assert.equal(await instalar({}, dep({ ...troca, registros: () => servicos })), SAIDA.ok, linhas.at(-1));
  assert.deepEqual(ordem, ["requisitos", "pausar", "npm ci", "runtime à força", "banco", "migrar", "retomar", "reiniciar", "banco", "migrar", "validarConfig", "servicos", "esperar"]);
  assert.ok(linhas.includes("a atualização de antes parou no meio: termino ela primeiro"));
  assert.equal(lerInstalacao({ motor }).atualizando, undefined);
  // Sem serviço registrado não há o que parar nem religar.
  marcar();
  ordem.length = 0;
  assert.equal(await instalar({}, dep(troca)), SAIDA.ok, linhas.at(-1));
  assert.deepEqual(ordem.slice(0, 5), ["requisitos", "npm ci", "runtime à força", "banco", "migrar"]);
  // Se ela não termina, o instalar para ali e a marca fica.
  marcar();
  ordem.length = 0;
  assert.equal(await instalar({}, dep({ ...troca, registros: () => servicos, npm: () => ({ status: 1, stderr: "sem rede" }) })), SAIDA.erro);
  assert.deepEqual(ordem, ["requisitos", "pausar", "retomar", "reiniciar"]);
  assert.match(linhas.at(-1), /npm ci falhou \(sem rede\)/);
  assert.equal(lerInstalacao({ motor }).atualizando, true);
});

test("instalacao.json anota se a pasta já tinha outras coisas, mesmo se a primeira rodada parou depois de criar o workspace", async (t) => {
  const casos = [
    [false, () => {}],
    [false, (ws) => mkdirSync(join(ws, "config"), { recursive: true })],
    [false, (ws) => { mkdirSync(join(ws, "config"), { recursive: true }); cpSync(join(raizDoMotor(), "modelos", "workspace", "config", "cliente.json"), join(ws, "config", "cliente.json")); writeFileSync(join(ws, ".DS_Store"), ""); }],
    [true, (ws) => { mkdirSync(ws); writeFileSync(join(ws, ".env"), "BRAIN_DB_SENHA=a-senha-de-antes\n"); }],
  ];
  for (const [esperado, preparar] of casos) {
    const semIdentidade = bancada(t, { identidade: false });
    const { motor, ws, dep } = semIdentidade;
    preparar(ws);
    assert.equal(await instalar({ workspace: ws }, dep()), SAIDA.faltaIdentidade);
    assert.equal(lerInstalacao({ motor }), null);
    for (let rodada = 0; rodada < 2; rodada++) {
      assert.equal(await instalar({ workspace: ws }, dep({ git: bancada(t).git })), SAIDA.faltaSenha);
      assert.equal(lerInstalacao({ motor }).jaTinhaConteudo, esperado);
    }
  }
});

test("runtime velho ou pela metade com os serviços de pé: não troca ao vivo, manda rodar o --atualizar; sem serviço deste motor, instala", async (t) => {
  const { motor, casa, ws, ordem, linhas, dep } = bancada(t);
  const registros = () => [{ rotulo: "revy-gateway", motor, workspace: ws }];
  for (const [version, qual] of [["2026.1.1", "2026.1.1"], ["2026.9.6", "2026.9.6 pela metade"], [null, "ausente"]]) {
    rmSync(join(motor, "runtime"), { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
    if (version) porRuntime(motor, version);
    if (version === "2026.9.6") rmSync(join(motor, "runtime", ".completo"));
    ordem.length = 0;
    assert.equal(await instalar({ workspace: ws }, dep({ registros })), SAIDA.erro);
    assert.equal(linhas.at(-1), `o OpenClaw deste motor está ${qual === "ausente" ? "ausente" : `na versão ${qual}`}, e o certo é 2026.9.6; os serviços estão registrados e podem estar usando a pasta. Não troquei nada: rode node ops/operacao/instalar.mjs --atualizar, que faz a troca e reinicia os serviços`);
    assert.deepEqual(ordem, ["requisitos"]);
    assert.equal(existsSync(ws), false);
  }
  const deAntes = () => [{ rotulo: "revy-gateway", motor: join(casa, "motor-que-sumiu"), workspace: ws }];
  assert.equal(await instalar({ workspace: ws }, dep({ registros: deAntes })), SAIDA.faltaSenha);
  assert.ok(ordem.includes("runtime"));
});

test("cliente.json sem local: true: o instalar recusa antes de criar nada, dizendo o campo; o que já foi instalado como local também", async (t) => {
  const { motor, ws, ordem, linhas, dep } = bancada(t);
  const arquivo = join(ws, "config", "cliente.json");
  mkdirSync(dirname(arquivo), { recursive: true });
  // O que alguém escreveria lendo só "perfil, prefixoUnits, rotuloMac e projetoBanco".
  writeFileSync(arquivo, JSON.stringify({ perfil: "bia", prefixoUnits: "bia-", rotuloMac: "dev.bia.", projetoBanco: "bia-banco" }));
  assert.equal(await instalar({ workspace: ws }, dep()), SAIDA.erro);
  assert.equal(linhas.at(-1), `${arquivo} não tem "local": true, e este instalador só faz instalação local. Não mexi em nada. Use nomes próprios neste workspace: ${COMO_TER_NOMES_PROPRIOS}`);
  assert.deepEqual(ordem, []);
  assert.equal(lerInstalacao({ motor }), null);
  writeFileSync(arquivo, JSON.stringify({ local: true, perfil: "bia", prefixoUnits: "bia-", rotuloMac: "dev.bia.", projetoBanco: "bia-banco" }));
  assert.equal(await instalar({ workspace: ws }, dep()), SAIDA.faltaSenha, linhas.at(-1));
  for (const local of [undefined, false]) {
    writeFileSync(arquivo, JSON.stringify({ local, perfil: "bia", prefixoUnits: "bia-", rotuloMac: "dev.bia.", projetoBanco: "bia-banco" }));
    assert.equal(await instalar({}, dep()), SAIDA.erro);
    assert.match(linhas.at(-1), /: local era true e agora (falta ou não vale|é false)\. Não mexi em nada\. Nesse arquivo, ponha "local": true e rode de novo/);
  }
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
  assert.deepEqual(args.slice(0, 5), ["compose", "-p", "teste-banco", "--env-file", join(ws, ".env")]);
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
  cpSync(join(raizDoMotor(), "site"), join(motor, "site"), { recursive: true });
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
  // É por esta config que o --desinstalar prova de quem é a pasta.
  assert.equal(donoDoPerfil(join(casa, ".openclaw-revy"), { motor }).dono, "daqui");
  assert.equal(donoDoPerfil(join(casa, ".openclaw-revy"), { motor: raizDoMotor() }).dono, "outra");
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
  assert.deepEqual(lerInstalacao({ motor }), { workspace: ws, dono: "jose", ...NOMES });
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

// ---- pasta que não é vazia nem desta instalação: recusa com 2, antes de criar qualquer coisa ----

const COMANDO_GIT = (cwd, ...args) => spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" } });

test("pasta que já é um repositório com remoto: recusa com 2 e não mexe em nada", async (t) => {
  const { ws, linhas, ordem, motor, dep } = bancada(t);
  mkdirSync(ws, { recursive: true });
  COMANDO_GIT(ws, "init", "-q");
  COMANDO_GIT(ws, "remote", "add", "origin", "https://exemplo.invalid/notas.git");
  writeFileSync(join(ws, "nota.md"), "minhas notas");
  const gitignoreAntes = existsSync(join(ws, ".gitignore"));
  assert.equal(await instalar({ workspace: ws }, dep()), SAIDA.uso);
  assert.match(linhas.join("\n"), /Não mexi em nada/);
  assert.deepEqual(ordem, []);
  assert.equal(existsSync(join(ws, ".gitignore")), gitignoreAntes);
  assert.equal(existsSync(join(ws, "config")), false);
  assert.equal(existsSync(arquivoDaInstalacao(motor)), false);
  assert.equal(readFileSync(join(ws, "nota.md"), "utf8"), "minhas notas");
});

test("pasta comum com arquivos: recusa com 2", async (t) => {
  const { ws, linhas, ordem, dep } = bancada(t);
  mkdirSync(ws, { recursive: true });
  writeFileSync(join(ws, "tcc.docx"), "x");
  assert.equal(await instalar({ workspace: ws }, dep()), SAIDA.uso);
  assert.match(linhas.join("\n"), /Não mexi em nada/);
  assert.deepEqual(ordem, []);
  assert.equal(existsSync(join(ws, "config")), false);
});

test("pasta vazia, ou só com o config/cliente.json, ou que não existe: segue", async (t) => {
  const { ws, dep } = bancada(t);
  mkdirSync(ws, { recursive: true });
  assert.equal(await instalar({ workspace: ws }, dep()), SAIDA.faltaSenha);
});

test("--workspace dentro do motor, o motor e a pasta pessoal: recusa com 2", async (t) => {
  const { motor, casa, linhas, ordem, dep } = bancada(t);
  mkdirSync(join(motor, "dentro"));
  for (const alvo of [motor, join(motor, "dentro"), casa, dirname(casa)]) {
    linhas.length = 0;
    assert.equal(await instalar({ workspace: alvo }, dep()), SAIDA.uso, alvo);
    assert.match(linhas.join("\n"), /Não mexi em nada/);
  }
  assert.deepEqual(ordem, []);
  assert.equal(existsSync(join(motor, "config")), false);
});

test("rodar de novo no próprio workspace, que já tem conteúdo, continua funcionando", async (t) => {
  const { ws, dep } = bancada(t);
  assert.equal(await instalar({ workspace: ws, dono: "ana" }, dep()), SAIDA.faltaSenha);
  assert.equal(await instalar({ workspace: ws }, dep()), SAIDA.faltaSenha);
  assert.equal(await instalar({}, dep()), SAIDA.faltaSenha);
});
