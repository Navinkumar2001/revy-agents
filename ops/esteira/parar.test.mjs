// O Parar do painel no card (agentes iguais, entrega 1): o mesmo Parar de todo agente. Corta a etapa viva, o card fica parado
// esperando o dono (não é cancelado) e a próxima mensagem segue na mesma sessão. Banco de teste e `rodarEtapa` falso.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { criarCard as novoCard, eventos, lerCard, mudar } from "./cards.mjs";
import { criarEsteira, PARADO_PELO_DONO } from "./esteira.mjs";
import { pastaDeTrabalho } from "./pasta.mjs";
import { rodarChecagem } from "./checagem.mjs";
import { definirBrain } from "./config.mjs";

definirBrain("gustavocardoso/gustavo-brain");

const SKILLS = ["grilling", "research-skills-matt", "domain-modeling", "to-spec", "to-tickets", "frontend-design", "prototype", "codebase-design",
  "implement", "tdd", "ponytail", "diagnosing-bugs", "receiving-code-review", "verification-before-completion", "code-review", "ponytail-review"];
const SPEC = "# Spec\n\nExporta o relatório.\n\n## Critérios de aceite\n\n1. Exporta em CSV.\n   Como verificar: clicar em Exportar.\n";
const ALCANCA = { ok: true, permissao: "WRITE", arquivado: false, privado: false, dono: "acme", slug: "acme/app" };
const cancelado = () => Object.assign(new Error("cancelado"), { cancelado: true });

function pasta(t, prefixo) {
  const p = mkdtempSync(join(tmpdir(), prefixo));
  t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return p;
}
async function ate(cond, ms = 5000) {
  const fim = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > fim) throw new Error("a condição não chegou");
    await new Promise((r) => setTimeout(r, 10));
  }
}

// Esteira com um processo falso que fica aberto até `fechar` (o stdin aberto do Claude Code). O abort derruba a rodada
// como o execucao faz. `processos[i]`: o i-ésimo processo, de qualquer etapa.
// `extra`: troca partes do criarEsteira (a checagem de verdade, um ciclo que segura a PR ou a main).
function montar(t, banco, extra = {}) {
  const raiz = pasta(t, "parar-raiz-"), home = pasta(t, "parar-home-");
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { dev: { nome: "Dev", personagem: "trabalho", faz: "programa", instrucoes: "x", modelo: "claude", contas: [], esteira: { etapas: { qa: false, review: false, seguranca: false } } } } }));
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ esteira: { donosMain: ["gustavocardoso"], orgsBarradas: [], qaBarrado: [] } }));
  for (const s of SKILLS) { mkdirSync(join(home, ".claude", "skills", s), { recursive: true }); writeFileSync(join(home, ".claude", "skills", s, "SKILL.md"), `# ${s}\n`); }
  const chamadas = [], processos = [], avisados = [], regs = [];
  const rodarEtapa = async (o) => {
    chamadas.push(o);
    const x = { o, abortado: false, recebeu: [] };
    x.acabou = new Promise((ok) => { x.fechar = ok; });
    processos.push(x);
    o.aoControle?.({ enviar: (txt) => { x.recebeu.push(txt); return true; }, interromper: () => {} });
    const abortou = new Promise((_, rej) => { const f = () => { x.abortado = true; rej(cancelado()); }; if (o.sinal.aborted) f(); else o.sinal.addEventListener("abort", f, { once: true }); });
    abortou.catch(() => {});
    return Promise.race([x.acabou, abortou]);
  };
  const esteira = criarEsteira({
    raiz, banco, home, claudeCode: { rodarEtapa },
    ciclo: {
      alcancaRepo: async () => ALCANCA, estadoDe: () => ({ worktree: "/wt", escrita: true }),
      commitarCard: async () => ({ mudou: true }), salvarWip: async () => ({ mudou: true, commit: "abc1234" }), entregarCard: async () => ({ pr: "https://github.com/gustavocardoso/x/pull/1" }),
      naoRastreados: async () => [], descartarMudancas: async () => ({ descartou: false, novos: [] }), cabecaDoCard: async () => "c0ffee",
      arquivosMudados: async () => ["src/a.mjs"], naBranch: async () => true, estadoDaPR: async () => null,
    },
    checagem: { rodarChecagem: async () => ({ ok: true, saida: "ok", assinatura: "" }), checagemDoBrain: async () => ({ ok: true, saida: "ok", assinatura: "" }) },
    base: { rodarNaBase: async () => null },
    limites: { ler: () => ({}) },
    sincronizar: async () => ({ status: "feito" }),
    conversas: { registrar: async (p, c) => { regs.push([p, c]); return { id: c.id }; } },
    registrarPasso: () => {},
    temporizador: { definir: (fn, ms) => ({ fn, ms, vivo: true }), limpar: (x) => { if (x) x.vivo = false; } },
    avisos: { depois: async (antes, depois) => { avisados.push(depois.estado); return { enviado: true }; } },
    ...extra,
  });
  return { raiz, esteira, chamadas, processos, avisados, regs };
}

