// A esteira inteira de mentira dos testes ops/esteira/esteira-*.test.mjs: raiz, home, git, checagem e `claude` falsos, com banco de teste.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bancoDeTeste } from "./banco-teste.mjs";
import { criarCard as novoCard, evento, eventos, lerCard, mudar } from "../esteira/cards.mjs";
import { criarEsteira } from "../esteira/esteira.mjs";
import { pastaDeTrabalho } from "../esteira/pasta.mjs";
import { definirBrain } from "../esteira/config.mjs";

// O brain é o repo do workspace (remote origin); nos testes é fixo.
definirBrain("gustavocardoso/gustavo-brain");

export const SKILLS = ["grilling", "research-skills-matt", "domain-modeling", "to-spec", "to-tickets", "frontend-design", "prototype", "codebase-design",
  "implement", "tdd", "ponytail", "diagnosing-bugs", "receiving-code-review", "verification-before-completion", "code-review", "ponytail-review"];
export const MARCADOR = (m = {}) => `<!-- esteira ${JSON.stringify({ tipo: "feature", tamanho: "medio", tela: false, checagem: "npm test", preparo: "", ...m })} -->`;
export const SPEC = "# Spec\n\nExporta o relatório.\n\n## Critérios de aceite\n\n1. Exporta em CSV.\n   Como verificar: clicar em Exportar.\n";
export const PEDIDO = { pessoa: "gustavo", agente: "dev", repo: "acme/app", pedido: "Botão de exportar\nNa tela de relatórios." };
// O que o gh do servidor diz de acme/app: pode empurrar, não arquivado.
export const ALCANCA = { ok: true, permissao: "WRITE", arquivado: false, privado: false, dono: "acme", slug: "acme/app" };
// Fixture do cliente do dono (o padrão do cliente.json é vazio): todo montar grava esta esteira, e `cliente.esteira` a troca.
export const ESTEIRA_DO_DONO = { donosMain: ["gustavocardoso"], orgsBarradas: ["AcmeLabs"], qaBarrado: ["AcmeLabs/caixa-de-ferramentas"] };
// O repo dos cards de cardEm, privado e de um dono de donosMain (a fixture acima): só ele leva o link do painel na PR.
export const DO_DONO = { ok: true, permissao: "ADMIN", arquivado: false, privado: true, dono: "gustavocardoso", slug: "gustavocardoso/x" };
export const cancelado = () => Object.assign(new Error("cancelado"), { cancelado: true });
export const nunca = () => new Promise(() => {});

export function pasta(t, prefixo) {
  const p = mkdtempSync(join(tmpdir(), prefixo));
  t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return p;
}
export function skill(base, nome) { mkdirSync(join(base, nome), { recursive: true }); writeFileSync(join(base, nome, "SKILL.md"), `# ${nome}\n`); }
export async function ate(cond, ms = 5000) {
  const fim = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > fim) throw new Error("a condição não chegou");
    await new Promise((r) => setTimeout(r, 10));
  }
}

// qa.md com um resultado por critério ({ 1: "pass", 2: "fail" }) e review.md com os achados (linhas prontas) ou `None.`.
export const QA = (res = { 1: "pass" }, prints = {}) => `## Summary\nAdds the CSV export.\n## Criteria\n${Object.entries(res)
  .map(([n, r]) => `- C${n} [${r}] Critério ${n} — evidence: visto no teste ${n}${prints[n] ? ` (print: ${prints[n]})` : ""}`).join("\n")}\n`;
