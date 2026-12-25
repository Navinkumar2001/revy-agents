// O Telegram do Desenvolvedor e da Prospecção no painel: como a conversa escolhe o card, que rota da esteira cada mensagem
// usa, o turno da Prospecção no Claude Code do painel e a rota interna que o gancho do gateway chama.
// O card de ponta a ponta com a esteira de verdade está em ops/esteira/esteira-conversa.test.mjs ("Telegram do Desenvolvedor").
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarCard, mudar } from "../../ops/esteira/cards.mjs";
import { marcarFoco } from "../../ops/canal/telegram-cards.mjs";
import { NOTA_DO_CARTAO } from "../../ops/prospeccao/fala.mjs";
import { bancoDeTeste, semBanco } from "../../ops/testes/banco-teste.mjs";
import { idiomaDeTeste } from "../../ops/testes/idioma-de-teste.mjs";
import { criarTelegramNoPainel, respostasDoTexto } from "./telegram-painel.mjs";
import { criarServidor } from "./server.mjs";
import { definirSenha } from "../../ops/pessoas/senha.mjs";

const comBanco = { skip: semBanco };
const COR = { question: "Qual cor?", options: [{ label: "Azul (Recommended)" }, { label: "Verde" }] };
const FONTE = { question: "Fonte?", options: [{ label: "Inter" }, { label: "Arial" }] };

function workspace(t, { modulos = { desenvolvedor: true, prospeccao: true } } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "tg-no-painel-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  mkdirSync(join(raiz, "config"), { recursive: true });
  mkdirSync(join(raiz, "estado"), { recursive: true });
  writeFileSync(join(raiz, ".env"), "");
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ dona: { dono: true, telegram: { id: 111 } }, bia: { telegram: { id: 222 } } }));
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos }));
  const base = { personagem: "trabalho", faz: "x", instrucoes: "x", contas: [] };
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: {
    oficina: { ...base, nome: "Oficina", esteira: {} },
    vitrine: { ...base, nome: "Vitrine", prospeccao: {} },
  } }));
  return raiz;
}

test("respostasDoTexto: número ou rótulo escolhem a opção (com a marca de recomendada inteira); o resto é texto livre", () => {
  assert.deepEqual(respostasDoTexto([COR], "1"), { "Qual cor?": "Azul (Recommended)" });
  assert.deepEqual(respostasDoTexto([COR], " 2 "), { "Qual cor?": "Verde" });
  assert.deepEqual(respostasDoTexto([COR], "azul"), { "Qual cor?": "Azul (Recommended)" });
  assert.deepEqual(respostasDoTexto([COR], "3"), { "Qual cor?": "3" }, "número fora da lista é texto");
  assert.deepEqual(respostasDoTexto([COR], "um roxo escuro"), { "Qual cor?": "um roxo escuro" });
  assert.deepEqual(respostasDoTexto([{ question: "Repo?" }], "acme/app"), { "Repo?": "acme/app" });
  assert.deepEqual(respostasDoTexto([COR, FONTE], "2 1"), { "Qual cor?": "Verde", "Fonte?": "Inter" });
  assert.deepEqual(respostasDoTexto([COR, FONTE], "2, arial"), { "Qual cor?": "Verde", "Fonte?": "Arial" });
  assert.deepEqual(respostasDoTexto([COR, FONTE], "tanto faz"), { "Qual cor?": "tanto faz", "Fonte?": "tanto faz" });
  assert.deepEqual(respostasDoTexto(null, "x"), {});
});