async function cardNoDev(m, banco) {
  mkdirSync(join(m.raiz, "Projects", "x"), { recursive: true });
  writeFileSync(join(m.raiz, "Projects", "x", "INSTRUCOES.md"), "# x\n\nRepo: gustavocardoso/x\nChecagem: `npm test`\nPreparo: ``\n");
  const c = await novoCard(banco, { agente: "dev", pessoa: "gustavo", repo: "gustavocardoso/x", projeto: "x", titulo: "Botão de exportar", pedido: "Botão de exportar", conversa: randomUUID() });
  writeFileSync(join(pastaDeTrabalho(m.raiz, c.numero), "spec.md"), SPEC);
  return mudar(banco, c.numero, { estado: "na-fila", etapa: "dev", despacho: randomUUID(), tipo: "feature", tamanho: "medio", tela: false });
}

test("Parar no Dev: corta a etapa, o card fica parado esperando você (não cancelado), sem aviso de Travou; a mensagem segue na mesma sessão", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardNoDev(m, banco);
  await m.esteira.tique(); await ate(() => m.processos.length === 1);
  let abortadoAoGravar = null;
  const registrar = m.regs.push.bind(m.regs);
  m.regs.push = (x) => { if (x[1].mensagens?.[0]?.parado) abortadoAoGravar = m.processos[0].abortado; return registrar(x); };
  const parado = await m.esteira.parar(card.numero);
  assert.equal(parado.estado, "travou");
  assert.equal(parado.motivo, PARADO_PELO_DONO);
  assert.equal(parado.retomar, true, "a etapa já tinha começado: volta na mesma sessão");
  // O trabalho até o Parar fica na conversa: uma fala marcada como parada, onde a tela põe o bloco da etapa com os passos.
  const falaDoParar = m.regs.map(([, c]) => c).filter((c) => c.id === card.conversa).flatMap((c) => c.mensagens).filter((x) => x.parado === true);
  assert.equal(falaDoParar.length, 1);
  assert.equal(falaDoParar[0].role, "assistant");
  assert.equal(falaDoParar[0].texto, "_Parado a pedido._");
  assert.equal(abortadoAoGravar, false, "a fala entra antes do corte: a tela relê a conversa quando a etapa acaba");
  await m.esteira.ocioso();
  assert.equal(m.processos[0].abortado, true);
  const depois = await lerCard(banco, card.numero);
  assert.equal(depois.estado, "travou", "o fim da rodada cortada não grava por cima");
  assert.equal(depois.motivo, PARADO_PELO_DONO);
  assert.deepEqual(m.avisados, [], "foi o dono que parou: nada de aviso de Travou");
  const tipos = (await eventos(banco, card.numero)).map((e) => e.tipo);
  assert.ok(tipos.includes("parado"));
  assert.ok(!tipos.includes("cancelado") && !tipos.includes("travou"));
  // A próxima mensagem reabre o Dev na sessão de antes, com o que ele escreveu.
  assert.deepEqual(await m.esteira.mensagem({ numero: card.numero, texto: "agora use azul" }), { entregue: false, reaberta: true });
  const voltou = await lerCard(banco, card.numero);
  assert.equal(voltou.estado, "na-fila"); assert.equal(voltou.retomar, true); assert.equal(voltou.motivo, null);
  await m.esteira.tique(); await ate(() => m.processos.length === 2);
  assert.equal(m.chamadas[1].primeira, false);
  assert.equal(m.chamadas[1].sessao, m.chamadas[0].sessao);
  assert.match(m.chamadas[1].texto, /agora use azul/);
  await m.esteira.cancelar(card.numero); await m.esteira.ocioso();
});