export const REVIEW = (...achados) => `## Findings\n${achados.length ? achados.join("\n") : "None."}\n`;
export const relata = (txt) => ({ texto: txt, textos: [txt], erro: null });
export const PADRAO = {
  grill: (o) => writeFileSync(join(o.extraDirs[0], "decisoes.md"), `# Decisões\n\n${MARCADOR()}\n`),
  produto: (o) => writeFileSync(join(o.extraDirs[0], "spec.md"), SPEC),
  design: (o) => writeFileSync(join(o.extraDirs[0], "design.html"), "<!doctype html><html><body>Relatórios</body></html>\n"),
  dev: () => ({ texto: "feito\nCommit: Add CSV export", textos: ["feito\nCommit: Add CSV export"], erro: null }),
  qa: (o) => writeFileSync(join(o.extraDirs[0], "qa.md"), QA()),
  // Quem revisa não grava arquivo: o relatório é a última fala.
  review: () => relata(REVIEW()),
  seguranca: () => relata(REVIEW()),
};
export const PR = "https://github.com/gustavocardoso/x/pull/1";

// Esteira com banco de teste, home e workspace temporários e um `rodarEtapa` falso: `rodar[etapa](o, chamada)` faz o
// papel do claude (grava arquivos na pasta do card, pergunta) e o sinal de abort derruba a rodada como o execucao faz.
// `etapas`: as da esteira do agente, sobre QA, Review e Segurança desligados (S8): cada teste liga o que trata.
// `cliente`: o config/cliente.json de teste. `git`: o HEAD falso (`cabeca`) e o que o descartarMudancas devolve.
export function montar(t, banco, { skills = SKILLS, esteira = {}, etapas = {}, cliente = null, contas = null, rodar = {}, alcanca = ALCANCA, ciclo = {}, checar = [], uso = {}, ...extra } = {}) {
  const raiz = pasta(t, "est-raiz-"), home = pasta(t, "est-home-");
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { dev: { nome: "Dev", personagem: "trabalho", faz: "programa", instrucoes: "x", modelo: "claude", contas: [], esteira: { etapas: { qa: false, review: false, seguranca: false, ...etapas }, ...esteira } } } }));
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ esteira: ESTEIRA_DO_DONO, ...(contas && { modulos: { contasClaude: true } }), ...cliente }));
  if (contas) writeFileSync(join(raiz, "config", "contas-claude.json"), JSON.stringify(contas));
  for (const s of skills) skill(join(home, ".claude", "skills"), s);
  const chamadas = [], regs = [], syncs = [], passos = [], timers = [], alcances = [];
  const rodarEtapa = async (o) => {
    chamadas.push(o);
    const fn = rodar[o.etapa] ?? PADRAO[o.etapa] ?? (() => {});
    const abortou = new Promise((_, rej) => { const f = () => rej(cancelado()); if (o.sinal.aborted) f(); else o.sinal.addEventListener("abort", f, { once: true }); });
    abortou.catch(() => {});
    const r = await Promise.race([Promise.resolve().then(() => fn(o, chamadas.length)), abortou]);
    return r ?? { texto: `fim ${o.etapa}`, textos: [`fim ${o.etapa}`], erro: null };
  };
  // A checagem falsa devolve os resultados de `checar` em ordem; acabou a lista, passa.
  const checagens = [], commits = [], wips = [], entregas = [], descartes = [], fila = [...checar];
  // Worktree falso: `novos` são os não rastreados, `sujo` diz se há rastreado mudado; `foto: null` faz o naoRastreados falhar.
  // `mudados`: os arquivos do card contra a main (null: o git falhou).
  const diffs = [];
  // Cada commit do Dev depois do primeiro muda o HEAD; `entre`: os arquivos que mudaram desde um commit anterior.
  const git = { cabeca: "c0ffee", historia: ["c0ffee"], entre: ["src/a.mjs"], naBranch: true, mudados: ["src/a.mjs"], novos: [], sujo: false, foto: true, descartar: null };
  const resultado = (o) => { checagens.push(o); return fila.length ? fila.shift() : { ok: true, saida: "ok", assinatura: "" }; };
  const e = criarEsteira({
    raiz, banco, home, claudeCode: { rodarEtapa },
    ciclo: {
      alcancaRepo: async (r) => { alcances.push(r); return alcanca; },
      estadoDe: () => ({ worktree: "/wt", escrita: true }),
      commitarCard: async (o) => { commits.push(o); if (commits.length > 1) { git.cabeca = `c0ffee${commits.length}`; git.historia.push(git.cabeca); } return { mudou: true }; },
      salvarWip: async (o) => { wips.push(o); return { mudou: true, commit: "abc1234" }; },
      entregarCard: async (o) => { entregas.push(o); return { pr: PR }; },
      naoRastreados: async () => (git.foto === null ? null : [...git.novos]),
      descartarMudancas: async (o) => {
        descartes.push(o);
        if (git.descartar) return git.descartar(o);
        const manter = Array.isArray(o.manter) ? o.manter : git.novos;
        const apagados = git.novos.filter((n) => !manter.includes(n));
        git.novos = git.novos.filter((n) => manter.includes(n));
        const descartou = git.sujo;
        git.sujo = false;
        return { descartou, novos: [...git.novos], ...(apagados.length && { apagados }) };
      },
      cabecaDoCard: async () => git.cabeca,
      arquivosMudados: async () => git.mudados,
      arquivosEntre: async () => git.entre,
      diffDoCard: async (o) => { diffs.push(o); return { ok: true }; },
      naBranch: async ({ commit }) => git.naBranch && git.historia.includes(commit),
      estadoDaPR: async () => null,
      mandarNaPadrao: async () => ({ main: "main", commit: "abc1234" }),
      ...ciclo,
    },
    checagem: { rodarChecagem: async (o) => resultado(o), checagemDoBrain: async (o) => resultado({ brain: true, ...o }) },
    base: { rodarNaBase: async () => null },
    limites: { ler: () => uso },
    sincronizar: async (o) => { syncs.push(o); return { status: "feito" }; },
    conversas: { registrar: async (p, c) => { regs.push([p, c]); return { id: c.id }; } },
    registrarPasso: (c, ev) => passos.push([c, ev]),
    temporizador: { definir: (fn, ms) => { const x = { fn, ms, vivo: true }; timers.push(x); return x; }, limpar: (x) => { if (x) x.vivo = false; } },
    // Sem as skills do motor por padrão: os testes de skill faltando valem como na VPS antiga. `skillsDoMotor` liga.
    skillsDoMotor: join(home, "sem-motor"),
    // Sem Chromium: o teste que trata a foto da tela passa o seu.
    fotografar: async () => ({ ok: false, motivo: "sem navegador no teste" }),
    recursos: async () => ({ livre: 32 * 1024 ** 3, total: 32 * 1024 ** 3 }),
    ...extra,
  });
  return { raiz, home, esteira: e, chamadas, regs, syncs, passos, timers, alcances, checagens, commits, wips, entregas, descartes, git, diffs };
}

