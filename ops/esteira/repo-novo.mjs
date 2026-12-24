// Projeto do zero: a pergunta do repo ganha a opção de criar um repo novo. O repo é sempre privado, na conta do GitHub do dono, e só
// nasce quando ele escolhe a opção que traz o nome inteiro ("Criar o repo privado dono/nome"). Nome escrito à mão ou que já existe vira
// outra pergunta, com o nome à vista: nada é criado antes desse sim. Nunca apaga repo nem cria público (ciclo.criarRepo).
import { repoValido } from "./config.mjs";

const semAcento = (t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "");
const PROJETO = "(?:projeto|repo|repositorio|project|repository)", COISA = "(?:projeto|repo|repositorio|app|aplicativo|site|sistema|project|repository|website)";
const PEDE_REPO = new RegExp(`\\b(?:${PROJETO} (?:novo|do zero)|novo ${PROJETO}|new ${PROJETO})\\b`, "i");
const PEDE_COISA = new RegExp(`\\b(?:${COISA} nov[oa]|nov[oa] ${COISA}|new ${COISA}|do zero|from scratch)\\b`, "i");
// `pedeRepo`: fala mesmo de projeto ou repo novo; vence o repo que o pedido só cita. O outro ("um site novo") só acrescenta a opção.
export const pedeRepoNovo = (pedido) => PEDE_REPO.test(semAcento(pedido));
export const pedeProjetoNovo = (pedido) => pedeRepoNovo(pedido) || PEDE_COISA.test(semAcento(pedido));

export function nomeLimpo(texto) {
  return semAcento(texto).toLowerCase().replace(/[^a-z0-9._]+/g, "-").replace(/\.{2,}/g, ".").replace(/^[-._]+|[-._]+$/g, "").slice(0, 60).replace(/[-._]+$/, "").replace(/\.git$/, "");
}
const SOLTAS = new Set(("um uma o a os as de do da dos das no na nos nas em para pra por com que e eu me meu minha quero queria preciso crie cria criar faca faz fazer faca comece comeca comecar monte monta montar inicie iniciar "
  + "novo nova zero projeto repo repositorio app aplicativo site sistema privado simples chamado chamada nome the an new project repository create make build from scratch for my called named").split(" "));
