import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, parse, relative } from "node:path";
import { lerInstalacao, raizDoMotor } from "../comum/raizes.mjs";
import { SAIDA, SEM_INSTALACAO } from "./instalar-comum.mjs";
import { pastaDoPerfil } from "./instalar-donos.mjs";
import { atualizar, desinstalar, exigirApagavel } from "./instalar-manutencao.mjs";
import { principal } from "./instalar.mjs";
import { pastaDoServico as pastaDoWhatsapp } from "../conexoes/whatsapp-pessoal/comum.mjs";
import { CONJUNTO_LOCAL, estado as estadoDosServicos, parar as pararServicos, remover as removerServicos } from "./servico.mjs";
import { noIdioma } from "./instalar-idioma.mjs";

function temporaria(t, prefixo) {
  const pasta = mkdtempSync(join(tmpdir(), prefixo));
  t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  return pasta;
}

const CLIENTE = { local: true, perfil: "revy", prefixoUnits: "revy-", rotuloMac: "dev.revy.", projetoBanco: "revy-banco" };
const SENHA_DO_BANCO = "senha-do-banco-de-teste";
const DESINSTALAR = "node ops/operacao/instalar.mjs --desinstalar";
const PARAR = `parar ${CONJUNTO_LOCAL}`;
const apagarSim = async () => "apagar";
const NOMES = CLIENTE; // os que o instalar anota

// A config que o gateway.sh grava no perfil: o plugin fica no motor de quem o usa.
const configDoPerfil = (motor) => JSON.stringify({ plugins: { load: { paths: [`${motor.split("\\").join("/")}/ops/agente/plugin`] } } });
const semNada = { status: 1, stdout: "", stderr: "Error response from daemon: No such container: x" };

// Trava dos testes daqui para baixo: o desinstalar apaga de verdade, então tudo o que ele recebe é pasta temporária.
function soTemporaria(...pastas) {
  for (const p of pastas) {
    const r = relative(tmpdir(), p);
    assert.ok(r !== "" && !r.startsWith("..") && !isAbsolute(r), `fora da pasta temporária: ${p}`);
  }
}

// O OpenClaw instalado no motor, na versão dada.
function porRuntime(motor, version) {
  const pasta = join(motor, "runtime", "node_modules", "openclaw");
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, "package.json"), JSON.stringify({ version }));
  writeFileSync(join(motor, "runtime", ".completo"), version);
}

