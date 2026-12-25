// Rotina de agente vira conversa no painel: o lado do timer (abre a conversa e enfileira) e o do painel (roda no Claude
// Code, grava a resposta e entrega). Claude Code, entrega e conversas falsos; um teste com o banco de verdade.
import { idiomaDeTeste } from "../testes/idioma-de-teste.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarConversas } from "../empresa/conversas.mjs";
import { lerAvisos } from "../operacao/avisos.mjs";
import { PREAMBULO, rodarDevidos } from "../aprovacao/crons.mjs";
import { CLAUDE_CODE } from "../agente/modelo.mjs";
import { motorDoAgente } from "../../site/servidor/conversa-agente.mjs";
import { arquivoCronsLog } from "../comum/caminhos.mjs";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { filaEmMemoria, filaNoBanco } from "./fila.mjs";
import { chatDasRotinas, criarRotinasNoChat, falaDaRotina, rodaNoPainel, tituloDaRotina } from "./no-chat.mjs";

const T = Date.parse("2026-12-17T12:00:30Z"); // quinta, 9h em SP
const ID = "22222222-2222-4222-8222-222222222222";
const DEV = "zq-programa-913";
const CRON = { id: "mxq7y5dt-99206a", pessoa: "gustavo", nome: "Prospecção da manhã", agente: "prospeccao", horario: "0 9 * * 1-5", pedido: "Enfileirar as aberturas do dia", enviaPara: [], aprovadoEm: "2026-12-16T14:21:59.792Z" };

function raiz(t, { modulo = true, crons = [CRON], bloco = { modelo: "claude-code-deepseek", esforco: "max" } } = {}) {
  const r = mkdtempSync(join(tmpdir(), "no-chat-"));
  t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  execFileSync("git", ["init", "-q", r]);
  mkdirSync(join(r, "config"));
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos: { prospeccao: modulo } }));
  writeFileSync(join(r, "config", "pessoas.json"), JSON.stringify({ gustavo: { dono: true } }));
  writeFileSync(join(r, "config", "agentes.json"), JSON.stringify({ agentes: {
    prospeccao: { nome: "Prospecção", personagem: "prospeccao", faz: "", instrucoes: "", contas: [], prospeccao: bloco },
    financas: { nome: "Finanças", personagem: "financas", faz: "", instrucoes: "", contas: [] },
    // Agente de esteira com id inventado: a regra não pode depender do nome "desenvolvedor".
    [DEV]: { nome: "Programa", personagem: "trabalho", faz: "", instrucoes: "", contas: [], esteira: {} },
  } }));
  writeFileSync(join(r, "config", "crons.json"), JSON.stringify(crons));
  return r;
}

// Conversas em memória com a mesma regra do registrar: cria com o título, depois só acrescenta.
function conversasFalsas() {
  const todas = new Map();
  return {
    todas,
    async registrar(pessoa, entrada, { titulo } = {}) {
      const c = todas.get(entrada.id) ?? { pessoa, titulo: titulo ?? "?", agente: entrada.agente, modelo: entrada.modelo, esforco: entrada.esforco, contaClaude: entrada.contaClaude, mensagens: [] };
      c.mensagens.push(...entrada.mensagens);
      todas.set(entrada.id, c);
      return { id: entrada.id };
    },
  };
}

test("título e primeira mensagem: o nome da rotina e o dia em SP; o pedido marcado como da rotina", () => {
  assert.equal(tituloDaRotina(CRON, T), "Rotina: Prospecção da manhã — 17/12");
  assert.equal(tituloDaRotina({ ...CRON, nome: undefined, pedido: "x".repeat(80) }, T), `Rotina: ${"x".repeat(49)}… — 17/12`);
  assert.deepEqual(falaDaRotina(CRON, T), { role: "user", texto: CRON.pedido, rotina: { id: CRON.id, nome: "Prospecção da manhã", titulo: "Rotina: Prospecção da manhã — 17/12" }, quando: T });
});

test("o título da conversa da rotina sai no idioma de quem é a rotina, com o dia na ordem dele", (t) => {
  idiomaDeTeste(t, { instalacao: "pt", dono: "ana", perfis: { ana: "en" } });
  assert.equal(tituloDaRotina({ ...CRON, pessoa: "ana" }, T), "Routine: Prospecção da manhã — 12/17");
  assert.equal(tituloDaRotina({ ...CRON, pessoa: "rui" }, T), "Rotina: Prospecção da manhã — 17/12");
});

