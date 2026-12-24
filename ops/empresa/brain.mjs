// A pasta do brain vista por um agente: leitura do que é compartilhado e uma
// fila de propostas no lugar da escrita. O agente não tem write nesta pasta; o
// que ele propõe só entra no arquivo depois do "sim" do dono (aprovar).
// A fila mora no banco (ops/empresa/fila.mjs): propor, aprovar, recusar e expirar são assíncronos.
//
// Quem chama decide a pessoa: o servidor MCP passa a do ambiente dele, nunca um
// argumento vindo do modelo.
//
//   node ops/empresa/brain.mjs fila
//   node ops/empresa/brain.mjs aprovar <id> --por <pessoa> [--sem-sync]
//   node ops/empresa/brain.mjs recusar <id> --por <pessoa> [--motivo "..."]
import { createHash, randomBytes } from "node:crypto";
import { diferenca } from "../comum/diff.mjs";
import { linhasDoCaso, linhasDosCasos } from "../comum/fila-modelo.mjs";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { EXT_PROJETO, MAX_REFERENCIA, adicionarArquivo, filtrarLinks, lerProjeto, podeVer } from "./projetos.mjs";
import { exigirSemTelefone, lerCrons, validarAgenteDaRotina, validarHorario } from "../aprovacao/crons.mjs";
import { INVISIVEL, soVisivel, temInvisivel } from "../comum/invisivel.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { lerAgentes, REVY, tipoDoAgente } from "../agente/agentes.mjs";
import { moduloLigado } from "../comum/cliente.mjs";
import { descreverEntrega, descreverExecutor, descreverGatilho, executorDe, validarEntrega, validarExecutor, validarGatilho } from "../rotinas/evento.mjs";
import { acharSegredos, sync } from "./git-sync.mjs";
import { bancoPreguicoso, urlDoBanco } from "../comum/banco.mjs";
import { naTabela } from "../aprovacao/autonomia-banco.mjs";
import { rotinaDeOutroLigado } from "../aprovacao/autonomia-dos-outros.mjs";
import { criarFila, filaEmMemoria } from "./fila.mjs";
import { riscosDaRotina, validarAcoes, versaoDaRotina } from "../aprovacao/rotinas.mjs";
import { registrarSinal } from "./sinais.mjs";
import { anotarRecusaDeSkill } from "./preferencias.mjs";
import { chatLigado } from "../esteira/tarefas-tools.mjs";
import { ehDesenvolvedor } from "../pessoas/pessoa.mjs";
import { comConf, ehMemoria, gravarFato, removerLinha, renovarLinha, vencidos } from "./memoria.mjs";
import { TIPOS, UNICOS, escreverFato, lerFato } from "./fatos.mjs";
import { memoriaProjetosLigada } from "./memoria-projetos.mjs";
import { doAgenteNoPedido, restritoNoPedido, veNoPedido } from "./projetos-do-agente.mjs";
import { PESSOA_COLETA } from "../pessoas/pessoa-base.mjs";
import { NIVEIS, NOME_ACAO, NOME_SKILL, comScriptDeclarado, validarCasos, rodarCasos, registrarAprovacao } from "../skills/scripts.mjs";
import { checarProposta, chamarRevisor } from "../skills/scripts-checagem.mjs";
import { MARCADOR_VAZIO, revisarSkill, problemasDaSkill, temSecao, validarCasoRegressao } from "../skills/skills.mjs";
import { arquivoDoMotor, indiceDeSkills, itensDoMotor, origemDaSkill, pastaSoComLog, skillsDoMotor, SO_DO_WORKSPACE, trazerDoMotor } from "../skills/skills-do-motor.mjs";
import { paradas, repetidas } from "./limpeza.mjs";
import { relativo, arquivoCrons, arquivoPessoas, PASTAS_INTERNAS } from "../comum/caminhos.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { fuso } from "../comum/fuso.mjs";

// O que um agente alcança. Área privada, fila, segredos e código ficam de fora
// por não estarem aqui, e não por uma lista do que é proibido.
const PASTAS = ["Spaces", "Projects", "Resources", "Skills", "Archives"];
const ARQUIVO_DE_RAIZ = /^[A-Z][A-Z_]*\.md$/;
const PRAZO_MS = 72 * 60 * 60 * 1000;
export const MAX_PENDENTES = 10;
const MAX_TEXTO = 500;
const MAX_QUANDO = 200;
const MAX_CONTEUDO = 8000;
const MAX_EDICAO = 32768;
const MAX_LINHAS_RASCUNHO = 80;
const MAX_DESTINOS = 10;
const MAX_DESTINO = 80;
const MAX_NOME_CRON = 60;
// CR, LF, ESC e afins: no rascunho do dono, uma sequência dessas pode esconder ou trocar o destino.
// Inclui os controles de direção do texto (U+202A-202E, U+2066-2069), que trocam a ordem do que se lê.
const CONTROLE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
// Igual, mas deixa passar LF e TAB: o conteúdo de uma skill tem várias linhas.
const CONTROLE_MENOS_QUEBRA = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const CONTROLE_GLOBAL = new RegExp(CONTROLE.source, "g");
const MAX_NOME_SKILL = 64;
const SLUG = /^[a-z][a-z0-9-]*$/;

// Todo texto que um agente propõe e o dono lê no rascunho passa por aqui: um
// tipo novo de proposta não esquece de recusar controle. `campo` entra na mensagem.
function exigirSemControle(valor, campo, { multilinha = false } = {}) {
  if ((multilinha ? CONTROLE_MENOS_QUEBRA : CONTROLE).test(valor)) {
    throw new Error(`${campo}: ${multilinha ? "sem caracteres de controle (só quebra de linha e tab)" : "uma linha só, sem caracteres de controle"}`);
  }
}

function recusa() {
  return new Error("fora do alcance");
}

// No Windows, "pasta::$INDEX_ALLOCATION", "arquivo::$DATA", "pasta." e "pasta " abrem o mesmo item que "pasta" e
// escapam de um filtro que compara o nome. Nome de verdade nunca tem ":" nem termina em ponto ou espaço.
// Só vale com a memória por projeto ligada (memoria-projetos.mjs); desligada, o filtro é o de antes.
const NOME_ESTRANHO = /[:<>"|?*]|[. ]$/;

function relativoPermitido(rel, raiz) {
  const partes = rel.split("/");
  if (partes.some((p) => NOME_ESTRANHO.test(p) && memoriaProjetosLigada(raiz))) return false;
  if (PASTAS_INTERNAS.includes(partes[0])) return false;
  if (partes.some((p) => !p || p.startsWith("."))) return false;
  return partes.length === 1 ? ARQUIVO_DE_RAIZ.test(partes[0]) || PASTAS.includes(partes[0]) : PASTAS.includes(partes[0]);
}

// Devolve { rel, abs } de um caminho permitido, ou lança. Confere duas vezes: o
// caminho pedido e, se existir, o caminho real, para link não servir de atalho.
// `total` (só a coleta de fatos, via propor com alcanceTotal) pula o podeVer: o resto das regras fica.
// `motor` (só na leitura) deixa o arquivo de uma skill do motor valer quando o workspace não tem o SKILL.md dela.
function resolver(raiz, pessoa, caminho, { total = false, motor = false } = {}) {
  exigirPessoa(pessoa);
  if (typeof caminho !== "string") throw recusa();
  let limpo = caminho.trim().replaceAll("\\", "/");
  // Uma barra na frente é o jeito do modelo dizer "da raiz"; duas é caminho de rede e segue recusado.
  if (/^\/(?!\/)/.test(limpo) && memoriaProjetosLigada(raiz)) limpo = limpo.slice(1);
  if (!limpo || CONTROLE.test(limpo) || limpo.startsWith("/") || /^[A-Za-z]:/.test(limpo)) throw recusa();
  const rel = posix.normalize(limpo).replace(/\/$/, "");
  if (rel.startsWith("..") || !relativoPermitido(rel, raiz)) throw recusa();
  // Projeto que o agente não vê responde como o que não existe, e nem o nome vaza.
  if (!total && !veNoPedido(raiz, rel)) throw new Error(`não existe: ${rel}`);
  if (!total && !podeVer(raiz, pessoa, rel)) throw recusa();
  const doMotor = motor ? arquivoDoMotor(raiz, rel) : null;
  if (doMotor) return { rel, abs: doMotor, doMotor: true };
  const abs = join(raiz, rel);
  if (existsSync(abs)) {
    // `.native` devolve o nome canônico do disco: o apelido 8.3 do Windows ("PROJET~1") vira o nome de verdade.
    const real = relative(realpathSync.native(raiz), realpathSync.native(abs)).split(sep).join("/");
    if (real.startsWith("..") || !relativoPermitido(real, raiz) || (!total && !podeVer(raiz, pessoa, real))) throw recusa();
  }
  return { rel, abs };
}

// Sem olhar a caixa: em disco que não a distingue (Windows, Mac), `_INDICE.md` abre o mesmo arquivo.
const ehIndice = (rel) => /(^|\/)_indice\.md$/i.test(rel);
// Quem lê o índice sem as linhas de alguns projetos não o escreve: gravaria o arquivo sem elas.
const indicePartido = (raiz, rel) => ehIndice(rel) && restritoNoPedido(raiz);

// Caminho absoluto de um arquivo da pasta do brain, com as mesmas regras do `ler`.
export function caminhoDaEmpresa(raiz, pessoa, caminho) {
  const { rel, abs } = resolver(raiz, pessoa, caminho, { motor: true });
  if (!existsSync(abs) || !statSync(abs).isFile()) throw new Error(`não existe: ${rel}`);
  return abs;
}

export function ler(raiz, pessoa, caminho) {
  const { rel, abs } = resolver(raiz, pessoa, caminho, { motor: true });
  if (!existsSync(abs) || !statSync(abs).isFile()) throw new Error(`não existe: ${rel}`);
  const texto = textoDe(raiz, pessoa, abs);
  return rel === "SKILLS.md" ? indiceDeSkills(raiz, texto) : texto;
}

// Texto de um arquivo da empresa; um _indice.md sai sem as linhas de projeto alheio.
export function textoDe(raiz, pessoa, abs) {
  const texto = readFileSync(abs, "utf8");
  if (!ehIndice(abs.split(sep).join("/"))) return texto;
  const rel = relative(realpathSync(raiz), realpathSync(dirname(abs))).split(sep).join("/");
  return filtrarLinks(raiz, pessoa, rel, texto);
}

export function listar(raiz, pessoa, pasta = "") {
  exigirPessoa(pessoa);
  if (!pasta || pasta === "." || pasta === "/") {
    const itens = readdirSync(raiz).filter((n) => relativoPermitido(n, raiz));
    const linhas = itens.map((n) => (statSync(join(raiz, n)).isDirectory() ? `${n}/` : n));
    if (!itens.includes("Skills") && skillsDoMotor(raiz).length) linhas.push("Skills/");
    return linhas.sort().join("\n");
  }
  const { rel, abs } = resolver(raiz, pessoa, pasta);
  // Pasta do workspace só com LOGS.md/LEARNINGS.md de skill do motor que não está visível (módulo desligado): não é skill.
  const soLog = (n) => rel === "Skills" && pastaSoComLog(raiz, n) && origemDaSkill(raiz, n) === null;
  const doMotor = itensDoMotor(raiz, rel);
  if (doMotor && !existsSync(join(abs, "_indice.md"))) {
    const doWorkspace = existsSync(abs) && statSync(abs).isDirectory() ? readdirSync(abs).filter((n) => !n.startsWith(".") && !soLog(n)) : [];
    return [...new Set([...doWorkspace, ...doMotor])].filter((n) => podeVer(raiz, pessoa, `${rel}/${n}`)).sort().join("\n");
  }
  if (!existsSync(abs) || !statSync(abs).isDirectory()) throw new Error(`não existe: ${rel}`);
  const indice = join(abs, "_indice.md");
  if (existsSync(indice)) {
    // Índice só com o cabeçalho (pasta recém-criada): diz que está vazia, em vez de devolver o texto-modelo e o
    // modelo achar que a listagem falhou. Só com a memória por projeto ligada.
    if (memoriaProjetosLigada(raiz) && !/^\s*[-*] /m.test(readFileSync(indice, "utf8"))) return "(vazia: nenhum item guardado nesta pasta)";
    return textoDe(raiz, pessoa, indice);
  }
  return readdirSync(abs).filter((n) => !n.startsWith(".") && !soLog(n) && podeVer(raiz, pessoa, `${rel}/${n}`)).sort().join("\n");
}

// ---------------------------------------------------------------------------
// Fila de propostas
// ---------------------------------------------------------------------------
// Uma fila por raiz, aberta no primeiro uso. Os testes trocam por filaEmMemoria() com usarFila.
const filas = new Map();
export function usarFila(raiz, fila) { filas.set(resolve(raiz), fila); }
// Sem banco configurado não há fila: o timer pula os passos dela em vez de alertar a cada rodada.
export function temFila(raiz) {
  return filas.has(resolve(raiz)) || Boolean(urlDoBanco({ raiz }));
}
const bancos = new Map();
function bancoDe(raiz) {
  const chave = resolve(raiz);
  if (!bancos.has(chave)) bancos.set(chave, bancoPreguicoso({ raiz }));
  return bancos.get(chave);
}
export function filaDe(raiz) {
  const chave = resolve(raiz);
  if (!filas.has(chave)) filas.set(chave, criarFila(bancoDe(raiz)));
  return filas.get(chave);
}

function exigirPessoa(pessoa) {
  if (typeof pessoa !== "string" || !SLUG.test(pessoa)) throw new Error("pessoa inválida");
}

function dataDe(agora) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: fuso() }).format(new Date(agora));
}

