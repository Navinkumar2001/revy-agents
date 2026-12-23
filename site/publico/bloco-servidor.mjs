// O que a esteira diz entre os turnos do agente (as linhas de andamento de uma etapa, os avisos que ela resolveu sozinha, o
// resultado do QA e do Review) entra no bloco de trabalho do agente, como linha discreta do último grupo, em vez de ficar
// solto na conversa (pedido do dono em 19 dez 2026: "tudo dentro do pensamento do bonequinho"). Na conversa ficam só o que
// pede o dono: a pergunta, o aviso que só ele resolve, a PR pronta, o deploy e o "Li." que responde a ele.
// Só cálculo, sem `document`: conversa.js desenha. Vale para todo agente: nada aqui olha nome de agente.
import { tx } from './idioma.mjs';
import { fraseDosAchados, linhasDeAndamento } from './esteira-conversa.mjs';
import { linhaDeResultado, resultadoBom } from './bloco-trabalho.mjs';

const plural = (n, um, varios) => (n === 1 ? um : varios);
// Servidor antigo (sem a marca `etapa` nas linhas): as falas de etapa da esteira (ops/esteira/voz.mjs, LINHAS) pelo texto.
const DE_ETAPA = /^(Rodando os testes do que mudou|Testes passaram|Um teste falhou|Testando como um usuário|Revisando o código|Procurando falhas de segurança|O teste achou|A revisão achou|A conferência de segurança achou|A main mudou no mesmo lugar|Isto mexe em|Não consegui ver tudo o que mudou)\b/;
export const linhaDeEtapa = (l) => (typeof l?.etapa === 'boolean' && l.etapa ? true : DE_ETAPA.test(String(l?.texto ?? '')));
// Aviso sem a marca `interno` (servidor antigo) pede o dono: fica à vista.
export const avisoInterno = (a) => a?.interno === true;

// O resultado do QA: "Testes: 8 de 8 passaram" ou "Testes: 8 critérios, 1 falhou"; os critérios que falharam vêm primeiro.
export function resultadoDoQa(criterios) {
  const lista = (Array.isArray(criterios) ? criterios : []).filter(Boolean);
  if (!lista.length) return null;
  const falhas = lista.filter((c) => !c.passou);
  const texto = falhas.length ? tx`Testes: ${lista.length} ${plural(lista.length, tx('critério'), tx('critérios'))}, ${falhas.length} ${plural(falhas.length, tx('falhou'), tx('falharam'))}` : tx`Testes: ${lista.length} de ${lista.length} ${plural(lista.length, tx('passou'), tx('passaram'))}`;
  const itens = [...falhas, ...lista.filter((c) => c.passou)].map((c) => ({ ok: Boolean(c.passou), titulo: `C${c.numero ?? ''} ${c.titulo ?? ''}`.trim(), texto: c.pendente ? [c.evidencia, tx('conferir no ar')].filter(Boolean).join(' · ') : String(c.evidencia ?? '') }));
  return { texto, ruim: falhas.length > 0, falhas: falhas.length, itens, selo: falhas.length ? tx`testes: ${falhas.length} ${plural(falhas.length, tx('falhou'), tx('falharam'))}` : '' };
}
// O resultado do Review ou da Segurança (`etapa`): "Conferência: 2 problemas para corrigir" ou "Conferência: nada a corrigir"; os bloqueantes primeiro.
export function resultadoDoReview(achados, existe = false, etapa = 'review') {
  const lista = (Array.isArray(achados) ? achados : []).filter(Boolean);
  if (!lista.length) return existe ? { texto: fraseDosAchados(etapa), ruim: false, itens: [], selo: '' } : null;
  const graves = lista.filter((a) => a.bloqueante), leves = lista.filter((a) => !a.bloqueante);
  const texto = fraseDosAchados(etapa, graves.length, leves.length);
  const itens = [...graves, ...leves].map((a) => ({ ok: !a.bloqueante, titulo: [a.id, a.local].filter(Boolean).join(' '), texto: String(a.texto ?? '') }));
  return { texto, ruim: graves.length > 0, itens, selo: !graves.length ? '' : etapa === 'seguranca' ? tx`segurança: ${graves.length} ${plural(graves.length, tx('problema'), tx('problemas'))}` : tx`revisão: ${graves.length} ${plural(graves.length, tx('problema'), tx('problemas'))}` };
}

