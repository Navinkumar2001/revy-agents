// As travas de envio da prospecção, portadas de lib/comandos.mjs (liberarEnvio) e lib/donos.mjs (podeEnviar,
// "ja-enviada") do sistema antigo. Funções puras: nada aqui lê banco, relógio ou socket (`agora` vem de fora).
// Quem manda de verdade é o despacho; aqui só se decide se um envio pode sair, se espera ou se vai a ensaio.
import { erro } from "../comum/util.mjs";
import { PROSPECCAO_PADRAO } from "./config.mjs";
import { TIPOS_ENVIO, checarSegunda, devidoLembrete, enviosQueContamHoje, falha, motivoSemFollowUp, tetoDoDia } from "./etapas.mjs";
import { dataLocal, dentroDoHorario } from "./regras.mjs";

/**
 * A primeira chave: com false, nenhum tipo de envio sai de verdade, seja qual for o interruptor do agente.
 * Liberada: o que sai ou não passa a depender do interruptor do agente (Configurar > Envio), do ensaio por tipo,
 * da janela de 7 dias dos importados e das travas do despacho (horário, teto, intervalo).
 */
export const ENVIO_LIBERADO = true;

// Link no texto: http(s), www ou domínio com terminação comum.
export const TEM_LINK = /https?:\/\/|\bwww\.|\b[\w-]+\.(com|br|dev|net|org|app|site|io)\b/i;

const MIN = 60_000;
const HORA = 60 * MIN;
const JANELA_REPETIDA_MS = 20 * HORA;
const RESPOSTAS_RECUSADAS_ATE_A_RAJADA = 2;
const FRIOS = ["abertura", "lembrete", "follow-up"];

const ms = (d) => (d == null ? null : new Date(d).getTime());

// Follow-up: um só, para quem está em viu-exemplo ou viu-print e não escreveu depois, no dia útil seguinte.
function checarFollowUp(lead, agora) {
  const motivo = motivoSemFollowUp(lead, agora);
  if (motivo === "cedo") throw falha("cedo", "follow-up só no dia útil seguinte ao do link ou do print");
  if (motivo) throw falha("etapa", "follow-up é um só, para viu-exemplo ou viu-print sem mensagem dela depois e sem espera do dono");
}

// Lembrete = passo 2 da abertura: um só, de `abordada`, nunca no Instagram, `dias.lembrete` dias depois da abertura.
function checarLembrete(lead, agora, canal, dias) {
  if (canal === "instagram") throw falha("etapa", "no Instagram não há lembrete");
  if (lead.etapa !== "abordada" || lead.lembreteEm != null) throw falha("etapa", "lembrete é um só, e só para quem está em abordada");
  // Quem respondeu ao passo 1 recebe o passo 2 como `segunda`, nunca como lembrete.
  if (lead.ultimaDelaEm != null && new Date(lead.ultimaDelaEm) > new Date(lead.abordadaEm ?? 0)) throw falha("etapa", "ela respondeu: o passo 2 sai como segunda");
  if (!devidoLembrete(lead, agora, { canal, dias })) throw falha("cedo", "o lembrete ainda não é devido");
}

// Próxima hora cheia dentro do horário, a partir do dia seguinte quando `diaSeguinte`.
function proximaAbertura(agora, horario, diaSeguinte) {
  const hoje = dataLocal(agora);
  let t = Math.floor(agora.getTime() / HORA) * HORA + HORA;
  for (let i = 0; i < 24 * 15; i++, t += HORA) {
    const d = new Date(t);
    if (diaSeguinte && dataLocal(d) <= hoje) continue;
    if (dentroDoHorario(d, horario)) return d;
  }
  return new Date(t);
}

/**
 * Decide se o envio sai agora. Recusa lança `falha(code, frase)`; fora do horário, acima do teto ou antes do
 * intervalo é espera (`{ espera, ate }`), não recusa. Liberado: `{ ok: true, esperarMin }`, os minutos sorteados
 * que o despacho espera antes do próximo envio frio (0 para resposta e segunda; a espera
 * delas, de parecer gente, é `quandoResponder`).
 *
 * `envio`: `{ tipo, texto, rodada?, ateMensagem?, aprovado? }` (`ateMensagem`: ts em ms da última mensagem dela lida).
 * `lead`: o lead (etapa, assumida, aguardandoDono, abordadaEm, lembreteEm, followUpEm, exemploEm, ultimaDelaEm, print).
 * `conversa`: `{ pendente, ultimaDelaTs, ultimaNossa: { ts, papel, rodada }|null, recusasSeguidas? }`.
 * `envios`: `[{ data, tipo, em? }]` do agente e canal (só os frios contam no teto e no intervalo).
 * `ritmo`: `PROSPECCAO.ritmo` inteiro (`ritmo[canal]` e `ritmo.horario`). `ultimoFrioEm`: o maior entre `abordadaEm`,
 * `lembreteEm` e `followUpEm` de todos os leads do agente e canal. `dias`: `PROSPECCAO.dias`. `temLink`: o nicho do lead tem link (a `segunda` sai sem print).
 */