function palavras(texto) {
  const semAcento = texto.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
  return new Set(semAcento.match(/[a-z0-9]{4,}/g) ?? []);
}

// Linhas do destino que falam do mesmo assunto, para o dono ver o conflito.
function parecidas(conteudo, texto) {
  const alvo = palavras(texto);
  return conteudo.split(/\r?\n/).filter((l) => {
    if (!l.startsWith("- ")) return false;
    const comuns = [...palavras(l.replace(/\(via @[^)]*\)|\(conf\. [\d-]+\)/g, ""))].filter((p) => alvo.has(p));
    return comuns.length >= 2;
  });
}

export async function pendentes(raiz) {
  return filaDe(raiz).pendentes();
}

function exigirSemSegredo(...textos) {
  if (textos.some((t) => acharSegredos(t).length)) throw new Error("parece conter segredo: não entra em arquivo");
}

// `ignorar`: a proposta que a nova vai trocar não ocupa vaga.
async function exigirVaga(raiz, pessoa, ignorar = null, { naConversa = false } = {}) {
  if ((await pendentes(raiz)).filter((p) => p.pessoa === pessoa && p.id !== ignorar).length >= MAX_PENDENTES) {
    throw new Error(naConversa && ehDono(raiz, pessoa)
      ? `pendentes demais: você já tem ${MAX_PENDENTES} propostas esperando aprovação; aprove ou recuse alguma antes de propor outra`
      : "pendentes demais esperando o dono: aguarde uma resposta antes de propor outra");
  }
}

function novoId(agora) {
  return `${agora.toString(36)}-${randomBytes(3).toString("hex")}`;
}

// A proposta só existe depois de gravada no banco: quem chama responde "enviada" só se isto voltar.
function gravarPendente(raiz, proposta) {
  return filaDe(raiz).inserir(proposta);
}

// `prova` (opcional, da reflexão noturna): a pergunta que deu errado e um trecho da resposta errada.
// Aprovada a correção, vira um caso em config/evals-aprendizado.json: a mesma pergunta não repete o erro.
const MAX_PROVA = 300;
function validarProva(prova) {
  if (prova === undefined || prova === null) return null;
  const { pergunta, erro } = prova ?? {};
  if (typeof pergunta !== "string" || typeof erro !== "string" || !pergunta.trim() || !erro.trim() || pergunta.length > MAX_PROVA || erro.length > MAX_PROVA) throw new Error(`prova: { pergunta, erro }, cada um com até ${MAX_PROVA} caracteres`);
  exigirSemControle(pergunta.trim(), "a prova"); exigirSemControle(erro.trim(), "a prova");
  exigirSemSegredo(pergunta, erro);
  return { pergunta: pergunta.trim(), erro: erro.trim() };
}

const CASOS_APRENDIDOS = "config/evals-aprendizado.json";
const escaparRegex = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function gravarProva(raiz, proposta, agora) {
  const arquivo = join(raiz, CASOS_APRENDIDOS);
  let casos = [];
  try { casos = JSON.parse(readFileSync(arquivo, "utf8")); } catch { /* primeiro caso */ }
  casos.push({ grupo: "aprendizado", nome: `correção ${proposta.id}: ${proposta.prova.pergunta.slice(0, 60)}`, perfil: "evadmin", pergunta: proposta.prova.pergunta, espera: { naoCitar: [escaparRegex(proposta.prova.erro)] }, aprovadoEm: new Date(agora).toISOString() });
  mkdirSync(dirname(arquivo), { recursive: true });
  gravarAtomico(arquivo, JSON.stringify(casos, null, 2) + "\n");
  return CASOS_APRENDIDOS;
}

const semAcento = (t) => t.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
export const precisaSim = (tipo, nivel) => nivel === "fora" || ["contato", "contrato", "regra"].includes(tipo);
export function nivelDaFonte(raiz, fonte) {
  let cfg = {};
  try { cfg = JSON.parse(readFileSync(join(raiz, "config/fontes-nivel.json"), "utf8")); } catch { /* sem config: tudo fora */ }
  const chave = semAcento(String(fonte ?? "").trim().split(/\s+/)[0]);
  return Object.hasOwn(cfg, chave) ? cfg[chave] : "fora";
}

// `link`, `conferido`, `substitui` e `alcanceTotal` são da coleta de fatos (pessoa "coleta", que não colabora em projeto
// nenhum); o MCP do agente não os repassa. `alcanceTotal` só pula o podeVer, e a aprovação o respeita.
export async function propor(raiz, { pessoa, caminho, texto, tipo, ate, fonte, link, conferido = true, substitui, alcanceTotal = false, prova, caso, agora = Date.now() }) {
  exigirPessoa(pessoa);
  // Só a coleta alcança projeto fechado: de outra pessoa a flag é ignorada (a pessoa passa pelo podeVer de sempre).
  const total = alcanceTotal === true && pessoa === PESSOA_COLETA;
  const { rel, abs } = resolver(raiz, pessoa, caminho, { total, motor: true });
  if (!rel.endsWith(".md") || (existsSync(abs) && !statSync(abs).isFile()) || indicePartido(raiz, rel)) throw recusa();
  if (typeof texto !== "string" || !texto.trim()) throw new Error("texto vazio");
  // Antes de qualquer regex: a limpeza abaixo varre o texto inteiro, e um texto de centenas de KB travava o processo.
  if (texto.length > MAX_TEXTO * 4 && memoriaProjetosLigada(raiz)) throw new Error(`texto longo demais (máximo ${MAX_TEXTO} caracteres)`);
  exigirSemControle(texto.trim(), "a proposta");
  // O fato, a skill e a edição saem sem o que a tela não mostra: o que se guarda é o que o dono lê.
  texto = soVisivel(texto);
  if (!texto.trim()) throw new Error("texto vazio");
  // O modelo às vezes manda a linha pronta ("- 2026-11-09 [decisão · x]: frase (via @ana)"); a tool já põe data,
  // etiqueta e autor, então tiro o que ele repetiu. Data solta no começo pode ser o próprio fato: só sai se veio
  // com etiqueta ou com "(via @...)". Só com a memória por projeto ligada.
  const bruto = texto.trim().replace(/^-\s*/, "");
  const jaMontada = memoriaProjetosLigada(raiz) && (/^\d{4}-\d{2}-\d{2}\s*\[[^\]\n]*\]\s*:/.test(bruto) || /\(via @[^)\n]*\)\s*(?:\(conf\. [^)\n]*\)\s*)?$/.test(bruto));
  const limpo = (jaMontada
    ? bruto.replace(/^\d{4}-\d{2}-\d{2}(?:\s*\[[^\]\n]*\])?\s*:\s+/, "").replace(/(?:\s*\((?:via @[^)\n]*|conf\. \d{4}-\d{2}-\d{2})\))+\s*$/, "").trim()
    : bruto) || bruto;
  if (limpo.length > MAX_TEXTO) throw new Error(`texto longo demais (máximo ${MAX_TEXTO} caracteres)`);
  exigirSemSegredo(limpo);
  const skill = rel.match(/^Skills\/([a-z0-9-]+)\/SKILL\.md$/)?.[1];
  if (skill) {
    if (!caso) throw new Error("correção de skill precisa de um caso de regressão em `caso`");
    const v = validarCasoRegressao(caso, skill);
    if (!v.ok) throw new Error(`caso inválido: ${v.erros.join("; ")}`);
    caso = { ...caso, regressao: true };
    exigirSemSegredo(JSON.stringify(caso));
  } else if (caso) {
    throw new Error("caso só vale para Skills/<nome>/SKILL.md");
  }
  // Linha solta num arquivo de skill do motor criaria no workspace um arquivo só com ela (um SKILL.md assim
  // esconderia o do motor). Só LOGS.md e LEARNINGS.md, que são sempre do workspace, recebem linha.
  const daSkill = rel.match(/^Skills\/([a-z0-9-]+)\/(.+)$/);
  if (!caso && daSkill && origemDaSkill(raiz, daSkill[1]) === "motor" && !SO_DO_WORKSPACE.includes(daSkill[2])) throw recusa();
  if (tipo !== undefined && !TIPOS.includes(tipo)) throw new Error(`tipo inválido: use ${TIPOS.join(", ")}`);
  if (ate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(ate)) throw new Error("ate no formato AAAA-MM-DD");
  if (fonte !== undefined && (typeof fonte !== "string" || fonte.length > 200)) throw new Error("fonte: texto curto (até 200 caracteres)");
  if (fonte !== undefined) { exigirSemControle(String(fonte), "a fonte"); fonte = soVisivel(fonte); exigirSemSegredo(fonte); if (/[\[\]]| · /.test(fonte)) throw new Error("fonte sem colchetes nem ·"); }
  if (link !== undefined && (typeof link !== "string" || link.length > 500 || !/^https:\/\/[^\s[\]]+$/.test(link))) throw new Error("link: endereço https sem espaços nem colchetes");
  if (substitui !== undefined) { if (typeof substitui !== "string" || !substitui.trim() || substitui.length > 800) throw new Error("substitui: a linha do fato substituído"); exigirSemControle(substitui, "substitui"); exigirSemSegredo(substitui); }
  const comProva = validarProva(prova);
  await exigirVaga(raiz, pessoa);

  const linha = tipo
    ? escreverFato({ data: dataDe(agora), tipo, ate: ate ?? null, fonte: fonte?.trim() || null, link: link ?? null, conferido: conferido !== false, substituido: null, resolvido: null, texto: limpo, autor: pessoa, conf: null })
    // Fato sem tipo de MEMORY.md nasce confirmado hoje: "(conf. AAAA-MM-DD)" (ops/empresa/memoria.mjs).
    : ((l) => (ehMemoria(rel) ? comConf(l, dataDe(agora)) : l))(`- ${dataDe(agora)}: ${limpo} (via @${pessoa})`);
  const proposta = {
    id: novoId(agora),
    pessoa,
    caminho: rel,
    linha,
    ...(tipo ? { tipoFato: tipo } : {}),
    ...(substitui ? { substitui } : {}),
    ...(total ? { alcanceTotal: true } : {}),
    existentes: existsSync(abs) ? parecidas(textoDe(raiz, pessoa, abs), limpo) : [],
    ...(comProva ? { prova: comProva } : {}),
    ...(caso ? { caso } : {}),
    criadaEm: new Date(agora).toISOString(),
    estado: "pendente",
  };
  await gravarPendente(raiz, proposta);
  return proposta;
}

