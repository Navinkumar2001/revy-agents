// A fila na hora, o card travado, as perguntas e a conversa do card de ponta a ponta, também pelo Telegram.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { cardDaConversa, criarCard as novoCard, evento, eventos, lerCard, listarCards, mudar } from "./cards.mjs";
import { cardLigado, marcarFoco } from "../canal/telegram-cards.mjs";
import { criarRotasEsteira } from "../../site/servidor/esteira.mjs";
import { criarTelegramNoPainel } from "../../site/servidor/telegram-painel.mjs";
import { criarAvisos } from "./avisos.mjs";
import { PRAZO_DO_COMECO, PARADO_PELO_DONO, pendentes, PERGUNTA_EXPIROU, recomendadas } from "./esteira.mjs";
import { pastaDeTrabalho } from "./pasta.mjs";
import { fileURLToPath } from "node:url";
import { criarClaudeCode } from "../../site/servidor/claude-code.mjs";
import { rodar as rodarReal } from "../claude-code/execucao.mjs";
import { lerPassos } from "../agente/passos.mjs";
import { PEDIDO, nunca, pasta, ate, QA, REVIEW, PADRAO, PR, montar, cardEm, rodada, tipos, projetoNoBrain, grillCom, noMeio, TUDO, SPEC2, emOrdem, escrever, DUAS_RODADAS, ATE_O_FIM, prontaCom, linhas, gravadas, respondidas, falasDe, fim, fimDePasso, aberto, comDevAberto, espera, travado } from "../testes/esteira-inteira.mjs";

const semFalar = () => ({ texto: "", textos: [], erro: null });

test("fila na hora: o Grill rápido acaba e o Dev abre sem o tique, uma vez", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: {}, rodar: { grill: grillCom({ nivel: "rapida" }) } });
  projetoNoBrain(m, "x", "acme/app");
  m.esteira.naHora(() => true);
  const card = await m.esteira.criarCard(PEDIDO);
  await ate(() => m.chamadas.some((c) => c.etapa === "dev"));
  await m.esteira.ocioso();
  assert.deepEqual(m.chamadas.map((c) => c.etapa).filter((e) => e === "grill" || e === "dev"), ["grill", "dev"]);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("fila na hora: a vaga que libera abre o próximo da fila; nunca dois em segundo plano; desligada, só o tique", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { m, dev } = comDevAberto(t, banco);
  let ligada = false;
  m.esteira.naHora(() => ligada);
  const a = await cardEm(m, banco), b = await cardEm(m, banco, { titulo: "Outro" });
  await espera(300);
  assert.equal(dev.length, 0, "com o painel dizendo que não pode (módulo desligado, sem Acesso), nada anda");
  ligada = true;
  m.esteira.naHora(() => ligada);
  await ate(() => dev.length === 1);
  assert.equal(dev[0].o.card.numero, a.numero);
  await espera(300);
  assert.equal(dev.length, 1, "o segundo espera o primeiro");
  dev[0].fechar(fim("Feito."));
  await ate(() => dev.length === 2);
  assert.equal(dev[1].o.card.numero, b.numero);
  dev[1].fechar(fim("Feito.")); await m.esteira.ocioso();
  m.esteira.naHora(null);
});

test("mensagem na fila sem nada na frente, com a fila na hora: nenhuma linha; a etapa abre já e é ela quem responde", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { m, dev } = comDevAberto(t, banco, { rodar: { resposta: () => fim("não devia rodar") } });
  // O card entra na fila direto no banco (sem o despachante ver): a mensagem chega com ele ainda na fila.
  const card = await cardEm(m, banco);
  m.esteira.naHora(() => true);
  const r = await m.esteira.mensagem({ numero: card.numero, texto: "oq ta fazendo?" });
  assert.ok(r.comecando === true || r.entregue === true, JSON.stringify(r));
  await ate(() => dev.length === 1);
  assert.match(dev[0].o.texto, /Mensagens do dono:\n- oq ta fazendo\?/);
  dev[0].o.aoEvento({ tipo: "texto", texto: "Vou começar pelo botão." });
  await ate(async () => (await respondidas(banco, card.numero)).length === 1);
  assert.deepEqual(await linhas(banco, card.numero), [], "sem 'Li. Já vou começar.' antes da resposta");
  assert.ok(!m.chamadas.some((c) => c.etapa === "resposta"), "a etapa responde; nada a mais disputa a vaga");
  assert.equal(m.timers.filter((x) => x.ms === PRAZO_DO_COMECO).length <= 1, true);
  dev[0].fechar(fim("Feito.")); await m.esteira.ocioso();
  m.esteira.naHora(null);
});

test("mensagem na fila: a etapa não abriu no prazo do começo, e um agente responde; o card que volta com 409 não gira", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { resposta: () => fim("Ainda não começou; já te aviso.") } });
  // Sem repo o iniciar recusa (409): o despachante o pega, ele volta à fila e só o tique tenta de novo.
  const card = await cardEm(m, banco, {}, { repo: null });
  m.esteira.naHora(() => true);
  assert.deepEqual(await m.esteira.mensagem({ numero: card.numero, texto: "começou?" }), { entregue: false, comecando: true });
  await espera(300); await m.esteira.ocioso();
  assert.equal((await lerCard(banco, card.numero)).estado, "na-fila");
  assert.ok(!m.chamadas.length, "nenhum processo");
  const prazo = m.timers.find((x) => x.ms === PRAZO_DO_COMECO && x.vivo);
  assert.ok(prazo, "o prazo do começo ficou armado");
  prazo.fn();
  await ate(() => falasDe(m).includes("Ainda não começou; já te aviso."));
  await m.esteira.ocioso();
  assert.deepEqual(await linhas(banco, card.numero), []);
  assert.deepEqual(await pendentes(await eventos(banco, card.numero)), []);
  m.esteira.naHora(null);
});

test("duas mensagens com a PR pronta: uma fala responde às duas e nada reabre depois", { skip: semBanco }, async (t) => {
  let vez = 0;
  const { banco, m, card } = await prontaCom(t, { dev: (o, n) => fim(`resposta ${n}`) }, { commitarCard: async () => ({ mudou: vez++ === 0 }) });
  assert.deepEqual(await m.esteira.mensagem({ numero: card.numero, texto: "o que mudou?" }), { entregue: false, reaberta: true });
  assert.deepEqual(await m.esteira.mensagem({ numero: card.numero, texto: "e na tela?" }), { entregue: false });
  await rodada(m); await rodada(m);
  assert.equal(m.chamadas.length, 2);
  for (const x of ["- o que mudou?", "- e na tela?"]) assert.equal(m.chamadas[1].texto.split(x).length, 2, x);
  assert.equal((await respondidas(banco, card.numero)).length, 2);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("painel reinicia entre a mensagem e a resposta: ela chega ao processo seguinte uma vez; respondida, não volta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { m, dev } = comDevAberto(t, banco);
  const card = await cardEm(m, banco);
  await m.esteira.tique(); await ate(() => dev.length === 1);
  await m.esteira.mensagem({ numero: card.numero, texto: "já terminou?" });
  // O painel novo: outra esteira no mesmo banco. O processo do velho não grava mais nada.
  const novo = comDevAberto(t, banco, { detectar: () => ({ semTestes: true }) });
  await novo.m.esteira.recuperar(); await novo.m.esteira.tique(); await ate(() => novo.dev.length === 1);
  assert.equal(novo.dev[0].o.texto.split("já terminou?").length, 2);
  novo.dev[0].o.aoEvento({ tipo: "texto", texto: "Quase." });
  await ate(async () => (await respondidas(banco, card.numero)).length === 1);
  // Reinicia de novo, agora com ela respondida.
  const outro = comDevAberto(t, banco, { detectar: () => ({ semTestes: true }) });
  await outro.m.esteira.recuperar(); await outro.m.esteira.tique(); await ate(() => outro.dev.length === 1);
  assert.doesNotMatch(outro.dev[0].o.texto, /já terminou\?/);
  outro.dev[0].fechar(fim("Pronto.")); await outro.m.esteira.ocioso(); await rodada(outro.m);
  assert.equal(outro.dev.length, 1);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  for (const x of [dev[0], novo.dev[0]]) x.fechar(fim("tarde"));
  await m.esteira.ocioso(); await novo.m.esteira.ocioso();
});

test("painel reinicia depois da resposta e antes de o pedido acabar: o Dev volta sabendo que já respondeu", { skip: semBanco }, async (t) => {
  const { banco, m, card } = await prontaCom(t, { dev: async (o, n) => { if (n === 1) return PADRAO.dev(); o.aoEvento({ tipo: "texto", texto: "Entendi, vou trocar." }); await nunca(); } });
  await m.esteira.mensagem({ numero: card.numero, texto: "troca para azul" });
  await m.esteira.tique(); await ate(async () => (await respondidas(banco, card.numero)).length === 1);
  const novo = montar(t, banco, { detectar: () => ({ semTestes: true }) });
  await novo.esteira.recuperar(); await rodada(novo);
  const [c] = novo.chamadas;
  assert.match(c.texto, /- troca para azul/); assert.match(c.texto, /já respondeu/); assert.doesNotMatch(c.texto, /Comece respondendo/);
  await m.esteira.cancelar(card.numero).catch(() => {}); await m.esteira.ocioso();
});

test("processo que morre antes de falar: o card parado responde a mensagem, sem Retomar, e o Retomar depois segue", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { m, dev } = comDevAberto(t, banco, { rodar: { resposta: () => ({ texto: "Parei porque o processo caiu.", textos: [], erro: null }) } });
  const card = await cardEm(m, banco);
  await m.esteira.tique(); await ate(() => dev.length === 1);
  await m.esteira.mensagem({ numero: card.numero, texto: "e aí?" });
  dev[0].fechar({ texto: "", textos: [], erro: "caiu" });
  await m.esteira.ocioso(); await rodada(m); await rodada(m); await m.esteira.ocioso();
  assert.equal((await lerCard(banco, card.numero)).estado, "travou");
  assert.ok(falasDe(m).includes("Parei porque o processo caiu."));
  assert.equal((await respondidas(banco, card.numero)).length, 1);
  assert.equal((await tipos(banco, card.numero, "retomado")).length, 0);
  await m.esteira.retomar({ numero: card.numero });
  await m.esteira.tique(); await ate(() => dev.length === 2);
  dev[1].fechar(fim("Voltei.")); await m.esteira.ocioso();
});

