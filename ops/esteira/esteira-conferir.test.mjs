// QA, Review e Segurança: voltas, freios, discordâncias, o nível do card e o que cada conferência olha.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { cardDaConversa, evento, lerCard, mudar } from "./cards.mjs";
import { cardLigado, marcarFoco } from "../canal/telegram-cards.mjs";
import { criarRotasEsteira } from "../../site/servidor/esteira.mjs";
import { criarTelegramNoPainel } from "../../site/servidor/telegram-painel.mjs";
import { criarAvisos } from "./avisos.mjs";
import { DESFAZER, MANTER, PERGUNTA_DESFAZER, PERGUNTA_EXPIROU } from "./esteira.mjs";
import { pastaDeTrabalho } from "./pasta.mjs";
import { qaBarrado } from "./config.mjs";
import { SKILLS, PEDIDO, DO_DONO, nunca, pasta, ate, QA, REVIEW, PADRAO, PR, montar, cardEm, vermelha, rodada, tipos, TUDO, SPEC2, etapasDe, emOrdem, escrever, DUAS_RODADAS, ATE_O_FIM, fim, travado } from "../testes/esteira-inteira.mjs";

// Só o QA: os testes que tratam dele e das voltas dele, sem a revisão antes.
const SO_QA = { qa: true };
const UB = "AcmeLabs/caixa-de-ferramentas";
const MOTIVO_UB = qaBarrado(UB, { qaBarrado: [UB] });

test("tudo ligado: um tique roda Dev, Review e QA, nessa ordem, e o card fica pr-pronta com os critérios do QA e No findings.", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: TUDO, alcanca: DO_DONO, env: { PAINEL_DOMINIO: "painel.exemplo.com" } });
  const card = await cardEm(m, banco);
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "review", "qa"]);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "pr-pronta");
  assert.equal(c.volta, 0);
  assert.match(m.chamadas[2].texto, /^\/verification-before-completion\n/);
  assert.match(m.chamadas[1].texto, /O diff do card inteiro, contra origin\/main, já está pronto em \S*diff-completo\.patch: leia-o uma vez/);
  assert.deepEqual(m.diffs.map((d) => d.desde ?? null), [null]);
  assert.equal("navegador" in m.chamadas[2], false, "card sem tela: o QA vai sem navegador");
  const { corpo } = m.entregas[0];
  assert.match(corpo, /^## Summary\n\nAdds the CSV export\.\n/);
  assert.match(corpo, /## Acceptance criteria\n\n- \[x\] C1 Critério 1 — visto no teste 1\n/);
  assert.match(corpo, /## Review\n\nNo findings\.\n/);
  assert.match(corpo, /## Checks\n\n`npm test` passed/);
  assert.doesNotMatch(corpo, /QA comes in a later delivery|QA was not run|Review was not run/);
  assert.ok(corpo.includes(`Card: https://painel.exemplo.com/conversa?abrir=${card.conversa}`));
  assert.equal((await tipos(banco, card.numero, "qa")).length, 1);
  assert.equal((await tipos(banco, card.numero, "review")).length, 1);
  assert.deepEqual(m.descartes.map((d) => [d.conversa, d.rotulo, d.manter]), [
    [card.conversa, `esteira ${card.numero} review volta 0`, []], [card.conversa, `esteira ${card.numero} qa volta 0`, []]]);
  assert.deepEqual((await tipos(banco, card.numero, "etapa")).filter((e) => e.dados.etapa !== "dev").map((e) => [e.dados.etapa, e.dados.foto]), [["review", []], ["qa", []]]);
  assert.equal(m.entregas[0].cabeca, "c0ffee", "a PR sai com o commit que as conferências viram");
  assert.equal(m.esteira.vivo(card.numero), false);
});

test("QA com C2 fail: volta à fila na etapa dev com volta 1 e o evento volta; o Dev seguinte recebe a linha de C2; a checagem verde não zera, a PR zera", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let qa = 0;
  const voltasNoQa = [];
  const m = montar(t, banco, { etapas: SO_QA, rodar: { qa: async (o) => {
    voltasNoQa.push((await lerCard(banco, o.card.numero)).volta);
    escrever(o, "qa.md", QA(++qa === 1 ? { 1: "pass", 2: "fail" } : { 1: "pass", 2: "pass" }));
  } } });
  const card = await cardEm(m, banco, {}, { spec: SPEC2 });
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "na-fila");
  assert.equal(c.etapa, "dev");
  assert.equal(c.volta, 1);
  assert.equal(c.motivo, "QA: critério C2 falhou");
  assert.deepEqual(c.falhas, { "qa:2": 1 });
  const voltas = await tipos(banco, card.numero, "volta");
  assert.equal(voltas.length, 1);
  assert.equal(voltas[0].dados.origem, "qa");
  assert.deepEqual(voltas[0].dados.itens.map((i) => i.numero), [2]);
  assert.deepEqual(etapasDe(m), ["dev", "qa"]);
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "qa", "dev", "qa"]);
  assert.match(m.chamadas[2].texto, /O QA reprovou estes critérios[^\n]*:\n- C2 \[fail\] Critério 2 — evidence: visto no teste 2$/);
  assert.equal(m.chamadas[2].primeira, true);
  assert.deepEqual(voltasNoQa, [0, 1], "a checagem verde segue com a volta do QA");
  const fim = await lerCard(banco, card.numero);
  assert.equal(fim.estado, "pr-pronta");
  assert.equal(fim.volta, 0);
  assert.deepEqual(fim.falhas, {});
});

// Card 10 (19 dez): o Grill fechou "só o plano, fora do repo" e o spec ganhou o critério "não altera arquivo do repo". Depois o
// dono pediu a limpeza; o QA barrou pelo critério velho e o Dev desfez o próprio trabalho. A fala posterior do dono vence.
const SPEC_C10 = "# Spec\n\nFaxina no motor.\n\n## Critérios de aceite\n\n1. Existe o plano de faxina.\n   Como verificar: abrir o plano.\n2. Este pedido não altera nenhum arquivo do repo.\n   Como verificar: `git diff main` vazio.\n";
const QA_C10_BARRA = "## Summary\nThe cleanup changed 138 files.\n## Criteria\n- C1 [pass] Plan exists — evidence: plano.md has six sections\n- C2 [fail] Request must not change repo files — evidence: git diff --shortstat shows 138 files changed\n";
const QA_C10_SUPERADO = "## Summary\nThe cleanup changed 138 files.\n## Criteria\n- C1 [pass] Plan exists — evidence: plano.md has six sections\n- C2 [pass] Request must not change repo files — evidence: superseded by the owner: \"faz a limpeza\"\n";
async function cardDoC10(m, banco, { fala = true } = {}) {
  const card = await cardEm(m, banco, {}, { spec: SPEC_C10 });
  await evento(banco, card.numero, "concluida", { etapa: "grill" });
  if (fala) {
    await evento(banco, card.numero, "mensagem", { id: "m-limpeza", texto: "faz a limpeza, eu te pedi pra fazer" });
    await evento(banco, card.numero, "respondida", { ids: ["m-limpeza"] });
  }
  return card;
}

test("card 10: o spec diz que não altera o repo, o dono pede a limpeza depois do plano; o Dev é mandado atualizar o spec e o QA, com a fala, não barra", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: TUDO, rodar: {
    // O QA de mentira segue o pedido: com a fala do dono e a regra, o critério 2 sai superado; sem elas, barra como no card 10.
    qa: (o) => escrever(o, "qa.md", /faz a limpeza, eu te pedi pra fazer/.test(o.texto) && /superseded by the owner/.test(o.texto) ? QA_C10_SUPERADO : QA_C10_BARRA),
  } });
  const card = await cardDoC10(m, banco);
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "review", "qa"]);
  const [dev, review, qa] = m.chamadas;
  assert.match(dev.texto, /Se o dono mudou o que é para fazer depois do plano[^\n]*atualize \S*spec\.md antes de implementar/);
  assert.match(dev.texto, /O dono falou isto depois que o plano fechou[^\n]*\n- \[\d{4}-\d\d-\d\d \d\d:\d\d UTC\] faz a limpeza, eu te pedi pra fazer/);
  assert.match(qa.texto, /Uma decisão posterior do dono vale mais que um critério antigo do spec/);
  assert.match(review.texto, /faz a limpeza, eu te pedi pra fazer[\s\S]*não é achado bloqueante/);
  const fim = await lerCard(banco, card.numero);
  assert.equal(fim.estado, "pr-pronta");
  assert.equal((await tipos(banco, card.numero, "volta")).length, 0, "o QA não devolveu nada ao Dev");
  assert.match(m.entregas[0].corpo, /C2 Request must not change repo files — superseded by the owner/);
});

test("card 10 sem fala do dono depois do plano: o critério do spec vale como antes e o QA devolve ao Dev, sem perguntar nada", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: SO_QA, rodar: { qa: (o) => escrever(o, "qa.md", QA_C10_BARRA) } });
  const card = await cardDoC10(m, banco, { fala: false });
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "qa"]);
  assert.doesNotMatch(m.chamadas[1].texto, /O dono falou isto depois/);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "na-fila");
  assert.equal(c.etapa, "dev");
  assert.equal(c.motivo, "QA: critério C2 falhou");
  assert.deepEqual((await tipos(banco, card.numero, "volta")).map((e) => e.dados.origem), ["qa"]);
  assert.equal((await tipos(banco, card.numero, "pergunta")).length, 0);
});