// Uma skill inteira: o arquivo e a linha na tabela do SKILLS.md só entram na aprovação.
// No gateway cada perfil vê a tool com o próprio nome (`brain_ana__propor`). O que vai para um
// arquivo que todos leem leva o nome comum, senão a skill escrita por um só serve para ele.
const nomeComumDasTools = (texto) => texto.replace(/\bbrain_[a-z0-9-]+__/g, "brain__");

export async function proporSkill(raiz, { pessoa, nome, quando, conteudo, casos, agora = Date.now(), chamarModelo, semParecer = false, conversa = null, sessao = null }) {
  exigirPessoa(pessoa);
  if (!SLUG.test(nome ?? "")) throw new Error("nome inválido: use letras minúsculas, números e hífen");
  if (nome.length > MAX_NOME_SKILL) throw new Error(`nome longo demais (máximo ${MAX_NOME_SKILL} caracteres)`);
  if (origemDaSkill(raiz, nome) === "motor") throw new Error(`já existe a skill ${nome} (vem do motor: para mudar, proponha uma edição de Skills/${nome}/SKILL.md)`);
  if (existsSync(join(raiz, "Skills", nome)) && !pastaSoComLog(raiz, nome)) throw new Error(`já existe a skill ${nome}`);
  // Pedido de ajuste na mesma conversa, pela mesma pessoa, troca a pendente; qualquer outro caso recusa.
  // A antiga só sai da fila depois de a nova ser gravada: se a revisão ou o insert falharem, ela continua lá.
  const repetida = (await pendentes(raiz)).find((p) => p.tipo === "skill" && p.nome === nome);
  const anterior = repetida && conversa && repetida.pessoa === pessoa && repetida.conversa === conversa ? repetida : null;
  if (repetida && !anterior) throw new Error(`já há proposta pendente para a skill ${nome}`);
  if (typeof quando !== "string" || !quando.trim()) throw new Error("quando vazio");
  if (typeof conteudo === "string") conteudo = nomeComumDasTools(conteudo);
  exigirSemControle(quando.trim(), "quando");
  const q = nomeComumDasTools(soVisivel(quando).trim());
  if (!q) throw new Error("quando vazio");
  if (q.includes("|")) throw new Error("quando é uma linha só, sem |");
  if (q.length > MAX_QUANDO) throw new Error(`quando longo demais (máximo ${MAX_QUANDO} caracteres)`);
  if (typeof conteudo !== "string" || !conteudo.trim()) throw new Error("conteúdo vazio");
  exigirSemControle(conteudo, "conteúdo", { multilinha: true });
  conteudo = soVisivel(conteudo);
  if (conteudo.length > MAX_CONTEUDO) throw new Error(`conteúdo longo demais (máximo ${MAX_CONTEUDO} caracteres)`);
  exigirSemSegredo(q, conteudo, JSON.stringify(casos ?? null));
  if (!Array.isArray(casos) || !casos.length) throw new Error("casos vazios: mande de 2 a 5 casos");
  exigirSemControle(JSON.stringify(casos), "casos", { multilinha: true });
  const contrato = problemasDaSkill({ nome, conteudo, casos });
  if (!contrato.ok) throw new Error(`a skill não passou no contrato: ${contrato.erros.join("; ")}`);
  // Vaga antes da revisão paga: quem já está no limite não gasta chamada de modelo.
  await exigirVaga(raiz, pessoa, anterior?.id, { naConversa: !!conversa });
  // Gravação direta do dono: o contrato acima é o gate; o parecer pago não decide mais nada.
  const parecer = semParecer ? { parecer: "", recomendacao: "direto", avisos: [] } : await revisarSkill({ nome, quando: q, conteudo, casos, ...(chamarModelo ? { chamarModelo } : {}) });

  const proposta = {
    id: novoId(agora),
    tipo: "skill",
    pessoa,
    caminho: `Skills/${nome}/SKILL.md`,
    nome,
    quando: q,
    conteudo,
    casos,
    parecer: parecer.parecer,
    recomendacao: parecer.recomendacao,
    avisos: [...contrato.avisos, ...parecer.avisos],
    criadaEm: new Date(agora).toISOString(),
    estado: "pendente",
    ...(conversa ? { conversa, sessao: sessao ?? null } : {}),
  };
  // O dono vê a proposta na própria conversa: o push do timer não repete.
  if (conversa && ehDono(raiz, pessoa)) proposta.avisadaEm = proposta.criadaEm;
  await gravarPendente(raiz, proposta);
  if (anterior) {
    // Troca, não recusa: sem sinal de aprendizado. Se a antiga já foi resolvida no meio, a nova segue.
    await filaDe(raiz).descartar(anterior.id, { estado: "substituida", motivo: "ajustada na conversa", resolvidaEm: proposta.criadaEm, resolvidaPor: pessoa })
      .catch((e) => { if (!/não está pendente/.test(e.message)) throw e; });
  }
  return proposta;
}

// Um script de skill (spec seção 7): passa pela checagem (código, testes, revisão) antes de chegar ao dono.
// Nível 3 pede dois "sim" de pessoas diferentes: um dono e um desenvolvedor.
const MAX_SCRIPT = 32768;
export async function proporScript(raiz, { pessoa, skill, acao, nivel, codigo, casos, dominios = [], tools = [], chaves = [], grava = [], agora = Date.now(), chamarModelo = chamarRevisor, rodarTestes }) {
  exigirPessoa(pessoa);
  if (!NOME_SKILL.test(skill ?? "")) throw new Error("skill inválida");
  if (!NOME_ACAO.test(acao ?? "")) throw new Error("acao inválida: minúsculas, números e hífen");
  if (!NIVEIS.includes(nivel)) throw new Error("nivel: 1, 2 ou 3");
  if (origemDaSkill(raiz, skill) === "motor") throw new Error(`a skill ${skill} vem do motor: proponha antes uma edição de Skills/${skill}/SKILL.md (isso traz a skill para o workspace) e depois o script`);
  const md = join(raiz, "Skills", skill, "SKILL.md");
  if (!existsSync(md)) throw new Error(`a skill ${skill} não existe`);
  const casosTexto = typeof casos === "string" ? casos : JSON.stringify(casos ?? null);
  for (const [campo, valor] of [["codigo", codigo], ["casos", casosTexto]]) {
    if (typeof valor !== "string" || !valor.trim()) throw new Error(`${campo} vazio`);
    if (Buffer.byteLength(valor, "utf8") > MAX_SCRIPT) throw new Error(`${campo} longo demais (máximo ${MAX_SCRIPT} bytes)`);
    exigirSemControle(valor, campo, { multilinha: true });
    if (temInvisivel(valor)) throw new Error(INVISIVEL);
  }
  casos = validarCasos(casosTexto);
  exigirSemSegredo(codigo, casosTexto);
  if ((await pendentes(raiz)).some((p) => p.tipo === "script" && p.skill === skill && p.acao === acao)) throw new Error(`já há proposta pendente para o script ${skill}/${acao}`);
  const skillMd = readFileSync(md, "utf8");
  comScriptDeclarado(skillMd, { acao, nivel, dominios, tools, chaves, grava }); // valida nível, dominios, tools, chaves e grava
  await exigirVaga(raiz, pessoa);

  const r = await checarProposta({
    codigo, casos, skillMd, nivel, chamarModelo,
    rodarTestes: rodarTestes ?? (() => rodarCasos(raiz, { skill, acao, nivel, dominios, tools, chaves, grava, codigo, casos })),
  });
  if (!r.ok) {
    const porque = r.etapa === "revisão" ? `a revisão não recomendou: ${r.parecer}` : r.problemas.join("; ");
    throw new Error(`o script não passou na etapa ${r.etapa}: ${porque}`);
  }
  const proposta = {
    id: novoId(agora),
    tipo: "script",
    pessoa,
    caminho: `Skills/${skill}/scripts/${acao}.mjs`,
    skill, acao, nivel, dominios, tools, chaves, grava, codigo, casos,
    parecer: r.parecer,
    recomendacao: r.recomendacao,
    ...(r.resumo ? { resumo: r.resumo } : {}),
    ...(r.riscos ? { riscos: r.riscos } : {}),
    avisos: r.avisos ?? [],
    aprovacoes: [],
    criadaEm: new Date(agora).toISOString(),
    estado: "pendente",
  };
  await gravarPendente(raiz, proposta);
  return proposta;
}

const sha256 = (texto) => createHash("sha256").update(texto).digest("hex");

// O arquivo inteiro na versão nova. `base` amarra a proposta ao conteúdo que o
// agente viu: se o arquivo mudar antes do "sim", a aprovação não sobrescreve.
export async function proporEdicao(raiz, { pessoa, caminho, conteudo, prova, agora = Date.now() }) {
  exigirPessoa(pessoa);
  const { rel, abs } = resolver(raiz, pessoa, caminho, { motor: true });
  if (!rel.endsWith(".md") || !existsSync(abs) || !statSync(abs).isFile() || indicePartido(raiz, rel)) throw recusa();
  if (typeof conteudo !== "string" || !conteudo.trim()) throw new Error("conteúdo vazio");
  conteudo = nomeComumDasTools(conteudo);
  if (Buffer.byteLength(conteudo, "utf8") > MAX_EDICAO) throw new Error(`conteúdo longo demais (máximo ${MAX_EDICAO} bytes)`);
  exigirSemControle(conteudo, "conteúdo", { multilinha: true });
  conteudo = soVisivel(conteudo);
  exigirSemSegredo(conteudo);
  const atual = readFileSync(abs, "utf8");
  if (conteudo === atual) throw new Error("a edição não muda o arquivo");
  const comProva = validarProva(prova);
  const skill = rel.match(/^Skills\/([a-z0-9-]+)\/SKILL\.md$/)?.[1];
  if (skill) {
    const casosArq = join(dirname(abs), "casos.json");
    if (!existsSync(casosArq)) throw new Error("a skill não tem casos.json: a edição precisa dos casos");
    let casos;
    try { casos = JSON.parse(readFileSync(casosArq, "utf8")); } catch { throw new Error("casos.json inválido"); }
    if (!Array.isArray(casos)) throw new Error("casos.json inválido");
    const contrato = problemasDaSkill({ nome: skill, conteudo, casos });
    if (!contrato.ok) throw new Error(`a skill não passou no contrato: ${contrato.erros.join("; ")}`);
  }
  await exigirVaga(raiz, pessoa);

  const proposta = {
    id: novoId(agora),
    tipo: "edicao",
    pessoa,
    caminho: rel,
    conteudo,
    base: sha256(atual),
    ...(comProva ? { prova: comProva } : {}),
    criadaEm: new Date(agora).toISOString(),
    estado: "pendente",
  };
  await gravarPendente(raiz, proposta);
  return proposta;
}