test("rodaNoPainel: só agente de Prospecção com o módulo ligado", (t) => {
  const r = raiz(t);
  assert.equal(rodaNoPainel(r, CRON), true);
  assert.equal(rodaNoPainel(r, { ...CRON, agente: "financas" }), false);
  assert.equal(rodaNoPainel(r, { ...CRON, agente: undefined }), false);
  assert.equal(rodaNoPainel(raiz(t, { modulo: false }), CRON), false);
});

test("rodaNoPainel: todo agente cujo chat roda no Claude Code (esteira, prospecção ligada), a mesma regra do chat", (t) => {
  for (const modulo of [true, false]) {
    const r = raiz(t, { modulo });
    for (const agente of ["prospeccao", "financas", DEV]) {
      assert.equal(rodaNoPainel(r, { ...CRON, agente }), motorDoAgente(r, "gustavo", agente).soClaudeCode === true, `${agente} com o módulo ${modulo}`);
    }
    assert.equal(rodaNoPainel(r, { ...CRON, agente: DEV }), true, "o agente de esteira sempre roda no Claude Code");
    assert.equal(rodaNoPainel(r, { ...CRON, agente: "zq-sumiu-404" }), false, "agente que não existe não vai ao painel");
    assert.equal(rodaNoPainel(r, { ...CRON, agente: "revy" }), false, "a Revy segue no gateway");
  }
});

// O bug da rotina do Desenvolvedor (19 dez 2026): a rotina rodava no gateway e a continuação no painel ia ao Claude Code,
// que abria outra sessão sem o histórico. A rotina tem de rodar no mesmo motor do chat do agente, na mesma conversa.
test("rotina de agente de esteira: não passa pelo gateway; roda no Claude Code na conversa que o chat continua", async (t) => {
  const crons = [{ ...CRON, id: "zq-rotina-1", nome: "Revisar PRs", agente: DEV, pedido: "Revise as PRs abertas" }];
  const p = painel(t, { crons });
  const perguntas = [];
  await rodarDevidos({ raiz: p.r, cadastrada: () => true, agora: T - 60_000, perguntar: async () => "" });
  const res = await rodarDevidos({ raiz: p.r, cadastrada: () => true, agora: T, chat: p.chat, enviar: async () => {}, perguntar: async (...a) => { perguntas.push(a); return "feito no gateway"; } });
  assert.deepEqual(perguntas, [], "o gateway não roda a rotina de um agente que conversa no Claude Code");
  assert.equal(res.rodados[0].conversa, ID);
  const c = p.conversas.todas.get(ID);
  assert.deepEqual([c.agente, c.modelo, c.esforco, c.contaClaude], [DEV, CLAUDE_CODE.ref, "high", "pessoal"], "a conversa abre no Claude Code, como o chat do agente");
  assert.equal(await p.executor.tique(), "feito");
  assert.deepEqual(p.pedidos, [{ texto: PREAMBULO + "Revise as PRs abertas", conversa: ID, esforco: "high", pessoa: "gustavo", conta: "pessoal", modelo: CLAUDE_CODE.ref, agente: DEV, rotina: { id: "zq-rotina-1", versao: undefined } }],
    "a sessão do Claude Code é a da conversa: a mensagem seguinte do dono (mesmo id) continua dela");
  assert.deepEqual(c.mensagens.map((m) => m.role), ["user", "assistant"]);
});