test("card 10, rede do servidor: o QA ainda manda desfazer o que o dono pediu; o card para e pergunta a ele. Manter: o Dev não desfaz e o QA roda de novo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let qas = 0;
  const m = montar(t, banco, { etapas: SO_QA, rodar: { qa: (o) => escrever(o, "qa.md", ++qas === 1 ? QA_C10_BARRA : QA_C10_SUPERADO) } });
  const card = await cardDoC10(m, banco);
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "qa"]);
  const parado = await lerCard(banco, card.numero);
  assert.equal(parado.estado, "travou");
  assert.equal(parado.etapa, "dev");
  assert.match(parado.motivo, /quer desfazer o que você pediu/);
  assert.equal(parado.volta, 0, "não conta nos freios");
  const [p] = await tipos(banco, card.numero, "pergunta");
  assert.match(p.dados.id, /^desfazer-/);
  assert.equal(p.dados.painel, true);
  assert.equal(p.dados.perguntas[0].question, PERGUNTA_DESFAZER);
  assert.deepEqual(p.dados.perguntas[0].options.map((o) => o.label), [MANTER, DESFAZER]);
  assert.deepEqual((await tipos(banco, card.numero, "volta")).map((e) => e.dados.origem), ["qa"]);
  // A resposta que chega com o card já seguido não vale; a do card parado reabre o Dev.
  const r = await m.esteira.responder({ numero: card.numero, id: p.dados.id, respostas: { [PERGUNTA_DESFAZER]: MANTER } });
  assert.deepEqual(r, { entregue: true, reaberta: true });
  await assert.rejects(m.esteira.responder({ numero: card.numero, id: p.dados.id, respostas: { [PERGUNTA_DESFAZER]: DESFAZER } }), (e) => e.status === 409);
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "qa", "dev", "qa"]);
  const dev = m.chamadas[2].texto;
  assert.match(dev, /O dono decidiu sobre os achados:\n- \[Painel: o QA reprovou C2 \(Request must not change repo files\) pedindo para desfazer o trabalho, e o dono escolheu "Manter o que fiz"\.\] Não desfaça nada\./);
  assert.match(dev, /Sobre "O conferente quer desfazer[^"]*": Manter o que fiz/);
  assert.match(m.chamadas[3].texto, /Sobre "O conferente quer desfazer[^"]*": Manter o que fiz/, "o QA de novo sabe da decisão");
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("card 10, rede do servidor: Desfazer leva ao Dev a volta do QA, como antes da pergunta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let qas = 0;
  const m = montar(t, banco, { etapas: SO_QA, rodar: { qa: (o) => escrever(o, "qa.md", ++qas === 1 ? QA_C10_BARRA : QA_C10_SUPERADO) } });
  const card = await cardDoC10(m, banco);
  await rodada(m);
  const [p] = await tipos(banco, card.numero, "pergunta");
  await m.esteira.responder({ numero: card.numero, id: p.dados.id, respostas: { [PERGUNTA_DESFAZER]: DESFAZER } });
  await rodada(m);
  assert.deepEqual(etapasDe(m).slice(0, 3), ["dev", "qa", "dev"]);
  assert.match(m.chamadas[2].texto, /Sobre "O conferente quer desfazer[^"]*": Desfazer[\s\S]*O QA reprovou estes critérios[^\n]*:\n- C2 \[fail\] Request must not change repo files/);
  assert.doesNotMatch(m.chamadas[2].texto, /Não desfaça nada/);
});

// Revisão final de 20 dez: a pergunta de desfazer travava o card, mas a rota do painel só dava pergunta aberta em grill e
// fazendo. A tela mostrava só "Travou", sem os botões, e o Telegram não achava a pergunta: tudo seguia pelo Desfazer.
const COM_O_PAINEL = { terminal: true, modulos: { desenvolvedor: true } };
async function c10NaPergunta(t, banco, extra = {}) {
  let qas = 0;
  const m = montar(t, banco, { etapas: SO_QA, cliente: COM_O_PAINEL, rodar: { qa: (o) => escrever(o, "qa.md", ++qas === 1 ? QA_C10_BARRA : QA_C10_SUPERADO) }, ...extra });
  const card = await cardDoC10(m, banco);
  await rodada(m);
  const rotas = criarRotasEsteira({ raiz: m.raiz, banco, esteira: m.esteira, claudeCode: { andamento: () => [] }, env: {} });
  const ler = () => rotas.ler("/api/esteira/card", new URLSearchParams({ conversa: card.conversa }), { dono: "gustavo" });
  const escreverNa = (caminho, d) => rotas.escrever(caminho, { numero: card.numero, ...d }, { dono: "gustavo" });
  return { m, card, rotas, ler, escreverNa };
}

test("card 10 pela rota do painel: a pergunta de desfazer é a pergunta aberta do card travado, com as duas opções; Manter pela rota reabre o Dev sem desfazer", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { m, card, rotas, ler, escreverNa } = await c10NaPergunta(t, banco);
  const lido = await ler();
  assert.equal(lido.card.estado, "travou");
  assert.equal(lido.card.esperandoVoce, true);
  assert.match(lido.perguntaAberta?.id ?? "", /^desfazer-/);
  assert.equal(lido.perguntaAberta.perguntas[0].question, PERGUNTA_DESFAZER);
  assert.deepEqual(lido.perguntaAberta.perguntas[0].options.map((o) => o.label), [MANTER, DESFAZER]);
  assert.equal(lido.perguntaAberta.perguntas[0].multiSelect, false);
  // O sino segue contando o card como travado (é o que ele espera), uma vez só.
  assert.deepEqual((await rotas.ler("/api/esteira/esperando", new URLSearchParams(), { dono: "gustavo" })).itens.map((i) => [i.numero, i.tipo]), [[card.numero, "travou"]]);
  const r = await escreverNa("/api/esteira/responder", { id: lido.perguntaAberta.id, respostas: { [PERGUNTA_DESFAZER]: MANTER } });
  assert.deepEqual(r, { entregue: true, reaberta: true });
  assert.equal((await ler()).perguntaAberta, null, "respondida, a pergunta sai da tela");
  await assert.rejects(escreverNa("/api/esteira/responder", { id: lido.perguntaAberta.id, respostas: { [PERGUNTA_DESFAZER]: DESFAZER } }), (e) => e.status === 409);
  await m.esteira.ocioso();
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "qa", "dev", "qa"]);
  assert.match(m.chamadas[2].texto, /e o dono escolheu "Manter o que fiz"\.\] Não desfaça nada\./);
  assert.match(m.chamadas[2].texto, /Sobre "O conferente quer desfazer[^"]*": Manter o que fiz/);
  const fim = await ler();
  assert.equal(fim.card.estado, "pr-pronta");
  assert.equal(fim.perguntaAberta, null);
});

test("card 10 pela rota do painel: Desfazer pela rota leva a volta do QA ao Dev; o Retomar sem responder também, e a pergunta sai da tela", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const a = await c10NaPergunta(t, banco);
  const { id } = (await a.ler()).perguntaAberta;
  assert.deepEqual(await a.escreverNa("/api/esteira/responder", { id, respostas: { [PERGUNTA_DESFAZER]: DESFAZER } }), { entregue: true, reaberta: true });
  assert.equal((await a.ler()).perguntaAberta, null);
  await a.m.esteira.ocioso();
  await rodada(a.m);
  assert.deepEqual(etapasDe(a.m).slice(0, 3), ["dev", "qa", "dev"]);
  assert.match(a.m.chamadas[2].texto, /Sobre "O conferente quer desfazer[^"]*": Desfazer[\s\S]*O QA reprovou estes critérios[^\n]*:\n- C2 \[fail\] Request must not change repo files/);
  assert.doesNotMatch(a.m.chamadas[2].texto, /Não desfaça nada/);

  const b = await c10NaPergunta(t, banco);
  assert.ok((await b.ler()).perguntaAberta, "antes do Retomar, a pergunta está aberta");
  await b.escreverNa("/api/esteira/retomar", {});
  assert.equal((await b.ler()).perguntaAberta, null, "o Retomar decidiu: a pergunta já não vale");
  await b.m.esteira.ocioso();
  await rodada(b.m);
  assert.match(b.m.chamadas[2].texto, /O QA reprovou estes critérios[^\n]*:\n- C2 \[fail\]/);
  assert.doesNotMatch(b.m.chamadas[2].texto, /Não desfaça nada/);
});

test("card 10 pelo Telegram: a pergunta de desfazer chega com as duas opções (e não a linha de Travou); \"manter\" responde a ela e o Dev não desfaz", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const tg = [], principal = [], focos = [];
  let m = null;
  // O bot do agente marca o card em foco (telegram-cards.mjs); a raiz só existe depois do montar, então o foco espera por ela.
  const avisos = criarAvisos({
    enviarAoDono: async (x) => { principal.push(x); }, env: {}, segredos: () => [],
    enviarPeloAgente: async (card, texto) => { tg.push(texto); focos.push(card); return true; },
    cardDe: (conversa) => cardDaConversa(banco, conversa), ligado: (n) => (m ? cardLigado(m.raiz, n) : false),
  });
  const x = await c10NaPergunta(t, banco, { avisos });
  m = x.m;
  writeFileSync(join(m.raiz, "config", "pessoas.json"), JSON.stringify({ gustavo: { dono: true, telegram: { id: 111 } } }));
  await m.esteira.ocioso();
  for (const c of focos) marcarFoco(m.raiz, c.agente, c.numero);
  assert.equal(tg.length, 1, tg.join(" | "));
  assert.match(tg[0], new RegExp(`^Card #${x.card.numero}: Botão de exportar`));
  assert.match(tg[0], /O conferente quer desfazer o que você pediu[^\n]*\n1\. Manter o que fiz\n2\. Desfazer\n\nResponda com o número ou escreva\./);
  assert.deepEqual(principal, [], "nada pelo bot principal");
  assert.ok(![...tg, ...principal].some((l) => /^Travou:/.test(l)), "a pergunta é o aviso, sem a linha de Travou");
  const telegram = criarTelegramNoPainel({ raiz: m.raiz, banco, rotasEsteira: x.rotas, enviarPeloAgente: async () => {}, env: {} });
  const r = await telegram.receber({ entrada: "gustavo--dev", texto: "manter", proposta: null });
  assert.equal(r.resposta, `Respondi no card #${x.card.numero}.`);
  await m.esteira.ocioso();
  await rodada(m);
  assert.match(m.chamadas[2].texto, /e o dono escolheu "Manter o que fiz"\.\] Não desfaça nada\./);
});

