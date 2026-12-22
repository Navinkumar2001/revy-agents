import test from "node:test";
import assert from "node:assert/strict";
import { criarAvisos, linkDoCard, textoDaPergunta, textoDoAviso, tituloDoPushDoCard } from "./avisos.mjs";

test("linkDoCard usa o domínio sem espaços e em minúsculas; sem domínio dá null", () => {
  assert.equal(linkDoCard("abc", { PAINEL_DOMINIO: " Painel.Exemplo.com.br " }), "https://painel.exemplo.com.br/conversa?abrir=abc");
  assert.equal(linkDoCard("abc", { PAINEL_DOMINIO: "" }), null);
  assert.equal(linkDoCard("a b", { PAINEL_DOMINIO: "p.com" }), "https://p.com/conversa?abrir=a%20b");
});

test("textoDoAviso: uma linha só, motivo cortado em 200 com reticências, link no fim", () => {
  const travou = { estado: "travou", titulo: "Somar", repo: "gustavocardoso/x", motivo: "a mesma falha 3 vezes" };
  assert.equal(textoDoAviso(travou, { link: null }), "Travou: Somar (gustavocardoso/x): a mesma falha 3 vezes");
  assert.equal(textoDoAviso({ ...travou, estado: "pr-pronta" }, { link: "https://p.com/c" }), "PR pronta: Somar (gustavocardoso/x) https://p.com/c");
  const longo = textoDoAviso({ ...travou, motivo: `linha um\n\n  linha   dois ${"x".repeat(400)}` }, {});
  assert.doesNotMatch(longo, /\n/);
  assert.match(longo, /^Travou: Somar \(gustavocardoso\/x\): linha um linha dois x+…$/);
  assert.equal(longo.split(": ").slice(2).join(": ").length, 201);
  assert.equal(textoDoAviso({ estado: "fazendo", titulo: "t", repo: "r" }, {}), null);
});

test("depois só manda na entrada em pr-pronta ou travou", async () => {
  const enviados = [];
  const a = criarAvisos({ enviarAoDono: async (t) => { enviados.push(t); }, env: { PAINEL_DOMINIO: "p.com" }, segredos: () => [] });
  const card = { estado: "pr-pronta", titulo: "T", repo: "o/r", conversa: "abc" };
  assert.deepEqual(await a.depois({ estado: "fazendo" }, card), { enviado: true });
  assert.deepEqual(enviados, ["PR pronta: T (o/r) https://p.com/conversa?abrir=abc"]);
  assert.deepEqual(await a.depois({ estado: "fazendo" }, { ...card, estado: "travou", motivo: "m" }), { enviado: true });
  assert.deepEqual(await a.depois({ estado: "travou" }, { ...card, estado: "travou", motivo: "outro" }), { enviado: false });
  assert.deepEqual(await a.depois("na-fila", { ...card, estado: "fazendo" }), { enviado: false });
  assert.equal(enviados.length, 2);
  assert.deepEqual(await a.depois("travou", { ...card, estado: "travou", motivo: "outro" }), { enviado: false });
});

test("o motivo sai mascarado e a falha do envio vira { erro } sem lançar", async () => {
  const enviados = [];
  const a = criarAvisos({ enviarAoDono: async (t) => { enviados.push(t); }, env: {}, segredos: () => ["segredo-muito-longo-123"] });
  await a.depois("fazendo", { estado: "travou", titulo: "T", repo: "o/r", motivo: "erro com segredo-muito-longo-123 aqui" });
  assert.ok(!enviados[0].includes("segredo-muito-longo-123"));
  const b = criarAvisos({ enviarAoDono: async () => { throw new Error("Telegram não configurado"); }, env: {}, segredos: () => [] });
  assert.deepEqual(await b.depois("fazendo", { estado: "travou", titulo: "T", repo: "o/r", motivo: "m" }), { erro: "Telegram não configurado" });
});

test("domínio com esquema e barra final vira só o host", () => {
  assert.equal(linkDoCard("abc", { PAINEL_DOMINIO: "https://X.com/" }), "https://x.com/conversa?abrir=abc");
});

