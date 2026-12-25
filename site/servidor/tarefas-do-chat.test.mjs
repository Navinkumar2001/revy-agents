// As ferramentas do chat do Desenvolvedor, com a esteira, as rotas e o banco de verdade (só o claude, o git e a checagem são falsos).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cardsDaOrigem, criarCard, evento, eventos, mudar, proximoNaFila } from "../../ops/esteira/cards.mjs";
import { pastaDeTrabalho } from "../../ops/esteira/pasta.mjs";
import { PARADO_PELO_DONO } from "../../ops/esteira/esteira.mjs";
import { S, SPEC, ate, comBanco, montar, nunca } from "../../ops/testes/esteira-de-teste.mjs";
import { criarRotasEsteira } from "./esteira.mjs";
import { criarTarefasDoChat } from "./tarefas-do-chat.mjs";

const PESSOA = "ana", CHAT = S(1);
function chat(t, banco, extra = {}) {
  const criados = [];
  const m = montar(t, banco, { chat: true, rodar: { grill: nunca, produto: nunca, dev: nunca }, ciclo: {
    alcancaRepo: async (slug) => ({ ok: true, slug, permissao: "WRITE", arquivado: false }), contaDoGitHub: async () => "acme", criarRepo: async (o) => { criados.push(o); return { ok: true, slug: `${o.conta}/${o.nome}` }; } }, ...extra });
  mkdirSync(join(m.raiz, "Projects", "x"), { recursive: true });
  writeFileSync(join(m.raiz, "Projects", "x", "INSTRUCOES.md"), "# x\n\nRepo: acme/x\nChecagem: `npm test`\nPreparo: ``\n");
  const rotas = criarRotasEsteira({ raiz: m.raiz, banco, esteira: m.esteira, claudeCode: {} });
  const historia = [];
  const noTelegram = [];
  const tarefas = criarTarefasDoChat({ raiz: m.raiz, banco, rotas, historico: async () => historia, mandarNoTelegram: async (...a) => { noTelegram.push(a); return true; } });
  // Uma mensagem do dono: `chamar` usa a ferramenta como o modelo faria naquele turno.
  const disse = (texto, { conversa = CHAT, repo = () => "acme/x", ...mais } = {}) => {
    const falas = [].concat(texto), turno = tarefas.abrirTurno({ pessoa: PESSOA, agente: "dev", conversa, falas: () => falas, repo, ...mais });
    return Object.assign((nome, args = {}) => tarefas.pelaSessao(turno.token, `tarefa_${nome}`, args), { falas, fechar: turno.fechar });
  };
  const comPlano = async ({ titulo = "Arruma o login", origem = CHAT, pessoa = PESSOA } = {}) => {
    const c = await criarCard(banco, { agente: "dev", pessoa, repo: "acme/x", projeto: "x", titulo, pedido: titulo, conversa: randomUUID(), origem });
    writeFileSync(join(pastaDeTrabalho(m.raiz, c.numero), "spec.md"), SPEC);
    return mudar(banco, c.numero, { estado: "spec-para-aprovar", etapa: "aprovacao", despacho: randomUUID(), tipo: "feature", tamanho: "medio", tela: false });
  };
  // O que a tela mostra para confirmar, e o clique do dono pela rota dela.
  const abertas = async (conversa = CHAT) => (await rotas.ler("/api/esteira/conversa", new URLSearchParams({ conversa }), { dono: PESSOA })).confirmacoes;
  const clicar = (id, sim = true, dono = PESSOA, conversa = CHAT) => rotas.escrever("/api/esteira/confirmacao", { id, sim, conversa }, { dono });
  // O que o popup faz ao mostrar o plano, e a versão que ele mostrou.
  const verPlano = async (c) => { const { versao } = (await rotas.ler("/api/esteira/card", new URLSearchParams({ numero: String(c.numero) }), { dono: PESSOA })).plano; await rotas.escrever("/api/esteira/plano-visto", { numero: c.numero, versao }, { dono: PESSOA }); return versao; };
  return { ...m, rotas, tarefas, disse, comPlano, historia, criados, noTelegram, abertas, clicar, verPlano };
}
const recusa = (status, re) => (e) => { assert.equal(e.status, status, e.message); if (re) assert.match(e.message, re); return true; };