test("Parar no Grill (etapa com o dono): o card para, e a mensagem reabre a etapa na hora, na mesma sessão", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await m.esteira.criarCard({ pessoa: "gustavo", agente: "dev", repo: "acme/app", pedido: "Botão de exportar\nNa tela de relatórios." });
  await ate(() => m.processos.length === 1);
  assert.equal(m.chamadas[0].etapa, "grill");
  assert.equal((await m.esteira.parar(card.numero)).estado, "travou");
  await m.esteira.ocioso();
  assert.equal((await lerCard(banco, card.numero)).estado, "travou");
  const r = await m.esteira.mensagem({ numero: card.numero, texto: "é só CSV" });
  assert.equal(r.reaberta, true);
  await ate(() => m.processos.length === 2);
  assert.equal(m.chamadas[1].etapa, "grill");
  assert.equal(m.chamadas[1].primeira, false);
  assert.equal(m.chamadas[1].sessao, m.chamadas[0].sessao);
  await m.esteira.cancelar(card.numero); await m.esteira.ocioso();
});

test("Parar com nada rodando (PR pronta) ou em card que terminou: 409, e nada muda", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardNoDev(m, banco);
  await mudar(banco, card.numero, { estado: "pr-pronta", pr: "https://github.com/gustavocardoso/x/pull/1" });
  await assert.rejects(m.esteira.parar(card.numero), (e) => e.status === 409 && /Não há etapa rodando/.test(e.message));
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  await m.esteira.cancelar(card.numero);
  await assert.rejects(m.esteira.parar(card.numero), (e) => e.status === 409 && /já terminou/.test(e.message));
  await assert.rejects(m.esteira.parar(999999), (e) => e.status === 404);
});

test("Retomar de um card travado de verdade (não parado) começa a etapa do zero, como antes", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardNoDev(m, banco);
  await mudar(banco, card.numero, { estado: "travou", motivo: "3 voltas sem mudar nada", retomar: true });
  const c = await m.esteira.retomar({ numero: card.numero });
  assert.equal(c.estado, "na-fila"); assert.equal(c.retomar, false);
});

// ---- 21 dez 2026: parar em toda fase. No card 21 os testes do servidor rodaram 20 min (a base junto), o Parar não aparecia e a
// API dizia que nada rodava; a mensagem do dono ficou 13 min só com "Li. Estou rodando os testes e já te respondo." ----

// A checagem de verdade (checagem.mjs), com um teste que só dorme e grava o pid: dá para ver o processo morrer.
const DORME = 'node -e "require(\'fs\').writeFileSync(process.env.PIDFILE,String(process.pid));setTimeout(()=>{},120000)"';
function testesQueDormem(t) {
  const dir = pasta(t, "parar-testes-"), pid = join(dir, "pid.txt");
  return {
    pid,
    checagem: { rodarChecagem: (o) => rodarChecagem({ cwd: dir, preparo: "", checagem: DORME, ambiente: { PIDFILE: pid }, sinal: o.sinal }), checagemDoBrain: async () => ({ ok: true, saida: "", assinatura: "" }) },
  };
}
const vivoOPid = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
// O Dev roda e fecha; o servidor entra nos testes e o teste que dorme está de pé.
async function nosTestes(m, banco, testes) {
  const card = await cardNoDev(m, banco);
  await m.esteira.tique(); await ate(() => m.processos.length === 1);
  m.processos[0].fechar({ texto: "Fiz o botão." });
  await ate(() => existsSync(testes.pid) && readFileSync(testes.pid, "utf8").trim() !== "", 15_000);
  assert.equal(m.esteira.fase(card.numero)?.nome, "testes");
  assert.equal(m.esteira.podeParar(card.numero), true, "a tela mostra o Parar");
  return { card, pid: Number(readFileSync(testes.pid, "utf8")) };
}