// Revisão final, FI1: a checagem vermelha no meio da fase de QA e Review não apaga o que o QA devolveu.
test("QA com C2 fail e a volta do Dev deixa a checagem vermelha: o Dev seguinte recebe o C2 e a saída da checagem", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let qa = 0;
  const m = montar(t, banco, { etapas: SO_QA, checar: [{ ok: true, saida: "ok", assinatura: "" }, vermelha("FAIL x.test")], rodar: {
    qa: (o) => escrever(o, "qa.md", QA(++qa === 1 ? { 1: "pass", 2: "fail" } : { 1: "pass", 2: "pass" })),
  } });
  const card = await cardEm(m, banco, {}, { spec: SPEC2 });
  await rodada(m);
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "qa", "dev"]);
  assert.equal((await lerCard(banco, card.numero)).estado, "na-fila");
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "qa", "dev", "dev", "qa"]);
  // A volta depois da vermelha retoma a sessão do Dev que respondeu ao QA e recebe só o que é novo: o C2 que segue aberto e a saída.
  const depoisDaVermelha = m.chamadas[3];
  assert.equal(depoisDaVermelha.primeira, false);
  assert.equal(depoisDaVermelha.sessao, m.chamadas[2].sessao);
  assert.match(depoisDaVermelha.texto, /^\[Painel: depois da sua última volta o servidor commitou e rodou a checagem, que falhou/);
  assert.match(depoisDaVermelha.texto, /O QA reprovou estes critérios[^\n]*:\n- C2 \[fail\] Critério 2 — evidence: visto no teste 2\n\nA checagem anterior falhou\. Saída:\nFAIL x\.test\n/);
  assert.doesNotMatch(depoisDaVermelha.texto, /Pedido do card/);
  assert.match(m.chamadas[2].texto, /corrija o que voltou, em qualquer ticket do spec/);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("Review com R1 bloqueante e a volta do Dev deixa a checagem vermelha: o Dev seguinte ainda pode discordar de R1", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let dev = 0;
  const R1 = "- R1 [blocking] src/a.mjs:12 — falta tratar o arquivo vazio";
  const m = montar(t, banco, { etapas: TUDO, checar: [{ ok: true, saida: "ok", assinatura: "" }, vermelha("FAIL x.test")], rodar: {
    dev: () => (++dev === 3 ? { texto: "olhei", textos: ["Consertei o teste.\nDiscordo de R1: o vazio nunca chega aqui"], erro: null } : PADRAO.dev()),
    review: (o) => escrever(o, "review.md", REVIEW(R1)),
  } });
  const card = await cardEm(m, banco);
  for (let i = 0; i < 3; i++) await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "review", "dev", "dev"]);
  assert.match(m.chamadas[3].texto, /O Review achou estes bloqueantes[^\n]*:\n- R1 \[blocking\] src\/a\.mjs:12 — falta tratar o arquivo vazio\n\nA checagem anterior falhou\. Saída:\nFAIL x\.test\n/);
  assert.equal(m.chamadas[3].sessao, m.chamadas[2].sessao, "a volta da vermelha segue na mesma sessão");
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.motivo, "O Dev discorda do achado R1. Decida no card.");
  const [disc] = await tipos(banco, card.numero, "discordancia");
  assert.deepEqual(disc.dados.achados, [{ achado: "R1", motivo: "o vazio nunca chega aqui", local: "src/a.mjs:12", texto: "falta tratar o arquivo vazio" }]);
});

// Revisão final, FI3: spec com critério repetido chega ao QA (card de antes da regra, spec editado depois do Produto).
test("spec com critério repetido no QA: o card trava na etapa qa sem reabrir o QA", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: SO_QA });
  const card = await cardEm(m, banco, {}, { spec: "## Critérios de aceite\n\n1. CSV. Como verificar: a\n1. PDF. Como verificar: b\n" });
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "qa"]);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.etapa, "qa");
  assert.equal(c.motivo, "A etapa qa não fechou: critério 1 repetido no spec.md; numere os critérios em sequência (1, 2, 3) e clique em Retomar.");
});

// Revisão final, FI2: pergunta expirada em etapa de segundo plano não deixa o card em fazendo sem rodada.
test("pergunta do QA que expira: o card trava com o aviso e solta a vaga; a resposta tardia não entrega; o Retomar reabre o QA", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const enviados = [];
  const avisos = criarAvisos({ enviarAoDono: async (x) => { enviados.push(x); }, env: {} });
  let qa = 0;
  const m = montar(t, banco, { etapas: SO_QA, avisos, rodar: {
    qa: async (o) => {
      if (++qa === 1) { await o.aoPergunta({ id: "q1", perguntas: [{ question: "Qual usuário de teste?" }] }); await nunca(); }
      escrever(o, "qa.md", QA());
    },
  } });
  const card = await cardEm(m, banco);
  await m.esteira.tique();
  await ate(() => m.esteira.perguntaAberta(card.numero).length === 1);
  assert.equal((await lerCard(banco, card.numero)).estado, "fazendo");
  m.timers[0].fn();
  assert.equal(m.esteira.vivo(card.numero), false, "a vaga sai na hora");
  await m.esteira.ocioso();
  const travado = await lerCard(banco, card.numero);
  assert.equal(travado.estado, "travou");
  assert.equal(travado.etapa, "qa");
  assert.equal(travado.motivo, PERGUNTA_EXPIROU);
  assert.equal(travado.motivo, "A pergunta expirou sem resposta. Clique em Retomar para reabrir a etapa.");
  assert.deepEqual((await tipos(banco, card.numero, "pergunta-expirou")).map((e) => e.dados), [{ id: "q1" }]);
  assert.deepEqual(enviados, ["Pergunta: Botão de exportar: Qual usuário de teste?", `Travou: Botão de exportar (gustavocardoso/x): ${PERGUNTA_EXPIROU}`]);
  assert.deepEqual(await m.esteira.responder({ numero: card.numero, id: "q1", respostas: { "Qual usuário de teste?": "admin" } }), { entregue: false });
  assert.equal((await lerCard(banco, card.numero)).estado, "travou");

  const r = await m.esteira.retomar({ numero: card.numero });
  assert.equal(r.estado, "na-fila");
  assert.equal(r.etapa, "qa");
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "qa", "qa"]);
  assert.equal(m.chamadas[2].primeira, true);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("Review com R1 [blocking] três vezes no mesmo arquivo: trava com 'a mesma falha 3 vezes'", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let n = 0;
  const m = montar(t, banco, { etapas: TUDO, rodar: { review: (o) => escrever(o, "review.md", REVIEW(`- R1 [blocking] src/a.mjs:${10 + n++} — quebra o critério 1`)) } });
  const card = await cardEm(m, banco);
  await rodada(m);
  const um = await lerCard(banco, card.numero);
  assert.equal(um.estado, "na-fila");
  assert.equal(um.motivo, "Review: achado R1 bloqueante");
  await rodada(m);
  assert.match(m.chamadas[2].texto, /O Review achou estes bloqueantes; use a skill receiving-code-review[^\n]*:\n- R1 \[blocking\] src\/a\.mjs:10 — quebra o critério 1$/);
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.motivo, "a mesma falha 3 vezes");
  assert.equal(c.volta, 3);
  assert.equal(c.etapa, "dev");
  assert.equal((await tipos(banco, card.numero, "freio")).length, 1);
  assert.equal(etapasDe(m).filter((e) => e === "review").length, 3);
  assert.equal(m.entregas.length, 0);
});

test("QA vermelho no mesmo critério três vezes trava com 'a mesma falha 3 vezes'; 5 voltas somando checagem, QA e Review travam", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const sempre = montar(t, banco, { etapas: SO_QA, rodar: { qa: (o) => escrever(o, "qa.md", QA({ 1: "fail" })) } });
  const a = await cardEm(sempre, banco);
  for (let i = 0; i < 3; i++) await rodada(sempre);
  const ca = await lerCard(banco, a.numero);
  assert.equal(ca.estado, "travou");
  assert.equal(ca.motivo, "a mesma falha 3 vezes");

  // Volta 1 checagem, 2 QA (C1), 3 Review, 4 checagem, 5 QA (C2): cada falha diferente, a quinta trava.
  let qa = 0, reviews = 0;
  const resultados = [{ 1: "fail", 2: "pass" }, { 1: "pass", 2: "fail" }];
  const m = montar(t, banco, {
    etapas: TUDO, checar: [vermelha("quebrou 1", "f1"), { ok: true, saida: "ok", assinatura: "" }, { ok: true, saida: "ok", assinatura: "" }, vermelha("quebrou 2", "f2")],
    rodar: { qa: (o) => escrever(o, "qa.md", QA(resultados[qa++])), review: (o) => escrever(o, "review.md", ++reviews === 2 ? REVIEW("- R1 [blocking] src/a.mjs:1 — quebra") : REVIEW()) },
  });
  const b = await cardEm(m, banco, {}, { spec: SPEC2 });
  for (let i = 0; i < 4; i++) {
    await rodada(m);
    assert.equal((await lerCard(banco, b.numero)).volta, i + 1);
  }
  await rodada(m);
  const cb = await lerCard(banco, b.numero);
  assert.equal(cb.estado, "travou");
  assert.equal(cb.motivo, "5 voltas sem passar no QA");
  assert.deepEqual((await tipos(banco, b.numero, "volta")).map((e) => e.dados.origem), ["checagem", "qa", "review", "checagem", "qa"]);
});

