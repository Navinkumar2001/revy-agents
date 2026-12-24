// Quais projetos cada agente vê. config/projetos-agentes.json: { "<agente>": ["slug", ...] }. Agente fora do arquivo vê
// Todos, e é assim que agente novo nasce; no arquivo, vê só os da lista (vazia: nenhum), e projeto novo não entra sozinho.
// A Revy e o agente que toca a esteira são fixos em Todos. A regra soma com a da pessoa (podeVer, projetos.mjs): as duas
// têm de deixar. Todo ponto que lê, lista, busca, grava ou passa projeto adiante pergunta aqui; nenhum refaz a conta.
// Na dúvida (arquivo ilegível, agente desconhecido, sem identidade) fecha.
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { idValido, lerAgentes, REVY, tipoDoAgente } from "../agente/agentes.mjs";
import { dormirParado, ehObjeto, erro, gravarAtomico } from "../comum/util.mjs";
import { pegarTrava } from "./git-sync.mjs";
import { listarProjetos } from "./projetos.mjs";

export const ARQUIVO_PROJETOS_AGENTES = "config/projetos-agentes.json";
const SLUG = /^[a-z0-9][a-z0-9-]{1,40}$/;
// No Windows "pasta.", "pasta " e "pasta::$DATA" abrem a mesma pasta com outro nome; nos outros são nomes comuns.
const nomeEstranho = (s) => process.platform === "win32" && /[:<>"|?*]|[. ]$/.test(s);
const RAIZES = ["projects", "archives", "resources", "spaces", "skills"];

// Arquivo quebrado lança: quem barra fecha, e quem grava recusa em vez de escrever por cima.
export function lerAcesso(raiz) {
  const arquivo = join(raiz, ARQUIVO_PROJETOS_AGENTES);
  let texto;
  try { texto = readFileSync(arquivo, "utf8"); } catch (e) { if (e.code === "ENOENT") return {}; throw e; }
  const dados = JSON.parse(texto);
  if (!ehObjeto(dados)) throw new Error(`${ARQUIVO_PROJETOS_AGENTES} deve ser um objeto.`);
  for (const [id, lista] of Object.entries(dados)) {
    if (!idValido(id) || !Array.isArray(lista) || lista.some((s) => typeof s !== "string")) throw new Error(`${ARQUIVO_PROJETOS_AGENTES}: entrada inválida (${id}).`);
  }
  return dados;
}

// Fixo em Todos pelo que o agente é: a Revy cuida de tudo, a esteira precisa do git e da máquina.
export const fixoDe = (id, ficha) => (id === REVY ? "revy" : tipoDoAgente(ficha) === "desenvolvedor" ? "esteira" : null);

// Os slugs que o agente vê; null: Todos.
export function projetosDoAgente(raiz, agente) {
  if (agente === REVY) return null;
  try {
    const registro = lerAgentes(raiz);
    if (typeof agente !== "string" || !Object.hasOwn(registro, agente)) return [];
    if (fixoDe(agente, registro[agente])) return null;
    const acesso = lerAcesso(raiz);
    return Object.hasOwn(acesso, agente) ? acesso[agente] : null;
  } catch { return []; }
}

// Ninguém tem lista: não há o que conferir, e tudo segue como antes da regra. Arquivo ilegível conta como "há".
export const haRegra = (raiz) => { try { return Object.keys(lerAcesso(raiz)).length > 0; } catch { return true; } };

// `quem`: um agente, ou a corrente inteira de um pedido passado adiante (vale o que todos veem). Sem ninguém: fecha.
const corrente = (quem) => (Array.isArray(quem) ? quem : [quem]);
export function ehRestrito(raiz, quem) {
  const todos = corrente(quem);
  return !todos.length || todos.some((a) => projetosDoAgente(raiz, a) !== null);
}
const slugLiberado = (raiz, quem, slug) => corrente(quem).length > 0 && corrente(quem).every((a) => { const v = projetosDoAgente(raiz, a); return v === null || v.includes(slug); });

// Muda quando muda o que a corrente vê; vazia se todos veem tudo. Vai no nome da sessão entre agentes: a que já leu um projeto
// não continua com quem não o vê.
export const marcaDoAcesso = (raiz, quem) => corrente(quem).map((a) => [a, projetosDoAgente(raiz, a)]).filter(([, l]) => l).map(([a, l]) => `${a}=${[...l].sort().join(",")}`).sort().join(";");

// O caminho de verdade no disco, com o nome canônico de cada pasta (link, caixa e apelido 8.3 resolvidos). O que ainda não
// existe entra como foi escrito, a partir da pasta que existe. Link quebrado ou pasta que não abre: null, não dá para saber.
function caminhoReal(raiz, rel) {
  const base = realpathSync.native(raiz), resto = [];
  for (let onde = join(raiz, rel); ; onde = dirname(onde)) {
    try { return relative(base, join(realpathSync.native(onde), ...resto)).split(sep).join("/"); } catch {
      let existe = true;
      try { lstatSync(onde); } catch (e) { existe = e.code !== "ENOENT" && e.code !== "ENOTDIR"; }
      if (existe || onde === dirname(onde)) return null;
      resto.unshift(basename(onde));
    }
  }
}

// O projeto que um caminho relativo toca. "": não é de projeto; null: não dá para dizer (fecha). O `_indice.md` das pastas
// de projeto passa, e quem o lê tira as linhas (filtrarLinks). A colheita do claude.ai traz projetos inteiros com outro nome:
// nenhum agente restrito a lê. Pasta ou arquivo solto em Projects/ que não é projeto também não está na lista de ninguém.
function slugDoCaminho(caminho) {
  const segs = String(caminho).replaceAll("\\", "/").split("/").filter((s) => s && s !== ".").map((s) => s.toLowerCase());
  if (segs.some((s) => s === ".." || nomeEstranho(s))) return null;
  const [a, b] = segs;
  if (a === "resources" && b === "claude-projects") return null;
  const dentro = a === "projects" ? segs.slice(1) : a === "archives" && b === "projetos" ? segs.slice(2) : [];
  return !dentro.length || (dentro.length === 1 && dentro[0] === "_indice.md") ? "" : dentro[0];
}

// `caminho` é relativo ao workspace ("Projects/obra/x.md") ou só o slug.
export function agenteVe(raiz, quem, caminho) {
  if (!ehRestrito(raiz, quem)) return true;
  if (typeof caminho !== "string") return false;
  if (SLUG.test(caminho) && !RAIZES.includes(caminho)) caminho = `Projects/${caminho}`;
  const passa = (rel) => { const slug = rel === null ? null : slugDoCaminho(rel); return slug === "" || (slug !== null && slugLiberado(raiz, quem, slug)); };
  try { return passa(caminho) && passa(caminhoReal(raiz, caminho)); } catch { return false; }
}

// Os projetos de agora que o agente não vê (ativos).
export const projetosFora = (raiz, quem) => listarProjetos(raiz).map((p) => p.slug).filter((s) => !slugLiberado(raiz, quem, s));

// Quem pede, para o podeVer somar a regra do agente à da pessoa em tudo o que roda dentro de `fn`. O MCP do brain abre
// um por chamada; o painel e o timer, que falam pelo dono, não abrem nenhum. `quem` vazio é pedido sem identidade: fecha.
const pedido = new AsyncLocalStorage();
export const comAgente = (quem, fn) => pedido.run({ quem: quem ?? [] }, fn);
export const quemPede = () => pedido.getStore()?.quem;
export const veNoPedido = (raiz, caminho) => { const p = pedido.getStore(); return !p || agenteVe(raiz, p.quem, caminho); };
export const restritoNoPedido = (raiz) => { const p = pedido.getStore(); return Boolean(p) && ehRestrito(raiz, p.quem); };
// O que é de um agente só (rotina, conversa) e o pedido restrito pode ver: é dele, e o projeto, se houver, está na lista.
export function doAgenteNoPedido(raiz, { agente, projeto }) {
  const p = pedido.getStore();
  if (!p || !ehRestrito(raiz, p.quem)) return true;
  const restritos = corrente(p.quem).filter((a) => ehRestrito(raiz, a));
  return restritos.length > 0 && restritos.every((a) => a === (agente ?? REVY)) && (!projeto || agenteVe(raiz, p.quem, projeto));
}

// ---------------------------------------------------------------------------
// Gravar
// ---------------------------------------------------------------------------
const TRAVA = "estado/projetos-agentes.lock";
const ESPERA_MS = 20, TENTATIVAS = 100;
// Lê e grava com a trava na mão: duas abas, ou o painel e o timer, não apagam a mudança um do outro.
function comTrava(raiz, fn) {
  const trava = join(raiz, TRAVA);
  mkdirSync(dirname(trava), { recursive: true });
  // No Windows, abrir a trava que outro processo está apagando dá EPERM: é a mesma espera.
  const pegar = () => { try { return pegarTrava(trava, Date.now(), 10_000); } catch (e) { if (["EPERM", "EACCES", "EBUSY"].includes(e.code)) return false; throw e; } };
  for (let i = 0; !pegar(); i++) {
    if (i >= TENTATIVAS) throw erro(503, "Outra mudança em quem vê os projetos ainda está gravando. Tente de novo.");
    dormirParado(ESPERA_MS);
  }
  try { return fn(); } finally { rmSync(trava, { force: true }); }
}
function lerParaGravar(raiz) {
  try { return lerAcesso(raiz); } catch { throw erro(409, "O arquivo de quem vê cada projeto (config/projetos-agentes.json) está com erro. Corrija e salve de novo; nada foi salvo."); }
}
// Devolve o caminho relativo, para o commit, ou null se nada mudou.
function gravar(raiz, antes, depois) {
  const texto = (v) => JSON.stringify(Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, l]) => [id, [...new Set(l)].sort()])), null, 2);
  if (texto(antes) === texto(depois)) return null;
  gravarAtomico(join(raiz, ARQUIVO_PROJETOS_AGENTES), `${texto(depois)}\n`);
  return ARQUIVO_PROJETOS_AGENTES;
}

