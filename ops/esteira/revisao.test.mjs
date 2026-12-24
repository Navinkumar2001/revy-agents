// A revisão do card: Review e Segurança juntos, só leitura, cada um no seu processo, com o resultado de um a salvo do outro.
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { evento } from "./cards.mjs";
import { corpoDaPR } from "./esteira.mjs";
import { pastaDeTrabalho } from "./pasta.mjs";
import { criarVagas } from "../claude-code/vagas.mjs";
import { GB, NADA, S, achado, ate, comBanco, fala, montar, nunca, portao } from "../testes/esteira-de-teste.mjs";

comBanco("padrão de agente novo: Dev, depois Review e Segurança ao mesmo tempo no mesmo commit, depois QA e PR; o servidor grava os relatórios", async (t, banco) => {
  const p = portao(), abertas = new Set();
  const espera = (txt) => async (o) => { abertas.add(o.etapa); if (abertas.size === 2) p.abrir(); await p.p; return fala(txt); };
  const m = montar(t, banco, { rodar: { review: espera(`Pronto.\n\n${NADA}`), seguranca: espera(NADA) } });
  const c = await m.card();
  await m.rodada();
  assert.equal((await m.ler(c)).estado, "pr-pronta");
  assert.equal(m.juntos(), 2);
  assert.deepEqual([m.etapas()[0], m.etapas().slice(1, 3).sort(), m.etapas()[3]], ["dev", ["review", "seguranca"], "qa"]);
  const [rev, seg] = ["review", "seguranca"].map((e) => m.chamadas.find((x) => x.etapa === e));
  assert.notEqual(rev.sessao, seg.sessao);
  assert.match(rev.texto, /A segurança é conferida à parte/);
  assert.match(m.arquivo(c, "review.md"), /^## Findings\nNone\.\n$/);
  assert.match(m.arquivo(c, "seguranca.md"), /^## Findings\nNone\.\n$/);
  assert.deepEqual((await m.tipos(c, "etapa")).slice(1, 3).map((e) => e.commit), ["a000001", "a000001"]);
  assert.equal((await m.tipos(c, "seguranca"))[0].commit, "a000001");
  assert.equal(m.entregas[0].cabeca, "a000001");
  assert.match(m.entregas[0].corpo, /## Security review\n\nNo findings\.\n/);
  assert.ok(!m.conversa.some((x) => /## Findings/.test(x.texto)), "o relatório não vira fala");
  assert.ok(m.conversa.some((x) => x.texto === "Pronto."));
});

comBanco("os dois reprovam: esperam um ao outro e o Dev recebe uma volta só, com os achados dos dois; na segunda, cada um relê o que mudou", async (t, banco) => {
  const m = montar(t, banco, { rodar: { review: (o, n) => fala(n === 1 ? achado("R1") : NADA), seguranca: (o, n) => fala(n === 1 ? achado("S1", "src/b.mjs:9", "comando montado com a entrada") : NADA) } });
  const c = await m.card();
  await m.rodada();
  const v = await m.ler(c);
  assert.deepEqual([v.estado, v.etapa, v.volta], ["na-fila", "dev", 1]);
  assert.equal(v.motivo, "Review e Segurança: achados R1 e S1 bloqueantes");
  assert.equal(Object.keys(v.falhas).length, 2);
  assert.deepEqual((await m.tipos(c, "volta")).map((x) => [x.origem, x.conferentes, x.itens.map((i) => i.id)]), [["review", ["review", "seguranca"], ["R1", "S1"]]]);
  assert.ok(!m.etapas().includes("qa"), "o QA só roda com os dois passando");
  await m.rodada();
  assert.match(m.chamadas.filter((x) => x.etapa === "dev")[1].texto, /O Review e a Segurança acharam estes bloqueantes[^\n]*:\n- R1 [^\n]*\n- S1 \[blocking\] src\/b\.mjs:9 — comando montado/);
  assert.equal((await m.ler(c)).estado, "pr-pronta");
  assert.deepEqual(m.diffs.filter((d) => d.desde).map((d) => [basename(d.arquivo), d.desde]).sort(), [["diff-novo-review.patch", "a000001"], ["diff-novo-seguranca.patch", "a000001"]]);
  assert.equal(m.etapas().filter((e) => e === "qa").length, 1);
});

const LEVE = (id, local = "src/c.mjs:7", texto = "busca não acha com hífen") => `- ${id} [non-blocking] ${local} — ${texto}`;
const doDev = (m) => m.chamadas.filter((x) => x.etapa === "dev").map((x) => x.texto);

comBanco("um grave volta ao Dev com os leves dos dois lados; os leves não pesam no motivo nem nos freios", async (t, banco) => {
  const m = montar(t, banco, { rodar: {
    review: (o, n) => fala(n === 1 ? `${achado("R1")}\n${LEVE("R2")}` : NADA),
    seguranca: (o, n) => fala(n === 1 ? `## Findings\n${LEVE("S1", "src/d.mjs:3", "sessão antiga volta a valer")}` : NADA),
  } });
  const c = await m.card();
  await m.rodada();
  const v = await m.ler(c);
  assert.deepEqual([v.estado, v.etapa, v.volta, v.motivo], ["na-fila", "dev", 1, "Review: achado R1 bloqueante"]);
  assert.equal(Object.keys(v.falhas).length, 1);
  await m.rodada();
  assert.match(doDev(m)[1], /acharam estes bloqueantes[^\n]*:\n- R1 [^\n]*\n\nNa mesma volta, estes pontos menores\.[^\n]*:\n- R2 \[non-blocking\] src\/c\.mjs:7 — busca não acha com hífen\n- S1 \[non-blocking\]/);
  assert.equal((await m.ler(c)).estado, "pr-pronta");
});

comBanco("só leves: uma rodada de correção antes do QA e da PR, e só uma, mesmo que a revisão ache outro depois", async (t, banco) => {
  const m = montar(t, banco, { rodar: { review: (o, n) => fala(`## Findings\n${LEVE(`R${n}`, `src/c.mjs:${n}`, `ponto ${n}`)}`) } });
  const c = await m.card();
  await m.rodada();
  const v = await m.ler(c);
  assert.deepEqual([v.estado, v.etapa, v.volta], ["na-fila", "dev", 0]);
  assert.ok(!m.etapas().includes("qa"), "o QA vê o código já corrigido");
  await m.rodada();
  assert.match(doDev(m)[1], /O Review achou estes pontos menores, que não impedem a entrega\.[^\n]*:\n- R1 \[non-blocking\]/);
  assert.doesNotMatch(doDev(m)[1], /bloqueantes/);
  assert.equal((await m.ler(c)).estado, "pr-pronta");
  assert.equal(doDev(m).length, 2);
  assert.match(m.entregas[0].corpo, /## Review\n\n- R2 src\/c\.mjs:2 — ponto 2\n/, "o que sobrou aparece na PR");
});

comBanco("o que a Segurança deixou: em repo público a PR diz só quantos são; no repo privado do dono, quais", async (t, banco) => {
  const m = montar(t, banco, { rodar: { seguranca: () => fala(`## Findings\n${LEVE("S1", "src/d.mjs:3", "sessão antiga volta a valer")}`) } });
  await m.card();
  await m.rodada();
  await m.rodada();
  assert.match(m.entregas[0].corpo, /## Security review\n\nNo open blocking findings\. 1 finding is recorded on the card\.\n/);
  assert.doesNotMatch(m.entregas[0].corpo, /sessão antiga/);
  const seguranca = `## Findings\n${LEVE("S1", "src/d.mjs:3", "sessão antiga volta a valer")}\n`;
  assert.match(corpoDaPR({}, { seguranca, privado: true }), /No open blocking findings\.\n\n- S1 src\/d\.mjs:3 — sessão antiga volta a valer\n/);
});

comBanco("só leves e o Dev não muda nada, discordando: o card segue até a PR, sem travar", async (t, banco) => {
  let n = 0;
  const m = montar(t, banco, { rodar: { dev: () => { if (++n === 2) { m.git.mudou = false; return fala("Deixei como está.\nDiscordo de R1: é gosto"); } return fala("feito"); }, review: () => fala(`## Findings\n${LEVE("R1")}`) } });
  const c = await m.card();
  await m.rodada();
  await m.rodada();
  assert.equal((await m.ler(c)).estado, "pr-pronta");
  assert.equal((await m.tipos(c, "discordancia")).length, 0);
  assert.equal((await m.ler(c)).semProgresso ?? 0, 0);
});

comBanco("só a Segurança reprova e o conserto é só de estilo: ela e o Review conferem; com o Review ligado o commit novo sempre é visto", async (t, banco) => {
  const m = montar(t, banco, { rodar: { seguranca: (o, n) => fala(n === 1 ? achado("S1") : NADA) } });
  m.git.entre = ["a.css"];
  const c = await m.card();
  await m.rodada();
  assert.equal((await m.ler(c)).motivo, "Segurança: achado S1 bloqueante");
  assert.ok((await m.tipos(c, "andamento")).some((x) => x.chave === "seguranca-devolveu"));
  await m.rodada();
  assert.equal((await m.ler(c)).estado, "pr-pronta");
  assert.deepEqual([m.etapas().filter((e) => e === "review").length, m.etapas().filter((e) => e === "seguranca").length], [2, 2]);
});

comBanco("sem memória, sem vaga ou sem folga nos processos: um depois do outro, com o mesmo resultado", async (t, banco) => {
  for (const [nome, extra] of [["memória", { recursos: async () => ({ livre: 2 * GB, total: 8 * GB }) }], ["sem medida", { recursos: async () => null }], ["vaga", { vagas: criarVagas({ maximo: 1 }) }], ["freio", { freios: { processos: 1 } }]]) {
    const m = montar(t, banco, { ...extra, rodar: { review: () => fala(achado("R1")), seguranca: () => fala(achado("S1")) } });
    const c = await m.card();
    await m.rodada();
    assert.equal(m.juntos(), 1, nome);
    assert.deepEqual(m.etapas(), ["dev", "review", "seguranca"], nome);
    assert.deepEqual((await m.tipos(c, "volta"))[0].conferentes, ["review", "seguranca"], nome);
    await m.esteira.cancelar(c.numero);
  }
});

comBanco("um lado cai e o outro termina: o card trava pelo que caiu e o Retomar roda só ele", async (t, banco) => {
  const m = montar(t, banco, { rodar: { review: (o, n) => { if (n === 1) throw new Error("ficou 30 minutos sem responder"); return fala(NADA); } } });
  const c = await m.card();
  await m.rodada();
  const v = await m.ler(c);
  assert.deepEqual([v.estado, v.etapa], ["travou", "review"]);
  assert.match(v.motivo, /30 minutos/);
  assert.equal((await m.tipos(c, "seguranca")).length, 1, "o resultado da Segurança ficou");
  assert.equal(m.esteira.vivo(c.numero), false);
  await m.esteira.retomar({ numero: c.numero });
  await m.rodada();
  assert.equal((await m.ler(c)).estado, "pr-pronta");
  assert.deepEqual(m.etapas().filter((e) => e !== "dev" && e !== "qa").sort(), ["review", "review", "seguranca"]);
});

comBanco("limite da conta num lado depois de o outro reprovar: volta à fila, retoma só ele na mesma sessão, e a volta leva os achados dos dois", async (t, banco) => {
  const voltaEm = Date.now() + 3_600_000;
  const m = montar(t, banco, { rodar: { review: () => fala(achado("R1")), seguranca: (o, n) => (n === 1 ? { limite: { voltaEm }, texto: "", textos: [] } : fala(achado("S1"))) } });
  const c = await m.card();
  await m.rodada();
  const v = await m.ler(c);
  assert.deepEqual([v.estado, v.retomarEm.getTime()], ["na-fila", voltaEm]);
  assert.equal((await m.tipos(c, "volta")).length, 0, "espera a Segurança");
  await m.rodada(voltaEm + 1000);
  const segs = m.chamadas.filter((x) => x.etapa === "seguranca");
  assert.deepEqual([segs.length, segs[1].primeira, segs[1].sessao], [2, false, segs[0].sessao]);
  assert.equal(m.etapas().filter((e) => e === "review").length, 1);
  assert.deepEqual((await m.tipos(c, "volta")).map((x) => x.itens.map((i) => i.id)), [["R1", "S1"]]);
});

comBanco("Parar no meio: corta os dois processos, guarda o que um já tinha achado e o Retomar só roda o outro, na sessão dele", async (t, banco) => {
  let vez = 0;
  const m = montar(t, banco, { rodar: { seguranca: async () => { if (++vez === 1) await nunca(); return fala(NADA); } } });
  const c = await m.card();
  await m.esteira.tique();
  await ate(async () => (await m.tipos(c, "review")).length === 1);
  await m.esteira.parar(c.numero);
  await m.esteira.ocioso();
  const v = await m.ler(c);
  assert.deepEqual([v.estado, v.motivo, m.esteira.vivo(c.numero)], ["travou", "Você parou o card.", false]);
  assert.equal(m.chamadas.filter((x) => x.etapa === "seguranca")[0].sinal.aborted, true);
  await m.esteira.retomar({ numero: c.numero });
  await m.rodada();
  assert.equal((await m.ler(c)).estado, "pr-pronta");
  const segs = m.chamadas.filter((x) => x.etapa === "seguranca");
  assert.deepEqual([segs.length, segs[1].sessao, segs[1].primeira], [2, segs[0].sessao, false]);
  assert.equal(m.etapas().filter((e) => e === "review").length, 1);
});

comBanco("Parar com os dois rodando: os dois sinais abortam e nada roda sozinho depois", async (t, banco) => {
  const m = montar(t, banco, { rodar: { review: nunca, seguranca: nunca } });
  const c = await m.card();
  await m.esteira.tique();
  await ate(() => m.chamadas.length === 3);
  await m.esteira.parar(c.numero);
  await m.esteira.ocioso();
  assert.ok(m.chamadas.slice(1).every((x) => x.sinal.aborted));
  await m.rodada();
  assert.equal(m.chamadas.length, 3);
});

comBanco("reinício do servidor no meio: mata os dois processos que sobraram e só o lado que não fechou volta", async (t, banco) => {
  const velho = montar(t, banco, { rodar: { review: async (o) => { o.aoProcesso({ pid: 111 }); return fala(NADA); }, seguranca: async (o) => { o.aoProcesso({ pid: 222 }); await nunca(); } } });
  const c = await velho.card();
  await velho.esteira.tique();
  await ate(async () => (await velho.tipos(c, "review")).length === 1 && (await velho.tipos(c, "processo")).length === 2);
  const mortos = [];
  const novo = montar(t, banco, { raiz: velho.raiz, matarOrfao: async (o) => { mortos.push(o); return "morreu"; } });
  novo.git.cabeca = velho.git.cabeca;
  await novo.esteira.recuperar();
  const sessao = (e) => velho.chamadas.find((x) => x.etapa === e).sessao;
  assert.deepEqual(mortos.map((x) => [x.pid, x.marca]).sort(), [[111, sessao("review")], [222, sessao("seguranca")]]);
  await novo.rodada();
  assert.deepEqual(novo.etapas(), ["seguranca", "qa"]);
  assert.deepEqual([novo.chamadas[0].sessao, novo.chamadas[0].primeira], [sessao("seguranca"), false]);
  assert.equal((await novo.ler(c)).estado, "pr-pronta");
});

comBanco("um processo que não morreu depois do reinício trava o card em vez de abrir outro por cima", async (t, banco) => {
  const m = montar(t, banco, { matarOrfao: async ({ pid }) => (pid === 222 ? "nao-morreu" : "morreu") });
  const c = await m.card({ estado: "fazendo", etapa: "review", despacho: "d1", sessao: S(1) });
  await evento(banco, c.numero, "processo", { etapa: "review", pid: 111, sessao: S(1), despacho: "d1" });
  await evento(banco, c.numero, "processo", { etapa: "seguranca", pid: 222, sessao: S(2), despacho: "d1" });
  await m.esteira.recuperar();
  assert.match((await m.ler(c)).motivo, /O processo 222 deste card sobreviveu/);
});

comBanco("relatório ilegível: reabre só aquele lado, duas vezes no máximo, na mesma sessão", async (t, banco) => {
  const m = montar(t, banco, { rodar: { seguranca: (o, n) => fala(n === 1 ? "terminei, tudo certo" : NADA) } });
  const c = await m.card();
  await m.rodada();
  assert.equal((await m.ler(c)).estado, "pr-pronta");
  const segs = m.chamadas.filter((x) => x.etapa === "seguranca");
  assert.deepEqual([segs.length, segs[1].primeira, segs[1].sessao], [2, false, segs[0].sessao]);
  const nunca2 = montar(t, banco, { rodar: { seguranca: () => fala("nada") } });
  const d = await nunca2.card();
  await nunca2.rodada();
  const v = await nunca2.ler(d);
  assert.deepEqual([v.estado, v.etapa], ["travou", "seguranca"]);
  assert.match(v.motivo, /não fechou duas vezes/);
});

comBanco("sessão que o Claude Code não acha: o segundo lado recomeça do zero sem mexer no primeiro", async (t, banco) => {
  const m = montar(t, banco, { rodar: { seguranca: (o) => (o.primeira ? fala(NADA) : { erro: "No conversation found with session ID" }) } });
  const c = await m.card({ etapa: "review", retomar: true, sessao: S(3) });
  await evento(banco, c.numero, "checagem", { ok: true, cabeca: "a000001" });
  await evento(banco, c.numero, "etapa", { etapa: "review", nova: true, sessao: S(3), commit: "a000001", foto: [] });
  await evento(banco, c.numero, "etapa", { etapa: "seguranca", nova: true, sessao: S(4), commit: "a000001", foto: [] });
  await m.rodada();
  assert.equal((await m.ler(c)).estado, "pr-pronta");
  assert.equal(m.chamadas.find((x) => x.etapa === "review").sessao, S(3));
  assert.deepEqual(m.chamadas.filter((x) => x.etapa === "seguranca").map((x) => x.primeira), [false, true]);
});

comBanco("card no meio do caminho na hora do deploy: QA ou Review da ordem antiga seguem até a PR, com a Segurança no caminho", async (t, banco) => {
  const antigos = async (m, campos, mais = []) => {
    const c = await m.card(campos);
    await evento(banco, c.numero, "etapa", { etapa: "dev", nova: true });
    await evento(banco, c.numero, "checagem", { ok: true, cabeca: "a000001" });
    for (const [tipo, dados] of mais) await evento(banco, c.numero, tipo, dados);
    return c;
  };
  const qa = ["etapa", { etapa: "qa", nova: true, foto: [] }], passou = ["qa", { criterios: [] }], review = ["etapa", { etapa: "review", nova: true, foto: [] }];
  for (const [nome, campos, mais, esperado] of [
    ["QA na fila", { etapa: "qa" }, [], ["qa", "review", "seguranca"]],
    ["QA no meio", { etapa: "qa", retomar: true, sessao: S(5) }, [qa], ["qa", "review", "seguranca"]],
    ["Review no meio, QA já verde", { etapa: "review", retomar: true, sessao: S(6) }, [qa, passou, review], ["review", "seguranca"]],
  ]) {
    const m = montar(t, banco);
    const c = await antigos(m, campos, mais);
    await m.rodada(); await m.rodada();
    assert.equal((await m.ler(c)).estado, "pr-pronta", nome);
    assert.deepEqual(m.etapas().sort(), esperado, nome);
    if (campos.sessao) assert.ok(m.chamadas.some((x) => x.sessao === campos.sessao && !x.primeira), nome);
  }
});

comBanco("Dev discorda de um achado da Segurança: o dono descarta e ele não volta", async (t, banco) => {
  const m = montar(t, banco, { rodar: { dev: (o, n) => fala(n === 2 ? "Discordo de S1: já é validado antes" : "feito"), seguranca: () => fala(achado("S1", "src/a.mjs:4", "entrada sem conferir")) } });
  const c = await m.card();
  await m.rodada(); await m.rodada();
  assert.equal((await m.ler(c)).motivo, "O Dev discorda do achado S1. Decida no card.");
  await m.esteira.decidirAchado({ numero: c.numero, achado: "s1", decisao: "descartar", texto: "ok assim" });
  await m.rodada();
  assert.equal((await m.ler(c)).estado, "pr-pronta");
  assert.match(m.chamadas.filter((x) => x.etapa === "seguranca").at(-1).texto, /O dono já descartou estes achados; não repita: S1/);
  assert.doesNotMatch(m.entregas[0].corpo, /S1|ok assim/, "nada do achado de segurança na PR");
});

comBanco("a mesma falha de segurança três vezes trava, com três voltas contadas", async (t, banco) => {
  const m = montar(t, banco, { rodar: { review: (o, n) => fala(n === 1 ? achado("R1") : NADA), seguranca: () => fala(achado("S1")) } });
  const c = await m.card();
  for (let i = 0; i < 3; i++) await m.rodada();
  const v = await m.ler(c);
  assert.deepEqual([v.estado, v.motivo, v.volta], ["travou", "a mesma falha 3 vezes", 3]);
});

comBanco("mensagem do dono com os dois rodando vai a um só; se ele já acabou, ao outro", async (t, banco) => {
  const recebidas = [], fim = portao(), revAcaba = portao();
  const ouvir = (etapa, espera) => async (o) => { o.aoControle({ enviar: (txt, id, dono) => { recebidas.push([etapa, dono]); return true; }, interromper() {} }); await espera; return fala(NADA); };
  const m = montar(t, banco, { rodar: { review: ouvir("review", revAcaba.p), seguranca: ouvir("seguranca", fim.p) } });
  const c = await m.card();
  await m.esteira.tique();
  await ate(() => m.chamadas.length === 3);
  await m.esteira.mensagem({ numero: c.numero, texto: "um" });
  revAcaba.abrir();
  await ate(async () => (await m.tipos(c, "review")).length === 1);
  await new Promise((r) => setTimeout(r, 50));
  await m.esteira.mensagem({ numero: c.numero, texto: "dois" });
  fim.abrir();
  await m.esteira.ocioso();
  assert.deepEqual(recebidas, [["review", "um"], ["seguranca", "dois"]]);
});

comBanco("diff que não sai: o card trava com o motivo, sem abrir processo de revisão", async (t, banco) => {
  const m = montar(t, banco, { ciclo: { diffDoCard: async () => ({ erro: "git diff falhou" }) } });
  const c = await m.card();
  await m.rodada();
  const v = await m.ler(c);
  assert.deepEqual([v.estado, v.etapa], ["travou", "review"]);
  assert.match(v.motivo, /diff do card/);
  assert.deepEqual(m.etapas(), ["dev"]);
  assert.equal(existsSync(join(pastaDeTrabalho(m.raiz, c.numero), "review.md")), false);
});

comBanco("linguagem que não roda aqui: o aviso vai ao dono, a revisão só leitura e o QA o recebem, nada volta ao Dev e a PR o repete", async (t, banco) => {
  const m = montar(t, banco, { detectar: () => ({ semFerramenta: true, avisos: [{ lingua: "Go", ferramenta: "Go" }] }), ciclo: { estadoDe: () => ({ worktree: "/wt", faltas: [{ texto: "Não consegui baixar os submódulos deste repo: o que depende deles não foi conferido.", ingles: "Submodules missing." }] }) } });
  const c = await m.card();
  writeFileSync(join(m.raiz, "Projects", "x", "INSTRUCOES.md"), "# x\n\nRepo: acme/x\n");
  await m.rodada();
  assert.equal((await m.ler(c)).estado, "pr-pronta");
  assert.equal((await m.tipos(c, "volta")).length, 0);
  const frase = "Não consegui rodar os testes de Go: Go não está instalado aqui.";
  for (const etapa of ["review", "seguranca", "qa"]) {
    const { texto } = m.chamadas.find((x) => x.etapa === etapa);
    assert.ok(texto.includes(`- ${frase}`) && texto.includes("- Não consegui baixar os submódulos"), etapa);
    assert.match(texto, /não trate isso como achado/, etapa);
  }
  assert.doesNotMatch(m.chamadas.find((x) => x.etapa === "dev").texto, /Nem todos os testes rodaram/);
  assert.ok((await m.tipos(c, "aviso")).some((a) => a.texto === frase));
  assert.match(m.entregas[0].corpo, /The Go tests were not run: Go is not installed on this machine\./);
  assert.match(m.entregas[0].corpo, /## Security review/);
});

comBanco("Segurança desligada: a normal não a roda, a cuidadosa roda; a rápida nunca, mesmo ligada", async (t, banco) => {
  for (const [nivel, etapas, esperado] of [
    ["normal", { seguranca: false }, ["dev", "review", "qa"]],
    ["cuidadosa", { seguranca: false }, ["dev", "review", "seguranca", "qa"]],
    ["rapida", { seguranca: true }, ["dev", "review"]],
  ]) {
    const m = montar(t, banco, { etapas });
    const c = await m.card({ nivel });
    await m.rodada();
    assert.equal((await m.ler(c)).estado, "pr-pronta", nivel);
    assert.deepEqual(m.etapas().sort(), esperado.sort(), nivel);
  }
});

comBanco("arrumar antes: os achados que sobraram voltam ao Dev uma vez, sem pesar nos freios, a revisão relê e a mesma PR é atualizada", async (t, banco) => {
  let n = 0;
  const m = montar(t, banco, { rodar: { review: () => fala(`## Findings\n${LEVE(`R${++n}`, `src/c.mjs:${n}`, `ponto ${n}`)}`) } });
  const c = await m.card();
  await m.rodada();
  await m.rodada();
  const pronta = await m.ler(c);
  assert.equal(pronta.estado, "pr-pronta");
  const visto = (await m.tipos(c, "pr")).at(-1).commit;
  assert.ok(visto);
  await assert.rejects(m.esteira.arrumarSobras({ numero: c.numero, commit: "outro" }), { status: 409, message: "A PR mudou desde que você viu. Confira de novo." });
  await assert.rejects(m.esteira.arrumarSobras({ numero: c.numero }), { status: 409 });
  assert.equal((await m.ler(c)).estado, "pr-pronta");
  // Clique duplo, ou duas abas: só um passa.
  const dois = await Promise.allSettled([1, 2].map(() => m.esteira.arrumarSobras({ numero: c.numero, commit: visto })));
  assert.deepEqual(dois.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(dois.find((r) => r.status === "rejected").reason.status, 409);
  await assert.rejects(m.esteira.arrumarSobras({ numero: c.numero, commit: visto }), { status: 409 });
  const naFila = await m.ler(c);
  assert.deepEqual([naFila.estado, naFila.etapa, naFila.volta, naFila.semProgresso], ["na-fila", "dev", 0, 0]);
  const voltas = await m.tipos(c, "volta");
  assert.equal(voltas.length, 2);
  assert.deepEqual([voltas[1].soLeves, voltas[1].contarProgresso, voltas[1].itens.map((i) => i.id)], [true, false, ["R2"]]);
  await m.rodada();
  assert.match(doDev(m)[2], /pontos menores[^\n]*:\n- R2 \[non-blocking\]/);
  // O que sobrou de novo espera o dono: nada volta sozinho.
  const depois = await m.ler(c);
  assert.deepEqual([depois.estado, depois.volta], ["pr-pronta", 0]);
  assert.equal(doDev(m).length, 3);
  assert.equal(m.entregas.length, 2);
  assert.notEqual((await m.tipos(c, "pr")).at(-1).commit, visto);
  await assert.rejects(m.esteira.arrumarSobras({ numero: c.numero, commit: visto }), { status: 409 }, "a tela velha não vale");
  assert.equal((await m.tipos(c, "volta")).length, 2);
});

comBanco("arrumar antes sem nada em aberto é recusado", async (t, banco) => {
  const m = montar(t, banco, { rodar: { review: () => fala(NADA) } });
  const c = await m.card();
  await m.rodada();
  await assert.rejects(m.esteira.arrumarSobras({ numero: c.numero, commit: (await m.tipos(c, "pr")).at(-1).commit }), { status: 409, message: "Não há mais achados em aberto." });
});
