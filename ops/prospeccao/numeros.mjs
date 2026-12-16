// Os números da prospecção por nicho, para o dono decidir onde focar: abordados, quem respondeu e quem conversou de
// verdade, até onde cada lead chegou, perdas, tempo até a 1ª resposta e envios. Só lê. Sai só número e rótulo fixo:
// nada de nome, telefone ou texto de mensagem.
//
// "Chegou à etapa" é "chegou alguma vez". O histórico de etapas (prospeccao_eventos, tipo 'etapa') só existe desde
// 16/12/2026; antes disso a etapa passada é inferida da etapa atual e das marcas de hora do lead:
// - abordado: abordada_em, etapa atual depois da fila, envio que saiu ou mensagem dela (perdido sem nada disso não conta);
// - respondeu: resposta_de, ultima_dela_em, mensagem dela depois da abertura, print enviado (a 2ª mensagem só sai
//   depois de resposta dela) ou etapa de conversa (respondeu, viu-exemplo, negociando, call, cliente);
// - conversou (a taxa): quase toda empresa tem resposta automática no WhatsApp, e ela dispara uma vez, na 1ª mensagem.
//   Conversou quem escreveu depois da nossa segunda mensagem (a 1ª nossa depois da 1ª dela: resposta, segunda, prévia
//   ou follow-up; abertura e lembrete não contam). As mensagens dela a até 60 s uma da outra são uma rajada só, e a 1ª
//   rajada nunca conta como "depois". Também conversou: resposta_de 'gente' (o agente julgou), quem chegou a negociando
//   ou além e quem foi passado ao dono. resposta_de 'automatica' só conversou se escreveu depois da nossa segunda.
//   Quem respondeu e não conversou: "automaticas" se marcada automática, senão "soUmaVez" (inclui lead antigo sem
//   histórico de mensagens, que não dá para provar);
// - viu-print: print_em ou a etapa; viu-exemplo: exemplo_em, prévia enviada, follow-up (só sai para viu-exemplo) ou a etapa;
// - negociando: a etapa negociando ou uma depois dela (call, entrada-paga, entregue); fechados: entrada-paga ou entregue;
// - passados ao dono: aguardando_dono agora ou um aviso 'esperando' do lead;
// - perdido só a etapa atual (é final): quem se perdeu numa etapa intermediária antes de 16/12 só conta nas marcas de hora.
import { erro } from "../comum/util.mjs";
import { listarNichos } from "./nichos.mjs";

const DIA_MS = 24 * 60 * 60 * 1000;
const CONVERSA = ["respondeu", "viu-exemplo", "negociando", "call", "entrada-paga", "entregue"];
const NEGOCIANDO_OU_ALEM = ["negociando", "call", "entrada-paga", "entregue"];
const FECHADO = ["entrada-paga", "entregue"];
const MOTIVOS_DA_PASSAGEM = ["fechar", "proposta", "call", "pagamento", "duvida", "irritado"];
const MAX_CHAVES = 12;
export const NOTA = "Etapas anteriores a 16/12 inferidas das marcas de hora do lead; taxas em % dos abordados. A taxa conta só quem conversou (escreveu depois da nossa segunda mensagem); resposta automática e quem só respondeu uma vez ficam fora. taxaQualquerResposta conta toda resposta.";

/** "tudo" | "7d" | "30d" | "AAAA-MM-DD" → Date ou null (tudo). */
export function lerDesde(desde, agora) {
  if (desde === undefined || desde === null || desde === "" || desde === "tudo") return null;
  if (typeof desde !== "string") throw erro(400, "desde: use tudo, 7d, 30d ou uma data AAAA-MM-DD.");
  const dias = /^(\d{1,4})d$/.exec(desde);
  if (dias) return new Date(agora - Number(dias[1]) * DIA_MS);
  if (/^\d{4}-\d{2}-\d{2}/.test(desde)) {
    const d = new Date(desde.length === 10 ? `${desde}T00:00:00-03:00` : desde);
    if (!Number.isNaN(d.getTime())) return d;
  }
  throw erro(400, "desde: use tudo, 7d, 30d ou uma data AAAA-MM-DD.");
}