test("spec com 2 tickets e 2 critérios, com QA: o ticket 1 fecha na checagem verde; o QA só roda no fim, e a volta dele vai ao Dev sem ticket só", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let qa = 0;
  const voltasNoQa = [];
  const verde = { ok: true, saida: "ok", assinatura: "" };
  const m = montar(t, banco, { etapas: SO_QA, checar: [verde, verde, vermelha("quebrou")], rodar: { qa: async (o) => {
    voltasNoQa.push((await lerCard(banco, o.card.numero)).volta);
    escrever(o, "qa.md", QA(++qa === 1 ? { 1: "fail", 2: "pass" } : { 1: "pass", 2: "pass" }));
  } } });
  const card = await cardEm(m, banco, { volta: 2, semProgresso: 1, falhas: { f1: 1 } }, { spec: `${SPEC2}\n## Tickets\n\n1. CSV.\n2. PDF.\n` });
  await rodada(m);
  const um = await lerCard(banco, card.numero);
  assert.deepEqual(etapasDe(m), ["dev"], "o ticket 1 não passa pelo QA");
  assert.equal(um.estado, "na-fila");
  assert.equal(um.subcard, 1);
  assert.equal(um.volta, 0, "a troca de ticket zera os freios");
  assert.equal(um.semProgresso, 0);
  assert.deepEqual(um.falhas, {});
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "dev", "qa"]);
  assert.match(m.chamadas[1].texto, /trabalhe só no ticket 2/);
  const voltou = await lerCard(banco, card.numero);
  assert.equal(voltou.volta, 1);
  assert.equal(voltou.motivo, "QA: critério C1 falhou");
  await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).volta, 2, "checagem vermelha na fase do QA");
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "dev", "qa", "dev", "dev", "qa"]);
  for (const i of [3, 4]) assert.doesNotMatch(m.chamadas[i].texto, /trabalhe só no ticket/, `Dev ${i}`);
  assert.match(m.chamadas[3].texto, /corrija o que voltou, em qualquer ticket do spec/);
  // A volta da vermelha retoma a sessão da volta anterior, só com a saída (e o C1 que segue aberto).
  assert.equal(m.chamadas[4].sessao, m.chamadas[3].sessao);
  assert.match(m.chamadas[4].texto, /A checagem anterior falhou\. Saída:\nquebrou\n/);
  assert.deepEqual(voltasNoQa, [0, 2], "depois que o QA começa, a checagem verde não zera");
  const fim = await lerCard(banco, card.numero);
  assert.equal(fim.estado, "pr-pronta");
  assert.equal(fim.volta, 0);
  assert.equal(m.entregas.length, 1);
  assert.match(m.entregas[0].corpo, /- \[x\] C1 Critério 1[^\n]*\n- \[x\] C2 Critério 2/);
});

test("QA que mexe no worktree: o rastreado vai para o stash e todo não rastreado que ele criou sai (o que já estava fica); o card segue para a PR", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let m;
  m = montar(t, banco, { etapas: TUDO, rodar: { qa: (o) => { m.git.sujo = true; m.git.novos.push("notas.txt", "docs/fundo/x.png"); PADRAO.qa(o); } } });
  m.git.novos = ["antes.txt"];
  const card = await cardEm(m, banco);
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "review", "qa"]);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  assert.deepEqual(m.git.novos, ["antes.txt"], "nada do que já estava foi apagado");
  assert.deepEqual(m.descartes.map((d) => d.manter), [["antes.txt"], ["antes.txt"]]);
  const avisos = (await tipos(banco, card.numero, "aviso")).map((e) => e.dados.texto);
  assert.ok(avisos.includes("O QA mexeu no código; guardei num stash e segui com o código que passou na checagem."));
  assert.ok(avisos.some((a) => /^Já havia arquivos novos no worktree antes do QA;.*antes\.txt/.test(a)));
  assert.ok(avisos.some((a) => /^Já havia arquivos novos no worktree antes do Review;.*antes\.txt/.test(a)), "o aviso nomeia a etapa certa");
  const [apagados] = await tipos(banco, card.numero, "apagados");
  assert.equal(apagados.dados.etapa, "qa");
  assert.deepEqual(apagados.dados.arquivos, ["notas.txt", "docs/fundo/x.png"]);
  assert.match(apagados.dados.texto, /^Apaguei do worktree os arquivos novos que o QA criou: notas\.txt, docs\/fundo\/x\.png\.$/);
  assert.equal(m.descartes[1].rotulo, `esteira ${card.numero} qa volta 0`);
});

test("trava em vez de seguir: commit do Dev com erro, QA que commita, limpeza que falha, HEAD ilegível e foto que falha", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const casos = [
    { nome: "commit", ciclo: { commitarCard: async () => ({ mudou: false, erro: "index.lock existe" }) }, motivo: /^O commit da volta falhou: index\.lock existe$/, etapas: ["dev"] },
    { nome: "QA commita", qa: (m) => { m.git.cabeca = "outro-head"; }, motivo: /^O QA fez commit no worktree do card;.*git reset --hard c0ffee e clique em Retomar\.$/, etapas: ["dev", "qa"] },
    { nome: "limpeza", antes: (m) => { m.git.descartar = () => ({ descartou: false, novos: [], erro: "git stash falhou" }); }, motivo: /^Não consegui limpar o que o QA deixou no worktree: git stash falhou$/, etapas: ["dev", "qa"] },
    { nome: "HEAD", antes: (m) => { m.git.cabeca = null; }, motivo: /^Não consegui ler o commit do worktree do card para conferir o código\.$/, etapas: ["dev"] },
    { nome: "foto", antes: (m) => { m.git.foto = null; }, motivo: /^Não consegui listar os arquivos do worktree antes do QA\.$/, etapas: ["dev"] },
  ];
  for (const caso of casos) {
    let m;
    m = montar(t, banco, { etapas: SO_QA, ciclo: caso.ciclo ?? {}, rodar: { qa: (o) => { caso.qa?.(m); PADRAO.qa(o); } } });
    caso.antes?.(m);
    const card = await cardEm(m, banco);
    await rodada(m);
    const c = await lerCard(banco, card.numero);
    assert.equal(c.estado, "travou", caso.nome);
    assert.match(c.motivo, caso.motivo, caso.nome);
    assert.deepEqual(etapasDe(m), caso.etapas, caso.nome);
    if (caso.nome === "commit") assert.equal(m.checagens.length, 0, "commit com erro não roda a checagem");
    if (caso.nome === "foto") assert.equal(c.etapa, "qa");
  }
});

test("QA que cria arquivo e termina com erro: depois do Retomar, o QA novo usa a foto da sessão que falhou e o arquivo não chega à PR", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let m, qa = 0;
  const entregues = [];
  m = montar(t, banco, { etapas: SO_QA,
    ciclo: { entregarCard: async (o) => { entregues.push([...m.git.novos]); return { pr: PR }; } },
    rodar: { qa: (o) => {
      if (++qa === 1) { m.git.novos.push("servidor.log"); return { texto: "", textos: [], erro: "o processo caiu" }; }
      PADRAO.qa(o);
    } } });
  const card = await cardEm(m, banco);
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.etapa, "qa");
  assert.deepEqual(m.git.novos, ["servidor.log"], "o erro travou sem limpar");
  await m.esteira.retomar({ numero: card.numero });
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "qa", "qa"]);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  const fotos = (await tipos(banco, card.numero, "etapa")).filter((e) => e.dados.etapa === "qa" && e.dados.nova).map((e) => e.dados.foto);
  assert.deepEqual(fotos, [[], []], "o começo novo depois do erro reusa a foto da sessão que falhou");
  assert.deepEqual(m.git.novos, []);
  assert.deepEqual(entregues, [[]], "nada do QA que falhou chega ao entregarCard");
  assert.deepEqual((await tipos(banco, card.numero, "apagados"))[0].dados.arquivos, ["servidor.log"]);
});

test("qa.md velho não passa: o começo novo do QA guarda o anterior como qa-volta-<n>.md; o reabrir do pronta não guarda de novo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let qa = 0;
  const m = montar(t, banco, { etapas: SO_QA, rodar: {
    qa: (o) => { if (++qa === 1) escrever(o, "qa.md", QA({ 1: "fail" })); },
  } });
  const card = await cardEm(m, banco);
  await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).volta, 1);
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.motivo, "A etapa qa não fechou duas vezes: falta o qa.md.");
  assert.deepEqual(etapasDe(m), ["dev", "qa", "dev", "qa", "qa"]);
  assert.equal(m.chamadas[4].primeira, false, "o reabrir retoma a sessão");
  const pasta = pastaDeTrabalho(m.raiz, card.numero);
  assert.equal(existsSync(join(pasta, "qa.md")), false);
  assert.match(readFileSync(join(pasta, "qa-volta-1.md"), "utf8"), /C1 \[fail\]/);
  assert.equal(existsSync(join(pasta, "qa-volta-1-2.md")), false);
  assert.equal(m.entregas.length, 0);
});

test("seguir sem vaga para o QA (409): o card espera na fila na etapa qa, e o tique seguinte o começa", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let soltarDev;
  const devPreso = new Promise((r) => { soltarDev = r; });
  const m = montar(t, banco, { etapas: SO_QA, rodar: { dev: async () => { await devPreso; return PADRAO.dev(); }, grill: nunca } });
  const a = await cardEm(m, banco);
  await m.esteira.tique();
  await ate(() => m.chamadas.length === 1);
  const b = await m.esteira.criarCard(PEDIDO);
  // Com a vaga do dono ocupada pelo grill do B, um processo só: o QA do A não cabe.
  const arquivo = join(m.raiz, "config", "agentes.json");
  const cfg = JSON.parse(readFileSync(arquivo, "utf8"));
  cfg.agentes.dev.esteira.freios = { processos: 1 };
  writeFileSync(arquivo, JSON.stringify(cfg));
  soltarDev();
  await ate(async () => (await lerCard(banco, a.numero)).estado === "na-fila");
  const c = await lerCard(banco, a.numero);
  assert.equal(c.etapa, "qa");
  assert.equal(c.motivo, null);
  assert.deepEqual(etapasDe(m), ["dev", "grill"]);
  await m.esteira.cancelar(b.numero);
  await m.esteira.ocioso();
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "grill", "qa"]);
  assert.equal((await lerCard(banco, a.numero)).estado, "pr-pronta");
});

