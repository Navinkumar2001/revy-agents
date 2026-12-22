// Skills do motor: a pasta Skills/ do motor e a do workspace se completam.
// A resolução é por arquivo: o SKILL.md do workspace vale no lugar do motor; LOGS.md e LEARNINGS.md são sempre
// do workspace; o motor nunca é gravado. Regra da spec de 2 dez.
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { lerCliente, moduloLigado } from "../comum/cliente.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { raizDoMotor } from "../comum/raizes.mjs";

export const SKILLS_DO_MOTOR = Object.freeze({
  anotar: { quando: '"anota", "não esquece"' },
  "captura-aprendizado": { quando: '"deu errado, faz assim": correção de skill' },
  lembretes: { quando: '"me lembra amanhã às 8h": lembrete com hora' },
  "gerar-arquivo": { quando: '"faz um PDF disso", "me manda em planilha"' },
  lint: { quando: "saúde da pasta" },
  entrevista: { quando: '"quero ensinar uma tarefa"', modulo: "entrevista" },
  promover: { quando: "fato repetido da memória vira regra ou skill", modulo: "promocaoMemoria" },
});

// O índice em inglês, para o workspace em inglês. O nome da skill é o mesmo nos dois.
const QUANDO_EN = Object.freeze({
  anotar: '"note this", "don\'t forget"',
  "captura-aprendizado": '"that went wrong, do it like this": skill correction',
  lembretes: '"remind me tomorrow at 8": reminder with a time',
  "gerar-arquivo": '"make a PDF of this", "send it as a spreadsheet"',
  lint: "health of the folder",
  entrevista: '"I want to teach a task"',
  promover: "repeated fact in memory becomes a rule or a skill",
});
const emIngles = (raiz) => { try { return lerCliente(raiz).idioma === "en"; } catch { return false; } };
const quandoDe = (raiz, nome) => (emIngles(raiz) ? QUANDO_EN[nome] : SKILLS_DO_MOTOR[nome].quando);

export const SO_DO_WORKSPACE = Object.freeze(["LOGS.md", "LEARNINGS.md"]);

// Trocas por workspace, só para teste (como a fila do brain).
const pastas = new Map();

export function usarSkillsDoMotor(raiz, pasta) {
  pastas.set(resolve(raiz), pasta);
}

export function pastaDoMotor(raiz) {
  return pastas.get(resolve(raiz)) ?? join(raizDoMotor(), emIngles(raiz) ? "Skills-en" : "Skills");
}

export function nomeDeSkillDoMotor(nome) {
  return Object.hasOwn(SKILLS_DO_MOTOR, nome);
}

const real = (caminho) => { try { return realpathSync.native(caminho); } catch { return caminho; } };

function ehArquivo(caminho) {
  try { return statSync(caminho).isFile(); } catch { return false; }
}

function ehLink(caminho) {
  try { return lstatSync(caminho).isSymbolicLink(); } catch { return false; }
}

// Pasta de skill no motor: pasta de verdade (não link) com SKILL.md.
function pastaDaSkill(raiz, nome) {
  const pasta = join(pastaDoMotor(raiz), nome);
  let st;
  try { st = lstatSync(pasta); } catch { return null; }
  if (!st.isDirectory() || st.isSymbolicLink()) return null;
  return ehArquivo(join(pasta, "SKILL.md")) ? pasta : null;
}

// Módulo que lança vale desligado.
function moduloAtivo(raiz, nome) {
  try { return moduloLigado(nome, raiz); } catch { return false; }
}

export function skillsDoMotor(raiz) {
  if (!pastas.has(resolve(raiz)) && real(raiz) === real(raizDoMotor())) return [];
  return Object.keys(SKILLS_DO_MOTOR).filter((nome) => {
    if (!pastaDaSkill(raiz, nome)) return false;
    const { modulo } = SKILLS_DO_MOTOR[nome];
    if (modulo && !moduloAtivo(raiz, modulo)) return false;
    return !existsSync(join(raiz, "Skills", nome, "SKILL.md"));
  });
}