// Uma instalação pronta em pastas temporárias, com o ~/.openclaw padrão ao lado. Git, npm, docker e serviços são falsos.
function instalada(t, { cliente = CLIENTE, casa: casaDada, ws: wsDado, motor: motorDado } = {}) {
  const motor = motorDado ?? temporaria(t, "instalar-motor-");
  soTemporaria(motor);
  mkdirSync(motor, { recursive: true });
  writeFileSync(join(motor, "package.json"), JSON.stringify({ brain: { openclaw: "2026.9.6" } }));
  const casa = casaDada ?? temporaria(t, "instalar-casa-");
  const ordem = [];
  const linhas = [];
  const ws = wsDado ?? join(casa, "ws");
  soTemporaria(motor, casa, ws);
  mkdirSync(join(ws, "config"), { recursive: true });
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify(cliente));
  writeFileSync(join(ws, ".env"), `BRAIN_DB_SENHA=${SENHA_DO_BANCO}\nBRAIN_DB_PORTA=5999\n`);
  for (const [p, config] of [[".openclaw", "{}"], [".openclaw-revy", configDoPerfil(motor)]]) {
    mkdirSync(join(casa, p), { recursive: true });
    writeFileSync(join(casa, p, "openclaw.json"), config);
  }
  porRuntime(motor, "2026.9.6");
  mkdirSync(join(motor, "estado"), { recursive: true });
  const arquivo = join(motor, "estado", "instalacao.json");
  const nomes = Object.fromEntries(["local", "perfil", "prefixoUnits", "rotuloMac", "projetoBanco"].map((campo) => [campo, cliente[campo]]));
  const registro = { workspace: ws, dono: "ana", ...nomes, jaTinhaConteudo: false };
  const anotar = (campos = {}) => writeFileSync(arquivo, JSON.stringify({ ...registro, ...campos }));
  anotar();
  const docker = [];
  const gits = [];
  const dep = (troca = {}) => ({
    motor, casa, plataforma: "win32", dormir: async () => {},
    registros: () => CONJUNTO_LOCAL.map((nome) => ({ rotulo: `revy-${nome}`, motor, workspace: ws })),
    executar: (comando, args) => {
      assert.equal(comando, "docker");
      if (args.includes("inspect")) return semNada;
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
    runtime: ({ forcar } = {}) => { ordem.push(forcar ? "runtime à força" : "runtime"); return "em-dia"; },
    dentroDe: () => null,
    tirarTrava: ({ raiz }) => { assert.equal(raiz, ws); return false; },
    pausar: () => { ordem.push("pausar"); },
    retomar: () => { ordem.push("retomar"); return []; },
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
  return { motor, casa, ws, arquivo, registro, anotar, ordem, linhas, docker, gits, dep, migra, perfil: join(casa, ".openclaw-revy"), padrao: join(casa, ".openclaw", "openclaw.json") };
}

const RETOMAR = "se esta janela fechar antes do fim, rode node ops/operacao/instalar.mjs --atualizar de novo: ele termina a troca e liga os serviços";
const tagJaPuxada = (args) => ({ status: 0, stdout: args[0] === "rev-parse" ? "aaa\n" : "", stderr: "" });

test("--atualizar: tag estavel pelo puxarMotor, npm ci, runtime, migra e reinicia; nunca git pull", async (t) => {
  const { ordem, linhas, gits, dep, migra, arquivo, registro } = instalada(t);
  assert.equal(await atualizar(dep(migra)), SAIDA.ok);
  assert.ok(gits.some((a) => a.join(" ") === "fetch -q --force origin tag estavel"));
  assert.ok(gits.some((a) => a.join(" ") === "checkout -q --detach estavel"));
  assert.ok(!gits.some((a) => a.includes("pull")));
  assert.deepEqual(ordem, ["pausar", "npm ci", "runtime", "migrar", "retomar", "reiniciar gateway,painel"]);
  assert.deepEqual(linhas, [
    "motor: atualizado para a versão estável",
    RETOMAR,
    "serviços: parados durante a troca",
    "npm ci: ok",
    "OpenClaw 2026.9.6: em dia",
    "banco: migrado",
    "serviços: gateway e painel reiniciados",
  ]);
  assert.deepEqual(JSON.parse(readFileSync(arquivo, "utf8")), registro);
});

test("--atualizar fora do Windows: troca com os serviços de pé e só reinicia no fim", async (t) => {
  const { ordem, linhas, dep, migra } = instalada(t);
  assert.equal(await atualizar(dep({ ...migra, plataforma: "linux" })), SAIDA.ok);
  assert.deepEqual(ordem, ["npm ci", "runtime", "migrar", "reiniciar gateway,painel"]);
  ordem.length = 0;
  const npm = () => ({ status: 1, stderr: "sem rede" });
  assert.equal(await atualizar(dep({ ...migra, plataforma: "darwin", npm })), SAIDA.erro);
  assert.deepEqual(ordem, []);
  assert.doesNotMatch(linhas.at(-1), /religados/);
});

test("--atualizar em dia: não roda npm ci nem reinicia com o runtime igual", async (t) => {
  const { ordem, linhas, dep, migra } = instalada(t);
  assert.equal(await atualizar(dep({ ...migra, git: tagJaPuxada })), SAIDA.ok);
  assert.deepEqual(ordem, ["runtime"]);
  assert.deepEqual(linhas, ["motor: já está na versão estável", "OpenClaw 2026.9.6: em dia"]);
});

test("--atualizar em dia com o runtime velho: para os serviços, troca o runtime e religa; se a troca falha, religa também", async (t) => {
  const { motor, ordem, linhas, dep, migra, anotar } = instalada(t);
  porRuntime(motor, "2026.1.1");
  const runtime = () => { ordem.push("runtime"); return "instalado"; };
  const falha = () => { throw new Error("npm não instalou o OpenClaw 2026.9.6: EBUSY"); };
  assert.equal(await atualizar(dep({ ...migra, git: tagJaPuxada, runtime: falha })), SAIDA.erro);
  assert.deepEqual(ordem, ["pausar", "retomar", "reiniciar gateway,painel"]);
  assert.equal(linhas.at(-1), "a atualização parou: npm não instalou o OpenClaw 2026.9.6: EBUSY. Os serviços foram religados. Depois rode node ops/operacao/instalar.mjs --atualizar de novo");
  anotar();
  ordem.length = 0;
  assert.equal(await atualizar(dep({ ...migra, git: tagJaPuxada, runtime })), SAIDA.ok);
  assert.deepEqual(ordem, ["pausar", "runtime", "retomar", "reiniciar gateway,painel"]);
});

test("--atualizar que falha depois de parar os serviços: eles voltam, e a mensagem diz as duas coisas", async (t) => {
  const { ws, linhas, ordem, dep, migra } = instalada(t);
  const falhas = [
    [{ npm: () => ({ status: 1, stderr: "sem rede\n" }) }, "npm ci falhou"],
    [{ runtime: () => { throw new Error("npm não instalou o OpenClaw"); } }, "npm não instalou o OpenClaw"],
    [{ banco: () => ({ migrar: async () => { throw new Error("migração torta"); } }) }, "migração torta"],
    [{ pausar: () => { throw new Error("não desliguei a tarefa revy-vigia"); } }, "não desliguei a tarefa revy-vigia"],
  ];
  for (const [troca, motivo] of falhas) {
    ordem.length = 0;
    assert.equal(await atualizar(dep({ ...migra, ...troca })), SAIDA.erro);
    assert.deepEqual(ordem.slice(-2), ["retomar", "reiniciar gateway,painel"], motivo);
    assert.ok(linhas.at(-1).includes(motivo), linhas.at(-1));
    assert.ok(linhas.at(-1).includes(". Os serviços foram religados. "), linhas.at(-1));
  }
  const presas = { npm: () => ({ status: 1, stderr: "sem rede\n" }), retomar: () => ["vigia"], reiniciar: (nomes) => nomes.map((nome) => ({ nome, subiu: nome === "gateway" })) };
  assert.equal(await atualizar(dep({ ...migra, ...presas })), SAIDA.erro);
  assert.match(linhas.at(-1), /npm ci falhou .* E não religou: vigia, painel\. Rode: node ops\/operacao\/servico\.mjs instalar\. Depois rode/);
  assert.equal(await atualizar(dep({ ...migra, retomar: () => ["vigia"] })), SAIDA.erro);
  assert.equal(linhas.at(-1), "o motor está atualizado, mas não religou: vigia. Rode: node ops/operacao/servico.mjs instalar");
  assert.equal(existsSync(ws), true);
});

test("--atualizar cortado no meio com as tarefas desligadas: a rodada seguinte religa mesmo sem internet", async (t) => {
  const { arquivo, anotar, ordem, linhas, dep, migra } = instalada(t);
  anotar({ atualizando: true });
  assert.equal(await atualizar(dep({ ...migra, git: () => ({ status: 1, stdout: "", stderr: "" }) })), SAIDA.erro);
  assert.deepEqual(ordem, ["retomar", "reiniciar gateway,painel"]);
  assert.equal(linhas.at(-1), "não atualizei: offline. Os serviços foram religados");
  assert.equal(JSON.parse(readFileSync(arquivo, "utf8")).atualizando, true);
});

test("Ctrl-C no meio do npm ci: o npm cai, os serviços voltam e a marca fica para a rodada seguinte", async (t) => {
  const { motor, ordem, linhas, dep, migra } = instalada(t);
  const antes = process.listenerCount("SIGINT");
  const npm = () => {
    assert.equal(process.listenerCount("SIGINT"), antes + 1); // sem quem o segure, o sinal acabaria com este processo
    process.emit("SIGINT", "SIGINT");
    return { status: null, stderr: "" };
  };
  assert.equal(await atualizar(dep({ ...migra, npm })), SAIDA.erro);
  assert.deepEqual(ordem, ["pausar", "retomar", "reiniciar gateway,painel"]);
  assert.match(linhas.at(-1), /Os serviços foram religados\. Depois rode/);
  assert.equal(lerInstalacao({ motor }).atualizando, true);
  assert.equal(process.listenerCount("SIGINT"), antes);
});

test("a marca entra antes do git e sai quando nada mudou: em dia, sem internet ou sem conseguir trocar", async (t) => {
  const { motor, registro, dep, migra } = instalada(t);
  const marcas = [];
  const que = (quando) => (args) => {
    marcas.push(lerInstalacao({ motor }).atualizando);
    return { status: args[0] === quando ? 1 : 0, stdout: args[0] === "rev-parse" ? `${quando ? args[1] : "aaa"}\n` : "", stderr: "" };
  };
  for (const quando of [undefined, "fetch", "checkout"]) {
    assert.equal(await atualizar(dep({ ...migra, git: que(quando) })), quando ? SAIDA.erro : SAIDA.ok);
    assert.deepEqual(lerInstalacao({ motor }), registro);
  }
  assert.ok(marcas.length > 4 && marcas.every((m) => m === true), String(marcas));
});

test("runtime na versão certa mas instalado pela metade: o --atualizar em dia o refaz com os serviços parados", async (t) => {
  const { motor, ordem, dep, migra } = instalada(t);
  rmSync(join(motor, "runtime", ".completo"));
  assert.equal(await atualizar(dep({ ...migra, git: tagJaPuxada })), SAIDA.ok);
  assert.deepEqual(ordem, ["pausar", "runtime", "retomar", "reiniciar gateway,painel"]);
});

test("rodando de dentro do gateway ou do painel: atualizar e desinstalar recusam, porque cairiam junto", async (t) => {
  const { ordem, linhas, gits, dep, migra } = instalada(t);
  const perguntas = [];
  const dentroDe = (o) => { perguntas.push(o); return "painel"; };
  for (const acao of [() => atualizar(dep({ ...migra, dentroDe })), () => desinstalar({}, dep({ dentroDe })), () => desinstalar({ apagarDados: true }, dep({ dentroDe }))]) {
    assert.equal(await acao(), SAIDA.erro);
    assert.equal(linhas.at(-1), "este comando para os serviços e está rodando de dentro de um deles (painel): cairia junto, no meio. Não mexi em nada. Rode num terminal seu");
  }
  assert.equal(perguntas.length, 3);
  assert.deepEqual([ordem, gits], [[], []]);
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

test("--atualizar roda o git na pasta do motor, sem pergunta de credencial e com prazo", async (t) => {
  const { motor, dep, migra } = instalada(t);
  const gits = [];
  const executar = (comando, args, opcoes) => {
    assert.equal(comando, "git");
    gits.push(opcoes);
    return { status: 0, stdout: args[0] === "rev-parse" ? `${args[1]}\n` : "", stderr: "" };
  };
  assert.equal(await atualizar(dep({ ...migra, executar, git: undefined })), SAIDA.ok);
  assert.equal(gits.length, 4);
  assert.ok(gits.every(({ cwd, env, timeout }) => cwd === motor && env.GIT_TERMINAL_PROMPT === "0" && timeout > 0));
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
  const { ordem, linhas, dep, migra } = instalada(t);
  const npm = () => ({ status: 1, stderr: `npm error\nsem rede ${SENHA_DO_BANCO}\n\n` });
  assert.equal(await atualizar(dep({ ...migra, npm })), SAIDA.erro);
  assert.equal(linhas.at(-1), `o código novo já está no motor, mas a atualização parou: npm ci falhou (sem rede •••), e sem ele o gateway e o painel podem não abrir. Os serviços foram religados. Depois rode node ops/operacao/instalar.mjs --atualizar de novo`);
  assert.deepEqual(ordem, ["pausar", "retomar", "reiniciar gateway,painel"]);
  ordem.length = 0;
  const semBanco = { banco: () => ({ migrar: async () => { throw Object.assign(new Error("Banco fora do ar. Avise o dono."), { status: 503 }); } }) };
  assert.equal(await atualizar(dep({ ...semBanco, git: tagJaPuxada })), SAIDA.erro);
  assert.match(linhas.at(-1), /a atualização parou: o banco não respondeu; confira se o Docker está aberto\. Os serviços foram religados\. Depois rode/);
  assert.deepEqual(ordem, ["pausar", "npm ci", "runtime à força", "retomar", "reiniciar gateway,painel"]);
  ordem.length = 0;
  assert.equal(await atualizar(dep({ ...migra, git: tagJaPuxada })), SAIDA.ok);
  assert.deepEqual(ordem, ["pausar", "npm ci", "runtime à força", "migrar", "retomar", "reiniciar gateway,painel"]);
  ordem.length = 0;
  assert.equal(await atualizar(dep({ ...migra, git: tagJaPuxada })), SAIDA.ok);
  assert.deepEqual(ordem, ["runtime"]);
});

test("--atualizar com as variáveis de outro brain no shell: o pausar e o reiniciar não as recebem", async (t) => {
  const { ws, dep, migra } = instalada(t);
  const recebidos = [];
  const reiniciar = (nomes, o) => { recebidos.push(o); return nomes.map((nome) => ({ nome, subiu: true })); };
  const ambiente = { PATH: "x", BRAIN_PERFIL: "outro", BRAIN_WORKSPACE: "/outro", OPENCLAW_STATE_DIR: "/outro" };
  assert.equal(await atualizar(dep({ ...migra, reiniciar, pausar: (o) => { recebidos.push(o); }, ambiente })), SAIDA.ok);
  assert.equal(recebidos.length, 2);
  for (const r of recebidos) {
    assert.equal(r.raiz, ws);
    assert.equal(r.ambiente.BRAIN_WORKSPACE, ws);
    for (const k of ["BRAIN_PERFIL", "OPENCLAW_STATE_DIR"]) assert.equal(k in r.ambiente, false);
  }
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
  assert.deepEqual(ordem.slice(0, 2), ["parar gateway,painel,timer,timer-lento,vigia,whatsapp-pessoal", "remover"]);
  assert.deepEqual(recebidos, [{ raiz: ws, casa }]);
  ordem.length = 0;
  assert.equal(await desinstalar({}, dep({ ...d, plataforma: "linux" })), SAIDA.ok);
  assert.deepEqual(ordem, ["remover", "docker stop"]);
});

test("--desinstalar sem perfil no cliente.json, ou com perfil inválido, não apaga nada do OpenClaw", async (t) => {
  for (const perfil of [undefined, "", "../.openclaw", "x/../../fora", "REVY"]) {
    const { padrao, perfil: pasta, linhas, dep, anotar } = instalada(t, { cliente: { ...CLIENTE, perfil } });
    anotar({ perfil: undefined });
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
    [async () => "nao", "não digitou apagar: nada foi apagado", SAIDA.erro],
    [async () => "", "não digitou apagar: nada foi apagado", SAIDA.erro],
    [comCodigo("SEM_TERMINAL"), `sem terminal: rode \`${DESINSTALAR} --apagar-dados\` no seu terminal; nada foi apagado`, 2],
    [comCodigo("CANCELADO"), "cancelado: nada foi apagado", 130],
  ];
  const lista = [`vai sumir: ${ws}`, "vai sumir: volume revy-banco_dados", `vai sumir: ${arquivo}`, `vai sumir: ${perfil}`];
  for (const [ler, frase, codigo] of recusas) {
    linhas.length = 0;
    assert.equal(await desinstalar({ apagarDados: true }, dep({ ler })), codigo);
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

test("workspace ou motor dentro da pasta do perfil, ou com ela dentro: recusa antes de perguntar e nada muda", async (t) => {
  const casos = [
    ["o workspace", (casa) => ({ ws: join(casa, ".openclaw-revy", "workspace") })],
    ["o workspace", (casa) => ({ ws: casa })],
    ["o motor", (casa) => ({ motor: join(casa, ".openclaw-revy", "motor") })],
  ];
  for (const [oQue, onde] of casos) {
    const casa = temporaria(t, "instalar-casa-");
    const pastas = onde(casa);
    const { ws, motor, arquivo, perfil, ordem, linhas, dep } = instalada(t, { casa, ...pastas });
    for (const apagarDados of [false, true]) {
      assert.equal(await desinstalar({ apagarDados }, dep()), SAIDA.erro);
      assert.equal(linhas.at(-1), `${oQue} (${pastas.ws ?? pastas.motor}) e a pasta do OpenClaw (${perfil}) estão um dentro do outro: desinstalar apagaria os dois. Não mexi em nada. Apague à mão o que for do brain`);
    }
    for (const p of [arquivo, perfil, join(ws, ".env"), motor]) assert.equal(existsSync(p), true);
    assert.deepEqual(ordem, []);
  }
});

test("perfil que é link: recusa antes de mexer em qualquer coisa", async (t) => {
  const { casa, perfil, padrao, ordem, linhas, dep } = instalada(t);
  rmSync(perfil, { recursive: true, maxRetries: 9, retryDelay: 50 });
  symlinkSync(join(casa, ".openclaw"), perfil, "junction");
  assert.equal(await desinstalar({}, dep()), SAIDA.erro);
  assert.equal(linhas.at(-1), `não apago ${perfil}: é um link; tire o link e rode de novo`);
  assert.deepEqual(ordem, []);
  assert.equal(existsSync(padrao), true);
});

test("cliente.json que falta, não é local ou não diz os nomes: não mexe em nada, nem com os nomes padrão", async (t) => {
  const { ws, perfil, ordem, linhas, dep, migra, anotar } = instalada(t);
  anotar({ local: undefined, perfil: undefined, prefixoUnits: undefined, rotuloMac: undefined, projetoBanco: undefined });
  const casos = [null, { ...CLIENTE, local: false }, { ...CLIENTE, local: undefined }, { ...CLIENTE, prefixoUnits: undefined }, { ...CLIENTE, projetoBanco: "NÃO VALE" }];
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

test("perfil, serviço ou banco de outra instalação com os mesmos nomes: desinstalar e atualizar recusam, mesmo sem a pasta do perfil", async (t) => {
  const { motor, ws, perfil, ordem, linhas, dep, migra } = instalada(t);
  const outro = temporaria(t, "instalar-outro-motor-");
  const geradaPor = (m) => writeFileSync(join(perfil, "openclaw.json"), configDoPerfil(m));
  geradaPor(outro);
  for (const apagarDados of [false, true]) {
    assert.equal(await desinstalar({ apagarDados }, dep()), SAIDA.erro);
    assert.equal(linhas.at(-1), `${perfil} é de outra instalação deste computador (motor ${outro}). Não mexi em nada. Desinstale por lá`);
  }
  assert.equal(await atualizar(dep(migra)), SAIDA.erro);
  assert.match(linhas.at(-1), /é de outra instalação deste computador/);
  rmSync(perfil, { recursive: true, maxRetries: 9, retryDelay: 50 });
  const outroWs = temporaria(t, "instalar-outro-ws-");
  for (const dono of [{ motor: outro, workspace: ws }, { motor, workspace: outroWs }]) {
    const registros = () => [{ rotulo: "revy-timer", ...dono }];
    const frase = `o serviço revy-timer é de outra instalação deste computador (workspace ${dono.workspace}, motor ${dono.motor}). Não mexi em nada. Desinstale por lá`;
    for (const acao of [() => desinstalar({}, dep({ registros })), () => desinstalar({ apagarDados: true }, dep({ registros })), () => atualizar(dep({ ...migra, registros }))]) {
      assert.equal(await acao(), SAIDA.erro);
      assert.equal(linhas.at(-1), frase);
    }
  }
  // O container guarda de qual .env e de qual motor subiu.
  const rotulos = { "com.docker.compose.project.environment_file": join(outroWs, ".env"), "com.docker.compose.project.config_files": join(outro, "ops", "comum", "banco", "compose.yml") };
  const executar = (comando, args) => (args[0] === "inspect" ? { status: 0, stdout: JSON.stringify(rotulos), stderr: "" } : assert.fail(`não devia rodar ${args}`));
  assert.equal(await desinstalar({ apagarDados: true }, dep({ executar })), SAIDA.erro);
  assert.equal(linhas.at(-1), `o banco revy-banco é de outra instalação deste computador (workspace ${outroWs}, motor ${outro}). Não mexi em nada. Desinstale por lá`);
  assert.deepEqual(ordem, []);
  mkdirSync(perfil);
  // O de um motor que não existe mais não impede o resto, mas fica; o dele mesmo sai.
  geradaPor(join(outro, "sumiu"));
  assert.equal(await desinstalar({}, dep()), SAIDA.ok);
  assert.equal(existsSync(perfil), true);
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
    executar: (comando, args, { env }) => {
      if (args.includes("inspect")) return semNada;
      dockers.push({ comando, args, env });
      return { status: 0, stdout: "", stderr: "" };
    },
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
    if (pasta !== ws) return rmSync(pasta, { recursive: true, maxRetries: 9, retryDelay: 50 });
    rmSync(join(ws, "config"), { recursive: true, maxRetries: 9, retryDelay: 50 });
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

// ---- só sai o que se prova que é daqui ----
const FICOU = (perfil) => `OpenClaw: ${perfil} ficou, porque não dá para provar que é desta instalação; se for, apague à mão`;

test("perfil trocado no cliente.json depois de instalar: recusa antes de mexer, e o ~/.openclaw-dev de outra pessoa fica", async (t) => {
  const { casa, ws, perfil, ordem, linhas, dep, migra } = instalada(t);
  const pessoal = join(casa, ".openclaw-dev");
  mkdirSync(pessoal);
  writeFileSync(join(pessoal, "openclaw.json"), JSON.stringify({ plugins: { load: { paths: ["C:/meu/plugin"] } } }));
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ ...CLIENTE, perfil: "dev" }));
  for (const acao of [() => desinstalar({}, dep()), () => desinstalar({ apagarDados: true }, dep()), () => atualizar(dep(migra))]) {
    assert.equal(await acao(), SAIDA.erro);
    assert.equal(linhas.at(-1), `os nomes em ${join(ws, "config", "cliente.json")} não são os desta instalação: perfil era "revy" e agora é "dev". Não mexi em nada. Nesse arquivo, ponha "perfil": "revy" e rode de novo`);
  }
  assert.deepEqual(ordem, []);
  for (const p of [pessoal, perfil]) assert.equal(existsSync(p), true);
});

test("cada nome trocado, tirado ou inválido é dito com o valor de antes, e nada é tocado", async (t) => {
  const { ws, ordem, linhas, dep, migra } = instalada(t);
  for (const [campo, novo, agora] of [["local", undefined, "falta ou não vale"], ["local", false, "é false"], ["prefixoUnits", "novo-", 'é "novo-"'], ["rotuloMac", "dev.novo.", 'é "dev.novo."'], ["projetoBanco", "novo-banco", 'é "novo-banco"'], ["projetoBanco", "NÃO VALE", "falta ou não vale"], ["perfil", undefined, "falta ou não vale"]]) {
    writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ ...CLIENTE, [campo]: novo }));
    for (const acao of [() => desinstalar({}, dep()), () => atualizar(dep(migra))]) {
      assert.equal(await acao(), SAIDA.erro);
      assert.ok(linhas.at(-1).includes(`: ${campo} era ${JSON.stringify(NOMES[campo])} e agora ${agora}. Não mexi em nada. Nesse arquivo, ponha "${campo}": ${JSON.stringify(NOMES[campo])} e rode de novo`), linhas.at(-1));
    }
  }
  assert.deepEqual(ordem, []);
});

test("registro de antes de anotar o local (só os quatro nomes): o local: true do cliente.json passa, e o que falta é dito", async (t) => {
  const { ws, linhas, dep, migra, anotar } = instalada(t);
  anotar({ local: undefined });
  assert.equal(await atualizar(dep(migra)), SAIDA.ok, linhas.at(-1));
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ ...CLIENTE, local: undefined }));
  assert.equal(await atualizar(dep(migra)), SAIDA.erro);
  assert.match(linhas.at(-1), /^config\/cliente\.json de .+ falta ou não diz quais são os serviços e o banco/);
});

test("perfil cuja config não aponta este motor: a pasta fica, o resto da desinstalação segue e a saída diz onde ela está", async (t) => {
  const configs = ["{}", JSON.stringify({ plugins: { load: { paths: ["C:/x/ops/tetos-plugin"] } } }), '{"plugins": ', null];
  for (const config of configs) for (const apagarDados of [false, true]) {
    const { ws, perfil, linhas, ordem, dep } = instalada(t);
    const arquivo = join(perfil, "openclaw.json");
    if (config === null) rmSync(arquivo);
    else writeFileSync(arquivo, config);
    writeFileSync(join(perfil, "guarda.txt"), "fica");
    assert.equal(await desinstalar({ apagarDados }, dep({ ler: apagarSim })), SAIDA.ok, linhas.join("\n"));
    assert.equal(existsSync(join(perfil, "guarda.txt")), true, String(config));
    assert.ok(linhas.includes(FICOU(perfil)), linhas.join("\n"));
    assert.equal(linhas.includes(`vai ficar: ${perfil}`), apagarDados);
    assert.ok(!linhas.includes(`vai sumir: ${perfil}`));
    assert.ok(ordem.includes("remover"));
    assert.equal(existsSync(ws), !apagarDados);
  }
});

const ROTULOS = ({ ws, motor }) => ({ "com.docker.compose.project.environment_file": join(ws, ".env"), "com.docker.compose.project.config_files": join(motor, "ops", "comum", "banco", "compose.yml") });
// Docker falso: `rotulos` do container (null sem container), `volume` se o volume existe, `mudo` se não responde.
const dockerCom = ({ rotulos = null, volume = false, mudo = false }, rodados) => (comando, args) => {
  if (mudo) return { status: null, stdout: null, stderr: null, error: Object.assign(new Error("x"), { code: "ETIMEDOUT" }) };
  if (args[0] === "inspect") return rotulos ? { status: 0, stdout: JSON.stringify(rotulos), stderr: "" } : semNada;
  if (args[0] === "volume") return volume ? { status: 0, stdout: "[]", stderr: "" } : { status: 1, stdout: "[]", stderr: "Error response from daemon: get x: no such volume" };
  rodados.push(args.at(-1));
  return { status: 0, stdout: "", stderr: "" };
};

test("banco sem dono que se prove: o volume nunca é apagado nem o container parado, a pessoa é avisada e o resto segue", async (t) => {
  for (const docker of [{ volume: true }, { rotulos: {} }, { rotulos: ROTULOS({ ws: join(tmpdir(), "ws-que-sumiu"), motor: join(tmpdir(), "motor-que-sumiu") }) }]) {
    const { ws, perfil, linhas, dep } = instalada(t);
    const rodados = [];
    const d = () => dep({ ler: apagarSim, executar: dockerCom(docker, rodados) });
    assert.equal(await desinstalar({}, d()), SAIDA.ok, linhas.join("\n"));
    assert.ok(linhas.includes("banco: não mexi no revy-banco, porque não dá para provar que é desta instalação; se for, pare com docker stop revy-banco-banco-1"), linhas.join("\n"));
    assert.equal(await desinstalar({ apagarDados: true }, d()), SAIDA.ok);
    assert.ok(linhas.includes("vai ficar: volume revy-banco_dados"));
    assert.ok(linhas.includes("banco: não mexi no revy-banco, porque não dá para provar que é desta instalação; se for, apague com docker rm -f revy-banco-banco-1 e docker volume rm revy-banco_dados"));
    assert.deepEqual(rodados, []);
    for (const p of [ws, perfil]) assert.equal(existsSync(p), false);
  }
});

test("banco que os rótulos dizem ser daqui: sai, com o motor ou o workspace no mesmo lugar", async (t) => {
  const { motor, ws, dep } = instalada(t);
  const rodados = [];
  assert.equal(await desinstalar({ apagarDados: true }, dep({ ler: apagarSim, executar: dockerCom({ rotulos: ROTULOS({ ws, motor }) }, rodados) })), SAIDA.ok);
  assert.deepEqual(rodados, ["-v"]);
});

test("Docker que estoura o prazo: o volume não é apagado e a rodada seguinte, com ele de volta, termina", async (t) => {
  const { motor, ws, arquivo, linhas, dep } = instalada(t);
  const rodados = [];
  assert.equal(await desinstalar({ apagarDados: true }, dep({ ler: apagarSim, executar: dockerCom({ mudo: true }, rodados) })), SAIDA.erro);
  assert.ok(linhas.includes("volume revy-banco_dados: o Docker não respondeu; só apago se der para saber que é desta instalação"));
  assert.ok(!linhas.includes("vai sumir: volume revy-banco_dados"));
  assert.equal(linhas.at(-3), "não terminei: o volume revy-banco_dados não foi apagado: ETIMEDOUT; confira se o Docker está aberto");
  assert.deepEqual(rodados, []);
  for (const p of [join(ws, ".env"), arquivo]) assert.equal(existsSync(p), true);
  assert.equal(await desinstalar({ apagarDados: true }, dep({ ler: apagarSim, executar: dockerCom({ rotulos: ROTULOS({ ws, motor }) }, rodados) })), SAIDA.ok);
  assert.deepEqual(rodados, ["-v"]);
});

test("instalacao.json sem os nomes: nada se prova por eles; serviços e workspace saem, perfil e volume ficam", async (t) => {
  const { motor, ws, perfil, arquivo, linhas, dep } = instalada(t);
  writeFileSync(arquivo, JSON.stringify({ workspace: ws, dono: "ana", jaTinhaConteudo: false }));
  const rodados = [];
  const executar = dockerCom({ rotulos: ROTULOS({ ws, motor }) }, rodados);
  assert.equal(await desinstalar({ apagarDados: true }, dep({ ler: apagarSim, executar })), SAIDA.ok);
  assert.ok(linhas.includes(FICOU(perfil)));
  assert.deepEqual(rodados, []);
  assert.equal(existsSync(perfil), true);
  assert.equal(existsSync(ws), false);
});

test("perfil apagado pela metade, já sem a config que prova o dono: a rodada seguinte termina", async (t) => {
  const { perfil, linhas, dep } = instalada(t);
  writeFileSync(join(perfil, "preso.txt"), "x");
  const metade = async (pasta) => { soTemporaria(pasta); rmSync(join(pasta, "openclaw.json")); throw new Error("EBUSY: resource busy or locked"); };
  assert.equal(await desinstalar({}, dep({ apagar: metade })), SAIDA.erro);
  assert.equal(await desinstalar({}, dep()), SAIDA.ok);
  assert.equal(existsSync(perfil), false);
  assert.ok(linhas.includes(`OpenClaw: apaguei ${perfil}`));
});

// Uma pasta num disco que não está ligado agora.
const discoDesligado = () => (process.platform === "win32" ? `${[..."ZYXWVUTSRQPONMLKJIHG"].find((l) => !existsSync(`${l}:\\`))}:\\brain` : "/mnt/disco-que-nao-existe/brain");

test("dono num disco que não responde é desconhecido: o perfil e o volume ficam, e serviço que aponta para lá faz recusar", async (t) => {
  const longe = discoDesligado();
  const { perfil, ordem, linhas, dep, migra } = instalada(t);
  writeFileSync(join(perfil, "openclaw.json"), configDoPerfil(longe));
  const registros = () => [{ rotulo: "revy-gateway", motor: longe, workspace: longe }];
  for (const acao of [() => desinstalar({}, dep({ registros })), () => atualizar(dep({ ...migra, registros }))]) {
    assert.equal(await acao(), SAIDA.erro);
    assert.equal(linhas.at(-1), `o serviço revy-gateway aponta para ${longe}, num disco que não responde: não dá para saber de quem é. Não mexi em nada. Ligue o disco e rode de novo`);
  }
  assert.deepEqual(ordem, []);
  const rodados = [];
  assert.equal(await desinstalar({ apagarDados: true }, dep({ ler: apagarSim, executar: dockerCom({ rotulos: ROTULOS({ ws: longe, motor: longe }) }, rodados) })), SAIDA.ok);
  assert.deepEqual(rodados, []);
  assert.equal(existsSync(perfil), true);
});

test("como retomar sai na tela antes de parar os serviços", async (t) => {
  const { linhas, dep, migra } = instalada(t);
  let antes;
  assert.equal(await atualizar(dep({ ...migra, pausar: () => { antes = [...linhas]; } })), SAIDA.ok);
  assert.ok(antes.includes(RETOMAR), antes.join("\n"));
});

// O npm ci esvazia o node_modules antes de encher: com a janela fechada ali, estes comandos têm de abrir sem pacote nenhum.
test("o motor sem node_modules: --atualizar, --desinstalar e o instalar ainda abrem", (t) => {
  const copia = temporaria(t, "instalar-copia-");
  cpSync(join(raizDoMotor(), "ops"), join(copia, "ops"), { recursive: true, filter: (p) => !p.endsWith(".test.mjs") });
  cpSync(join(raizDoMotor(), "site"), join(copia, "site"), { recursive: true, filter: (p) => !p.endsWith(".test.mjs") }); // os textos nos dois idiomas
  cpSync(join(raizDoMotor(), "modelos", "workspace"), join(copia, "modelos", "workspace"), { recursive: true });
  cpSync(join(raizDoMotor(), "package.json"), join(copia, "package.json"));
  soTemporaria(copia);
  assert.equal(lerInstalacao({ motor: copia }), null); // sem instalação, nenhum dos dois passa da primeira conferência
  const env = Object.fromEntries(Object.entries(process.env).filter(([nome]) => !/^(BRAIN|OPENCLAW|REVY)_/.test(nome)));
  Object.assign(env, { HOME: copia, USERPROFILE: copia }); // o ~/brain desta máquina não entra
  for (const args of [["--atualizar"], ["--desinstalar"], ["senha"]]) {
    const r = spawnSync(process.execPath, [join(copia, "ops", "operacao", "instalar.mjs"), ...args], { cwd: copia, env, encoding: "utf8" });
    assert.equal(r.stderr.trim(), noIdioma("en", SEM_INSTALACAO)); // primeira vez, sem REVY_IDIOMA: inglês
    assert.equal(r.status, SAIDA.erro);
  }
});

test("plist ou unit estragado: com os nomes anotados, atualizar avisa e desinstalar remove; sem eles, diz o arquivo e não mexe em nada", async (t) => {
  const { motor, ws, arquivo, ordem, linhas, dep, migra } = instalada(t);
  const estragado = { rotulo: "revy-gateway", motor: null, workspace: null, arquivo: "/a/revy-gateway.service" };
  const registros = () => [estragado, { rotulo: "revy-painel", motor, workspace: ws }];
  assert.equal(await atualizar(dep({ ...migra, registros })), SAIDA.ok);
  assert.equal(linhas.at(-1), "aviso: o arquivo do serviço revy-gateway, /a/revy-gateway.service, está estragado; para refazer, rode node ops/operacao/servico.mjs instalar");
  assert.equal(await desinstalar({}, dep({ registros })), SAIDA.ok);
  assert.ok(ordem.includes("remover"));
  ordem.length = 0;
  writeFileSync(arquivo, JSON.stringify({ workspace: ws, dono: "ana" }));
  for (const acao of [() => desinstalar({}, dep({ registros })), () => atualizar(dep({ ...migra, registros }))]) {
    assert.equal(await acao(), SAIDA.erro);
    assert.equal(linhas.at(-1), "o arquivo do serviço revy-gateway, /a/revy-gateway.service, está estragado ou não deu para ler, e não dá para saber de quem é. Não mexi em nada. Se ele não serve mais, apague e rode de novo");
  }
  assert.deepEqual(ordem, []);
});

test("--apagar-dados num workspace que já tinha outras coisas antes de instalar, ou sem essa anotação: recusa antes de perguntar", async (t) => {
  const { ws, perfil, anotar, ordem, linhas, dep } = instalada(t);
  for (const [jaTinhaConteudo, motivo] of [[true, "a pasta já tinha outras coisas antes da instalação"], [undefined, "não está anotado se a pasta tinha outras coisas antes da instalação"]]) {
    anotar({ jaTinhaConteudo });
    assert.equal(await desinstalar({ apagarDados: true }, dep()), SAIDA.erro);
    assert.equal(linhas.at(-1), `não apago ${ws}: ${motivo}. Nada foi apagado. Rode ${DESINSTALAR}, sem o --apagar-dados, e depois apague à mão o que for do brain; o banco sai com docker rm -f revy-banco-banco-1 e docker volume rm revy-banco_dados`);
  }
  assert.deepEqual(ordem, []);
  for (const p of [ws, perfil]) assert.equal(existsSync(p), true);
  assert.equal(await desinstalar({}, dep()), SAIDA.ok);
});

test("workspace que sumiu ou está num disco desligado: diz para pôr de volta ou ligar o disco, e não mexe em nada", async (t) => {
  const { ws, arquivo, perfil, anotar, ordem, linhas, dep, migra } = instalada(t);
  rmSync(ws, { recursive: true, maxRetries: 9, retryDelay: 50 });
  for (const acao of [() => desinstalar({}, dep()), () => desinstalar({ apagarDados: true }, dep()), () => atualizar(dep(migra))]) {
    assert.equal(await acao(), SAIDA.erro);
    assert.equal(linhas.at(-1), `o workspace ${ws} não está mais lá: não mexi em nada. Se você mudou a pasta de lugar, ponha de volta ali e rode de novo; se ela foi apagada de vez, rode node ops/operacao/instalar.mjs, que diz como seguir`);
  }
  const longe = discoDesligado();
  for (const apagando of [undefined, true]) {
    anotar({ workspace: longe, apagando });
    assert.equal(await desinstalar({ apagarDados: true }, dep()), SAIDA.erro);
    assert.equal(linhas.at(-1), `o workspace ${longe} está num disco que não responde: não mexi em nada. Ligue o disco e rode de novo`);
  }
  assert.deepEqual(ordem, []);
  for (const p of [arquivo, perfil]) assert.equal(existsSync(p), true);
});

test("--atualizar sem serviço registrado (instalação que não terminou, ou depois de um --desinstalar): atualiza sem parar nem religar e manda rodar o instalar", async (t) => {
  const { arquivo, registro, ordem, gits, linhas, dep, migra } = instalada(t);
  const SEM_SERVICOS = "serviços: nenhum registrado, então nada foi parado nem religado. Para terminar a instalação e registrá-los, rode node ops/operacao/instalar.mjs";
  for (const plataforma of ["win32", "linux"]) {
    ordem.length = 0;
    assert.equal(await atualizar(dep({ ...migra, plataforma, registros: () => [] })), SAIDA.ok, linhas.at(-1));
    assert.deepEqual(ordem, ["npm ci", "runtime", "migrar"]);
    assert.equal(linhas.at(-1), SEM_SERVICOS);
    assert.ok(gits.some((a) => a[0] === "checkout"));
    assert.deepEqual(JSON.parse(readFileSync(arquivo, "utf8")), registro);
  }
  // Em dia: só o aviso.
  ordem.length = 0;
  assert.equal(await atualizar(dep({ ...migra, git: tagJaPuxada, registros: () => [] })), SAIDA.ok);
  assert.deepEqual(ordem, ["runtime"]);
  assert.equal(linhas.at(-1), SEM_SERVICOS);
});

test("a trava do git sai depois de os serviços pararem: no --atualizar do Windows e no --desinstalar que deixa o workspace", async (t) => {
  const { ws, ordem, linhas, dep, migra } = instalada(t);
  const tirarTrava = () => { ordem.push("trava"); return true; };
  const TIREI = `git do workspace: tirei a trava que um serviço deixou ao parar (${join(ws, ".git", "index.lock")})`;
  assert.equal(await atualizar(dep({ ...migra, tirarTrava })), SAIDA.ok);
  assert.deepEqual(ordem.slice(0, 3), ["pausar", "trava", "npm ci"]);
  assert.ok(linhas.includes(TIREI));
  ordem.length = 0;
  assert.equal(await atualizar(dep({ ...migra, tirarTrava, plataforma: "linux" })), SAIDA.ok);
  assert.ok(!ordem.includes("trava")); // lá os serviços seguem de pé
  ordem.length = 0;
  assert.equal(await desinstalar({}, dep({ tirarTrava })), SAIDA.ok);
  assert.deepEqual(ordem, [PARAR, "remover", PARAR, "trava", "docker stop"]);
  ordem.length = 0;
  assert.equal(await desinstalar({ apagarDados: true }, dep({ tirarTrava, ler: apagarSim })), SAIDA.ok);
  assert.ok(!ordem.includes("trava"));
});

test("--atualizar depois de um --desinstalar simples: diz que foi desinstalada e manda rodar o instalar, sem tocar em nada (R9)", async (t) => {
  const { arquivo, ordem, gits, linhas, dep, migra } = instalada(t);
  assert.equal(await desinstalar({}, dep()), SAIDA.ok, linhas.join("\n"));
  const registro = readFileSync(arquivo, "utf8");
  ordem.length = 0;
  gits.length = 0;
  assert.equal(await atualizar(dep({ ...migra, registros: () => [], banco: () => assert.fail("não devia abrir o banco") })), SAIDA.erro);
  assert.equal(linhas.at(-1), "esta instalação foi desinstalada (--desinstalar), então não atualizei nada. O próximo passo é instalar de novo: rode node ops/operacao/instalar.mjs");
  assert.doesNotMatch(linhas.at(-1), /Docker/);
  assert.deepEqual(ordem, []);
  assert.deepEqual(gits, []);
  assert.equal(readFileSync(arquivo, "utf8"), registro);
});

test("--atualizar sem serviço registrado: a linha de como retomar não promete ligar serviço (R9)", async (t) => {
  const { linhas, dep, migra } = instalada(t);
  assert.equal(await atualizar(dep({ ...migra, registros: () => [] })), SAIDA.ok, linhas.at(-1));
  assert.ok(!linhas.includes(RETOMAR), linhas.join("\n"));
  assert.ok(linhas.includes("se esta janela fechar antes do fim, rode node ops/operacao/instalar.mjs --atualizar de novo: ele termina a troca"), linhas.join("\n"));
});

test("--apagar-dados leva a sessão do WhatsApp pessoal, que mora fora do workspace", async (t) => {
  const { ws, casa, linhas, dep } = instalada(t);
  const sessao = pastaDoWhatsapp(ws, { casa, env: {} });
  mkdirSync(join(sessao, "sessoes", "ana"), { recursive: true });
  writeFileSync(join(sessao, "sessoes", "ana", "creds.json"), "{}");
  assert.equal(await desinstalar({ apagarDados: true }, dep({ ler: async () => "apagar" })), SAIDA.ok, linhas.join("\n"));
  assert.equal(existsSync(sessao), false);
  assert.ok(linhas.includes(`vai sumir: ${sessao}`));
  assert.ok(linhas.includes(`WhatsApp pessoal: apaguei ${sessao}`));
});

test("--apagar-dados avisa que a chave dos backups some junto com o .env", async (t) => {
  const { ws, linhas, dep } = instalada(t);
  writeFileSync(join(ws, ".env"), `${readFileSync(join(ws, ".env"), "utf8")}\nBACKUP_CHAVE=segredo\n`);
  await desinstalar({ apagarDados: true }, dep({ ler: async () => "nao" }));
  assert.ok(linhas.some((l) => /BACKUP_CHAVE.*guarde a chave antes/.test(l)));
  assert.ok(!linhas.join("\n").includes("segredo"));
});