// A esteira falsa grava o que o Telegram pediu; o banco é o de teste, para os cards serem os de verdade. `pergunta`: a pergunta
// aberta de todo card, ou uma função da conversa do card para cada um ter a sua.
function devNoTelegram(t, banco, raiz, { pergunta = null, falha = null, agora = () => Date.now() } = {}) {
  const pedidos = [];
  const rotasEsteira = {
    escrever: async (caminho, dados, { dono }) => {
      pedidos.push([caminho, dados, dono]);
      if (falha) throw falha;
      if (caminho === "/api/esteira/criar") return { card: await criarCard(banco, { agente: dados.agente, pessoa: dono, repo: "acme/app", titulo: dados.pedido.split("\n")[0], pedido: dados.pedido, conversa: randomUUID() }) };
      if (caminho === "/api/esteira/mensagem") return { entregue: true };
      return { ok: true };
    },
    ler: async (_, consulta) => ({ perguntaAberta: typeof pergunta === "function" ? pergunta(consulta.get("conversa")) : pergunta }),
  };
  const tg = criarTelegramNoPainel({ raiz, banco, rotasEsteira, enviarPeloAgente: async () => {}, agora, env: {} });
  const falar = async (texto, entrada = "dona--oficina", proposta = null) => (await tg.receber({ entrada, texto, proposta }));
  return { pedidos, falar, tg };
}
const card = (banco, { titulo = "Tela de login", ...campos } = {}, agente = "oficina") => criarCard(banco, { agente, pessoa: "dona", repo: "acme/app", titulo, pedido: "x", conversa: randomUUID() })
  .then((c) => mudar(banco, c.numero, { estado: "fazendo", etapa: "dev", ...campos }));
const NAO_E_DAQUI = { tratada: false };