test("painel: rotina de projeto leva a nota do projeto, como no gateway; projeto que sumiu roda sem ela", async (t) => {
  const p = painel(t, { crons: [{ ...CRON, agente: DEV, projeto: "obra" }] });
  mkdirSync(join(p.r, "Projects", "obra"), { recursive: true });
  writeFileSync(join(p.r, "Projects", "obra", "projeto.json"), JSON.stringify({ nome: "Obra" }));
  await p.chat.enfileirar({ ...CRON, agente: DEV, projeto: "obra" }, { agora: T });
  assert.equal(await p.executor.tique(), "feito");
  assert.match(p.pedidos[0].texto, /\[Rotina do projeto "Obra" \(Projects\/obra\/\)/);
  assert.ok(p.pedidos[0].texto.startsWith(PREAMBULO) && p.pedidos[0].texto.endsWith(CRON.pedido));
});

test("timer: abre a conversa com o pedido, o modelo do bloco e o título, e põe o item na fila", async (t) => {
  const r = raiz(t), conversas = conversasFalsas(), fila = filaEmMemoria();
  const chat = chatDasRotinas({ raiz: r, conversas, fila, novoId: () => ID });
  assert.equal(await chat.enfileirar(CRON, { agora: T }), ID);
  const c = conversas.todas.get(ID);
  assert.deepEqual([c.titulo, c.agente, c.modelo, c.esforco, c.contaClaude], ["Rotina: Prospecção da manhã — 17/12", "prospeccao", "claude-code-deepseek", "max", null]);
  assert.deepEqual(c.mensagens, [falaDaRotina(CRON, T)]);
  const item = await fila.proximo([CRON.id], T);
  assert.deepEqual([item.item, item.dados.conversa], [`horario@${T}`, ID]);
});

test("registrar: rotina da Revy grava conversa sem agente", async (t) => {
  const r = raiz(t);
  const chamadas = [];
  const conversas = { registrar: async (pessoa, entrada, opcoes) => { chamadas.push([pessoa, entrada, opcoes]); return { id: entrada.id }; } };
  const chat = chatDasRotinas({ raiz: r, conversas, fila: filaEmMemoria() });
  const revy = { ...CRON, agente: undefined };
  assert.equal(await chat.registrar(revy, { conversa: ID, texto: "feito", agora: T }), ID);
  const [pessoa, entrada, { titulo }] = chamadas[0];
  assert.equal(pessoa, "gustavo");
  assert.ok(entrada.agente === undefined || entrada.agente === null);
  assert.equal(titulo, "Rotina: Prospecção da manhã — 17/12");
  assert.deepEqual(entrada.mensagens, [falaDaRotina(revy, T), { role: "assistant", texto: "feito", quando: T }]);
});

test("timer: Claude (assinatura) leva a conta do bloco, ou a padrão da prospecção", async (t) => {
  const conversas = conversasFalsas();
  await chatDasRotinas({ raiz: raiz(t, { bloco: { modelo: "claude-code" } }), conversas, fila: filaEmMemoria(), novoId: () => ID }).enfileirar(CRON, { agora: T });
  assert.equal(conversas.todas.get(ID).contaClaude, "pessoal1");
});

function painel(t, { enviarClaude, enviar = async () => {}, env = {}, estado, tarefas, ...opcoes } = {}) {
  const r = raiz(t, opcoes), registros = [], falsas = conversasFalsas(), conversas = { todas: falsas.todas, registrar: (p, e, o) => { registros.push(e); return falsas.registrar(p, e, o); } }, fila = filaEmMemoria(), pedidos = [], entregues = [];
  let relogio = T;
  const claudeCode = { enviar: async (p) => { pedidos.push(p); return enviarClaude ? enviarClaude(p) : { mensagem: "Enfileirei 12 aberturas." }; }, ...(estado && { estado }) };
  const executor = criarRotinasNoChat({ raiz: r, fila, conversas, claudeCode, enviar: async (d, texto) => { entregues.push([d, texto]); await enviar(d, texto); }, agora: () => relogio, env: { PAINEL_DOMINIO: "painel.exemplo.test", ...env }, ...(tarefas && { tarefas }) });
  const chat = chatDasRotinas({ raiz: r, conversas, fila, novoId: () => ID });
  return { r, conversas, registros, fila, pedidos, entregues, executor, chat, andar: (ms) => { relogio += ms; } };
}

test("painel: roda o pedido no Claude Code na conversa da rotina, grava a resposta, entrega com o link e marca feito", async (t) => {
  const p = painel(t);
  assert.equal(await p.executor.tique(), "vazio");
  await p.chat.enfileirar(CRON, { agora: T });
  assert.equal(await p.executor.tique(), "feito");
  assert.deepEqual(p.pedidos, [{ texto: PREAMBULO + CRON.pedido, conversa: ID, esforco: "max", pessoa: "gustavo", conta: undefined, modelo: "claude-code-deepseek", agente: "prospeccao", rotina: { id: CRON.id, versao: undefined } }]);
  assert.deepEqual(p.conversas.todas.get(ID).mensagens.map((m) => [m.role, m.texto]), [["user", CRON.pedido], ["assistant", "Enfileirei 12 aberturas."]]);
  assert.deepEqual(p.entregues, [["gustavo", `Enfileirei 12 aberturas.\n\nAbrir a conversa no painel: https://painel.exemplo.test/conversa?abrir=${ID}`]]);
  const [aviso] = lerAvisos(p.r).avisos;
  assert.deepEqual([aviso.tipo, aviso.titulo, aviso.texto, aviso.link], ["rotina", "Prospecção da manhã", "Enfileirei 12 aberturas.", `/conversa?abrir=${ID}`]);
  assert.equal(await p.executor.tique(), "vazio", "um item roda uma vez");
  assert.ok(readFileSync(arquivoCronsLog(p.r), "utf8").includes(`"conversa":"${ID}"`));
});

test("painel: a rotina do chat das tarefas leva o soLe dela e as ferramentas de tarefa que o painel der", async (t) => {
  const pedidas = [], p = painel(t, { tarefas: (o) => { pedidas.push(o); return { tarefas: "as da rotina" }; }, crons: [{ ...CRON, soLe: true }] });
  await p.chat.enfileirar(CRON, { agora: T });
  assert.equal(await p.executor.tique(), "feito");
  assert.deepEqual([p.pedidos[0].rotina.soLe, p.pedidos[0].tarefas], [true, "as da rotina"]);
  assert.deepEqual([pedidas[0].pedido, pedidas[0].conversa, pedidas[0].agente], [CRON.pedido, ID, CRON.agente]);
});

test("painel: agente ocupado (409) tenta de novo em 2 min sem gastar tentativa; depois de 1 h desiste e diz na conversa", async (t) => {
  const p = painel(t, { enviarClaude: () => { throw Object.assign(new Error("ocupado"), { status: 409 }); } });
  await p.chat.enfileirar(CRON, { agora: T });
  assert.equal(await p.executor.tique(), "adiada");
  assert.equal(await p.executor.tique(), "vazio", "espera os 2 min");
  p.andar(2 * 60_000);
  assert.equal(await p.executor.tique(), "adiada");
  p.andar(60 * 60_000);
  assert.equal(await p.executor.tique(), "falhou");
  const msgs = p.conversas.todas.get(ID).mensagens;
  assert.match(msgs.at(-1).texto, /^_A rotina não terminou: ocupado\./);
  const [aviso] = lerAvisos(p.r).avisos;
  assert.deepEqual([aviso.tipo, aviso.link], ["alerta", `/conversa?abrir=${ID}`]);
  assert.deepEqual(p.entregues, []);
});

test("painel: limite da conta falha na hora, com a frase, e a rotina desligada não roda", async (t) => {
  const p = painel(t, { enviarClaude: () => { throw Object.assign(new Error("limite"), { status: 429 }); } });
  await p.chat.enfileirar(CRON, { agora: T });
  assert.equal(await p.executor.tique(), "falhou");
  assert.match(p.conversas.todas.get(ID).mensagens.at(-1).texto, /limite/);
  const q = painel(t, { crons: [{ ...CRON, ligada: false }] });
  await q.chat.enfileirar(CRON, { agora: T });
  assert.equal(await q.executor.tique(), "vazio");
});

// Agente de esteira com id inventado: a rotina dele não traz modelo escolhido, então vale o que o painel tem.
const DO_DEV = { ...CRON, agente: DEV };
const comLogin = (estado, enviarClaude, env = { OPENCODE_API_KEY: "chave" }) => (t) => painel(t, { crons: [DO_DEV], env, estado: async () => ({ estado, dica: "" }), enviarClaude });

test("painel: sem Claude logado e com a chave do DeepSeek, a rotina roda no DeepSeek e a conversa segue nele", async (t) => {
  for (const estado of ["ausente", "expirou"]) {
    const p = comLogin(estado)(t);
    await p.chat.enfileirar(DO_DEV, { agora: T });
    assert.equal(await p.executor.tique(), "feito");
    assert.deepEqual([p.pedidos[0].modelo, p.pedidos[0].esforco, p.pedidos[0].conta, p.pedidos[0].agente], ["claude-code-deepseek", "high", undefined, DEV]);
    assert.equal(p.registros.at(-1).modelo, "claude-code-deepseek");
  }
});

test("painel: com o Claude logado ou sem a chave, a rotina não troca de modelo", async (t) => {
  for (const p of [comLogin("logado")(t), comLogin("ausente", undefined, {})(t)]) {
    await p.chat.enfileirar(DO_DEV, { agora: T });
    await p.executor.tique();
    assert.equal(p.pedidos[0].modelo, "claude-code");
  }
});

test("painel: com o Claude escolhido na ficha da Prospecção, a rotina não troca de modelo", async (t) => {
  const escolhido = painel(t, { bloco: { modelo: "claude-code" }, env: { OPENCODE_API_KEY: "chave" }, estado: async () => ({ estado: "ausente", dica: "" }) });
  await escolhido.chat.enfileirar(CRON, { agora: T });
  await escolhido.executor.tique();
  assert.equal(escolhido.pedidos[0].modelo, "claude-code");
});

test("painel: erro que não passa sozinho (Claude não instalado, sem login) falha na hora; conversa ocupada espera", async (t) => {
  const falha = (extra) => () => { throw Object.assign(new Error("O binário claude não está instalado na VPS."), { status: 503, ...extra }); };
  const fixo = comLogin("ausente", falha({ fixo: true }), {})(t);
  await fixo.chat.enfileirar(DO_DEV, { agora: T });
  assert.equal(await fixo.executor.tique(), "falhou");
  assert.match(fixo.conversas.todas.get(ID).mensagens.at(-1).texto, /não está instalado/);
  const passa = comLogin("logado", falha({}))(t);
  await passa.chat.enfileirar(DO_DEV, { agora: T });
  assert.equal(await passa.executor.tique(), "adiada");
});

test("painel: o agente saiu com a rotina na fila: a conversa ganha a resposta de que não rodou, sem chamar ninguém", async (t) => {
  const p = painel(t, { crons: [DO_DEV] });
  await p.chat.enfileirar(DO_DEV, { agora: T });
  // Apagar o agente passa a rotina para a Revy, desligada: o painel não pega mais o item.
  writeFileSync(join(p.r, "config", "crons.json"), JSON.stringify([{ ...DO_DEV, agente: undefined, ligada: false }]));
  assert.equal(await p.executor.tique(), "falhou");
  assert.equal(p.pedidos.length, 0);
  assert.match(p.conversas.todas.get(ID).mensagens.at(-1).texto, /^_A rotina não terminou: o agente dela mudou/);
  assert.equal(await p.executor.tique(), "vazio");
});

test("painel reiniciado no meio: o item volta à fila e roda de novo; na terceira vez desiste", async (t) => {
  const p = painel(t);
  await p.chat.enfileirar(CRON, { agora: T });
  const prox = await p.fila.proximo([CRON.id], T);
  await p.fila.tomar(prox.rotina, prox.item, T);
  assert.equal(await p.executor.recuperar(), 1);
  await p.fila.tomar(prox.rotina, prox.item, T);
  await p.executor.recuperar();
  assert.equal(await p.executor.tique(), "falhou");
  assert.equal(p.pedidos.length, 0);
});

test("banco de verdade: a conversa da rotina nasce com o título, aparece primeiro no histórico do agente e continua com o dono", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const conversas = criarConversas(async () => banco), fila = filaNoBanco(async () => banco), r = raiz(t);
  await conversas.registrar("gustavo", { id: "33333333-3333-4333-8333-333333333333", agente: "prospeccao", mensagens: [{ role: "user", texto: "oi" }] });
  const chat = chatDasRotinas({ raiz: r, conversas, fila, novoId: () => ID });
  await chat.enfileirar(CRON, { agora: T });
  const executor = criarRotinasNoChat({ raiz: r, fila, conversas, claudeCode: { enviar: async () => ({ mensagem: "Pronto." }) }, enviar: undefined, agora: () => T });
  assert.equal(await executor.tique(), "feito");
  // O dono continua: a troca dele entra no fim e o título fica o da rotina.
  await conversas.registrar("gustavo", { id: ID, agente: "prospeccao", mensagens: [{ role: "user", texto: "e os lembretes?" }, { role: "assistant", texto: "Também." }] });
  const [primeira, segunda] = await conversas.listar("gustavo", { agente: "prospeccao" });
  assert.equal(primeira.id, ID);
  assert.equal(segunda.id, "33333333-3333-4333-8333-333333333333");
  assert.equal(primeira.titulo, "Rotina: Prospecção da manhã — 17/12");
  assert.deepEqual(primeira.mensagens.map((m) => [m.role, m.texto, m.rotina?.nome ?? null]), [
    ["user", CRON.pedido, "Prospecção da manhã"], ["assistant", "Pronto.", null], ["user", "e os lembretes?", null], ["assistant", "Também.", null]]);
  assert.equal((await fila.ultimas(CRON.id, 1))[0].estado, "feito");
});

test("painel: a rotina que não terminou diz isso na conversa no idioma da pessoa dela", async (t) => {
  idiomaDeTeste(t, { perfis: { [CRON.pessoa]: "en" } });
  const p = painel(t, { enviarClaude: () => { throw Object.assign(new Error("busy"), { status: 409 }); } });
  await p.chat.enfileirar(CRON, { agora: T });
  await p.executor.tique(); p.andar(2 * 60_000); await p.executor.tique(); p.andar(60 * 60_000); await p.executor.tique();
  assert.equal(p.conversas.todas.get(ID).mensagens.at(-1).texto, "_The routine didn't finish: busy. Write here to ask again._");
});
