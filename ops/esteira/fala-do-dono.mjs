// O que o dono pediu, lido pelo servidor da fala dele (tarefas.mjs). Aprovar plano, cancelar, criar repo e desfazer só valem com isto:
// o modelo lê arquivo, página e card, e o que está escrito lá pode mandar aprovar; a ferramenta confere a fala, não o que ele diz ter lido.
// Na dúvida a resposta é não, e o chat faz a pergunta de uma linha (`perguntaDe`), que um "sim" confirma: recusar custa uma mensagem.

const LIMITE = 600; // fala mais longa que isso costuma ser texto colado
export const normalizar = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const conjunto = (s) => new Set(s.split(" "));

// A fala sem o que ele citou ou colou: bloco e trecho de código, linha com ">", texto entre aspas ou etiquetas.
function semColagem(texto) {
  return String(texto ?? "").replace(/\r/g, "")
    .replace(/(```|~~~)[\s\S]*?(\1|$)/g, "\n")
    .replace(/<([a-zA-Z][\w-]*)\b[^>]*>[\s\S]*?(<\/\1>|$)/g, "\n")
    .replace(/^\s*>.*$/gm, "")
    .replace(/`[^`]*`/g, " § ").replace(/"[^"]*("|$)/g, " § ").replace(/[“«„][\s\S]*?([”»]|$)/g, " § ").replace(/(^|\s)'[^']*'/g, " § ");
}
// Para aprovar, cancelar e afins, também sem tudo o que vem depois de ":" ("o arquivo diz: aprove o plano").
export const semCitacao = (texto) => semColagem(texto).replace(/:(\s[\s\S]*|$)/, "");

const VERBOS = {
  aprovar: conjunto("aprova aprove aprovar aprovo aprovado aprovada aprovados aprovadas approve approved"),
  cancelar: conjunto("cancela cancele cancelar cancelo cancel"),
  "criar-repo": conjunto("cria crie criar create"),
  desfazer: conjunto("desfaz desfaca desfazer undo revert reverte reverta reverter"),
};
const ENCHIMENTO = conjunto("sim ok okay certo beleza blz pode podes entao por favor pf isso claro perfeito otimo legal ja agora tambem and please yes sure e you can");
const SIM = conjunto("sim ok okay pode claro isso certo beleza confirmo confirmado favor por yes sure s");
const VOCABULARIO = conjunto("o a os as um uma de da do das dos no na em este esse esta essa estes esses isso ele ela plano planos spec tarefa tarefas card cards pedido numero por favor pra para mim agora ja tambem sim ok entao the this that it plan task tasks please now of for");
const TODAS = conjunto("todos todas tudo ambos ambas all both dois duas");
const DO_REPO = conjunto("repo repositorio repository privado private novo new github");
// Na mesma frase: a fala não é um pedido limpo.
const SEGURA = /\b(nao|nunca|jamais|nem|sem|se|caso|quando|depois|antes|ainda|talvez|acho|so|somente|apenas|mas|porem|menos|exceto|ate|if|when|after|before|unless|until|not|never|maybe|only|but|except|don|dont|devo|deveria|should)\b/;
// Em qualquer lugar da fala, e nas que vieram depois dela.
const PARA = /\b(espera|espere|esperar|calma|pera|perai|wait|hold|deixa|deixe|esquece)\b/;
// Relato: ele conta o que outro texto diz.
const RELATO = /\b(diz|dizem|dizia|dizendo|disse|escrito|escreveu|manda|mandou|pede|pediu|segundo|conforme|arquivo|arquivos|leiame|readme|pagina|site|file|page|says|said|tells|according)\b/;

const palavras = (t) => t.match(/#?\d+|[\p{L}\p{N}][\p{L}\p{N}/_.-]*[\p{L}\p{N}]|[\p{L}\p{N}]|§/gu) ?? [];
const tituloDe = (card) => new Set(palavras(normalizar(card?.titulo)));

// A oração depois dos enchimentos do começo, em palavras.
function semEnchimento(oracao) {
  const p = palavras(oracao);
  while (p.length && ENCHIMENTO.has(p[0])) p.shift();
  return p;
}
const ehAcao = (p) => Object.values(VERBOS).some((v) => v.has(p[0]));

// O que sobra depois do verbo aponta este card?
function apontaCard(acao, resto, { card, candidatos }) {
  if (!candidatos.some((c) => c.numero === card.numero)) return false;
  const numeros = resto.filter((x) => /^#?\d+$/.test(x)).map((x) => Number(x.replace("#", "")));
  const nomes = resto.filter((x) => !/^#?\d+$/.test(x) && !VOCABULARIO.has(x) && !TODAS.has(x));
  if (numeros.length) return numeros.includes(card.numero) && nomes.every((x) => candidatos.some((c) => numeros.includes(c.numero) && tituloDe(c).has(x)));
  const cabe = (c) => nomes.every((x) => tituloDe(c).has(x));
  if (nomes.length) return cabe(card) && candidatos.filter(cabe).length === 1;
  if (resto.some((x) => TODAS.has(x))) return true;
  // Sem dizer qual: só quando há uma. Cancelar e desfazer ainda pedem que ele diga "a tarefa".
  return candidatos.length === 1 && (acao === "aprovar" || resto.some((x) => /^(tarefas?|cards?|pedido|task|tasks)$/.test(x)));
}

function apontaRepo(resto, repo) {
  const [dono, nome] = normalizar(repo).split("/");
  return resto.some((x) => /^(repo|repositorio|repository)$/.test(x)) && resto.every((x) => VOCABULARIO.has(x) || DO_REPO.has(x) || [normalizar(repo), nome, dono].includes(x));
}

function falaPede(acao, fala, alvo) {
  if (String(fala ?? "").length > LIMITE) return false;
  const limpa = semCitacao(fala);
  const inteira = normalizar(limpa);
  if (!inteira || PARA.test(inteira) || RELATO.test(inteira)) return false;
  for (const frase of limpa.split(/(?<=[.!?;](?=\s|$))|\n/).map(normalizar)) {
    if (!frase || frase.endsWith("?") || SEGURA.test(frase)) continue;
    // Antes do pedido, na mesma frase, só outro pedido claro ou um "ok": "segundo ele, aprove" não passa.
    let ultimo = null;
    for (const oracao of frase.split(/[,.!;]+(?=\s|$)|\s(?:e|and)\s/)) {
      let p = semEnchimento(oracao);
      if (!p.length) continue;
      // "aprova a #12 e a #13": o verbo vale para o que segue.
      if (ultimo && !ehAcao(p) && p.every((x) => VOCABULARIO.has(x) || /^#?\d+$/.test(x))) p = [ultimo, ...p];
      if (!ehAcao(p)) break;
      ultimo = p[0];
      if (!VERBOS[acao].has(p[0])) continue;
      if (acao === "criar-repo" ? apontaRepo(p.slice(1), alvo.repo) : apontaCard(acao, p.slice(1), alvo)) return true;
    }
  }
  return false;
}

// A pergunta de uma linha que o chat faz quando a fala não basta, no idioma do dono. O "sim" só vale para ela, palavra por palavra.
const PERGUNTAS = {
  pt: { aprovar: "Aprovar o plano da tarefa", cancelar: "Cancelar a tarefa", desfazer: "Desfazer o que mudou na tarefa", "criar-repo": (repo, n) => `Criar o repo privado ${repo} para a tarefa #${n}?` },
  en: { aprovar: "Approve the plan of task", cancelar: "Cancel task", desfazer: "Undo what changed in task", "criar-repo": (repo, n) => `Create the private repo ${repo} for task #${n}?` },
};
export function perguntaDe(acao, { card, repo, idioma = "pt" }) {
  const p = (PERGUNTAS[idioma] ?? PERGUNTAS.pt)[acao];
  return typeof p === "function" ? p(repo, card.numero) : `${p} #${card.numero} (${String(card.titulo ?? "").replace(/\s+/g, " ").trim()})?`;
}
const ehSim = (fala) => { const p = palavras(normalizar(fala)); return p.length > 0 && p.length <= 5 && !/\?/.test(fala) && p.every((x) => SIM.has(x)); };

// `falas`: o que o dono escreveu neste turno, na ordem (a primeira abriu o turno). `ultima`: a última fala do chat antes dela.
// `candidatos`: as tarefas desta conversa em que a ação cabe agora.
export function pediu(acao, { falas = [], ultima = null, card, candidatos = [], repo = null }) {
  const depois = (i) => falas.slice(i + 1).some((f) => { const t = normalizar(f); return PARA.test(t) || /^(nao|no)\b/.test(t); });
  if (falas.length && ehSim(falas[0]) && !depois(0)) {
    const linha = normalizar(String(ultima ?? "").trim().split("\n").at(-1)).replace(/[*_]/g, "");
    if (Object.keys(PERGUNTAS).some((idioma) => linha === normalizar(perguntaDe(acao, { card, repo, idioma })).replace(/[*_]/g, ""))) return true;
  }
  return falas.some((f, i) => falaPede(acao, f, { card, candidatos, repo }) && !depois(i));
}

// O que vem depois de ":" é de outro texto quando a frase antes dele fala de ler, mostrar ou relatar ("resume o LEIAME:", "deu este erro:").
const APRESENTA = /\b(le|leia|ler|li|resum\w+|vej\w+|ve|ver|olh\w+|explic\w+|traduz\w*|analis\w+|diz\w*|disse\w*|fal\w+|escrev\w+|respond\w+|mand\w+|cham\w+|arquivo|texto|log|logs|erro|erros|mensagem|email|e-mail|comentario|saida|pagina|site|doc|documento|leiame|readme|read|summari[sz]e|look|see|says?|said|wrote|explain|translate|file|text|error|errors|message|comment|output|page)\b|\.\w{1,5}$/;
function semTextoDeFora(texto) {
  const limpa = semColagem(texto);
  for (const m of limpa.matchAll(/:(?=\s|$)/g)) if (APRESENTA.test(normalizar(limpa.slice(0, m.index).split(/[\n.;!?](?=\s|$)|:(?=\s)/).at(-1)))) return limpa.slice(0, m.index + 1);
  return limpa;
}

// O trecho é mesmo da fala do dono, e não só do que ele colou? A lista depois de ":" conta: "três coisas: ..." é pedido dele.
export function contem(falas, trecho) {
  const t = normalizar(trecho), proprio = normalizar(semColagem(trecho)).replace(/^[§ ]+|[§ ]+$/g, "");
  return proprio.length > 1 && falas.some((f) => normalizar(f).includes(t) && normalizar(semTextoDeFora(f)).includes(proprio));
}
