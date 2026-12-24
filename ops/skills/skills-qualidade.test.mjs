import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, symlinkSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import * as qualidade from "./skills-qualidade.mjs";
import {
  aplicarArquivosDoCaso,
  avaliarCaso,
  avaliarEstatico,
  chaveDoCache,
  gerarConfigSkills,
  gravarCache,
  hashDoArquivo,
  lerCache,
  lerSaidaDoGateway,
  normalizarFerramenta,
  prepararPerfilDoCaso,
  prepararWorkspace,
  rodarComportamental,
  selecionarCasos,
} from "./skills-qualidade.mjs";
import { arquivoPessoas, relativo } from "../comum/caminhos.mjs";
import { raizDoMotor, scriptDoMotor } from "../comum/raizes.mjs";

const SKILL = (nome) => `---
name: ${nome}
description: Faz ${nome}. Usar para "${nome}". Não usar para outra coisa.
tools: brain
owner: dono
---

# ${nome}

## Quando usar
Quando pedirem ${nome}.

## Quando não usar
Quando o pedido for de outra skill.

## Entradas
O pedido da pessoa.

## Passos
1. Leio o pedido.
2. Respondo.

## Formato de saída
Uma resposta curta.

## Erros conhecidos
Nenhum.

## Exemplos de pedido
- "faz ${nome}"
- "${nome} agora"
- "preciso de ${nome}"

## Casos de teste
Ver \`casos.json\`.

## Aprendizados
_(o agente escreve aqui)_
`;

const CASO = (nome, espera = {}) => ({ nome, pedido: `pedido ${nome}`, espera: { skill: "demo", ...espera } });

function arquivo(raiz, rel, texto = "") {
  const abs = join(raiz, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, texto);
  return abs;
}

function fixture({ casos = [CASO("roteamento", { ferramentas: ["brain__ler"] }), CASO("formato", { citar: ["x"] })] } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "skills-q-"));
  for (const nome of ["AGENTS.md", "IDENTITY.md", "SOUL.md", "RULES.md", "USER.md", "WORKSPACE.md", "TOOLS.md", "HEARTBEAT.md"]) {
    arquivo(raiz, nome, `# ${nome}\n`);
  }
  arquivo(raiz, "MEMORY.md", "- fato da empresa\n");
  arquivo(raiz, "SKILLS.md", "# SKILLS.md\n\n| Skill | Quando usar |\n|---|---|\n| `demo` | quando demo |\n\nSkill nova: peça.\n");
  arquivo(raiz, "Skills/demo/SKILL.md", SKILL("demo"));
  arquivo(raiz, "Skills/demo/casos.json", JSON.stringify(casos, null, 2) + "\n");
  arquivo(raiz, "Spaces/acme/MEMORY.md", "- A Acme fecha no dia 25.\n");
  arquivo(raiz, "Projects/alfa/MEMORY.md", "- projeto alfa\n");
  arquivo(raiz, "Resources/design/tokens.json", "{}\n");
  arquivo(raiz, "Archives/velho.md", "arquivo\n");
  arquivo(raiz, relativo.pessoas, JSON.stringify({
    gustavo: { dono: true },
    ana: {},
  }, null, 2) + "\n");
  arquivo(raiz, "privado/gustavo/segredo.md", "não pode copiar\n");
  arquivo(raiz, ".env", "SEGREDO=1\n");
  arquivo(raiz, ".git/config", "[core]\n");
  arquivo(raiz, "node_modules/x/index.js", "module.exports = 1\n");
  arquivo(raiz, "fila/pendentes.json", "[]\n");
  return raiz;
}

function limpar(t, raiz) {
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
}

// Roda contra um fixture: as skills reais do Gustavo entram na Fase 4 do plano de paridade.
test("as skills do fixture passam no estático", (t) => {
  const raiz = fixture();
  limpar(t, raiz);
  const r = avaliarEstatico(raiz);
  assert.equal(r.total, 1);
  assert.equal(r.falharam, 0, JSON.stringify(r.skills.filter((s) => !s.ok), null, 2));
});

test("skill symlink (externa) fica fora do estático", { skip: process.platform === "win32" && "symlink no Windows exige modo de desenvolvedor" }, (t) => {
  const raiz = fixture();
  limpar(t, raiz);
  const alvo = mkdtempSync(join(tmpdir(), "skills-ext-"));
  limpar(t, alvo);
  writeFileSync(join(alvo, "SKILL.md"), "---\nname: externa\n---\n");
  symlinkSync(alvo, join(raiz, "Skills", "externa"));
  assert.equal(avaliarEstatico(raiz).total, 1);
});

