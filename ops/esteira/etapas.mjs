// Etapas da esteira: a ordem, o que cada uma pede ao claude e quando acabou. Funções puras (só `pronta` lê arquivo).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ESTEIRA_PADRAO } from "./config.mjs";

export const SKILLS_DA_ETAPA = Object.freeze({
  grill: Object.freeze(["grilling", "research-skills-matt", "domain-modeling"]),
  produto: Object.freeze(["to-spec", "to-tickets"]),
  design: Object.freeze(["frontend-design", "prototype", "codebase-design"]),
  dev: Object.freeze(["implement", "tdd", "ponytail", "diagnosing-bugs", "receiving-code-review"]),
  qa: Object.freeze(["verification-before-completion", "run"]),
  review: Object.freeze(["code-review", "ponytail-review", "security-review"]),
});
// Vêm dentro do binário do claude: não existem como arquivo.
export const EMBUTIDAS = Object.freeze(["run", "security-review"]);
export const COM_O_DONO = Object.freeze(["grill", "produto", "design"]);
export const EM_SEGUNDO_PLANO = Object.freeze(["dev", "qa", "review"]);
// Etapas que o Configurar deixa ligar hoje; a entrega 3 acrescenta "design".
export const ETAPAS_NO_AR = Object.freeze(["grill", "produto", "dev", "qa", "review", "seguranca"]);

// Respostas 4 e 5 da sonda (docs/superpowers/ledgers/2026-12-10-desenvolvedor-1-sonda.md): `/skill` como mensagem abre a
// skill (sem "Unknown command"), e só o comando da primeira linha é expandido. Se a VPS discordar, muda aqui.
const SONDA = Object.freeze({ comandoAbre: true, doisComandosAbrem: false });
const ABERTURA = Object.freeze({ grill: "grilling", produto: "to-spec", dev: "implement", design: "frontend-design" });

export function seguinte(card, ligadas = ESTEIRA_PADRAO.etapas) {
  const on = (e) => ligadas?.[e] !== false && (ligadas?.[e] === true || ESTEIRA_PADRAO.etapas[e]);
  const enxuto = card?.tamanho === "pequeno" || card?.tipo === "refactor";
  const etapa = card?.etapa;
  if (etapa === "dev") return on("qa") ? "qa" : on("review") ? "review" : "pr";
  if (etapa === "qa") return on("review") ? "review" : "pr";
  if (etapa === "review") return "pr";
  if (etapa === "aprovacao") return "dev";
  if (etapa === "grill" && !enxuto && on("produto")) return "produto";
  if ((etapa === "grill" || etapa === "produto") && !enxuto && card?.tela !== false && on("design")) return "design";
  return "aprovacao";
}

const ARQUIVOS = (pasta) => ({ decisoes: join(pasta, "decisoes.md"), spec: join(pasta, "spec.md") });

export function NOTA_DA_ESTEIRA(pasta, etapa, card = {}) {
  const { decisoes, spec } = ARQUIVOS(pasta);
  if (etapa === "grill") {
    return [
      "Você está na etapa Grill do painel. Pergunte ao dono só com a ferramenta AskUserQuestion, nunca em texto solto.",
      "Antes de começar, abra também a skill research-skills-matt e use-a. Se o card mexe em termos do domínio, abra também a domain-modeling.",
      `Ao fechar, grave as decisões em ${decisoes} e ponha no fim do arquivo este bloco, em uma linha:`,
      '<!-- esteira {"tipo":"feature|bug|refactor","tamanho":"pequeno|medio|grande","tela":true|false,"checagem":"<comando>","preparo":"<comando ou vazio>"} -->',
      "Primeiro card deste repo (nenhum comando de checagem guardado ainda): proponha checagem e preparo lendo package.json, Makefile, pyproject.toml e AGENTS.md, e confirme os dois por AskUserQuestion antes de gravar o bloco.",
      `Se o card é pequeno, refactor ou o Produto está desligado, grave também ${spec} curto, com "## Critérios de aceite" numerados e "Como verificar:" em cada um: a PR tira Summary e Acceptance criteria dele.`,
    ].join("\n");
  }
  if (etapa === "produto") {
    return [
      "Você está na etapa Produto do painel. As decisões do Grill estão em " + decisoes + ".",
      `Grave ${spec} com a seção "## Critérios de aceite": cada critério numerado e com "Como verificar:".`,
      'Se o tamanho for grande, grave também a seção "## Tickets", uma lista numerada.',
      "Não abra issue em lugar nenhum.",
    ].join("\n");
  }
  if (etapa === "design") {
    return [
      "Você está na etapa Design do painel. Use também as skills prototype e codebase-design conforme couber.",
      `Leia ${decisoes} e ${spec} antes.`,
      `Salve o mockup em ${join(pasta, "design.html")}: um HTML autocontido (CSS e JS inline, sem arquivo externo), que o painel abre num iframe isolado. Não mexa no repo do card.`,
      `Se decidir algo que mude o pedido, registre também em ${decisoes}.`,
    ].join("\n");
  }
  if (etapa === "dev") {
    const n = Number.isInteger(card.subcard) ? card.subcard + 1 : null;
    return [
      "Você está na etapa Dev do painel, num worktree do repo do card.",
      `Leia ${spec} e ${decisoes}. Se o spec tiver "## Tickets", trabalhe só no ticket ${n ?? 1}; os outros ficam para as próximas voltas.`,
      "Use também as skills tdd e ponytail, e receiving-code-review se vier feedback. Bug: escreva primeiro o teste que reproduz.",
      "Não faça commit nem push: o servidor commita.",
      "A última linha da sua resposta é `Commit: <resumo em inglês do que mudou>`.",
    ].join("\n");
  }
  return "";
}