test("Parar nos testes do servidor: a árvore do teste morre, o card fica parado esperando você; a mensagem retoma o Dev na mesma sessão", { skip: semBanco, timeout: 60_000 }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const testes = testesQueDormem(t);
  const m = montar(t, banco, { checagem: testes.checagem });
  const { card, pid } = await nosTestes(m, banco, testes);
  assert.ok(vivoOPid(pid));
  const parado = await m.esteira.parar(card.numero);
  assert.equal(parado.estado, "travou"); assert.equal(parado.motivo, PARADO_PELO_DONO); assert.equal(parado.retomar, true);
  await ate(() => !vivoOPid(pid), 5000);
  await m.esteira.ocioso();
  const depois = await lerCard(banco, card.numero);
  assert.equal(depois.estado, "travou", "o fim da checagem cortada não grava por cima"); assert.equal(depois.motivo, PARADO_PELO_DONO);
  const lidos = await eventos(banco, card.numero);
  assert.equal(lidos.filter((e) => e.tipo === "checagem").length, 0, "a checagem cortada não vira resultado");
  assert.deepEqual(lidos.find((e) => e.tipo === "parado")?.dados, { etapa: "dev", fase: "testes" });
  assert.ok(lidos.some((e) => e.tipo === "wip" && e.dados?.parado), "a próxima volta conta o que o Dev fez como mudança sem checagem");
  assert.deepEqual(m.avisados, []);
  assert.equal(m.esteira.podeParar(card.numero, depois), false);
  assert.deepEqual(await m.esteira.mensagem({ numero: card.numero, texto: "pode seguir" }), { entregue: false, reaberta: true });
  await m.esteira.tique(); await ate(() => m.processos.length === 2);
  assert.equal(m.chamadas[1].sessao, m.chamadas[0].sessao); assert.equal(m.chamadas[1].primeira, false);
  assert.match(m.chamadas[1].texto, /pode seguir/);
  await m.esteira.cancelar(card.numero); await m.esteira.ocioso();
});

test("Mensagem nos testes do servidor: um agente responde já, dizendo o que roda e que dá para parar; sem a linha \"Li.\"", { skip: semBanco, timeout: 60_000 }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const testes = testesQueDormem(t);
  const m = montar(t, banco, { checagem: testes.checagem });
  const { card, pid } = await nosTestes(m, banco, testes);
  assert.deepEqual(await m.esteira.mensagem({ numero: card.numero, texto: "o que está fazendo?" }), { entregue: false, respondendo: true });
  await ate(() => m.processos.length === 2);
  assert.equal(m.chamadas[1].etapa, "resposta");
  assert.match(m.chamadas[1].texto, /servidor está rodando os testes/);
  assert.match(m.chamadas[1].texto, /Parar/);
  assert.match(m.chamadas[1].texto, /o que está fazendo\?/);
  m.processos[1].fechar({ texto: "Estou rodando os testes do que mudou. Se quiser, toque em Parar." });
  await ate(async () => (await eventos(banco, card.numero)).some((e) => e.tipo === "respondida"));
  const lidos = await eventos(banco, card.numero);
  assert.equal(lidos.some((e) => e.tipo === "andamento" && String(e.dados?.chave).startsWith("li-")), false, "nada de \"Li. Estou rodando os testes\"");
  const falas = m.regs.map(([, c]) => c).filter((c) => c.id === card.conversa).flatMap((c) => c.mensagens).map((x) => x.texto);
  assert.ok(falas.includes("Estou rodando os testes do que mudou. Se quiser, toque em Parar."));
  assert.ok(vivoOPid(pid), "responder não corta os testes");
  await m.esteira.parar(card.numero); await ate(() => !vivoOPid(pid), 5000);
  await m.esteira.cancelar(card.numero); await m.esteira.ocioso();
});

