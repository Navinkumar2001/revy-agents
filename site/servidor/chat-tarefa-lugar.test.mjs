// Onde se acha a tarefa que nasceu no chat: a conversa própria dela não é um item da lista de conversas, e o aviso (sino, sistema e
// Telegram) abre o chat com o popup. Chat apagado: ela volta à lista e o aviso abre o quadro. Desligado, ou sem `origem`: como sempre.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { criarConversas } from "../../ops/empresa/conversas.mjs";
import { criarAvisos } from "../../ops/esteira/avisos.mjs";
import { caminhoDaTarefa } from "../../ops/esteira/caminho.mjs";
import { criarCard, mudar } from "../../ops/esteira/cards.mjs";
import { S, comBanco } from "../../ops/testes/esteira-de-teste.mjs";
import { painelDoChat } from "../../ops/testes/painel-do-chat.mjs";
import { lugarDoMarco, marcosDaConversa } from "../publico/chat-tarefas.mjs";

const CHAT = S(1);
/** O painel com um chat, uma tarefa nascida nele e um card criado na tela, cada um com a conversa gravada. */
async function cenario(t, banco, opcoes) {
  const p = await painelDoChat(t, banco, opcoes), conversas = criarConversas(async () => banco);
  const grava = (id, texto, pessoa = "ana") => conversas.registrar(pessoa, { id, agente: "dev", mensagens: [{ role: "user", texto, quando: Date.now() }] });
  const nova = async (titulo, origem) => {
    const c = await criarCard(banco, { agente: "dev", pessoa: "ana", repo: "acme/x", projeto: "x", titulo, pedido: titulo, conversa: randomUUID(), origem });
    await grava(c.conversa, titulo);
    return mudar(banco, c.numero, { estado: "travou", etapa: "dev", motivo: "parou" });
  };
  await grava(CHAT, "oi");
  return { p, conversas, grava, nova, doChat: await nova("Nasceu no chat", CHAT), daTela: await nova("Criado na tela", null),
    lista: async (mais = "") => (await p.get(`/api/conversas?agente=dev${mais}`)).conversas,
    links: async () => new Map((await p.get("/api/esteira/esperando")).itens.map((i) => [i.numero, i.link])) };
}
const ids = (l) => l.map((c) => c.id).sort();

comBanco("a conversa da tarefa sai da lista enquanto o chat existe; aberta, vem com o chat dela; chat apagado, volta", async (t, banco) => {
  const { p, conversas, grava, nova, doChat, daTela, lista } = await cenario(t, banco);
  assert.deepEqual(ids(await lista()), [CHAT, daTela.conversa].sort());
  const aberta = await lista(`&com=${doChat.conversa}`);
  assert.deepEqual(aberta.map((c) => [c.id, c.doChat]).filter(([, x]) => x), [[doChat.conversa, CHAT]]);
  assert.equal(aberta.find((c) => c.id === doChat.conversa).mensagens[0].texto, "Nasceu no chat");
  // Vinte tarefas não empurram os chats para fora; `com` não abre a de outra pessoa.
  for (let i = 0; i < 21; i++) await nova(`T${i}`, CHAT);
  assert.deepEqual(ids(await lista()), [CHAT, daTela.conversa].sort());
  const alheia = randomUUID(); await grava(alheia, "dela", "bia");
  for (const com of [alheia, "x'--"]) assert.equal((await lista(`&com=${encodeURIComponent(com)}`)).length, 2);
  assert.equal((await p.get(`/api/conversas?id=${doChat.conversa}`)).conversa.id, doChat.conversa);
  await conversas.ocultar("ana", [CHAT]);
  const depois = await lista(); assert.equal(depois.length, 20); assert.ok(depois.every((c) => !c.doChat && c.id !== CHAT));
});

