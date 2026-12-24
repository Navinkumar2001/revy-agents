// Uma esteira de mentira inteira para os testes: raiz com agente, projeto e skills, `claude` (rodarEtapa), git e checagem falsos.
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { bancoDeTeste, semBanco } from "./banco-teste.mjs";
import { criarCard as novoCard, eventos, lerCard, mudar } from "../esteira/cards.mjs";
import { criarEsteira } from "../esteira/esteira.mjs";
import { pastaDeTrabalho } from "../esteira/pasta.mjs";

export const GB = 1024 ** 3;
export const SPEC = "# Spec\n\nExporta.\n\n## Critérios de aceite\n\n1. CSV. Como verificar: clicar.\n";
export const NADA = "## Findings\nNone.\n";
export const achado = (id, onde = "src/a.mjs:1", texto = "quebra") => `## Findings\n- ${id} [blocking] ${onde} — ${texto}\n`;
export const fala = (txt) => ({ texto: txt, textos: [txt], erro: null });
const cancelado = () => Object.assign(new Error("cancelado"), { cancelado: true });
export const S = (n) => `00000000-0000-4000-8000-00000000000${n}`;
export const nunca = () => new Promise(() => {});
export const ate = async (fn, ms = 20_000) => { const fim = Date.now() + ms; while (!(await fn())) { if (Date.now() > fim) throw new Error("não aconteceu"); await new Promise((r) => setTimeout(r, 15)); } };
export const portao = () => { let abrir; const p = new Promise((r) => { abrir = r; }); return { p, abrir }; };

export function montar(t, banco, { etapas = {}, rodar = {}, ciclo = {}, freios = null, raiz = null, checar = null, chat = false, ...extra } = {}) {
  const home = mkdtempSync(join(tmpdir(), "rev-home-"));
  raiz ??= mkdtempSync(join(tmpdir(), "rev-raiz-"));
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { dev: { nome: "Dev", personagem: "trabalho", faz: "programa", instrucoes: "x", modelo: "claude", contas: [], esteira: { etapas, ...(freios && { freios }), ...(chat && { chat }) } } } }));
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ esteira: { donosMain: ["acme"], orgsBarradas: [], qaBarrado: [] }, ...(chat && { terminal: true, modulos: { desenvolvedor: true } }) }));
  for (const s of ["implement", "tdd", "ponytail", "receiving-code-review", "verification-before-completion", "code-review", "ponytail-review", "grilling", "to-spec"]) {
    mkdirSync(join(home, ".claude", "skills", s), { recursive: true });
    writeFileSync(join(home, ".claude", "skills", s, "SKILL.md"), `---\nname: ${s}\ndescription: x\n---\n`);
  }
  const PADRAO = { dev: () => fala("feito\nCommit: Add x"), qa: (o) => { writeFileSync(join(o.extraDirs[0], "qa.md"), "## Summary\nOk.\n## Criteria\n- C1 [pass] CSV — evidence: vi\n"); }, review: () => fala(NADA), seguranca: () => fala(NADA) };
  const chamadas = [], entregas = [], diffs = [], abertos = new Set();
  let juntos = 0, commits = 0;
  const git = { cabeca: "a000001", entre: ["src/a.mjs"], mudados: ["src/a.mjs"] };
  const rodarEtapa = async (o) => {
    chamadas.push(o); abertos.add(o); juntos = Math.max(juntos, abertos.size);
    const abortou = new Promise((_, rej) => { if (o.sinal.aborted) rej(cancelado()); o.sinal.addEventListener("abort", () => rej(cancelado()), { once: true }); });
    abortou.catch(() => {});
    const n = chamadas.filter((c) => c.etapa === o.etapa).length;
    try { return (await Promise.race([Promise.resolve().then(() => (rodar[o.etapa] ?? PADRAO[o.etapa])(o, n)), abortou])) ?? fala(`fim ${o.etapa}`); }
    finally { abertos.delete(o); }
  };
  const conversa = [];
  const esteira = criarEsteira({
    raiz, banco, home, claudeCode: { rodarEtapa },
    ciclo: {
      alcancaRepo: async () => ({ ok: true }), estadoDe: () => ({ worktree: "/wt" }), salvarWip: async () => ({}), naoRastreados: async () => [],
      commitarCard: async () => { if (git.mudou === false) return { mudou: false }; if (commits++) git.cabeca = `a00000${commits}`; return { mudou: true }; },
      descartarMudancas: async () => ({ descartou: false, novos: [] }), cabecaDoCard: async () => git.cabeca, arquivosMudados: async () => git.mudados,
      arquivosEntre: async () => git.entre, diffDoCard: async (d) => { diffs.push(d); return { ok: true }; }, naBranch: async () => true, estadoDaPR: async () => null,
      entregarCard: async (o) => { entregas.push(o); return { pr: "https://github.com/acme/x/pull/1" }; }, ...ciclo,
    },
    checagem: { rodarChecagem: async () => (checar ? checar() : { ok: true, saida: "ok", assinatura: "" }), checagemDoBrain: async () => ({ ok: true, saida: "", assinatura: "" }) },
    base: { rodarNaBase: async () => null }, limites: { ler: () => ({}) }, sincronizar: async () => ({ status: "feito" }),
    conversas: { registrar: async (p, c) => { conversa.push(...c.mensagens); return { id: c.id }; } }, skillsDoMotor: join(home, "sem-motor"), fotografar: async () => ({ ok: false, motivo: "sem navegador no teste" }),
    recursos: async () => ({ livre: 32 * GB, total: 32 * GB }), ...extra,
  });
  const m = { raiz, esteira, chamadas, entregas, diffs, git, conversa, etapas: () => chamadas.map((c) => c.etapa), juntos: () => juntos };
  m.rodada = async (quando) => { await esteira.tique(quando); await esteira.ocioso(); };
  m.card = async (campos = {}, { spec = SPEC, repo = "acme/x" } = {}) => {
    mkdirSync(join(raiz, "Projects", "x"), { recursive: true });
    writeFileSync(join(raiz, "Projects", "x", "INSTRUCOES.md"), "# x\n\nRepo: acme/x\nChecagem: `npm test`\nPreparo: ``\n");
    const c = await novoCard(banco, { agente: "dev", pessoa: "ana", repo, projeto: "x", titulo: "Exportar", pedido: "exporta", conversa: randomUUID() });
    writeFileSync(join(pastaDeTrabalho(raiz, c.numero), "spec.md"), spec);
    return mudar(banco, c.numero, { estado: "na-fila", etapa: "dev", despacho: randomUUID(), tipo: "feature", tamanho: "medio", tela: false, ...campos });
  };
  m.ler = (c) => lerCard(banco, c.numero);
  m.tipos = async (c, tipo) => (await eventos(banco, c.numero)).filter((e) => e.tipo === tipo).map((e) => e.dados);
  m.arquivo = (c, nome) => readFileSync(join(pastaDeTrabalho(raiz, c.numero), nome), "utf8");
  return m;
}
export const comBanco = (nome, fn) => test(nome, { skip: semBanco }, async (t) => fn(t, await bancoDeTeste(t, { migrado: true })));
