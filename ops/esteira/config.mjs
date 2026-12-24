// Config da esteira (pedido -> PR) do agente Desenvolvedor: etapas, freios, modelos e as regras de repo, push, main e brain.
import { spawnSync } from "node:child_process";
import { erro, ehObjeto as objeto } from "../comum/util.mjs";
import { CLAUDE_CODE, CLAUDE_CODE_DEEPSEEK, CLAUDE_CODE_EMBER, SEM_CHAVE_DO_DEEPSEEK, ehClaudeCodeOpencode, nomeDaVersao, temClaudeCodeDeepseek, seletorDoTipo, versaoDoClaude } from "../agente/modelo.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { nivelDo } from "./nivel.mjs";

export const ETAPAS = Object.freeze(["grill", "produto", "design", "dev", "qa", "review", "seguranca"]);
export const ESTEIRA_PADRAO = Object.freeze({
  etapas: Object.freeze({ grill: true, produto: true, design: true, dev: true, qa: true, review: true, seguranca: true }),
  freios: Object.freeze({ voltas: 5, semProgresso: 2, mesmaFalha: 3, processos: 3 }),
});
// Quantos tickets do mesmo lote o Dev faz numa volta só (`freios.ticketsJuntos`, fora da tela e fora do padrão gravado: só
// quem escreve à mão no agentes.json muda). Cada um é um subagente a mais na memória da VPS.
export const TICKETS_JUNTOS = 2;
// O máximo de `freios.ticketsJuntos`: o teto de ajudantes da etapa do card segue este número (claude-code.mjs).
export const TICKETS_JUNTOS_MAX = 6;

// dono/nome do GitHub. O nome não começa com "-" (viraria opção do git na pasta do clone); `repoValido` ainda barra
// "." e "..", que virariam caminho.
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._][A-Za-z0-9._-]*$/;
const MAX_DONO = 39, MAX_NOME = 100;
const FREIOS_MAX = { voltas: 20, semProgresso: 20, mesmaFalha: 20, processos: 4, ticketsJuntos: TICKETS_JUNTOS_MAX };

// `chat` (interruptor, desligado): a conversa do agente é um chat que cria e acompanha os cards (tarefas.mjs), em vez de cada conversa ser
// um card. Só entra no bloco quando ligado: desligado, o bloco gravado e tudo o que sai dele são os de sempre.
// `v.repos` (a lista de repos que existiu até 11 dez) é ignorado em qualquer formato e some no próximo Salvar.
export function validarEsteira(v) {
  if (v === undefined) return structuredClone(ESTEIRA_PADRAO);
  if (!objeto(v)) throw erro(400, "A esteira deve ser um objeto.");
  const etapas = { ...ESTEIRA_PADRAO.etapas };
  if (v.etapas !== undefined) {
    if (!objeto(v.etapas)) throw erro(400, "As etapas da esteira devem ser um objeto.");
    for (const [k, on] of Object.entries(v.etapas)) {
      if (!ETAPAS.includes(k)) throw erro(400, `Etapa desconhecida: ${k}.`);
      if (typeof on !== "boolean") throw erro(400, `A etapa ${k} deve ser ligada ou desligada.`);
      etapas[k] = on;
    }
  }
  const freios = { ...ESTEIRA_PADRAO.freios };
  if (v.freios !== undefined) {
    if (!objeto(v.freios)) throw erro(400, "Os freios da esteira devem ser um objeto.");
    for (const [k, n] of Object.entries(v.freios)) {
      if (!(k in FREIOS_MAX)) throw erro(400, `Freio desconhecido: ${k}.`);
      if (!Number.isInteger(n) || n < 1 || n > FREIOS_MAX[k]) throw erro(400, `O freio ${k} deve ser um inteiro de 1 a ${FREIOS_MAX[k]}.`);
      freios[k] = n;
    }
  }
  if (v.chat !== undefined && typeof v.chat !== "boolean") throw erro(400, "O chat da esteira deve ser ligado ou desligado.");
  return { etapas, freios, ...(v.chat === true && { chat: true }) };
}

