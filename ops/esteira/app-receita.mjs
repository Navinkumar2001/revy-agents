// Como o app de um repo abre no navegador (o botão "Abrir o app"): a receita que o QA escreve em `app.json` depois de subir o app, ou a que
// sai dos casos simples do repo. Fica por repo em estado/apps/<dono>__<nome>/receita.json, fora do git: a limpeza do card não a leva.
// Os comandos são do mesmo tipo dos testes do card: código do repo, rodado no ambiente fechado (abrir-app.mjs). A validação aqui garante a
// forma (uma linha, tamanho, sem caractere escondido), não que o comando é bom.
import { closeSync, existsSync, fstatSync, lstatSync, openSync, readSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pastaApps, pastaEsteira } from "../comum/caminhos.mjs";
import { soVisivel } from "../comum/invisivel.mjs";
import { ehObjeto, gravarAtomico, lerJson } from "../comum/util.mjs";
import { ehOBrain, repoValido } from "./config.mjs";
import { preparoDoPacote } from "./linguagens.mjs";

export const ARQUIVO_DA_RECEITA = "app.json";
const MAX_ARQUIVO = 16 * 1024, MAX_COMANDO = 2000, MAX_CAMINHO = 300, MAX_ACESSO = 200, MAX_ACESSOS = 5;

// O que o QA lê (etapas.mjs). Um bloco só, para a etapa não ter duas versões do formato.
export const pedirReceita = (pasta) => [
  `Depois de provar que a app sobe, grave ${join(pasta, ARQUIVO_DA_RECEITA)}: com ele o dono abre a app num clique, sem terminal, quando o card entrar na main. Só JSON, neste formato:`,
  '{ "preparo": "<instala o que falta e cria o banco; \\"\\" se nada>", "comando": "./rodar.sh --porta {porta}", "caminho": "/", "acesso": [{ "usuario": "helena", "senha": "exemplo-2026" }] }',
  "`comando` sobe a app e fica rodando, escutando só em 127.0.0.1 na porta {porta} (a mesma vai em PORT, e HOST é 127.0.0.1): a que atende em 0.0.0.0 o painel fecha, porque a rede inteira a usaria sem entrar. O dono a vê por outro endereço, então ela aceita os nomes localhost e 127.0.0.1 com qualquer porta e monta link absoluto com o Host do pedido, nunca com localhost:{porta}. Os dois comandos têm uma linha, partem da raiz de um clone limpo do repo, rodam no sh (Git Bash no Windows), não fazem pergunta e podem rodar de novo por cima dos dados da vez anterior. `acesso`: só os logins de exemplo que a própria app documenta, nunca uma senha de verdade; sem eles, []. Se o projeto não abre no navegador, grave só { \"abre\": false }. Rode esses mesmos comandos uma vez antes de gravar.",
].join("\n");

const umaLinha = (v, max) => typeof v === "string" && v.length <= max && soVisivel(v) === v && !/[\n\t]/.test(v);
const CAMPOS = new Set(["abre", "preparo", "comando", "caminho", "acesso"]);

/** A receita conferida: { abre: false }, { preparo, comando, caminho, acesso } ou null se não vale. */
export function validarReceita(d) {
  if (!ehObjeto(d) || Object.keys(d).some((k) => !CAMPOS.has(k))) return null;
  if (d.abre === false) return Object.keys(d).length === 1 ? { abre: false } : null;
  if (d.abre !== undefined && d.abre !== true) return null;
  const { preparo = "", comando, caminho = "/", acesso = [] } = d;
  if (!umaLinha(comando, MAX_COMANDO) || !comando.trim() || !(preparo === null || umaLinha(preparo, MAX_COMANDO))) return null;
  // "//x" e "/\x" são endereço de outro site para o navegador.
  if (!umaLinha(caminho, MAX_CAMINHO) || !/^\/(?![/\\])[^\s\\]*$/.test(caminho)) return null;
  if (!Array.isArray(acesso) || acesso.length > MAX_ACESSOS) return null;
  const contas = acesso.map((a) => (ehObjeto(a) && Object.keys(a).every((k) => k === "usuario" || k === "senha") && umaLinha(a.usuario, MAX_ACESSO) && a.usuario.trim() && (a.senha === undefined || umaLinha(a.senha, MAX_ACESSO)) ? { usuario: a.usuario, senha: a.senha ?? "" } : null));
  if (contas.includes(null)) return null;
  return { preparo: (preparo ?? "").trim(), comando: comando.trim(), caminho, acesso: contas };
}

// Só arquivo comum e pequeno: quem escreve a pasta do card é o modelo.
function lerArquivoCurto(arquivo) {
  let f = null;
  try {
    if (!lstatSync(arquivo).isFile()) return null;
    f = openSync(arquivo, "r");
    const { size } = fstatSync(f);
    if (size > MAX_ARQUIVO) return null;
    const b = Buffer.alloc(size);
    return b.toString("utf8", 0, readSync(f, b, 0, size, 0));
  } catch { return null; } finally { if (f !== null) closeSync(f); }
}
/** A receita que o QA deixou na pasta do card, ou null (sem arquivo, torto, grande). */
export function lerReceitaDoCard(raiz, numero) {
  const texto = lerArquivoCurto(join(pastaEsteira(raiz), String(Number(numero)), ARQUIVO_DA_RECEITA));
  try { return texto === null ? null : validarReceita(JSON.parse(texto.replace(/^\uFEFF/, ""))); } catch { return null; }
}

