// config/cliente.json: nomes por VPS. Fixture em pasta temporária; nunca o config/cliente.json real, que o motor
// sozinho não tem.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { MODULOS, avisoDoCliente, claudeNoChat, containerDoBanco, lerCliente, moduloLigado, perfilDoOpenClaw, pastaNavegador, pastaNavegadorClaudeCode, problemasDoCliente } from "./cliente.mjs";
import { lerErros } from "./erros.mjs";

const pastaVazia = () => mkdtempSync(join(tmpdir(), "cliente-"));
function pastaCom(cliente) {
  const raiz = pastaVazia();
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), typeof cliente === "string" ? cliente : JSON.stringify(cliente));
  return raiz;
}

test("sem cliente.json, padrões genéricos", () => {
  const c = lerCliente(pastaVazia());
  assert.equal(c.prefixoUnits, "brain-");
  assert.equal(c.projetoBanco, "brain-banco");
  assert.equal(c.canalMotor, "estavel");
  assert.equal(c.rotuloMac, "dev.brain.");
  assert.equal(c.pastaDados, ".local/share/brain");
  assert.equal(c.prefixoBranch, "claude");
  assert.equal(c.nome, "Brain");
  assert.equal(c.usuarioSsh, null);
});

test("cliente legado mantém banco, container e as duas pastas de navegador", () => {
  const c = lerCliente(pastaCom({ projetoBanco: "gustavo-banco", pastaDados: ".local/share/gustavo-brain" }));
  assert.equal(containerDoBanco(c), "gustavo-banco-banco-1");
  assert.equal(pastaNavegador(c, "/h"), posix.join("/h", ".local/share/gustavo-brain/navegador"));
  assert.equal(pastaNavegadorClaudeCode(c, "/h"), posix.join("/h", ".local/share/gustavo-brain/navegador-claude-code"));
});

test("canalMotor inválido registra e usa o padrão", () => {
  const erros = [];
  assert.equal(lerCliente(pastaCom({ canalMotor: "dev" }), { registrar: (_, e) => erros.push(e) }).canalMotor, "estavel");
  assert.equal(erros[0].tipo, "cliente-invalido");
  assert.equal(erros[0].origem, "agente");
});

test("esperarTestes e voltarSozinho: desligados no padrão, e só true liga", () => {
  const vazio = lerCliente(pastaVazia());
  assert.deepEqual([vazio.esperarTestes, vazio.voltarSozinho], [false, false]);
  const c = lerCliente(pastaCom({ esperarTestes: true, voltarSozinho: "sim" }), { registrar: () => {} });
  assert.deepEqual([c.esperarTestes, c.voltarSozinho], [true, false]);
});

test("campo de tipo errado vale o padrão e os outros continuam", () => {
  const erros = [];
  const c = lerCliente(pastaCom({ nome: "Escritório", prefixoUnits: 7, pastaDados: "../fora" }), { registrar: (_, e) => erros.push(e) });
  assert.equal(c.nome, "Escritório");
  assert.equal(c.prefixoUnits, "brain-");
  assert.equal(c.pastaDados, ".local/share/brain");
  assert.equal(erros.length, 2);
});

test("cliente.json que não é JSON não derruba: registra e vale tudo padrão", () => {
  const erros = [];
  const c = lerCliente(pastaCom("{ quebrado"), { registrar: (_, e) => erros.push(e) });
  assert.equal(c.prefixoUnits, "brain-");
  assert.equal(erros.length, 1);
});

test("com o registrarErro de verdade, cliente inválido grava no log do mês e não lança", () => {
  const raiz = pastaCom({ canalMotor: "dev" });
  assert.equal(lerCliente(raiz).canalMotor, "estavel");
  assert.equal(lerErros(raiz, { origem: "agente" }).filter((e) => e.tipo === "cliente-invalido").length, 1);
});

test("sem modulos, tudo desligado e sem aviso", () => {
  const erros = [];
  const c = lerCliente(pastaCom({ nome: "Gustavo", canalMotor: "main" }), { registrar: (_, e) => erros.push(e) });
  assert.deepEqual(c.modulos, {});
  assert.equal(erros.length, 0);
  assert.equal(moduloLigado("pessoas", pastaCom({ nome: "Gustavo" })), false);
});

test("modulos liga só chave conhecida com true", () => {
  const erros = [];
  const raiz = pastaCom({ modulos: { pessoas: true, voz: false, fila: "sim", inventado: true } });
  const c = lerCliente(raiz, { registrar: (_, e) => erros.push(e) });
  assert.deepEqual(c.modulos, { pessoas: true });
  assert.equal(erros.length, 2, "fila não booleano e inventado desconhecido");
  assert.ok(erros.every((e) => e.tipo === "cliente-invalido"));
  assert.equal(moduloLigado("pessoas", raiz), true);
  assert.equal(moduloLigado("voz", raiz), false);
});

test("modulos que não é objeto vale tudo desligado e os outros campos continuam", () => {
  const erros = [];
  const c = lerCliente(pastaCom({ nome: "Escritório", modulos: ["pessoas"] }), { registrar: (_, e) => erros.push(e) });
  assert.deepEqual(c.modulos, {});
  assert.equal(c.nome, "Escritório");
  assert.equal(erros.length, 1);
});

