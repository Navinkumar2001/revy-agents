// O Parar do painel no card (agentes iguais, entrega 1): o mesmo Parar de todo agente. Corta a etapa viva, o card fica parado
// esperando o dono (não é cancelado) e a próxima mensagem segue na mesma sessão. Banco de teste e `rodarEtapa` falso.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { criarCard as novoCard, eventos, lerCard, mudar } from "./cards.mjs";
import { criarEsteira, PARADO_PELO_DONO } from "./esteira.mjs";
import { pastaDeTrabalho } from "./pasta.mjs";
import { definirBrain } from "./config.mjs";

definirBrain("gacherubini/gustavo-brain");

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
function montar(t, banco) {
  const raiz = pasta(t, "parar-raiz-"), home = pasta(t, "parar-home-");
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { dev: { nome: "Dev", personagem: "trabalho", faz: "programa", instrucoes: "x", modelo: "claude", contas: [], esteira: { etapas: { qa: false, review: false } } } } }));
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ esteira: { donosMain: ["gacherubini"], orgsBarradas: [], qaBarrado: [] } }));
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
      commitarCard: async () => ({ mudou: true }), salvarWip: async () => ({ mudou: true, commit: "abc1234" }), entregarCard: async () => ({ pr: "https://github.com/gacherubini/x/pull/1" }),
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
  });
  return { raiz, esteira, chamadas, processos, avisados, regs };
}

async function cardNoDev(m, banco) {
  mkdirSync(join(m.raiz, "Projects", "x"), { recursive: true });
  writeFileSync(join(m.raiz, "Projects", "x", "INSTRUCOES.md"), "# x\n\nRepo: gacherubini/x\nChecagem: `npm test`\nPreparo: ``\n");
  const c = await novoCard(banco, { agente: "dev", pessoa: "gustavo", repo: "gacherubini/x", projeto: "x", titulo: "Botão de exportar", pedido: "Botão de exportar", conversa: randomUUID() });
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

test("Parar sem etapa rodando, ou em card que terminou: 409, e nada muda", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardNoDev(m, banco);
  await assert.rejects(m.esteira.parar(card.numero), (e) => e.status === 409 && /Não há etapa rodando/.test(e.message));
  assert.equal((await lerCard(banco, card.numero)).estado, "na-fila");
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