// Card criado direto no banco, já em `na-fila` na etapa dev (como o aprovar deixa), com o spec na pasta e a checagem
// `npm test` no INSTRUCOES.md do projeto.
export async function cardEm(m, banco, campos = {}, { spec = SPEC, repo = "gustavocardoso/x", projeto = "x" } = {}) {
  mkdirSync(join(m.raiz, "Projects", projeto), { recursive: true });
  writeFileSync(join(m.raiz, "Projects", projeto, "INSTRUCOES.md"), `# ${projeto}\n\nRepo: ${repo}\nChecagem: \`npm test\`\nPreparo: \`\`\n`);
  const c = await novoCard(banco, { agente: "dev", pessoa: "gustavo", repo, projeto, titulo: "Botão de exportar", pedido: PEDIDO.pedido, conversa: randomUUID() });
  if (spec !== null) writeFileSync(join(pastaDeTrabalho(m.raiz, c.numero), "spec.md"), spec);
  return mudar(banco, c.numero, { estado: "na-fila", etapa: "dev", despacho: randomUUID(), tipo: "feature", tamanho: "medio", tela: false, ...campos });
}
export const vermelha = (saida, assinatura = "f1") => ({ ok: false, saida, assinatura });
export const rodada = async (m) => { await m.esteira.tique(); await m.esteira.ocioso(); };
export const tipos = async (banco, numero, tipo) => (await eventos(banco, numero)).filter((e) => e.tipo === tipo);