test("card com tela: o QA recebe o navegador com prints e perfil na pasta do card; o Dev e o Review, não; a PR leva o link da página de prints", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: TUDO, alcanca: DO_DONO, env: { PAINEL_DOMINIO: "painel.exemplo.com" }, rodar: { qa: (o) => {
    mkdirSync(o.navegador.saida, { recursive: true });
    writeFileSync(join(o.navegador.saida, "c1-lista.png"), "png");
    escrever(o, "qa.md", QA({ 1: "pass" }, { 1: "c1-lista.png" }));
  } } });
  const card = await cardEm(m, banco, { tela: true });
  await rodada(m);
  const base = pastaDeTrabalho(m.raiz, card.numero);
  const qa = m.chamadas.find((c) => c.etapa === "qa");
  assert.deepEqual(qa.navegador, { saida: join(base, "prints"), perfil: join(base, "navegador-perfil") });
  for (const c of m.chamadas.filter((x) => x.etapa !== "qa")) assert.equal("navegador" in c, false, c.etapa);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  assert.ok(m.entregas[0].corpo.includes(`## Screenshots\n\n- [All screenshots (1)](https://painel.exemplo.com/card/${card.numero}/prints)`));
});

test("Dev da rápida com tela: navegador próprio, e o perfil que sobrou sai; sem tela, ou só respondendo ao dono, não", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: TUDO, rodar: { dev: nunca } });
  const card = await cardEm(m, banco, { tela: true, nivel: "rapida" });
  await m.esteira.tique();
  await ate(() => m.chamadas.length === 1);
  const base = pastaDeTrabalho(m.raiz, card.numero);
  assert.deepEqual(m.chamadas[0].navegador, { saida: join(base, "prints"), perfil: join(base, "navegador-perfil") });
  assert.match(m.chamadas[0].texto, /É uma tarefa rápida/);
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
  for (const campos of [{ tela: false }, { estado: "pr-pronta", etapa: "review", pr: PR }]) {
    const n = montar(t, banco, { etapas: TUDO });
    const outro = await cardEm(n, banco, { tela: true, nivel: "rapida", ...campos });
    if (campos.pr) await n.esteira.mensagem({ numero: outro.numero, texto: "já está no ar?" });
    await rodada(n);
    assert.equal(n.chamadas[0].etapa, "dev");
    assert.equal("navegador" in n.chamadas[0], false, JSON.stringify(campos));
    await n.esteira.cancelar(outro.numero).catch(() => {});
  }
});

test("esforço: o QA da normal roda em médio e o resto no do card; na cuidadosa, tudo no do card", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (const [nivel, esperado] of [["normal", ["max", "max", "medium"]], [null, ["max", "max", "medium"]], ["cuidadosa", ["max", "max", "max"]]]) {
    const m = montar(t, banco, { etapas: TUDO });
    const c = await cardEm(m, banco, { nivel });
    await banco.consultar("update esteira_cards set esforco = 'max' where numero = $1", [c.numero]);
    await rodada(m);
    assert.deepEqual(m.chamadas.filter((x) => x.etapa !== "seguranca").map((x) => [x.etapa, x.card.esforco]), [["dev", esperado[0]], ["review", esperado[1]], ["qa", esperado[2]]], String(nivel));
    assert.equal((await lerCard(banco, c.numero)).esforco, "max", "o card não muda");
  }
});

test("modelo por etapa: grill, QA, review e segurança vão no Sonnet; o dev e o card de outro modelo ficam como estão", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: { ...TUDO, seguranca: true } });
  const c = await cardEm(m, banco, {});
  await banco.consultar("update esteira_cards set modelo = 'claude-code' where numero = $1", [c.numero]);
  await rodada(m);
  const porEtapa = Object.fromEntries(m.chamadas.map((x) => [x.etapa, x.card.modelo]));
  assert.equal(porEtapa.qa, "sonnet");
  assert.equal(porEtapa.review, "sonnet");
  assert.equal(porEtapa.seguranca, "sonnet");
  assert.equal(porEtapa.dev, "claude-code");
  assert.equal((await lerCard(banco, c.numero)).modelo, "claude-code", "o card não muda");
  const d = montar(t, banco, { etapas: TUDO });
  const outro = await cardEm(d, banco, {});
  await banco.consultar("update esteira_cards set modelo = 'claude-code-deepseek' where numero = $1", [outro.numero]);
  await rodada(d);
  assert.deepEqual(d.chamadas.map((x) => x.card.modelo), d.chamadas.map(() => "claude-code-deepseek"));
});

test("skill que o nível não usa não trava: sem implement a rápida roda, sem code-review só a cuidadosa trava", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const skills = SKILLS.filter((s) => s !== "implement" && s !== "code-review");
  const rapida = montar(t, banco, { etapas: TUDO, skills });
  const a = await cardEm(rapida, banco, { nivel: "rapida" });
  await rodada(rapida);
  assert.equal((await lerCard(banco, a.numero)).estado, "pr-pronta");
  assert.equal((await tipos(banco, a.numero, "aviso")).length, 0, "nem avisa da skill que não usa");
  for (const [nivel, estado] of [["normal", "pr-pronta"], ["cuidadosa", "travou"]]) {
    const m = montar(t, banco, { etapas: TUDO, skills: SKILLS.filter((s) => s !== "code-review") });
    const c = await cardEm(m, banco, { nivel });
    await rodada(m);
    const fim = await lerCard(banco, c.numero);
    assert.equal(fim.estado, estado, nivel);
    if (estado === "travou") assert.match(fim.motivo, /Falta a skill code-review/);
  }
});

test("segunda rodada: o QA e o Review recebem o relatório e o commit da anterior e só conferem o que mudou", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: TUDO, rodar: DUAS_RODADAS() });
  const card = await cardEm(m, banco, {}, { spec: SPEC2 });
  await ATE_O_FIM(m);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  assert.deepEqual(m.chamadas.map((x) => x.etapa), ["dev", "review", "dev", "review", "qa", "dev", "review", "qa"]);
  const [qa1, qa2] = m.chamadas.filter((x) => x.etapa === "qa").map((x) => x.texto);
  const [rev1, rev2, rev3] = m.chamadas.filter((x) => x.etapa === "review").map((x) => x.texto);
  const pasta = pastaDeTrabalho(m.raiz, card.numero);
  assert.match(qa1, /Verifique cada critério/);
  assert.doesNotMatch(qa1, /git diff|from round/);
  const guardado = (texto, etapa) => texto.match(new RegExp(`${etapa}-volta-[\\d-]+\\.md`))?.[0];
  assert.doesNotMatch(qa2, /Verifique cada critério/);
  assert.ok(qa2.includes("`git diff c0ffee2..HEAD`"));
  assert.ok(qa2.includes("evidence: from round 1, not affected:"));
  assert.match(qa2, /só C2, que falhou, e os critérios que esse diff pode afetar/);
  assert.match(readFileSync(join(pasta, guardado(qa2, "qa")), "utf8"), /C2 \[fail\]/);
  assert.doesNotMatch(rev1, /diff-novo/);
  for (const texto of [rev2, rev3]) assert.match(texto, /O que mudou desde ele está em \S*diff-novo-review\.patch/);
  assert.deepEqual(m.diffs.map((d) => [basename(d.arquivo), d.desde ?? null]), [
    ["diff-completo.patch", null], ["diff-completo.patch", null], ["diff-novo-review.patch", "c0ffee"], ["diff-completo.patch", null], ["diff-novo-review.patch", "c0ffee2"]]);
  assert.match(readFileSync(join(pasta, guardado(rev2, "review")), "utf8"), /R1 \[blocking\]/);
});