export function liberar({ envio, lead, conversa = {}, envios = [], ritmo, canal, agora, ultimoFrioEm = null, temLink = false, dias = PROSPECCAO_PADRAO.dias, sortear = Math.random }) {
  const { tipo } = envio;
  // 1. tipo válido e texto não vazio
  if (!TIPOS_ENVIO.includes(tipo)) throw falha("entrada-invalida", `tipo ${tipo}: use ${TIPOS_ENVIO.join("|")}`);
  const texto = String(envio.texto ?? "").trim();
  if (!texto) throw falha("entrada-invalida", "texto vazio");
  // 2. perdido, 3. assumida, 3b. aguardandoDono (só resposta já aprovada passa)
  if (lead.etapa === "perdido") throw falha("etapa", "conversa perdida não recebe mais nada");
  if (lead.assumida) throw falha("assumida", "o dono assumiu esta conversa; só volta com devolve");
  if (lead.aguardandoDono && !(tipo === "resposta" && envio.aprovado === true)) {
    throw falha("aguardando-dono", "o dono ainda não decidiu esta conversa");
  }
  // 4. resposta: a quem escreveu, sem teto, horário nem intervalo
  if (tipo === "resposta") {
    if (envio.ateMensagem == null) throw falha("entrada-invalida", "a resposta precisa dizer até qual mensagem dela leu");
    const nova = conversa.ultimaDelaTs != null && conversa.ultimaDelaTs > envio.ateMensagem;
    if (nova && (conversa.recusasSeguidas ?? 0) < RESPOSTAS_RECUSADAS_ATE_A_RAJADA) {
      throw falha("ela-escreveu", "ela escreveu de novo depois da mensagem que esta resposta leu");
    }
    return { ok: true, esperarMin: 0 };
  }
  // 5. segunda: também resposta a quem escreveu, fora do teto, do horário e do intervalo
  if (tipo === "segunda") {
    checarSegunda(lead, { temLink });
    return { ok: true, esperarMin: 0 };
  }
  // 6. prévia: sem site de exemplo nesta versão
  if (tipo === "previa") throw falha("etapa", "sem site de exemplo nesta versão");
  // 7. abertura só da fila e sem link; 8. lembrete; 9. follow-up
  if (tipo === "abertura") {
    if (lead.etapa !== "fila") throw falha("etapa", `abertura só sai de fila (está em ${lead.etapa})`);
    if (TEM_LINK.test(texto)) throw falha("link", "a primeira mensagem nunca leva link");
  }
  if (tipo === "lembrete") checarLembrete(lead, agora, canal, dias.lembrete);
  if (tipo === "follow-up") checarFollowUp(lead, agora);
  // 10. horário, 11. teto do dia, 12. intervalo
  const cfg = ritmo[canal];
  if (!dentroDoHorario(agora, ritmo.horario)) return { espera: "horario", ate: proximaAbertura(agora, ritmo.horario, false) };
  const teto = tetoDoDia(envios, agora, cfg);
  if (enviosQueContamHoje(envios, agora) >= teto) return { espera: "teto", ate: proximaAbertura(agora, ritmo.horario, true) };
  const ultimo = Math.max(0, ms(ultimoFrioEm) ?? 0, ...envios.filter((e) => FRIOS.includes(e.tipo) && e.em != null).map((e) => ms(e.em)));
  const { min, max } = cfg.intervalo;
  if (ultimo + min * MIN > agora.getTime()) return { espera: "intervalo", ate: new Date(ultimo + min * MIN) };
  // 13. lembrete e follow-up com mensagem dela sem resposta: quem responde é a conversa
  if ((tipo === "lembrete" || tipo === "follow-up") && conversa.pendente) {
    throw falha("pendente", "ela escreveu e ninguém respondeu: quem responde é a conversa");
  }
  // 14. ja-enviada: a última mensagem da conversa é nossa, de outra rodada, há menos de 20 h
  const nossa = conversa.ultimaNossa;
  if (nossa?.papel && nossa.rodada !== envio.rodada && agora.getTime() - nossa.ts < JANELA_REPETIDA_MS) {
    throw falha("ja-enviada", "esta conversa já recebeu uma mensagem nossa há menos de 20 h");
  }
  return { ok: true, esperarMin: min + Math.floor(sortear() * (max - min + 1)) };
}