test("card travado: a pergunta recebe resposta de um agente que vê o card, e não retoma", { skip: semBanco }, async (t) => {
  const { banco, m, dev, card } = await travado(t, (o) => {
    assert.equal(o.etapa, "resposta"); assert.match(o.texto, /No commits between/); assert.match(o.texto, /que erro eh esse/);
    return { texto: "A PR não abriu porque a branch não tem commits novos.", textos: [], erro: null };
  });
  const r = await m.esteira.mensagem({ numero: card.numero, texto: "que erro eh esse" });
  assert.equal(r.reaberta, undefined);
  await m.esteira.ocioso();
  assert.deepEqual(falasDe(m), ["A PR não abriu porque a branch não tem commits novos."]);
  assert.equal((await lerCard(banco, card.numero)).estado, "travou");
  assert.equal((await tipos(banco, card.numero, "retomado")).length, 0);
  assert.equal(dev.length, 0);
  assert.equal((await respondidas(banco, card.numero)).length, 1);
  assert.deepEqual(await linhas(banco, card.numero), []);
});

test("card travado: duas perguntas seguidas, duas respostas, nenhum Retomar", { skip: semBanco }, async (t) => {
  const { banco, m, card } = await travado(t, () => ({ texto: "Resposta.", textos: [], erro: null }));
  await m.esteira.mensagem({ numero: card.numero, texto: "que erro eh esse" });
  await m.esteira.mensagem({ numero: card.numero, texto: "que erro eh esse" });
  await m.esteira.ocioso();
  assert.equal(falasDe(m).length >= 1, true);
  assert.equal((await pendentes(await eventos(banco, card.numero))).length, 0);
  assert.equal((await tipos(banco, card.numero, "retomado")).length, 0);
});

test("card travado: o agente que ouve 'pode continuar' retoma o card", { skip: semBanco }, async (t) => {
  const { banco, m, dev, card } = await travado(t, () => ({ texto: "Certo, tento de novo.\n[[RETOMAR]]", textos: [], erro: null }));
  await m.esteira.mensagem({ numero: card.numero, texto: "pode continuar" });
  await m.esteira.ocioso();
  assert.deepEqual(falasDe(m).filter((x) => /tento de novo/.test(x)), ["Certo, tento de novo."]);
  assert.equal((await tipos(banco, card.numero, "retomado")).length, 1);
  await m.esteira.tique(); await ate(() => dev.length === 1);
  dev[0].fechar(fim("Voltei.")); await m.esteira.ocioso();
});

test("card travado: o agente falhou, a resposta fixa traz o motivo e a mensagem fica respondida", { skip: semBanco }, async (t) => {
  const { banco, m, card } = await travado(t, () => { throw new Error("limite"); });
  await m.esteira.mensagem({ numero: card.numero, texto: "que erro eh esse" });
  await m.esteira.ocioso();
  assert.match(falasDe(m)[0], /No commits between/);
  assert.equal((await respondidas(banco, card.numero)).length, 1);
  assert.equal((await tipos(banco, card.numero, "retomado")).length, 0);
});

test("mensagem pendente com o plano esperando aprovação: diz o que falta, e o Dev responde depois do sim", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardEm(m, banco, { estado: "spec-para-aprovar", etapa: "aprovacao" });
  await evento(banco, card.numero, "mensagem", { id: "m1", texto: "vai demorar?", entregue: false });
  await rodada(m); await rodada(m);
  assert.deepEqual(await linhas(banco, card.numero), ["Li. Aprove o plano ou peça uma mudança e eu te respondo."]);
  await m.esteira.aprovar(card.numero); await rodada(m);
  assert.match(m.chamadas[0].texto, /- vai demorar\?/);
  assert.deepEqual(await respondidas(banco, card.numero), ["m1"]);
});

test("card cancelado com mensagem pendente não reabre; mensagem antiga sem id também não", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { m, dev } = comDevAberto(t, banco);
  const card = await cardEm(m, banco);
  await m.esteira.tique(); await ate(() => dev.length === 1);
  await m.esteira.mensagem({ numero: card.numero, texto: "oi" });
  await m.esteira.cancelar(card.numero);
  dev[0].o.aoEvento(fimDePasso); dev[0].o.aoEvento({ tipo: "texto", texto: "Oi." });
  await m.esteira.ocioso();
  const velho = await cardEm(m, banco, { estado: "pr-pronta", pr: PR });
  await evento(banco, velho.numero, "mensagem", { texto: "antiga" });
  await rodada(m); await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).estado, "cancelado"); assert.equal((await lerCard(banco, velho.numero)).estado, "pr-pronta");
  assert.equal(dev.length, 1);
  assert.deepEqual(await respondidas(banco, card.numero), []); assert.ok(!falasDe(m).includes("Oi."));
});

test("mensagem enquanto vai para a main: entra, e um agente responde já; o card concluído não reabre", { skip: semBanco }, async (t) => {
  let soltar, vez = 0; const espera = new Promise((r) => { soltar = r; });
  const { banco, m, card } = await prontaCom(t, {}, { mandarNaPadrao: async () => { await espera; return { main: "main", commit: "abc1234" }; }, commitarCard: async () => ({ mudou: vez++ === 0 }) });
  const indo = m.esteira.mandarNaMain(card.numero);
  await ate(() => m.esteira.fase(card.numero)?.nome === "main");
  assert.deepEqual(await m.esteira.mensagem({ numero: card.numero, texto: "já foi?" }), { entregue: false, respondendo: true });
  await ate(async () => (await respondidas(banco, card.numero)).length === 1);
  assert.match(m.chamadas.at(-1).texto, /servidor está mandando para a main/);
  assert.equal((await linhas(banco, card.numero)).some((l) => l.startsWith("Li.")), false, "a resposta vem já, sem a linha");
  await rodada(m);
  assert.deepEqual(m.chamadas.map((c) => c.etapa), ["dev", "resposta"], "nenhuma etapa abre enquanto vai para a main");
  soltar(); assert.equal((await indo).estado, "feito");
  await rodada(m);
  assert.equal(m.chamadas.length, 2, "respondida: o card concluído não reabre"); assert.equal((await lerCard(banco, card.numero)).estado, "feito");
  assert.equal((await respondidas(banco, card.numero)).length, 1);
});

