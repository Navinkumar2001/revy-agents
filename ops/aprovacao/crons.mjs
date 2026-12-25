#!/usr/bin/env node
// Os crons aprovados (config/crons.json) e quem os executa. A aprovação grava em
// ops/empresa/brain.mjs; este arquivo valida o horário, decide o que está devido e roda.
// Não importa ops/empresa/brain.mjs: é o brain que importa este.
//
// Uso:
//   node ops/aprovacao/crons.mjs listar | remover <id> | log [n]   [--raiz <dir>]
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { erro, gravarAtomico } from "../comum/util.mjs";
import { REVY, lerAgentes } from "../agente/agentes.mjs";
import { registrarErro } from "../comum/erros.mjs";
import { lerProjeto } from "../empresa/projetos.mjs";
import { agenteVe } from "../empresa/projetos-do-agente.mjs";
import { turnoTerminou } from "../empresa/projeto-perdido.mjs";
import { arquivoCrons, arquivoCronsLog, arquivoPessoas } from "../comum/caminhos.mjs";
import { registrarAviso } from "../operacao/avisos.mjs";
import { avisoDoAmbiente } from "../operacao/aviso-de-agente.mjs";
import { linkDoCard } from "../esteira/avisos.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { deslocamento, diaLocal, horaRepetida, instanteLocal, noFuso, fuso } from "../comum/fuso.mjs";
import { locale, noIdiomaDe, tx, txFrase } from "../comum/texto.mjs";