test("MODULOS tem as 18 peças: as 10 da fase 2, as contas do Claude, o desenvolvedor, o bot por agente, os ajudantes, o WhatsApp pessoal, as rotinas por evento, o guardar como skill e a prospecção", () => {
  assert.deepEqual(MODULOS, ["pessoas", "fila", "whatsapp", "telegramMultipessoa", "memoriaProjetos", "coletaFontes", "entrevista", "voz", "rotinas", "promocaoMemoria", "contasClaude", "desenvolvedor", "telegramAgentes", "subagentes", "whatsappPessoal", "rotinasEvento", "guardarSkill", "prospeccao"]);
  const raiz = pastaVazia();
  assert.equal(moduloLigado("prospeccao", raiz), false);
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { prospeccao: true } }));
  assert.equal(moduloLigado("prospeccao", raiz), true);
  assert.ok(Object.isFrozen(MODULOS));
});

test("ocultar aceita só telas conhecidas; sem ele, nada some", () => {
  assert.deepEqual(lerCliente(pastaVazia()).ocultar, []);
  assert.deepEqual(lerCliente(pastaCom({ ocultar: ["tela", "whatsapp"] })).ocultar, ["tela", "whatsapp"]);
  const erros = [];
  assert.deepEqual(lerCliente(pastaCom({ ocultar: ["tela", "mapa"] }), { registrar: (_, e) => erros.push(e) }).ocultar, []);
  assert.equal(erros.length, 1);
});

test("terminal: padrão ligado; só aceita booleano", () => {
  assert.equal(lerCliente(pastaVazia()).terminal, true);
  assert.equal(lerCliente(pastaCom({ terminal: false })).terminal, false);
  assert.equal(lerCliente(pastaCom({ terminal: "não" }), { registrar: () => {} }).terminal, true);
});

test("claudeSemTerminal: padrão desligado; o Claude do Chat vale com terminal ou com ele", () => {
  assert.equal(lerCliente(pastaVazia()).claudeSemTerminal, false);
  assert.equal(lerCliente(pastaCom({ claudeSemTerminal: "sim" }), { registrar: () => {} }).claudeSemTerminal, false);
  assert.equal(claudeNoChat(lerCliente(pastaVazia())), true);
  assert.equal(claudeNoChat(lerCliente(pastaCom({ terminal: false }))), false);
  assert.equal(claudeNoChat(lerCliente(pastaCom({ terminal: false, claudeSemTerminal: true }))), true);
});

test("esteira: sem o campo vale o padrão; válido é lido; inválido cai no padrão", () => {
  // Padrão vazio: quem instala diz os donos no cliente.json (o do dono traz os dele).
  const padrao = { donosMain: [], orgsBarradas: [], qaBarrado: [] };
  assert.deepEqual(lerCliente(pastaVazia()).esteira, padrao);
  assert.deepEqual(lerCliente(pastaCom({ esteira: { donosMain: ["a"], orgsBarradas: [] } })).esteira, { donosMain: ["a"], orgsBarradas: [], qaBarrado: [] });
  const doDono = { donosMain: ["gustavocardoso"], orgsBarradas: ["AcmeLabs"], qaBarrado: ["AcmeLabs/caixa-de-ferramentas"] };
  assert.deepEqual(lerCliente(pastaCom({ esteira: doDono })).esteira, doDono);
  const erros = [];
  const c = lerCliente(pastaCom({ esteira: { donosMain: "x", orgsBarradas: [] } }), { registrar: (_, e) => erros.push(e) });
  assert.deepEqual(c.esteira, padrao);
  assert.equal(erros.length, 1);
});

test("esteira.qaBarrado: opcional (sem ele vale o padrão e o resto do arquivo fica); lista lida; inválida derruba o bloco para o padrão", () => {
  const avisos = [];
  const sem = lerCliente(pastaCom({ esteira: { donosMain: ["a", "b"], orgsBarradas: ["Org"] } }), { registrar: (_, e) => avisos.push(e) });
  assert.deepEqual(sem.esteira, { donosMain: ["a", "b"], orgsBarradas: ["Org"], qaBarrado: [] });
  assert.equal(avisos.length, 0, "sem o campo não é erro");
  assert.deepEqual(lerCliente(pastaCom({ esteira: { donosMain: ["a"], orgsBarradas: [], qaBarrado: ["dono/repo"] } })).esteira.qaBarrado, ["dono/repo"]);
  assert.deepEqual(lerCliente(pastaCom({ esteira: { donosMain: ["a"], orgsBarradas: [], qaBarrado: [] } })).esteira.qaBarrado, []);
  for (const ruim of ["AcmeLabs/caixa-de-ferramentas", [""], [1], null]) {
    const erros = [];
    const c = lerCliente(pastaCom({ esteira: { donosMain: ["a"], orgsBarradas: [], qaBarrado: ruim } }), { registrar: (_, e) => erros.push(e) });
    assert.deepEqual(c.esteira, { donosMain: [], orgsBarradas: [], qaBarrado: [] }, JSON.stringify(ruim));
    assert.equal(erros.length, 1);
  }
});