test("só o motivo é mascarado, antes de cortar; título e link sobrevivem", async () => {
  const segredo = "sk-ant-abcdefghijklmnopqrstuvwxyz0123456789";
  const enviados = [];
  const a = criarAvisos({ enviarAoDono: async (t) => { enviados.push(t); }, env: { PAINEL_DOMINIO: "p.com" }, segredos: () => [segredo] });
  await a.depois("fazendo", { estado: "travou", titulo: "Título", repo: "o/r", conversa: "abc", motivo: `falhou com ${segredo} aqui` });
  assert.ok(!enviados[0].includes(segredo));
  assert.ok(enviados[0].startsWith("Travou: Título (o/r): falhou com "));
  assert.ok(enviados[0].endsWith("https://p.com/conversa?abrir=abc"));
  // O segredo começa no caractere 190: cortar antes de mascarar deixaria 10 caracteres dele no aviso.
  const meio = `${"a ".repeat(95)}${segredo} ${"b ".repeat(30)}`;
  await a.depois("fazendo", { estado: "travou", titulo: "T", repo: "o/r", motivo: meio });
  assert.match(enviados[1], /…$/, "o corte aconteceu");
  for (let n = 6; n <= segredo.length; n++) assert.ok(!enviados[1].includes(segredo.slice(0, n)), `prefixo de ${n} caracteres sobrou`);
});

test("segredo achado só pelo padrão (sem lista literal): o motivo some, título e link ficam", async () => {
  const chave = "sk-ant-api03-ZXCVBNMASDFGHJKLQWERTYUIOP1234567890abcd";
  const enviados = [];
  const a = criarAvisos({ enviarAoDono: async (t) => { enviados.push(t); }, env: { PAINEL_DOMINIO: "p.com" }, segredos: () => [] });
  await a.depois("fazendo", { estado: "travou", titulo: "Título", repo: "o/r", conversa: "abc", motivo: `deu erro com a chave ${chave}` });
  assert.ok(!enviados[0].includes(chave) && !enviados[0].includes("sk-ant"));
  assert.ok(enviados[0].startsWith("Travou: Título (o/r): "));
  assert.ok(enviados[0].endsWith("https://p.com/conversa?abrir=abc"));
});

test("dizer: uma linha com o link do card; segredo mascarado; Telegram fora devolve erro sem lançar", async () => {
  const enviados = [];
  const a = criarAvisos({ enviarAoDono: async (t) => { enviados.push(t); }, env: { PAINEL_DOMINIO: "p.com" }, segredos: () => ["segredo-muito-longo-123"] });
  assert.deepEqual(await a.dizer("Está no ar: T\nsegredo-muito-longo-123", "abc"), { enviado: true });
  assert.equal(enviados.length, 1);
  assert.doesNotMatch(enviados[0], /\n|segredo-muito-longo-123/);
  assert.match(enviados[0], /^Está no ar: T .* https:\/\/p\.com\/conversa\?abrir=abc$/);
  const sem = criarAvisos({ enviarAoDono: async (t) => { enviados.push(t); }, env: {}, segredos: () => [] });
  await sem.dizer("Oi", "abc");
  assert.equal(enviados.at(-1), "Oi");
  const fora = criarAvisos({ enviarAoDono: async () => { throw new Error("Telegram não configurado"); }, env: {}, segredos: () => [] });
  assert.deepEqual(await fora.dizer("Oi", "abc"), { erro: "Telegram não configurado" });
});

// ---- O aviso pelo bot do agente do card (Telegram do Desenvolvedor) ----
const COR = { question: "Qual cor?", options: [{ label: "Azul (Recommended)" }, { label: "Verde" }] };
const CARD = { numero: 7, agente: "oficina", estado: "fazendo", titulo: "Tela de login", repo: "o/r", conversa: "c7" };
function comBot({ bot = true, ligados = [], cards = { c7: CARD } } = {}) {
  const principal = [], peloBot = [], focos = [];
  const a = criarAvisos({
    enviarAoDono: async (t) => { principal.push(t); }, env: { PAINEL_DOMINIO: "p.com" }, segredos: () => ["segredo-123"],
    enviarPeloAgente: async (card, t, { foco } = {}) => { if (bot === "quebrado") throw new Error("caiu"); if (!bot) return false; peloBot.push([card.numero, t]); focos.push([t.slice(0, 12), foco]); return true; },
    cardDe: async (conversa) => cards[conversa] ?? null, ligado: (n) => ligados.includes(n),
  });
  return { a, principal, peloBot, focos };
}

