// Enche um workspace recém-instalado com a história fictícia de modelos/demo: gente, agentes, projetos, memória, rotinas,
// skills, propostas esperando o "sim", conversas e gasto. Serve para gravar vídeo e mostrar o produto sem dado de ninguém.
//
// Tudo entra pelas funções que o painel e os agentes usam, então o que a demo grava passa pelas mesmas validações.
//
//   node ops/operacao/demo.mjs --workspace <pasta>      (guia: docs/demo.md)
//
// Cada passo pula o que já está lá e a marca (config/demo.json) é a última coisa gravada: se cair no meio, é só rodar de novo.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { criarAgente, lerAgentes } from "../agente/agentes.mjs";
import { PADRAO_CONVERSA } from "../agente/modelo.mjs";
import { lerCrons } from "../aprovacao/crons.mjs";
import { abrir, urlDoBanco } from "../comum/banco.mjs";
import { lerCliente } from "../comum/cliente.mjs";
import { diaDe } from "../comum/erros.mjs";
import { ambienteDeAutor, identidadeDe } from "../comum/identidade.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { aprovar, pendentes, propor, proporCron, proporSkill, usarFila } from "../empresa/brain.mjs";
import { salvar } from "../empresa/conversas.mjs";
import { criarFila } from "../empresa/fila.mjs";
import { criarProjeto, listarProjetos, slugDe } from "../empresa/projetos.mjs";
import { donoDe, gravarPessoas, lerPessoas, registrar, sincronizar } from "../pessoas/pessoa.mjs";
import { diarioNoBanco } from "./consumo.mjs";
import { lerConteudo, pastaDaDemo } from "./demo-conteudo.mjs";
import { criarGastos } from "./uso.mjs";
import { instanteLocal } from "../comum/fuso.mjs";

const DIA_MS = 24 * 3_600_000;
const marcaDaDemo = (raiz) => join(raiz, "config", "demo.json");
const textoDe = (arquivo) => (existsSync(arquivo) ? readFileSync(arquivo, "utf8") : "");

// O horário de uma conversa, no fuso da instalação.
export const quandoFoi = ({ diasAtras, hora }, agora) => instanteLocal(diaDe(agora), hora) - diasAtras * DIA_MS;

// De que dia a história é contada: hoje, ou ontem se alguma conversa de hoje ainda não teria acontecido (demo criada
// de madrugada). Anda a história inteira junto, para a ordem das conversas não mudar.
export const fimDaHistoria = (conversas, agora) => (conversas.every((c) => quandoFoi(c, agora) < agora) ? agora : agora - DIA_MS);

// Só lê. Qualquer dúvida de que o workspace seja de alguém de verdade recusa aqui, antes da primeira escrita.
async function conferir(raiz, { banco, conteudo }) {
  const dono = donoDe(lerPessoas(raiz));
  if (dono !== conteudo.dono) throw new Error(`Este workspace não é de demonstração: o dono é ${dono ?? "ninguém"}, e a demo é da ${conteudo.dono}.`);
  if (lerCliente(raiz).local !== true) throw new Error("A demo só roda numa instalação local, no seu computador; esta não é.");
  if (existsSync(marcaDaDemo(raiz))) throw new Error("A demo já foi semeada neste workspace.");
  const { rows } = await banco.consultar("select 1 from conversas where id <> all($1::uuid[]) limit 1", [conteudo.conversas.map((c) => c.id)]);
  if (rows.length) throw new Error("Este workspace já tem conversas que não são da demo. Não mexi em nada.");
}

function ligarModulos(raiz, nomes) {
  const arquivo = join(raiz, "config", "cliente.json");
  const atual = JSON.parse(readFileSync(arquivo, "utf8"));
  gravarAtomico(arquivo, JSON.stringify({ ...atual, modulos: { ...atual.modulos, ...Object.fromEntries(nomes.map((n) => [n, true])) } }, null, 2) + "\n");
}

function semearPessoas(raiz, pessoas) {
  for (const pessoa of Object.keys(pessoas)) if (!Object.hasOwn(lerPessoas(raiz), pessoa)) registrar(raiz, { pessoa });
  const registro = lerPessoas(raiz);
  gravarPessoas(raiz, { ...registro, ...Object.fromEntries(Object.entries(pessoas).map(([p, ficha]) => [p, { ...registro[p], ...ficha }])) });
}