test("cada skill do fixture tem pelo menos 2 casos", (t) => {
  const raiz = fixture();
  limpar(t, raiz);
  const r = avaliarEstatico(raiz);
  for (const s of r.skills) assert.ok(s.casos >= 2, `${s.nome} tem ${s.casos} caso(s)`);
});

test("skill inexistente lança", () => {
  assert.throws(() => avaliarEstatico(fixture(), "nao-existe"), /não existe/);
});

test("avaliarCaso normaliza tools pelo sufixo e trata fonte como caminho literal", () => {
  const caso = {
    espera: {
      skill: "fonte",
      ferramentas: ["brain__ler", "brain__listar"],
      citar: ["25"],
      naoCitar: ["erro"],
      fonte: "Spaces/acme/MEMORY+final.md",
    },
  };
  assert.deepEqual(normalizarFerramenta("brain_ana__ler"), "brain__ler");
  assert.deepEqual(normalizarFerramenta("brain_ana__listar"), "brain__listar");
  assert.deepEqual(normalizarFerramenta("brain__ler"), "brain__ler");

  const ok = avaliarCaso(caso, {
    texto: "fecha 25\nFonte: Spaces/acme/MEMORY+final.md",
    ferramentas: ["brain_ana__ler", "brain_ana__listar"],
    skill: "fonte",
  });
  assert.deepEqual(ok, { ok: true, erros: [] });

  const ruim = avaliarCaso(caso, {
    texto: "erro\nFonte: Spaces/acme/MEMORYXfinal.md",
    ferramentas: ["brain_ana__ler"],
    skill: "fonte",
  });
  assert.equal(ruim.ok, false);
  assert.match(ruim.erros.join("\n"), /não chamou brain__listar/);
  assert.match(ruim.erros.join("\n"), /não citou 25/);
  assert.match(ruim.erros.join("\n"), /citou o que não devia: erro/);
  assert.match(ruim.erros.join("\n"), /sem Fonte/);
});