const JANELA_MAX_MS = 60 * 60 * 1000;
const NAO_RODOU = "não rodou, o servidor estava parado";
const NADA = "NADA A ENVIAR";
// Vai na frente de todo pedido agendado. Sem isto o modelo responde "já apontou, sem lembrete"
// em vez da sentinela, e a pessoa receberia mensagem todo dia (medido em 10 out 2026).
// Mas lembrete e mensagem fixa não são conferência: em 11 nov 2026 "mandar mensagem ao dono pedindo o
// relatório X de exemplo" virou NADA A ENVIAR porque o modelo achou o "X de exemplo" um marcador. A rotina já
// foi aprovada pelo dono: pedido de mandar, lembrar ou perguntar algo é a mensagem, sempre.
export const PREAMBULO = `[Execução agendada, aprovada pelo dono, sem ninguém do outro lado. Se existir skill para este pedido no SKILLS.md, abra e siga. Se o pedido é mandar, lembrar ou perguntar algo a alguém, a sua resposta é essa mensagem, escrita para quem vai ler, mesmo que o texto pareça um exemplo ou teste; nunca ${NADA}. Só quando o pedido é conferir algo e não há nada a avisar, responda exatamente ${NADA}. Não faça perguntas nem ofertas.]\n`;
// A skill lembretes grava o pedido como "Lembrete: <o quê>". Se mesmo assim o modelo calar ou responder a
// sentinela, o lembrete sai com o texto do pedido: lembrete que não chega não serve para nada.
const eLembrete = (pedido) => /^(?:lembrete|reminder)\b/i.test(String(pedido).trim());
// Lembrete com minuto, hora, dia e mês fixos e qualquer dia da semana é de uma vez ("daqui 3 minutos", "dia 12 às 8h"):
// entregue, sai da lista. Antes ficava e voltaria a disparar no mesmo dia do ano seguinte (VPS, 03/12/2026).
export const eDeUmaVez = (c) => {
  const campos = String(c.horario ?? "").trim().split(/\s+/);
  return eLembrete(c.pedido) && campos.length === 5 && campos.slice(0, 4).every((v) => /^\d+$/.test(v)) && campos[4] === "*";
};
// Desligada pela tela de rotinas (peça 11): fica no arquivo e não roda. Sem o campo, ligada.
export const rotinaLigada = (c) => c?.ligada !== false;
// A rotina como está no arquivo agora, ou null se saiu ou foi desligada: a rodada lê a lista uma vez e pode levar minutos, e
// nesse meio-tempo a pessoa desliga uma ou apaga o agente dela.
export function rotinaAgora(raiz, id) {
  try { return lerCrons(raiz).find((c) => c.id === id && rotinaLigada(c)) ?? null; } catch { return null; }
}
// A última execução de cada cron, em palavras, pelo crons.log. Sem isto o agente dizia "não rodou" de uma rotina
// que rodou e respondeu NADA A ENVIAR (11 nov 2026), e propunha outra no lugar.
export function ultimasExecucoes(raiz) {
  const arq = arquivoCronsLog(raiz);
  if (!existsSync(arq)) return {};
  const ultimas = {};
  for (const l of readFileSync(arq, "utf8").split("\n").slice(-500)) {
    let x; try { x = JSON.parse(l); } catch { continue; }
    if (x?.id) ultimas[x.id] = x;
  }
  const hora = (iso) => new Date(iso).toLocaleString("pt-BR", { timeZone: fuso(), day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return Object.fromEntries(Object.entries(ultimas).map(([id, x]) => [id,
    `${hora(x.quando)}, ${x.entregue ? "mensagem entregue" : x.erro ? `falhou (${x.erro})` : x.motivo === "nada a enviar" ? "rodou, mas não mandou nada (achou que não havia o que avisar)" : `nada entregue (${x.motivo ?? "sem motivo"})`}`]));
}
// Destinos do `enviaPara`: "rotinas" e "alertas" (tópicos do grupo no Telegram), "dono" (o chat privado do dono) ou o slug
// da pessoa dona, que vira "dono". Número de telefone e JID de grupo (`...@g.us`) não são destino: o canal é o Telegram.
const ERRO_TELEFONE = 'destino de número de telefone ou de grupo não vale: use "rotinas", "alertas", "dono" ou o slug de uma pessoa';
export const eDestinoDeTelefone = (destino) => /@g\.us$/i.test(String(destino ?? "").trim()) || /^[+(]?\d[\d\s().-]{6,}$/.test(String(destino ?? "").trim());
export function exigirSemTelefone(destino) {
  if (eDestinoDeTelefone(destino)) throw new Error(ERRO_TELEFONE);
}
// Os destinos que são tópicos do grupo: nenhuma pessoa cadastrada com esse nome os captura.
export const DESTINOS_DE_TOPICO = ["rotinas", "alertas"];
// Devolve o destino que o Telegram entende ("rotinas" | "alertas" | "dono") ou lança com a causa.
export function validarDestino(destino, pessoas = {}) {
  exigirSemTelefone(destino);
  const d = String(destino ?? "").trim().toLowerCase();
  if (DESTINOS_DE_TOPICO.includes(d) || d === "dono") return d;
  const pessoa = d ? pessoas?.[d] : undefined;
  if (!pessoa) throw new Error(`destino "${String(destino ?? "").trim()}" desconhecido: use "rotinas", "alertas", "dono" ou o slug de uma pessoa cadastrada`);
  if (pessoa.dono) return "dono";
  throw new Error(`destino "${d}": o Telegram só entrega ao dono, "${d}" não é o dono`);
}
// Quanto uma rodada gasta com a chamada ao gateway antes de parar de iniciar crons: o resto fica para a seguinte.
export const ORCAMENTO_PADRAO_MS = 5 * 60 * 1000;
const ERRO_HORARIO = 'horário inválido: use os 5 campos do cron, por exemplo "0 8 * * 1-5"';
// minuto, hora, dia do mês, mês, dia da semana (0 e 7 são domingo)
const FAIXAS = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];

// A nota que abre a rotina de um projeto, no mesmo estilo da nota do painel: o agente precisa
// saber de qual projeto é a tarefa e onde estão as instruções, os arquivos e a memória.
export function notaDoProjeto(p) {
  const skills = p.skills.length ? ` Skills do projeto: ${p.skills.map((s) => `\`${s}\``).join(", ")}. Quando o pedido tocar nelas, abra Skills/<nome>/SKILL.md na pasta do brain.` : "";
  return `[Rotina do projeto "${p.nome}" (Projects/${p.slug}/). Leia Projects/${p.slug}/INSTRUCOES.md e use os arquivos em Projects/${p.slug}/arquivos/.${skills} Fatos novos vão por brain__propor para Projects/${p.slug}/MEMORY.md.]`;
}

// Os valores de um campo e se ele começa com `*` (o cron clássico trata `*/2` como curinga).
function lerCampo(texto, [min, max]) {
  const valores = new Set();
  for (const termo of texto.split(",")) {
    const m = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(termo);
    if (!m) throw new Error(ERRO_HORARIO);
    const [, base, de, ate, passo] = m;
    if (passo !== undefined && base !== "*" && ate === undefined) throw new Error(ERRO_HORARIO);
    const ini = base === "*" ? min : Number(de);
    const fim = base === "*" ? max : Number(ate ?? de);
    const salto = passo === undefined ? 1 : Number(passo);
    if (ini < min || fim > max || ini > fim || salto < 1) throw new Error(ERRO_HORARIO);
    for (let v = ini; v <= fim; v += salto) valores.add(v);
  }
  return { valores, curinga: texto.startsWith("*") };
}

function lerHorario(horario) {
  const campos = typeof horario === "string" ? horario.trim().split(/\s+/) : [];
  if (campos.length !== 5) throw new Error(ERRO_HORARIO);
  return { campos, lidos: campos.map((c, i) => lerCampo(c, FAIXAS[i])) };
}

export function validarHorario(horario) {
  return lerHorario(horario).campos.join(" ");
}

// O horário em português, para quem lê o painel: "De segunda a sexta, às 08:00", "a cada 30 minutos, das 09:00 às
// 18:30". O que não couber numa frase curta (passo no dia, minutos soltos em várias horas) vira HORARIO_PERSONALIZADO:
// a tela mostra a frase e guarda o cron cru numa dica (title), para quem instalou.
export const HORARIO_PERSONALIZADO = "Horário personalizado";
const DIAS_SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const emLista = (itens) => (itens.length < 2 ? itens.join("") : `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}`);
const ordenados = (campo) => [...campo.valores].sort((a, b) => a - b);
const seguidos = (v) => v.length >= 3 && v.every((x, i) => i === 0 || x === v[i - 1] + 1);
const doisDigitos = (n) => String(n).padStart(2, "0");

export function descreverHorario(horario) {
  let lidos, campos;
  try { ({ lidos, campos } = lerHorario(horario)); } catch { return "Horário inválido"; }
  const [min, hora, dia, mes, sem] = lidos;
  // Passo no dia, no mês ou na semana ("*/2") não cabe em frase curta.
  if (campos.slice(2).some((c) => c.includes("/"))) return HORARIO_PERSONALIZADO;
  const minutos = ordenados(min), horas = ordenados(hora);
  const semana = [...new Set(ordenados(sem).map((d) => d % 7))].sort((a, b) => a - b);
  const hm = (h, m) => `${doisDigitos(h)}:${doisDigitos(m)}`;
  // Horas de uma faixa só ("9-18", ou "8-18/2"): da primeira à última vez que roda.
  const faixa = /^\d+-\d+(\/\d+)?$/.test(campos[1]) && horas.length >= 2;
  const daAte = (mIni, mFim) => `das ${hm(horas[0], mIni)} às ${hm(horas.at(-1), mFim)}`;
  const passoHora = /\/(\d+)$/.exec(campos[1])?.[1];

  let quando;
  if (campos[0].startsWith("*/") && campos[1] === "*") quando = `a cada ${campos[0].slice(2)} minutos`;
  else if (campos[0].startsWith("*/") && faixa && !passoHora) quando = `a cada ${campos[0].slice(2)} minutos, ${daAte(minutos[0], minutos.at(-1))}`;
  else if (minutos.length !== 1) return HORARIO_PERSONALIZADO;
  else if (campos[1] === "*") quando = minutos[0] === 0 ? "de hora em hora" : `de hora em hora, aos ${doisDigitos(minutos[0])} minutos`;
  else if (passoHora && campos[1].startsWith("*")) quando = `a cada ${passoHora} horas${minutos[0] ? `, aos ${doisDigitos(minutos[0])} minutos` : ""}`;
  else if (passoHora && faixa) quando = `a cada ${passoHora} horas, ${daAte(minutos[0], minutos[0])}`;
  else if (horas.length <= 6) quando = `às ${emLista(horas.map((h) => hm(h, minutos[0])))}`;
  else if (faixa) quando = `de hora em hora, ${daAte(minutos[0], minutos[0])}`;
  else return HORARIO_PERSONALIZADO;

  const nomeDia = (d) => (d === 1 ? "1º" : String(d));
  const meses = mes.curinga ? "" : ` de ${emLista(ordenados(mes).map((m) => MESES[m - 1]))}`;
  const naSemana = seguidos(semana) ? `de ${DIAS_SEMANA[semana[0]]} a ${DIAS_SEMANA[semana.at(-1)]}`
    : semana.length === 1 ? `${semana[0] === 0 || semana[0] === 6 ? "todo" : "toda"} ${DIAS_SEMANA[semana[0]]}`
    : emLista(semana.map((d) => DIAS_SEMANA[d]));
  const noMes = `${ordenados(dia).length === 1 ? "dia" : "dias"} ${emLista(ordenados(dia).map(nomeDia))}${meses || " de todo mês"}`;

  let dias;
  if (dia.curinga && sem.curinga) dias = mes.curinga ? "todo dia" : `todo dia${meses}`;
  else if (dia.curinga) dias = `${naSemana}${meses}`;
  else if (sem.curinga) dias = noMes;
  else dias = `${noMes} e ${naSemana}`; // o cron junta os dois com "ou": roda em qualquer um deles
  return `${dias[0].toUpperCase()}${dias.slice(1)}, ${quando}`;
}

const FORMATO = noFuso("en-US", { hourCycle: "h23", minute: "numeric", hour: "numeric", day: "numeric", month: "numeric", weekday: "short" });
const SEMANA = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function casaCampos([min, hora, dia, mes, sem], { minuto, horas, diaDoMes, mesDoAno, diaSemana }) {
  const noDia = dia.valores.has(diaDoMes);
  const naSemana = sem.valores.has(diaSemana) || (diaSemana === 0 && sem.valores.has(7));
  const diaOk = !dia.curinga && !sem.curinga ? noDia || naSemana : noDia && naSemana;
  return min.valores.has(minuto) && hora.valores.has(horas) && mes.valores.has(mesDoAno) && diaOk;
}
// `parede`: o relógio da casa escrito como se fosse UTC.
const casaNaParede = (lidos, parede) => {
  const p = new Date(parede);
  return casaCampos(lidos, { minuto: p.getUTCMinutes(), horas: p.getUTCHours(), diaDoMes: p.getUTCDate(), mesDoAno: p.getUTCMonth() + 1, diaSemana: p.getUTCDay() });
};
// Na entrada do horário de verão a hora pulada não existe: a rotina dela roda no primeiro minuto que existe depois, este `t`.
// Fora da virada `antes` e `depois` são iguais e a conta não faz nada.
function casaPulada(lidos, t, antes, depois) {
  for (let p = t + antes; p < t + depois; p += 60_000) if (casaNaParede(lidos, p)) return true;
  return false;
}

export function casa(horario, data) {
  const p = Object.fromEntries(FORMATO.formatToParts(data).map((x) => [x.type, x.value]));
  const { lidos } = lerHorario(horario);
  if (casaCampos(lidos, { minuto: Number(p.minute), horas: Number(p.hour), diaDoMes: Number(p.day), mesDoAno: Number(p.month), diaSemana: SEMANA[p.weekday] })) return true;
  // A virada cai sempre em hora ou meia hora: nos outros minutos não há o que olhar.
  if (Number(p.minute) % 30) return false;
  const t = Math.floor(data.getTime() / 60_000) * 60_000;
  return casaPulada(lidos, t, deslocamento(t - 60_000), deslocamento(t));
}

// Cada minuto do dia da casa que contém `agora` em que o horário casa, em ordem.
// O deslocamento é lido de meia em meia hora, que é onde o horário de verão vira. O teste compara com casa(), que usa Intl.
export function execucoesDoDia(horario, agora) {
  const { lidos } = lerHorario(horario);
  const inicio = instanteLocal(diaLocal(agora));
  const fim = instanteLocal(diaLocal(inicio + 36 * 3_600_000));
  const lista = [];
  let desloc = 0, repetida = false;
  for (let t = inicio; t < fim; t += 60000) {
    let antes = desloc;
    if ((t - inicio) % 1_800_000 === 0) { antes = deslocamento(t - 60_000); desloc = deslocamento(t); repetida = horaRepetida(t); }
    if (repetida) continue;
    if (casaNaParede(lidos, t + desloc) || casaPulada(lidos, t, antes, desloc)) lista.push(new Date(t).toISOString());
  }
  return lista;
}

// Crons com ao menos um minuto casando em (desde, ate], cada um uma vez. Janela de no máximo 60 minutos.
export function devidos(crons, desde, ate) {
  const inicio = Math.max(desde, ate - JANELA_MAX_MS);
  const minutos = [];
  for (let t = (Math.floor(inicio / 60000) + 1) * 60000; t <= ate; t += 60000) if (!horaRepetida(t)) minutos.push(new Date(t));
  return crons.filter((c) => minutos.some((m) => casa(c.horario, m)));
}

// A última hora da rotina em (desde, ate] que passou sem ninguém rodar, ou null. Olha no máximo uma semana para trás.
const PERDIDA_MAX_MS = 7 * 24 * 3600_000;
function ultimaPerdida(c, desde, ate) {
  const inicio = Math.max(desde, ate - PERDIDA_MAX_MS);
  for (let dia = instanteLocal(diaLocal(ate), "12:00"); dia > inicio - 24 * 3600_000; dia -= 24 * 3600_000) {
    const vez = execucoesDoDia(c.horario, dia).map(Date.parse).findLast((t) => t > inicio && t <= ate);
    if (vez) return vez;
  }
  return null;
}
const quandoEra = (ms) => new Date(ms).toLocaleString(locale(), { timeZone: fuso(), day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

// O agente da rotina (campo opcional): sem ele, ou com "revy", a rotina é da Revy da pessoa. Só o dono tem agentes,
// e o agente precisa estar em config/agentes.json. Devolve o id (ou undefined, para a Revy) ou lança 400.
export function validarAgenteDaRotina(raiz, agente, pessoa) {
  if (agente === undefined || agente === null || agente === REVY) return undefined;
  if (typeof agente !== "string") throw erro(400, "agente da rotina inválido: use o id de um agente");
  let existe = false;
  try { existe = Object.hasOwn(lerAgentes(raiz), agente); } catch { /* registro quebrado: falha fechada */ }
  if (!existe) throw erro(400, `agente da rotina desconhecido: ${agente}`);
  if (!eDono(raiz, pessoa)) throw erro(400, "só o dono tem agentes: a rotina de outra pessoa roda na Revy dela");
  return agente;
}

// A rotina que nasceu no chat das tarefas só lê (`soLe`), e quem garante isso é o turno do painel (site/servidor/claude-code.mjs). O gateway e o
// executor de evento dão terminal: nela, eles não rodam nada.
export const SO_LE_NO_PAINEL = "ela só pode ler, e fora da conversa do agente dela isso não se garante";

// O agente em que a rotina roda de fato: o dela, se ainda existir, senão a Revy. `perdido` diz que o agente dela sumiu.
export function agenteDaRotina(raiz, cron) {
  if (cron?.agente === undefined || cron.agente === null || cron.agente === REVY) return { agente: REVY, perdido: false };
  try { return { agente: validarAgenteDaRotina(raiz, cron.agente, cron.pessoa) ?? REVY, perdido: false }; } catch { return { agente: REVY, perdido: true }; }
}

// O projeto da rotina, ou null: sumiu, foi arquivado, ou o agente dela não o vê (o mesmo que não existir).
export function projetoDaRotina(raiz, cron) {
  if (!cron?.projeto) return null;
  try { const p = lerProjeto(raiz, cron.projeto); return p && agenteVe(raiz, agenteDaRotina(raiz, cron).agente, `Projects/${p.slug}`) ? p : null; } catch { return null; }
}

// Valida os campos de agente de uma rotina na criação e devolve a rotina sem `agente` quando ele é a Revy.
export function validarCron(raiz, cron) {
  const { agente, ...resto } = cron;
  const valido = validarAgenteDaRotina(raiz, agente, cron.pessoa);
  return valido === undefined ? resto : { ...resto, agente: valido };
}

export function lerCrons(raiz) {
  const arquivo = arquivoCrons(raiz);
  if (!existsSync(arquivo)) return [];
  let lista;
  try {
    lista = JSON.parse(readFileSync(arquivo, "utf8"));
  } catch {
    throw new Error("config/crons.json corrompido");
  }
  if (!Array.isArray(lista)) throw new Error("config/crons.json corrompido");
  // Entrada que não é objeto (um `null` posto à mão) não é cron.
  return lista.filter((c) => c && typeof c === "object" && !Array.isArray(c));
}

export function removerCron(raiz, id) {
  const lista = lerCrons(raiz);
  if (!lista.some((c) => c.id === id)) throw new Error(`cron ${id} não existe`);
  gravarAtomico(arquivoCrons(raiz), JSON.stringify(lista.filter((c) => c.id !== id), null, 2) + "\n");
}

// Tolerante a como o modelo escreve a sentinela: crase, asteriscos, aspas, ponto final, caixa.
export function eNada(texto) {
  const sem = (t) => t.replace(/^[\s`*"']+|[\s`*"']+$/g, "");
  return sem(sem(texto).replace(/\.$/, "")).toUpperCase() === NADA;
}