// ---------- os casos simples, sem receita ----------

// O script que sobe o app, com a porta na forma que a ferramenta dele entende. As outras leem PORT.
// Só quando ela é o começo do script: com `concurrently "vite" ...` a porta iria para o concurrently.
const NO_COMECO = (ferramenta) => new RegExp(`^(?:cross-env\\s+)?(?:\\w+=\\S+\\s+)*${ferramenta}(?=\\s|$)`);
const PORTA_NA_LINHA = [
  [NO_COMECO("vite"), "--port {porta} --strictPort --host 127.0.0.1"],
  [NO_COMECO("astro"), "--port {porta} --host 127.0.0.1"],
  [NO_COMECO("next"), "-p {porta} -H 127.0.0.1"],
  [NO_COMECO("ng serve"), "--port {porta} --host 127.0.0.1"],
];
/** A receita de um app que se abre do jeito de sempre: package.json com `dev` ou `start`, ou um index.html solto. Senão, null. */
export function detectarReceita(pasta) {
  const pkg = lerJson(join(pasta, "package.json"));
  const script = ehObjeto(pkg?.scripts) ? ["dev", "start"].find((s) => typeof pkg.scripts[s] === "string" && pkg.scripts[s].trim()) : null;
  if (script) {
    const { gerenciador, preparo } = preparoDoPacote(pasta, pkg), extra = PORTA_NA_LINHA.find(([re]) => re.test(pkg.scripts[script].trim()))?.[1];
    return { preparo, comando: `${gerenciador} run ${script}${extra ? `${gerenciador === "npm" ? " --" : ""} ${extra}` : ""}`, caminho: "/", acesso: [], detectada: true };
  }
  // Com package.json e sem script, o index.html costuma ser a fonte de um build, não a página pronta.
  if (!pkg && existsSync(join(pasta, "index.html"))) return { estatico: true, preparo: "", comando: "", caminho: "/", acesso: [], detectada: true };
  return null;
}

// ---------- por repo ----------

export const chaveDoRepo = (repo) => { const r = repoValido(repo); return r ? r.toLowerCase().replace("/", "__") : null; };
export const pastaDoApp = (raiz, repo) => { const k = chaveDoRepo(repo); return k ? join(pastaApps(raiz), k) : null; };
const arquivoDoRepo = (raiz, repo) => { const p = pastaDoApp(raiz, repo); return p ? join(p, "receita.json") : null; };

/** A receita guardada do repo, com `numero` (o card de onde ela veio), ou null. */
export function receitaDoRepo(raiz, repo) {
  const a = arquivoDoRepo(raiz, repo), d = a ? lerJson(a) : null;
  if (!ehObjeto(d)) return null;
  const { numero, detectada, estatico, ...resto } = d;
  if (estatico === true) return { estatico: true, preparo: "", comando: "", caminho: "/", acesso: [], detectada: true, numero };
  const r = validarReceita(resto);
  return r ? { ...r, ...(detectada === true && { detectada: true }), numero } : null;
}

/**
 * O card entrou na main: guarda a receita dele para o repo. A do QA vale sobre a detectada, e sobre a de um card anterior. "Não abre" só
 * vale enquanto o repo não tem receita: um card que não mexe na tela não apaga a que já abre o app. Devolve a que ficou valendo.
 */
export function guardarReceita({ raiz, card, codigo = null }) {
  const arquivo = arquivoDoRepo(raiz, card?.repo);
  if (!arquivo || ehOBrain(card.repo)) return null;
  const antes = receitaDoRepo(raiz, card.repo), abria = antes && antes.abre !== false;
  const doCard = lerReceitaDoCard(raiz, card.numero);
  const nova = doCard && !(doCard.abre === false && abria) ? doCard : !antes || antes.detectada ? (codigo ? detectarReceita(codigo) : null) : null;
  if (!nova) return antes;
  gravarAtomico(arquivo, `${JSON.stringify({ ...nova, numero: card.numero }, null, 2)}\n`, 0o600);
  return { ...nova, numero: card.numero };
}

// O dono pediu ao Desenvolvedor que arrume o app, ou que descubra como abrir: { tipo: "arrumar" | "descobrir", numero }. Vale até ele abrir
// de novo ou outro card entrar. Enquanto vale, o QA do repo escreve a receita mesmo em card sem tela: o conserto pode ser só dela.
const arquivoDoPedido = (raiz, repo) => { const p = pastaDoApp(raiz, repo); return p ? join(p, "pedido.json") : null; };
export function pedidoDoRepo(raiz, repo) {
  const a = arquivoDoPedido(raiz, repo), d = a ? lerJson(a) : null;
  return ehObjeto(d) && ["arrumar", "descobrir"].includes(d.tipo) && Number.isSafeInteger(d.numero) ? { tipo: d.tipo, numero: d.numero } : null;
}
export function guardarPedido(raiz, repo, pedido) {
  const a = arquivoDoPedido(raiz, repo);
  if (!a) return;
  if (pedido) gravarAtomico(a, `${JSON.stringify(pedido)}\n`, 0o600); else rmSync(a, { force: true });
}