// Projects/<nome>/INSTRUCOES.md com a linha do repo: é por ela que o card acha o projeto no brain.
export function projetoNoBrain(m, nome, repo) {
  mkdirSync(join(m.raiz, "Projects", nome), { recursive: true });
  writeFileSync(join(m.raiz, "Projects", nome, "INSTRUCOES.md"), `# ${nome}\n\n- Repo: \`${repo}\`\n`);
}
export const perguntaDoRepo = async (banco, numero) => (await tipos(banco, numero, "pergunta")).find((e) => e.dados.id.startsWith("repo-"));

// Grill que fecha com `marcador` e, quando preciso, o spec curto.
export const grillCom = (marcador) => (o) => {
  writeFileSync(join(o.extraDirs[0], "decisoes.md"), `# Decisões\n\n${MARCADOR(marcador)}\n`);
  writeFileSync(join(o.extraDirs[0], "spec.md"), SPEC);
};

// Grill que marca o card com tela (true) ou sem (false); o resto segue o PADRAO.
export const comTela = (tela) => ({ grill: (o) => writeFileSync(join(o.extraDirs[0], "decisoes.md"), `# Decisões\n\n${MARCADOR({ tela })}\n`) });

// O projeto sem a linha Checagem: os comandos do card vêm do repo (o `detectar` faz o papel do detectarComandos).
export const semLinhaDeChecagem = (m, projeto = "x") => writeFileSync(join(m.raiz, "Projects", projeto, "INSTRUCOES.md"), `# ${projeto}\n\nRepo: gustavocardoso/${projeto}\n`);

// Card como o painel deixaria se morresse no meio da etapa: estado, despacho e sessão gravados e o evento `etapa`.
export async function noMeio(m, banco, campos) {
  const despacho = "despacho-velho";
  const sessao = randomUUID();
  const c = await cardEm(m, banco, { despacho, sessao, ...campos });
  await evento(banco, c.numero, "etapa", { etapa: c.etapa, despacho, nova: true });
  return { card: c, despacho, sessao };
}

// --- Entrega 2, Task 6: Dev -> checagem -> QA -> Review -> PR, freios, vaga, repo barrado no QA e discordâncias ---
export const TUDO = { qa: true, review: true };
export const SPEC2 = "# Spec\n\nExporta o relatório.\n\n## Critérios de aceite\n\n1. Exporta em CSV.\n   Como verificar: clicar em CSV.\n2. Exporta em PDF.\n   Como verificar: clicar em PDF.\n";
export const etapasDe = (m) => m.chamadas.map((c) => c.etapa);
// O Review e a Segurança partem juntos: quem chega primeiro ao `claude` varia. Aqui o Review vem antes.
export const emOrdem = (chamadas) => chamadas.map((c, i) => (c.etapa === "seguranca" && chamadas[i + 1]?.etapa === "review" ? chamadas[i + 1] : c.etapa === "review" && chamadas[i - 1]?.etapa === "seguranca" ? chamadas[i - 1] : c));
export const escrever = (o, nome, texto) => writeFileSync(join(o.extraDirs[0], nome), texto);

// QA e Review que reprovam na primeira rodada e passam na segunda.
export const DUAS_RODADAS = () => {
  let qas = 0, reviews = 0;
  return {
    qa: (o) => escrever(o, "qa.md", QA({ 1: "pass", 2: ++qas === 1 ? "fail" : "pass" })),
    review: (o) => escrever(o, "review.md", ++reviews === 1 ? REVIEW("- R1 [blocking] src/a.mjs:1 — quebra") : REVIEW()),
  };
};
export const ATE_O_FIM = async (m) => { for (let i = 0; i < 4; i++) await rodada(m); };

