// O despacho da fila de envio: um tique por agente, um envio por vez. Resposta e `segunda` passam na frente de tudo e não
// esperam o intervalo, mas esperam como gente (`quandoResponder`: 20-45 s da mensagem dela, "digitando…" no fim, só no
// horário das respostas): o envio ganha um `ate` e o despacho segue com os outros até lá; abertura, lembrete e follow-up (os "frios") respeitam travas, horário, teto e intervalo. É o único
// que chama `sendMessage` (pela sessão). Sai de verdade só com `ENVIO_LIBERADO` e o interruptor do agente ligados e o ensaio do
// tipo desligado; senão o envio vira pendência de ensaio (o sino).
// Portado do laço de envio de antigo:servidor.mjs (envio, consulta do número, ack), sobre a sessão do motor.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { lerAgentes } from "../agente/agentes.mjs";
import { lerCliente } from "../comum/cliente.mjs";
import { donoDe as donoDaInstalacao, lerPessoas } from "../pessoas/pessoa.mjs";
import { avisar, avisarNoTelegram } from "./avisos.mjs";
import { barrarTexto } from "./barreira.mjs";
import { nomeSeguro } from "./chegada.mjs";
import { pastaDaProspeccao } from "./config.mjs";
import { lerControle, mudarControle } from "./controle.mjs";
import { chegouNoBanco, respondidaNoBanco } from "./despertador.mjs";
import { ENVIO_LIBERADO, destino, liberar, quandoResponder } from "./envio.mjs";
import { registrarEvento } from "./eventos.mjs";
import { cancelarDoLead, marcarEnvio, proximoNaFila } from "./envios.mjs";
import { esperarDono, falha, registrar } from "./etapas.mjs";
import { lerLead, mudarLead } from "./leads.mjs";
import { render } from "./modelos.mjs";
import { lerListas, lerNicho, nichosParados } from "./nichos.mjs";
import { criarPendencia } from "./pendencias.mjs";
import { dataLocal } from "./regras.mjs";
import { lerTexto } from "./textos.mjs";
import { soEmPrints } from "./whatsapp/caminho.mjs";
import { anotarEnvio, ultimaNossa } from "./whatsapp/guarda.mjs";

const FRIOS = ["abertura", "lembrete", "follow-up"];
const RESPOSTAS = ["resposta", "segunda"];
const ESPERA_DE_RECUSA_MS = 3_600_000;
const ESPERA_SEM_CONEXAO_MS = 60_000;
const PARAR_ATE_MS = 25_000;
const RASTRO_DE_ACKS = 2_000;
const PADROES = new URL("./modelos-padrao/", import.meta.url);

// `falha(code, frase)` das travas e do render (code em minúsculas e hífen), não erro do banco (code "23505").
const ehFalha = (e) => e instanceof Error && typeof e.code === "string" && /^[a-z][a-z-]*$/.test(e.code);

function modeloPadrao(chave) {
  if (!/^[a-z][a-z-]*$/.test(chave)) throw falha("modelo", "modelo desconhecido");
  try { return readFileSync(new URL(`${chave}.md`, PADROES), "utf8"); } catch { throw falha("modelo", `o modelo ${chave} não existe`); }
}

/**
 * @param {object} deps
 *   sessaoDe(agente) -> sessão (estado, enviar, existe, assentar) ou null; guardaDe(agente) -> guarda (esquecerLeads);
 *   ocupados: Set compartilhado com a chegada (o eco do nosso envio não é "o dono escreveu"); agora: () => ms;
 *   configDe(agente) -> bloco `prospeccao`; pastaDePrints(agente) -> a prints/ do agente.
 *   agendar(fn, ms) -> cancelar: acorda o agente na hora de uma resposta agendada (o tique de 15 s também pega);
 *   dormir(ms): o "digitando…" antes da resposta (a sessão precisa ter `digitando(jid, ligado)`).
 * @returns {{ tique(agente): Promise<string>, acordar(agente): Promise<void>, recuperar(): Promise<number>, parar(): Promise<void>, aoAck({ id, status }): void }}
 */