const donoDe = (repo) => String(repo).split("/")[0].toLowerCase();

// Todo slug que vem do dono (pedido, resposta, rota) passa aqui antes de qualquer gh ou git: dono/nome do GitHub, sem
// espaço, opção, caminho ou outro host. Devolve o slug aparado, ou null.
export function repoValido(slug) {
  if (typeof slug !== "string") return null;
  const s = slug.trim();
  if (!REPO.test(s) || s.includes("..")) return null;
  const [dono, nome] = s.split("/");
  return dono.length <= MAX_DONO && nome.length <= MAX_NOME && nome !== "." ? s : null;
}

// Push da branch do card: o gh do servidor escreve no repo e ele não está arquivado. Público ou privado, de qualquer dono.
// `alcance`: o que o ciclo.alcancaRepo devolveu ({ ok, permissao, arquivado, ... } ou { erro }).
export const ESCRITA = Object.freeze(["ADMIN", "MAINTAIN", "WRITE"]);
export function repoRecebePush(alcance) {
  return alcance?.ok === true && ESCRITA.includes(alcance.permissao) && alcance.arquivado !== true;
}
export const MSG_REPO_RECUSADO = (repo, alcance) => alcance?.arquivado === true
  ? `O repo ${repo} está arquivado no GitHub: não sai PR.`
  : `O GitHub do servidor não pode empurrar para ${repo} (permissão: ${alcance?.permissao || "desconhecida"}).`;

// "Mandar na main" é a única regra que ainda usa `donosMain` e `orgsBarradas` (config/cliente.json): o push da branch
// do card olha só a permissão do GitHub (`repoRecebePush`).
export function podeMandarNaMain(repo, regras) {
  const dono = donoDe(repo);
  if (!dono || !String(repo).includes("/")) return false;
  if ((regras?.orgsBarradas ?? []).some((o) => String(o).toLowerCase() === dono)) return false;
  return (regras?.donosMain ?? []).some((d) => String(d).toLowerCase() === dono);
}

// Modelo e esforço do card, gravados na criação: os mesmos `claude` do seletor da conversa. O Claude Code roda na conta do
// card, sem --model; o Claude Code (DeepSeek) só existe com a chave do OpenCode no ambiente. O OpenClaw (DeepSeek V4.1
// Flash) não entra: a esteira é o `claude` CLI num worktree.
const DA_ESTEIRA = [CLAUDE_CODE_DEEPSEEK, CLAUDE_CODE_EMBER, CLAUDE_CODE];
// A lista do Novo pedido é a do seletor do Desenvolvedor (seletorDoTipo), só com o que roda: uma lista só para todo agente.
export const modelosDaEsteira = (env = process.env) =>
  seletorDoTipo("desenvolvedor", { env }).modelos.filter((m) => m.disponivel).map(({ ref, nome, esforcos, padrao }) => ({ ref, nome, esforcos, padrao }));