comBanco("o aviso da tarefa abre o chat com o popup, ou o quadro se o chat sumiu; o card da tela abre a conversa dele", async (t, banco) => {
  const { p, conversas, doChat, daTela, links } = await cenario(t, banco), onde = { raiz: p.raiz, banco };
  const noChat = `/conversa?agente=dev&abrir=${CHAT}&popup=${doChat.numero}`, noQuadro = `/quadro?agente=dev&tarefa=${doChat.numero}`;
  const disse = [], empurrou = [], origens = [];
  const avisos = criarAvisos({ enviarAoDono: async (x) => { disse.push(x); }, env: { PAINEL_DOMINIO: "p.com" }, segredos: () => [], avisarAgente: async (a) => { empurrou.push(a.link); origens.push(a.origem); },
    cardDe: async (id) => [doChat, daTela].find((c) => c.conversa === id) ?? null, caminhoDe: (c) => caminhoDaTarefa(onde, c) });
  const tudo = async (c) => { disse.length = empurrou.length = 0; await avisos.depois("fazendo", c); await avisos.dizer("No ar", c.conversa, { evento: "no-ar" }); return [disse.map((x) => x.split("https://p.com")[1]), [...empurrou]]; };
  assert.deepEqual([...await links()], [[doChat.numero, noChat], [daTela.numero, undefined]]);
  assert.deepEqual(await tudo(doChat), [[noChat, noChat], [noChat, noChat]]);
  assert.deepEqual(await tudo(daTela), [Array(2).fill(`/conversa?abrir=${daTela.conversa}`), [undefined, undefined]]);
  assert.deepEqual(origens, [CHAT, CHAT, undefined, undefined], "quem está com o chat aberto não recebe o push");
  await conversas.ocultar("ana", [CHAT]);
  assert.equal((await links()).get(doChat.numero), noQuadro);
  assert.deepEqual(await tudo(doChat), [[noQuadro, noQuadro], [noQuadro, noQuadro]]);
});

comBanco("chat desligado: a lista e os avisos são os de sempre, também para a tarefa que tem origem", async (t, banco) => {
  const { p, doChat, daTela, lista, links } = await cenario(t, banco, { chat: false });
  const l = await lista(`&com=${doChat.conversa}`);
  assert.deepEqual(ids(l), [CHAT, doChat.conversa, daTela.conversa].sort()); assert.ok(l.every((c) => !("doChat" in c)));
  assert.deepEqual([...await links()], [[doChat.numero, undefined], [daTela.numero, undefined]]);
  assert.equal(await caminhoDaTarefa({ raiz: p.raiz, banco }, doChat), null);
});

// Reaberta, a conversa só tem o que está gravado: sem a hora das falas, o cartão e as notas iam todos para o fim.
comBanco("a página reaberta mostra a tarefa logo depois da resposta que a criou, e não no fim da conversa", async (t, banco) => {
  const p = await painelDoChat(t, banco);
  await p.dizer("o que o site faz?", CHAT, async () => "Um mural.");
  await p.dizer("põe um botão de limpar", CHAT, async (_, usar) => { await usar("criar", { pedido: "Botão de limpar" }); return "Criei a tarefa."; });
  await p.dizer("e aí?", CHAT, async () => "Andando.");
  const [c] = await p.get("/api/conversas?agente=dev").then((r) => r.conversas), falas = c.mensagens.map((m) => ({ texto: m.texto, quando: m.quando, minha: m.role === "user" }));
  assert.ok(falas.every((f, i) => Number.isFinite(f.quando) && f.quando >= (falas[i - 1]?.quando ?? 0)), JSON.stringify(falas));
  const [criada] = marcosDaConversa((await p.get(`/api/esteira/conversa?conversa=${CHAT}`)).avisos);
  assert.equal(falas[lugarDoMarco(criada, falas)]?.texto, "Criei a tarefa.");
  // O que ela espera do dono, ou o trabalho que anda, também: a conversa segue embaixo.
  const { agora, tarefas: [t1] } = await p.get(`/api/esteira/conversa?conversa=${CHAT}`);
  assert.ok(Math.abs(Date.parse(agora) - Date.now()) < 5000);
  assert.equal(falas[lugarDoMarco({ tipo: "ponta", quando: Date.parse(t1.desde) }, falas)]?.texto, "Criei a tarefa.", JSON.stringify([t1.estado, t1.desde, falas]));
});

comBanco("chat desligado: a troca é gravada como sempre, sem hora", async (t, banco) => {
  const p = await painelDoChat(t, banco, { chat: false });
  await p.dizer("oi", CHAT, async () => "Oi.");
  const { rows } = await banco.consultar("select dados from mensagens where conversa = $1", [CHAT]);
  assert.equal(rows.length, 2); assert.ok(rows.every((r) => !("quando" in r.dados)));
});