test("Dev que nunca fala nada: a esteira tenta duas vezes, diz que não conseguiu e para", { skip: semBanco }, async (t) => {
  let vez = 0;
  const { banco, m, card } = await prontaCom(t, { dev: (o, n) => (n === 1 ? PADRAO.dev() : semFalar()) }, { commitarCard: async () => ({ mudou: vez++ === 0 }) });
  await m.esteira.mensagem({ numero: card.numero, texto: "oi?" });
  for (let i = 0; i < 5; i++) await rodada(m);
  assert.equal(m.chamadas.length, 3);
  assert.equal((await linhas(banco, card.numero)).at(-1), "Não consegui responder a sua mensagem. Escreva de novo, por favor.");
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("resposta que não entrou na conversa não conta: a próxima fala responde", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let falhar = false; const falas = [];
  const { m, dev } = comDevAberto(t, banco, { conversas: { registrar: async (p, c) => { if (falhar) { falhar = false; throw new Error("banco fora"); } falas.push(c.mensagens[0].texto); return { id: c.id }; } } });
  const card = await cardEm(m, banco);
  await m.esteira.tique(); await ate(() => dev.length === 1);
  await m.esteira.mensagem({ numero: card.numero, texto: "oi" });
  falhar = true;
  dev[0].o.aoEvento(fimDePasso); dev[0].o.aoEvento({ tipo: "texto", texto: "Oi, um." });
  await ate(() => !falhar);
  dev[0].fechar(fim("Oi, dois.")); await m.esteira.ocioso();
  assert.ok(falas.includes("Oi, dois.")); assert.equal((await respondidas(banco, card.numero)).length, 1);
});

// Um `claude` de mentira que lê como o de verdade: a mensagem do meio entra no fim de um passo ou no turno seguinte, e ele responde a
// cada uma uma vez. As mensagens caem em horas sorteadas, em todas as fases: a conversa tem que ter uma resposta para cada.
test("mensagens em qualquer hora: cada uma tem uma resposta na conversa, e só uma", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const sorteio = (semente) => () => { semente = (semente * 1103515245 + 12345) % 2147483648; return semente / 2147483648; };
  const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const semente of [1, 2, 3, 4, 5, 6]) {
    const acaso = sorteio(semente), pausa = () => dorme(acaso() * 25);
    const perguntas = (txt) => [...new Set(txt.match(/pergunta \d+\?/g) ?? [])];
    const claude = async (o) => {
      await pausa(); // o worktree sendo preparado
      // O que já teve resposta entre as etapas vem no pedido só como contexto: o agente não repete.
      let fila = [], fechada = false, textos = [], resposta = perguntas(o.texto.replace(/\[Painel: entre a etapa anterior e esta[^\]]*\][\s\S]*?(?=\n\n|$)/, ""));
      const fala = (extra) => (resposta.length ? `Resposta: ${resposta.join(" ")}` : extra);
      o.aoControle({ enviar: (x) => { if (fechada) return false; fila.push(x); return true; }, interromper: () => {} });
      const le = () => { resposta = fila.splice(0).flatMap(perguntas); };
      for (let turnos = 0; ; turnos++) {
        for (let i = 0; i < 2; i++) {
          const dita = fala("Sigo."); o.aoEvento({ tipo: "texto", texto: dita }); textos.push(dita);
          resposta = []; o.aoEvento({ tipo: "passo", fase: "inicio", id: `${i}` }); await pausa(); le(); o.aoEvento(fimDePasso);
        }
        const ultima = fala(`Fim ${turnos}.`); textos.push(ultima); resposta = []; await pausa();
        fechada = !fila.length;
        o.aoEvento({ tipo: "turno", texto: ultima });
        if (fechada) break;
        le();
      }
      if (o.etapa === "qa") escrever(o, "qa.md", QA());
      if (o.etapa === "review") escrever(o, "review.md", REVIEW());
      await pausa(); // o processo ainda fechando
      return { texto: textos.at(-1), textos, erro: null };
    };
    let vez = 0;
    const m = montar(t, banco, { etapas: TUDO, rodar: { dev: claude, qa: claude, review: claude,
      // O turno que responde entre as etapas, ou com o servidor numa fase: também conta como resposta.
      resposta: async (o) => { await pausa(); return fim(`Resposta: ${perguntas(o.texto).join(" ")}`); } },
      checagem: { rodarChecagem: async () => { await pausa(); return { ok: true, saida: "", assinatura: "" }; } },
      ciclo: { commitarCard: async () => { await pausa(); return { mudou: vez++ === 0 }; }, entregarCard: async () => { await pausa(); return { pr: PR }; } } });
    const card = await cardEm(m, banco);
    const relogio = setInterval(() => { m.esteira.tique(); }, 15);
    const total = 12;
    try {
      for (let i = 1; i <= total; i++) { await dorme(acaso() * 60); await m.esteira.mensagem({ numero: card.numero, texto: `pergunta ${i}?`, agora: false }); }
      await ate(async () => (await lerCard(banco, card.numero)).estado === "pr-pronta" && !pendentes(await eventos(banco, card.numero)).length, 15_000);
    } finally { clearInterval(relogio); }
    await m.esteira.ocioso();
    const ditas = falasDe(m).filter((x) => x.startsWith("Resposta:")).flatMap(perguntas);
    assert.deepEqual(ditas.toSorted(), Array.from({ length: total }, (_, i) => `pergunta ${i + 1}?`).toSorted(), `semente ${semente}`);
    assert.equal((await tipos(banco, card.numero, "respondida")).some((e) => e.dados.desistiu), false);
  }
});

test("fala de andamento: a primeira na hora, a seguinte só 2 min depois, a comprida não, a resposta fura a espera e a final já dita não repete", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let relogio = 1_000_000;
  const { m, dev } = comDevAberto(t, banco, { agora: () => relogio });
  const card = await cardEm(m, banco);
  await m.esteira.tique(); await ate(() => dev.length === 1);
  const diz = (texto) => dev[0].o.aoEvento({ tipo: "texto", texto });
  diz("Vou mudar a cor do botão.");
  relogio += 119_000; diz("Segurada.");
  await m.esteira.mensagem({ numero: card.numero, texto: "oi" });
  dev[0].o.aoEvento(fimDePasso); diz("Oi! Já volto ao botão.");
  relogio += 60_000; diz("Ainda segurada: a resposta também conta.");
  relogio += 61_000; diz("x".repeat(401)); diz("O botão mudou.");
  relogio += 121_000; diz("O botão mudou."); diz("Tudo pronto.");
  dev[0].fechar({ texto: "Tudo pronto.\nCommit: Change the button", textos: ["Tudo pronto.\nCommit: Change the button"], erro: null });
  await m.esteira.ocioso();
  assert.deepEqual(falasDe(m), ["Vou mudar a cor do botão.", "Oi! Já volto ao botão.", "O botão mudou.", "Tudo pronto."]);
  assert.equal((await respondidas(banco, card.numero)).length, 1);
  // A fala que não responde ninguém vai marcada como andamento (o chat a põe no bloco de trabalho); a resposta, não.
  const marca = (texto) => m.regs.map(([, c]) => c.mensagens[0]).find((x) => x.texto === texto)?.andamento === true;
  assert.deepEqual(["Vou mudar a cor do botão.", "Oi! Já volto ao botão.", "O botão mudou."].map(marca), [true, false, true]);
});

test("fala de andamento: no Grill nada sai no meio; a final de um turno seguido de outro sai sempre", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let grill;
  const g = montar(t, banco, { rodar: { grill: async (o) => { grill = aberto(o); grill.abrir(); await nunca(); } } });
  const card = await g.esteira.criarCard(PEDIDO);
  await ate(() => grill);
  grill.o.aoEvento({ tipo: "texto", texto: "Vou olhar o código." });
  await g.esteira.cancelar(card.numero); await g.esteira.ocioso();
  assert.deepEqual(falasDe(g), []);
  const { m, dev } = comDevAberto(t, banco);
  const outro = await cardEm(m, banco);
  await m.esteira.tique(); await ate(() => dev.length === 1);
  dev[0].o.aoEvento({ tipo: "texto", texto: "Começando." });
  await m.esteira.mensagem({ numero: outro.numero, texto: "e aí?" });
  dev[0].o.aoEvento({ tipo: "turno", texto: "Mudei a tela." });
  dev[0].o.aoEvento({ tipo: "turno", texto: "Está tudo certo." });
  dev[0].fechar({ texto: "Está tudo certo.", textos: ["Mudei a tela.", "Está tudo certo."], erro: null });
  await m.esteira.ocioso();
  assert.deepEqual(falasDe(m), ["Começando.", "Mudei a tela.", "Está tudo certo."]);
});

test("pergunta com a PR pronta: o pedido é curto e diz onde o card está; o deploy vem do leitor", { skip: semBanco }, async (t) => {
  let vez = 0;
  const { banco, m, card } = await prontaCom(t, { dev: (o, n) => fim(`resposta ${n}`) }, { commitarCard: async () => ({ mudou: vez++ === 0 }) });
  assert.match(m.chamadas[0].texto, /^\/implement\n[\s\S]*Situação agora[\s\S]*ainda não tem PR/);
  await m.esteira.mensagem({ numero: card.numero, texto: "deployou?" });
  await rodada(m);
  assert.doesNotMatch(m.chamadas[1].texto, /\/implement|tdd|Leia/);
  assert.match(m.chamadas[1].texto, /PR aberta desde \d\d:\d\d: https:\/\/github\.com/); assert.match(m.chamadas[1].texto, /- deployou\?/);
  const pedidos = [];
  const com = montar(t, banco, { detectar: () => ({ semTestes: true }), deploy: { repo: async () => "gustavocardoso/x", situacao: async (c) => { pedidos.push(c); return { fase: "subindo" }; } } });
  await evento(banco, card.numero, "entrou", { commit: "c0ffee", repo: "gustavocardoso/x", por: "pr" });
  await com.esteira.mensagem({ numero: card.numero, texto: "e agora?" });
  await rodada(com);
  assert.deepEqual([...new Set(pedidos)], ["c0ffee"]); assert.match(com.chamadas[0].texto, /subindo agora/);
});

test("\"publica agora\" com o commit segurando: pedido curto, que aponta o botão Publicar agora e não manda publicar", { skip: semBanco }, async (t) => {
  const { banco, card } = await prontaCom(t, { dev: (o, n) => fim(`resposta ${n}`) });
  const sobeAs = new Date(Date.now() + 5 * 60_000);
  const com = montar(t, banco, { detectar: () => ({ semTestes: true }), deploy: { repo: async () => "gustavocardoso/x", situacao: async () => ({ fase: "segurando", sobeAs, sha: "c0ffee" }) } });
  await evento(banco, card.numero, "entrou", { commit: "c0ffee", repo: "gustavocardoso/x", por: "pr" });
  await com.esteira.mensagem({ numero: card.numero, texto: "publica agora" });
  await rodada(com);
  const texto = com.chamadas[0].texto;
  assert.doesNotMatch(texto, /\/implement|tdd|Leia/);
  assert.match(texto, /- publica agora/);
  assert.match(texto, /botão "Publicar agora" no card/);
  assert.match(texto, /não publica, não mexe no deploy e não muda código/);
});