export function criarDespacho({
  banco, raiz, sessaoDe, guardaDe = () => null, ocupados = new Set(), reconferir = new Set(), conferirDe = async () => {}, agora = Date.now, sortear = Math.random,
  liberado = ENVIO_LIBERADO, esperaAckMs = 20_000, despertar = () => {}, base = "",
  telegram = (aviso) => avisarNoTelegram({ raiz, ...aviso }), donoDe = () => donoDaInstalacao(lerPessoas(raiz)),
  configDe = (agente) => lerAgentes(raiz)[agente]?.prospeccao,
  pastaDePrints = (agente) => join(pastaDaProspeccao(lerCliente(raiz), homedir(), agente), "prints"),
  agendar = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return () => clearTimeout(t); },
  dormir = (ms) => new Promise((ok) => { setTimeout(ok, ms).unref?.(); }),
}) {
  const emCurso = new Map(), repetir = new Set(), pendentes = new Set(), proximoFrio = new Map();
  const acks = new Map(), esperandoAck = new Map(), despertadores = new Set();
  let parando = false;
  const agoraData = () => new Date(agora());

  // ---------- ack ----------
  function aoAck({ id, status }) {
    if (typeof id !== "string" || !Number.isFinite(status)) return;
    acks.set(id, Math.max(acks.get(id) ?? 0, status));
    if (acks.size > RASTRO_DE_ACKS) acks.delete(acks.keys().next().value);
    if (status >= 2) esperandoAck.get(id)?.();
  }
  const confirmou = (id) => (acks.get(id) ?? 0) >= 2 ? Promise.resolve(true) : new Promise((ok) => {
    const t = setTimeout(() => { esperandoAck.delete(id); ok(false); }, esperaAckMs);
    t.unref?.();
    esperandoAck.set(id, () => { clearTimeout(t); esperandoAck.delete(id); ok(true); });
  });

  // ---------- leituras ----------
  async function conversaDoLead(agente, lead) {
    const { rows: [c] } = await banco.consultar("select id, jid from prospeccao_conversas where agente = $1 and lead = $2 order by id limit 1", [agente, lead]);
    if (!c) return null;
    const { rows: [m] } = await banco.consultar(
      `select (select max(ts)::float8 from prospeccao_mensagens where conversa = $1 and not de_mim) as ultima_dela,
              (select not de_mim from prospeccao_mensagens where conversa = $1 order by ts desc, id desc limit 1) as pendente`, [c.id]);
    const { rows: recusas } = await banco.consultar(
      "select estado, motivo from prospeccao_envios where lead = $1 and tipo = 'resposta' and estado <> 'na-fila' order by id desc limit 3", [lead]);
    let seguidas = 0;
    for (const r of recusas) { if (r.estado === "recusado" && r.motivo?.startsWith("ela-escreveu")) seguidas += 1; else break; }
    return {
      id: Number(c.id), jid: c.jid,
      info: { pendente: m.pendente === true, ultimaDelaTs: m.ultima_dela, ultimaNossa: await ultimaNossa(banco, c.id), recusasSeguidas: seguidas },
    };
  }

  async function enviosDoCanal(agente, canal) {
    const { rows } = await banco.consultar(
      `select data::text as data, tipo, enviado_em as em from prospeccao_envios
       where agente = $1 and canal = $2 and estado in ('enviado', 'enviando') and data is not null order by data, id`, [agente, canal]);
    return rows.map((r) => ({ data: r.data, tipo: r.tipo, em: r.em }));
  }

  async function ultimoFrioEm(agente, canal) {
    const { rows: [r] } = await banco.consultar(
      "select greatest(max(abordada_em), max(lembrete_em), max(follow_up_em)) as em from prospeccao_leads where agente = $1 and canal = $2", [agente, canal]);
    return r.em;
  }

  async function texto(agente, envio, { lead, nicho, listas, controle }) {
    if (envio.texto) return { texto: envio.texto, variacao: envio.variacao ?? null };
    const chave = envio.modelo ?? envio.tipo;
    const modelo = (await lerTexto(banco, agente, chave))?.texto ?? modeloPadrao(chave);
    return render({ chave, modelo, lead, nicho, listas, rodizio: controle.rodizio, agora: agoraData() });
  }

  const guardarRodizio = (agente, envio, variacao) => (envio.modelo && variacao !== null && variacao !== undefined
    ? mudarControle(banco, agente, (c) => ({ ...c, rodizio: { ...c.rodizio, [envio.modelo]: variacao } })) : null);

  // ---------- desfechos ----------
  async function recusar(agente, envio, lead, motivo) {
    await banco.consultar("update prospeccao_envios set estado = 'recusado', motivo = $2 where id = $1 and estado in ('na-fila', 'enviando')", [envio.id, motivo.slice(0, 300)]);
    // O Trabalho do chat mostra a recusa; "ela escreveu de novo" não é falha (a rodada seguinte responde) e fica de fora.
    if (!motivo.startsWith("ela-escreveu")) {
      await registrarEvento(banco, { agente, lead: lead?.id ?? null, tipo: "recusado", dados: { tipo: envio.tipo, motivo: motivo.slice(0, 160) } }).catch(() => {});
    }
    if (FRIOS.includes(envio.tipo) && lead && lead.etapa !== "perdido" && !lead.assumida) {
      await avisar(banco, { agente, lead: lead.id, tipo: "nao-enviado", agora: agoraData() });
    }
    // "Ela escreveu de novo": a resposta já não vale; o lead volta ao despertador e a próxima rodada lê tudo de novo.
    if (envio.tipo === "resposta" && lead && motivo.startsWith("ela-escreveu")) {
      if (await chegouNoBanco(banco, { agente, lead: lead.id, agora: agora() })) despertar(agente);
    }
    return "recusado";
  }

  // Texto de resposta ou segunda com PIX ou dados de pagamento (a tool barra antes; aqui pega o que foi posto à mão ou aprovado no ensaio):
  // nada sai, o lead vai para "Esperando você" e o dono é avisado (sino e Telegram, só com o nome limpo).
  async function barrado(agente, envio, lead) {
    const resultado = await recusar(agente, envio, lead, "pix");
    if (lead.etapa === "perdido" || lead.assumida) return resultado;
    if (!lead.aguardandoDono) await mudarLead(banco, lead.id, (l) => { esperarDono(l, "interesse", agora(), "pagamento"); });
    await cancelarDoLead(banco, lead.id, "passou ao dono");
    await respondidaNoBanco(banco, { agente, lead: lead.id, ts: envio.ateMensagem ?? Infinity });
    const { novo } = await avisar(banco, { agente, lead: lead.id, tipo: "esperando", agora: agoraData() });
    const dono = novo ? await Promise.resolve(donoDe(agente)).catch(() => null) : null;
    if (dono) {
      const nome = nomeSeguro(lead, await lerListas(banco, agente)) ?? "O lead";
      await Promise.resolve(telegram({ agente, dono, texto: `${nome} quer falar de pagamento. Está esperando você.`, link: `${base}/prospeccao?agente=${encodeURIComponent(agente)}&lead=${lead.id}` })).catch(() => {});
    }
    return resultado;
  }

  async function esperar(envio, ate) {
    await marcarEnvio(banco, envio.id, { ate });
    return "espera";
  }

  // Resposta agendada: acorda o agente na hora dela (sem isso, sairia no tique seguinte, até 15 s depois).
  function acordarEm(agente, ate) {
    if (parando) return;
    const cancelar = agendar(() => { despertadores.delete(cancelar); acordar(agente); }, Math.max(0, ate.getTime() - agora()));
    despertadores.add(cancelar);
  }

  async function ensaiar(agente, envio, { lead, listas, texto: t, variacao }) {
    const feito = await banco.transacao(async (q) => {
      const tx = { consultar: q };
      const { rowCount } = await tx.consultar("update prospeccao_envios set estado = 'ensaio', texto = $2, variacao = $3 where id = $1 and estado = 'na-fila'", [envio.id, t, variacao ?? null]);
      if (!rowCount) return false;
      const pendencia = await criarPendencia(tx, {
        agente, tipo: "envio", rodada: envio.rodada,
        dados: { envio: envio.id, tipo: envio.tipo, texto: t, imagem: envio.imagem, lead: lead.id, nomeExibicao: nomeSeguro(lead, listas) },
      });
      await tx.consultar("update prospeccao_envios set pendencia = $2 where id = $1", [envio.id, pendencia]);
      return true;
    });
    if (feito) await guardarRodizio(agente, envio, variacao);
    return feito ? "ensaio" : "vazio";
  }

  async function enviar(agente, envio, ctx) {
    const { lead, sessao, conversa, nicho, texto: t, variacao, esperarMin, digitarMs = 0 } = ctx;
    const hoje = dataLocal(agoraData());
    let bytes;
    if (envio.imagem) {
      try { const pasta = pastaDePrints(agente);
        // `lead.print` guarda só o nome dentro de prints/ (ex.: 7.png); o caminho completo continua valendo.
        bytes = readFileSync(soEmPrints(isAbsolute(envio.imagem) ? envio.imagem : join(pasta, envio.imagem), { pasta })); } catch { return recusar(agente, envio, lead, "imagem fora da pasta de prints ou ilegível"); }
    }
    // Pega o envio: dali em diante só este tique mexe nele (o cancelamento do lead só alcança `na-fila`).
    const { rowCount } = await banco.consultar(
      "update prospeccao_envios set estado = 'enviando', texto = $2, variacao = $3, data = $4, enviado_em = $5 where id = $1 and estado = 'na-fila'",
      [envio.id, t, variacao ?? null, hoje, agoraData()]);
    if (!rowCount) return "vazio";
    ocupados.add(lead.id);
    try {
      let jid = conversa?.jid;
      if (!jid) {
        if (!lead.telefone) return await recusar(agente, envio, lead, "lead sem telefone");
        try { jid = await sessao.existe(lead.telefone); } catch (e) {
          if (e?.status === 503) { await marcarEnvio(banco, envio.id, { estado: "na-fila", ate: new Date(agora() + ESPERA_SEM_CONEXAO_MS) }); return "espera"; }
          return await recusar(agente, envio, lead, "não consegui consultar o número");
        }
        if (!jid) return await recusar(agente, envio, lead, "sem WhatsApp");
      }
      // A última conferência antes de mandar: ela pode ter pedido para parar enquanto o número era consultado.
      const atual = await lerLead(banco, lead.id);
      if (!atual || atual.etapa === "perdido" || atual.assumida) return await recusar(agente, envio, atual ?? lead, atual?.assumida ? "o dono assumiu" : "pediu para parar");
      // O controle também pode ter mudado desde o tique: envio desligado volta a ensaio; pausa segura o que é frio.
      const controleAgora = await lerControle(banco, agente);
      const cfg = configDe(agente);
      const devolver = (ate) => marcarEnvio(banco, envio.id, { estado: "na-fila", ate }).then(() => "espera");
      if (!cfg || destino({ liberado, controle: controleAgora, ensaio: cfg.ensaio, envio: { tipo: envio.tipo, aprovado: envio.aprovado }, lead: atual, agora: agoraData() }) === "ensaio") return await devolver(null);
      if (controleAgora.pausado && FRIOS.includes(envio.tipo)) return await devolver(new Date(agora() + ESPERA_SEM_CONEXAO_MS));
      // O dono pode ter pausado o nicho desde o tique: o frio volta para a fila, parado até o nicho voltar.
      if (FRIOS.includes(envio.tipo) && atual.nicho && (await nichosParados(banco, agente)).has(atual.nicho)) return await devolver(null);
      guardaDe(agente)?.esquecerLeads?.();
      // "digitando…" nos últimos segundos da espera; falhar aqui não segura a resposta.
      const digitando = digitarMs > 0 && typeof sessao.digitando === "function";
      if (digitando) {
        await Promise.resolve(sessao.digitando(jid, true)).catch(() => {});
        await dormir(digitarMs);
      }
      let saiu;
      try {
        saiu = await sessao.enviar({ conversa: jid, texto: t, imagem: bytes });
      } catch (e) {
        if (digitando) await Promise.resolve(sessao.digitando(jid, false)).catch(() => {});
        if (e?.status === 503) { await marcarEnvio(banco, envio.id, { estado: "na-fila", ate: new Date(agora() + ESPERA_SEM_CONEXAO_MS) }); return "espera"; }
        return await recusar(agente, envio, lead, "o envio falhou");
      }
      // Daqui para a frente a mensagem saiu: nada abaixo desfaz nem reenvia. O que falhar fica para `recuperar`.
      let motivo = null;
      try {
        await sessao.assentar();
        if (saiu?.id) {
          const { rows: [c] } = await banco.consultar("select id from prospeccao_conversas where agente = $1 and jid = $2", [agente, saiu.jid ?? jid]);
          const id = c?.id ?? conversa?.id;
          if (id) await anotarEnvio(banco, { conversa: id, msgId: saiu.id, papel: envio.tipo, rodada: envio.rodada });
        }
      } catch { motivo = "sem o rastro do envio na conversa"; }
      let registro = null;
      try { await mudarLead(banco, lead.id, (l) => { registro = registrar(l, envio.tipo, t, agoraData(), { temLink: Boolean(nicho?.link) }); }); } catch (e) { motivo = `registro: ${e.code ?? "falhou"}`; }
      await marcarEnvio(banco, envio.id, { estado: "enviado", data: registro?.data ?? hoje, enviadoEm: agoraData(), msgId: saiu?.id ?? null, confirmado: false, motivo });
      await guardarRodizio(agente, envio, variacao);
      if (FRIOS.includes(envio.tipo)) proximoFrio.set(agente, agora() + esperarMin * 60_000);
      if (saiu?.id) {
        const p = confirmou(saiu.id).then((ok) => (ok ? marcarEnvio(banco, envio.id, { confirmado: true }) : null)).catch(() => {}).finally(() => pendentes.delete(p));
        pendentes.add(p);
      }
      return "enviado";
    } finally {
      ocupados.delete(lead.id);
      // Quem escreveu durante o envio é conferida agora, com o rastro do envio já gravado.
      if (reconferir.delete(lead.id)) await Promise.resolve(conferirDe({ agente, lead: lead.id })).catch(() => {});
    }
  }

  // ---------- um tique ----------
  async function uma(agente) {
    const sessao = await sessaoDe(agente);
    if (!sessao || sessao.estado().estado !== "ligada") return { resultado: "sem-sessao" };
    const controle = await lerControle(banco, agente);
    const envio = await proximoNaFila(banco, agente, { soRespostas: controle.pausado, agora: agoraData() });
    if (!envio) return { resultado: "vazio" };
    const rapido = RESPOSTAS.includes(envio.tipo);
    const lead = envio.lead === null ? null : await lerLead(banco, envio.lead);
    if (!lead || lead.agente !== agente) return { resultado: await recusar(agente, envio, null, "o lead não existe mais"), rapido };
    const cfg = configDe(agente);
    // Agente tirado do registro com algo ainda na fila: nada a fazer, e o tique não cai.
    if (!cfg) return { resultado: "vazio" };
    const [nicho, listas, conversa] = await Promise.all([lead.nicho ? lerNicho(banco, agente, lead.nicho) : null, lerListas(banco, agente), conversaDoLead(agente, lead.id)]);
    let t, decisao;
    try {
      t = await texto(agente, envio, { lead, nicho, listas, controle });
      if (rapido && barrarTexto(t.texto)) return { resultado: await barrado(agente, envio, lead), rapido };
      const espera = FRIOS.includes(envio.tipo) ? proximoFrio.get(agente) : undefined;
      if (espera > agora()) return { resultado: await esperar(envio, new Date(espera)) };
      decisao = liberar({
        envio: { tipo: envio.tipo, texto: t.texto, rodada: envio.rodada, ateMensagem: envio.ateMensagem, aprovado: envio.aprovado }, lead, conversa: conversa?.info ?? {},
        envios: await enviosDoCanal(agente, envio.canal), ritmo: cfg.ritmo, canal: envio.canal, agora: agoraData(), ultimoFrioEm: await ultimoFrioEm(agente, envio.canal),
        temLink: Boolean(nicho?.link), dias: cfg.dias, sortear,
      });
    } catch (e) {
      if (!ehFalha(e)) throw e;
      // Quem já recebeu algo nosso ou escreveu e ficou sem resposta não perde o lembrete nem o follow-up: espera.
      if ((e.code === "ja-enviada" || e.code === "pendente") && (envio.tipo === "lembrete" || envio.tipo === "follow-up")) {
        return { resultado: await esperar(envio, new Date(agora() + ESPERA_DE_RECUSA_MS)) };
      }
      return { resultado: await recusar(agente, envio, lead, `${e.code}: ${e.message}`), rapido };
    }
    if (decisao.espera) {
      // Fora do horário ou teto do dia: a fila parou. Um evento por motivo e hora de volta, não um por envio.
      if (decisao.espera === "horario" || decisao.espera === "teto") {
        await registrarEvento(banco, { agente, tipo: "parado", dados: { motivo: decisao.espera, ate: decisao.ate.toISOString() }, unico: ["motivo", "ate"] }).catch(() => {});
      }
      return { resultado: await esperar(envio, decisao.ate), rapido };
    }
    const ctx = { lead, sessao, conversa, nicho, listas, texto: t.texto, variacao: t.variacao, esperarMin: decisao.esperarMin };
    const para = destino({ liberado, controle, ensaio: cfg.ensaio, envio: { tipo: envio.tipo, aprovado: envio.aprovado }, lead, agora: agoraData() });
    // Resposta que sai de verdade espera como gente; a que vai a ensaio não (o dono aprova depois, e aí já passou).
    if (para === "enviar" && rapido) {
      const quando = quandoResponder({ base: envio.ateMensagem ?? conversa?.info?.ultimaDelaTs, agora: agoraData(), ritmo: cfg.ritmo, canal: envio.canal,
        texto: t.texto, jaAgendada: envio.ate != null, sortear });
      if (quando.ate) {
        await esperar(envio, quando.ate);
        acordarEm(agente, quando.ate);
        // `rapido`: o laço do acordar segue com o resto da fila; esta fica de fora até o `ate`.
        return { resultado: "agendado", rapido: true };
      }
      ctx.digitarMs = quando.digitarMs;
    }
    const resultado = para === "ensaio" ? await ensaiar(agente, envio, ctx) : await enviar(agente, envio, ctx);
    return { resultado, rapido: rapido && resultado !== "espera" && resultado !== "vazio" };
  }

  // ---------- trava por agente ----------
  async function tique(agente) {
    if (parando) return "parado";
    if (emCurso.has(agente)) return "ocupado";
    const p = uma(agente);
    emCurso.set(agente, p.catch(() => {}));
    try { return (await p).resultado; } finally {
      emCurso.delete(agente);
      if (repetir.has(agente)) acordar(agente);
    }
  }

  /** Roda já, sem esperar o relógio. Se o agente está ocupado, roda de novo ao terminar; resposta atrás de resposta segue direto. */
  function acordar(agente) {
    if (parando) return Promise.resolve();
    repetir.add(agente);
    if (emCurso.has(agente)) return emCurso.get(agente);
    const p = (async () => {
      try {
        while (!parando && repetir.delete(agente)) {
          let r;
          do { r = await uma(agente); } while (r.rapido && !parando);
        }
      } catch { /* o próximo tique tenta de novo */ } finally { emCurso.delete(agente); }
    })();
    emCurso.set(agente, p);
    return p;
  }

  /** Na subida: o que ficou `enviando` já saiu ou não, e não dá para saber. Vira `enviado` sem confirmação; nunca reenvia. */
  async function recuperar() {
    const { rows } = await banco.consultar(
      `update prospeccao_envios set estado = 'enviado', confirmado = false where estado = 'enviando'
       returning id, agente, lead, tipo, texto, nicho, enviado_em`);
    for (const r of rows) {
      if (r.lead === null || !r.texto) continue;
      try {
        const nicho = r.nicho ? await lerNicho(banco, r.agente, r.nicho) : null;
        await mudarLead(banco, Number(r.lead), (l) => { registrar(l, r.tipo, r.texto, new Date(r.enviado_em ?? agora()), { temLink: Boolean(nicho?.link) }); });
      } catch { /* a etapa mudou no meio: o envio fica como enviado, sem registro no lead */ }
    }
    return rows.length;
  }

  /** Não pega envio novo e espera o que está em curso (até 25 s). */
  async function parar() {
    parando = true;
    for (const cancelar of despertadores) cancelar();
    despertadores.clear();
    let t;
    const limite = new Promise((ok) => { t = setTimeout(ok, PARAR_ATE_MS); t.unref?.(); });
    // Repete: o ack de um envio que termina agora entra em `pendentes` só depois do `parar`.
    const vazio = async () => { while (emCurso.size || pendentes.size) await Promise.allSettled([...emCurso.values(), ...pendentes]); };
    await Promise.race([vazio(), limite]);
    clearTimeout(t);
  }

  return { tique, acordar, recuperar, parar, aoAck };
}
