// Gravar da tela nunca apaga mensagem que ela não conhecia (juntar-mensagens.mjs), com o banco de verdade.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { listar, registrar, salvar } from "./conversas.mjs";

const u = (texto, dados = {}) => ({ role: "user", texto, ...dados }), a = (texto, dados = {}) => ({ role: "assistant", texto, ...dados });
async function preparar(t) {
  const banco = await bancoDeTeste(t, { migrado: true }), id = randomUUID();
  const linhas = async () => (await banco.consultar("select ordem, papel, texto, dados from mensagens where conversa = $1 order by ordem", [id])).rows;
  return {
    banco, id, linhas,
    servidor: (...mensagens) => registrar(banco, "ana", { id, mensagens }),
    tela: (mensagens, extra = {}) => salvar(banco, "ana", { id, titulo: "x", mensagens, ...extra }),
    lida: async () => (await listar(banco, "ana"))[0].mensagens,
    textos: async () => (await linhas()).map((m) => m.texto),
  };
}
const caso = (nome, fazer) => test(nome, { skip: semBanco }, async (t) => fazer(await preparar(t), t));

caso("conversa de 770 mensagens: o salvar da tela, que só tem as 100 últimas, não apaga nenhuma e é rápido", async (c, t) => {
  for (let i = 0; i < 385; i += 50) await c.servidor(...Array.from({ length: Math.min(50, 385 - i) }, (_, k) => [u(k % 3 ? `pergunta ${i + k}` : "ok"), a(k % 5 ? `resposta ${i + k} ${"x".repeat(3000)}` : "Feito.", { modelo: "m/x" })]).flat());
  const antes = await c.linhas(); assert.equal(antes.length, 770);
  const daTela = await c.lida(); assert.equal(daTela.length, 100);
  daTela[99] = { ...daTela[99], passos: [{ rotulo: "leu", ok: true }] };
  const t0 = performance.now(); await c.tela(daTela); const ms = performance.now() - t0;
  t.diagnostic(`salvar com 770 mensagens: ${Math.round(ms)} ms`);
  const depois = await c.linhas();
  assert.deepEqual(depois.slice(0, 769), antes.slice(0, 769));
  assert.equal(depois.length, 770); assert.equal(depois[769].dados.passos.length, 1);
  assert.ok(ms < 1000, `${ms} ms`);
});

caso("aba velha: a troca que outra aba, o Telegram ou uma rotina gravou fica, no lugar dela", async (c) => {
  await c.servidor(u("p1"), a("r1"));
  const velha = await c.lida();
  await c.servidor(u("p2"), a("r2"));
  await c.tela(velha);
  assert.deepEqual(await c.textos(), ["p1", "r1", "p2", "r2"]);
  // E ela segue: o turno dela o servidor registra, e o salvar dela ainda não tem p2.
  await c.servidor(u("p3"), a("r3", { custo: 0.1 }));
  await c.tela([...velha, u("p3"), a("r3", { passos: [{ rotulo: "x" }] })]);
  assert.deepEqual(await c.textos(), ["p1", "r1", "p2", "r2", "p3", "r3"]);
  assert.deepEqual((await c.lida())[5], a("r3", { custo: 0.1, passos: [{ rotulo: "x" }] }));
});

caso("duas abas salvando ao mesmo tempo: fica tudo das duas, sem repetir", async (c) => {
  await c.servidor(u("oi"), a("olá"));
  const base = await c.lida();
  await c.servidor(u("da aba 1"), a("resposta 1")); await c.servidor(u("da aba 2"), a("resposta 2"));
  await Promise.all([c.tela([...base, u("da aba 1"), a("resposta 1", { duracao: 10 })]), c.tela([...base, u("da aba 2"), a("resposta 2", { duracao: 20 })])]);
  assert.deepEqual(await c.textos(), ["oi", "olá", "da aba 1", "resposta 1", "da aba 2", "resposta 2"]);
  assert.deepEqual((await c.lida()).map((m) => m.duracao), [undefined, undefined, undefined, 10, undefined, 20]);
});

