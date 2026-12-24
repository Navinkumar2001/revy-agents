// Toda resposta pronta do Telegram e do WhatsApp sai no idioma de quem está falando, com qualquer agente (aqui, um
// inventado). A instalação e o dono estão em português; só a zoe escolheu inglês. Em português o texto é o de sempre.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { avaliarChamada, conferir, decidirPeloTexto, marcarAvisadoAoDono, perguntaDoTelegram, perguntaDoWhatsApp, registroEmMemoria } from "./aprovacao.mjs";
import { criarEscolhas } from "./escolha-do-sim.mjs";
import { perguntaDeAtrasados, perguntaDeLiberar } from "./rotinas.mjs";
import { tratarMensagem } from "./sim-no-canal.mjs";
import { entregarResposta } from "./crons.mjs";
import { usarFila } from "../empresa/brain.mjs";
import { filaEmMemoria } from "../empresa/fila.mjs";
import { fonteDeSkills, pedeTextoInteiro, resumoDaSkill, textoInteiro } from "../empresa/skill-na-conversa.mjs";
import { pedidoDeReview } from "../rotinas/review.mjs";

const T = Date.parse("2026-12-23T15:00:00Z"), PT = /[ãõçáéíóúâêô]|\b(você|para|quer|não|pedido|responda|decida)\b/i;

function casa(t, { zoe = "en", dono = false } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "canal-en-")), antes = process.env.BRAIN_RAIZ;
  mkdirSync(join(raiz, "config", "perfis"), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ idioma: "pt" }));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ rui: { dono: !dono }, zoe: { dono } }));
  writeFileSync(join(raiz, "config", "perfis", "zoe.json"), JSON.stringify({ idioma: zoe }));
  process.env.BRAIN_RAIZ = raiz;
  t.after(() => { if (antes === undefined) delete process.env.BRAIN_RAIZ; else process.env.BRAIN_RAIZ = antes; rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); });
  return raiz;
}
const falar = (reg, quem, texto, escolhas, agora = T, fontes = []) => {
  const d = decidirPeloTexto(reg, { agente: quem, chave: "dm", texto, escolhas, review: true }, agora);
  return tratarMensagem({ quem, canal: "telegram", texto, chave: "dm", escolhas, ...d, fontes: [...d.fontes, ...fontes] }).then((r) => r?.reply?.text);
};
const review = (numero, criado) => ({
  ...pedidoDeReview({ cron: { id: "r1" }, pessoa: "zoe", slug: "acme/app", numero, autor: "bob", url: `https://github.com/acme/app/pull/${numero}`, reviewId: numero, cabeca: "a".repeat(40), assinatura: "b", comentarios: [], texto: "x" }, criado),
  avisadoAoDono: criado,
});
const email = (reg, agente, criado, params = {}) => conferir(reg, { agente, chave: "dm", sessao: "s", toolName: "composio__GMAIL_SEND_EMAIL", params: { recipient_email: "joe@example.com", subject: "Hi", body: "x", ...params } }, criado);

test("review em inglês: qual deles, a escolha, o yes que só confirma, o não e a PR que fechou", async (t) => {
  casa(t);
  const reg = registroEmMemoria(), esc = criarEscolhas({ agora: () => T });
  await reg.gravar(review(7, T - 2000));
  assert.equal(await falar(reg, "zoe", "yes", esc), "Send the review for PR #7? Reply 1.");
  assert.equal((await reg.listar(0))[0].estado, "pendente", "yes sozinho não envia o review");
  assert.equal(await falar(reg, "zoe", "9", esc), "That number isn't on the list; I didn't do anything.");
  await reg.gravar(review(8, T - 1000));
  assert.equal(await falar(reg, "zoe", "approve the PR", esc), "There are 2 requests waiting:\n1. approve PR #7\n2. approve PR #8\nWhich one? Reply 1 or 2.");
  assert.equal(await falar(reg, "zoe", "no", esc), "OK, I didn't do anything.");
  await falar(reg, "zoe", "send it", esc);
  assert.equal(await falar(reg, "zoe", "1", esc), "Sending the review of #7. I'll tell you when it's out.");
  assert.equal(await falar(reg, "zoe", "no", esc), "OK, I won't send the review of #8. The draft stays on GitHub.");
  const fechou = registroEmMemoria();
  await fechou.gravar({ ...review(9, T - 1000), estado: "expirado", motivo: "PR fechada", decidido: T - 500 });
  assert.equal(await falar(fechou, "zoe", "send it", esc), "PR #9 is already closed; I didn't do anything.");
});