function exigirMudavel(registro, agente) {
  if (typeof agente !== "string" || !Object.hasOwn(registro, agente)) throw erro(400, "Esse agente não existe mais.");
  if (fixoDe(agente, registro[agente])) throw erro(409, "Esse agente vê todos os projetos, e isso não muda.");
}
const exigirProjeto = (ativos, slug) => { if (typeof slug !== "string" || !ativos.includes(slug)) throw erro(400, "Esse projeto não existe mais."); };

// As mudanças entram sobre o que está gravado agora, todas ou nenhuma. Quem estava em Todos e perde um projeto passa a ter a
// lista dos outros projetos ativos; arquivado não entra, porque a tela não o mostra.
function mudar(raiz, mudancas) {
  const registro = lerAgentes(raiz), ativos = listarProjetos(raiz).map((p) => p.slug), vistas = new Map();
  for (const { agente, projeto, ve } of mudancas) {
    exigirMudavel(registro, agente);
    exigirProjeto(ativos, projeto);
    if (typeof ve !== "boolean") throw erro(400, "Mudança inválida.");
    const chave = `${agente}/${projeto}`;
    if (vistas.has(chave) && vistas.get(chave) !== ve) throw erro(400, "A mesma mudança veio com valores opostos.");
    vistas.set(chave, ve);
  }
  return comTrava(raiz, () => {
    const antes = lerParaGravar(raiz), depois = { ...antes }, viraram = new Set();
    for (const { agente, projeto, ve } of mudancas) {
      if (!Object.hasOwn(depois, agente)) { if (ve) continue; viraram.add(agente); depois[agente] = ativos; }
      depois[agente] = ve ? [...depois[agente], projeto] : depois[agente].filter((s) => s !== projeto);
    }
    return { arquivo: gravar(raiz, antes, depois), virouEscolhidos: [...viraram] };
  });
}
const listaDe = (v) => { if (!Array.isArray(v) || v.some((m) => !ehObjeto(m))) throw erro(400, "As mudanças devem ser uma lista."); return v; };
// Os dois lados da mesma lista: o projeto diz quais agentes o veem; o agente diz quais projetos vê.
export const definirNoProjeto = (raiz, projeto, mudancas) => { exigirProjeto(listarProjetos(raiz).map((p) => p.slug), projeto); return mudar(raiz, listaDe(mudancas).map(({ agente, ve }) => ({ agente, projeto, ve }))); };
export const definirNoAgente = (raiz, agente, mudancas) => { exigirMudavel(lerAgentes(raiz), agente); return mudar(raiz, listaDe(mudancas).map(({ projeto, ve }) => ({ agente, projeto, ve }))); };