// Os itens do card que vão para dentro dos blocos, na ordem do tempo: { id, tipo, texto, ms, ruim, certo, itens?, prints?, selo? }.
// `tipo`: 'linha' (andamento de etapa), 'aviso' (interno), 'qa', 'review', 'seguranca'. `fase`: a fase viva (a linha dela ainda não entra).
export function itensDoCard(c, { fase = c?.fase } = {}) {
  if (!c || typeof c !== 'object') return [];
  const itens = [];
  for (const l of linhasDeAndamento(c.andamento, fase)) {
    if (!linhaDeEtapa(l)) continue;
    const certo = linhaDeResultado(l.texto);
    itens.push({ id: `l:${l.id}`, tipo: 'linha', texto: l.texto, ms: l.ms, certo, ruim: !certo && !resultadoBom(l.texto) });
  }
  for (const a of Array.isArray(c.avisos) ? c.avisos : []) {
    const ms = Date.parse(a?.em);
    if (!avisoInterno(a) || typeof a.texto !== 'string' || !a.texto || !Number.isFinite(ms)) continue;
    itens.push({ id: `a:${a.texto}`, tipo: 'aviso', texto: a.texto, ms, certo: false, ruim: false });
  }
  const qa = resultadoDoQa(c.criterios), msQa = Date.parse(c.relatorios?.qa);
  if (qa && Number.isFinite(msQa)) itens.push({ id: `qa:${c.relatorios?.rodadaQa ?? 1}`, tipo: 'qa', ms: msQa, certo: !qa.ruim, ...qa, prints: Array.isArray(c.prints) ? c.prints.length : 0, numero: c.card?.numero });
  const rv = resultadoDoReview(c.achados, Boolean(c.arquivos?.review)), msRv = Date.parse(c.relatorios?.review);
  if (rv && Number.isFinite(msRv)) itens.push({ id: `rv:${c.relatorios?.rodadaReview ?? 1}`, tipo: 'review', ms: msRv, certo: !rv.ruim, ...rv });
  const sg = resultadoDoReview(c.achadosSeguranca, Boolean(c.arquivos?.seguranca), 'seguranca'), msSg = Date.parse(c.relatorios?.seguranca);
  if (sg && Number.isFinite(msSg)) itens.push({ id: `sg:${c.relatorios?.rodadaSeguranca ?? 1}`, tipo: 'seguranca', ms: msSg, certo: !sg.ruim, ...sg });
  // O mesmo aviso uma vez só (o servidor já deduplica; aqui vale para o que chegar repetido).
  const vistos = new Set();
  return itens.sort((a, b) => a.ms - b.ms).filter((x) => (x.tipo !== 'aviso' || !vistos.has(x.texto)) && (vistos.add(x.texto), true));
}

// Folga para o relógio do servidor e o do aparelho: um item que chega até 3 s antes do começo do turno ainda é dele.
const FOLGA_MS = 3000;
// Cada item vai para o último bloco que já tinha começado quando ele aconteceu (o turno que acabou de rodar, antes da checagem
// que veio depois dele); antes de todos, vai para o primeiro. `blocos`: [{ inicio }] em ms, na ordem da conversa (um início
// desconhecido, NaN, não recebe item). Devolve { porBloco: itens[] por bloco, soltos } (soltos só quando não há bloco nenhum).
export function distribuir(itens, blocos) {
  const lista = Array.isArray(itens) ? itens : [], b = Array.isArray(blocos) ? blocos : [];
  const porBloco = b.map(() => []);
  const validos = b.map((x, i) => ({ i, inicio: Number(x?.inicio) })).filter((x) => Number.isFinite(x.inicio));
  if (!validos.length) return { porBloco, soltos: [...lista] };
  const primeiro = validos.reduce((a, x) => (x.inicio < a.inicio ? x : a));
  for (const it of lista) {
    const dono = validos.filter((x) => x.inicio - FOLGA_MS <= it.ms).reduce((a, x) => (!a || x.inicio >= a.inicio ? x : a), null) ?? primeiro;
    // Linha igual à anterior no mesmo bloco ("Rodando os testes do que mudou." duas vezes seguidas) entra uma vez.
    const destino = porBloco[dono.i];
    if (destino.at(-1)?.texto === it.texto && it.tipo === 'linha') continue;
    destino.push(it);
  }
  return { porBloco, soltos: [] };
}

// O que o bloco recolhido mostra ao lado da contagem: o último resultado ruim dele ("testes: 1 falhou"). Verde não tem selo.
export function seloDoBloco(itens) {
  const selo = (x) => (!x.ruim ? '' : x.selo ? x.selo : x.tipo === 'linha' && /^Um teste falhou/.test(x.texto) ? tx('testes falharam') : '');
  return (Array.isArray(itens) ? itens : []).map(selo).findLast(Boolean) ?? '';
}

// A chave que diz se o que o bloco mostra mudou (a repintura de 3 s só remonta o bloco quando ela muda).
export const chaveDosItens = (itens) => JSON.stringify((itens ?? []).map((x) => [x.id, x.texto, x.ruim]));