// Sem modelo, o Claude Code; sem esforço, o padrão do modelo. O resto dá 400.
export function escolhaDoCard({ modelo, esforco } = {}, env = process.env) {
  const ref = modelo ?? CLAUDE_CODE.ref;
  const m = versaoDoClaude(ref) ? CLAUDE_CODE : DA_ESTEIRA.find((x) => x.ref === ref);
  if (!m) throw erro(400, "Modelo inválido.");
  if (ehClaudeCodeOpencode(m.ref) && !temClaudeCodeDeepseek(env)) throw erro(400, SEM_CHAVE_DO_DEEPSEEK);
  const e = esforco ?? m.padrao;
  if (!m.esforcos.includes(e)) throw erro(400, "Esforço indisponível para esse modelo.");
  return { modelo: ref, esforco: e };
}
// Os esforços que o modelo do card aceita: os do modelo da esteira, ou os do Claude Code (card antigo sem modelo ou com alias).
export const esforcosDoCard = (modelo) => [...(DA_ESTEIRA.find((m) => m.ref === modelo) ?? CLAUDE_CODE).esforcos];
// O nome do esforço como o seletor mostra (site/publico/conversa.js), com maiúscula.
const NOMES_DO_ESFORCO = { off: "Sem raciocínio", minimal: "Mínimo", low: "Baixo", medium: "Médio", high: "Alto", xhigh: "Muito alto", max: "Máximo" };
export const nomeDoEsforco = (e) => NOMES_DO_ESFORCO[e] ?? String(e);
// O QA abaixo da cuidadosa roda com esforço médio quando o do card é maior. Card antigo sem esforço fica como está.
// `mecanico`: o ticket da volta do Dev tem a marca (Mecânico). Ele desce para médio como o QA; nunca sobe.
export function esforcoDaEtapa(card, etapa, { mecanico = false } = {}) {
  if (!(etapa === "qa" || (etapa === "dev" && mecanico)) || nivelDo(card) === "cuidadosa") return card.esforco;
  const { esforcos } = DA_ESTEIRA.find((m) => m.ref === card.modelo) ?? CLAUDE_CODE;
  const medio = esforcos.indexOf("medium");
  return medio >= 0 && esforcos.indexOf(card.esforco) > medio ? "medium" : card.esforco;
}
// Grill, QA, review e segurança rodam no Sonnet; o dev fica no modelo do card. Só vale para o card no Claude Code da conta (sem modelo,
// `claude-code` ou uma versão dele, `claude-code:haiku`): quem escolheu DeepSeek, Ember ou um alias antigo mantém o seu. `undefined` = sem `--model`, como hoje.
export function modeloDaEtapa(card, etapa) {
  const daConta = !card.modelo || versaoDoClaude(card.modelo) !== null;
  return daConta && ["grill", "qa", "review", "seguranca"].includes(etapa) ? "sonnet" : card.modelo;
}
// Aliases do `claude --model` dos cards de antes de 11 dez: continuam rodando com eles, mas não são mais oferecidos.
export const ALIASES_ANTIGOS = Object.freeze(["fable", "opus", "sonnet", "haiku"]);
export const aliasAntigo = (m) => ALIASES_ANTIGOS.includes(m);
// O nome que o seletor travado mostra. Card antigo sem modelo rodou no Claude Code da conta; com alias, diz qual.
export function nomeDoModeloDoCard(modelo) {
  if (modelo === CLAUDE_CODE_DEEPSEEK.ref) return CLAUDE_CODE_DEEPSEEK.nome;
  if (modelo === CLAUDE_CODE_EMBER.ref) return CLAUDE_CODE_EMBER.nome;
  const versao = versaoDoClaude(modelo)?.versao;
  if (versao) return nomeDaVersao(versao);
  if (aliasAntigo(modelo)) return `${CLAUDE_CODE.nome} (${modelo[0].toUpperCase()}${modelo.slice(1)})`;
  return CLAUDE_CODE.nome;
}