// "Ainda vale?" (ops/empresa/memoria.mjs): uma pendência para cada fato de MEMORY.md com a confirmação
// vencida, aberta pelo timer antes da colheita semanal. Aprovar ("1, 3") renova o "(conf. ...)";
// recusar abre a proposta de remoção da linha (ver `recusar`). Não conta no teto de pendências.
const AUTOR_CONFIRMACAO = "reflexao";
export async function proporConfirmacoes(raiz, { agora = Date.now(), blame } = {}) {
  const abertas = new Set((await pendentes(raiz)).filter((p) => p.tipo === "confirmacao").map((p) => `${p.caminho}\n${p.linha}`));
  const novas = [];
  for (const f of vencidos(raiz, agora, { blame })) {
    if (abertas.has(`${f.rel}\n${f.texto}`)) continue;
    const proposta = { id: novoId(agora + novas.length), tipo: "confirmacao", pessoa: AUTOR_CONFIRMACAO, caminho: f.rel, linha: f.texto, confirmadoEm: f.confirmadoEm, criadaEm: new Date(agora).toISOString(), estado: "pendente" };
    await gravarPendente(raiz, proposta);
    novas.push(proposta);
  }
  return novas;
}

// Limpeza semanal (ops/empresa/limpeza.mjs): linha repetida vira edição que tira a cópia; arquivo parado vira
// proposta de mover para Archives/. Só propõe; o que já está na fila não se repete.
export async function proporLimpeza(raiz, { agora = Date.now(), achar = { repetidas, paradas } } = {}) {
  const abertas = new Set((await pendentes(raiz)).filter((p) => p.pessoa === AUTOR_CONFIRMACAO).map((p) => `${p.tipo}\n${p.caminho}`));
  const novas = [];
  const gravar = async (p) => {
    if (abertas.has(`${p.tipo}\n${p.caminho}`)) return;
    const proposta = { id: novoId(agora + novas.length), pessoa: AUTOR_CONFIRMACAO, ...p, criadaEm: new Date(agora).toISOString(), estado: "pendente" };
    await gravarPendente(raiz, proposta);
    novas.push(proposta);
  };
  for (const r of achar.repetidas(raiz)) await gravar({ tipo: "edicao", caminho: r.caminho, conteudo: r.conteudo, base: sha256(r.atual), motivo: `limpeza: ${r.tirou} linha(s) repetida(s)` });
  for (const r of achar.paradas(raiz, { agora })) await gravar({ tipo: "arquivar", caminho: r.caminho, destino: r.destino, base: sha256(readFileSync(join(raiz, r.caminho), "utf8")), mudouEm: r.mudouEm, lidoEm: r.lidoEm });
  return novas;
}

// A fonte do GitHub é lida com o login `gh` do servidor (o GitHub do dono): quem não é dono não a dispara.
function exigirGithubSoDoDono(raiz, gatilho, pessoa) {
  if (gatilho.tipo === "github" && !ehDono(raiz, pessoa)) throw new Error("a fonte do GitHub lê com o login do dono: só o dono");
}
// Credencial dentro de URL (https://usuario:senha@host) não é pega por acharSegredos e iria para crons.json, que é commitado.
const URL_COM_CREDENCIAL = /[a-z][a-z0-9+.-]*:\/\/[^\/\s@]*@/i;
function exigirSemSegredoDeEvento(texto) {
  if (URL_COM_CREDENCIAL.test(texto)) throw new Error("parece conter segredo: não entra em arquivo");
  exigirSemSegredo(texto);
}

// Um cron: quando rodar, o que pedir ao agente e quem recebe mensagem. Só a
// aprovação grava; quem executa é ops/aprovacao/crons.mjs, lendo config/crons.json.
// `nome` é opcional: o rótulo que o dono lê na lista de rotinas do painel.
// `projeto` é opcional: amarra a rotina a um projeto que o proponente pode ver.
// `acoes` são as tools com efeito que a rotina fará; aprovar o cron aprova essas (ops/aprovacao/rotinas.mjs).
// `id` é opcional: o id de uma rotina da própria pessoa que esta proposta troca (a proposta guarda em `muda`).
const EVENTO_SO_LE = "rotina por evento não roda no agente que cuida das tarefas pelo chat: peça na conversa da Revy";
export async function proporCron(raiz, opcoes = {}) {
  const { pessoa, horario, gatilho, executor, entrega, pedido, enviaPara = [], nome, projeto, acoes, id, agente, agora = Date.now(), ...desconhecidos } = opcoes;
  if (Object.keys(desconhecidos).length) throw new Error(`campo desconhecido: ${Object.keys(desconhecidos).join(", ")}`);
  exigirPessoa(pessoa);
  const temHorario = horario !== undefined && horario !== null;
  const temGatilho = gatilho !== undefined && gatilho !== null;
  const temExecutor = executor !== undefined && executor !== null;
  const temEntrega = entrega !== undefined && entrega !== null;
  // Rotina por evento é uma instalação inteira (módulo): desligado, gatilho e executor são recusados juntos.
  if ((temGatilho || temExecutor || temEntrega) && !moduloLigado("rotinasEvento", raiz)) throw new Error("rotina por evento não está ligada nesta instalação");
  if (temHorario && temGatilho) throw new Error("a rotina não pode ter horário e gatilho juntos");
  if (!temGatilho && (temExecutor || temEntrega)) throw new Error("executor e entrega só valem para rotina por evento (com gatilho)");
  const doAgente = validarAgenteDaRotina(raiz, agente, pessoa);
  // A entrada do agente de Prospecção no gateway não tem tools: a rotina por evento dele não teria como rodar.
  if (temGatilho && chatLigado(raiz, doAgente)) throw new Error(EVENTO_SO_LE);
  if (temGatilho && doAgente && tipoDoAgente(lerAgentes(raiz)[doAgente]) === "prospeccao") throw new Error("rotina por evento não roda no agente de Prospecção: peça na conversa da Revy");
  // Gatilho, executor e entrega passam pelos validadores do módulo; um campo inválido recusa a proposta inteira.
  const doEvento = temGatilho
    ? (() => {
        const g = validarGatilho(gatilho);
        exigirGithubSoDoDono(raiz, g, pessoa);
        const ex = validarExecutor(raiz, executor, pessoa);
        const en = validarEntrega({ entrega: entrega ?? null, gatilho: g, executor: ex });
        return { gatilho: g, executor: ex, entrega: en };
      })()
    : null;
  const normalizado = doEvento ? null : validarHorario(horario);
  // "Muda minha rotina para 9:33" criava outra e a antiga seguia rodando. Com `id`, o "sim" troca a entrada
  // daquela rotina, que mantém o id (e o histórico no crons.log), em vez de acrescentar uma ao lado.
  if (id !== undefined && id !== null && !cronsDe(raiz, pessoa).some((c) => c.id === id)) throw new Error("rotina a mudar não existe entre as suas: veja brain__crons");
  let doProjeto = null;
  if (projeto !== undefined && projeto !== null) {
    if (typeof projeto !== "string" || !lerProjeto(raiz, projeto) || !veNoPedido(raiz, `Projects/${projeto}`)) throw new Error("projeto não encontrado");
    if (!podeVer(raiz, pessoa, `Projects/${projeto}`)) throw recusa();
    doProjeto = projeto;
  }
  const rotulo = nome === undefined || nome === null ? null : typeof nome === "string" ? nome.trim() : "";
  if (rotulo !== null) {
    if (!rotulo) throw new Error("nome vazio");
    exigirSemControle(rotulo, "nome");
    if (rotulo.length > MAX_NOME_CRON) throw new Error(`nome longo demais (máximo ${MAX_NOME_CRON} caracteres)`);
  }
  if (typeof pedido !== "string" || !pedido.trim()) throw new Error("pedido vazio");
  const p = pedido.trim();
  exigirSemControle(p, "o pedido");
  if (p.length > MAX_TEXTO) throw new Error(`pedido longo demais (máximo ${MAX_TEXTO} caracteres)`);
  if (!Array.isArray(enviaPara) || enviaPara.length > MAX_DESTINOS) throw new Error(`enviaPara é uma lista de até ${MAX_DESTINOS} itens`);
  const destinos = enviaPara.map((d) => (typeof d === "string" ? d.trim() : ""));
  if (destinos.some((d) => !d || d.length > MAX_DESTINO)) {
    throw new Error(`enviaPara: cada item é uma linha de até ${MAX_DESTINO} caracteres, sem vazio e sem caracteres de controle`);
  }
  for (const d of destinos) { exigirSemControle(d, "enviaPara"); exigirSemTelefone(d); }
  // O dono aprova a rotina pelo que lê na tela, e ela roda sem ninguém olhando: nada escondido.
  if ([p, rotulo, ...destinos].some(temInvisivel)) throw new Error(INVISIVEL);
  const comEfeito = validarAcoes(acoes);
  if (doEvento?.executor?.tipo === "claude-code" && comEfeito.length) throw new Error("acoes não valem com o executor Claude Code: o que ele pode fazer está no cartão");
  exigirSemSegredo(p, ...destinos, ...(rotulo ? [rotulo] : []), ...(doEvento ? [JSON.stringify(doEvento)] : []));
  if (doEvento) exigirSemSegredoDeEvento(JSON.stringify(doEvento));
  await exigirVaga(raiz, pessoa);

  const riscos = riscosDaRotina({ acoes: comEfeito, enviaPara: destinos });
  const proposta = {
    id: novoId(agora),
    tipo: "cron",
    pessoa,
    ...(rotulo ? { nome: rotulo } : {}),
    ...(doProjeto ? { projeto: doProjeto } : {}),
    ...(doAgente ? { agente: doAgente } : {}),
    ...(doEvento ? { gatilho: doEvento.gatilho, executor: doEvento.executor, entrega: doEvento.entrega } : { horario: normalizado }),
    pedido: p,
    enviaPara: destinos,
    acoes: comEfeito,
    ...(riscos.length ? { riscos } : {}),
    ...(id ? { muda: id } : {}),
    // Nascida no agente do chat das tarefas, que só lê: a rotina também só lê, mesmo que o chat seja desligado depois.
    ...(chatLigado(raiz, doAgente) ? { soLe: true } : {}),
    criadaEm: new Date(agora).toISOString(),
    estado: "pendente",
  };
  await gravarPendente(raiz, proposta);
  return proposta;
}