test("segunda rodada: sem o relatório, com o commit fora da branch, ou no card que virou cuidadosa, o pedido é o inteiro; na cuidadosa de sempre, só o que mudou", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (const caso of ["sumido", "fora", "cuidadosa", "virou"]) {
    const rodar = DUAS_RODADAS();
    const m = montar(t, banco, { etapas: TUDO, rodar: { ...rodar, dev: (o) => {
      const pasta = o.extraDirs[0];
      if (caso === "sumido") for (const f of ["qa.md", "review.md", "seguranca.md"]) rmSync(join(pasta, f), { force: true });
      if (caso === "virou" && m.chamadas.length > 3) m.git.mudados = ["src/login.mjs"];
    } } });
    if (caso === "fora") m.git.naBranch = false;
    await cardEm(m, banco, { nivel: caso === "cuidadosa" ? "cuidadosa" : "normal" }, { spec: SPEC2 });
    await ATE_O_FIM(m);
    const textos = (etapa) => m.chamadas.filter((x) => x.etapa === etapa).map((x) => x.texto);
    const qa2 = textos("qa")[1], rev2 = textos("review")[caso === "virou" ? 2 : 1];
    if (caso === "cuidadosa") { assert.match(qa2, /git diff c0ffee/); assert.match(rev2, /^\/code-review ponto fixo: `c0ffee`[\s\S]*diff-novo-review\.patch/); }
    else { assert.match(qa2, /Verifique cada critério/, caso); assert.doesNotMatch(qa2, /from round/, caso); }
    if (caso !== "cuidadosa") assert.doesNotMatch(rev2, /diff-novo|ponto fixo: `c0ffee/, caso);
  }
});

test("segunda rodada do QA interrompida: o retomar recebe o mesmo pedido, com o relatório da rodada que fechou", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let vez = 0;
  const m = montar(t, banco, { etapas: { ...TUDO, review: false }, rodar: { qa: (o) => {
    if (++vez === 2) { escrever(o, "qa.md", "pela metade"); throw new Error("caiu"); }
    escrever(o, "qa.md", QA({ 1: "pass", 2: vez === 1 ? "fail" : "pass" }));
  } } });
  const card = await cardEm(m, banco, {}, { spec: SPEC2 });
  await rodada(m); await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).estado, "travou");
  await m.esteira.retomar({ numero: card.numero });
  await rodada(m);
  const [, qa2, qa3] = m.chamadas.filter((x) => x.etapa === "qa").map((x) => x.texto.match(/qa-volta-[\d-]+\.md/)?.[0]);
  assert.ok(qa2);
  assert.equal(qa3, qa2);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

// ---------- Nível: a trava de arquivo sensível e a troca do dono ----------

const MAIS_CUIDADO = "Isto mexe em login e senha. Vou conferir com mais cuidado.";
const niveis = async (banco, numero) => (await tipos(banco, numero, "nivel")).map((e) => e.dados);
const andamentos = async (banco, numero) => (await tipos(banco, numero, "andamento")).map((e) => e.dados.texto);

test("trava: rápida que mexe em login sobe para cuidadosa e ganha a revisão inteira e o QA, com uma linha só", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: TUDO });
  m.git.mudados = ["site/servidor/login.mjs", "src/a.mjs"];
  const card = await cardEm(m, banco, { nivel: "rapida" });
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.deepEqual([c.estado, c.nivel, c.nivelMinimo], ["pr-pronta", "cuidadosa", "cuidadosa"]);
  assert.deepEqual(emOrdem(m.chamadas).map((x) => x.etapa), ["dev", "review", "seguranca", "qa"]);
  assert.match(emOrdem(m.chamadas)[1].texto, /^\/code-review/);
  assert.deepEqual(await niveis(banco, card.numero), [{ de: "rapida", para: "cuidadosa", por: "sensivel", arquivos: ["site/servidor/login.mjs"] }]);
  assert.equal((await andamentos(banco, card.numero)).filter((x) => x === MAIS_CUIDADO).length, 1);
});

test("trava: só CSS, imagem e tela não sobem; os prefixos do projeto sobem; card já cuidadosa trava sem falar", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (const [nivel, mudados, sensivel, final, minimo, falas] of [
    ["rapida", ["site/publico/revy-tokens.css", "img/login.png"], undefined, "rapida", null, 0],
    ["rapida", ["src/pagamento/cartao.mjs"], ["src/pagamento"], "cuidadosa", "cuidadosa", 1],
    [null, ["src/auth.mjs"], undefined, "cuidadosa", "cuidadosa", 1],
    ["cuidadosa", ["src/auth.mjs"], undefined, "cuidadosa", "cuidadosa", 0],
  ]) {
    const m = montar(t, banco, { etapas: TUDO, ...(sensivel && { cliente: { esteira: { donosMain: [], orgsBarradas: [], sensivel } } }) });
    m.git.mudados = mudados;
    const card = await cardEm(m, banco, { nivel });
    await rodada(m);
    const c = await lerCard(banco, card.numero);
    assert.deepEqual([c.estado, c.nivel, c.nivelMinimo], ["pr-pronta", final, minimo], mudados[0]);
    assert.equal((await andamentos(banco, card.numero)).filter((x) => /mais cuidado/.test(x)).length, falas, mudados[0]);
    assert.equal((await niveis(banco, card.numero)).length, minimo ? 1 : 0);
  }
});

test("trava: o git fora não derruba a volta; a rápida vira normal e não volta, a cuidadosa fica", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (const [nivel, final, falas] of [["rapida", "normal", 1], [null, null, 0], ["cuidadosa", "cuidadosa", 0]]) {
    const m = montar(t, banco, { etapas: TUDO, rodar: { qa: nunca } });
    m.git.mudados = null;
    const card = await cardEm(m, banco, { nivel });
    await m.esteira.tique();
    await ate(() => m.chamadas.some((x) => x.etapa === "qa"));
    const c = await lerCard(banco, card.numero);
    assert.deepEqual([c.estado, c.nivel, c.nivelMinimo], ["fazendo", final, "normal"], String(nivel));
    assert.equal((await andamentos(banco, card.numero)).filter((x) => /Não consegui ver tudo/.test(x)).length, falas);
    await assert.rejects(m.esteira.trocarNivel({ numero: card.numero, nivel: "rapida" }), (e) => e.status === 409 && /conferência normal/.test(e.message));
    await m.esteira.cancelar(card.numero);
    await m.esteira.ocioso();
  }
});

test("trava: vale na volta aberta por mensagem com a PR pronta, e não desce quando o arquivo sai da mudança", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: TUDO });
  const card = await cardEm(m, banco, { nivel: "rapida", estado: "pr-pronta", etapa: "review", pr: PR });
  m.git.mudados = ["src/senha.mjs"];
  await m.esteira.mensagem({ numero: card.numero, texto: "muda a senha também" });
  await rodada(m); await rodada(m);
  assert.deepEqual(emOrdem(m.chamadas).map((x) => x.etapa), ["dev", "review", "seguranca", "qa"]);
  assert.doesNotMatch(m.chamadas[0].texto, /tarefa rápida|\/implement/, "o pedido segue o de quem só responde");
  assert.match(emOrdem(m.chamadas)[1].texto, /^\/code-review/);
  m.git.mudados = ["src/a.mjs"];
  await m.esteira.mensagem({ numero: card.numero, texto: "desfaz a senha" });
  await rodada(m); await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.deepEqual([c.estado, c.nivel, c.nivelMinimo], ["pr-pronta", "cuidadosa", "cuidadosa"]);
  assert.deepEqual(emOrdem(m.chamadas.slice(4)).map((x) => x.etapa), ["dev", "review", "seguranca", "qa"]);
  assert.equal((await niveis(banco, card.numero)).length, 1);
});

test("trava com o card cancelado no meio: não grava nível, evento nem linha", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let numero;
  const m = montar(t, banco, { etapas: TUDO, ciclo: { arquivosMudados: async () => { await mudar(banco, numero, { estado: "cancelado", despacho: null }); return ["src/login.mjs"]; } } });
  numero = (await cardEm(m, banco, { nivel: "rapida" })).numero;
  await rodada(m);
  const c = await lerCard(banco, numero);
  assert.deepEqual([c.estado, c.nivel, c.nivelMinimo], ["cancelado", "rapida", null]);
  assert.deepEqual(await niveis(banco, numero), []);
  assert.equal(m.checagens.length, 0);
});

test("o dono troca o nível enquanto a trava grava: a trava ganha, nas duas ordens", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (const [de, para] of [["rapida", "normal"], ["cuidadosa", "rapida"], ["normal", "cuidadosa"]]) {
    let m, numero, trocou = null;
    // A troca entra entre a leitura do card pela rodada e a escrita da trava.
    m = montar(t, banco, { etapas: { ...TUDO, review: false }, rodar: { qa: nunca }, ciclo: { arquivosMudados: async () => { trocou ??= await m.esteira.trocarNivel({ numero, nivel: para }); return ["src/login.mjs"]; } } });
    numero = (await cardEm(m, banco, { nivel: de })).numero;
    await m.esteira.tique();
    await ate(() => m.chamadas.some((x) => x.etapa === "qa"));
    assert.equal(trocou.nivel, para);
    const c = await lerCard(banco, numero);
    assert.deepEqual([c.nivel, c.nivelMinimo], ["cuidadosa", "cuidadosa"], `${de} -> ${para}`);
    assert.equal((await niveis(banco, numero)).at(-1).de, para, "o evento diz de onde ele subiu de verdade");
    // Depois da trava, o dono não desce.
    await assert.rejects(m.esteira.trocarNivel({ numero, nivel: "normal" }), (e) => e.status === 409 && e.message === "Este card mexe em login e senha. Ele precisa da conferência completa.");
    await m.esteira.cancelar(numero);
    await m.esteira.ocioso();
  }
});

test("trocarNivel: grava e conta uma vez; igual não repete; inválido 400, sumido 404, fechado 409", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const { numero, despacho } = await cardEm(m, banco, { nivel: null });
  assert.equal((await m.esteira.trocarNivel({ numero, nivel: "normal" })).nivel, "normal");
  assert.deepEqual(await niveis(banco, numero), [], "já valia normal");
  const [a, b, c] = await Promise.all(["rapida", "cuidadosa", "cuidadosa"].map((nivel) => m.esteira.trocarNivel({ numero, nivel })));
  assert.deepEqual([a.nivel, b.nivel, c.nivel], ["rapida", "cuidadosa", "cuidadosa"], "uma por vez, na ordem dos cliques");
  assert.deepEqual(await niveis(banco, numero), [{ de: "normal", para: "rapida", por: "dono" }, { de: "rapida", para: "cuidadosa", por: "dono" }]);
  assert.equal((await lerCard(banco, numero)).despacho, despacho, "a troca não tira o card de quem está com ele");
  for (const nivel of ["", "urgente", null, undefined, 3]) assert.throws(() => m.esteira.trocarNivel({ numero, nivel }), (e) => e.status === 400);
  await assert.rejects(m.esteira.trocarNivel({ numero: 999, nivel: "normal" }), (e) => e.status === 404);
  for (const campos of [{ pr: PR }, { estado: "pr-pronta", pr: PR }, { estado: "feito" }]) {
    await mudar(banco, numero, campos);
    await assert.rejects(m.esteira.trocarNivel({ numero, nivel: "rapida" }), (e) => e.status === 409 && e.message === "A mudança já está pronta. O nível não muda mais.");
  }
  await mudar(banco, numero, { estado: "cancelado", pr: null });
  await assert.rejects(m.esteira.trocarNivel({ numero, nivel: "rapida" }), (e) => e.status === 409);
});

test("rápida que vira normal com a revisão rodando: o QA que ela pulou roda antes da PR", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (const [etapas, esperado] of [[TUDO, ["dev", "review", "qa"]], [{ ...TUDO, qa: false }, ["dev", "review"]]]) {
    let trocou = false;
    const m = montar(t, banco, { etapas, rodar: { review: async (o) => {
      if (!trocou) { trocou = true; await m.esteira.trocarNivel({ numero: o.card.numero, nivel: "normal" }); }
      escrever(o, "review.md", REVIEW());
    } } });
    const card = await cardEm(m, banco, { nivel: "rapida" });
    await rodada(m); await rodada(m);
    assert.deepEqual(m.chamadas.map((x) => x.etapa), esperado);
    assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
    assert.equal(m.entregas.length, 1);
  }
});

test("a PR abrindo: a troca em andamento acaba antes, e uma nova é recusada", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let soltar, recusa = null;
  const presa = new Promise((r) => { soltar = r; });
  const m = montar(t, banco, { ciclo: { entregarCard: async () => { await presa; return { pr: PR }; } } });
  const { numero } = await cardEm(m, banco, { nivel: "rapida" });
  await m.esteira.tique();
  await ate(() => m.esteira.fase(numero)?.nome === "pr");
  try { m.esteira.trocarNivel({ numero, nivel: "cuidadosa" }); } catch (e) { recusa = e; }
  assert.deepEqual([recusa?.status, recusa?.message], [409, "A mudança já está pronta. O nível não muda mais."]);
  soltar();
  await m.esteira.ocioso();
  const c = await lerCard(banco, numero);
  assert.deepEqual([c.estado, c.nivel], ["pr-pronta", "rapida"]);
});

test("normal que vira rápida com o QA na fila: o QA não roda e a PR não leva o relatório velho", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: TUDO });
  const card = await cardEm(m, banco, { nivel: "normal", etapa: "qa" });
  writeFileSync(join(pastaDeTrabalho(m.raiz, card.numero), "qa.md"), QA({ 1: "pass" }));
  await evento(banco, card.numero, "checagem", { ok: true, cabeca: m.git.cabeca });
  await m.esteira.trocarNivel({ numero: card.numero, nivel: "rapida" });
  await rodada(m); await rodada(m);
  assert.deepEqual(m.chamadas.map((x) => x.etapa), ["review"]);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  assert.match(m.entregas[0].corpo, /QA was not run/);
});

test("PR em repo público do dono ou privado de outra org: o corpo não tem o domínio do painel, a linha Card: nem o link dos prints", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (const alcanca of [{ ...DO_DONO, privado: false }, { ...DO_DONO, dono: "acme-org" }, { erro: "HTTP 502" }]) {
    const m = montar(t, banco, { etapas: TUDO, alcanca, env: { PAINEL_DOMINIO: "painel.exemplo.com" }, rodar: { qa: (o) => {
      mkdirSync(o.navegador.saida, { recursive: true });
      writeFileSync(join(o.navegador.saida, "c1-lista.png"), "png");
      escrever(o, "qa.md", QA({ 1: "pass" }, { 1: "c1-lista.png" }));
    } } });
    const card = await cardEm(m, banco, { tela: true });
    await rodada(m);
    assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta", JSON.stringify(alcanca));
    const { corpo } = m.entregas[0];
    assert.doesNotMatch(corpo, /painel\.exemplo\.com/);
    assert.doesNotMatch(corpo, /Card:/);
    assert.doesNotMatch(corpo, /conversa\?abrir=|\/api\/esteira\/print/);
    assert.ok(!corpo.includes(card.conversa));
    // O resto do corpo segue: critérios do QA, review, checagem e os prints pelo nome.
    assert.match(corpo, /## Acceptance criteria\n\n- \[x\] C1 /);
    assert.match(corpo, /## Review\n\nNo findings\./);
    assert.match(corpo, /## Checks\n\n`npm test` passed/);
    assert.ok(corpo.includes("## Screenshots\n\n- c1-lista.png\n"));
  }
});

test("repo barrado no QA: pela cadeia o card trava na etapa qa sem rodar o QA nem prender a vaga; Retomar e recuperar não passam; fora da lista, o QA roda", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: TUDO });
  const ub = await cardEm(m, banco, {}, { repo: UB, projeto: "ub" });
  const b = await cardEm(m, banco);
  await rodada(m);
  const c = await lerCard(banco, ub.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.etapa, "qa");
  assert.equal(c.motivo, MOTIVO_UB);
  assert.match(c.motivo, /ponto 6/);
  assert.deepEqual(m.chamadas.map((x) => [x.card.numero, x.etapa]), [[ub.numero, "dev"], [ub.numero, "review"]]);
  assert.equal(m.esteira.vivo(ub.numero), false);
  await rodada(m);
  assert.deepEqual(m.chamadas.slice(2).map((x) => [x.card.numero, x.etapa]), [[b.numero, "dev"], [b.numero, "review"], [b.numero, "qa"]], "a vaga não ficou presa");

  // [Retomar] com o repo ainda na lista: volta à fila e o tique seguinte trava de novo, sem QA. O worktree dele segue no commit dele.
  m.git.cabeca = "c0ffee";
  assert.equal((await m.esteira.retomar({ numero: ub.numero })).estado, "na-fila");
  await rodada(m);
  const de = await lerCard(banco, ub.numero);
  assert.equal(de.estado, "travou");
  assert.equal(de.motivo, MOTIVO_UB);

  // Painel reiniciado com um card do repo em QA: o recuperar o põe na fila (e apaga o perfil que sobrou); o tique trava.
  const meio = await cardEm(m, banco, { estado: "fazendo", etapa: "qa", despacho: "despacho-velho", sessao: randomUUID() }, { repo: UB, projeto: "ub" });
  await evento(banco, meio.numero, "etapa", { etapa: "qa", despacho: "despacho-velho", nova: true });
  const perfil = join(pastaDeTrabalho(m.raiz, meio.numero), "navegador-perfil");
  mkdirSync(perfil, { recursive: true });
  writeFileSync(join(perfil, "Cookies"), "x");
  assert.deepEqual((await m.esteira.recuperar()).fila, [meio.numero]);
  assert.equal(existsSync(perfil), false, "o perfil da etapa interrompida sai (S21)");
  await rodada(m);
  const rec = await lerCard(banco, meio.numero);
  assert.equal(rec.estado, "travou");
  assert.equal(rec.motivo, MOTIVO_UB);
  assert.ok(!m.chamadas.some((x) => x.etapa === "qa" && [ub.numero, meio.numero].includes(x.card.numero)));

  // Fora da lista (cliente.json com o bloco esteira completo): o Retomar leva ao QA.
  writeFileSync(join(m.raiz, "config", "cliente.json"), JSON.stringify({ esteira: { donosMain: ["gustavocardoso"], orgsBarradas: ["AcmeLabs"], qaBarrado: [] } }));
  await m.esteira.retomar({ numero: ub.numero });
  await rodada(m);
  assert.ok(m.chamadas.some((x) => x.etapa === "qa" && x.card.numero === ub.numero));
});

test("criarCard num repo barrado no QA: o card nasce com o aviso do mesmo texto; com o QA desligado ou outro repo, sem aviso", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  // Sem slug no alcance, o card fica com o nome pedido (UB ou acme/app).
  const opcoes = (etapas) => ({ etapas, alcanca: { ok: true, permissao: "ADMIN", arquivado: false }, rodar: { grill: nunca },
    cliente: { esteira: { donosMain: ["gustavocardoso", "AcmeLabs"], orgsBarradas: [], qaBarrado: [UB] } } });
  const avisos = async (numero) => (await tipos(banco, numero, "aviso")).map((e) => e.dados.texto);
  const m = montar(t, banco, opcoes(TUDO));
  const card = await m.esteira.criarCard({ ...PEDIDO, repo: UB });
  assert.equal(card.repo, UB);
  assert.deepEqual(await avisos(card.numero), [MOTIVO_UB]);
  await m.esteira.cancelar(card.numero);
  const x = await m.esteira.criarCard(PEDIDO);
  assert.deepEqual(await avisos(x.numero), []);
  await m.esteira.cancelar(x.numero);
  const sem = montar(t, banco, opcoes({ qa: false, review: true }));
  const s = await sem.esteira.criarCard({ ...PEDIDO, repo: UB });
  assert.deepEqual(await avisos(s.numero), []);
  await sem.esteira.cancelar(s.numero);
  await m.esteira.ocioso();
  await sem.esteira.ocioso();
});

test("vaga: com o card A na checagem, o tique não começa o B; quando A vira pr-pronta, o tique seguinte pega o B", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let soltar;
  const presa = new Promise((r) => { soltar = r; });
  let checagens = 0;
  const m = montar(t, banco, { etapas: TUDO, checagem: {
    rodarChecagem: async () => { if (checagens++ === 0) await presa; return { ok: true, saida: "ok", assinatura: "" }; },
    checagemDoBrain: async () => ({ ok: true, saida: "", assinatura: "" }),
  } });
  const a = await cardEm(m, banco);
  const b = await cardEm(m, banco);
  await m.esteira.tique();
  await ate(() => checagens === 1);
  await m.esteira.tique();
  await m.esteira.tique();
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(m.chamadas.map((c) => c.card.numero), [a.numero]);
  assert.equal(m.esteira.vivo(a.numero), true, "a vaga segue com A durante a checagem");
  assert.equal((await lerCard(banco, b.numero)).estado, "na-fila");
  soltar();
  await m.esteira.ocioso();
  assert.equal((await lerCard(banco, a.numero)).estado, "pr-pronta");
  assert.deepEqual(m.chamadas.map((c) => [c.card.numero, c.etapa]), [[a.numero, "dev"], [a.numero, "review"], [a.numero, "qa"]]);
  await rodada(m);
  assert.equal(m.chamadas[3].card.numero, b.numero);
});

test("Dev discorda de R2: trava sem checagem; decidirAchado descartar grava em decisoes.md, publica e devolve ao Dev; o R2 de novo não conta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let dev = 0;
  const R2 = "- R2 [blocking] src/a.mjs:12 — falta tratar o arquivo vazio";
  const m = montar(t, banco, { etapas: TUDO, rodar: {
    dev: () => (++dev === 2 ? { texto: "olhei", textos: ["olhei o achado", "Mantive.\nDiscordo de R2: já coberto pelo teste x"], erro: null } : PADRAO.dev()),
    review: (o) => escrever(o, "review.md", REVIEW(R2, "- R3 [non-blocking] src/b.mjs:40 — nome confuso")),
  } });
  const card = await cardEm(m, banco);
  await rodada(m);
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.motivo, "O Dev discorda do achado R2. Decida no card.");
  assert.equal(m.checagens.length, 1, "a volta da discordância não roda a checagem");
  assert.equal(m.commits.length, 2, "o que o Dev mexeu é commitado");
  const [disc] = await tipos(banco, card.numero, "discordancia");
  assert.deepEqual(disc.dados.achados, [{ achado: "R2", motivo: "já coberto pelo teste x", local: "src/a.mjs:12", texto: "falta tratar o arquivo vazio" }]);
  await assert.rejects(m.esteira.retomar({ numero: card.numero }), (e) => e.status === 409 && e.message === "Decida os achados primeiro.");

  const syncs = m.syncs.length;
  const d = await m.esteira.decidirAchado({ numero: card.numero, achado: "R2", decisao: "descartar", texto: "já coberto pelo teste x" });
  assert.equal(d.estado, "na-fila");
  assert.equal(d.etapa, "dev");
  assert.equal(d.motivo, null);
  const decisoes = readFileSync(join(pastaDeTrabalho(m.raiz, card.numero), "decisoes.md"), "utf8");
  assert.match(decisoes, /## Decisões do review\n\n- R2 \(volta 1\): descartado\. já coberto pelo teste x\n$/);
  assert.ok(m.syncs.slice(syncs).some((s) => s.apenas.some((p) => p.endsWith("/decisoes.md"))), "publicar foi chamado");
  await assert.rejects(m.esteira.decidirAchado({ numero: card.numero, achado: "R2", decisao: "descartar" }), (e) => e.status === 409 && e.message === "Não há discordância aberta sobre esse achado.");
  const voltaDecisao = (await tipos(banco, card.numero, "volta")).at(-1).dados;
  assert.equal(voltaDecisao.origem, "decisao");
  assert.equal(voltaDecisao.contarProgresso, false);

  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "review", "dev", "dev", "review"]);
  await rodada(m); // o R3, que é leve, ainda vai ao Dev uma vez
  assert.deepEqual(etapasDe(m).slice(5), ["dev", "review", "qa"]);
  assert.match(m.chamadas[3].texto, /O dono decidiu sobre os achados:\n- R2 \(src\/a\.mjs:12 — falta tratar o arquivo vazio\): descartado; não corrija\. já coberto pelo teste x$/);
  assert.match(m.chamadas[4].texto, /não repita: R2 \[blocking\] src\/a\.mjs:12 — falta tratar o arquivo vazio\./);
  const fim = await lerCard(banco, card.numero);
  assert.equal(fim.estado, "pr-pronta");
  assert.match(m.entregas[0].corpo, /## Review\n\n- R3 src\/b\.mjs:40 — nome confuso\n- Dismissed by the owner: R2 — já coberto pelo teste x\n/);
  assert.ok(existsSync(join(pastaDeTrabalho(m.raiz, card.numero), "review-volta-1.md")), "o review.md da rodada anterior ficou guardado");
});

test("decidirAchado: dois cliques ao mesmo tempo no mesmo achado, um vale e o outro dá 409; uma decisão e uma volta só", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let dev = 0;
  const m = montar(t, banco, { etapas: TUDO, rodar: {
    dev: () => (++dev === 2 ? { texto: "x", textos: ["Discordo de R2: já coberto"], erro: null } : PADRAO.dev()),
    review: (o) => escrever(o, "review.md", REVIEW("- R2 [blocking] src/a.mjs:12 — falta tratar o vazio")),
  } });
  const card = await cardEm(m, banco);
  await rodada(m);
  await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).estado, "travou");
  const r = await Promise.allSettled([1, 2].map(() => m.esteira.decidirAchado({ numero: card.numero, achado: "R2", decisao: "descartar", texto: "ok" })));
  assert.deepEqual(r.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(r.find((x) => x.status === "rejected").reason.status, 409);
  assert.equal((await tipos(banco, card.numero, "decisao")).length, 1);
  assert.equal((await tipos(banco, card.numero, "volta")).filter((e) => e.dados.origem === "decisao").length, 1);
  assert.equal((await lerCard(banco, card.numero)).estado, "na-fila");
  assert.equal((readFileSync(join(pastaDeTrabalho(m.raiz, card.numero), "decisoes.md"), "utf8").match(/- R2 \(volta 1\)/g) ?? []).length, 1);
});

test("duas discordâncias: a primeira decisão deixa o card travado; a segunda devolve ao Dev com as duas; card sem discordância dá 409", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let dev = 0;
  const m = montar(t, banco, { etapas: TUDO, rodar: {
    dev: () => (++dev === 2 ? { texto: "x", textos: ["Discordo de R1: não é bug\nDiscordo de R2: fora do escopo\nDiscordo de R9: nem existe"], erro: null } : PADRAO.dev()),
    review: (o) => escrever(o, "review.md", REVIEW("- R1 [blocking] src/a.mjs:1 — um", "- R2 [blocking] src/b.mjs:2 — dois")),
  } });
  const card = await cardEm(m, banco);
  await rodada(m);
  await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).motivo, "O Dev discorda dos achados R1 e R2. Decida no card.");
  const um = await m.esteira.decidirAchado({ numero: card.numero, achado: "r1", decisao: "manter", texto: "é bug sim" });
  assert.equal(um.estado, "travou");
  const dois = await m.esteira.decidirAchado({ numero: card.numero, achado: "R2", decisao: "descartar", texto: "" });
  assert.equal(dois.estado, "na-fila");
  assert.deepEqual((await tipos(banco, card.numero, "volta")).at(-1).dados.itens, [
    "R1 (src/a.mjs:1 — um): mantido; corrija. é bug sim", "R2 (src/b.mjs:2 — dois): descartado; não corrija."]);
  assert.match(readFileSync(join(pastaDeTrabalho(m.raiz, card.numero), "decisoes.md"), "utf8"), /- R1 \(volta 1\): mantido\. é bug sim\n- R2 \(volta 1\): descartado\.\n$/);
  await assert.rejects(m.esteira.decidirAchado({ numero: card.numero, achado: "R1", decisao: "talvez" }), (e) => e.status === 400);
  const outro = await cardEm(m, banco, { estado: "travou", motivo: "x" });
  await assert.rejects(m.esteira.decidirAchado({ numero: outro.numero, achado: "R1", decisao: "manter" }), (e) => e.status === 409);
});

test("retomar: card travado por 5 voltas zera os freios e volta à fila com a mensagem; com o dono, abre na hora; fora de travou dá 409", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const preso = await cardEm(m, banco, { estado: "travou", motivo: "5 voltas sem passar na checagem", volta: 5, semProgresso: 1, falhas: { f1: 2 } });
  const c = await m.esteira.retomar({ numero: preso.numero, texto: "tenta com o fixture novo" });
  assert.equal(c.estado, "na-fila");
  assert.equal(c.etapa, "dev");
  assert.equal(c.volta, 0);
  assert.equal(c.semProgresso, 0);
  assert.deepEqual(c.falhas, {});
  assert.equal(c.motivo, null);
  await rodada(m);
  assert.match(m.chamadas[0].texto, /Mensagens do dono:\n- tenta com o fixture novo/);
  assert.equal((await lerCard(banco, preso.numero)).estado, "pr-pronta");
  await assert.rejects(m.esteira.retomar({ numero: preso.numero }), (e) => e.status === 409 && e.message === "Só um card travado pode ser retomado.");

  const grill = await cardEm(m, banco, { estado: "travou", etapa: "grill", motivo: "Falta a skill grilling na VPS." });
  const g = await m.esteira.retomar({ numero: grill.numero });
  assert.equal(g.estado, "grill");
  await m.esteira.ocioso();
  assert.equal(m.chamadas[1].etapa, "grill");
});

test("retomar um card que travou ao abrir a PR depois do Review verde: tenta só a PR", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let falhar = true;
  const tentativas = [];
  const m = montar(t, banco, { etapas: TUDO, ciclo: { entregarCard: async (o) => { tentativas.push(o); return falhar ? { erro: "push recusado" } : { pr: PR }; } } });
  const card = await cardEm(m, banco);
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.etapa, "qa");
  falhar = false;
  const r = await m.esteira.retomar({ numero: card.numero });
  assert.equal(r.estado, "pr-pronta");
  assert.equal(r.pr, PR);
  assert.deepEqual(etapasDe(m), ["dev", "review", "qa"]);
  assert.equal(tentativas.length, 2);
  assert.match(tentativas[1].corpo, /## Review\n\nNo findings\./);
});

test("retomar só a PR quando ela lança: o card trava com o motivo e não fica em fazendo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let vez = 0;
  const m = montar(t, banco, { etapas: TUDO, ciclo: { entregarCard: async () => { if (++vez === 1) return { erro: "push recusado" }; throw new Error("gh caiu"); } } });
  const card = await cardEm(m, banco);
  await rodada(m);
  const r = await m.esteira.retomar({ numero: card.numero });
  assert.equal(r.estado, "travou");
  assert.equal(r.motivo, "Não consegui abrir a PR: gh caiu");
  assert.equal((await lerCard(banco, card.numero)).estado, "travou");
  assert.equal(vez, 2);
});

test("QA no limite da conta: volta à fila na etapa qa com retomarEm; depois dele, o tique retoma o QA na mesma sessão", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const voltaEm = Date.now() + 3_600_000;
  let qa = 0;
  const m = montar(t, banco, { etapas: SO_QA, rodar: { qa: (o) => (++qa === 1 ? { limite: { voltaEm }, texto: "", textos: [] } : PADRAO.qa(o)) } });
  const card = await cardEm(m, banco);
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "na-fila");
  assert.equal(c.etapa, "qa");
  assert.equal(c.retomarEm.getTime(), voltaEm);
  await rodada(m);
  assert.deepEqual(etapasDe(m), ["dev", "qa"]);
  await m.esteira.tique(voltaEm + 1000);
  await m.esteira.ocioso();
  assert.deepEqual(etapasDe(m), ["dev", "qa", "qa"]);
  assert.equal(m.chamadas[2].primeira, false);
  assert.equal(m.chamadas[2].sessao, m.chamadas[1].sessao);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});