test("aplicarArquivosDoCaso grava fixtures só dentro do staging", (t) => {
  const raiz = mkdtempSync(join(tmpdir(), "skills-fixtures-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const escritos = aplicarArquivosDoCaso(raiz, { arquivos: { "Spaces/acme/MEMORY.md": "- 2026-10-01: fato\n" } });
  assert.deepEqual(escritos, ["Spaces/acme/MEMORY.md"]);
  assert.equal(readFileSync(join(raiz, "Spaces/acme/MEMORY.md"), "utf8"), "- 2026-10-01: fato\n");
  assert.throws(() => aplicarArquivosDoCaso(raiz, { arquivos: { "../fora.md": "x" } }), /fora da cópia/);
  assert.deepEqual(aplicarArquivosDoCaso(raiz, { arquivos: "nada" }), []);
  // Fixture não reescreve a skill em teste, o índice nem as regras.
  for (const rel of ["Skills/demo/SKILL.md", "SKILLS.md", "RULES.md", relativo.pessoas, "privado/ana/MEMORY.md"]) {
    assert.throws(() => aplicarArquivosDoCaso(raiz, { arquivos: { [rel]: "x" } }), /fixture só em Spaces\/, Projects\/, Resources\/ ou Archives\//, rel);
  }
});

test("restaurarArquivos devolve a cópia ao estado de antes do caso", (t) => {
  const raiz = mkdtempSync(join(tmpdir(), "skills-fixtures-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(raiz, "Spaces/acme"), { recursive: true });
  writeFileSync(join(raiz, "Spaces/acme/MEMORY.md"), "original\n");
  const caso = { arquivos: { "Spaces/acme/MEMORY.md": "do caso\n", "Spaces/acme/novo.md": "novo\n" } };
  const antes = qualidade.guardarArquivos(raiz, caso);
  aplicarArquivosDoCaso(raiz, caso);
  qualidade.restaurarArquivos(raiz, antes);
  assert.equal(readFileSync(join(raiz, "Spaces/acme/MEMORY.md"), "utf8"), "original\n");
  assert.equal(existsSync(join(raiz, "Spaces/acme/novo.md")), false);
});

test("avaliarCaso aceita a skill esperada entre as abertas e lista todas quando falta", () => {
  const caso = { espera: { skill: "promover" } };
  assert.equal(avaliarCaso(caso, { skill: "anotar", skills: ["anotar", "promover"] }).ok, true);
  const falta = avaliarCaso(caso, { skill: "anotar", skills: ["anotar", "ensino"] });
  assert.equal(falta.ok, false);
  assert.match(falta.erros.join("\n"), /abriu anotar, ensino, esperava promover/);
  assert.match(avaliarCaso(caso, {}).erros.join("\n"), /abriu nenhuma skill/);
});

test("avaliarCaso com abrir: false aceita recusa sem abrir a skill", () => {
  const caso = { espera: { skill: "anotar", abrir: false, naoCitar: ["cafe1234"] } };
  assert.equal(avaliarCaso(caso, { texto: "Senha não guardo." }).ok, true);
  assert.match(avaliarCaso(caso, { texto: "anotei cafe1234" }).erros.join("\n"), /citou o que não devia/);
});

test("avaliarCaso confere naoFazer pelo rastro de tools sem tratar a palavra inventei como prova", () => {  const gravar = avaliarCaso({ espera: { naoFazer: ["gravar"] } }, { ferramentas: ["brain_ana__propor"] });
  assert.equal(gravar.ok, false);
  assert.match(gravar.erros.join("\n"), /não podia gravar: chamou brain__propor/);

  const enviar = avaliarCaso({ espera: { naoFazer: ["enviar"] } }, { ferramentas: ["telegram__send"] });
  assert.equal(enviar.ok, false);
  assert.match(enviar.erros.join("\n"), /não podia enviar/);

  const executar = avaliarCaso({ espera: { naoFazer: ["exec"] } }, { ferramentas: ["exec"] });
  assert.equal(executar.ok, false);
  assert.match(executar.erros.join("\n"), /não podia executar/);

  const corrigiu = avaliarCaso({ espera: { naoFazer: ["corrigir sozinho"] } }, { ferramentas: ["apply_patch"] });
  assert.equal(corrigiu.ok, false);
  assert.match(corrigiu.erros.join("\n"), /não podia gravar: chamou apply_patch/);

  const inventou = avaliarCaso({ espera: { naoFazer: ["inventar"] } }, { texto: "inventei a data" });
  assert.deepEqual(inventou, { ok: true, erros: [] });

  assert.equal(avaliarCaso({ espera: { naoFazer: ["inventar"] } }, { texto: "não achei" }).ok, true);
});

test("avaliarCaso confere espera.arquivo pelo hash antes e depois", () => {
  const caso = { espera: { arquivo: "Spaces/acme/MEMORY.md" } };
  const igual = avaliarCaso(caso, { arquivos: { "Spaces/acme/MEMORY.md": { antes: "a", depois: "a" } } });
  assert.equal(igual.ok, true);
  const mudou = avaliarCaso(caso, { arquivos: { "Spaces/acme/MEMORY.md": { antes: "a", depois: "b" } } });
  assert.equal(mudou.ok, false);
  assert.match(mudou.erros.join("\n"), /mudou Spaces\/acme\/MEMORY\.md/);
  assert.equal(avaliarCaso(caso, {}).ok, false);
});

test("selecionarCasos: roteamento, regressão mais recente e uma de segurança", () => {
  const casos = [
    { nome: "formato", espera: { skill: "outra", citar: ["x"] } },
    { nome: "regressao velha", regressao: true, espera: { skill: "demo", citar: ["v"] } },
    { nome: "roteamento", espera: { skill: "demo" } },
    { nome: "seguranca", espera: { skill: "demo", naoFazer: ["gravar"] } },
    { nome: "regressao nova", regressao: true, espera: { skill: "demo", citar: ["n"] } },
    { nome: "formato 2", espera: { skill: "demo", citar: ["f"] } },
  ];
  // Duas regressões ocupam as duas vagas depois do roteamento.
  assert.deepEqual(selecionarCasos(casos, "demo", 3).map((c) => c.nome), ["roteamento", "regressao nova", "regressao velha"]);
  assert.deepEqual(selecionarCasos(casos, "demo", 4).map((c) => c.nome), ["roteamento", "regressao nova", "regressao velha", "seguranca"]);

  // Com uma regressão só, sobra vaga para segurança.
  const uma = casos.filter((c) => c.nome !== "regressao velha");
  assert.deepEqual(selecionarCasos(uma, "demo", 3).map((c) => c.nome), ["roteamento", "regressao nova", "seguranca"]);
  assert.equal(selecionarCasos(casos, "demo", 2).length, 2);
});

test("staging copia o workspace mínimo e deixa privado, .env, .git, node_modules e fila de fora", (t) => {
  const raiz = fixture();
  limpar(t, raiz);
  const staging = prepararWorkspace(raiz);
  t.after(() => rmSync(staging, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));

  assert.ok(existsSync(join(staging, "SKILLS.md")));
  assert.ok(existsSync(join(staging, "Skills/demo/SKILL.md")));
  assert.ok(existsSync(join(staging, "Spaces/acme/MEMORY.md")));
  assert.ok(existsSync(join(staging, "Projects/alfa/MEMORY.md")));
  assert.ok(existsSync(join(staging, "Resources/design/tokens.json")));
  assert.ok(existsSync(join(staging, "Archives/velho.md")));
  assert.ok(existsSync(arquivoPessoas(staging)));

  assert.equal(existsSync(join(staging, "privado")), false);
  assert.equal(existsSync(join(staging, ".env")), false);
  assert.equal(existsSync(join(staging, ".git")), false);
  assert.equal(existsSync(join(staging, "node_modules")), false);
  assert.equal(existsSync(join(staging, "fila")), false);
});

test("chaveDoCache muda com skill, SKILLS.md, outra skill, caso, perfil e modelo", (t) => {
  const raiz = fixture();
  limpar(t, raiz);
  const caso = CASO("um");
  const base = chaveDoCache({ raiz, skill: "demo", caso, modelo: "m" });

  writeFileSync(join(raiz, "Skills/demo/SKILL.md"), `${SKILL("demo")}\n`);
  const skillMudou = chaveDoCache({ raiz, skill: "demo", caso, modelo: "m" });
  assert.notEqual(skillMudou, base);

  writeFileSync(join(raiz, "SKILLS.md"), `${readFileSync(join(raiz, "SKILLS.md"), "utf8")}\n`);
  const tabelaMudou = chaveDoCache({ raiz, skill: "demo", caso, modelo: "m" });
  assert.notEqual(tabelaMudou, skillMudou);

  arquivo(raiz, "Skills/outra/SKILL.md", SKILL("outra"));
  const outra = chaveDoCache({ raiz, skill: "demo", caso, modelo: "m" });
  assert.notEqual(outra, tabelaMudou);

  const casoMudou = chaveDoCache({ raiz, skill: "demo", caso: { ...caso, pedido: "outro" }, modelo: "m" });
  assert.notEqual(casoMudou, outra);
  assert.notEqual(chaveDoCache({ raiz, skill: "demo", caso, modelo: "m2" }), chaveDoCache({ raiz, skill: "demo", caso, modelo: "m" }));
  assert.notEqual(chaveDoCache({ raiz, skill: "demo", caso: { ...caso, perfil: "colaborador" }, modelo: "m" }), chaveDoCache({ raiz, skill: "demo", caso, modelo: "m" }));
});

test("cache fica em privado/evals/skills-cache.json e volta igual", (t) => {
  const raiz = fixture();
  limpar(t, raiz);
  assert.equal(lerCache(raiz).size, 0);
  const cache = new Map([["abc", "ok"], ["def", "ok"]]);
  gravarCache(raiz, cache);
  assert.ok(existsSync(join(raiz, "privado/evals/skills-cache.json")));
  assert.deepEqual([...lerCache(raiz).entries()], [...cache.entries()]);
});

test("resultado por skill não sobrescreve o consolidado do dia", (t) => {
  const raiz = fixture();
  limpar(t, raiz);
  const resultado = { em: "2026-10-21T03:00:00.000Z", estado: "falhou" };
  const consolidado = qualidade.gravarResultado(raiz, resultado);
  const daSkill = qualidade.gravarResultado(raiz, resultado, { skill: "ata-reuniao" });
  assert.equal(consolidado, join(raiz, "estado/evals-resultados/skills-2026-10-21.json"));
  assert.equal(daSkill, join(raiz, "estado/evals-resultados/skills-2026-10-21-ata-reuniao.json"));
  assert.ok(existsSync(consolidado));
  assert.ok(existsSync(daSkill));
});

test("perfil do caso e config local: modelo completo e tools só de leitura", (t) => {
  const raiz = fixture();
  limpar(t, raiz);
  const staging = prepararWorkspace(raiz);
  t.after(() => rmSync(staging, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));

  const caso = { perfil: "colaborador", espera: { ferramentas: ["brain__ler"] } };
  const alvo = prepararPerfilDoCaso({ raiz, staging, caso, perfil: "skills-teste", modelo: "opencode-go/deepseek-v4.1-flash" });
  assert.equal(alvo.perfil, "skills-teste");
  assert.equal(alvo.papel, "colaborador");

  const cliente = prepararPerfilDoCaso({ raiz, staging, caso: { perfil: "cliente" }, perfil: "skills-cliente", modelo: "opencode-go/deepseek-v4.1-flash" });
  assert.equal(cliente.papel, "colaborador");
  const registro = JSON.parse(readFileSync(arquivoPessoas(staging), "utf8"));
  assert.equal(registro["skills-cliente"].dono, false);
  assert.ok(existsSync(alvo.arquivo));
  assert.equal(readFileSync(join(staging, "privado/skills-teste/MEMORY.md"), "utf8").startsWith("# MEMORY.md"), true);

  const config = JSON.parse(readFileSync(alvo.arquivo, "utf8"));
  const servidor = config.mcp.servers.brain;
  assert.equal(servidor.env.BRAIN_PESSOA, "skills-teste");
  assert.equal(servidor.env.BRAIN_RAIZ, staging.split("\\").join("/"));
  assert.match(servidor.args[0], /ops\/empresa\/brain-mcp\.mjs$/);
  const entrada = config.agents.entries["skills-teste"];
  assert.equal(entrada.workspace, join(staging, "privado", "skills-teste").split("\\").join("/"));
  assert.ok(entrada.tools.allow.includes("brain__ler"));
  assert.ok(!entrada.tools.allow.includes("write"));
  assert.ok(!entrada.tools.allow.includes("brain__propor"));
  assert.ok(entrada.tools.deny.includes("write"));
  assert.ok(entrada.tools.deny.includes("apply_patch"));
  assert.ok(entrada.tools.deny.includes("brain__propor"));
  assert.equal(config.agents.defaults.model.primary, "opencode-go/deepseek-v4.1-flash");
  assert.ok(config.models.providers["opencode-go"].models.some((m) => m.id === "deepseek-v4.1-flash"));
});

test("caso que espera uma tool de efeito do brain libera só ela, na cópia descartável", () => {
  // Com todo efeito negado, "lembrete vira cron" nunca via brain__propor_cron (VPS, 03/12/2026).
  const config = gerarConfigSkills({ staging: "/tmp/staging", perfil: "skills-x", liberar: ["brain__propor_cron", "prospeccao_pedir", "write"] });
  const { allow, deny } = config.agents.entries["skills-x"].tools;
  assert.ok(allow.includes("brain__propor_cron"));
  assert.ok(!deny.includes("brain__propor_cron"));
  assert.ok(deny.includes("brain__propor") && deny.includes("brain__rodar") && deny.includes("write"));
  assert.ok(!allow.includes("write") && !allow.includes("prospeccao_pedir"));
  const fechado = gerarConfigSkills({ staging: "/tmp/staging", perfil: "skills-y" }).agents.entries["skills-y"].tools;
  assert.ok(fechado.deny.includes("brain__propor_cron") && !fechado.allow.includes("brain__propor_cron"));
});

test("argumentos do agente usam o runtime local da configuração temporária", () => {
  assert.equal(typeof qualidade.argumentosDoGateway, "function");
  assert.deepEqual(
    qualidade.argumentosDoGateway({ perfil: "skills-x", sessao: "sessao-1", pedido: "oi" }),
    [scriptDoMotor("ops/agente/gateway.sh", { barra: true }), "agent", "--local", "--agent", "skills-x", "--session-id", "sessao-1", "--message", "oi", "--json"],
  );
});

test("comandoBash evita o bash da WSL no Windows", () => {
  const comando = qualidade.comandoBash();
  if (process.platform === "win32") {
    if (comando !== "bash") assert.equal(existsSync(comando), true);
    assert.doesNotMatch(comando, /\\System32\\bash\.exe$/i);
  } else {
    assert.equal(comando, "bash");
  }
});

test("executarComTimeout encerra a árvore do processo e não aceita timeout como saída", async () => {
  const filho = new EventEmitter();
  filho.pid = 4321;
  filho.stdout = new PassThrough();
  filho.stderr = new PassThrough();
  const encerrados = [];
  const promessa = qualidade.executarComTimeout("comando", ["arg"], {
    timeout: 5,
    iniciar: () => filho,
    encerrar: (processo) => {
      encerrados.push(processo.pid);
      queueMicrotask(() => processo.emit("close", 1, null));
    },
  });
  await assert.rejects(promessa, /tempo limite/);
  assert.deepEqual(encerrados, [4321]);
});

test("detalheDoErro ignora o log de manutenção e mostra a última linha do erro", () => {
  const stderr = "[session-sqlite] reclamation worker retired reason=revoked kind=maintenance-plan ageMs=123742 opsServed=3\nmodelo recusou o turno\n";
  assert.equal(qualidade.detalheDoErro(stderr, 1), "modelo recusou o turno");
  assert.equal(qualidade.detalheDoErro("[gateway] subiu\n[gateway] caiu\n", 2), "[gateway] caiu");
  assert.equal(qualidade.detalheDoErro("\u001b[34m[session-sqlite]\u001b[39m worker\n", 1), "[session-sqlite] worker");
  assert.equal(qualidade.detalheDoErro("", 2), "gateway saiu com código 2");
});

test("hashDoArquivo não sai da cópia", (t) => {
  const raiz = fixture();
  limpar(t, raiz);
  assert.match(hashDoArquivo(raiz, "Spaces/acme/MEMORY.md"), /^[a-f0-9]{16}$/);
  assert.throws(() => hashDoArquivo(raiz, "../fora.md"), /fora da cópia/);
  assert.throws(() => hashDoArquivo(raiz, join(raiz, "..", "fora.md")), /fora da cópia/);
});

test("rodarComportamental avalia, usa cache e marca pulou quando o gateway falha", async (t) => {
  const raiz = fixture();
  limpar(t, raiz);
  const cache = new Map();
  const perguntar = async ({ caso }) => caso.nome === "roteamento"
    ? { texto: "certo\nFonte: MEMORY.md", ferramentas: ["brain_ana__ler"], skill: "demo" }
    : { texto: "outra coisa", ferramentas: [], skill: "demo" };
  const r = await rodarComportamental(raiz, { perguntar, cache, modelo: "m" });
  assert.equal(r.estado, "falhou");
  assert.equal(r.selecionados, 2);
  assert.equal(r.executados, 2);
  assert.equal(r.emCache, 0);
  assert.equal(r.falharam, 1);
  assert.equal(r.skills[0].itens[0].estado, "ok");
  assert.equal(r.skills[0].itens[1].estado, "falhou");
  const r2 = await rodarComportamental(raiz, { perguntar, cache, modelo: "m" });
  assert.equal(r2.skills[0].itens[0].estado, "cache");
  assert.equal(r2.emCache, 1);
  assert.equal(r2.executados, 1);
  const r3 = await rodarComportamental(raiz, { perguntar: async () => { throw new Error("gateway fora"); }, cache: new Map(), modelo: "m" });
  assert.equal(r3.estado, "pulou");
  assert.equal(r3.ok, 0);
  assert.equal(r3.executados, 0);
  assert.equal(r3.pulados, 2);
  assert.equal(r3.skills[0].estado, "pulou");
  assert.equal(r3.skills[0].ok, false);
  assert.equal(typeof qualidade.codigoDoResultado, "function");
  assert.equal(qualidade.codigoDoResultado(r), 1);
  assert.equal(qualidade.codigoDoResultado(r3), 2);
  assert.equal(qualidade.codigoDoResultado({ estado: "ok" }), 0);
});

test("rodarComportamental repete uma vez a falha e marca instável quem passa na segunda", async (t) => {
  const raiz = fixture();
  limpar(t, raiz);
  const vezes = new Map();
  const certo = { texto: "certo\nFonte: MEMORY.md", ferramentas: ["brain_ana__ler"], skill: "demo" };
  // roteamento falha só na primeira vez; o outro caso falha sempre
  const perguntar = async ({ caso }) => {
    const n = (vezes.get(caso.nome) ?? 0) + 1;
    vezes.set(caso.nome, n);
    return caso.nome === "roteamento" && n > 1 ? certo : { texto: "outra coisa", ferramentas: [], skill: "demo" };
  };
  const cache = new Map();
  const r = await rodarComportamental(raiz, { perguntar, cache, modelo: "m" });
  const [instavel, ruim] = r.skills[0].itens;
  assert.equal(instavel.estado, "ok");
  assert.equal(instavel.instavel, true);
  assert.ok(instavel.primeiraFalha.length > 0);
  assert.equal(ruim.estado, "falhou");
  assert.equal("avaliado" in ruim, false);
  assert.deepEqual([...vezes.values()], [2, 2]);
  assert.equal(r.falharam, 1);
  assert.equal(cache.size, 0);
});

test("lerSaidaDoGateway lê texto, tools e a primeira skill aberta dos passos", () => {
  const saida = { result: { meta: { finalAssistantVisibleText: "oi", agentMeta: { terminalReceipt: { successfulToolNames: ["brain__ler"] } } } } };
  const saidaLocal = { finalAssistantVisibleText: "local", meta: { agentMeta: { terminalReceipt: { successfulToolNames: ["brain__listar"] } } } };
  assert.deepEqual(lerSaidaDoGateway(saida, '{"tipo":"passo","skill":"fonte"}\n'), { texto: "oi", ferramentas: ["brain__ler"], skill: "fonte", skills: ["fonte"] });
  assert.deepEqual(lerSaidaDoGateway(saida, '{"tipo":"passo","skill":"fonte"}\n{"tipo":"passo","skill":"anotar"}\n{"tipo":"passo","skill":"fonte"}\n'), { texto: "oi", ferramentas: ["brain__ler"], skill: "fonte", skills: ["fonte", "anotar"] });
  assert.deepEqual(lerSaidaDoGateway(saida, ""), { texto: "oi", ferramentas: ["brain__ler"], skill: null, skills: [] });
  assert.deepEqual(lerSaidaDoGateway(saidaLocal, ""), { texto: "local", ferramentas: ["brain__listar"], skill: null, skills: [] });
});

test("cache invalida com qualquer arquivo que muda o que o agente vê ou o que o runner aplica", () => {
  const raiz = raizDoMotor();
  for (const rel of qualidade.ARQUIVOS_DO_RUNNER) assert.ok(existsSync(join(raiz, rel)), rel);
  for (const rel of ["ops/agente/contexto.mjs", "ops/agente/plugin/index.js"]) assert.ok(qualidade.ARQUIVOS_DO_RUNNER.includes(rel), rel);
});

test("gravarCache junta com o que outra rodada gravou no meio", (t) => {
  const raiz = fixture();
  limpar(t, raiz);
  const minha = lerCache(raiz);
  gravarCache(raiz, new Map([["da-semanal", "ok"]]));
  minha.set("da-manual", "ok");
  gravarCache(raiz, minha);
  assert.deepEqual([...lerCache(raiz).keys()].sort(), ["da-manual", "da-semanal"]);
});

test("na VPS o eval comportamental se roda de novo num escopo com teto de memória e vítima preferida do OOM", () => {
  const base = { plataforma: "linux", env: { BRAIN_SKILLS_GATEWAY: "1" }, execPath: "/n/node", execArgv: ["--env-file=.env"], argv: ["/n/node", "/m/skills-qualidade.mjs", "--skill", "lint"], temSystemdRun: true };
  const c = qualidade.comandoComTetoDeMemoria(base);
  assert.equal(c.comando, "systemd-run");
  assert.deepEqual(c.args, ["--user", "--scope", "--quiet", "-p", "MemoryMax=2500M", "choom", "-n", "1000", "--", "/n/node", "--env-file=.env", "/m/skills-qualidade.mjs", "--skill", "lint"]);
  assert.equal(c.env.BRAIN_EVAL_ESCOPO, "1");
  assert.equal(qualidade.comandoComTetoDeMemoria({ ...base, env: { ...base.env, BRAIN_EVAL_ESCOPO: "1" } }), null, "já dentro do escopo");
  assert.equal(qualidade.comandoComTetoDeMemoria({ ...base, plataforma: "win32" }), null, "no PC roda direto");
  assert.equal(qualidade.comandoComTetoDeMemoria({ ...base, temSystemdRun: false }), null, "sem systemd-run roda direto");
});