test("Desenvolvedor: conversa solta sem card não cria card; o 'sim' à proposta do Dev cria; outra resposta não; 'novo pedido:' cria direto", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = workspace(t);
  const { pedidos, falar } = devNoTelegram(t, banco, raiz);
  assert.deepEqual(await falar("Arruma o botão de sair"), NAO_E_DAQUI);
  assert.deepEqual(await falar("sim"), NAO_E_DAQUI, "sem proposta, o sim é conversa");
  const proposta = { pedido: "Arrumar o botão de sair do acme/app" };
  for (const outra of ["não, espera", "e o rodapé?", "simples assim"]) assert.deepEqual(await falar(outra, "dona--oficina", proposta), NAO_E_DAQUI, outra);
  assert.deepEqual(await falar("pode", "dona--oficina", { pedido: "   " }), NAO_E_DAQUI, "proposta vazia não vale");
  assert.equal(pedidos.length, 0, "nenhuma rota da esteira foi chamada");
  const r = await falar("Sim, pode abrir!", "dona--oficina", proposta);
  assert.match(r.resposta, /^Abri o card #\d+: Arrumar o botão de sair do acme\/app\./);
  assert.deepEqual(pedidos.at(-1), ["/api/esteira/criar", { agente: "oficina", pedido: "Arrumar o botão de sair do acme/app" }, "dona"]);
  // Card em foco rodando uma etapa: a mensagem solta entra nele.
  const numero = Number(/#(\d+)/.exec(r.resposta)[1]);
  await mudar(banco, numero, { estado: "fazendo" });
  assert.equal((await falar("usa o vermelho")).resposta, `Mandei para o card #${numero}. A resposta vem aqui.`);
  assert.deepEqual(pedidos.at(-1).slice(0, 2), ["/api/esteira/mensagem", { numero, texto: "usa o vermelho" }]);
  // Outro dia: o foco venceu; o card é o único andando e segue valendo, com a dica do pedido novo.
  rmSync(join(raiz, "estado", "telegram-cards.json"));
  assert.equal((await falar("e o rodapé também")).resposta, `Mandei para o card #${numero}. A resposta vem aqui. Para um pedido novo, comece com "novo pedido:".`);
  assert.match((await falar("novo pedido: Trocar o logo")).resposta, /^Abri o card #\d+: Trocar o logo\./);
  assert.match((await falar("novo pedido:")).resposta, /^Escreva o pedido/);
});

test("Desenvolvedor: parar, aprovar o plano, retomar o travado; card em foco parado deixa a conversa solta com o Dev; pergunta aberta recebe a resposta", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = workspace(t);
  const c = await card(banco);
  const { pedidos, falar } = devNoTelegram(t, banco, raiz);
  assert.match((await falar("Parar")).resposta, new RegExp(`^Parei o card #${c.numero}\\.`));
  assert.deepEqual(pedidos.at(-1).slice(0, 2), ["/api/esteira/parar", { numero: c.numero }]);
  await falar("aprovar");
  assert.equal(pedidos.at(-1)[0], "/api/esteira/mensagem", "card fazendo: 'aprovar' é só texto para a etapa");
  await mudar(banco, c.numero, { estado: "spec-para-aprovar" });
  const antes = pedidos.length;
  assert.deepEqual(await falar("o que você acha do plano?"), NAO_E_DAQUI, "plano esperando: conversa vai ao Dev");
  assert.equal(pedidos.length, antes);
  assert.equal((await falar(`#${c.numero} troca o título`)).resposta, `Mandei para o card #${c.numero}. A resposta vem aqui.`, "#N leva a mudança ao plano");
  assert.equal((await falar("aprovo")).resposta, `Aprovado. O card #${c.numero} segue para o Dev.`);
  assert.deepEqual(pedidos.at(-1).slice(0, 2), ["/api/esteira/aprovar", { numero: c.numero }]);
  await mudar(banco, c.numero, { estado: "travou" });
  assert.equal((await falar("Retomar!")).resposta, `Retomei o card #${c.numero}.`);
  assert.deepEqual(pedidos.at(-1).slice(0, 2), ["/api/esteira/retomar", { numero: c.numero }]);
  await mudar(banco, c.numero, { estado: "na-fila" });
  assert.deepEqual(await falar("bom dia"), NAO_E_DAQUI, "card na fila: conversa");
  const comPergunta = devNoTelegram(t, banco, raiz, { pergunta: { id: "q1", perguntas: [COR] } });
  assert.equal((await comPergunta.falar("2")).resposta, `Respondi no card #${c.numero}.`);
  assert.deepEqual(comPergunta.pedidos.at(-1).slice(0, 2), ["/api/esteira/responder", { numero: c.numero, id: "q1", respostas: { "Qual cor?": "Verde" } }]);
});

test("Desenvolvedor: com dois cards andando e sem foco, a conversa vai ao Dev sem esperar número; '#N texto' escolhe; card alheio, fechado ou de outro agente não", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = workspace(t);
  const a = await card(banco, { titulo: "Login" }), b = await card(banco, { titulo: "Rodapé", estado: "na-fila" });
  const fechado = await card(banco, { estado: "feito" }), outro = await card(banco, {}, "vitrine");
  const { pedidos, falar, tg } = devNoTelegram(t, banco, raiz);
  assert.deepEqual(await falar("como está?"), NAO_E_DAQUI);
  assert.deepEqual(await falar("parar"), NAO_E_DAQUI, "nada aponta um card: nem o parar adivinha");
  assert.equal(pedidos.length, 0, "nada criado nem mandado");
  // O Dev recebe a lista no prompt para responder.
  const { nota } = await tg.contexto({ entrada: "dona--oficina" });
  assert.match(nota, new RegExp(`#${a.numero} Login \\(em andamento, acme/app\\)`));
  assert.match(nota, new RegExp(`#${b.numero} Rodapé \\(na fila, acme/app\\)`));
  assert.ok(!nota.includes(`#${fechado.numero} `) && !nota.includes(`#${outro.numero} `));
  assert.deepEqual(await tg.contexto({ entrada: "bia--oficina" }), { nota: "" });
  assert.deepEqual(await tg.contexto({ entrada: "dona--vitrine" }), { nota: "" });
  assert.equal((await falar(`#${b.numero} troca a cor`)).resposta, `Mandei para o card #${b.numero}. A resposta vem aqui.`);
  assert.deepEqual(pedidos.at(-1).slice(0, 2), ["/api/esteira/mensagem", { numero: b.numero, texto: "troca a cor" }]);
  assert.deepEqual(await falar("e o ícone"), NAO_E_DAQUI, "o escolhido está na fila: a conversa segue com o Dev");
  assert.match((await falar(`card ${a.numero}`)).resposta, new RegExp(`^Certo, falando do card #${a.numero}`));
  await falar("parar");
  assert.deepEqual(pedidos.at(-1).slice(0, 2), ["/api/esteira/parar", { numero: a.numero }]);
  assert.equal((await falar("e o ícone")).resposta, `Mandei para o card #${a.numero}. A resposta vem aqui.`, "o em foco está rodando");
  for (const n of [fechado.numero, outro.numero, 99999]) assert.equal((await falar(`#${n} oi`)).resposta, `Não achei o card #${n} aberto com este agente.`);
});