// Um anexo que a pessoa recebeu (arquivos/recebido-*) vai para Projects/<slug>/arquivos/ pela fila
// (spec do banco, seção 7). Só para projeto em que ela é colaboradora; a cópia acontece na aprovação,
// e o hash amarra a proposta ao arquivo que ela viu.
const RECEBIDO = /^recebido-[\w.()-]{1,150}$/;
export async function proporArquivo(raiz, { pessoa, arquivo, projeto, agora = Date.now() }) {
  exigirPessoa(pessoa);
  const nome = typeof arquivo === "string" ? arquivo.trim().replace(/^arquivos[\\/]/, "") : "";
  if (!RECEBIDO.test(nome)) throw new Error("arquivo: use arquivos/recebido-<nome>, um anexo que você recebeu");
  const origem = join(raiz, "privado", pessoa, "arquivos", nome);
  if (!existsSync(origem) || !statSync(origem).isFile()) throw new Error("arquivo não encontrado na sua pasta");
  if (typeof projeto !== "string" || !lerProjeto(raiz, projeto) || !veNoPedido(raiz, `Projects/${projeto}`)) throw new Error("projeto não encontrado");
  if (!podeVer(raiz, pessoa, `Projects/${projeto}`)) throw recusa();
  const ext = nome.slice(nome.lastIndexOf(".") + 1).toLowerCase();
  if (!EXT_PROJETO.includes(ext)) throw new Error(`tipo não aceito no projeto: use ${EXT_PROJETO.join(", ")}`);
  const bytes = readFileSync(origem);
  if (bytes.length > MAX_REFERENCIA) throw new Error(`arquivo acima de ${MAX_REFERENCIA / 1048576} MB`);
  // No projeto o nome perde o prefixo do anexo: recebido-2026-10-19-planta.pdf vira planta.pdf.
  const destino = nome.replace(/^recebido-(\d{4}-\d\d-\d\d-)?/, "") || nome;
  await exigirVaga(raiz, pessoa);
  const proposta = {
    id: novoId(agora),
    tipo: "arquivo",
    pessoa,
    caminho: `Projects/${projeto}/arquivos/${destino}`,
    projeto,
    origem: nome,
    destino,
    bytes: bytes.length,
    base: createHash("sha256").update(bytes).digest("hex"),
    criadaEm: new Date(agora).toISOString(),
    estado: "pendente",
  };
  await gravarPendente(raiz, proposta);
  return proposta;
}

function exigirId(id) {
  if (typeof id !== "string" || !/^[a-z0-9-]+$/.test(id)) throw new Error("id inválido");
}

// A linha de correção entra no fim da seção Aprendizados, antes da próxima seção.
// O marcador "o agente escreve aqui" sai na primeira correção; repetir não duplica.
function inserirAprendizado(texto, linha) {
  const linhas = texto.split(/\r?\n/);
  const inicio = linhas.findIndex((l) => temSecao(l, "Aprendizados"));
  if (inicio < 0) throw new Error("a skill não tem seção ## Aprendizados");
  const fimDaSecao = () => {
    let fim = inicio + 1;
    while (fim < linhas.length && !/^##\s/.test(linhas[fim])) fim++;
    return fim;
  };
  for (let i = fimDaSecao() - 1; i > inicio; i--) {
    if (MARCADOR_VAZIO.test(linhas[i].trim())) linhas.splice(i, 1);
  }
  const fim = fimDaSecao();
  if (linhas.slice(inicio + 1, fim).some((l) => l.trim() === linha.trim())) return linhas.join("\n");
  let ultimo = fim;
  while (ultimo > inicio + 1 && !linhas[ultimo - 1].trim()) ultimo--;
  linhas.splice(ultimo, 0, linha);
  return linhas.join("\n");
}

// Proposta com `substitui`: a linha velha ganha "substituído <data>". Casa exato e só a primeira;
// se a linha já mudou, nada é marcado e a nova só entra. Fato único já é marcado pelo gravarFato.
function marcarSubstituida(texto, proposta) {
  if (!proposta.substitui || proposta.caso) return texto;
  const linhas = texto.split("\n");
  const i = linhas.findIndex((l) => l.replace(/\r$/, "") === proposta.substitui);
  const velha = i < 0 ? null : lerFato(proposta.substitui);
  if (!velha || velha.substituido) return texto;
  linhas[i] = escreverFato({ ...velha, substituido: lerFato(proposta.linha)?.data ?? dataDe(Date.now()) });
  return linhas.join("\n");
}

const comQuebraFinal = (texto) => (texto.endsWith("\n") ? texto : `${texto}\n`);

// O que cada tipo de proposta grava na aprovação; devolve os caminhos que mexeu.
// Pendência sem `tipo` é de linha (as que já existiam antes das skills).
function aplicarLinha(raiz, proposta) {
  // Confere de novo: a política pode ter mudado desde que a proposta entrou.
  const { rel, abs } = resolver(raiz, proposta.pessoa, proposta.caminho, { total: proposta.alcanceTotal === true });
  const mexidos = [rel];
  const skill = rel.match(/^Skills\/([a-z0-9-]+)\/SKILL\.md$/)?.[1];
  // Correção de skill que vem do motor: o workspace não tem o SKILL.md, então o ramo de baixo lançaria
  // "a skill não tem SKILL.md". Confere tudo em memória, depois traz a skill e grava no workspace.
  if (proposta.caso && skill && origemDaSkill(raiz, skill) === "motor") return aplicarCasoNoMotor(raiz, proposta, { rel, abs, skill });
  // Linha solta num arquivo de skill do motor criaria no workspace um arquivo só com ela (um SKILL.md assim
  // esconderia o do motor). Só LOGS.md e LEARNINGS.md, que são sempre do workspace, recebem linha.
  const daSkill = rel.match(/^Skills\/([a-z0-9-]+)\/(.+)$/);
  if (!proposta.caso && daSkill && origemDaSkill(raiz, daSkill[1]) === "motor" && !SO_DO_WORKSPACE.includes(daSkill[2])) throw recusa();

  // Lê e valida casos.json antes de escrever: falha aqui deixa o SKILL.md intacto.
  let casosArq = null;
  let listaCasos = null;
  if (proposta.caso) {
    if (!skill) throw new Error("caso só vale para Skills/<nome>/SKILL.md");
    if (!existsSync(abs) || !statSync(abs).isFile()) throw new Error("a skill não tem SKILL.md");
    const validado = validarCasoRegressao(proposta.caso, skill);
    if (!validado.ok) throw new Error(`caso inválido: ${validado.erros.join("; ")}`);
    casosArq = join(dirname(abs), "casos.json");
    if (!existsSync(casosArq)) throw new Error("a skill não tem casos.json");
    try { listaCasos = JSON.parse(readFileSync(casosArq, "utf8")); } catch { throw new Error("casos.json inválido"); }
    if (!Array.isArray(listaCasos)) throw new Error("casos.json inválido");
    if (!listaCasos.some((c) => JSON.stringify(c) === JSON.stringify(proposta.caso))) listaCasos = [...listaCasos, proposta.caso];
  }

  if (UNICOS.includes(proposta.tipoFato) && !proposta.caso) {
    const fato = lerFato(proposta.linha);
    if (fato) return gravarFato(raiz, rel, fato, { hoje: fato.data }).mexidos;
  }
  let novo = null;
  if (existsSync(abs)) {
    const atual = marcarSubstituida(readFileSync(abs, "utf8"), proposta);
    novo = proposta.caso
      ? inserirAprendizado(atual, proposta.linha)
      : `${atual}${atual.endsWith("\n") || !atual ? "" : "\n"}${proposta.linha}\n`;
    if (proposta.caso) {
      const contrato = problemasDaSkill({ nome: skill, conteudo: novo, casos: listaCasos });
      if (!contrato.ok) throw new Error(`a skill não passou no contrato: ${contrato.erros.join("; ")}`);
    }
  }

  // casos.json primeiro, SKILL.md por último: se a segunda escrita falhar, a linha não entrou.
  if (proposta.caso) {
    gravarAtomico(casosArq, JSON.stringify(listaCasos, null, 2) + "\n");
    mexidos.push(posix.join(posix.dirname(rel), "casos.json"));
  }
  if (novo === null) {
    mkdirSync(dirname(abs), { recursive: true });
    gravarAtomico(abs, `${proposta.linha}\n`);
    const indice = join(dirname(abs), "_indice.md");
    if (existsSync(indice)) {
      const atual = readFileSync(indice, "utf8");
      appendFileSync(indice, `${atual.endsWith("\n") ? "" : "\n"}- \`${posix.basename(rel)}\` — criado por proposta de @${proposta.pessoa}\n`);
      mexidos.push(posix.join(posix.dirname(rel), "_indice.md"));
    }
  } else {
    gravarAtomico(abs, comQuebraFinal(novo));
  }
  return mexidos;
}

// A correção (linha em Aprendizados mais o caso de regressão) sobre a versão do motor, gravada na cópia do workspace.
function aplicarCasoNoMotor(raiz, proposta, { rel, abs, skill }) {
  const validado = validarCasoRegressao(proposta.caso, skill);
  if (!validado.ok) throw new Error(`caso inválido: ${validado.erros.join("; ")}`);
  const casosRel = posix.join(posix.dirname(rel), "casos.json");
  const mdMotor = arquivoDoMotor(raiz, rel), casosMotor = arquivoDoMotor(raiz, casosRel);
  if (!mdMotor) throw new Error("a skill não tem SKILL.md");
  if (!casosMotor) throw new Error("a skill não tem casos.json");
  let listaCasos;
  try { listaCasos = JSON.parse(readFileSync(casosMotor, "utf8")); } catch { throw new Error("casos.json inválido"); }
  if (!Array.isArray(listaCasos)) throw new Error("casos.json inválido");
  if (!listaCasos.some((c) => JSON.stringify(c) === JSON.stringify(proposta.caso))) listaCasos = [...listaCasos, proposta.caso];
  const novo = inserirAprendizado(readFileSync(mdMotor, "utf8"), proposta.linha);
  const contrato = problemasDaSkill({ nome: skill, conteudo: novo, casos: listaCasos });
  if (!contrato.ok) throw new Error(`a skill não passou no contrato: ${contrato.erros.join("; ")}`);
  const copiados = trazerDoMotor(raiz, skill, {
    depois: () => {
      gravarAtomico(join(raiz, casosRel), JSON.stringify(listaCasos, null, 2) + "\n");
      gravarAtomico(abs, comQuebraFinal(novo));
    },
  });
  return [...new Set([...copiados, casosRel, rel])];
}

function aplicarSkill(raiz, proposta) {
  const { nome, quando, conteudo, casos } = proposta;
  if (!SLUG.test(nome ?? "")) throw new Error("nome inválido");
  if (!Array.isArray(casos) || !casos.length) throw new Error("proposta antiga sem casos: recuse e peça de novo");
  const contrato = problemasDaSkill({ nome, conteudo, casos });
  if (!contrato.ok) throw new Error(`a skill não passou no contrato: ${contrato.erros.join("; ")}`);
  const { rel, abs } = resolver(raiz, proposta.pessoa, `Skills/${nome}/SKILL.md`);
  if (origemDaSkill(raiz, nome) === "motor") throw new Error(`já existe a skill ${nome} (vem do motor: para mudar, proponha uma edição de Skills/${nome}/SKILL.md)`);
  if (existsSync(join(raiz, "Skills", nome)) && !pastaSoComLog(raiz, nome)) throw new Error(`já existe a skill ${nome}`);
  // Lê e confere a tabela antes de gravar qualquer coisa.
  const tabela = join(raiz, "SKILLS.md");
  const linhas = existsSync(tabela) ? readFileSync(tabela, "utf8").split("\n") : [];
  const ultima = linhas.findLastIndex((l) => l.startsWith("|"));
  if (ultima < 0) throw new Error("SKILLS.md não tem tabela de skills");
  linhas.splice(ultima + 1, 0, `| \`${nome}\` | ${quando} |`);

  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, conteudo.endsWith("\n") ? conteudo : `${conteudo}\n`);
  writeFileSync(join(dirname(abs), "casos.json"), JSON.stringify(casos, null, 2) + "\n");
  writeFileSync(tabela, linhas.join("\n"));
  return [rel, "SKILLS.md", `Skills/${nome}/casos.json`];
}