caso("textos repetidos: cada \"ok\" e cada \"Feito.\" fica com os dados dele", async (c) => {
  await c.servidor(u("ok"), a("Feito.")); await c.tela([u("ok"), a("Feito.", { duracao: 1, passos: [{ rotulo: "um" }] })]);
  const velha = await c.lida();
  await c.servidor(u("ok"), a("Feito.")); await c.tela([...velha, u("ok"), a("Feito.", { duracao: 2, passos: [{ rotulo: "dois" }] })]);
  const certo = await c.linhas();
  await c.tela(velha); // a aba velha só tem o primeiro par
  assert.deepEqual(await c.linhas(), certo);
  assert.deepEqual(certo.map((m) => m.dados.passos?.[0].rotulo), [undefined, "um", undefined, "dois"]);
  await c.servidor(u("ok"), a("Feito."));
  await c.tela([...velha, u("ok"), a("Feito.", { duracao: 3, passos: [{ rotulo: "tres" }] })]);
  assert.deepEqual((await c.linhas()).map((m) => m.dados.passos?.[0].rotulo), [undefined, "um", undefined, "dois", undefined, "tres"]);
});

caso("mensagem do meio: as partes e a mensagem não se repetem quando a tela as pôs em outra ordem ou com o texto pela metade", async (c) => {
  const parte = "Comecei olhando os arquivos do projeto e achei três pontos para mudar.";
  await c.servidor(u("faça"), a(parte), u("e o teste?", { quando: 5 }), a("Pronto, com o teste."));
  await c.tela([u("faça"), a(parte.slice(0, 50), { passos: [{ rotulo: "leu" }] }), u("e o teste?", { quando: 5 }), a("Pronto, com o teste.", { duracao: 9 })]);
  assert.deepEqual(await c.textos(), ["faça", parte, "e o teste?", "Pronto, com o teste."]);
  assert.equal((await c.lida())[1].passos.length, 1);
  await c.tela([u("faça"), u("e o teste?", { quando: 5 }), a(parte), a("Pronto, com o teste.")]);
  assert.deepEqual(await c.textos(), ["faça", parte, "e o teste?", "Pronto, com o teste."]);
});

caso("a do meio que ele não leu: sai do banco quando a tela diz que a pôs na fila, e só ela", async (c) => {
  await c.servidor(u("p"), a("r"), u("ok", { naoLida: true }));
  await c.tela([u("p"), a("r")]);
  assert.deepEqual(await c.textos(), ["p", "r", "ok"], "sem dizer, a tela velha não apaga");
  await c.tela([u("p"), a("r")], { tirar: ["ok", "p", "r"] });
  assert.deepEqual(await c.textos(), ["p", "r"], "`tirar` só vale para mensagem não lida");
});

caso("parado: o texto que ele já tinha escrito fica, venha a tela antes ou depois do servidor", async (c) => {
  const daTela = [u("ok"), a("Estava no meio\n\n_Parado a pedido._", { parado: true, passos: [{ rotulo: "x" }] })];
  await c.servidor(u("ok"), a("_Parado a pedido._", { custo: 0.2 })); await c.tela(daTela);
  const certo = [u("ok"), a("Estava no meio\n\n_Parado a pedido._", { parado: true, passos: [{ rotulo: "x" }], custo: 0.2 })];
  assert.deepEqual(await c.lida(), certo);
  // A tela não espera a resposta do servidor ao parar: grava primeiro.
  await c.tela([...certo, ...daTela]); await c.servidor(u("ok"), a("_Parado a pedido._", { custo: 0.2 }));
  assert.deepEqual(await c.lida(), [...certo, ...certo]);
  // Outra pergunta igual depois não some dentro da parada.
  await c.servidor(u("ok"), a("Agora sim."));
  assert.deepEqual((await c.textos()).slice(4), ["ok", "Agora sim."]);
});

caso("parou quando a resposta inteira já estava no banco: ela fica inteira", async (c) => {
  await c.servidor(u("p"), a("Resposta completa do agente."));
  await c.tela([u("p"), a("Resposta comp\n\n_Parado a pedido._", { parado: true })]);
  assert.deepEqual(await c.lida(), [u("p"), a("Resposta completa do agente.")]);
});