const pct = (parte, todo) => (todo ? Math.round((parte / todo) * 1000) / 10 : null);
const mediana = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
};
const rotulo = (v) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 40) || "sem motivo";
const topo = (mapa, n = 3) => [...mapa].sort((a, b) => b[1] - a[1]).slice(0, n).map(([motivo, vezes]) => ({ motivo, vezes }));
const somar = (mapa, chave) => mapa.set(chave, (mapa.get(chave) ?? 0) + 1);
const ms = (d) => (d == null ? null : new Date(d).getTime());
const RAJADA_MS = 60 * 1000;
const NOSSA_SEGUNDA = ["resposta", "segunda", "previa", "follow-up"];

/** Ela escreveu depois da nossa segunda mensagem? dela/nossas: ts em ms, depois da abertura. */
export function escreveuDepoisDaSegunda(dela, nossas) {
  if (!dela.length) return false;
  const ts = [...dela].sort((a, b) => a - b);
  let fimRajada = ts[0];
  for (const t of ts.slice(1)) {
    if (t - fimRajada > RAJADA_MS) break;
    fimRajada = t;
  }
  const segunda = nossas.filter((t) => t > ts[0]).sort((a, b) => a - b)[0];
  if (segunda == null) return false;
  const corte = Math.max(segunda, fimRajada);
  return ts.some((t) => t > corte);
}

/** O que um lead viveu, inferido (ver o topo do arquivo). */
function percurso(l, { eventos, primeira, passou, enviosDoLead, dela = [], nossas = [] }) {
  const foi = (etapas) => etapas.includes(l.etapa) || etapas.some((e) => eventos?.has(e));
  const tipos = enviosDoLead ?? new Set();
  // Lead antigo perdido sem abordada_em, mas com mensagem dela ou envio que saiu, foi abordado.
  const abordado = l.abordada_em != null || (l.etapa !== "fila" && l.etapa !== "perdido") || Boolean(eventos?.has("abordada"))
    || tipos.size > 0 || l.ultima_dela_em != null || primeira != null;
  const conversa = foi(CONVERSA);
  const negociando = foi(NEGOCIANDO_OU_ALEM);
  const viuPrint = l.print_em != null || foi(["viu-print"]) || tipos.has("segunda");
  const respondeu = abordado && (l.resposta_de != null || l.ultima_dela_em != null || primeira != null || viuPrint || conversa);
  const passouAoDono = l.aguardando_dono != null || passou;
  let quem = null;
  if (respondeu) {
    if (negociando || passouAoDono || l.resposta_de === "gente" || escreveuDepoisDaSegunda(dela, nossas)) quem = "conversaram";
    else if (l.resposta_de === "automatica") quem = "automaticas";
    else quem = "soUmaVez";
  }
  return {
    abordado, respondeu, quem, viuPrint,
    viuExemplo: l.exemplo_em != null || l.previa_enviada != null || l.follow_up_em != null || foi(["viu-exemplo"]) || tipos.has("follow-up"),
    negociando, call: foi(["call", ...FECHADO]), fechado: foi(FECHADO),
    passou: passouAoDono,
    lembrete: l.lembrete_em != null || tipos.has("lembrete"),
    perdido: l.etapa === "perdido",
    minutos: quem === "conversaram" && primeira != null && l.abordada_em != null ? (primeira - ms(l.abordada_em)) / 60000 : null,
  };
}

function blocoVazio() {
  return {
    aindaNaFila: 0, abordados: 0,
    respostas: { qualquer: 0, automaticas: 0, soUmaVez: 0, conversaram: 0 }, taxaResposta: null, taxaQualquerResposta: null,
    semResposta: 0, viuPrint: 0, viuExemplo: 0, negociando: 0, call: 0, passadosAoDono: 0, fechados: 0,
    perdidos: 0, descartadosNaFila: 0, medianaPrimeiraRespostaMin: null,
    envios: { enviados: {}, recusados: 0, naFila: 0 },
    _minutos: [], _perdas: new Map(), _passagens: new Map(), _recusas: new Map(),
  };
}