function aplicarEdicao(raiz, proposta) {
  // Confere de novo o caminho e o estado do arquivo: falha aqui e continua pendente.
  const { rel, abs } = resolver(raiz, proposta.pessoa, proposta.caminho);
  // Arquivo de skill que vem do motor: a base é a do motor; a skill vem para o workspace e a edição grava lá.
  const doMotor = arquivoDoMotor(raiz, rel);
  if (doMotor) {
    if (!rel.endsWith(".md")) throw recusa();
    if (sha256(readFileSync(doMotor, "utf8")) !== proposta.base) throw new Error("o arquivo mudou desde a proposta");
    const copiados = trazerDoMotor(raiz, rel.split("/")[1], { depois: () => gravarAtomico(abs, proposta.conteudo) });
    return [...new Set([...copiados, rel])];
  }
  if (!rel.endsWith(".md") || !existsSync(abs) || !statSync(abs).isFile()) throw recusa();
  if (sha256(readFileSync(abs, "utf8")) !== proposta.base) throw new Error("o arquivo mudou desde a proposta");
  gravarAtomico(abs, proposta.conteudo);
  return [rel];
}

// Move o arquivo para Archives/ no mesmo caminho e tira a linha dele do _indice.md da pasta de origem.
function aplicarArquivar(raiz, proposta) {
  const de = resolver(raiz, proposta.pessoa, proposta.caminho), para = resolver(raiz, proposta.pessoa, proposta.destino);
  if (!de.rel.endsWith(".md") || !para.rel.startsWith("Archives/") || !existsSync(de.abs) || !statSync(de.abs).isFile()) throw recusa();
  if (sha256(readFileSync(de.abs, "utf8")) !== proposta.base) throw new Error("o arquivo mudou desde a proposta");
  if (existsSync(para.abs)) throw new Error(`já existe ${para.rel}`);
  mkdirSync(dirname(para.abs), { recursive: true });
  renameSync(de.abs, para.abs);
  const mexidos = [de.rel, para.rel];
  const indice = join(dirname(de.abs), "_indice.md");
  if (existsSync(indice)) {
    const nome = posix.basename(de.rel), atual = readFileSync(indice, "utf8");
    const novo = atual.split("\n").filter((l) => !l.includes("`" + nome + "`") && !l.includes(`(${nome})`)).join("\n");
    if (novo !== atual) { gravarAtomico(indice, novo); mexidos.push(posix.join(posix.dirname(de.rel), "_indice.md")); }
  }
  return mexidos;
}

// Grava o script, os casos e a declaração no SKILL.md (só a linha `scripts:` muda).
function aplicarConfirmacao(raiz, proposta, { agora }) {
  const { rel, abs } = resolver(raiz, proposta.pessoa, proposta.caminho);
  if (!ehMemoria(rel) || !existsSync(abs) || !statSync(abs).isFile()) throw recusa();
  const novo = renovarLinha(readFileSync(abs, "utf8"), proposta.linha, dataDe(agora));
  if (novo === null) throw new Error("a linha mudou desde a pergunta");
  gravarAtomico(abs, novo);
  return [rel];
}

// Nível 3: estado/scripts-sim.json guarda quem aprovou esta versão (código, chaves e grava); sem isso ela não roda.
function aplicarScript(raiz, proposta, { agora, aprovacoes } = {}) {
  const { skill, acao, nivel, dominios, tools, chaves = [], grava = [], codigo, casos } = proposta;
  if (!NOME_SKILL.test(skill ?? "") || !NOME_ACAO.test(acao ?? "")) throw new Error("skill ou acao inválida");
  if (origemDaSkill(raiz, skill) === "motor") throw new Error(`a skill ${skill} vem do motor: proponha antes uma edição de Skills/${skill}/SKILL.md (isso traz a skill para o workspace) e depois o script`);
  const md = join(raiz, "Skills", skill, "SKILL.md");
  if (!existsSync(md)) throw new Error(`a skill ${skill} não existe mais`);
  const novoMd = comScriptDeclarado(readFileSync(md, "utf8"), { acao, nivel, dominios, tools, chaves, grava });
  const pasta = join(raiz, "Skills", skill, "scripts");
  mkdirSync(pasta, { recursive: true });
  gravarAtomico(join(pasta, `${acao}.mjs`), codigo);
  gravarAtomico(join(pasta, `${acao}.casos.json`), JSON.stringify(casos, null, 2) + "\n");
  gravarAtomico(md, novoMd);
  const mexidos = [`Skills/${skill}/scripts/${acao}.mjs`, `Skills/${skill}/scripts/${acao}.casos.json`, `Skills/${skill}/SKILL.md`];
  if (nivel === 3) mexidos.push(registrarAprovacao(raiz, skill, acao, { proposta: proposta.id, aprovacoes: aprovacoes ?? [], agora }));
  return mexidos;
}

// Copia o anexo para o projeto. Arquivo mudado, sumido ou nome já usado: falha e continua pendente.
function aplicarArquivo(raiz, proposta) {
  const { pessoa, origem, projeto, destino } = proposta;
  if (!RECEBIDO.test(origem ?? "") || !podeVer(raiz, pessoa, `Projects/${projeto}`)) throw recusa();
  const caminho = join(raiz, "privado", pessoa, "arquivos", origem);
  if (!existsSync(caminho)) throw new Error("o arquivo mudou desde a proposta");
  const bytes = readFileSync(caminho);
  if (sha256(bytes) !== proposta.base) throw new Error("o arquivo mudou desde a proposta");
  try {
    adicionarArquivo(raiz, projeto, destino, bytes);
  } catch (e) {
    throw new Error(e.status === 409 ? "já existe um arquivo com esse nome no projeto" : e.message);
  }
  return [`Projects/${projeto}/arquivos/${destino}`];
}

// Só registra o cron aprovado; quem executa é o timer (ops/aprovacao/crons.mjs), lendo este arquivo.
// Caminho direto sob a raiz: ops/ não passa por `resolver` e segue fora do alcance do agente.
function aplicarCron(raiz, proposta, { por, agora, direto = false }) {
  const rel = relativo.crons;
  const arquivo = arquivoCrons(raiz);
  const lista = lerCrons(raiz);
  const { id, pessoa, nome, pedido, enviaPara, projeto } = proposta;
  const temGatilho = proposta.gatilho !== undefined && proposta.gatilho !== null;
  const temHorario = proposta.horario !== undefined && proposta.horario !== null;
  const temExecutor = proposta.executor !== undefined && proposta.executor !== null;
  const temEntrega = proposta.entrega !== undefined && proposta.entrega !== null;
  if (temHorario && temGatilho) throw new Error("a rotina não pode ter horário e gatilho juntos");
  if (!temGatilho && (temExecutor || temEntrega)) throw new Error("executor e entrega só valem para rotina por evento (com gatilho)");
  if (temGatilho && !moduloLigado("rotinasEvento", raiz)) throw new Error("rotina por evento não está ligada nesta instalação");
  // O agente pode ter sido apagado entre a proposta e o "sim": falha clara, segue pendente.
  // Proposta que muda uma rotina sem agente na proposta: a rotina segue no agente em que estava. O propor_cron manda o agente tirado do contexto (hook/env), nunca do modelo.
  const antiga = proposta.muda ? lista.findIndex((c) => c.id === proposta.muda && c.pessoa === pessoa) : -1;
  const agente = validarAgenteDaRotina(raiz, proposta.agente ?? (antiga >= 0 ? lista[antiga].agente : undefined), pessoa);
  // Escrita direta do dono não tem o clique que aprovava as ações com efeito junto: a rotina nasce sem nenhuma
  // liberada. Quando tentar uma, o executor pula e pergunta (ops/aprovacao/crons.mjs), e o "sim" libera (RULES.md 3).
  const acoes = direto ? [] : validarAcoes(proposta.acoes);
  // Proposta guardada antes do validador estrito: falha aqui e continua pendente.
  const doEvento = temGatilho
    ? (() => {
        const gatilho = validarGatilho(proposta.gatilho);
        exigirGithubSoDoDono(raiz, gatilho, pessoa);
        const executor = validarExecutor(raiz, proposta.executor, pessoa);
        const entrega = validarEntrega({ entrega: proposta.entrega, gatilho, executor });
        exigirSemSegredoDeEvento(JSON.stringify({ gatilho, executor, entrega }));
        return { gatilho, executor, entrega };
      })()
    : null;
  if (doEvento?.executor?.tipo === "claude-code" && acoes.length) throw new Error("acoes não valem com o executor Claude Code: o que ele pode fazer está no cartão");
  const horario = doEvento ? null : validarHorario(proposta.horario);
  // O projeto pode ter sido arquivado entre a proposta e o "sim": falha clara, segue pendente.
  if (projeto && (typeof projeto !== "string" || !lerProjeto(raiz, projeto))) throw new Error("projeto não encontrado");
  // A versão amarra as ações aprovadas ao gatilho/horário, executor, entrega, pedido, enviaPara e projeto: editar zera.
  const versao = doEvento
    ? versaoDaRotina({ gatilho: doEvento.gatilho, executor: doEvento.executor, entrega: doEvento.entrega, pedido, enviaPara, projeto: projeto ?? null, agente })
    : versaoDaRotina({ horario, pedido, enviaPara, projeto: projeto ?? null, agente });
  // Proposta que muda uma rotina: a entrada antiga (da mesma pessoa) sai e a nova ocupa o lugar dela, com o mesmo id.
  const entrada = {
    id: antiga >= 0 ? proposta.muda : id, pessoa,
    ...(nome ? { nome } : {}), ...(projeto ? { projeto } : {}), ...(agente ? { agente } : {}),
    ...(doEvento ? { gatilho: doEvento.gatilho, executor: doEvento.executor, entrega: doEvento.entrega } : { horario }),
    pedido, enviaPara, acoes, versao, arriscadas: {}, liberadas: [], aprovadoPor: por, aprovadoEm: new Date(agora).toISOString(),
  };
  // Mudar pela conversa não religa a rotina que o dono desligou na tela.
  if (antiga >= 0 && lista[antiga].ligada === false) entrada.ligada = false;
  if (temGatilho && antiga >= 0 && lista[antiga].soLe === true) throw new Error(EVENTO_SO_LE);
  if (proposta.soLe === true || (antiga >= 0 && lista[antiga].soLe === true)) entrada.soLe = true;
  if (antiga >= 0) lista[antiga] = entrada; else lista.push(entrada);
  mkdirSync(dirname(arquivo), { recursive: true });
  gravarAtomico(arquivo, JSON.stringify(lista, null, 2) + "\n");
  return [rel];
}

// Os crons aprovados desta pessoa. No pedido de um agente que não vê todos os projetos, só os dele: o pedido de outro conta o projeto.
export function cronsDe(raiz, pessoa) {
  return lerCrons(raiz).filter((c) => c.pessoa === pessoa && doAgenteNoPedido(raiz, c));
}

const APLICAR = { linha: aplicarLinha, skill: aplicarSkill, cron: aplicarCron, edicao: aplicarEdicao, script: aplicarScript, arquivo: aplicarArquivo, confirmacao: aplicarConfirmacao, arquivar: aplicarArquivar };

export function ehDono(raiz, pessoa) {
  try {
    const registro = JSON.parse(readFileSync(arquivoPessoas(raiz), "utf8"));
    return Object.hasOwn(registro, pessoa) && registro[pessoa]?.dono === true;
  } catch {
    return false;
  }
}