// Pergunta feita no meio do Dev.
const COR = { question: "Qual cor?", options: [{ label: "Azul (recomendado)" }, { label: "Verde" }] };
const SEM_PREFERIDA = { question: "Qual usuário?", options: [{ label: "admin" }, { label: "teste" }] };
// Dev que pergunta e conta o que ouviu em `ouvidas`.
function devQuePergunta(t, banco, perguntas = [COR], extra = {}) {
  const ouvidas = [], avisados = [];
  const m = montar(t, banco, { agora: () => Date.parse("2026-12-13T15:00:00Z"), avisos: { depois: async () => ({ enviado: true }), dizer: async (...a) => { avisados.push(a); return { enviado: true }; } },
    ...extra, rodar: { dev: async (o, n) => { if (n > 1) return fim("Segui."); ouvidas.push(await o.aoPergunta({ id: "q1", perguntas })); return fim("Feito."); }, ...extra.rodar } });
  return { m, ouvidas, avisados };
}
const perguntou = async (m, banco, campos) => {
  const card = await cardEm(m, banco, campos);
  await m.esteira.tique(); await ate(() => m.esteira.perguntaAberta(card.numero).length === 1);
  await ate(async () => (await tipos(banco, card.numero, "pergunta")).length === 1);
  return card;
};

test("recomendadas: uma marcada em cada pergunta; nenhuma, duas ou lista vazia não valem", () => {
  const p = (question, ...labels) => ({ question, options: labels.map((label) => ({ label })) });
  assert.deepEqual(recomendadas([COR, p("Fonte?", "Arial", "Inter (Recommended)")]), { "Qual cor?": "Azul (recomendado)", "Fonte?": "Inter (Recommended)" });
  for (const lista of [[], null, [SEM_PREFERIDA], [COR, SEM_PREFERIDA], [p("X?", "a (recomendado)", "b (recomendada)")], [{ question: "Y?" }]]) assert.equal(recomendadas(lista), null);
});

test("pergunta do Dev: grava o prazo, avisa no Telegram na hora, e a resposta do dono chega ao processo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { m, ouvidas, avisados } = devQuePergunta(t, banco);
  const card = await perguntou(m, banco);
  const [p] = await tipos(banco, card.numero, "pergunta");
  assert.equal(p.dados.expiraEm, "2026-12-13T15:30:00.000Z");
  assert.deepEqual(avisados, [["Pergunta: Botão de exportar: Qual cor?", card.conversa]]);
  assert.deepEqual(await m.esteira.responder({ numero: card.numero, id: "q1", respostas: { "Qual cor?": "Verde" } }), { entregue: true });
  await m.esteira.ocioso();
  assert.deepEqual(ouvidas, [{ answers: { "Qual cor?": "Verde" } }]);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("pergunta do Dev no prazo: com recomendada ele segue com ela e diz; a resposta atrasada do dono vira mensagem", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let segurar; const espera = new Promise((r) => { segurar = r; });
  // A resposta atrasada chega com o servidor testando: um agente responde já e, por ser trabalho, ela fica para o Dev ([[PEDIDO]]).
  const { m, ouvidas } = devQuePergunta(t, banco, [COR], { checagem: { rodarChecagem: async () => { await espera; return { ok: true, saida: "", assinatura: "" }; } },
    rodar: { resposta: () => fim("Anotei o verde: troco logo depois dos testes.\n[[PEDIDO]]") } });
  const card = await perguntou(m, banco);
  m.timers[0].fn();
  await ate(() => falasDe(m).some((x) => /Não tive resposta/.test(x)));
  assert.deepEqual(ouvidas, [{ answers: { "Qual cor?": "Azul (recomendado)" } }]);
  assert.ok(falasDe(m).includes("Qual cor?")); assert.ok(falasDe(m).includes("Não tive resposta em 30 minutos. Segui com: Azul."));
  await ate(() => m.esteira.fase(card.numero)?.nome === "testes");
  // O mesmo que ele já fez não precisa de resposta nova; outra coisa entra como mensagem.
  assert.deepEqual(await m.esteira.responder({ numero: card.numero, id: "q1", respostas: { "Qual cor?": "Azul (recomendado)" } }), { entregue: true });
  assert.equal((await gravadas(banco, card.numero)).length, 0);
  assert.deepEqual(await m.esteira.responder({ numero: card.numero, id: "q1", respostas: { "Qual cor?": "Verde" } }), { entregue: false, respondendo: true });
  assert.deepEqual((await gravadas(banco, card.numero)).map((x) => x.texto), ["Sobre \"Qual cor?\": Verde"]);
  await ate(() => falasDe(m).includes("Anotei o verde: troco logo depois dos testes."));
  segurar(); await m.esteira.ocioso(); await rodada(m);
  assert.match(m.chamadas.filter((c) => c.etapa === "dev")[1].texto, /- Sobre "Qual cor\?": Verde/);
  assert.equal((await respondidas(banco, card.numero)).length, 1);
});

test("pergunta do Dev no prazo: sem recomendada, ou com duas, o card trava como antes", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (const p of [SEM_PREFERIDA, { question: "X?", options: [{ label: "a (recomendado)" }, { label: "b (Recommended)" }] }]) {
    const { m, ouvidas } = devQuePergunta(t, banco, [p]);
    const card = await perguntou(m, banco);
    m.timers[0].fn();
    assert.equal(m.esteira.vivo(card.numero), false);
    await m.esteira.ocioso();
    const c = await lerCard(banco, card.numero);
    assert.equal(c.estado, "travou"); assert.equal(c.motivo, PERGUNTA_EXPIROU); assert.deepEqual(ouvidas.filter(Boolean), []);
  }
});

test("dono e prazo ao mesmo tempo: vale a primeira resposta, e o processo recebe uma só", { skip: semBanco }, async (t) => {
  for (const donoAntes of [true, false]) {
    // Um banco por volta. Quem grava primeiro é uma corrida (o dono lê o card antes de gravar; o prazo grava direto), e quando
    // o prazo ganha a fala do dono fica como mensagem no card. Num banco só, a esteira da volta seguinte reabria esse card para
    // responder e ele tomava a vaga do card novo, cuja pergunta nunca abria.
    const banco = await bancoDeTeste(t, { migrado: true });
    const { m, ouvidas } = devQuePergunta(t, banco);
    const card = await perguntou(m, banco);
    const dono = () => m.esteira.responder({ numero: card.numero, id: "q1", respostas: { "Qual cor?": "Verde" } });
    let r;
    if (donoAntes) { r = dono(); m.timers[0].fn(); } else { m.timers[0].fn(); r = dono(); }
    await r; await m.esteira.ocioso();
    assert.equal(ouvidas.length, 1);
    const [gravada, ...mais] = await tipos(banco, card.numero, "resposta");
    assert.equal(mais.length, 0); assert.deepEqual(ouvidas[0].answers, gravada.dados.respostas);
    // Perdeu o dono: o que ele disse virou mensagem, não sumiu.
    assert.equal((await gravadas(banco, card.numero)).length, gravada.dados.automatica ? 1 : 0);
    assert.equal(falasDe(m).some((x) => /Não tive resposta/.test(x)), gravada.dados.automatica === true);
  }
});

test("painel reinicia com a pergunta aberta: dentro do prazo ele pergunta de novo; vencido, segue com a recomendada", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (const venceu of [false, true]) {
    const { m } = devQuePergunta(t, banco);
    const card = await perguntou(m, banco);
    const novo = montar(t, banco, { detectar: () => ({ semTestes: true }), agora: () => Date.parse(venceu ? "2026-12-13T15:31:00Z" : "2026-12-13T15:10:00Z") });
    await novo.esteira.recuperar(); await rodada(novo);
    const { texto } = novo.chamadas[0];
    assert.equal(novo.chamadas[0].primeira, false);
    if (venceu) {
      assert.match(texto, /O dono não respondeu[^\n]*"Qual cor\?":"Azul \(recomendado\)"/);
      assert.ok(falasDe(novo).includes("Não tive resposta em 30 minutos. Segui com: Azul."));
      assert.equal((await tipos(banco, card.numero, "resposta"))[0].dados.automatica, true);
    } else {
      assert.match(texto, /Pergunte de novo[^\n]*Qual cor\?/); assert.equal((await tipos(banco, card.numero, "resposta")).length, 0);
    }
    m.timers[0].vivo = false; await m.esteira.cancelar(card.numero).catch(() => {}); await m.esteira.ocioso();
  }
});

test("painel reinicia e o dono responde antes de a etapa voltar: a resposta vai no pedido", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { m } = devQuePergunta(t, banco);
  const card = await perguntou(m, banco);
  const novo = montar(t, banco, { detectar: () => ({ semTestes: true }) });
  await novo.esteira.recuperar();
  await novo.esteira.responder({ numero: card.numero, id: "q1", respostas: { "Qual cor?": "Verde" } });
  await rodada(novo);
  assert.match(novo.chamadas[0].texto, /O dono respondeu[^\n]*"Qual cor\?":"Verde"/); assert.doesNotMatch(novo.chamadas[0].texto, /Pergunte de novo/);
  await m.esteira.cancelar(card.numero).catch(() => {}); await m.esteira.ocioso();
});