test("Desenvolvedor: foco velho (mais de 12 h) ou card terminado não valem; erro da esteira volta como texto do card", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = workspace(t);
  const a = await card(banco), b = await card(banco);
  marcarFoco(raiz, "oficina", a.numero, Date.now() - 13 * 3600_000);
  assert.deepEqual(await devNoTelegram(t, banco, raiz).falar("oi"), NAO_E_DAQUI);
  marcarFoco(raiz, "oficina", a.numero, Date.now());
  const recusa = Object.assign(new Error("Não há etapa rodando neste card."), { status: 409 });
  assert.equal((await devNoTelegram(t, banco, raiz, { falha: recusa }).falar("parar")).resposta, `Card #${a.numero}: Não há etapa rodando neste card.`);
  await mudar(banco, a.numero, { estado: "feito" });
  await mudar(banco, b.numero, { estado: "cancelado" });
  const { pedidos, falar } = devNoTelegram(t, banco, raiz);
  assert.deepEqual(await falar("outra coisa"), NAO_E_DAQUI);
  assert.equal(pedidos.length, 0);
  assert.deepEqual(await devNoTelegram(t, banco, raiz).tg.contexto({ entrada: "dona--oficina" }), { nota: "Nenhum card andando agora com o dono." });
  const quebrada = devNoTelegram(t, banco, raiz, { falha: new Error("pool fechado") });
  assert.equal((await quebrada.falar("novo pedido: x")).resposta, "Não consegui falar com a esteira agora. Tente de novo em instantes.");
});

test("receber: colaborador, agente sem painel, módulo desligado ou texto vazio: não é daqui e o gateway segue", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = workspace(t);
  const { pedidos, falar } = devNoTelegram(t, banco, raiz);
  for (const [texto, entrada] of [["oi", "bia--oficina"], ["oi", "dona--revy"], ["oi", "dona--sumido"], ["  ", "dona--oficina"]]) assert.deepEqual(await falar(texto, entrada), { tratada: false });
  const desligado = workspace(t, { modulos: {} });
  assert.deepEqual(await devNoTelegram(t, banco, desligado).falar("oi"), { tratada: false });
  assert.equal(pedidos.length, 0);
});

// Prospecção: o Claude Code e as conversas são falsos; o que sairia pelo bot do agente vai para `saida`.
function prospeccaoNoTelegram(t, raiz, { enviar, pendencias = async () => 0, env = { PAINEL_DOMINIO: "painel.exemplo.com" }, avisoDemoraMs = 20_000, agora = () => Date.parse("2026-12-20T15:00:00Z") } = {}) {
  const saida = [], turnos = [], conversas = new Map();
  const registro = {
    registrar: async (pessoa, c, extra = {}) => {
      const atual = conversas.get(c.id);
      if (!atual && !extra.titulo) return null;
      const nova = atual ?? { ...c, pessoa, titulo: extra.titulo, mensagens: [] };
      nova.mensagens.push(...c.mensagens);
      conversas.set(c.id, nova);
      return { id: c.id };
    },
  };
  const claudeCode = { enviar: async (o) => { turnos.push(o); return enviar ? enviar(o, turnos.length) : { mensagem: "Achei 3 leads." }; } };
  const tg = criarTelegramNoPainel({ raiz, banco: null, claudeCode, conversas: registro, enviarPeloAgente: async (agente, texto) => { saida.push([agente, texto]); }, pendencias, agora, env, avisoDemoraMs });
  return { tg, saida, turnos, conversas };
}

test("a conversa do Telegram com o dono em inglês leva o dia na ordem dele", async (t) => {
  idiomaDeTeste(t, { dono: "dona", perfis: { dona: "en" } });
  const { tg, conversas } = prospeccaoNoTelegram(t, workspace(t));
  await tg.receber({ entrada: "dona--vitrine", texto: "find bakeries" });
  await tg.ocioso();
  assert.equal([...conversas.values()][0].titulo, "Telegram · 12/20");
});

test("Prospecção: o turno roda no Claude Code do painel na conversa do dia, com a nota do Telegram, e a resposta sai pelo bot do agente", async (t) => {
  const raiz = workspace(t);
  const { tg, saida, turnos, conversas } = prospeccaoNoTelegram(t, raiz);
  assert.deepEqual(await tg.receber({ entrada: "dona--vitrine", texto: "busca padarias" }), { tratada: true }, "silêncio: a resposta vem depois");
  await tg.ocioso();
  assert.equal(turnos.length, 1);
  assert.equal(turnos[0].agente, "vitrine");
  assert.equal(turnos[0].pessoa, "dona");
  assert.match(turnos[0].texto, /^\[Painel: o dono escreveu pelo Telegram\.[^\]]*\]\n\nbusca padarias$/);
  assert.deepEqual(saida, [["vitrine", "Achei 3 leads."]]);
  const [conversa] = conversas.values();
  assert.equal(conversa.titulo, "Telegram · 20/12");
  assert.deepEqual(conversa.mensagens.map((m) => [m.role, m.texto]), [["user", "busca padarias"], ["assistant", "Achei 3 leads."]], "o painel guarda a mensagem do dono sem a nota");
  await tg.receber({ entrada: "dona--vitrine", texto: "e cafés?" });
  await tg.ocioso();
  assert.equal(turnos[1].conversa, turnos[0].conversa, "mesmo dia, mesma conversa");
  assert.equal(conversas.size, 1);
});

