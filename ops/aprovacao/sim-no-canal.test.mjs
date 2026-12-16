import { test } from "node:test";
import assert from "node:assert/strict";
import { criarEscolhas } from "./escolha-do-sim.mjs";
import { tratarMensagem } from "./sim-no-canal.mjs";
import { respostaDeTexto } from "./aprovacao.mjs";

const fonte = (origem, ids, feitos) => ({
  origem,
  candidatos: async () => ids.map((id, i) => ({ id, origem, rotulo: `${origem} ${id}`, criado: i + 1 })),
  executar: async (c, decisao, o) => { feitos.push([origem, c.id, decisao, o.porEscolha]); return origem === "skill" ? { resposta: `skill ${decisao}` } : undefined; },
});
const base = (extra = {}) => {
  const feitos = [], chamadas = [];
  const b = { feitos, chamadas, args: { canal: "telegram", chave: "k", escolhas: criarEscolhas(), fontes: [fonte("aprovacao", ["a1"], feitos)],
    pedeTextoInteiro: (t) => t === "texto inteiro", textoDaSkill: async () => "SKILL.md", ...extra } };
  b.ultimo = "";
  // A colheita de verdade só responde a números.
  b.args.colheita ??= async () => { chamadas.push("colheita"); return /^[\d, ]+$/.test(b.ultimo) ? { handled: true, reply: { text: "colhi" } } : undefined; };
  return b;
};
const msg = (b, texto) => { b.ultimo = texto; return tratarMensagem({ ...b.args, texto, decisao: respostaDeTexto(texto) }); };

test("um só pedido: o sim decide e o modelo segue", async () => {
  const b = base();
  assert.equal(await msg(b, "sim"), undefined);
  assert.deepEqual(b.feitos, [["aprovacao", "a1", "aceitar", false]]);
});

test("dois pedidos: pergunta qual, em lista numerada", async () => {
  const b = base(); b.args.fontes.push(fonte("skill", ["s1"], b.feitos));
  assert.match((await msg(b, "sim")).reply.text, /Qual\?/);
  assert.deepEqual(b.feitos, []);
});

test("o 1 depois de Qual? escolhe o mais antigo e não vai para a colheita", async () => {
  const b = base(); b.args.fontes.push(fonte("skill", ["s1"], b.feitos));
  await msg(b, "sim");
  assert.equal(await msg(b, "1"), undefined);
  assert.deepEqual(b.feitos, [["aprovacao", "a1", "aceitar", true]]);
  assert.deepEqual(b.chamadas, []);
});

test("dois pedidos e o 2 escolhe a skill, que responde pelo texto da fonte", async () => {
  const b = base(); b.args.fontes.push(fonte("skill", ["s1"], b.feitos));
  await msg(b, "sim");
  assert.equal((await msg(b, "2")).reply.text, "skill aceitar");
});

test("sem pedido e com número: vai para a colheita; com sim sem pedido: o modelo segue", async () => {
  const b = base({ fontes: [] });
  assert.equal((await msg(b, "1, 3")).reply.text, "colhi");
  assert.equal(await msg(b, "sim"), undefined);
  assert.deepEqual(b.chamadas, ["colheita"]);
});

test("WhatsApp não usa colheita nem texto inteiro", async () => {
  const b = base({ canal: "whatsapp" });
  assert.equal(await msg(b, "1, 3"), undefined);
  assert.equal(await msg(b, "texto inteiro"), undefined);
});

test("texto inteiro devolve o SKILL.md e gasta o Qual? guardado: o 1 depois não escolhe", async () => {
  const b = base(); b.args.fontes.push(fonte("skill", ["s1"], b.feitos));
  await msg(b, "sim");
  assert.equal((await msg(b, "texto inteiro")).reply.text, "SKILL.md");
  assert.equal((await msg(b, "1")).reply.text, "colhi");
  assert.deepEqual(b.feitos, []);
});

test("texto inteiro sem skill pendente, ou com o módulo desligado, segue como mensagem normal", async () => {
  assert.equal(await msg(base({ textoDaSkill: async () => null }), "texto inteiro"), undefined);
  assert.equal(await msg(base({ textoDaSkill: null }), "texto inteiro"), undefined);
});

test("um não depois de Qual? desiste sem decidir nada", async () => {
  const b = base(); b.args.fontes.push(fonte("skill", ["s1"], b.feitos));
  await msg(b, "sim");
  assert.equal((await msg(b, "não")).reply.text, "Certo, não fiz nada.");
  assert.deepEqual(b.feitos, []);
});

test("fonte que falha ao listar: o erro sobe e nada é decidido", async () => {
  const b = base(); b.args.fontes.push({ origem: "skill", candidatos: async () => { throw new Error("banco"); }, executar: async () => {} });
  await assert.rejects(msg(b, "sim"), /banco/);
  assert.deepEqual(b.feitos, []);
});

test("desde: a oferta filtra todas as fontes; o sim vai ao modelo e o pedido antigo continua aberto", async () => {
  const b = base(); b.args.fontes.push(fonte("skill", ["s1"], b.feitos)); // criado 1 em cada fonte
  b.args.desde = 5;
  assert.equal(await msg(b, "sim"), undefined);
  assert.equal(await msg(b, "não"), undefined);
  assert.deepEqual(b.feitos, []);
  assert.deepEqual(b.chamadas, []);
});

test("desde: pedido criado depois da oferta, ou sem marca, decide normalmente", async () => {
  const b = base({ fontes: [] }); b.args.fontes.push(fonte("skill", ["s1"], b.feitos));
  b.args.desde = 1; // criado 1 não é menor que 1
  assert.equal((await msg(b, "sim")).reply.text, "skill aceitar");
  const c = base(); c.args.fontes.push(fonte("skill", ["s1"], c.feitos));
  assert.match((await msg(c, "sim")).reply.text, /Qual\?/);
});