test("esteira.sensivel: opcional; lista lida; inválida derruba o bloco para o padrão", () => {
  const ler = (sensivel, erros = []) => lerCliente(pastaCom({ esteira: { donosMain: ["a"], orgsBarradas: [], sensivel } }), { registrar: (_, e) => erros.push(e) }).esteira;
  assert.deepEqual(ler(["src/pagamento/"]).sensivel, ["src/pagamento/"]);
  assert.equal("sensivel" in ler(undefined), false);
  for (const ruim of ["src/", [1], [""], null]) {
    const erros = [];
    assert.equal("sensivel" in ler(ruim, erros), false, JSON.stringify(ruim));
    assert.equal(erros.length, 1);
  }
});

test("local e perfil: padrão false e null; o modelo da instalação local liga os dois", () => {
  assert.equal(lerCliente(pastaVazia()).local, false);
  assert.equal(lerCliente(pastaVazia()).perfil, null);
  const c = lerCliente(pastaCom({ local: true, perfil: "revy" }));
  assert.equal(c.local, true);
  assert.equal(c.perfil, "revy");
});
test("perfil inválido vale null e registra", () => {
  const erros = [];
  assert.equal(lerCliente(pastaCom({ perfil: "Revy X" }), { registrar: (_, e) => erros.push(e) }).perfil, null);
  assert.equal(erros.length, 1);
});
test("perfilDoOpenClaw: BRAIN_PERFIL vence; senão o do cliente.json; senão vazio", () => {
  const raiz = pastaCom({ perfil: "revy" });
  assert.equal(perfilDoOpenClaw({ env: { BRAIN_PERFIL: "x" }, raiz }), "x");
  assert.equal(perfilDoOpenClaw({ env: {}, raiz }), "revy");
  assert.equal(perfilDoOpenClaw({ env: { BRAIN_WORKSPACE: raiz } }), "revy");
  assert.equal(perfilDoOpenClaw({ env: {}, raiz: pastaVazia() }), "");
});

test("repos: sem o campo, listas vazias; válido é lido; slug ou dono torto derruba o bloco para o padrão", () => {
  assert.deepEqual(lerCliente(pastaVazia()).repos, { soLeitura: [], donos: [] });
  const doDono = { donos: ["gustavocardoso"], soLeitura: ["AcmeLabs/caixa-de-ferramentas"] };
  assert.deepEqual(lerCliente(pastaCom({ repos: doDono })).repos, { soLeitura: ["AcmeLabs/caixa-de-ferramentas"], donos: ["gustavocardoso"] });
  assert.deepEqual(lerCliente(pastaCom({ repos: { donos: ["acme"] } })).repos, { soLeitura: [], donos: ["acme"] });
  assert.deepEqual(lerCliente(pastaCom({ repos: {} })).repos, { soLeitura: [], donos: [] });
  for (const ruim of [{ soLeitura: ["../x"] }, { soLeitura: ["a/b/c"] }, { soLeitura: "AcmeLabs/caixa-de-ferramentas" }, { donos: ["a/b"] }, { donos: [""] }, { donos: ["-x"] }, [], null]) {
    const erros = [];
    const c = lerCliente(pastaCom({ repos: ruim }), { registrar: (_, e) => erros.push(e) });
    assert.deepEqual(c.repos, { soLeitura: [], donos: [] }, JSON.stringify(ruim));
    assert.equal(erros.length, 1, JSON.stringify(ruim));
  }
  // o padrão é congelado: ninguém muda a lista de todos por engano
  assert.throws(() => { lerCliente(pastaVazia()).repos.soLeitura.push("x/y"); });
});

test("problemasDoCliente: arquivo ilegível, campo repos inválido e config certa", () => {
  assert.deepEqual(problemasDoCliente(pastaCom("{ quebrado")).map((p) => p.campo), ["arquivo"]);
  assert.deepEqual(problemasDoCliente(pastaCom([1])).map((p) => p.campo), ["arquivo"]);
  const repos = problemasDoCliente(pastaCom({ nome: "Escritório", repos: { soLeitura: ["sem-barra"] } }));
  assert.deepEqual(repos.map((p) => p.campo), ["repos"]);
  assert.match(repos[0].frase, /repos inválido/);
  assert.deepEqual(problemasDoCliente(pastaCom({ nome: "Escritório", repos: { soLeitura: ["empresa/app"], donos: ["eu"] }, modulos: { pessoas: true } })), []);
  assert.deepEqual(problemasDoCliente(pastaVazia()), []);
  assert.equal(avisoDoCliente("repos"), "A config do cliente (config/cliente.json) tem um erro no campo repos: a trava dos repos só leitura está desligada.");
  assert.match(avisoDoCliente("arquivo"), /config\/cliente\.json.*não abre.*trava dos repos só leitura está desligada/);
  assert.match(avisoDoCliente("nome"), /campo nome: ele voltou ao padrão/);
});
