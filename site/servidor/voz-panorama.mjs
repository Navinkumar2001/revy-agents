// Panorama da conversa por voz. Ao abrir a chamada o servidor começa a buscar o que a pessoa costuma perguntar
// (projetos, agenda, e-mail) e o navegador entrega cada camada ao Gemini assim que ela chega.
// A voz responde dali na hora e só consulta o agente completo para detalhe.
//
// Cada fonte devolve `{ fonte, texto }` curto e legível por voz. Falha, demora ou falta de conexão nunca derrubam
// a chamada: a camada some (sem conexão) ou vira uma linha "indisponível agora" (erro, tempo).
// Acesso: projeto restrito/privado só entra para quem pode ver (podeVer); Composio só para dono.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FILTROS, paraItem } from '../../ops/conexoes/fontes-coleta.mjs';
import { chamarComposio } from '../../ops/conexoes/composio.mjs';
import { criarLeituras } from '../../ops/conexoes/composio-mcp.mjs';
import { fatosDe } from '../../ops/empresa/fatos.mjs';
import { listarProjetos, podeVer } from '../../ops/empresa/projetos.mjs';
import { contasDoRegistro, contasPermitidas, podeUsar } from '../../ops/conexoes/composio-donas.mjs';
import { nomeDe } from './perfil.mjs';
import { ehObjeto as objeto } from '../../ops/comum/util.mjs';
import { fuso } from '../../ops/comum/fuso.mjs';

export const LIMITE_CAMADA = 5000;
export const LIMITE_TOTAL = 20000;
export const TEMPO_FONTE_MS = 8000;
const CONTROLES = new RegExp('[\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f\\u2028\\u2029]', 'g');
// Faltou conexão no app: a camada é pulada em silêncio (diferente de erro, que vira "indisponível").
export class SemConexao extends Error {}

const limpo = (s) => String(s ?? '').replace(CONTROLES, ' ').replace(/\s+/g, ' ').trim();
const corta = (s, n) => { const t = limpo(s); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };

// Corta no limite sem deixar uma linha pela metade quando dá para evitar.
export function limitar(texto, max) {
  const t = String(texto ?? '').trim();
  if (t.length <= max) return t;
  const corte = t.slice(0, max - 1), nl = corte.lastIndexOf('\n');
  return `${(nl > max * 0.5 ? corte.slice(0, nl) : corte).trimEnd()}…`;
}