test("textoDaPergunta: o card, as opções numeradas com a recomendada marcada, e como responder", () => {
  assert.equal(textoDaPergunta(CARD, [COR]), "Card #7: Tela de login\n\nQual cor?\n1. Azul (recomendada)\n2. Verde\n\nResponda com o número ou escreva.");
  assert.equal(textoDaPergunta(CARD, [COR, { question: "Fonte?", options: [{ label: "Inter" }] }], { link: "https://p.com/x" }),
    "Card #7: Tela de login\n\n1) Qual cor?\n1. Azul (recomendada)\n2. Verde\n\n2) Fonte?\n1. Inter\n\nResponda com um número por pergunta (por exemplo: 1, 2) ou escreva.\n\nhttps://p.com/x");
  assert.equal(textoDaPergunta(CARD, [{ question: "Qual o repo?" }]), "Card #7: Tela de login\n\nQual o repo?\n\nResponda aqui.");
});

test("com bot do agente: dizer e depois saem por ele com o mesmo texto; sem bot ou com ele quebrado, pelo principal como antes", async () => {
  const pr = { ...CARD, estado: "pr-pronta" };
  const linha = "PR pronta: Tela de login (o/r) https://p.com/conversa?abrir=c7";
  const com = comBot();
  assert.deepEqual(await com.a.depois("fazendo", pr), { enviado: true });
  assert.deepEqual(await com.a.dizer("Está no ar.", "c7"), { enviado: true });
  assert.deepEqual(com.peloBot, [[7, linha], [7, "Está no ar. https://p.com/conversa?abrir=c7"]]);
  assert.deepEqual(com.principal, []);
  for (const bot of [false, "quebrado"]) {
    const sem = comBot({ bot });
    await sem.a.depois("fazendo", pr);
    await sem.a.dizer("Está no ar.", "c7");
    assert.deepEqual(sem.principal, [linha, "Está no ar. https://p.com/conversa?abrir=c7"], String(bot));
  }
  const semCard = comBot({ cards: {} });
  await semCard.a.dizer("Solto.", "outra");
  assert.deepEqual([semCard.peloBot, semCard.principal], [[], ["Solto. https://p.com/conversa?abrir=outra"]]);
});

test("pergunta: em segundo plano vai sempre (pelo bot com as opções; sem bot, a linha de sempre); com o dono olhando, só se o card está ligado ao Telegram", async () => {
  const com = comBot();
  assert.deepEqual(await com.a.pergunta(CARD, [COR], { emFundo: true }), { enviado: true });
  assert.equal(com.peloBot[0][1], `${textoDaPergunta(CARD, [COR])}\n\nhttps://p.com/conversa?abrir=c7`);
  assert.deepEqual(await com.a.pergunta(CARD, [COR]), { enviado: false }, "o dono está no painel: a pergunta já aparece lá");
  assert.equal(com.peloBot.length, 1);
  const ligado = comBot({ ligados: [7] });
  assert.deepEqual(await ligado.a.pergunta(CARD, [COR]), { enviado: true });
  const sem = comBot({ bot: false, ligados: [7] });
  assert.deepEqual(await sem.a.pergunta(CARD, [COR]), { enviado: false });
  assert.deepEqual(await sem.a.pergunta(CARD, [COR], { emFundo: true }), { enviado: true });
  assert.deepEqual(sem.principal, ["Pergunta: Tela de login: Qual cor? https://p.com/conversa?abrir=c7"]);
});