test("Prospecção: proposta fica no cartão do painel; o Telegram leva o link e quantas esperam aprovação; nada é aprovado por aqui", async (t) => {
  const raiz = workspace(t);
  const { tg, saida, turnos } = prospeccaoNoTelegram(t, raiz, {
    enviar: async () => ({ mensagem: `Escrevi a mensagem para a Padaria Sol.\n\n${NOTA_DO_CARTAO}` }),
    pendencias: async (agente, conversa) => (agente === "vitrine" && conversa ? 2 : 0),
  });
  await tg.receber({ entrada: "dona--vitrine", texto: "escreve para a padaria" });
  await tg.ocioso();
  const link = `https://painel.exemplo.com/conversa?abrir=${encodeURIComponent(turnos[0].conversa)}`;
  assert.equal(saida[0][1], `Escrevi a mensagem para a Padaria Sol.\n\nPara aprovar, abra o cartão da proposta no painel: ${link}\n\n2 propostas esperam a sua aprovação no painel: ${link}`);
  assert.ok(!saida[0][1].includes(NOTA_DO_CARTAO));
  await tg.receber({ entrada: "dona--vitrine", texto: "sim, aprova" });
  await tg.ocioso();
  assert.equal(turnos.length, 2, "o 'sim' é só uma mensagem para o agente, que não tem como aprovar por ele");
});

test("Prospecção: uma mensagem por vez; ocupado, limite e erro voltam pelo bot; turno longo avisa que está trabalhando", async (t) => {
  const raiz = workspace(t);
  let soltar;
  const preso = new Promise((r) => { soltar = r; });
  const erros = [Object.assign(new Error("ocupado"), { status: 409 }), Object.assign(new Error("limite"), { status: 429 }), new Error("caiu")];
  const { tg, saida, turnos } = prospeccaoNoTelegram(t, raiz, { avisoDemoraMs: 5, enviar: async (o, n) => { if (n === 1) { await preso; return { mensagem: "Pronto." }; } throw erros[n - 2]; } });
  assert.deepEqual(await tg.receber({ entrada: "dona--vitrine", texto: "um" }), { tratada: true });
  assert.deepEqual(await tg.receber({ entrada: "dona--vitrine", texto: "dois" }), { tratada: true, resposta: "Recebi. Termino o pedido anterior e sigo com este." });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(turnos.length, 1, "o segundo espera o primeiro");
  assert.deepEqual(saida, [["vitrine", "Trabalhando nisso…"]]);
  soltar();
  await tg.receber({ entrada: "dona--vitrine", texto: "três" });
  await tg.receber({ entrada: "dona--vitrine", texto: "quatro" });
  await tg.ocioso();
  assert.deepEqual(turnos.map((x) => x.texto.split("\n\n").at(-1)), ["um", "dois", "três", "quatro"]);
  assert.deepEqual(saida.slice(1).map(([, x]) => x), [
    "Pronto.",
    "Estou ocupado com outra execução agora. Tente de novo em alguns minutos.",
    "A conta do Claude chegou ao limite. Tente mais tarde.",
    "Não consegui responder: caiu",
  ]);
});