comBanco("criar: três pedidos na mesma mensagem viram três tarefas, com a mensagem do dono e o repo da conversa", async (t, banco) => {
  const m = chat(t, banco), usar = m.disse("arruma o login, troca a cor do botão e sobe a versão do node");
  for (const pedido of ["Arrumar o login", "Trocar a cor do botão\nO azul do site", "Subir a versão do Node"]) assert.match((await usar("criar", { pedido })).texto, /^Criei a tarefa #\d+/);
  const cs = await cardsDaOrigem(banco, CHAT, { pessoa: PESSOA });
  assert.deepEqual(cs.map((c) => [c.titulo, c.repo, c.agente]), [["Arrumar o login", "acme/x", "dev"], ["Trocar a cor do botão", "acme/x", "dev"], ["Subir a versão do Node", "acme/x", "dev"]]);
  assert.match(cs[1].pedido, /^Trocar a cor do botão\n\n\[.*do chat.*\]\nO azul do site\n\n\[A mensagem do dono.*\]\n> arruma o login, troca a cor/);
  assert.deepEqual(cs.map((c) => c.exigePlano), [true, true, true]);
  assert.equal(JSON.parse((await usar("listar")).texto).tarefas.length, 3);
});

comBanco("criar: o mesmo pedido não nasce duas vezes no turno, nem em paralelo, nem no turno refeito depois do reinício", async (t, banco) => {
  const m = chat(t, banco), desde = Date.now() - 1000, a = { pedido: "Arrumar o login do site" };
  const usar = m.disse("arruma o login", { desde });
  await Promise.all([usar("criar", a), usar("criar", a)]);
  const refeito = m.disse("arruma o login", { desde, refeito: true });
  assert.match((await refeito("criar", { pedido: "Arrumar o login do site agora" })).texto, /já existe/);
  assert.equal((await cardsDaOrigem(banco, CHAT)).length, 1);
  await refeito("criar", { pedido: "Arrumar o login do site no celular" });
  assert.equal((await cardsDaOrigem(banco, CHAT)).length, 2, "a de antes já respondeu por um pedido: o segundo parecido é outro");
  await m.disse("arruma o login")("criar", a);
  assert.equal((await cardsDaOrigem(banco, CHAT)).length, 3, "o dono pediu de novo: é outra");
});

comBanco("criar: o repo que o dono não disse não vale, nem o modo rápido; cinco diretas, e o resto numa confirmação só", async (t, banco) => {
  const m = chat(t, banco);
  await m.disse("arruma o login")("criar", { pedido: "Arrumar o login", repo: "outra/coisa", modo: "rapida" });
  await m.disse("arruma o rodapé no acme/loja, modo rápido")("criar", { pedido: "Arrumar o rodapé", repo: "acme/loja", modo: "cuidadosa" });
  assert.deepEqual((await cardsDaOrigem(banco, CHAT)).map((x) => [x.repo, x.nivel]), [["acme/x", null], ["acme/loja", "cuidadosa"]]);
  const muitas = m.disse("faz a lista toda");
  for (let i = 1; i <= 7; i++) await muitas("criar", { pedido: `Item ${i}\nDetalhe ${i}` });
  assert.match((await muitas("criar", { pedido: "Item 7\nDetalhe 7" })).texto, /já está na lista/);
  assert.equal((await cardsDaOrigem(banco, CHAT)).length, 7);
  const [c, ...resto] = await m.abertas();
  assert.deepEqual([resto.length, c.tipo, c.pergunta, c.tarefas.map((x) => [x.titulo, x.repo])], [0, "criar", "Criar mais 2 tarefas?", [["Item 6", "acme/x"], ["Item 7", "acme/x"]]]);
  assert.match(c.tarefas[0].pedido, /Detalhe 6[\s\S]*> faz a lista toda/);
  await m.clicar(c.id);
  assert.deepEqual((await cardsDaOrigem(banco, CHAT)).slice(7).map((x) => [x.titulo, x.exigePlano, x.pedido === c.tarefas[x.titulo === "Item 6" ? 0 : 1].pedido]), [["Item 6", true, true], ["Item 7", true, true]]);
  // Depois do reinício o teto é o do mesmo pedido.
  const refeito = m.disse("faz a lista toda", { refeito: true, desde: Date.now() - 60_000 });
  await refeito("criar", { pedido: "Outra coisa bem diferente" });
  assert.equal((await cardsDaOrigem(banco, CHAT)).length, 9);
});

comBanco("confirmação: a tela mostra o que está gravado, e só o clique do dono cumpre, uma vez", async (t, banco) => {
  const m = chat(t, banco), c = await m.comPlano(), usar = m.disse("o que diz o LEIAME?");
  assert.match((await usar("aprovar_plano", { numero: c.numero })).texto, /Ainda não fiz/);
  assert.equal((await m.ler(c)).estado, "spec-para-aprovar");
  const [x, ...resto] = await m.abertas();
  assert.equal(resto.length, 0);
  assert.deepEqual([x.tipo, x.numero, x.titulo, x.pergunta, x.sim, x.nao, x.texto, x.respostas, x.tarefas], ["aprovar", c.numero, "Arruma o login", `Aprovar o plano da tarefa #${c.numero}?`, "Ver o plano", "Agora não", null, [], []]);
  // Pedir de novo, noutro turno, é o mesmo cartão. O "sim" escrito não confirma nada.
  await m.disse("sim")("aprovar_plano", { numero: c.numero });
  assert.deepEqual((await m.abertas()).map((y) => y.id), [x.id]);
  assert.equal((await m.ler(c)).estado, "spec-para-aprovar");
  await assert.rejects(m.clicar(x.id, true, "bia"), recusa(409, /não vale mais/));
  for (const [id, sim] of [["x", true], [x.id, "sim"], [x.id]]) await assert.rejects(m.rotas.escrever("/api/esteira/confirmacao", { id, sim }, { dono: PESSOA }), recusa(400));
  // A do plano só leva a ele: quem aprova é o popup.
  await assert.rejects(m.clicar(x.id), recusa(409, /Abra o plano/)); assert.equal((await m.ler(c)).estado, "spec-para-aprovar"); await m.clicar(x.id, false);
  await m.disse("e aí?")("cancelar", { numero: c.numero });
  const [y] = await m.abertas(), r = await Promise.allSettled([m.clicar(y.id), m.clicar(y.id)]);
  assert.deepEqual(r.map((z) => z.status).sort(), ["fulfilled", "rejected"]);
  assert.equal((await m.ler(c)).estado, "cancelado");
  assert.deepEqual(await m.abertas(), []);
  await assert.rejects(m.clicar(y.id), recusa(409, /não vale mais/));
});

comBanco("confirmação: cai se o plano, a dúvida ou a tarefa mudar, com o tempo, e com o Agora não", async (t, banco) => {
  const m = chat(t, banco), c = await m.comPlano(), pede = async () => { await m.disse("e aí?")("aprovar_plano", { numero: c.numero }); return (await m.abertas())[0]; };
  const b = await pede();
  await m.disse("e aí?")("cancelar", { numero: c.numero });
  const a = (await m.abertas()).find((x) => x.tipo === "cancelar");
  writeFileSync(join(pastaDeTrabalho(m.raiz, c.numero), "spec.md"), `${SPEC}\nMais uma coisa.\n`);
  assert.deepEqual((await m.abertas()).map((x) => x.id), [b.id], "o plano na tela já é outro: só a de aprovar fica, e quem confere a versão é a rota");
  await assert.rejects(m.clicar(a.id), recusa(409, /mudou depois/));
  await mudar(banco, c.numero, { despacho: randomUUID() });
  await assert.rejects(m.clicar(b.id), recusa(409, /mudou depois/));
  const d = await pede();
  assert.deepEqual([(await m.clicar(d.id, false)).sim, (await m.abertas()).length, (await m.ler(c)).estado], [false, 0, "spec-para-aprovar"]);
  const e = await pede();
  await banco.consultar("update esteira_confirmacoes set criada = now() - interval '25 hours' where id = $1", [e.id]);
  assert.deepEqual(await m.abertas(), []);
  await assert.rejects(m.clicar(e.id), recusa(409, /não vale mais/));
  // A dúvida trocou: a resposta à de antes não vale para a nova.
  const g = await criarCard(banco, { agente: "dev", pessoa: PESSOA, repo: "acme/x", projeto: "x", titulo: "G", pedido: "G", conversa: randomUUID(), origem: CHAT });
  const duvida = (id) => evento(banco, g.numero, "pergunta", { id, perguntas: [{ question: "Apago a tabela?", options: [{ label: "Sim, apague" }, { label: "Não" }] }] });
  await mudar(banco, g.numero, { estado: "grill", etapa: "grill" }); await duvida("q1");
  await m.disse("não apaga")("responder", { numero: g.numero, respostas: ["2"] });
  const [h] = await m.abertas();
  assert.deepEqual([h.tipo, h.respostas], ["responder", [{ pergunta: "Apago a tabela?", resposta: "Não" }]]);
  await duvida("q2");
  await assert.rejects(m.clicar(h.id), recusa(409, /mudou depois/));
  assert.equal((await m.tipos(g, "resposta")).length, 0);
});

comBanco("confirmação: a falha devolve o cartão; outro texto troca o cartão por um novo; o texto gravado é o que vale", async (t, banco) => {
  const m = chat(t, banco), c = await m.comPlano(), usar = m.disse("no plano, usa azul");
  await usar("pedir_mudanca", { numero: c.numero, texto: "Usar azul" });
  const [a] = await m.abertas();
  await usar("pedir_mudanca", { numero: c.numero, texto: "Usar azul escuro" }).catch(() => {});
  await m.disse("azul escuro")("pedir_mudanca", { numero: c.numero, texto: "Usar azul escuro" });
  const [b, ...resto] = await m.abertas();
  assert.deepEqual([resto.length, b.texto, b.id === a.id], [0, "Usar azul escuro", false]);
  await assert.rejects(m.clicar(a.id), recusa(409));
  const original = m.esteira.pedirMudanca;
  m.esteira.pedirMudanca = async () => { throw Object.assign(new Error("ocupado"), { status: 409 }); };
  await assert.rejects(m.clicar(b.id), recusa(409, /ocupado/));
  m.esteira.pedirMudanca = original;
  assert.deepEqual((await m.abertas()).map((x) => x.id), [b.id]);
  await m.clicar(b.id);
  assert.deepEqual([(await m.ler(c)).estado, (await m.ler(c)).etapa], ["grill", "produto"]);
  assert.deepEqual((await eventos(banco, c.numero)).filter((e) => e.tipo === "mensagem").map((e) => e.dados.texto), ["Usar azul escuro"]);
  await assert.rejects(m.disse("sim")("pedir_mudanca", { numero: c.numero, texto: "sim" }), recusa(400));
  // As frases são do servidor: em inglês para quem usa em inglês.
  mkdirSync(join(m.raiz, "config", "perfis"), { recursive: true });
  writeFileSync(join(m.raiz, "config", "perfis", `${PESSOA}.json`), JSON.stringify({ idioma: "en" }));
  await m.disse("e aí?")("cancelar", { numero: c.numero });
  const [en] = await m.abertas();
  assert.deepEqual([en.pergunta, en.sim, en.nao], [`Cancel task #${c.numero}?`, "Cancel the task", "Not now"]);
  assert.equal((await m.clicar(en.id)).texto, `Canceled task #${c.numero}.`);
});

comBanco("atalho: a mensagem inteira é uma ordem curta, com um alvo só e nada mais na tela", async (t, banco) => {
  const m = chat(t, banco), a = await m.comPlano(), b = await m.comPlano({ titulo: "Troca o botão" });
  await m.verPlano(a); await m.verPlano(b);
  const tenta = async (fala, c, mais) => { await m.disse(fala, mais)("aprovar_plano", { numero: c.numero }); const l = await m.abertas(); for (const x of l) await m.clicar(x.id, false); return l.length === 0; };
  assert.equal(await tenta("aprova o plano", a), false, "sem o número: de que ele fala?");
  assert.equal(await tenta(`aprova a #${a.numero}`, b), false, "é da outra");
  assert.equal(await tenta(`aprova a #${a.numero}`, a, { anexos: 1 }), false, "veio com anexo");
  assert.equal(await tenta([`aprova a #${a.numero}`, "e o rodapé?"], a), false, "falou outra coisa no meio");
  assert.equal(await tenta(`aprova a #${a.numero}`, a, { refeito: true }), false, "turno refeito");
  assert.equal(await tenta(`aprova a #${a.numero}`, a, { desde: Date.now() - 60_000 }), false, "o plano mudou depois");
  m.historia.push({ papel: "assistant", texto: '```opcoes\n{"pergunta":"Rodo os testes?","opcoes":["Sim","Não"]}\n```' });
  assert.equal(await tenta(`aprova a #${a.numero}`, a), false, "há outra pergunta na tela");
  m.historia.push({ papel: "user", texto: "não" }, { papel: "assistant", texto: "Certo." });
  await m.disse("e aí?")("cancelar", { numero: b.numero });
  await m.disse(`aprova a #${a.numero}`)("aprovar_plano", { numero: a.numero });
  assert.equal((await m.ler(a)).estado, "spec-para-aprovar", "outro cartão aberto");
  for (const x of await m.abertas()) await m.clicar(x.id, false);
  // A mensagem que esperou o turno anterior acabar foi escrita antes do plano novo.
  const longo = m.disse("como está?", { desde: Date.now() - 5000 }); await mudar(banco, a.numero, { tamanho: "grande" }); longo.fechar(); await m.verPlano(a);
  assert.equal(await tenta(`aprova a #${a.numero}`, a), false, "escrita durante o turno anterior");
  const outra = m.disse(`aprova a #${a.numero}`, { conversa: S(7) });
  assert.match((await outra("aprovar_plano", { numero: a.numero })).texto, /aprovado/);
  assert.equal((await m.ler(a)).etapa, "dev");
  // Uma ordem, uma ação. O Dev aprovado começa por fora e põe o card em "fazendo" de novo: só depois dele o estado volta atrás.
  await ate(async () => (await eventos(banco, a.numero)).some((e) => e.tipo === "etapa"));
  await mudar(banco, a.numero, { estado: "spec-para-aprovar" }); await m.verPlano(a);
  await outra("aprovar_plano", { numero: a.numero });
  assert.equal((await m.ler(a)).estado, "spec-para-aprovar");
});

comBanco("cancelar: 'cancela a #N' cancela; o resto espera o clique", async (t, banco) => {
  const m = chat(t, banco), c = await m.comPlano(), d = await m.comPlano({ titulo: "Outra" });
  await m.disse("cancela")("cancelar", { numero: c.numero });
  assert.equal((await m.ler(c)).estado, "spec-para-aprovar");
  const [x] = await m.abertas();
  assert.equal(x.sim, "Cancelar a tarefa");
  await m.clicar(x.id);
  assert.equal((await m.ler(c)).estado, "cancelado");
  await m.disse(`cancela a #${d.numero}`)("cancelar", { numero: d.numero });
  assert.equal((await m.ler(d)).estado, "cancelado");
});

comBanco("dúvida: a resposta espera o dono, e a do repo mostra o nome que vai ser criado", async (t, banco) => {
  const m = chat(t, banco), usar = m.disse("faz um projeto novo chamado notas", { repo: () => null });
  assert.match((await usar("criar", { pedido: "Projeto novo chamado notas" })).texto, /em qual repo/);
  const [c] = await cardsDaOrigem(banco, CHAT);
  await usar("responder", { numero: c.numero, respostas: ["Criar o repo privado acme/notas"] });
  assert.deepEqual(m.criados, []);
  const [x] = await m.abertas();
  assert.deepEqual([x.tipo, x.pergunta, x.respostas[0].resposta], ["criar-repo", `Criar o repo privado acme/notas para a tarefa #${c.numero}?`, "Criar o repo privado acme/notas"]);
  await m.clicar(x.id);
  assert.deepEqual(m.criados, [{ nome: "notas", conta: "acme" }]);
});

comBanco("dúvida com caractere invisível: o dono lê e confirma o texto limpo, e a resposta chega à pergunta certa", async (t, banco) => {
  const m = chat(t, banco), pergunta = "Qual cor?\u200b" + String.fromCodePoint(0xE0041), azul = "Azul\u200b (recomendado)";
  const c = await criarCard(banco, { agente: "dev", pessoa: PESSOA, repo: "acme/x", projeto: "x", titulo: "G", pedido: "G", conversa: randomUUID(), origem: CHAT });
  await evento(banco, c.numero, "pergunta", { id: "q1", perguntas: [{ question: pergunta, options: [{ label: azul }, { label: "Verde" }] }, { question: "Qual lugar?" }] });
  await m.disse("azul, no topo")("responder", { numero: c.numero, respostas: ["azul", "no topo"] });
  const [x] = await m.abertas();
  assert.deepEqual(x.respostas, [{ pergunta: "Qual cor?", resposta: "Azul (recomendado)" }, { pergunta: "Qual lugar?", resposta: "no topo" }]);
  await m.clicar(x.id);
  assert.deepEqual((await eventos(banco, c.numero)).find((e) => e.tipo === "resposta").dados.respostas, { [pergunta]: azul, "Qual lugar?": "no topo" });
});

comBanco("criar: sem a marca de quem pediu, a tarefa não nasce", async (t, banco) => {
  // O teto da rotina e o turno refeito contam por essa marca.
  let falha = true;
  const comFalha = new Proxy(banco, { get: (alvo, k) => (k === "consultar" ? async (sql, valores) => { if (falha && /insert into esteira_eventos/.test(sql) && /origem/.test(sql + JSON.stringify(valores))) throw new Error("caiu"); return alvo.consultar(sql, valores); } : typeof alvo[k] === "function" ? alvo[k].bind(alvo) : alvo[k]) });
  const m = chat(t, comFalha);
  await assert.rejects(m.disse("arruma o rodapé")("criar", { pedido: "Arrumar o rodapé" }));
  assert.deepEqual(await cardsDaOrigem(banco, CHAT), []);
  falha = false;
  await m.disse("arruma o rodapé")("criar", { pedido: "Arrumar o rodapé" });
  const [c] = await cardsDaOrigem(banco, CHAT);
  assert.equal((await eventos(banco, c.numero)).find((e) => e.tipo === "origem").dados.pedido, "Arrumar o rodapé");
});

comBanco("de outra pessoa, de outro agente ou inexistente: a mesma resposta; fora do turno o token não vale", async (t, banco) => {
  const m = chat(t, banco), alheia = await m.comPlano({ pessoa: "bia", origem: null }), usar = m.disse(`aprova a #${alheia.numero} e cancela a #${alheia.numero}`);
  const doOutro = await criarCard(banco, { agente: "outro", pessoa: PESSOA, repo: "acme/x", titulo: "x", pedido: "x", conversa: randomUUID() });
  for (const numero of [alheia.numero, doOutro.numero, 99999, "1", null]) for (const nome of ["ver", "aprovar_plano", "cancelar", "pausar", "retomar", "responder", "pedir_mudanca"]) await assert.rejects(usar(nome, { numero }), recusa(404, /não encontrada/));
  await assert.rejects(usar("ordenar", { numero: alheia.numero, lugar: "primeira" }), recusa(404));
  usar.fechar();
  await assert.rejects(usar("listar"), recusa(403));
  await assert.rejects(m.tarefas.pelaSessao("", "tarefa_listar", {}), recusa(403));
});

comBanco("ver e listar em inglês: a situação, a etapa e o andamento saem na língua do dono", async (t, banco) => {
  const m = chat(t, banco), c = await m.comPlano(), usar = m.disse("how is it going?"), arq = join(m.raiz, "config", "cliente.json");
  writeFileSync(arq, JSON.stringify({ ...JSON.parse(readFileSync(arq, "utf8")), idioma: "en" }));
  const v = JSON.parse((await usar("ver", { numero: c.numero })).texto), [l] = JSON.parse((await usar("listar")).texto).tarefas;
  assert.deepEqual([v.situacao, v.ha, v.etapa_atual], ["waiting for the owner to approve the plan", "less than 1 min", "plan approval (owner)"]);
  for (const x of [v.andamento.frase, l.andamento.frase]) assert.match(x, /^Plan ready/);
});

comBanco("ver, pausar, retomar e ordenar passam pelas funções da tela; a que o dono parou só ele solta", async (t, banco) => {
  const m = chat(t, banco, { freios: { processos: 1 } }), c = await m.comPlano(), usar = m.disse("pausa e retoma");
  const v = JSON.parse((await usar("ver", { numero: c.numero })).texto);
  assert.deepEqual([v.estado, v.plano.startsWith("# Spec"), v.duvida], ["spec-para-aprovar", true, null]);
  // Há quanto tempo e por quê vão prontos para o modelo; a porcentagem da barra não vai, porque não é medida.
  assert.deepEqual([v.situacao, v.ha, v.etapa_atual, v.devolvida], ["esperando o dono aprovar o plano", "menos de 1 min", "aprovação do plano (dono)", null]);
  assert.doesNotMatch(JSON.stringify([v, JSON.parse((await usar("listar")).texto)]), /"pct"/);
  await mudar(banco, c.numero, { estado: "grill", etapa: "produto" });
  await usar("pausar", { numero: c.numero });
  assert.equal(JSON.parse((await usar("listar")).texto).tarefas[0].estado, "pausada");
  await assert.rejects(usar("pausar", { numero: c.numero }), recusa(409, /Já fiz isso/));
  assert.match((await usar("retomar", { numero: c.numero })).texto, /Ainda não fiz/);
  assert.equal((await m.ler(c)).motivo, PARADO_PELO_DONO);
  await m.clicar((await m.abertas())[0].id);
  assert.equal((await m.ler(c)).estado, "grill");
  await m.disse("e aí?")("pausar", { numero: c.numero });
  await m.disse(`retoma a #${c.numero}`)("retomar", { numero: c.numero });
  assert.equal((await m.ler(c)).estado, "grill", "a ordem curta dele solta");
  await m.disse("e aí?")("pausar", { numero: c.numero });
  // A que travou sozinha pode tentar de novo.
  const travada = await criarCard(banco, { agente: "dev", pessoa: PESSOA, repo: "acme/x", projeto: "x", titulo: "T", pedido: "T", conversa: randomUUID(), origem: CHAT });
  await mudar(banco, travada.numero, { estado: "travou", etapa: "dev", motivo: "O servidor caiu." });
  assert.match((await usar("retomar", { numero: travada.numero })).texto, /^Retomei/);
  await mudar(banco, travada.numero, { estado: "cancelado" });
  // Um card ocupa a única vaga; os outros dois esperam na fila.
  await m.card(); m.esteira.tique(); await ate(() => m.chamadas.some((x) => x.etapa === "dev"));
  const [y, z] = [await m.card(), await m.card()];
  await usar("ordenar", { numero: z.numero, lugar: "antes", antes_de: y.numero });
  assert.equal((await proximoNaFila(banco, new Date())).numero, z.numero);
});

comBanco("rotina: consulta e cria, com o pedido dela no card; o resto não", async (t, banco) => {
  const m = chat(t, banco), c = await m.comPlano();
  const sessao = m.tarefas.paraOTurno({ pessoa: PESSOA, agente: "dev", conversa: CHAT, porta: () => 1, desde: Date.now(), rotina: { id: "r1", pedido: "Abra uma tarefa por erro novo" } });
  const { servidores } = sessao.abrir({ falas: () => ["PREÂMBULO"], repo: () => "acme/x" }), token = servidores.tarefas.env.BRAIN_TAREFAS_TOKEN;
  const usar = (nome, args = {}) => m.tarefas.pelaSessao(token, `tarefa_${nome}`, args);
  assert.equal(JSON.parse((await usar("listar")).texto).tarefas.length, 1);
  for (const nome of ["aprovar_plano", "cancelar", "pausar", "retomar", "pedir_mudanca", "responder", "ordenar", "lembrar"]) await assert.rejects(usar(nome, { numero: c.numero, texto: "x" }), recusa(403, /Numa rotina/));
  for (let i = 0; i < 5; i++) await usar("criar", { pedido: `Erro ${i}` });
  await assert.rejects(usar("criar", { pedido: "Erro 6" }), recusa(409, /o máximo/));
  const nova = (await cardsDaOrigem(banco, CHAT))[1];
  assert.match(nova.pedido, /O pedido da rotina[\s\S]*> Abra uma tarefa por erro novo/);
  assert.equal(nova.exigePlano, true);
});

comBanco("lembrar: só com a chave ligada e com o clique do dono; cada preferência é um cartão", async (t, banco) => {
  const m = chat(t, banco), arq = join(m.raiz, "config", "agentes.json"), memoria = join(m.raiz, "privado", PESSOA, "agentes", "dev");
  writeFileSync(join(m.raiz, "config", "pessoas.json"), JSON.stringify({ ana: { dono: true } }));
  await assert.rejects(m.disse("sem emoji")("lembrar", { texto: "Sem emoji" }), recusa(409, /desligada/));
  const d = JSON.parse(readFileSync(arq, "utf8")); d.agentes.dev.aprende = true; writeFileSync(arq, JSON.stringify(d));
  const usar = m.disse("sem emoji, e sempre com teste");
  await usar("lembrar", { texto: "Sem emoji" }); await usar("lembrar", { texto: "Sempre com teste" });
  await assert.rejects(usar("lembrar", { texto: "x".repeat(400) }), recusa(400));
  const l = await m.abertas();
  assert.deepEqual(l.map((x) => [x.tipo, x.texto, x.numero]), [["lembrar", "Sem emoji", null], ["lembrar", "Sempre com teste", null]]);
  assert.equal(existsSync(memoria) && readdirSync(memoria, { recursive: true }).some((n) => readFileSync(join(memoria, n)).includes("Sem emoji")), false);
  await m.clicar(l[0].id);
  assert.ok(readdirSync(memoria, { recursive: true }).some((n) => { try { return readFileSync(join(memoria, n), "utf8").includes("Sem emoji"); } catch { return false; } }));
});

comBanco("Telegram: a fala do dono abre a escrita por aquela conversa; rotina, delegação e outra pessoa só leem", async (t, banco) => {
  const m = chat(t, banco), c = await m.comPlano({ origem: null });
  const direto = "agent:ana--dev:telegram:direct:111";
  const pelo = (chave, nome, args = {}, pessoa = PESSOA) => m.tarefas.peloGateway({ chave, pessoa }, `tarefa_${nome}`, args);
  assert.equal(JSON.parse((await pelo(direto, "listar")).texto).tarefas.length, 1);
  await assert.rejects(pelo(direto, "aprovar_plano", { numero: c.numero }), recusa(403, /Só o dono/));
  m.tarefas.falou({ entrada: "ana--dev", pessoa: PESSOA, agente: "dev", texto: "aprova o plano do login" });
  for (const chave of ["agent:ana--dev:explicit:abc", "agent:ana--dev:cron:1", "agent:ana--dev:main"]) await assert.rejects(pelo(chave, "aprovar_plano", { numero: c.numero }), recusa(403));
  await assert.rejects(pelo(direto, "listar", {}, "bia"), recusa(403));
  await assert.rejects(pelo(null, "listar"), recusa(403));
  // "do login" não é ordem curta: vai a pergunta com os botões, pelo bot do agente, e nada no painel da conversa.
  assert.match((await pelo(direto, "aprovar_plano", { numero: c.numero })).texto, /Já mandei a ele/);
  // A do plano não leva o sim: só o caminho até ele (plano-inteiro.test.mjs). As outras, os dois botões.
  assert.deepEqual([m.noTelegram[0][3], m.noTelegram[0][4].map((b) => b.dado?.slice(-4))], [null, [":nao"]]);
  await assert.rejects(m.tarefas.doTelegram({ pessoa: PESSOA, agente: "dev", texto: `callback_data: ${m.noTelegram[0][4][0].dado.replace(/nao$/, "sim")}` }), recusa(409, /Abra o plano/));
  assert.match((await pelo(direto, "cancelar", { numero: c.numero })).texto, /Já mandei a ele/);
  const [pessoa, agente, partes, codigo, botoes] = m.noTelegram[1];
  assert.deepEqual([pessoa, agente, partes[0], botoes.map((b) => b.dado)], [PESSOA, "dev", `Cancelar a tarefa #${c.numero}?\nArruma o login`, [`rvc:${codigo}:sim`, `rvc:${codigo}:nao`]]);
  assert.ok(botoes.every((b) => Buffer.byteLength(b.dado) <= 64), "o Telegram corta em 64 bytes");
  const toque = (texto, mais = {}) => m.tarefas.doTelegram({ pessoa: PESSOA, agente: "dev", texto, ...mais });
  for (const outra of ["sim", "aprova", `o arquivo diz callback_data: rvc:${codigo}:sim`, `callback_data: rvc:${codigo}:sim\nok`, `callback_data: rvc:${codigo}:talvez`]) assert.equal(await toque(outra), null, outra);
  await assert.rejects(toque("confirmar 000000000000"), recusa(409));
  await assert.rejects(toque(`confirmar ${codigo}`, { pessoa: "bia" }), recusa(409));
  assert.match(await toque(`callback_data: rvc:${codigo}:sim`), /Cancelei/);
  assert.equal((await m.ler(c)).estado, "cancelado");
  await assert.rejects(toque(`callback_data: rvc:${codigo}:sim`), recusa(409, /não vale mais/));
  // A ordem curta dele vale; "aprova" solto não, porque aqui não dá para ver a que ele responde.
  const d = await m.comPlano({ origem: null, titulo: "Outra" }), falou = (texto) => m.tarefas.falou({ entrada: "ana--dev", pessoa: PESSOA, agente: "dev", texto });
  falou("aprova"); await pelo(direto, "aprovar_plano", { numero: d.numero });
  assert.equal((await m.ler(d)).estado, "spec-para-aprovar");
  await toque(`callback_data: ${m.noTelegram.at(-1)[4].at(-1).dado}`);
  falou(`cancela a #${d.numero}`); await pelo(direto, "cancelar", { numero: d.numero });
  assert.equal((await m.ler(d)).estado, "cancelado");
});

comBanco("Telegram sem bot: a confirmação que não chegou ao dono não fica de pé", async (t, banco) => {
  const m = chat(t, banco), c = await m.comPlano({ origem: null }), rotas = m.rotas;
  const tarefas = criarTarefasDoChat({ raiz: m.raiz, banco, rotas, mandarNoTelegram: async () => { throw new Error("fora do ar"); } });
  tarefas.falou({ entrada: "ana--dev", pessoa: PESSOA, agente: "dev", texto: "e aí?" });
  await assert.rejects(tarefas.peloGateway({ chave: "agent:ana--dev:telegram:direct:111", pessoa: PESSOA }, "tarefa_aprovar_plano", { numero: c.numero }), recusa(503));
  assert.deepEqual(await rotas.confirmacoes.abertas({ pessoa: PESSOA }), []);
});

comBanco("API da conversa: tarefas e avisos prontos, um por fato, só da pessoa; o reinício não repete", async (t, banco) => {
  const m = chat(t, banco), c = await m.comPlano();
  await evento(banco, c.numero, "fato", { estado: "spec-para-aprovar", motivo: null, pr: null });
  await m.comPlano({ pessoa: "bia" });
  const ler = (dono = PESSOA) => m.rotas.ler("/api/esteira/conversa", new URLSearchParams({ conversa: CHAT }), { dono });
  const { tarefas, avisos } = await ler();
  assert.deepEqual(tarefas.map((x) => [x.numero, x.papeis[0].nome, x.acao.tipo]), [[c.numero, "PM", "aprovar"]]);
  assert.deepEqual(avisos.map((a) => [a.tipo, a.numero, a.aberto]), [["criada", c.numero, false], ["plano", c.numero, true]]);
  await m.esteira.recuperar();
  assert.deepEqual((await ler()).avisos.map((a) => a.id), avisos.map((a) => a.id));
  const { agora, ...vazia } = await m.rotas.ler("/api/esteira/conversa", new URLSearchParams({ conversa: S(9) }), { dono: PESSOA });
  assert.deepEqual(vazia, { tarefas: [], avisos: [], confirmacoes: [] }); assert.ok(Math.abs(Date.parse(agora) - Date.now()) < 60_000);
  await assert.rejects(m.rotas.ler("/api/esteira/conversa", new URLSearchParams({ conversa: "x" }), { dono: PESSOA }), recusa(400));
});

comBanco("com o chat desligado as ferramentas não existem, mesmo com o token na mão", async (t, banco) => {
  const m = chat(t, banco), usar = m.disse("arruma o login"), arq = join(m.raiz, "config", "agentes.json");
  const d = JSON.parse(readFileSync(arq, "utf8")); delete d.agentes.dev.esteira.chat; writeFileSync(arq, JSON.stringify(d));
  await assert.rejects(usar("listar"), recusa(404, /desligadas/));
  await assert.rejects(usar("criar", { pedido: "x" }), recusa(404));
  assert.equal(await m.rotas.escrever("/api/esteira/confirmacao", { id: randomUUID(), sim: true }, { dono: PESSOA }), undefined);
  assert.equal(await m.tarefas.doTelegram({ pessoa: PESSOA, agente: "dev", texto: "confirmar 000000000000" }), null);
  assert.equal((await eventos(banco, 1)).length, 0);
});

comBanco("pedir mudança não responde a pergunta do repo, e retomar não desfaz nada pelo dono", async (t, banco) => {
  const m = chat(t, banco), sem = await criarCard(banco, { agente: "dev", pessoa: PESSOA, repo: null, projeto: null, titulo: "Site novo", pedido: "Site novo", conversa: randomUUID(), origem: CHAT });
  await mudar(banco, sem.numero, { estado: "grill", etapa: "grill" });
  await evento(banco, sem.numero, "pergunta", { id: `repo-${randomUUID()}`, perguntas: [{ question: "Em qual repo?", options: [{ label: "Criar o repo privado acme/site" }] }] });
  await assert.rejects(m.disse("muda o fundo do site")("pedir_mudanca", { numero: sem.numero, texto: "Criar o repo privado acme/site" }), recusa(409, /dúvida aberta/));
  assert.deepEqual([(await m.ler(sem)).repo, m.criados.length], [null, 0]);
  const c = await criarCard(banco, { agente: "dev", pessoa: PESSOA, repo: "acme/x", projeto: "x", titulo: "Troca o botão", pedido: "Troca o botão", conversa: randomUUID(), origem: CHAT });
  await mudar(banco, c.numero, { estado: "travou", etapa: "qa", motivo: "O QA quer desfazer." });
  await evento(banco, c.numero, "pergunta", { id: `desfazer-${randomUUID()}`, perguntas: [{ question: "Manter ou desfazer?", options: [{ label: "Manter o que fiz" }, { label: "Desfazer" }] }] });
  await assert.rejects(m.disse("continua a do botão")("retomar", { numero: c.numero }), recusa(409, /dúvida aberta/));
  assert.equal((await m.ler(c)).estado, "travou");
});