// O estado fica no git-dir, fora do versionado, como o brain-sync-estado.json. Fora de um repositório não há onde guardar: lança.
// Onde mora o estado local que não vai para o git nem para o alcance dos agentes: a pasta .git.
export function pastaDeEstado(raiz) {
  return resolve(raiz, execFileSync("git", ["rev-parse", "--git-dir"], { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim());
}

function arquivoDeEstado(raiz) {
  return join(pastaDeEstado(raiz), "brain-crons-estado.json");
}

// A rodada lenta do timer (ops/operacao/timer.mjs) tem batida própria: a dos crons vem da rápida.
const arquivoDaLenta = (raiz) => join(pastaDeEstado(raiz), "brain-timer-lenta.json");
export function marcarLenta(raiz, agora = Date.now()) {
  try { gravarAtomico(arquivoDaLenta(raiz), JSON.stringify({ ultimaRodada: agora })); } catch { /* a vigia avisa se parar */ }
}
export function ultimaLenta(raiz) {
  try {
    const n = JSON.parse(readFileSync(arquivoDaLenta(raiz), "utf8")).ultimaRodada;
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

// Quando o timer passou pelos crons pela última vez, em ms. É a batida que ops/operacao/vigia.mjs confere.
export function ultimaRodada(raiz) {
  try {
    const n = JSON.parse(readFileSync(arquivoDeEstado(raiz), "utf8")).ultimaRodada;
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

// Mesmo critério de ehDono (ops/empresa/brain.mjs), que este módulo não pode importar.
function eDono(raiz, pessoa) {
  try {
    const registro = JSON.parse(readFileSync(arquivoPessoas(raiz), "utf8"));
    return Object.hasOwn(registro, pessoa) && registro[pessoa]?.dono === true;
  } catch {
    return false;
  }
}

// A entrega da resposta de uma rotina, a mesma para a de horário e a de evento: texto vazio e NADA A ENVIAR não saem;
// o resto vai para `enviaPara` (ou para quem pediu) e, entregue, também para o sino do dono. Só este código escolhe o destino.
// `conversa` (opcional): a conversa que a rotina abriu no painel. O sino ganha o botão para ela e a mensagem, o link
// (só com o PAINEL_DOMINIO, que é o endereço de fora).
// `avisar` (ops/operacao/aviso-de-agente.mjs): a resposta que saiu vira também push de quem pediu, com o nome do agente da rotina.
export async function entregarResposta({ raiz, c, texto, enviar, registrar, falhas, anotar, agora, conversa = null, env = process.env, avisar = avisoDoAmbiente(raiz, { env }) }) {
  const link = conversa ? `/conversa?abrir=${encodeURIComponent(conversa)}` : null;
  const deFora = conversa ? linkDoCard(conversa, env) : null;
  const destinos = c.enviaPara?.length ? c.enviaPara : [c.pessoa];
  const entregas = [];
  if (!texto.trim()) {
    registrar({ id: c.id, pessoa: c.pessoa, entregue: false, motivo: "resposta vazia" });
  } else if (eNada(texto)) {
    registrar({ id: c.id, pessoa: c.pessoa, entregue: false, motivo: "nada a enviar" });
  } else {
    for (const destino of destinos) {
      try {
        if (!enviar) {
          registrar({ id: c.id, pessoa: c.pessoa, destino, entregue: false, motivo: "sem canal de entrega" });
        } else {
          await enviar(destino, deFora ? `${texto}\n\n${noIdiomaDe(destino, () => tx`Abrir a conversa no painel: ${deFora}`)}` : texto);
          registrar({ id: c.id, pessoa: c.pessoa, destino, entregue: true });
          entregas.push(destino);
        }
      } catch (err) {
        registrar({ id: c.id, pessoa: c.pessoa, destino, entregue: false, erro: "entrega falhou" });
        falhas.push({ id: c.id, destino, erro: err.message, causa: "entrega falhou" });
        anotar(c, "entrega falhou");
      }
    }
  }
  // O sino do painel guarda o resultado (e o lembrete) além do canal que entregou. O sino é do dono:
  // rotina de outra pessoa não entra, senão o resultado dela aparece para ele.
  if (entregas.length && eDono(raiz, c.pessoa)) registrarAviso(raiz, { tipo: eLembrete(c.pedido) ? "lembrete" : "rotina", titulo: c.nome || c.pedido, texto, agora, link });
  // O push, como o de qualquer agente: o "Me avisar" de quem pediu decide (resultado de rotina só no "Tudo"). O texto não vai.
  if (avisar && texto.trim() && !eNada(texto)) {
    // Sem nome, o push não leva o pedido à tela bloqueada: diz só "Lembrete" ou "Rotina terminou".
    const nome = String(c.nome ?? "").replace(/\s+/g, " ").trim();
    const titulo = noIdiomaDe(c.pessoa, () => (nome ? (eLembrete(c.pedido) ? tx`Lembrete: ${nome}` : tx`A rotina terminou: ${nome}`) : tx(eLembrete(c.pedido) ? "Lembrete" : "Rotina terminou")));
    try { await avisar({ pessoa: c.pessoa, agente: c.agente ?? null, evento: "rotina", titulo, conversa, link }); } catch { /* cortesia */ }
  }
  return { entregas };
}

// Quem entrega é este executor, e só para `enviaPara` (ou para quem pediu, se vazio). O agente não tem
// tool de mensagem e este código não lê destino de nenhum outro lugar, nem da resposta.
// `cadastrada(pessoa)` diz se a pessoa ainda está no registro: quem foi removida não tem perfil para rodar.
// `orcamentoMs` limita o tempo de relógio (`relogio`) gasto na rodada: gasto o orçamento, nenhum cron novo
// começa. Os que não começaram ficam no estado (`adiados`, por id) e abrem a fila da rodada seguinte.
// `rotinas` (opcional, ops/aprovacao/rotinas.mjs): `marcar(sessao, c)` antes de chamar o gateway, para o gancho saber
// que a sessão é desta rotina, e `encerrar(sessao, c)` depois, que cuida do que foi pulado.
// `chat` (opcional, chatDasRotinas de ops/rotinas/no-chat.mjs): toda rotina de horário vira conversa nova no painel (a da Revy
// também). A de agente que só roda no Claude Code (Prospecção) não passa pelo gateway: vai para a fila do painel, que a roda
// na conversa.
export async function rodarDevidos({ raiz, agora = Date.now(), perguntar, enviar, cadastrada, orcamentoMs = ORCAMENTO_PADRAO_MS, relogio = Date.now, rotinas, chat }) {
  const estado = arquivoDeEstado(raiz);
  let anterior;
  let pendentes = [], cortada = null;
  try {
    const lido = JSON.parse(readFileSync(estado, "utf8"));
    anterior = lido.ultimaRodada;
    if (Array.isArray(lido.adiados)) pendentes = lido.adiados;
    if (typeof lido.emCurso === "string") cortada = lido.emCurso;
  } catch {
    // Sem arquivo ou truncado (queda de energia): vale como primeira rodada.
  }
  // Gravado antes de rodar: um cron lento ou quebrado não se repete na rodada seguinte. E gravado de novo a cada um que
  // começa, com os que faltam (`adiados`) e o que está no ar (`emCurso`): se a rodada morrer no meio, a próxima sabe dos dois.
  const anotarEstado = (faltam = [], emCurso) => gravarAtomico(estado, JSON.stringify({ ultimaRodada: agora, ...(faltam.length && { adiados: faltam }), ...(emCurso && { emCurso }) }));
  const rodados = [];
  const falhas = [];
  if (!Number.isFinite(anterior)) { anotarEstado(); return { rodados, falhas, adiados: 0 }; }

  const registrar = (linha) => { mkdirSync(dirname(arquivoCronsLog(raiz)), { recursive: true }); appendFileSync(arquivoCronsLog(raiz), JSON.stringify({ quando: new Date(agora).toISOString(), ...linha }) + "\n"); };
  // Falha de cron também vai para o registro de erros (ops/comum/erros.mjs); "nada a enviar" e "sem canal" não são erro.
  const anotar = (c, erro) => registrarErro(raiz, { pessoa: /^[a-z][a-z0-9-]*$/.test(c.pessoa) ? c.pessoa : null, origem: "cron", tipo: "cron", frase: erro, agora });
  // Horário inválido (entrada antiga ou editada à mão) falha só aquele cron.
  const lista = [];
  // Rotina de gatilho não tem horário: quem a roda é o passo rotinas-evento do timer.
  let existentes;
  try { existentes = lerCrons(raiz); } catch (err) { anotarEstado(pendentes, cortada); throw err; }
  const todos = existentes.filter(rotinaLigada).filter((c) => !c.gatilho);
  // Os adiados da rodada anterior vão primeiro; quem também casou na janela nova roda uma vez só.
  lista.push(...todos.filter((c) => pendentes.includes(c.id)));
  const perdidas = [];
  for (const c of todos) {
    if (pendentes.includes(c.id)) continue;
    try {
      // Nunca roda um minuto anterior à própria aprovação.
      const desde = Math.max(anterior, Date.parse(c.aprovadoEm) || 0);
      lista.push(...devidos([c], desde, agora));
      // Mais de uma hora parado: o que passou da janela não roda atrasado, mas o dono fica sabendo.
      const vez = desde < agora - JANELA_MAX_MS ? ultimaPerdida(c, desde, agora - JANELA_MAX_MS) : null;
      if (vez) perdidas.push({ c, vez });
    } catch (err) {
      registrar({ id: c.id, pessoa: c.pessoa, erro: "horário inválido" });
      falhas.push({ id: c.id, erro: err.message, causa: "horário inválido" });
      anotar(c, "horário inválido");
    }
  }
  anotarEstado(lista.map((c) => c.id));
  // A que estava no ar quando a rodada anterior morreu pode já ter mandado mensagem ou mexido em algo: não roda de novo sozinha.
  const parada = existentes.find((c) => c.id === cortada);
  if (parada) {
    registrar({ id: parada.id, pessoa: parada.pessoa, erro: "parou no meio", quando: new Date(anterior).toISOString() });
    falhas.push({ id: parada.id, erro: "a rodada morreu com ela no ar", causa: "parou no meio" });
    anotar(parada, "parou no meio");
    registrarAviso(raiz, { tipo: "alerta", titulo: parada.nome || parada.pedido, texto: tx`A rotina "${parada.nome || parada.pedido}" parou no meio, porque o servidor reiniciou. Ela não rodou de novo: veja se o que ela ia fazer ficou pronto.`, agora });
  }
  // `quando` é a hora que ela perdeu: a tela junta por id e hora, e a mesma rotina pode rodar bem nesta rodada.
  for (const { c, vez } of perdidas) {
    registrar({ id: c.id, pessoa: c.pessoa, erro: NAO_RODOU, quando: new Date(vez).toISOString() });
    falhas.push({ id: c.id, erro: NAO_RODOU, causa: NAO_RODOU });
    anotar(c, NAO_RODOU);
  }
  if (perdidas.length) {
    const quais = perdidas.map(({ c, vez }) => `"${c.nome || c.pedido.slice(0, 40)}" (${quandoEra(vez)})`).join(", ");
    registrarAviso(raiz, { tipo: "alerta", titulo: tx("Rotinas que não rodaram"), texto: tx`O servidor ficou parado na hora destas rotinas: ${quais}. Elas não rodam atrasadas. Se ainda precisar, peça na conversa.`, agora });
  }
  if (lista.length && typeof cadastrada !== "function") throw new Error("rodarDevidos: falta cadastrada(pessoa)");
  const inicio = relogio();
  const adiados = [];
  for (const [i, { id }] of lista.entries()) {
    if (relogio() - inicio >= orcamentoMs) {
      adiados.push(id);
      continue;
    }
    const c = rotinaAgora(raiz, id);
    if (!c) continue;
    anotarEstado(lista.slice(i + 1).map((x) => x.id), id);
    if (!cadastrada(c.pessoa)) {
      registrar({ id: c.id, pessoa: c.pessoa, erro: "pessoa não cadastrada" });
      falhas.push({ id: c.id, erro: "pessoa não cadastrada", causa: "pessoa removida" });
      anotar(c, "pessoa removida");
      continue;
    }
    // Rotina de projeto: o projeto pode ter sido arquivado desde a aprovação. Sem ele,
    // o pedido não faz sentido; falha fixa, como as outras, e o cron não roda.
    let nota = "";
    if (c.projeto) {
      const projeto = projetoDaRotina(raiz, c);
      if (!projeto) {
        registrar({ id: c.id, pessoa: c.pessoa, erro: "projeto não encontrado" });
        falhas.push({ id: c.id, erro: "projeto não encontrado", causa: "projeto não encontrado" });
        anotar(c, "projeto não encontrado");
        continue;
      }
      nota = `${notaDoProjeto(projeto)}\n`;
    }
    // Rotina de agente que foi apagado (ou registro ilegível): roda na Revy da pessoa e o dono fica sabendo.
    const { agente, perdido } = agenteDaRotina(raiz, c), noPainel = Boolean(chat) && agente !== REVY && !perdido && chat.rodaNoPainel(c);
    if (c.soLe === true && !noPainel) {
      registrar({ id: c.id, pessoa: c.pessoa, erro: SO_LE_NO_PAINEL });
      falhas.push({ id: c.id, erro: SO_LE_NO_PAINEL, causa: SO_LE_NO_PAINEL });
      anotar(c, SO_LE_NO_PAINEL);
      registrarAviso(raiz, { tipo: "alerta", titulo: c.nome || c.pedido, texto: tx`A rotina "${c.nome || c.pedido}" não rodou: ${txFrase(SO_LE_NO_PAINEL)}.`, agora });
      continue;
    }
    if (perdido) {
      registrarAviso(raiz, { tipo: "alerta", titulo: c.nome || c.pedido, texto: tx`A rotina "${c.nome || c.pedido}" era do agente ${c.agente}, que não existe mais. Ela rodou com a Revy.`, agora });
    }
    if (noPainel) {
      try {
        const conversa = await chat.enfileirar(c, { agora });
        registrar({ id: c.id, pessoa: c.pessoa, conversa, noPainel: true });
        rodados.push({ id: c.id, pessoa: c.pessoa, entregues: [], conversa });
      } catch (err) {
        registrar({ id: c.id, pessoa: c.pessoa, erro: "conversa da rotina não abriu" });
        falhas.push({ id: c.id, erro: err.message, causa: "conversa da rotina não abriu" });
        anotar(c, "conversa da rotina não abriu");
      }
      continue;
    }
    const sessao = randomUUID(), comecou = Date.now();
    try {
      await rotinas?.marcar(sessao, c);
      let texto = String(await perguntar(c.pessoa, PREAMBULO + nota + c.pedido, sessao, agente).finally(() => turnoTerminou(raiz, agente, sessao, comecou)));
      if (eLembrete(c.pedido) && (!texto.trim() || eNada(texto))) texto = c.pedido.trim();
      // Toda execução vira conversa no painel, com a sessão dela: no agente da rotina, ou na Revy (sem agente, ou agente
      // apagado). Falhar aqui não segura a entrega.
      let conversa = null;
      if (chat) {
        try { conversa = await chat.registrar(perdido ? { ...c, agente: undefined } : c, { conversa: sessao, texto, agora }); } catch { conversa = null; }
      }
      const { entregas } = await entregarResposta({ raiz, c, texto, enviar, registrar, falhas, anotar, agora, conversa });
      rodados.push({ id: c.id, pessoa: c.pessoa, entregues: entregas });
      if (entregas.length && eDeUmaVez(c)) {
        try {
          removerCron(raiz, c.id);
        } catch (err) {
          falhas.push({ id: c.id, erro: err.message, causa: "lembrete entregue não saiu da lista" });
        }
      }
    } catch (err) {
      // Tempo esgotado não é gateway fora do ar: o dono lê no painel o que de fato aconteceu.
      const causa = /^passou do tempo/.test(err?.message ?? "") ? "passou do tempo e foi cortada" : "consulta ao gateway falhou";
      registrar({ id: c.id, pessoa: c.pessoa, erro: causa });
      await rotinaSemGateway({ raiz, pessoa: c.pessoa, agente, sessao, desde: comecou, rotina: c.id, erro: err?.message });
      falhas.push({ id: c.id, erro: err.message, causa });
      anotar(c, causa);
    }
    // O que a rotina pulou vira pergunta para a pessoa; falhar aqui não desfaz a execução.
    try {
      await rotinas?.encerrar(sessao, c);
    } catch (err) {
      falhas.push({ id: c.id, erro: err.message, causa: "aviso da rotina falhou" });
    }
  }
  if (adiados.length) registrar({ adiados });
  anotarEstado(adiados);
  return { rodados, falhas, adiados: adiados.length };
}

// A rotina que o gateway não chegou a abrir também tem linha na tela Monitor. Carregado só aqui: o módulo de lá importa quem importa este.
export const rotinaSemGateway = (dados) => import("../observabilidade/turnos-do-gateway.mjs").then((m) => m.registrarSemGateway(dados)).catch(() => false);

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const i = args.indexOf("--raiz");
  const raiz = resolve(i >= 0 ? args[i + 1] : raizDoWorkspace());
  if (i >= 0) args.splice(i, 2);
  const [comando, arg] = args;
  try {
    if (comando === "listar") {
      for (const c of lerCrons(raiz)) console.log([c.id, c.horario ?? "evento", c.pessoa, c.enviaPara?.length ? c.enviaPara.join(",") : c.pessoa, c.pedido, ...(c.ligada === false ? ["desligada"] : [])].join("\t"));
    } else if (comando === "remover" && arg) {
      removerCron(raiz, arg);
      console.log(`cron ${arg} removido`);
    } else if (comando === "log") {
      const arq = arquivoCronsLog(raiz);
      const linhas = existsSync(arq) ? readFileSync(arq, "utf8").split("\n").filter(Boolean) : [];
      for (const l of linhas.slice(-(Number(arg) || 20))) console.log(l);
    } else {
      console.error("uso: crons.mjs listar | remover <id> | log [n]  [--raiz <dir>]");
      process.exit(1);
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