// A lista inteira do agente: "todos" tira a entrada; uma lista troca a que havia.
export function definirAcesso(raiz, agente, projetos) {
  exigirMudavel(lerAgentes(raiz), agente);
  if (projetos !== "todos") {
    if (!Array.isArray(projetos)) throw erro(400, "Os projetos devem ser uma lista.");
    const ativos = listarProjetos(raiz).map((p) => p.slug);
    for (const slug of projetos) exigirProjeto(ativos, slug);
  }
  return comTrava(raiz, () => {
    const antes = lerParaGravar(raiz), { [agente]: _antiga, ...resto } = antes;
    return { arquivo: gravar(raiz, antes, projetos === "todos" ? resto : { ...resto, [agente]: projetos }) };
  });
}

// Agente apagado sai do arquivo: outro com o mesmo id nasce em Todos.
export const esquecerAgente = (raiz, agente) => definirSemConferir(raiz, (acesso) => { const { [agente]: _fora, ...resto } = acesso; return resto; });
// Projeto recriado com um slug que já foi de outro é projeto novo: sai das listas antes de existir.
export const esquecerProjeto = (raiz, slug) => definirSemConferir(raiz, (acesso) => Object.fromEntries(Object.entries(acesso).map(([id, l]) => [id, l.filter((s) => s !== slug)])));
function definirSemConferir(raiz, fn) {
  if (!existsSync(join(raiz, ARQUIVO_PROJETOS_AGENTES))) return null;
  return comTrava(raiz, () => { const antes = lerParaGravar(raiz); return gravar(raiz, antes, fn(antes)); });
}