test("Esc com a mensagem cinza nos testes do servidor: corta os testes e a resposta só de leitura; a mensagem reabre o Dev, que a lê", { skip: semBanco, timeout: 60_000 }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const testes = testesQueDormem(t);
  const m = montar(t, banco, { checagem: testes.checagem });
  const { card, pid } = await nosTestes(m, banco, testes);
  await m.esteira.mensagem({ numero: card.numero, texto: "para tudo e me explica" });
  await ate(() => m.processos.length === 2);
  assert.deepEqual(await m.esteira.passarNaFrente(card.numero), { entregue: true, reaberta: true });
  await ate(() => !vivoOPid(pid), 5000);
  assert.equal(m.processos[1].abortado, true, "o turno só de resposta parou");
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "na-fila"); assert.equal(c.retomar, true);
  await m.esteira.tique(); await ate(() => m.processos.length === 3);
  assert.equal(m.chamadas[2].etapa, "dev"); assert.equal(m.chamadas[2].sessao, m.chamadas[0].sessao);
  assert.match(m.chamadas[2].texto, /para tudo e me explica/);
  const lidos = await eventos(banco, card.numero);
  assert.equal(lidos.some((e) => e.tipo === "andamento" && String(e.dados?.chave).startsWith("li-")), false);
  await m.esteira.cancelar(card.numero); await m.esteira.ocioso();
});

test("Esc com texto escrito nos testes do servidor: a mensagem entra e o que roda para, como o Esc com ela esperando", { skip: semBanco, timeout: 60_000 }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const testes = testesQueDormem(t);
  const m = montar(t, banco, { checagem: testes.checagem });
  const { card, pid } = await nosTestes(m, banco, testes);
  const r = await m.esteira.mensagem({ numero: card.numero, texto: "troca para verde", agora: true });
  assert.equal(r.entregue, true); assert.equal(r.reaberta, true); assert.equal(typeof r.id, "string");
  await ate(() => !vivoOPid(pid), 5000);
  await m.esteira.tique(); await ate(() => m.processos.length === 2);
  assert.equal(m.chamadas[1].etapa, "dev"); assert.match(m.chamadas[1].texto, /troca para verde/);
  await m.esteira.cancelar(card.numero); await m.esteira.ocioso();
});

test("Parar com a PR abrindo: o gh termina (um passo só), o card para; o Retomar abre a PR de novo e ela fica pronta", { skip: semBanco, timeout: 60_000 }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let soltar = null, entregas = 0;
  const m2 = montar(t, banco, { ciclo: {
    alcancaRepo: async () => ALCANCA, estadoDe: () => ({ worktree: "/wt", escrita: true }), commitarCard: async () => ({ mudou: true }), salvarWip: async () => ({ mudou: false }),
    naoRastreados: async () => [], descartarMudancas: async () => ({ descartou: false, novos: [] }), cabecaDoCard: async () => "c0ffee", arquivosMudados: async () => ["src/a.mjs"],
    naBranch: async () => true, estadoDaPR: async () => null,
    entregarCard: async () => { entregas += 1; if (entregas === 1) await new Promise((ok) => { soltar = ok; }); return { pr: "https://github.com/gustavocardoso/x/pull/9" }; },
  } });
  const card = await cardNoDev(m2, banco);
  await m2.esteira.tique(); await ate(() => m2.processos.length === 1);
  m2.processos[0].fechar({ texto: "Fiz." });
  await ate(() => soltar !== null);
  assert.equal(m2.esteira.fase(card.numero)?.nome, "pr");
  assert.equal((await m2.esteira.parar(card.numero)).estado, "travou");
  soltar();
  await m2.esteira.ocioso();
  const parado = await lerCard(banco, card.numero);
  assert.equal(parado.estado, "travou"); assert.equal(parado.motivo, PARADO_PELO_DONO);
  const c = await m2.esteira.retomar({ numero: card.numero });
  assert.equal(c.estado, "pr-pronta"); assert.equal(c.pr, "https://github.com/gustavocardoso/x/pull/9"); assert.equal(entregas, 2);
});

test("Parar com o card na fila: ele não começa; a mensagem o solta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardNoDev(m, banco);
  assert.equal(m.esteira.podeParar(card.numero, card), true);
  const parado = await m.esteira.parar(card.numero);
  assert.equal(parado.estado, "travou"); assert.equal(parado.motivo, PARADO_PELO_DONO);
  await m.esteira.tique(); await m.esteira.ocioso();
  assert.equal(m.processos.length, 0, "parado na fila não abre etapa");
  assert.equal((await m.esteira.mensagem({ numero: card.numero, texto: "agora sim" })).reaberta, true);
  await m.esteira.tique(); await ate(() => m.processos.length === 1);
  assert.match(m.chamadas[0].texto, /agora sim/);
  await m.esteira.cancelar(card.numero); await m.esteira.ocioso();
});

