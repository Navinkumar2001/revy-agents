// As mensagens que o dono manda com o Claude Code trabalhando, do lado do servidor: o chat (claude-code.mjs, enviar) e a etapa
// do card (claude-code.mjs, rodarEtapa) usam este mesmo acompanhamento, para a resposta chegar do mesmo jeito nos dois.
//
// O turno vira uma linha (partes-do-turno.mjs): as ferramentas, os textos entre elas e onde cada mensagem foi lida, com o que ele
// tinha acabado de escrever (`parcial`). Com ela:
// - o pensamento curto escrito depois de ler a mensagem, seguido de ferramenta sem texto, vira a resposta (`evento` devolve o
//   `texto` que vai antes da ferramenta). Em 21 dez o Opus respondia só no bloco de pensamento, que o dono não vê;
// - a mensagem lida e deixada sem resposta (semRespostaNoMeio) ganha, uma vez, o lembrete CUTUCADA pelo stdin;
// - `caladas()` diz, no fim, qual ainda ficou sem resposta (quem chama roda o turno curto RESPONDA_O_MEIO).
//
// `mensagens()`: as mensagens do meio, { id, texto, lida } (o `lida` é marcado aqui). `controle()`: o do processo vivo, com
// `enviar(texto, id)`, ou null. `pode()`: false quando o lembrete não deve sair (parando, fechando).
import { randomUUID } from 'node:crypto';
import { respostasDoMeio, semRespostaNoMeio } from '../publico/partes-do-turno.mjs';

// Vai junto de toda mensagem que o dono manda com o turno em curso (mensagemNoMeio, no Claude Code e no gateway): o trabalho
// não para, mas ele precisa de resposta logo, em texto, antes do próximo passo. Sem isso o Claude lia a mensagem e seguia calado até o fim do turno.
export const OUVIU_NO_MEIO = '[Painel: o dono mandou a mensagem acima enquanto você trabalhava. A sua próxima saída é a resposta a ela, em texto, curta e direta, antes de qualquer ferramenta: se é uma pergunta, a resposta; se é um pedido, em uma ou duas frases o que entendeu e o que vai fazer. Só depois siga o trabalho, já ajustado ao que ele disse. Se ele pediu para parar, pare e espere.]';
// A saída que o gateway (OpenClaw 2026.9.6, agent-core STEERING_TOOL_SKIP_MESSAGE) dá à ferramenta que ele não roda porque uma
// mensagem nova entrou no turno: o modelo a vê e chama de novo depois de responder. Não é um passo do agente.
export { PULOU_PARA_O_MEIO } from '../publico/passos.mjs';
export const MAX_PENSAMENTO_RESPOSTA = 700;
export const CUTUCADA = (textos) => `[Painel: você leu a mensagem do dono e não respondeu: ${textos.map((t) => `"${t}"`).join('; ')}. O que você pensa não aparece para ele. Responda a ele agora, em texto, antes da próxima ferramenta.]`;
export const RESPONDA_O_MEIO = (textos) => `[Painel: o dono te perguntou no meio do trabalho e você não respondeu: ${textos.map((t) => `"${t}"`).join('; ')}. Responda agora, curto e direto.]`;

export function criarMeioDoTurno({ mensagens, controle, pode = () => true, novoId = randomUUID }) {
  const linha = [];
  let escrito = '', pensou = '';
  // Lembretes já mandados: id do lembrete -> ids das mensagens; `cutucadas`, as mensagens que já tiveram o seu.
  const lembretes = new Map(), cutucadas = new Set();
  const lidas = () => new Map(mensagens().filter((m) => m.lida).map((m) => [m.id, m]));
  // As lidas que contam (a que voltou como não lida, a semResposta do chat, não corta nada).
  const cortesValidos = () => { const ids = lidas(); return linha.filter((i) => i.tipo !== 'lida' || ids.has(i.id)); };
  const cutucar = () => {
    const c = controle();
    if (!c || !pode()) return;
    const porId = lidas();
    const caladas = semRespostaNoMeio(cortesValidos()).filter((x) => !cutucadas.has(x) && porId.get(x)?.texto?.trim());
    if (!caladas.length) return;
    const idl = novoId();
    if (c.enviar(CUTUCADA(caladas.map((x) => porId.get(x).texto.trim())), idl) !== true) return;
    for (const x of caladas) cutucadas.add(x);
    lembretes.set(idl, caladas);
  };
  return {
    // Cada evento do processo (fluxo.mjs). Devolve o `texto` que entra antes deste evento (o pensamento que vira resposta), ou null.
    evento(e) {
      if (e?.tipo === 'parcial') { if (typeof e.texto === 'string') escrito = e.texto; return null; }
      if (e?.tipo === 'pensamento') { if (typeof e.texto === 'string') pensou = e.texto.trim(); return null; }
      let antes = null;
      if (e?.tipo === 'texto' && typeof e.texto === 'string' && e.texto.trim()) linha.push({ tipo: 'texto', texto: e.texto });
      else if (e?.tipo === 'passo' && e.fase === 'inicio') {
        if (pensou && pensou.length <= MAX_PENSAMENTO_RESPOSTA && respostasDoMeio(cortesValidos()).esperando.length) {
          antes = { tipo: 'texto', texto: pensou, doPensamento: true };
          linha.push({ tipo: 'texto', texto: pensou });
        }
        linha.push({ tipo: 'passo' }); cutucar();
      }
      if (e?.tipo === 'texto' || (e?.tipo === 'passo' && e.fase === 'inicio')) { escrito = ''; pensou = ''; }
      return antes;
    },
    // O eco de uma mensagem lida. Devolve a mensagem que ele acabou de ler (quem chama grava o passo `lida`), ou null: o eco do
    // lembrete (dali em diante a mensagem espera resposta de novo), uma desconhecida ou uma já lida.
    leu(id) {
      if (lembretes.has(id)) { linha.push({ tipo: 'cutucada', ids: lembretes.get(id) }); lembretes.delete(id); pensou = ''; return null; }
      const m = mensagens().find((x) => x.id === id);
      if (!m || m.lida) return null;
      m.lida = true;
      linha.push({ tipo: 'lida', id, parcial: escrito }); escrito = ''; pensou = '';
      return m;
    },
    cortesValidos,
    // As lidas que ficaram sem resposta, na ordem (com texto).
    caladas() { const porId = lidas(); return [...new Set(semRespostaNoMeio(cortesValidos()))].map((x) => porId.get(x)).filter((m) => m?.texto?.trim()); },
  };
}