// Nível 3: um dono e um desenvolvedor, pessoas diferentes. Quem é as duas coisas conta uma vez só.
function fechaDonoEDev(aprovacoes) {
  const tem = (a, papel) => a.papel.split("+").includes(papel);
  return aprovacoes.some((a, i) => tem(a, "dono") && aprovacoes.some((b, j) => i !== j && tem(b, "desenvolvedor")));
}

export async function aprovar(raiz, id, { por, agora = Date.now(), peloPainel = false, direto = false }) {
  exigirPessoa(por);
  exigirId(id);
  // Escrita direta não muda a rotina de outro agente que age sozinho: quem chama manda à fila (brain-mcp.mjs), e aqui é a trava.
  if (direto) {
    const p = await filaDe(raiz).carregar(id);
    if (p?.tipo === "cron" && p.muda && (await rotinaDeOutroLigado({ raiz, banco: naTabela(bancoDe(raiz)), quem: p.agente ?? REVY, rotina: cronsDe(raiz, p.pessoa).find((c) => c.id === p.muda) }))) throw new Error("a rotina é de outro agente, que age sozinho: o dono confirma no painel");
  }
  return filaDe(raiz).resolver(id, (proposta) => {
    // O clique do dono no painel vale como o "sim", mesmo em pedido que saiu do chat dele.
    // Quem tem papel de dono (config/pessoas.json) também aprova o próprio pedido: decisão de 10 out 2026.
    if (!peloPainel && por === proposta.pessoa && !ehDono(raiz, por)) throw new Error("ninguém aprova o próprio pedido");
    let aprovacoes;
    if (proposta.tipo === "script" && proposta.nivel === 3) {
      const papeis = [ehDono(raiz, por) && "dono", ehDesenvolvedor(raiz, por) && "desenvolvedor"].filter(Boolean);
      if (!papeis.length) throw new Error("script de nível 3 só é aprovado por um dono e por um desenvolvedor");
      const antes = proposta.aprovacoes ?? [];
      if (antes.some((a) => a.por === por)) throw new Error("você já aprovou este script: falta outra pessoa");
      aprovacoes = [...antes, { por, papel: papeis.join("+"), quando: new Date(agora).toISOString() }];
      if (!fechaDonoEDev(aprovacoes)) {
        const falta = papeis.length === 2 ? "dono ou desenvolvedor" : papeis[0] === "dono" ? "desenvolvedor" : "dono";
        const quem = { desenvolvedor: "do desenvolvedor", dono: "do dono" }[falta] ?? "de outra pessoa (dono ou desenvolvedor)";
        return { aprovacoes, aguardando: falta, mensagem: `falta a aprovação ${quem}`, mexidos: [] };
      }
    }
    const aplicar = APLICAR[proposta.tipo ?? "linha"];
    if (!aplicar) throw new Error(`tipo de proposta desconhecido: ${proposta.tipo}`);
    const mexidos = aplicar(raiz, proposta, { por, agora, aprovacoes, direto });
    if (proposta.prova) mexidos.push(gravarProva(raiz, proposta, agora));
    return { estado: "aprovada", ...(aprovacoes ? { aprovacoes, aguardando: null } : {}), resolvidaPor: por, resolvidaEm: new Date(agora).toISOString(), mexidos };
  });
}

// A mensagem do commit de uma proposta aprovada: inglês, pelo tipo, montada aqui e não pelo modelo. Não cita agente nem
// pessoa: o commit sai como o dono (git-sync lê config/identidade-git.json), seja qual for a pessoa que propôs.
// Nome livre (o da rotina) só entra se for uma linha curta; senão vale o id.
const curto = (texto, reserva) => (typeof texto === "string" && texto.trim() && texto.length <= 50 && !CONTROLE.test(texto) ? texto.trim() : reserva);
const MENSAGEM = {
  linha: (p) => `Update ${p.mexidos?.[0] ?? p.caminho}`,
  edicao: (p) => `Update ${p.caminho}`,
  skill: (p) => `Add skill ${p.nome}`,
  script: (p) => `Add script ${p.skill}/${p.acao}`,
  arquivar: (p) => `Archive ${p.caminho}`,
  confirmacao: (p) => `Confirm a fact in ${p.caminho}`,
  arquivo: (p) => `Add ${p.caminho}`,
  cron: (p) => (p.muda ? `Update routine ${curto(p.nome, p.muda)}` : `Add routine ${curto(p.nome, p.id)}`),
};
export function mensagemDaProposta(p) {
  const montar = MENSAGEM[p.tipo ?? "linha"];
  if (montar) return montar(p);
  const m = p.mexidos ?? [];
  return `Update ${m.slice(0, 3).join(", ")}${m.length > 3 ? ` (+${m.length - 3})` : ""}`;
}

// Commita só o que a proposta mexeu. "feito" (commit novo), "sem-mudanca" (nada a commitar), "pendente" (git ocupado: o timer
// commita depois), "sem-git" (a pasta não é um repositório) ou "falhou" (git quebrado: o arquivo está gravado, o commit não).
function commitarProposta(raiz, final, sincronizar) {
  try {
    const r = sincronizar({ raiz, mensagem: mensagemDaProposta(final), apenas: final.mexidos });
    return { ...final, commit: r.status === "ocupado" ? "pendente" : r.status === "limpo" ? "sem-mudanca" : "feito" };
  } catch (e) {
    if (/not a git repository/i.test(e.message)) return { ...final, commit: "sem-git" };
    return { ...final, commit: "falhou", motivoCommit: String(e.message).split(String.fromCharCode(10))[0].slice(0, 300) };
  }
}

// Aprovação direta (spec de 29 nov 2026, Parte 3): o dono não clica no que o próprio agente propõe.
// A proposta nasce na fila (fica a trilha no banco), é aprovada na hora por quem pediu e o commit sai só com o
// que ela mexeu, como o dono e com a mensagem da proposta. Falhou ao aplicar: a proposta é recusada, nada fica pendente.
// Git ocupado ou fora do ar: o arquivo está gravado e o commit sobra para a próxima rodada do timer.
export async function gravarNaHora(raiz, proposta, { agora = Date.now(), sincronizar = (opcoes) => esperarLivre(() => sync(opcoes), 1000) } = {}) {
  let final;
  try {
    final = await aprovar(raiz, proposta.id, { por: proposta.pessoa, agora, direto: true });
  } catch (e) {
    await recusar(raiz, proposta.id, { por: proposta.pessoa, motivo: `não gravou: ${e.message}`, agora }).catch(() => {});
    throw e;
  }
  return commitarProposta(raiz, final, sincronizar);
}

// O "sim" do dono à skill proposta na conversa dele (módulo guardarSkill). Só o dono, só proposta de skill que nasceu nesta
// conversa. Diferente de `gravarNaHora`, falha ao aplicar NÃO recusa: a proposta continua pendente (o dono ainda a vê no painel).
// Commit como o `gravarNaHora`: só os arquivos que a proposta mexeu e a mensagem montada pelo tipo.
export async function aprovarNaConversa(raiz, id, { por, conversa, agora = Date.now(), sincronizar = (opcoes) => esperarLivre(() => sync(opcoes), 1000) } = {}) {
  exigirPessoa(por);
  exigirId(id);
  const final = await filaDe(raiz).resolver(id, (proposta) => {
    if (proposta.tipo !== "skill") throw new Error("a aprovação na conversa só vale para skill");
    if (typeof conversa !== "string" || !conversa || proposta.conversa !== conversa) throw new Error("esta proposta não é desta conversa");
    if (!ehDono(raiz, por)) throw new Error("só o dono aprova a skill na conversa");
    const mexidos = APLICAR.skill(raiz, proposta, { por, agora });
    return { estado: "aprovada", resolvidaPor: por, resolvidaEm: new Date(agora).toISOString(), mexidos };
  });
  return commitarProposta(raiz, final, sincronizar);
}

// Escrita direta do dono não depende do banco: a proposta nasce na fila, mas se o banco cair (503) a trilha passa a
// valer só na memória deste processo e o resultado diz `trilha: false`. `criar` chama um dos propor*.
// Uma escrita por vez: a ponte troca a fila da raiz no mapa global, e duas trocas sobrepostas (o MCP atende chamadas em
// paralelo) restauravam a ponte da outra em vez da fila real.
let escritaDireta = Promise.resolve();
export function gravarDireto(raiz, criar, opcoes = {}) {
  const vez = escritaDireta.then(() => gravarDiretoAgora(raiz, criar, opcoes));
  escritaDireta = vez.catch(() => {});
  return vez;
}

async function gravarDiretoAgora(raiz, criar, { agora = Date.now(), sincronizar } = {}) {
  const real = filaDe(raiz), memoria = filaEmMemoria();
  let caiu = false;
  const via = (nome) => async (...args) => {
    if (!caiu) {
      try { return await real[nome](...args); } catch (e) { if (e.status !== 503) throw e; caiu = true; }
    }
    return memoria[nome](...args);
  };
  const ponte = Object.fromEntries(["pendentes", "inserir", "carregar", "marcarAvisada", "descartar", "resolver", "resolvidas", "daConversa"].map((n) => [n, via(n)]));
  const chave = resolve(raiz), antes = filas.get(chave);
  filas.set(chave, ponte);
  try {
    const proposta = await criar();
    const final = await gravarNaHora(raiz, proposta, { agora, ...(sincronizar ? { sincronizar } : {}) });
    return { proposta, final, trilha: !caiu };
  } finally {
    if (antes) filas.set(chave, antes); else filas.delete(chave);
  }
}