export function origemDaSkill(raiz, nome) {
  if (!/^[a-z0-9-]+$/.test(nome)) return null;
  if (existsSync(join(raiz, "Skills", nome, "SKILL.md"))) return "workspace";
  return skillsDoMotor(raiz).includes(nome) ? "motor" : null;
}

export function moduloDesligado(raiz, nome) {
  if (!nomeDeSkillDoMotor(nome)) return null;
  const { modulo } = SKILLS_DO_MOTOR[nome];
  if (!modulo || !pastaDaSkill(raiz, nome)) return null;
  return moduloAtivo(raiz, modulo) ? null : modulo;
}

export function arquivoDoMotor(raiz, rel) {
  const m = /^Skills\/([^/]+)\/(.+)$/.exec(rel);
  if (!m) return null;
  const [, nome, resto] = m;
  if (origemDaSkill(raiz, nome) !== "motor") return null;
  const partes = resto.split("/");
  if (partes.some((p) => p === "" || p === ".." || p.startsWith("."))) return null;
  if (SO_DO_WORKSPACE.includes(resto)) return null;
  const alvo = join(pastaDoMotor(raiz), nome, ...partes);
  if (!ehArquivo(alvo)) return null;
  const raizSkills = real(pastaDoMotor(raiz));
  const realDoAlvo = real(alvo);
  return realDoAlvo.startsWith(join(raizSkills, nome) + sep) ? alvo : null;
}

export function itensDoMotor(raiz, rel) {
  if (rel === "Skills") {
    const nomes = skillsDoMotor(raiz);
    return nomes.length ? nomes : null;
  }
  const m = /^Skills\/([^/]+)$/.exec(rel);
  if (!m) return null;
  const nome = m[1];
  if (origemDaSkill(raiz, nome) !== "motor") return null;
  const pasta = join(pastaDoMotor(raiz), nome);
  let nomes;
  try { nomes = readdirSync(pasta); } catch { return null; }
  return nomes.filter((n) => !n.startsWith(".") && !SO_DO_WORKSPACE.includes(n) && !ehLink(join(pasta, n))).sort();
}

export function linhaNaTabela(texto, linha) {
  const eol = texto.includes("\r\n") ? "\r\n" : "\n";
  const linhas = texto.split(eol);
  const ultima = linhas.findLastIndex((l) => l.startsWith("|"));
  if (ultima < 0) return null;
  linhas.splice(ultima + 1, 0, linha);
  return linhas.join(eol);
}