test("rota interna do Telegram: só POST por loopback direto com o token do canal; sem cookie nem CSRF; repassa ao receber", async (t) => {
  const raiz = workspace(t, { modulos: {} });
  definirSenha(raiz, "dona", "senha-da-dona-123");
  const s = criarServidor({ raiz, senha: "x", sincronizar: () => ({ status: "ok" }), pausaSync: 0, env: {}, banco: { consultar: async () => ({ rows: [] }) } });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}/api/canal/telegram`;
  await new Promise((r) => setTimeout(r, 20));
  const canal = JSON.parse(readFileSync(join(raiz, "estado", "canal-interno.json"), "utf8"));
  assert.equal(canal.porta, s.address().port);
  const recebidos = [];
  s.telegramNoPainel.receber = async (x) => { recebidos.push(x); return { tratada: true, resposta: "ok" }; };
  const chamar = (token, corpo = { entrada: "dona--oficina", texto: "oi" }, cab = {}) => fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }), ...cab }, body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) });
  for (const r of [await chamar(null), await chamar("x".repeat(43)), await chamar(canal.token + "a"), await chamar(canal.token, undefined, { "x-forwarded-for": "1.2.3.4" }), await chamar(canal.token, undefined, { "cf-connecting-ip": "1.2.3.4" })]) {
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), { erro: "Não permitido." });
  }
  assert.equal((await fetch(url, { headers: { authorization: `Bearer ${canal.token}` } })).status, 405);
  assert.equal((await chamar(canal.token, "{")).status, 400);
  assert.equal((await chamar(canal.token, { entrada: 1, texto: "oi" })).status, 400);
  assert.equal((await chamar(canal.token, { entrada: "a", texto: "x".repeat(20_000) })).status, 413);
  assert.equal(recebidos.length, 0);
  const ok = await chamar(canal.token);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { tratada: true, resposta: "ok" });
  assert.deepEqual(recebidos, [{ entrada: "dona--oficina", texto: "oi", proposta: null }]);
  s.telegramNoPainel.contexto = async (x) => ({ nota: `cards de ${x.entrada}` });
  assert.deepEqual(await (await chamar(canal.token, { entrada: "dona--oficina", contexto: true })).json(), { nota: "cards de dona--oficina" });
  await chamar(canal.token, { entrada: "dona--oficina", texto: "sim", proposta: { pedido: "Arrumar o login", extra: 1 } });
  assert.deepEqual(recebidos.at(-1), { entrada: "dona--oficina", texto: "sim", proposta: { pedido: "Arrumar o login" } }, "da proposta só passa o pedido");
});

test("Prospecção: os blocos do painel viram texto no Telegram; a rotina proposta vira o cartão de aprovar, como no chat", async (t) => {
  const raiz = workspace(t);
  const propostas = [];
  const fala = 'Posso seguir de dois jeitos.\n\n```opcoes\n{"pergunta": "Qual nicho?", "opcoes": ["Padarias", "Cafés"]}\n```\n\n```rotina\n{"nome": "Leads", "horario": "0 8 * * 1-5", "pedido": "Buscar leads"}\n```';
  const { tg, saida, turnos } = prospeccaoNoTelegram(t, raiz, { enviar: async () => ({ mensagem: fala }) });
  await tg.receber({ entrada: "dona--vitrine", texto: "e agora?" });
  await tg.ocioso();
  const link = `https://painel.exemplo.com/conversa?abrir=${encodeURIComponent(turnos[0].conversa)}`;
  assert.equal(saida[0][1], `Posso seguir de dois jeitos.\n\nQual nicho?\n1. Padarias\n2. Cafés\n\nDeixei a rotina para você aprovar no painel: ${link}`);
  const comProposta = criarTelegramNoPainel({ raiz, banco: null, claudeCode: { enviar: async () => ({ mensagem: fala }) }, conversas: { registrar: async (p, c) => ({ id: c.id }) },
    enviarPeloAgente: async () => {}, proporDaFala: async (...a) => { propostas.push(a); }, env: {} });
  await comProposta.receber({ entrada: "dona--vitrine", texto: "x" });
  await comProposta.ocioso();
  assert.deepEqual(propostas, [["dona", "vitrine", fala]]);
});

test("Prospecção no Telegram: a pergunta grande demais para botões vai como lista, uma vez só, e a sem pergunta não deixa linha vazia", async (t) => {
  const opcoes = Array.from({ length: 14 }, (_, i) => `Cidade ${i + 1}`), falas = [`\`\`\`opcoes\n${JSON.stringify({ pergunta: "Qual cidade?", opcoes })}\n\`\`\``, `\`\`\`opcoes\n${JSON.stringify({ opcoes: ["Sim, essa", "Não"], varias: true })}\n\`\`\``];
  const { tg, saida } = prospeccaoNoTelegram(t, workspace(t), { enviar: async () => ({ mensagem: falas.shift() }) });
  for (const texto of ["um", "dois"]) { await tg.receber({ entrada: "dona--vitrine", texto }); await tg.ocioso(); }
  assert.deepEqual(saida.map((x) => x[1]), [`${opcoes.map((o, i) => `${i + 1}. ${o}`).join("\n")}\n\nQual cidade?`, "1. Sim, essa\n2. Não"]);
});