// GitHub falso do vigia de PR: `s` é o que ele devolve (mude entre os tiques); `chamadas` guarda cada leitura e o rerun.
export function falsoGitHub(o = {}) {
  const s = { eu: "gustavocardoso", pr: { estado: "OPEN", sha: "s1", branch: "card-1" }, comentarios: [], runs: [], rerun: { ok: true }, ...o };
  const chamadas = [];
  const reg = (nome, a) => { chamadas.push([nome, a]); };
  return {
    s, chamadas, de: (nome) => chamadas.filter((c) => c[0] === nome).map((c) => c[1]),
    quemSouEu: async () => { reg("quemSouEu"); return s.eu; },
    lerPR: async (a) => { reg("lerPR", a); return s.pr; },
    comentarios: async (a) => { reg("comentarios", a); return s.comentarios; },
    runsDoCommit: async (a) => { reg("runsDoCommit", a); return s.runs; },
    rodarDeNovo: async (a) => { reg("rodarDeNovo", a); return s.rerun; },
    logDaFalha: async (a) => { reg("logDaFalha", a); return s.log ? s.log(a.id) : `log do run ${a.id}: exit 1`; },
  };
}
// Card que já abriu a PR, com o evento pr que o abrirPR grava.
export async function naPR(m, banco) {
  const c = await cardEm(m, banco, { estado: "pr-pronta", pr: PR });
  await evento(banco, c.numero, "pr", { pr: PR });
  return c;
}
export const prontaCom = async (t, rodar, ciclo = {}) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar, ciclo });
  const card = await cardEm(m, banco);
  await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  return { banco, m, card, falas: () => m.regs.flatMap(([, c]) => c.mensagens) };
};

// Entrega 2 do "fluido": o servidor diz na conversa o que está fazendo.
export const linhas = async (banco, numero) => (await tipos(banco, numero, "andamento")).map((e) => e.dados.texto);

// Nenhuma mensagem do dono fica sem resposta e nenhuma é respondida duas vezes.
export const gravadas = async (banco, numero) => (await tipos(banco, numero, "mensagem")).map((e) => e.dados);
export const respondidas = async (banco, numero) => (await tipos(banco, numero, "respondida")).flatMap((e) => e.dados.ids);
export const falasDe = (m) => m.regs.flatMap(([, c]) => c.mensagens).filter((x) => x.role === "assistant").map((x) => x.texto);
export const fim = (texto) => ({ texto, textos: [texto], erro: null });
export const fimDePasso = { tipo: "passo", fase: "fim", id: "a" };
// Um processo falso com stdin aberto: `x.recebeu` são as mensagens que entraram, `x.fechar(r)` o termina.
export function aberto(o) {
  const x = { o, recebeu: [], interrompeu: 0 };
  x.acabou = new Promise((r) => { x.fechar = r; });
  x.abrir = () => o.aoControle({ enviar: (txt) => { x.recebeu.push(txt); return true; }, interromper: () => { x.interrompeu++; } });
  return x;
}
// Esteira cujo Dev fica aberto: `dev[i]` é o i-ésimo processo.
export function comDevAberto(t, banco, extra = {}) {
  const dev = [];
  const m = montar(t, banco, { ...extra, rodar: { dev: async (o) => { const x = aberto(o); dev.push(x); x.abrir(); return x.acabou; }, ...extra.rodar } });
  return { m, dev };
}

// A fila na hora (naHora, ligada pelo painel): o card que entra na fila e a vaga que libera põem o despachante para rodar já, sem
// esperar o relógio de 1 min. Em produção (card 19, 21 dez) o Grill rápido acabou e o Dev só abriu 59 s depois.
export const espera = (ms) => new Promise((r) => setTimeout(r, ms));

export async function travado(t, rodar) {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { m, dev } = comDevAberto(t, banco, { rodar: { resposta: rodar } });
  const card = await cardEm(m, banco, { estado: "travou", etapa: "dev", motivo: "A branch foi empurrada, mas a PR falhou: No commits between" });
  return { banco, m, dev, card };
}