// Um fato já sabido: a dona contou e disse "sim" naquele dia. `emDias` é o vencimento de um prazo.
async function semearFato(raiz, { dono, caminho, diasAtras, emDias, texto, tipo, agora }) {
  if (textoDe(join(raiz, caminho)).includes(`: ${texto} (via @`)) return;
  const quando = agora - diasAtras * DIA_MS;
  const ate = emDias === undefined ? undefined : diaDe(agora + emDias * DIA_MS);
  const { id } = await propor(raiz, { pessoa: dono, caminho, texto, tipo, ate, agora: quando });
  await aprovar(raiz, id, { por: dono, agora: quando });
}

async function semearProjetos(raiz, { conteudo, agora }) {
  for (const { memoria, ...dados } of conteudo.projetos) {
    const slug = slugDe(dados.nome);
    if (!listarProjetos(raiz).some((p) => p.slug === slug)) criarProjeto(raiz, dados, new Date(agora));
    for (const fato of memoria) await semearFato(raiz, { ...fato, dono: conteudo.dono, caminho: `Projects/${slug}/MEMORY.md`, agora });
  }
}

// `semParecer`: a revisão por modelo é paga, e a demo ainda nem tem modelo conectado.
async function semearSkills(raiz, { conteudo, agora }) {
  for (const skill of conteudo.skills) {
    if (existsSync(join(raiz, "Skills", skill.nome, "SKILL.md"))) continue;
    const { id } = await proporSkill(raiz, { ...skill, pessoa: conteudo.dono, agora, semParecer: true });
    await aprovar(raiz, id, { por: conteudo.dono, agora });
  }
}

async function semearRotinas(raiz, { conteudo, agora }) {
  for (const rotina of conteudo.rotinas) {
    if (lerCrons(raiz).some((c) => c.nome === rotina.nome)) continue;
    const { id } = await proporCron(raiz, { ...rotina, pessoa: conteudo.dono, agora });
    await aprovar(raiz, id, { por: conteudo.dono, agora });
  }
}

async function semearPropostas(raiz, { conteudo, agora }) {
  const jaNaFila = (await pendentes(raiz)).map((p) => p.linha ?? "");
  for (const p of conteudo.propostas) if (!jaNaFila.some((l) => l.includes(p.texto))) await propor(raiz, { ...p, agora });
}

async function semearConversas(banco, { conversas, agora }) {
  const gastos = criarGastos(async () => banco);
  for (const { id, pessoa, titulo, agente, projeto, mensagens, custo, ...hora } of conversas) {
    const quando = new Date(quandoFoi(hora, agora));
    await salvar(banco, pessoa, { id, titulo, agente, projeto, mensagens, ...PADRAO_CONVERSA }, { inteira: true });
    await banco.consultar("update conversas set criada = $2, atualizada = $2 where id = $1", [id, quando]);
    if (!(await banco.consultar("select 1 from gastos where conversa = $1", [id])).rows.length) await gastos.registrar({ pessoa, conversa: id, modelo: PADRAO_CONVERSA.modelo, custo });
    await banco.consultar("update gastos set criado = $2 where conversa = $1", [id, quando]);
  }
}

// O consumo de hoje no diário que o painel lê, numa sessão "demo" por pessoa: o uso de verdade soma ao lado dela.
// `quando: 0` se o diário ainda não existia: o painel refaz a conta em vez de achar que acabou de ler.
async function semearConsumo(banco, { consumo, agora }) {
  const diario = diarioNoBanco(async () => banco), dia = diaDe(agora), modelo = PADRAO_CONVERSA.modelo;
  const { quando = 0, pessoas = {} } = (await diario.ler(dia)) ?? {};
  for (const [pessoa, c] of Object.entries(consumo)) {
    const demo = { chamadasModelo: c.respostas, chamadasTool: c.tools, turnos: c.turnos, tokensEntrada: c.entrada, tokensSaida: c.saida, tokensCache: c.cache, custoUsd: c.usd, semPreco: 0, modelos: { [modelo]: { usd: c.usd, respostas: c.respostas } } };
    pessoas[pessoa] = { ultimo: { modelo, quando: agora }, ...pessoas[pessoa], sessoes: { ...pessoas[pessoa]?.sessoes, demo } };
  }
  await diario.gravar({ dia, quando, pessoas });
}