// Repos que o pedido nomeia sem dúvida, na ordem do texto e sem repetir (sem diferenciar maiúscula):
// - URL do GitHub (https://github.com/dono/nome, com ou sem .git, /pull/<n>, /tree/...) sempre conta;
// - dono/nome solto só conta com `dono` em `conhecidos` e cercado de espaço, pontuação ou crase. Caminho de arquivo
//   (site/publico/conversa.js) e dono/nome de dono desconhecido não contam.
// Todo resultado passa por `repoValido`.
const URL_GITHUB = /(?<![A-Za-z0-9.-])(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)/gi;
const BORDA = String.raw`\s()\[\]{}"'\x60<>,;:!?*`;
const SOLTO = new RegExp(String.raw`(?<=^|[${BORDA}])([A-Za-z0-9-]+)\/([A-Za-z0-9._-]*[A-Za-z0-9_-])(?=$|[${BORDA}]|\.+(?:$|[${BORDA}]))`, "g");
export function reposDoPedido(texto, { conhecidos = [] } = {}) {
  const t = String(texto ?? "");
  const donos = new Set((conhecidos ?? []).map((d) => String(d).toLowerCase()));
  const achados = [];
  for (const m of t.matchAll(URL_GITHUB)) achados.push({ i: m.index, slug: `${m[1]}/${m[2].replace(/\.+$/, "").replace(/\.git$/i, "")}` });
  for (const m of t.matchAll(SOLTO)) if (donos.has(m[1].toLowerCase())) achados.push({ i: m.index, slug: `${m[1]}/${m[2]}` });
  const vistos = new Set(), slugs = [];
  for (const { slug } of achados.sort((a, b) => a.i - b.i)) {
    const s = repoValido(slug);
    if (!s || vistos.has(s.toLowerCase())) continue;
    vistos.add(s.toLowerCase()); slugs.push(s);
  }
  return slugs;
}

// Repo em `esteira.qaBarrado` (cliente.json): o card trava ao chegar no QA e a etapa nunca começa (decisão 1 de 10 dez).
// Devolve o motivo para o card, ou null fora da lista. Quem usa é o `iniciar` da esteira.
export function qaBarrado(repo, regras) {
  const alvo = String(repo ?? "").toLowerCase();
  const achado = alvo ? (regras?.qaBarrado ?? []).find((r) => String(r).toLowerCase() === alvo) : undefined;
  if (!achado) return null;
  const nome = String(achado).split("/").pop();
  return `O QA do ${nome} precisa do ambiente de teste na VPS (ponto 6 do spec de 8 dez), que ainda não existe. Quando existir, tire o repo de esteira.qaBarrado em config/cliente.json e clique em Retomar.`;
}

// O brain é o repo do próprio workspace: o slug "dono/nome" vem do remote origin dele, lido uma vez. Sem remote legível,
// nada é o brain (e avisa uma vez). `definirBrain(slug)` troca o valor (teste); `definirBrain()` volta a ler do git.
let brainSlug;
export function definirBrain(slug) { brainSlug = slug === undefined ? undefined : slug === null ? null : String(slug).toLowerCase(); }
// Endereço do github.com em https ou ssh (a porta 443 do ssh.github.com também), ou o apelido de host do ssh: `git@github-x:dono/nome.git`,
// um nome sem ponto, que o ~/.ssh/config troca pelo host de verdade. Letra sozinha é unidade do Windows, não host.
const DO_GITHUB = /github\.com(?::\d+(?=\/))?[:/]+([^/\s:]+)\/([^/\s]+?)(?:\.git)?\/?$/i;
const DE_APELIDO = /^(?:ssh:\/\/(?:[^@/\s]+@)?[\w-]{2,}(?::\d+)?\/+|(?:[^@/\s:]+@)?[\w-]{2,}:(?!\/))([^/\s:]+)\/([^/\s]+?)(?:\.git)?\/?$/i;
export function slugDoRemote(url) {
  const u = String(url ?? "").trim(), m = DO_GITHUB.exec(u) ?? DE_APELIDO.exec(u);
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null;
}
function brainDoWorkspace() {
  if (brainSlug !== undefined) return brainSlug;
  let slug = null;
  try {
    const r = spawnSync("git", ["-C", raizDoWorkspace(), "remote", "get-url", "origin"], { encoding: "utf8", timeout: 5000 });
    if (r.status === 0) slug = slugDoRemote(r.stdout);
  } catch { /* sem git: cai no aviso */ }
  if (!slug) console.warn("esteira: não consegui ler o remote origin do workspace; nenhum repo conta como o brain");
  return (brainSlug = slug);
}
export function ehOBrain(repo, { brain } = {}) {
  if (typeof repo !== "string") return false;
  const alvo = brain === undefined ? brainDoWorkspace() : brain && String(brain).toLowerCase();
  return !!alvo && repo.toLowerCase() === alvo;
}