function citadasNaTabela(texto) {
  const nomes = new Set();
  for (const linha of texto.split(/\r?\n/)) {
    const m = linha.match(/^\s*\|\s*`([^`]+)`\s*\|/);
    if (m) nomes.add(m[1]);
  }
  return nomes;
}

// Arquivos de uma skill do motor, relativos com "/": recursivo, sem link, sem nome com ponto na frente,
// sem os que são sempre do workspace, em ordem.
function arquivosDaSkill(pasta, rel = "") {
  const arquivos = [];
  for (const nome of readdirSync(pasta).sort()) {
    if (nome.startsWith(".") || (!rel && SO_DO_WORKSPACE.includes(nome))) continue;
    const caminho = join(pasta, nome);
    if (ehLink(caminho)) continue;
    if (lstatSync(caminho).isDirectory()) arquivos.push(...arquivosDaSkill(caminho, `${rel}${nome}/`));
    else arquivos.push(`${rel}${nome}`);
  }
  return arquivos.sort();
}

// Copia a skill do motor para o workspace antes de mudar (a cópia do workspace vale no lugar da do motor).
// Confere tudo antes de tocar o disco. SKILL.md por último: é ele que faz a cópia valer.
// Qualquer falha, na cópia ou no `depois`, apaga o que esta chamada criou e devolve o SKILLS.md de antes.
export function trazerDoMotor(raiz, nome, { depois } = {}) {
  if (existsSync(join(raiz, "Skills", nome, "SKILL.md"))) throw new Error(`a skill ${nome} já está no workspace`);
  if (origemDaSkill(raiz, nome) !== "motor") throw new Error(`a skill ${nome} não vem do motor`);
  const origem = join(pastaDoMotor(raiz), nome);
  const arquivos = arquivosDaSkill(origem); // relativos com "/", recursivo, sem link, sem nome com ponto na frente, sem SO_DO_WORKSPACE, em .sort()
  for (const a of arquivos) {
    if (existsSync(join(raiz, "Skills", nome, a))) throw new Error(`Skills/${nome}/${a} já existe no workspace sem o SKILL.md: resolva antes`);
  }
  const tabela = join(raiz, "SKILLS.md");
  const antes = existsSync(tabela) ? readFileSync(tabela, "utf8") : "";
  const citada = citadasNaTabela(antes).has(nome);
  const novaTabela = citada ? null : linhaNaTabela(antes, `| \`${nome}\` | ${quandoDe(raiz, nome)} |`);
  if (!citada && novaTabela === null) throw new Error("SKILLS.md não tem tabela de skills");

  const criados = [], pastasCriadas = [];
  let tabelaGravada = false;
  const copiar = (a) => {
    const destino = join(raiz, "Skills", nome, a);
    for (let d = dirname(destino); !existsSync(d); d = dirname(d)) pastasCriadas.push(d);
    criados.push(destino);
    gravarAtomico(destino, readFileSync(join(origem, a), "utf8"));
  };
  try {
    for (const a of arquivos) if (a !== "SKILL.md") copiar(a);
    if (novaTabela !== null) { gravarAtomico(tabela, novaTabela); tabelaGravada = true; }
    copiar("SKILL.md");
    depois?.();
  } catch (erro) {
    // Cada remoção é independente: um caminho que não dá para apagar (filho de arquivo, por exemplo)
    // não pode parar a limpeza do resto e deixar cópia pela metade no workspace.
    const limpezas = [];
    const limpar = (fn) => { try { fn(); } catch (e) { limpezas.push(e); } };
    for (const c of criados.reverse()) {
      limpar(() => rmSync(c, { force: true }));
      limpar(() => rmSync(`${c}.tmp`, { force: true }));
    }
    if (tabelaGravada) limpar(() => gravarAtomico(tabela, antes));
    limpar(() => rmSync(`${tabela}.tmp`, { force: true }));
    for (const d of pastasCriadas.sort((x, y) => y.length - x.length)) {
      limpar(() => { if (existsSync(d) && !readdirSync(d).length) rmSync(d, { recursive: true }); });
    }
    if (limpezas.length) erro.message += ` (e a limpeza falhou: ${limpezas[0].message})`;
    throw erro;
  }
  return [...arquivos.map((a) => `Skills/${nome}/${a}`), ...(novaTabela !== null ? ["SKILLS.md"] : [])];
}

// Pasta do workspace só com arquivos que são sempre do workspace: a skill do motor continua valendo.
export function pastaSoComLog(raiz, nome) {
  if (!nomeDeSkillDoMotor(nome)) return false;
  const pasta = join(raiz, "Skills", nome);
  if (!existsSync(pasta)) return false;
  let itens;
  try { itens = readdirSync(pasta); } catch { return false; }
  return itens.every((n) => SO_DO_WORKSPACE.includes(n));
}

export function indiceDeSkills(raiz, texto) {
  const listadas = new Set();
  for (const linha of texto.split(/\r?\n/)) {
    const m = linha.match(/^\s*\|\s*`([^`]+)`\s*\|/);
    if (m) listadas.add(m[1]);
  }
  const visiveis = skillsDoMotor(raiz);
  let saida = texto;
  for (const nome of Object.keys(SKILLS_DO_MOTOR)) {
    if (listadas.has(nome) || !visiveis.includes(nome)) continue;
    const novo = linhaNaTabela(saida, `| \`${nome}\` | ${quandoDe(raiz, nome)} |`);
    if (novo === null) return texto;
    saida = novo;
  }
  return saida;
}