test("Parar a etapa que respondia a mensagem do dono: o tique não responde por conta própria; a próxima mensagem leva a que ficou", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardNoDev(m, banco);
  await m.esteira.tique(); await ate(() => m.processos.length === 1);
  await m.esteira.parar(card.numero); await m.esteira.ocioso();
  assert.equal((await m.esteira.mensagem({ numero: card.numero, texto: "me explique de novo" })).reaberta, true);
  await m.esteira.tique(); await ate(() => m.processos.length === 2);
  await m.esteira.parar(card.numero);
  // Sem esperar o tique: um turno de resposta que abrisse aqui o seguraria.
  const volta = m.esteira.tique(); await Promise.race([volta, new Promise((r) => setTimeout(r, 1500))]);
  const etapas = m.chamadas.map((c) => c.etapa);
  if (etapas.length > 2) await m.esteira.cancelar(card.numero);
  assert.deepEqual(etapas, ["dev", "dev"], "nenhum turno de resposta depois do Parar");
  await volta;
  assert.equal((await lerCard(banco, card.numero)).motivo, PARADO_PELO_DONO);
  assert.equal((await m.esteira.mensagem({ numero: card.numero, texto: "agora pode" })).reaberta, true);
  await m.esteira.tique(); await ate(() => m.processos.length === 3);
  assert.match(m.chamadas[2].texto, /me explique de novo/); assert.match(m.chamadas[2].texto, /agora pode/);
  await m.esteira.cancelar(card.numero); await m.esteira.ocioso();
});

test("Parar com um turno só de resposta (card travado): o turno para, não vira linha nem resposta, e não volta sozinho", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardNoDev(m, banco);
  await mudar(banco, card.numero, { estado: "travou", motivo: "A checagem falhou 3 vezes." });
  assert.deepEqual(await m.esteira.mensagem({ numero: card.numero, texto: "por que parou?" }), { entregue: false, respondendo: true });
  await ate(() => m.processos.length === 1);
  assert.equal(m.chamadas[0].etapa, "resposta");
  assert.equal(m.esteira.podeParar(card.numero, await lerCard(banco, card.numero)), true);
  const c = await m.esteira.parar(card.numero);
  assert.equal(c.estado, "travou"); assert.equal(c.motivo, "A checagem falhou 3 vezes.", "o card fica como estava");
  await m.esteira.ocioso();
  assert.equal(m.processos[0].abortado, true);
  const lidos = await eventos(banco, card.numero);
  assert.ok(lidos.some((e) => e.tipo === "respondida" && e.dados?.parado), "não volta a responder sozinha no próximo tique");
  assert.equal(lidos.some((e) => e.tipo === "andamento"), false);
  await m.esteira.tique(); await m.esteira.ocioso();
  assert.equal(m.processos.length, 1);
});

test("Parar indo para a main: o envio é um passo só; o Parar espera ele acabar e diz isso", { skip: semBanco, timeout: 30_000 }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let soltar = null;
  const m = montar(t, banco, { ciclo: {
    alcancaRepo: async () => ALCANCA, estadoDe: () => ({ worktree: "/wt", escrita: true }), estadoDaPR: async () => null,
    mandarNaPadrao: async () => { await new Promise((ok) => { soltar = ok; }); return { main: "main", commit: "abc1234", commitInteiro: "a".repeat(40) }; },
  } });
  const card = await cardNoDev(m, banco);
  await mudar(banco, card.numero, { estado: "pr-pronta", pr: "https://github.com/gustavocardoso/x/pull/1" });
  const indo = m.esteira.mandarNaMain(card.numero);
  await ate(() => soltar !== null);
  assert.equal(m.esteira.podeParar(card.numero), true);
  const parando = m.esteira.parar(card.numero);
  await new Promise((ok) => setTimeout(ok, 200));
  soltar();
  const c = await parando; await indo;
  assert.equal(c.estado, "feito");
  const falas = m.regs.map(([, x]) => x).filter((x) => x.id === card.conversa).flatMap((x) => x.mensagens).map((x) => x.texto);
  assert.ok(falas.some((x) => /não dá para cortar no meio/.test(x)));
});