test("mensagem com a pergunta do Dev aberta: a linha pede a resposta, e ele fala depois dela", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { dev: async (o) => { o.aoControle({ enviar: () => true, interromper: () => {} }); await o.aoPergunta({ id: "q1", perguntas: [COR] }); o.aoEvento(fimDePasso); o.aoEvento({ tipo: "texto", texto: "Azul, então." }); return fim("Feito."); } } });
  const card = await perguntou(m, banco);
  await m.esteira.mensagem({ numero: card.numero, texto: "tanto faz" });
  assert.deepEqual(await linhas(banco, card.numero), ["Li. Responda a pergunta acima e já te respondo."]);
  await m.esteira.responder({ numero: card.numero, id: "q1", respostas: { "Qual cor?": "Verde" } });
  await m.esteira.ocioso();
  assert.equal((await respondidas(banco, card.numero)).length, 1); assert.ok(falasDe(m).includes("Azul, então."));
});

test("gasto: cada processo com dado grava um evento gasto, inclusive o que falha; sem dado, nada", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const g = (n) => ({ entrada: n, cacheLido: 10 * n, cacheEscrito: 100 * n, saida: 1000 * n });
  const m = montar(t, banco, { etapas: TUDO, rodar: {
    dev: () => ({ texto: "feito\nCommit: Add CSV export", textos: ["feito\nCommit: Add CSV export"], erro: null, gasto: g(1) }),
    qa: (o) => { writeFileSync(join(o.extraDirs[0], "qa.md"), QA()); return { texto: "ok", textos: ["ok"], erro: null, gasto: null }; },
    review: () => { throw Object.assign(new Error("o Claude Code ficou 30 min sem responder"), { gasto: g(3) }); },
  } });
  const card = await cardEm(m, banco);
  await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).estado, "travou");
  const gastos = (await tipos(banco, card.numero, "gasto")).map((e) => e.dados);
  assert.deepEqual(gastos.map(({ ms, ...resto }) => resto), [{ etapa: "dev", ...g(1) }, { etapa: "review", ...g(3) }]);
  for (const { ms } of gastos) assert.ok(Number.isInteger(ms) && ms >= 0, String(ms));
});

const QA_PENDENTE = { criterios: [{ numero: 1, passou: true, pendente: false, titulo: "a", evidencia: "e", prints: [] }, { numero: 2, passou: true, pendente: true, titulo: "Bot responde", evidencia: "conferir no Telegram", prints: [] }] };
test("merge com critério pendente do QA: o card fica em conferir até o dono marcar Conferido", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { ciclo: { estadoDaPR: async () => "mergeada", mandarNaPadrao: async () => ({ main: "main", commit: "abc1234" }) } });
  const a = await cardEm(m, banco, { estado: "pr-pronta", pr: PR });
  await evento(banco, a.numero, "qa", QA_PENDENTE);
  await m.esteira.vigiarFechadas(Date.now());
  const c = await lerCard(banco, a.numero);
  assert.equal(c.estado, "conferir");
  assert.equal(c.motivo, "Falta conferir no ar: C2.");
  await assert.rejects(m.esteira.conferido(999999), (e) => e.status === 404);
  const f = await m.esteira.conferido(a.numero);
  assert.equal(f.estado, "feito");
  assert.ok((await eventos(banco, a.numero)).some((e) => e.tipo === "conferido"));
  await assert.rejects(m.esteira.conferido(a.numero), (e) => e.status === 409);
  const b = await cardEm(m, banco, { estado: "pr-pronta", pr: PR });
  await evento(banco, b.numero, "qa", QA_PENDENTE);
  assert.equal((await m.esteira.mandarNaMain(b.numero)).estado, "conferir");
  const sem = await cardEm(m, banco, { estado: "pr-pronta", pr: PR });
  await evento(banco, sem.numero, "qa", { criterios: [QA_PENDENTE.criterios[0]] });
  assert.equal((await m.esteira.mandarNaMain(sem.numero)).estado, "feito");
  await m.esteira.ocioso();
});

test("limite da conta no meio do Dev: o trabalho vira commit WIP e o evento wip guarda o hash", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { dev: () => { throw Object.assign(new Error("limite"), { limite: { tipo: "five_hour", voltaEm: Date.now() + 3_600_000 } }); } } });
  const card = await cardEm(m, banco);
  await rodada(m);
  assert.deepEqual(m.wips, [{ conversa: card.conversa, titulo: card.titulo }]);
  assert.equal((await lerCard(banco, card.numero)).estado, "na-fila");
  assert.deepEqual((await eventos(banco, card.numero)).filter((e) => e.tipo === "wip").map((e) => e.dados), [{ etapa: "dev", commit: "abc1234" }]);
});
test("limite fora do Dev (QA): nenhum WIP", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: { qa: true, review: false }, rodar: { qa: () => { throw Object.assign(new Error("limite"), { limite: { tipo: "five_hour", voltaEm: Date.now() + 3_600_000 } }); } } });
  await cardEm(m, banco, { etapa: "qa" });
  await rodada(m);
  assert.equal(m.wips.length, 0);
});

test("QA depois de conflito: só olha o que mudou desde o último QA aprovado", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let commits = 0;
  const m = montar(t, banco, { etapas: TUDO, rodar: { qa: (o) => escrever(o, "qa.md", QA({ 1: "pass", 2: "pass" })), dev: (o, n) => { if (n > 1) m.git.cabeca = `depois${n}`; } }, ciclo: {
    naBranch: async () => true,
    mandarNaPadrao: async () => ({ erro: "conflito", conflito: true }),
    trazerPadrao: async () => ({ conflitos: ["site/tela.css"] }),
    commitarCard: async () => (++commits === 2 ? { mudou: false, conflitos: ["site/tela.css"] } : { mudou: true }),
  } });
  const card = await cardEm(m, banco, {}, { spec: SPEC2 });
  await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  await m.esteira.mandarNaMain(card.numero);
  for (let i = 0; i < 6; i++) await rodada(m);
  const qas = m.chamadas.filter((x) => x.etapa === "qa").map((x) => x.texto);
  assert.ok(qas.length >= 2, `rodadas do QA: ${qas.length} (${m.chamadas.map((x) => x.etapa)})`);
  assert.doesNotMatch(qas.at(-1), /Verifique cada critério/);
  assert.match(qas.at(-1), /git diff c0ffee\.\.HEAD/);
});

test("QA e Review gravam o evento barrou: barrou, quantos critérios e quantos achados", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: TUDO, rodar: DUAS_RODADAS() });
  const card = await cardEm(m, banco, {}, { spec: SPEC2 });
  await ATE_O_FIM(m);
  const barrou = (await tipos(banco, card.numero, "barrou")).map((e) => e.dados);
  assert.deepEqual(barrou, [
    { etapa: "review", barrou: true, achados: 1 }, { etapa: "review", barrou: false, achados: 0 }, { etapa: "qa", barrou: true, criterios: 2 },
    { etapa: "review", barrou: false, achados: 0 }, { etapa: "qa", barrou: false, criterios: 2 },
  ]);
});

test("conferir: aviso ao dono com o motivo, evento conferir (não feito), e mensagem do dono reabre como num card feito", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const ditos = [];
  const avisos = { dizer: async (texto, conversa) => { ditos.push([texto, conversa]); return { enviado: true }; }, depois: async () => ({ enviado: false }) };
  let mudou = false;
  const m = montar(t, banco, { avisos, rodar: { dev: (o, n) => ({ texto: `resposta ${n}`, textos: [`resposta ${n}`], erro: null }) }, ciclo: { estadoDaPR: async () => "mergeada", commitarCard: async () => ({ mudou }) } });
  const card = await cardEm(m, banco, { estado: "pr-pronta", pr: PR });
  await evento(banco, card.numero, "qa", QA_PENDENTE);
  await m.esteira.vigiarFechadas(Date.now());
  await m.esteira.ocioso();
  assert.equal((await lerCard(banco, card.numero)).estado, "conferir");
  assert.equal(ditos.length, 1);
  assert.match(ditos[0][0], /Falta conferir no ar: C2\./); assert.equal(ditos[0][1], card.conversa);
  const evs = (await eventos(banco, card.numero)).map((e) => e.tipo);
  assert.ok(evs.includes("conferir")); assert.ok(!evs.includes("feito"));
  assert.deepEqual(await m.esteira.mensagem({ numero: card.numero, texto: "o bot não responde" }), { entregue: false, reaberta: true });
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "conferir", "só respondeu: volta a conferir");
  assert.equal(c.motivo, "Falta conferir no ar: C2.");
  assert.match(m.chamadas.at(-1).texto, /já está na main; o que você mudar agora vai numa PR nova/);
  await m.esteira.ocioso();
});