function commitar(raiz) {
  let autor = {};
  try { autor = ambienteDeAutor(identidadeDe(raiz)); } catch { /* sem identidade gravada, vale o git config */ }
  for (const args of [["add", "-A"], ["-c", "commit.gpgsign=false", "commit", "-q", "-m", "Seed demo workspace"]]) {
    const r = spawnSync("git", args, { cwd: raiz, env: { ...process.env, ...autor }, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`A demo está pronta, mas o git não fez o commit: ${String(r.stderr ?? "").trim() || r.error?.code || "sem detalhe"}`);
  }
}

export async function semearDemo(raiz, { banco, agora = Date.now(), conteudo = lerConteudo(pastaDaDemo(lerCliente(raiz).idioma)), git = true }) {
  await conferir(raiz, { banco, conteudo });
  usarFila(raiz, criarFila(async () => banco));
  ligarModulos(raiz, conteudo.modulos);
  semearPessoas(raiz, conteudo.pessoas);
  const nomes = new Set(Object.values(lerAgentes(raiz)).map((a) => a.nome));
  for (const agente of conteudo.agentes) if (!nomes.has(agente.nome)) criarAgente(raiz, agente, agora);
  for (const [nome, texto] of Object.entries(conteudo.arquivos)) writeFileSync(join(raiz, nome), texto);
  const fim = fimDaHistoria(conteudo.conversas, agora);
  await semearProjetos(raiz, { conteudo, agora: fim });
  for (const fato of conteudo.memoria) await semearFato(raiz, { ...fato, dono: conteudo.dono, caminho: "MEMORY.md", agora: fim });
  await semearSkills(raiz, { conteudo, agora });
  await semearRotinas(raiz, { conteudo, agora });
  await semearPropostas(raiz, { conteudo, agora });
  await semearConversas(banco, { conversas: conteudo.conversas, agora: fim });
  await semearConsumo(banco, { consumo: conteudo.consumo, agora });
  sincronizar(raiz); // as cópias da área de cada pessoa, já com o USER.md e a equipe novos
  gravarAtomico(marcaDaDemo(raiz), JSON.stringify({ semeadaEm: new Date(agora).toISOString() }, null, 2) + "\n");
  if (git) commitar(raiz);
  return {
    pessoas: Object.keys(conteudo.pessoas).length, agentes: conteudo.agentes.length, projetos: conteudo.projetos.length,
    skills: conteudo.skills.length, rotinas: conteudo.rotinas.length, propostas: conteudo.propostas.length, conversas: conteudo.conversas.length,
  };
}

// ---- linha de comando ----

const USO = "uso: node ops/operacao/demo.mjs --workspace <pasta>";

// Sem workspace explícito não há padrão: a demo nunca escolhe sozinha onde escrever.
function workspacePedido(argv) {
  try {
    const { workspace } = parseArgs({ args: argv, options: { workspace: { type: "string" } } }).values;
    return workspace?.trim() ? resolve(workspace) : null;
  } catch { return null; }
}

export async function principal(argv, { log = console.log, erro = console.error, abrirBanco = abrir } = {}) {
  const raiz = workspacePedido(argv);
  if (!raiz) { erro(USO); return 2; }
  // `env: {}`: só o banco do .env deste workspace. O do ambiente pode ser o de outro brain nesta máquina.
  const url = existsSync(join(raiz, "config", "cliente.json")) ? urlDoBanco({ raiz, env: {} }) : null;
  if (!url) { erro(`${raiz} ainda não é um workspace instalado. Rode antes: node ops/operacao/instalar.mjs --workspace "${raiz}" --dono marina`); return 1; }
  const banco = abrirBanco(url);
  try {
    const n = await semearDemo(raiz, { banco });
    log(`Demo pronta em ${raiz}: ${Object.entries(n).map(([nome, total]) => `${total} ${nome}`).join(", ")}.`);
    log("Agora rode node ops/operacao/instalar.mjs para subir os serviços.");
    log(`Se eles já estavam no ar: node ops/operacao/servico.mjs reiniciar gateway painel --raiz "${raiz}"`);
    return 0;
  } catch (e) {
    erro(e.message);
    return 1;
  } finally { await banco.fechar(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await principal(process.argv.slice(2));