test("review e outro pedido juntos: a lista sai em inglês, com o dado como está", async (t) => {
  casa(t);
  const reg = registroEmMemoria(), esc = criarEscolhas({ agora: () => T });
  await reg.gravar(review(7, T - 2000));
  await email(reg, "zoe", T - 1000);
  const texto = await falar(reg, "zoe", "send it", esc);
  assert.match(texto, /There are 2 requests waiting/); assert.match(texto, /the review of #7/); assert.match(texto, /joe@example\.com/); assert.doesNotMatch(texto, PT);
});

test("o comando da rotina aceita yes e no exatos, como sim e não", async (t) => {
  casa(t);
  for (const [palavra, estado] of [["yes", "aceito"], ["no", "recusado"], ["sim", "aceito"], ["ok", "pendente"], ["yep", "pendente"]]) {
    const reg = registroEmMemoria();
    const h = (await conferir(reg, { agente: "zoe", chave: "claude-code:s1", sessao: "s1", toolName: "github__comando", params: { comando: "npm test" }, cron: "c1", sim: { titulo: "Você quer deixar a rotina rodar este comando?", onde: "Rotina · comando", detalhes: [["Comando", "npm test"]] } }, T - 60_000)).aprovacao;
    await marcarAvisadoAoDono(reg, h, T - 50_000);
    await falar(reg, "zoe", palavra, criarEscolhas({ agora: () => T }));
    assert.equal((await reg.ler(h.id)).estado, estado, palavra);
  }
});

test("a skill proposta na conversa: resumo, texto inteiro e respostas na língua da pessoa", async (t) => {
  const raiz = casa(t, { dono: true }), chave = "agent:zoe--horta:telegram:direct:1";
  usarFila(raiz, filaEmMemoria());
  const p = { id: "p1", tipo: "skill", estado: "pendente", conversa: chave, pessoa: "zoe", nome: "water-plan", quando: "When they ask", criadaEm: new Date(T).toISOString(), conteudo: "---\nname: water-plan\n---\n\n# water-plan\n\n## Steps\n1. Check the soil\n2. Water it\n\n## Known errors\nNone.\nReally.\n" };
  const resumo = resumoDaSkill(p, { podeAprovar: true });
  assert.match(resumo, /^New skill: water-plan\nWhen to use: When they ask\nSteps:\n1\. Check the soil\n2\. Water it\nOther sections: Known errors\n\(\+2 lines left out of the summary: send "full text"\)\nReply yes to save it/);
  assert.match(textoInteiro(p), /^SKILL\.md of the skill water-plan \(written by the agent\):\n│ [^]*\nEnd of SKILL\.md\.$/);
  for (const s of ["full text", "Show me the full text.", "send the full text", "show everything", "texto inteiro"]) assert.ok(pedeTextoInteiro(s), s);
  for (const s of ["the full text is wrong", "show"]) assert.ok(!pedeTextoInteiro(s), s);
  const fonte = fonteDeSkills({ raiz, entrada: "zoe--horta", chave });
  assert.equal((await fonte.executar({ id: "x", rotulo: "guardar a skill water-plan" }, "aceitar")).resposta, "I didn't save the skill water-plan: that request is no longer waiting.");
  // Em português, os mesmos textos de sempre (skill-na-conversa.test.mjs confere um a um).
  assert.match(resumoDaSkill({ ...p, pessoa: "rui" }, { podeAprovar: true }), /^Skill nova: water-plan\nQuando usar: When they ask\nPassos:\n/);
});

test("as perguntas que saem sozinhas seguem a pessoa, não o dono: pedido, rotina, itens antigos e link da resposta", async (t) => {
  const raiz = casa(t);
  const reg = registroEmMemoria(), de = async (agente) => (await email(reg, agente, T, { subject: agente })).aprovacao;
  for (const pergunta of [perguntaDoTelegram, perguntaDoWhatsApp]) {
    const en = pergunta(await de("zoe--horta")); assert.match(en, /Do you want to send an email/); assert.doesNotMatch(en, PT);
    assert.match(pergunta(await de("rui--horta")), /Você quer mandar um e-mail[^]*Responda sim ou não\. Vale por 30 min\.$/);
  }
  const rotina = (pessoa) => ({ id: "c1", nome: "Water", pessoa, pedido: "x" });
  assert.match(perguntaDeLiberar(rotina("zoe"), ["composio__GMAIL_SEND_EMAIL"]), /Reply yes or no\.$/); assert.match(perguntaDeLiberar(rotina("rui"), ["composio__GMAIL_SEND_EMAIL"]), /Responda sim ou não\.$/);
  assert.doesNotMatch(perguntaDeAtrasados(rotina("zoe"), 3), PT); assert.match(perguntaDeAtrasados(rotina("rui"), 3), /Faço essas também/);
  const saiu = {}, pushes = [];
  for (const pessoa of ["zoe", "rui"]) await entregarResposta({ raiz, c: rotina(pessoa), texto: "Done.", enviar: async (d, x) => { saiu[d] = x; }, registrar() {}, falhas: [], anotar() {}, agora: T, conversa: "00000000-0000-4000-8000-000000000001", env: { PAINEL_DOMINIO: "painel.example" }, avisar: async (a) => { pushes.push(a.titulo); } });
  assert.match(saiu.zoe, /^Done\.\n\nOpen the chat/); assert.match(saiu.rui, /^Done\.\n\nAbrir a conversa no painel: /);
  assert.equal(pushes[1], "A rotina terminou: Water"); assert.doesNotMatch(pushes[0], PT);
});

test("o aviso ao dono sai na língua dele, mesmo quando quem pediu usa outra", async (t) => {
  const chamada = { chave: "dm", sessao: "s", toolName: "composio__GMAIL_SEND_EMAIL", params: { recipient_email: "joe@example.com", subject: "Hi", body: "x" }, canal: "telegram" };
  const aviso = async (raiz, entrada, pessoas) => (await avaliarChamada(registroEmMemoria(), { entrada, pessoas, raiz, agentes: { horta: { nome: "Garden" } }, chamada }, T)).avisoAoDono;
  assert.match(await aviso(casa(t), "zoe--horta", { rui: { dono: true }, zoe: {} }), /^Zoe pediu pelo Garden: mandar um e-mail.*\. Decida no painel, em Esperando você\.$/);
  const en = await aviso(casa(t, { dono: true }), "rui--horta", { zoe: { dono: true }, rui: {} });
  assert.match(en, /^Rui asked through Garden: send an email.*\. Decide in the panel, under Waiting for you\.$/);
});
