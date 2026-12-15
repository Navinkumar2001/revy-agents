// Os laços de aprendizado que rodam sozinhos (spec do banco, seção 8), chamados pelo timer:
//   reflexão noturna   todo dia depois das 22h: o modelo padrão lê as conversas do dia (painel e
//                      Telegram) e os sinais, e manda candidatos para a fila pelas tools de proposta;
//   colheita semanal   segunda depois das 8h: a lista numerada (ops/empresa/colheita.mjs) vai ao dono pelo
//                      Telegram, quando a entrega está ligada; o painel mostra a mesma lista no sino;
//   promoção mensal   dia 1 depois das 9h, só com `promocaoMemoria`: a skill promover roda sobre os MEMORY.md e propõe;
// A reflexão roda no perfil `reflexao` (ops/agente/config.mjs), numa sessão nova, sem ninguém do
// outro lado: as propostas aparecem na fila como de @reflexao. A colheita vai ao primeiro dono. O que fica
// guardado entre rodadas: o dia em que cada laço rodou (<git-dir>/brain-aprendizado.json) e a
// numeração da última colheita entregue (<git-dir>/brain-colheita-entregue.json), que o "1, 3"
// do dono no Telegram usa para aprovar.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { moduloLigado } from "../comum/cliente.mjs";
import { pastaDeEstado, PREAMBULO } from "../aprovacao/crons.mjs";
import { gravarAtomico, lerJson } from "../comum/util.mjs";
import { adicionar, lerPessoas, PERFIL_REFLEXAO } from "../pessoas/pessoa.mjs";
import { disparar as dispararSkillsSemanal } from "../skills/skills.mjs";
import { CONVERSA_COM_WHATSAPP } from "../conexoes/whatsapp-pessoal/rastro.mjs";

const FUSO = "America/Sao_Paulo";
const DIA_MS = 24 * 60 * 60 * 1000;
const MAX_CONVERSAS = 30, MAX_MSGS_POR_CONVERSA = 30, MAX_TEXTO_MSG = 600, MAX_PEDIDO = 40_000;
export const MAX_CANDIDATOS = 5;
// A colheita entregue vale uma semana para o "1, 3".
export const VALIDADE_COLHEITA_MS = 7 * DIA_MS;

const partes = (ms) => Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", weekday: "short", hourCycle: "h23" }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
export const diaDe = (ms) => { const p = partes(ms); return `${p.year}-${p.month}-${p.day}`; };

// Qual laço está devido agora, dado o que já rodou. Cada um roda uma vez no seu período.
export function devidos(feitos, agora, { promocao = false } = {}) {
  const p = partes(agora), hora = Number(p.hour), dia = diaDe(agora), mes = dia.slice(0, 7);
  return {
    reflexao: hora >= 22 && feitos.reflexao !== dia,
    colheita: p.weekday === "Mon" && hora >= 8 && feitos.colheita !== dia,
    skillsSemanal: p.weekday === "Mon" && hora >= 7 && feitos.skillsSemanal !== dia,
    ...(promocao ? { promocao: p.day === "01" && hora >= 9 && feitos.promocao !== mes } : {}),
  };
}

// A coleta das fontes: das 3h em diante, uma vez por dia (o timer marca o dia só quando ela termina).
export const coletaDevida = (feitos, agora) => Number(partes(agora).hour) >= 3 && feitos.coletaFontes !== diaDe(agora);

const arquivo = (raiz, nome) => join(pastaDeEstado(raiz), nome);
export const lerFeitos = (raiz) => lerJson(arquivo(raiz, "brain-aprendizado.json")) ?? {};
export function marcarFeito(raiz, laco, agora) {
  const feitos = lerFeitos(raiz);
  feitos[laco] = laco === "promocao" ? diaDe(agora).slice(0, 7) : diaDe(agora);
  gravarAtomico(arquivo(raiz, "brain-aprendizado.json"), JSON.stringify(feitos));
}

export function promocaoLigada(raiz) {
  try { return moduloLigado("promocaoMemoria", raiz); } catch { return false; }
}

export function primeiroDono(raiz) {
  const pessoas = lerPessoas(raiz);
  return Object.keys(pessoas).sort().find((p) => pessoas[p]?.dono === true) ?? null;
}

// O perfil da reflexão só existe na config com um dono para aprovar. A área privada dele é criada
// aqui, com as mesmas cópias de entrada dos outros perfis, antes do primeiro turno. Exportada para o
// timer preparar a área antes de qualquer turno.
export function perfilDaReflexao(raiz) {
  if (!primeiroDono(raiz)) return null;
  // adicionar já tira o BOOTSTRAP.md e o .git vazio que o gateway semeia.
  adicionar(raiz, PERFIL_REFLEXAO);
  return PERFIL_REFLEXAO;
}

// As conversas atualizadas no dia, com as últimas mensagens de cada uma. Texto cortado: a reflexão
// precisa do jeito da conversa, não de tudo.
export async function conversasDoDia(banco, desde, ate) {
  const { rows: conversas } = await banco.consultar(
    // Conversa em que o agente leu o WhatsApp da pessoa não entra: o que sai daqui vira skill e commit.
    `select c.id, c.pessoa, c.canal, c.titulo from conversas c where c.atualizada >= $1 and c.atualizada < $2 and not ${CONVERSA_COM_WHATSAPP} order by c.atualizada desc limit $3`,
    [new Date(desde), new Date(ate), MAX_CONVERSAS],
  );
  if (!conversas.length) return [];
  const { rows: mensagens } = await banco.consultar(
    `select conversa, papel, texto from (
       select *, row_number() over (partition by conversa order by ordem desc) as n from mensagens where conversa = any($1::uuid[])
     ) x where n <= $2 order by conversa, ordem`,
    [conversas.map((c) => c.id), MAX_MSGS_POR_CONVERSA],
  );
  return conversas.map((c) => ({ ...c, mensagens: mensagens.filter((m) => m.conversa === c.id).map((m) => ({ papel: m.papel, texto: m.texto.slice(0, MAX_TEXTO_MSG) })) }));
}