for (const nova of [true, false]) caso(`tentar de novo (${nova ? "a tela diz o que tirou" : "aba antiga"}): a pergunta sem resposta não fica repetida`, async (c) => {
  await c.servidor(u("p1"), a("r1"));
  const base = await c.lida(), falhou = u("p2", { naoLida: true, motivo: "Caiu." });
  await c.tela([...base, falhou]);
  assert.deepEqual((await c.lida())[2], falhou);
  await c.tela(base, nova ? { tirar: ["p2"] } : {});
  assert.deepEqual(await c.textos(), nova ? ["p1", "r1"] : ["p1", "r1", "p2"]);
  await c.servidor(u("p2"), a("r2")); await c.tela([...base, u("p2"), a("r2")]);
  assert.deepEqual(await c.lida(), [...base, u("p2"), a("r2")]);
  // Outra aba ainda mostra a falha: não marca de novo a pergunta que já teve resposta.
  await c.tela([...base, falhou]);
  assert.deepEqual(await c.lida(), [...base, u("p2"), a("r2")]);
});

caso("duas sem resposta: cada uma recebe a dela", async (c) => {
  await c.servidor(u("p"), a("r"), u("m1", { naoLida: true }), u("m2", { naoLida: true }));
  await c.servidor(u("m1"), a("a1")); await c.servidor(u("m2"), a("a2"));
  assert.deepEqual(await c.lida(), [u("p"), a("r"), u("m1"), a("a1"), u("m2"), a("a2")]);
});

caso("dados ricos no banco não viram versão mais pobre, e aprovação decidida não volta a pendente", async (c) => {
  const rica = { passos: [{ rotulo: "a", ok: true }, { rotulo: "b", ok: true }], prints: ["1.png"], uso: { entrada: 10 }, custo: 0.3, pensamento: "longo", aprovacoes: [{ id: "x", estado: "aprovada" }] };
  await c.servidor(u("p"), a("r", rica));
  await c.tela([u("p"), a("r", { passos: [{ rotulo: "a" }], pensamento: "l", aprovacoes: [{ id: "x", estado: "pendente" }] })]);
  assert.deepEqual((await c.lida())[1], a("r", rica));
});

caso("só o que a tela tem (servidor não registrou) entra no lugar, entre as que o banco tem", async (c) => {
  await c.servidor(u("p1"), a("r1"), u("p2"), a("r2"));
  await c.tela([u("p1"), a("r1"), u("falada", { voz: true }), a("ouvida", { voz: true }), u("p2"), a("r2")]);
  assert.deepEqual(await c.textos(), ["p1", "r1", "falada", "ouvida", "p2", "r2"]);
  assert.deepEqual((await c.linhas()).map((m) => m.ordem), [0, 1, 2, 3, 4, 5]);
});

caso("corrida entre o servidor registrar e a tela salvar: nada some nem se repete", async (c) => {
  await c.servidor(u("p0"), a("r0"));
  for (let i = 1; i <= 15; i++) {
    const tem = await c.lida();
    await Promise.all([c.servidor(u(`p${i}`), a(`r${i}`)), c.tela(tem), c.tela([...tem, u(`p${i}`), a(`r${i}`, { duracao: i })])]);
  }
  assert.deepEqual(await c.textos(), Array.from({ length: 16 }, (_, i) => [`p${i}`, `r${i}`]).flat());
  assert.deepEqual((await c.lida()).filter((m) => m.role === "assistant").slice(1).map((m) => m.duracao), Array.from({ length: 15 }, (_, i) => i + 1));
});

caso("salvar duas vezes seguidas não muda nada", async (c) => {
  await c.servidor(u("p1"), a("r1"), u("p2"), a("r2"), u("m", { naoLida: true }));
  const lista = [u("p1"), a("r1", { trace: { b: 1, a: [2] } }), u("nova"), a("r2 diferente"), u("p2"), a("r2\n\n_Parado a pedido._", { parado: true })];
  await c.tela(lista); const um = await c.linhas();
  await c.tela(lista); assert.deepEqual(await c.linhas(), um);
  await c.tela(await c.lida()); assert.deepEqual(await c.linhas(), um);
});
