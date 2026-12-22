// O que cada motor ainda não viu de uma conversa. O gateway e o Claude Code guardam cada um a própria sessão: com as duas
// existindo, o que a pessoa conversa num não chega ao outro, e quem volta responde pelo que era antes. Aqui fica, por conversa,
// a lista do que foi dito no outro motor desde a última vez que este respondeu; ela vai antes do próximo pedido e some.
// Em disco (estado/visto-por-motor/<conversa>.json), para sobreviver ao reinício. Não sai do banco porque o navegador regrava as
// mensagens da conversa e elas não dizem em que motor correram. Sessão que não existe no motor não passa por aqui: vale o
// histórico inteiro (historico-da-conversa.mjs).
import { join } from 'node:path';
import { mascarar } from '../../ops/comum/mascara.mjs';
import { gravarAtomico, lerJson } from '../../ops/comum/util.mjs';
import { MAX_POR_MENSAGEM, MAX_TOTAL, notaDoHistorico } from './historico-da-conversa.mjs';

const MOTORES = ['gateway', 'claude'];
const CONVERSA = /^[0-9a-f-]{36}$/;
const ABERTURA = '[Painel: parte desta conversa foi com outro modelo, fora do seu contexto. O que foi dito lá está abaixo, da mais antiga para a mais nova (só o texto): use como contexto e siga dali. Onde contradisser o que você sabia, vale o que está abaixo. Se algo já estiver no seu contexto, ignore a repetição. A mensagem nova vem depois.]';

export function criarVisto({ raiz }) {
  const caminho = (conversa) => { const id = String(conversa).toLowerCase(); return CONVERSA.test(id) ? join(raiz, 'estado', 'visto-por-motor', `${id}.json`) : null; };
  const ler = (arquivo) => { const g = lerJson(arquivo); return Object.fromEntries(MOTORES.map((m) => [m, Array.isArray(g?.[m]) ? g[m] : []])); };
  // Guardar nunca derruba o turno: sem disco, o outro motor só não recebe a nota.
  const mudar = (conversa, fn) => {
    const arquivo = caminho(conversa);
    if (!arquivo) return;
    try { const g = ler(arquivo); fn(g); gravarAtomico(arquivo, JSON.stringify(g)); } catch (e) { console.error(`Painel: não guardei o que falta ao outro modelo: ${e?.message ?? e}`); }
  };
  // As mais novas, até o teto da nota: o que não caberia nela não precisa ficar no disco.
  const caber = (lista) => {
    let total = 0, i = lista.length;
    while (i > 0 && (total += lista[i - 1].texto.length) <= MAX_TOTAL) i--;
    return lista.slice(i);
  };
  return {
    /** A nota do que este motor não viu, ou null. Continua guardada até `leu` ou `respondeu`. */
    nota(motor, conversa, segredos = []) {
      const arquivo = caminho(conversa);
      return arquivo ? notaDoHistorico(ler(arquivo)[motor], { segredos, abertura: ABERTURA })?.nota ?? null : null;
    },
    /** O modelo chegou a ler a nota (trabalhou nela), mesmo que o turno tenha falhado depois. */
    leu(motor, conversa) { if (this.nota(motor, conversa)) mudar(conversa, (g) => { g[motor] = []; }); },
    /** Turno respondido (ou parado) neste motor: ele está em dia (`emDia: false`: parou antes de ler), e a troca falta ao outro. */
    respondeu(motor, conversa, troca, segredos = [], { emDia = true } = {}) {
      const novas = troca.filter((m) => typeof m?.texto === 'string' && m.texto.trim()).map((m) => ({ papel: m.papel, texto: mascarar(m.texto, segredos).slice(0, MAX_POR_MENSAGEM + 1) }));
      mudar(conversa, (g) => { for (const m of MOTORES) g[m] = m !== motor ? caber([...g[m], ...novas]) : emDia ? [] : g[m]; });
    },
  };
}

/** O modelo já trabalhou no turno: com isto, ele leu o que veio no pedido. */
export const ehTrabalho = (e) => ['passo', 'texto', 'pensamento', 'parcial'].includes(e?.tipo);

/** A troca de um turno, do que o `enviar` dos dois motores devolve: o pedido, as do meio que ele leu e as respostas. */
export const trocaDe = (texto, r) => [
  { papel: 'user', texto }, ...(r?.noMeio ?? []).map((m) => ({ papel: 'user', texto: m.texto })),
  { papel: 'assistant', texto: r?.mensagem }, ...(r?.respostaAoMeio ? [{ papel: 'assistant', texto: r.respostaAoMeio.texto }] : []),
];