// Resposta e segunda: quanto "digitando…" aparece antes de sair, pelo tamanho do texto (≈60 ms por caractere, de 1,5 a 8 s).
const DIGITAR_MIN_MS = 1_500;
const DIGITAR_MAX_MS = 8_000;
const DIGITAR_POR_CARACTERE_MS = 60;
// Resposta segurada fora do horário: além da espera de sempre, até 5 min a mais, para as da noite não saírem juntas às 8h.
const ESPALHAR_ABERTURA_MS = 5 * MIN;
// Resposta já agendada que chega ao despacho logo depois do fim do horário (agendada às 21:59 para sair às 22:00:30): sai.
// A folga é a espera máxima mais 1 min (o tique é de 15 s); passou disso (ex.: WhatsApp fora do ar a noite toda), segura.
const FOLGA_DO_AGENDADO_MS = MIN;

export const digitarMs = (texto) => Math.min(DIGITAR_MAX_MS, DIGITAR_MIN_MS + String(texto ?? "").length * DIGITAR_POR_CARACTERE_MS);

/**
 * Quando a resposta (ou a segunda) sai, para não parecer robô: uma espera sorteada entre `ritmo[canal].resposta.min` e
 * `max` segundos, contada da última mensagem dela (`base`, ms), e só dentro de `ritmo.horarioRespostas`. Fora do horário, a
 * resposta é segurada até a próxima abertura, mais a espera e um espalhamento. Os últimos segundos da espera são de
 * "digitando…" (`digitarMs`), nunca mais longos que a espera.
 *
 * `jaAgendada`: o envio já tem `ate` (este despacho o agendou, ou voltou da falta de conexão): sai agora, digitando.
 * Devolve `{ ate: Date }` (agendar e deixar o despacho seguir) ou `{ agora: true, digitarMs }` (digitar e mandar já).
 */
export function quandoResponder({ base, agora, ritmo, canal = "whatsapp", texto, jaAgendada = false, sortear = Math.random }) {
  const faixa = ritmo?.[canal]?.resposta ?? PROSPECCAO_PADRAO.ritmo.whatsapp.resposta;
  const horario = ritmo?.horarioRespostas ?? PROSPECCAO_PADRAO.ritmo.horarioRespostas;
  const esperaMs = (faixa.min + sortear() * (faixa.max - faixa.min)) * 1000;
  const digitar = Math.min(digitarMs(texto), esperaMs);
  const t = agora.getTime();
  const segurar = () => {
    const abre = proximaAbertura(agora, horario, false).getTime();
    return { ate: new Date(abre + esperaMs + Math.floor(sortear() * ESPALHAR_ABERTURA_MS) - digitar) };
  };
  if (jaAgendada) {
    const folga = faixa.max * 1000 + FOLGA_DO_AGENDADO_MS;
    return dentroDoHorario(agora, horario) || dentroDoHorario(new Date(t - folga), horario) ? { agora: true, digitarMs: digitar } : segurar();
  }
  if (!dentroDoHorario(agora, horario)) return segurar();
  const alvo = (Number.isFinite(base) ? base : t) + esperaMs;
  if (alvo - digitar > t) return { ate: new Date(alvo - digitar) };
  return { agora: true, digitarMs: Math.max(0, alvo - t) };
}

/**
 * Para onde vai o envio: "enviar" (sai de verdade) ou "ensaio" (vira pendência para o dono ver).
 * As chaves (a constante, o interruptor do agente e a janela de 7 dias dos importados) valem sempre; o ensaio do
 * tipo só cede a um envio já aprovado.
 */
export function destino({ liberado = ENVIO_LIBERADO, controle, ensaio, envio, lead, agora }) {
  if (!liberado || !controle.envioLigado) return "ensaio";
  if ((envio.tipo === "lembrete" || envio.tipo === "follow-up") && lead?.importado) {
    // Sem data de ligação não há como medir os 7 dias: fica em ensaio.
    if (!controle.envioLigadoEm || agora.getTime() < new Date(controle.envioLigadoEm).getTime() + 7 * 24 * HORA) return "ensaio";
  }
  if (ensaio[envio.tipo] !== false && envio.aprovado !== true) return "ensaio";
  return "enviar";
}

/** A segunda chave: devolve o controle com o envio ligado agora. Sem liberação, 409 e nada muda. */
export function ligarEnvio(controle, { liberado = ENVIO_LIBERADO, agora }) {
  if (!liberado) throw erro(409, "O envio ainda não foi liberado nesta versão.");
  return { ...controle, envioLigado: true, envioLigadoEm: agora.toISOString() };
}