test("WIP no limite e retomada sem edição nova: o card da resposta ao dono passa pela checagem, não volta direto a pr-pronta", { skip: semBanco }, async (t) => {
  let commits = 0; // a primeira entrega mudou o código; a resposta ao dono, não
  const { banco, m, card } = await prontaCom(t, { dev: (o, n) => {
    if (n === 2) throw Object.assign(new Error("limite"), { limite: { tipo: "five_hour", voltaEm: Date.now() - 1000 } });
    return n === 1 ? PADRAO.dev() : { texto: "ok", textos: ["ok"], erro: null };
  } }, { commitarCard: async () => ({ mudou: commits++ === 0 }) });
  const checagensAntes = m.checagens.length;
  await m.esteira.mensagem({ numero: card.numero, texto: "muda a cor" });
  await rodada(m);
  assert.equal(m.wips.length, 1);
  assert.equal((await lerCard(banco, card.numero)).estado, "na-fila");
  await m.esteira.tique(Date.now() + 5000); await m.esteira.ocioso();
  assert.equal(m.checagens.length, checagensAntes + 1, "o WIP não pula a checagem");
  assert.ok((await tipos(banco, card.numero, "mudou")).length >= 1);
});

test("reinício no meio do Dev: o recuperar salva o WIP antes de retomar", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const { card } = await noMeio(m, banco, { estado: "fazendo" });
  await m.esteira.recuperar();
  assert.deepEqual(m.wips, [{ conversa: card.conversa, titulo: card.titulo }]);
  assert.deepEqual((await tipos(banco, card.numero, "wip")).map((e) => e.dados), [{ etapa: "dev", commit: "abc1234" }]);
});

test("cancelar não salva WIP", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const { card } = await noMeio(m, banco, { estado: "fazendo" });
  await m.esteira.cancelar(card.numero);
  assert.equal(m.wips.length, 0);
});

test("trocarEsforco: a etapa rodando termina no esforço antigo e a seguinte já usa o novo; o modelo não muda", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let numero = null, trocado = null;
  const m = montar(t, banco, { etapas: TUDO, rodar: { dev: async () => {
    trocado = await m.esteira.trocarEsforco({ numero, esforco: "low", pessoa: "gustavo" });
    return PADRAO.dev();
  } } });
  const card = await cardEm(m, banco, { nivel: "cuidadosa", modelo: "claude-code", esforco: "high" });
  numero = card.numero;
  await rodada(m);
  assert.deepEqual(emOrdem(m.chamadas).map((x) => [x.etapa, x.card.esforco]), [["dev", "high"], ["review", "low"], ["seguranca", "low"], ["qa", "low"]]);
  assert.deepEqual([trocado.esforco, trocado.modelo], ["low", "claude-code"]);
  const linhas = (await tipos(banco, numero, "andamento")).map((e) => e.dados.texto);
  assert.ok(linhas.includes("Esforço trocado para Baixo; vale a partir da próxima etapa."), linhas.join("\n"));
});

test("trocarEsforco: igual não repete a linha; inválido 400; de outra pessoa ou sumido 404; fechado 409", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const { numero } = await cardEm(m, banco, { modelo: "claude-code", esforco: "high", estado: "pr-pronta" });
  assert.equal((await m.esteira.trocarEsforco({ numero, esforco: "max", pessoa: "gustavo" })).esforco, "max");
  assert.equal((await m.esteira.trocarEsforco({ numero, esforco: "max", pessoa: "gustavo" })).esforco, "max");
  assert.equal((await tipos(banco, numero, "andamento")).filter((e) => e.dados.para === "max").length, 1);
  for (const esforco of ["off", "", "máximo", null, undefined, 3]) {
    await assert.rejects(m.esteira.trocarEsforco({ numero, esforco, pessoa: "gustavo" }), (e) => e.status === 400, String(esforco));
  }
  await assert.rejects(m.esteira.trocarEsforco({ numero, esforco: "low", pessoa: "outra" }), (e) => e.status === 404);
  await assert.rejects(m.esteira.trocarEsforco({ numero: 999, esforco: "low", pessoa: "gustavo" }), (e) => e.status === 404);
  await assert.rejects(m.esteira.trocarEsforco({ numero: "x", esforco: "low" }), (e) => e.status === 400);
  for (const estado of ["feito", "conferir", "cancelado"]) {
    await mudar(banco, numero, { estado });
    await assert.rejects(m.esteira.trocarEsforco({ numero, esforco: "low", pessoa: "gustavo" }), (e) => e.status === 409, estado);
  }
  assert.equal((await lerCard(banco, numero)).esforco, "max");
  // DeepSeek no Claude Code: os esforços dele.
  const ds = await cardEm(m, banco, { modelo: "claude-code-deepseek", esforco: "high" });
  assert.equal((await m.esteira.trocarEsforco({ numero: ds.numero, esforco: "xhigh", pessoa: "gustavo" })).esforco, "xhigh");
});

// ---------- agentes iguais (19 dez 2026): o card de ponta a ponta com o rodarEtapa de verdade ----------
// O texto ao vivo (parciais) e a memória entraram no rodarEtapa. Aqui a etapa roda pelo claude-code.mjs e pelo execucao.mjs de
// verdade, com o claude-falso escrevendo o stream (pedaços de texto, fala, pergunta, resultado): o card pergunta, recebe a
// resposta, entrega, e na mensagem seguinte retoma a mesma sessão, como antes. A tela vê o texto ao vivo; a conversa e a
// esteira, não.
const FALSO_CLAUDE = fileURLToPath(new URL("../claude-code/teste/claude-falso.mjs", import.meta.url));
test("card de ponta a ponta com o rodarEtapa de verdade: texto ao vivo na tela, pergunta, entrega e retomada como antes", { skip: semBanco, timeout: 60_000 }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const registro = join(pasta(t, "est-reg-"), "registro.jsonl"), passosDir = pasta(t, "est-passos-"), wt = pasta(t, "est-wt-");
  const linha = (o) => ({ escrever: JSON.stringify(o) });
  const delta = (texto) => linha({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: texto } } });
  const fala = (id, texto) => linha({ type: "assistant", message: { id, content: [{ type: "text", text: texto }] } });
  const fim = (texto) => linha({ type: "result", subtype: "success", is_error: false, result: texto, session_id: "s" });
  const roteiros = [
    [{ esperarStdin: "user" }, delta("Vou ler o spec."), { dormir: 400 }, fala("m1", "Vou ler o spec."),
      linha({ type: "assistant", message: { id: "m2", content: [{ type: "tool_use", id: "t1", name: "AskUserQuestion", input: {} }] } }),
      linha({ type: "control_request", request_id: "q1", request: { subtype: "can_use_tool", tool_name: "AskUserQuestion", input: { questions: [{ question: "CSV ou Excel?", options: [{ label: "CSV" }, { label: "Excel" }] }] } } }),
      { esperarStdin: "control_response" },
      linha({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "CSV" }] } }),
      delta("Pronto"), fala("m3", "Pronto: exporta em CSV.\nCommit: Add CSV export"), fim("Pronto: exporta em CSV.\nCommit: Add CSV export")],
    [{ esperarStdin: "user" }, delta("Troquei"), fala("m4", "Troquei o botão para azul.\nCommit: Make the button blue"), fim("Troquei o botão para azul.\nCommit: Make the button blue")],
  ];
  const estados = new Map();
  const cicloDoClaude = {
    estadoDe: (c) => estados.get(c) ?? null,
    preparar: async ({ conversa, card }) => { const e = estados.get(conversa) ?? { iniciada: false }; e.card = card; estados.set(conversa, e); return { cwd: wt, branch: "card/1", ub: false, primeira: !e.iniciada }; },
    iniciou: (c) => { estados.get(c).iniciada = true; },
    navegador: () => "nenhum",
  };
  let cc = null;
  const m = montar(t, banco, { claudeCode: { rodarEtapa: (o) => cc.rodarEtapa(o) } });
  cc = criarClaudeCode({ raiz: m.raiz, estadoPassos: () => passosDir, login: async () => ({ estado: "logado", dica: "" }), ciclo: cicloDoClaude, binario: process.execPath, binArgs: [FALSO_CLAUDE], env: {}, reposDir: join(m.raiz, "repos"), clonar: async () => {}, segredos: () => [],
    rodar: (o) => rodarReal({ ...o, temSystemdRun: false, env: { ...o.env, FALSO_CLAUDE: JSON.stringify({ registro, roteiro: roteiros.shift() }) } }) });
  const card = await cardEm(m, banco);
  const falas = () => m.regs.flatMap(([, c]) => c.mensagens).filter((x) => x.role === "assistant").map((x) => x.texto);
  await m.esteira.tique();
  // A tela do card lê o texto enquanto ele é escrito (o arquivo de passos da conversa do card).
  await ate(() => lerPassos(passosDir, card.conversa, 0).eventos.some((e) => e.tipo === "parcial" && e.texto === "Vou ler o spec."));
  await ate(() => m.esteira.perguntaAberta(card.numero).length === 1);
  assert.deepEqual(falas(), ["Vou ler o spec."], "a fala entre passos entra uma vez; o texto ao vivo não vira mensagem");
  await m.esteira.responder({ numero: card.numero, id: "q1", respostas: { "CSV ou Excel?": "CSV" } });
  await m.esteira.ocioso();
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  assert.deepEqual(falas().filter((f) => f !== "CSV ou Excel?"), ["Vou ler o spec.", "Pronto: exporta em CSV."], "o relatório do Dev é o de sempre, sem os pedaços");
  assert.equal(m.commits.length, 1); assert.equal(m.entregas.length, 1);
  assert.match(m.commits[0].mensagem ?? JSON.stringify(m.commits[0]), /Add CSV export/);
  // A mensagem do dono com a PR pronta retoma a mesma sessão (--resume) e entrega de novo.
  await m.esteira.mensagem({ numero: card.numero, texto: "troca o botão para azul" });
  await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  assert.equal(falas().at(-1), "Troquei o botão para azul.");
  const execs = readFileSync(registro, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((r) => Array.isArray(r.args) && r.args.includes("-p"));
  assert.equal(execs.length, 2);
  for (const r of execs) assert.ok(r.args.includes("--include-partial-messages"), "as duas rodadas pedem o texto ao vivo");
  // As flags da etapa (decisão 7), as mesmas nas duas rodadas: o card não pode virar chat por engano numa refatoração.
  const valor = (args, flag) => args[args.indexOf(flag) + 1];
  const pastaDoCard = pastaDeTrabalho(m.raiz, card.numero);
  for (const { args } of execs) {
    assert.ok(!args.includes("--restricted"), "a etapa roda sem --restricted");
    assert.equal(valor(args, "--permission-prompt-tool"), "stdio", "as perguntas da etapa vêm pelo stdio");
    assert.equal(valor(args, "--permission-mode"), "manual");
    assert.equal(valor(args, "--input-format"), "stream-json", "stdin aberto para a mensagem no meio da etapa");
    assert.ok(args.includes("--replay-user-messages"), "a etapa pede o eco das lidas, como o chat");
    assert.ok(valor(args, "--tools").split(",").includes("AskUserQuestion"), "a etapa pergunta ao dono");
    assert.ok(args.some((a, i) => a === "--add-dir" && args[i + 1] === pastaDoCard), "a pasta do card vai em --add-dir");
  }
  const sessao = execs[0].args[execs[0].args.indexOf("--session-id") + 1];
  assert.equal(execs[1].args[execs[1].args.indexOf("--resume") + 1], sessao, "a segunda rodada retoma a sessão da primeira");
  assert.equal(lerPassos(passosDir, card.conversa, 0).eventos.at(-1).tipo, "fim", "nada de texto ao vivo sobrando depois da etapa");
});