// O texto que o dono lê antes de responder, começando pelo id.
const limparControle = (texto) => String(texto).replace(CONTROLE_GLOBAL, "?");
const casoEmLinhas = (caso, titulo) => [titulo, ...linhasDoCaso(caso)].map((l) => `    ${limparControle(l)}`);
// "O que pode dar errado", no máximo 5 linhas.
const linhasDeRisco = (p) => (Array.isArray(p.riscos) && p.riscos.length ? ["    O que pode dar errado:", ...p.riscos.slice(0, 5).map((r) => `      - ${limparControle(r)}`)] : []);
// O que a rotina por evento pode fazer, para o dono ler antes do "sim".
export function podeFazer(p) {
  const ex = executorDe(p);
  if (ex.tipo !== "claude-code") return null;
  return p.entrega === "review"
    ? "Pode: ler a PR e deixar um review pendente; enviar só com o seu manda"
    : "Pode: ler o repositório e rodar comandos de leitura; o resto pede o seu sim";
}
// Os fatos de uma rotina por evento para a tela: [rótulo, texto]. Texto de terceiro (repo, consulta, nome) segue como texto puro.
export function linhasDoEvento(p, agentes = {}) {
  const dividir = (linha) => { const i = linha.indexOf(": "); return i < 0 ? ["", linha] : [linha.slice(0, i), linha.slice(i + 2)]; };
  const dispara = descreverGatilho(p.gatilho);
  const pode = podeFazer(p);
  return [
    ["Dispara", limparControle(dispara.replace(/^Dispara: /, ""))],
    ...(p.gatilho?.tipo === "github" ? [["Leitura", "usa o login do GitHub do servidor (o do dono)"]] : []),
    dividir(limparControle(descreverExecutor(p, agentes))),
    dividir(limparControle(descreverEntrega(p))),
    ...(pode ? [dividir(limparControle(pode))] : []),
  ];
}
const RASCUNHO = {
  linha: (p) => [
    `${p.id}  @${p.pessoa} → ${p.caminho}`,
    `    ${limparControle(p.linha)}`,
    ...(p.caso ? casoEmLinhas(p.caso, "Caso de regressão (vai para casos.json):") : []),
    ...p.existentes.map((e) => `    já existe: ${limparControle(e)}`),
    ...(p.substitui ? [`    contradiz: ${limparControle(p.substitui)}`] : []),
  ].join("\n"),
  skill: (p) => [
    `${p.id}  @${p.pessoa} pede uma skill`,
    `    Skill nova: ${p.nome}`,
    `    Quando usar: ${p.quando}`,
    "    Casos de teste:",
    ...(Array.isArray(p.casos) && p.casos.length
      ? linhasDosCasos(p.casos).map((l) => `      ${limparControle(l)}`)
      : ["      proposta antiga sem casos"]),
    `    Parecer: ${p.recomendacao ?? "sem parecer"}${p.parecer ? ` — ${p.parecer}` : ""}`,
    "",
    ...p.conteudo.split("\n").map((l) => `    ${l}`),
  ].join("\n"),
  // O dono precisa ver o que aprova: mostra cada linha que sai e que entra, não só a contagem.
  script: (p) => [
    `${p.id}  @${p.pessoa} pede o script ${p.skill}/${p.acao} (nível ${p.nivel})`,
    ...(p.resumo ? [`    Faz: ${limparControle(p.resumo)}`] : []),
    `    Revisão: ${p.recomendacao}. ${p.parecer.replace(CONTROLE_GLOBAL, "?")}`,
    ...linhasDeRisco(p),
    ...(p.avisos?.length ? [`    Avisos: ${p.avisos.join("; ")}`] : []),
    ...(p.nivel === 3 ? [`    Pede dono e desenvolvedor${p.aprovacoes?.length ? `; já aprovou: ${p.aprovacoes.map((a) => `@${a.por} (${a.papel})`).join(", ")}` : ""}`] : []),
    ...(p.tools?.length ? [`    Tools: ${p.tools.join(", ")}`] : []),
    ...(p.nivel === 3 ? [`    Chaves do .env que recebe: ${p.chaves?.length ? p.chaves.join(", ") : "nenhuma"}`, `    Grava em (copiado antes de cada execução): ${p.grava?.length ? p.grava.join(", ") : "nada declarado"}`, "    Primeira execução depois de aprovado: ensaio, sem mudar nada"] : []),
    "    --- código ---", ...p.codigo.split("\n").map((l) => `    ${l.replace(CONTROLE_GLOBAL, "?")}`),
    "    --- casos ---", ...JSON.stringify(p.casos, null, 2).split("\n").map((l) => `    ${l.replace(CONTROLE_GLOBAL, "?")}`),
  ].join("\n"),
  edicao: (p, raiz) => {
    const atual = raiz && existsSync(join(raiz, p.caminho)) ? readFileSync(join(raiz, p.caminho), "utf8") : "";
    const mudadas = diferenca(atual, p.conteudo).filter((l) => l.tipo !== "igual");
    const entram = mudadas.filter((l) => l.tipo === "adicionada").length;
    const linhas = mudadas.slice(0, MAX_LINHAS_RASCUNHO).map((l) => `    ${l.tipo === "adicionada" ? "+" : "-"} ${l.texto.replace(CONTROLE_GLOBAL, "?")}`);
    if (mudadas.length > MAX_LINHAS_RASCUNHO) linhas.push(`    … mais ${mudadas.length - MAX_LINHAS_RASCUNHO} linhas alteradas`);
    return [`${p.id}  @${p.pessoa} pede para editar ${p.caminho}`, `    +${entram} -${mudadas.length - entram} linhas`, ...linhas].join("\n");
  },
  confirmacao: (p) => [`${p.id}  ainda vale? ${p.caminho} (confirmado em ${p.confirmadoEm})`, `    ${p.linha.replace(CONTROLE_GLOBAL, "?")}`, "    Aprovar renova a data; recusar propõe tirar a linha."].join("\n"),
  arquivar: (p) => [`${p.id}  arquivar ${p.caminho}?`, `    Sem mudança desde ${p.mudouEm}; ${p.lidoEm ? `última leitura do agente em ${p.lidoEm}` : "o agente nunca leu"}.`, `    Aprovar move para ${p.destino}.`].join("\n"),
  arquivo: (p) => [`${p.id}  @${p.pessoa} quer pôr um anexo no projeto ${p.projeto}`, `    De: arquivos/${p.origem} (${Math.max(1, Math.round(p.bytes / 1024))} KB)`, `    Para: ${p.caminho}`].join("\n"),
  cron: (p) => {
    const evento = p.gatilho !== undefined && p.gatilho !== null;
    const pode = evento ? podeFazer(p) : null;
    const claudeCode = evento && executorDe(p).tipo === "claude-code";
    return [
      p.muda ? `${p.id}  @${p.pessoa} pede para mudar a rotina ${p.muda}` : `${p.id}  @${p.pessoa} pede um cron`,
      ...(p.nome ? [`    Nome: ${p.nome}`] : []),
      ...(p.projeto ? [`    Projeto: ${p.projeto}`] : []),
      ...(evento
        ? [
            `    Dispara: ${limparControle(descreverGatilho(p.gatilho))}`,
            ...(p.gatilho.tipo === "github" ? ["    A leitura usa o login do GitHub do servidor (o do dono)."] : []),
            `    ${limparControle(descreverExecutor(p))}`,
            ...(p.entrega === "review" ? [`    ${limparControle(descreverEntrega(p))}`] : []),
            ...(pode ? [`    ${limparControle(pode)}`] : []),
          ]
        : [`    Cron: ${p.horario}`]),
      `    Roda: ${p.pedido}`,
      p.enviaPara?.length ? `    Envia mensagem para: ${p.enviaPara.join(", ")}` : `    Resultado só para @${p.pessoa}`,
      ...(p.acoes?.length
        ? [`    Ações com efeito que você aprova junto: ${p.acoes.join(", ")}`]
        : claudeCode ? [] : ["    Sem ação com efeito: só lê e responde"]),
      ...linhasDeRisco(p),
    ].join("\n");
  },
};

export function rascunho(proposta, raiz) {
  return (RASCUNHO[proposta.tipo ?? "linha"] ?? ((p) => `${p.id}  @${p.pessoa}: tipo desconhecido (${p.tipo})`))(proposta, raiz);
}

// Recusar "ainda vale?" abre uma edição que tira a linha: removê-la também passa pela fila.
async function proporRemocao(raiz, confirmacao, agora) {
  const { abs } = resolver(raiz, confirmacao.pessoa, confirmacao.caminho);
  if (!existsSync(abs)) return null;
  const atual = readFileSync(abs, "utf8");
  const conteudo = removerLinha(atual, confirmacao.linha);
  if (conteudo === null) return null;
  const proposta = { id: novoId(agora), tipo: "edicao", pessoa: confirmacao.pessoa, caminho: confirmacao.caminho, conteudo, base: sha256(atual), criadaEm: new Date(agora).toISOString(), estado: "pendente" };
  await gravarPendente(raiz, proposta);
  return proposta;
}

export async function recusar(raiz, id, { por, motivo = "", agora = Date.now() }) {
  exigirPessoa(por);
  exigirId(id);
  const final = await filaDe(raiz).resolver(id, () => ({ estado: "recusada", motivo, resolvidaPor: por, resolvidaEm: new Date(agora).toISOString() }));
  // "Não vale mais": a recusa de uma pergunta de memória vira proposta de remoção da linha.
  if (final.tipo === "confirmacao") { await proporRemocao(raiz, final, agora); return final; }
  // Recusa com motivo é o sinal mais claro do que o agente propôs errado (ops/empresa/sinais.mjs).
  await registrarSinal(raiz, { pessoa: final.pessoa, tipo: "recusa_fila", detalhe: { id: final.id, tipo: final.tipo ?? "linha", caminho: final.caminho, motivo, por } });
  // Skill recusada na conversa: a pessoa que propôs ganha uma linha na memória para o agente não oferecer algo parecido.
  // Só quando a própria dona da conversa recusa (o dono recusando a dela não fala por ela); pelo sino (sem conversa) não anota. Falhar aqui não desfaz a recusa.
  if (final.tipo === "skill" && final.conversa && por === final.pessoa) {
    try { anotarRecusaDeSkill({ raiz, pessoa: final.pessoa, texto: [final.nome, final.quando && `(${String(final.quando).replace(/[()]/g, " ")})`].filter(Boolean).join(" "), agora }); } catch { /* a recusa já valeu */ }
  }
  return final;
}

// Sem resposta do dono, nada é gravado: a proposta expira e quem pediu é avisado.
export async function expirar(raiz, { agora = Date.now() } = {}) {
  const expiradas = [];
  for (const p of await pendentes(raiz)) {
    // Proposta de skill de antes do gate não tem casos: não fica presa esperando 72h.
    const antigaSemCasos = p.tipo === "skill" && (!Array.isArray(p.casos) || !p.casos.length);
    // A coleta de fatos pode deixar proposta esperando o dono por dias: ela não expira por prazo.
    if (p.pessoa === PESSOA_COLETA) continue;
    if (!antigaSemCasos && agora - Date.parse(p.criadaEm) <= PRAZO_MS) continue;
    try {
      expiradas.push(await filaDe(raiz).descartar(p.id, {
        motivo: antigaSemCasos ? "proposta antiga sem casos: recuse e peça de novo" : "",
        resolvidaEm: new Date(agora).toISOString(),
      }));
    } catch (e) {
      // Outro processo resolveu no meio: segue.
      if (!/não está pendente/.test(e.message)) throw e;
    }
  }
  return expiradas;
}

// O timer pode estar com a trava do git-sync: tenta de novo, sem esperar além de tentativas x intervalo.
export function esperarLivre(executar, intervaloMs, tentativas = 5) {
  let r;
  for (let i = 0; i < tentativas; i++) {
    if (i > 0 && intervaloMs > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, intervaloMs);
    r = executar();
    if (r.status !== "ocupado") break;
  }
  return r;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [comando, id] = process.argv.slice(2);
  const arg = (nome) => {
    const i = process.argv.indexOf(nome);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const raiz = resolve(arg("--raiz") ?? raizDoWorkspace());
  try {
    if (comando === "fila") {
      for (const p of await pendentes(raiz)) console.log(rascunho(p, raiz));
    } else if (comando === "aprovar") {
      const p = await aprovar(raiz, id, { por: arg("--por") });
      console.log(JSON.stringify(p));
      if (p.estado === "pendente") console.error(p.mensagem);
      // O commit da aprovação sai como o dono, só com o que ela mexeu e com a mensagem da proposta.
      if (p.estado === "aprovada" && !process.argv.includes("--sem-sync")) {
        const r = esperarLivre(() => sync({ raiz, mensagem: mensagemDaProposta(p), apenas: p.mexidos }), 1000);
        console.error(`git-sync: ${r.status}`);
        if (r.status === "ocupado") console.error("a aprovação foi gravada, mas o commit ficou para a próxima rodada do timer, com a mensagem genérica");
      }
    } else if (comando === "recusar") {
      console.log(JSON.stringify(await recusar(raiz, id, { por: arg("--por"), motivo: arg("--motivo") })));
    } else if (comando === "expirar") {
      console.log(JSON.stringify(await expirar(raiz)));
    } else {
      console.error("uso: brain.mjs fila | aprovar <id> --por <pessoa> | recusar <id> --por <pessoa> | expirar");
      process.exit(1);
    }
    // O pool do banco seguraria o processo aberto: a CLI sai quando termina.
    process.exit(0);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