test("Desenvolvedor com o chat das tarefas: 'aprovar' e 'retomar' sem o número vão ao modelo, que pede a confirmação; com o número valem", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true }), raiz = workspace(t), f = join(raiz, "config", "agentes.json"), d = JSON.parse(readFileSync(f, "utf8"));
  d.agentes.oficina.esteira.chat = true; writeFileSync(f, JSON.stringify(d));
  const { pedidos, falar } = devNoTelegram(t, banco, raiz), c = await card(banco, { estado: "spec-para-aprovar" });
  for (const x of ["aprovar", "aprova o plano"]) assert.deepEqual(await falar(x), NAO_E_DAQUI, x);
  await mudar(banco, c.numero, { estado: "travou" });
  assert.deepEqual(await falar("retomar"), NAO_E_DAQUI);
  assert.deepEqual(pedidos, []);
  await falar(`#${c.numero} retomar`);
  await mudar(banco, c.numero, { estado: "spec-para-aprovar" });
  await falar(`#${c.numero} aprovar`);
  assert.deepEqual(pedidos.map(([caminho]) => caminho), ["/api/esteira/retomar", "/api/esteira/aprovar"]);
});

test("Desenvolvedor: 'continua', 'segue' e 'pode seguir' não aprovam o plano nem retomam o travado; só 'aprovar' e 'retomar'", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = workspace(t);
  const c = await card(banco, { estado: "spec-para-aprovar" });
  const { pedidos, falar } = devNoTelegram(t, banco, raiz);
  const soltas = ["continua", "segue", "siga", "pode seguir", "pode continuar", "Continue!"];
  for (const solta of soltas) assert.deepEqual(await falar(solta), NAO_E_DAQUI, `plano: ${solta}`);
  assert.deepEqual(await falar("retomar"), NAO_E_DAQUI, "retomar não aprova plano");
  assert.equal(pedidos.length, 0, "nada aprovado");
  assert.equal((await falar("aprova o plano")).resposta, `Aprovado. O card #${c.numero} segue para o Dev.`);
  await mudar(banco, c.numero, { estado: "travou" });
  for (const solta of soltas) assert.deepEqual(await falar(solta), NAO_E_DAQUI, `travado: ${solta}`);
  assert.deepEqual(await falar("aprovar"), NAO_E_DAQUI, "aprovar não retoma card travado");
  assert.deepEqual(pedidos.map(([caminho]) => caminho), ["/api/esteira/aprovar"]);
  assert.equal((await falar("retoma")).resposta, `Retomei o card #${c.numero}.`);
  assert.deepEqual(pedidos.at(-1).slice(0, 2), ["/api/esteira/retomar", { numero: c.numero }]);
});