// O nome que o dono deu ("chamado loja-de-cafe", "nome: loja") ou as primeiras palavras do pedido que dizem alguma coisa.
export function nomeSugerido(pedido) {
  const t = semAcento(pedido), dado = /\b(?:chamad[oa]|com o nome|de nome|nome:|called|named)\s+["'“`]?([A-Za-z0-9][A-Za-z0-9._-]*)/i.exec(t)?.[1];
  if (dado) return nomeLimpo(dado) || "projeto-novo";
  const palavras = (t.split("\n")[0].toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((p) => !SOLTAS.has(p)).slice(0, 4);
  return nomeLimpo(palavras.join("-")) || "projeto-novo";
}

const PREFIXO = "Criar o repo privado ";
export const opcaoDeCriar = (slug) => `${PREFIXO}${slug}`;
const daOpcao = (texto) => { const t = String(texto ?? "").trim(); return t.startsWith(PREFIXO) ? repoValido(t.slice(PREFIXO.length)) : null; };
// "criar loja", "repo novo loja", "novo repo: loja": pede um nome novo sem ser a opção pronta.
const ESCRITO = /^(?:criar|crie|cria|create|repo novo|novo repo|repositorio novo|novo repositorio|new repo|novo|new)(?:\s+(?:o|um|a|the|new|repo|repositorio|privado|private|chamado|called))*\s*:?\s+([A-Za-z0-9][A-Za-z0-9._\/-]*)$/i;

const NAO = /^(?:nao|no|nenhum|cancela|cancelar|depois)$/i;

export const PERGUNTA_CRIAR = (slug) => `Posso criar o repo privado ${slug} no GitHub?`;
export const PERGUNTA_JA_EXISTE = (slug) => `Já existe o repo ${slug}. Uso ele ou crio outro com outro nome?`;

/**
 * O que fazer com a resposta da pergunta do repo, antes do caminho de sempre:
 * - null: não é sobre repo novo;
 * - { slug }: o repo foi criado (ou já tinha sido, numa resposta que caiu no meio);
 * - { pergunta }: é preciso perguntar de novo, com { question, options };
 * - { erro }: não deu, e a pergunta segue aberta.
 * `aberta`: os dados do evento da pergunta. `eventos`: os do card. `ehSim`: o dono só disse "sim" (vale se há uma opção de criar só).
 */
export async function tratarRepoNovo({ escrito, aberta, eventos, ciclo, ehSim = () => false, anotar = async () => {} }) {
  if (typeof escrito !== "string" || !escrito.trim() || !ciclo.criarRepo) return null;
  const todas = (aberta?.perguntas?.[0]?.options ?? []).map((o) => o?.label), opcoes = todas.filter((l) => daOpcao(l)), sim = ehSim(escrito);
  const conta = async () => (await ciclo.contaDoGitHub?.()) || null;
  // Só vale como sim a opção que estava na tela (ou o "sim" quando a pergunta só tem ela): o nome que ele leu é o que nasce.
  const escolhida = opcoes.includes(escrito.trim()) ? escrito.trim() : todas.length === 1 && opcoes.length === 1 && sim ? opcoes[0] : null;
  if (escolhida) {
    const slug = daOpcao(escolhida), feito = eventos.some((e) => e.tipo === "repo-criado" && e.dados?.repo?.toLowerCase() === slug.toLowerCase());
    if (feito) return { slug };
    const r = await ciclo.criarRepo({ nome: slug.split("/")[1], conta: slug.split("/")[0] });
    if (r?.ok) { await anotar("repo-criado", { repo: r.slug }); return { slug: r.slug }; }
    if (r?.existe) return { pergunta: jaExiste(r.existe) };
    return { erro: r?.erro ?? `Não consegui criar o repo ${slug}.` };
  }
  const pedido = daOpcao(escrito)?.split("/")[1] ?? ESCRITO.exec(semAcento(escrito).trim())?.[1]
    ?? (aberta?.novo === true && !sim && !NAO.test(semAcento(escrito).trim()) && /^[\w.-]+$/.test(semAcento(escrito).trim()) ? escrito.trim() : null);
  if (!pedido) return null;
  const nome = nomeLimpo(pedido.split("/").pop()), dono = await conta();
  if (!nome) return null;
  if (!dono) return { erro: "Não achei a conta do GitHub deste servidor para criar o repo." };
  return { pergunta: { question: PERGUNTA_CRIAR(`${dono}/${nome}`), options: [{ label: opcaoDeCriar(`${dono}/${nome}`), description: "Ou escreva outro nome." }], multiSelect: false, header: "Repo" } };
}
const jaExiste = (slug) => {
  const [dono, nome] = slug.split("/"), n = /-(\d+)$/.exec(nome), outro = n ? nome.replace(/-\d+$/, `-${Number(n[1]) + 1}`) : `${nome}-2`;
  return { question: PERGUNTA_JA_EXISTE(slug), options: [{ label: opcaoDeCriar(`${dono}/${outro}`), description: "Ou escreva outro nome." }, { label: slug }], multiSelect: false, header: "Repo" };
};

// A opção que a primeira pergunta do repo ganha quando o pedido é de projeto novo. Sem saber a conta, nenhuma.
export async function opcaoDoPedido(pedido, ciclo) {
  if (!pedeProjetoNovo(pedido) || !ciclo.criarRepo) return [];
  const dono = await ciclo.contaDoGitHub?.();
  return dono ? [opcaoDeCriar(`${dono}/${nomeSugerido(pedido)}`)] : [];
}