// Login expirado com o claude-falso e o rodarEtapa de verdade: o motivo do card é a frase do chat, não o texto cru do CLI.
test("card de ponta a ponta: login expirado trava o card com a frase do chat", { skip: semBanco, timeout: 60_000 }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const passosDir = pasta(t, "est-passos-"), wt = pasta(t, "est-wt-");
  const fim = JSON.stringify({ type: "result", subtype: "success", is_error: true, result: "Invalid API key · Please run /login", session_id: "s" });
  const estados = new Map();
  const cicloDoClaude = {
    estadoDe: (c) => estados.get(c) ?? null,
    preparar: async ({ conversa, card }) => { const e = estados.get(conversa) ?? { iniciada: false }; e.card = card; estados.set(conversa, e); return { cwd: wt, branch: "card/1", ub: false, primeira: !e.iniciada }; },
    iniciou: (c) => { estados.get(c).iniciada = true; },
    navegador: () => "nenhum",
  };
  let cc = null;
  const m = montar(t, banco, { claudeCode: { rodarEtapa: (o) => cc.rodarEtapa(o) } });
  cc = criarClaudeCode({ raiz: m.raiz, estadoPassos: () => passosDir, login: async () => ({ estado: "expirou", dica: "Login expirou." }), ciclo: cicloDoClaude, binario: process.execPath, binArgs: [FALSO_CLAUDE], env: {}, reposDir: join(m.raiz, "repos"), clonar: async () => {}, segredos: () => [],
    rodar: (o) => rodarReal({ ...o, temSystemdRun: false, env: { ...o.env, FALSO_CLAUDE: JSON.stringify({ roteiro: [{ esperarStdin: "user" }, { escrever: fim }] }) } }) });
  const card = await cardEm(m, banco);
  await m.esteira.tique();
  await m.esteira.ocioso();
  const lido = await lerCard(banco, card.numero);
  assert.deepEqual([lido.estado, lido.motivo], ["travou", "O login do Claude expirou. Entre de novo em Meu perfil, Contas do Claude."], "antes: O Claude terminou com erro: Invalid API key · Please run /login");
});

// ---- Telegram do Desenvolvedor (site/servidor/telegram-painel.mjs): o card inteiro pelas mesmas rotas do painel ----
// O bot do agente é falso: `tg` recebe o que sairia por ele, `principal` o que sairia pelo bot principal.
function pelaConversaDoTelegram(t, banco, rodar) {
  const tg = [], principal = [];
  let m;
  const portao = { abrir: null };
  const aberto = new Promise((r) => { portao.abrir = r; });
  m = montar(t, banco, {
    cliente: { terminal: true, modulos: { desenvolvedor: true } },
    avisos: criarAvisos({
      enviarAoDono: async (x) => { principal.push(x); }, env: {}, segredos: () => [],
      enviarPeloAgente: async (card, texto, { foco = false } = {}) => { tg.push(texto); if (foco) marcarFoco(m.raiz, card.agente, card.numero); return true; },
      cardDe: (conversa) => cardDaConversa(banco, conversa), ligado: (n) => cardLigado(m.raiz, n),
    }),
    rodar: rodar(aberto),
  });
  writeFileSync(join(m.raiz, "config", "pessoas.json"), JSON.stringify({ gustavo: { dono: true, telegram: { id: 111 } } }));
  projetoNoBrain(m, "x", "acme/app");
  writeFileSync(join(m.raiz, "Projects", "x", "INSTRUCOES.md"), "# x\n\nRepo: acme/app\nChecagem: `npm test`\nPreparo: ``\n");
  const rotas = criarRotasEsteira({ raiz: m.raiz, banco, esteira: m.esteira, claudeCode: { andamento: () => [] }, env: {} });
  const telegram = criarTelegramNoPainel({ raiz: m.raiz, banco, rotasEsteira: rotas, enviarPeloAgente: async () => {}, env: {} });
  const receber = (texto, proposta = null) => telegram.receber({ entrada: "gustavo--dev", texto, proposta });
  const falar = async (texto, proposta) => (await receber(texto, proposta)).resposta;
  return { m, tg, principal, falar, receber, abrir: portao.abrir };
}

test("Telegram do Desenvolvedor: conversa solta vai ao gateway; o 'sim' à proposta cria o card, que responde pelo número, aprova, recebe mensagem no meio do Dev, para e retoma até a PR", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let ouvida, voltasDoDev = 0, chegou;
  const noMeio = new Promise((r) => { chegou = r; });
  const { m, tg, principal, falar, receber, abrir } = pelaConversaDoTelegram(t, banco, (aberto) => ({
    grill: async (o) => {
      await aberto;
      ouvida = await o.aoPergunta({ id: "q1", perguntas: [{ question: "Qual tela?", options: [{ label: "Login" }, { label: "Cadastro (Recommended)" }] }] });
      PADRAO.grill(o);
    },
    dev: async (o) => {
      voltasDoDev++;
      if (voltasDoDev > 1) return fim("Terminei.");
      o.aoControle({ enviar: (x) => { chegou(x); return true; }, interromper: () => {} });
      await noMeio;
      o.aoEvento(fimDePasso); o.aoEvento({ tipo: "texto", texto: "Azul, então." });
      return nunca();
    },
  }));

  // 1. Sem card andando, a mensagem é conversa com o Dev no gateway: nenhum card nasce, nem com o "sim" sem proposta.
  const PEDIDO_TG = "Botão de exportar em https://github.com/acme/app";
  assert.deepEqual(await receber(PEDIDO_TG), { tratada: false });
  assert.deepEqual(await receber("sim"), { tratada: false });
  // O Dev propôs o card: outra resposta descarta a proposta; o "sim" a ela cria o card, como o Novo pedido.
  assert.deepEqual(await receber("deixa eu pensar", { pedido: PEDIDO_TG }), { tratada: false });
  assert.deepEqual(await listarCards(banco, { agente: "dev" }), []);
  const criado = await falar("sim", { pedido: PEDIDO_TG });
  const [card] = await listarCards(banco, { agente: "dev" });
  const n = card.numero;
  assert.equal(criado, `Abri o card #${n}: Botão de exportar em https://github.com/acme/app. Te aviso aqui quando ele perguntar algo ou a PR ficar pronta.`);
  abrir();
  // 2. A pergunta do Grill chega pelo bot do agente, com as opções; o número responde.
  await ate(() => tg.length === 1);
  assert.match(tg[0], new RegExp(`^Card #${n}: Botão de exportar`));
  assert.match(tg[0], /Qual tela\?\n1\. Login\n2\. Cadastro \(recomendada\)/);
  assert.equal(await falar("2"), `Respondi no card #${n}.`);
  await m.esteira.ocioso();
  assert.equal(ouvida.answers["Qual tela?"], "Cadastro (Recommended)", "o agente recebe o rótulo dele, inteiro");
  // 3. O plano espera aprovação: o aviso vai pelo bot e "aprovar" aprova.
  assert.equal((await lerCard(banco, n)).estado, "spec-para-aprovar");
  await ate(() => tg.some((x) => /pronto para você aprovar/.test(x)));
  assert.equal(await falar("aprovar"), `Aprovado. O card #${n} segue para o Dev.`);
  // 4. Mensagem durante a etapa: o aprovar já chama o tique (como no painel); entra no turno vivo do Dev, e a fala que responde volta pelo bot.
  await ate(() => voltasDoDev === 1 && m.esteira.vivo(n));
  assert.equal(await falar("usa azul"), `Mandei para o card #${n}. A resposta vem aqui.`);
  assert.match(await noMeio, /^usa azul/);
  await ate(() => tg.includes(`#${n}: Azul, então.`));
  // 5. Parar: o card para e espera, sem cancelar nada e sem o aviso de "Travou".
  assert.equal(await falar("parar"), `Parei o card #${n}. Escreva "retomar" para seguir, ou "#${n}" e o que mudar.`);
  const parado = await lerCard(banco, n);
  assert.deepEqual([parado.estado, parado.motivo], ["travou", PARADO_PELO_DONO]);
  // 6. Retomar: volta à fila e o Dev segue na mesma sessão até a PR, que é avisada pelo bot do agente.
  assert.equal(await falar("retomar"), `Retomei o card #${n}.`);
  assert.equal((await lerCard(banco, n)).estado, "na-fila");
  await rodada(m); await rodada(m);
  assert.equal((await lerCard(banco, n)).estado, "pr-pronta");
  assert.equal(m.chamadas.filter((c) => c.etapa === "dev").at(-1).primeira, false, "o Dev retoma a sessão de antes");
  await ate(() => tg.some((x) => x.startsWith("PR pronta:")));
  assert.deepEqual(principal, [], "nada sai pelo bot principal quando o agente tem o dele");
  assert.ok(!tg.some((x) => /^Travou/.test(x)), "o Parar do dono não avisa como travado");
});