function contarLead(b, l, p, desde) {
  if (l.etapa === "fila") b.aindaNaFila++;
  const naJanela = !desde || (l.abordada_em != null && ms(l.abordada_em) >= desde.getTime());
  if (!p.abordado) {
    if (p.perdido && (!desde || ms(l.criado) >= desde.getTime())) b.descartadosNaFila++;
    return;
  }
  if (!naJanela) return;
  b.abordados++;
  if (p.respondeu) { b.respostas.qualquer++; b.respostas[p.quem]++; }
  else if (p.lembrete) b.semResposta++;
  for (const k of ["viuPrint", "viuExemplo", "negociando", "call"]) if (p[k]) b[k]++;
  if (p.fechado) b.fechados++;
  if (p.passou) {
    b.passadosAoDono++;
    const motivo = l.aguardando_dono?.motivo;
    somar(b._passagens, MOTIVOS_DA_PASSAGEM.includes(motivo) ? motivo : "outro");
  }
  if (p.perdido) { b.perdidos++; somar(b._perdas, rotulo(l.motivo_perda)); }
  if (p.minutos != null && p.minutos >= 0) b._minutos.push(p.minutos);
}

function contarEnvio(b, e, desde) {
  if (e.estado === "na-fila") { b.envios.naFila++; return; }
  if (desde && ms(e.quando) < desde.getTime()) return;
  if (e.estado === "enviado" || e.estado === "enviando") b.envios.enviados[e.tipo] = (b.envios.enviados[e.tipo] ?? 0) + 1;
  else if (e.estado === "recusado") { b.envios.recusados++; somar(b._recusas, rotulo(String(e.motivo ?? "").split(/[:(]/)[0])); }
}

function fechar(b) {
  const { _minutos, _perdas, _passagens, _recusas, ...fora } = b;
  fora.taxaResposta = pct(b.respostas.conversaram, b.abordados);
  fora.taxaQualquerResposta = pct(b.respostas.qualquer, b.abordados);
  fora.medianaPrimeiraRespostaMin = mediana(_minutos);
  fora.passadosAoDono = { total: b.passadosAoDono, motivos: topo(_passagens) };
  fora.perdidos = { total: b.perdidos, motivos: topo(_perdas) };
  if (fora.envios.recusados) fora.envios.motivosRecusa = topo(_recusas);
  return fora;
}

/**
 * @param {{ consultar: Function }} banco
 * @param {{ agente: string, nicho?: string, desde?: string, por?: "cidade"|"grupo", agora?: number }} opcoes
 */
export async function numerosDoAgente(banco, { agente, nicho, desde: desdeTexto, por, agora = Date.now() }) {
  if (nicho !== undefined && nicho !== null && (typeof nicho !== "string" || !nicho)) throw erro(400, "nicho: o slug do nicho.");
  if (por !== undefined && por !== null && por !== "cidade" && por !== "grupo") throw erro(400, "por: cidade ou grupo.");
  const desde = lerDesde(desdeTexto, agora);
  const soNicho = nicho || null;
  const [leads, mensagens, eventos, avisos, envios, nichos] = await Promise.all([
    banco.consultar(
      `select id, nicho, cidade, grupo, etapa, resposta_de, abordada_em, lembrete_em, follow_up_em, exemplo_em, print_em,
              ultima_dela_em, aguardando_dono, motivo_perda, previa->>'enviadaEm' as previa_enviada, criado
       from prospeccao_leads where agente = $1 and ($2::text is null or nicho = $2)`, [agente, soNicho]),
    // As mensagens depois da abertura (ts em ms), sem texto. As nossas que saíram como abertura ou lembrete não contam
    // como "nossa segunda".
    banco.consultar(
      `select c.lead, m.de_mim, m.ts from prospeccao_mensagens m
       join prospeccao_conversas c on c.id = m.conversa join prospeccao_leads l on l.id = c.lead
       where l.agente = $1 and ($2::text is null or l.nicho = $2)
         and (l.abordada_em is null or m.ts > extract(epoch from l.abordada_em) * 1000)
         and not (m.de_mim and exists (select 1 from prospeccao_envios e
                  where e.lead = c.lead and e.msg_id = m.msg_id and e.tipo in ('abertura', 'lembrete')))`, [agente, soNicho]),
    banco.consultar(
      "select lead, array_agg(distinct dados->>'para') as para from prospeccao_eventos where agente = $1 and tipo = 'etapa' and lead is not null group by lead",
      [agente]),
    banco.consultar("select distinct lead from prospeccao_avisos where agente = $1 and tipo = 'esperando' and lead is not null", [agente]),
    banco.consultar(
      `select e.lead, coalesce(l.nicho, e.nicho) as nicho, l.cidade, l.grupo, e.tipo, e.estado, e.motivo,
              coalesce(e.enviado_em, e.criado) as quando
       from prospeccao_envios e left join prospeccao_leads l on l.id = e.lead
       where e.agente = $1 and ($2::text is null or coalesce(l.nicho, e.nicho) = $2)`, [agente, soNicho]),
    listarNichos(banco, agente),
  ]);

  const delaDe = new Map();
  const nossasDe = new Map();
  const empilhar = (mapa, id, t) => { if (!mapa.has(id)) mapa.set(id, []); mapa.get(id).push(t); };
  for (const r of mensagens.rows) empilhar(r.de_mim ? nossasDe : delaDe, Number(r.lead), Number(r.ts));
  const eventosDe = new Map(eventos.rows.map((r) => [Number(r.lead), new Set(r.para)]));
  const passouDe = new Set(avisos.rows.map((r) => Number(r.lead)));
  const tiposDe = new Map();
  for (const e of envios.rows) {
    if (e.lead == null || !["enviado", "enviando"].includes(e.estado)) continue;
    const id = Number(e.lead);
    if (!tiposDe.has(id)) tiposDe.set(id, new Set());
    tiposDe.get(id).add(e.tipo);
    if (NOSSA_SEGUNDA.includes(e.tipo) && e.quando != null) empilhar(nossasDe, id, ms(e.quando));
  }

  const estadoDe = new Map(nichos.map((n) => [n.slug, n.estado]));
  if (soNicho && !estadoDe.has(soNicho) && !leads.rows.length) throw erro(404, "nicho não encontrado");
  const blocos = new Map();
  const slugs = soNicho ? [soNicho] : [...estadoDe.keys()];
  for (const s of slugs) blocos.set(s, { geral: blocoVazio(), partes: new Map() });
  const doNicho = (slug) => {
    const s = slug ?? "sem-nicho";
    if (!blocos.has(s)) blocos.set(s, { geral: blocoVazio(), partes: new Map() });
    return blocos.get(s);
  };
  const parteDe = (alvo, linha) => {
    if (!por) return null;
    const chave = String(linha[por] ?? "").trim().slice(0, 40) || `sem ${por}`;
    if (!alvo.partes.has(chave)) alvo.partes.set(chave, blocoVazio());
    return alvo.partes.get(chave);
  };

  for (const l of leads.rows) {
    const id = Number(l.id);
    const dela = delaDe.get(id) ?? [];
    const primeira = dela.length ? Math.min(...dela) : null;
    const p = percurso(l, { eventos: eventosDe.get(id), primeira, passou: passouDe.has(id), enviosDoLead: tiposDe.get(id), dela, nossas: nossasDe.get(id) ?? [] });
    const alvo = doNicho(l.nicho);
    contarLead(alvo.geral, l, p, desde);
    const parte = parteDe(alvo, l);
    if (parte) contarLead(parte, l, p, desde);
  }
  for (const e of envios.rows) {
    const alvo = doNicho(e.nicho);
    contarEnvio(alvo.geral, e, desde);
    const parte = parteDe(alvo, e);
    if (parte) contarEnvio(parte, e, desde);
  }

  const saida = [...blocos].map(([slug, { geral, partes }]) => {
    const bloco = { nicho: slug, estado: estadoDe.get(slug) ?? "sem cadastro", ...fechar(geral) };
    if (por) {
      const ordem = [...partes].sort((a, b) => b[1].abordados - a[1].abordados || b[1].aindaNaFila - a[1].aindaNaFila);
      bloco.por = { [por]: Object.fromEntries(ordem.slice(0, MAX_CHAVES).map(([k, b]) => [k, fechar(b)])) };
      if (ordem.length > MAX_CHAVES) bloco.por.omitidas = ordem.length - MAX_CHAVES;
    }
    return bloco;
  });
  return { desde: desde ? desde.toISOString().slice(0, 10) : "tudo", nota: NOTA, nichos: saida };
}