const vazio = (v) => v == null || (Array.isArray(v) ? v.length === 0 : typeof v === "object" ? Object.keys(v).length === 0 : v === "");
const texto = (m) => (typeof m === "string" ? m : m?.texto ?? m?.text ?? "");

export function pedidoDaEtapa({ card, etapa, pasta, comandos, mensagens, falha }) {
  const partes = [];
  const skill = ABERTURA[etapa];
  const nota = NOTA_DA_ESTEIRA(pasta, etapa, card);
  let notaFinal = nota;
  if (etapa === "grill" && vazio(comandos) === false) {
    notaFinal = nota.split("\n").filter((l) => !l.startsWith("Primeiro card deste repo")).join("\n")
      + `\nComandos guardados deste repo (o dono edita no Configurar; o painel ignora os do bloco): checagem \`${comandos.checagem ?? ""}\`, preparo \`${comandos.preparo ?? ""}\`. Não pergunte sobre eles.`;
  }
  if (skill) {
    if (SONDA.comandoAbre) partes.push(`/${skill}`);
    else partes.push(`Abra a skill ${skill} e siga o corpo dela.`);
  }
  if (notaFinal) partes.push(notaFinal);
  partes.push(`Pedido do card${card?.titulo ? ` (${card.titulo})` : ""}:\n${card?.pedido ?? ""}`);
  const msgs = (mensagens ?? []).map(texto).filter(Boolean);
  if (msgs.length) partes.push("Mensagens do dono:\n" + msgs.map((m) => `- ${m}`).join("\n"));
  if (etapa === "dev" && falha) partes.push(`A checagem anterior falhou. Saída:\n${falha}`);
  return partes.join("\n\n");
}

const TIPOS = ["feature", "bug", "refactor"];
const TAMANHOS = ["pequeno", "medio", "grande"];

export function lerMarcador(textoDecisoes) {
  if (typeof textoDecisoes !== "string") return null;
  const todos = [...textoDecisoes.matchAll(/<!--\s*esteira\s+(\{.*?\})\s*-->/gs)];
  if (!todos.length) return null;
  let m;
  try { m = JSON.parse(todos[todos.length - 1][1]); } catch { return null; }
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  if (!TIPOS.includes(m.tipo) || !TAMANHOS.includes(m.tamanho) || typeof m.tela !== "boolean") return null;
  if (typeof m.checagem !== "string" || !m.checagem.trim()) return null;
  if (m.preparo !== undefined && typeof m.preparo !== "string") return null;
  return { tipo: m.tipo, tamanho: m.tamanho, tela: m.tela, checagem: m.checagem, preparo: m.preparo ?? "" };
}

// Itens numerados de uma seção "## <titulo>", cada um com as linhas de continuação.
function itensDaSecao(textoSpec, titulo) {
  const linhas = String(textoSpec ?? "").split(/\r?\n/);
  const ini = linhas.findIndex((l) => new RegExp(`^##\\s+${titulo}\\s*$`, "i").test(l));
  if (ini < 0) return [];
  const itens = [];
  for (const l of linhas.slice(ini + 1)) {
    if (/^##\s/.test(l)) break;
    const novo = l.match(/^\s*\d+[.)]\s+(.*)$/);
    if (novo) itens.push(novo[1]);
    else if (itens.length && l.trim()) itens[itens.length - 1] += "\n" + l.trim();
  }
  return itens.map((i) => i.trim());
}

export const lerTickets = (textoSpec) => itensDaSecao(textoSpec, "Tickets");
export const lerCriterios = (textoSpec) => itensDaSecao(textoSpec, "Critérios de aceite");

const criteriosValidos = (txt) => {
  const c = itensDaSecao(txt, "Critérios de aceite");
  return c.length > 0 && c.every((i) => /Como verificar:/i.test(i));
};

// `ligadas`: as etapas do agente; o tipo e o tamanho vêm do marcador do grill (o card ainda não os tem).
export function pronta(etapa, pasta, { ligadas } = {}) {
  const { decisoes, spec } = ARQUIVOS(pasta);
  if (etapa === "grill") {
    if (!existsSync(decisoes)) return { ok: false, motivo: "falta o decisoes.md" };
    const marcador = lerMarcador(readFileSync(decisoes, "utf8"));
    if (!marcador) return { ok: false, motivo: "o decisoes.md não tem o bloco esteira válido" };
    const semProduto = marcador.tamanho === "pequeno" || marcador.tipo === "refactor"
      || (ligadas?.produto ?? ESTEIRA_PADRAO.etapas.produto) === false;
    if (semProduto) {
      const falta = { ok: false, motivo: "card sem Produto precisa de spec.md curto com critérios de aceite" };
      if (!existsSync(spec) || !criteriosValidos(readFileSync(spec, "utf8"))) return falta;
    }
    return { ok: true };
  }
  if (etapa === "produto") {
    if (!existsSync(spec)) return { ok: false, motivo: "falta o spec.md" };
    const criterios = itensDaSecao(readFileSync(spec, "utf8"), "Critérios de aceite");
    if (!criterios.length) return { ok: false, motivo: "o spec.md não tem critérios de aceite" };
    const falta = criterios.findIndex((c) => !/Como verificar:/i.test(c));
    if (falta >= 0) return { ok: false, motivo: `critério ${falta + 1} sem "Como verificar"` };
    return { ok: true };
  }
  return { ok: true };
}