test("Telegram do Desenvolvedor: a pergunta do repo vem na resposta e o número escolhe; 'novo pedido:' abre outro card com um andando", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { m, falar, abrir } = pelaConversaDoTelegram(t, banco, (aberto) => ({ grill: async () => { await aberto; return nunca(); } }));
  abrir();
  const velho = await novoCard(banco, { agente: "dev", pessoa: "gustavo", repo: "acme/app", titulo: "antigo", pedido: "antigo", conversa: randomUUID() });
  await m.esteira.cancelar(velho.numero);
  const criado = await falar("novo pedido: Arruma o rodapé");
  const card = (await listarCards(banco, { agente: "dev" })).find((c) => c.titulo === "Arruma o rodapé");
  assert.match(criado, new RegExp(`^Abri o card #${card.numero}\\.\\n\\nCard #${card.numero}: Arruma o rodapé`));
  assert.match(criado, /1\. acme\/app/);
  assert.equal(await falar("1"), `Respondi no card #${card.numero}.`);
  await ate(async () => (await lerCard(banco, card.numero)).repo === "acme/app");
  // Com esse card andando, a mensagem iria para ele; "novo pedido:" abre outro.
  const outro = await falar("novo pedido: Trocar o logo");
  const novo = (await listarCards(banco, { agente: "dev" })).find((c) => c.titulo === "Trocar o logo");
  assert.ok(novo && novo.numero !== card.numero);
  assert.match(outro, new RegExp(`^Abri o card #${novo.numero}`));
  for (const c of [card, novo]) await m.esteira.cancelar(c.numero).catch(() => {});
  await m.esteira.ocioso();
});

// A mensagem do meio vai à etapa com o id e o texto do dono (o rodarEtapa grava a lida e cobra a resposta: meio-do-turno.mjs),
// a fala do dono na conversa leva o mesmo id (a tela a põe onde ele a leu) e a resposta do turno curto do fim entra como resposta.
test("mensagem no meio: vai à etapa com o id e o texto do dono; a resposta do turno curto do fim responde a ela", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const dev = [];
  const m = montar(t, banco, { rodar: { dev: async (o) => { const x = { o, recebeu: [] }; x.acabou = new Promise((r) => { x.fechar = r; }); o.aoControle({ enviar: (...a) => { x.recebeu.push(a); return true; }, interromper: () => {} }); dev.push(x); return x.acabou; } } });
  const card = await cardEm(m, banco);
  await m.esteira.tique(); await ate(() => dev.length === 1);
  const r = await m.esteira.mensagem({ numero: card.numero, texto: "quantos já leu?" });
  assert.equal(r.entregue, true); assert.match(r.id, /^[0-9a-f-]{36}$/);
  const [texto, id, doDono] = dev[0].recebeu[0];
  assert.match(texto, /^quantos já leu\?\n\n\[Painel: o dono escreveu enquanto você trabalha/);
  assert.equal(id, r.id); assert.equal(doDono, "quantos já leu?");
  const doDonoNaConversa = m.regs.flatMap(([, c]) => c.mensagens).find((x) => x.role === "user" && x.texto === "quantos já leu?");
  assert.equal(doDonoNaConversa.meio, r.id, "a fala do dono leva o id do passo `lida`");
  dev[0].o.aoEvento({ tipo: "turno", texto: "Resumo." });
  dev[0].o.aoEvento({ tipo: "texto", texto: "Li 2 de 7.", respostaAoMeio: true, ids: [r.id] });
  await ate(() => falasDe(m).includes("Li 2 de 7."));
  assert.deepEqual(falasDe(m).slice(-2), ["Resumo.", "Li 2 de 7."], "a resposta ao meio entra depois da final");
  assert.ok((await respondidas(banco, card.numero)).includes(r.id));
  dev[0].fechar(fim("Resumo.")); await m.esteira.cancelar(card.numero); await m.esteira.ocioso();
});

// Entre uma etapa e outra (card andando, nenhum processo): em vez do "Li. Já te respondo." que só se cumpria na próxima etapa, um
// agente que vê o card responde já. A mensagem fica respondida (a próxima etapa a recebe só como contexto), e a resposta não é o
// andamento.
test("mensagem entre etapas: um agente que vê o card responde já, só lendo; a mensagem fica respondida", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { resposta: () => fim("Está no Dev; a próxima etapa faz o CSV.") } });
  const card = await cardEm(m, banco, { estado: "fazendo" });
  assert.deepEqual(await m.esteira.mensagem({ numero: card.numero, texto: "e o CSV?" }), { entregue: false, respondendo: true });
  await ate(() => falasDe(m).includes("Está no Dev; a próxima etapa faz o CSV."));
  await m.esteira.ocioso();
  const resposta = m.chamadas.find((c) => c.etapa === "resposta");
  assert.match(resposta.texto, /O que o dono escreveu:\n> e o CSV\?/);
  assert.match(resposta.texto, /NÃO altere arquivos/);
  assert.deepEqual(await linhas(banco, card.numero), [], "sem o 'Li.' que prometia a resposta");
  assert.deepEqual(await pendentes(await eventos(banco, card.numero)), [], "respondida: a próxima etapa não a responde de novo");
  assert.deepEqual((await tipos(banco, card.numero, "respondida")).map((e) => e.dados), [{ ids: [(await tipos(banco, card.numero, "mensagem"))[0].dados.id], entreEtapas: true }]);
});

test("mensagem no meio de uma fase do servidor: um agente só de leitura responde já, sem a linha; a etapa segue", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let soltar;
  const m = montar(t, banco, { rodar: { resposta: () => fim("Estou guardando o que mudou; já sigo.") }, ciclo: { commitarCard: () => new Promise((r) => { soltar = () => r({ mudou: true }); }) } });
  const card = await cardEm(m, banco);
  m.esteira.tique();
  await ate(() => typeof soltar === "function");
  assert.equal((await m.esteira.mensagem({ numero: card.numero, texto: "e aí?" })).respondendo, true);
  await ate(() => falasDe(m).includes("Estou guardando o que mudou; já sigo."));
  const resposta = m.chamadas.find((c) => c.etapa === "resposta");
  assert.match(resposta.texto, /servidor está guardando o que mudou/);
  assert.match(resposta.texto, /NÃO altere arquivos/);
  assert.equal((await linhas(banco, card.numero)).some((l) => l.startsWith("Li.")), false);
  soltar();
  await m.esteira.ocioso();
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  assert.equal((await respondidas(banco, card.numero)).length, 1);
  await rodada(m);
  assert.equal(m.chamadas.filter((c) => c.etapa === "dev").length, 1, "respondida: a PR pronta não reabre o Dev por ela");
});

test("mensagem entre etapas: o agente que responderia não disse nada, e a linha de antes vai: ele nunca fica sem nada", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { resposta: () => semFalar() } });
  const card = await cardEm(m, banco, { estado: "fazendo" });
  assert.equal((await m.esteira.mensagem({ numero: card.numero, texto: "e o CSV?" })).respondendo, true);
  await m.esteira.ocioso();
  assert.equal((await linhas(banco, card.numero)).length, 1);
  assert.match((await linhas(banco, card.numero))[0], /^Li\./);
});