const data = (iso, opcoes) => { const ms = Date.parse(iso); return Number.isNaN(ms) ? '' : new Intl.DateTimeFormat('pt-BR', { timeZone: fuso(), ...opcoes }).format(new Date(ms)); };
const diaCurto = (iso) => data(iso, { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');
const hora = (iso) => data(iso, { hour: '2-digit', minute: '2-digit' });
const dia = (iso) => data(iso, { day: '2-digit', month: '2-digit' });

// ---- leitura da Composio ----
// Sucesso: data.results[0].response.data. Falha: isError, com o motivo em data.results[0].error.
export function lerCamadaComposio(r) {
  const t = r?.structuredContent ?? r?.content?.find((c) => c.type === 'text')?.text;
  let j;
  try { j = typeof t === 'string' ? JSON.parse(t) : t; } catch { j = null; }
  const item = j?.data?.results?.[0];
  const motivo = String(item?.error ?? j?.error ?? '');
  if (/no active connection/i.test(motivo)) throw new SemConexao('sem conexão');
  if (r?.isError || !item?.response || item.response.successful === false) throw new Error('a Composio não leu esta fonte');
  const d = item.response.data ?? item.response.data_preview;
  if (!objeto(d) && !Array.isArray(d)) throw new Error('a Composio não leu esta fonte');
  return d;
}

// ---- formatadores (puros) ----
export function formatarAgenda(d) {
  const eventos = (Array.isArray(d?.items) ? d.items : []).filter((e) => objeto(e) && e.status !== 'cancelled');
  if (!eventos.length) return 'Nenhum compromisso nos próximos 7 dias.';
  return eventos.map((e) => {
    const ini = e.start?.dateTime ?? e.start?.date ?? '', fim = e.end?.dateTime ?? '';
    const quando = e.start?.dateTime ? `${diaCurto(ini)} ${hora(ini)}${fim ? `–${hora(fim)}` : ''}` : `${dia(ini + 'T12:00:00Z') || limpo(ini)} (dia todo)`;
    const gente = (Array.isArray(e.attendees) ? e.attendees : []).filter((a) => !a?.self).map((a) => limpo(a?.displayName || a?.email)).filter(Boolean).slice(0, 5);
    return `- ${quando}: ${corta(e.summary || 'sem título', 120)}${e.location ? `, em ${corta(e.location, 80)}` : ''}${gente.length ? ` (com ${gente.join(', ')})` : ''}`;
  }).join('\n');
}

export function formatarEmails(d) {
  const msgs = (Array.isArray(d?.messages) ? d.messages : []).filter(objeto);
  if (!msgs.length) return 'Nenhum e-mail novo nos últimos 3 dias.';
  return msgs.map((m) => {
    const i = paraItem(m);
    return `- ${i.data ? `${dia(`${i.data}T12:00:00Z`)} ` : ''}de ${corta(i.de, 60) || 'remetente desconhecido'}, assunto "${corta(i.titulo, 100)}": ${corta(i.texto, 300)}`;
  }).join('\n');
}

// Projetos que a pessoa vê, com o que está vivo no MEMORY.md de cada um: responsável, etapa, prazo, pendência.
const TIPOS_PANORAMA = ['responsável', 'etapa', 'prazo', 'pendência'];
export function formatarProjetos(projetos) {
  if (!projetos.length) return 'Nenhum projeto.';
  return projetos.map(({ nome, cliente, fatos }) => {
    const cab = `- ${corta(nome, 80)}${cliente ? ` (cliente ${corta(cliente, 60)})` : ''}`;
    const linhas = fatos.map((f) => `    ${f.tipo}${f.ate ? ` até ${dia(`${f.ate}T12:00:00Z`)}` : ''}: ${corta(f.texto, 160)}`);
    return [cab, ...linhas].join('\n');
  }).join('\n');
}

export function projetosVisiveis(raiz, pessoa) {
  return listarProjetos(raiz).filter((p) => podeVer(raiz, pessoa, `Projects/${p.slug}`)).map((p) => {
    let texto = '';
    try { texto = readFileSync(join(raiz, 'Projects', p.slug, 'MEMORY.md'), 'utf8'); } catch { /* projeto sem memória */ }
    const fatos = fatosDe(texto).filter((f) => TIPOS_PANORAMA.includes(f.tipo) && !f.substituido && !f.resolvido);
    // Etapa e responsável são únicos: o fato mais novo vale.
    const vistos = new Set();
    const vivos = [...fatos].sort((a, b) => (a.data < b.data ? 1 : -1)).filter((f) => (f.tipo === 'prazo' || f.tipo === 'pendência') || (vistos.has(f.tipo) ? false : vistos.add(f.tipo)));
    return { nome: p.nome || p.slug, cliente: p.cliente ?? '', fatos: vivos.slice(0, 8) };
  });
}

// ---- fontes ----
// Uma fonte é { id, nome, ler: async () => texto | null }. `ler` pode lançar SemConexao (camada some) ou qualquer erro
// (vira "indisponível"). O texto vazio some.
export function fontesDaPessoa({ raiz, pessoa, dono, agora = Date.now, chamar, env = process.env }) {
  // O nome vem do perfil (ou do slug): sem ele a voz chamava a pessoa por um nome inventado.
  const fontes = [
    { id: 'pessoa', nome: 'Com quem você fala', ler: async () => `Você está falando com ${nomeDe(raiz, pessoa)}.` },
    { id: 'projetos', nome: 'Projetos', ler: async () => formatarProjetos(projetosVisiveis(raiz, pessoa)) },
  ];
  if (!dono) return fontes;
  // Cada fonte lê todas as contas que este dono pode usar (as da empresa e as dele: ops/conexoes/composio-donas.mjs),
  // uma chamada por conta, em paralelo, com `account`. Com mais de uma conta, cada bloco leva o apelido.
  let composio;
  const clienteC = () => { composio ??= chamar ?? chamarComposio({ raiz }); if (!composio) throw new SemConexao("Composio não configurada"); return composio; };
  const contasDe = async (app) => {
    const registro = contasDoRegistro(raiz); // sem rede; antes da migração consulta a Composio
    return registro ? registro.filter((c) => c.toolkit === app && podeUsar(c, pessoa, dono)) : contasPermitidas(raiz, pessoa, app, { chamar: clienteC(), dono });
  };
  const porConta = async (tool, app, args, formatar) => {
    const c = clienteC(), contas = await contasDe(app);
    if (!contas.length) throw new SemConexao('nenhuma conta liberada');
    const partes = await Promise.allSettled(contas.map(async (k) => formatar(lerCamadaComposio(await criarLeituras({ tools: [tool], chamar: c, conta: k.id }).executar(tool, args)))));
    const ok = partes.flatMap((p, i) => (p.status === 'fulfilled' ? [{ texto: p.value, conta: contas[i] }] : []));
    if (!ok.length) throw partes.find((p) => !(p.reason instanceof SemConexao))?.reason ?? new SemConexao('sem conexão');
    return contas.length === 1 ? ok[0].texto : ok.map(({ texto, conta }) => `Conta "${limpo(conta.apelido)}":\n${texto}`).join('\n\n');
  };
  const agoraMs = agora();
  fontes.push(
    { id: 'agenda', nome: 'Agenda (próximos 7 dias)', ler: () => porConta('GOOGLECALENDAR_EVENTS_LIST', 'googlecalendar', { calendarId: 'primary', timeMin: new Date(agoraMs).toISOString(), timeMax: new Date(agoraMs + 7 * 86400e3).toISOString(), singleEvents: true, orderBy: 'startTime', maxResults: 30 }, formatarAgenda) },
    { id: 'email', nome: 'E-mails recentes', ler: () => porConta('GMAIL_FETCH_EMAILS', 'gmail', { query: `newer_than:3d ${FILTROS}`, max_results: 15, verbose: true, include_payload: false }, formatarEmails) },
  );
  return fontes;
}

// ---- execução ----
// Começa todas as fontes de uma vez. Devolve as camadas na ordem das fontes; `promessa` de cada uma nunca rejeita:
// resolve `{ fonte, texto }` ou `null` (nada a mostrar). O teto total vale na ordem de chegada.
export function iniciarPanorama({ fontes, tempoMs = TEMPO_FONTE_MS, limiteCamada = LIMITE_CAMADA, limiteTotal = LIMITE_TOTAL, registrar = (m) => console.error(m), agendar = setTimeout, desagendar = clearTimeout }) {
  let usado = 0;
  return fontes.map((f) => ({
    id: f.id,
    nome: f.nome,
    promessa: (async () => {
      let relogio;
      const limite = new Promise((_, no) => { relogio = agendar(() => no(new Error('tempo esgotado')), tempoMs); relogio?.unref?.(); });
      let texto;
      try { texto = await Promise.race([f.ler(), limite]); }
      catch (e) {
        if (e instanceof SemConexao) return null;
        registrar(`Painel: voz, a fonte ${f.id} não respondeu: ${e?.message ?? e}`);
        texto = `${f.nome} indisponível agora.`;
      } finally { desagendar(relogio); }
      texto = limitar(texto, Math.min(Math.max(limiteCamada, f.limite ?? 0), limiteTotal - usado));
      if (!texto || limiteTotal - usado <= 0) return null;
      usado += texto.length;
      return { fonte: f.nome, texto };
    })().catch(() => null),
  }));
}