export function pedidoDaReflexao({ dia, conversas, sinais }) {
  const linhas = [
    `${PREAMBULO}[Reflexão noturna de ${dia}. Você lê as conversas do dia da equipe (painel e Telegram) e os sinais de uso, e propõe o que o agente deve aprender. A equipe sabe que as conversas são lidas.`,
    `Procure: correção que a pessoa fez (vira aprendizado de skill: brain__propor em Skills/<nome>/SKILL.md), passo a passo ensinado (skill nova: brain__propor_skill), o mesmo pedido repetido (rotina: brain__propor_cron), fato novo da empresa ou de cliente (brain__propor no MEMORY.md certo).`,
    `No máximo ${MAX_CANDIDATOS} propostas, só as que têm evidência abaixo. Em cada correção, ponha em \`prova\` a pergunta que deu errado e um trecho curto da resposta errada. Nada de segredo, valor-hora, salário ou dado pessoal sensível. Não fale com ninguém. No fim, responda em até 5 linhas o que propôs e por quê, ou ${"NADA A ENVIAR"}.]`,
    "",
    "Sinais do dia:",
    ...(sinais.length ? sinais.map((s) => `- ${s.criada.slice(11, 16)} @${s.pessoa} ${s.tipo}${Object.keys(s.detalhe ?? {}).length ? ` ${JSON.stringify(s.detalhe)}` : ""}`) : ["- nenhum"]),
    "",
    "Conversas do dia:",
  ];
  for (const c of conversas) {
    linhas.push(`## @${c.pessoa} (${c.canal}) ${c.titulo}`.trim());
    for (const m of c.mensagens) linhas.push(`${m.papel === "user" ? "Pessoa" : "Agente"}: ${m.texto.replace(/\s+/g, " ")}`);
    linhas.push("");
  }
  const texto = linhas.join("\n");
  return texto.length > MAX_PEDIDO ? `${texto.slice(0, MAX_PEDIDO)}\n(cortado)` : texto;
}

// Uma reflexão. `perguntar(pessoa, pedido, sessao)` é o do timer. Devolve o que o modelo respondeu.
export async function refletir({ raiz, banco, sinais, perguntar, agora = Date.now() }) {
  const perfil = perfilDaReflexao(raiz);
  if (!perfil) return { feito: false, motivo: "sem dono" };
  const desde = agora - DIA_MS;
  const [conversas, lidos] = await Promise.all([conversasDoDia(banco, desde, agora), sinais.desde(desde, agora)]);
  const resposta = String(await perguntar(perfil, pedidoDaReflexao({ dia: diaDe(agora), conversas, sinais: lidos }), randomUUID()));
  await sinais.registrar({ pessoa: perfil, tipo: "reflexao", detalhe: { dia: diaDe(agora), conversas: conversas.length, sinais: lidos.length, resumo: resposta.slice(0, 800) } });
  return { feito: true, resposta };
}

export async function promoverMemorias({ raiz, perguntar }) {
  const perfil = perfilDaReflexao(raiz);
  if (!perfil) return { feito: false, motivo: "sem dono" };
  const pedido = `${PREAMBULO}[Promoção mensal. Siga Skills/promover/SKILL.md sobre o MEMORY.md da casa, os dos clientes (em Spaces/) e os dos projetos em Projects/. Você não apaga nada: cada promoção vai por brain__propor_edicao (o destino com a regra e o MEMORY.md sem a linha), para o dono aprovar. No fim, liste em até 5 linhas o que propôs, ou NADA A ENVIAR.]`;
  return { feito: true, resposta: String(await perguntar(perfil, pedido, randomUUID())) };
}

// Guarda a numeração entregue: o "1, 3" aprova as propostas desses números.
export function guardarColheita(raiz, candidatos, agora = Date.now()) {
  const itens = candidatos.map((c, i) => ({ n: i + 1, ...(c.fonte === "proposta" ? { proposta: c.id } : {}) }));
  gravarAtomico(arquivo(raiz, "brain-colheita-entregue.json"), JSON.stringify({ quando: agora, itens }));
}

// "1, 3" ou "1 e 3": os números da resposta. Qualquer outro texto não é resposta da colheita.
export function numerosDaResposta(texto) {
  const t = String(texto ?? "").trim();
  if (!/^\d{1,2}(\s*(,|e|\s)\s*\d{1,2})*\.?$/i.test(t)) return null;
  return [...new Set(t.match(/\d{1,2}/g).map(Number))];
}

// As propostas que os números apontam, se a colheita entregue ainda vale. Número de item que não é
// proposta (sinal, erro, lint) só se informa.
export function propostasDosNumeros(raiz, numeros, agora = Date.now()) {
  const entregue = lerJson(arquivo(raiz, "brain-colheita-entregue.json"));
  if (!entregue || !Array.isArray(entregue.itens) || agora - entregue.quando > VALIDADE_COLHEITA_MS) return null;
  return numeros.map((n) => ({ n, id: entregue.itens.find((i) => i.n === n)?.proposta ?? null }));
}