test("plano e resposta: só para card ligado ao Telegram e só pelo bot do agente; segredo mascarado; nunca lança", async () => {
  const solto = comBot();
  assert.deepEqual(await solto.a.plano(CARD), { enviado: false });
  assert.deepEqual(await solto.a.resposta(CARD, "Feito."), { enviado: false });
  const ligado = comBot({ ligados: [7] });
  assert.deepEqual(await ligado.a.plano(CARD), { enviado: true });
  assert.deepEqual(await ligado.a.resposta(CARD, "  Usei a chave segredo-123.  "), { enviado: true });
  assert.deepEqual(await ligado.a.resposta(CARD, "   "), { enviado: false });
  assert.deepEqual(ligado.peloBot.map(([, t]) => t), [
    'Card #7: o plano de "Tela de login" está pronto para você aprovar. https://p.com/conversa?abrir=c7\n\nResponda "aprovar" para seguir, ou "#7" e o que mudar.',
    "#7: Usei a chave •••.",
  ]);
  const semBot = comBot({ bot: false, ligados: [7] });
  assert.deepEqual(await semBot.a.resposta(CARD, "Feito."), { enviado: false });
  assert.deepEqual(semBot.principal, [], "a fala do card nunca vai pelo bot principal");
  const quebrado = criarAvisos({ enviarAoDono: async () => { throw new Error("x"); }, ligado: () => { throw new Error("y"); } });
  assert.deepEqual(await quebrado.plano(CARD), { enviado: false });
  assert.deepEqual(await quebrado.pergunta(CARD, [COR], { emFundo: true }), { erro: "x" });
});

test("push do card: evento e número, nunca o começo do pedido; o título só se é curto e não é o pedido; Telegram e sino iguais", async () => {
  const pedido = "No repo gustavocardoso/revy-teste-cards: crie um arquivo ola.md com uma linha dizendo oi";
  const rapido = { numero: 12, titulo: pedido.slice(0, 70), pedido, repo: "gustavocardoso/revy-teste-cards", estado: "pr-pronta", conversa: "c1", pessoa: "ana", agente: "zq-cards-8" };
  assert.equal(tituloDoPushDoCard(rapido, "pr-pronta"), "PR pronta · card #12");
  assert.equal(tituloDoPushDoCard({ ...rapido, titulo: "No repo gustavocardoso" }, "travou"), "Travou · card #12", "curto, mas é o começo do pedido");
  assert.equal(tituloDoPushDoCard({ ...rapido, titulo: "Botão de exportar" }, "travou"), "Travou · card #12: Botão de exportar");
  assert.equal(tituloDoPushDoCard({ ...rapido, titulo: "Um título que passa bem dos quarenta caracteres" }, "plano"), "Plano para aprovar · card #12");
  const chamados = [], telegrama = [];
  const a = criarAvisos({ enviarAoDono: async (t) => { telegrama.push(t); }, env: {}, segredos: () => [], avisarAgente: async (x) => { chamados.push(x); } });
  await a.depois({ estado: "fazendo" }, rapido);
  assert.equal(chamados[0].tituloDoPush, "PR pronta · card #12");
  assert.equal(chamados[0].titulo, `PR pronta: ${rapido.titulo}`, "o sino segue com o título de sempre");
  assert.equal(telegrama[0], `PR pronta: ${rapido.titulo} (gustavocardoso/revy-teste-cards)`, "o Telegram segue igual");
});

test("foco: só o aviso de plano, pergunta, PR pronta ou travou pede o foco do Telegram; a fala do card e a linha solta não", async () => {
  const { a, focos } = comBot({ ligados: [7] });
  await a.plano({ ...CARD, estado: "spec-para-aprovar" });
  await a.pergunta(CARD, [COR]);
  await a.depois("fazendo", { ...CARD, estado: "pr-pronta" });
  await a.depois("fazendo", { ...CARD, estado: "travou", motivo: "caiu" });
  await a.resposta(CARD, "Azul, então.");
  await a.dizer("Está no ar.", "c7");
  assert.deepEqual(focos.map(([, f]) => f), [true, true, true, true, false, false]);
  assert.deepEqual(focos.slice(2).map(([t]) => t), ["PR pronta: T", "Travou: Tela", "#7: Azul, en", "Está no ar. "]);
});