test("Desenvolvedor: 'sim' com proposta viva e um card esperando o dono não abre card: pergunta qual e a proposta segue; 'abre o card' abre", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = workspace(t);
  const c = await card(banco, { titulo: "Tela de login com o botão novo de entrar pelo Google" });
  const proposta = { pedido: "Trocar o rodapé do acme/app" };
  // A pergunta do card em foco ("Qual cor?") e o Dev acabou de propor outro card: o "sim" é de quem?
  const comPergunta = devNoTelegram(t, banco, raiz, { pergunta: { id: "q1", perguntas: [COR] } });
  for (const sim of ["sim", "Sim!", "pode", "s"]) {
    assert.deepEqual(await comPergunta.falar(sim, "dona--oficina", proposta), { tratada: true, manterProposta: true,
      resposta: `Você tem um card proposto e um card esperando você:\n#${c.numero} Tela de login com o botão novo de entra… (pergunta aberta)\n\n`
        + `Para abrir o card proposto, responda "abre o card". Para responder ao card, comece com # e o número, como "#${c.numero}" e a resposta.` }, sim);
  }
  assert.equal(comPergunta.pedidos.length, 0, "nem card criado nem pergunta respondida");
  assert.equal((await comPergunta.falar(`#${c.numero} sim`, "dona--oficina", proposta)).resposta, `Respondi no card #${c.numero}.`, "o #N responde ao card");
  assert.deepEqual(comPergunta.pedidos.at(-1).slice(0, 2), ["/api/esteira/responder", { numero: c.numero, id: "q1", respostas: { "Qual cor?": "sim" } }]);
  assert.match((await comPergunta.falar("abre o card", "dona--oficina", proposta)).resposta, /^Abri o card #\d+: Trocar o rodapé do acme\/app\./);
  assert.deepEqual(comPergunta.pedidos.at(-1), ["/api/esteira/criar", { agente: "oficina", pedido: "Trocar o rodapé do acme/app" }, "dona"]);
  // O plano esperando aprovação também deixa o "sim" ambíguo, mesmo sem pergunta aberta.
  await mudar(banco, c.numero, { estado: "spec-para-aprovar" });
  const comPlano = devNoTelegram(t, banco, raiz);
  const r = await comPlano.falar("sim", "dona--oficina", proposta);
  assert.equal(r.manterProposta, true);
  assert.match(r.resposta, new RegExp(`#${c.numero} Tela de login .*\\(plano para aprovar\\)[\\s\\S]*como "#${c.numero} aprovar"\\.$`));
  assert.equal(comPlano.pedidos.length, 0);
  assert.match((await comPlano.falar("Sim, pode abrir!", "dona--oficina", proposta)).resposta, /^Abri o card #\d+/, "o sim que diz abrir vale");
  // Nada esperando o dono: o "sim" abre como antes.
  await mudar(banco, c.numero, { estado: "na-fila" });
  assert.match((await devNoTelegram(t, banco, raiz).falar("sim", "dona--oficina", proposta)).resposta, /^Abri o card #\d+/);
});

test("Desenvolvedor: com dois cards esperando o dono, aprovar, parar e responder sem '#N' listam os cards; com '#N' agem; o foco não decide", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = workspace(t);
  const plano = await card(banco, { titulo: "Login", estado: "spec-para-aprovar" });
  const comPerg = await card(banco, { titulo: "Rodapé" });
  const { pedidos, falar } = devNoTelegram(t, banco, raiz, { pergunta: (conversa) => (conversa === comPerg.conversa ? { id: "q1", perguntas: [COR] } : null) });
  const lista = `2 cards esperam você:\n#${plano.numero} Login (plano para aprovar)\n#${comPerg.numero} Rodapé (pergunta aberta)\n\nDiga qual: comece com # e o número, como "#${plano.numero} aprovar".`;
  // O foco está no card da pergunta (o último aviso), mas o "aprovar" e o "parar" não adivinham.
  marcarFoco(raiz, "oficina", comPerg.numero, Date.now());
  for (const texto of ["aprovar", "Parar", "2"]) assert.deepEqual(await falar(texto), { tratada: true, resposta: lista }, texto);
  marcarFoco(raiz, "oficina", plano.numero, Date.now());
  assert.deepEqual(await falar("aprovo"), { tratada: true, resposta: lista }, "nem com o foco no plano");
  assert.equal(pedidos.length, 0, "nada aprovado, parado ou respondido");
  // Conversa solta segue com o Dev.
  assert.deepEqual(await falar("o que falta?"), NAO_E_DAQUI);
  assert.equal((await falar(`#${comPerg.numero} 2`)).resposta, `Respondi no card #${comPerg.numero}.`);
  assert.deepEqual(pedidos.at(-1).slice(0, 2), ["/api/esteira/responder", { numero: comPerg.numero, id: "q1", respostas: { "Qual cor?": "Verde" } }]);
  assert.equal((await falar(`#${plano.numero} aprovar`)).resposta, `Aprovado. O card #${plano.numero} segue para o Dev.`);
  assert.deepEqual(pedidos.at(-1).slice(0, 2), ["/api/esteira/aprovar", { numero: plano.numero }]);
  // Um só esperando: o foco volta a valer.
  await mudar(banco, plano.numero, { estado: "na-fila" });
  marcarFoco(raiz, "oficina", comPerg.numero, Date.now());
  assert.equal((await falar("1")).resposta, `Respondi no card #${comPerg.numero}.`);
});
